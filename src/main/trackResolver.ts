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

import type { Track } from '../shared/types'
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
const metadata =
  /^(?:(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?(?:\s+video)?|visuali[sz]er|clip|hd|4k|hq)|(?:\d{4}\s+)?remaster(?:ed)?\b.*|clean(?:\s+version)?|explicit|uncensored|radio edit|edited(?:\s+version)?|album version|single version|audio only)$/iu

const CENSORED_VERSION_RE =
  /\b(?:clean(?:\s+(?:version|edit|radio\s+edit))?|censored|radio\s+edit|edited(?:\s+version)?|цензур\p{L}*)\b/iu
const EXPLICIT_OR_OFFICIAL_RE =
  /\b(?:explicit|uncensored|official\s+audio|audio\s+only|album\s+version|original\s+mix)\b/iu
const TOPIC_CHANNEL_RE = /(?:\s+-\s+topic$|\bauto-generated\s+by\s+youtube\b)/i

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

export function isCensoredVariant(raw: string): boolean {
  const text = String(raw || '').normalize('NFKD').replace(/\p{M}/gu, '')
  return CENSORED_VERSION_RE.test(text)
}

export function stripCensoredTagsForSearch(raw: string): string {
  return String(raw || '')
    .replace(/\((?:clean|censored|radio\s+edit|edited(?:\s+version)?)[^)]*\)/gi, ' ')
    .replace(/\[(?:clean|censored|radio\s+edit|edited(?:\s+version)?)[^\]]*\]/gi, ' ')
    .replace(/\b(?:clean\s+version|radio\s+edit|censored|edited\s+version)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function detectJunkVersionTags(raw: string): Set<string> {
  const text = String(raw || '').normalize('NFKD').replace(/\p{M}/gu, '')
  const tags = new Set<string>()
  for (const rule of JUNK_VERSION_RULES) {
    if (rule.re.test(text)) tags.add(rule.key)
  }
  return tags
}

export function normalizeTrackTitle(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/gu, (_all, a, b, c) => {
      const part: string = (a ?? b ?? c).trim()
      return metadata.test(part) || credits.test(part) ? ' ' : ` ${part} `
    })
    .replace(/\s+[-–—|]\s+(.+)$/u, (all, suffix) => (metadata.test(suffix.trim()) ? ' ' : all))
    .replace(/\b(?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video|visualizer)|audio\s+only|lyrics?)\b/giu, ' ')
    .replace(credits, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function primaryArtist(raw: string): string {
  return normalizeTrackTitle(
    String(raw || '')
      .replace(/\s+-\s+Topic$/i, '')
      .replace(/vevo$/i, '')
      .replace(/\bofficial$/i, '')
      .split(/[,;×]|\s+(?:&|x|\+)\s+/i)[0]
  )
}

type MatchMetadata = {
  title?: string
  artist?: string
  duration?: number
  description?: string
  explicit?: boolean
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const left = new Set(a.split(' '))
  const right = new Set(b.split(' '))
  const overlap = [...left].filter((token) => right.has(token)).length
  const dice = (2 * overlap) / (left.size + right.size)
  // Handle spaceless/merged channel names (e.g. "travisscott" vs "travis scott")
  const ca = a.replace(/\s+/g, '')
  const cb = b.replace(/\s+/g, '')
  if (ca.length >= 4 && cb.length >= 4) {
    if (ca === cb) return 1
    if (ca.includes(cb) || cb.includes(ca)) {
      const ratio = Math.min(ca.length, cb.length) / Math.max(ca.length, cb.length)
      return Math.max(dice, 0.72 + ratio * 0.23)
    }
  }
  return dice
}

/**
 * Select and rank matching track candidates:
 * - Evaluates artist + title similarity (handles Topic, VEVO, label channels, embedded "Artist - Title")
 * - Strongly prioritizes YouTube Topic / Auto-generated studio releases & Official Audio
 * - Strongly prioritizes Explicit / uncensored originals and heavily penalizes clean/censored/radio edit
 * - Strongly prioritizes duration within ±12 seconds of expected duration and rejects <=32s previews
 * - Hard-filters junk versions (cover, live, slowed, reverb, nightcore, sped up,
 *   remix, tiktok, 8d, karaoke, instrumental, acoustic) unless present in expected title
 */
export function matchTracks<T extends MatchMetadata>(
  results: T[],
  expected: MatchMetadata,
  video = false,
  opts?: { preferUncensored?: boolean }
): T[] {
  const title = normalizeTrackTitle(expected.title ?? '')
  const artist = primaryArtist(expected.artist ?? '')
  const fullArtist = normalizeTrackTitle(expected.artist ?? '')
  if (!title || !artist) return []
  const expectedRawTitle = expected.title ?? ''
  const expectedRawArtist = expected.artist ?? ''
  const originalTags = detectJunkVersionTags(`${expectedRawTitle} ${expectedRawArtist}`)
  const wantsCensored = !opts?.preferUncensored && isCensoredVariant(`${expectedRawTitle} ${expectedRawArtist}`)

  const strict: { item: T; score: number }[] = []
  const loose: { item: T; score: number }[] = []
  const fallback: { item: T; score: number }[] = []

  for (const item of results) {
    const raw = item.title ?? ''
    const rawArtist = item.artist ?? ''
    const rawDesc = item.description ?? ''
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
    // Reject short previews (<=32s for full tracks) and wildly mismatched durations (>55s)
    if (knownDuration && (delta > 55 || (expectedDur > 45 && itemDur <= 32))) continue

    const cleanCandidateArtist = rawArtist.replace(/\s+-\s+Topic$/i, '').replace(/vevo$/i, '').replace(/\bofficial$/i, '')
    const candidateArtist = primaryArtist(cleanCandidateArtist)
    const candidateFull = normalizeTrackTitle(cleanCandidateArtist)
    const normRawTitle = normalizeTrackTitle(raw)
    let a = Math.max(tokenSimilarity(artist, candidateArtist), tokenSimilarity(fullArtist, candidateFull))
    let t = tokenSimilarity(title, normRawTitle)

    if (video) {
      // A video upload can put the performer in its title rather than its channel name (e.g. label channels).
      const parts = raw.split(/\s+[-–—|:]\s+/u)
      if (parts.length > 1) {
        const leftPart = parts[0]
        const rightPart = parts.slice(1).join(' - ')
        const embeddedA = Math.max(
          tokenSimilarity(artist, primaryArtist(leftPart)),
          tokenSimilarity(fullArtist, normalizeTrackTitle(leftPart))
        )
        if (embeddedA >= 0.55) {
          a = Math.max(a, embeddedA)
          t = Math.max(t, tokenSimilarity(title, normalizeTrackTitle(rightPart)))
        }
        // Also check reversed "Title - Artist"
        const revA = Math.max(
          tokenSimilarity(artist, primaryArtist(rightPart)),
          tokenSimilarity(fullArtist, normalizeTrackTitle(rightPart))
        )
        const revT = tokenSimilarity(title, normalizeTrackTitle(leftPart))
        if (revA >= 0.7 && revT >= 0.7) {
          a = Math.max(a, revA)
          t = Math.max(t, revT)
        }
      }
      // If artist tokens appear inside the raw title alongside title tokens (common for label uploads)
      if (a < 0.65 && normRawTitle.includes(artist) && normRawTitle.includes(title)) {
        a = Math.max(a, 0.85)
        t = Math.max(t, 0.85)
      }
    }

    const durationScore = knownDuration ? scoreDurationMatch(itemDur, expectedDur) : -0.15
    const isTopic = video && (TOPIC_CHANNEL_RE.test(rawArtist) || TOPIC_CHANNEL_RE.test(rawDesc))
    const topicBonus = isTopic ? 0.48 : 0
    const isExplicitOrOfficial = Boolean(item.explicit) || EXPLICIT_OR_OFFICIAL_RE.test(raw)
    const explicitBonus = isExplicitOrOfficial ? 0.25 : 0
    const isCensored = isCensoredVariant(`${raw} ${rawArtist}`)
    const censoredPenalty = isCensored && !wantsCensored ? -1.25 : 0
    const score = a * 1.1 + t * 1.25 + durationScore + topicBonus + explicitBonus + censoredPenalty

    if (a >= 0.85 && t >= 0.85 && (!knownDuration || delta <= 12)) {
      strict.push({ item, score: score + 0.4 })
    } else if (a >= 0.9 && t >= 0.9 && (!knownDuration || delta <= 25)) {
      strict.push({ item, score })
    } else if (a >= 0.6 && t >= 0.6 && (a >= 0.9 || t >= 0.9 || a + t >= 1.35)) {
      loose.push({ item, score })
    } else if (t >= 0.75 && (!knownDuration || delta <= 12) && (a >= 0.35 || isTopic)) {
      fallback.push({ item, score: score - 0.25 })
    }
  }
  const pool = strict.length ? strict : loose.length ? loose : fallback
  return pool.sort((a, b) => b.score - a.score).map(({ item }) => item)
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
 * Duration matching: strongly prioritize tracks within ±12 seconds of expected duration
 */
export function scoreDurationMatch(
  resolvedDurationSec: number | undefined,
  expectedDurationSec: number | undefined
): number {
  if (!resolvedDurationSec || !expectedDurationSec) return 0
  if (expectedDurationSec < 35) return 0

  if (resolvedDurationSec <= 32 && expectedDurationSec > 45) {
    return -1.5
  }

  const diff = Math.abs(resolvedDurationSec - expectedDurationSec)
  if (diff <= 5) return 0.7
  if (diff <= 12) return 0.5
  if (diff <= 20) return 0.2
  if (diff <= 35) return -0.05
  if (diff <= 55) return -0.35
  return -0.75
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
 * Deduplicates and ranks global search tracks (Deezer + iTunes + YouTube),
 * prioritizing original / Explicit studio releases and demoting clean/censored/junk versions
 * unless the user explicitly included those keywords in the search query.
 */
export function rankGlobalSearchTracks(tracks: Track[], query: string): Track[] {
  const cleanQuery = String(query || '').trim()
  const normQuery = normalizeTrackTitle(cleanQuery)
  const queryJunkTags = detectJunkVersionTags(cleanQuery)
  const userWantsCensored = isCensoredVariant(cleanQuery)

  const scoreCandidate = (t: Track, idx: number): number => {
    let score = 0
    const title = String(t.title || '')
    const artist = String(t.artist || '')
    const normTitle = normalizeTrackTitle(title)
    const normArtist = primaryArtist(artist)
    const combined = `${normArtist} ${normTitle}`.trim()

    // Query relevance
    if (normQuery) {
      if (normTitle === normQuery || combined === normQuery) score += 3.0
      else if (normTitle.startsWith(normQuery) || combined.startsWith(normQuery)) score += 1.8
      else {
        score += tokenSimilarity(normQuery, combined) * 1.6
        score += tokenSimilarity(normQuery, normTitle) * 1.1
      }
    }

    // Explicit / original studio priority
    if (t.explicit) score += 2.2
    if (EXPLICIT_OR_OFFICIAL_RE.test(title)) score += 0.6
    if (isCensoredVariant(title) && !userWantsCensored) score -= 3.2

    // Demote unwanted junk variants unless explicitly requested in query
    const candidateJunk = detectJunkVersionTags(`${title} ${artist}`)
    for (const tag of candidateJunk) {
      if (!queryJunkTags.has(tag)) {
        score -= 2.4
      }
    }

    // Prefer studio metadata with real duration & cover
    if (t.duration >= 45) score += 0.5
    else if (t.duration > 0 && t.duration <= 32) score -= 1.5
    if (t.cover) score += 0.25
    // Small tie-breaker preserving upstream popularity order
    score -= idx * 0.015
    return score
  }

  const scored = tracks
    .filter((t) => Boolean(t?.id && t.title))
    .map((track, idx) => ({ track, score: scoreCandidate(track, idx) }))

  // Deduplicate by normalized (primaryArtist::title), keeping the highest-scoring (Explicit/original) version
  const byKey = new Map<string, { track: Track; score: number }>()
  const seenIds = new Set<string>()
  for (const item of scored) {
    if (seenIds.has(item.track.id)) continue
    seenIds.add(item.track.id)
    const keyArtist = primaryArtist(item.track.artist)
    const keyTitle = normalizeTrackTitle(item.track.title)
    const key = keyTitle ? `${keyArtist}::${keyTitle}` : item.track.id.toLowerCase()
    const existing = byKey.get(key)
    if (!existing || item.score > existing.score) {
      byKey.set(key, item)
    }
  }

  return [...byKey.values()].sort((a, b) => b.score - a.score).map((x) => x.track)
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
