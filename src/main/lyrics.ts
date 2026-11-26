import type { LyricLine, LyricsData, LyricsSearchMatch } from '../shared/types'
import * as dz from './deezer'

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of lrc.split(/\r?\n/)) {
    const matches = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)]
    if (!matches.length) continue
    const text = raw.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, '').trim()
    for (const m of matches) {
      const min = Number(m[1])
      const sec = Number(m[2])
      const msStr = (m[3] ?? '0').padEnd(3, '0').slice(0, 3)
      const time = min * 60 + sec + Number(msStr) / 1000
      lines.push({ time, text })
    }
  }
  return lines.sort((a, b) => a.time - b.time).filter((l, i, arr) => l.text || (i > 0 && arr[i - 1].text))
}

function cleanTrackName(s: string): string {
  return s
    .replace(/\s*\((?:feat\.?|ft\.?|official|audio|video|remaster|live)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim()
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toLyrics(obj: any): LyricsData | null {
  if (!obj) return null
  const synced = typeof obj.syncedLyrics === 'string' && obj.syncedLyrics.trim() ? parseLrc(obj.syncedLyrics) : []
  const plain = typeof obj.plainLyrics === 'string' ? obj.plainLyrics.trim() : ''
  if (!synced.length && !plain) return null
  return { synced, plain }
}

const HEADERS = { 'User-Agent': 'WavePlayer/1.0.0 (https://t.me/aidiotq)' }

export async function fetchLyrics(title: string, artist: string, duration: number): Promise<LyricsData | null> {
  const cleanTitle = cleanTrackName(title)
  const cleanArtist = artist.split(/,|&|feat\.?|ft\.?/i)[0]?.trim() || artist.trim()

  // 1. Exact endpoint /api/get
  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist
    })
    if (duration > 5) params.set('duration', String(Math.round(duration)))
    const r = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(9000)
    })
    if (r.ok) {
      const data = toLyrics(await r.json())
      if (data) return data
    }
  } catch {
    /* fallback to search */
  }

  // 2. Fallback /api/search
  try {
    const q = `${cleanArtist} ${cleanTitle}`.trim()
    const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(9000)
    })
    if (r.ok) {
      const list = (await r.json()) as any[]
      if (Array.isArray(list) && list.length) {
        const best = list.find((x) => x.syncedLyrics) ?? list.find((x) => x.plainLyrics)
        return toLyrics(best)
      }
    }
  } catch {
    /* no lyrics */
  }

  return null
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripSyncedTimestamps(lrc: string): string {
  return lrc
    .split(/\r?\n/)
    .map((line) => line.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, '').trim())
    .filter(Boolean)
    .join('\n')
}

function extractLyricSnippet(rawLyrics: string, query: string): { snippet: string; score: number } {
  const lines = rawLyrics
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return { snippet: '', score: 0 }

  const normQ = normalizeText(query)
  const tokens = normQ.split(' ').filter((w) => w.length >= 2)

  let bestIdx = -1
  let bestScore = 0

  for (let i = 0; i < lines.length; i++) {
    const normLine = normalizeText(lines[i])
    if (!normLine) continue
    let score = 0
    if (normQ && normLine.includes(normQ)) {
      score = 100 + normQ.length
    } else if (tokens.length > 0) {
      let hits = 0
      for (const tok of tokens) {
        if (normLine.includes(tok)) hits++
      }
      if (hits > 0) {
        score = Math.round((hits / tokens.length) * 70) + hits * 4
      }
    }
    // Check 2-line window in case the user typed a phrase split across adjacent lines
    if (i + 1 < lines.length) {
      const pair = `${normLine} ${normalizeText(lines[i + 1])}`
      if (normQ && pair.includes(normQ)) {
        score = Math.max(score, 95 + normQ.length)
      }
    }
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }

  if (bestIdx === -1) {
    return { snippet: lines.slice(0, 3).join('\n'), score: 0 }
  }
  const start = Math.max(0, bestIdx - 1)
  const end = Math.min(lines.length, bestIdx + 2)
  return { snippet: lines.slice(start, end).join('\n'), score: bestScore }
}

interface ScoredMatch {
  match: LyricsSearchMatch
  score: number
}

async function searchGeniusLyrics(query: string): Promise<ScoredMatch[]> {
  try {
    const url = `https://genius.com/api/search/multi?per_page=8&q=${encodeURIComponent(query)}`
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8500)
    })
    if (!r.ok) return []
    const json = (await r.json()) as any
    const sections = Array.isArray(json?.response?.sections) ? json.response.sections : []
    const out: ScoredMatch[] = []

    for (const sec of sections) {
      if (sec?.type !== 'lyric' && sec?.type !== 'top_hit' && sec?.type !== 'song') continue
      const hits = Array.isArray(sec.hits) ? sec.hits : []
      for (const hit of hits) {
        const res = hit?.result
        if (!res || (hit.type && hit.type !== 'song')) continue
        const title = String(res.title || res.title_with_featured || '').trim()
        const artist = String(res.primary_artist?.name || res.artist_names || '').trim()
        if (!title || !artist) continue
        const highlight = Array.isArray(hit.highlights)
          ? hit.highlights.find((h: any) => typeof h?.value === 'string' && h.value.trim())?.value
          : ''
        const cleanSnippet = String(highlight || '')
          .replace(/\r/g, '')
          .replace(/\n{3,}/g, '\n')
          .trim()
        // Prioritize genuine lyric highlights; skip song-only hits with no lyric highlight unless top_hit
        if (sec.type !== 'lyric' && !cleanSnippet) continue
        const isLyricHit = sec.type === 'lyric' || Boolean(cleanSnippet)
        out.push({
          score: isLyricHit ? 110 : 40,
          match: {
            id: `genius:${res.id ?? `${artist}-${title}`}`,
            title,
            artist,
            cover: res.song_art_image_thumbnail_url || res.header_image_thumbnail_url || undefined,
            snippet: cleanSnippet || `Совпадение по запросу «${query}»`,
            matchedQuery: query,
            source: 'genius'
          }
        })
      }
    }
    return out
  } catch {
    return []
  }
}

export async function searchByLyrics(rawQuery: string): Promise<LyricsSearchMatch[]> {
  const query = rawQuery.trim()
  if (query.length < 2) return []

  const results: ScoredMatch[] = []
  let lrclibLyricHits = 0

  // 1. Primary API: https://lrclib.net/api/search?q=<line>
  try {
    const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(8500)
    })
    if (r.ok) {
      const list = (await r.json()) as any[]
      if (Array.isArray(list)) {
        for (const item of list.slice(0, 25)) {
          const title = String(item?.trackName || item?.name || '').trim()
          const artist = String(item?.artistName || '').trim()
          if (!title || !artist) continue
          const rawLyrics =
            typeof item?.plainLyrics === 'string' && item.plainLyrics.trim()
              ? item.plainLyrics
              : typeof item?.syncedLyrics === 'string' && item.syncedLyrics.trim()
                ? stripSyncedTimestamps(item.syncedLyrics)
                : ''
          const { snippet, score } = rawLyrics ? extractLyricSnippet(rawLyrics, query) : { snippet: '', score: 0 }
          if (score >= 45) lrclibLyricHits++
          results.push({
            score: score > 0 ? score + 10 : 20,
            match: {
              id: `lrclib:${item.id ?? `${artist}-${title}`}`,
              title,
              artist,
              album: typeof item?.albumName === 'string' ? item.albumName.trim() : undefined,
              duration: typeof item?.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : undefined,
              snippet: snippet || `Найдено в базе LRCLIB (${artist} — ${title})`,
              matchedQuery: query,
              source: 'lrclib'
            }
          })
        }
      }
    }
  } catch {
    /* proceed to fallback */
  }

  // 2. Fallback lyric search (Genius indexes full lyrics body for both RU & EN lines)
  if (lrclibLyricHits < 4) {
    const geniusHits = await searchGeniusLyrics(query)
    results.push(...geniusHits)
  }

  // Deduplicate by normalized artist + title, keeping highest-scoring snippet and richest cover/duration
  const dedup = new Map<string, ScoredMatch>()
  for (const entry of results) {
    const key = `${normalizeText(entry.match.artist)}::${normalizeText(cleanTrackName(entry.match.title))}`
    const prev = dedup.get(key)
    if (!prev) {
      dedup.set(key, entry)
    } else {
      const winner = entry.score > prev.score ? entry : prev
      const loser = winner === entry ? prev : entry
      dedup.set(key, {
        score: winner.score,
        match: {
          ...winner.match,
          cover: winner.match.cover || loser.match.cover,
          album: winner.match.album || loser.match.album,
          duration: winner.match.duration || loser.match.duration
        }
      })
    }
  }

  const sorted = [...dedup.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 15)
    .map((x) => x.match)

  if (sorted.length > 0) return sorted

  // 3. Last-resort fallback via Deezer catalog search
  try {
    const dzTracks = await dz.search(query)
    return dzTracks.slice(0, 8).map((t) => ({
      id: `fallback:${t.id}`,
      title: t.title,
      artist: t.artist,
      album: t.album || undefined,
      duration: t.duration || undefined,
      cover: t.cover || undefined,
      snippet: `Резервное совпадение по запросу «${query}»`,
      matchedQuery: query,
      source: 'fallback' as const
    }))
  } catch {
    return []
  }
}
