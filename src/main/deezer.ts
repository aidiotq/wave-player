import type { ArtistPageData, ArtistSummary, ArtistTracksPage, PlaylistInfo, Track } from '../shared/types'

/* eslint-disable @typescript-eslint/no-explicit-any */
async function dz(path: string, signal?: AbortSignal): Promise<any> {
  if (signal?.aborted) return {}
  try {
    const fetchSignal = signal ? AbortSignal.any([AbortSignal.timeout(10000), signal]) : AbortSignal.timeout(10000)
    const r = await fetch('https://api.deezer.com' + path, { signal: fetchSignal })
    return await r.json()
  } catch {
    return {}
  }
}

export function mapTrack(t: any): Track {
  const timeAddSec = Number(t?.time_add)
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
    explicit: Boolean(t.explicit_lyrics || t.explicit_content_lyrics === 1),
    addedAt: Number.isFinite(timeAddSec) && timeAddSec > 0 ? Math.round(timeAddSec * 1000) : undefined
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
  const wantCompact = want.replace(/\s+/g, '')

  const matchesName = (candidate: string): boolean => {
    if (!candidate) return false
    if (candidate === want) return true
    if (want.length >= 3 && (candidate.includes(want) || (candidate.length >= 3 && want.includes(candidate)))) {
      return true
    }
    const candCompact = candidate.replace(/\s+/g, '')
    if (wantCompact.length >= 4 && candCompact.length >= 4) {
      if (candCompact === wantCompact || candCompact.includes(wantCompact) || wantCompact.includes(candCompact)) {
        return true
      }
    }
    return false
  }

  const rawArtist = String(track.artist || '').trim()
  if (rawArtist) {
    const whole = normalizeArtistCompareName(rawArtist)
    if (matchesName(whole)) return true
    const parts = rawArtist
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|\bx\b|;)\s*/i)
      .map(normalizeArtistCompareName)
      .filter(Boolean)
    for (const part of parts) {
      if (matchesName(part)) return true
    }
  }

  if (allowTitleMatch && track.title) {
    const normTitle = normalizeArtistCompareName(track.title)
    if (matchesName(normTitle)) return true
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

/**
 * Global keyless iTunes Search API catalog lookup (US/global storefront, explicit=Yes)
 * to complement Deezer with worldwide studio releases and accurate explicit flags.
 */
export async function searchItunesGlobal(q: string, limit = 20, signal?: AbortSignal): Promise<Track[]> {
  const clean = q.trim()
  if (!clean || signal?.aborted) return []
  const safeLimit = Math.max(1, Math.min(35, Math.round(limit) || 20))
  try {
    const fetchSignal = signal ? AbortSignal.any([AbortSignal.timeout(7500), signal]) : AbortSignal.timeout(7500)
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=music&entity=song&limit=${safeLimit}&explicit=Yes`
    const r = await fetch(url, { signal: fetchSignal })
    if (!r.ok) return []
    const json = (await r.json()) as any
    const results: any[] = Array.isArray(json?.results) ? json.results : []
    return results
      .filter((item) => item && item.trackId && item.trackName && item.artistName)
      .map(
        (item): Track => ({
          id: `dz:itunes_${item.trackId}`,
          title: String(item.trackName || '').trim(),
          artist: String(item.artistName || '').trim(),
          album: String(item.collectionName || '').trim(),
          duration: Math.round((Number(item.trackTimeMillis) || 0) / 1000),
          cover: String(item.artworkUrl100 || item.artworkUrl60 || '')
            .replace(/100x100bb/i, '600x600bb')
            .replace(/60x60bb/i, '600x600bb')
            .replace(/^http:\/\//i, 'https://'),
          genre: String(item.primaryGenreName || ''),
          source: 'deezer',
          ref: `itunes:${item.trackId}`,
          explicit: String(item.trackExplicitness || '').toLowerCase() === 'explicit'
        })
      )
  } catch {
    return []
  }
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

export async function artistDetails(id: number, signal?: AbortSignal): Promise<ArtistSummary | null> {
  if (!id || !Number.isFinite(id)) return null
  const r = await dz(`/artist/${Math.round(id)}`, signal)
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

export async function recommendedPlaylist(id: number): Promise<{ title: string; description: string; cover: string; tracks: Track[] }> {
  const [info, tracks] = await Promise.all([dz(`/playlist/${id}`), playlistTracks(id, true)])
  if (typeof info.title !== 'string' || !info.title.trim()) throw new Error('Плейлист Deezer не найден')
  return {
    title: info.title,
    description: typeof info.description === 'string' ? info.description : '',
    cover: typeof info.picture_big === 'string' && info.picture_big.startsWith('https://') ? info.picture_big : '',
    tracks
  }
}

export async function playlistTracks(id: number, requireComplete = false): Promise<Track[]> {
  const cleanId = Math.round(Number(id) || 0)
  if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return []
  const out: Track[] = []
  let url: string | null = `https://api.deezer.com/playlist/${cleanId}/tracks?limit=100`
  let pages = 0
  while (url && pages < 25) {
    pages++
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'api.deezer.com') {
        if (requireComplete) throw new Error('Некорректный адрес страницы плейлиста')
        break
      }
      const r = await fetch(parsed.toString(), { signal: AbortSignal.timeout(10000) })
      if (!r.ok) throw new Error('Не удалось загрузить страницу плейлиста')
      const json = (await r.json()) as any
      if (!Array.isArray(json.data) || json.error) throw new Error('Плейлист недоступен')
      const items = (json.data ?? []).filter(valid).map(mapTrack)
      out.push(...items)
      url = typeof json.next === 'string' && json.next ? json.next : null
    } catch (e) {
      if (requireComplete) throw e
      break
    }
  }
  if (requireComplete && url) throw new Error('Плейлист слишком большой для полного сохранения')
  return out
}

export async function playlistInfo(id: number): Promise<{ title: string; tracks: Track[] }> {
  const cleanId = Math.round(Number(id) || 0)
  if (!Number.isSafeInteger(cleanId) || cleanId <= 0) return { title: 'Плейлист Deezer', tracks: [] }
  const meta = await dz(`/playlist/${cleanId}`)
  const tracks = await playlistTracks(cleanId)
  return { title: String(meta?.title || 'Плейлист Deezer'), tracks }
}

export async function artistTop(id: number, limit = 50, signal?: AbortSignal): Promise<Track[]> {
  const r = await dz(`/artist/${id}/top?limit=${Math.max(1, Math.min(100, limit))}`, signal)
  return mapDeezerTrackList(r.data ?? [])
}

export async function artistAlbumsPage(
  id: number,
  limit = 100,
  offset = 0,
  signal?: AbortSignal
): Promise<{ albums: any[]; hasMore: boolean; nextOffset: number }> {
  const safeLimit = Math.max(1, Math.min(100, limit))
  const safeOffset = Math.max(0, Math.round(offset) || 0)
  const r = await dz(`/artist/${id}/albums?limit=${safeLimit}&index=${safeOffset}`, signal)
  const rawList = Array.isArray(r.data) ? r.data : []
  const albums = rawList.filter((a: any) => a && a.id)
  const total = Number(r.total) || 0
  const nextOffset = safeOffset + rawList.length
  const hasMore = rawList.length > 0 && (Boolean(r.next) || (total > 0 && nextOffset < total))
  return { albums, hasMore, nextOffset }
}

export async function artistAlbums(id: number, limit = 15, signal?: AbortSignal): Promise<any[]> {
  const res = await artistAlbumsPage(id, Math.max(1, Math.min(100, limit)), 0, signal)
  return res.albums
}

export async function albumTracks(
  albumId: number,
  albumMeta?: { id?: number; title?: string; cover?: string; artistId?: number; artistName?: string },
  signal?: AbortSignal
): Promise<Track[]> {
  const r = await dz(`/album/${albumId}/tracks?limit=100`, signal)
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

export async function searchArtistTracksPage(
  artistName: string,
  targetId: number | null,
  limit = 50,
  offset = 0,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; hasMore: boolean; nextOffset: number }> {
  const clean = artistName.trim()
  if (!clean || signal?.aborted) return { tracks: [], hasMore: false, nextOffset: offset }
  const safeLimit = Math.max(1, Math.min(50, limit))
  const safeOffset = Math.max(0, Math.round(offset) || 0)
  const escaped = clean.replace(/"/g, '')

  // 1. Try Deezer field-scoped artist search first
  const strictRes = await dz(
    `/search/track?q=${encodeURIComponent(`artist:"${escaped}"`)}&limit=${safeLimit}&index=${safeOffset}`,
    signal
  )
  const strictRaw = Array.isArray(strictRes.data) ? strictRes.data : []
  const strictCandidates = mapDeezerTrackList(strictRaw)
  const strictMatched = strictCandidates.filter((t) => doesTrackMatchArtist(t, targetId, clean))
  if (strictMatched.length > 0) {
    const nextOffset = safeOffset + strictRaw.length
    const total = Number(strictRes.total) || 0
    const hasMore = Boolean(strictRes.next) || (total > 0 && nextOffset < Math.min(total, 500))
    return { tracks: strictMatched, hasMore, nextOffset }
  }

  // 2. Fallback to broad catalog query (essential for names with punctuation/dots like "GONE.Fludd", "M.I.A.", or Russian artists where strict artist:"..." returns 0)
  const broadRes = await dz(`/search/track?q=${encodeURIComponent(clean)}&limit=${safeLimit}&index=${safeOffset}`, signal)
  const broadRaw = Array.isArray(broadRes.data) ? broadRes.data : []
  const broadCandidates = mapDeezerTrackList(broadRaw)
  const broadMatched = broadCandidates.filter((t) => doesTrackMatchArtist(t, targetId, clean))
  const nextOffset = safeOffset + broadRaw.length
  const total = Number(broadRes.total) || 0
  const hasMore = broadRaw.length > 0 && (Boolean(broadRes.next) || (total > 0 && nextOffset < Math.min(total, 300)))
  return { tracks: broadMatched, hasMore, nextOffset }
}

export async function searchArtistTracks(
  artistName: string,
  targetId: number | null,
  limit = 50,
  signal?: AbortSignal
): Promise<Track[]> {
  const res = await searchArtistTracksPage(artistName, targetId, limit, 0, signal)
  return res.tracks
}

export async function artistRadio(id: number): Promise<Track[]> {
  const r = await dz(`/artist/${id}/radio?limit=25`)
  return (r.data ?? []).filter(valid).map(mapTrack)
}

export async function related(
  id: number,
  signal?: AbortSignal
): Promise<{ id: number; name: string; picture?: string; fans?: number }[]> {
  const r = await dz(`/artist/${id}/related?limit=20`, signal)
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
    .replace(
      /\((?:clean|edited|censored|radio edit|explicit|album version|single version|remaster(?:ed)?|official|audio|video|deluxe|bonus)[^)]*\)/gi,
      ' '
    )
    .replace(
      /\[(?:clean|edited|censored|radio edit|explicit|remaster(?:ed)?|official|audio|video|deluxe|bonus)[^\]]*\]/gi,
      ' '
    )
    .replace(/\b(?:clean version|radio edit|censored|edited version|album version|single version|remastered)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeArtistTrackDedupeKey(t: Track): string {
  const normTitle = normalizeArtistTrackTitle(t.title)
  const rawArtist = String(t.artist || '')
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|\bx\b|;)\s*/i)[0]
  const normArtist = normalizeArtistCompareName(rawArtist || t.artist || '')
  if (!normTitle) return t.id.toLowerCase()
  return `${normArtist}::${normTitle}`
}

function isCleanCensoredVariant(title: string): boolean {
  return /\b(?:clean|edited|censored|radio edit)\b/i.test(title)
}

function scoreArtistTrackCandidate(t: Track): number {
  let s = 0
  if (t.explicit) s += 10
  if (!isCleanCensoredVariant(t.title)) s += 6
  if (t.source === 'local') s += 4
  if (t.cover) s += 2
  if (t.duration >= 60) s += 1
  return s
}

/** Deduplicates artist tracks by ID and normalized (artist + title), strictly preferring uncensored Explicit originals. */
export function filterArtistTopTracks(tracks: Track[]): Track[] {
  const seenIds = new Set<string>()
  const byKey = new Map<string, Track>()
  const order: string[] = []

  for (const t of tracks) {
    if (!t?.id || !t.title) continue
    if (seenIds.has(t.id)) continue
    seenIds.add(t.id)
    const key = normalizeArtistTrackDedupeKey(t)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, t)
      order.push(key)
    } else if (scoreArtistTrackCandidate(t) > scoreArtistTrackCandidate(existing)) {
      byKey.set(key, t)
    }
  }

  const out = order.map((k) => byKey.get(k)!).filter(Boolean)
  return out.length > 0 ? out : tracks.filter((t) => Boolean(t?.id && t.title))
}

interface ArtistDiscographySession {
  key: string
  artistId: number | null
  artistName: string
  tracks: Track[]
  seenIds: Set<string>
  byKeyIndex: Map<string, number>
  albums: any[]
  seenAlbumIds: Set<number>
  albumCursor: number
  albumsFetchOffset: number
  albumsExhausted: boolean
  searchOffset: number
  searchExhausted: boolean
  fallbackUsed: boolean
  updatedAt: number
}

const ARTIST_SESSION_TTL_MS = 10 * 60 * 1000
const MAX_ARTIST_SESSIONS = 12
const artistSessions = new Map<string, ArtistDiscographySession>()

function makeArtistSessionKey(artistId: number | null, artistName: string): string {
  const norm = normalizeArtistCompareName(artistName)
  return artistId && artistId > 0 ? `id:${artistId}` : `name:${norm}`
}

function pruneArtistSessions(): void {
  const now = Date.now()
  for (const [k, s] of artistSessions) {
    if (now - s.updatedAt > ARTIST_SESSION_TTL_MS) artistSessions.delete(k)
  }
  while (artistSessions.size > MAX_ARTIST_SESSIONS) {
    const oldestKey = artistSessions.keys().next().value
    if (!oldestKey) break
    artistSessions.delete(oldestKey)
  }
}

function mergeTracksIntoSession(session: ArtistDiscographySession, incoming: Track[]): void {
  for (const t of incoming) {
    if (!t?.id || !t.title) continue
    if (session.seenIds.has(t.id)) continue
    session.seenIds.add(t.id)
    const key = normalizeArtistTrackDedupeKey(t)
    const existingIdx = session.byKeyIndex.get(key)
    if (existingIdx === undefined) {
      session.byKeyIndex.set(key, session.tracks.length)
      session.tracks.push(t)
    } else {
      const existing = session.tracks[existingIdx]
      if (existing && scoreArtistTrackCandidate(t) > scoreArtistTrackCandidate(existing)) {
        session.tracks[existingIdx] = t
      }
    }
  }
}

function sessionHasMoreSources(session: ArtistDiscographySession): boolean {
  if (session.artistId && session.artistId > 0) {
    if (session.albumCursor < session.albums.length || !session.albumsExhausted) return true
  }
  if (!session.searchExhausted && session.artistName && session.artistName !== 'Исполнитель') return true
  if (!session.fallbackUsed && (!session.artistId || session.artistId <= 0)) return true
  return false
}

async function fillArtistSessionTo(
  session: ArtistDiscographySession,
  targetCount: number,
  fallbackProviderSearch?: (artistName: string, signal?: AbortSignal) => Promise<Track[]>,
  signal?: AbortSignal
): Promise<void> {
  const albumBatchSize = 6
  let albumBatchesProcessed = 0
  const maxAlbumBatchesPerCall = 10

  // 1. Load tracks from the artist's full discography (/artist/{id}/albums -> /album/{albumId}/tracks)
  while (
    !signal?.aborted &&
    session.tracks.length < targetCount &&
    session.artistId &&
    session.artistId > 0 &&
    albumBatchesProcessed < maxAlbumBatchesPerCall
  ) {
    if (session.albumCursor >= session.albums.length) {
      if (session.albumsExhausted) break
      const page = await artistAlbumsPage(session.artistId, 100, session.albumsFetchOffset, signal)
      if (signal?.aborted) return
      let addedAlbums = 0
      for (const alb of page.albums) {
        const aid = Number(alb?.id)
        if (!aid || session.seenAlbumIds.has(aid)) continue
        session.seenAlbumIds.add(aid)
        session.albums.push(alb)
        addedAlbums++
      }
      session.albumsFetchOffset = page.nextOffset
      if (!page.hasMore || addedAlbums === 0) {
        session.albumsExhausted = true
      }
      if (session.albumCursor >= session.albums.length) break
    }

    const chunk = session.albums.slice(session.albumCursor, session.albumCursor + albumBatchSize)
    session.albumCursor += chunk.length
    albumBatchesProcessed++

    const lists = await Promise.all(
      chunk.map((alb: any) =>
        albumTracks(
          Number(alb.id),
          {
            id: Number(alb.id),
            title: String(alb.title || ''),
            cover: String(alb.cover_xl || alb.cover_big || alb.cover_medium || alb.cover || ''),
            artistId: session.artistId ?? undefined,
            artistName: session.artistName
          },
          signal
        ).catch(() => [])
      )
    )
    if (signal?.aborted) return
    const matched: Track[] = []
    for (const list of lists) {
      for (const tr of list) {
        if (doesTrackMatchArtist(tr, session.artistId, session.artistName)) {
          matched.push(tr)
        }
      }
    }
    mergeTracksIntoSession(session, matched)
  }

  // 2. After albums are exhausted (or when albums yielded 0 tracks / no Deezer artistId), page Deezer track search for features/singles/compilations
  let searchPagesProcessed = 0
  while (
    !signal?.aborted &&
    session.tracks.length < targetCount &&
    !session.searchExhausted &&
    session.artistName &&
    session.artistName !== 'Исполнитель' &&
    searchPagesProcessed < 3
  ) {
    // Tap search when albums are exhausted, no artistId, OR discography albums haven't produced any tracks yet
    if (
      session.tracks.length > 0 &&
      session.artistId &&
      session.artistId > 0 &&
      (!session.albumsExhausted || session.albumCursor < session.albums.length)
    ) {
      break
    }
    searchPagesProcessed++
    const res = await searchArtistTracksPage(session.artistName, session.artistId, 50, session.searchOffset, signal)
    if (signal?.aborted) return
    mergeTracksIntoSession(session, res.tracks)
    session.searchOffset = res.nextOffset
    if (!res.hasMore || session.searchOffset >= 500) {
      session.searchExhausted = true
    }
  }

  // 3. Guaranteed fallback to external search providers (Yandex / Spotify / SoundCloud / YouTube)
  // whenever tracks are still empty OR all Deezer sources are exhausted below targetCount
  if (
    !signal?.aborted &&
    !session.fallbackUsed &&
    fallbackProviderSearch &&
    session.artistName &&
    session.artistName !== 'Исполнитель' &&
    (session.tracks.length === 0 ||
      (session.tracks.length < targetCount &&
        (!session.artistId || (session.albumsExhausted && session.albumCursor >= session.albums.length && session.searchExhausted))))
  ) {
    session.fallbackUsed = true
    const fbTracks = await fallbackProviderSearch(session.artistName, signal).catch(() => [])
    if (!signal?.aborted) {
      mergeTracksIntoSession(session, fbTracks)
    }
  }

  session.updatedAt = Date.now()
}

export async function fetchArtistPage(
  ref: { artistId?: number; artistName?: string; pageSize?: number },
  opts?: {
    fallbackProviderSearch?: (artistName: string, signal?: AbortSignal) => Promise<Track[]>
    localTracks?: Track[]
    signal?: AbortSignal
  }
): Promise<ArtistPageData | null> {
  const signal = opts?.signal
  const pageSize = Math.max(20, Math.min(60, Math.round(Number(ref.pageSize) || 40)))
  const localTracks = Array.isArray(opts?.localTracks) ? opts.localTracks : []
  if (signal?.aborted) return null

  let targetId: number | null =
    ref.artistId && Number.isFinite(ref.artistId) && ref.artistId > 0 ? Math.round(ref.artistId) : null

  if (!targetId && ref.artistName) {
    const matches = await searchArtists(ref.artistName, 5)
    if (signal?.aborted) return null
    const cleanWant = normalizeArtistCompareName(ref.artistName)
    const exact =
      matches.find((a) => normalizeArtistCompareName(a.name) === cleanWant) ??
      matches.find((a) => {
        const n = normalizeArtistCompareName(a.name)
        return n && cleanWant && (n.includes(cleanWant) || cleanWant.includes(n))
      }) ??
      matches[0]
    targetId = exact?.id ?? (await artistIdByName(ref.artistName))
    if (signal?.aborted) return null
  }

  // Artist not in Deezer at all -> combine local library matches + fallback search providers
  if (!targetId) {
    const fallbackName = (ref.artistName || '').trim()
    if (!fallbackName) return null
    const fbRaw = opts?.fallbackProviderSearch ? await opts.fallbackProviderSearch(fallbackName, signal).catch(() => []) : []
    if (signal?.aborted) return null
    const combined = filterArtistTopTracks([...localTracks, ...fbRaw])
    if (!combined.length) return null

    pruneArtistSessions()
    const key = makeArtistSessionKey(null, fallbackName)
    const session: ArtistDiscographySession = {
      key,
      artistId: null,
      artistName: fallbackName,
      tracks: [],
      seenIds: new Set(),
      byKeyIndex: new Map(),
      albums: [],
      seenAlbumIds: new Set(),
      albumCursor: 0,
      albumsFetchOffset: 0,
      albumsExhausted: true,
      searchOffset: 0,
      searchExhausted: true,
      fallbackUsed: true,
      updatedAt: Date.now()
    }
    mergeTracksIntoSession(session, combined)
    artistSessions.set(key, session)

    const slice = session.tracks.slice(0, pageSize)
    return {
      artist: {
        id: 0,
        name: fallbackName,
        picture: slice.find((t) => t.cover)?.cover || '',
        fans: 0
      },
      topTracks: slice,
      relatedArtists: [],
      hasMore: slice.length < session.tracks.length,
      nextOffset: slice.length,
      totalTracks: session.tracks.length,
      localTracksCount: localTracks.length
    }
  }

  const [details, rawTop, rawRelated, firstAlbumsPage] = await Promise.all([
    artistDetails(targetId, signal),
    artistTop(targetId, 50, signal),
    related(targetId, signal),
    artistAlbumsPage(targetId, 100, 0, signal)
  ])
  if (signal?.aborted) return null

  const artistName = details?.name?.trim() || ref.artistName?.trim() || rawTop[0]?.artist || 'Исполнитель'

  pruneArtistSessions()
  const key = makeArtistSessionKey(targetId, artistName)
  const seenAlbumIds = new Set<number>()
  const dedupedAlbums: any[] = []
  for (const alb of firstAlbumsPage.albums) {
    const aid = Number(alb?.id)
    if (!aid || seenAlbumIds.has(aid)) continue
    seenAlbumIds.add(aid)
    dedupedAlbums.push(alb)
  }

  const session: ArtistDiscographySession = {
    key,
    artistId: targetId,
    artistName,
    tracks: [],
    seenIds: new Set(),
    byKeyIndex: new Map(),
    albums: dedupedAlbums,
    seenAlbumIds,
    albumCursor: 0,
    albumsFetchOffset: firstAlbumsPage.nextOffset,
    albumsExhausted: !firstAlbumsPage.hasMore,
    searchOffset: 0,
    searchExhausted: false,
    fallbackUsed: false,
    updatedAt: Date.now()
  }

  // Seed with Deezer top tracks + matching tracks from the user's local library
  mergeTracksIntoSession(session, rawTop)
  mergeTracksIntoSession(session, localTracks)

  // If the first page isn't full yet, immediately load from discography albums so initial view is rich
  if (session.tracks.length < pageSize) {
    await fillArtistSessionTo(session, pageSize, opts?.fallbackProviderSearch, signal)
    if (signal?.aborted) return null
  }

  artistSessions.set(key, session)
  if (artistName) {
    artistSessions.set(makeArtistSessionKey(null, artistName), session)
  }

  const firstSlice = session.tracks.slice(0, pageSize)
  const hasMore = firstSlice.length < session.tracks.length || sessionHasMoreSources(session)

  const artist: ArtistSummary = details
    ? {
        ...details,
        picture: details.picture || firstSlice.find((t) => t.cover)?.cover || ''
      }
    : {
        id: targetId,
        name: artistName,
        picture: firstSlice.find((t) => t.cover)?.cover || '',
        fans: 0
      }

  const relatedArtists: ArtistSummary[] = rawRelated.slice(0, 12).map((a) => ({
    id: a.id,
    name: a.name,
    picture: a.picture || '',
    fans: a.fans || 0
  }))

  return {
    artist,
    topTracks: firstSlice,
    relatedArtists,
    hasMore,
    nextOffset: firstSlice.length,
    totalTracks: session.tracks.length,
    localTracksCount: localTracks.length
  }
}

export async function fetchArtistTracksPage(
  ref: { artistId?: number; artistName?: string; offset: number; limit?: number },
  opts?: {
    fallbackProviderSearch?: (artistName: string, signal?: AbortSignal) => Promise<Track[]>
    localTracks?: Track[]
    signal?: AbortSignal
  }
): Promise<ArtistTracksPage> {
  const signal = opts?.signal
  const offset = Math.max(0, Math.round(Number(ref.offset) || 0))
  const limit = Math.max(20, Math.min(60, Math.round(Number(ref.limit) || 40)))
  if (signal?.aborted) return { tracks: [], hasMore: false, nextOffset: offset, total: offset }

  const targetId = ref.artistId && Number.isFinite(ref.artistId) && ref.artistId > 0 ? Math.round(ref.artistId) : null
  const cleanName = (ref.artistName || '').trim()

  let session =
    (targetId ? artistSessions.get(makeArtistSessionKey(targetId, cleanName)) : undefined) ??
    (cleanName ? artistSessions.get(makeArtistSessionKey(null, cleanName)) : undefined)

  if (!session) {
    // Session expired or not initialized -> rebuild via fetchArtistPage first
    await fetchArtistPage(
      { artistId: targetId ?? undefined, artistName: cleanName || undefined, pageSize: limit },
      opts
    )
    if (signal?.aborted) return { tracks: [], hasMore: false, nextOffset: offset, total: offset }
    session =
      (targetId ? artistSessions.get(makeArtistSessionKey(targetId, cleanName)) : undefined) ??
      (cleanName ? artistSessions.get(makeArtistSessionKey(null, cleanName)) : undefined)
  }

  if (!session) {
    return { tracks: [], hasMore: false, nextOffset: offset, total: 0 }
  }

  const targetCount = offset + limit
  if (session.tracks.length < targetCount) {
    await fillArtistSessionTo(session, targetCount, opts?.fallbackProviderSearch, signal)
    if (signal?.aborted) return { tracks: [], hasMore: false, nextOffset: offset, total: session.tracks.length }
  }

  const slice = session.tracks.slice(offset, targetCount)
  const nextOffset = offset + slice.length
  const hasMore = nextOffset < session.tracks.length || (slice.length > 0 && sessionHasMoreSources(session))

  return {
    tracks: slice,
    hasMore,
    nextOffset,
    total: session.tracks.length
  }
}

let genreCache: { id: number; name: string }[] | null = null
export async function genres(): Promise<{ id: number; name: string }[]> {
  if (!genreCache) {
    const r = await dz('/genre')
    const mapped = (r.data ?? []).filter((g: any) => g.id !== 0).map((g: any) => ({ id: g.id, name: g.name }))
    if (mapped.length > 0) {
      genreCache = mapped
    }
    return mapped
  }
  return genreCache
}

export async function genreArtists(id: number): Promise<{ id: number; name: string }[]> {
  const r = await dz(`/genre/${id}/artists`)
  return (r.data ?? []).map((a: any) => ({ id: a.id, name: a.name }))
}

const artistIds = new Map<string, number | null>()
const MAX_ARTIST_ID_CACHE = 1000
export async function artistIdByName(name: string): Promise<number | null> {
  const clean = name.trim()
  if (!clean) return null
  if (artistIds.has(clean)) return artistIds.get(clean) ?? null
  const r = await dz(`/search/artist?q=${encodeURIComponent(clean)}&limit=1`)
  const validPrimary = Array.isArray(r?.data) && !r?.error
  let id: number | null = r?.data?.[0]?.id ?? null
  let validLookup = validPrimary
  if (!id && /[,&]|\s(?:feat|ft)\.?\s/i.test(clean)) {
    const primary = clean.split(/[,&]|\s(?:feat|ft)\.?\s/i)[0].trim()
    if (primary && primary !== clean) {
      const r2 = await dz(`/search/artist?q=${encodeURIComponent(primary)}&limit=1`)
      id = r2?.data?.[0]?.id ?? null
      validLookup = validLookup && Array.isArray(r2?.data) && !r2?.error
    }
  }
  if (id !== null || validLookup) {
    if (artistIds.size >= MAX_ARTIST_ID_CACHE) {
      const oldest = artistIds.keys().next().value
      if (oldest !== undefined) artistIds.delete(oldest)
    }
    artistIds.set(clean, id)
  }
  return id
}

export async function albumGenre(albumId: number): Promise<string> {
  const r = await dz(`/album/${albumId}`)
  return r.genres?.data?.[0]?.name ?? ''
}

const DEEZER_TRACK_URL_RE = /(?:https?:\/\/)?(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?track\/(\d+)/i
const DEEZER_HOST_RE = /(?:^|\/\/|\.)(?:deezer\.com|dzcdn\.net)(?:\/|$)/i
const PURE_NUMERIC_ID_RE = /^\d{4,15}$/

export interface DeezerTrackMeta {
  id: string
  title: string
  artist: string
  duration: number
  album: string
  cover: string
  explicit: boolean
}

const deezerTrackMetaCache = new Map<string, { meta: DeezerTrackMeta; exp: number }>()

/**
 * Returns true if a URL belongs to Deezer web/API or dzcdn.net (including 30s cdns-preview-*.dzcdn.net).
 * Such URLs must NEVER be treated as playable full audio streams.
 */
export function isDeezerOrPreviewUrl(raw: string | null | undefined): boolean {
  const s = String(raw || '').trim()
  if (!s) return false
  return DEEZER_HOST_RE.test(s)
}

/**
 * Extracts a numeric Deezer track ID from a Track object, raw ID, or deezer.com/track/<id> URL.
 * Returns null for non-Deezer or synthetic `dz:itunes_*` IDs.
 */
export function extractDeezerTrackId(
  input: string | Pick<Track, 'id' | 'source' | 'ref'> | null | undefined
): string | null {
  if (!input) return null
  if (typeof input === 'string') {
    const s = input.trim()
    if (!s || /^dz:itunes_/i.test(s) || /^itunes:/i.test(s)) return null
    const urlMatch = DEEZER_TRACK_URL_RE.exec(s)
    if (urlMatch?.[1]) return urlMatch[1]
    const dzPrefix = /^dz:(\d{4,15})$/i.exec(s)
    if (dzPrefix?.[1]) return dzPrefix[1]
    const deezerPrefix = /^deezer:(?:track:)?(\d{4,15})$/i.exec(s)
    if (deezerPrefix?.[1]) return deezerPrefix[1]
    if (PURE_NUMERIC_ID_RE.test(s)) return s
    return null
  }

  const ref = String(input.ref || '').trim()
  const id = String(input.id || '').trim()
  if (/^dz:itunes_/i.test(id) || /^itunes:/i.test(ref)) return null

  const refUrlMatch = DEEZER_TRACK_URL_RE.exec(ref)
  if (refUrlMatch?.[1]) return refUrlMatch[1]
  const idUrlMatch = DEEZER_TRACK_URL_RE.exec(id)
  if (idUrlMatch?.[1]) return idUrlMatch[1]

  const idPrefix = /^dz:(\d{4,15})$/i.exec(id)
  if (idPrefix?.[1]) return idPrefix[1]
  const refPrefix = /^(?:dz:|deezer:(?:track:)?)(\d{4,15})$/i.exec(ref)
  if (refPrefix?.[1]) return refPrefix[1]

  if (input.source === 'deezer' && PURE_NUMERIC_ID_RE.test(ref)) return ref
  return null
}

/**
 * Returns true when a Track represents a Deezer metadata item (either source==='deezer'
 * or ref/id referencing deezer.com / dzcdn.net / dz:<id>).
 */
export function isDeezerMetadataTrack(t: Pick<Track, 'id' | 'source' | 'ref'> | null | undefined): boolean {
  if (!t) return false
  if (t.source === 'deezer') return true
  if (isDeezerOrPreviewUrl(t.ref) || isDeezerOrPreviewUrl(t.id)) return true
  if (/^dz:/i.test(String(t.id || '').trim())) return true
  return false
}

/**
 * Fetches canonical track metadata (`title`, `artist.name`, `duration`) from `https://api.deezer.com/track/<id>`.
 */
export async function fetchDeezerTrackMeta(
  rawIdOrUrl: string,
  signal?: AbortSignal
): Promise<DeezerTrackMeta | null> {
  const dzId = extractDeezerTrackId(rawIdOrUrl)
  if (!dzId || signal?.aborted) return null

  const cached = deezerTrackMetaCache.get(dzId)
  if (cached && cached.exp > Date.now()) return cached.meta

  const r = await dz(`/track/${encodeURIComponent(dzId)}`, signal)
  if (!r || r.error || !r.id) return null

  const title = String(r.title_short || r.title || '').trim()
  const artist = String(r.artist?.name || '').trim()
  const duration = Math.max(0, Math.round(Number(r.duration) || 0))
  if (!title && !artist) return null

  const meta: DeezerTrackMeta = {
    id: String(r.id),
    title,
    artist,
    duration,
    album: String(r.album?.title || '').trim(),
    cover: String(r.album?.cover_big || r.album?.cover_medium || r.artist?.picture_big || '').trim(),
    explicit: Boolean(r.explicit_lyrics || r.explicit_content_lyrics === 1)
  }

  if (deezerTrackMetaCache.size > 400) {
    const oldest = deezerTrackMetaCache.keys().next().value
    if (oldest) deezerTrackMetaCache.delete(oldest)
  }
  deezerTrackMetaCache.set(dzId, { meta, exp: Date.now() + 30 * 60 * 1000 })
  return meta
}

function looksLikeRawIdOrUrl(text: string): boolean {
  const s = String(text || '').trim()
  if (!s) return true
  if (/^https?:\/\//i.test(s) || DEEZER_HOST_RE.test(s)) return true
  if (/^(?:dz:|deezer:)?\d{4,15}$/i.test(s)) return true
  return false
}

/**
 * Ensures any Deezer track (including tracks with only an ID or deezer.com/dzcdn.net URL)
 * has clean `title`, `artist`, and `duration` populated via `https://api.deezer.com/track/<id>`
 * before entering the 5-stage audio resolver cascade.
 */
export async function hydrateDeezerTrackMetadata(track: Track, signal?: AbortSignal): Promise<Track> {
  if (!isDeezerMetadataTrack(track)) return track
  const needsMeta =
    looksLikeRawIdOrUrl(track.title) ||
    looksLikeRawIdOrUrl(track.artist) ||
    !track.duration ||
    track.duration <= 0
  if (!needsMeta) {
    return track.source === 'deezer' ? track : { ...track, source: 'deezer' }
  }
  const dzId = extractDeezerTrackId(track)
  if (!dzId) return track.source === 'deezer' ? track : { ...track, source: 'deezer' }

  const meta = await fetchDeezerTrackMeta(dzId, signal)
  if (!meta) return track.source === 'deezer' ? track : { ...track, source: 'deezer' }

  return {
    ...track,
    source: 'deezer',
    ref: meta.id,
    title: looksLikeRawIdOrUrl(track.title) ? meta.title : track.title,
    artist: looksLikeRawIdOrUrl(track.artist) ? meta.artist : track.artist,
    duration: track.duration > 0 ? track.duration : meta.duration,
    album: track.album || meta.album,
    cover: track.cover || meta.cover,
    explicit: track.explicit ?? meta.explicit
  }
}
