/**
 * Disk LRU Audio Byte Cache (250 MB limit) + Hot Prefix RAM Layer
 *
 * Directory: path.join(app.getPath('userData'), 'audio-byte-cache')
 * Key: stable normalized trackKey (artist::title or track.id), NEVER one-time signed URLs.
 *
 * Features:
 * - Stores complete audio files AND 512 KB prefetched prefixes with { contentType, totalLength, cachedBytes, isComplete, lastAccessed }
 * - Small hot-prefix RAM map (up to 8 entries / ~4.5 MB) for 0ms first-byte delivery on prefetched Next tracks
 * - Strictly asynchronous disk I/O (zero sync writes on track switch)
 * - Windows-safe tail-append staging (.tail -> r+ write at prefixLen -> complete) so prefixes are never corrupted on skip
 * - Automatic LRU eviction when total cached bytes exceed 250 MB
 */

import { app } from 'electron'
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, promises as fsp, type WriteStream } from 'fs'
import { join } from 'path'
import type { StreamCacheStats, Track } from '../shared/types'
import { makeSourceMapKey } from './sourceMapCache'

export interface AudioByteCacheMeta {
  contentType: string
  totalLength: number
  cachedBytes: number
  isComplete: boolean
  lastAccessed: number
}

interface StoredCacheRecord extends AudioByteCacheMeta {
  trackKey: string
  fileName: string
}

export interface AudioByteCacheEntry extends AudioByteCacheMeta {
  trackKey: string
  filePath: string
  hotPrefix: Buffer | null
}

export interface CacheWriteSession {
  write(chunk: Buffer | Uint8Array): void
  finish(complete: boolean): Promise<void>
  abort(): Promise<void>
}

export const AUDIO_BYTE_CACHE_LIMIT_BYTES = 250 * 1024 * 1024 // 250 MB
const EVICT_TARGET_BYTES = 235 * 1024 * 1024 // Hysteresis target after LRU eviction
const MAX_SINGLE_FILE_BYTES = 60 * 1024 * 1024 // 60 MB safety cap per cached audio track
const MIN_COMPLETE_AUDIO_BYTES = 32 * 1024 // Reject tiny broken/error payloads (< 32 KB)
const MAX_HOT_PREFIXES = 8
const MAX_HOT_PREFIX_BYTES = 600 * 1024
const INDEX_SAVE_DEBOUNCE_MS = 2000

/**
 * Detects HTML/JSON/XML error payloads that must NEVER be cached as audio bytes.
 */
export function looksLikeErrorPayload(buf: Uint8Array | Buffer): boolean {
  if (!buf || buf.byteLength === 0) return true
  const head = Buffer.from(buf.buffer, buf.byteOffset, Math.min(buf.byteLength, 96))
    .toString('utf8')
    .trimStart()
    .toLowerCase()
  if (!head) return false
  return (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<xml') ||
    head.startsWith('<?xml') ||
    head.startsWith('{"error"') ||
    head.startsWith('{"message"') ||
    head.startsWith('forbidden') ||
    head.startsWith('not found')
  )
}

/**
 * Validates that a Content-Type header represents an audio/binary media stream
 * and NOT an HTML error page, JSON response, or plain text.
 */
export function isCacheableAudioContentType(contentType: string | null | undefined): boolean {
  const clean = String(contentType || '').split(';')[0]?.trim().toLowerCase() || ''
  if (!clean) return false
  if (
    clean.startsWith('text/') ||
    clean.includes('html') ||
    clean.includes('json') ||
    clean.includes('xml') ||
    clean.includes('javascript')
  ) {
    return false
  }
  return (
    clean.startsWith('audio/') ||
    clean === 'application/octet-stream' ||
    clean === 'binary/octet-stream' ||
    clean === 'video/mp4' ||
    clean === 'video/webm'
  )
}

const entries = new Map<string, StoredCacheRecord>()
const hotPrefixes = new Map<string, Buffer>()
const activeWriters = new Set<string>()
const activeTailMerges = new Set<string>()
const activeReaders = new Map<string, number>()
const pendingUnlinkFiles = new Set<string>()
let cacheEpoch = 0
const keyEpochs = new Map<string, number>()

function getKeyEpoch(trackKey: string): number {
  return keyEpochs.get(trackKey) ?? 0
}

function bumpKeyEpoch(trackKey: string): void {
  keyEpochs.set(trackKey, (keyEpochs.get(trackKey) ?? 0) + 1)
}

let initialized = false
let initPromise: Promise<void> | null = null
let indexSaveTimer: ReturnType<typeof setTimeout> | undefined
let indexDirty = false
let indexWriting = false

export function audioByteCacheDir(): string {
  return join(app.getPath('userData'), 'audio-byte-cache')
}

function indexFilePath(): string {
  return join(audioByteCacheDir(), 'index.json')
}

function fileNameForKey(trackKey: string): string {
  const hash = createHash('sha1').update(trackKey).digest('hex').slice(0, 24)
  return `${hash}.bin`
}

/**
 * Stable cache key derived from normalized artist::title (with track.id fallback).
 * Never depends on ephemeral signed CDN URLs.
 */
export function makeByteCacheTrackKey(
  track: Pick<Track, 'id' | 'artist' | 'title'>,
  forceOriginal = false
): string {
  const base = makeSourceMapKey(track.artist, track.title) || String(track.id || '').trim().toLowerCase()
  if (!base) return ''
  return forceOriginal ? `${base}::orig` : base
}

function setHotPrefix(trackKey: string, buf: Buffer): void {
  if (!buf.length || buf.length > MAX_HOT_PREFIX_BYTES) return
  if (hotPrefixes.has(trackKey)) hotPrefixes.delete(trackKey)
  hotPrefixes.set(trackKey, buf)
  while (hotPrefixes.size > MAX_HOT_PREFIXES) {
    const oldest = hotPrefixes.keys().next().value
    if (!oldest) break
    hotPrefixes.delete(oldest)
  }
}

export function acquireCacheReader(trackKey: string): () => void {
  activeReaders.set(trackKey, (activeReaders.get(trackKey) ?? 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const cur = activeReaders.get(trackKey) ?? 0
    if (cur <= 1) {
      activeReaders.delete(trackKey)
      const fn = fileNameForKey(trackKey)
      if (pendingUnlinkFiles.has(fn) && !activeWriters.has(trackKey)) {
        pendingUnlinkFiles.delete(fn)
        void fsp.unlink(join(audioByteCacheDir(), fn)).catch(() => undefined)
      }
    } else activeReaders.set(trackKey, cur - 1)
  }
}

function isKeyInUse(trackKey: string): boolean {
  return activeWriters.has(trackKey) || (activeReaders.get(trackKey) ?? 0) > 0
}

async function persistIndex(): Promise<void> {
  if (!indexDirty || indexWriting) return
  indexWriting = true
  indexDirty = false
  try {
    const dir = audioByteCacheDir()
    await fsp.mkdir(dir, { recursive: true })
    const out: Record<string, StoredCacheRecord> = {}
    for (const [k, rec] of entries.entries()) {
      out[k] = rec
    }
    const tmp = `${indexFilePath()}.tmp`
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, entries: out }), 'utf8')
    await fsp.rename(tmp, indexFilePath())
  } catch {
    /* best-effort persistence */
  } finally {
    indexWriting = false
    if (indexDirty) scheduleIndexSave()
  }
}

function scheduleIndexSave(): void {
  indexDirty = true
  if (indexSaveTimer) clearTimeout(indexSaveTimer)
  indexSaveTimer = setTimeout(() => {
    indexSaveTimer = undefined
    void persistIndex()
  }, INDEX_SAVE_DEBOUNCE_MS)
}

export async function flushAudioByteCacheIndex(): Promise<void> {
  if (indexSaveTimer) {
    clearTimeout(indexSaveTimer)
    indexSaveTimer = undefined
  }
  await persistIndex()
}

function computeTotalCachedBytes(): number {
  let total = 0
  for (const rec of entries.values()) {
    total += Math.max(0, Number(rec.cachedBytes) || 0)
  }
  return total
}

async function evictIfNeeded(): Promise<void> {
  let total = computeTotalCachedBytes()
  if (total <= AUDIO_BYTE_CACHE_LIMIT_BYTES) return

  const dir = audioByteCacheDir()
  const sorted = [...entries.values()].sort((a, b) => a.lastAccessed - b.lastAccessed)
  let changed = false

  for (const rec of sorted) {
    if (total <= EVICT_TARGET_BYTES) break
    if (isKeyInUse(rec.trackKey)) continue
    entries.delete(rec.trackKey)
    hotPrefixes.delete(rec.trackKey)
    total -= Math.max(0, rec.cachedBytes)
    changed = true
    await fsp.unlink(join(dir, rec.fileName)).catch(() => undefined)
  }

  if (changed) scheduleIndexSave()
}

/**
 * Initializes the disk cache directory and reconciles index.json asynchronously.
 */
export function initAudioByteCache(): Promise<void> {
  if (initialized) return Promise.resolve()
  if (initPromise) return initPromise

  initPromise = (async () => {
    const dir = audioByteCacheDir()
    try {
      await fsp.mkdir(dir, { recursive: true })
      const raw = await fsp.readFile(indexFilePath(), 'utf8').catch(() => '')
      const validFileNames = new Set<string>(['index.json'])

      if (raw.trim()) {
        const parsed = JSON.parse(raw) as { entries?: Record<string, StoredCacheRecord> } | null
        const mapObj = parsed?.entries
        if (mapObj && typeof mapObj === 'object') {
          for (const [k, rec] of Object.entries(mapObj)) {
            if (!k || !rec || typeof rec.fileName !== 'string' || !rec.fileName.endsWith('.bin')) continue
            const fp = join(dir, rec.fileName)
            const st = await fsp.stat(fp).catch(() => null)
            if (!st || !st.isFile() || st.size <= 0) continue

            const totalLength = Number(rec.totalLength) || 0
            const cachedBytes = st.size
            const isComplete = Boolean(rec.isComplete && totalLength > 0 && cachedBytes >= totalLength)
            // Keep complete files across restarts; drop stale partial prefixes from prior sessions
            // (signed URLs from previous runs have expired so old partial prefixes are cleaned up)
            if (!isComplete) {
              await fsp.unlink(fp).catch(() => undefined)
              continue
            }
            const clean: StoredCacheRecord = {
              trackKey: k,
              fileName: rec.fileName,
              contentType: typeof rec.contentType === 'string' && rec.contentType ? rec.contentType : 'audio/mpeg',
              totalLength,
              cachedBytes,
              isComplete: true,
              lastAccessed: Number(rec.lastAccessed) || Date.now()
            }
            entries.set(k, clean)
            validFileNames.add(rec.fileName)
          }
        }
      }

      // Clean up orphan .bin / .part / .tail files (never unlink files created during active startup session!)
      const activeFileNames = new Set<string>(validFileNames)
      for (const rec of entries.values()) activeFileNames.add(rec.fileName)
      for (const k of activeWriters) activeFileNames.add(fileNameForKey(k))
      for (const k of activeReaders.keys()) activeFileNames.add(fileNameForKey(k))
      const files = await fsp.readdir(dir).catch(() => [] as string[])
      for (const name of files) {
        if (activeFileNames.has(name)) continue
        if ((name.endsWith('.part') || name.endsWith('.tail') || name.endsWith('.pre.tmp')) && activeWriters.size > 0) {
          continue
        }
        await fsp.unlink(join(dir, name)).catch(() => undefined)
      }

      await evictIfNeeded()
      scheduleIndexSave()
    } catch {
      /* best-effort startup init */
    } finally {
      initialized = true
      initPromise = null
    }
  })()

  return initPromise
}

/**
 * O(1) RAM lookup for cached audio entry (updates LRU timestamp).
 */
export function getAudioCacheEntry(trackKey: string): AudioByteCacheEntry | null {
  if (!trackKey || activeTailMerges.has(trackKey)) return null
  const rec = entries.get(trackKey)
  if (!rec) return null
  rec.lastAccessed = Date.now()
  scheduleIndexSave()
  return {
    trackKey: rec.trackKey,
    contentType: rec.contentType,
    totalLength: rec.totalLength,
    cachedBytes: rec.cachedBytes,
    isComplete: rec.isComplete,
    lastAccessed: rec.lastAccessed,
    filePath: join(audioByteCacheDir(), rec.fileName),
    hotPrefix: hotPrefixes.get(trackKey) ?? null
  }
}

/**
 * Saves a prefetched prefix (typically first 512 KB) to RAM hot layer immediately
 * and persists it asynchronously to disk.
 */
export async function savePrefetchPrefix(
  trackKey: string,
  data: Buffer,
  contentType: string,
  totalLength: number
): Promise<AudioByteCacheEntry | null> {
  if (!trackKey || !data.length || !isCacheableAudioContentType(contentType) || looksLikeErrorPayload(data)) return null
  if (totalLength > 0 && totalLength < MIN_COMPLETE_AUDIO_BYTES && data.length < MIN_COMPLETE_AUDIO_BYTES) return null
  const existing = entries.get(trackKey)
  if (existing?.isComplete) {
    existing.lastAccessed = Date.now()
    return getAudioCacheEntry(trackKey)
  }
  if (activeWriters.has(trackKey)) return null

  activeWriters.add(trackKey)
  const dir = audioByteCacheDir()
  const fileName = fileNameForKey(trackKey)
  const finalPath = join(dir, fileName)
  const tmpPath = join(dir, `${fileName}.${Date.now()}.pre.tmp`)

  try {
    await fsp.mkdir(dir, { recursive: true })
    await fsp.writeFile(tmpPath, data)
    // Wait briefly if a reader happened to hold finalPath
    if ((activeReaders.get(trackKey) ?? 0) === 0) {
      await fsp.rename(tmpPath, finalPath)
    } else {
      await fsp.unlink(tmpPath).catch(() => undefined)
      return null
    }

    const cleanType = (contentType || 'audio/mpeg').split(';')[0]?.trim() || 'audio/mpeg'
    const isComplete = totalLength > 0 && data.length >= totalLength
    const rec: StoredCacheRecord = {
      trackKey,
      fileName,
      contentType: cleanType,
      totalLength: totalLength > 0 ? totalLength : isComplete ? data.length : 0,
      cachedBytes: data.length,
      isComplete,
      lastAccessed: Date.now()
    }
    entries.set(trackKey, rec)
    if (data.length <= MAX_HOT_PREFIX_BYTES) {
      setHotPrefix(trackKey, data)
    }
    scheduleIndexSave()
    void evictIfNeeded()
    return getAudioCacheEntry(trackKey)
  } catch {
    await fsp.unlink(tmpPath).catch(() => undefined)
    return null
  } finally {
    activeWriters.delete(trackKey)
  }
}

/**
 * Starts a tee-to-cache write session from byte 0 (used when streaming a fresh uncached track).
 */
export function beginFullWriteSession(
  trackKey: string,
  contentType: string,
  totalLength: number
): CacheWriteSession | null {
  if (!trackKey || activeWriters.has(trackKey) || !isCacheableAudioContentType(contentType)) return null
  if (totalLength > MAX_SINGLE_FILE_BYTES) return null
  if (totalLength > 0 && totalLength < MIN_COMPLETE_AUDIO_BYTES) return null
  const existing = entries.get(trackKey)
  if (existing?.isComplete) return null

  activeWriters.add(trackKey)
  const startCacheEpoch = cacheEpoch
  const startKeyEpoch = getKeyEpoch(trackKey)
  const dir = audioByteCacheDir()
  const fileName = fileNameForKey(trackKey)
  const finalPath = join(dir, fileName)
  const partPath = join(dir, `${fileName}.${Date.now()}.part`)

  let ws: WriteStream | null = null
  let bytesWritten = 0
  let closed = false
  let failed = false
  const prefixChunks: Buffer[] = []
  let prefixCollected = 0

  // Ensure directory exists asynchronously before first write? Use createWriteStream after mkdir check
  const initDirPromise = fsp.mkdir(dir, { recursive: true }).catch(() => undefined)
  const pendingBuffers: Buffer[] = []
  let streamReady = false

  void initDirPromise.then(() => {
    if (closed || failed) return
    try {
      ws = createWriteStream(partPath)
      ws.on('error', () => {
        failed = true
      })
      streamReady = true
      for (const b of pendingBuffers) {
        if (!failed && !closed) ws.write(b)
      }
      pendingBuffers.length = 0
    } catch {
      failed = true
    }
  })

  const closeStream = async (): Promise<void> => {
    await initDirPromise
    if (!ws) return
    const stream = ws
    ws = null
    await new Promise<void>((resolve) => {
      if (stream.closed || stream.destroyed) {
        resolve()
        return
      }
      stream.once('close', () => resolve())
      stream.once('error', () => resolve())
      try {
        stream.end()
      } catch {
        resolve()
      }
    })
  }

  return {
    write(chunk: Buffer | Uint8Array): void {
      if (closed || failed || !chunk.byteLength) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      if (bytesWritten === 0 && looksLikeErrorPayload(buf)) {
        failed = true
        return
      }
      bytesWritten += buf.length
      if (bytesWritten > MAX_SINGLE_FILE_BYTES) {
        failed = true
        return
      }
      if (prefixCollected < MAX_HOT_PREFIX_BYTES) {
        const take = Math.min(buf.length, MAX_HOT_PREFIX_BYTES - prefixCollected)
        prefixChunks.push(take === buf.length ? buf : buf.subarray(0, take))
        prefixCollected += take
      }
      if (streamReady && ws) {
        ws.write(buf)
      } else {
        pendingBuffers.push(buf)
      }
    },

    async finish(complete: boolean): Promise<void> {
      if (closed) return
      closed = true
      try {
        await closeStream()
        const isActuallyComplete =
          complete &&
          !failed &&
          bytesWritten >= MIN_COMPLETE_AUDIO_BYTES &&
          (totalLength <= 0 || bytesWritten >= totalLength)
        const isUsefulPrefix =
          !failed &&
          totalLength > 0 &&
          bytesWritten >= 64 * 1024 &&
          bytesWritten > (entries.get(trackKey)?.cachedBytes ?? 0)

        const epochValid = cacheEpoch === startCacheEpoch && getKeyEpoch(trackKey) === startKeyEpoch
        if (epochValid && (isActuallyComplete || isUsefulPrefix) && (activeReaders.get(trackKey) ?? 0) === 0) {
          await fsp.rename(partPath, finalPath)
          const cleanType = (contentType || 'audio/mpeg').split(';')[0]?.trim() || 'audio/mpeg'
          const finalTotal = totalLength > 0 ? totalLength : bytesWritten
          const rec: StoredCacheRecord = {
            trackKey,
            fileName,
            contentType: cleanType,
            totalLength: finalTotal,
            cachedBytes: bytesWritten,
            isComplete: isActuallyComplete,
            lastAccessed: Date.now()
          }
          entries.set(trackKey, rec)
          if (!isActuallyComplete && prefixChunks.length > 0) {
            setHotPrefix(trackKey, Buffer.concat(prefixChunks))
          } else if (isActuallyComplete) {
            hotPrefixes.delete(trackKey)
          }
          scheduleIndexSave()
          void evictIfNeeded()
        } else {
          await fsp.unlink(partPath).catch(() => undefined)
        }
      } catch {
        await fsp.unlink(partPath).catch(() => undefined)
      } finally {
        activeWriters.delete(trackKey)
      }
    },

    async abort(): Promise<void> {
      if (closed) return
      closed = true
      failed = true
      pendingBuffers.length = 0
      try {
        await closeStream()
      } finally {
        await fsp.unlink(partPath).catch(() => undefined)
        activeWriters.delete(trackKey)
      }
    }
  }
}

/**
 * Starts a tail-append session for bytes `[prefixLen .. totalLength-1]` while streaming
 * the tail of a prefetched track. Stages to a `.tail` file so skipping never corrupts
 * the cached prefix; once complete, merges into `.bin` at offset `prefixLen` and marks `isComplete: true`.
 */
export function beginTailAppendSession(
  trackKey: string,
  prefixLen: number,
  contentType: string,
  totalLength: number
): CacheWriteSession | null {
  if (
    !trackKey ||
    prefixLen <= 0 ||
    totalLength <= prefixLen ||
    totalLength > MAX_SINGLE_FILE_BYTES ||
    !isCacheableAudioContentType(contentType)
  ) {
    return null
  }
  if (activeWriters.has(trackKey)) return null
  const existing = entries.get(trackKey)
  if (!existing || existing.isComplete || existing.cachedBytes < prefixLen) return null

  activeWriters.add(trackKey)
  const startCacheEpoch = cacheEpoch
  const startKeyEpoch = getKeyEpoch(trackKey)
  const dir = audioByteCacheDir()
  const fileName = existing.fileName
  const binPath = join(dir, fileName)
  const tailPath = join(dir, `${fileName}.${Date.now()}.tail`)

  let ws: WriteStream | null = null
  let tailBytes = 0
  let closed = false
  let failed = false

  try {
    ws = createWriteStream(tailPath)
    ws.on('error', () => {
      failed = true
    })
  } catch {
    activeWriters.delete(trackKey)
    return null
  }

  const closeStream = async (): Promise<void> => {
    if (!ws) return
    const stream = ws
    ws = null
    await new Promise<void>((resolve) => {
      if (stream.closed || stream.destroyed) {
        resolve()
        return
      }
      stream.once('close', () => resolve())
      stream.once('error', () => resolve())
      try {
        stream.end()
      } catch {
        resolve()
      }
    })
  }

  return {
    write(chunk: Buffer | Uint8Array): void {
      if (closed || failed || !ws || !chunk.byteLength) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      tailBytes += buf.length
      if (prefixLen + tailBytes > totalLength + 1024) {
        failed = true
        return
      }
      ws.write(buf)
    },

    async finish(complete: boolean): Promise<void> {
      if (closed) return
      closed = true
      try {
        await closeStream()
        const epochValid = cacheEpoch === startCacheEpoch && getKeyEpoch(trackKey) === startKeyEpoch
        if (!epochValid || !complete || failed || prefixLen + tailBytes !== totalLength) {
          await fsp.unlink(tailPath).catch(() => undefined)
          return
        }

        // Wait briefly for any prefix ReadStream handle to close (Windows lock safety)
        for (let attempt = 0; attempt < 15; attempt++) {
          if ((activeReaders.get(trackKey) ?? 0) === 0) break
          await new Promise((r) => setTimeout(r, 40))
        }
        if (
          cacheEpoch !== startCacheEpoch ||
          getKeyEpoch(trackKey) !== startKeyEpoch ||
          (activeReaders.get(trackKey) ?? 0) > 0
        ) {
          await fsp.unlink(tailPath).catch(() => undefined)
          return
        }

        // Block concurrent readers while mutating .bin in-place on Windows
        activeTailMerges.add(trackKey)
        try {
          const fh = await fsp.open(binPath, 'r+')
          try {
            let writeOffset = prefixLen
            await new Promise<void>((resolve, reject) => {
              const rs = createReadStream(tailPath, { highWaterMark: 256 * 1024 })
              let settled = false
              const fail = (err: unknown): void => {
                if (settled) return
                settled = true
                if (!rs.destroyed) rs.destroy()
                reject(err)
              }
              rs.on('data', (chunk: string | Buffer) => {
                rs.pause()
                const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
                ;(async () => {
                  let written = 0
                  while (written < buf.length) {
                    const res = await fh.write(buf, written, buf.length - written, writeOffset)
                    if (res.bytesWritten <= 0) throw new Error('short write during tail merge')
                    written += res.bytesWritten
                    writeOffset += res.bytesWritten
                  }
                })()
                  .then(() => {
                    if (!settled) rs.resume()
                  })
                  .catch(fail)
              })
              rs.once('end', () => {
                if (!settled) {
                  settled = true
                  resolve()
                }
              })
              rs.once('error', fail)
            })
            await fh.truncate(totalLength)
          } finally {
            await fh.close()
          }
        } finally {
          activeTailMerges.delete(trackKey)
        }

        await fsp.unlink(tailPath).catch(() => undefined)

        const rec = entries.get(trackKey)
        if (rec) {
          rec.contentType = (contentType || rec.contentType).split(';')[0]?.trim() || rec.contentType
          rec.totalLength = totalLength
          rec.cachedBytes = totalLength
          rec.isComplete = true
          rec.lastAccessed = Date.now()
          hotPrefixes.delete(trackKey)
          scheduleIndexSave()
          void evictIfNeeded()
        }
      } catch {
        await fsp.unlink(tailPath).catch(() => undefined)
      } finally {
        activeWriters.delete(trackKey)
      }
    },

    async abort(): Promise<void> {
      if (closed) return
      closed = true
      failed = true
      try {
        await closeStream()
      } finally {
        await fsp.unlink(tailPath).catch(() => undefined)
        activeWriters.delete(trackKey)
      }
    }
  }
}

export async function deleteAudioCacheEntry(trackKey: string): Promise<void> {
  if (!trackKey) return
  bumpKeyEpoch(trackKey)
  const rec = entries.get(trackKey)
  hotPrefixes.delete(trackKey)
  if (!rec) return
  entries.delete(trackKey)
  scheduleIndexSave()
  if ((activeReaders.get(trackKey) ?? 0) === 0 && !activeWriters.has(trackKey)) {
    await fsp.unlink(join(audioByteCacheDir(), rec.fileName)).catch(() => undefined)
  } else {
    pendingUnlinkFiles.add(rec.fileName)
  }
}

export function getStreamCacheStats(): StreamCacheStats {
  let totalBytes = 0
  let completeCount = 0
  let prefixCount = 0
  for (const rec of entries.values()) {
    totalBytes += Math.max(0, Number(rec.cachedBytes) || 0)
    if (rec.isComplete) completeCount++
    else prefixCount++
  }
  const totalMb = Math.round((totalBytes / (1024 * 1024)) * 100) / 100
  return {
    totalBytes,
    totalMb,
    maxBytes: AUDIO_BYTE_CACHE_LIMIT_BYTES,
    maxMb: 250,
    entryCount: entries.size,
    completeCount,
    prefixCount,
    cachePath: audioByteCacheDir()
  }
}

export async function clearStreamCache(): Promise<StreamCacheStats> {
  cacheEpoch++
  const dir = audioByteCacheDir()
  const busyFiles = new Set<string>()
  for (const k of activeReaders.keys()) busyFiles.add(fileNameForKey(k))
  for (const k of activeWriters) busyFiles.add(fileNameForKey(k))
  entries.clear()
  hotPrefixes.clear()
  try {
    const files = await fsp.readdir(dir).catch(() => [] as string[])
    for (const name of files) {
      if (busyFiles.has(name)) {
        pendingUnlinkFiles.add(name)
        continue
      }
      await fsp.unlink(join(dir, name)).catch(() => undefined)
    }
  } catch {
    /* best effort */
  }
  scheduleIndexSave()
  return getStreamCacheStats()
}
