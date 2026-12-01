import { parentPort, workerData } from 'worker_threads'
import { createRequire } from 'module'

interface WorkerConfig {
  modelKind: 'tone-ctc' | 'gigaam-ctc' | 'gigaam-transducer' | 'nemo-ctc' | 'transducer'
  vadPath: string
  tokensPath: string
  modelPath?: string
  encoderPath?: string
  decoderPath?: string
  joinerPath?: string
  numThreads?: number
}

type WorkerCommand =
  | { type: 'start'; maxDurationSec: number; silenceDurationSec: number }
  | { type: 'chunk'; samples: Float32Array; sampleRate: number }
  | { type: 'stop' }
  | { type: 'cancel' }
  | { type: 'dispose' }

interface SherpaVad {
  acceptWaveform(samples: Float32Array): void
  isDetected(): boolean
  isEmpty(): boolean
  front(enableExternalBuffer?: boolean): { samples: Float32Array; start?: number }
  pop(): void
  flush(): void
  reset(): void
}

interface SherpaOfflineStream {
  acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void
}

interface SherpaOfflineRecognizer {
  createStream(): SherpaOfflineStream
  decode(stream: SherpaOfflineStream): void
  getResult(stream: SherpaOfflineStream): { text?: string }
}

interface SherpaOnlineStream {
  acceptWaveform(input: { samples: Float32Array; sampleRate: number }): void
  inputFinished(): void
}

interface SherpaOnlineRecognizer {
  createStream(): SherpaOnlineStream
  isReady(stream: SherpaOnlineStream): boolean
  decode(stream: SherpaOnlineStream): void
  getResult(stream: SherpaOnlineStream): { text?: string }
}

const port = parentPort
if (!port) {
  throw new Error('sttWorker must run inside a Node worker_threads Worker')
}

const cfg = workerData as WorkerConfig
const nodeRequire = createRequire(__filename)

const SAMPLE_RATE = 16000
const VAD_WINDOW_SIZE = 512

let vad: SherpaVad | null = null
let offlineRecognizer: SherpaOfflineRecognizer | null = null
let onlineRecognizer: SherpaOnlineRecognizer | null = null

// Session state
let sessionActive = false
let maxSamples = SAMPLE_RATE * 12
let silenceSamplesTarget = Math.round(SAMPLE_RATE * 1.35)
let totalSamples = 0
let speechDetectedEver = false
let silenceSamplesAfterSpeech = 0
let vadPending = new Float32Array(0)
let pcmChunks: Float32Array[] = []
let pcmTotalLen = 0

function resetSessionBuffers(): void {
  totalSamples = 0
  speechDetectedEver = false
  silenceSamplesAfterSpeech = 0
  vadPending = new Float32Array(0)
  pcmChunks = []
  pcmTotalLen = 0
  try {
    vad?.reset()
  } catch {
    /* ignore */
  }
}

function downsample16kTo8k(samples: Float32Array): Float32Array {
  const outLen = Math.floor(samples.length / 2)
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    out[i] = (samples[i * 2] + samples[i * 2 + 1]) * 0.5
  }
  return out
}

function concatChunks(chunks: Float32Array[], totalLen: number): Float32Array {
  const out = new Float32Array(totalLen)
  let offset = 0
  for (const ch of chunks) {
    out.set(ch, offset)
    offset += ch.length
  }
  return out
}

function initModels(): void {
  // Lazy-require sherpa-onnx-node ONLY inside worker thread on first voice request
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sherpa = nodeRequire('sherpa-onnx-node') as any
  const threads = Math.max(1, Math.min(4, cfg.numThreads ?? 2))

  if (cfg.vadPath) {
    vad = new sherpa.Vad(
      {
        sileroVad: {
          model: cfg.vadPath,
          threshold: 0.45,
          minSpeechDuration: 0.2,
          minSilenceDuration: 0.45,
          maxSpeechDuration: 12,
          windowSize: VAD_WINDOW_SIZE
        },
        sampleRate: SAMPLE_RATE,
        numThreads: 1,
        provider: 'cpu',
        debug: 0
      },
      30
    )
  }

  if (cfg.modelKind === 'tone-ctc') {
    onlineRecognizer = new sherpa.OnlineRecognizer({
      featConfig: {
        sampleRate: 8000,
        featureDim: 80
      },
      modelConfig: {
        toneCtc: {
          model: cfg.modelPath
        },
        tokens: cfg.tokensPath,
        numThreads: threads,
        provider: 'cpu',
        debug: 0
      },
      decodingMethod: 'greedy_search',
      enableEndpoint: 0
    })
  } else if (cfg.modelKind === 'gigaam-ctc' || cfg.modelKind === 'nemo-ctc') {
    offlineRecognizer = new sherpa.OfflineRecognizer({
      featConfig: {
        sampleRate: SAMPLE_RATE,
        featureDim: 80
      },
      modelConfig: {
        nemoCtc: {
          model: cfg.modelPath
        },
        tokens: cfg.tokensPath,
        numThreads: threads,
        provider: 'cpu',
        debug: 0
      },
      decodingMethod: 'greedy_search'
    })
  } else {
    offlineRecognizer = new sherpa.OfflineRecognizer({
      featConfig: {
        sampleRate: SAMPLE_RATE,
        featureDim: 80
      },
      modelConfig: {
        transducer: {
          encoder: cfg.encoderPath,
          decoder: cfg.decoderPath,
          joiner: cfg.joinerPath
        },
        tokens: cfg.tokensPath,
        numThreads: threads,
        provider: 'cpu',
        debug: 0,
        ...(cfg.modelKind === 'gigaam-transducer' ? { modelType: 'nemo_transducer' } : {})
      },
      decodingMethod: 'greedy_search'
    })
  }
}

function decodeCollectedAudio(): string {
  let samplesToDecode: Float32Array | null = null

  if (vad) {
    try {
      vad.flush()
      const segments: Float32Array[] = []
      let segLen = 0
      while (!vad.isEmpty()) {
        // Pass enableExternalBuffer=false for Electron V8 memory cage compatibility
        const seg = vad.front(false)
        vad.pop()
        if (seg?.samples && seg.samples.length > 0) {
          const copy = new Float32Array(seg.samples)
          segments.push(copy)
          segLen += copy.length
        }
      }
      if (segLen > SAMPLE_RATE * 0.15) {
        samplesToDecode = concatChunks(segments, segLen)
      }
    } catch {
      /* fallback to raw PCM */
    }
  }

  if (!samplesToDecode && pcmTotalLen > SAMPLE_RATE * 0.15) {
    samplesToDecode = concatChunks(pcmChunks, pcmTotalLen)
  }

  if (!samplesToDecode || samplesToDecode.length < SAMPLE_RATE * 0.15) {
    return ''
  }

  if (onlineRecognizer) {
    const stream = onlineRecognizer.createStream()
    // T-One streaming CTC operates on 8 kHz audio; pad slight trailing silence for CTC flush
    const samples8k = downsample16kTo8k(samplesToDecode)
    const tailPad = new Float32Array(4800) // 0.6s trailing silence for T-One CTC
    stream.acceptWaveform({ samples: samples8k, sampleRate: 8000 })
    stream.acceptWaveform({ samples: tailPad, sampleRate: 8000 })
    stream.inputFinished()
    while (onlineRecognizer.isReady(stream)) {
      onlineRecognizer.decode(stream)
    }
    const res = onlineRecognizer.getResult(stream)
    return String(res?.text || '').trim()
  }

  if (offlineRecognizer) {
    const stream = offlineRecognizer.createStream()
    stream.acceptWaveform({ samples: samplesToDecode, sampleRate: SAMPLE_RATE })
    offlineRecognizer.decode(stream)
    const res = offlineRecognizer.getResult(stream)
    return String(res?.text || '').trim()
  }

  return ''
}

function finishSession(reason?: 'silence' | 'max_duration'): void {
  if (!sessionActive) return
  sessionActive = false
  const startedAt = Date.now()
  if (reason) {
    port!.postMessage({ type: 'auto_stop', reason })
  }
  try {
    const text = decodeCollectedAudio()
    port!.postMessage({ type: 'final', text, durationMs: Date.now() - startedAt })
  } catch (err) {
    port!.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Ошибка распознавания речи'
    })
  } finally {
    resetSessionBuffers()
  }
}

try {
  initModels()
  port.postMessage({ type: 'ready' })
} catch (err) {
  port.postMessage({
    type: 'init_error',
    message: err instanceof Error ? err.message : String(err || 'Не удалось загрузить sherpa-onnx модели')
  })
}

port.on('message', (msg: WorkerCommand) => {
  if (!msg || typeof msg !== 'object') return

  if (msg.type === 'start') {
    resetSessionBuffers()
    sessionActive = true
    maxSamples = Math.round(SAMPLE_RATE * Math.max(3, Math.min(15, msg.maxDurationSec || 12)))
    silenceSamplesTarget = Math.round(SAMPLE_RATE * Math.max(0.7, Math.min(3, msg.silenceDurationSec || 1.35)))
    return
  }

  if (msg.type === 'cancel') {
    sessionActive = false
    resetSessionBuffers()
    return
  }

  if (msg.type === 'stop') {
    finishSession()
    return
  }

  if (msg.type === 'dispose') {
    sessionActive = false
    resetSessionBuffers()
    vad = null
    offlineRecognizer = null
    onlineRecognizer = null
    process.exit(0)
  }

  if (msg.type === 'chunk') {
    if (!sessionActive) return
    const chunk = msg.samples instanceof Float32Array ? msg.samples : new Float32Array(msg.samples)
    if (!chunk.length) return

    pcmChunks.push(chunk)
    pcmTotalLen += chunk.length
    totalSamples += chunk.length

    if (vad) {
      // Feed exact 512-sample windows to Silero VAD
      const combined = new Float32Array(vadPending.length + chunk.length)
      combined.set(vadPending, 0)
      combined.set(chunk, vadPending.length)

      let offset = 0
      while (offset + VAD_WINDOW_SIZE <= combined.length) {
        const win = combined.subarray(offset, offset + VAD_WINDOW_SIZE)
        vad.acceptWaveform(win)
        const speakingNow = vad.isDetected()
        if (speakingNow) {
          if (!speechDetectedEver) {
            speechDetectedEver = true
            port.postMessage({ type: 'speech_start' })
          }
          silenceSamplesAfterSpeech = 0
        } else if (speechDetectedEver) {
          silenceSamplesAfterSpeech += VAD_WINDOW_SIZE
        }
        offset += VAD_WINDOW_SIZE
      }
      vadPending = combined.slice(offset)

      if (speechDetectedEver && silenceSamplesAfterSpeech >= silenceSamplesTarget) {
        finishSession('silence')
        return
      }
    }

    // Protective hard cap (~12 sec)
    if (totalSamples >= maxSamples) {
      finishSession('max_duration')
    }
  }
})
