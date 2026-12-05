/**
 * Lightweight Pre-fetch Engine
 *
 * Features:
 * - Resolve stream URL for next track ~20 seconds before current ends
 * - No RAM bloat: only resolves link, doesn't buffer full audio
 * - Integrates with existing renderer prefetch.ts for memory management
 * - Fallback chain: Yandex → SoundCloud → yt-dlp
 */

import type { Track, AudioQuality } from '../shared/types'
import { resolveYandexStreamUrl, getYandexToken, searchYandexTracks } from './yandexAuth'
import { resolveSoundCloudStream, getSoundCloudToken, searchSoundCloudTracks } from './soundcloudAuth'
import { matchTracks } from './trackResolver'
import * as yt from './ytdlp'

interface PreFetchEntry {
  trackId: string
  resolvedUrl?: string
  resolvingAt: number
  expireAt: number
  source: 'yandex' | 'soundcloud' | 'youtube' | 'local'
}

const preFetchCache = new Map<string, PreFetchEntry>()
const inFlightPrefetches = new Map<string, Promise<boolean>>()
const PRE_FETCH_TTL_MS = 14 * 60 * 1000 // 14 min (aligned with SoundCloud/yt-dlp signed stream TTL)

/**
 * Pre-resolve next track stream URL (~15 sec before current ends)
 * Deduplicates in-flight resolves and respects provider fallback chain: Yandex -> SoundCloud -> yt-dlp
 */
export async function prefetchNextTrackUrl(
  track: Track,
  quality: AudioQuality = '320',
  forceFresh = false
): Promise<boolean> {
  if (!track?.id) return false
  if (track.source === 'local') return true

  if (!forceFresh) {
    const cached = preFetchCache.get(track.id)
    if (cached && cached.expireAt > Date.now() && cached.resolvedUrl) {
      return true
    }
    const existing = inFlightPrefetches.get(track.id)
    if (existing) return existing
  } else {
    preFetchCache.delete(track.id)
  }

  const job = (async (): Promise<boolean> => {
    const entry: PreFetchEntry = {
      trackId: track.id,
      resolvingAt: Date.now(),
      expireAt: Date.now() + PRE_FETCH_TTL_MS,
      source: 'youtube'
    }

    try {
      // 1. Primary Yandex Music
      if (track.source === 'yandex' && getYandexToken()) {
        const url = await resolveYandexStreamUrl(track.ref, quality, forceFresh).catch(() => null)
        if (url) {
          entry.resolvedUrl = url
          entry.source = 'yandex'
          preFetchCache.set(track.id, entry)
          return true
        }
      }

      // 2. Primary SoundCloud (prefer progressive/HLS MP3; fMP4-only tracks cascade to Yandex / yt-dlp first)
      if (track.source === 'soundcloud') {
        const result = await resolveSoundCloudStream(track.ref, forceFresh, track.duration, { allowFmp4: false }).catch(
          () => null
        )
        if (result?.url) {
          entry.resolvedUrl = result.url
          entry.source = 'soundcloud'
          preFetchCache.set(track.id, entry)
          return true
        }
        if (getYandexToken()) {
          const ymList = await searchYandexTracks(track.artist, track.title, 5).catch(() => [])
          const bestYm = matchTracks(ymList, track, false)[0]
          if (bestYm) {
            const url = await resolveYandexStreamUrl(bestYm.ref, quality, forceFresh).catch(() => null)
            if (url) {
              entry.resolvedUrl = url
              entry.source = 'yandex'
              preFetchCache.set(track.id, entry)
              return true
            }
          }
        }
      }

      // 3. Spotify: warm up best matched Yandex or SoundCloud candidate
      if (track.source === 'spotify') {
        if (getYandexToken()) {
          const ymList = await searchYandexTracks(track.artist, track.title, 5).catch(() => [])
          const bestYm = matchTracks(ymList, track, false)[0]
          if (bestYm) {
            const url = await resolveYandexStreamUrl(bestYm.ref, quality, forceFresh).catch(() => null)
            if (url) {
              entry.resolvedUrl = url
              entry.source = 'yandex'
              preFetchCache.set(track.id, entry)
              return true
            }
          }
        }
        if (getSoundCloudToken()) {
          const scList = await searchSoundCloudTracks(track.artist, track.title, 5, track.duration).catch(() => [])
          const bestSc = matchTracks(scList, track, false)[0]
          if (bestSc) {
            const result = await resolveSoundCloudStream(bestSc.ref, forceFresh, track.duration).catch(() => null)
            if (result?.url) {
              entry.resolvedUrl = result.url
              entry.source = 'soundcloud'
              preFetchCache.set(track.id, entry)
              return true
            }
          }
        }
      }

      // 4. Fallback to yt-dlp (global studio audio)
      const url = await yt.resolveStreamUrl(track, { forceFresh, preferOriginal: true }).catch(() => null)
      if (url) {
        entry.resolvedUrl = url
        entry.source = 'youtube'
        preFetchCache.set(track.id, entry)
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

/**
 * Get pre-fetched URL for track if available & valid
 */
export function getPrefetchedUrl(trackId: string): string | null {
  const entry = preFetchCache.get(trackId)
  if (!entry || entry.expireAt < Date.now()) {
    if (entry) preFetchCache.delete(trackId)
    return null
  }
  return entry.resolvedUrl ?? null
}

/**
 * Invalidate pre-fetch cache for track (e.g., on 403/404)
 */
export function invalidatePrefetch(trackId: string): void {
  preFetchCache.delete(trackId)
}

/**
 * Get pre-fetch cache stats
 */
export function getPrefetchStats(): {
  cachedTracks: number
  resolvedTracks: number
  pendingTracks: number
} {
  let resolved = 0
  let pending = 0

  for (const entry of preFetchCache.values()) {
    if (entry.expireAt < Date.now()) continue
    if (entry.resolvedUrl) resolved++
    else pending++
  }

  return {
    cachedTracks: preFetchCache.size,
    resolvedTracks: resolved,
    pendingTracks: pending
  }
}

/**
 * Clean up expired pre-fetch cache entries
 */
export function cleanupExpiredPrefetch(): void {
  const now = Date.now()
  for (const [id, entry] of preFetchCache.entries()) {
    if (entry.expireAt < now) {
      preFetchCache.delete(id)
    }
  }
}
