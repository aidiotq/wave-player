/**
 * Local 127.0.0.1 Streaming 206 Partial Content Proxy + Resilient 5-Stage Cascade
 *
 * Pre-step: Deezer / metadata track hydration (via https://api.deezer.com/track/<id>).
 *   Deezer is STRICTLY a metadata source — never feeds deezer.com or 30s dzcdn.net previews to <audio>.
 *
 * Mandatory Stream Probe (`probeAudioStream`, 2.5s timeout):
 *   Every upstream candidate URL is verified with `GET Range: bytes=0-1023` + exact provider headers
 *   (200/206 + audio/media/octet-stream Content-Type + >0 non-error bytes) BEFORE writing 200/206
 *   headers to `<audio>` or writing into `audioByteCache`. Failing URLs are blacklisted (5m) and
 *   InnerTube clients returning 403 are demoted (10m) while seamlessly continuing the cascade.
 *
 * 5-Stage Cascade:
 *   0: Local file / offline_cache / audioByteCache (isComplete or live verified prefix) / cached URL (probed)
 *   1: Yandex Music (when authed & !forceUncensored — works for Yandex, Spotify, AND Deezer!)
 *   2: Fast InnerTube (known ytVideoId -> Pass A YT Music WEB_REMIX -> Pass B YouTube WEB "<artist> <title> audio")
 *   3: SoundCloud (native / top-5 via trackMatcher, progressive audio/mpeg first -> HLS w/ untouched patchFmp4DurationAndStripSidx)
 *   4: Piped / Invidious public mirror pool race (3s timeout, probed) by discovered videoId
 *   5: yt-dlp.exe (discovered videoId -> ytsearch3:<cleanQuery>, probed, forceful kill() on abort)
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes } from 'crypto'
import { createReadStream, existsSync, statSync } from 'fs'
import { extname } from 'path'
import { net } from 'electron'
import type { FallbackEvent, StreamProxyInfo, Track, WavePerfProvider, WavePerfResolveEvent } from '../shared/types'
import { getSettings, getTrack, upsertTracks } from './db'
import { findOfflineTrack, legacyCacheDir, offlineCacheDir } from './offlineCache'
import { isAllowedAudioFile, isPathInsideDir, isSafeHttpUrl } from './security'
import { isCensoredVariant, stripCensoredTagsForSearch } from './trackResolver'
import { rankTrackCandidates } from './trackMatcher'
import {
  extractDeezerTrackId,
  fetchDeezerTrackMeta,
  hydrateDeezerTrackMetadata,
  isDeezerMetadataTrack,
  isDeezerOrPreviewUrl
} from './deezer'
import {
  extractInnerTubeAudioUrl,
  markInnerTubeClientFailed,
  searchInnerTubeSongCandidates,
  type InnerTubeClientName
} from './fastInnerTube'
import { resolvePipedOrInvidiousStream } from './pipedFallback'
import { parseTotalBytesFromHeaders, probeAudioStream } from './streamProbe'
import { getSourceMapEntry, invalidateSourceMapField, upsertSourceMapEntry } from './sourceMapCache'
import {
  acquireCacheReader,
  beginFullWriteSession,
  beginTailAppendSession,
  deleteAudioCacheEntry,
  getAudioCacheEntry,
  isCacheableAudioContentType,
  makeByteCacheTrackKey,
  type AudioByteCacheEntry,
  type CacheWriteSession
} from './audioByteCache'
import {
  blacklistStreamUrl,
  cacheStreamEntry,
  cancelActivePrefetch,
  getCachedStreamEntry,
  invalidatePrefetch,
  isStreamUrlBlacklisted,
  recordLastServedUrl
} from './prefetchEngine'
import {
  fetchSoundCloudStreamResponse,
  invalidateSoundCloudUrl,
  resolveSoundCloudStream,
  searchSoundCloudTracks
} from './soundcloudAuth'
import {
  getYandexToken,
  invalidateYandexUrl,
  resolveYandexStreamUrl,
  searchYandexTracks
} from './yandexAuth'
import * as yt from './ytdlp'

export { probeAudioStream, type ProbeAudioStreamResult, type ProbeAudioStreamOptions } from './streamProbe'

const MIN_FULL_TRACK_STREAM_BYTES = 250 * 1024 // 250 KB min for >45s tracks
const YT_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wma': 'audio/x-ms-wma',
  '.webm': 'audio/webm'
}

export interface StreamProxyCallbacks {
  sendFallback: (ev: FallbackEvent) => void
  sendPerfResolve: (ev: WavePerfResolveEvent) => void
}

interface ForegroundResolveState {
  resolveId: number
  trackId: string
  controller: AbortController
}

interface ParsedRange {
  hasRange: boolean
  start: number
  end: number | null // inclusive, null means open-ended
}

interface PerfContext {
  trackId: string
  playSeq: number
  startedAt: number
}

let server: Server | null = null
let proxyPort = 0
let proxyToken = ''
let callbacks: StreamProxyCallbacks = {
  sendFallback: () => undefined,
  sendPerfResolve: () => undefined
}

let activeForegroundResolve: ForegroundResolveState | null = null
let foregroundResolveSeq = 0
const emittedPerfSeqs = new Set<number>()
const consumedFreshTokens = new Set<string>()

function consumeFreshOnce(key: string): boolean {
  if (!key) return true
  if (consumedFreshTokens.has(key)) return false
  consumedFreshTokens.add(key)
  if (consumedFreshTokens.size > 200) {
    const oldest = consumedFreshTokens.values().next().value
    if (oldest !== undefined) consumedFreshTokens.delete(oldest)
  }
  return true
}

/**
 * Performs `fetcher(url, init)` with a TTFB-only timeout (cleared immediately once response headers arrive)
 * so long-running `<audio>` streams held under Chromium media backpressure are NEVER aborted mid-song!
 */
async function fetchWithTtfbTimeout(
  url: string,
  init: Omit<RequestInit, 'signal'>,
  ttfbTimeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw Object.assign(new Error('Request aborted'), { name: 'AbortError' })
  }
  const ctrl = new AbortController()
  const onExternalAbort = (): void => ctrl.abort()
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => ctrl.abort(), ttfbTimeoutMs)
  try {
    const fetcher = getFetcher()
    const res = await fetcher(url, { ...init, signal: ctrl.signal })
    clearTimeout(timer)
    return res
  } catch (err) {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onExternalAbort)
    throw err
  }
}

function getFetcher(): typeof fetch {
  if (net && typeof net.fetch === 'function') {
    return net.fetch.bind(net) as typeof fetch
  }
  return globalThis.fetch.bind(globalThis)
}

export function abortActiveForegroundResolve(): void {
  if (!activeForegroundResolve) return
  try {
    activeForegroundResolve.controller.abort()
  } catch {
    /* ignore */
  }
  activeForegroundResolve = null
}

export function getStreamProxyInfo(): StreamProxyInfo {
  return {
    baseUrl: proxyPort > 0 ? `http://127.0.0.1:${proxyPort}` : '',
    token: proxyToken
  }
}

export function getStreamProxyOrigin(): string {
  return proxyPort > 0 ? `http://127.0.0.1:${proxyPort}` : ''
}

function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name) : ''
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : ''
  return name === 'AbortError' || /aborted/i.test(msg)
}

function emitPerfOnce(ctx: PerfContext, provider: WavePerfProvider, prefetchedBytes: boolean): number {
  const resolveMs = Math.max(0, Math.round(performance.now() - ctx.startedAt))
  if (ctx.playSeq > 0 && !emittedPerfSeqs.has(ctx.playSeq)) {
    emittedPerfSeqs.add(ctx.playSeq)
    if (emittedPerfSeqs.size > 120) {
      const oldest = emittedPerfSeqs.values().next().value
      if (oldest !== undefined) emittedPerfSeqs.delete(oldest)
    }
    callbacks.sendPerfResolve({
      trackId: ctx.trackId,
      playSeq: ctx.playSeq,
      resolveMs,
      provider,
      prefetchedBytes
    })
  }
  return resolveMs
}

function baseCorsHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers':
      'Content-Range, Content-Length, Accept-Ranges, Content-Type, X-Wave-Provider, X-Wave-Prefetched, X-Wave-Resolve-Ms',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Accept-Ranges': 'bytes',
    ...(extra ?? {})
  }
}

function parseRangeHeader(raw: string | undefined, knownTotal?: number): ParsedRange {
  if (!raw) return { hasRange: false, start: 0, end: knownTotal ? knownTotal - 1 : null }
  const m = /^bytes=(\d*)-(\d*)$/i.exec(raw.trim())
  if (!m) return { hasRange: false, start: 0, end: knownTotal ? knownTotal - 1 : null }
  if (m[1] === '' && m[2] !== '') {
    const suffix = Number(m[2])
    if (knownTotal && Number.isFinite(suffix) && suffix > 0) {
      return { hasRange: true, start: Math.max(0, knownTotal - suffix), end: knownTotal - 1 }
    }
    return { hasRange: true, start: 0, end: knownTotal ? knownTotal - 1 : null }
  }
  const start = m[1] ? Math.max(0, Number(m[1]) || 0) : 0
  const parsedEnd = m[2] ? Number(m[2]) : null
  const end =
    parsedEnd !== null && Number.isFinite(parsedEnd)
      ? knownTotal
        ? Math.min(parsedEnd, knownTotal - 1)
        : parsedEnd
      : knownTotal
        ? knownTotal - 1
        : null
  return { hasRange: true, start, end }
}

function parseUpstreamTotalBytes(res: Response): number {
  return parseTotalBytesFromHeaders(res.status, res.headers)
}

function isValidUpstreamResponse(res: Response, expectedDurationSec: number, label: string): boolean {
  if (!res.ok && res.status !== 206) {
    console.warn(`[streamProxy] Upstream ${label} rejected: HTTP ${res.status}`)
    void res.body?.cancel().catch(() => undefined)
    return false
  }
  const ct = res.headers.get('content-type') || ''
  if (!isCacheableAudioContentType(ct)) {
    console.warn(`[streamProxy] Upstream ${label} rejected non-audio Content-Type="${ct}" (HTTP ${res.status})`)
    void res.body?.cancel().catch(() => undefined)
    return false
  }
  if (expectedDurationSec > 45) {
    const total = parseUpstreamTotalBytes(res)
    if (total > 0 && total < MIN_FULL_TRACK_STREAM_BYTES) {
      console.warn(`[streamProxy] Rejecting undersized ${label}: ${total}B for ${expectedDurationSec}s track`)
      void res.body?.cancel().catch(() => undefined)
      return false
    }
  }
  return true
}

function isRetriableHttpStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404 || status === 410 || status >= 500
}

function writeBufferChunk(res: ServerResponse, chunk: Buffer | Uint8Array): Promise<boolean> {
  if (res.destroyed || res.writableEnded) return Promise.resolve(false)
  const ok = res.write(chunk)
  if (ok) return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    const onDrain = (): void => {
      res.off('close', onClose)
      res.off('error', onClose)
      resolve(true)
    }
    const onClose = (): void => {
      res.off('drain', onDrain)
      resolve(false)
    }
    res.once('drain', onDrain)
    res.once('close', onClose)
    res.once('error', onClose)
  })
}

function serveDiskFile(
  filePath: string,
  contentType: string,
  req: IncomingMessage,
  res: ServerResponse,
  perfCtx: PerfContext,
  provider: WavePerfProvider,
  prefetchedBytes: boolean,
  onDone?: () => void
): void {
  if (!existsSync(filePath)) {
    onDone?.()
    res.writeHead(404, baseCorsHeaders())
    res.end('not found')
    return
  }
  let size = 0
  try {
    size = statSync(filePath).size
  } catch {
    onDone?.()
    res.writeHead(404, baseCorsHeaders())
    res.end('not found')
    return
  }
  if (size <= 0) {
    onDone?.()
    res.writeHead(404, baseCorsHeaders())
    res.end('empty file')
    return
  }

  const parsed = parseRangeHeader(req.headers.range, size)
  const start = parsed.start
  const end = parsed.end !== null ? Math.min(parsed.end, size - 1) : size - 1

  if (start < 0 || start >= size || start > end) {
    onDone?.()
    res.writeHead(
      416,
      baseCorsHeaders({
        'Content-Type': contentType,
        'Content-Range': `bytes */${size}`
      })
    )
    res.end()
    return
  }

  const resolveMs = emitPerfOnce(perfCtx, provider, prefetchedBytes)
  const headers = baseCorsHeaders({
    'Content-Type': contentType,
    'Content-Length': String(end - start + 1),
    ...(parsed.hasRange ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    'X-Wave-Provider': provider,
    'X-Wave-Prefetched': prefetchedBytes ? '1' : '0',
    'X-Wave-Resolve-Ms': String(resolveMs)
  })

  res.writeHead(parsed.hasRange ? 206 : 200, headers)
  if (req.method === 'HEAD') {
    onDone?.()
    res.end()
    return
  }

  const rs = createReadStream(filePath, { start, end, highWaterMark: 64 * 1024 })
  let finished = false
  const cleanup = (): void => {
    if (finished) return
    finished = true
    onDone?.()
  }
  rs.once('end', cleanup)
  rs.once('close', cleanup)
  rs.once('error', () => {
    cleanup()
    if (!res.writableEnded) res.end()
  })
  res.once('close', () => {
    if (!rs.destroyed) rs.destroy()
    cleanup()
  })
  rs.pipe(res)
}

/**
 * Replies to a HEAD request directly using verified probe metadata (no redundant second fetch).
 */
function serveHeadFromProbe(
  contentType: string,
  totalBytes: number,
  req: IncomingMessage,
  res: ServerResponse,
  perfCtx: PerfContext,
  provider: WavePerfProvider
): void {
  const parsed = parseRangeHeader(req.headers.range, totalBytes > 0 ? totalBytes : undefined)
  const resolveMs = emitPerfOnce(perfCtx, provider, false)
  const canServe206 = parsed.hasRange && totalBytes > 0
  const start = canServe206 ? Math.min(parsed.start, Math.max(0, totalBytes - 1)) : 0
  const end = canServe206
    ? parsed.end !== null
      ? Math.min(parsed.end, totalBytes - 1)
      : totalBytes - 1
    : Math.max(0, totalBytes - 1)

  const headers = baseCorsHeaders({
    'Content-Type': contentType || 'audio/mpeg',
    ...(totalBytes > 0
      ? { 'Content-Length': String(canServe206 ? Math.max(0, end - start + 1) : totalBytes) }
      : {}),
    ...(canServe206 ? { 'Content-Range': `bytes ${start}-${end}/${totalBytes}` } : {}),
    'X-Wave-Provider': provider,
    'X-Wave-Prefetched': '0',
    'X-Wave-Resolve-Ms': String(resolveMs)
  })
  res.writeHead(canServe206 ? 206 : 200, headers)
  res.end()
}

/**
 * Streams an upstream Fetch `Response` immediately chunk-by-chunk into Node `ServerResponse`,
 * enforcing strict 200 vs 206 semantics and optionally teeing bytes into `audioByteCache` when `start === 0`.
 */
async function pipeUpstreamResponse(
  upstream: Response,
  req: IncomingMessage,
  res: ServerResponse,
  perfCtx: PerfContext,
  provider: WavePerfProvider,
  prefetchedBytes: boolean,
  teeInfo?: { trackKey: string; rangeStart: number; expectedDurationSec: number }
): Promise<void> {
  const resolveMs = emitPerfOnce(perfCtx, provider, prefetchedBytes)
  const clientSentRange = Boolean(req.headers.range)
  const parsedClientRange = parseRangeHeader(req.headers.range)
  const rawContentType = upstream.headers.get('content-type') || 'audio/mpeg'
  const contentType = rawContentType.split(';')[0]?.trim() || 'audio/mpeg'
  const rawContentLength = upstream.headers.get('content-length')
  const rawContentRange = upstream.headers.get('content-range')
  const totalBytes = parseUpstreamTotalBytes(upstream)

  // Strict 200 vs 206 Partial Content contract:
  // 1. If client did NOT send Range -> ALWAYS 200 OK with Accept-Ranges: bytes (no Content-Range).
  // 2. If client sent Range AND upstream returned 206 with valid bytes s-e/total -> 206 with exact Content-Range & Content-Length.
  // 3. If client sent Range: bytes=0- AND upstream returned 200 with known totalBytes -> 206 bytes 0-(total-1)/total.
  // 4. Otherwise -> 200 OK (never fabricate mismatched Content-Range).
  const crMatch = rawContentRange ? /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(rawContentRange.trim()) : null
  const upstream206Valid = clientSentRange && upstream.status === 206 && Boolean(crMatch) && Number(crMatch![3]) > 0
  const syntheticFull206 =
    clientSentRange &&
    !upstream206Valid &&
    upstream.status === 200 &&
    totalBytes > 0 &&
    parsedClientRange.start === 0 &&
    parsedClientRange.end === null

  const status = upstream206Valid || syntheticFull206 ? 206 : 200
  const responseContentRange = upstream206Valid
    ? rawContentRange!.trim()
    : syntheticFull206
      ? `bytes 0-${totalBytes - 1}/${totalBytes}`
      : ''
  const computedContentLength = upstream206Valid
    ? String(Math.max(0, Number(crMatch![2]) - Number(crMatch![1]) + 1))
    : syntheticFull206
      ? String(totalBytes)
      : rawContentLength || (totalBytes > 0 ? String(totalBytes) : '')

  const headers = baseCorsHeaders({
    'Content-Type': contentType,
    ...(computedContentLength ? { 'Content-Length': computedContentLength } : {}),
    ...(responseContentRange ? { 'Content-Range': responseContentRange } : {}),
    'X-Wave-Provider': provider,
    'X-Wave-Prefetched': prefetchedBytes ? '1' : '0',
    'X-Wave-Resolve-Ms': String(resolveMs)
  })

  res.writeHead(status, headers)
  if (req.method === 'HEAD' || !upstream.body) {
    void upstream.body?.cancel().catch(() => undefined)
    res.end()
    return
  }

  // Optional tee-to-cache when streaming from offset 0 (only verified audio streams reach here)
  let cacheSession: CacheWriteSession | null = null
  if (
    teeInfo &&
    teeInfo.trackKey &&
    teeInfo.rangeStart === 0 &&
    (totalBytes === 0 || teeInfo.expectedDurationSec <= 45 || totalBytes >= MIN_FULL_TRACK_STREAM_BYTES)
  ) {
    const startsAtZero = upstream.status === 200 || (crMatch !== null && Number(crMatch[1]) === 0)
    if (startsAtZero) {
      cacheSession = beginFullWriteSession(teeInfo.trackKey, contentType, totalBytes)
    }
  }

  const reader = upstream.body.getReader()
  let completed = false
  let clientClosed = false

  const onClientClose = (): void => {
    if (!res.writableEnded) {
      clientClosed = true
      void reader.cancel().catch(() => undefined)
    }
  }
  res.once('close', onClientClose)

  try {
    for (;;) {
      if (clientClosed || res.destroyed) break
      const { done, value } = await reader.read()
      if (done) {
        completed = true
        break
      }
      if (value && value.byteLength > 0) {
        cacheSession?.write(value)
        const canContinue = await writeBufferChunk(res, value)
        if (!canContinue) {
          clientClosed = true
          await reader.cancel().catch(() => undefined)
          break
        }
      }
    }
  } catch {
    /* aborted or upstream closed early */
  } finally {
    res.off('close', onClientClose)
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
    if (cacheSession) {
      void cacheSession.finish(completed && !clientClosed)
    }
  }
}

/**
 * Serves a prefetched prefix (0..prefixLen-1) from RAM/disk and seamlessly streams
 * the tail (prefixLen..end) from upstream in the exact same HTTP 200/206 response.
 * IMPORTANT: Verifies the upstream tail response BEFORE writing HTTP headers so an expired/403
 * tail NEVER corrupts `<audio>` and instead cleanly returns `false` to trigger the 5-stage cascade!
 */
async function servePrefixAndStreamTail(
  entry: AudioByteCacheEntry,
  upstreamUrl: string,
  provider: WavePerfProvider,
  req: IncomingMessage,
  res: ServerResponse,
  perfCtx: PerfContext,
  requestSignal: AbortSignal,
  upstreamHeaders?: Record<string, string>,
  innerTubeClient?: InnerTubeClientName
): Promise<boolean> {
  const totalLength = entry.totalLength
  const prefixLen = entry.cachedBytes
  const parsed = parseRangeHeader(req.headers.range, totalLength)
  const start = parsed.start
  const end = parsed.end !== null ? Math.min(parsed.end, totalLength - 1) : totalLength - 1

  if (start < 0 || start >= totalLength || start > end || start >= prefixLen) {
    return false
  }

  // Case 1: Entire requested range fits inside the cached prefix -> 0ms RAM/disk response, ZERO network!
  if (end < prefixLen || req.method === 'HEAD') {
    const resolveMs = emitPerfOnce(perfCtx, provider, true)
    const headers = baseCorsHeaders({
      'Content-Type': entry.contentType,
      'Content-Length': String(end - start + 1),
      ...(parsed.hasRange ? { 'Content-Range': `bytes ${start}-${end}/${totalLength}` } : {}),
      'X-Wave-Provider': provider,
      'X-Wave-Prefetched': '1',
      'X-Wave-Resolve-Ms': String(resolveMs)
    })
    res.writeHead(parsed.hasRange ? 206 : 200, headers)
    if (req.method === 'HEAD') {
      res.end()
      return true
    }
    if (entry.hotPrefix && entry.hotPrefix.length >= end + 1) {
      res.end(entry.hotPrefix.subarray(start, end + 1))
      return true
    }
    const release = acquireCacheReader(entry.trackKey)
    const rs = createReadStream(entry.filePath, { start, end, highWaterMark: 64 * 1024 })
    let done = false
    const cleanup = (): void => {
      if (done) return
      done = true
      release()
    }
    rs.once('end', cleanup)
    rs.once('close', cleanup)
    rs.once('error', () => {
      cleanup()
      if (!res.writableEnded) res.end()
    })
    res.once('close', () => {
      if (!rs.destroyed) rs.destroy()
      cleanup()
    })
    rs.pipe(res)
    return true
  }

  // Case 2: Request starts inside prefix and extends past prefixLen.
  // Hold cache reader across the tail fetch so eviction/deletion cannot unlink entry.filePath before streaming!
  const releasePrefixReader = acquireCacheReader(entry.trackKey)
  let tailRes: Response | null = null
  try {
    const tailRange = `bytes=${prefixLen}-${end}`
    try {
      tailRes = await fetchWithTtfbTimeout(
        upstreamUrl,
        {
          headers: {
            ...(upstreamHeaders ?? {}),
            Range: tailRange
          }
        },
        4000,
        requestSignal
      )
    } catch {
      tailRes = null
    }

    const tailContentRange = tailRes?.headers.get('content-range')?.trim() || ''
    const tailRangeMatch = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(tailContentRange)
    const tailStartsAtPrefix =
      Boolean(tailRes) &&
      tailRes!.status === 206 &&
      Boolean(tailRangeMatch) &&
      Number(tailRangeMatch![1]) === prefixLen

    if (
      !tailRes ||
      !tailStartsAtPrefix ||
      !tailRes.body ||
      !isCacheableAudioContentType(tailRes.headers.get('content-type'))
    ) {
      if (tailRes && isRetriableHttpStatus(tailRes.status)) {
        blacklistStreamUrl(upstreamUrl)
        if (innerTubeClient && tailRes.status === 403) markInnerTubeClientFailed(innerTubeClient)
      }
      console.warn(
        `[streamProxy] [Stage 0: prefetched-tail] failed for ${perfCtx.trackId} (${provider}): HTTP ${tailRes?.status ?? 'ERR'} cr="${tailContentRange}" — falling back to cascade`
      )
      void tailRes?.body?.cancel().catch(() => undefined)
      return false
    }

    const upstreamTotal = parseUpstreamTotalBytes(tailRes)
    if (upstreamTotal > 0 && upstreamTotal !== totalLength) {
      void tailRes.body.cancel().catch(() => undefined)
      void deleteAudioCacheEntry(entry.trackKey)
      return false
    }

    const hasPrefixData =
      (entry.hotPrefix && entry.hotPrefix.length >= prefixLen) || existsSync(entry.filePath)
    if (!hasPrefixData) {
      void tailRes.body.cancel().catch(() => undefined)
      return false
    }

    const resolveMs = emitPerfOnce(perfCtx, provider, true)
    const headers = baseCorsHeaders({
      'Content-Type': entry.contentType,
      'Content-Length': String(end - start + 1),
      ...(parsed.hasRange ? { 'Content-Range': `bytes ${start}-${end}/${totalLength}` } : {}),
      'X-Wave-Provider': provider,
      'X-Wave-Prefetched': '1',
      'X-Wave-Resolve-Ms': String(resolveMs)
    })
    res.writeHead(parsed.hasRange ? 206 : 200, headers)

    // 1. Flush cached prefix [start .. prefixLen - 1]
    let prefixOk = true
    if (entry.hotPrefix && entry.hotPrefix.length >= prefixLen) {
      prefixOk = await writeBufferChunk(res, entry.hotPrefix.subarray(start, prefixLen))
    } else {
      try {
        await new Promise<void>((resolve, reject) => {
          const rs = createReadStream(entry.filePath, { start, end: prefixLen - 1, highWaterMark: 64 * 1024 })
          const onResClose = (): void => {
            prefixOk = false
            if (!rs.destroyed) rs.destroy()
            resolve()
          }
          res.once('close', onResClose)
          rs.on('data', (chunk: string | Buffer) => {
            rs.pause()
            const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
            writeBufferChunk(res, buf)
              .then((ok) => {
                if (!ok) {
                  prefixOk = false
                  rs.destroy()
                  resolve()
                } else {
                  rs.resume()
                }
              })
              .catch(reject)
          })
          rs.once('end', () => {
            res.off('close', onResClose)
            resolve()
          })
          rs.once('error', (err) => {
            res.off('close', onResClose)
            reject(err)
          })
        })
      } catch {
        prefixOk = false
      }
    }

    if (!prefixOk || requestSignal.aborted || res.destroyed) {
      void tailRes.body.cancel().catch(() => undefined)
      if (!res.writableEnded && !res.destroyed) res.end()
      return true
    }
  } finally {
    releasePrefixReader()
  }

  // 2. Stream already-verified tail and append to audioByteCache for 0ms future replays
  const tailSession =
    start === 0 && end === totalLength - 1
      ? beginTailAppendSession(entry.trackKey, prefixLen, entry.contentType, totalLength)
      : null

  const reader = tailRes!.body!.getReader()
  let completed = false
  let aborted = false
  const onClose = (): void => {
    if (!res.writableEnded) {
      aborted = true
      void reader.cancel().catch(() => undefined)
    }
  }
  res.once('close', onClose)

  try {
    for (;;) {
      if (aborted || requestSignal.aborted || res.destroyed) break
      const { done, value } = await reader.read()
      if (done) {
        completed = true
        break
      }
      if (value && value.byteLength > 0) {
        tailSession?.write(value)
        const ok = await writeBufferChunk(res, value)
        if (!ok) {
          aborted = true
          await reader.cancel().catch(() => undefined)
          break
        }
      }
    }
  } catch {
    aborted = true
  } finally {
    res.off('close', onClose)
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
    if (!res.writableEnded && !res.destroyed) res.end()
    if (tailSession) {
      void tailSession.finish(completed && !aborted)
    }
  }

  return true
}

/**
 * Probes an upstream URL with `probeAudioStream` (2.5s timeout, Range: bytes=0-1023 + exact headers),
 * then opens the real streaming fetch for the client's requested Range.
 * On any failure (403/404/410/text/html/0 bytes/timeout), blacklists URL (5m), demotes InnerTube client (10m),
 * logs exact reason, and returns null so the caller seamlessly continues the cascade.
 */
async function probeAndFetchDirectUrl(
  url: string,
  req: IncomingMessage,
  res: ServerResponse,
  perfCtx: PerfContext,
  provider: WavePerfProvider,
  signal: AbortSignal,
  opts: {
    headers?: Record<string, string>
    expectedDurationSec: number
    label: string
    timeoutMs?: number
    innerTubeClient?: InnerTubeClientName
    teeInfo?: { trackKey: string; rangeStart: number; expectedDurationSec: number }
    onBeforePipe?: () => void
  }
): Promise<boolean> {
  if (
    signal.aborted ||
    !url ||
    !isSafeHttpUrl(url, { httpsOnly: true }) ||
    isDeezerOrPreviewUrl(url) ||
    isStreamUrlBlacklisted(url)
  ) {
    return false
  }

  const probe = await probeAudioStream(url, opts.headers, signal, {
    timeoutMs: 2500,
    expectedDurationSec: opts.expectedDurationSec,
    label: opts.label
  })

  if (!probe.ok) {
    if (!signal.aborted) {
      console.warn(
        `[streamProxy] [${opts.label}] Stream Probe FAILED: HTTP ${probe.status || 'ERR'} ct="${probe.contentType}" reason=${probe.reason || 'unknown'}`
      )
    }
    if (
      probe.status === 0 ||
      isRetriableHttpStatus(probe.status) ||
      (probe.reason && (probe.reason.startsWith('non_audio') || probe.reason === 'error_payload_bytes' || probe.reason === 'zero_bytes'))
    ) {
      blacklistStreamUrl(url)
    }
    if (opts.innerTubeClient && (probe.status === 403 || probe.status === 404 || probe.status === 410 || probe.reason?.startsWith('non_audio'))) {
      markInnerTubeClientFailed(opts.innerTubeClient)
    }
    return false
  }

  // HEAD request can be answered immediately from verified probe metadata!
  if (req.method === 'HEAD') {
    opts.onBeforePipe?.()
    serveHeadFromProbe(probe.contentType, probe.totalBytes, req, res, perfCtx, provider)
    return true
  }

  try {
    const reqHeaders: Record<string, string> = { ...(opts.headers ?? {}) }
    if (req.headers.range) reqHeaders['Range'] = req.headers.range
    // Use TTFB-only timeout so slow `<audio>` playback consumption under backpressure is NEVER killed mid-song!
    const upstream = await fetchWithTtfbTimeout(url, { headers: reqHeaders }, opts.timeoutMs ?? 15000, signal)

    if (!isValidUpstreamResponse(upstream, opts.expectedDurationSec, opts.label)) {
      if (isRetriableHttpStatus(upstream.status)) {
        blacklistStreamUrl(url)
        if (opts.innerTubeClient && upstream.status === 403) markInnerTubeClientFailed(opts.innerTubeClient)
      }
      return false
    }

    opts.onBeforePipe?.()
    await pipeUpstreamResponse(upstream, req, res, perfCtx, provider, false, opts.teeInfo)
    return true
  } catch (err) {
    if (!signal.aborted) {
      console.warn(
        `[streamProxy] [${opts.label}] Stream fetch error after probe:`,
        err instanceof Error ? err.message : String(err)
      )
    }
    return false
  }
}

/**
 * Resolves the Track record from SQLite (with a brief 50ms retry for in-flight renderer upserts)
 * and automatically hydrates missing Deezer metadata via `https://api.deezer.com/track/<id>`.
 */
async function resolveCanonicalTrack(id: string, signal: AbortSignal): Promise<(Track & { cachedPath?: string }) | null> {
  let t: (Track & { cachedPath?: string }) | null | undefined
  try {
    t = getTrack(id)
  } catch {
    t = null
  }

  // Handle slight race when renderer fires upsert() concurrently with <audio>.src assignment
  if (!t && !signal.aborted) {
    await new Promise((r) => setTimeout(r, 50))
    try {
      t = getTrack(id)
    } catch {
      t = null
    }
  }

  // If track wasn't in DB at all, check if `id` itself is a Deezer track ID or URL
  if (!t) {
    const dzId = extractDeezerTrackId(id)
    if (dzId) {
      const meta = await fetchDeezerTrackMeta(dzId, signal)
      if (meta) {
        const synthetic: Track = {
          id,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          duration: meta.duration,
          cover: meta.cover,
          genre: '',
          source: 'deezer',
          ref: meta.id,
          explicit: meta.explicit
        }
        try {
          upsertTracks([synthetic])
        } catch {
          /* ignore if DB read-only */
        }
        return synthetic
      }
    }
    return null
  }

  // Deezer is strictly a metadata source: hydrate missing artist/title/duration via api.deezer.com/track/<id>
  if (isDeezerMetadataTrack(t)) {
    const hydrated = await hydrateDeezerTrackMetadata(t, signal)
    if (
      hydrated.title !== t.title ||
      hydrated.artist !== t.artist ||
      hydrated.duration !== t.duration ||
      hydrated.ref !== t.ref
    ) {
      try {
        upsertTracks([hydrated])
      } catch {
        /* ignore */
      }
    }
    return { ...hydrated, cachedPath: t.cachedPath }
  }

  return t
}

async function handleStreamRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, baseCorsHeaders())
    res.end()
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, baseCorsHeaders())
    res.end('method not allowed')
    return
  }

  const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${proxyPort || 1}`)
  const suppliedToken = parsedUrl.searchParams.get('token') || String(req.headers['x-wave-token'] || '')
  if (proxyToken && suppliedToken !== proxyToken) {
    res.writeHead(403, baseCorsHeaders())
    res.end('forbidden')
    return
  }

  if (!parsedUrl.pathname.startsWith('/stream/')) {
    res.writeHead(404, baseCorsHeaders())
    res.end('not found')
    return
  }

  const id = decodeURIComponent(parsedUrl.pathname.slice('/stream/'.length))
  const rawForceFresh = parsedUrl.searchParams.get('fresh') === '1'
  const forceOriginal = parsedUrl.searchParams.get('original') === '1'
  const isPrefetchReq = parsedUrl.searchParams.get('prefetch') === '1'
  const playSeq = Math.max(0, Math.round(Number(parsedUrl.searchParams.get('seq')) || 0))
  const tParam = parsedUrl.searchParams.get('t') || ''
  // Consume `fresh=1` ONLY ONCE per playback attempt (`id:seq:t:orig`) so subsequent Range/seek requests
  // from `<audio>` hit Stage 0 cache instead of aborting the active stream and re-running the 5-stage cascade!
  const freshTokenKey = `${id}:${playSeq}:${tParam}:${forceOriginal ? '1' : '0'}`
  const forceFresh = rawForceFresh && consumeFreshOnce(freshTokenKey)
  const perfCtx: PerfContext = { trackId: id, playSeq, startedAt: performance.now() }

  if (forceFresh) {
    invalidatePrefetch(id)
    yt.invalidateUrl(id)
  }

  // Stage 0a: Instant offline downloaded file playback (0 ms)
  if (!forceOriginal) {
    const offlineHit = findOfflineTrack(id)
    if (
      offlineHit &&
      isAllowedAudioFile(offlineHit.filePath) &&
      (isPathInsideDir(offlineHit.filePath, offlineCacheDir()) ||
        isPathInsideDir(offlineHit.filePath, legacyCacheDir())) &&
      existsSync(offlineHit.filePath)
    ) {
      const mime = MIME_BY_EXT[extname(offlineHit.filePath).toLowerCase()] ?? 'audio/mpeg'
      serveDiskFile(offlineHit.filePath, mime, req, res, perfCtx, 'CACHE', true)
      return
    }
  }

  const reqAbort = new AbortController()
  res.once('close', () => {
    if (!res.writableEnded) reqAbort.abort()
  })

  const t = await resolveCanonicalTrack(id, reqAbort.signal)
  if (!t) {
    console.warn(`[streamProxy] Track not found in DB or Deezer API: id="${id}" -> HTTP 404`)
    res.writeHead(404, baseCorsHeaders())
    res.end('not found')
    return
  }

  if (
    !forceOriginal &&
    t.cachedPath &&
    isAllowedAudioFile(t.cachedPath) &&
    (isPathInsideDir(t.cachedPath, offlineCacheDir()) || isPathInsideDir(t.cachedPath, legacyCacheDir())) &&
    existsSync(t.cachedPath)
  ) {
    const mime = MIME_BY_EXT[extname(t.cachedPath).toLowerCase()] ?? 'audio/mpeg'
    serveDiskFile(t.cachedPath, mime, req, res, perfCtx, 'CACHE', true)
    return
  }

  if (t.source === 'local') {
    if (!isAllowedAudioFile(t.ref)) {
      res.writeHead(403, baseCorsHeaders())
      res.end('forbidden')
      return
    }
    const mime = MIME_BY_EXT[extname(t.ref).toLowerCase()] ?? 'audio/mpeg'
    serveDiskFile(t.ref, mime, req, res, perfCtx, 'CACHE', true)
    return
  }

  const trackLabel = `"${t.artist} — ${t.title}" (${t.id}, source=${t.source})`
  const byteKey = makeByteCacheTrackKey(t, forceOriginal)
  if (forceFresh && byteKey) {
    void deleteAudioCacheEntry(byteKey)
  }

  // Track-switch cancellation: immediately abort active background prefetch AND previous track's resolve/yt-dlp!
  let fgController: AbortController | null = null
  if (!isPrefetchReq) {
    if (activeForegroundResolve && (activeForegroundResolve.trackId !== id || forceFresh)) {
      cancelActivePrefetch()
      try {
        activeForegroundResolve.controller.abort()
      } catch {
        /* ignore */
      }
      activeForegroundResolve = null
    }
    if (!activeForegroundResolve || activeForegroundResolve.trackId !== id) {
      cancelActivePrefetch()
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

  const effectiveSignal = fgController ? AbortSignal.any([reqAbort.signal, fgController.signal]) : reqAbort.signal
  const rawRangeHdr = req.headers.range || undefined
  const rangeHdr = rawRangeHdr || 'bytes=0-'
  const parsedRange = parseRangeHeader(rawRangeHdr)

  // Stage 0b: Complete file in 250 MB audioByteCache -> 0 ms disk serve with full 206 Range seeking
  if (!forceFresh && byteKey) {
    const cacheHit = getAudioCacheEntry(byteKey)
    if (cacheHit?.isComplete && cacheHit.totalLength > 0 && existsSync(cacheHit.filePath)) {
      const release = acquireCacheReader(byteKey)
      serveDiskFile(cacheHit.filePath, cacheHit.contentType, req, res, perfCtx, 'CACHE', true, release)
      return
    }

    // Stage 0c: Prefetched 512 KB prefix hit + live verified upstream tail
    if (
      cacheHit &&
      !cacheHit.isComplete &&
      cacheHit.cachedBytes > 0 &&
      cacheHit.totalLength > 0 &&
      parsedRange.start < cacheHit.cachedBytes
    ) {
      const liveEntry = getCachedStreamEntry(id, forceOriginal)
      if (
        liveEntry?.resolvedUrl &&
        liveEntry.protocol !== 'hls' &&
        !isDeezerOrPreviewUrl(liveEntry.resolvedUrl) &&
        !isStreamUrlBlacklisted(liveEntry.resolvedUrl) &&
        isSafeHttpUrl(liveEntry.resolvedUrl, { httpsOnly: true })
      ) {
        const served = await servePrefixAndStreamTail(
          cacheHit,
          liveEntry.resolvedUrl,
          liveEntry.provider,
          req,
          res,
          perfCtx,
          effectiveSignal,
          liveEntry.headers,
          liveEntry.innerTubeClient
        )
        if (served) {
          recordLastServedUrl(id, liveEntry.resolvedUrl, forceOriginal)
          return
        }
      }
    }
  }

  const abortIfCancelled = (): boolean => {
    if (!effectiveSignal.aborted) return false
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(499, baseCorsHeaders())
    }
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
    return true
  }

  if (abortIfCancelled()) return

  const appSettings = getSettings()
  const quality = appSettings.yandexQuality
  const preferGlobalUncensored = forceOriginal || Boolean(appSettings.preferGlobalUncensored)
  const searchTitle = preferGlobalUncensored ? stripCensoredTagsForSearch(t.title) || t.title : t.title
  const teeInfo = { trackKey: byteKey, rangeStart: parsedRange.start, expectedDurationSec: t.duration }

  // Stage 0d: Cached stream URL hit (MUST pass Stream Probe before serving!)
  if (!forceFresh) {
    const cachedEntry = getCachedStreamEntry(id, forceOriginal)
    if (cachedEntry?.resolvedUrl && !isDeezerOrPreviewUrl(cachedEntry.resolvedUrl)) {
      if (cachedEntry.source === 'soundcloud' && cachedEntry.scRef && cachedEntry.protocol === 'hls') {
        try {
          const scCached = await fetchSoundCloudStreamResponse(
            cachedEntry.scRef,
            rangeHdr,
            false,
            effectiveSignal,
            t.duration,
            { allowFmp4: true }
          )
          if (isValidUpstreamResponse(scCached, t.duration, 'Stage 0d: cache-sc-hls')) {
            await pipeUpstreamResponse(scCached, req, res, perfCtx, 'SOUNDCLOUD', false)
            return
          }
        } catch (err) {
          if (effectiveSignal.aborted || isAbortLikeError(err)) {
            abortIfCancelled()
            return
          }
          console.warn(`[streamProxy] [Stage 0d: cache-sc-hls] failed for ${trackLabel}:`, err instanceof Error ? err.message : String(err))
        }
      } else {
        const ok = await probeAndFetchDirectUrl(
          cachedEntry.resolvedUrl,
          req,
          res,
          perfCtx,
          cachedEntry.provider,
          effectiveSignal,
          {
            headers: cachedEntry.headers,
            expectedDurationSec: t.duration,
            label: `Stage 0d: cache-${cachedEntry.provider}`,
            innerTubeClient: cachedEntry.innerTubeClient,
            teeInfo,
            onBeforePipe: () => recordLastServedUrl(id, cachedEntry.resolvedUrl, forceOriginal)
          }
        )
        if (ok) return
      }
      // Cached URL failed -> invalidate and cascade cleanly
      invalidatePrefetch(id)
      if (cachedEntry.source === 'youtube') yt.invalidateUrl(id)
      else if (cachedEntry.source === 'yandex' && cachedEntry.ymRef) invalidateYandexUrl(cachedEntry.ymRef)
      else if (cachedEntry.source === 'soundcloud' && cachedEntry.scRef) invalidateSoundCloudUrl(cachedEntry.scRef)
    }
  }

  if (abortIfCancelled()) return

  const mapHit = getSourceMapEntry(t.artist, t.title)
  const hasYandex = Boolean(getYandexToken())
  const routeGlobalOriginalFirst =
    forceOriginal || (t.source === 'yandex' && preferGlobalUncensored && isCensoredVariant(t.title))
  const collectedHintVideoIds: string[] = []
  const addHintVideoId = (vid: string | undefined): void => {
    const clean = String(vid || '').replace(/^yt:/, '').trim()
    if (YT_ID_RE.test(clean) && !collectedHintVideoIds.includes(clean)) {
      collectedHintVideoIds.push(clean)
    }
  }

  // Helper: serve a Yandex trackId via Stream Probe
  const tryDirectYandexId = async (
    ymId: string,
    fromSource?: 'spotify' | 'soundcloud' | 'deezer'
  ): Promise<boolean> => {
    if (!hasYandex || routeGlobalOriginalFirst || effectiveSignal.aborted) return false
    try {
      const url = await resolveYandexStreamUrl(ymId, quality, forceFresh, effectiveSignal)
      const ok = await probeAndFetchDirectUrl(url, req, res, perfCtx, 'YANDEX', effectiveSignal, {
        expectedDurationSec: t.duration,
        label: `Stage 1: YANDEX(${ymId})`,
        teeInfo,
        onBeforePipe: () => {
          upsertSourceMapEntry(t.artist, t.title, { yandexId: ymId })
          cacheStreamEntry(
            id,
            { resolvedUrl: url, source: 'yandex', provider: 'YANDEX', protocol: 'direct', ymRef: ymId },
            forceOriginal
          )
          recordLastServedUrl(id, url, forceOriginal)
          if (fromSource && fromSource !== 'deezer') {
            callbacks.sendFallback({ trackId: t.id, from: fromSource, via: 'yandex' })
          }
        }
      })
      if (ok) return true
      invalidateYandexUrl(ymId)
    } catch (err) {
      console.warn(
        `[streamProxy] [Stage 1: YANDEX(${ymId})] failed for ${trackLabel}:`,
        err instanceof Error ? err.message : String(err)
      )
      invalidateYandexUrl(ymId)
      if (mapHit?.yandexId === ymId) invalidateSourceMapField(t.artist, t.title, 'yandexId')
    }
    return false
  }

  // Helper: try all InnerTube clients for a single videoId, verifying every URL via probeAudioStream!
  const tryInnerTubeVideoId = async (vid: string, stageTag: string): Promise<boolean> => {
    if (!YT_ID_RE.test(vid) || effectiveSignal.aborted) return false
    addHintVideoId(vid)
    const triedClients = new Set<InnerTubeClientName>()
    for (let attempt = 0; attempt < 5; attempt++) {
      if (effectiveSignal.aborted) return false
      try {
        const audio = await extractInnerTubeAudioUrl(vid, effectiveSignal, triedClients)
        if (!audio?.url) break
        triedClients.add(audio.client)
        const ok = await probeAndFetchDirectUrl(audio.url, req, res, perfCtx, 'INNERTUBE', effectiveSignal, {
          headers: audio.headers,
          expectedDurationSec: t.duration,
          label: `${stageTag}:${audio.client}(${vid})`,
          timeoutMs: 12000,
          innerTubeClient: audio.client,
          teeInfo,
          onBeforePipe: () => {
            upsertSourceMapEntry(t.artist, t.title, { ytVideoId: vid })
            cacheStreamEntry(
              id,
              {
                resolvedUrl: audio.url,
                source: 'youtube',
                provider: 'INNERTUBE',
                protocol: 'direct',
                ytVideoId: vid,
                innerTubeClient: audio.client,
                headers: audio.headers
              },
              forceOriginal
            )
            recordLastServedUrl(id, audio.url, forceOriginal)
          }
        })
        if (ok) return true
      } catch (err) {
        console.warn(
          `[streamProxy] [${stageTag}(${vid})] extract error:`,
          err instanceof Error ? err.message : String(err)
        )
        break
      }
    }
    return false
  }

  // Helper: serve a single SoundCloud trackId (progressive audio/mpeg probed first, then HLS w/ patched fMP4)
  const trySoundCloudTrackId = async (
    scRef: string,
    allowFmp4: boolean,
    fromSource?: 'spotify' | 'yandex' | 'soundcloud' | 'deezer'
  ): Promise<boolean> => {
    if (!scRef || effectiveSignal.aborted) return false
    // 1. Progressive audio/mpeg first (verified via probeAudioStream!)
    try {
      const prog = await resolveSoundCloudStream(scRef, forceFresh, t.duration, {
        allowFmp4: false,
        progressiveOnly: true,
        signal: effectiveSignal
      })
      if (prog?.url && prog.protocol === 'progressive') {
        const ok = await probeAndFetchDirectUrl(prog.url, req, res, perfCtx, 'SOUNDCLOUD', effectiveSignal, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'
          },
          expectedDurationSec: t.duration,
          label: `Stage 3: SC-progressive(${scRef})`,
          teeInfo,
          onBeforePipe: () => {
            upsertSourceMapEntry(t.artist, t.title, { scTrackId: scRef })
            cacheStreamEntry(
              id,
              { resolvedUrl: prog.url, source: 'soundcloud', provider: 'SOUNDCLOUD', protocol: 'progressive', scRef },
              forceOriginal
            )
            recordLastServedUrl(id, prog.url, forceOriginal)
            if (fromSource && fromSource !== 'soundcloud' && fromSource !== 'deezer') {
              callbacks.sendFallback({ trackId: t.id, from: fromSource, via: 'soundcloud' })
            }
          }
        })
        if (ok) return true
      }
    } catch {
      /* progressive unavailable -> try HLS */
    }

    if (effectiveSignal.aborted) return false

    // 2. HLS (audio/mpeg or fMP4 patched via untouched patchFmp4DurationAndStripSidx)
    try {
      if (forceFresh) invalidateSoundCloudUrl(scRef)
      const hlsMeta = await resolveSoundCloudStream(scRef, forceFresh, t.duration, {
        allowFmp4,
        progressiveOnly: false,
        signal: effectiveSignal
      })
      const upstream = await fetchSoundCloudStreamResponse(scRef, rangeHdr, false, effectiveSignal, t.duration, {
        allowFmp4,
        progressiveOnly: false
      })
      if (isValidUpstreamResponse(upstream, t.duration, allowFmp4 ? `Stage 3: SC-hls-fmp4(${scRef})` : `Stage 3: SC-hls-mp3(${scRef})`)) {
        upsertSourceMapEntry(t.artist, t.title, { scTrackId: scRef })
        cacheStreamEntry(
          id,
          { resolvedUrl: hlsMeta.url, source: 'soundcloud', provider: 'SOUNDCLOUD', protocol: hlsMeta.protocol, scRef },
          forceOriginal
        )
        recordLastServedUrl(id, hlsMeta.url, forceOriginal)
        if (fromSource && fromSource !== 'soundcloud' && fromSource !== 'deezer') {
          callbacks.sendFallback({ trackId: t.id, from: fromSource, via: 'soundcloud' })
        }
        await pipeUpstreamResponse(
          upstream,
          req,
          res,
          perfCtx,
          'SOUNDCLOUD',
          false,
          hlsMeta.protocol === 'progressive' ? teeInfo : undefined
        )
        return true
      }
      void upstream.body?.cancel().catch(() => undefined)
    } catch (err) {
      console.warn(
        `[streamProxy] [Stage 3: SC-hls(${scRef})] failed for ${trackLabel}:`,
        err instanceof Error ? err.message : String(err)
      )
      invalidateSoundCloudUrl(scRef)
    }
    return false
  }

  const fallbackFrom =
    t.source === 'spotify' ? 'spotify' : t.source === 'yandex' ? 'yandex' : t.source === 'soundcloud' ? 'soundcloud' : 'deezer'

  // ============================================================================
  // STAGE 1: YANDEX MUSIC (when authed & !forceUncensored — Yandex, Spotify, AND Deezer!)
  // ============================================================================
  if (!routeGlobalOriginalFirst && hasYandex) {
    const directYmId = t.source === 'yandex' ? t.ref : mapHit?.yandexId
    if (directYmId) {
      const fromSrc = t.source === 'yandex' ? undefined : fallbackFrom === 'yandex' ? undefined : fallbackFrom
      if (await tryDirectYandexId(directYmId, fromSrc)) return
      if (abortIfCancelled()) return
    }

    // Search Yandex for Spotify, Deezer, or failed native Yandex/SoundCloud tracks
    if (!directYmId || t.source === 'spotify' || t.source === 'deezer') {
      try {
        const ymCandidates = await searchYandexTracks(t.artist, searchTitle, 6, effectiveSignal)
        if (abortIfCancelled()) return
        const rankedYm = rankTrackCandidates(
          ymCandidates.map((c, idx) => ({
            ...c,
            durationSec: c.duration,
            index: idx
          })),
          { artist: t.artist, title: searchTitle, durationSec: t.duration },
          { embeddedArtistInTitle: false, preferUncensored: preferGlobalUncensored, topN: 3 }
        )
        for (const hit of rankedYm.slice(0, 2)) {
          if (abortIfCancelled()) return
          if (hit.item.ref === directYmId) continue
          const fromSrc = t.source === 'yandex' ? undefined : fallbackFrom === 'yandex' ? undefined : fallbackFrom
          if (await tryDirectYandexId(hit.item.ref, fromSrc)) return
        }
      } catch (err) {
        console.warn(`[streamProxy] [Stage 1: YANDEX search] failed for ${trackLabel}:`, err instanceof Error ? err.message : String(err))
      }
    }
  }

  if (abortIfCancelled()) return

  // Native SoundCloud shortcut before YouTube when track itself is from SoundCloud
  if (!routeGlobalOriginalFirst && t.source === 'soundcloud' && t.ref) {
    if (await trySoundCloudTrackId(t.ref, false, 'soundcloud')) return
    if (abortIfCancelled()) return
  }

  // ============================================================================
  // STAGE 2: FAST INNERTUBE (known ytVideoId -> Pass A YT Music -> Pass B YouTube WEB)
  // ============================================================================
  const knownYtId =
    (!forceOriginal && t.youtubeId && YT_ID_RE.test(t.youtubeId) ? t.youtubeId : '') ||
    (!forceOriginal && t.source === 'youtube' && YT_ID_RE.test(t.ref) ? t.ref : '') ||
    (!forceOriginal && mapHit?.ytVideoId && YT_ID_RE.test(mapHit.ytVideoId) ? mapHit.ytVideoId : '')

  if (knownYtId) {
    if (await tryInnerTubeVideoId(knownYtId, 'Stage 2a: INNERTUBE-direct')) return
    if (abortIfCancelled()) return
    if (mapHit?.ytVideoId === knownYtId) {
      invalidateSourceMapField(t.artist, t.title, 'ytVideoId')
    }
  }

  try {
    const itCandidates = await searchInnerTubeSongCandidates(t.artist, searchTitle, effectiveSignal, {
      durationSec: t.duration,
      preferUncensored: preferGlobalUncensored
    })
    if (abortIfCancelled()) return
    if (!itCandidates.length) {
      console.warn(`[streamProxy] [Stage 2: INNERTUBE] 0 candidates after Pass A + Pass B for ${trackLabel}`)
    }
    for (const cand of itCandidates.slice(0, 5)) {
      addHintVideoId(cand.videoId)
    }
    for (const cand of itCandidates.slice(0, 3)) {
      if (abortIfCancelled()) return
      if (cand.videoId === knownYtId) continue
      if (await tryInnerTubeVideoId(cand.videoId, `Stage 2b: INNERTUBE-${cand.pass}`)) return
    }
  } catch (err) {
    console.warn(`[streamProxy] [Stage 2: INNERTUBE] search error for ${trackLabel}:`, err instanceof Error ? err.message : String(err))
  }

  if (abortIfCancelled()) return

  // ============================================================================
  // STAGE 3: SOUNDCLOUD (top-5 via trackMatcher, progressive audio/mpeg -> HLS w/ patched fMP4)
  // ============================================================================
  if (mapHit?.scTrackId && mapHit.scTrackId !== t.ref) {
    if (await trySoundCloudTrackId(mapHit.scTrackId, true, fallbackFrom)) return
    if (abortIfCancelled()) return
    invalidateSourceMapField(t.artist, t.title, 'scTrackId')
  }
  if (t.source === 'soundcloud' && t.ref) {
    if (await trySoundCloudTrackId(t.ref, true, 'soundcloud')) return
    if (abortIfCancelled()) return
  }

  try {
    const scRaw = await searchSoundCloudTracks(t.artist, searchTitle, 8, t.duration, effectiveSignal)
    if (abortIfCancelled()) return
    const scRanked = rankTrackCandidates(
      scRaw.map((c, idx) => ({
        ...c,
        durationSec: c.duration,
        index: idx
      })),
      { artist: t.artist, title: searchTitle, durationSec: t.duration },
      { embeddedArtistInTitle: true, preferUncensored: preferGlobalUncensored, topN: 5 }
    )
    if (!scRanked.length) {
      console.warn(`[streamProxy] [Stage 3: SOUNDCLOUD] 0 matched candidates for ${trackLabel}`)
    }
    // Pass 3a: try progressive audio/mpeg across top candidates first (fastest & seekable)
    for (const hit of scRanked.slice(0, 3)) {
      if (abortIfCancelled()) return
      try {
        const prog = await resolveSoundCloudStream(hit.item.ref, forceFresh, t.duration, {
          allowFmp4: false,
          progressiveOnly: true,
          signal: effectiveSignal
        })
        if (prog?.url && prog.protocol === 'progressive') {
          const ok = await probeAndFetchDirectUrl(prog.url, req, res, perfCtx, 'SOUNDCLOUD', effectiveSignal, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'
            },
            expectedDurationSec: t.duration,
            label: `Stage 3a: SC-progressive(${hit.item.ref})`,
            teeInfo,
            onBeforePipe: () => {
              upsertSourceMapEntry(t.artist, t.title, { scTrackId: hit.item.ref })
              cacheStreamEntry(
                id,
                { resolvedUrl: prog.url, source: 'soundcloud', provider: 'SOUNDCLOUD', protocol: 'progressive', scRef: hit.item.ref },
                forceOriginal
              )
              recordLastServedUrl(id, prog.url, forceOriginal)
              if (fallbackFrom !== 'soundcloud' && fallbackFrom !== 'deezer') {
                callbacks.sendFallback({ trackId: t.id, from: fallbackFrom, via: 'soundcloud' })
              }
            }
          })
          if (ok) return
        }
      } catch {
        /* try next progressive candidate */
      }
    }
    // Pass 3b: HLS (MP3 / patched fMP4 via patchFmp4DurationAndStripSidx) on top 2 candidates
    for (const hit of scRanked.slice(0, 2)) {
      if (abortIfCancelled()) return
      if (await trySoundCloudTrackId(hit.item.ref, true, fallbackFrom)) return
    }
  } catch (err) {
    console.warn(`[streamProxy] [Stage 3: SOUNDCLOUD] failed for ${trackLabel}:`, err instanceof Error ? err.message : String(err))
  }

  if (abortIfCancelled()) return

  // ============================================================================
  // STAGE 4: PIPED / INVIDIOUS MIRROR RACE (3s timeout, probed) by discovered videoId
  // ============================================================================
  if (collectedHintVideoIds.length > 0) {
    for (const vid of collectedHintVideoIds.slice(0, 2)) {
      if (abortIfCancelled()) return
      const piped = await resolvePipedOrInvidiousStream(vid, effectiveSignal, t.duration)
      if (!piped?.url) {
        console.warn(`[streamProxy] [Stage 4: PIPED/INVIDIOUS(${vid})] no live mirror stream for ${trackLabel}`)
        continue
      }
      const ok = await probeAndFetchDirectUrl(piped.url, req, res, perfCtx, 'PIPED', effectiveSignal, {
        headers: piped.headers,
        expectedDurationSec: t.duration,
        label: `Stage 4: ${piped.kind}(${piped.instance})`,
        timeoutMs: 12000,
        teeInfo,
        onBeforePipe: () => {
          upsertSourceMapEntry(t.artist, t.title, { ytVideoId: vid })
          cacheStreamEntry(
            id,
            {
              resolvedUrl: piped.url,
              source: 'youtube',
              provider: 'PIPED',
              protocol: 'direct',
              ytVideoId: vid,
              headers: piped.headers
            },
            forceOriginal
          )
          recordLastServedUrl(id, piped.url, forceOriginal)
        }
      })
      if (ok) return
    }
  }

  if (abortIfCancelled()) return

  // ============================================================================
  // STAGE 5: yt-dlp.exe FALLBACK (discovered videoId -> ytsearch3:<cleanQuery>, probed, kill on abort)
  // ============================================================================
  if (t.source === 'yandex' || t.source === 'spotify' || t.source === 'soundcloud') {
    callbacks.sendFallback({ trackId: t.id, from: t.source, via: 'ytdlp' })
  }
  try {
    let resolvedVid = collectedHintVideoIds[0] || ''
    const ytUrl = await yt.resolveStreamUrl(t, {
      forceFresh,
      preferOriginal: preferGlobalUncensored,
      signal: effectiveSignal,
      hintVideoIds: collectedHintVideoIds,
      skipInnerTube: true,
      onResolvedVideoId: (vid) => {
        resolvedVid = vid
      }
    })
    if (!effectiveSignal.aborted && ytUrl && !isStreamUrlBlacklisted(ytUrl)) {
      const ok = await probeAndFetchDirectUrl(ytUrl, req, res, perfCtx, 'YTDLP', effectiveSignal, {
        expectedDurationSec: t.duration,
        label: 'Stage 5: YTDLP',
        timeoutMs: 18000,
        teeInfo,
        onBeforePipe: () => {
          if (YT_ID_RE.test(resolvedVid)) {
            upsertSourceMapEntry(t.artist, t.title, { ytVideoId: resolvedVid })
          }
          cacheStreamEntry(
            id,
            {
              resolvedUrl: ytUrl,
              source: 'youtube',
              provider: 'YTDLP',
              protocol: 'direct',
              ...(YT_ID_RE.test(resolvedVid) ? { ytVideoId: resolvedVid } : {})
            },
            forceOriginal
          )
          recordLastServedUrl(id, ytUrl, forceOriginal)
        }
      })
      if (ok) return
      yt.invalidateUrl(t.id)
    }
  } catch (err) {
    if (effectiveSignal.aborted || isAbortLikeError(err)) {
      abortIfCancelled()
      return
    }
    console.warn(`[streamProxy] [Stage 5: YTDLP] failed for ${trackLabel}:`, err instanceof Error ? err.message : String(err))
    yt.invalidateUrl(t.id)
  }

  if (abortIfCancelled()) return

  console.error(
    `[streamProxy] ALL 5 STAGES EXHAUSTED for ${trackLabel} (hints=${collectedHintVideoIds.join(',') || 'none'}) -> HTTP 502`
  )
  if (!res.headersSent && !res.destroyed) {
    res.writeHead(502, baseCorsHeaders())
  }
  if (!res.writableEnded && !res.destroyed) {
    res.end('upstream error')
  }
}

/**
 * Starts the local loopback-only HTTP 127.0.0.1 streaming proxy on an ephemeral port.
 */
export async function startStreamProxyServer(cbs: StreamProxyCallbacks): Promise<StreamProxyInfo> {
  callbacks = cbs
  if (server && proxyPort > 0) {
    return getStreamProxyInfo()
  }

  proxyToken = randomBytes(16).toString('hex')

  return new Promise<StreamProxyInfo>((resolve, reject) => {
    const srv = createServer((req, res) => {
      void handleStreamRequest(req, res).catch((err) => {
        if (isAbortLikeError(err)) {
          if (!res.headersSent) res.writeHead(499, baseCorsHeaders())
          if (!res.writableEnded) res.end()
          return
        }
        console.error('[streamProxy] Unhandled request error:', err instanceof Error ? err.message : String(err))
        if (!res.headersSent) res.writeHead(502, baseCorsHeaders())
        if (!res.writableEnded) res.end('stream error')
      })
    })

    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind stream proxy on 127.0.0.1'))
        return
      }
      server = srv
      proxyPort = addr.port
      resolve(getStreamProxyInfo())
    })
  })
}

export function stopStreamProxyServer(): void {
  abortActiveForegroundResolve()
  cancelActivePrefetch()
  if (server) {
    try {
      server.closeAllConnections?.()
      server.close()
    } catch {
      /* ignore */
    }
    server = null
  }
  proxyPort = 0
}
