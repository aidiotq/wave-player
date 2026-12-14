/**
 * Fast Direct YouTube InnerTube Client (native fetch, zero yt-dlp.exe)
 *
 * 2-Pass Smart Search:
 * - Pass A: YT Music (`WEB_REMIX`, songs filter `EgWKAQIIAWoMEAMQBBAJEAoQBRAV`) -> top-5 via `trackMatcher.ts`.
 * - Pass B (when Pass A returns 0 good matches — critical for phonk, Brazilian funk, underground):
 *   Regular YouTube Search (`POST https://www.youtube.com/youtubei/v1/search?prettyPrint=false`,
 *   client `WEB`, query `"<artist> <title> audio"`), parsing `videoRenderer` -> top-5 via `trackMatcher.ts`.
 *
 * Audio URL Extraction:
 * - Cycles clients: ANDROID_VR -> IOS -> TVHTML5_SIMPLY_EMBEDDED_PLAYER -> WEB_EMBEDDED_PLAYER
 *   (remembers last working healthy client; demotes failing/403 clients to end of queue for 10 min).
 * - Preserves exact `headers` (`User-Agent`, `Origin`) alongside the extracted URL for `probeAudioStream` & proxying.
 * - Progressive adaptive audio priority (NO HLS): itag 251 -> itag 140 -> itag 250 -> any direct audio/*.
 */

import { isSafeHttpUrl } from './security'
import { buildCleanSearchQuery, rankTrackCandidates } from './trackMatcher'

const YTM_SEARCH_URL = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false'
const YT_WEB_SEARCH_URL = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false'
const PLAYER_URL = 'https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false'
const VISITOR_ID_URL = 'https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false'
const SONGS_SEARCH_PARAMS = 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV'
const REQUEST_TIMEOUT_MS = 6500
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/
const DURATION_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

type JsonObj = Record<string, unknown>

export interface InnerTubeSongCandidate {
  videoId: string
  title: string
  artist: string
  durationSec: number
  explicit: boolean
  score: number
  pass: 'ytm' | 'yt_web'
}

export interface InnerTubeAudioResult {
  url: string
  itag: number
  mimeType: string
  contentLength: number
  durationSec: number
  client: InnerTubeClientName
  /** Required HTTP headers (matching User-Agent, Origin) to send when probing/fetching `url`. */
  headers: Record<string, string>
}

export type InnerTubeClientName =
  | 'VISIONOS'
  | 'ANDROID_VR'
  | 'IOS'
  | 'TVHTML5_SIMPLY_EMBEDDED_PLAYER'
  | 'WEB_EMBEDDED_PLAYER'

interface ClientProfile {
  name: InnerTubeClientName
  clientVersion: string
  clientNameHeader: string
  userAgent: string
  origin?: string
  referer?: string
  clientExtra: JsonObj
  bodyExtra?: JsonObj
}

const CLIENT_PROFILES: readonly ClientProfile[] = [
  {
    name: 'VISIONOS',
    clientVersion: '0.1',
    clientNameHeader: '101',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    clientExtra: {
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice14,1',
      osName: 'visionOS',
      osVersion: '1.3.21O771',
      hl: 'en',
      gl: 'US'
    }
  },
  {
    name: 'ANDROID_VR',
    clientVersion: '1.65.10',
    clientNameHeader: '28',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    origin: 'https://www.youtube.com',
    clientExtra: {
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12L',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      hl: 'en',
      gl: 'US'
    }
  },
  {
    name: 'IOS',
    clientVersion: '20.43.3',
    clientNameHeader: '5',
    userAgent: 'com.google.ios.youtube/20.43.3 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    clientExtra: {
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
      hl: 'en',
      gl: 'US'
    }
  },
  {
    name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    clientVersion: '2.0',
    clientNameHeader: '85',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    origin: 'https://www.youtube.com',
    clientExtra: {
      hl: 'en',
      gl: 'US'
    },
    bodyExtra: {
      thirdParty: {
        embedUrl: 'https://www.youtube.com/'
      }
    }
  },
  {
    name: 'WEB_EMBEDDED_PLAYER',
    clientVersion: '1.20251015.01.00',
    clientNameHeader: '56',
    userAgent: WEB_UA,
    origin: 'https://www.youtube.com',
    referer: 'https://www.youtube.com/',
    clientExtra: {
      hl: 'en',
      gl: 'US',
      platform: 'DESKTOP'
    },
    bodyExtra: {
      thirdParty: {
        embedUrl: 'https://www.youtube.com/'
      }
    }
  }
]

/** Remembers the last working player client in memory so subsequent tracks hit it first. */
let lastWorkingClient: InnerTubeClientName | null = null

/** 10-minute cooldown demotion for clients that returned 403 on Stream Probe or LOGIN_REQUIRED/ERROR. */
const CLIENT_COOLDOWN_MS = 10 * 60 * 1000
const clientCooldownUntil = new Map<InnerTubeClientName, number>()

/** Cached InnerTube visitorData (30 min TTL) required to avoid anonymous LOGIN_REQUIRED gates. */
let cachedVisitorData = ''
let cachedVisitorDataExp = 0
let visitorDataInFlight: Promise<string> | null = null

async function getVisitorData(signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return ''
  if (cachedVisitorData && cachedVisitorDataExp > Date.now()) return cachedVisitorData
  if (!visitorDataInFlight) {
    // Run detached from any single caller's AbortSignal so a cancelled prefetch cannot abort foreground playback
    visitorDataInFlight = (async () => {
      try {
        const res = await fetch(VISITOR_ID_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': WEB_UA
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20250115.01.00',
                hl: 'en',
                gl: 'US'
              }
            }
          }),
          signal: AbortSignal.timeout(3500)
        })
        if (!res.ok) {
          void res.body?.cancel().catch(() => undefined)
          return ''
        }
        const data = asObj(await res.json().catch(() => null))
        const vd = asStr(asObj(data?.responseContext)?.visitorData).trim()
        if (vd) {
          cachedVisitorData = vd
          cachedVisitorDataExp = Date.now() + 30 * 60 * 1000
        }
        return vd
      } catch {
        return ''
      } finally {
        visitorDataInFlight = null
      }
    })()
  }
  if (!signal) return visitorDataInFlight
  return new Promise<string>((resolve) => {
    const onAbort = (): void => resolve('')
    signal.addEventListener('abort', onAbort, { once: true })
    void visitorDataInFlight!.then((vd) => {
      signal.removeEventListener('abort', onAbort)
      resolve(signal.aborted ? '' : vd)
    })
  })
}

export function getLastWorkingInnerTubeClient(): InnerTubeClientName | null {
  return lastWorkingClient
}

/**
 * Temporarily demotes an InnerTube client to the end of the queue (10 min)
 * when its googlevideo URL fails `probeAudioStream` with 403 or `/player` rejects it.
 */
export function markInnerTubeClientFailed(client: InnerTubeClientName): void {
  clientCooldownUntil.set(client, Date.now() + CLIENT_COOLDOWN_MS)
  if (lastWorkingClient === client) {
    lastWorkingClient = null
  }
}

export function getInnerTubeClientHeaders(client: InnerTubeClientName): Record<string, string> {
  const profile = CLIENT_PROFILES.find((c) => c.name === client)
  if (!profile) return {}
  return {
    'User-Agent': profile.userAgent,
    ...(profile.origin ? { Origin: profile.origin } : {})
  }
}

function asObj(v: unknown): JsonObj | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonObj) : null
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function makeTimeoutSignal(external?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): AbortSignal {
  const timerSignal = AbortSignal.timeout(timeoutMs)
  return external ? AbortSignal.any([timerSignal, external]) : timerSignal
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

function parseDurationSec(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n))
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

interface RawSongItem {
  videoId: string
  title: string
  artist: string
  durationSec: number
  explicit: boolean
}

function collectYtmSongs(node: unknown, out: RawSongItem[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectYtmSongs(item, out)
    return
  }
  const obj = asObj(node)
  if (!obj) return
  const r = asObj(obj.musicResponsiveListItemRenderer)
  if (r) {
    const playlistItemData = asObj(r.playlistItemData)
    const videoId =
      asStr(playlistItemData?.videoId).trim() ||
      findNestedString(r.overlay, 'videoId') ||
      findNestedString(r.flexColumns, 'videoId') ||
      ''
    if (VIDEO_ID_RE.test(videoId)) {
      const flexCols = asArr(r.flexColumns)
      const title = (extractRuns(flexCols[0])[0] || '').trim()
      if (title) {
        const subRuns = extractRuns(flexCols[1])
          .map((s) => s.trim())
          .filter((s) => s && s !== '•')
        const fixedRuns = extractRuns(asArr(r.fixedColumns)[0]).map((s) => s.trim())
        const artist =
          subRuns.find((p) => !DURATION_RE.test(p) && !/^(?:song|песня|video|видео|episode|выпуск)$/i.test(p)) || ''
        const durText = [...fixedRuns, ...subRuns].find((p) => DURATION_RE.test(p)) || ''
        const durationSec = durText ? parseDurationSec(durText) : 0
        const explicit = asArr(r.badges).some((b) =>
          (findNestedString(b, 'iconType') || '').toUpperCase().includes('EXPLICIT')
        )
        out.push({ videoId, title, artist, durationSec, explicit })
      }
    }
    return
  }
  for (const val of Object.values(obj)) {
    collectYtmSongs(val, out)
  }
}

function collectYoutubeWebVideos(node: unknown, out: RawSongItem[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectYoutubeWebVideos(item, out)
    return
  }
  const obj = asObj(node)
  if (!obj) return
  const vr = asObj(obj.videoRenderer)
  if (vr) {
    const videoId = asStr(vr.videoId).trim()
    if (VIDEO_ID_RE.test(videoId)) {
      const title = extractRuns(vr.title).join('').trim()
      if (title) {
        const author =
          extractRuns(vr.ownerText)[0]?.trim() ||
          extractRuns(vr.longBylineText)[0]?.trim() ||
          extractRuns(vr.shortBylineText)[0]?.trim() ||
          ''
        const lengthObj = asObj(vr.lengthText)
        const durText = asStr(lengthObj?.simpleText).trim() || extractRuns(vr.lengthText).find((p) => DURATION_RE.test(p)) || ''
        const durationSec = durText && DURATION_RE.test(durText) ? parseDurationSec(durText) : 0
        out.push({
          videoId,
          title,
          artist: author,
          durationSec,
          explicit: false
        })
      }
    }
    return
  }
  for (const val of Object.values(obj)) {
    collectYoutubeWebVideos(val, out)
  }
}

function dedupeRawItems(items: RawSongItem[]): RawSongItem[] {
  const seen = new Set<string>()
  const out: RawSongItem[] = []
  for (const item of items) {
    if (seen.has(item.videoId)) continue
    seen.add(item.videoId)
    out.push(item)
  }
  return out
}

/**
 * Pass A: YT Music (`WEB_REMIX`, songs-only filter).
 */
async function searchPassAYtmMusic(
  query: string,
  expected: { artist: string; title: string; durationSec?: number },
  preferUncensored: boolean,
  signal?: AbortSignal
): Promise<InnerTubeSongCandidate[]> {
  if (!query || signal?.aborted) return []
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
    const res = await fetch(YTM_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
        'User-Agent': WEB_UA,
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20250115.01.00'
      },
      body,
      signal: makeTimeoutSignal(signal, REQUEST_TIMEOUT_MS)
    })
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      return []
    }
    const root = asObj(await res.json().catch(() => null))
    if (!root) return []

    const rawItems: RawSongItem[] = []
    collectYtmSongs(root, rawItems)
    const unique = dedupeRawItems(rawItems)
    if (!unique.length) return []

    const ranked = rankTrackCandidates(unique, expected, {
      embeddedArtistInTitle: true,
      preferUncensored,
      topN: 5
    })

    return ranked.map((r) => ({
      videoId: r.item.videoId,
      title: r.item.title,
      artist: r.item.artist,
      durationSec: r.item.durationSec,
      explicit: r.item.explicit,
      score: r.score,
      pass: 'ytm'
    }))
  } catch {
    return []
  }
}

/**
 * Pass B: Regular YouTube Search (`WEB` client, `"<artist> <title> audio"`),
 * parsing `videoRenderer` and scoring through `trackMatcher.ts`.
 * Essential for phonk, Brazilian funk, underground tracks missing from YT Music Songs filter.
 */
async function searchPassBYoutubeWeb(
  query: string,
  expected: { artist: string; title: string; durationSec?: number },
  preferUncensored: boolean,
  signal?: AbortSignal
): Promise<InnerTubeSongCandidate[]> {
  if (!query || signal?.aborted) return []
  const searchQuery = /\baudio\b/i.test(query) ? query : `${query} audio`
  const body = JSON.stringify({
    context: {
      client: {
        clientName: 'WEB',
        clientVersion: '2.20250115.01.00',
        hl: 'en',
        gl: 'US',
        platform: 'DESKTOP'
      }
    },
    query: searchQuery
  })

  try {
    const res = await fetch(YT_WEB_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
        'User-Agent': WEB_UA,
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
        'X-YouTube-Client-Name': '1',
        'X-YouTube-Client-Version': '2.20250115.01.00'
      },
      body,
      signal: makeTimeoutSignal(signal, REQUEST_TIMEOUT_MS)
    })
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      return []
    }
    const root = asObj(await res.json().catch(() => null))
    if (!root) return []

    const rawItems: RawSongItem[] = []
    collectYoutubeWebVideos(root, rawItems)
    const unique = dedupeRawItems(rawItems)
    if (!unique.length) return []

    const ranked = rankTrackCandidates(unique, expected, {
      embeddedArtistInTitle: true,
      preferUncensored,
      topN: 5
    })

    return ranked.map((r) => ({
      videoId: r.item.videoId,
      title: r.item.title,
      artist: r.item.artist,
      durationSec: r.item.durationSec,
      explicit: r.item.explicit,
      score: r.score,
      pass: 'yt_web'
    }))
  } catch {
    return []
  }
}

/**
 * Smart 2-pass InnerTube song search:
 * - Pass A: YT Music (`WEB_REMIX`, songs filter)
 * - Pass B: YouTube WEB (`"<artist> <title> audio"`) if Pass A yields 0 good matches
 * Returns top-5 candidates ranked by `trackMatcher.ts`.
 */
export async function searchInnerTubeSongCandidates(
  artist: string,
  title: string,
  signal?: AbortSignal,
  opts?: { durationSec?: number; preferUncensored?: boolean }
): Promise<InnerTubeSongCandidate[]> {
  if (signal?.aborted) return []
  const preferUncensored = Boolean(opts?.preferUncensored)
  const { cleanArtist, cleanTitle, query } = buildCleanSearchQuery(artist, title, {
    stripCensored: preferUncensored
  })
  if (!query) return []

  const expected = {
    artist: cleanArtist || String(artist || '').trim(),
    title: cleanTitle || String(title || '').trim(),
    durationSec: opts?.durationSec
  }

  // Pass A: YT Music Songs
  const passA = await searchPassAYtmMusic(query, expected, preferUncensored, signal)
  if (passA.length > 0 && passA[0].score >= 1.35) {
    return passA
  }
  if (signal?.aborted) return passA

  // Pass B: Regular YouTube WEB search ("<artist> <title> audio") for underground / phonk / Brazilian funk
  const passB = await searchPassBYoutubeWeb(query, expected, preferUncensored, signal)
  if (!passA.length) return passB
  if (!passB.length) return passA

  // Merge unique videoIds and keep best top-5
  const byId = new Map<string, InnerTubeSongCandidate>()
  for (const item of [...passA, ...passB]) {
    const existing = byId.get(item.videoId)
    if (!existing || item.score > existing.score) {
      byId.set(item.videoId, item)
    }
  }
  return [...byId.values()].sort((a, b) => b.score - a.score).slice(0, 5)
}

/**
 * Fast song search returning the single best matching YouTube videoId (or null).
 */
export async function searchInnerTubeSong(
  artist: string,
  title: string,
  signal?: AbortSignal,
  opts?: { durationSec?: number; preferUncensored?: boolean }
): Promise<string | null> {
  const candidates = await searchInnerTubeSongCandidates(artist, title, signal, opts)
  return candidates[0]?.videoId ?? null
}

function getOrderedClients(excludeClients?: ReadonlySet<InnerTubeClientName>): ClientProfile[] {
  const now = Date.now()
  const base = lastWorkingClient
    ? [
        ...CLIENT_PROFILES.filter((c) => c.name === lastWorkingClient),
        ...CLIENT_PROFILES.filter((c) => c.name !== lastWorkingClient)
      ]
    : [...CLIENT_PROFILES]

  const filtered = excludeClients ? base.filter((c) => !excludeClients.has(c.name)) : base
  // Healthy (non-cooled-down) clients first; cooled-down (10m) clients demoted to end of queue
  const healthy: ClientProfile[] = []
  const cooled: ClientProfile[] = []
  for (const cl of filtered) {
    const until = clientCooldownUntil.get(cl.name) ?? 0
    if (until > now) cooled.push(cl)
    else {
      if (until > 0) clientCooldownUntil.delete(cl.name)
      healthy.push(cl)
    }
  }
  return [...healthy, ...cooled]
}

function isDirectProgressiveAudioFormat(f: JsonObj): boolean {
  if (f.signatureCipher || f.cipher) return false
  const url = asStr(f.url).trim()
  if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) return false
  const lowerUrl = url.toLowerCase()
  if (lowerUrl.includes('.m3u8') || lowerUrl.includes('/manifest/hls_playlist/')) return false
  const mime = asStr(f.mimeType).toLowerCase()
  if (!mime.startsWith('audio/') || mime.includes('mpegurl')) return false
  return true
}

function formatPriorityRank(f: JsonObj): number {
  const itag = Number(f.itag) || 0
  if (itag === 251) return 100 // Opus ~128-160k
  if (itag === 140) return 90 // M4A 128k
  if (itag === 250) return 80 // Opus 70k
  return 50
}

/**
 * Direct InnerTube `/player` audio stream URL extractor (zero yt-dlp.exe).
 * Cycles ANDROID_VR -> IOS -> TVHTML5_SIMPLY_EMBEDDED_PLAYER -> WEB_EMBEDDED_PLAYER
 * (promoting last healthy client to first and demoting failing clients for 10 min).
 * Preserves exact `headers` (`User-Agent`, `Origin`) alongside the URL.
 */
export async function extractInnerTubeAudioUrl(
  videoId: string,
  signal?: AbortSignal,
  excludeClients?: ReadonlySet<InnerTubeClientName>
): Promise<InnerTubeAudioResult | null> {
  const cleanId = String(videoId || '').replace(/^yt:/, '').trim()
  if (!VIDEO_ID_RE.test(cleanId) || signal?.aborted) return null

  const ordered = getOrderedClients(excludeClients)
  const visitorData = await getVisitorData(signal)
  if (signal?.aborted) return null

  for (const cl of ordered) {
    if (signal?.aborted) return null
    try {
      const payload: JsonObj = {
        videoId: cleanId,
        contentCheckOk: true,
        racyCheckOk: true,
        context: {
          client: {
            clientName: cl.name,
            clientVersion: cl.clientVersion,
            ...cl.clientExtra,
            ...(visitorData ? { visitorData } : {})
          },
          ...(cl.bodyExtra ?? {})
        }
      }

      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: '*/*',
        'User-Agent': cl.userAgent,
        'X-YouTube-Client-Name': cl.clientNameHeader,
        'X-YouTube-Client-Version': cl.clientVersion,
        ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        ...(cl.origin ? { Origin: cl.origin } : {}),
        ...(cl.referer ? { Referer: cl.referer } : {})
      }

      const res = await fetch(PLAYER_URL, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(payload),
        signal: makeTimeoutSignal(signal, REQUEST_TIMEOUT_MS)
      })

      if (!res.ok) {
        void res.body?.cancel().catch(() => undefined)
        if (res.status === 400 || res.status === 403) markInnerTubeClientFailed(cl.name)
        continue
      }
      const data = asObj(await res.json().catch(() => null))
      if (!data) continue

      const playability = asObj(data.playabilityStatus)
      const status = asStr(playability?.status)
      if (status !== 'OK') {
        if (status === 'LOGIN_REQUIRED' || status === 'ERROR') {
          markInnerTubeClientFailed(cl.name)
        }
        continue
      }

      const streamingData = asObj(data.streamingData)
      const adaptiveFormats = asArr(streamingData?.adaptiveFormats)
        .map((f) => asObj(f))
        .filter((f): f is JsonObj => Boolean(f && isDirectProgressiveAudioFormat(f)))

      if (!adaptiveFormats.length) continue

      adaptiveFormats.sort((a, b) => {
        const rankDiff = formatPriorityRank(b) - formatPriorityRank(a)
        if (rankDiff !== 0) return rankDiff
        const aDrc =
          asStr(a.audioTrack?.toString?.() || '').includes('drc') || asStr(a.url).includes('xtags=acont%3Ddrc') ? 1 : 0
        const bDrc =
          asStr(b.audioTrack?.toString?.() || '').includes('drc') || asStr(b.url).includes('xtags=acont%3Ddrc') ? 1 : 0
        if (aDrc !== bDrc) return aDrc - bDrc
        const aBitrate = Number(a.averageBitrate ?? a.bitrate ?? 0)
        const bBitrate = Number(b.averageBitrate ?? b.bitrate ?? 0)
        return bBitrate - aBitrate
      })

      const best = adaptiveFormats[0]
      const bestUrl = asStr(best.url).trim()
      const itag = Number(best.itag) || 0
      const bestMime = asStr(best.mimeType).split(';')[0]?.trim() || (itag === 140 ? 'audio/mp4' : 'audio/webm')
      const contentLength = Number(best.contentLength) || 0
      const durSec = Math.round(Number(asObj(data.videoDetails)?.lengthSeconds ?? 0))

      // Remember healthy client so subsequent tracks hit it first
      lastWorkingClient = cl.name
      clientCooldownUntil.delete(cl.name)

      const streamHeaders: Record<string, string> = {
        'User-Agent': cl.userAgent,
        ...(cl.origin ? { Origin: cl.origin } : {})
      }

      return {
        url: bestUrl,
        itag,
        mimeType: bestMime,
        contentLength,
        durationSec: durSec,
        client: cl.name,
        headers: streamHeaders
      }
    } catch {
      if (signal?.aborted) return null
    }
  }

  return null
}
