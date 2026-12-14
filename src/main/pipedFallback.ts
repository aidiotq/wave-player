/**
 * Stage 4 Fallback: Public Piped / Invidious Proxy Pool Race (3s timeout)
 *
 * Activated when direct YouTube (`googlevideo.com`) fails `probeAudioStream`
 * (e.g., 403 / poToken / LOGIN_REQUIRED / timeout).
 * Races public Piped (`/streams/<videoId>`) and Invidious (`/api/v1/videos/<videoId>`)
 * endpoints, picks best opus/m4a audio stream, validates live bytes via `probeAudioStream`,
 * and immediately aborts losing instances.
 */

import { probeAudioStream } from './streamProbe'
import { isSafeHttpUrl } from './security'

export interface PipedAudioResult {
  url: string
  mimeType: string
  headers: Record<string, string>
  instance: string
  kind: 'piped' | 'invidious'
  totalBytes: number
}

interface MirrorInstance {
  base: string
  kind: 'piped' | 'invidious'
}

const MIRROR_POOL: readonly MirrorInstance[] = [
  { base: 'https://pipedapi.kavin.rocks', kind: 'piped' },
  { base: 'https://api.piped.private.coffee', kind: 'piped' },
  { base: 'https://pipedapi.adminforge.de', kind: 'piped' },
  { base: 'https://pipedapi.leptons.xyz', kind: 'piped' },
  { base: 'https://pipedapi.nosebs.ru', kind: 'piped' },
  { base: 'https://inv.nadeko.net', kind: 'invidious' },
  { base: 'https://yewtu.be', kind: 'invidious' },
  { base: 'https://invidious.nerdvpn.de', kind: 'invidious' },
  { base: 'https://invidious.jing.rocks', kind: 'invidious' },
  { base: 'https://inv.perditum.com', kind: 'invidious' }
]

const RACE_TIMEOUT_MS = 3000
const INSTANCE_COOLDOWN_MS = 3 * 60 * 1000
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

const instanceCooldownUntil = new Map<string, number>()

function markMirrorFailed(base: string): void {
  instanceCooldownUntil.set(base, Date.now() + INSTANCE_COOLDOWN_MS)
}

function getCandidateMirrors(): MirrorInstance[] {
  const now = Date.now()
  const healthy: MirrorInstance[] = []
  const cooled: MirrorInstance[] = []
  for (const m of MIRROR_POOL) {
    const until = instanceCooldownUntil.get(m.base) ?? 0
    if (until > now) cooled.push(m)
    else {
      if (until > 0) instanceCooldownUntil.delete(m.base)
      healthy.push(m)
    }
  }
  // Always race healthy mirrors first; if all are in cooldown, try top 4 anyway
  return healthy.length > 0 ? healthy.slice(0, 6) : cooled.slice(0, 4)
}

interface RawAudioChoice {
  url: string
  mimeType: string
  priority: number
  bitrate: number
}

function pickBestAudioChoice(choices: RawAudioChoice[]): RawAudioChoice | null {
  if (!choices.length) return null
  choices.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    return b.bitrate - a.bitrate
  })
  return choices[0]
}

function parsePipedAudioStreams(data: Record<string, unknown>): RawAudioChoice[] {
  const streams = Array.isArray(data.audioStreams) ? data.audioStreams : []
  const out: RawAudioChoice[] = []
  for (const item of streams) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const url = typeof rec.url === 'string' ? rec.url.trim() : ''
    if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) continue
    if (url.toLowerCase().includes('.m3u8')) continue
    const mime = String(rec.mimeType || '').split(';')[0]?.trim().toLowerCase() || ''
    const codec = String(rec.codec || '').toLowerCase()
    const format = String(rec.format || '').toLowerCase()
    if (mime && !mime.startsWith('audio/')) continue
    const bitrate = Number(rec.bitrate) || 0
    const isOpus = codec.includes('opus') || mime.includes('webm') || format.includes('webm')
    const isM4a = codec.includes('mp4a') || mime.includes('mp4') || format.includes('m4a')
    const priority = isOpus ? 100 : isM4a ? 90 : 50
    out.push({
      url,
      mimeType: mime || (isOpus ? 'audio/webm' : 'audio/mp4'),
      priority,
      bitrate
    })
  }
  return out
}

function parseInvidiousAudioStreams(data: Record<string, unknown>): RawAudioChoice[] {
  const formats = Array.isArray(data.adaptiveFormats) ? data.adaptiveFormats : []
  const out: RawAudioChoice[] = []
  for (const item of formats) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const url = typeof rec.url === 'string' ? rec.url.trim() : ''
    if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) continue
    if (url.toLowerCase().includes('.m3u8')) continue
    const typeStr = String(rec.type || '').toLowerCase()
    if (!typeStr.startsWith('audio/')) continue
    const mime = typeStr.split(';')[0]?.trim() || 'audio/webm'
    const bitrate = Number(rec.bitrate) || 0
    const isOpus = typeStr.includes('opus') || mime.includes('webm')
    const isM4a = typeStr.includes('mp4a') || mime.includes('mp4')
    const priority = isOpus ? 100 : isM4a ? 90 : 50
    out.push({ url, mimeType: mime, priority, bitrate })
  }
  return out
}

async function querySingleMirror(
  mirror: MirrorInstance,
  videoId: string,
  expectedDurationSec: number,
  signal: AbortSignal
): Promise<PipedAudioResult> {
  const endpoint =
    mirror.kind === 'piped'
      ? `${mirror.base}/streams/${encodeURIComponent(videoId)}`
      : `${mirror.base}/api/v1/videos/${encodeURIComponent(videoId)}`

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': BROWSER_UA
  }

  const res = await fetch(endpoint, { headers, signal })
  if (signal.aborted) {
    void res.body?.cancel().catch(() => undefined)
    throw new Error('aborted')
  }
  if (!res.ok) {
    void res.body?.cancel().catch(() => undefined)
    markMirrorFailed(mirror.base)
    throw new Error(`${mirror.kind}:${mirror.base} HTTP ${res.status}`)
  }

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (signal.aborted) throw new Error('aborted')
  if (!json || typeof json !== 'object') {
    markMirrorFailed(mirror.base)
    throw new Error(`${mirror.kind}:${mirror.base} invalid JSON`)
  }

  const choices =
    mirror.kind === 'piped' ? parsePipedAudioStreams(json) : parseInvidiousAudioStreams(json)
  const best = pickBestAudioChoice(choices)
  if (!best) {
    if (!signal.aborted) markMirrorFailed(mirror.base)
    throw new Error(`${mirror.kind}:${mirror.base} no audio streams`)
  }

  const streamHeaders: Record<string, string> = { 'User-Agent': BROWSER_UA }
  const probe = await probeAudioStream(best.url, streamHeaders, signal, {
    timeoutMs: 2500,
    expectedDurationSec,
    label: `${mirror.kind}(${mirror.base})`
  })
  if (signal.aborted || probe.reason === 'aborted') {
    throw new Error('aborted')
  }
  if (!probe.ok) {
    markMirrorFailed(mirror.base)
    throw new Error(`${mirror.kind}:${mirror.base} probe failed (${probe.reason || probe.status})`)
  }

  return {
    url: best.url,
    mimeType: probe.contentType || best.mimeType,
    headers: streamHeaders,
    instance: mirror.base,
    kind: mirror.kind,
    totalBytes: probe.totalBytes
  }
}

/**
 * Races public Piped & Invidious instances (3s total budget) for a YouTube `videoId`,
 * returning the first audio stream verified by `probeAudioStream` (or null).
 */
export async function resolvePipedOrInvidiousStream(
  videoId: string,
  signal?: AbortSignal,
  expectedDurationSec = 0
): Promise<PipedAudioResult | null> {
  const cleanId = String(videoId || '').replace(/^yt:/, '').trim()
  if (!VIDEO_ID_RE.test(cleanId) || signal?.aborted) return null

  const mirrors = getCandidateMirrors()
  if (!mirrors.length) return null

  const raceCtrl = new AbortController()
  const timer = setTimeout(() => raceCtrl.abort(), RACE_TIMEOUT_MS)
  const onOuterAbort = (): void => raceCtrl.abort()
  signal?.addEventListener('abort', onOuterAbort, { once: true })

  try {
    const winner = await Promise.any(
      mirrors.map((m) => querySingleMirror(m, cleanId, expectedDurationSec, raceCtrl.signal))
    )
    raceCtrl.abort()
    return winner
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
  }
}
