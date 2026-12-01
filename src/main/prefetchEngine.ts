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
import { resolveYandexStreamUrl, getYandexToken } from './yandexAuth'
import { resolveSoundCloudStream, getSoundCloudToken } from './soundcloudAuth'
import * as yt from './ytdlp'

interface PreFetchEntry {
  trackId: string
  resolvedUrl?: string
  resolvingAt: number
  expireAt: number
  source: 'yandex' | 'soundcloud' | 'youtube' | 'local'
}

const preFetchCache = new Map<string, PreFetchEntry>()
const PRE_FETCH_TTL_MS = 60 * 60 * 1000 // 1 hour

/**
 * Attempt to pre-resolve next track stream URL (~20 sec before current ends)
 * Returns true if resolution started or was cached
 */
export async function prefetchNextTrackUrl(track: Track): Promise<boolean> {
  if (!track?.id) return false
  if (track.source === 'local') return true

  const cached = preFetchCache.get(track.id)
  if (cached && cached.expireAt > Date.now()) {
    return !!cached.resolvedUrl
  }

  const entry: PreFetchEntry = {
    trackId: track.id,
    resolvingAt: Date.now(),
    expireAt: Date.now() + PRE_FETCH_TTL_MS,
    source: 'youtube'
  }

  try {
    // Try Yandex first if available
    if (track.source === 'yandex' && getYandexToken()) {
      try {
        const quality: AudioQuality = '320'
        const url = await resolveYandexStreamUrl(track.ref, quality).catch(() => null)
        if (url) {
          entry.resolvedUrl = url
          entry.source = 'yandex'
          preFetchCache.set(track.id, entry)
          return true
        }
      } catch {
        /* fallback below */
      }
    }

    // Try SoundCloud if available
    if (track.source === 'soundcloud' && getSoundCloudToken()) {
      try {
        const result = await resolveSoundCloudStream(track.ref).catch(() => null)
        if (result?.url) {
          entry.resolvedUrl = result.url
          entry.source = 'soundcloud'
          preFetchCache.set(track.id, entry)
          return true
        }
      } catch {
        /* fallback below */
      }
    }

    // Fallback to yt-dlp (non-blocking, may resolve in background)
    try {
      const url = await yt.resolveStreamUrl(track)
      if (url) {
        entry.resolvedUrl = url
        entry.source = 'youtube'
        preFetchCache.set(track.id, entry)
        return true
      }
    } catch {
      /* will retry on playback */
    }

    // Cache even failed attempt to avoid re-trying immediately
    preFetchCache.set(track.id, entry)
    return false
  } catch {
    preFetchCache.set(track.id, entry)
    return false
  }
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
