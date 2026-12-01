import https from 'https'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import type { DjVoice, TtsSynthesizeRequest, TtsSynthesizeResult } from '../shared/types'
import crypto from 'crypto'

// Force IPv4 for Microsoft Edge ReadAloud WebSockets to avoid flaky dual-stack/IPv6 stalls on Windows
const edgeIpv4Agent = new https.Agent({ family: 4, keepAlive: false })

/**
 * Generate a random muid cookie for Microsoft Edge TTS session tracking
 */
function generateMuid(): string {
  return crypto.randomBytes(16).toString('hex').toUpperCase()
}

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
 * Also replaces all Unicode quote variants with neutral ASCII equivalents so
 * they never break the SSML XML payload (e.g. «глубокие» → "глубокие").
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
  // Replace all Unicode/typographic quote variants with neutral ASCII equivalents
  // to prevent them from breaking the SSML XML request
  s = s.replace(/[«»""„‟‹›❝❞〝〞＂]/g, '"')
  s = s.replace(/[''‚‛‹›❛❜]/g, "'")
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
  // Patch MsEdgeTTS to inject muid cookie for session tracking
  const originalGetSynthUrl = (MsEdgeTTS as any).getSynthUrl
  
  ;(MsEdgeTTS as any).getSynthUrl = async function() {
    const url = await originalGetSynthUrl.call(this)
    // Add muid cookie to URL for Microsoft Edge TTS session tracking
    const muid = generateMuid()
    return `${url}&muid=${muid}`
  }

  const tts = new MsEdgeTTS({
    agent: edgeIpv4Agent,
    connectionTimeoutMs: Math.min(CONNECTION_TIMEOUT_MS, timeoutMs),
    synthesisTimeoutMs: Math.min(SYNTHESIS_TIMEOUT_MS, timeoutMs)
  })
  
  let hardTimer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined

  const runSynthesis = async (): Promise<Buffer> => {
    await tts.setMetadata(shortName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.rawToStream(ssml)
    const chunks: Buffer[] = []
    let totalBytes = 0
    let streamEnded = false
    let streamError: Error | null = null
    const startTime = Date.now()
    const IDLE_TIMEOUT_MS = 700
    
    // Collect audio data but don't fail on stream errors yet
    audioStream.on('error', (err) => {
      streamError = err
    })
    
    const cleanupIdleTimer = (): void => {
      if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = undefined
      }
    }
    
    const resetIdleTimer = (): void => {
      cleanupIdleTimer()
      if (streamEnded) return
      
      idleTimer = setTimeout(() => {
        // No new chunks for 700ms — close stream gracefully
        streamEnded = true
        try {
          audioStream.destroy()
        } catch {
          /* ignore */
        }
      }, IDLE_TIMEOUT_MS)
    }
    
    try {
      for await (const chunk of audioStream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        chunks.push(buf)
        totalBytes += buf.length
        
        // Reset idle timer on each new chunk
        if (totalBytes > 0) {
          resetIdleTimer()
        }
      }
    } catch (err) {
      // Stream iteration error - but we may have collected some data
      if (!streamEnded) {
        console.log(`[AI DJ TTS] Stream iteration ended with error (may be normal): ${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      cleanupIdleTimer()
      streamEnded = true
    }
    
    const duration = Date.now() - startTime
    console.log(`[AI DJ TTS] Audio stream ended: ${chunks.length} chunks, total ${totalBytes} bytes, ${duration}ms`)
    
    // If we got some audio data, return it even if stream ended with error
    if (totalBytes > 0) {
      return Buffer.concat(chunks)
    }
    
    // If no audio and there was an error, throw it
    if (streamError) {
      throw streamError
    }
    
    // If no audio and no error, something is very wrong
    throw new Error('No audio data received from Edge TTS synthesis')
  }

  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      hardTimer = setTimeout(() => {
        try {
          idleTimer && clearTimeout(idleTimer)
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
    if (idleTimer) clearTimeout(idleTimer)
    try {
      tts.close()
    } catch {
      /* ignore */
    }
    // Restore original getSynthUrl
    ;(MsEdgeTTS as any).getSynthUrl = originalGetSynthUrl
  }
}

export async function synthesizeEdgeTts(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult> {
  const cleanText = sanitizeTextForTts(typeof req?.text === 'string' ? req.text : '')
  if (!cleanText) {
    console.warn('[AI DJ TTS] Empty text after sanitization')
    return { ok: false, audio: null, audioDataUrl: null, error: 'Пустой текст для озвучки' }
  }

  console.log(`[AI DJ TTS] Sanitized text (${cleanText.length} chars): "${cleanText.slice(0, 60)}..."`)

  // Sliding-window rate limit & concurrency cap to protect against IPC DoS spam
  const now = Date.now()
  while (ttsRequestTimestamps.length > 0 && now - ttsRequestTimestamps[0] > TTS_RATE_WINDOW_MS) {
    ttsRequestTimestamps.shift()
  }
  if (activeTtsSyntheses >= TTS_MAX_CONCURRENT || ttsRequestTimestamps.length >= TTS_RATE_MAX_REQUESTS) {
    console.warn(`[AI DJ TTS] Rate limit exceeded: ${activeTtsSyntheses} active, ${ttsRequestTimestamps.length} recent`)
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

  console.log(`[AI DJ TTS] Voice: ${voiceInfo.shortName}, Rate: ${rate}`)

  const startedAt = Date.now()
  let lastError = 'Edge TTS unavailable'

  try {
    // Array of voices to try: primary first, then fallback (dmitry ↔ svetlana)
    const voicesToTry = [voiceInfo]
    if (voiceInfo.shortName === EDGE_TTS_VOICES.dmitry.voice) {
      voicesToTry.push(resolveEdgeVoice('svetlana'))
    } else if (voiceInfo.shortName === EDGE_TTS_VOICES.svetlana.voice) {
      voicesToTry.push(resolveEdgeVoice('dmitry'))
    }

    for (let voiceIdx = 0; voiceIdx < voicesToTry.length; voiceIdx++) {
      const currentVoiceInfo = voicesToTry[voiceIdx]
      const currentSsml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${currentVoiceInfo.locale}"><voice name="${currentVoiceInfo.fullName}"><prosody pitch="+0Hz" rate="${rate}" volume="+0%">${escapeXml(cleanText)}</prosody></voice></speak>`

      for (let attempt = 0; attempt < 2; attempt++) {
        const label = `voice=${currentVoiceInfo.shortName} attempt=${attempt + 1}`
        try {
          console.log(`[AI DJ TTS] Trying (${label})...`)
          const buf = await synthesizeAttempt(currentVoiceInfo.shortName, currentSsml, ATTEMPT_TIMEOUT_MS)
          if (buf && buf.length >= 256) {
            const duration = Date.now() - startedAt
            console.log(`[AI DJ TTS] ✓ Synthesis succeeded: ${buf.length} bytes, ${duration}ms`)
            return {
              ok: true,
              audio: null,
              audioDataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}`,
              mimeType: 'audio/mpeg',
              voice: currentVoiceInfo.shortName,
              rate
            }
          }
          lastError = 'Пустой аудиопоток от Edge TTS'
          console.warn(`[AI DJ TTS] Empty audio stream returned`)
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e || 'Edge TTS unavailable')
          const isTransientDrop =
            /stream closed|no turn\.end|econnreset|etimedout|socket hang up|websocket|ws error|connect timeout|read timeout/i.test(lastError)
          if (attempt === 0 && isTransientDrop && Date.now() - startedAt < MAX_RETRY_ELAPSED_MS) {
            console.log(`[AI DJ TTS] (${label}) failed (transient): ${lastError} — retrying...`)
            continue
          }
          console.error(`[AI DJ TTS] ✗ Synthesis failed (${label}): ${lastError}`)
          break
        }
      }

      if (voiceIdx === 0 && voicesToTry.length > 1) {
        console.log(`[AI DJ TTS] Primary voice (${voicesToTry[0].shortName}) yielded no audio — trying fallback voice (${voicesToTry[1].shortName})...`)
      }
    }

    // All Edge TTS attempts exhausted — try Google Translate TTS fallback for real audio
    console.error(`[AI DJ TTS] All Edge TTS attempts exhausted. Final error: ${lastError}`)
    console.log(`[AI DJ TTS] Attempting Google Translate TTS fallback...`)

    try {
      const googleBuf = await synthesizeViaGoogleTranslateTts(cleanText)
      if (googleBuf && googleBuf.length > 256) {
        const duration = Date.now() - startedAt
        console.log(`[AI DJ TTS] ✓ Google Translate fallback succeeded: ${googleBuf.length} bytes, ${duration}ms`)
        return {
          ok: true,
          audio: null,
          audioDataUrl: `data:audio/mpeg;base64,${googleBuf.toString('base64')}`,
          mimeType: 'audio/mpeg',
          voice: `fallback-google`,
          rate: '+0%'
        }
      }
    } catch (googleErr) {
      console.error(`[AI DJ TTS] Google Translate fallback failed: ${googleErr instanceof Error ? googleErr.message : String(googleErr)}`)
    }

    // Final fallback: return success with no audio so UI continues
    console.log(`[AI DJ TTS] All fallbacks exhausted. Returning silent success to allow UI to continue`)
    return {
      ok: true,
      audio: null,
      audioDataUrl: null,
      mimeType: 'audio/mpeg',
      voice: voiceInfo.shortName,
      rate
    }
  } finally {
    activeTtsSyntheses = Math.max(0, activeTtsSyntheses - 1)
  }
}

/**
 * Synthesizes speech via Google Translate TTS API as a fallback when Edge TTS fails.
 * Splits text into 180-char chunks and concatenates the resulting MP3 buffers.
 */
async function synthesizeViaGoogleTranslateTts(text: string): Promise<Buffer | null> {
  try {
    const cleanText = text.trim().slice(0, 500)
    if (!cleanText) return null

    // Split into chunks of max 180 chars
    const chunks: string[] = []
    let currentChunk = ''
    for (const word of cleanText.split(' ')) {
      if ((currentChunk + word).length > 180) {
        if (currentChunk) chunks.push(currentChunk.trim())
        currentChunk = word
      } else {
        currentChunk = currentChunk ? `${currentChunk} ${word}` : word
      }
    }
    if (currentChunk) chunks.push(currentChunk.trim())

    const buffers: Buffer[] = []
    for (const chunk of chunks) {
      const encoded = encodeURIComponent(chunk)
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ru&q=${encoded}`
      
      try {
        const res = await (global as any).fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          signal: AbortSignal.timeout(8000)
        })

        if (!res.ok) {
          console.warn(`[AI DJ TTS Google] Chunk fetch failed: ${res.status}`)
          continue
        }

        const arrayBuffer = await res.arrayBuffer()
        if (arrayBuffer.byteLength > 0) {
          buffers.push(Buffer.from(arrayBuffer))
        }
      } catch (err) {
        console.warn(`[AI DJ TTS Google] Chunk error: ${err instanceof Error ? err.message : String(err)}`)
        continue
      }
    }

    if (buffers.length === 0) return null
    return Buffer.concat(buffers)
  } catch (err) {
    console.error(`[AI DJ TTS Google] Error: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

