import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type {
  UpdateAvailableEvent,
  UpdateDownloadedEvent,
  UpdateErrorEvent,
  UpdateNotAvailableEvent,
  UpdateProgressEvent,
  UpdateStatus
} from '../shared/types'

const GH_OWNER = 'aidiotq'
const GH_REPO = 'wave-player'
const STARTUP_CHECK_DELAY_MS = 5_000
const BACKGROUND_CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000

type SendFn = (channel: string, payload: unknown) => void

let status: UpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  isPackaged: app.isPackaged
}

let sendEvent: SendFn | null = null
let onBeforeQuitInstall: (() => void) | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null
let periodicTimer: ReturnType<typeof setInterval> | null = null
let initialized = false
let checking = false
let downloading = false
let manualCheckActive = false

function setStatus(patch: Partial<UpdateStatus>): UpdateStatus {
  status = {
    ...status,
    ...patch,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged
  }
  return status
}

export function getUpdateStatus(): UpdateStatus {
  return {
    ...status,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged
  }
}

export function initAutoUpdater(opts: { send: SendFn; onBeforeQuitInstall?: () => void }): void {
  sendEvent = opts.send
  onBeforeQuitInstall = opts.onBeforeQuitInstall ?? null

  if (initialized) return
  initialized = true

  // Spotify-like silent background updates: download automatically and install on next exit if not restarted earlier
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false

  autoUpdater.on('checking-for-update', () => {
    setStatus({ state: 'checking', error: undefined })
  })

  autoUpdater.on('update-available', (info) => {
    checking = false
    downloading = true
    const version = String(info?.version || '').trim()
    const releaseName = typeof info?.releaseName === 'string' ? info.releaseName : undefined
    setStatus({
      state: 'available',
      latestVersion: version,
      releaseName: releaseName ?? (version ? `Wave v${version}` : undefined),
      releaseUrl: version ? `https://github.com/${GH_OWNER}/${GH_REPO}/releases/tag/v${version}` : undefined,
      progress: 0,
      bytesPerSecond: undefined,
      error: undefined
    })
    const payload: UpdateAvailableEvent = { version, releaseName }
    sendEvent?.('update:available', payload)
  })

  autoUpdater.on('download-progress', (p) => {
    downloading = true
    const percent = Math.min(100, Math.max(0, Math.round(Number(p?.percent ?? 0))))
    const bytesPerSecond = Number.isFinite(Number(p?.bytesPerSecond)) ? Number(p.bytesPerSecond) : undefined
    setStatus({
      state: 'downloading',
      progress: percent,
      bytesPerSecond,
      error: undefined
    })
    const payload: UpdateProgressEvent = {
      percent,
      bytesPerSecond,
      transferred: Number.isFinite(Number(p?.transferred)) ? Number(p.transferred) : undefined,
      total: Number.isFinite(Number(p?.total)) ? Number(p.total) : undefined
    }
    sendEvent?.('update:progress', payload)
  })

  autoUpdater.on('update-downloaded', (info) => {
    checking = false
    downloading = false
    manualCheckActive = false
    const version = String(info?.version || status.latestVersion || '').trim()
    setStatus({
      state: 'downloaded',
      latestVersion: version,
      progress: 100,
      bytesPerSecond: undefined,
      error: undefined
    })
    const payload: UpdateDownloadedEvent = { version }
    sendEvent?.('update:downloaded', payload)
  })

  autoUpdater.on('update-not-available', (info) => {
    checking = false
    downloading = false
    const version = typeof info?.version === 'string' ? info.version : app.getVersion()
    if (status.state !== 'downloaded') {
      setStatus({
        state: 'not-available',
        latestVersion: version,
        error: undefined
      })
    }
    const payload: UpdateNotAvailableEvent = { version }
    sendEvent?.('update:not-available', payload)
    manualCheckActive = false
  })

  autoUpdater.on('error', (err) => {
    const wasManualOrDownloading = manualCheckActive || downloading
    checking = false
    downloading = false
    manualCheckActive = false

    const rawMsg = err instanceof Error ? err.message : String(err || 'Ошибка проверки обновлений')
    console.warn('[Updater]', rawMsg)

    // Keep background network failures silent so offline users are never disturbed
    if (!wasManualOrDownloading) {
      if (status.state !== 'downloaded') {
        setStatus({ state: 'idle', error: undefined })
      }
      return
    }

    const message = rawMsg.length > 220 ? `${rawMsg.slice(0, 220)}…` : rawMsg
    setStatus({ state: 'error', error: message })
    const payload: UpdateErrorEvent = { message }
    sendEvent?.('update:error', payload)
  })

  // Only schedule automatic update checks in packaged production builds (avoid dev-mode noise)
  if (app.isPackaged) {
    startupTimer = setTimeout(() => {
      startupTimer = null
      void checkForUpdates(false)
    }, STARTUP_CHECK_DELAY_MS)

    periodicTimer = setInterval(() => {
      void checkForUpdates(false)
    }, BACKGROUND_CHECK_INTERVAL_MS)
  }
}

export function stopAutoUpdater(): void {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (periodicTimer) {
    clearInterval(periodicTimer)
    periodicTimer = null
  }
}

export async function checkForUpdates(manual = true): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    const devStatus = setStatus({
      state: 'not-available',
      latestVersion: app.getVersion(),
      error: undefined
    })
    if (manual) {
      const payload: UpdateNotAvailableEvent = { version: app.getVersion() }
      sendEvent?.('update:not-available', payload)
    }
    return devStatus
  }

  if (status.state === 'downloaded') {
    return getUpdateStatus()
  }

  if (checking || downloading) {
    if (manual) manualCheckActive = true
    return getUpdateStatus()
  }

  manualCheckActive = manual
  checking = true
  setStatus({ state: 'checking', error: undefined })

  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    // Error event handler already updates state/notifies when appropriate
    if (checking) {
      checking = false
      const msg = err instanceof Error ? err.message : String(err || 'Не удалось проверить обновления')
      if (manual) {
        setStatus({ state: 'error', error: msg })
        const payload: UpdateErrorEvent = { message: msg }
        sendEvent?.('update:error', payload)
      } else if (getUpdateStatus().state !== 'downloaded') {
        setStatus({ state: 'idle', error: undefined })
      }
      manualCheckActive = false
    }
  }

  return getUpdateStatus()
}

export function installUpdate(): void {
  if (!app.isPackaged || status.state !== 'downloaded') return
  // Ensure minimize-to-tray close interception does not block quitAndInstall
  onBeforeQuitInstall?.()
  autoUpdater.quitAndInstall(false, true)
}
