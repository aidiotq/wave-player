import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { createWriteStream, existsSync } from 'fs'
import { basename, join } from 'path'
import { Readable } from 'stream'
import type { UpdateStatus } from '../shared/types'
import { isPathInsideDir, isSafeHttpUrl, openSafeExternalUrl, resolveSafeChildPath } from './security'

const GH_OWNER = 'aidiotq'
const GH_REPO = 'wave-player'
const GH_RELEASE_HOSTS = ['github.com'] as const
const GH_DOWNLOAD_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'] as const

let status: UpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion()
}
let listener: ((s: UpdateStatus) => void) | null = null
let checking = false
let downloading = false

function emit(next: Partial<UpdateStatus>): UpdateStatus {
  status = { ...status, ...next, currentVersion: app.getVersion() }
  listener?.(status)
  return status
}

export function onUpdateStatusChange(cb: (s: UpdateStatus) => void): void {
  listener = cb
}

export function getUpdateStatus(): UpdateStatus {
  return { ...status, currentVersion: app.getVersion() }
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0
    const db = pb[i] ?? 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}

function hasNativeAppUpdateYml(): boolean {
  if (!app.isPackaged) return false
  return existsSync(join(process.resourcesPath, 'app-update.yml'))
}

export function initAutoUpdater(): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false

  autoUpdater.on('checking-for-update', () => {
    emit({ state: 'checking', error: undefined })
  })

  autoUpdater.on('update-available', (info) => {
    emit({
      state: 'available',
      latestVersion: info.version,
      releaseName: info.releaseName ?? `Wave Player v${info.version}`,
      releaseUrl: `https://github.com/${GH_OWNER}/${GH_REPO}/releases/tag/v${info.version}`,
      mode: 'native',
      progress: 0,
      error: undefined
    })
  })

  autoUpdater.on('update-not-available', () => {
    // Only mark not-available if portable fallback didn't already find a newer release
    if (status.state !== 'available' && status.state !== 'downloading' && status.state !== 'downloaded') {
      emit({ state: 'not-available', error: undefined })
    }
  })

  autoUpdater.on('download-progress', (p) => {
    emit({ state: 'downloading', progress: Math.min(100, Math.max(0, Math.round(p.percent))), mode: 'native' })
  })

  autoUpdater.on('update-downloaded', (info) => {
    downloading = false
    emit({
      state: 'downloaded',
      latestVersion: info.version,
      progress: 100,
      mode: 'native',
      error: undefined
    })
  })

  autoUpdater.on('error', () => {
    // Handled gracefully by checkViaGitHubApi fallback — never throw unhandled error dialogs
    downloading = false
  })
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function checkViaGitHubApi(): Promise<UpdateStatus> {
  try {
    const res = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Wave-Player/${app.getVersion()}`
      },
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok) {
      return emit({ state: 'idle', error: undefined })
    }
    const rel = (await res.json()) as any
    const tag = String(rel?.tag_name || '').trim()
    const latestVersion = tag.replace(/^v/i, '')
    if (!latestVersion) return emit({ state: 'not-available' })

    if (compareVersions(latestVersion, app.getVersion()) > 0) {
      const assets = Array.isArray(rel.assets) ? rel.assets : []
      const preferred =
        assets.find((a: any) => /\.exe$/i.test(String(a?.name || ''))) ??
        assets.find((a: any) => /\.zip$/i.test(String(a?.name || ''))) ??
        assets[0]
      const rawReleaseUrl = String(rel?.html_url || '')
      const safeReleaseUrl = isSafeHttpUrl(rawReleaseUrl, { allowedHosts: GH_RELEASE_HOSTS, httpsOnly: true })
        ? rawReleaseUrl
        : `https://github.com/${GH_OWNER}/${GH_REPO}/releases/latest`
      const rawDownloadUrl = preferred?.browser_download_url ? String(preferred.browser_download_url) : ''
      const safeDownloadUrl = isSafeHttpUrl(rawDownloadUrl, { allowedHosts: GH_DOWNLOAD_HOSTS, httpsOnly: true })
        ? rawDownloadUrl
        : undefined
      return emit({
        state: 'available',
        latestVersion,
        releaseName: String(rel?.name || `Wave Player v${latestVersion}`),
        releaseUrl: safeReleaseUrl,
        downloadUrl: safeDownloadUrl,
        mode: 'portable',
        progress: 0,
        error: undefined
      })
    }
    return emit({ state: 'not-available', latestVersion, error: undefined })
  } catch {
    return emit({ state: 'idle' })
  }
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (checking || downloading) return getUpdateStatus()
  checking = true
  emit({ state: 'checking', error: undefined })
  try {
    if (hasNativeAppUpdateYml()) {
      try {
        const res = await autoUpdater.checkForUpdates()
        if (res?.updateInfo && compareVersions(res.updateInfo.version, app.getVersion()) > 0) {
          return getUpdateStatus()
        }
      } catch {
        // Portable builds or releases without latest.yml fall back cleanly to GitHub Releases API
      }
    }
    return await checkViaGitHubApi()
  } finally {
    checking = false
  }
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  if (downloading) return getUpdateStatus()
  if (status.state !== 'available') return getUpdateStatus()

  if (status.mode === 'native' && hasNativeAppUpdateYml()) {
    downloading = true
    emit({ state: 'downloading', progress: 0, error: undefined })
    try {
      await autoUpdater.downloadUpdate()
      return getUpdateStatus()
    } catch (e) {
      downloading = false
      // Fallback to GitHub Releases direct download if native fails
      if (!status.downloadUrl) {
        return emit({ state: 'error', error: e instanceof Error ? e.message : 'Ошибка загрузки обновления' })
      }
    }
  }

  // Portable / GitHub Releases asset streaming download with real progress bar
  if (!status.downloadUrl || !isSafeHttpUrl(status.downloadUrl, { allowedHosts: GH_DOWNLOAD_HOSTS, httpsOnly: true })) {
    if (status.releaseUrl) {
      await openSafeExternalUrl(status.releaseUrl, { allowedHosts: GH_RELEASE_HOSTS, httpsOnly: true })
    }
    return getUpdateStatus()
  }

  downloading = true
  emit({ state: 'downloading', progress: 0, error: undefined })
  try {
    const res = await fetch(status.downloadUrl, {
      headers: { 'User-Agent': `Wave-Player/${app.getVersion()}` },
      signal: AbortSignal.timeout(300_000)
    })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

    const totalBytes = Number(res.headers.get('content-length') || 0)
    const urlPath = new URL(status.downloadUrl).pathname
    const rawName = basename(decodeURIComponent(urlPath.split('/').pop() || `WavePlayer-${status.latestVersion}.zip`))
    const safeName = rawName.replace(/[<>:"/\\|?*\0]/g, '_').replace(/^\.+/, '_') || `WavePlayer-${status.latestVersion}.zip`
    const downloadsDir = app.getPath('downloads')
    const destPath = resolveSafeChildPath(downloadsDir, safeName)
    if (!destPath) throw new Error('Некорректное имя файла обновления')

    const fileStream = createWriteStream(destPath)
    const nodeStream = Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream)
    let received = 0
    let lastEmit = 0

    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        received += chunk.length
        const now = Date.now()
        if (totalBytes > 0 && now - lastEmit > 120) {
          lastEmit = now
          emit({ state: 'downloading', progress: Math.min(99, Math.round((received / totalBytes) * 100)) })
        }
      })
      nodeStream.on('error', reject)
      fileStream.on('error', reject)
      fileStream.on('finish', () => resolve())
      nodeStream.pipe(fileStream)
    })

    downloading = false
    return emit({
      state: 'downloaded',
      progress: 100,
      downloadedPath: destPath,
      mode: 'portable',
      error: undefined
    })
  } catch (e) {
    downloading = false
    return emit({ state: 'error', error: e instanceof Error ? e.message : 'Не удалось скачать обновление' })
  }
}

export async function installUpdate(): Promise<void> {
  if (status.mode === 'native' && status.state === 'downloaded') {
    autoUpdater.quitAndInstall(false, true)
    return
  }
  if (
    status.downloadedPath &&
    isPathInsideDir(status.downloadedPath, app.getPath('downloads')) &&
    existsSync(status.downloadedPath)
  ) {
    shell.showItemInFolder(status.downloadedPath)
    return
  }
  if (status.releaseUrl) {
    await openSafeExternalUrl(status.releaseUrl, { allowedHosts: GH_RELEASE_HOSTS, httpsOnly: true })
  }
}
