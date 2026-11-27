import type { ArtistPageData, ArtistSummary, PlaylistInfo, Track } from '../shared/types'

/* eslint-disable @typescript-eslint/no-explicit-any */
async function dz(path: string): Promise<any> {
  try {
    const r = await fetch('https://api.deezer.com' + path, { signal: AbortSignal.timeout(10000) })
    return await r.json()
  } catch {
    return {}
  }
}

export function mapTrack(t: any): Track {
  return {
    id: `dz:${t.id}`,
    title: t.title_short || t.title,
    artist: t.artist?.name ?? '',
    artistId: t.artist?.id,
    album: t.album?.title ?? '',
    albumId: t.album?.id,
    duration: t.duration ?? 0,
    cover: t.album?.cover_big || t.album?.cover_medium || t.artist?.picture_big || '',
    genre: '',
    source: 'deezer',
    ref: String(t.id),
    explicit: Boolean(t.explicit_lyrics || t.explicit_content_lyrics === 1)
  }
}

export function mapArtist(a: any): ArtistSummary {
  return {
    id: Number(a?.id) || 0,
    name: String(a?.name || '').trim(),
    picture: String(a?.picture_xl || a?.picture_big || a?.picture_medium || a?.picture || ''),
    fans: Number(a?.nb_fan) || 0
  }
}

const valid = (t: any): boolean => t && t.id && t.readable !== false
const validLoose = (t: any): boolean => Boolean(t && t.id && (t.title_short || t.title))

function mapDeezerTrackList(raw: any[]): Track[] {
  const list = Array.isArray(raw) ? raw : []
  const strict = list.filter(valid).map(mapTrack)
  if (strict.length > 0) return strict
  return list.filter(validLoose).map(mapTrack)
}

export function normalizeArtistCompareName(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, ' ')
    .replace(/\[(?:feat\.?|ft\.?|featuring)[^\]]*\]/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function doesTrackMatchArtist(
  track: { artist?: string; artistId?: number; title?: string },
  targetId: number | null,
  targetName: string,
  allowTitleMatch = false
): boolean {
  if (targetId && targetId > 0 && track.artistId && Number(track.artistId) === targetId) {
    return true
  }
  const want = normalizeArtistCompareName(targetName)
  if (!want) return false

  const rawArtist = String(track.artist || '').trim()
  if (rawArtist) {
    const whole = normalizeArtistCompareName(rawArtist)
    if (whole === want) return true
    if (want.length >= 3 && (whole.includes(want) || (whole.length >= 3 && want.includes(whole)))) {
      return true
    }
    const parts = rawArtist
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|\bx\b|;)\s*/i)
      .map(normalizeArtistCompareName)
      .filter(Boolean)
    for (const part of parts) {
      if (part === want) return true
      if (want.length >= 3 && part.length >= 3 && (part.includes(want) || want.includes(part))) {
        return true
      }
    }
  }

  if (allowTitleMatch && track.title) {
    const normTitle = normalizeArtistCompareName(track.title)
    if (want.length >= 3 && normTitle.includes(want)) return true
  }

  return false
}

export async function searchTracksPage(
  q: string,
  limit = 30,
  offset = 0
): Promise<{ tracks: Track[]; hasMore: boolean; nextOffset: number; total: number }> {
  const clean = q.trim()
  if (!clean) return { tracks: [], hasMore: false, nextOffset: 0, total: 0 }
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit) || 30))
  const safeOffset = Math.max(0, Math.round(offset) || 0)
  const r = await dz(`/search/track?q=${encodeURIComponent(clean)}&limit=${safeLimit}&index=${safeOffset}`)
  const rawList = Array.isArray(r.data) ? r.data : []
  const tracks = mapDeezerTrackList(rawList)
  const total = Number(r.total) || 0
  const nextOffset = safeOffset + rawList.length
  const hasMore = rawList.length > 0 && (Boolean(r.next) || (total > 0 && nextOffset < total))
  return { tracks, hasMore, nextOffset, total }
}

export async function search(q: string): Promise<Track[]> {
  const page = await searchTracksPage(q, 30, 0)
  return page.tracks
}

export async function searchArtists(q: string, limit = 8): Promise<ArtistSummary[]> {
  const clean = q.trim()
  if (!clean) return []
  const r = await dz(`/search/artist?q=${encodeURIComponent(clean)}&limit=${Math.max(1, Math.min(20, limit))}`)
  const list = (r.data ?? []).filter((a: any) => a && a.id && a.name).map(mapArtist)
  const seen = new Set<number>()
  return list.filter((a: ArtistSummary) => {
    if (!a.id || seen.has(a.id)) return false
    seen.add(a.id)
    return true
  })
}

export async function artistDetails(id: number): Promise<ArtistSummary | null> {
  if (!id || !Number.isFinite(id)) return null
  const r = await dz(`/artist/${Math.round(id)}`)
  if (!r?.id || !r?.name) return null
  return mapArtist(r)
}

export async function chart(): Promise<Track[]> {
  const r = await dz('/chart/0/tracks?limit=50')
  return (r.data ?? []).filter(valid).map(mapTrack)
}

export async function chartPlaylists(): Promise<PlaylistInfo[]> {
  const r = await dz('/chart/0/playlists?limit=12')
  return (r.data ?? []).map((p: any) => ({
    id: p.id,
    title: p.title,
    cover: p.picture_big || p.picture_medium || '',
    count: p.nb_tracks ?? 0
  }))
}

export async function playlistTracks(id: number): Promise<Track[]> {
  const cleanId = Math.round(Number(id) || 0)
  if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return []
  const out: Track[] = []
  let url: string | null = `https://api.deezer.com/playlist/${cleanId}/tracks?limit=100`
  let pages = 0
  while (url && pages < 25) {
    pages++
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'api.deezer.com') break
      const r = await fetch(parsed.toString(), { signal: AbortSignal.timeout(10000) })
      const json = (await r.json()) as any
      const items = (json.data ?? []).filter(valid).map(mapTrack)
      out.push(...items)
      url = typeof json.next === 'string' && json.next ? json.next : null
    } catch {
      break
    }
  }
  return out
}

export async function playlistInfo(id: number): Promise<{ title: string; tracks: Track[] }> {
  const cleanId = Math.round(Number(id) || 0)
  if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return { title: 'Плейлист Deezer', tracks: [] }
  const meta = await dz(`/playlist/${cleanId}`)
  const tracks = await playlistTracks(cleanId)
  return { title: String(meta?.title || 'Плейлист Deezer'), tracks }
}

export async function artistTop(id: number, limit = 25): Promise<Track[]> {
  const r = await dz(`/artist/${id}/top?limit=${Math.max(1, Math.min(100, limit))}`)
  return mapDeezerTrackList(r.data ?? [])
}

export async function artistAlbums(id: number, limit = 15): Promise<any[]> {
  const r = await dz(`/artist/${id}/albums?limit=${Math.max(1, Math.min(30, limit))}`)
  return Array.isArray(r.data) ? r.data.filter((a: any) => a && a.id) : []
}

export async function albumTracks(
  albumId: number,
  albumMeta?: { id?: number; title?: string; cover?: string; artistId?: number; artistName?: string }
): Promise<Track[]> {
  const r = await dz(`/album/${albumId}/tracks?limit=50`)
  const rawList = Array.isArray(r.data) ? r.data : []
  const enriched = rawList.map((t: any) => ({
    ...t,
    album: t?.album?.title
      ? t.album
      : {
          id: albumMeta?.id ?? albumId,
          title: albumMeta?.title ?? '',
          cover_big: albumMeta?.cover ?? '',
          cover_medium: albumMeta?.cover ?? ''
        },
    artist: t?.artist?.name
      ? t.artist
      : {
          id: albumMeta?.artistId,
          name: albumMeta?.artistName ?? ''
        }
  }))
  return mapDeezerTrackList(enriched)
}

export async function artistTracksFromAlbums(
  artistId: number,
  artistName: string,
  albumLimit = 15,
  maxTracks = 50
): Promise<Track[]> {
  const albums = await artistAlbums(artistId, albumLimit)
  if (!albums.length) return []
  const out: Track[] = []
  const batchSize = 5
  for (let i = 0; i < albums.length && out.length < maxTracks; i += batchSize) {
    const chunk = albums.slice(i, i + batchSize)
    const lists = await Promise.all(
      chunk.map((alb: any) =>
        albumTracks(Number(alb.id), {
          id: Number(alb.id),
          title: String(alb.title || ''),
          cover: String(alb.cover_xl || alb.cover_big || alb.cover_medium || alb.cover || ''),
          artistId,
          artistName
        }).catch(() => [])
      )
    )
    for (const list of lists) {
      for (const tr of list) {
        if (doesTrackMatchArtist(tr, artistId, artistName)) {
          out.push(tr)
          if (out.length >= maxTracks) break
        }
      }
      if (out.length >= maxTracks) break
    }
  }
  return out
}

export async function searchArtistTracks(
  artistName: string,
  targetId: number | null,
  limit = 50
): Promise<Track[]> {
  const clean = artistName.trim()
  if (!clean) return []
  const safeLimit = Math.max(1, Math.min(50, limit))
  const escaped = clean.replace(/"/g, '')
  const strictRes = await dz(`/search/track?q=${encodeURIComponent(`artist:"${escaped}"`)}&limit=${safeLimit}`)
  const strictCandidates = mapDeezerTrackList(strictRes.data ?? [])
  const strictMatched = strictCandidates.filter((t) => doesTrackMatchArtist(t, targetId, clean))
  if (strictMatched.length > 0) return strictMatched

  const broadRes = await dz(`/search/track?q=${encodeURIComponent(clean)}&limit=${safeLimit}`)
  const broadCandidates = mapDeezerTrackList(broadRes.data ?? [])
  return broadCandidates.filter((t) => doesTrackMatchArtist(t, targetId, clean))
}

export async function artistRadio(id: number): Promise<Track[]> {
  const r = await dz(`/artist/${id}/radio?limit=25`)
  return (r.data ?? []).filter(valid).map(mapTrack)
}

export async function related(id: number): Promise<{ id: number; name: string; picture?: string; fans?: number }[]> {
  const r = await dz(`/artist/${id}/related?limit=20`)
  return (r.data ?? [])
    .filter((a: any) => a && a.id && a.name)
    .map((a: any) => ({
      id: Number(a.id),
      name: String(a.name),
      picture: String(a.picture_big || a.picture_medium || a.picture || ''),
      fans: Number(a.nb_fan) || 0
    }))
}

function normalizeArtistTrackTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\((?:clean|edited|censored|radio edit|explicit|album version|single version)[^)]*\)/gi, ' ')
    .replace(/\[(?:clean|edited|censored|radio edit|explicit)[^\]]*\]/gi, ' ')
    .replace(/\b(?:clean version|radio edit|censored|edited version)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isCleanCensoredVariant(title: string): boolean {
  return /\b(?:clean|edited|censored|radio edit)\b/i.test(title)
}

/** Deduplicates artist top tracks, strictly preferring uncensored Explicit originals over Clean / Radio Edit duplicates. */
export function filterArtistTopTracks(tracks: Track[]): Track[] {
  const byKey = new Map<string, Track>()
  const order: string[] = []

  const scoreTrack = (t: Track): number => {
    let s = 0
    if (t.explicit) s += 10
    if (!isCleanCensoredVariant(t.title)) s += 6
    if (t.cover) s += 2
    if (t.duration >= 60) s += 1
    return s
  }

  for (const t of tracks) {
    if (!t?.id || !t.title) continue
    const key = normalizeArtistTrackTitle(t.title) || t.id.toLowerCase()
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, t)
      order.push(key)
    } else if (scoreTrack(t) > scoreTrack(existing)) {
      byKey.set(key, t)
    }
  }

  const out = order.map((k) => byKey.get(k)!).filter(Boolean)
  return out.length > 0 ? out : tracks.filter((t) => Boolean(t?.id && t.title))
}

export async function fetchArtistPage(
  ref: { artistId?: number; artistName?: string },
  fallbackProviderSearch?: (artistName: string) => Promise<Track[]>
): Promise<ArtistPageData | null> {
  let targetId: number | null =
    ref.artistId && Number.isFinite(ref.artistId) && ref.artistId > 0 ? Math.round(ref.artistId) : null

  if (!targetId && ref.artistName) {
    const matches = await searchArtists(ref.artistName, 5)
    const cleanWant = normalizeArtistCompareName(ref.artistName)
    const exact =
      matches.find((a) => normalizeArtistCompareName(a.name) === cleanWant) ??
      matches.find((a) => {
        const n = normalizeArtistCompareName(a.name)
        return n && cleanWant && (n.includes(cleanWant) || cleanWant.includes(n))
      }) ??
      matches[0]
    targetId = exact?.id ?? (await artistIdByName(ref.artistName))
  }

  // Even if artist wasn't found in Deezer at all, try player's fallback search providers by name
  if (!targetId) {
    const fallbackName = (ref.artistName || '').trim()
    if (!fallbackName || !fallbackProviderSearch) return null
    const fbRaw = await fallbackProviderSearch(fallbackName).catch(() => [])
    if (!fbRaw.length) return null
    const fbTracks = filterArtistTopTracks(fbRaw)
    const finalTracks = fbTracks.length > 0 ? fbTracks : fbRaw
    return {
      artist: {
        id: 0,
        name: fallbackName,
        picture: finalTracks.find((t) => t.cover)?.cover || '',
        fans: 0
      },
      topTracks: finalTracks,
      relatedArtists: []
    }
  }

  const [details, rawTop, rawRelated] = await Promise.all([
    artistDetails(targetId),
    artistTop(targetId, 50),
    related(targetId)
  ])

  const artistName = details?.name?.trim() || ref.artistName?.trim() || rawTop[0]?.artist || 'Исполнитель'

  // Cascading fallback when Deezer /artist/{id}/top returns empty []:
  // 1) /artist/{id}/top?limit=50
  // 2) /artist/{id}/albums?limit=15 -> /album/{albumId}/tracks
  // 3) /search/track?q=artist:"{artistName}"&limit=50 (filtered by artist.id or normalized artist name)
  // 4) Player's primary fallback search providers (Yandex / Spotify / SoundCloud / YouTube)
  let rawTracks: Track[] = rawTop

  if (rawTracks.length === 0) {
    const fromAlbums = await artistTracksFromAlbums(targetId, artistName, 15, 50).catch(() => [])
    if (fromAlbums.length > 0) {
      rawTracks = fromAlbums
    }
  }

  if (rawTracks.length === 0 && artistName && artistName !== 'Исполнитель') {
    const fromDzSearch = await searchArtistTracks(artistName, targetId, 50).catch(() => [])
    if (fromDzSearch.length > 0) {
      rawTracks = fromDzSearch
    }
  }

  if (rawTracks.length === 0 && fallbackProviderSearch && artistName && artistName !== 'Исполнитель') {
    const fromPlayerSearch = await fallbackProviderSearch(artistName).catch(() => [])
    if (fromPlayerSearch.length > 0) {
      rawTracks = fromPlayerSearch
    }
  }

  const filteredTop = filterArtistTopTracks(rawTracks)
  const topTracks = filteredTop.length > 0 ? filteredTop : rawTracks

  const artist: ArtistSummary = details
    ? {
        ...details,
        picture: details.picture || topTracks.find((t) => t.cover)?.cover || ''
      }
    : {
        id: targetId,
        name: artistName,
        picture: topTracks.find((t) => t.cover)?.cover || '',
        fans: 0
      }

  const relatedArtists: ArtistSummary[] = rawRelated.slice(0, 12).map((a) => ({
    id: a.id,
    name: a.name,
    picture: a.picture || '',
    fans: a.fans || 0
  }))

  return { artist, topTracks, relatedArtists }
}

let genreCache: { id: number; name: string }[] | null = null
export async function genres(): Promise<{ id: number; name: string }[]> {
  if (!genreCache) {
    const r = await dz('/genre')
    genreCache = (r.data ?? []).filter((g: any) => g.id !== 0).map((g: any) => ({ id: g.id, name: g.name }))
  }
  return genreCache ?? []
}

export async function genreArtists(id: number): Promise<{ id: number; name: string }[]> {
  const r = await dz(`/genre/${id}/artists`)
  return (r.data ?? []).map((a: any) => ({ id: a.id, name: a.name }))
}

const artistIds = new Map<string, number | null>()
export async function artistIdByName(name: string): Promise<number | null> {
  const clean = name.trim()
  if (!clean) return null
  if (artistIds.has(clean)) return artistIds.get(clean) ?? null
  const r = await dz(`/search/artist?q=${encodeURIComponent(clean)}&limit=1`)
  let id: number | null = r.data?.[0]?.id ?? null
  if (!id && /[,&]|\s(?:feat|ft)\.?\s/i.test(clean)) {
    const primary = clean.split(/[,&]|\s(?:feat|ft)\.?\s/i)[0].trim()
    if (primary && primary !== clean) {
      const r2 = await dz(`/search/artist?q=${encodeURIComponent(primary)}&limit=1`)
      id = r2.data?.[0]?.id ?? null
    }
  }
  artistIds.set(clean, id)
  return id
}

export async function albumGenre(albumId: number): Promise<string> {
  const r = await dz(`/album/${albumId}`)
  return r.genres?.data?.[0]?.name ?? ''
}
