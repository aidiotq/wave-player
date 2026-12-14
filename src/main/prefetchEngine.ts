/**
 * Fast HTTP-Only Stream URL Cache, 5-Min URL Blacklist & 512 KB Byte Pre-fetch Engine
 *
 * Strictly NO yt-dlp.exe in background prefetch!
 *
 * Features:
 * - 20-minute LRU stream URL cache (max 500 entries) keyed by trackId
 * - 5-minute blacklist for URLs that returned 403/404 or real HTMLAudioElement playback errors
 * - Deezer metadata hydration (never streams deezer.com / dzcdn.net directly)
 * - Fast HTTP-only resolution (Yandex CDN for Yandex/Spotify/Deezer -> fastInnerTube 2-pass -> SoundCloud progressive)
 * - Mandatory Stream Probe (`probeAudioStream`) before caching or downloading 512 KB prefix into audioByteCache
 * - Instant AbortController.abort() cancellation on track switch
 */

import { net } from 'electron'
import type { AudioQuality, Track, WavePerfProvider } from '../shared/types'
import { resolveYandexStreamUrl, getYandexToken, searchYandexTracks } from './yandexAuth'
import { resolveSoundCloudStream, searchSoundCloudTracks } from './soundcloudAuth'
import {
  extractInnerTubeAudioUrl,
  markInnerTubeClientFailed,
  searchInnerTubeSongCandidates,
  type InnerTubeClientName
} from './fastInnerTube'
import { hydrateDeezerTrackMetadata, isDeezerMetadataTrack, isDeezerOrPreviewUrl } from './deezer'
import { probeAudioStream } from './streamProbe'
import { getSourceMapEntry, upsertSourceMapEntry } from './sourceMapCache'
import {
  getAudioCacheEntry,
  isCacheableAudioContentType,
  looksLikeErrorPayload,
  makeByteCacheTrackKey,
  savePrefetchPrefix
} from './audioByteCache'
import { isCensoredVariant, stripCensoredTagsForSearch } from './trackResolver'
import { rankTrackCandidates } from './trackMatcher'
import { getSettings } from './db'
import { isSafeHttpUrl } from './security'

export interface CachedStreamEntry {
  trackId: string
  resolvedUrl: string
  source: 'yandex' | 'soundcloud' | 'youtube'
  provider: WavePerfProvider
  /** SoundCloud progressive streams vs HLS playlists */
  protocol?: 'direct' | 'progressive' | 'hls'
  /** SoundCloud track ref when resolved via SoundCloud */
  scRef?: string
  /** Yandex track ref when resolved via Yandex */
  ymRef?: string
  /** YouTube videoId when resolved via InnerTube/Piped/yt-dlp */
  ytVideoId?: string
  /** InnerTube client that produced this URL (for 403 cooldown tracking) */
  innerTubeClient?: InnerTubeClientName
  /** Required upstream HTTP headers (e.g. matching User-Agent/Origin for googlevideo.com) */
  headers?: Record<string, string>
  /** True when the first 512 KB (or full file) has been prefetched into audioByteCache */
  prefetchedBytes?: boolean
  resolvingAt: number
  expireAt: number
}

const STREAM_CACHE_MAX = 500
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000 // 20 min LRU TTL
const URL_BLACKLIST_TTL_MS = 5 * 60 * 1000 // 5 min blacklist on 403/404/media error
const PREFETCH_BYTES = 512 * 1024 // 512 KB prefix
const MIN_FULL_TRACK_BYTES = 250 * 1024 // Reject 30s previews for >45s tracks
const YT_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/

const preFetchCache = new Map<string, CachedStreamEntry>()
const lastServedUrlByTrack = new Map<string, string>()
const urlBlacklist = new Map<string, number>()

let activePrefetchController: AbortController | null = null
let activePrefetchTrackId: string | null = null
let activePrefetchPromise: Promise<boolean> | null = null

function getFetcher(): typeof fetch {
  if (net && typeof net.fetch === 'function') {
    return net.fetch.bind(net) as typeof fetch
  }
  return globalThis.fetch.bind(globalThis)
}

function cacheKey(trackId: string, forceOriginal = false): string {
  return forceOriginal ? `${trackId}::orig` : trackId
}

/** Adds a broken/403/404 stream URL to the 5-minute blacklist. */
export function blacklistStreamUrl(url: string): void {
  if (!url) return
  urlBlacklist.set(url, Date.now() + URL_BLACKLIST_TTL_MS)
  if (urlBlacklist.size > 500) {
    const now = Date.now()
    for (const [k, exp] of urlBlacklist.entries()) {
      if (exp <= now || urlBlacklist.size > 400) urlBlacklist.delete(k)
      if (urlBlacklist.size <= 350) break
    }
  }
}

export function isStreamUrlBlacklisted(url: string): boolean {
  if (!url) return false
  const exp = urlBlacklist.get(url)
  if (!exp) return false
  if (exp <= Date.now()) {
    urlBlacklist.delete(url)
    return false
  }
  return true
}

/** Records the last URL served for a track so renderer HTMLAudioElement error can blacklist it. */
export function recordLastServedUrl(trackId: string, url: string, forceOriginal = false): void {
  if (!trackId || !url || isDeezerOrPreviewUrl(url)) return
  lastServedUrlByTrack.set(cacheKey(trackId, forceOriginal), url)
  if (lastServedUrlByTrack.size > 200) {
    const oldest = lastServedUrlByTrack.keys().next().value
    if (oldest) lastServedUrlByTrack.delete(oldest)
  }
}

/** Blacklists the last served URL for a track and invalidates its cached entry. */
export function blacklistLastServedUrlForTrack(trackId: string, forceOriginal = false): string | null {
  const key = cacheKey(trackId, forceOriginal)
  const url = lastServedUrlByTrack.get(key) ?? preFetchCache.get(key)?.resolvedUrl ?? null
  if (url) blacklistStreamUrl(url)
  invalidatePrefetch(trackId)
  return url
}

/** Inserts/updates a resolved stream URL in the 20-minute LRU cache. */
export function cacheStreamEntry(
  trackId: string,
  entry: Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>,
  forceOriginal = false,
  ttlMs = STREAM_CACHE_TTL_MS
): void {
  if (!trackId || !entry.resolvedUrl || isDeezerOrPreviewUrl(entry.resolvedUrl) || isStreamUrlBlacklisted(entry.resolvedUrl)) {
    return
  }
  const key = cacheKey(trackId, forceOriginal)
  if (preFetchCache.has(key)) preFetchCache.delete(key)
  while (preFetchCache.size >= STREAM_CACHE_MAX) {
    const oldest = preFetchCache.keys().next().value
    if (!oldest) break
    preFetchCache.delete(oldest)
  }
  const now = Date.now()
  preFetchCache.set(key, {
    ...entry,
    trackId,
    resolvingAt: now,
    expireAt: now + ttlMs
  })
}

/** Returns a valid non-blacklisted cached stream entry in 0ms (refreshes LRU recency). */
export function getCachedStreamEntry(trackId: string, forceOriginal = false): CachedStreamEntry | null {
  const key = cacheKey(trackId, forceOriginal)
  const entry = preFetchCache.get(key)
  if (!entry) return null
  if (entry.expireAt <= Date.now() || isStreamUrlBlacklisted(entry.resolvedUrl) || isDeezerOrPreviewUrl(entry.resolvedUrl)) {
    preFetchCache.delete(key)
    return null
  }
  preFetchCache.delete(key)
  preFetchCache.set(key, entry)
  return entry
}

/** Immediately aborts any in-flight background prefetch (called on track switch). */
export function cancelActivePrefetch(): void {
  if (activePrefetchController) {
    try {
      activePrefetchController.abort()
    } catch {
      /* ignore */
    }
    activePrefetchController = null
  }
  activePrefetchTrackId = null
  activePrefetchPromise = null
}

function parseContentRangeTotal(res: Response): number {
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

/**
 * Downloads the first 512 KB (Range: bytes=0-524287) of a progressive HTTP stream
 * and saves the prefix + metadata into audioByteCache (never saving empty or error payloads).
 */
async function downloadPrefixToByteCache(
  track: Track,
  url: string,
  signal: AbortSignal,
  upstreamHeaders?: Record<string, string>,
  innerTubeClient?: InnerTubeClientName
): Promise<boolean> {
  if (signal.aborted || !isSafeHttpUrl(url, { httpsOnly: true }) || isDeezerOrPreviewUrl(url) || isStreamUrlBlacklisted(url)) {
    return false
  }
  const trackKey = makeByteCacheTrackKey(track, false)
  if (!trackKey) return false

  const existing = getAudioCacheEntry(trackKey)
  if (existing && (existing.isComplete || (existing.cachedBytes >= PREFETCH_BYTES && existing.totalLength > 0))) {
    return true
  }

  try {
    const combined = AbortSignal.any([AbortSignal.timeout(8000), signal])
    const fetcher = getFetcher()
    const res = await fetcher(url, {
      headers: {
        ...(upstreamHeaders ?? {}),
        Range: `bytes=0-${PREFETCH_BYTES - 1}`
      },
      signal: combined
    })

    if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) {
      blacklistStreamUrl(url)
      if (innerTubeClient && res.status === 403) markInnerTubeClientFailed(innerTubeClient)
      void res.body?.cancel().catch(() => undefined)
      return false
    }
    if (!res.ok && res.status !== 206) {
      void res.body?.cancel().catch(() => undefined)
      return false
    }

    const contentType = res.headers.get('content-type') || ''
    if (!isCacheableAudioContentType(contentType)) {
      void res.body?.cancel().catch(() => undefined)
      return false
    }

    const totalLength = parseContentRangeTotal(res)
    if (track.duration > 45 && totalLength > 0 && totalLength < MIN_FULL_TRACK_BYTES) {
      void res.body?.cancel().catch(() => undefined)
      return false
    }
    if (!res.body) return false
    const reader = res.body.getReader()
    const chunks: Buffer[] = []
    let collected = 0

    try {
      for (;;) {
        if (signal.aborted) {
          await reader.cancel().catch(() => undefined)
          return false
        }
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength > 0) {
          const remaining = PREFETCH_BYTES - collected
          if (remaining <= 0) {
            await reader.cancel().catch(() => undefined)
            break
          }
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
          chunks.push(Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength))
          collected += slice.byteLength
          if (collected >= PREFETCH_BYTES) {
            await reader.cancel().catch(() => undefined)
            break
          }
        }
      }
    } finally {
      try {
        reader.releaseLock()
      } catch {
        /* ignore */
      }
    }

    if (signal.aborted || collected === 0) return false
    const prefixBuf = Buffer.concat(chunks, collected)
    if (looksLikeErrorPayload(prefixBuf)) return false
    const saved = await savePrefetchPrefix(trackKey, prefixBuf, contentType, totalLength)
    return Boolean(saved)
  } catch {
    return false
  }
}

type FastResolvedEntry = Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>

async function verifyPrefetchCandidate(
  track: Track,
  candidate: FastResolvedEntry,
  signal: AbortSignal
): Promise<boolean> {
  if (!candidate.resolvedUrl || isDeezerOrPreviewUrl(candidate.resolvedUrl) || isStreamUrlBlacklisted(candidate.resolvedUrl)) {
    return false
  }
  const probe = await probeAudioStream(candidate.resolvedUrl, candidate.headers, signal, {
    timeoutMs: 2500,
    expectedDurationSec: track.duration,
    label: `prefetch-${candidate.provider}`
  })
  if (!probe.ok) {
    if (probe.status === 401 || probe.status === 403 || probe.status === 404 || probe.status === 410) {
      blacklistStreamUrl(candidate.resolvedUrl)
      if (candidate.innerTubeClient && probe.status === 403) {
        markInnerTubeClientFailed(candidate.innerTubeClient)
      }
    }
    return false
  }
  return true
}

/** Fast HTTP race between fastInnerTube (2-pass) & SoundCloud progressive (ZERO yt-dlp.exe). */
async function raceFastHttpSources(
  track: Track,
  searchTitle: string,
  preferUncensored: boolean,
  forceFresh: boolean,
  signal: AbortSignal
): Promise<FastResolvedEntry | null> {
  if (signal.aborted) return null
  const raceCtrl = new AbortController()
  const onOuterAbort = (): void => raceCtrl.abort()
  signal.addEventListener('abort', onOuterAbort, { once: true })
  const raceSignal = raceCtrl.signal

  const ytTask = (async (): Promise<FastResolvedEntry> => {
    const candidates = await searchInnerTubeSongCandidates(track.artist, searchTitle, raceSignal, {
      durationSec: track.duration,
      preferUncensored
    })
    for (const c of candidates.slice(0, 2)) {
      const triedClients = new Set<InnerTubeClientName>()
      for (let attempt = 0; attempt < 5; attempt++) {
        if (raceSignal.aborted) throw new Error('aborted')
        const audio = await extractInnerTubeAudioUrl(c.videoId, raceSignal, triedClients)
        if (!audio?.url) break
        triedClients.add(audio.client)
        const entry: FastResolvedEntry = {
          resolvedUrl: audio.url,
          source: 'youtube',
          provider: 'INNERTUBE',
          protocol: 'direct',
          ytVideoId: c.videoId,
          innerTubeClient: audio.client,
          headers: audio.headers
        }
        if (await verifyPrefetchCandidate(track, entry, raceSignal)) {
          upsertSourceMapEntry(track.artist, track.title, { ytVideoId: c.videoId })
          return entry
        }
      }
    }
    throw new Error('innertube-miss')
  })()

  const scTask = (async (): Promise<FastResolvedEntry> => {
    const scList = await searchSoundCloudTracks(track.artist, searchTitle, 6, track.duration, raceSignal)
    const ranked = rankTrackCandidates(
      scList.map((c, idx) => ({ ...c, durationSec: c.duration, index: idx })),
      { artist: track.artist, title: searchTitle, durationSec: track.duration },
      { embeddedArtistInTitle: true, preferUncensored, topN: 3 }
    )
    for (const bestSc of ranked.slice(0, 2)) {
      if (raceSignal.aborted) throw new Error('aborted')
      const res = await resolveSoundCloudStream(bestSc.item.ref, forceFresh, track.duration, {
        allowFmp4: false,
        progressiveOnly: true,
        signal: raceSignal
      }).catch(() => null)
      if (res?.url && res.protocol === 'progressive') {
        const entry: FastResolvedEntry = {
          resolvedUrl: res.url,
          source: 'soundcloud',
          provider: 'SOUNDCLOUD',
          protocol: 'progressive',
          scRef: bestSc.item.ref
        }
        if (await verifyPrefetchCandidate(track, entry, raceSignal)) {
          upsertSourceMapEntry(track.artist, track.title, { scTrackId: bestSc.item.ref })
          return entry
        }
      }
    }
    throw new Error('sc-miss')
  })()

  try {
    const winner = await Promise.any([ytTask, scTask])
    raceCtrl.abort()
    return winner
  } catch {
    return null
  } finally {
    signal.removeEventListener('abort', onOuterAbort)
  }
}

/**
 * Resolves the next track via fast HTTP sources ONLY (STRICTLY ZERO yt-dlp.exe!)
 * and prefetches the first 512 KB into audioByteCache.
 */
export async function prefetchNextTrackUrl(
  rawTrack: Track,
  quality: AudioQuality = '320',
  forceFresh = false
): Promise<boolean> {
  if (!rawTrack?.id) return false
  if (rawTrack.source === 'local') return true

  const byteKey = makeByteCacheTrackKey(rawTrack, false)
  if (!forceFresh) {
    const diskHit = getAudioCacheEntry(byteKey)
    if (diskHit?.isComplete) return true
    const cachedUrl = getCachedStreamEntry(rawTrack.id, false)
    if (cachedUrl && diskHit && diskHit.cachedBytes >= PREFETCH_BYTES && diskHit.totalLength > 0) {
      return true
    }
    if (activePrefetchTrackId === rawTrack.id && activePrefetchPromise) {
      return activePrefetchPromise
    }
  } else {
    invalidatePrefetch(rawTrack.id)
  }

  cancelActivePrefetch()

  const controller = new AbortController()
  const signal = controller.signal
  activePrefetchController = controller
  activePrefetchTrackId = rawTrack.id

  const job = (async (): Promise<boolean> => {
    try {
      // Hydrate Deezer metadata if missing before resolving
      const track = isDeezerMetadataTrack(rawTrack) ? await hydrateDeezerTrackMetadata(rawTrack, signal) : rawTrack
      if (signal.aborted) return false

      const preferUncensored = Boolean(getSettings().preferGlobalUncensored)
      const searchTitle = preferUncensored ? stripCensoredTagsForSearch(track.title) || track.title : track.title
      const skipYandexForCensored = preferUncensored && isCensoredVariant(track.title)
      const hasYandex = Boolean(getYandexToken())
      const mapHit = getSourceMapEntry(track.artist, track.title)

      let resolved: FastResolvedEntry | null = getCachedStreamEntry(track.id, false)

      // 1. Direct Yandex CDN via track.source === 'yandex' or persistent sourceMapCache.yandexId
      if (!resolved && hasYandex && !skipYandexForCensored) {
        const directYmId = track.source === 'yandex' ? track.ref : mapHit?.yandexId
        if (directYmId) {
          const url = await resolveYandexStreamUrl(directYmId, quality, forceFresh, signal).catch(() => null)
          if (url) {
            const cand: FastResolvedEntry = {
              resolvedUrl: url,
              source: 'yandex',
              provider: 'YANDEX',
              protocol: 'direct',
              ymRef: directYmId
            }
            if (await verifyPrefetchCandidate(track, cand, signal)) {
              upsertSourceMapEntry(track.artist, track.title, { yandexId: directYmId })
              resolved = cand
            }
          }
        }
      }

      if (signal.aborted) return false

      // 1b. Yandex search for Spotify AND Deezer tracks when Yandex is connected
      if (!resolved && (track.source === 'spotify' || track.source === 'deezer') && hasYandex && !skipYandexForCensored) {
        const ymList = await searchYandexTracks(track.artist, searchTitle, 5, signal).catch(() => [])
        const bestYm = rankTrackCandidates(
          ymList.map((c, idx) => ({ ...c, durationSec: c.duration, index: idx })),
          { artist: track.artist, title: searchTitle, durationSec: track.duration },
          { embeddedArtistInTitle: false, preferUncensored, topN: 2 }
        )[0]?.item
        if (bestYm && !signal.aborted) {
          const url = await resolveYandexStreamUrl(bestYm.ref, quality, forceFresh, signal).catch(() => null)
          if (url) {
            const cand: FastResolvedEntry = {
              resolvedUrl: url,
              source: 'yandex',
              provider: 'YANDEX',
              protocol: 'direct',
              ymRef: bestYm.ref
            }
            if (await verifyPrefetchCandidate(track, cand, signal)) {
              upsertSourceMapEntry(track.artist, track.title, { yandexId: bestYm.ref })
              resolved = cand
            }
          }
        }
      }

      if (signal.aborted) return false

      // 2. Direct fastInnerTube via known ytVideoId -> 1 HTTP call + Stream Probe
      if (!resolved) {
        const knownYtId =
          (track.youtubeId && YT_ID_RE.test(track.youtubeId) ? track.youtubeId : '') ||
          (track.source === 'youtube' && YT_ID_RE.test(track.ref) ? track.ref : '') ||
          (mapHit?.ytVideoId && YT_ID_RE.test(mapHit.ytVideoId) ? mapHit.ytVideoId : '')
        if (knownYtId) {
          const triedClients = new Set<InnerTubeClientName>()
          for (let attempt = 0; attempt < 5; attempt++) {
            if (signal.aborted) break
            const audio = await extractInnerTubeAudioUrl(knownYtId, signal, triedClients).catch(() => null)
            if (!audio?.url) break
            triedClients.add(audio.client)
            const cand: FastResolvedEntry = {
              resolvedUrl: audio.url,
              source: 'youtube',
              provider: 'INNERTUBE',
              protocol: 'direct',
              ytVideoId: knownYtId,
              innerTubeClient: audio.client,
              headers: audio.headers
            }
            if (await verifyPrefetchCandidate(track, cand, signal)) {
              upsertSourceMapEntry(track.artist, track.title, { ytVideoId: knownYtId })
              resolved = cand
              break
            }
          }
        }
      }

      if (signal.aborted) return false

      // 3. Direct SoundCloud progressive via track.source === 'soundcloud' or sourceMapCache.scTrackId
      if (!resolved) {
        const knownScId = track.source === 'soundcloud' ? track.ref : mapHit?.scTrackId
        if (knownScId) {
          const scRes = await resolveSoundCloudStream(knownScId, forceFresh, track.duration, {
            allowFmp4: false,
            progressiveOnly: true,
            signal
          }).catch(() => null)
          if (scRes?.url && scRes.protocol === 'progressive') {
            const cand: FastResolvedEntry = {
              resolvedUrl: scRes.url,
              source: 'soundcloud',
              provider: 'SOUNDCLOUD',
              protocol: 'progressive',
              scRef: knownScId
            }
            if (await verifyPrefetchCandidate(track, cand, signal)) {
              upsertSourceMapEntry(track.artist, track.title, { scTrackId: knownScId })
              resolved = cand
            }
          }
        }
      }

      if (signal.aborted) return false

      // 4. Fast HTTP race: fastInnerTube (Pass A/B) vs SoundCloud progressive (ZERO yt-dlp.exe!)
      if (!resolved) {
        resolved = await raceFastHttpSources(track, searchTitle, preferUncensored, forceFresh, signal)
      }

      if (!resolved || signal.aborted) return false

      cacheStreamEntry(track.id, { ...resolved, prefetchedBytes: false }, false)

      // Download first 512 KB prefix into audioByteCache (only for progressive/direct streams, never HLS)
      if (resolved.protocol !== 'hls') {
        const prefixOk = await downloadPrefixToByteCache(
          track,
          resolved.resolvedUrl,
          signal,
          resolved.headers,
          resolved.innerTubeClient
        )
        if (prefixOk && !signal.aborted) {
          cacheStreamEntry(track.id, { ...resolved, prefetchedBytes: true }, false)
        }
      }

      return true
    } catch {
      return false
    } finally {
      if (activePrefetchController === controller) {
        activePrefetchController = null
        activePrefetchTrackId = null
        activePrefetchPromise = null
      }
    }
  })()

  activePrefetchPromise = job
  return job
}

/** Get pre-fetched URL for track if available & valid */
export function getPrefetchedUrl(trackId: string): string | null {
  return getCachedStreamEntry(trackId, false)?.resolvedUrl ?? null
}

/** Invalidate cached stream URL for track (e.g., on 403/404) */
export function invalidatePrefetch(trackId: string): void {
  preFetchCache.delete(cacheKey(trackId, false))
  preFetchCache.delete(cacheKey(trackId, true))
}

/** Get pre-fetch cache stats */
export function getPrefetchStats(): {
  cachedTracks: number
  resolvedTracks: number
  pendingTracks: number
} {
  let resolved = 0
  const now = Date.now()
  for (const entry of preFetchCache.values()) {
    if (entry.expireAt <= now) continue
    if (entry.resolvedUrl) resolved++
  }

  return {
    cachedTracks: preFetchCache.size,
    resolvedTracks: resolved,
    pendingTracks: activePrefetchTrackId ? 1 : 0
  }
}

/** Clean up expired pre-fetch cache entries */
export function cleanupExpiredPrefetch(): void {
  const now = Date.now()
  for (const [id, entry] of preFetchCache.entries()) {
    if (entry.expireAt <= now) {
      preFetchCache.delete(id)
    }
  }
}
