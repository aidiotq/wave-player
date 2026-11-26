import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, shell, Tray } from 'electron'
import { createReadStream, existsSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import { Readable } from 'stream'
import type {
  AppSettings,
  AudioQuality,
  DjSpeechRequest,
  MoodKind,
  PlayEvent,
  SuperWaveMix,
  Track,
  WaveOptions,
  WaveSource
} from '../shared/types'
import {
  db,
  deleteLocalPlaylist,
  getLocalPlaylistTracks,
  getSettings,
  getTrack,
  hydrateTracks,
  likeTracksBatch,
  listLocalPlaylists,
  toTrack,
  updateSettings,
  upsertTracks
} from './db'
import * as dz from './deezer'
import * as yt from './ytdlp'
import { scanFolder, coversDir } from './scanner'
import { applyEvent, moodMix, waveNext } from './recommend'
import { importFromFile, importFromUrl, importSpotifyPersonalPlaylist } from './importer'
import { fetchLyrics } from './lyrics'
import { generateDjSpeech } from './aiDj'
import {
  createSpotifyPlaylistWithTracks,
  fetchSpotifyLikedTracks,
  fetchSpotifyPlaylistTracks,
  getSpotifyStatus,
  initSpotifyAuth,
  listUserSpotifyPlaylists,
  loginSpotify,
  logoutSpotify,
  onSpotifyStatusChange,
  stopSpotifyServer,
  syncSpotifyLike,
  syncSpotifyLikeBatch
} from './spotifyAuth'
import {
  cancelOfflineBatch,
  createYandexPlaylistWithTracks,
  downloadTracksOfflineBatch,
  downloadYandexToCache,
  fetchYandexLikes,
  fetchYandexPlaylistTracks,
  fetchYandexStreamResponse,
  fetchYandexWaveTracks,
  getYandexStatus,
  getYandexToken,
  initYandexAuth,
  invalidateYandexUrl,
  listYandexPlaylists,
  loginYandex,
  logoutYandex,
  onYandexStatusChange,
  resolveYandexStreamUrl,
  searchYandexTrack,
  syncYandexLike,
  syncYandexLikeBatch
} from './yandexAuth'

app.commandLine.appendSwitch('disable-features', 'MediaSessionService,HardwareMediaKeyHandling')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'wave',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true }
  }
])

let win: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let prevBounds: Electron.Rectangle | null = null

function iconPath(): string | undefined {
  const p = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', 'icon.png')
  return existsSync(p) ? p : undefined
}

function showMainWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createTray(): void {
  const p = iconPath()
  const img = p ? nativeImage.createFromPath(p).resize({ width: 16, height: 16 }) : nativeImage.createEmpty()
  tray = new Tray(img)
  tray.setToolTip('Wave Player')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Показать окно', click: () => showMainWindow() },
      { type: 'separator' },
      { label: 'Пауза / Воспроизвести', click: () => win?.webContents.send('media', 'play-pause') },
      { label: 'Следующий трек', click: () => win?.webContents.send('media', 'next') },
      { type: 'separator' },
      {
        label: 'Выход',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
  )
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1000,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    icon: iconPath(),
    title: 'Wave Player',
    webPreferences: { preload: join(__dirname, '../preload/index.js') }
  })
  win.setMenuBarVisibility(false)
  win.on('maximize', () => win?.webContents.send('win:maximized', true))
  win.on('unmaximize', () => win?.webContents.send('win:maximized', false))
  win.on('close', (e) => {
    if (!isQuitting && getSettings().minimizeToTray) {
      e.preventDefault()
      win?.hide()
    }
  })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function withCors(r: Response, extra?: Record<string, string>): Response {
  const h = new Headers(r.headers)
  h.set('Access-Control-Allow-Origin', '*')
  h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')
  for (const [k, v] of Object.entries(extra ?? {})) h.set(k, v)
  return new Response(r.body, { status: r.status, headers: h })
}

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wma': 'audio/x-ms-wma',
  '.webm': 'audio/webm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
}

function serveFile(path: string, req: Request): Response {
  if (!existsSync(path)) return new Response('not found', { status: 404 })
  const size = statSync(path).size
  const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = req.headers.get('range')
  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Accept-Ranges': 'bytes',
    'Content-Type': type
  }
  if (range) {
    const m = /bytes=(\d+)-(\d*)/.exec(range)
    const start = m ? Math.min(Number(m[1]), Math.max(0, size - 1)) : 0
    const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    const stream = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
    return new Response(stream, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1)
      }
    })
  }
  const stream = Readable.toWeb(createReadStream(path)) as ReadableStream
  return new Response(stream, {
    status: 200,
    headers: { ...baseHeaders, 'Content-Length': String(size) }
  })
}

function registerProtocol(): void {
  protocol.handle('wave', async (req) => {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type'
        }
      })
    }
    const u = new URL(req.url)
    try {
      if (u.hostname === 'cover') {
        return serveFile(join(coversDir(), basename(decodeURIComponent(u.pathname))), req)
      }
      const id = decodeURIComponent(u.pathname.slice(1))
      const t = getTrack(id)
      if (!t) return new Response('not found', { status: 404 })
      if (t.cachedPath && existsSync(t.cachedPath)) return serveFile(t.cachedPath, req)
      if (t.source === 'local') return serveFile(t.ref, req)

      const rangeHdr = req.headers.get('range') ?? 'bytes=0-'
      const quality = getSettings().yandexQuality

      // 1. Primary Yandex Music stream with smart Anti-block fallback
      if (t.source === 'yandex' && getYandexToken()) {
        try {
          const r = await fetchYandexStreamResponse(t.ref, rangeHdr, quality)
          if (r.ok || r.status === 206) return withCors(r)
          invalidateYandexUrl(id)
        } catch {
          invalidateYandexUrl(id)
        }
        // Track unavailable or region-blocked in Yandex -> fallback to yt-dlp and notify UI
        win?.webContents.send('track:fallback', { trackId: t.id, from: 'yandex', via: 'ytdlp' })
      }

      // 2. Spotify track: try second connected service (Yandex Music 320 kbps) first, then yt-dlp
      if (t.source === 'spotify') {
        if (getYandexToken()) {
          try {
            const alt = await searchYandexTrack(t.artist, t.title)
            if (alt) {
              const r = await fetchYandexStreamResponse(alt.id, rangeHdr, quality)
              if (r.ok || r.status === 206) {
                win?.webContents.send('track:fallback', { trackId: t.id, from: 'spotify', via: 'yandex' })
                return withCors(r)
              }
            }
          } catch {
            /* proceed to yt-dlp */
          }
        }
        win?.webContents.send('track:fallback', { trackId: t.id, from: 'spotify', via: 'ytdlp' })
      }

      const url = await yt.resolveStreamUrl(t)
      const r = await net.fetch(url, { headers: { Range: rangeHdr } })
      if (!r.ok && r.status !== 206) {
        yt.invalidateUrl(id)
        return new Response('upstream error', { status: 502 })
      }
      return withCors(r)
    } catch (e) {
      yt.invalidateUrl(decodeURIComponent(u.pathname.slice(1)))
      return new Response(String(e), { status: 502 })
    }
  })
}

function registerIpc(): void {
  const h = (name: string, fn: (...a: any[]) => unknown): void => {
    ipcMain.handle(name, (_e, ...a) => fn(...a))
  }

  h('search', async (q: string) => {
    const [deezer, youtube] = await Promise.all([dz.search(q), yt.searchYoutube(q)])
    return { deezer: hydrateTracks(deezer), youtube: hydrateTracks(youtube) }
  })
  h('chart', async () => hydrateTracks(await dz.chart()))
  h('chartPlaylists', () => dz.chartPlaylists())
  h('playlistTracks', async (id: number) => hydrateTracks(await dz.playlistTracks(id)))
  h('upsert', (t: Track[]) => upsertTracks(t))
  h('library', () =>
    db()
      .prepare(
        "SELECT * FROM tracks WHERE source='local' OR liked=1 OR cached_path IS NOT NULL ORDER BY added_at DESC, title"
      )
      .all()
      .map(toTrack)
  )
  h('flags', () => ({
    liked: (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id),
    cached: (db().prepare('SELECT id FROM tracks WHERE cached_path IS NOT NULL').all() as { id: string }[]).map(
      (r) => r.id
    )
  }))
  h('toggleLike', async (t: Track) => {
    upsertTracks([t])
    const cur = db().prepare('SELECT liked FROM tracks WHERE id=?').get(t.id) as { liked: number }
    const next = cur.liked ? 0 : 1
    db().prepare('UPDATE tracks SET liked=? WHERE id=?').run(next, t.id)
    if (next) void applyEvent(getTrack(t.id) ?? t, 'like')
    const crossSync = getSettings().crossSyncLikes
    // Always sync native service; if Cross-Sync bridge is enabled, sync to BOTH connected services!
    if (t.source === 'yandex' || (crossSync && getYandexToken())) {
      void (async () => {
        const ymId = t.source === 'yandex' ? t.ref : (await searchYandexTrack(t.artist, t.title))?.id
        if (ymId) await syncYandexLike(ymId, !!next)
      })()
    }
    // Always sync like/unlike to Spotify when user is signed in to Spotify (uses spotifyId or searches track+artist)
    if (getSpotifyStatus().connected) {
      void syncSpotifyLike(t, !!next)
    }
    return !!next
  })
  h('likeAll', (tracks: Track[]) => {
    const ymIds = tracks.filter((t) => t.source === 'yandex').map((t) => t.ref)
    if (ymIds.length) void syncYandexLikeBatch(ymIds)
    if (getSpotifyStatus().connected) void syncSpotifyLikeBatch(tracks)
    return likeTracksBatch(tracks)
  })
  h('record', async (id: string, listened: number, duration: number, event: PlayEvent) => {
    db()
      .prepare('INSERT INTO play_history(track_id,played_at,listened,duration,event) VALUES(?,?,?,?,?)')
      .run(id, Date.now(), listened, duration, event)
    const t = getTrack(id)
    if (t && event !== 'partial') await applyEvent(t, event)
  })
  h('waveNext', (count: number, exclude: string[], source?: WaveSource, mix?: SuperWaveMix, opts?: WaveOptions) =>
    waveNext(count, exclude, source, mix, opts)
  )
  h('djSpeak', (req: DjSpeechRequest) => generateDjSpeech(req))
  h('prefetch', async (t: Track) => {
    upsertTracks([t])
    const saved = getTrack(t.id)
    if (!saved) return false
    if (saved.source === 'local' || (saved.cachedPath && existsSync(saved.cachedPath))) return true
    const quality = getSettings().yandexQuality
    try {
      if (saved.source === 'yandex' && getYandexToken()) {
        try {
          await resolveYandexStreamUrl(saved.ref, quality)
          return true
        } catch {
          await yt.resolveStreamUrl(saved)
          return true
        }
      }
      if (saved.source === 'spotify' && getYandexToken()) {
        const alt = await searchYandexTrack(saved.artist, saved.title)
        if (alt) {
          try {
            await resolveYandexStreamUrl(alt.id, quality)
            return true
          } catch {
            /* fallback to yt-dlp */
          }
        }
      }
      await yt.resolveStreamUrl(saved)
      return true
    } catch {
      return false
    }
  })
  h('getSettings', () => getSettings())
  h('updateSettings', (patch: Partial<AppSettings>) => updateSettings(patch))
  h('downloadPlaylist', (tracks: Track[], title: string, quality: AudioQuality) =>
    downloadTracksOfflineBatch(tracks, title, quality, yt.downloadToCache, (p) =>
      win?.webContents.send('download:progress', p)
    )
  )
  h('cancelDownloadPlaylist', () => cancelOfflineBatch())
  h('transferPlaylist', (target: 'spotify' | 'yandex', title: string, tracks: Track[]) => {
    const send = (p: unknown): void => win?.webContents.send('transfer:progress', p)
    return target === 'spotify'
      ? createSpotifyPlaylistWithTracks(title, tracks, send)
      : createYandexPlaylistWithTracks(title, tracks, send)
  })
  h('moodMix', (mood: MoodKind) => moodMix(mood))
  h('importUrl', (url: string) =>
    importFromUrl(url, (p) => win?.webContents.send('import:progress', p))
  )
  h('importFile', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Импорт плейлиста из CSV или JSON',
      properties: ['openFile'],
      filters: [{ name: 'Плейлисты (CSV, JSON)', extensions: ['csv', 'json'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    return importFromFile(r.filePaths[0], (p) => win?.webContents.send('import:progress', p))
  })
  h('localPlaylists', () => listLocalPlaylists())
  h('localPlaylistTracks', (id: number) => getLocalPlaylistTracks(id))
  h('deleteLocalPlaylist', (id: number) => deleteLocalPlaylist(id))
  h('lyrics', (title: string, artist: string, duration: number) => fetchLyrics(title, artist, duration))
  h('setCompact', (enabled: boolean) => {
    if (!win) return
    if (enabled) {
      if (win.isMaximized()) win.unmaximize()
      prevBounds = win.getBounds()
      win.setMinimumSize(300, 110)
      win.setResizable(false)
      win.setSize(300, 110)
      win.setAlwaysOnTop(true, 'floating')
    } else {
      win.setAlwaysOnTop(false)
      win.setResizable(true)
      win.setMinimumSize(1000, 640)
      if (prevBounds) win.setBounds(prevBounds)
      else win.setSize(1320, 840)
    }
  })
  h('winMinimize', () => win?.minimize())
  h('winToggleMaximize', () => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  h('winClose', () => win?.close())
  h('winIsMaximized', () => Boolean(win?.isMaximized()))
  h('download', async (t: Track) => {
    upsertTracks([t])
    if (t.source === 'yandex' && getYandexToken()) {
      try {
        if (await downloadYandexToCache(t, getSettings().yandexQuality)) return true
      } catch {
        /* fallback to yt-dlp */
      }
    }
    return yt.downloadToCache(t)
  })
  h('scanFolder', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Выберите папку с музыкой' })
    if (r.canceled || !r.filePaths[0]) return null
    const added = await scanFolder(r.filePaths[0], (n) => win?.webContents.send('scan:progress', n))
    return { added }
  })
  h('history', (limit: number) =>
    db()
      .prepare(
        `SELECT t.* FROM tracks t JOIN (
           SELECT track_id, MAX(played_at) m FROM play_history GROUP BY track_id ORDER BY m DESC LIMIT ?
         ) h ON h.track_id=t.id ORDER BY h.m DESC`
      )
      .all(limit)
      .map(toTrack)
  )
  h('prefs', () =>
    db().prepare('SELECT kind,key,weight FROM user_preferences ORDER BY weight DESC LIMIT 40').all()
  )
  h('resetPrefs', () => {
    db().prepare('DELETE FROM user_preferences').run()
  })
  h('stats', () => {
    const totalTracks = (db().prepare('SELECT COUNT(*) c FROM tracks').get() as { c: number }).c
    const likedCount = (db().prepare('SELECT COUNT(*) c FROM tracks WHERE liked=1').get() as { c: number }).c
    const cachedCount = (
      db().prepare('SELECT COUNT(*) c FROM tracks WHERE cached_path IS NOT NULL').get() as { c: number }
    ).c
    const localCount = (db().prepare("SELECT COUNT(*) c FROM tracks WHERE source='local'").get() as { c: number }).c
    const historyCount = (db().prepare('SELECT COUNT(*) c FROM play_history').get() as { c: number }).c
    return { totalTracks, likedCount, cachedCount, localCount, historyCount }
  })
  h('openExternal', async (url: string) => {
    if (
      typeof url === 'string' &&
      /^https:\/\/(?:www\.)?(?:t\.me|telegram\.me|boosty\.to|donationalerts\.com|ko-fi\.com)\//i.test(url)
    ) {
      await shell.openExternal(url)
    }
  })
  h('spotifyStatus', () => getSpotifyStatus())
  h('spotifyLogin', async () => {
    const st = await loginSpotify()
    // Automatically sync user's Spotify Liked Songs into local SQLite & boost user_preferences (+5 per artist)
    void fetchSpotifyLikedTracks(true).catch((e) => console.warn('[Spotify] Background likes sync failed:', e))
    return st
  })
  h('spotifyLogout', () => logoutSpotify())
  h('spotifyPlaylists', () => listUserSpotifyPlaylists())
  h('spotifyPlaylistTracks', (id: string) => fetchSpotifyPlaylistTracks(id))
  h('spotifySyncLikes', () => fetchSpotifyLikedTracks(true))
  h('spotifyImportPlaylist', (id: string, title: string) =>
    importSpotifyPersonalPlaylist(id, title, (p) => win?.webContents.send('import:progress', p))
  )
  h('yandexStatus', () => getYandexStatus())
  h('yandexLogin', async () => {
    const st = await loginYandex(win)
    // Automatically sync user's "Мне нравится" in background on login
    void fetchYandexLikes(true).catch(() => undefined)
    return st
  })
  h('yandexLogout', () => logoutYandex())
  h('yandexPlaylists', () => listYandexPlaylists())
  h('yandexPlaylistTracks', (uid: number, kind: number | 'likes') => fetchYandexPlaylistTracks(uid, kind))
  h('yandexSyncLikes', () => fetchYandexLikes(true))
  h('yandexWave', (exclude: string[]) => fetchYandexWaveTracks(exclude))
}

function registerHotkeys(): void {
  const map: Record<string, string> = {
    MediaPlayPause: 'play-pause',
    MediaNextTrack: 'next',
    MediaPreviousTrack: 'prev',
    MediaStop: 'stop'
  }
  for (const [key, cmd] of Object.entries(map)) {
    try {
      globalShortcut.register(key, () => win?.webContents.send('media', cmd))
    } catch {
      /* ignore */
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())
  app.on('before-quit', () => {
    isQuitting = true
  })
  app.whenReady().then(() => {
    db()
    initSpotifyAuth()
    if (getSpotifyStatus().connected) {
      void fetchSpotifyLikedTracks(true).catch((e) => console.warn('[Spotify] Startup likes sync failed:', e))
    }
    initYandexAuth()
    onSpotifyStatusChange((s) => win?.webContents.send('spotify:auth', s))
    onYandexStatusChange((s) => win?.webContents.send('yandex:auth', s))
    registerProtocol()
    registerIpc()
    createWindow()
    createTray()
    registerHotkeys()
  })
  app.on('will-quit', () => {
    stopSpotifyServer()
    tray?.destroy()
    tray = null
    globalShortcut.unregisterAll()
  })
  app.on('window-all-closed', () => {
    if (isQuitting || !getSettings().minimizeToTray) app.quit()
  })
}
