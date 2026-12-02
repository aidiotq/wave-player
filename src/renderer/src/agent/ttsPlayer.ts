import type { AgentEmotion, VoiceCueKey, VoicePackPreset } from '../../../shared/agent/types'
import { emotionToChatVoiceCue } from '../../../shared/agent/voicePackManifest'
import type { AppSettings } from '../../../shared/types'
import { setMicDucking } from '../audio'
import {
  getAgentStateSnapshot,
  registerAgentReplyInterceptor,
  setAgentLifecycleState,
  updateAgentState
} from './agentBus'
import { isVoiceListening, isVoiceStarting } from './voiceCapture'

interface QueuedCue {
  emotion: AgentEmotion
  voiceCueKey: VoiceCueKey
  force?: boolean
  controls?: {
    setSpeaking: (speaking: boolean) => void
    setEmotion: (emotion: AgentEmotion) => void
  }
  onSettled?: (outcome: SpeakNowOutcome) => void
}

export interface SpeakNowOutcome {
  ok: boolean
  cueKey?: VoiceCueKey
  preset?: VoicePackPreset
  filename?: string
  skippedSilently?: boolean
  error?: string
}

type SinkAwareContext = AudioContext & { setSinkId?: (id: string) => Promise<void> }

let voiceCtx: AudioContext | null = null
let voiceGain: GainNode | null = null
let voiceAnalyser: AnalyserNode | null = null
let appliedSinkId = 'default'
let activeSource: AudioBufferSourceNode | null = null
let activeSafetyTimer: ReturnType<typeof setTimeout> | undefined
let idleSuspendTimer: ReturnType<typeof setTimeout> | undefined
let playbackToken = 0
let processingQueue = false
let speakingNow = false
let interceptorUnsub: (() => void) | null = null
let settingsGetter: (() => AppSettings) | null = null
const cueQueue: QueuedCue[] = []

function clearIdleSuspendTimer(): void {
  if (idleSuspendTimer) {
    clearTimeout(idleSuspendTimer)
    idleSuspendTimer = undefined
  }
}

function scheduleSuspendVoiceCtx(): void {
  clearIdleSuspendTimer()
  idleSuspendTimer = setTimeout(() => {
    idleSuspendTimer = undefined
    if (speakingNow || activeSource || cueQueue.length > 0) return
    if (voiceCtx && voiceCtx.state === 'running') {
      void voiceCtx.suspend().catch(() => undefined)
    }
  }, 1500)
}

function ensureVoiceAudioGraph(
  volume: number,
  outputDeviceId?: string
): {
  ctx: AudioContext
  input: AudioNode
  analyser: AnalyserNode
} {
  clearIdleSuspendTimer()

  if (!voiceCtx || voiceCtx.state === 'closed') {
    voiceCtx = new AudioContext()

    voiceGain = voiceCtx.createGain()
    voiceGain.gain.value = 0.9

    voiceAnalyser = voiceCtx.createAnalyser()
    voiceAnalyser.fftSize = 256
    voiceAnalyser.smoothingTimeConstant = 0.55

    voiceGain.connect(voiceAnalyser)
    voiceAnalyser.connect(voiceCtx.destination)
    appliedSinkId = 'default'
  }

  const safeVol = Math.max(0.05, Math.min(1, Number(volume) || 0.9))
  voiceGain?.gain.setTargetAtTime(safeVol, voiceCtx.currentTime, 0.015)

  const desiredSink = (outputDeviceId || '').trim() || 'default'
  if (desiredSink !== appliedSinkId) {
    const sinkCtx = voiceCtx as SinkAwareContext
    if (typeof sinkCtx.setSinkId === 'function') {
      appliedSinkId = desiredSink
      const sinkArg = desiredSink === 'default' ? '' : desiredSink
      void sinkCtx.setSinkId(sinkArg).catch(() => {
        appliedSinkId = 'default'
      })
    }
  }

  return { ctx: voiceCtx, input: voiceGain!, analyser: voiceAnalyser! }
}

/**
 * Exposes the active Web Audio AnalyserNode for zero-allocation SVG lip-sync in AgentAvatar.
 */
export function getTtsAnalyserNode(): AnalyserNode | null {
  return voiceAnalyser
}

export function isTtsSpeaking(): boolean {
  return speakingNow
}

function stopActiveSourceNode(): void {
  clearTimeout(activeSafetyTimer)
  activeSafetyTimer = undefined
  const src = activeSource
  activeSource = null
  if (src) {
    src.onended = null
    try {
      src.stop()
    } catch {
      /* already stopped */
    }
    try {
      src.disconnect()
    } catch {
      /* ignore */
    }
  }
}

function releaseDuckingIfSafe(): void {
  if (!isVoiceListening() && !isVoiceStarting()) {
    setMicDucking(false)
  }
}

/**
 * Immediately cancels active voice-pack playback, clears pending queue, restores music volume, and returns to idle.
 */
export function stopSpeaking(): void {
  playbackToken++
  while (cueQueue.length > 0) {
    const dropped = cueQueue.shift()
    dropped?.onSettled?.({ ok: false, skippedSilently: true, error: 'Остановлено' })
  }
  stopActiveSourceNode()
  const wasSpeaking = speakingNow
  speakingNow = false
  if (wasSpeaking) {
    releaseDuckingIfSafe()
  }
  scheduleSuspendVoiceCtx()
  const cur = getAgentStateSnapshot().state
  if (cur === 'speaking') {
    setAgentLifecycleState('idle')
  }
}

function toArrayBuffer(raw: unknown): ArrayBuffer | null {
  if (!raw) return null
  if (raw instanceof ArrayBuffer) {
    return raw.byteLength > 0 ? raw.slice(0) : null
  }
  if (ArrayBuffer.isView(raw)) {
    if (raw.byteLength === 0) return null
    const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
    const copy = new Uint8Array(u8.byteLength)
    copy.set(u8)
    return copy.buffer
  }
  return null
}

async function playAudioBuffer(
  ctx: AudioContext,
  input: AudioNode,
  audioBuf: AudioBuffer,
  token: number
): Promise<void> {
  if (token !== playbackToken || audioBuf.length === 0) return

  const src = ctx.createBufferSource()
  src.buffer = audioBuf
  src.connect(input)
  activeSource = src

  const expectedMs = Math.ceil(audioBuf.duration * 1000)

  await new Promise<void>((resolve) => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(activeSafetyTimer)
      activeSafetyTimer = undefined
      if (activeSource === src) activeSource = null
      try {
        src.disconnect()
      } catch {
        /* ignore */
      }
      resolve()
    }

    src.onended = finish
    activeSafetyTimer = setTimeout(finish, expectedMs + 1500)

    try {
      src.start(0)
    } catch {
      finish()
    }
  })
}

async function drainCueQueue(): Promise<void> {
  if (processingQueue) return
  processingQueue = true

  try {
    while (cueQueue.length > 0) {
      const item = cueQueue.shift()!
      const token = playbackToken
      const settings = settingsGetter?.()

      if (!item.force && settings && !settings.agentVoiceEnabled) {
        if (getAgentStateSnapshot().state === 'thinking') {
          setAgentLifecycleState('idle')
        }
        item.onSettled?.({ ok: false, skippedSilently: true })
        continue
      }

      if (isVoiceListening() || isVoiceStarting()) {
        item.onSettled?.({ ok: false, skippedSilently: true })
        continue
      }

      const persona = settings?.agentPersona ?? 'cute_anime'
      const volume = settings?.agentVoiceVolume ?? 0.9

      let res
      try {
        res = await window.api.agentTtsSynthesize({
          voiceCueKey: item.voiceCueKey,
          emotion: item.emotion,
          persona
        })
      } catch {
        res = { ok: false as const, error: 'Ошибка IPC при загрузке озвучки' }
      }

      if (token !== playbackToken || isVoiceListening() || isVoiceStarting()) {
        item.onSettled?.({ ok: false, skippedSilently: true })
        break
      }

      const encodedBuf = toArrayBuffer(res?.audioBuffer)
      if (!res?.ok || !encodedBuf) {
        if (getAgentStateSnapshot().state === 'thinking') {
          setAgentLifecycleState('idle')
        }
        item.onSettled?.({
          ok: false,
          cueKey: res?.cueKey ?? item.voiceCueKey,
          skippedSilently: Boolean(res?.skippedSilently),
          error: res?.error
        })
        continue
      }

      const { ctx, input } = ensureVoiceAudioGraph(volume, settings?.audioOutputDeviceId)

      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      if (token !== playbackToken || isVoiceListening() || isVoiceStarting()) {
        item.onSettled?.({ ok: false, skippedSilently: true })
        break
      }

      let audioBuf: AudioBuffer | null = null
      try {
        audioBuf = await ctx.decodeAudioData(encodedBuf.slice(0))
      } catch {
        audioBuf = null
      }

      if (token !== playbackToken || !audioBuf || audioBuf.length === 0) {
        if (getAgentStateSnapshot().state === 'thinking') {
          setAgentLifecycleState('idle')
        }
        item.onSettled?.({ ok: false, error: 'Не удалось декодировать аудиофайл озвучки' })
        continue
      }

      speakingNow = true
      setMicDucking(true)
      if (item.controls) {
        item.controls.setEmotion(item.emotion)
        item.controls.setSpeaking(true)
      } else {
        updateAgentState({ emotion: item.emotion, state: 'speaking' })
      }

      await playAudioBuffer(ctx, input, audioBuf, token)
      item.onSettled?.({
        ok: true,
        cueKey: res.cueKey ?? item.voiceCueKey,
        preset: res.preset,
        filename: res.filename
      })

      if (token !== playbackToken) {
        break
      }
    }
  } finally {
    processingQueue = false
    const wasSpeaking = speakingNow
    speakingNow = false
    if (wasSpeaking) {
      releaseDuckingIfSafe()
    }
    scheduleSuspendVoiceCtx()
    const curState = getAgentStateSnapshot().state
    if (curState === 'speaking' || curState === 'thinking') {
      setAgentLifecycleState('idle')
    }
  }
}

/**
 * Registers the Agent Wave built-in offline anime voice-pack interceptor on `agentBus.ts`.
 * Idempotent: safe to call once during store initialization.
 */
export function initAgentTtsInterceptor(getSettings: () => AppSettings): void {
  settingsGetter = getSettings
  if (interceptorUnsub) return

  interceptorUnsub = registerAgentReplyInterceptor((event, controls) => {
    const settings = settingsGetter?.()
    if (!settings?.agentVoiceEnabled) {
      if (getAgentStateSnapshot().state === 'thinking') {
        controls.setSpeaking(false)
      }
      return
    }
    if (isVoiceListening() || isVoiceStarting()) {
      return
    }

    const voiceCueKey = event.voiceCueKey ?? emotionToChatVoiceCue(event.emotion)
    // Cancel previous cue immediately so rapid replies never pile up
    stopSpeaking()
    cueQueue.push({
      emotion: event.emotion,
      voiceCueKey,
      controls
    })
    void drainCueQueue()
  })
}

/**
 * Plays a specific voice-pack cue immediately (cancelling current speech first).
 * Used for the «Проверить голос» button (`greeting`).
 */
export async function speakAgentCueNow(
  voiceCueKey: VoiceCueKey,
  emotion: AgentEmotion = 'happy',
  opts?: { force?: boolean }
): Promise<SpeakNowOutcome> {
  stopSpeaking()
  let outcome: SpeakNowOutcome = { ok: false, skippedSilently: true }
  cueQueue.push({
    emotion,
    voiceCueKey,
    force: opts?.force,
    onSettled: (res) => {
      outcome = res
    }
  })
  await drainCueQueue()
  return outcome
}
