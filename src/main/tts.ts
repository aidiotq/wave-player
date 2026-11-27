import https from 'https'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import type { DjVoice, TtsSynthesizeRequest, TtsSynthesizeResult } from '../shared/types'

// Force IPv4 for Microsoft Edge ReadAloud WebSockets to avoid flaky dual-stack/IPv6 stalls on Windows
const edgeIpv4Agent = new https.Agent({ family: 4, keepAlive: false })

export const EDGE_TTS_VOICES = {
  dmitry: {
    id: 'dmitry' as const,
    voice: 'ru-RU-DmitryNeural',
    rate: '+5%',
    label: 'Дмитрий (Радио-диджей)',
    sampleText: 'Привет! Это прямой эфир Wave. Настраиваю идеальную волну под твоё настроение — погнали!'
  },
  svetlana: {
    id: 'svetlana' as const,
    voice: 'ru-RU-SvetlanaNeural',
    rate: '+3%',
    label: 'Светлана (Мягкий женский)',
    sampleText: 'Привет! Ты в эфире Wave. Подобрала для тебя атмосферную музыку — приятного прослушивания.'
  }
} as const

const MAX_RAW_INPUT_CHARS = 2000
const MAX_TTS_CHARS = 500
const CONNECTION_TIMEOUT_MS = 5500
const SYNTHESIS_TIMEOUT_MS = 9000
const ATTEMPT_TIMEOUT_MS = 10000
const MAX_RETRY_ELAPSED_MS = 5500

// Anti-DoS guard: max 12 TTS requests per 60s window and max 2 concurrent syntheses
const TTS_RATE_WINDOW_MS = 60_000
const TTS_RATE_MAX_REQUESTS = 12
const TTS_MAX_CONCURRENT = 2
const ttsRequestTimestamps: number[] = []
let activeTtsSyntheses = 0

const RATE_RE = /^([+-]?\d{1,2})%$/

/**
 * Strips markdown formatting, URLs, emojis, bullet markers and extra newlines
 * so Edge Neural TTS reads clean, natural radio speech.
 */
export function sanitizeTextForTts(raw: string, maxChars = MAX_TTS_CHARS): string {
  let s = String(raw || '').slice(0, MAX_RAW_INPUT_CHARS)
  // Convert markdown links [label](url) -> label
  s = s.replace(/\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)]+\)/gi, '$1')
  // Strip bare URLs and domains
  s = s.replace(/\bhttps?:\/\/[^\s<>()]+/gi, ' ')
  s = s.replace(/\bwww\.[^\s<>()]+/gi, ' ')
  // Strip fenced code blocks and inline code backticks
  s = s.replace(/```[\s\S]*?```/g, ' ')
  // Strip markdown emphasis / heading / quote / list symbols
  s = s.replace(/[*_`~#>]+/g, ' ')
  s = s.replace(/(?:^|\n)\s*[-•–—]\s+/g, ' ')
  // Strip emojis, pictographs, variation selectors, and zero-width joiners
  s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
  // Collapse newlines and repeated whitespace
  s = s.replace(/[\r\n]+/g, '. ')
  s = s.replace(/\s+/g, ' ').trim()
  s = s.replace(/\s+([.,!?;:])/g, '$1')
  s = s.replace(/\.\s*\./g, '.')

  if (s.length <= maxChars) return s
  const sliced = s.slice(0, maxChars)
  const lastSpace = sliced.lastIndexOf(' ')
  return (lastSpace > maxChars * 0.65 ? sliced.slice(0, lastSpace) : sliced).trim()
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Strict allowlist of permitted Microsoft Edge Neural TTS voices (blocks arbitrary voice injection). */
const ALLOWED_EDGE_VOICES: Readonly<
  Record<string, { locale: string; shortName: string; fullName: string; defaultRate: string }>
> = {
  dmitry: {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.dmitry.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)',
    defaultRate: EDGE_TTS_VOICES.dmitry.rate
  },
  male: {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.dmitry.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)',
    defaultRate: EDGE_TTS_VOICES.dmitry.rate
  },
  'ru-RU-DmitryNeural': {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.dmitry.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)',
    defaultRate: EDGE_TTS_VOICES.dmitry.rate
  },
  svetlana: {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.svetlana.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, SvetlanaNeural)',
    defaultRate: EDGE_TTS_VOICES.svetlana.rate
  },
  female: {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.svetlana.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, SvetlanaNeural)',
    defaultRate: EDGE_TTS_VOICES.svetlana.rate
  },
  'ru-RU-SvetlanaNeural': {
    locale: 'ru-RU',
    shortName: EDGE_TTS_VOICES.svetlana.voice,
    fullName: 'Microsoft Server Speech Text to Speech Voice (ru-RU, SvetlanaNeural)',
    defaultRate: EDGE_TTS_VOICES.svetlana.rate
  }
}

function resolveEdgeVoice(rawVoice?: string): { locale: string; shortName: string; fullName: string; defaultRate: string } {
  const raw = String(rawVoice || '').trim()
  return ALLOWED_EDGE_VOICES[raw] ?? ALLOWED_EDGE_VOICES.dmitry
}

function normalizeRate(rawRate: string | undefined, fallback: string): string {
  const clean = String(rawRate || '').trim()
  const m = RATE_RE.exec(clean)
  if (!m) return fallback
  const num = Math.max(-40, Math.min(40, Number(m[1]) || 0))
  return `${num >= 0 ? '+' : ''}${num}%`
}

export function getVoicePresetForSetting(voiceSetting: DjVoice): { voice: string; rate: string } | null {
  if (voiceSetting === 'off') return null
  if (voiceSetting === 'svetlana') {
    return { voice: EDGE_TTS_VOICES.svetlana.voice, rate: EDGE_TTS_VOICES.svetlana.rate }
  }
  return { voice: EDGE_TTS_VOICES.dmitry.voice, rate: EDGE_TTS_VOICES.dmitry.rate }
}

async function synthesizeAttempt(shortName: string, ssml: string, timeoutMs: number): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    agent: edgeIpv4Agent,
    connectionTimeoutMs: Math.min(CONNECTION_TIMEOUT_MS, timeoutMs),
    synthesisTimeoutMs: Math.min(SYNTHESIS_TIMEOUT_MS, timeoutMs)
  })
  let hardTimer: ReturnType<typeof setTimeout> | undefined

  const runSynthesis = async (): Promise<Buffer> => {
    await tts.setMetadata(shortName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.rawToStream(ssml)
    const chunks: Buffer[] = []
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    return Buffer.concat(chunks)
  }

  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      hardTimer = setTimeout(() => {
        try {
          tts.close()
        } catch {
          /* ignore */
        }
        reject(new Error('Edge Neural TTS timed out'))
      }, timeoutMs)
    })

    return await Promise.race([runSynthesis(), timeoutPromise])
  } finally {
    if (hardTimer) clearTimeout(hardTimer)
    try {
      tts.close()
    } catch {
      /* ignore */
    }
  }
}

/**
 * Synthesizes Russian neural speech via free Microsoft Edge Neural TTS
 * using the full Edge ReadAloud voice name format in SSML (audio-24khz-48kbitrate-mono-mp3).
 * Includes 1 fast retry on transient Microsoft ReadAloud worker drops.
 * Never throws: returns `{ ok: false, audio: null, audioDataUrl: null }` on network/timeout errors.
 */
export async function synthesizeEdgeTts(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult> {
  const cleanText = sanitizeTextForTts(typeof req?.text === 'string' ? req.text : '')
  if (!cleanText) {
    return { ok: false, audio: null, audioDataUrl: null, error: 'Пустой текст для озвучки' }
  }

  // Sliding-window rate limit & concurrency cap to protect against IPC DoS spam
  const now = Date.now()
  while (ttsRequestTimestamps.length > 0 && now - ttsRequestTimestamps[0] > TTS_RATE_WINDOW_MS) {
    ttsRequestTimestamps.shift()
  }
  if (activeTtsSyntheses >= TTS_MAX_CONCURRENT || ttsRequestTimestamps.length >= TTS_RATE_MAX_REQUESTS) {
    return {
      ok: false,
      audio: null,
      audioDataUrl: null,
      error: 'Слишком много запросов озвучки — подождите несколько секунд'
    }
  }
  ttsRequestTimestamps.push(now)
  activeTtsSyntheses++

  const voiceInfo = resolveEdgeVoice(typeof req?.voice === 'string' ? req.voice : undefined)
  const rate = normalizeRate(typeof req?.rate === 'string' ? req.rate : undefined, voiceInfo.defaultRate)
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voiceInfo.locale}"><voice name="${voiceInfo.fullName}"><prosody pitch="+0Hz" rate="${rate}" volume="+0%">${escapeXml(cleanText)}</prosody></voice></speak>`

  const startedAt = Date.now()
  let lastError = 'Edge TTS unavailable'

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const buf = await synthesizeAttempt(voiceInfo.shortName, ssml, ATTEMPT_TIMEOUT_MS)
        if (buf && buf.length >= 256) {
          return {
            ok: true,
            audio: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
            audioDataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}`,
            mimeType: 'audio/mpeg',
            voice: voiceInfo.shortName,
            rate
          }
        }
        lastError = 'Пустой аудиопоток от Edge TTS'
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e || 'Edge TTS unavailable')
        // Do not retry if DNS/offline or if first attempt already consumed most of the budget
        const isTransientDrop = /stream closed|no turn\.end|econnreset|etimedout|socket hang up/i.test(lastError)
        if (attempt === 0 && isTransientDrop && Date.now() - startedAt < MAX_RETRY_ELAPSED_MS) {
          continue
        }
        break
      }
    }

    return {
      ok: false,
      audio: null,
      audioDataUrl: null,
      error: lastError
    }
  } finally {
    activeTtsSyntheses = Math.max(0, activeTtsSyntheses - 1)
  }
}
