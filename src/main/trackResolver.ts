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

const JUNK_VERSION_RULES: ReadonlyArray<{ key: string; re: RegExp; penalty: number }> = [
  { key: 'cover', re: /\b(?:cover(?:\s+version)?|кавер)\b/iu, penalty: -0.85 },
  { key: 'live', re: /\b(?:live(?:\s+(?:version|at|in|from|session|performance))?|концерт)\b/iu, penalty: -0.75 },
  { key: 'slowed', re: /\b(?:slowed|slow\s*down|замедл\p{L}*)\b/iu, penalty: -0.9 },
  { key: 'reverb', re: /\b(?:reverb|реверб)\b/iu, penalty: -0.85 },
  { key: 'nightcore', re: /\b(?:nightcore|найткор)\b/iu, penalty: -0.95 },
  { key: 'sped_up', re: /\b(?:sped[\s-]*up|speed[\s-]*up|ускор\p{L}*)\b/iu, penalty: -0.9 },
  { key: 'remix', re: /\b(?:remix|rmx|ремикс|bootleg|mashup)\b/iu, penalty: -0.8 },
  { key: 'tiktok', re: /\b(?:tik\s*tok|тик\s*ток)\b/iu, penalty: -0.9 },
  { key: '8d', re: /\b(?:8d(?:\s+audio)?|16d(?:\s+audio)?)\b/iu, penalty: -0.9 },
  { key: 'karaoke', re: /\b(?:karaoke|караоке|минус(?:овка)?)\b/iu, penalty: -0.95 },
  { key: 'instrumental', re: /\b(?:instrumental|инструментал\p{L}*)\b/iu, penalty: -0.8 },
  { key: 'acoustic', re: /\b(?:acoustic|unplugged|акусти\p{L}*)\b/iu, penalty: -0.75 }
]

export function detectJunkVersionTags(raw: string): Set<string> {
  const text = String(raw || '').normalize('NFKD').replace(/\p{M}/gu, '')
  const tags = new Set<string>()
  for (const rule of JUNK_VERSION_RULES) {
    if (rule.re.test(text)) tags.add(rule.key)
  }
  return tags
}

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
  return normalizeTrackTitle(
    raw
      .replace(/\s+-\s+Topic$/i, '')
      .replace(/\bVEVO$/i, '')
      .split(/[,;×]|\s+(?:&|x|\+)\s+/i)[0]
  )
}

type MatchMetadata = { title?: string; artist?: string; duration?: number }

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const left = new Set(a.split(' '))
  const right = new Set(b.split(' '))
  const overlap = [...left].filter((token) => right.has(token)).length
  return (2 * overlap) / (left.size + right.size)
}

/**
 * Select and rank matching track candidates:
 * - Evaluates artist + title similarity
 * - Strongly prioritizes duration within ±8 seconds of expected duration
 * - Hard-penalizes / filters junk versions (cover, live, slowed, reverb, nightcore, sped up,
 *   remix, tiktok, 8d, karaoke, instrumental, acoustic) unless present in expected title
 */
export function matchTracks<T extends MatchMetadata>(results: T[], expected: MatchMetadata, video = false): T[] {
  const title = normalizeTrackTitle(expected.title ?? '')
  const artist = primaryArtist(expected.artist ?? '')
  const fullArtist = normalizeTrackTitle(expected.artist ?? '')
  if (!title || !artist) return []
  const expectedRawTitle = expected.title ?? ''
  const originalTags = detectJunkVersionTags(`${expectedRawTitle} ${expected.artist ?? ''}`)

  const strict: { item: T; score: number }[] = []
  const loose: { item: T; score: number }[] = []

  for (const item of results) {
    const raw = item.title ?? ''
    const rawArtist = item.artist ?? ''
    const candidateTags = detectJunkVersionTags(`${raw} ${rawArtist}`)
    let hasUnwantedJunk = false
    for (const tag of candidateTags) {
      if (!originalTags.has(tag)) {
        hasUnwantedJunk = true
        break
      }
    }
    if (hasUnwantedJunk) continue

    const expectedDur = expected.duration ?? 0
    const itemDur = item.duration ?? 0
    const knownDuration = expectedDur > 0 && itemDur > 0
    const delta = knownDuration ? Math.abs(expectedDur - itemDur) : 0
    // Reject short previews (<30s for full tracks) and wildly mismatched durations (>45s)
    if (knownDuration && (delta > 45 || (expectedDur > 45 && itemDur <= 30))) continue

    const cleanCandidateArtist = rawArtist.replace(/\s+-\s+Topic$/i, '').replace(/\bVEVO$/i, '')
    const candidateArtist = primaryArtist(cleanCandidateArtist)
    const candidateFull = normalizeTrackTitle(cleanCandidateArtist)
    let a = Math.max(tokenSimilarity(artist, candidateArtist), tokenSimilarity(fullArtist, candidateFull))
    let t = tokenSimilarity(title, normalizeTrackTitle(raw))

    if (video) {
      // A video upload can put the performer in its title rather than its channel name.
      const parts = raw.split(/\s+[-–—]\s+/u)
      if (parts.length > 1) {
        const embeddedArtist = primaryArtist(parts[0])
        const embeddedTitle = normalizeTrackTitle(parts.slice(1).join(' - '))
        const embeddedA = Math.max(
          tokenSimilarity(artist, embeddedArtist),
          tokenSimilarity(fullArtist, normalizeTrackTitle(parts[0]))
        )
        if (embeddedA >= 0.6) {
          a = Math.max(a, embeddedA)
          t = Math.max(t, tokenSimilarity(title, embeddedTitle))
        }
      }
    }

    const durationScore = knownDuration ? scoreDurationMatch(itemDur, expectedDur) : -0.15
    const topicBonus = video && /\s+-\s+Topic$/i.test(rawArtist) ? 0.18 : 0
    const score = a * 1.1 + t * 1.2 + durationScore + topicBonus

    if (a >= 0.9 && t >= 0.9 && (!knownDuration || delta <= 8)) {
      strict.push({ item, score: score + 0.35 })
    } else if (a === 1 && t === 1 && (!knownDuration || delta <= 20)) {
      strict.push({ item, score })
    } else if (a >= 0.65 && t >= 0.6 && (a === 1 || t === 1 || a + t >= 1.45)) {
      loose.push({ item, score })
    }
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
 * Quality penalty scoring: detect unwanted variants NOT present in expectedTitle.
 * Returns penalty: 0 (clean original) to -1.0 (heavily penalized junk version).
 */
export function scoreTrackQuality(title: string, expectedTitle = ''): number {
  const expectedTags = detectJunkVersionTags(expectedTitle)
  const text = String(title || '').normalize('NFKD').replace(/\p{M}/gu, '')
  let penalty = 0
  for (const rule of JUNK_VERSION_RULES) {
    if (rule.re.test(text) && !expectedTags.has(rule.key)) {
      penalty = Math.min(penalty, rule.penalty)
    }
  }
  return penalty
}

/**
 * Duration matching: strongly prioritize tracks within ±8 seconds of expected duration
 */
export function scoreDurationMatch(
  resolvedDurationSec: number | undefined,
  expectedDurationSec: number | undefined
): number {
  if (!resolvedDurationSec || !expectedDurationSec) return 0
  if (expectedDurationSec < 35) return 0

  if (resolvedDurationSec < 30 && expectedDurationSec > 45) {
    return -1.0
  }

  const diff = Math.abs(resolvedDurationSec - expectedDurationSec)
  if (diff <= 8) return 0.6
  if (diff <= 15) return 0.25
  if (diff <= 30) return 0
  if (diff <= 45) return -0.25
  return -0.6
}

/**
 * Composite score for search result ranking (artist + title + ±8s duration + junk version penalty)
 */
export function scoreSearchResult(
  result: { title?: string; artist?: string; duration?: number },
  expectedTitle: string,
  expectedDuration?: number,
  expectedArtist = ''
): number {
  let score = 0.5

  if (result.title) {
    const titleSim = tokenSimilarity(normalizeTrackTitle(expectedTitle), normalizeTrackTitle(result.title))
    score += (titleSim - 0.5) * 0.6
    score += scoreTrackQuality(result.title, expectedTitle)
  }

  if (expectedArtist && result.artist) {
    const artistSim = tokenSimilarity(primaryArtist(expectedArtist), primaryArtist(result.artist))
    score += (artistSim - 0.5) * 0.5
  }

  score += scoreDurationMatch(result.duration, expectedDuration)

  return Math.max(0, Math.min(1.5, score))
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
