import { app, net } from 'electron'
import { createHash } from 'crypto'
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync
} from 'fs'
import { basename, extname, join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type { AudioQuality, OfflineCacheStats, OfflineDownloadProgress, OfflineTrackItem, Track } from '../shared/types'
import { db, getTrack, makeOfflineTrackKey, upsertTracks } from './db'
import { coversDir } from './scanner'
import {
  hasValidImageMagicBytes,
  isAllowedAudioFile,
  isAllowedImageFile,
  isPathInsideDir,
  isSafeHttpUrl,
  resolveSafeChildPath,
  sanitizeFileBase
} from './security'
import { downloadSoundCloudTrackToFile, getSoundCloudToken, searchSoundCloudTrack } from './soundcloudAuth'
import { downloadYandexTrackToFile, getYandexToken, searchYandexTrack } from './yandexAuth'
import { downloadToDirectory } from './ytdlp'

interface OfflineRow {
  track_key: string
  track_id: string
  file_path: string
  title: string
  artist: string
  album: string
  duration: number
  source: string
  ref: string
  cover_path: string
  size_bytes: number
  downloaded_at: number
}

export function offlineCacheDir(): string {
  const dir = join(app.getPath('userData'), 'offline_cache')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function offlineCoversDir(): string {
  const dir = join(offlineCacheDir(), 'covers')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function legacyCacheDir(): string {
  return join(app.getPath('userData'), 'cache')
}

function isAllowedCacheFile(filePath: string): boolean {
  if (!filePath || !isAllowedAudioFile(filePath)) return false
  return isPathInsideDir(filePath, offlineCacheDir()) || isPathInsideDir(filePath, legacyCacheDir())
}

function safeFileBase(trackKey: string): string {
  const hash = createHash('sha1').update(trackKey).digest('hex').slice(0, 14)
  const slug = sanitizeFileBase(trackKey, '').slice(0, 32)
  return slug ? `${slug}_${hash}` : `track_${hash}`
}

function coverUrlFromPath(coverPath: string, fallbackCover = ''): string {
  if (coverPath && isAllowedImageFile(coverPath) && existsSync(coverPath)) {
    if (isPathInsideDir(coverPath, offlineCoversDir())) {
      return `wave://offline-cover/${encodeURIComponent(basename(coverPath))}`
    }
    if (isPathInsideDir(coverPath, coversDir())) {
      return `wave://cover/${encodeURIComponent(basename(coverPath))}`
    }
  }
  return fallbackCover
}

function rowToItem(r: OfflineRow, fallbackCover = ''): OfflineTrackItem {
  const validSource = (
    ['local', 'deezer', 'youtube', 'yandex', 'spotify', 'soundcloud'].includes(r.source) ? r.source : 'youtube'
  ) as Track['source']
  return {
    trackKey: r.track_key,
    trackId: r.track_id || r.track_key,
    filePath: r.file_path,
    title: r.title,
    artist: r.artist ?? '',
    album: r.album ?? '',
    duration: Number(r.duration) || 0,
    source: validSource,
    ref: r.ref ?? '',
    coverPath: r.cover_path ?? '',
    cover: coverUrlFromPath(r.cover_path, fallbackCover),
    sizeBytes: Number(r.size_bytes) || 0,
    downloadedAt: Number(r.downloaded_at) || Date.now()
  }
}

/** Ensures offline_cache directory exists and migrates any legacy tracks.cached_path entries into offline_tracks. */
export function initOfflineCache(): void {
  offlineCacheDir()
  offlineCoversDir()
  try {
    const legacy = db()
      .prepare("SELECT * FROM tracks WHERE cached_path IS NOT NULL AND cached_path != ''")
      .all() as {
      id: string
      title: string
      artist: string
      album: string
      duration: number
      cover: string
      source: string
      ref: string
      cached_path: string
      added_at: number
    }[]
    const ins = db().prepare(`
      INSERT OR IGNORE INTO offline_tracks(
        track_key, track_id, file_path, title, artist, album, duration, source, ref, cover_path, size_bytes, downloaded_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `)
    for (const r of legacy) {
      if (!r.cached_path || !isAllowedCacheFile(r.cached_path) || !existsSync(r.cached_path)) continue
      const key = makeOfflineTrackKey({ id: r.id, artist: r.artist, title: r.title })
      let size = 0
      try {
        size = statSync(r.cached_path).size
      } catch {
        continue
      }
      let coverPath = ''
      if (r.cover?.startsWith('wave://cover/')) {
        try {
          const name = decodeURIComponent(r.cover.slice('wave://cover/'.length))
          const full = resolveSafeChildPath(coversDir(), name)
          if (full && isAllowedImageFile(full) && existsSync(full)) coverPath = full
        } catch {
          /* ignore malformed URI */
        }
      }
      ins.run(
        key,
        r.id,
        r.cached_path,
        r.title,
        r.artist ?? '',
        r.album ?? '',
        Number(r.duration) || 0,
        r.source ?? 'youtube',
        r.ref ?? '',
        coverPath,
        size,
        Number(r.added_at) || Date.now()
      )
    }
  } catch {
    /* migration is best-effort */
  }
}

function verifyRowOrPrune(row: OfflineRow | undefined): OfflineTrackItem | null {
  if (!row) return null
  if (!row.file_path || !isAllowedCacheFile(row.file_path) || !existsSync(row.file_path)) {
    db().prepare('DELETE FROM offline_tracks WHERE track_key=?').run(row.track_key)
    if (row.track_id) {
      db().prepare('UPDATE tracks SET cached_path=NULL WHERE id=?').run(row.track_id)
    }
    return null
  }
  return rowToItem(row)
}

/**
 * Checks if a track exists in offline_tracks on disk (matches by track_id OR normalized artist::title track_key).
 * Returns immediately with zero network calls.
 */
export function findOfflineTrack(trackOrId: Track | string): OfflineTrackItem | null {
  if (typeof trackOrId === 'string') {
    const clean = trackOrId.trim()
    if (!clean) return null
    const direct = db()
      .prepare('SELECT * FROM offline_tracks WHERE track_id=? OR track_key=? LIMIT 1')
      .get(clean, clean) as OfflineRow | undefined
    const verified = verifyRowOrPrune(direct)
    if (verified) return verified

    const saved = getTrack(clean)
    if (saved) {
      const key = makeOfflineTrackKey(saved)
      const byKey = db().prepare('SELECT * FROM offline_tracks WHERE track_key=? LIMIT 1').get(key) as
        | OfflineRow
        | undefined
      return verifyRowOrPrune(byKey)
    }
    return null
  }

  const key = makeOfflineTrackKey(trackOrId)
  const row = db()
    .prepare('SELECT * FROM offline_tracks WHERE track_id=? OR track_key=? LIMIT 1')
    .get(trackOrId.id, key) as OfflineRow | undefined
  return verifyRowOrPrune(row)
}

export function findOfflineTrackByMeta(artist: string, title: string): OfflineTrackItem | null {
  const key = makeOfflineTrackKey({ artist, title })
  if (!key) return null
  const row = db().prepare('SELECT * FROM offline_tracks WHERE track_key=? LIMIT 1').get(key) as
    | OfflineRow
    | undefined
  return verifyRowOrPrune(row)
}

async function downloadCoverOffline(t: Track, safeBase: string): Promise<string> {
  const cover = (t.cover || '').trim()
  if (!cover) return ''
  const cleanBase = sanitizeFileBase(safeBase, 'cover')
  try {
    if (cover.startsWith('wave://offline-cover/')) {
      const name = decodeURIComponent(cover.slice('wave://offline-cover/'.length))
      const p = resolveSafeChildPath(offlineCoversDir(), name)
      return p && isAllowedImageFile(p) && existsSync(p) ? p : ''
    }
    if (cover.startsWith('wave://cover/')) {
      const name = decodeURIComponent(cover.slice('wave://cover/'.length))
      const src = resolveSafeChildPath(coversDir(), name)
      if (src && isAllowedImageFile(src) && existsSync(src)) {
        const ext = extname(src).toLowerCase()
        const dest = resolveSafeChildPath(offlineCoversDir(), `${cleanBase}${ext || '.jpg'}`)
        if (dest) {
          if (!existsSync(dest)) copyFileSync(src, dest)
          return dest
        }
      }
      return ''
    }
    if (!isSafeHttpUrl(cover)) return ''
    const dest = resolveSafeChildPath(offlineCoversDir(), `${cleanBase}.jpg`)
    if (!dest) return ''
    if (existsSync(dest)) return dest
    const res = await net.fetch(cover, { signal: AbortSignal.timeout(10000) })
    if (!res.ok || !res.body) return ''
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(dest))
    if (!existsSync(dest) || !hasValidImageMagicBytes(dest, false)) {
      try {
        if (existsSync(dest)) unlinkSync(dest)
      } catch {
        /* ignore */
      }
      return ''
    }
    return dest
  } catch {
    return ''
  }
}

export async function downloadTrackOffline(t: Track, quality: AudioQuality = '320'): Promise<OfflineTrackItem | null> {
  upsertTracks([t])
  if (t.source === 'local') return null

  const existing = findOfflineTrack(t)
  if (existing) {
    db().prepare('UPDATE tracks SET cached_path=? WHERE id=?').run(existing.filePath, t.id)
    return existing
  }

  const dir = offlineCacheDir()
  const key = makeOfflineTrackKey(t)
  const base = safeFileBase(key)
  let filePath: string | null = null

  // 1. Native Yandex download (320k / 192k)
  if (t.source === 'yandex' && getYandexToken()) {
    try {
      filePath = await downloadYandexTrackToFile(t.ref, quality, dir, base)
    } catch {
      filePath = null
    }
  }

  // 2. Native SoundCloud download (works both with OAuth token and public client_id)
  if (!filePath && t.source === 'soundcloud') {
    try {
      filePath = await downloadSoundCloudTrackToFile(t.ref, dir, base)
    } catch {
      filePath = null
    }
  }

  // 3. Spotify: try connected Yandex (320k) or SoundCloud first for highest speed/quality
  if (!filePath && t.source === 'spotify') {
    if (getYandexToken()) {
      try {
        const ym = await searchYandexTrack(t.artist, t.title)
        if (ym) filePath = await downloadYandexTrackToFile(ym.id, quality, dir, base)
      } catch {
        filePath = null
      }
    }
    if (!filePath && getSoundCloudToken()) {
      try {
        const sc = await searchSoundCloudTrack(t.artist, t.title)
        if (sc) filePath = await downloadSoundCloudTrackToFile(sc.ref, dir, base)
      } catch {
        filePath = null
      }
    }
  }

  // 4. Universal yt-dlp fallback for Deezer / YouTube / Spotify / region-blocked tracks
  if (!filePath) {
    try {
      filePath = await downloadToDirectory(t, dir, base)
    } catch {
      filePath = null
    }
  }

  if (!filePath || !isPathInsideDir(filePath, dir) || !isAllowedAudioFile(filePath) || !existsSync(filePath)) {
    return null
  }

  const coverPath = await downloadCoverOffline(t, base)
  const sizeBytes = statSync(filePath).size
  const now = Date.now()

  db()
    .prepare(
      `INSERT INTO offline_tracks(
         track_key, track_id, file_path, title, artist, album, duration, source, ref, cover_path, size_bytes, downloaded_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(track_key) DO UPDATE SET
         track_id=excluded.track_id,
         file_path=excluded.file_path,
         title=excluded.title,
         artist=excluded.artist,
         album=excluded.album,
         duration=CASE WHEN excluded.duration>0 THEN excluded.duration ELSE duration END,
         source=excluded.source,
         ref=excluded.ref,
         cover_path=CASE WHEN excluded.cover_path!='' THEN excluded.cover_path ELSE cover_path END,
         size_bytes=excluded.size_bytes,
         downloaded_at=excluded.downloaded_at`
    )
    .run(
      key,
      t.id,
      filePath,
      t.title,
      t.artist ?? '',
      t.album ?? '',
      Number(t.duration) || 0,
      t.source,
      t.ref,
      coverPath,
      sizeBytes,
      now
    )

  const localCoverUrl = coverUrlFromPath(coverPath, t.cover)
  db()
    .prepare('UPDATE tracks SET cached_path=?, cover=CASE WHEN ?!=\'\' THEN ? ELSE cover END WHERE id=?')
    .run(filePath, localCoverUrl, localCoverUrl, t.id)

  return findOfflineTrack(t)
}

let cancelBatchFlag = false

export function cancelOfflineDownloadBatch(): void {
  cancelBatchFlag = true
}

export async function downloadPlaylistOfflineBatch(
  tracks: Track[],
  title: string,
  quality: AudioQuality,
  onProgress: (p: OfflineDownloadProgress) => void
): Promise<OfflineDownloadProgress> {
  cancelBatchFlag = false
  upsertTracks(tracks)
  const total = tracks.length
  let done = 0
  let failed = 0
  onProgress({ title, done: 0, total, failed: 0 })

  for (const t of tracks) {
    if (cancelBatchFlag) {
      const state: OfflineDownloadProgress = { title, done, total, failed, finished: true, cancelled: true }
      onProgress(state)
      return state
    }
    const label = `${t.artist} — ${t.title}`
    onProgress({ title, done, total, failed, currentTrack: label, currentTrackId: t.id })

    if (t.source === 'local' || findOfflineTrack(t)) {
      done++
      onProgress({ title, done, total, failed, currentTrack: label, currentTrackId: t.id })
      continue
    }

    const saved = await downloadTrackOffline(t, quality).catch(() => null)
    if (!saved) failed++
    done++
    onProgress({ title, done, total, failed, currentTrack: label, currentTrackId: t.id })
  }

  const finalState: OfflineDownloadProgress = { title, done, total, failed, finished: true }
  onProgress(finalState)
  return finalState
}

export function listOfflineTracks(): OfflineTrackItem[] {
  const rows = db().prepare('SELECT * FROM offline_tracks ORDER BY downloaded_at DESC').all() as OfflineRow[]
  const out: OfflineTrackItem[] = []
  for (const row of rows) {
    const valid = verifyRowOrPrune(row)
    if (valid) out.push(valid)
  }
  return out
}

export function getOfflineFlags(): { ids: string[]; keys: string[] } {
  const items = listOfflineTracks()
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const it of items) {
    if (it.trackId) ids.add(it.trackId)
    keys.add(it.trackKey)
  }
  // Also include any tracks rows whose cached_path matches an offline file
  const extra = db()
    .prepare("SELECT id, cached_path FROM tracks WHERE cached_path IS NOT NULL AND cached_path != ''")
    .all() as { id: string; cached_path: string }[]
  for (const r of extra) {
    if (r.cached_path && isAllowedCacheFile(r.cached_path) && existsSync(r.cached_path)) ids.add(r.id)
  }
  return { ids: [...ids], keys: [...keys] }
}

export function deleteOfflineTrack(trackKeyOrId: string): boolean {
  if (typeof trackKeyOrId !== 'string' || !trackKeyOrId.trim() || trackKeyOrId.includes('\0')) return false
  const row = db()
    .prepare('SELECT * FROM offline_tracks WHERE track_key=? OR track_id=? LIMIT 1')
    .get(trackKeyOrId, trackKeyOrId) as OfflineRow | undefined
  if (!row) return false

  const cacheRoot = offlineCacheDir()
  const legacyRoot = legacyCacheDir()
  if (
    row.file_path &&
    existsSync(row.file_path) &&
    (isPathInsideDir(row.file_path, cacheRoot) || isPathInsideDir(row.file_path, legacyRoot))
  ) {
    try {
      unlinkSync(row.file_path)
    } catch {
      /* ignore locked file */
    }
  }
  if (row.cover_path && existsSync(row.cover_path) && isPathInsideDir(row.cover_path, cacheRoot)) {
    try {
      unlinkSync(row.cover_path)
    } catch {
      /* ignore */
    }
  }
  db().prepare('DELETE FROM offline_tracks WHERE track_key=?').run(row.track_key)
  if (row.track_id) {
    db().prepare('UPDATE tracks SET cached_path=NULL WHERE id=?').run(row.track_id)
  }
  db().prepare('UPDATE tracks SET cached_path=NULL WHERE cached_path=?').run(row.file_path)
  return true
}

function calcDirBytes(dir: string): number {
  if (!existsSync(dir)) return 0
  let total = 0
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) total += calcDirBytes(full)
      else {
        try {
          total += statSync(full).size
        } catch {
          /* skip */
        }
      }
    }
  } catch {
    /* skip */
  }
  return total
}

export function getOfflineCacheStats(): OfflineCacheStats {
  const items = listOfflineTracks()
  const cachePath = offlineCacheDir()
  let totalBytes = calcDirBytes(cachePath)
  // Also include migrated legacy cache files still referenced by offline_tracks outside offline_cache
  for (const it of items) {
    if (it.filePath && existsSync(it.filePath) && !isPathInsideDir(it.filePath, cachePath)) {
      try {
        totalBytes += statSync(it.filePath).size
      } catch {
        /* skip */
      }
    }
  }
  const totalMb = Math.round((totalBytes / (1024 * 1024)) * 100) / 100
  return {
    trackCount: items.length,
    totalBytes,
    totalMb,
    cachePath
  }
}

export function clearOfflineCache(): OfflineCacheStats {
  const cachePath = offlineCacheDir()
  const legacyPath = legacyCacheDir()
  try {
    rmSync(cachePath, { recursive: true, force: true })
  } catch {
    /* best effort */
  }
  if (existsSync(legacyPath)) {
    try {
      rmSync(legacyPath, { recursive: true, force: true })
    } catch {
      /* best effort */
    }
  }
  offlineCacheDir()
  offlineCoversDir()
  db().prepare('DELETE FROM offline_tracks').run()
  db().prepare('UPDATE tracks SET cached_path=NULL').run()
  return {
    trackCount: 0,
    totalBytes: 0,
    totalMb: 0,
    cachePath
  }
}
