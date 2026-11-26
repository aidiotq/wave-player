import type { PlaylistInfo, Track } from '../shared/types'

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
    ref: String(t.id)
  }
}

const valid = (t: any): boolean => t && t.id && t.readable !== false

export async function search(q: string): Promise<Track[]> {
  const r = await dz(`/search?q=${encodeURIComponent(q)}&limit=25`)
  return (r.data ?? []).filter(valid).map(mapTrack)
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
  const out: Track[] = []
  let url: string | null = `https://api.deezer.com/playlist/${id}/tracks?limit=100`
  while (url) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000) })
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
  const meta = await dz(`/playlist/${id}`)
  const tracks = await playlistTracks(id)
  return { title: String(meta?.title || 'Плейлист Deezer'), tracks }
}

export async function artistTop(id: number): Promise<Track[]> {
  const r = await dz(`/artist/${id}/top?limit=25`)
  return (r.data ?? []).filter(valid).map(mapTrack)
}

export async function artistRadio(id: number): Promise<Track[]> {
  const r = await dz(`/artist/${id}/radio?limit=25`)
  return (r.data ?? []).filter(valid).map(mapTrack)
}

export async function related(id: number): Promise<{ id: number; name: string }[]> {
  const r = await dz(`/artist/${id}/related?limit=15`)
  return (r.data ?? []).map((a: any) => ({ id: a.id, name: a.name }))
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
