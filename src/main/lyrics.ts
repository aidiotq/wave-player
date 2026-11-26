import type { LyricLine, LyricsData } from '../shared/types'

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
