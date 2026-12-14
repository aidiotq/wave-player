import type {
  ServiceImportSummary,
  Track,
  TransferProgress,
  TransferResult,
  YouTubeMusicPlaylistItem,
  YouTubeMusicProfile
} from '../shared/types'
import {
  addPreferenceWeight,
  db,
  hydrateTracks,
  listLocalPlaylists,
  saveLocalPlaylist,
  splitArtistNames,
  updateLocalPlaylist,
  upsertTracks
} from './db'
import { isSafeHttpUrl } from './security'
import { matchTracks, stripCensoredTagsForSearch } from './trackResolver'
import {
  buildYouTubeAuthHeaders,
  getYouTubeMusicCookies,
  isYouTubeMusicConnected,
  registerYouTubeProfileFetcher,
  YTM_CHROME_UA,
  YTM_ORIGIN
} from './youtubeMusicAuth'

const INNERTUBE_BASE = 'https://music.youtube.com/youtubei/v1'
const SONGS_SEARCH_PARAMS = 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV'
const DURATION_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/

type JsonObj = Record<string, unknown>

function asObj(v: unknown): JsonObj | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonObj) : null
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function extractRuns(node: unknown): string[] {
  const out: string[] = []
  const walk = (el: unknown): void => {
    if (Array.isArray(el)) {
      for (const item of el) walk(item)
      return
    }
    const obj = asObj(el)
    if (!obj) return
    if (Array.isArray(obj.runs)) {
      for (const run of obj.runs) {
        const text = asStr(asObj(run)?.text)
        if (text.trim()) out.push(text)
      }
      return
    }
    const simple = asStr(obj.simpleText)
    if (simple.trim()) out.push(simple)
    for (const val of Object.values(obj)) walk(val)
  }
  walk(node)
  return out
}

function findNestedString(node: unknown, key: string): string | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findNestedString(item, key)
      if (hit) return hit
    }
    return null
  }
  const obj = asObj(node)
  if (!obj) return null
  const direct = asStr(obj[key]).trim()
  if (direct) return direct
  for (const val of Object.values(obj)) {
    const hit = findNestedString(val, key)
    if (hit) return hit
  }
  return null
}

function extractBestThumbnail(node: unknown): string {
  const urls: string[] = []
  const walk = (el: unknown): void => {
    if (Array.isArray(el)) {
      for (const item of el) walk(item)
      return
    }
    const obj = asObj(el)
    if (!obj) return
    if (Array.isArray(obj.thumbnails)) {
      for (const t of obj.thumbnails) {
        const u = asStr(asObj(t)?.url).trim()
        if (u.startsWith('http')) urls.push(u)
      }
    }
    for (const val of Object.values(obj)) walk(val)
  }
  walk(node)
  const best = urls[urls.length - 1] || ''
  return best.replace(/^http:\/\//i, 'https://')
}

function isDurationText(text: string): boolean {
  return DURATION_RE.test(text.trim())
}

function parseDurationTextSec(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n))
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

function parseResponsiveTrack(r: JsonObj): Track | null {
  const playlistItemData = asObj(r.playlistItemData)
  const videoId =
    asStr(playlistItemData?.videoId).trim() ||
    findNestedString(r.overlay, 'videoId') ||
    findNestedString(r.flexColumns, 'videoId') ||
    ''
  if (videoId.length < 6) return null

  const flexCols = asArr(r.flexColumns)
  const titleRuns = extractRuns(flexCols[0])
  const subRuns = extractRuns(flexCols[1])
  const fixedRuns = extractRuns(asArr(r.fixedColumns)[0])

  const title = (titleRuns[0] || '').trim()
  if (!title) return null

  const metaParts = subRuns.map((s) => s.trim()).filter((s) => s && s !== '•')
  const artist =
    metaParts.find((p) => !isDurationText(p) && !/^(?:песня|song|видео|video|выпуск|episode)$/i.test(p)) ||
    'YouTube Music'
  const durationText = [...fixedRuns, ...metaParts].find(isDurationText) || ''
  const duration = parseDurationTextSec(durationText)
  const artistIdx = metaParts.indexOf(artist)
  const afterArtist = artistIdx >= 0 ? metaParts.slice(artistIdx + 1) : metaParts.slice(1)
  const album =
    afterArtist.find(
      (p) => !isDurationText(p) && !/просмотр|views|прослуш|plays|подписч|subscribers/i.test(p)
    ) || ''

  const cover = extractBestThumbnail(r.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  const explicit = asArr(r.badges).some((b) =>
    (findNestedString(b, 'iconType') || '').toUpperCase().includes('EXPLICIT')
  )

  return {
    id: `yt:${videoId}`,
    title,
    artist,
    album,
    duration,
    cover,
    genre: '',
    source: 'youtube',
    ref: videoId,
    youtubeId: videoId,
    explicit
  }
}

function parsePanelVideoTrack(r: JsonObj): Track | null {
  const videoId = asStr(r.videoId).trim()
  if (videoId.length < 6) return null
  const title = extractRuns(r.title).join('').trim()
  if (!title) return null
  const longByline = extractRuns(r.longBylineText)
  const shortByline = extractRuns(r.shortBylineText)
  const artistParts = (longByline.length ? longByline : shortByline)
    .map((s) => s.trim())
    .filter((s) => s && s !== '•')
  const artist = artistParts[0] || 'YouTube Music'
  const duration = parseDurationTextSec(extractRuns(r.lengthText).join(''))
  const cover = extractBestThumbnail(r.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  return {
    id: `yt:${videoId}`,
    title,
    artist,
    album: '',
    duration,
    cover,
    genre: '',
    source: 'youtube',
    ref: videoId,
    youtubeId: videoId
  }
}

function collectMusicItemsRecursive(node: unknown, out: Track[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectMusicItemsRecursive(item, out)
    return
  }
  const obj = asObj(node)
  if (!obj) return
  const responsive = asObj(obj.musicResponsiveListItemRenderer)
  if (responsive) {
    const t = parseResponsiveTrack(responsive)
    if (t) out.push(t)
  }
  const panel = asObj(obj.playlistPanelVideoRenderer)
  if (panel) {
    const t = parsePanelVideoTrack(panel)
    if (t) out.push(t)
  }
  for (const val of Object.values(obj)) {
    collectMusicItemsRecursive(val, out)
  }
}

function collectPlaylistsRecursive(node: unknown, out: Map<string, YouTubeMusicPlaylistItem>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectPlaylistsRecursive(item, out)
    return
  }
  const obj = asObj(node)
  if (!obj) return
  const twoRow = asObj(obj.musicTwoRowItemRenderer)
  if (twoRow) {
    const nav = asObj(twoRow.navigationEndpoint)
    const browseEp = asObj(nav?.browseEndpoint)
    const browseId = asStr(browseEp?.browseId).trim()
    if (browseId.startsWith('VL') && browseId !== 'VLLM' && !out.has(browseId)) {
      const title = extractRuns(twoRow.title).join('').trim()
      if (title) {
        const subtitle = extractRuns(twoRow.subtitle).join('').trim()
        const cover = extractBestThumbnail(twoRow.thumbnailRenderer)
        const countMatch = subtitle.match(/(\d+)\s*(?:трек|пес|видео|song|track|video)/i)
        out.set(browseId, {
          id: browseId.slice(2),
          browseId,
          title,
          subtitle,
          cover,
          count: countMatch ? Number(countMatch[1]) || 0 : 0
        })
      }
    }
  }
  for (const val of Object.values(obj)) {
    collectPlaylistsRecursive(val, out)
  }
}

function findContinuationToken(node: unknown): string | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findContinuationToken(item)
      if (hit) return hit
    }
    return null
  }
  const obj = asObj(node)
  if (!obj) return null
  const nextCont = asStr(asObj(obj.nextContinuationData)?.continuation).trim()
  if (nextCont) return nextCont
  const cmdToken = asStr(asObj(obj.continuationCommand)?.token).trim()
  if (cmdToken) return cmdToken
  for (const val of Object.values(obj)) {
    const hit = findContinuationToken(val)
    if (hit) return hit
  }
  return null
}

async function postInnerTube(
  endpoint: string,
  extraFields: JsonObj = {},
  cookiesOverride?: string,
  timeoutMs = 15000,
  signal?: AbortSignal
): Promise<JsonObj | null> {
  const cookies = cookiesOverride ?? getYouTubeMusicCookies()
  if (!cookies) return null
  const authHeaders = buildYouTubeAuthHeaders(cookies)
  if (!authHeaders.Authorization) return null

  const body = JSON.stringify({
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250115.01.00',
        hl: 'ru',
        gl: 'RU',
        platform: 'DESKTOP'
      }
    },
    ...extraFields
  })

  try {
    const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)]
    if (signal) signals.push(signal)
    const res = await fetch(`${INNERTUBE_BASE}/${endpoint}?prettyPrint=false`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
        ...authHeaders
      },
      body,
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
    })
    if (res.status === 401 || res.status === 403) {
      console.warn(`[YouTube Music] InnerTube ${endpoint} returned HTTP ${res.status} (cookies may be expired)`)
      return null
    }
    if (!res.ok) return null
    const raw = await res.text()
    if (!raw.trim()) return null
    return asObj(JSON.parse(raw))
  } catch {
    return null
  }
}

/**
 * Fast lightweight YouTube Music InnerTube song search (works WITH or WITHOUT login, ~150-250ms, zero yt-dlp.exe).
 * Returns ranked matching Track candidates with studio videoIds and real durations.
 */
export async function searchInnerTubeSongsFast(
  artist: string,
  title: string,
  expectedDurationSec = 0,
  signal?: AbortSignal,
  preferUncensored = true
): Promise<Track[]> {
  if (signal?.aborted) return []
  const cleanArtist = String(artist || '')
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|;)\s*/i)[0]
    ?.trim() || String(artist || '').trim()
  const rawTitle = String(title || '').trim()
  const cleanTitle = preferUncensored ? stripCensoredTagsForSearch(rawTitle) || rawTitle : rawTitle
  const query = `${cleanArtist} ${cleanTitle}`.trim()
  if (!query) return []

  const cookies = getYouTubeMusicCookies()
  const authHeaders = cookies ? buildYouTubeAuthHeaders(cookies) : {}
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: '*/*',
    'User-Agent': YTM_CHROME_UA,
    Origin: YTM_ORIGIN,
    Referer: `${YTM_ORIGIN}/`,
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': '1.20250115.01.00',
    ...authHeaders
  }

  const body = JSON.stringify({
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250115.01.00',
        hl: 'en',
        gl: 'US',
        platform: 'DESKTOP'
      }
    },
    query,
    params: SONGS_SEARCH_PARAMS
  })

  try {
    const signals: AbortSignal[] = [AbortSignal.timeout(3500)]
    if (signal) signals.push(signal)
    const res = await fetch(`${INNERTUBE_BASE}/search?prettyPrint=false`, {
      method: 'POST',
      headers,
      body,
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
    })
    if (!res.ok) return []
    const raw = await res.text()
    if (!raw.trim()) return []
    const root = asObj(JSON.parse(raw))
    if (!root) return []
    const tracks: Track[] = []
    collectMusicItemsRecursive(root, tracks)
    if (!tracks.length) return []
    return matchTracks(
      tracks,
      {
        title: cleanTitle || query,
        artist: cleanArtist || query,
        duration: expectedDurationSec
      },
      true,
      { preferUncensored }
    )
  } catch {
    return []
  }
}

/**
 * Lightweight native HTTP YouTube InnerTube `/player` resolver (~200-350ms, zero yt-dlp.exe).
 * Returns a direct HTTPS audio stream URL when YouTube provides an unciphered adaptive audio format;
 * returns null fast if ciphered or login-gated so the caller can seamlessly fall back to yt-dlp.
 */
export async function resolveInnerTubeAudioUrl(
  videoId: string,
  signal?: AbortSignal
): Promise<{ url: string; mimeType: string; durationSec: number } | null> {
  const cleanId = String(videoId || '').replace(/^yt:/, '').trim()
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(cleanId) || signal?.aborted) return null

  const clients: ReadonlyArray<{
    name: string
    version: string
    userAgent: string
    clientNameHeader: string
    extraClient?: JsonObj
  }> = [
    {
      name: 'ANDROID_VR',
      version: '1.60.19',
      userAgent: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      clientNameHeader: '28',
      extraClient: { androidSdkVersion: 32, osName: 'Android', osVersion: '12L', deviceMake: 'Oculus', deviceModel: 'Quest 3' }
    },
    {
      name: 'IOS',
      version: '20.10.4',
      userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
      clientNameHeader: '5',
      extraClient: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' }
    }
  ]

  for (const cl of clients) {
    if (signal?.aborted) return null
    try {
      const signals: AbortSignal[] = [AbortSignal.timeout(3000)]
      if (signal) signals.push(signal)
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: '*/*',
          'User-Agent': cl.userAgent,
          'X-YouTube-Client-Name': cl.clientNameHeader,
          'X-YouTube-Client-Version': cl.version
        },
        body: JSON.stringify({
          videoId: cleanId,
          contentCheckOk: true,
          racyCheckOk: true,
          context: {
            client: {
              clientName: cl.name,
              clientVersion: cl.version,
              hl: 'en',
              gl: 'US',
              ...(cl.extraClient ?? {})
            }
          }
        }),
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
      })
      if (!res.ok) continue
      const data = asObj(await res.json().catch(() => null))
      if (!data) continue
      const playability = asObj(data.playabilityStatus)
      if (asStr(playability?.status) !== 'OK') continue

      const streamingData = asObj(data.streamingData)
      const formats = asArr(streamingData?.adaptiveFormats)
        .map((f) => asObj(f))
        .filter((f): f is JsonObj => {
          if (!f) return false
          const url = asStr(f.url).trim()
          const mime = asStr(f.mimeType).toLowerCase()
          return Boolean(url && isSafeHttpUrl(url, { httpsOnly: true }) && mime.startsWith('audio/'))
        })

      if (!formats.length) continue

      // Prefer m4a (audio/mp4) at highest bitrate, then webm/opus at highest bitrate
      formats.sort((a, b) => {
        const aMp4 = asStr(a.mimeType).toLowerCase().includes('audio/mp4') ? 1 : 0
        const bMp4 = asStr(b.mimeType).toLowerCase().includes('audio/mp4') ? 1 : 0
        if (aMp4 !== bMp4) return bMp4 - aMp4
        const aBitrate = Number(a.averageBitrate ?? a.bitrate ?? 0)
        const bBitrate = Number(b.averageBitrate ?? b.bitrate ?? 0)
        return bBitrate - aBitrate
      })

      const best = formats[0]
      const bestUrl = asStr(best.url).trim()
      const bestMime = asStr(best.mimeType).split(';')[0]?.trim() || 'audio/mp4'
      const durSec = Math.round(Number(asObj(data.videoDetails)?.lengthSeconds ?? 0))
      return { url: bestUrl, mimeType: bestMime, durationSec: durSec }
    } catch {
      if (signal?.aborted) return null
    }
  }
  return null
}

export async function fetchYouTubeMusicProfile(cookiesOverride?: string): Promise<YouTubeMusicProfile | null> {
  const root = await postInnerTube('account/account_menu', {}, cookiesOverride, 12000)
  if (!root) return null

  let foundName = ''
  let foundHandle = ''
  let foundAvatar = ''

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    const obj = asObj(node)
    if (!obj) return
    const header = asObj(obj.activeAccountHeaderRenderer)
    if (header) {
      const nameParts = extractRuns(header.accountName)
      const handleParts = extractRuns(header.channelHandle)
      if (!foundName) foundName = nameParts.join('').trim()
      if (!foundHandle) foundHandle = handleParts.find((s) => s.startsWith('@')) || handleParts.join('').trim()
      if (!foundAvatar) foundAvatar = extractBestThumbnail(header.accountPhoto)
    }
    for (const val of Object.values(obj)) walk(val)
  }
  walk(root)

  if (!foundName && !foundHandle) return null
  return {
    name: foundName || foundHandle || 'YouTube Music',
    ...(foundHandle ? { handle: foundHandle } : {}),
    ...(foundAvatar ? { avatar: foundAvatar } : {})
  }
}

// Register profile fetcher with youtubeMusicAuth so login & restore always fetch real account info
registerYouTubeProfileFetcher(fetchYouTubeMusicProfile)

async function browseTrackList(browseId: string, maxTracks: number): Promise<Track[]> {
  const collected = new Map<string, Track>()
  let root = await postInnerTube('browse', { browseId })
  if (!root) return []

  let pages = 0
  while (collected.size < maxTracks && pages < 12) {
    pages++
    const batch: Track[] = []
    collectMusicItemsRecursive(root, batch)
    for (const t of batch) {
      if (collected.size >= maxTracks) break
      if (!collected.has(t.id)) collected.set(t.id, t)
    }
    const nextToken = findContinuationToken(root)
    if (!nextToken) break
    root = await postInnerTube('browse', { continuation: nextToken })
    if (!root) break
  }

  return [...collected.values()]
}

export async function fetchYouTubeMusicLikes(syncToDb = true, maxTracks = 500): Promise<Track[]> {
  if (!isYouTubeMusicConnected()) throw new Error('Сначала войдите в YouTube Music')
  let tracks = await browseTrackList('FEmusic_liked_videos', maxTracks)
  if (!tracks.length) {
    tracks = await browseTrackList('VLLM', maxTracks)
  }

  if (syncToDb && tracks.length) {
    const now = Date.now()
    const stamped = tracks.map((t, i) => ({ ...t, liked: true, addedAt: now - i * 1000 }))
    const alreadyLiked = new Set(
      (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
    )
    upsertTracks(stamped)
    const mark = db().prepare('UPDATE tracks SET liked=1, added_at=CASE WHEN added_at>0 THEN added_at ELSE ? END WHERE id=?')
    db().transaction((list: Track[]) => {
      for (const t of list) mark.run(t.addedAt ?? now, t.id)
    })(stamped)

    const seenArtists = new Set<string>()
    for (const t of stamped) {
      if (alreadyLiked.has(t.id)) continue
      for (const name of splitArtistNames(t.artist)) {
        const key = name.toLowerCase()
        if (!seenArtists.has(key)) {
          seenArtists.add(key)
          addPreferenceWeight('artist', name, 5)
        }
      }
    }
  }

  return hydrateTracks(tracks)
}

export async function listYouTubeMusicPlaylists(): Promise<YouTubeMusicPlaylistItem[]> {
  if (!isYouTubeMusicConnected()) return []
  const out: YouTubeMusicPlaylistItem[] = [
    {
      id: 'likes',
      browseId: 'FEmusic_liked_videos',
      title: 'Любимые треки YouTube Music',
      cover: '',
      count: 0,
      isLikes: true
    }
  ]

  const root = await postInnerTube('browse', { browseId: 'FEmusic_liked_playlists' })
  if (root) {
    const found = new Map<string, YouTubeMusicPlaylistItem>()
    collectPlaylistsRecursive(root, found)
    out.push(...found.values())
  }

  return out
}

export async function fetchYouTubeMusicPlaylistTracks(browseId: string, maxTracks = 400): Promise<Track[]> {
  if (!isYouTubeMusicConnected()) throw new Error('Сначала войдите в YouTube Music')
  if (browseId === 'likes' || browseId === 'FEmusic_liked_videos' || browseId === 'VLLM') {
    return fetchYouTubeMusicLikes(true, maxTracks)
  }
  const normalized = browseId.startsWith('VL') || browseId.startsWith('FE') ? browseId : `VL${browseId}`
  const tracks = await browseTrackList(normalized, maxTracks)
  return hydrateTracks(tracks)
}

export async function importYouTubeMusicLibrary(): Promise<ServiceImportSummary> {
  if (!isYouTubeMusicConnected()) throw new Error('Сначала войдите в YouTube Music')
  const likedTracks = await fetchYouTubeMusicLikes(true, 500)
  const playlists = (await listYouTubeMusicPlaylists()).filter((p) => !p.isLikes).slice(0, 15)
  const existingBySource = new Map(listLocalPlaylists().map((p) => [p.sourceUrl, p]))

  let playlistsCount = 0
  for (const pl of playlists) {
    try {
      const tracks = await fetchYouTubeMusicPlaylistTracks(pl.browseId, 200)
      if (!tracks.length) continue
      const sourceUrl = `https://music.youtube.com/playlist?list=${encodeURIComponent(pl.id)}`
      if (!existingBySource.has(sourceUrl)) {
        const created = saveLocalPlaylist(
          pl.title,
          tracks,
          sourceUrl,
          pl.subtitle || 'Импортировано из YouTube Music'
        )
        const cover = pl.cover || tracks[0]?.cover || ''
        if (cover) {
          updateLocalPlaylist(created.id, { title: created.title, description: created.description ?? '', cover })
        }
      }
      playlistsCount++
    } catch {
      /* skip single broken playlist */
    }
  }

  return {
    likedCount: likedTracks.length,
    playlistsCount
  }
}

export async function searchYouTubeMusicVideoId(
  artist: string,
  title: string,
  expectedDurationSec = 0
): Promise<string | null> {
  const cleanArtist = String(artist || '').trim()
  const cleanTitle = String(title || '').trim()
  const query = `${cleanArtist} ${cleanTitle}`.trim()
  if (!query) return null

  const root = await postInnerTube('search', {
    query,
    params: SONGS_SEARCH_PARAMS
  })
  if (!root) return null

  const tracks: Track[] = []
  collectMusicItemsRecursive(root, tracks)
  if (!tracks.length) return null

  const ranked = matchTracks(
    tracks,
    {
      title: cleanTitle || query,
      artist: cleanArtist || query,
      duration: expectedDurationSec
    },
    true,
    { preferUncensored: true }
  )
  return ranked[0]?.ref || tracks[0]?.ref || null
}

export async function syncYouTubeMusicLike(track: Track, liked: boolean, allowSearchFallback = false): Promise<void> {
  if (!isYouTubeMusicConnected()) return
  try {
    let videoId =
      track.youtubeId?.trim() ||
      (track.source === 'youtube' ? String(track.ref || '').replace(/^yt:/, '').trim() : '')
    if (!videoId && allowSearchFallback) {
      videoId = (await searchYouTubeMusicVideoId(track.artist, track.title, track.duration)) || ''
    }
    if (!videoId) return
    const endpoint = liked ? 'like/like' : 'like/removelike'
    await postInnerTube(endpoint, { target: { videoId } }, undefined, 10000)
  } catch {
    /* silent background sync */
  }
}

export async function syncYouTubeMusicLikeBatch(tracks: Track[]): Promise<void> {
  if (!isYouTubeMusicConnected() || !tracks.length) return
  for (const t of tracks.slice(0, 40)) {
    if (t.source === 'youtube' || t.youtubeId) {
      await syncYouTubeMusicLike(t, true, false)
    }
  }
}

export async function createYouTubeMusicPlaylistWithTracks(
  title: string,
  tracks: Track[],
  onProgress: (p: TransferProgress) => void
): Promise<TransferResult> {
  if (!isYouTubeMusicConnected()) {
    throw new Error('Сначала войдите в YouTube Music')
  }
  const cleanTitle = title.trim() || 'Wave Playlist'
  const total = tracks.length
  const orderedIds: (string | null)[] = new Array(total).fill(null)
  let done = 0
  let matchedCount = 0
  onProgress({ target: 'youtube', title: cleanTitle, done: 0, total, matched: 0 })

  let cursor = 0
  const workers = Array.from({ length: Math.min(3, Math.max(1, total)) }, async () => {
    while (cursor < total) {
      const idx = cursor++
      const t = tracks[idx]
      if (!t) break
      try {
        const vid =
          t.youtubeId?.trim() ||
          (t.source === 'youtube' && t.ref ? String(t.ref).replace(/^yt:/, '').trim() : null) ||
          (await searchYouTubeMusicVideoId(t.artist, t.title, t.duration))
        if (vid) {
          orderedIds[idx] = vid
          matchedCount++
        }
      } catch {
        /* skip unmatched track */
      }
      done++
      onProgress({ target: 'youtube', title: cleanTitle, done, total, matched: matchedCount })
    }
  })
  await Promise.all(workers)

  const videoIds: string[] = []
  const seenIds = new Set<string>()
  for (const vid of orderedIds) {
    if (vid && !seenIds.has(vid)) {
      seenIds.add(vid)
      videoIds.push(vid)
    }
  }

  const createBody: JsonObj = {
    title: cleanTitle,
    description: 'Экспортировано из Wave',
    privacyStatus: 'PRIVATE'
  }
  const initialBatch = videoIds.slice(0, 50)
  if (initialBatch.length > 0) {
    createBody.videoIds = initialBatch
  }

  const createdRoot = await postInnerTube('playlist/create', createBody, undefined, 20000)
  const playlistId = asStr(createdRoot?.playlistId).trim()
  if (!playlistId) {
    throw new Error('Не удалось создать плейлист в YouTube Music — проверьте вход в аккаунт')
  }

  let transferred = initialBatch.length
  if (videoIds.length > 50) {
    for (let i = 50; i < videoIds.length; i += 50) {
      const chunk = videoIds.slice(i, i + 50)
      const editRes = await postInnerTube(
        'browse/edit_playlist',
        {
          playlistId,
          actions: chunk.map((addedVideoId) => ({
            action: 'ACTION_ADD_VIDEO',
            addedVideoId
          }))
        },
        undefined,
        20000
      )
      if (editRes) transferred += chunk.length
    }
  }

  onProgress({ target: 'youtube', title: cleanTitle, done: total, total, matched: transferred, finished: true })
  return {
    target: 'youtube',
    title: cleanTitle,
    total,
    transferred
  }
}

/**
 * Personalized Up-Next Radio (`next`, `playlistId: "RDAMVM" + videoId`) for «Моя волна».
 */
export async function fetchUpNextRadio(videoId: string, limit = 15): Promise<Track[]> {
  if (!isYouTubeMusicConnected()) return []
  const cleanId = String(videoId || '').replace(/^yt:/, '').trim()
  if (!cleanId) return []

  const root = await postInnerTube('next', {
    videoId: cleanId,
    playlistId: `RDAMVM${cleanId}`,
    isAudioOnly: true
  })
  if (!root) return []

  const tracks: Track[] = []
  collectMusicItemsRecursive(root, tracks)
  const dedup = new Map<string, Track>()
  for (const t of tracks) {
    if (t.ref === cleanId || dedup.has(t.id)) continue
    dedup.set(t.id, t)
    if (dedup.size >= limit) break
  }
  return hydrateTracks([...dedup.values()])
}

/**
 * Personalized Home Mixes (`browseId: 'FEmusic_home'`) for «Моя волна».
 */
export async function fetchPersonalHomeMixes(limit = 20): Promise<Track[]> {
  if (!isYouTubeMusicConnected()) return []
  const root = await postInnerTube('browse', { browseId: 'FEmusic_home' })
  if (!root) return []

  const tracks: Track[] = []
  collectMusicItemsRecursive(root, tracks)
  const dedup = new Map<string, Track>()
  for (const t of tracks) {
    if (dedup.has(t.id)) continue
    dedup.set(t.id, t)
    if (dedup.size >= limit) break
  }
  return hydrateTracks([...dedup.values()])
}

/**
 * Combines personalized Up-Next Radio from liked YT Music seeds + FEmusic_home mixes for desktop «Моя волна».
 */
export async function fetchYouTubeMusicWaveTracks(count: number, excludeIds: string[]): Promise<Track[]> {
  if (!isYouTubeMusicConnected()) return []
  const skip = new Set(excludeIds)
  const pool: Track[] = []

  const ytSeeds = db()
    .prepare("SELECT ref FROM tracks WHERE source='youtube' AND liked=1 ORDER BY RANDOM() LIMIT 3")
    .all() as { ref: string }[]

  const [radioBatches, homeMixes] = await Promise.all([
    Promise.all(ytSeeds.map((r) => fetchUpNextRadio(r.ref, 12).catch(() => [] as Track[]))),
    fetchPersonalHomeMixes(20).catch(() => [] as Track[])
  ])

  for (const batch of radioBatches) {
    for (const t of batch) {
      if (!skip.has(t.id)) pool.push(t)
    }
  }
  for (const t of homeMixes) {
    if (!skip.has(t.id)) pool.push(t)
  }

  // Shuffle & deduplicate with artist cap
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const out: Track[] = []
  const artistCap = new Map<string, number>()
  for (const t of pool) {
    if (out.length >= count) break
    const ak = t.artist.toLowerCase()
    if (skip.has(t.id) || (artistCap.get(ak) ?? 0) >= 2) continue
    skip.add(t.id)
    artistCap.set(ak, (artistCap.get(ak) ?? 0) + 1)
    out.push(t)
  }
  return hydrateTracks(out)
}
