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
import { fileURLToPath, pathToFileURL } from 'url'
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
  MiniProgressTick,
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
  addTrackMoment,
  addTrackToLocalPlaylist,
  addWaveBlacklist,
  clearWaveTasteProfile,
  closeDb,
  db,
  deleteLocalPlaylist,
  deleteTrackBookmark,
  deleteTrackMoment,
  exportLocalPlaylistsForCloud,
  exportWaveTasteProfile,
  followArtist,
  getLocalPlaylistById,
  getLocalPlaylistTracks,
  getLocalTasteSummary,
  getSettings,
  getTrack,
  hydrateTracks,
  likeTracksBatch,
  listAllTrackBookmarks,
  listAllTrackMoments,
  listFollowedArtists,
  listLikedTracks,
  listLocalPlaylists,
  listRecentRadios,
  listTrackBookmarks,
  listTrackMoments,
  listWaveBlacklist,
  mergeCloudBookmarks,
  mergeCloudLikes,
  mergeCloudMoments,
  mergeCloudPlaylists,
  mergeCloudTasteProfile,
  recordDjPlayedTrack,
  recordWaveRecentTrack,
  removeTrackFromLocalPlaylist,
  removeWaveBlacklist,
  saveLocalPlaylist,
  saveRecentRadio,
  setDjApiKey,
  toTrack,
  unfollowArtist,
  updateLocalPlaylist,
  updateSettings,
  upsertDaylistPlaylist,
  upsertTracks
} from './db'
import { authStorageGet, authStorageRemove, authStorageSet } from './authStorage'
import * as dz from './deezer'
import * as yt from './ytdlp'
import { scanFolder, coversDir } from './scanner'
import { applyBlacklistPenalty, applyEvent, moodMix, waveNext } from './recommend'
import { generateArtistRadio, generateTrackRadio } from './trackRadio'
import { importFromFile, importFromUrl, importSpotifyPersonalPlaylist } from './importer'
import { fetchLyrics, searchByLyrics } from './lyrics'
import { isCensoredVariant, matchTracks, rankGlobalSearchTracks, stripCensoredTagsForSearch } from './trackResolver'
import {
  cacheStreamEntry,
  getCachedStreamEntry,
  invalidatePrefetch,
  prefetchNextTrackUrl
} from './prefetchEngine'
import {
  generateDjAlbum,
  generateDjSpeech,
  listDjModels,
  runDjChat,
  synthesizeDjTts,
  testDjApiKey,
  WaveBuiltinLimitError
} from './aiDj'
import { runAgentTurn } from './agent/agentCloud'
import {
  getAgentHotkeyStatus,
  registerAgentHotkey,
  unregisterAgentHotkey
} from './agent/hotkeyManager'
import {
  cancelSttSession,
  ensureSttModelsDir,
  getSttStatus,
  pushSttAudioChunk,
  setSttEventEmitter,
  setSttIdleUnloadMinutes,
  startSttSession,
  stopSttSession,
  unloadSttModels
} from './agent/sttEngine'
import { getVoicePackStatus, loadVoicePackCue } from './agent/voicePackManager'
import type { AgentTtsSynthesizeRequest, AgentTurnRequest } from '../shared/agent/types'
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
  fetchSoundCloudStreamFeed,
  fetchSoundCloudStreamResponse,
  fetchSoundCloudWaveTracks,
  getSoundCloudStatus,
  getSoundCloudToken,
  getStoredSoundCloudCredentials,
  importSoundCloudLibrary,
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
  cleanupTempYtDlpCookiesFile,
  getStoredYouTubeMusicCredentials,
  getYouTubeMusicStatus,
  initYouTubeMusicAuth,
  isYouTubeMusicConnected,
  loginYouTubeMusic,
  loginYouTubeMusicWithCookie,
  logoutYouTubeMusic,
  onYouTubeMusicStatusChange,
  restoreYouTubeMusicCredentials
} from './youtubeMusicAuth'
import {
  createYouTubeMusicPlaylistWithTracks,
  fetchYouTubeMusicLikes,
  fetchYouTubeMusicPlaylistTracks,
  importYouTubeMusicLibrary,
  listYouTubeMusicPlaylists,
  resolveInnerTubeAudioUrl,
  searchInnerTubeSongsFast,
  syncYouTubeMusicLike,
  syncYouTubeMusicLikeBatch
} from './youtubeMusicApi'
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
import { APP_USER_MODEL_ID, getAppIconPath, getTrayIconImage } from './icon'
import {
  hasValidImageMagicBytes,
  isAllowedAudioFile,
  isAllowedBgFile,
  isAllowedImageFile,
  isPathInsideDir,
  isSafeHttpUrl,
  openSafeExternalUrl,
  resolveSafeChildPath
} from './security'
import {
  destroyDiscordRpc,
  getDiscordRpcStatus,
  getLastDiscordActivity,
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
  app.setAppUserModelId(APP_USER_MODEL_ID)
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
let windowHideTimer: ReturnType<typeof setTimeout> | undefined
let miniFallbackShowTimer: ReturnType<typeof setTimeout> | undefined
let lastMainWindowActive: boolean | null = null
const WINDOW_HIDDEN_THRESHOLD_MS = 5000 // Clean cache after 5 seconds in background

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

function getTrustedRendererTargets(): { devOrigin: string | null; prodPath: string } {
  let devOrigin: string | null = null
  if (process.env['ELECTRON_RENDERER_URL']) {
    try {
      devOrigin = new URL(process.env['ELECTRON_RENDERER_URL']).origin
    } catch {
      devOrigin = null
    }
  }
  const prodPath = resolve(join(__dirname, '../renderer/index.html'))
  return { devOrigin, prodPath }
}

function normalizeFsPathForCompare(p: string): string {
  const abs = resolve(p)
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

function isTrustedRendererUrl(targetUrl: string): boolean {
  if (!targetUrl) return false
  const { devOrigin, prodPath } = getTrustedRendererTargets()
  try {
    const parsed = new URL(targetUrl)
    if (devOrigin) {
      return parsed.origin === devOrigin
    }
    if (parsed.protocol !== 'file:') return false
    // Strip search/hash before converting to filesystem path (handles Windows drive case, spaces, Cyrillic, and app.asar)
    const cleanFileUrl = new URL(`${parsed.protocol}//${parsed.host}${parsed.pathname}`)
    const targetPath = fileURLToPath(cleanFileUrl)
    return normalizeFsPathForCompare(targetPath) === normalizeFsPathForCompare(prodPath)
  } catch {
    return false
  }
}

function isTrustedIpcSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  const wc = event.sender
  if (!wc || wc.isDestroyed()) return false
  const isMainOrMini =
    (win !== null && !win.isDestroyed() && wc === win.webContents) ||
    (miniWin !== null && !miniWin.isDestroyed() && wc === miniWin.webContents)
  if (!isMainOrMini) return false
  const frame = event.senderFrame
  if (!frame || frame !== wc.mainFrame) return false
  return isTrustedRendererUrl(frame.url)
}

function lockWindowNavigation(bw: BrowserWindow): void {
  bw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  bw.webContents.on('will-navigate', (event, targetUrl) => {
    if (isTrustedRendererUrl(targetUrl)) return
    event.preventDefault()
  })
  if (app.isPackaged) {
    bw.webContents.on('devtools-opened', () => {
      if (!bw.isDestroyed()) bw.webContents.closeDevTools()
    })
    bw.webContents.on('before-input-event', (event, input) => {
      if (
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && ['i', 'j', 'c'].includes(input.key.toLowerCase()))
      ) {
        event.preventDefault()
      }
    })
  }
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

function sendToMain(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, ...args)
  }
}

function sendToMini(channel: string, ...args: unknown[]): void {
  if (miniWin && !miniWin.isDestroyed() && !miniWin.webContents.isDestroyed()) {
    miniWin.webContents.send(channel, ...args)
  }
}

function computeMainWindowActive(): boolean {
  return Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused())
}

function syncMainWindowActive(explicitActive?: boolean): void {
  const active = explicitActive !== undefined ? explicitActive : computeMainWindowActive()
  if (lastMainWindowActive === active) return
  lastMainWindowActive = active
  sendToMain('win:active', active)
}

function destroyMiniWindow(): void {
  if (miniFallbackShowTimer) {
    clearTimeout(miniFallbackShowTimer)
    miniFallbackShowTimer = undefined
  }
  const mw = miniWin
  miniWin = null
  if (mw && !mw.isDestroyed()) {
    mw.removeAllListeners()
    if (!mw.webContents.isDestroyed()) {
      mw.webContents.removeAllListeners()
    }
    mw.destroy()
  }
}

function closeMiniPlayer(restoreMain = true): void {
  destroyMiniWindow()
  sendToMain('mini:open', false)
  if (restoreMain) showMainWindow()
}

function showMainWindow(): void {
  if (miniWin && !miniWin.isDestroyed()) {
    destroyMiniWindow()
    sendToMain('mini:open', false)
  }
  if (!win || win.isDestroyed()) {
    createWindow()
  }
  if (!win) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  sendToMain('win:hidden', false)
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

const MINI_WIDTH = 350
const MINI_HEIGHT = 116

function openMiniPlayer(initialState?: MiniPlayerState): void {
  if (initialState) {
    lastMiniState = { ...initialState, alwaysOnTop: true }
  }
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.show()
    miniWin.focus()
    if (lastMiniState) sendToMini('mini:state', lastMiniState)
    win?.hide()
    sendToMain('mini:open', true)
    return
  }

  const wa = screen.getPrimaryDisplay().workArea
  const x = miniBounds?.x ?? Math.max(wa.x + 12, wa.x + wa.width - MINI_WIDTH - 20)
  const y = miniBounds?.y ?? Math.max(wa.y + 12, wa.y + wa.height - MINI_HEIGHT - 20)

  const mw = new BrowserWindow({
    width: MINI_WIDTH,
    height: MINI_HEIGHT,
    x,
    y,
    minWidth: MINI_WIDTH,
    maxWidth: MINI_WIDTH,
    minHeight: MINI_HEIGHT,
    maxHeight: MINI_HEIGHT,
    show: false,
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
    icon: getAppIconPath(),
    title: 'Wave Mini',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      backgroundThrottling: true
    }
  })
  miniWin = mw

  mw.setMenuBarVisibility(false)
  lockWindowNavigation(mw)
  mw.setAlwaysOnTop(true, 'floating')
  try {
    mw.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  } catch {
    /* ignore on unsupported OS */
  }

  let shown = false
  const revealMini = (): void => {
    if (miniFallbackShowTimer) {
      clearTimeout(miniFallbackShowTimer)
      miniFallbackShowTimer = undefined
    }
    if (shown || mw.isDestroyed()) return
    shown = true
    mw.show()
    mw.focus()
  }
  mw.once('ready-to-show', revealMini)
  if (miniFallbackShowTimer) clearTimeout(miniFallbackShowTimer)
  miniFallbackShowTimer = setTimeout(revealMini, 700)

  mw.on('move', () => {
    if (!mw.isDestroyed()) {
      const b = mw.getBounds()
      miniBounds = { x: b.x, y: b.y }
    }
  })
  mw.webContents.once('did-finish-load', () => {
    if (lastMiniState) {
      sendToMini('mini:state', lastMiniState)
    }
    sendToMain('mini:open', true)
  })
  mw.on('closed', () => {
    if (miniFallbackShowTimer) {
      clearTimeout(miniFallbackShowTimer)
      miniFallbackShowTimer = undefined
    }
    if (miniWin === mw) miniWin = null
    sendToMain('mini:open', false)
    if (!isQuitting && win && !win.isDestroyed() && !win.isVisible()) {
      showMainWindow()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    const base = process.env['ELECTRON_RENDERER_URL']
    const sep = base.includes('?') ? '&' : '?'
    void mw.loadURL(`${base}${sep}mini=1`)
  } else {
    void mw.loadFile(join(__dirname, '../renderer/index.html'), { query: { mini: '1' } })
  }

  win?.hide()
  sendToMain('mini:open', true)
}

function createTray(): void {
  const img = getTrayIconImage()
  tray = new Tray(img)
  tray.setToolTip('Wave')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Показать Wave', click: () => showMainWindow() },
      { label: 'Мини-плеер поверх окон', click: () => openMiniPlayer() },
      { type: 'separator' },
      { label: 'Пауза / Воспроизвести', click: () => sendToMain('media', 'play-pause') },
      { label: 'Следующий трек', click: () => sendToMain('media', 'next') },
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
    icon: getAppIconPath(),
    title: 'Wave',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false
    }
  })
  win.setMenuBarVisibility(false)
  lockWindowNavigation(win)
  lastMainWindowActive = null

  // Track window hidden & focus state for cache cleanup and CPU/GPU render auto-pause
  win.on('focus', () => {
    syncMainWindowActive(Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()))
  })
  win.on('blur', () => {
    syncMainWindowActive(false)
  })
  win.on('maximize', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = undefined
    win?.webContents.send('win:maximized', true)
    win?.webContents.send('win:hidden', false)
    syncMainWindowActive()
  })
  win.on('unmaximize', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = undefined
    win?.webContents.send('win:maximized', false)
    win?.webContents.send('win:hidden', false)
    syncMainWindowActive()
  })
  win.on('minimize', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = setTimeout(() => {
      // Safely clear non-essential caches after 5 seconds in background
      try {
        const settings = getSettings()
        if (settings.suspendGraphicsInBackground) {
          session.defaultSession.clearCache().catch(() => undefined)
        }
      } catch {
        /* ignore */
      }
    }, WINDOW_HIDDEN_THRESHOLD_MS)
    win?.webContents.send('win:hidden', true)
    syncMainWindowActive(false)
  })
  win.on('hide', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = setTimeout(() => {
      try {
        const settings = getSettings()
        if (settings.suspendGraphicsInBackground) {
          session.defaultSession.clearCache().catch(() => undefined)
        }
      } catch {
        /* ignore */
      }
    }, WINDOW_HIDDEN_THRESHOLD_MS)
    win?.webContents.send('win:hidden', true)
    syncMainWindowActive(false)
  })
  win.on('restore', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = undefined
    win?.webContents.send('win:hidden', false)
    syncMainWindowActive()
  })
  win.on('show', () => {
    clearTimeout(windowHideTimer)
    windowHideTimer = undefined
    win?.webContents.send('win:hidden', false)
    syncMainWindowActive()
  })
  win.on('close', (e) => {
    clearTimeout(windowHideTimer)
    if (!isQuitting && getSettings().minimizeToTray) {
      e.preventDefault()
      win?.hide()
    }
  })

  // Auto-retry renderer URL load when the Vite dev server is not ready yet
  // (fixes the black-screen startup race on Windows where localhost may
  // initially resolve to the IPv6 ::1 listener before Vite binds 127.0.0.1).
  let rendererLoadRetries = 0
  const maxRendererLoadRetries = 5
  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (!rendererUrl || win?.isDestroyed()) return
    if (rendererLoadRetries >= maxRendererLoadRetries) {
      console.error(`[renderer] load failed permanently: ${errorCode} ${errorDescription} ${validatedURL}`)
      return
    }
    rendererLoadRetries++
    console.warn(`[renderer] load failed (${errorCode} ${errorDescription}), retry ${rendererLoadRetries}/${maxRendererLoadRetries}...`)
    setTimeout(() => {
      if (win && !win.isDestroyed() && rendererUrl) {
        void win.loadURL(rendererUrl)
      }
    }, 500)
  })

  // Surface renderer console output (errors/warnings) into the main terminal
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      // 2 = warning, 3 = error
      console.error(`[renderer ${level === 2 ? 'warn' : 'error'}] ${message} (${sourceId}:${line})`)
    }
  })

  if (rendererUrl) win.loadURL(rendererUrl)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

const MIN_FULL_TRACK_STREAM_BYTES = 250 * 1024 // 250 KB minimum for tracks longer than 45s

function withCors(r: Response, extra?: Record<string, string>): Response {
  const h = new Headers(r.headers)
  h.set('Access-Control-Allow-Origin', '*')
  h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')
  if ((r.status === 206 || h.has('content-range')) && !h.has('accept-ranges')) {
    h.set('Accept-Ranges', 'bytes')
  }
  for (const [k, v] of Object.entries(extra ?? {})) h.set(k, v)
  return new Response(r.body, { status: r.status, headers: h })
}

function parseStreamTotalBytes(res: Response): number {
  const cr = res.headers.get('content-range')
  if (cr) {
    const m = /\/(\d+)\s*$/.exec(cr)
    if (m?.[1]) return Number(m[1]) || 0
  }
  if (res.status === 200) {
    const cl = res.headers.get('content-length')
    if (cl) return Number(cl) || 0
  }
  return 0
}

function isValidTrackStreamResponse(res: Response, expectedDurationSec: number, label: string): boolean {
  if (!res.ok && res.status !== 206) return false
  if (expectedDurationSec > 45) {
    const totalBytes = parseStreamTotalBytes(res)
    if (totalBytes > 0 && totalBytes < MIN_FULL_TRACK_STREAM_BYTES) {
      console.warn(
        `[wave:stream] Rejecting undersized ${label} stream: ${totalBytes} bytes for ${expectedDurationSec}s track`
      )
      void res.body?.cancel().catch(() => undefined)
      return false
    }
  }
  return true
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
  if (size <= 0) return new Response('empty file', { status: 404 })
  const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = req.headers.get('range')
  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Accept-Ranges': 'bytes',
    'Content-Type': type
  }
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(range.trim())
    if (m) {
      let start = 0
      let end = size - 1
      if (m[1] === '' && m[2] !== '') {
        start = Math.max(0, size - Number(m[2]))
      } else {
        start = m[1] ? Number(m[1]) : 0
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${size}` }
        })
      }
      const headers = {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1)
      }
      if (req.method === 'HEAD') {
        return new Response(null, { status: 206, headers })
      }
      const stream = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
      return new Response(stream, { status: 206, headers })
    }
  }
  const headers = { ...baseHeaders, 'Content-Length': String(size) }
  if (req.method === 'HEAD') {
    return new Response(null, { status: 200, headers })
  }
  const stream = Readable.toWeb(createReadStream(path)) as ReadableStream
  return new Response(stream, { status: 200, headers })
}

function registerSecurityHeaders(): void {
  const prodCsp = [
    "default-src 'self'",
    "script-src 'self' blob:",
    "worker-src 'self' blob:",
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

  // Explicitly allow microphone ('media' audio) for the Wave app window
  const isAppWebContents = (wc: Electron.WebContents | null | undefined): boolean =>
    Boolean(wc && ((win && !win.isDestroyed() && wc === win.webContents) || (miniWin && !miniWin.isDestroyed() && wc === miniWin.webContents)))

  session.defaultSession.setPermissionCheckHandler((webContents, permission, _requestingOrigin, details) => {
    if (!isAppWebContents(webContents)) return false
    const perm = String(permission)
    if (perm === 'media') {
      const mediaType = (details as { mediaType?: string } | undefined)?.mediaType
      return !mediaType || mediaType === 'audio' || mediaType === 'unknown'
    }
    if (perm === 'speaker-selection' || perm === 'clipboard-read') {
      return true
    }
    return false
  })

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!isAppWebContents(webContents)) {
      callback(false)
      return
    }
    if (permission === 'media') {
      const mediaTypes = (details as { mediaTypes?: string[] } | undefined)?.mediaTypes
      const wantsOnlyAudioOrDefault = !Array.isArray(mediaTypes) || mediaTypes.length === 0 || mediaTypes.includes('audio')
      callback(wantsOnlyAudioOrDefault)
      return
    }
    if (permission === 'speaker-selection' || permission === 'clipboard-read') {
      callback(true)
      return
    }
    callback(false)
  })

  // CDN image origins that need CORS headers injected so the renderer canvas can read them
  // (canvas taint check / color extraction via getImageData would fail otherwise)
  const CDN_CORS_ORIGINS = [
    'https://cdn-images.dzcdn.net/',
    'https://e-cdns-images.dzcdn.net/',
    'https://cdn.last.fm/',
    'https://lastfm.freetls.fastly.net/',
    'https://i.scdn.co/',
    'https://i.ytimg.com/',
    'https://lh3.googleusercontent.com/',
    'https://is1-ssl.mzstatic.com/',
    'https://is2-ssl.mzstatic.com/',
    'https://is3-ssl.mzstatic.com/',
    'https://is4-ssl.mzstatic.com/',
    'https://is5-ssl.mzstatic.com/'
  ]

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isCdnImage = CDN_CORS_ORIGINS.some((origin) => details.url.startsWith(origin))
    if (isCdnImage) {
      // Inject CORS header so renderer/canvas can read image pixels without taint
      const responseHeaders = { ...(details.responseHeaders ?? {}) }
      // Remove any existing access-control-allow-origin headers to avoid duplication (e.g., '*, *' from Spotify CDN)
      for (const key in responseHeaders) {
        if (key.toLowerCase() === 'access-control-allow-origin') {
          delete responseHeaders[key]
        }
      }
      responseHeaders['Access-Control-Allow-Origin'] = ['*']
      responseHeaders['Access-Control-Allow-Methods'] = ['GET, HEAD, OPTIONS']
      responseHeaders['Access-Control-Expose-Headers'] = ['Content-Length, Content-Type']
      callback({ responseHeaders })
      return
    }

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
function isStreamStatusRetriable(status: number): boolean {
  return status === 401 || status === 403 || status === 404 || status === 410 || status >= 500
}

function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name) : ''
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : ''
  return name === 'AbortError' || /aborted/i.test(msg)
}

interface ForegroundResolveState {
  resolveId: number
  trackId: string
  controller: AbortController
}

let activeForegroundResolve: ForegroundResolveState | null = null
let foregroundResolveSeq = 0

function abortActiveForegroundResolve(): void {
  if (!activeForegroundResolve) return
  try {
    activeForegroundResolve.controller.abort()
  } catch {
    /* ignore */
  }
  activeForegroundResolve = null
}

/**
 * Executes a stream provider fetch; if the cached URL fails (403/404/media/network error)
 * and `initialForceFresh` was false, invalidates cache and performs exactly 1 fresh retry (`forceFresh: true`).
 * Never retries if `signal` was aborted due to track switch.
 */
async function tryProviderStream(
  initialForceFresh: boolean,
  runFetch: (forceFresh: boolean) => Promise<Response>,
  onInvalidate: () => void,
  expectedDurationSec = 0,
  label = 'stream',
  signal?: AbortSignal
): Promise<Response | null> {
  if (signal?.aborted) return null
  try {
    const first = await runFetch(initialForceFresh)
    if (isValidTrackStreamResponse(first, expectedDurationSec, label)) return first
    onInvalidate()
    if (signal?.aborted) return null
    if (!initialForceFresh && (isStreamStatusRetriable(first.status) || first.ok || first.status === 206)) {
      const fresh = await runFetch(true)
      if (isValidTrackStreamResponse(fresh, expectedDurationSec, label)) return fresh
      onInvalidate()
    }
  } catch (err) {
    if (signal?.aborted || isAbortLikeError(err)) return null
    onInvalidate()
    const msg = err instanceof Error ? err.message : String(err || '')
    // Skip redundant retry when SoundCloud explicitly indicates preview-only or fMP4-only (cascade immediately)
    if (/SOUNDCLOUD_PREVIEW_ONLY|SOUNDCLOUD_FMP4_ONLY/i.test(msg)) {
      return null
    }
    if (!initialForceFresh && !signal?.aborted) {
      try {
        const fresh = await runFetch(true)
        if (isValidTrackStreamResponse(fresh, expectedDurationSec, label)) return fresh
        onInvalidate()
      } catch {
        onInvalidate()
      }
    }
  }
  return null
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
      if (u.hostname === 'app-icon') {
        const appIconPng = getAppIconPath('png')
        if (!appIconPng) return new Response('not found', { status: 404 })
        return serveFile(appIconPng, req)
      }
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
      if (u.hostname !== 'stream') {
        return new Response('not found', { status: 404 })
      }
      const id = decodeURIComponent(u.pathname.slice(1))
      const forceFresh = u.searchParams.get('fresh') === '1'
      const forceOriginal = u.searchParams.get('original') === '1'
      const isPrefetchReq = u.searchParams.get('prefetch') === '1'
      if (forceFresh || forceOriginal) {
        invalidatePrefetch(id)
        yt.invalidateUrl(id)
      }

      // Instant offline playback priority (skipped when user explicitly requests global uncensored original)
      if (!forceOriginal) {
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
      }
      const t = getTrack(id)
      if (!t) return new Response('not found', { status: 404 })
      if (
        !forceOriginal &&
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

      // Track-switch cancellation: if this is a foreground playback request for a different track,
      // immediately abort the previous track's AbortController (killing stale yt-dlp.exe & HTTP requests!).
      let fgController: AbortController | null = null
      if (!isPrefetchReq) {
        if (activeForegroundResolve && (activeForegroundResolve.trackId !== id || forceFresh)) {
          try {
            activeForegroundResolve.controller.abort()
          } catch {
            /* ignore */
          }
          activeForegroundResolve = null
        }
        if (!activeForegroundResolve || activeForegroundResolve.trackId !== id) {
          fgController = new AbortController()
          activeForegroundResolve = {
            resolveId: ++foregroundResolveSeq,
            trackId: id,
            controller: fgController
          }
        } else {
          fgController = activeForegroundResolve.controller
        }
      }

      const combinedSignals: AbortSignal[] = []
      if (req.signal) combinedSignals.push(req.signal)
      if (fgController) combinedSignals.push(fgController.signal)
      const effectiveSignal =
        combinedSignals.length > 1 ? AbortSignal.any(combinedSignals) : combinedSignals[0]

      const rangeHdr = req.headers.get('range') ?? 'bytes=0-'
      const appSettings = getSettings()
      const quality = appSettings.yandexQuality
      const preferGlobalUncensored = forceOriginal || Boolean(appSettings.preferGlobalUncensored)
      const searchTitle = preferGlobalUncensored ? stripCensoredTagsForSearch(t.title) || t.title : t.title

      // 0a. Unified 20-min LRU Stream URL Cache hit (0ms resolve latency for prefetched tracks, seeks & replays!)
      if (!forceFresh && !effectiveSignal?.aborted) {
        const cachedEntry = getCachedStreamEntry(id, forceOriginal)
        if (cachedEntry?.resolvedUrl) {
          try {
            if (cachedEntry.source === 'soundcloud' && cachedEntry.scRef && cachedEntry.protocol === 'hls') {
              const scCached = await fetchSoundCloudStreamResponse(
                cachedEntry.scRef,
                rangeHdr,
                false,
                effectiveSignal,
                t.duration,
                { allowFmp4: true }
              )
              if (isValidTrackStreamResponse(scCached, t.duration, 'cache-sc-hls')) {
                return withCors(scCached)
              }
            } else if (isSafeHttpUrl(cachedEntry.resolvedUrl, { httpsOnly: true })) {
              const fetchSignals: AbortSignal[] = [AbortSignal.timeout(15000)]
              if (effectiveSignal) fetchSignals.push(effectiveSignal)
              const cachedRes = await net.fetch(cachedEntry.resolvedUrl, {
                headers: { Range: rangeHdr },
                signal: AbortSignal.any(fetchSignals)
              })
              if (isValidTrackStreamResponse(cachedRes, t.duration, `cache-${cachedEntry.source}`)) {
                return withCors(cachedRes)
              }
              void cachedRes.body?.cancel().catch(() => undefined)
            }
          } catch (err) {
            if (effectiveSignal?.aborted || isAbortLikeError(err)) {
              return new Response('aborted', { status: 499 })
            }
          }
          // Cached URL expired / returned 403/404 -> mark invalid and seamlessly fall through
          invalidatePrefetch(id)
          if (cachedEntry.source === 'youtube') yt.invalidateUrl(id)
          else if (cachedEntry.source === 'yandex' && cachedEntry.ymRef) invalidateYandexUrl(cachedEntry.ymRef)
          else if (cachedEntry.source === 'soundcloud' && cachedEntry.scRef) invalidateSoundCloudUrl(cachedEntry.scRef)
        }
      }

      if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

      const tryYandexMatchedFallback = async (
        fromSource: 'spotify' | 'soundcloud' | 'yandex' | 'deezer'
      ): Promise<Response | null> => {
        if (forceOriginal || !getYandexToken() || effectiveSignal?.aborted) return null
        try {
          const candidates = await searchYandexTracks(t.artist, searchTitle, 5, effectiveSignal)
          if (effectiveSignal?.aborted) return null
          const matched = matchTracks(candidates, { ...t, title: searchTitle }, false, {
            preferUncensored: preferGlobalUncensored
          })
          for (const alt of matched.slice(0, 2)) {
            if (effectiveSignal?.aborted) return null
            const resp = await tryProviderStream(
              forceFresh,
              async (fresh) => {
                const url = await resolveYandexStreamUrl(alt.ref, quality, fresh, effectiveSignal)
                if (!isSafeHttpUrl(url, { httpsOnly: true })) throw new Error('Blocked unsafe Yandex stream URL')
                const r = await fetchYandexStreamResponse(alt.ref, rangeHdr, quality, false, effectiveSignal)
                if (r.ok || r.status === 206) {
                  cacheStreamEntry(id, { resolvedUrl: url, source: 'yandex', protocol: 'direct', ymRef: alt.ref }, forceOriginal)
                }
                return r
              },
              () => {
                invalidateYandexUrl(alt.ref)
                invalidatePrefetch(id)
              },
              t.duration,
              'yandex-fallback',
              effectiveSignal
            )
            if (resp) {
              if (fromSource !== 'yandex') {
                sendToMain('track:fallback', { trackId: t.id, from: fromSource, via: 'yandex' })
              }
              return withCors(resp)
            }
          }
        } catch {
          /* move to next provider */
        }
        return null
      }

      const trySoundCloudMatchedFallback = async (
        fromSource: 'spotify' | 'yandex' | 'soundcloud' | 'deezer',
        allowFmp4 = false,
        progressiveOnly = false
      ): Promise<Response | null> => {
        if (effectiveSignal?.aborted) return null
        try {
          // Works with or without SoundCloud login (via persistent 24h client_id cache) and rejects 30s Go+ previews
          const candidates = await searchSoundCloudTracks(t.artist, searchTitle, 8, t.duration, effectiveSignal)
          if (effectiveSignal?.aborted) return null
          const matched = matchTracks(candidates, { ...t, title: searchTitle }, true, {
            preferUncensored: preferGlobalUncensored
          })
          for (const scAlt of matched.slice(0, 2)) {
            if (effectiveSignal?.aborted) return null
            const resp = await tryProviderStream(
              forceFresh,
              async (fresh) => {
                const resolved = await resolveSoundCloudStream(scAlt.ref, fresh, t.duration, {
                  allowFmp4,
                  progressiveOnly,
                  signal: effectiveSignal
                })
                const r = await fetchSoundCloudStreamResponse(scAlt.ref, rangeHdr, false, effectiveSignal, t.duration, {
                  allowFmp4,
                  progressiveOnly
                })
                if (r.ok || r.status === 206) {
                  cacheStreamEntry(
                    id,
                    { resolvedUrl: resolved.url, source: 'soundcloud', protocol: resolved.protocol, scRef: scAlt.ref },
                    forceOriginal
                  )
                }
                return r
              },
              () => {
                invalidateSoundCloudUrl(scAlt.ref)
                invalidatePrefetch(id)
              },
              t.duration,
              allowFmp4 ? 'soundcloud-fallback-fmp4' : 'soundcloud-fallback-mp3',
              effectiveSignal
            )
            if (resp) {
              if (fromSource !== 'soundcloud') {
                sendToMain('track:fallback', { trackId: t.id, from: fromSource, via: 'soundcloud' })
              }
              return withCors(resp)
            }
          }
        } catch {
          /* move to next provider */
        }
        return null
      }

      // Fast HTTP Race (zero yt-dlp.exe): races lightweight YouTube InnerTube native audio + SoundCloud progressive MP3.
      // Also captures any YouTube videoId hints from InnerTube search so yt-dlp skips ytsearch if fallback is needed!
      const collectedHintVideoIds: string[] = []
      const tryFastHttpRace = async (
        fromSource: 'spotify' | 'yandex' | 'soundcloud' | 'deezer'
      ): Promise<Response | null> => {
        if (effectiveSignal?.aborted) return null
        const raceCtrl = new AbortController()
        const onOuterAbort = (): void => raceCtrl.abort()
        effectiveSignal?.addEventListener('abort', onOuterAbort, { once: true })
        const raceSignal = raceCtrl.signal

        const ytNativeTask = (async (): Promise<Response> => {
          const directVid =
            !forceOriginal && t.source === 'youtube' && /^[a-zA-Z0-9_-]{6,20}$/.test(t.ref) ? String(t.ref).trim() : ''
          let vids: string[] = directVid ? [directVid] : []
          if (!vids.length) {
            const songs = await searchInnerTubeSongsFast(
              t.artist,
              searchTitle,
              t.duration,
              raceSignal,
              preferGlobalUncensored
            )
            vids = songs
              .map((s) => String(s.ref || '').trim())
              .filter((v) => /^[a-zA-Z0-9_-]{6,20}$/.test(v))
              .slice(0, 2)
          }
          for (const v of vids) {
            if (!collectedHintVideoIds.includes(v)) collectedHintVideoIds.push(v)
          }
          for (const vid of vids) {
            if (raceSignal.aborted) throw new Error('aborted')
            const native = await resolveInnerTubeAudioUrl(vid, raceSignal)
            if (!native?.url || !isSafeHttpUrl(native.url, { httpsOnly: true })) continue
            const resp = await net.fetch(native.url, {
              headers: { Range: rangeHdr },
              signal: AbortSignal.any([AbortSignal.timeout(12000), ...(effectiveSignal ? [effectiveSignal] : [])])
            })
            if (isValidTrackStreamResponse(resp, t.duration, 'innertube-native')) {
              cacheStreamEntry(id, { resolvedUrl: native.url, source: 'youtube', protocol: 'direct' }, forceOriginal)
              return withCors(resp)
            }
            void resp.body?.cancel().catch(() => undefined)
          }
          throw new Error('innertube-miss')
        })()

        const scProgTask = (async (): Promise<Response> => {
          const candidates = await searchSoundCloudTracks(t.artist, searchTitle, 6, t.duration, raceSignal)
          const matched = matchTracks(candidates, { ...t, title: searchTitle }, true, {
            preferUncensored: preferGlobalUncensored
          })
          for (const scAlt of matched.slice(0, 2)) {
            if (raceSignal.aborted) throw new Error('aborted')
            try {
              const resolved = await resolveSoundCloudStream(scAlt.ref, forceFresh, t.duration, {
                allowFmp4: false,
                progressiveOnly: true,
                signal: raceSignal
              })
              if (resolved.protocol !== 'progressive' || !isSafeHttpUrl(resolved.url, { httpsOnly: true })) continue
              const resp = await fetchSoundCloudStreamResponse(scAlt.ref, rangeHdr, false, effectiveSignal, t.duration, {
                allowFmp4: false,
                progressiveOnly: true
              })
              if (isValidTrackStreamResponse(resp, t.duration, 'sc-fast-progressive')) {
                cacheStreamEntry(
                  id,
                  { resolvedUrl: resolved.url, source: 'soundcloud', protocol: 'progressive', scRef: scAlt.ref },
                  forceOriginal
                )
                if (fromSource !== 'soundcloud') {
                  sendToMain('track:fallback', { trackId: t.id, from: fromSource, via: 'soundcloud' })
                }
                return withCors(resp)
              }
              void resp.body?.cancel().catch(() => undefined)
            } catch {
              /* try next candidate */
            }
          }
          throw new Error('sc-progressive-miss')
        })()

        try {
          const winner = await Promise.any([ytNativeTask, scProgTask])
          raceCtrl.abort()
          return winner
        } catch {
          return null
        } finally {
          effectiveSignal?.removeEventListener('abort', onOuterAbort)
        }
      }

      // 0. Explicit "Original (Uncensored / Global)" override OR censored regional track with global uncensored preference:
      //    Fast HTTP race (YouTube InnerTube + SoundCloud progressive) FIRST -> yt-dlp fallback -> SoundCloud HLS/fMP4
      const routeGlobalOriginalFirst =
        forceOriginal || (t.source === 'yandex' && preferGlobalUncensored && isCensoredVariant(t.title))
      if (routeGlobalOriginalFirst) {
        const fastOrig = await tryFastHttpRace(t.source === 'yandex' ? 'yandex' : 'deezer')
        if (fastOrig) return fastOrig
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

        const ytOrigRes = await tryProviderStream(
          forceFresh,
          async (fresh) => {
            const url = await yt.resolveStreamUrl(t, {
              forceFresh: fresh,
              preferOriginal: true,
              signal: effectiveSignal,
              hintVideoIds: collectedHintVideoIds
            })
            if (!isSafeHttpUrl(url, { httpsOnly: true })) {
              throw new Error('Blocked unsafe stream URL')
            }
            const r = await net.fetch(url, {
              headers: { Range: rangeHdr },
              signal: effectiveSignal
            })
            if (r.ok || r.status === 206) {
              cacheStreamEntry(id, { resolvedUrl: url, source: 'youtube', protocol: 'direct' }, forceOriginal)
            }
            return r
          },
          () => {
            yt.invalidateUrl(t.id)
            invalidatePrefetch(id)
          },
          t.duration,
          'yt-original',
          effectiveSignal
        )
        if (ytOrigRes) return withCors(ytOrigRes)

        const scOrigRes = await trySoundCloudMatchedFallback(t.source === 'yandex' ? 'yandex' : 'deezer', true)
        if (scOrigRes) return scOrigRes
      }

      // 1. Primary Yandex Music stream (instant HTTP, zero yt-dlp; with 1x forceFresh retry -> fast HTTP race -> yt-dlp)
      if (!forceOriginal && t.source === 'yandex' && getYandexToken()) {
        const ymRes = await tryProviderStream(
          forceFresh,
          async (fresh) => {
            const url = await resolveYandexStreamUrl(t.ref, quality, fresh, effectiveSignal)
            if (!isSafeHttpUrl(url, { httpsOnly: true })) throw new Error('Blocked unsafe Yandex stream URL')
            const r = await fetchYandexStreamResponse(t.ref, rangeHdr, quality, false, effectiveSignal)
            if (r.ok || r.status === 206) {
              cacheStreamEntry(id, { resolvedUrl: url, source: 'yandex', protocol: 'direct', ymRef: t.ref }, false)
            }
            return r
          },
          () => {
            invalidateYandexUrl(t.ref)
            invalidatePrefetch(id)
          },
          t.duration,
          'yandex',
          effectiveSignal
        )
        if (ymRes) return withCors(ymRes)
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

        const scFallback = await trySoundCloudMatchedFallback('yandex', false)
        if (scFallback) return scFallback

        sendToMain('track:fallback', { trackId: t.id, from: 'yandex', via: 'ytdlp' })
      }

      // 1b. Primary SoundCloud stream:
      //     First try progressive MP3 -> HLS MP3 natively.
      //     If SoundCloud only offers fMP4 AAC (prone to 0:10 bugs in raw streams), cascade to Yandex -> YouTube FIRST;
      //     if neither has the track (SoundCloud-exclusive), fall back to our untouched duration-patched + Range-capable fMP4 assembly.
      let scFmp4LastResort = false
      if (!forceOriginal && t.source === 'soundcloud') {
        const scMp3Res = await tryProviderStream(
          forceFresh,
          async (fresh) => {
            const resolved = await resolveSoundCloudStream(t.ref, fresh, t.duration, {
              allowFmp4: false,
              signal: effectiveSignal
            })
            const r = await fetchSoundCloudStreamResponse(t.ref, rangeHdr, false, effectiveSignal, t.duration, {
              allowFmp4: false
            })
            if (r.ok || r.status === 206) {
              cacheStreamEntry(
                id,
                { resolvedUrl: resolved.url, source: 'soundcloud', protocol: resolved.protocol, scRef: t.ref },
                false
              )
            }
            return r
          },
          () => {
            invalidateSoundCloudUrl(t.ref)
            invalidatePrefetch(id)
          },
          t.duration,
          'soundcloud-mp3',
          effectiveSignal
        )
        if (scMp3Res) return withCors(scMp3Res)
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

        scFmp4LastResort = true

        const ymFallback = await tryYandexMatchedFallback('soundcloud')
        if (ymFallback) return ymFallback

        sendToMain('track:fallback', { trackId: t.id, from: 'soundcloud', via: 'ytdlp' })
      }

      // 2. Spotify track: Yandex (if connected) -> Fast HTTP Race (YouTube InnerTube + SoundCloud progressive) -> yt-dlp
      if (!forceOriginal && t.source === 'spotify') {
        const ymFallback = await tryYandexMatchedFallback('spotify')
        if (ymFallback) return ymFallback
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

        const fastRace = await tryFastHttpRace('spotify')
        if (fastRace) return fastRace
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

        const scFallback = await trySoundCloudMatchedFallback('spotify', false)
        if (scFallback) return scFallback

        sendToMain('track:fallback', { trackId: t.id, from: 'spotify', via: 'ytdlp' })
      }

      // 2b. Fast HTTP Race BEFORE heavy yt-dlp.exe for Deezer / YouTube / SoundCloud-fMP4-cascade / Yandex-fallback
      if (!routeGlobalOriginalFirst && t.source !== 'spotify') {
        const fastFrom = t.source === 'yandex' ? 'yandex' : t.source === 'soundcloud' ? 'soundcloud' : 'deezer'
        const fastRace = await tryFastHttpRace(fastFrom)
        if (fastRace) return fastRace
        if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })
      }

      // 3. Global studio audio via yt-dlp (only reached if fast HTTP sources did not yield a valid stream;
      //    reuses any videoId already discovered by InnerTube search so yt-dlp skips ytsearch!)
      const ytRes = await tryProviderStream(
        forceFresh,
        async (fresh) => {
          const url = await yt.resolveStreamUrl(t, {
            forceFresh: fresh,
            preferOriginal: preferGlobalUncensored,
            signal: effectiveSignal,
            hintVideoIds: collectedHintVideoIds
          })
          if (!isSafeHttpUrl(url, { httpsOnly: true })) {
            throw new Error('Blocked unsafe stream URL')
          }
          const r = await net.fetch(url, {
            headers: { Range: rangeHdr },
            signal: effectiveSignal
          })
          if (r.ok || r.status === 206) {
            cacheStreamEntry(id, { resolvedUrl: url, source: 'youtube', protocol: 'direct' }, forceOriginal)
          }
          return r
        },
        () => {
          yt.invalidateUrl(t.id)
          invalidatePrefetch(id)
        },
        t.duration,
        'ytdlp',
        effectiveSignal
      )
      if (ytRes) return withCors(ytRes)
      if (effectiveSignal?.aborted) return new Response('aborted', { status: 499 })

      // 3b. Last resort for SoundCloud-exclusive tracks (not found on Yandex or YouTube):
      //     serve full assembled + mvhd/mehd duration-patched fMP4 with proper 206 Range headers (untouched fix)
      if (scFmp4LastResort) {
        const scFmp4Res = await tryProviderStream(
          forceFresh,
          (fresh) => fetchSoundCloudStreamResponse(t.ref, rangeHdr, fresh, effectiveSignal, t.duration, { allowFmp4: true }),
          () => {
            invalidateSoundCloudUrl(t.ref)
            invalidatePrefetch(id)
          },
          t.duration,
          'soundcloud-fmp4-patched',
          effectiveSignal
        )
        if (scFmp4Res) return withCors(scFmp4Res)
      }

      // 4. Secondary cascade for Deezer & YouTube tracks if yt-dlp fails:
      //    SoundCloud (works keyless, rejects 30s Go+ previews; MP3 first, patched fMP4 fallback) -> connected Yandex Music
      if (t.source === 'deezer' || t.source === 'youtube') {
        const scFallback =
          (await trySoundCloudMatchedFallback('deezer', false)) ??
          (await trySoundCloudMatchedFallback('deezer', true))
        if (scFallback) return scFallback
        const ymFallback = await tryYandexMatchedFallback('deezer')
        if (ymFallback) return ymFallback
      }

      return new Response('upstream error', { status: 502 })
    } catch (err) {
      if (isAbortLikeError(err)) {
        return new Response('aborted', { status: 499 })
      }
      try {
        const errId = decodeURIComponent(u.pathname.slice(1))
        yt.invalidateUrl(errId)
        invalidatePrefetch(errId)
      } catch {
        /* ignore malformed URI */
      }
      return new Response('stream error', { status: 502 })
    }
  })
}

function registerIpc(): void {
  const h = (name: string, fn: (...a: any[]) => unknown): void => {
    ipcMain.handle(name, (e, ...a) => {
      if (!isTrustedIpcSender(e)) {
        throw new Error('Forbidden IPC sender')
      }
      return fn(...a)
    })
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
        deezer: hydrateTracks(rankGlobalSearchTracks(page.tracks, cleanQ)),
        youtube: [],
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        total: page.total
      }
    }

    const [artists, page, itunesTracks, youtube] = await Promise.all([
      dz.searchArtists(cleanQ, 8).catch(() => []),
      dz.searchTracksPage(cleanQ, safeLimit, 0),
      dz.searchItunesGlobal(cleanQ, 20).catch(() => []),
      yt.searchYoutube(cleanQ)
    ])
    // Merge global Deezer + iTunes catalogs, deduplicating and prioritizing Explicit / uncensored studio originals
    const mergedGlobal = rankGlobalSearchTracks([...page.tracks, ...itunesTracks], cleanQ)
    return {
      artists,
      deezer: hydrateTracks(mergedGlobal),
      youtube: hydrateTracks(youtube),
      hasMore: page.hasMore,
      nextOffset: page.nextOffset,
      total: Math.max(page.total, mergedGlobal.length)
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
    if (next) {
      db().prepare('UPDATE tracks SET liked=1, added_at=? WHERE id=?').run(Date.now(), safeTrack.id)
    } else {
      db().prepare('UPDATE tracks SET liked=0 WHERE id=?').run(safeTrack.id)
    }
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
    // Sync like/unlike to YouTube Music when connected and track is from YouTube (or Cross-Sync bridge is enabled)
    if (isYouTubeMusicConnected() && (safeTrack.source === 'youtube' || Boolean(safeTrack.youtubeId) || crossSync)) {
      const allowSearch = crossSync && safeTrack.source !== 'youtube' && !safeTrack.youtubeId
      void syncYouTubeMusicLike(safeTrack, !!next, allowSearch)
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
    if (isYouTubeMusicConnected()) {
      const ytTracks = safeTracks.filter((t) => t.source === 'youtube' || Boolean(t.youtubeId))
      if (ytTracks.length) void syncYouTubeMusicLikeBatch(ytTracks)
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
      recordWaveRecentTrack(t.id, t.artist, t.title)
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
    const safeKey = String(entityKey ?? '').slice(0, 200)
    const safeName = String(displayName ?? '').slice(0, 200)
    const entry = addWaveBlacklist(safeType, safeKey, safeName)
    applyBlacklistPenalty(safeType, safeKey, safeName)
    return entry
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
  h('dj:record-played', (track: { artist?: string; title?: string }) => {
    if (track && typeof track === 'object') {
      recordDjPlayedTrack(String(track.artist || ''), String(track.title || ''))
    }
  })
  // Agent Wave IPC (Hybrid Router + Hotkey + Lazy Offline STT)
  h('agent:turn', (req: AgentTurnRequest) => runAgentTurn(req))
  h('agent:hotkey-status', () => getAgentHotkeyStatus())
  h('agent:set-hotkey', (accelerator: string) => {
    const status = registerAgentHotkey(String(accelerator || ''), () => {
      sendToMain('agent:hotkey')
    })
    if (status.registered) {
      updateSettings({ agentHotkey: status.accelerator })
    }
    return status
  })
  h('agent:stt-status', () => getSttStatus())
  h('agent:stt-start', () => startSttSession())
  ipcMain.on('agent:stt-chunk', (e, samples: Float32Array | ArrayBuffer | Uint8Array, sampleRate = 16000) => {
    if (!isTrustedIpcSender(e)) return
    if (!samples) return
    let f32: Float32Array
    if (samples instanceof Float32Array) {
      f32 = samples
    } else if (ArrayBuffer.isView(samples)) {
      f32 = new Float32Array(samples.buffer, samples.byteOffset, Math.floor(samples.byteLength / 4))
    } else if (samples instanceof ArrayBuffer) {
      f32 = new Float32Array(samples)
    } else {
      return
    }
    pushSttAudioChunk(f32, Number(sampleRate) || 16000)
  })
  h('agent:stt-stop', () => {
    stopSttSession()
  })
  h('agent:stt-cancel', () => {
    cancelSttSession()
  })
  h('agent:stt-unload', () => {
    unloadSttModels()
    return getSttStatus()
  })
  h('agent:open-stt-folder', async () => {
    const dir = ensureSttModelsDir()
    await shell.openPath(dir)
    return dir
  })
  h('agent:tts-status', () => getVoicePackStatus())
  h('agent:tts-synthesize', (req: AgentTtsSynthesizeRequest) => loadVoicePackCue(req))
  h('prefetch', async (t: Track) => {
    const safeTrack = sanitizeRendererTracks([t])[0]
    if (!safeTrack) return false
    upsertTracks([safeTrack])
    const saved = getTrack(safeTrack.id)
    if (!saved) return false
    if (saved.source === 'local' || findOfflineTrack(saved) || (saved.cachedPath && existsSync(saved.cachedPath))) {
      return true
    }
    return prefetchNextTrackUrl(saved, getSettings().yandexQuality, false)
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
    if (patch.agentHotkey !== undefined) {
      registerAgentHotkey(next.agentHotkey, () => {
        sendToMain('agent:hotkey')
      })
    }
    if (patch.agentSttIdleUnloadMin !== undefined) {
      setSttIdleUnloadMinutes(next.agentSttIdleUnloadMin)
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
      sendToMain('download:progress', p)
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
  h('transferPlaylist', (target: 'spotify' | 'yandex' | 'youtube', title: string, tracks: Track[]) => {
    const send = (p: unknown): void => sendToMain('transfer:progress', p)
    const safeTracks = sanitizeRendererTracks(Array.isArray(tracks) ? tracks : [])
    if (target === 'spotify') return createSpotifyPlaylistWithTracks(title, safeTracks, send)
    if (target === 'youtube') return createYouTubeMusicPlaylistWithTracks(title, safeTracks, send)
    return createYandexPlaylistWithTracks(title, safeTracks, send)
  })
  h('moodMix', (mood: MoodKind) => moodMix(mood))
  h('importUrl', (url: string) =>
    importFromUrl(url, (p) => sendToMain('import:progress', p))
  )
  h('importFile', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Импорт плейлиста из CSV или JSON',
      properties: ['openFile'],
      filters: [{ name: 'Плейлисты (CSV, JSON)', extensions: ['csv', 'json'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    return importFromFile(r.filePaths[0], (p) => sendToMain('import:progress', p))
  })
  h('localPlaylists', () => listLocalPlaylists())
  h('localPlaylistTracks', (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return []
    return getLocalPlaylistTracks(cleanId)
  })
  h('playlists:save-recommended', async (id: number) => {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Некорректный плейлист Deezer')
    const source = `https://www.deezer.com/playlist/${id}`
    const existing = () => listLocalPlaylists().find((pl) => pl.sourceUrl === source)
    const saved = existing()
    if (saved) return saved
    const { title, description, cover, tracks } = await dz.recommendedPlaylist(id)
    if (!tracks.length) throw new Error('Не удалось загрузить треки плейлиста')
    return existing() ?? db().transaction(() => {
      const created = saveLocalPlaylist(title, tracks, source, description)
      return (cover && updateLocalPlaylist(created.id, { title, description, cover })) || created
    })()
  })
  h('createLocalPlaylist', (title: string, tracks: Track[], description = '') => {
    const safeTracks = sanitizeRendererTracks(Array.isArray(tracks) ? tracks : [])
    const cleanTitle = (typeof title === 'string' ? title : '').trim().slice(0, 80) || 'Мой плейлист'
    const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 250) : ''
    return saveLocalPlaylist(cleanTitle, safeTracks, 'local', cleanDesc)
  })
  h('daylist:upsert', (title: string, tracks: Track[], description = '', daylistMeta?: { timeOfDay: string; lastUpdated: number; nextUpdateAt: number }) => {
    const safeTracks = sanitizeRendererTracks(Array.isArray(tracks) ? tracks : [])
    const cleanTitle = (typeof title === 'string' ? title : '').trim().slice(0, 80) || 'Daylist'
    const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 250) : ''
    return upsertDaylistPlaylist(cleanTitle, safeTracks, cleanDesc, daylistMeta)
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
  h('playlists:add-track', (playlistId: number, track: Track) => {
    const safeTrack = sanitizeRendererTracks([track])[0]
    if (!Number.isSafeInteger(playlistId) || playlistId <= 0 || !safeTrack) {
      throw new Error('Некорректный плейлист или трек')
    }
    return addTrackToLocalPlaylist(playlistId, safeTrack)
  })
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
  const artistControllers = new Map<string, AbortController>()

  const abortArtistControllers = (requestId?: string): void => {
    if (requestId) {
      const ctrl = artistControllers.get(requestId)
      if (ctrl) {
        ctrl.abort()
        artistControllers.delete(requestId)
      }
      return
    }
    for (const ctrl of artistControllers.values()) ctrl.abort()
    artistControllers.clear()
  }

  const getLocalTracksForArtist = (artistId?: number, artistName?: string): Track[] => {
    const cleanName = (artistName || '').trim()
    if (!artistId && !cleanName) return []
    const rows = db()
      .prepare(
        "SELECT * FROM tracks WHERE source='local' OR liked=1 OR cached_path IS NOT NULL ORDER BY added_at DESC, title"
      )
      .all()
      .map(toTrack)
    return rows.filter((tr) => dz.doesTrackMatchArtist(tr, artistId ?? null, cleanName, false))
  }

  const buildArtistFallbackSearch = (signal?: AbortSignal) => {
    return async (artistName: string): Promise<Track[]> => {
      const clean = artistName.trim()
      if (!clean || signal?.aborted) return []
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

      if (!signal?.aborted && getYandexToken()) {
        const ymHits = await searchYandexTracks(clean, '', 25).catch(() => [])
        addMatched(ymHits, false)
      }
      if (!signal?.aborted && collected.length < 15 && getSpotifyStatus().connected) {
        const spHits = await searchSpotifyTracks(clean, '', 25).catch(() => [])
        addMatched(spHits, false)
      }
      if (!signal?.aborted && collected.length < 15 && getSoundCloudToken()) {
        const scHits = await searchSoundCloudTracks(clean, '', 25).catch(() => [])
        addMatched(scHits, false)
      }
      if (!signal?.aborted && collected.length < 15) {
        const ytHits = await yt.searchYoutube(clean).catch(() => [])
        addMatched(ytHits, true)
      }
      return collected
    }
  }

  h('artist:cancel', (requestId?: string) => {
    abortArtistControllers(typeof requestId === 'string' && requestId.trim() ? requestId.trim() : undefined)
  })

  h(
    'artist:get-page',
    async (ref: { artistId?: number; artistName?: string; requestId?: string; pageSize?: number }) => {
      // Abort any previous in-flight artist page / load-more requests immediately
      abortArtistControllers()
      const reqId = typeof ref?.requestId === 'string' && ref.requestId.trim() ? ref.requestId.trim() : `page:${Date.now()}`
      const controller = new AbortController()
      artistControllers.set(reqId, controller)

      const safeArtistId =
        ref?.artistId !== undefined &&
        Number.isSafeInteger(Math.round(Number(ref.artistId))) &&
        Math.round(Number(ref.artistId)) > 0
          ? Math.round(Number(ref.artistId))
          : undefined
      const safeArtistName = typeof ref?.artistName === 'string' ? ref.artistName.trim().slice(0, 160) : undefined
      const safePageSize =
        ref?.pageSize !== undefined ? Math.max(20, Math.min(60, Math.round(Number(ref.pageSize) || 40))) : 40

      try {
        const localTracks = getLocalTracksForArtist(safeArtistId, safeArtistName)
        const data = await dz.fetchArtistPage(
          { artistId: safeArtistId, artistName: safeArtistName, pageSize: safePageSize },
          {
            fallbackProviderSearch: buildArtistFallbackSearch(controller.signal),
            localTracks,
            signal: controller.signal
          }
        )
        if (controller.signal.aborted || !data) return null
        return {
          artist: data.artist,
          topTracks: hydrateTracks(data.topTracks),
          relatedArtists: data.relatedArtists,
          hasMore: data.hasMore,
          nextOffset: data.nextOffset,
          totalTracks: data.totalTracks,
          localTracksCount: data.localTracksCount
        }
      } finally {
        if (artistControllers.get(reqId) === controller) {
          artistControllers.delete(reqId)
        }
      }
    }
  )

  h(
    'artist:get-tracks-page',
    async (ref: { artistId?: number; artistName?: string; offset: number; limit?: number; requestId?: string }) => {
      const reqId = typeof ref?.requestId === 'string' && ref.requestId.trim() ? ref.requestId.trim() : `more:${Date.now()}`
      const controller = new AbortController()
      artistControllers.set(reqId, controller)

      const safeArtistId =
        ref?.artistId !== undefined &&
        Number.isSafeInteger(Math.round(Number(ref.artistId))) &&
        Math.round(Number(ref.artistId)) > 0
          ? Math.round(Number(ref.artistId))
          : undefined
      const safeArtistName = typeof ref?.artistName === 'string' ? ref.artistName.trim().slice(0, 160) : undefined
      const safeOffset = Math.max(0, Math.round(Number(ref?.offset) || 0))
      const safeLimit = Math.max(20, Math.min(60, Math.round(Number(ref?.limit) || 40)))

      try {
        const localTracks = getLocalTracksForArtist(safeArtistId, safeArtistName)
        const page = await dz.fetchArtistTracksPage(
          { artistId: safeArtistId, artistName: safeArtistName, offset: safeOffset, limit: safeLimit },
          {
            fallbackProviderSearch: buildArtistFallbackSearch(controller.signal),
            localTracks,
            signal: controller.signal
          }
        )
        if (controller.signal.aborted) {
          return { tracks: [], hasMore: false, nextOffset: safeOffset, total: safeOffset }
        }
        return {
          tracks: hydrateTracks(page.tracks),
          hasMore: page.hasMore,
          nextOffset: page.nextOffset,
          total: page.total
        }
      } finally {
        if (artistControllers.get(reqId) === controller) {
          artistControllers.delete(reqId)
        }
      }
    }
  )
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
  h('listMoments', (trackKey: string) => listTrackMoments(String(trackKey ?? '').slice(0, 240)))
  h('listAllMoments', () => listAllTrackMoments())
  h('addMoment', (trackKey: string, startSec: number, endSec: number, label?: string, maxDuration?: number) =>
    addTrackMoment(
      String(trackKey ?? '').slice(0, 240),
      Number(startSec),
      Number(endSec),
      typeof label === 'string' ? label.slice(0, 80) : undefined,
      typeof maxDuration === 'number' && Number.isFinite(maxDuration) ? maxDuration : undefined
    )
  )
  h('deleteMoment', (id: number) => {
    const cleanId = Math.round(Number(id) || 0)
    if (cleanId > 0) deleteTrackMoment(cleanId)
  })
  h('mergeCloudMoments', (items: import('../shared/types').CloudMomentInput[]) =>
    mergeCloudMoments(Array.isArray(items) ? items : [])
  )
  h('listLikedTracks', () => listLikedTracks())
  h('mergeCloudLikes', (tracks: Track[]) => mergeCloudLikes(sanitizeRendererTracks(Array.isArray(tracks) ? tracks : [])))
  h('exportPlaylistsForCloud', () => exportLocalPlaylistsForCloud())
  h('mergeCloudPlaylists', (items: import('../shared/types').CloudPlaylistPayload[]) =>
    mergeCloudPlaylists(Array.isArray(items) ? items : [])
  )
  h('exportTasteProfile', () => exportWaveTasteProfile())
  h('mergeCloudTasteProfile', (profile: import('../shared/types').CloudTasteProfilePayload) =>
    mergeCloudTasteProfile(profile)
  )
  h('authStorageGet', (key: string) => authStorageGet(key))
  h('authStorageSet', (key: string, value: string) => authStorageSet(key, value))
  h('authStorageRemove', (key: string) => authStorageRemove(key))
  h('setCompact', (enabled: boolean) => {
    if (enabled) openMiniPlayer()
    else closeMiniPlayer(true)
  })
  h('openMiniPlayer', (initialState?: MiniPlayerState) => openMiniPlayer(initialState))
  h('closeMiniPlayer', (restoreMain = true) => closeMiniPlayer(restoreMain))
  h('miniGetState', () => {
    sendToMain('mini:open', true)
    return lastMiniState
  })
  ipcMain.on('mini:state', (e, state: MiniPlayerState) => {
    if (!isTrustedIpcSender(e)) return
    lastMiniState = {
      ...state,
      alwaysOnTop: miniWin && !miniWin.isDestroyed() ? miniWin.isAlwaysOnTop() : (state.alwaysOnTop ?? true)
    }
    sendToMini('mini:state', lastMiniState)
  })
  ipcMain.on('mini:progress', (e, tick: MiniProgressTick) => {
    if (!isTrustedIpcSender(e)) return
    if (!tick || typeof tick !== 'object') return
    if (lastMiniState) {
      lastMiniState = {
        ...lastMiniState,
        progress: tick.progress,
        duration: tick.duration,
        playing: tick.playing,
        ...(tick.loading !== undefined ? { loading: tick.loading } : {})
      }
    }
    if (miniWin && !miniWin.isDestroyed() && miniWin.isVisible()) {
      sendToMini('mini:progress', tick)
    }
  })
  h('miniSendCommand', (cmd: MiniPlayerCommand) => {
    if (cmd.type === 'restore' || cmd.type === 'restoreWindow') {
      closeMiniPlayer(true)
      return
    }
    if (cmd.type === 'togglePin') {
      if (miniWin && !miniWin.isDestroyed()) {
        const nextPin = !miniWin.isAlwaysOnTop()
        miniWin.setAlwaysOnTop(nextPin, 'floating')
        lastMiniState = lastMiniState ? { ...lastMiniState, alwaysOnTop: nextPin } : lastMiniState
        if (lastMiniState) sendToMini('mini:state', lastMiniState)
      }
      return
    }
    sendToMain('mini:command', cmd)
  })
  h('winMinimize', () => win?.minimize())
  h('winToggleMaximize', () => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  h('winClose', () => win?.close())
  h('winIsMaximized', () => Boolean(win?.isMaximized()))
  h('winIsHidden', () => Boolean(!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()))
  h('winIsActive', () => computeMainWindowActive())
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
    clearWaveTasteProfile()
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
    importSpotifyPersonalPlaylist(id, title, (p) => sendToMain('import:progress', p))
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
    const st = await loginSoundCloud(win)
    void fetchSoundCloudLikes(true).catch(() => undefined)
    return st
  })
  h('soundcloudLoginWithToken', async (token: string) => {
    const st = await loginSoundCloudWithToken(typeof token === 'string' ? token : '')
    void fetchSoundCloudLikes(true).catch(() => undefined)
    return st
  })
  h('soundcloudLogout', () => logoutSoundCloud())
  h('soundcloudPlaylists', () => listSoundCloudPlaylists())
  h('soundcloudPlaylistTracks', (id: string) => fetchSoundCloudPlaylistTracks(id))
  h('soundcloudSyncLikes', () => fetchSoundCloudLikes(true))
  h('soundcloudStream', () => fetchSoundCloudStreamFeed(40))
  h('soundcloudImportLibrary', () => importSoundCloudLibrary())
  h('soundcloudWave', (exclude: string[]) => fetchSoundCloudWaveTracks(10, exclude))
  h('youtubeStatus', () => getYouTubeMusicStatus())
  h('youtubeLogin', async () => {
    const st = await loginYouTubeMusic(win)
    void fetchYouTubeMusicLikes(true).catch(() => undefined)
    return st
  })
  h('youtubeLoginWithCookie', async (rawCookie: string) => {
    const st = await loginYouTubeMusicWithCookie(typeof rawCookie === 'string' ? rawCookie : '')
    void fetchYouTubeMusicLikes(true).catch(() => undefined)
    return st
  })
  h('youtubeLogout', () => logoutYouTubeMusic())
  h('youtubePlaylists', () => listYouTubeMusicPlaylists())
  h('youtubePlaylistTracks', (browseId: string) => fetchYouTubeMusicPlaylistTracks(browseId))
  h('youtubeSyncLikes', () => fetchYouTubeMusicLikes(true))
  h('youtubeImportLibrary', () => importYouTubeMusicLibrary())
  h('exportServiceCredentials', (provider: IntegrationProvider): CloudIntegrationRecord | null => {
    if (provider === 'spotify') return getStoredSpotifyCredentials()
    if (provider === 'yandex') return getStoredYandexCredentials()
    if (provider === 'soundcloud') return getStoredSoundCloudCredentials()
    if (provider === 'youtube') return getStoredYouTubeMusicCredentials()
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
    const ytRec = getStoredYouTubeMusicCredentials()
    if (ytRec) list.push(ytRec)
    return list
  })
  h('restoreCloudIntegrations', async (records: CloudIntegrationRecord[]) => {
    let tgUnlocked = false
    try {
      await assertTelegramAccessUnlocked()
      tgUnlocked = true
    } catch {
      tgUnlocked = false
    }
    const byProvider = new Map<IntegrationProvider, CloudIntegrationRecord>()
    for (const r of Array.isArray(records) ? records : []) {
      if (r?.provider && r?.accessToken) byProvider.set(r.provider, r)
    }
    if (tgUnlocked) {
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
    }
    const scRec = byProvider.get('soundcloud')
    if (scRec) {
      await restoreSoundCloudCredentials(scRec).catch(() => undefined)
      void fetchSoundCloudLikes(true).catch(() => undefined)
    }
    const ytRec = byProvider.get('youtube')
    if (ytRec) {
      await restoreYouTubeMusicCredentials(ytRec).catch(() => undefined)
      void fetchYouTubeMusicLikes(true).catch(() => undefined)
    }
    return {
      spotify: getSpotifyStatus(),
      yandex: getYandexStatus(),
      soundcloud: getSoundCloudStatus(),
      youtube: getYouTubeMusicStatus()
    }
  })
  h('clearAllServiceSessions', () => {
    waveSupabaseAccessToken = null
    logoutSpotify()
    logoutYandex()
    logoutSoundCloud()
    logoutYouTubeMusic()
  })
  h('discordUpdatePresence', (payload: DiscordPresencePayload | null) => updateDiscordPresence(payload))
  h('discordStatus', () => getDiscordRpcStatus())
  h('discordLastActivity', () => getLastDiscordActivity())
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
      globalShortcut.register(key, () => sendToMain('media', cmd))
    } catch {
      /* ignore */
    }
  }
  const st = getSettings()
  setSttIdleUnloadMinutes(st.agentSttIdleUnloadMin)
  setSttEventEmitter((ev) => {
    sendToMain('agent:stt-event', ev)
  })
  registerAgentHotkey(st.agentHotkey, () => {
    sendToMain('agent:hotkey')
  })
}

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason ?? '')
  console.warn('[Wave Main] Unhandled promise rejection:', msg)
})

process.on('uncaughtException', (err) => {
  console.error('[Wave Main] Uncaught exception:', err?.message || String(err))
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())
  app.on('before-quit', () => {
    isQuitting = true
    abortActiveForegroundResolve()
    yt.killAllYtDlpProcesses()
    unloadSttModels()
    cleanupTempYtDlpCookiesFile()
    destroyMiniWindow()
    lastMiniState = null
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
    initYouTubeMusicAuth()
    if (isYouTubeMusicConnected()) {
      void fetchYouTubeMusicLikes(true).catch(() => undefined)
    }
    initDiscordRpc()
    initAutoUpdater({
      send: (channel, payload) => {
        sendToMain(channel, payload)
      },
      onBeforeQuitInstall: () => {
        isQuitting = true
      }
    })
    onSpotifyStatusChange((s) => sendToMain('spotify:auth', s))
    onYandexStatusChange((s) => sendToMain('yandex:auth', s))
    onSoundCloudStatusChange((s) => sendToMain('soundcloud:auth', s))
    onYouTubeMusicStatusChange((s) => sendToMain('youtube:auth', s))
    onDiscordRpcStatusChange((s) => sendToMain('discord:status', s))
    registerSecurityHeaders()
    registerProtocol()
    registerIpc()
    createWindow()
    createTray()
    registerHotkeys()
  })
  app.on('will-quit', () => {
    abortActiveForegroundResolve()
    yt.killAllYtDlpProcesses()
    cleanupTempYtDlpCookiesFile()
    stopAutoUpdater()
    stopSpotifyServer()
    void destroyDiscordRpc()
    unloadSttModels()
    unregisterAgentHotkey()
    tray?.destroy()
    tray = null
    globalShortcut.unregisterAll()
    closeDb()
  })
  app.on('window-all-closed', () => {
    if (isQuitting || !getSettings().minimizeToTray) app.quit()
  })
}