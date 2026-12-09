/**
 * Stream URL LRU Cache & Lightweight Background Pre-fetch Engine
 *
 * Features:
 * - Unified 20-minute LRU stream URL cache (max 500 entries) used directly by wave://stream for 0ms hits
 * - Fast HTTP-first resolution (Yandex -> SoundCloud progressive MP3 / YouTube InnerTube native -> yt-dlp fallback)
 * - No RAM bloat: resolves & caches stream URLs only, without eagerly downloading heavy HLS/fMP4 blobs
 * - Deduplicates in-flight prefetches cleanly
 */

import type { AudioQuality, Track } from '../shared/types'
import { resolveYandexStreamUrl, getYandexToken, searchYandexTracks } from './yandexAuth'
import { resolveSoundCloudStream, searchSoundCloudTracks } from './soundcloudAuth'
import { resolveInnerTubeAudioUrl, searchInnerTubeSongsFast } from './youtubeMusicApi'
import { isCensoredVariant, matchTracks, stripCensoredTagsForSearch } from './trackResolver'
import { getSettings } from './db'
import * as yt from './ytdlp'

export interface CachedStreamEntry {
  trackId: string
  resolvedUrl: string
  source: 'yandex' | 'soundcloud' | 'youtube'
  /** SoundCloud progressive streams vs HLS playlists (only direct progressive/HTTP streams are proxied verbatim) */
  protocol?: 'direct' | 'progressive' | 'hls'
  /** SoundCloud track ref when resolved via SoundCloud so HLS/fMP4 can still serve cleanly */
  scRef?: string
  /** Yandex track ref when resolved via Yandex */
  ymRef?: string
  resolvingAt: number
  expireAt: number
}

const STREAM_CACHE_MAX = 500
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000 // 20 min LRU TTL

const preFetchCache = new Map<string, CachedStreamEntry>()
const inFlightPrefetches = new Map<string, Promise<boolean>>()

function cacheKey(trackId: string, forceOriginal = false): string {
  return forceOriginal ? `${trackId}::orig` : trackId
}

/** Inserts/updates a resolved stream URL in the 20-minute LRU cache. */
export function cacheStreamEntry(
  trackId: string,
  entry: Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>,
  forceOriginal = false,
  ttlMs = STREAM_CACHE_TTL_MS
): void {
  if (!trackId || !entry.resolvedUrl) return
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

/** Returns a valid cached stream entry in 0ms (refreshes LRU recency). */
export function getCachedStreamEntry(trackId: string, forceOriginal = false): CachedStreamEntry | null {
  const key = cacheKey(trackId, forceOriginal)
  const entry = preFetchCache.get(key)
  if (!entry) return null
  if (entry.expireAt <= Date.now()) {
    preFetchCache.delete(key)
    return null
  }
  // Bump LRU recency
  preFetchCache.delete(key)
  preFetchCache.set(key, entry)
  return entry
}

/** Fast HTTP race between YouTube InnerTube native audio & SoundCloud progressive MP3 (zero yt-dlp.exe). */
async function resolveFastHttpForTrack(
  track: Track,
  searchTitle: string,
  preferUncensored: boolean,
  forceFresh: boolean
): Promise<{
  entry?: Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>
  hintVideoIds: string[]
}> {
  const hintVideoIds: string[] = []

  const ytFast = (async (): Promise<Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>> => {
    const directVid = track.source === 'youtube' && /^[a-zA-Z0-9_-]{6,20}$/.test(track.ref) ? track.ref : ''
    let candidateVids: string[] = directVid ? [directVid] : []
    if (!candidateVids.length) {
      const songs = await searchInnerTubeSongsFast(
        track.artist,
        searchTitle,
        track.duration,
        undefined,
        preferUncensored
      )
      candidateVids = songs
        .map((s) => String(s.ref || '').trim())
        .filter((v) => /^[a-zA-Z0-9_-]{6,20}$/.test(v))
        .slice(0, 2)
    }
    for (const v of candidateVids) {
      if (!hintVideoIds.includes(v)) hintVideoIds.push(v)
    }
    for (const vid of candidateVids) {
      const native = await resolveInnerTubeAudioUrl(vid)
      if (native?.url) {
        return { resolvedUrl: native.url, source: 'youtube', protocol: 'direct' }
      }
    }
    throw new Error('no-native-innertube')
  })()

  const scFast = (async (): Promise<Omit<CachedStreamEntry, 'trackId' | 'resolvingAt' | 'expireAt'>> => {
    const scList = await searchSoundCloudTracks(track.artist, searchTitle, 6, track.duration)
    const matched = matchTracks(scList, { ...track, title: searchTitle }, true, { preferUncensored })
    for (const bestSc of matched.slice(0, 2)) {
      const res = await resolveSoundCloudStream(bestSc.ref, forceFresh, track.duration, {
        allowFmp4: false,
        progressiveOnly: true
      }).catch(() => null)
      if (res?.url && res.protocol === 'progressive') {
        return { resolvedUrl: res.url, source: 'soundcloud', protocol: 'progressive', scRef: bestSc.ref }
      }
    }
    throw new Error('no-sc-progressive')
  })()

  try {
    const winner = await Promise.any([ytFast, scFast])
    return { entry: winner, hintVideoIds }
  } catch {
    return { hintVideoIds }
  }
}

/**
 * Pre-resolves the next track's direct stream URL in the background (~2s after current track starts)
 * and stores it in the 20-min LRU cache so switching to the next track starts in < 200ms.
 */
export async function prefetchNextTrackUrl(
  track: Track,
  quality: AudioQuality = '320',
  forceFresh = false
): Promise<boolean> {
  if (!track?.id) return false
  if (track.source === 'local') return true

  if (!forceFresh) {
    if (getCachedStreamEntry(track.id, false)) {
      return true
    }
    const existing = inFlightPrefetches.get(track.id)
    if (existing) return existing
  } else {
    invalidatePrefetch(track.id)
  }

  const job = (async (): Promise<boolean> => {
    try {
      const preferUncensored = Boolean(getSettings().preferGlobalUncensored)
      const searchTitle = preferUncensored ? stripCensoredTagsForSearch(track.title) || track.title : track.title
      const skipYandexForCensored = track.source === 'yandex' && preferUncensored && isCensoredVariant(track.title)

      // 1. Primary Yandex Music (instant HTTP, zero yt-dlp)
      if (track.source === 'yandex' && !skipYandexForCensored && getYandexToken()) {
        const url = await resolveYandexStreamUrl(track.ref, quality, forceFresh).catch(() => null)
        if (url) {
          cacheStreamEntry(track.id, { resolvedUrl: url, source: 'yandex', protocol: 'direct', ymRef: track.ref })
          return true
        }
      }

      // 2. Primary SoundCloud (prefer progressive MP3 / HLS MP3 URL only — never downloads heavy fMP4 during prefetch)
      if (track.source === 'soundcloud') {
        const result = await resolveSoundCloudStream(track.ref, forceFresh, track.duration, { allowFmp4: false }).catch(
          () => null
        )
        if (result?.url) {
          cacheStreamEntry(track.id, {
            resolvedUrl: result.url,
            source: 'soundcloud',
            protocol: result.protocol,
            scRef: track.ref
          })
          return true
        }
        if (getYandexToken()) {
          const ymList = await searchYandexTracks(track.artist, searchTitle, 5).catch(() => [])
          const bestYm = matchTracks(ymList, { ...track, title: searchTitle }, false, { preferUncensored })[0]
          if (bestYm) {
            const url = await resolveYandexStreamUrl(bestYm.ref, quality, forceFresh).catch(() => null)
            if (url) {
              cacheStreamEntry(track.id, { resolvedUrl: url, source: 'yandex', protocol: 'direct', ymRef: bestYm.ref })
              return true
            }
          }
        }
      }

      // 3. Spotify: warm up Yandex (if connected) or race fast HTTP sources
      if (track.source === 'spotify' && getYandexToken()) {
        const ymList = await searchYandexTracks(track.artist, searchTitle, 5).catch(() => [])
        const bestYm = matchTracks(ymList, { ...track, title: searchTitle }, false, { preferUncensored })[0]
        if (bestYm) {
          const url = await resolveYandexStreamUrl(bestYm.ref, quality, forceFresh).catch(() => null)
          if (url) {
            cacheStreamEntry(track.id, { resolvedUrl: url, source: 'yandex', protocol: 'direct', ymRef: bestYm.ref })
            return true
          }
        }
      }

      // 4. Fast HTTP race (YouTube InnerTube native + SoundCloud progressive MP3) before spawning yt-dlp.exe
      const fast = await resolveFastHttpForTrack(track, searchTitle, preferUncensored, forceFresh)
      if (fast.entry) {
        cacheStreamEntry(track.id, fast.entry)
        return true
      }

      // 5. Fallback to yt-dlp (reusing any videoId already found by InnerTube search!)
      const url = await yt
        .resolveStreamUrl(track, {
          forceFresh,
          preferOriginal: preferUncensored,
          hintVideoIds: fast.hintVideoIds
        })
        .catch(() => null)
      if (url) {
        cacheStreamEntry(track.id, { resolvedUrl: url, source: 'youtube', protocol: 'direct' })
        return true
      }

      return false
    } catch {
      return false
    } finally {
      inFlightPrefetches.delete(track.id)
    }
  })()

  inFlightPrefetches.set(track.id, job)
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
    pendingTracks: inFlightPrefetches.size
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
