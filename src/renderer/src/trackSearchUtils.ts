import type { Track } from '../../shared/types'

/**
 * Normalizes strings for case-insensitive, punctuation-tolerant search & dedupe
 * (handles Cyrillic ё->е, feat/clean tags, extra whitespace).
 */
export function normalizeTrackSearchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Matches a track against queries like "Artist", "Title", "Artist Title", or "Title Artist"
 * by checking that every normalized query token appears in the combined artist + title + album text.
 */
export function matchesTrackSearchQuery(
  track: Pick<Track, 'artist' | 'title' | 'album'>,
  query: string
): boolean {
  const normQuery = normalizeTrackSearchText(query)
  if (!normQuery) return true
  const tokens = normQuery.split(' ').filter(Boolean)
  if (!tokens.length) return true
  const haystack = normalizeTrackSearchText(`${track.artist || ''} ${track.title || ''} ${track.album || ''}`)
  return tokens.every((tok) => haystack.includes(tok))
}

/**
 * Scores a local match so exact artist/title prefix matches rank ahead of loose token matches.
 */
export function scoreLocalTrackMatch(
  track: Pick<Track, 'artist' | 'title' | 'liked'>,
  query: string
): number {
  const normQ = normalizeTrackSearchText(query)
  if (!normQ) return track.liked ? 10 : 0
  const normTitle = normalizeTrackSearchText(track.title)
  const normArtist = normalizeTrackSearchText(track.artist)
  const combined = `${normArtist} ${normTitle}`.trim()
  let score = track.liked ? 5 : 0
  if (normTitle === normQ || normArtist === normQ || combined === normQ) score += 100
  else if (normTitle.startsWith(normQ) || normArtist.startsWith(normQ)) score += 60
  else if (normTitle.includes(normQ) || normArtist.includes(normQ)) score += 35
  else if (combined.includes(normQ)) score += 25
  return score
}

/**
 * Normalized artist + title deduplication key so identical songs from likes, local library,
 * Deezer, and YouTube do not appear as duplicates.
 */
export function getTrackDedupeKey(track: Pick<Track, 'id' | 'artist' | 'title'>): string {
  const primaryArtist = String(track.artist || '')
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|\bx\b|;)\s*/i)[0]
  const cleanArtist = normalizeTrackSearchText(primaryArtist || track.artist || '')
  const cleanTitle = normalizeTrackSearchText(
    String(track.title || '')
      .replace(/\((?:feat\.?|ft\.?|featuring|clean|edited|censored|radio edit|explicit|official|audio|video|remaster(?:ed)?|album version|single version)[^)]*\)/gi, ' ')
      .replace(/\[(?:feat\.?|ft\.?|featuring|clean|edited|censored|radio edit|explicit|official|audio|video|remaster(?:ed)?)[^\]]*\]/gi, ' ')
  )
  if (!cleanTitle) return String(track.id || '').toLowerCase()
  return `${cleanArtist}::${cleanTitle}`
}

/**
 * Merges and deduplicates track lists by both track.id and normalized (artist + title),
 * preserving first-seen priority (e.g. local/liked tracks take priority over remote duplicates).
 */
export function dedupeTrackResults(tracks: Track[]): Track[] {
  const seenIds = new Set<string>()
  const seenKeys = new Set<string>()
  const out: Track[] = []
  for (const t of tracks) {
    if (!t?.id || !t.title) continue
    if (seenIds.has(t.id)) continue
    const key = getTrackDedupeKey(t)
    if (seenKeys.has(key)) continue
    seenIds.add(t.id)
    seenKeys.add(key)
    out.push(t)
  }
  return out
}
