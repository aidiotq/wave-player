import { promises as fs } from 'fs'
import { basename, extname } from 'path'
import type { ImportProgress, ImportResult, Track } from '../shared/types'
import { hydrateTracks, saveOrUpdateImportedPlaylist } from './db'
import * as dz from './deezer'
import * as yt from './ytdlp'
import { isSafeHttpUrl } from './security'
import { isYandexInput, parseYandexPlaylist } from './yandex'
import { importSoundCloudUrl, isSoundCloudUrl } from './soundcloudAuth'
import {
  fetchSpotifyAlbumTracks,
  fetchSpotifyLikedTracks,
  fetchSpotifyPlaylistTitle,
  fetchSpotifyPlaylistTracksDetailed,
  fetchSpotifySingleTrack,
  getSpotifyStatus,
  normalizeSpotifyNextUrl,
  spotifyFetch
} from './spotifyAuth'

const SPOTIFY_ANON_EMBED_WARNING =
  'Без входа в Spotify доступно максимум 100 треков. Войдите в Spotify в настройках, чтобы загрузить весь плейлист'
const SPOTIFY_DEVMODE_EMBED_WARNING =
  'Spotify ограничил API для этого стороннего плейлиста (доступно максимум 100 треков через embed).'
const SPOTIFY_SHORT_URL_RE = /^https?:\/\/(?:spotify\.link|spoti\.fi)\//i
const SPOTIFY_URL_RE = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/([A-Za-z0-9]+)/i

interface RawItem {
  artist: string
  title: string
  album?: string
  addedAt?: number
}

function parseAddedTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw)
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw.trim())
    if (Number.isFinite(num) && num > 1_000_000_000) {
      return num < 1e12 ? Math.round(num * 1000) : Math.round(num)
    }
    const ms = Date.parse(raw.trim())
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms)
  }
  return undefined
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .trim()
}

function splitArtistTitle(raw: string, fallbackArtist = ''): RawItem {
  const clean = raw.replace(/\s*\((official|audio|video|lyrics|visualizer|hd|hq)[^)]*\)/gi, '').trim()
  const sep = clean.match(/^(.+?)\s[-–—]\s(.+)$/)
  if (sep && !fallbackArtist) {
    return { artist: sep[1].trim(), title: sep[2].trim() }
  }
  return { artist: fallbackArtist.replace(/ - Topic$/, '').trim(), title: clean }
}

function extractMeta(html: string, name: string): string[] {
  const out: string[] = []
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`,
    'gi'
  )
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) out.push(decodeEntities(m[1] || m[2] || ''))
  return out.filter(Boolean)
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function extractJsonLd(html: string): any[] {
  const out: any[] = []
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1].trim())
      if (Array.isArray(parsed)) out.push(...parsed)
      else out.push(parsed)
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  return out
}

function itemsFromJsonLd(docs: any[]): { title?: string; items: RawItem[] } {
  let title: string | undefined
  const items: RawItem[] = []
  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    if (!title && typeof node.name === 'string' && /Playlist|Album|Collection/i.test(String(node['@type'] ?? ''))) {
      title = node.name
    }
    if (node['@type'] === 'MusicRecording' && node.name) {
      const artist =
        typeof node.byArtist === 'string'
          ? node.byArtist
          : Array.isArray(node.byArtist)
            ? node.byArtist.map((a: any) => a?.name ?? '').filter(Boolean).join(', ')
            : node.byArtist?.name ?? ''
      items.push({ artist: String(artist), title: String(node.name), album: node.inAlbum?.name })
    }
    if (Array.isArray(node.track)) node.track.forEach(visit)
    if (node.track?.itemListElement) visit(node.track.itemListElement)
    if (Array.isArray(node.itemListElement)) node.itemListElement.forEach((e: any) => visit(e.item ?? e))
    if (Array.isArray(node['@graph'])) node['@graph'].forEach(visit)
  }
  visit(docs)
  return { title, items }
}

async function fetchText(url: string, headers: Record<string, string> = {}): Promise<string> {
  if (!isSafeHttpUrl(url)) {
    throw new Error('Некорректный или небезопасный URL')
  }
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8', ...headers },
    signal: AbortSignal.timeout(20000)
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.text()
}

async function getSpotifyWebToken(embedHtml?: string): Promise<string | null> {
  // 1. Try session token inside embed HTML if already fetched
  if (embedHtml) {
    const m = embedHtml.match(/"accessToken"\s*:\s*"([^"]+)"/)
    if (m?.[1]) return m[1]
  }
  // 2. Try anonymous web player token endpoint
  try {
    const txt = await fetchText('https://open.spotify.com/get_access_token?reason=transport&productType=web_player', {
      Referer: 'https://open.spotify.com/'
    })
    const j = JSON.parse(txt)
    if (typeof j?.accessToken === 'string' && j.accessToken) return j.accessToken
  } catch {
    /* ignore */
  }
  return null
}

async function resolveSpotifyShortUrl(url: string): Promise<string> {
  if (!SPOTIFY_SHORT_URL_RE.test(url)) return url
  if (!isSafeHttpUrl(url)) return url
  try {
    const r = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8' },
      signal: AbortSignal.timeout(12000)
    })
    if (r.url && isSafeHttpUrl(r.url) && /open\.spotify\.com/i.test(r.url)) {
      return r.url
    }
    const html = await r.text().catch(() => '')
    const canonical = html.match(/https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:playlist|album|track)\/[A-Za-z0-9]+/i)
    if (canonical?.[0]) return canonical[0]
  } catch {
    /* keep original URL */
  }
  return url
}

async function fetchSpotifyApiAll(
  kind: string,
  id: string,
  token?: string
): Promise<{ title?: string; items: RawItem[] }> {
  const fetchJson = async (url: string): Promise<any> => {
    const safeUrl = normalizeSpotifyNextUrl(url) ?? url
    if (!token) {
      const r = await spotifyFetch(safeUrl, {}, 20000)
      if (!r.ok) {
        console.error(`[Spotify Importer] API request failed (HTTP ${r.status})`)
        throw new Error(`HTTP ${r.status}`)
      }
      return r.json()
    }
    return JSON.parse(await fetchText(safeUrl, { Authorization: `Bearer ${token}` }))
  }

  const items: RawItem[] = []
  const seenUrls = new Set<string>()
  let title: string | undefined

  if (kind === 'playlist') {
    try {
      const meta = await fetchJson(`https://api.spotify.com/v1/playlists/${encodeURIComponent(id)}?fields=name`)
      if (meta?.name) title = String(meta.name)
    } catch {
      /* playlist title optional */
    }

    const runEndpoint = async (initialUrl: string): Promise<boolean> => {
      let nextUrl: string | null = initialUrl
      while (nextUrl && !seenUrls.has(nextUrl) && items.length < 5000) {
        seenUrls.add(nextUrl)
        const page = await fetchJson(nextUrl)
        for (const entry of page?.items ?? []) {
          if (items.length >= 5000) break
          if (!entry || entry.is_local === true) continue
          const t = entry.item ?? entry.track
          if (!t || t.is_local === true || (t.type && t.type !== 'track') || !t.name) continue
          const artist = (t.artists ?? []).map((a: any) => a?.name).filter(Boolean).join(', ')
          const addedAt = parseAddedTimestampMs(entry.added_at)
          items.push({ artist, title: String(t.name), album: t.album?.name, addedAt })
        }
        nextUrl = normalizeSpotifyNextUrl(page?.next)
      }
      return items.length > 0
    }

    try {
      const ok = await runEndpoint(`https://api.spotify.com/v1/playlists/${encodeURIComponent(id)}/items?limit=100&offset=0`)
      if (!ok) {
        await runEndpoint(`https://api.spotify.com/v1/playlists/${encodeURIComponent(id)}/tracks?limit=100&offset=0`)
      }
    } catch {
      if (items.length === 0) {
        await runEndpoint(`https://api.spotify.com/v1/playlists/${encodeURIComponent(id)}/tracks?limit=100&offset=0`)
      }
    }
  } else if (kind === 'album') {
    const meta = await fetchJson(`https://api.spotify.com/v1/albums/${encodeURIComponent(id)}`)
    if (meta?.name) title = String(meta.name)
    let page = meta?.tracks
    while (page && items.length < 5000) {
      for (const t of page.items ?? []) {
        if (items.length >= 5000) break
        if (!t?.name) continue
        const artist = (t.artists ?? []).map((a: any) => a?.name).filter(Boolean).join(', ')
        items.push({ artist, title: String(t.name), album: title })
      }
      const nextUrl = normalizeSpotifyNextUrl(page?.next)
      if (nextUrl && !seenUrls.has(nextUrl)) {
        seenUrls.add(nextUrl)
        page = await fetchJson(nextUrl)
      } else {
        page = null
      }
    }
  } else if (kind === 'track') {
    const t = await fetchJson(`https://api.spotify.com/v1/tracks/${encodeURIComponent(id)}`)
    if (t?.name) {
      title = String(t.name)
      const artist = (t.artists ?? []).map((a: any) => a?.name).filter(Boolean).join(', ')
      items.push({ artist, title: String(t.name), album: t.album?.name })
    }
  }
  return { title, items }
}

async function parseSpotify(url: string): Promise<{ title: string; items: RawItem[]; usedEmbedFallback: boolean }> {
  const m = url.match(SPOTIFY_URL_RE)
  const kind = m?.[1]?.toLowerCase() ?? 'playlist'
  const id = m?.[2]
  const items: RawItem[] = []
  let title = 'Плейлист Spotify'
  let embedHtml = ''
  let usedEmbedFallback = false

  if (id) {
    // 0. If user signed in via Spotify OAuth PKCE, use spotifyFetch (with automatic 401 refresh, 429 retry & full pagination!)
    if (getSpotifyStatus().connected) {
      try {
        const apiRes = await fetchSpotifyApiAll(kind, id)
        if (apiRes.title) title = apiRes.title
        if (apiRes.items.length) return { title, items: apiRes.items, usedEmbedFallback: false }
      } catch {
        /* fallback to embed */
      }
    }

    // 1. Fetch embed page first (gives us both session accessToken and fallback trackList)
    try {
      embedHtml = await fetchText(`https://open.spotify.com/embed/${kind}/${id}`)
    } catch {
      /* ignore */
    }

    // 2. Try full paginated Spotify Web API using anonymous token (gets ALL tracks if Spotify allows it)
    try {
      const token = await getSpotifyWebToken(embedHtml)
      if (token) {
        const apiRes = await fetchSpotifyApiAll(kind, id, token)
        if (apiRes.title) title = apiRes.title
        if (apiRes.items.length) return { title, items: apiRes.items, usedEmbedFallback: false }
      }
    } catch {
      /* fallback to embed __NEXT_DATA__ */
    }

    // 3. Fallback: parse __NEXT_DATA__ from embed HTML (hard-capped at 100 tracks by Spotify)
    if (embedHtml) {
      try {
        const nextMatch = embedHtml.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
        if (nextMatch) {
          const data = JSON.parse(nextMatch[1])
          const entity = data?.props?.pageProps?.state?.data?.entity
          if (entity?.name || entity?.title) title = String(entity.name || entity.title)
          const trackList = entity?.trackList ?? []
          for (const t of trackList) {
            if (t?.title) items.push({ artist: String(t.subtitle ?? ''), title: String(t.title) })
          }
          if (kind === 'track' && entity?.name && !items.length) {
            const artists = (entity.artists ?? []).map((a: any) => a.name).join(', ')
            items.push({ artist: artists, title: String(entity.name) })
          }
          if (items.length > 0 && kind === 'playlist') {
            usedEmbedFallback = true
          }
        }
      } catch {
        /* fallback to regular page */
      }
    }
  }

  // 4. Fallback: OpenGraph + JSON-LD on main page
  if (!items.length) {
    const html = await fetchText(url)
    const ogTitle = extractMeta(html, 'og:title')[0]
    if (ogTitle) title = ogTitle.replace(/\s*\|\s*Spotify.*$/i, '')
    const ld = itemsFromJsonLd(extractJsonLd(html))
    if (ld.title) title = ld.title
    items.push(...ld.items)
    if (!items.length) {
      const songUrls = extractMeta(html, 'music:song')
      for (const sUrl of songUrls) {
        try {
          const sHtml = await fetchText(sUrl)
          const tName = extractMeta(sHtml, 'og:title')[0]
          const desc = extractMeta(sHtml, 'og:description')[0] ?? ''
          const artist = desc.split('·')[0]?.replace(/^Listen to .*? by /i, '').trim() ?? ''
          if (tName) items.push({ artist, title: tName })
        } catch {
          /* skip failed track */
        }
      }
    }
  }

  return { title, items, usedEmbedFallback }
}

async function parseYtDlpPlaylist(url: string): Promise<{ title: string; items: RawItem[] }> {
  if (!isSafeHttpUrl(url)) {
    throw new Error('Разрешены только ссылки с протоколами http:// или https://')
  }
  const out = await yt.runYtDlp(['--flat-playlist', '-J', '--no-warnings', '--', url])
  let json: any
  try {
    json = JSON.parse(out.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Не удалось разобрать ответ yt-dlp для этого плейлиста')
  }
  const title = String(json.title || 'Импортированный плейлист')
  const entries = Array.isArray(json.entries) ? json.entries : [json]
  const items: RawItem[] = []
  for (const e of entries) {
    if (!e?.title) continue
    const artist = String(e.artist || e.creator || e.uploader || e.channel || '').replace(/ - Topic$/, '')
    items.push(splitArtistTitle(String(e.title), artist))
  }
  return { title, items }
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const firstLine = clean.split(/\r?\n/)[0] ?? ''
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQ = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQ) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') inQ = false
      else cell += ch
    } else if (ch === '"') inQ = true
    else if (ch === delim) {
      row.push(cell.trim())
      cell = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

function parseCsvItems(content: string): RawItem[] {
  const rows = parseCsvRows(content)
  if (rows.length < 2) return []
  const hdr = rows[0].map((h) => h.toLowerCase().trim())
  const findCol = (pats: RegExp[]): number => hdr.findIndex((h) => pats.some((p) => p.test(h)))
  let cArtist = findCol([/^artist/, /исполнитель/, /^performer/, /^author/])
  let cTitle = findCol([/^track/, /^title/, /^song/, /название/, /^name$/])
  const cAlbum = findCol([/^album/, /альбом/])
  const cAdded = findCol([/^added/, /date.?added/, /дата/, /timestamp/])
  if (cArtist < 0 && cTitle < 0) {
    cArtist = 0
    cTitle = 1
  }
  const items: RawItem[] = []
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const artist = cArtist >= 0 ? (r[cArtist] ?? '').replace(/;/g, ', ') : ''
    const title = cTitle >= 0 ? r[cTitle] ?? '' : ''
    const album = cAlbum >= 0 ? r[cAlbum] ?? '' : undefined
    const addedAt = cAdded >= 0 ? parseAddedTimestampMs(r[cAdded]) : undefined
    if (title || artist) items.push({ artist, title: title || artist, album, addedAt })
  }
  return items
}

function parseJsonItems(content: string): RawItem[] {
  let raw: any
  try {
    raw = JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Некорректный JSON-файл: проверьте формат и кодировку (UTF-8)')
  }
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.tracks) ? raw.tracks : Array.isArray(raw?.items) ? raw.items : []
  const items: RawItem[] = []
  for (const row of list) {
    const t = row?.track ?? row
    if (!t || typeof t !== 'object') continue
    const title = String(t.title ?? t.trackName ?? t.track ?? t.name ?? '').trim()
    const artist = String(
      t.artist ?? t.artistName ?? (Array.isArray(t.artists) ? t.artists.map((a: any) => a?.name ?? a).join(', ') : '')
    ).trim()
    const album = t.album?.name ?? t.albumName ?? (typeof t.album === 'string' ? t.album : undefined)
    const addedAt = parseAddedTimestampMs(row?.added_at ?? row?.addedAt ?? t.added_at ?? t.addedAt ?? t.timestamp)
    if (title) items.push({ artist, title, album, addedAt })
  }
  return items
}

async function matchItem(item: RawItem): Promise<Track | null> {
  const q = `${item.artist} ${item.title}`.trim()
  if (!q) return null
  for (let attempt = 0; attempt < 2; attempt++) {
    const dzRes = await dz.search(q)
    if (dzRes.length) {
      const best = dzRes[0]
      if (item.album && !best.album) best.album = item.album
      return best
    }
    if (attempt === 0) await sleep(200)
  }
  if (item.artist && item.title) {
    const fallback = await dz.search(item.title)
    if (fallback.length) return fallback[0]
  }
  const ytRes = await yt.searchYoutube(q)
  return ytRes[0] ?? null
}

async function matchAndSave(
  title: string,
  items: RawItem[],
  sourceUrl: string,
  onProgress: (p: ImportProgress) => void
): Promise<ImportResult> {
  const total = items.length
  const ordered: (Track | null)[] = new Array(total).fill(null)
  let done = 0
  let found = 0
  onProgress({ stage: 'matching', done: 0, total, found: 0, title })

  // Keep concurrency moderate to stay within Deezer's public rate limit (~50 req/5s)
  const concurrency = 5
  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (cursor < total) {
      const idx = cursor++
      const item = items[idx]
      try {
        const track = await matchItem(item)
        if (track) {
          ordered[idx] = track
          found++
        }
      } catch {
        /* skip unmatched */
      }
      done++
      onProgress({ stage: 'matching', done, total, found, title })
      if (total > 50) await sleep(80)
    }
  })
  await Promise.all(workers)

  const baseNow = Date.now()
  const seen = new Set<string>()
  const matched: Track[] = []
  for (let i = 0; i < ordered.length; i++) {
    const t = ordered[i]
    if (t && !seen.has(t.id)) {
      seen.add(t.id)
      const itemTs = items[i]?.addedAt
      matched.push({
        ...t,
        addedAt: itemTs && itemTs > 0 ? itemTs : baseNow - matched.length * 1000
      })
    }
  }

  const hydrated = hydrateTracks(matched)
  const playlist = saveOrUpdateImportedPlaylist(title, hydrated, sourceUrl)
  onProgress({ stage: 'done', done: total, total, found: hydrated.length, title })
  return { playlist, total, matched: hydrated.length, tracks: hydrated }
}

export async function importFromUrl(url: string, onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
  const raw = url.trim()
  onProgress({ stage: 'parsing', done: 0, total: 0, found: 0 })

  // Support pasting full HTML <iframe> embed code or plain URL
  if (isYandexInput(raw)) {
    const ym = await parseYandexPlaylist(raw, onProgress)
    if (!ym.items.length) {
      throw new Error('В этом плейлисте Яндекс Музыки не найдено треков.')
    }
    return matchAndSave(ym.title, ym.items, ym.normalizedUrl, onProgress)
  }

  const extractedUrl = raw.match(/https?:\/\/[^\s"'<>]+/i)?.[0] ?? raw
  if (!/^https?:\/\//i.test(extractedUrl)) {
    throw new Error('Укажите корректную ссылку (http:// или https://) или HTML-код <iframe>')
  }

  // Direct Deezer playlist URL — full pagination without re-matching!
  const dzMatch = extractedUrl.match(/deezer\.com\/(?:[a-z]{2}\/)?playlist\/(\d+)/i)
  if (dzMatch) {
    const { title, tracks } = await dz.playlistInfo(Number(dzMatch[1]))
    if (!tracks.length) throw new Error('Не удалось загрузить треки из плейлиста Deezer.')
    const baseNow = Date.now()
    const stamped = tracks.map((t, idx) => ({
      ...t,
      addedAt: t.addedAt && t.addedAt > 0 ? t.addedAt : baseNow - idx * 1000
    }))
    const hydrated = hydrateTracks(stamped)
    const playlist = saveOrUpdateImportedPlaylist(title, hydrated, extractedUrl)
    onProgress({ stage: 'done', done: hydrated.length, total: hydrated.length, found: hydrated.length, title })
    return { playlist, total: hydrated.length, matched: hydrated.length, tracks: hydrated }
  }

  // Direct SoundCloud URL (discover/sets system playlists, user playlists, albums, likes, short links, tracks)
  if (isSoundCloudUrl(extractedUrl)) {
    try {
      const sc = await importSoundCloudUrl(extractedUrl, onProgress)
      if (sc.tracks.length) {
        const baseNow = Date.now()
        const stamped = sc.tracks.map((t, idx) => ({
          ...t,
          addedAt: t.addedAt && t.addedAt > 0 ? t.addedAt : baseNow - idx * 1000
        }))
        const playlist = saveOrUpdateImportedPlaylist(sc.title, stamped, sc.normalizedUrl)
        onProgress({ stage: 'done', done: stamped.length, total: stamped.length, found: stamped.length, title: sc.title })
        return { playlist, total: stamped.length, matched: stamped.length, tracks: stamped }
      }
    } catch (scErr) {
      // Last-resort fallback to yt-dlp for edge cases
      try {
        const fallbackParsed = await parseYtDlpPlaylist(extractedUrl)
        if (fallbackParsed.items.length) {
          return matchAndSave(fallbackParsed.title, fallbackParsed.items, extractedUrl, onProgress)
        }
      } catch {
        /* rethrow clearer SoundCloud error */
      }
      throw scErr
    }
  }

  // Expand Spotify short links (spotify.link/... / spoti.fi/...) before routing
  const resolvedUrl = SPOTIFY_SHORT_URL_RE.test(extractedUrl)
    ? await resolveSpotifyShortUrl(extractedUrl)
    : extractedUrl

  // Direct Spotify URL: when signed in, ALWAYS use authorized Web API with full pagination (up to 5000 tracks)
  // directly without dropping metadata or truncating via anonymous 100-track embed!
  const spotifyMatch = resolvedUrl.match(SPOTIFY_URL_RE)
  if (spotifyMatch && getSpotifyStatus().connected) {
    const kind = spotifyMatch[1].toLowerCase()
    const spId = spotifyMatch[2]
    try {
      if (kind === 'playlist') {
        const plTitle = (await fetchSpotifyPlaylistTitle(spId)) || 'Плейлист Spotify'
        const detailed = await fetchSpotifyPlaylistTracksDetailed(spId, { onProgress, title: plTitle })
        if (detailed.tracks.length > 0) {
          const playlist = saveOrUpdateImportedPlaylist(plTitle, detailed.tracks, resolvedUrl)
          onProgress({
            stage: 'done',
            done: detailed.tracks.length,
            total: detailed.tracks.length,
            found: detailed.tracks.length,
            title: plTitle
          })
          return {
            playlist,
            total: detailed.tracks.length,
            matched: detailed.tracks.length,
            tracks: detailed.tracks,
            ...(detailed.usedEmbedFallback ? { warning: SPOTIFY_DEVMODE_EMBED_WARNING } : {})
          }
        }
      } else if (kind === 'album') {
        const album = await fetchSpotifyAlbumTracks(spId, onProgress)
        if (album.tracks.length > 0) {
          const playlist = saveOrUpdateImportedPlaylist(album.title, album.tracks, resolvedUrl)
          onProgress({
            stage: 'done',
            done: album.tracks.length,
            total: album.tracks.length,
            found: album.tracks.length,
            title: album.title
          })
          return {
            playlist,
            total: album.tracks.length,
            matched: album.tracks.length,
            tracks: album.tracks
          }
        }
      } else if (kind === 'track') {
        const single = await fetchSpotifySingleTrack(spId)
        if (single.tracks.length > 0) {
          const playlist = saveOrUpdateImportedPlaylist(single.title, single.tracks, resolvedUrl)
          onProgress({ stage: 'done', done: 1, total: 1, found: 1, title: single.title })
          return { playlist, total: 1, matched: 1, tracks: single.tracks }
        }
      }
    } catch {
      /* fall through to guest Spotify parser if Web API rejected this specific resource */
    }
  }

  let parsed: { title: string; items: RawItem[]; usedEmbedFallback?: boolean }
  if (/open\.spotify\.com/i.test(resolvedUrl)) {
    parsed = await parseSpotify(resolvedUrl)
  } else if (/youtube\.com|youtu\.be/i.test(resolvedUrl)) {
    parsed = await parseYtDlpPlaylist(resolvedUrl)
  } else {
    try {
      parsed = await parseYtDlpPlaylist(resolvedUrl)
    } catch {
      const html = await fetchText(resolvedUrl)
      const ld = itemsFromJsonLd(extractJsonLd(html))
      parsed = { title: ld.title || extractMeta(html, 'og:title')[0] || 'Импортированный плейлист', items: ld.items }
    }
  }

  if (!parsed.items.length) {
    throw new Error('Не удалось извлечь треки по этой ссылке. Убедитесь, что плейлист публичный, или используйте импорт CSV/JSON.')
  }
  const result = await matchAndSave(parsed.title, parsed.items, resolvedUrl, onProgress)
  if (parsed.usedEmbedFallback) {
    result.warning = getSpotifyStatus().connected ? SPOTIFY_DEVMODE_EMBED_WARNING : SPOTIFY_ANON_EMBED_WARNING
  }
  return result
}

export async function importFromFile(
  filePath: string,
  onProgress: (p: ImportProgress) => void
): Promise<ImportResult> {
  onProgress({ stage: 'parsing', done: 0, total: 0, found: 0 })
  const content = await fs.readFile(filePath, 'utf-8')
  const ext = extname(filePath).toLowerCase()
  const title = basename(filePath, ext) || 'Импорт из файла'
  const items = ext === '.json' ? parseJsonItems(content) : parseCsvItems(content)
  if (!items.length) {
    throw new Error('Файл не содержит распознанных треков (ожидаются колонки Artist, Track, Album).')
  }
  return matchAndSave(title, items, `file:${basename(filePath)}`, onProgress)
}

export async function importSpotifyPersonalPlaylist(
  id: string,
  title: string,
  onProgress: (p: ImportProgress) => void
): Promise<ImportResult> {
  onProgress({ stage: 'parsing', done: 0, total: 0, found: 0, title })
  if (!getSpotifyStatus().connected) throw new Error('Сначала войдите в аккаунт Spotify.')

  const finalTitle = title || (id === 'liked' ? 'Любимые треки Spotify' : 'Плейлист Spotify')
  const sourceUrl = id === 'liked' ? 'spotify:collection:tracks' : `https://open.spotify.com/playlist/${id}`

  let tracks: Track[]
  let usedEmbedFallback = false
  if (id === 'liked') {
    tracks = await fetchSpotifyLikedTracks(true, onProgress, finalTitle)
  } else {
    const detailed = await fetchSpotifyPlaylistTracksDetailed(id, { onProgress, title: finalTitle })
    tracks = detailed.tracks
    usedEmbedFallback = detailed.usedEmbedFallback
  }
  if (!tracks.length) {
    throw new Error('В выбранном плейлисте Spotify нет доступных треков (подробности в консоли).')
  }

  const playlist = saveOrUpdateImportedPlaylist(finalTitle, tracks, sourceUrl)
  onProgress({ stage: 'done', done: tracks.length, total: tracks.length, found: tracks.length, title: finalTitle })
  return {
    playlist,
    total: tracks.length,
    matched: tracks.length,
    tracks,
    ...(usedEmbedFallback ? { warning: SPOTIFY_DEVMODE_EMBED_WARNING } : {})
  }
}
