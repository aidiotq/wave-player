import { setMicDucking } from '../audio'
import { setAgentLifecycleState, updateAgentState } from './agentBus'

const TARGET_SAMPLE_RATE = 16000
const PROTECTIVE_MAX_MS = 12_500
const WORKLET_PROCESSOR_CODE = `
class WavePcmCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs && inputs[0] && inputs[0][0];
    if (input && input.length > 0) {
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('wave-pcm-capture', WavePcmCaptureProcessor);
`

let micStream: MediaStream | null = null
let captureCtx: AudioContext | null = null
let workletNode: AudioWorkletNode | null = null
let legacyScriptNode: ScriptProcessorNode | null = null
let silentSinkGain: GainNode | null = null
let workletBlobUrl: string | null = null
let safetyTimer: ReturnType<typeof setTimeout> | undefined
let demoDuckTimer: ReturnType<typeof setTimeout> | undefined
let listening = false
let starting = false
let awaitingFinal = false
let sttEventUnsub: (() => void) | null = null
let onTranscriptHandler: ((text: string) => void) | null = null
let onVoiceErrorHandler: ((msg: string) => void) | null = null

function formatMicErrorRu(err: unknown): string {
  const name = err instanceof Error ? err.name : ''
  const msg = err instanceof Error ? err.message : String(err || '')
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /permission denied/i.test(msg)) {
    return 'Доступ к микрофону запрещён — разрешите доступ в настройках конфиденциальности Windows (Параметры → Конфиденциальность → Микрофон).'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /requested device not found/i.test(msg)) {
    return 'Микрофон не найден — проверьте, что устройство записи подключено и включено в Windows.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Микрофон занят другим приложением или не отвечает — закройте другие программы и попробуйте снова.'
  }
  if (name === 'AbortError' || /aborted/i.test(msg)) {
    return 'Запуск микрофона был прерван — попробуйте нажать ещё раз (проверьте доступ к микрофону в Windows).'
  }
  if (name === 'OverconstrainedError') {
    return 'Микрофон не поддерживает выбранные параметры записи — попробуйте другое устройство по умолчанию в Windows.'
  }
  return msg ? `Не удалось открыть микрофон: ${msg}` : 'Не удалось открыть микрофон'
}

function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === TARGET_SAMPLE_RATE) return input
  const ratio = inputRate / TARGET_SAMPLE_RATE
  const outLen = Math.max(1, Math.floor(input.length / ratio))
  const out = new Float32Array(outLen)
  let offsetResult = 0
  let offsetBuffer = 0
  while (offsetResult < outLen) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio))
    let accum = 0
    let count = 0
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i]
      count++
    }
    out[offsetResult] = count > 0 ? accum / count : 0
    offsetResult++
    offsetBuffer = nextOffsetBuffer
  }
  return out
}

function releaseMicHardware(): void {
  clearTimeout(safetyTimer)
  safetyTimer = undefined

  if (workletNode) {
    try {
      workletNode.port.onmessage = null
      workletNode.disconnect()
    } catch {
      /* ignore */
    }
    workletNode = null
  }
  if (legacyScriptNode) {
    try {
      legacyScriptNode.onaudioprocess = null
      legacyScriptNode.disconnect()
    } catch {
      /* ignore */
    }
    legacyScriptNode = null
  }
  if (silentSinkGain) {
    try {
      silentSinkGain.disconnect()
    } catch {
      /* ignore */
    }
    silentSinkGain = null
  }
  if (micStream) {
    for (const track of micStream.getTracks()) {
      try {
        track.stop()
      } catch {
        /* ignore */
      }
    }
    micStream = null
  }
  if (captureCtx) {
    const ctxToClose = captureCtx
    captureCtx = null
    void ctxToClose.close().catch(() => undefined)
  }
  if (workletBlobUrl) {
    URL.revokeObjectURL(workletBlobUrl)
    workletBlobUrl = null
  }
}

export function bindVoiceCaptureEvents(handlers: {
  onTranscript: (text: string) => void
  onError: (msg: string) => void
  onLoadedChange?: (loaded: boolean) => void
}): void {
  onTranscriptHandler = handlers.onTranscript
  onVoiceErrorHandler = handlers.onError

  if (sttEventUnsub) return
  sttEventUnsub = window.api.onAgentSttEvent((ev) => {
    if (ev.type === 'status') {
      handlers.onLoadedChange?.(ev.loaded)
      return
    }
    if (ev.type === 'auto_stop') {
      listening = false
      releaseMicHardware()
      setMicDucking(false)
      setAgentLifecycleState('thinking')
      return
    }
    if (ev.type === 'final') {
      listening = false
      awaitingFinal = false
      releaseMicHardware()
      setMicDucking(false)
      const text = (ev.text || '').trim()
      if (text) {
        updateAgentState({ lastTranscript: text, state: 'thinking' })
        onTranscriptHandler?.(text)
      } else {
        setAgentLifecycleState('idle')
        onVoiceErrorHandler?.('Речь не распознана — попробуйте сказать чуть громче')
      }
      return
    }
    if (ev.type === 'error') {
      listening = false
      awaitingFinal = false
      releaseMicHardware()
      setMicDucking(false)
      setAgentLifecycleState('idle')
      onVoiceErrorHandler?.(ev.message || 'Ошибка распознавания речи')
    }
  })
}

export function isVoiceListening(): boolean {
  return listening
}

export function isVoiceStarting(): boolean {
  return starting
}

export async function stopVoiceCapture(): Promise<void> {
  clearTimeout(demoDuckTimer)
  demoDuckTimer = undefined
  if (starting || !listening) return
  listening = false
  releaseMicHardware()
  setMicDucking(false)
  if (awaitingFinal) {
    setAgentLifecycleState('thinking')
    await window.api.agentSttStop().catch(() => undefined)
  } else {
    setAgentLifecycleState('idle')
  }
}

export async function cancelVoiceCapture(): Promise<void> {
  clearTimeout(demoDuckTimer)
  demoDuckTimer = undefined
  listening = false
  awaitingFinal = false
  releaseMicHardware()
  setMicDucking(false)
  setAgentLifecycleState('idle')
  await window.api.agentSttCancel().catch(() => undefined)
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('API микрофона недоступно в текущей среде')
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    })
  } catch (err) {
    // Some Windows drivers reject specific constraints with OverconstrainedError/AbortError — retry with plain { audio: true }
    const name = err instanceof Error ? err.name : ''
    if (name === 'OverconstrainedError' || name === 'AbortError') {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    }
    throw err
  }
}

/**
 * Starts smooth Audio Ducking + lazy sherpa-onnx STT + 16 kHz mono mic capture.
 * Protected against parallel/re-entrant triggers (ignores duplicate triggers while initializing).
 */
export async function startVoiceCapture(): Promise<{ ok: boolean; error?: string }> {
  // Ignore duplicate triggers while getUserMedia / STT worker is initializing
  if (starting) {
    return { ok: true }
  }
  if (listening) {
    await stopVoiceCapture()
    return { ok: true }
  }

  starting = true
  clearTimeout(demoDuckTimer)
  demoDuckTimer = undefined

  try {
    // Smoothly duck music immediately on hotkey/mic press without altering saved volume
    setMicDucking(true)
    setAgentLifecycleState('listening')

    const sttStart = await window.api.agentSttStart()
    if (!sttStart.ok) {
      // Brief smooth ducking feedback then restore cleanly to original volume
      demoDuckTimer = setTimeout(() => {
        demoDuckTimer = undefined
        setMicDucking(false)
        setAgentLifecycleState('idle')
      }, 900)
      return {
        ok: false,
        error:
          sttStart.error ||
          'Голосовые ONNX-модели ещё не установлены. Текстовый чат работает полностью — откройте Настройки → Агент Волна.'
      }
    }

    micStream = await acquireMicrophoneStream()

    captureCtx = new AudioContext()
    if (captureCtx.state === 'suspended') {
      await captureCtx.resume()
    }
    const source = captureCtx.createMediaStreamSource(micStream)
    const actualRate = captureCtx.sampleRate

    const sendPcm = (chunk: Float32Array): void => {
      if (!listening) return
      const pcm16k = downsampleTo16k(chunk, actualRate)
      if (pcm16k.length > 0) {
        window.api.agentSttChunk(pcm16k, TARGET_SAMPLE_RATE)
      }
    }

    // Try AudioWorklet first; if CSP or Electron blocks Blob worklets, fall back cleanly to ScriptProcessorNode
    let attachedWorklet = false
    if (captureCtx.audioWorklet) {
      try {
        workletBlobUrl = URL.createObjectURL(
          new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' })
        )
        await captureCtx.audioWorklet.addModule(workletBlobUrl)
        workletNode = new AudioWorkletNode(captureCtx, 'wave-pcm-capture')
        workletNode.port.onmessage = (e) => {
          if (e.data instanceof Float32Array) sendPcm(e.data)
        }
        source.connect(workletNode)
        attachedWorklet = true
      } catch {
        if (workletBlobUrl) {
          URL.revokeObjectURL(workletBlobUrl)
          workletBlobUrl = null
        }
        workletNode = null
      }
    }

    if (!attachedWorklet) {
      legacyScriptNode = captureCtx.createScriptProcessor(2048, 1, 1)
      legacyScriptNode.onaudioprocess = (ev) => {
        const data = ev.inputBuffer.getChannelData(0)
        sendPcm(new Float32Array(data))
      }
      // Route through zero-gain node so Chromium pumps audio frames without echoing mic to speakers
      silentSinkGain = captureCtx.createGain()
      silentSinkGain.gain.value = 0
      source.connect(legacyScriptNode)
      legacyScriptNode.connect(silentSinkGain)
      silentSinkGain.connect(captureCtx.destination)
    }

    listening = true
    awaitingFinal = true

    // Protective timeout cap (12.5s) in case VAD silence wasn't triggered
    safetyTimer = setTimeout(() => {
      void stopVoiceCapture()
    }, PROTECTIVE_MAX_MS)

    return { ok: true }
  } catch (err) {
    await cancelVoiceCapture()
    return { ok: false, error: formatMicErrorRu(err) }
  } finally {
    starting = false
  }
}
