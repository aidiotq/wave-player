/**
 * Track Resolver Engine with Smart Matching & LRU Cache
 *
 * Features:
 * - Normalize track titles (remove extra brackets, feat., register)
 * - Hard-score results against quality issues (slowed, reverb, nightcore, etc.)
 * - Duration matching (±15 sec) with preview rejection
 * - LRU cache (trackKey → sourceId) with hard limit (1000 entries max)
 * - Auto-fallback: 403/404 → try next best or re-resolve
 */

import { db, getTrack } from './db'

/**
 * Compact cache entry with TTL (90 min) & fallback count
 */
interface CacheEntry {
  sourceId: string // e.g., "spotify:7qXxx" or "yt:abc123"
  url?: string
  expireAt: number
  fallbackCount: number
}

/**
 * LRU Cache implementation with strict size limit
 */
class TrackResolverCache {
  private map = new Map<string, CacheEntry>()
  private keyOrder: string[] = []
  private readonly maxSize = 1000

  set(key: string, entry: CacheEntry): void {
    // Remove old entry if exists
    if (this.map.has(key)) {
      const idx = this.keyOrder.indexOf(key)
      if (idx >= 0) this.keyOrder.splice(idx, 1)
    }

    this.map.set(key, entry)
    this.keyOrder.push(key)

    // Evict oldest if exceeded
    while (this.keyOrder.length > this.maxSize) {
      const oldest = this.keyOrder.shift()
      if (oldest) this.map.delete(oldest)
    }
  }

  get(key: string): CacheEntry | undefined {
    return this.map.get(key)
  }

  has(key: string): boolean {
    return this.map.has(key)
  }

  invalidate(key: string): void {
    this.map.delete(key)
    const idx = this.keyOrder.indexOf(key)
    if (idx >= 0) this.keyOrder.splice(idx, 1)
  }

  clear(): void {
    this.map.clear()
    this.keyOrder = []
  }

  size(): number {
    return this.map.size
  }
}

const resolverCache = new TrackResolverCache()

/**
 * Normalize track title: remove extra brackets, feat., register
 */
const credits = /(?:^|\s|[([{])(?:feat(?:uring)?|ft|prod(?:uced by)?)(?:\.\s*|\s+).*$/iu
const metadata = /^(?:(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?(?:\s+video)?|visuali[sz]er|clip)|(?:\d{4}\s+)?remaster(?:ed)?\b.*|clean|explicit|radio edit|album version|single version)$/iu
const unwantedVersions = /\b(?:slowed|sped\s+up|reverb|nightcore|8d|karaoke|cover|live)\b/gi

export function normalizeTrackTitle(raw: string): string {
  return String(raw || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/gu, (_all, a, b, c) => {
      const part: string = (a ?? b ?? c).trim()
      return metadata.test(part) || credits.test(part) ? ' ' : ` ${part} `
    })
    .replace(/\s+[-–—|]\s+(.+)$/u, (all, suffix) => metadata.test(suffix.trim()) ? ' ' : all)
    .replace(credits, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function primaryArtist(raw: string): string {
  return normalizeTrackTitle(raw.replace(/\s+-\s+Topic$/i, '').split(/[,;×]|\s+(?:&|x|\+)\s+/i)[0])
}

type MatchMetadata = { title?: string; artist?: string; duration?: number }

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const left = new Set(a.split(' '))
  const right = new Set(b.split(' '))
  const overlap = [...left].filter((token) => right.has(token)).length
  return 2 * overlap / (left.size + right.size)
}

/** Select strict matches first; only use the loose tier if there are none. */
export function matchTracks<T extends MatchMetadata>(results: T[], expected: MatchMetadata, video = false): T[] {
  const title = normalizeTrackTitle(expected.title ?? '')
  const artist = primaryArtist(expected.artist ?? '')
  const fullArtist = normalizeTrackTitle(expected.artist ?? '')
  if (!title || !artist) return []
  const originalVersions = new Set(normalizeTrackTitle(expected.title ?? '').match(unwantedVersions) ?? [])
  const strict: { item: T; score: number }[] = []
  const loose: typeof strict = []
  for (const item of results) {
    const raw = item.title ?? ''
    const versions = normalizeTrackTitle(raw).match(unwantedVersions) ?? []
    if (versions.some((tag) => !originalVersions.has(tag))) continue
    const knownDuration = (expected.duration ?? 0) > 0 && (item.duration ?? 0) > 0
    const delta = knownDuration ? Math.abs(expected.duration! - item.duration!) : 0
    if (delta > 45 || ((expected.duration ?? 0) > 60 && knownDuration && item.duration! <= 30)) continue
    const candidateArtist = primaryArtist(item.artist ?? '')
    const candidateFull = normalizeTrackTitle((item.artist ?? '').replace(/\s+-\s+Topic$/i, ''))
    let a = Math.max(tokenSimilarity(artist, candidateArtist), tokenSimilarity(fullArtist, candidateFull))
    let t = tokenSimilarity(title, normalizeTrackTitle(raw))
    if (video) {
      // A video upload can put the performer in its title rather than its channel name.
      const parts = raw.split(/\s+[-–—]\s+/u)
      if (parts.length > 1) {
        const embeddedArtist = primaryArtist(parts[0])
        const embeddedTitle = normalizeTrackTitle(parts.slice(1).join(' - '))
        const embeddedA = Math.max(tokenSimilarity(artist, embeddedArtist), tokenSimilarity(fullArtist, normalizeTrackTitle(parts[0])))
        if (embeddedA >= 0.67) {
          a = Math.max(a, embeddedA)
          t = Math.max(t, tokenSimilarity(title, embeddedTitle))
        }
      }
    }
    const score = a + t - (knownDuration ? delta / 150 : 0.2)
    if (a === 1 && t === 1 && delta <= 25) strict.push({ item, score })
    else if (a >= 0.67 && t >= 0.6 && (a === 1 || t === 1 || a + t >= 1.5)) loose.push({ item, score })
  }
  return (strict.length ? strict : loose).sort((a, b) => b.score - a.score).map(({ item }) => item)
}

/**
 * Build searchable track key: "artist::title::duration"
 */
export function makeTrackKey(artist: string, title: string, duration?: number): string {
  const a = normalizeTrackTitle(artist)
  const t = normalizeTrackTitle(title)
  const d = duration && duration > 0 ? String(Math.round(duration)) : '0'
  return `${a}::${t}::${d}`
}

/**
 * Quality penalty scoring: detect unwanted variants
 * Returns penalty: 0 (perfect) to -1.0 (heavily penalized)
 */
export function scoreTrackQuality(title: string): number {
  const low = (title || '').toLowerCase()
  const penalties: Record<string, number> = {
    slowed: -0.5,
    'sped up': -0.4,
    'speed up': -0.4,
    reverb: -0.35,
    nightcore: -0.6,
    '8d': -0.3,
    '8d audio': -0.4,
    karaoke: -0.7,
    cover: -0.2,
    'cover version': -0.25,
    live: -0.15,
    'live version': -0.2,
    remix: -0.1,
    instrumental: -0.05
  }

  let penalty = 0
  for (const [word, score] of Object.entries(penalties)) {
    if (low.includes(word.toLowerCase())) {
      penalty = Math.min(penalty, score)
    }
  }
  return penalty
}

/**
 * Duration matching: prefer tracks within ±15 seconds
 */
export function scoreDurationMatch(
  resolvedDurationSec: number | undefined,
  expectedDurationSec: number | undefined
): number {
  if (!resolvedDurationSec || !expectedDurationSec) return 0
  if (expectedDurationSec < 45) return 0

  if (resolvedDurationSec < 30 && expectedDurationSec > 45) {
    return -0.75
  }

  const diff = Math.abs(resolvedDurationSec - expectedDurationSec)
  if (diff <= 15) return 0.4
  if (diff <= 30) return 0.1
  if (diff <= 60) return -0.1
  return -0.3
}

/**
 * Composite score for search result ranking
 */
export function scoreSearchResult(
  result: { title?: string; duration?: number },
  expectedTitle: string,
  expectedDuration?: number
): number {
  let score = 0.5

  if (result.title) {
    const qPenalty = scoreTrackQuality(result.title)
    score += qPenalty
  }

  const dScore = scoreDurationMatch(result.duration, expectedDuration)
  score += dScore

  return Math.max(0, Math.min(1, score))
}

/**
 * Invalidate resolver cache entry
 */
export function invalidateResolverCache(trackKey: string): void {
  resolverCache.invalidate(trackKey)
}

/**
 * Record fallback attempt
 */
export function recordResolverFallback(trackKey: string): void {
  const hit = resolverCache.get(trackKey)
  if (hit) {
    hit.fallbackCount++
    if (hit.fallbackCount >= 3) {
      resolverCache.invalidate(trackKey)
    }
  }
}

/**
 * Cache resolver result with TTL (90 minutes)
 */
export function cacheResolverResult(trackKey: string, sourceId: string, url?: string): void {
  resolverCache.set(trackKey, {
    sourceId,
    url,
    expireAt: Date.now() + 90 * 60 * 1000,
    fallbackCount: 0
  })
}

/**
 * Get cached resolver result if valid
 */
export function getCachedResolverResult(trackKey: string): CacheEntry | null {
  const entry = resolverCache.get(trackKey)
  if (!entry || entry.expireAt < Date.now()) {
    if (entry) resolverCache.invalidate(trackKey)
    return null
  }
  return entry
}

/**
 * Get resolver cache stats
 */
export function getResolverCacheStats(): {
  size: number
  maxSize: number
  memoryUsageKb: number
} {
  const size = resolverCache.size()
  const keyOrderLen = size * 100
  const mapLen = size * 300
  const memoryUsageKb = Math.round((keyOrderLen + mapLen) / 1024)

  return { size, maxSize: 1000, memoryUsageKb }
}

/**
 * Clear entire resolver cache
 */
export function clearResolverCache(): void {
  resolverCache.clear()
}

/**
 * Rank search results
 */
export function rankSearchResults(
  results: Array<{ id: string; title?: string; duration?: number; artist?: string }>,
  expectedTitle: string,
  expectedDuration?: number,
  dedupByNormTitle = true
): Array<{ id: string; score: number }> {
  const seen = dedupByNormTitle ? new Set<string>() : null
  const unique = results.filter((r) => {
    if (!dedupByNormTitle) return true
    const norm = normalizeTrackTitle(r.title || '')
    if (seen!.has(norm)) return false
    seen!.add(norm)
    return true
  })

  return unique
    .map((r) => ({
      id: r.id,
      score: scoreSearchResult(r, expectedTitle, expectedDuration)
    }))
    .sort((a, b) => b.score - a.score)
}

/**
 * Persist resolved sourceId to tracks DB
 */
export function persistResolvedSource(trackId: string, sourceId: string): void {
  try {
    const t = getTrack(trackId)
    if (t && t.ref !== sourceId) {
      db()
        .prepare('UPDATE tracks SET ref=? WHERE id=?')
        .run(sourceId, trackId)
    }
  } catch {
    /* ignore */
  }
}
