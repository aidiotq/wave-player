import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  screen,
  session,
  shell,
  Tray
} from 'electron'
import {
  copyFileSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync
} from 'fs'
import { basename, extname, join, resolve } from 'path'
import { Readable } from 'stream'
import { pathToFileURL } from 'url'
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from '../config/supabase'
import type {
  AppSettings,
  ArtistSummary,
  AudioQuality,
  BlacklistEntityType,
  CloudBookmarkInput,
  CloudIntegrationRecord,
  DiscordPresencePayload,
  DjAlbumIpcResult,
  DjAlbumRequest,
  DjChatIpcResult,
  DjChatRequest,
  DjKeyTestRequest,
  DjListModelsRequest,
  DjPersona,
  DjSpeechRequest,
  IntegrationProvider,
  JamTrackMeta,
  MiniPlayerCommand,
  MiniPlayerState,
  MoodKind,
  PlayEvent,
  SuperWaveMix,
  Track,
  TrackRadioStation,
  TtsSynthesizeRequest,
  UpdatePlaylistPayload,
  WaveOptions,
  WaveSource
} from '../shared/types'
import {
  addTrackBookmark,
  addWaveBlacklist,
  closeDb,
  db,
  deleteLocalPlaylist,
  deleteTrackBookmark,
  followArtist,
  getLocalPlaylistById,
  getLocalPlaylistTracks,
  getLocalTasteSummary,
  getSettings,
  getTrack,
  hydrateTracks,
  likeTracksBatch,
  listAllTrackBookmarks,
  listFollowedArtists,
  listLocalPlaylists,
  listRecentRadios,
  listTrackBookmarks,
  listWaveBlacklist,
  mergeCloudBookmarks,
  recordDjPlayedTrack,
  removeTrackFromLocalPlaylist,
  removeWaveBlacklist,
  saveLocalPlaylist,
  saveRecentRadio,
  setDjApiKey,
  toTrack,
  unfollowArtist,
  updateLocalPlaylist,
  updateSettings,
  upsertTracks
} from './db'
import * as dz from './deezer'
import * as yt from './ytdlp'
import { scanFolder, coversDir } from './scanner'
import { applyEvent, moodMix, waveNext } from './recommend'
import { generateArtistRadio, generateTrackRadio } from './trackRadio'
import { importFromFile, importFromUrl, importSpotifyPersonalPlaylist } from './importer'
import { fetchLyrics, searchByLyrics } from './lyrics'
import {
  generateDjAlbum,
  generateDjSpeech,
  listDjModels,
  runDjChat,
  synthesizeDjTts,
  testDjApiKey,
  WaveBuiltinLimitError
} from './aiDj'
import { synthesizeEdgeTts } from './tts'
import {
  createSpotifyPlaylistWithTracks,
  fetchSpotifyLikedTracks,
  fetchSpotifyPlaylistTracks,
  getSpotifyStatus,
  getStoredSpotifyCredentials,
  initSpotifyAuth,
  listUserSpotifyPlaylists,
  loginSpotify,
  logoutSpotify,
  onSpotifyStatusChange,
  restoreSpotifyCredentials,
  searchSpotifyTrackId,
  searchSpotifyTracks,
  stopSpotifyServer,
  syncSpotifyLike,
  syncSpotifyLikeBatch
} from './spotifyAuth'
import {
  fetchSoundCloudLikes,
  fetchSoundCloudPlaylistTracks,
  fetchSoundCloudStreamResponse,
  fetchSoundCloudWaveTracks,
  getSoundCloudStatus,
  getSoundCloudToken,
  getStoredSoundCloudCredentials,
  initSoundCloudAuth,
  invalidateSoundCloudUrl,
  listSoundCloudPlaylists,
  loginSoundCloud,
  loginSoundCloudWithToken,
  logoutSoundCloud,
  onSoundCloudStatusChange,
  resolveSoundCloudStream,
  restoreSoundCloudCredentials,
  searchSoundCloudTrack,
  searchSoundCloudTracks,
  syncSoundCloudLike,
  syncSoundCloudLikeBatch
} from './soundcloudAuth'
import {
  cancelOfflineDownloadBatch,
  clearOfflineCache,
  deleteOfflineTrack,
  downloadPlaylistOfflineBatch,
  downloadTrackOffline,
  findOfflineTrack,
  findOfflineTrackByMeta,
  getOfflineCacheStats,
  getOfflineFlags,
  initOfflineCache,
  legacyCacheDir,
  listOfflineTracks,
  offlineCacheDir,
  offlineCoversDir
} from './offlineCache'
import {
  hasValidImageMagicBytes,
  isAllowedAudioFile,
  isAllowedBgFile,
  isAllowedImageFile,
  isPathInsideDir,
  openSafeExternalUrl,
  resolveSafeChildPath
} from './security'
import {
  destroyDiscordRpc,
  getDiscordRpcStatus,
  initDiscordRpc,
  onDiscordRpcStatusChange,
  refreshDiscordRpcSettings,
  updateDiscordPresence
} from './discordRpc'
import {
  checkForUpdates,
  getUpdateStatus,
  initAutoUpdater,
  installUpdate,
  stopAutoUpdater
} from './updater'
import {
  createYandexPlaylistWithTracks,
  fetchYandexLikes,
  fetchYandexPlaylistTracks,
  fetchYandexStreamResponse,
  fetchYandexWaveTracks,
  getYandexStatus,
  getYandexToken,
  getStoredYandexCredentials,
  initYandexAuth,
  invalidateYandexUrl,
  listYandexPlaylists,
  loginYandex,
  logoutYandex,
  onYandexStatusChange,
  resolveYandexStreamUrl,
  restoreYandexCredentials,
  searchYandexTrack,
  searchYandexTracks,
  syncYandexLike,
  syncYandexLikeBatch
} from './yandexAuth'

if (process.platform === 'win32') {
  app.setAppUserModelId('com.wave.player')
}
app.setName('Wave')

app.commandLine.appendSwitch('disable-features', 'MediaSessionService,HardwareMediaKeyHandling')
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled')

/**
 * One-time safe migration from legacy userData folders ("Wave Player" / "wave-player")
 * into the canonical "Wave" userData directory so followed artists, playlists, likes,
 * settings, and encrypted keys are preserved seamlessly after renaming the app to "Wave".
 */
function migrateLegacyUserData(): void {
  try {
    const targetDir = app.getPath('userData')
    const targetDb = join(targetDir, 'wave.db')
    if (existsSync(targetDb)) return

    const appDataDir = app.getPath('appData')
    const legacyCandidates = ['Wave Player', 'wave-player']
      .map((name) => join(appDataDir, name))
      .filter((dir) => dir.toLowerCase() !== targetDir.toLowerCase() && existsSync(join(dir, 'wave.db')))
      .sort((a, b) => {
        try {
          return statSync(join(b, 'wave.db')).mtimeMs - statSync(join(a, 'wave.db')).mtimeMs
        } catch {
          return 0
        }
      })

    const sourceDir = legacyCandidates[0]
    if (!sourceDir) return

    if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true })
    const itemsToCopy = [
      'wave.db',
      'wave.db-wal',
      'wave.db-shm',
      'ai-dj-key.bin',
      'spotify-auth.bin',
      'yandex-auth.bin',
      'soundcloud-auth.bin',
      'playlist_covers',
      'custom_bg',
      'covers',
      'offline_cache'
    ]
    for (const item of itemsToCopy) {
      const src = join(sourceDir, item)
      const dest = join(targetDir, item)
      if (!existsSync(src) || existsSync(dest)) continue
      try {
        cpSync(src, dest, { recursive: true, force: false, errorOnExist: false })
      } catch {
        /* ignore individual locked/missing file */
      }
    }
  } catch {
    /* migration is best-effort and must never block startup */
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'wave',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true }
  }
])

let win: BrowserWindow | null = null
let miniWin: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let lastMiniState: MiniPlayerState | null = null
let miniBounds: { x: number; y: number } | null = null
let waveSupabaseAccessToken: string | null = null

const ALLOWED_EXTERNAL_HOSTS = [
  't.me',
  'telegram.me',
  'boosty.to',
  'donationalerts.com',
  'ko-fi.com',
  'github.com',
  'discord.com',
  'soundcloud.com',
  'aistudio.google.com',
  'console.groq.com',
  'platform.openai.com',
  'openrouter.ai'
] as const

function lockWindowNavigation(bw: BrowserWindow): void {
  const allowedDevOrigin = process.env['ELECTRON_RENDERER_URL']
    ? new URL(process.env['ELECTRON_RENDERER_URL']).origin
    : null
  const allowedProdUrl = pathToFileURL(join(__dirname, '../renderer/index.html')).href

  bw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  bw.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      if (allowedDevOrigin) {
        if (new URL(targetUrl).origin === allowedDevOrigin) return
      } else if (targetUrl === allowedProdUrl || targetUrl.startsWith(`${allowedProdUrl}?`) || targetUrl.startsWith(`${allowedProdUrl}#`)) {
        return
      }
    } catch {
      /* block malformed URL */
    }
    event.preventDefault()
  })
}

/**
 * Prevents the renderer process from injecting arbitrary `source: 'local'` filesystem paths into SQLite.
 * Only local tracks already indexed by the Main Process scanner are allowed to pass through.
 */
function sanitizeRendererTracks(tracks: Track[]): Track[] {
  const safe: Track[] = []
  for (const t of Array.isArray(tracks) ? tracks : []) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id.trim()) continue
    if (t.source === 'local') {
      const existing = getTrack(t.id)
      if (!existing || existing.source !== 'local') continue
      safe.push({ ...t, source: 'local', ref: existing.ref })
      continue
    }
    safe.push(t)
  }
  return safe
}

async function assertTelegramAccessUnlocked(): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Для подключения музыкальных сервисов требуется настроенный Wave Cloud (Supabase)')
  }
  const token = waveSupabaseAccessToken?.trim()
  if (!token) {
    throw new Error('Сначала войдите в аккаунт Wave Player и подтвердите подписку на Telegram-канал @aidiotq')
  }

  // 1. Verify authentic Supabase JWT session via /auth/v1/user
  const userRes = await net.fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: SUPABASE_ANON_KEY
    },
    signal: AbortSignal.timeout(10000)
  })
  if (!userRes.ok) {
    if (userRes.status === 401 || userRes.status === 403) waveSupabaseAccessToken = null
    throw new Error('Сессия Wave Player недействительна — войдите в аккаунт снова')
  }
  const userJson = (await userRes.json()) as { id?: string }
  const userId = userJson?.id?.trim()
  if (!userId) {
    throw new Error('Не удалось подтвердить пользователя Wave Player')
  }

  // 2. Verify server-controlled profiles.tg_subscribed === true directly from Supabase
  const profRes = await net.fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=tg_subscribed`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(10000)
    }
  )
  if (!profRes.ok) {
    throw new Error('Не удалось проверить статус подписки на @aidiotq — проверьте подключение к сети')
  }
  const rows = (await profRes.json()) as { tg_subscribed?: boolean }[]
  if (rows?.[0]?.tg_subscribed !== true) {
    throw new Error('Подписка на Telegram-канал @aidiotq не подтверждена. Пройдите проверку через @wavesecur_bot')
  }
}

const CUSTOM_BG_MAX_BYTES = 30 * 1024 * 1024 // 30 MB limit for custom GIF/image backgrounds
const PLAYLIST_COVER_MAX_BYTES = 10 * 1024 * 1024 // 10 MB limit for custom playlist covers
const approvedPlaylistCoverPaths = new Set<string>()

function customBgDir(): string {
  const dir = join(app.getPath('userData'), 'custom_bg')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function playlistCoversDir(): string {
  const dir = join(app.getPath('userData'), 'playlist_covers')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function removePlaylistCoverFiles(playlistId: number): void {
  const dir = playlistCoversDir()
  const prefix = `pl_${playlistId}_`
  try {
    for (const entry of readdirSync(dir)) {
      if (!entry.startsWith(prefix)) continue
      const target = resolveSafeChildPath(dir, entry)
      if (target && isPathInsideDir(target, dir) && existsSync(target)) {
        try {
          unlinkSync(target)
        } catch {
          /* ignore locked file */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

function clearCustomBgFiles(): void {
  const dir = customBgDir()
  try {
    for (const entry of readdirSync(dir)) {
      const target = resolveSafeChildPath(dir, entry)
      if (target && isPathInsideDir(target, dir) && existsSync(target)) {
        try {
          unlinkSync(target)
        } catch {
          /* ignore locked file */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

function iconPath(): string | undefined {
  if (process.platform === 'win32') {
    const ico = app.isPackaged
      ? join(process.resourcesPath, 'icon.ico')
      : join(app.getAppPath(), 'build', 'icon.ico')
    if (existsSync(ico)) return ico
  }
  const p = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', 'icon.png')
  return existsSync(p) ? p : undefined
}

function closeMiniPlayer(restoreMain = true): void {
  const mw = miniWin
  miniWin = null
  if (mw && !mw.isDestroyed()) {
    mw.removeAllListeners('closed')
    mw.close()
  }
  win?.webContents.send('mini:open', false)
  if (restoreMain) showMainWindow()
}

function showMainWindow(): void {
  if (miniWin && !miniWin.isDestroyed()) {
    const mw = miniWin
    miniWin = null
    mw.removeAllListeners('closed')
    mw.close()
    win?.webContents.send('mini:open', false)
  }
  if (!win || win.isDestroyed()) {
    createWindow()
  }
  if (!win) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.moveTop()
  if (process.platform === 'win32') {
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
  } else {
    app.focus({ steal: true })
    win.focus()
  }
}

function openMiniPlayer(): void {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.show()
    miniWin.focus()
    win?.hide()
    win?.webContents.send('mini:open', true)
    return
  }

  const wa = screen.getPrimaryDisplay().workArea
  const width = 328
  const height = 116
  const x = miniBounds?.x ?? Math.max(wa.x + 12, wa.x + wa.width - width - 20)
  const y = miniBounds?.y ?? Math.max(wa.y + 12, wa.y + wa.height - height - 20)

  miniWin = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: width,
    maxWidth: width,
    minHeight: height,
    maxHeight: height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    icon: iconPath(),
    title: 'Wave Mini',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false
    }
  })

  miniWin.setMenuBarVisibility(false)
  lockWindowNavigation(miniWin)
  miniWin.setAlwaysOnTop(true, 'floating')
  try {
    miniWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  } catch {
    /* ignore on unsupported OS */
  }

  miniWin.on('move', () => {
    if (miniWin && !miniWin.isDestroyed()) {
      const b = miniWin.getBounds()
      miniBounds = { x: b.x, y: b.y }
    }
  })
  miniWin.webContents.on('did-finish-load', () => {
    if (lastMiniState && miniWin && !miniWin.isDestroyed()) {
      miniWin.webContents.send('mini:state', lastMiniState)
    }
  })
  miniWin.on('closed', () => {
    miniWin = null
    win?.webContents.send('mini:open', false)
    if (!isQuitting && win && !win.isDestroyed() && !win.isVisible()) {
      showMainWindow()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    const base = process.env['ELECTRON_RENDERER_URL']
    const sep = base.includes('?') ? '&' : '?'
    void miniWin.loadURL(`${base}${sep}mini=1`)
  } else {
    void miniWin.loadFile(join(__dirname, '../renderer/index.html'), { query: { mini: '1' } })
  }

  win?.hide()
  win?.webContents.send('mini:open', true)
}

function createTray(): void {
  const p = iconPath()
  const img = p ? nativeImage.createFromPath(p).resize({ width: 16, height: 16 }) : nativeImage.createEmpty()
  tray = new Tray(img)
  tray.setToolTip('Wave')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Показать Wave', click: () => showMainWindow() },
      { label: 'Мини-плеер поверх окон', click: () => openMiniPlayer() },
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
    title: 'Wave',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false
    }
  })
  win.setMenuBarVisibility(false)
  lockWindowNavigation(win)
  win.on('maximize', () => win?.webContents.send('win:maximized', true))
  win.on('unmaximize', () => win?.webContents.send('win:maximized', false))
  win.on('minimize', () => win?.webContents.send('win:hidden', true))
  win.on('hide', () => win?.webContents.send('win:hidden', true))
  win.on('restore', () => win?.webContents.send('win:hidden', false))
  win.on('show', () => win?.webContents.send('win:hidden', false))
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
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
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

function registerSecurityHeaders(): void {
  const prodCsp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' wave: https: data: blob:",
    "media-src 'self' wave: blob: data: https:",
    "connect-src 'self' wave: blob: https://*.supabase.co wss://*.supabase.co https://*.peerjs.com wss://*.peerjs.com https://api.deezer.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isAppDoc = details.resourceType === 'mainFrame' && details.url.startsWith('file://')
    if (!isAppDoc) {
      callback({ cancel: false })
      return
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [prodCsp],
        'X-Content-Type-Options': ['nosniff']
      }
    })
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
        const rawName = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
        const safeCover = resolveSafeChildPath(coversDir(), rawName)
        if (!safeCover || !isAllowedImageFile(safeCover)) return new Response('forbidden', { status: 403 })
        return serveFile(safeCover, req)
      }
      if (u.hostname === 'offline-cover') {
        const rawName = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
        const safeCover = resolveSafeChildPath(offlineCoversDir(), rawName)
        if (!safeCover || !isAllowedImageFile(safeCover)) return new Response('forbidden', { status: 403 })
        return serveFile(safeCover, req)
      }
      if (u.hostname === 'custom-bg') {
        const rawName = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
        const safeBg = resolveSafeChildPath(customBgDir(), rawName)
        if (!safeBg || !isAllowedBgFile(safeBg)) return new Response('forbidden', { status: 403 })
        return serveFile(safeBg, req)
      }
      if (u.hostname === 'playlist-cover') {
        const rawName = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
        const safeCover = resolveSafeChildPath(playlistCoversDir(), rawName)
        if (!safeCover || !isAllowedImageFile(safeCover)) return new Response('forbidden', { status: 403 })
        return serveFile(safeCover, req)
      }
      const id = decodeURIComponent(u.pathname.slice(1))
      // Instant offline playback priority: check offline_tracks on disk BEFORE any network call!
      const offlineHit = findOfflineTrack(id)
      if (
        offlineHit &&
        isAllowedAudioFile(offlineHit.filePath) &&
        (isPathInsideDir(offlineHit.filePath, offlineCacheDir()) ||
          isPathInsideDir(offlineHit.filePath, legacyCacheDir())) &&
        existsSync(offlineHit.filePath)
      ) {
        return serveFile(offlineHit.filePath, req)
      }
      const t = getTrack(id)
      if (!t) return new Response('not found', { status: 404 })
      if (
        t.cachedPath &&
        isAllowedAudioFile(t.cachedPath) &&
        (isPathInsideDir(t.cachedPath, offlineCacheDir()) || isPathInsideDir(t.cachedPath, legacyCacheDir())) &&
        existsSync(t.cachedPath)
      ) {
        return serveFile(t.cachedPath, req)
      }
      if (t.source === 'local') {
        if (!isAllowedAudioFile(t.ref)) return new Response('forbidden', { status: 403 })
        return serveFile(t.ref, req)
      }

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

      // 1b. Primary SoundCloud stream (progressive MP3 / HLS MPEG — works both with OAuth & public client_id) with fallback to yt-dlp
      if (t.source === 'soundcloud') {
        try {
          const r = await fetchSoundCloudStreamResponse(t.ref, rangeHdr)
          if (r.ok || r.status === 206) return withCors(r)
          invalidateSoundCloudUrl(t.ref)
        } catch {
          invalidateSoundCloudUrl(t.ref)
        }
        win?.webContents.send('track:fallback', { trackId: t.id, from: 'soundcloud', via: 'ytdlp' })
      }

      // 2. Spotify track: try connected Yandex Music (320 kbps) or SoundCloud first, then yt-dlp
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
            /* proceed to next service */
          }
        }
        if (getSoundCloudToken()) {
          try {
            const scAlt = await searchSoundCloudTrack(t.artist, t.title)
            if (scAlt) {
              const r = await fetchSoundCloudStreamResponse(scAlt.ref, rangeHdr)
              if (r.ok || r.status === 206) {
                win?.webContents.send('track:fallback', { trackId: t.id, from: 'spotify', via: 'soundcloud' })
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
    } catch {
      try {
        yt.invalidateUrl(decodeURIComponent(u.pathname.slice(1)))
      } catch {
        /* ignore malformed URI */
      }
      return new Response('stream error', { status: 502 })
    }
  })
}

function registerIpc(): void {
  const h = (name: string, fn: (...a: any[]) => unknown): void => {
    ipcMain.handle(name, (_e, ...a) => fn(...a))
  }

  h('search', async (q: string, opts?: { limit?: number; offset?: number }) => {
    const cleanQ = typeof q === 'string' ? q.trim().slice(0, 200) : ''
    if (!cleanQ) return { artists: [], deezer: [], youtube: [], hasMore: false, nextOffset: 0, total: 0 }
    const safeLimit = Math.max(10, Math.min(50, Math.round(Number(opts?.limit) || 30)))
    const safeOffset = Math.max(0, Math.min(2000, Math.round(Number(opts?.offset) || 0)))

    if (safeOffset > 0) {
      const page = await dz.searchTracksPage(cleanQ, safeLimit, safeOffset)
      return {
        artists: [],
        deezer: hydrateTracks(page.tracks),
        youtube: [],
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        total: page.total
      }
    }

    const [artists, page, youtube] = await Promise.all([
      dz.searchArtists(cleanQ, 8).catch(() => []),
      dz.searchTracksPage(cleanQ, safeLimit, 0),
      yt.searchYoutube(cleanQ)
    ])
    return {
      artists,
      deezer: hydrateTracks(page.tracks),
      youtube: hydrateTracks(youtube),
      hasMore: page.hasMore,
      nextOffset: page.nextOffset,
      total: page.total
    }
  })
  h('chart', async () => hydrateTracks(await dz.chart()))
  h('chartPlaylists', () => dz.chartPlaylists())
  h('playlistTracks', async (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return []
    return hydrateTracks(await dz.playlistTracks(cleanId))
  })
  h('upsert', (t: Track[]) => upsertTracks(sanitizeRendererTracks(t)))
  h('library', () =>
    db()
      .prepare(
        "SELECT * FROM tracks WHERE source='local' OR liked=1 OR cached_path IS NOT NULL ORDER BY added_at DESC, title"
      )
      .all()
      .map(toTrack)
  )
  h('flags', () => {
    const off = getOfflineFlags()
    return {
      liked: (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id),
      cached: off.ids,
      offlineKeys: off.keys
    }
  })
  h('toggleLike', async (t: Track) => {
    const safeTrack = sanitizeRendererTracks([t])[0]
    if (!safeTrack) return false
    upsertTracks([safeTrack])
    const cur = db().prepare('SELECT liked FROM tracks WHERE id=?').get(safeTrack.id) as { liked: number }
    const next = cur.liked ? 0 : 1
    db().prepare('UPDATE tracks SET liked=? WHERE id=?').run(next, safeTrack.id)
    if (next) void applyEvent(getTrack(safeTrack.id) ?? safeTrack, 'like')
    const crossSync = getSettings().crossSyncLikes
    // Always sync native service; if Cross-Sync bridge is enabled, sync to BOTH connected services!
    if (safeTrack.source === 'yandex' || (crossSync && getYandexToken())) {
      void (async () => {
        const ymId =
          safeTrack.source === 'yandex' ? safeTrack.ref : (await searchYandexTrack(safeTrack.artist, safeTrack.title))?.id
        if (ymId) await syncYandexLike(ymId, !!next)
      })()
    }
    // Always sync like/unlike to Spotify when user is signed in to Spotify (uses spotifyId or searches track+artist)
    if (getSpotifyStatus().connected) {
      void syncSpotifyLike(safeTrack, !!next)
    }
    // Sync like/unlike to SoundCloud when track is from SoundCloud or Cross-Sync bridge is enabled
    if (safeTrack.source === 'soundcloud' || (crossSync && getSoundCloudToken())) {
      if (getSoundCloudToken()) void syncSoundCloudLike(safeTrack, !!next)
    }
    return !!next
  })
  h('likeAll', (tracks: Track[]) => {
    const safeTracks = sanitizeRendererTracks(tracks)
    const ymIds = safeTracks.filter((t) => t.source === 'yandex').map((t) => t.ref)
    if (ymIds.length) void syncYandexLikeBatch(ymIds)
    if (getSpotifyStatus().connected) void syncSpotifyLikeBatch(safeTracks)
    if (getSoundCloudToken()) {
      const scTracks = safeTracks.filter((t) => t.source === 'soundcloud')
      if (scTracks.length) void syncSoundCloudLikeBatch(scTracks)
    }
    return likeTracksBatch(safeTracks)
  })
  h('record', async (id: string, listened: number, duration: number, event: PlayEvent) => {
    const cleanId = typeof id === 'string' ? id.trim().slice(0, 200) : ''
    if (!cleanId) return
    const safeListened = Number.isFinite(Number(listened)) ? Math.max(0, Number(listened)) : 0
    const safeDuration = Number.isFinite(Number(duration)) ? Math.max(0, Number(duration)) : 0
    db()
      .prepare('INSERT INTO play_history(track_id,played_at,listened,duration,event) VALUES(?,?,?,?,?)')
      .run(cleanId, Date.now(), safeListened, safeDuration, typeof event === 'string' ? event.slice(0, 32) : 'partial')
    const t = getTrack(cleanId)
    if (t) {
      recordDjPlayedTrack(t.artist, t.title)
      if (event !== 'partial') await applyEvent(t, event)
    }
  })
  h('waveNext', (count: number, exclude: string[], source?: WaveSource, mix?: SuperWaveMix, opts?: WaveOptions) => {
    const safeCount = Math.max(1, Math.min(30, Math.round(Number(count) || 9)))
    const safeExclude = (Array.isArray(exclude) ? exclude : [])
      .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200)
      .slice(0, 500)
    return waveNext(safeCount, safeExclude, source, mix, opts)
  })
  h('listWaveBlacklist', () => listWaveBlacklist())
  h('addWaveBlacklist', (entityType: BlacklistEntityType, entityKey: string, displayName: string) => {
    const safeType: BlacklistEntityType = entityType === 'artist' ? 'artist' : 'track'
    return addWaveBlacklist(safeType, String(entityKey ?? '').slice(0, 200), String(displayName ?? '').slice(0, 200))
  })
  h('removeWaveBlacklist', (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (cleanId > 0) removeWaveBlacklist(cleanId)
  })
  h('dj:save-key', (apiKey: string) => {
    const raw = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (raw.length > 512) throw new Error('API-ключ превышает допустимую длину')
    return setDjApiKey(raw)
  })
  h('dj:test-key', (req?: DjKeyTestRequest) => testDjApiKey(req))
  h('dj:list-models', (req?: DjListModelsRequest) => listDjModels(req))
  h('dj:chat', async (req: DjChatRequest): Promise<DjChatIpcResult> => {
    try {
      const data = await runDjChat(req)
      return { ok: true, ...data }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err || 'Не удалось получить ответ от AI Диджея')
      if (err instanceof WaveBuiltinLimitError) {
        return {
          ok: false,
          error: message,
          limitExceeded: true,
          openSettingsCta: true,
          remainingRequests: 0
        }
      }
      return { ok: false, error: message }
    }
  })
  h('dj:generate-album', async (req: DjAlbumRequest): Promise<DjAlbumIpcResult> => {
    try {
      const data = await generateDjAlbum(req)
      return { ok: true, ...data }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err || 'Не удалось собрать DJ-альбом')
      if (err instanceof WaveBuiltinLimitError) {
        return {
          ok: false,
          error: message,
          limitExceeded: true,
          openSettingsCta: true,
          remainingRequests: 0
        }
      }
      return { ok: false, error: message }
    }
  })
  h('dj:speak', (req: DjSpeechRequest) => generateDjSpeech(req))
  h('dj:tts', (text: string, persona?: DjPersona) => synthesizeDjTts(typeof text === 'string' ? text : '', persona))
  h('tts:synthesize', (req: TtsSynthesizeRequest) => {
    if (!req || typeof req !== 'object') {
      return { ok: false, audio: null, audioDataUrl: null, error: 'Некорректные параметры синтеза речи' }
    }
    return synthesizeEdgeTts({
      text: typeof req.text === 'string' ? req.text.slice(0, 2000) : '',
      voice: typeof req.voice === 'string' ? req.voice.slice(0, 64) : undefined,
      rate: typeof req.rate === 'string' ? req.rate.slice(0, 16) : undefined
    })
  })
  h('dj:record-played', (track: { artist?: string; title?: string }) => {
    if (track && typeof track === 'object') {
      recordDjPlayedTrack(String(track.artist || ''), String(track.title || ''))
    }
  })
  h('prefetch', async (t: Track) => {
    const safeTrack = sanitizeRendererTracks([t])[0]
    if (!safeTrack) return false
    upsertTracks([safeTrack])
    const saved = getTrack(safeTrack.id)
    if (!saved) return false
    if (saved.source === 'local' || findOfflineTrack(saved) || (saved.cachedPath && existsSync(saved.cachedPath))) {
      return true
    }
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
      if (saved.source === 'soundcloud') {
        try {
          await resolveSoundCloudStream(saved.ref)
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
  h('getSettings', () => {
    const cur = getSettings()
    if (cur.customBgFile) {
      const safeBg = resolveSafeChildPath(customBgDir(), cur.customBgFile)
      if (!safeBg || !existsSync(safeBg)) {
        return updateSettings({ customBgFile: '', customBgEnabled: false, customBgVersion: 0 })
      }
    }
    return cur
  })
  h('updateSettings', (patch: Partial<AppSettings>) => {
    const next = updateSettings(patch)
    if (patch.discordRpcEnabled !== undefined) {
      void refreshDiscordRpcSettings()
    }
    return next
  })
  h('bg:select-file', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Выберите GIF или изображение для фона',
      properties: ['openFile'],
      filters: [{ name: 'GIF и изображения (GIF, WebP, PNG, JPG)', extensions: ['gif', 'webp', 'png', 'jpg', 'jpeg'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const srcPath = r.filePaths[0]
    const ext = extname(srcPath).toLowerCase()
    if (!isAllowedBgFile(srcPath) || !hasValidImageMagicBytes(srcPath, true)) {
      throw new Error('Поддерживаются только корректные файлы GIF, WebP, PNG, JPG и JPEG')
    }
    const sizeBytes = statSync(srcPath).size
    if (sizeBytes > CUSTOM_BG_MAX_BYTES) {
      const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1)
      throw new Error(`Файл слишком большой (${sizeMb} МБ). Максимальный размер — 30 МБ`)
    }
    const fixedName = `background${ext}`
    const destPath = resolveSafeChildPath(customBgDir(), fixedName)
    if (!destPath) {
      throw new Error('Некорректный путь сохранения фона')
    }
    clearCustomBgFiles()
    copyFileSync(srcPath, destPath)
    const version = Date.now()
    const settings = updateSettings({
      customBgEnabled: true,
      newYearThemeEnabled: false,
      customBgFile: fixedName,
      customBgVersion: version
    })
    return {
      fileName: fixedName,
      url: `wave://custom-bg/${encodeURIComponent(fixedName)}?v=${version}`,
      sizeBytes,
      version,
      settings
    }
  })
  h('bg:clear-file', () => {
    clearCustomBgFiles()
    updateSettings({
      customBgEnabled: false,
      customBgFile: '',
      customBgVersion: 0
    })
    return { ok: true }
  })
  h('downloadPlaylist', (tracks: Track[], title: string, quality: AudioQuality) =>
    downloadPlaylistOfflineBatch(sanitizeRendererTracks(tracks), title, quality, (p) =>
      win?.webContents.send('download:progress', p)
    )
  )
  h('cancelDownloadPlaylist', () => cancelOfflineDownloadBatch())
  h('listOfflineTracks', () => listOfflineTracks())
  h('deleteOfflineTrack', (trackKeyOrId: string) => deleteOfflineTrack(trackKeyOrId))
  h('getOfflineCacheStats', () => getOfflineCacheStats())
  h('clearOfflineCache', () => clearOfflineCache())
  h('openOfflineCacheFolder', async () => {
    await shell.openPath(offlineCacheDir())
  })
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
  h('localPlaylistTracks', (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return []
    return getLocalPlaylistTracks(cleanId)
  })
  h('createLocalPlaylist', (title: string, tracks: Track[], description = '') => {
    const safeTracks = sanitizeRendererTracks(Array.isArray(tracks) ? tracks : [])
    const cleanTitle = (typeof title === 'string' ? title : '').trim().slice(0, 80) || 'Мой плейлист'
    const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 250) : ''
    return saveLocalPlaylist(cleanTitle, safeTracks, 'local', cleanDesc)
  })
  h('playlists:pick-cover', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Выберите обложку плейлиста',
      properties: ['openFile'],
      filters: [{ name: 'Изображения (PNG, JPG, WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const srcPath = r.filePaths[0]
    if (!isAllowedImageFile(srcPath) || !hasValidImageMagicBytes(srcPath, false)) {
      throw new Error('Поддерживаются только корректные изображения PNG, JPG и WebP')
    }
    const sizeBytes = statSync(srcPath).size
    if (sizeBytes > PLAYLIST_COVER_MAX_BYTES) {
      const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1)
      throw new Error(`Файл обложки слишком большой (${sizeMb} МБ). Максимум — 10 МБ`)
    }
    let previewDataUrl = ''
    try {
      const img = nativeImage.createFromPath(srcPath)
      if (!img.isEmpty()) {
        previewDataUrl = img.resize({ width: 320 }).toDataURL()
      }
    } catch {
      /* fallback to base64 */
    }
    if (!previewDataUrl) {
      const mime = MIME[extname(srcPath).toLowerCase()] ?? 'image/png'
      previewDataUrl = `data:${mime};base64,${readFileSync(srcPath).toString('base64')}`
    }
    const resolvedCoverPath = resolve(srcPath)
    approvedPlaylistCoverPaths.add(resolvedCoverPath)
    if (approvedPlaylistCoverPaths.size > 32) {
      const oldest = approvedPlaylistCoverPaths.values().next().value
      if (oldest) approvedPlaylistCoverPaths.delete(oldest)
    }
    return {
      filePath: resolvedCoverPath,
      fileName: basename(resolvedCoverPath),
      sizeBytes,
      previewDataUrl
    }
  })
  h('playlists:update', (id: number, payload: UpdatePlaylistPayload) => {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Некорректные данные для обновления плейлиста')
    }
    const cleanId = Math.round(Number(id) || 0)
    const existing = getLocalPlaylistById(cleanId)
    if (!existing) {
      throw new Error('Плейлист не найден или защищён от редактирования')
    }
    const cleanName = String(payload?.name ?? '').trim()
    if (!cleanName) {
      throw new Error('Название плейлиста не может быть пустым')
    }
    const safeName = cleanName.slice(0, 80)
    const safeDesc = String(payload?.description ?? '').trim().slice(0, 250)

    let nextCover: string | undefined = undefined
    if (payload?.resetCover === true || payload?.coverPath === null) {
      removePlaylistCoverFiles(cleanId)
      const tracks = getLocalPlaylistTracks(cleanId)
      nextCover = tracks.find((t) => t.cover)?.cover ?? ''
    } else if (typeof payload?.coverPath === 'string' && payload.coverPath.trim()) {
      const rawCoverPath = payload.coverPath.trim()
      if (rawCoverPath.includes('\0') || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rawCoverPath)) {
        throw new Error('Некорректный путь к файлу обложки')
      }
      const srcPath = resolve(rawCoverPath)
      if (!approvedPlaylistCoverPaths.has(srcPath)) {
        throw new Error('Файл обложки должен быть выбран через системный диалог выбора файла')
      }
      if (!isAllowedImageFile(srcPath)) {
        throw new Error('Поддерживаются только изображения PNG, JPG и WebP')
      }
      if (!existsSync(srcPath)) {
        throw new Error('Выбранный файл обложки не найден')
      }
      if (!hasValidImageMagicBytes(srcPath, false)) {
        throw new Error('Файл не является корректным изображением PNG, JPG или WebP')
      }
      const sizeBytes = statSync(srcPath).size
      if (sizeBytes > PLAYLIST_COVER_MAX_BYTES) {
        const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1)
        throw new Error(`Файл обложки слишком большой (${sizeMb} МБ). Максимум — 10 МБ`)
      }
      const ext = extname(srcPath).toLowerCase()
      const fileName = `pl_${cleanId}_${Date.now()}${ext}`
      const destPath = resolveSafeChildPath(playlistCoversDir(), fileName)
      if (!destPath || !isPathInsideDir(destPath, playlistCoversDir())) {
        throw new Error('Некорректный путь сохранения обложки')
      }
      removePlaylistCoverFiles(cleanId)
      copyFileSync(srcPath, destPath)
      approvedPlaylistCoverPaths.delete(srcPath)
      nextCover = `wave://playlist-cover/${encodeURIComponent(fileName)}`
    }

    const updated = updateLocalPlaylist(cleanId, {
      title: safeName,
      description: safeDesc,
      cover: nextCover
    })
    if (!updated) {
      throw new Error('Не удалось обновить плейлист')
    }
    return updated
  })
  const handleDeletePlaylist = (id: number): void => {
    const cleanId = Math.round(Number(id) || 0)
    if (cleanId <= 0) {
      throw new Error('Системный плейлист нельзя удалить')
    }
    removePlaylistCoverFiles(cleanId)
    deleteLocalPlaylist(cleanId)
  }
  h('playlists:delete', handleDeletePlaylist)
  h('deleteLocalPlaylist', handleDeletePlaylist)
  h('playlists:remove-track', (playlistId: number, trackId: string) => {
    const cleanId = Math.round(Number(playlistId) || 0)
    const cleanTrackId = String(trackId ?? '').trim()
    if (cleanId <= 0 || !cleanTrackId) {
      throw new Error('Некорректные параметры удаления трека из плейлиста')
    }
    return removeTrackFromLocalPlaylist(cleanId, cleanTrackId)
  })
  h('radio:generate', async (seedTrack: Track, opts?: { refresh?: boolean }) => {
    const safeSeed = sanitizeRendererTracks([seedTrack])[0]
    if (!safeSeed) throw new Error('Некорректный трек для генерации радио')
    return generateTrackRadio(safeSeed, opts)
  })
  h('radio:generate-artist', async (artist: ArtistSummary) => {
    if (!artist || typeof artist !== 'object' || !artist.name) {
      throw new Error('Некорректный исполнитель для генерации радио')
    }
    return generateArtistRadio({
      id: Number(artist.id) || 0,
      name: String(artist.name).trim(),
      picture: String(artist.picture || '').trim(),
      fans: Number(artist.fans) || 0
    })
  })
  h('artist:get-page', async (ref: { artistId?: number; artistName?: string }) => {
    const fallbackProviderSearch = async (artistName: string): Promise<Track[]> => {
      const clean = artistName.trim()
      if (!clean) return []
      const collected: Track[] = []
      const seenIds = new Set<string>()
      const addMatched = (candidates: Track[], allowTitleMatch = false): void => {
        for (const tr of candidates) {
          if (!tr?.id || seenIds.has(tr.id)) continue
          if (dz.doesTrackMatchArtist(tr, null, clean, allowTitleMatch)) {
            seenIds.add(tr.id)
            collected.push(tr)
          }
        }
      }

      if (getYandexToken()) {
        const ymHits = await searchYandexTracks(clean, '', 25).catch(() => [])
        addMatched(ymHits, false)
      }
      if (collected.length < 5 && getSpotifyStatus().connected) {
        const spHits = await searchSpotifyTracks(clean, '', 25).catch(() => [])
        addMatched(spHits, false)
      }
      if (collected.length < 5 && getSoundCloudToken()) {
        const scHits = await searchSoundCloudTracks(clean, '', 25).catch(() => [])
        addMatched(scHits, false)
      }
      if (collected.length < 5) {
        const ytHits = await yt.searchYoutube(clean).catch(() => [])
        addMatched(ytHits, true)
      }
      return collected
    }

    const safeArtistId =
      ref?.artistId !== undefined && Number.isSafeInteger(Math.round(Number(ref.artistId))) && Math.round(Number(ref.artistId)) > 0
        ? Math.round(Number(ref.artistId))
        : undefined
    const safeArtistName = typeof ref?.artistName === 'string' ? ref.artistName.trim().slice(0, 160) : undefined
    const data = await dz.fetchArtistPage({ artistId: safeArtistId, artistName: safeArtistName }, fallbackProviderSearch)
    if (!data) return null
    return {
      artist: data.artist,
      topTracks: hydrateTracks(data.topTracks),
      relatedArtists: data.relatedArtists
    }
  })
  h('artists:get-followed', () => listFollowedArtists())
  h('artists:follow', (artist: ArtistSummary | { id?: string | number; name: string; picture?: string; pictureUrl?: string; fans?: number }) =>
    followArtist(artist)
  )
  h('artists:unfollow', (artistId: string | number) => unfollowArtist(artistId))
  h('artist:list-followed', () => listFollowedArtists())
  h('artist:follow', (artist: ArtistSummary | { id?: string | number; name: string; picture?: string; pictureUrl?: string; fans?: number }) =>
    followArtist(artist)
  )
  h('artist:unfollow', (artistId: string | number) => unfollowArtist(artistId))
  h('radio:list-recent', (limit = 6) => listRecentRadios(typeof limit === 'number' ? limit : 6))
  h('radio:update-recent', (station: TrackRadioStation) => {
    if (!station?.seedTrack) return listRecentRadios(6)
    const safeSeed = sanitizeRendererTracks([station.seedTrack])[0]
    const safeTracks = sanitizeRendererTracks(station.tracks ?? [])
    if (!safeSeed) return listRecentRadios(6)
    return saveRecentRadio({
      ...station,
      seedTrack: safeSeed,
      tracks: safeTracks.length ? safeTracks : [safeSeed],
      totalDurationSec: safeTracks.reduce((sum, t) => sum + Math.max(0, Number(t.duration) || 0), 0),
      updatedAt: station.updatedAt || Date.now()
    })
  })
  h('radio:save-playlist', (title: string, tracks: Track[]) => {
    const safeTracks = sanitizeRendererTracks(tracks)
    const cleanTitle = (typeof title === 'string' ? title : '').trim().slice(0, 120) || 'Track Radio'
    return saveLocalPlaylist(cleanTitle, safeTracks, 'radio')
  })
  h('lyrics', (title: string, artist: string, duration: number) => fetchLyrics(title, artist, duration))
  h('searchByLyrics', (query: string) => searchByLyrics(query))
  h('listBookmarks', (trackKey: string) => listTrackBookmarks(trackKey))
  h('listAllBookmarks', () => listAllTrackBookmarks())
  h('addBookmark', (trackKey: string, timestampSec: number, label: string) =>
    addTrackBookmark(
      String(trackKey ?? '').slice(0, 240),
      Number.isFinite(Number(timestampSec)) ? Number(timestampSec) : 0,
      String(label ?? '').slice(0, 80)
    )
  )
  h('deleteBookmark', (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (cleanId > 0) deleteTrackBookmark(cleanId)
  })
  h('mergeCloudBookmarks', (items: CloudBookmarkInput[]) => mergeCloudBookmarks(items))
  h('setCompact', (enabled: boolean) => {
    if (enabled) openMiniPlayer()
    else closeMiniPlayer(true)
  })
  h('openMiniPlayer', () => openMiniPlayer())
  h('closeMiniPlayer', (restoreMain = true) => closeMiniPlayer(restoreMain))
  h('miniGetState', () => lastMiniState)
  ipcMain.on('mini:state', (_e, state: MiniPlayerState) => {
    lastMiniState = state
    if (miniWin && !miniWin.isDestroyed()) {
      miniWin.webContents.send('mini:state', state)
    }
  })
  h('miniSendCommand', (cmd: MiniPlayerCommand) => {
    if (cmd.type === 'restore') {
      closeMiniPlayer(true)
      return
    }
    win?.webContents.send('mini:command', cmd)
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
    const safeTrack = sanitizeRendererTracks([t])[0]
    if (!safeTrack) return false
    const res = await downloadTrackOffline(safeTrack, getSettings().yandexQuality)
    return Boolean(res)
  })
  h('scanFolder', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Выберите папку с музыкой' })
    if (r.canceled || !r.filePaths[0]) return null
    const added = await scanFolder(r.filePaths[0], (n) => win?.webContents.send('scan:progress', n))
    return { added }
  })
  h('history', (limit: number) => {
    const safeLimit = Math.max(1, Math.min(500, Math.round(Number(limit) || 20)))
    return db()
      .prepare(
        `SELECT t.* FROM tracks t JOIN (
           SELECT track_id, MAX(played_at) m FROM play_history GROUP BY track_id ORDER BY m DESC LIMIT ?
         ) h ON h.track_id=t.id ORDER BY h.m DESC`
      )
      .all(safeLimit)
      .map(toTrack)
  })
  h('prefs', () =>
    db().prepare('SELECT kind,key,weight FROM user_preferences ORDER BY weight DESC LIMIT 40').all()
  )
  h('tasteSummary', () => getLocalTasteSummary())
  h('resetPrefs', () => {
    db().prepare('DELETE FROM user_preferences').run()
  })
  h('stats', () => {
    const totalTracks = (db().prepare('SELECT COUNT(*) c FROM tracks').get() as { c: number }).c
    const likedCount = (db().prepare('SELECT COUNT(*) c FROM tracks WHERE liked=1').get() as { c: number }).c
    const cachedCount = getOfflineCacheStats().trackCount
    const localCount = (db().prepare("SELECT COUNT(*) c FROM tracks WHERE source='local'").get() as { c: number }).c
    const historyCount = (db().prepare('SELECT COUNT(*) c FROM play_history').get() as { c: number }).c
    return { totalTracks, likedCount, cachedCount, localCount, historyCount }
  })
  h('openExternal', async (url: string) => {
    await openSafeExternalUrl(url, { allowedHosts: ALLOWED_EXTERNAL_HOSTS, httpsOnly: true })
  })
  h('setWaveAuthToken', (token: string | null) => {
    waveSupabaseAccessToken = typeof token === 'string' && token.trim() ? token.trim() : null
  })
  h('spotifyStatus', () => getSpotifyStatus())
  h('spotifyLogin', async () => {
    await assertTelegramAccessUnlocked()
    const st = await loginSpotify()
    // Automatically sync user's Spotify Liked Songs into local SQLite & boost user_preferences (+5 per artist)
    void fetchSpotifyLikedTracks(true).catch(() => undefined)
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
    await assertTelegramAccessUnlocked()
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
  h('soundcloudStatus', () => getSoundCloudStatus())
  h('soundcloudLogin', async () => {
    await assertTelegramAccessUnlocked()
    const st = await loginSoundCloud(win)
    void fetchSoundCloudLikes(true).catch(() => undefined)
    return st
  })
  h('soundcloudLoginWithToken', async (token: string) => {
    await assertTelegramAccessUnlocked()
    const st = await loginSoundCloudWithToken(token)
    void fetchSoundCloudLikes(true).catch(() => undefined)
    return st
  })
  h('soundcloudLogout', () => logoutSoundCloud())
  h('soundcloudPlaylists', () => listSoundCloudPlaylists())
  h('soundcloudPlaylistTracks', (id: string) => fetchSoundCloudPlaylistTracks(id))
  h('soundcloudSyncLikes', () => fetchSoundCloudLikes(true))
  h('soundcloudWave', (exclude: string[]) => fetchSoundCloudWaveTracks(10, exclude))
  h('exportServiceCredentials', (provider: IntegrationProvider): CloudIntegrationRecord | null => {
    if (provider === 'spotify') return getStoredSpotifyCredentials()
    if (provider === 'yandex') return getStoredYandexCredentials()
    if (provider === 'soundcloud') return getStoredSoundCloudCredentials()
    return null
  })
  h('exportAllServiceCredentials', (): CloudIntegrationRecord[] => {
    const list: CloudIntegrationRecord[] = []
    const sp = getStoredSpotifyCredentials()
    if (sp) list.push(sp)
    const ym = getStoredYandexCredentials()
    if (ym) list.push(ym)
    const sc = getStoredSoundCloudCredentials()
    if (sc) list.push(sc)
    return list
  })
  h('restoreCloudIntegrations', async (records: CloudIntegrationRecord[]) => {
    await assertTelegramAccessUnlocked()
    const byProvider = new Map<IntegrationProvider, CloudIntegrationRecord>()
    for (const r of Array.isArray(records) ? records : []) {
      if (r?.provider && r?.accessToken) byProvider.set(r.provider, r)
    }
    const spRec = byProvider.get('spotify')
    if (spRec) {
      await restoreSpotifyCredentials(spRec).catch(() => undefined)
      void fetchSpotifyLikedTracks(true).catch(() => undefined)
    }
    const ymRec = byProvider.get('yandex')
    if (ymRec) {
      await restoreYandexCredentials(ymRec).catch(() => undefined)
      void fetchYandexLikes(true).catch(() => undefined)
    }
    const scRec = byProvider.get('soundcloud')
    if (scRec) {
      await restoreSoundCloudCredentials(scRec).catch(() => undefined)
      void fetchSoundCloudLikes(true).catch(() => undefined)
    }
    return {
      spotify: getSpotifyStatus(),
      yandex: getYandexStatus(),
      soundcloud: getSoundCloudStatus()
    }
  })
  h('clearAllServiceSessions', () => {
    waveSupabaseAccessToken = null
    logoutSpotify()
    logoutYandex()
    logoutSoundCloud()
  })
  h('discordUpdatePresence', (payload: DiscordPresencePayload | null) => updateDiscordPresence(payload))
  h('discordStatus', () => getDiscordRpcStatus())
  h('update:check', () => checkForUpdates(true))
  h('update:install', () => installUpdate())
  h('update:get-status', () => getUpdateStatus())
  h('resolveJamTrack', async (meta: JamTrackMeta): Promise<Track | null> => {
    const title = (meta.title || '').trim()
    const artist = (meta.artist || '').trim()
    if (!title && !artist) return null

    // 0. Check offline_tracks on disk first for 0-network instant playback
    const offlineHit = findOfflineTrackByMeta(artist, title)
    if (offlineHit) {
      const existing = getTrack(offlineHit.trackId)
      if (existing) return { ...existing, cover: offlineHit.cover || existing.cover, cached: true }
      const track: Track = {
        id: offlineHit.trackId,
        title: offlineHit.title,
        artist: offlineHit.artist,
        album: offlineHit.album,
        duration: offlineHit.duration,
        cover: offlineHit.cover || meta.cover || '',
        genre: '',
        source: offlineHit.source,
        ref: offlineHit.ref,
        cached: true
      }
      return hydrateTracks([track])[0] ?? track
    }

    // 1. Check local / cached SQLite library first for zero-latency start
    const localMatch = db()
      .prepare(
        `SELECT * FROM tracks
         WHERE (source='local' OR cached_path IS NOT NULL)
           AND LOWER(title)=LOWER(?) AND LOWER(artist)=LOWER(?)
         LIMIT 1`
      )
      .get(title, artist)
    if (localMatch) return toTrack(localMatch)

    // 2. If guest is logged into Yandex Music -> resolve native 320 kbps Yandex track
    if (getYandexToken()) {
      try {
        const ym = await searchYandexTrack(artist, title)
        if (ym) {
          const track: Track = {
            id: `ym:${ym.id}`,
            title,
            artist,
            album: meta.album ?? '',
            albumId: ym.albumId,
            duration: meta.duration ?? 0,
            cover: meta.cover ?? '',
            genre: '',
            source: 'yandex',
            ref: ym.id
          }
          return hydrateTracks([track])[0] ?? track
        }
      } catch {
        /* try next engine */
      }
    }

    // 3. If guest is logged into Spotify -> preserve or look up Spotify ID (plays via fallback engine)
    if (getSpotifyStatus().connected) {
      try {
        const spId =
          meta.spotifyId || (meta.source === 'spotify' ? meta.ref : null) || (await searchSpotifyTrackId(artist, title))
        if (spId) {
          const track: Track = {
            id: `sp:${spId}`,
            title,
            artist,
            album: meta.album ?? '',
            duration: meta.duration ?? 0,
            cover: meta.cover ?? '',
            genre: '',
            source: 'spotify',
            ref: spId,
            spotifyId: spId
          }
          return hydrateTracks([track])[0] ?? track
        }
      } catch {
        /* try Deezer / YouTube */
      }
    }

    // 3b. If guest is logged into SoundCloud -> search native SoundCloud track
    if (getSoundCloudToken()) {
      try {
        const sc = await searchSoundCloudTrack(artist, title)
        if (sc) {
          if (!sc.cover && meta.cover) sc.cover = meta.cover
          return sc
        }
      } catch {
        /* try Deezer / YouTube */
      }
    }

    // 4. Deezer public search (streams via yt-dlp)
    const q = `${artist} ${title}`.trim()
    try {
      const dzRes = await dz.search(q)
      if (dzRes.length) {
        const best = dzRes[0]
        if (!best.cover && meta.cover) best.cover = meta.cover
        return hydrateTracks([best])[0] ?? best
      }
    } catch {
      /* fallback to YouTube */
    }

    // 5. Direct YouTube / yt-dlp search fallback
    try {
      const ytRes = await yt.searchYoutube(q)
      if (ytRes.length) {
        const best = ytRes[0]
        if (!best.cover && meta.cover) best.cover = meta.cover
        return hydrateTracks([best])[0] ?? best
      }
    } catch {
      /* no match */
    }

    return null
  })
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
    if (miniWin && !miniWin.isDestroyed()) {
      miniWin.removeAllListeners('closed')
      miniWin.destroy()
      miniWin = null
    }
  })
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => {
      event.preventDefault()
    })
  })
  app.whenReady().then(() => {
    migrateLegacyUserData()
    db()
    initOfflineCache()
    initSpotifyAuth()
    if (getSpotifyStatus().connected) {
      void fetchSpotifyLikedTracks(true).catch(() => undefined)
    }
    initYandexAuth()
    initSoundCloudAuth()
    if (getSoundCloudToken()) {
      void fetchSoundCloudLikes(true).catch(() => undefined)
    }
    initDiscordRpc()
    initAutoUpdater({
      send: (channel, payload) => {
        if (win && !win.isDestroyed()) {
          win.webContents.send(channel, payload)
        }
      },
      onBeforeQuitInstall: () => {
        isQuitting = true
      }
    })
    onSpotifyStatusChange((s) => win?.webContents.send('spotify:auth', s))
    onYandexStatusChange((s) => win?.webContents.send('yandex:auth', s))
    onSoundCloudStatusChange((s) => win?.webContents.send('soundcloud:auth', s))
    onDiscordRpcStatusChange((s) => win?.webContents.send('discord:status', s))
    registerSecurityHeaders()
    registerProtocol()
    registerIpc()
    createWindow()
    createTray()
    registerHotkeys()
  })
  app.on('will-quit', () => {
    stopAutoUpdater()
    stopSpotifyServer()
    void destroyDiscordRpc()
    tray?.destroy()
    tray = null
    globalShortcut.unregisterAll()
    closeDb()
  })
  app.on('window-all-closed', () => {
    if (isQuitting || !getSettings().minimizeToTray) app.quit()
  })
}
