/**
 * Shared Track Normalization, Search Query Cleaning & Candidate Scoring Engine
 *
 * Used across fastInnerTube (Pass A YT Music + Pass B YouTube WEB), SoundCloud,
 * Yandex search fallback, and yt-dlp fallback.
 */

export interface CandidateTrackMeta {
  title: string
  artist: string
  durationSec?: number
  explicit?: boolean
  description?: string
  index?: number
}

export interface ExpectedTrackMeta {
  title: string
  artist: string
  durationSec?: number
}

export interface MatchScoreOptions {
  /** Allow matching "Artist - Title" or "Title - Artist" embedded in candidate title (YouTube/SoundCloud). */
  embeddedArtistInTitle?: boolean
  preferUncensored?: boolean
  minScore?: number
}

export interface ScoredCandidate<T extends CandidateTrackMeta> {
  item: T
  score: number
  titleSim: number
  artistSim: number
  durationDeltaSec: number | null
}

const FEAT_CREDITS_RE = /(?:^|\s|[([{])(?:feat(?:uring)?|ft|prod(?:uced by)?)(?:\.\s*|\s+).*$/iu
const STRIP_BRACKET_META_RE =
  /^(?:(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?(?:\s+video)?|visuali[sz]er|clip|hd|4k|hq|mv)|(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|remaster\b.*|deluxe(?:\s+(?:edition|version))?|super\s+deluxe.*|expanded(?:\s+(?:edition|version))?|special(?:\s+(?:edition|version))?|collector'?s?(?:\s+edition)?|anniversary(?:\s+(?:edition|version))?|bonus\s+track(?:\s+(?:edition|version))?|clean(?:\s+(?:version|edit))?|explicit|uncensored|radio\s+edit|edited(?:\s+version)?|album\s+version|single\s+version|audio\s+only|feat(?:uring)?\b.*|ft\.?\b.*|prod(?:uced\s+by)?\.?\b.*)$/iu
const TRAILING_EDITION_RE =
  /\s+[-–—|]\s+(?:(?:\d{4}\s+)?remaster(?:ed)?\b.*|deluxe\b.*|expanded\b.*|special\s+edition\b.*|bonus\s+track\b.*|radio\s+edit\b.*|official\s+(?:music\s+)?(?:audio|video)\b.*)$/iu
const CENSORED_RE =
  /\b(?:clean(?:\s+(?:version|edit|radio\s+edit))?|censored|radio\s+edit|edited(?:\s+version)?|цензур\p{L}*)\b/iu
const TOPIC_CHANNEL_RE = /(?:\s+-\s+topic$|\bauto-generated\s+by\s+youtube\b)/i
const OFFICIAL_AUDIO_RE = /\b(?:official\s+audio|audio\s+only|explicit|uncensored|album\s+version|original\s+mix)\b/iu

export const VARIANT_TAG_RULES: ReadonlyArray<{ key: string; re: RegExp }> = [
  { key: 'cover', re: /\b(?:cover(?:\s+version)?|кавер)\b/iu },
  { key: 'karaoke', re: /\b(?:karaoke|караоке|минус(?:овка)?)\b/iu },
  { key: 'live', re: /\b(?:live(?:\s+(?:version|at|in|from|session|performance))?|концерт|ao\s+vivo)\b/iu },
  { key: 'slowed', re: /\b(?:slowed|slow\s*down|замедл\p{L}*)\b/iu },
  { key: 'nightcore', re: /\b(?:nightcore|найткор)\b/iu },
  { key: 'reverb', re: /\b(?:reverb|реверб)\b/iu },
  { key: 'sped_up', re: /\b(?:sped[\s-]*up|speed[\s-]*up|ускор\p{L}*)\b/iu },
  { key: 'remix', re: /\b(?:remix|rmx|ремикс|bootleg|mashup)\b/iu },
  { key: '8d', re: /\b(?:8d(?:\s+audio)?|16d(?:\s+audio)?)\b/iu },
  { key: 'instrumental', re: /\b(?:instrumental|инструментал\p{L}*)\b/iu },
  { key: 'acoustic', re: /\b(?:acoustic|unplugged|акусти\p{L}*)\b/iu }
]

/**
 * Detects variant tags (cover/karaoke/live/slowed/nightcore/remix/etc.) in a title/artist string.
 */
export function detectVariantTags(raw: string): Set<string> {
  const clean = String(raw || '')
    .replace(/ё/gi, 'е')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
  const out = new Set<string>()
  for (const r of VARIANT_TAG_RULES) {
    if (r.re.test(clean)) out.add(r.key)
  }
  return out
}

/**
 * Strips censored tags ("Clean", "Radio Edit", etc.) when searching for uncensored originals.
 */
export function stripCensoredTags(raw: string): string {
  return String(raw || '')
    .replace(/\((?:clean|censored|radio\s+edit|edited(?:\s+version)?)[^)]*\)/gi, ' ')
    .replace(/\[(?:clean|censored|radio\s+edit|edited(?:\s+version)?)[^\]]*\]/gi, ' ')
    .replace(/\b(?:clean\s+version|radio\s+edit|censored|edited\s+version)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalizes track text for comparison:
 * - `ё -> е` + diacritics stripped (NFKD)
 * - removes `(feat. ...)`, `(ft. ...)`, `(Deluxe)`, `(Remastered)`, `(Official Audio/Video)`, `[...]`
 * - keeps intentional variant keywords like `slowed` / `remix` if present inside parentheses
 */
export function normalizeTrackText(raw: string): string {
  return String(raw || '')
    .replace(/ё/gi, 'е')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\[([^\[\]]*)\]/gu, (_all, inner) => {
      const part = String(inner ?? '').trim()
      // Keep variant tags like [Slowed] or [Remix], strip everything else in [...]
      return detectVariantTags(part).size > 0 && !STRIP_BRACKET_META_RE.test(part) ? ` ${part} ` : ' '
    })
    .replace(/\(([^()]*)\)|\{([^{}]*)\}/gu, (_all, a, b) => {
      const part = String(a ?? b ?? '').trim()
      return STRIP_BRACKET_META_RE.test(part) || FEAT_CREDITS_RE.test(part) ? ' ' : ` ${part} `
    })
    .replace(TRAILING_EDITION_RE, ' ')
    .replace(/\b(?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video|visualizer)|audio\s+only|lyrics?)\b/giu, ' ')
    .replace(FEAT_CREDITS_RE, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Extracts the primary artist name from multi-artist strings (`A, B, C`, `A & B`, `A feat. B`, etc.).
 */
export function extractPrimaryArtistRaw(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\s+-\s+Topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\s+official$/i, '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
  if (!cleaned) return ''
  const first = cleaned.split(/\s*(?:,|;|×|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*|\s+(?:&|x|\+)\s+/i)[0]?.trim()
  return first || cleaned
}

export function normalizePrimaryArtist(raw: string): string {
  return normalizeTrackText(extractPrimaryArtistRaw(raw))
}

/**
 * Builds a clean human-readable search query suitable for YT Music, YouTube WEB, SoundCloud, and yt-dlp:
 * - picks primary artist from `A, B, C`
 * - removes `(feat. ...)`, `(ft. ...)`, `(Deluxe)`, `(Remastered)`, `(Official Audio/Video)`, `[...]`
 * - preserves intentional variant words (`slowed`, `remix`, `live`, `nightcore`, etc.)
 */
export function buildCleanSearchQuery(
  artist: string,
  title: string,
  opts?: { stripCensored?: boolean }
): { cleanArtist: string; cleanTitle: string; query: string } {
  const cleanArtist = extractPrimaryArtistRaw(artist)
    .replace(/ё/gi, (m) => (m === 'Ё' ? 'Е' : 'е'))
    .replace(/\s+/g, ' ')
    .trim()

  let workTitle = String(title || '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/ё/gi, (m) => (m === 'Ё' ? 'Е' : 'е'))
    .trim()

  if (opts?.stripCensored) {
    workTitle = stripCensoredTags(workTitle) || workTitle
  }

  // Strip [...] brackets unless they contain an intentional variant keyword (e.g. [Slowed], [Remix])
  workTitle = workTitle.replace(/\[([^\[\]]*)\]/gu, (_all, inner) => {
    const part = String(inner ?? '').trim()
    return detectVariantTags(part).size > 0 && !STRIP_BRACKET_META_RE.test(part) ? ` ${part} ` : ' '
  })

  // Strip noise parentheses: (feat. ...), (ft. ...), (Deluxe), (Remastered), (Official Audio/Video)
  workTitle = workTitle.replace(/\(([^()]*)\)/gu, (all, inner) => {
    const part = String(inner ?? '').trim()
    if (!part) return ' '
    if (STRIP_BRACKET_META_RE.test(part) || FEAT_CREDITS_RE.test(part)) return ' '
    return all
  })

  workTitle = workTitle
    .replace(TRAILING_EDITION_RE, ' ')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/iu, '')
    .replace(/\s+/g, ' ')
    .trim()

  const finalTitle = workTitle || String(title || '').replace(/[\r\n\0]+/g, ' ').trim()
  const query = `${cleanArtist} ${finalTitle}`.replace(/\s+/g, ' ').trim()
  return { cleanArtist, cleanTitle: finalTitle, query }
}

/**
 * Token Dice + spaceless substring similarity in [0..1].
 */
export function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const left = new Set(a.split(' ').filter(Boolean))
  const right = new Set(b.split(' ').filter(Boolean))
  if (!left.size || !right.size) return 0
  let overlap = 0
  for (const t of left) {
    if (right.has(t)) overlap++
  }
  const dice = (2 * overlap) / (left.size + right.size)
  const ca = a.replace(/\s+/g, '')
  const cb = b.replace(/\s+/g, '')
  if (ca.length >= 4 && cb.length >= 4) {
    if (ca === cb) return 1
    if (ca.includes(cb) || cb.includes(ca)) {
      const ratio = Math.min(ca.length, cb.length) / Math.max(ca.length, cb.length)
      return Math.max(dice, 0.74 + ratio * 0.22)
    }
  }
  return dice
}

/**
 * Scores a single candidate against expected metadata:
 * - Artist + Title similarity (supports embedded "Artist - Title" / "Title - Artist" & empty artist)
 * - Duration scoring:
 *   - If original duration > 60s: big bonus for `|cand - orig| <= 15s`,
 *     hard reject/penalty for previews `< 45s` and long mixes `> orig * 2.2`
 * - Variant tag handling:
 *   - Filters `cover / karaoke / live / slowed / nightcore / ...` ONLY if absent from original
 *   - If original explicitly contains `slowed` / `remix` / `live` / etc., rewards matching candidates!
 */
export function scoreTrackCandidate<T extends CandidateTrackMeta>(
  candidate: T,
  expected: ExpectedTrackMeta,
  opts?: MatchScoreOptions
): ScoredCandidate<T> | null {
  const expectedRawTitle = String(expected.title || '').trim()
  const expectedRawArtist = String(expected.artist || '').trim()
  const expectedTitleNorm = normalizeTrackText(expectedRawTitle)
  const expectedArtistNorm = normalizePrimaryArtist(expectedRawArtist)
  const expectedFullArtistNorm = normalizeTrackText(expectedRawArtist)

  if (!expectedTitleNorm && !expectedArtistNorm) return null

  const candRawTitle = String(candidate.title || '').trim()
  const candRawArtist = String(candidate.artist || '').trim()
  const candDesc = String(candidate.description || '')
  if (!candRawTitle) return null

  // Variant tag filtering & matching
  const origTags = detectVariantTags(`${expectedRawTitle} ${expectedRawArtist}`)
  const candTags = detectVariantTags(`${candRawTitle} ${candRawArtist}`)
  let variantBonus = 0
  for (const tag of candTags) {
    if (!origTags.has(tag)) {
      // Unwanted cover / karaoke / live / slowed / nightcore / remix / etc.
      return null
    }
    variantBonus += 0.55
  }
  // If original specifically asked for slowed/remix/nightcore/live, slightly penalize candidates missing it
  if (origTags.size > 0) {
    for (const wanted of origTags) {
      if (!candTags.has(wanted)) variantBonus -= 0.45
    }
  }

  // Duration checks
  const origDur = Math.max(0, Number(expected.durationSec) || 0)
  const candDur = Math.max(0, Number(candidate.durationSec) || 0)
  const knownDur = origDur > 0 && candDur > 0
  const delta = knownDur ? Math.abs(candDur - origDur) : null

  let durScore = 0
  if (knownDur && delta !== null) {
    if (origDur > 60) {
      // Hard reject previews (< 45s) and long mixes/compilations (> orig * 2.2)
      if (candDur < 45) return null
      if (candDur > origDur * 2.2) return null
      if (delta <= 5) durScore = 0.85
      else if (delta <= 15) durScore = 0.65
      else if (delta <= 30) durScore = 0.15
      else if (delta <= 55) durScore = -0.35
      else durScore = -0.95
    } else if (origDur > 35) {
      if (candDur <= 30 && origDur > 45) return null
      if (candDur > origDur * 2.5) return null
      if (delta <= 8) durScore = 0.6
      else if (delta <= 15) durScore = 0.4
      else if (delta <= 35) durScore = 0
      else durScore = -0.5
    }
  }

  const candTitleNorm = normalizeTrackText(candRawTitle)
  const candArtistNorm = normalizePrimaryArtist(candRawArtist)
  const candFullArtistNorm = normalizeTrackText(candRawArtist)

  let titleSim = expectedTitleNorm ? tokenSimilarity(expectedTitleNorm, candTitleNorm) : 0
  let artistSim = expectedArtistNorm
    ? Math.max(
        tokenSimilarity(expectedArtistNorm, candArtistNorm),
        tokenSimilarity(expectedFullArtistNorm, candFullArtistNorm)
      )
    : 0

  // Handle "Artist - Title" or "Title - Artist" embedded in video/SoundCloud title
  if (opts?.embeddedArtistInTitle || (expectedArtistNorm && artistSim < 0.65)) {
    const parts = candRawTitle.split(/\s+[-–—|:]\s+/u)
    if (parts.length > 1) {
      const left = parts[0]
      const right = parts.slice(1).join(' - ')
      if (expectedArtistNorm) {
        const embA = Math.max(
          tokenSimilarity(expectedArtistNorm, normalizePrimaryArtist(left)),
          tokenSimilarity(expectedFullArtistNorm, normalizeTrackText(left))
        )
        const embT = tokenSimilarity(expectedTitleNorm, normalizeTrackText(right))
        if (embA >= 0.55) {
          artistSim = Math.max(artistSim, embA)
          titleSim = Math.max(titleSim, embT)
        }
        const revA = Math.max(
          tokenSimilarity(expectedArtistNorm, normalizePrimaryArtist(right)),
          tokenSimilarity(expectedFullArtistNorm, normalizeTrackText(right))
        )
        const revT = tokenSimilarity(expectedTitleNorm, normalizeTrackText(left))
        if (revA >= 0.65 && revT >= 0.65) {
          artistSim = Math.max(artistSim, revA)
          titleSim = Math.max(titleSim, revT)
        }
      } else {
        // No expected artist -> candidate title might be "Some Artist - Target Title"
        titleSim = Math.max(
          titleSim,
          tokenSimilarity(expectedTitleNorm, normalizeTrackText(right)),
          tokenSimilarity(expectedTitleNorm, normalizeTrackText(left))
        )
      }
    }

    if (
      expectedArtistNorm &&
      expectedTitleNorm &&
      artistSim < 0.65 &&
      candTitleNorm.includes(expectedArtistNorm) &&
      candTitleNorm.includes(expectedTitleNorm)
    ) {
      artistSim = Math.max(artistSim, 0.85)
      titleSim = Math.max(titleSim, 0.85)
    }
  }

  // Minimum relevance gate
  if (expectedArtistNorm) {
    if (titleSim < 0.42 && artistSim < 0.45) return null
    if (titleSim < 0.35) return null
  } else {
    // Title-only query (e.g. "Beijo Roubado" without artist)
    if (titleSim < 0.52) return null
  }

  const wantsCensored = !opts?.preferUncensored && CENSORED_RE.test(`${expectedRawTitle} ${expectedRawArtist}`)
  const isCensored = CENSORED_RE.test(`${candRawTitle} ${candRawArtist}`)
  const censoredPenalty = isCensored && !wantsCensored ? -1.15 : 0

  const isTopic = TOPIC_CHANNEL_RE.test(candRawArtist) || TOPIC_CHANNEL_RE.test(candDesc)
  const topicBonus = isTopic ? 0.35 : 0
  const officialBonus = candidate.explicit || OFFICIAL_AUDIO_RE.test(candRawTitle) ? 0.22 : 0
  const rankTieBreak = typeof candidate.index === 'number' ? -candidate.index * 0.02 : 0

  const baseScore = expectedArtistNorm
    ? titleSim * 1.4 + artistSim * 1.2
    : titleSim * 2.2

  const score = baseScore + durScore + variantBonus + topicBonus + officialBonus + censoredPenalty + rankTieBreak

  const minScore = opts?.minScore ?? (expectedArtistNorm ? 1.15 : 1.0)
  if (score < minScore) return null

  return {
    item: candidate,
    score,
    titleSim,
    artistSim,
    durationDeltaSec: delta
  }
}

/**
 * Evaluates candidates and returns the top-N (default 5) ranked by composite score.
 */
export function rankTrackCandidates<T extends CandidateTrackMeta>(
  candidates: T[],
  expected: ExpectedTrackMeta,
  opts?: MatchScoreOptions & { topN?: number }
): ScoredCandidate<T>[] {
  const scored: ScoredCandidate<T>[] = []
  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i]
    const withIdx = item.index === undefined ? { ...item, index: i } : item
    const res = scoreTrackCandidate(withIdx, expected, opts)
    if (res) {
      scored.push({ ...res, item })
    }
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, opts?.topN ?? 5)
}
