import type { AudioEffectsState, AutoGainLevel, DjSpeechResponse, Track } from '../../shared/types'

const deckA = new Audio()
const deckB = new Audio()
for (const el of [deckA, deckB]) {
  el.crossOrigin = 'anonymous'
  el.preload = 'auto'
}

export const decks = [deckA, deckB] as const
let activeIdx: 0 | 1 = 0

import { EQ_FREQS } from './equalizer'
export { EQ_LABELS, EQ_PRESETS } from './equalizer'

export const DEFAULT_AUDIO_EFFECTS: AudioEffectsState = {
  slowedReverb: false,
  nightcore: false,
  audio8d: false
}

const TARGET_DBFS: Record<AutoGainLevel, number> = {
  quiet: -18, // calm background
  standard: -14, // streaming reference (~ -14 dBFS)
  loud: -11 // energetic / punchy
}
const NOISE_GATE_DBFS = -45 // hold gain during silence / quiet intros
const MIN_NORMALIZE_GAIN = 0.45
const MAX_NORMALIZE_GAIN = 1.65
const NORMALIZE_INTERVAL_MS = 300
const NORMALIZE_TIME_CONSTANT = 0.5

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let rmsAnalyser: AnalyserNode | null = null
let normalizeGain: GainNode | null = null
let dryGain: GainNode | null = null
let wetGain: GainNode | null = null
let reverbConvolver: ConvolverNode | null = null
let reverbConnected = false
let panner8d: StereoPannerNode | null = null
let lfo8d: OscillatorNode | null = null
let lfo8dDepth: GainNode | null = null
let lfo8dConnected = false
let safetyLimiter: DynamicsCompressorNode | null = null
let musicDuckGain: GainNode | null = null
let momentFadeGain: GainNode | null = null
let masterGainNode: GainNode | null = null
let djHighpass: BiquadFilterNode | null = null
let djCompressor: DynamicsCompressorNode | null = null
let djVoiceGain: GainNode | null = null
let activeDjSource: AudioBufferSourceNode | null = null
let djPlayToken = 0
let filters: BiquadFilterNode[] = []
let deckGains: GainNode[] = []
let connected = false

let pendingGains: number[] = new Array(EQ_FREQS.length).fill(0)
let masterVolume = 0.8
let sleepMultiplier = 1
let musicDucked = false
let micDucked = false
let agentTtsDucked = false
let currentSinkId = 'default'
let fadeCleanup: ReturnType<typeof setTimeout> | undefined
let fallbackDuckTimer: ReturnType<typeof setInterval> | undefined
let fallbackDuckGain = 1
let momentFadeTimer: ReturnType<typeof setTimeout> | undefined
let momentFadeRestoreTimer: ReturnType<typeof setTimeout> | undefined
let djFallbackTimer: ReturnType<typeof setTimeout> | undefined
let idleSuspendTimer: ReturnType<typeof setTimeout> | undefined

const DUCK_TARGET_GAIN = 0.22 // Smoothly duck music to 22% during live DJ speech
const MIC_DUCK_TARGET_GAIN = 0.18 // Smoothly duck music to 18% while microphone is listening
const DUCK_DOWN_SEC = 0.25 // 250 ms smooth fade down
const DUCK_UP_SEC = 0.45 // 450 ms smooth restore

let effectsState: AudioEffectsState = { ...DEFAULT_AUDIO_EFFECTS }
let autoGainEnabled = true
let autoGainLevel: AutoGainLevel = 'standard'
let normalizeTimer: ReturnType<typeof setInterval> | undefined
let rmsBuffer: Float32Array | null = null
let smoothedRmsDb = TARGET_DBFS.standard

type SinkAware = { setSinkId?: (id: string) => Promise<void> }
type PitchAwareAudio = HTMLAudioElement & {
  preservesPitch?: boolean
  mozPreservesPitch?: boolean
  webkitPreservesPitch?: boolean
}

function applyDeckPlaybackRate(el: HTMLAudioElement): void {
  const rate = effectsState.slowedReverb ? 0.85 : effectsState.nightcore ? 1.22 : 1.0
  const keepPitch = !effectsState.slowedReverb && !effectsState.nightcore
  const p = el as PitchAwareAudio
  p.preservesPitch = keepPitch
  p.mozPreservesPitch = keepPitch
  p.webkitPreservesPitch = keepPitch
  el.defaultPlaybackRate = rate
  el.playbackRate = rate
}

// Re-apply pitch/rate, manage AudioContext idle suspension, and log detailed MediaError diagnostics
const MEDIA_ERR_NAMES: Record<number, string> = {
  1: 'MEDIA_ERR_ABORTED',
  2: 'MEDIA_ERR_NETWORK',
  3: 'MEDIA_ERR_DECODE',
  4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
}
for (const el of decks) {
  el.addEventListener('loadedmetadata', () => applyDeckPlaybackRate(el))
  el.addEventListener('play', () => {
    applyDeckPlaybackRate(el)
    resumeAudioForPlayback()
  })
  el.addEventListener('playing', () => resumeAudioForPlayback())
  el.addEventListener('pause', () => scheduleSuspendAudioIfIdle())
  el.addEventListener('ended', () => scheduleSuspendAudioIfIdle())
  el.addEventListener('error', () => {
    if (!el.currentSrc && !el.src) return
    const err = el.error
    const code = err?.code ?? 0
    const codeName = err ? (MEDIA_ERR_NAMES[err.code] ?? 'UNKNOWN') : 'NONE'
    const src = el.currentSrc || el.src
    const isForbiddenDirectDeezer = /(?:deezer\.com|dzcdn\.net)/i.test(src)
    console.error(
      `[Wave Audio] HTMLAudioElement error: mediaError.code=${code} (${codeName}) networkState=${el.networkState} readyState=${el.readyState} src=${src}${isForbiddenDirectDeezer ? ' [FORBIDDEN_DIRECT_DEEZER_URL]' : ''}`,
      {
        code,
        codeName,
        message: err?.message || '',
        src,
        networkState: el.networkState,
        readyState: el.readyState
      }
    )
  })
}

/** Synthesizes a warm, low-pass damped stereo hall Impulse Response for ConvolverNode reverb. */
function createReverbImpulse(audioCtx: AudioContext, durationSec = 2.6, decay = 2.5): AudioBuffer {
  const rate = audioCtx.sampleRate
  const length = Math.floor(rate * durationSec)
  const preDelaySamples = Math.floor(rate * 0.018)
  const buffer = audioCtx.createBuffer(2, length, rate)

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    let lp = 0
    // Deterministic subtle seed per channel for lush stereo decorrelation
    let seed = ch === 0 ? 1234567 : 7654321
    for (let i = 0; i < length; i++) {
      if (i < preDelaySamples) {
        data[i] = 0
        continue
      }
      seed = (seed * 1664525 + 1013904223) >>> 0
      const white = (seed / 0xffffffff) * 2 - 1
      const progress = (i - preDelaySamples) / (length - preDelaySamples)
      const env = Math.pow(1 - progress, decay)
      // Progressive low-pass damping so tail sounds warm and silky (never metallic fizz)
      const alpha = 0.08 + 0.34 * (1 - progress)
      lp += alpha * (white - lp)
      data[i] = lp * env * 0.85
    }
  }
  return buffer
}

function computeDjVoiceGain(vol: number): number {
  if (vol <= 0.001) return 0
  return Math.max(0.45, Math.min(1.05, vol * 1.15))
}

function getEffectiveDuckTarget(): number {
  if (micDucked) return MIC_DUCK_TARGET_GAIN
  if (agentTtsDucked || musicDucked) return DUCK_TARGET_GAIN
  return 1.0
}

function applyEffectiveVolume(timeConstant = 0.018): void {
  const v = Math.max(0, Math.min(1, masterVolume * sleepMultiplier))
  if (connected && ctx && masterGainNode) {
    // Keep HTMLAudioElement at unity so pre-EQ/pre-master AGC measures true track loudness
    deckA.volume = 1
    deckB.volume = 1
    const now = ctx.currentTime
    masterGainNode.gain.setTargetAtTime(v, now, timeConstant)
    if (djVoiceGain) {
      djVoiceGain.gain.setTargetAtTime(computeDjVoiceGain(masterVolume), now, 0.02)
    }
  } else {
    const fallbackV = Math.max(0, Math.min(1, v * fallbackDuckGain))
    deckA.volume = fallbackV
    deckB.volume = fallbackV
  }
}

function applyEffectsToGraph(): void {
  for (const el of decks) applyDeckPlaybackRate(el)
  if (!ctx || !dryGain || !wetGain || !lfo8dDepth || !panner8d) return

  const eqOut = filters[filters.length - 1]
  const needReverb = Boolean(effectsState.slowedReverb || effectsState.audio8d)
  if (eqOut && reverbConvolver) {
    if (needReverb && !reverbConnected) {
      if (!reverbConvolver.buffer) {
        reverbConvolver.buffer = createReverbImpulse(ctx)
      }
      eqOut.connect(reverbConvolver)
      reverbConvolver.connect(wetGain)
      reverbConnected = true
    } else if (!needReverb && reverbConnected) {
      try {
        eqOut.disconnect(reverbConvolver)
      } catch {
        /* ignore */
      }
      try {
        reverbConvolver.disconnect(wetGain)
      } catch {
        /* ignore */
      }
      reverbConnected = false
    }
  }

  const now = ctx.currentTime
  const reverbWet = effectsState.slowedReverb ? 0.42 : effectsState.audio8d ? 0.22 : 0.0
  const reverbDry = effectsState.slowedReverb ? 0.82 : effectsState.audio8d ? 0.9 : 1.0

  dryGain.gain.setTargetAtTime(reverbDry, now, 0.08)
  wetGain.gain.setTargetAtTime(reverbWet, now, 0.08)

  if (effectsState.audio8d) {
    if (!lfo8dConnected) {
      lfo8dDepth.connect(panner8d.pan)
      lfo8dConnected = true
    }
    lfo8dDepth.gain.setTargetAtTime(0.88, now, 0.25)
  } else {
    lfo8dDepth.gain.setTargetAtTime(0, now, 0.12)
    panner8d.pan.setTargetAtTime(0, now, 0.12)
    if (lfo8dConnected) {
      try {
        lfo8dDepth.disconnect(panner8d.pan)
      } catch {
        /* ignore */
      }
      lfo8dConnected = false
    }
  }
}

function applySafetyLimiterConfig(): void {
  if (!ctx || !safetyLimiter) return
  const now = ctx.currentTime
  // Gentle anti-clipping safety limiter ONLY (no aggressive compression / pumping)
  safetyLimiter.threshold.setValueAtTime(-1.5, now)
  safetyLimiter.knee.setValueAtTime(6, now)
  safetyLimiter.ratio.setValueAtTime(12, now)
  safetyLimiter.attack.setValueAtTime(0.003, now)
  safetyLimiter.release.setValueAtTime(0.15, now)
}

function syncNormalizeBypass(): void {
  if (!ctx || !normalizeGain) return
  if (!autoGainEnabled) {
    const now = ctx.currentTime
    normalizeGain.gain.cancelScheduledValues(now)
    normalizeGain.gain.setTargetAtTime(1.0, now, 0.25)
  }
}

function resetNormalizeForNewTrack(): void {
  smoothedRmsDb = TARGET_DBFS[autoGainLevel]
  if (ctx && normalizeGain) {
    const now = ctx.currentTime
    normalizeGain.gain.cancelScheduledValues(now)
    normalizeGain.gain.setTargetAtTime(1.0, now, NORMALIZE_TIME_CONSTANT)
  }
}

function stopNormalizeLoop(): void {
  if (normalizeTimer) {
    clearInterval(normalizeTimer)
    normalizeTimer = undefined
  }
}

function isAnyAudioActive(): boolean {
  if (activeDjSource) return true
  return decks.some((d) => !d.paused && !d.ended && Boolean(d.src))
}

export function resumeAudioForPlayback(): void {
  clearTimeout(idleSuspendTimer)
  idleSuspendTimer = undefined
  if (ctx && ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (connected && autoGainEnabled && isAnyAudioActive()) {
          startNormalizeLoop()
        }
      })
      .catch(() => undefined)
  } else if (connected && autoGainEnabled) {
    startNormalizeLoop()
  }
}

/** Pauses both decks and clears any in-flight crossfade cleanup (so outgoing deck never plays on). */
export function pauseAllDecks(): void {
  clearTimeout(fadeCleanup)
  fadeCleanup = undefined
  for (const el of decks) {
    if (!el.paused) el.pause()
  }
}

export function scheduleSuspendAudioIfIdle(): void {
  clearTimeout(idleSuspendTimer)
  idleSuspendTimer = setTimeout(() => {
    idleSuspendTimer = undefined
    if (isAnyAudioActive()) return
    stopNormalizeLoop()
    if (ctx && ctx.state === 'running') {
      void ctx.suspend().catch(() => undefined)
    }
  }, 250)
}

function startNormalizeLoop(): void {
  if (normalizeTimer || !autoGainEnabled) return
  normalizeTimer = setInterval(() => {
    if (!ctx || ctx.state !== 'running' || !rmsAnalyser || !normalizeGain || !autoGainEnabled) {
      stopNormalizeLoop()
      return
    }
    const active = decks[activeIdx]
    if (active.paused || active.ended || active.readyState < 2) {
      if (!isAnyAudioActive()) stopNormalizeLoop()
      return
    }

    if (!rmsBuffer || rmsBuffer.length !== rmsAnalyser.fftSize) {
      rmsBuffer = new Float32Array(rmsAnalyser.fftSize)
    }
    rmsAnalyser.getFloatTimeDomainData(rmsBuffer)
    let sumSq = 0
    for (let i = 0; i < rmsBuffer.length; i++) {
      const s = rmsBuffer[i]
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / rmsBuffer.length)
    const rmsDb = rms > 1e-7 ? 20 * Math.log10(rms) : -120

    // Silence / quiet-intro noise gate (-45 dBFS): keep current gain instead of pumping up quiet intros
    if (rmsDb < NOISE_GATE_DBFS) return

    // Exponentially smooth RMS in dB domain for musical, pumping-free loudness tracking
    smoothedRmsDb = smoothedRmsDb * 0.82 + rmsDb * 0.18
    const targetDb = TARGET_DBFS[autoGainLevel]
    const rawGain = Math.pow(10, (targetDb - smoothedRmsDb) / 20)
    const targetGain = Math.max(MIN_NORMALIZE_GAIN, Math.min(MAX_NORMALIZE_GAIN, rawGain))

    normalizeGain.gain.setTargetAtTime(targetGain, ctx.currentTime, NORMALIZE_TIME_CONSTANT)
  }, NORMALIZE_INTERVAL_MS)
}

export function setAudioEffects(next: AudioEffectsState): void {
  effectsState = {
    slowedReverb: Boolean(next.slowedReverb),
    nightcore: Boolean(next.nightcore && !next.slowedReverb),
    audio8d: Boolean(next.audio8d)
  }
  applyEffectsToGraph()
}

export function setAutoGainConfig(enabled: boolean, level: AutoGainLevel): void {
  const prevLevel = autoGainLevel
  const wasEnabled = autoGainEnabled
  autoGainEnabled = enabled
  autoGainLevel = level
  if (prevLevel !== level || (!wasEnabled && enabled)) {
    smoothedRmsDb = TARGET_DBFS[level]
  }
  applySafetyLimiterConfig()
  syncNormalizeBypass()
  if (enabled && isAnyAudioActive()) {
    startNormalizeLoop()
  } else if (!enabled) {
    stopNormalizeLoop()
  }
}

export async function enumerateAudioOutputDevices(): Promise<MediaDeviceInfo[]> {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    const list = await navigator.mediaDevices.enumerateDevices()
    return list.filter((d) => d.kind === 'audiooutput')
  } catch {
    return []
  }
}

async function applySinkToTarget(target: SinkAware | null, rawId: string): Promise<boolean> {
  if (!target || typeof target.setSinkId !== 'function') return false
  const sinkArg = !rawId || rawId === 'default' ? '' : rawId
  try {
    await target.setSinkId(sinkArg)
    return true
  } catch {
    if (sinkArg === '') {
      try {
        await target.setSinkId('default')
        return true
      } catch {
        return false
      }
    }
    return false
  }
}

export async function setAudioOutputDevice(
  deviceId: string
): Promise<{ appliedId: string; fellBackToDefault: boolean }> {
  const requested = (deviceId || '').trim() || 'default'
  let targetId = requested
  let fellBackToDefault = false

  if (targetId !== 'default') {
    const outputs = await enumerateAudioOutputDevices()
    if (outputs.length > 0 && !outputs.some((d) => d.deviceId === targetId)) {
      targetId = 'default'
      fellBackToDefault = true
    }
  }

  const applyAll = async (id: string): Promise<boolean> => {
    let anySucceeded = false
    if (ctx && (await applySinkToTarget(ctx as unknown as SinkAware, id))) {
      anySucceeded = true
    }
    for (const el of decks) {
      if (await applySinkToTarget(el as unknown as SinkAware, id)) {
        anySucceeded = true
      }
    }
    return anySucceeded
  }

  const ok = await applyAll(targetId)
  if (!ok && targetId !== 'default') {
    targetId = 'default'
    fellBackToDefault = true
    await applyAll('default')
  }

  currentSinkId = targetId
  return { appliedId: targetId, fellBackToDefault }
}

export function setSleepFadeMultiplier(mult: number): void {
  sleepMultiplier = Math.max(0, Math.min(1, mult))
  applyEffectiveVolume()
}

function applyDuckRamp(): void {
  const target = getEffectiveDuckTarget()
  const isDuckingDown = target < 0.99
  if (connected && ctx && musicDuckGain) {
    clearInterval(fallbackDuckTimer)
    fallbackDuckTimer = undefined
    fallbackDuckGain = target
    const now = ctx.currentTime
    const param = musicDuckGain.gain
    const curVal = Number.isFinite(param.value) ? param.value : isDuckingDown ? 1.0 : target
    param.cancelScheduledValues(now)
    param.setValueAtTime(curVal, now)
    param.linearRampToValueAtTime(target, now + (isDuckingDown ? DUCK_DOWN_SEC : DUCK_UP_SEC))
  } else {
    // Smooth fallback ramp when AudioContext has not been created yet (never mutates masterVolume)
    clearInterval(fallbackDuckTimer)
    const startVal = fallbackDuckGain
    const durationMs = (isDuckingDown ? DUCK_DOWN_SEC : DUCK_UP_SEC) * 1000
    const startedAt = Date.now()
    fallbackDuckTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startedAt) / durationMs)
      fallbackDuckGain = startVal + (target - startVal) * t
      applyEffectiveVolume()
      if (t >= 1) {
        clearInterval(fallbackDuckTimer)
        fallbackDuckTimer = undefined
      }
    }, 20)
  }
}

/**
 * Smooth Web Audio API music ducking via dedicated `musicDuckGain`:
 * - `true`: ramps music down to 22% over 250 ms (music keeps playing quietly underneath!)
 * - `false`: ramps music smoothly back to 100% over 450 ms (unless mic is still ducking).
 */
export function setMusicDucking(ducked: boolean): void {
  musicDucked = ducked
  applyDuckRamp()
}

/**
 * Smooth Audio Ducking for Agent Wave microphone listening:
 * - `true`: ramps music down to ~18% of current volume without altering saved user volume
 * - `false`: smoothly restores music back to 100% of user volume.
 */
export function setMicDucking(ducked: boolean): void {
  micDucked = ducked
  applyDuckRamp()
}

/**
 * Smooth Audio Ducking for Agent Wave TTS speech playback:
 * - `true`: ramps music down to ~22% over 250 ms while Agent Wave speaks
 * - `false`: ramps music smoothly back to 100% over 450 ms (without disturbing mic ducking).
 */
export function setAgentTtsDucking(ducked: boolean): void {
  agentTtsDucked = ducked
  applyDuckRamp()
}

export function isMusicDucked(): boolean {
  return micDucked || agentTtsDucked || musicDucked
}

function stopActiveDjSourceOnly(): void {
  clearTimeout(djFallbackTimer)
  const src = activeDjSource
  activeDjSource = null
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

export function stopDjVoice(): void {
  djPlayToken++
  stopActiveDjSourceOnly()
  setMusicDucking(false)
}

function extractSpeechArrayBuffer(speech: DjSpeechResponse): ArrayBuffer | null {
  if (speech.audio && speech.audio.byteLength > 0) {
    const copy = new Uint8Array(speech.audio.byteLength)
    copy.set(speech.audio)
    return copy.buffer
  }
  const url = speech.audioDataUrl || ''
  const marker = ';base64,'
  const idx = url.indexOf(marker)
  if (idx !== -1) {
    try {
      const b64 = url.slice(idx + marker.length)
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i)
      }
      return bytes.buffer
    } catch {
      return null
    }
  }
  return null
}

/**
 * Plays synthesized Edge Neural TTS MP3 via Web Audio API (`decodeAudioData` -> `AudioBufferSourceNode`)
 * through a dedicated radio voice chain (90 Hz highpass -> broadcast compressor -> djVoiceGain -> destination)
 * with smooth 300 ms duck-down / 500 ms restore on `musicDuckGain`.
 * Never overlaps previous speech and never falls back to robotic Web Speech API.
 */
export function playDjVoice(
  speech: DjSpeechResponse,
  onStart: () => void,
  onEnd: () => void
): void {
  const token = ++djPlayToken
  stopActiveDjSourceOnly()

  const rawBuffer = extractSpeechArrayBuffer(speech)
  const audioDataUrl = speech.audioDataUrl || ''
  const byteEstimate = rawBuffer ? rawBuffer.byteLength : 0
  console.log(`[TTS Play] start, bytes=${byteEstimate}, hasDataUrl=${!!audioDataUrl}`)

  if (!rawBuffer) {
    setMusicDucking(false)
    onEnd()
    return
  }

  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearTimeout(djFallbackTimer)
    if (token === djPlayToken) {
      activeDjSource = null
      setMusicDucking(false)
      scheduleSuspendAudioIfIdle()
    }
    onEnd()
  }

  void (async () => {
    try {
      ensureAudioCtx()
      if (!ctx || !djHighpass) {
        finish()
        return
      }
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      if (token !== djPlayToken) return

      const audioBuffer = await ctx.decodeAudioData(rawBuffer.slice(0))
      if (token !== djPlayToken) return

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer
      source.connect(djHighpass)
      activeDjSource = source

      const activeDeck = decks[activeIdx]
      const isMusicPlaying = !activeDeck.paused && !activeDeck.ended
      const leadInSec = isMusicPlaying ? 0.18 : 0

      // Smoothly duck music down to 22% over 300 ms right as speech enters
      setMusicDucking(true)
      onStart()

      source.onended = () => {
        if (token === djPlayToken) {
          finish()
        }
      }
      source.start(ctx.currentTime + leadInSec)

      const safetyMs = Math.max(4000, Math.ceil((audioBuffer.duration + leadInSec + 2.5) * 1000))
      djFallbackTimer = setTimeout(() => {
        if (token === djPlayToken) {
          stopActiveDjSourceOnly()
          finish()
        }
      }, safetyMs)
    } catch (err) {
      // Log decode/playback errors and restore music volume immediately
      console.log(`[TTS Play] error: ${err instanceof Error ? err.message : String(err)}`)
      if (token === djPlayToken) {
        stopActiveDjSourceOnly()
        finish()
      }
    }
  })()
}

export function getActiveAudio(): HTMLAudioElement {
  return decks[activeIdx]
}

export function isActiveAudio(el: HTMLAudioElement): boolean {
  return el === decks[activeIdx]
}

export function ensureAudioCtx(): AnalyserNode | null {
  try {
    if (!ctx) {
      ctx = new AudioContext()

      // Visual spectrum analyser (post-master)
      analyser = ctx.createAnalyser()
      analyser.fftSize = 128
      analyser.smoothingTimeConstant = 0.78

      // Post-EQ / Pre-Normalize RMS analyser + smooth NormalizeGainNode
      rmsAnalyser = ctx.createAnalyser()
      rmsAnalyser.fftSize = 2048
      normalizeGain = ctx.createGain()
      normalizeGain.gain.value = 1

      // 10-band equalizer
      filters = EQ_FREQS.map((f, i) => {
        const b = ctx!.createBiquadFilter()
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking'
        b.frequency.value = f
        b.Q.value = 1
        b.gain.value = pendingGains[i] ?? 0
        return b
      })

      // Parallel Dry/Wet Convolver Reverb (lazily connected only when Slowed+Reverb / 8D is active)
      dryGain = ctx.createGain()
      dryGain.gain.value = 1
      wetGain = ctx.createGain()
      wetGain.gain.value = 0
      reverbConvolver = ctx.createConvolver()

      panner8d = ctx.createStereoPanner()
      panner8d.pan.value = 0
      lfo8d = ctx.createOscillator()
      lfo8d.type = 'sine'
      lfo8d.frequency.value = 0.15
      lfo8dDepth = ctx.createGain()
      lfo8dDepth.gain.value = 0
      lfo8d.connect(lfo8dDepth)
      lfo8d.start()

      // Gentle anti-clipping safety limiter (DynamicsCompressorNode)
      safetyLimiter = ctx.createDynamicsCompressor()

      // Crossfade deck gains, AI DJ ducking gain, and final master volume gain
      deckGains = decks.map((_, i) => {
        const g = ctx!.createGain()
        g.gain.value = i === activeIdx ? 1 : 0
        return g
      })
      musicDuckGain = ctx.createGain()
      musicDuckGain.gain.value = getEffectiveDuckTarget()
      momentFadeGain = ctx.createGain()
      momentFadeGain.gain.value = 1
      masterGainNode = ctx.createGain()
      masterGainNode.gain.value = Math.max(0, Math.min(1, masterVolume * sleepMultiplier))

      // Dedicated radio voice processing chain: highpass ~90 Hz -> broadcast compressor -> djVoiceGain -> destination
      djHighpass = ctx.createBiquadFilter()
      djHighpass.type = 'highpass'
      djHighpass.frequency.value = 90
      djHighpass.Q.value = 0.7

      djCompressor = ctx.createDynamicsCompressor()
      djCompressor.threshold.value = -18
      djCompressor.knee.value = 18
      djCompressor.ratio.value = 3.5
      djCompressor.attack.value = 0.005
      djCompressor.release.value = 0.15

      djVoiceGain = ctx.createGain()
      djVoiceGain.gain.value = computeDjVoiceGain(masterVolume)

      djHighpass.connect(djCompressor)
      djCompressor.connect(djVoiceGain)
      djVoiceGain.connect(ctx.destination)
    }

    if (
      !connected &&
      analyser &&
      rmsAnalyser &&
      normalizeGain &&
      dryGain &&
      wetGain &&
      reverbConvolver &&
      panner8d &&
      safetyLimiter &&
      musicDuckGain &&
      momentFadeGain &&
      masterGainNode
    ) {
      // Clean chain: Source (Decks + Crossfade) -> 10-Band EQ -> FX -> NormalizeGainNode -> SafetyLimiter -> Ducking -> MomentFade -> MasterGainNode -> Destination
      for (let i = 0; i < decks.length; i++) {
        const src = ctx.createMediaElementSource(decks[i])
        src.connect(deckGains[i])
        deckGains[i].connect(filters[0])
      }
      for (let i = 0; i < filters.length - 1; i++) {
        filters[i].connect(filters[i + 1])
      }

      const eqOut = filters[filters.length - 1]
      eqOut.connect(dryGain)
      dryGain.connect(panner8d)
      wetGain.connect(panner8d)

      // Feed-forward RMS measurement tap right before NormalizeGainNode (no feedback loop / pumping)
      panner8d.connect(rmsAnalyser)
      panner8d.connect(normalizeGain)

      normalizeGain.connect(safetyLimiter)
      safetyLimiter.connect(musicDuckGain)
      musicDuckGain.connect(momentFadeGain)
      momentFadeGain.connect(masterGainNode)
      masterGainNode.connect(analyser)
      analyser.connect(ctx.destination)

      connected = true
      applyEffectiveVolume()
      applySafetyLimiterConfig()
      syncNormalizeBypass()
      applyEffectsToGraph()
      if (isAnyAudioActive() && autoGainEnabled) startNormalizeLoop()
    }
    clearTimeout(idleSuspendTimer)
    idleSuspendTimer = undefined
    if (ctx.state === 'suspended') void ctx.resume()
    if (currentSinkId && currentSinkId !== 'default') {
      void applySinkToTarget(ctx as unknown as SinkAware, currentSinkId).then((ok) => {
        if (!ok) {
          currentSinkId = 'default'
          void applySinkToTarget(ctx as unknown as SinkAware, 'default')
        }
      })
    }
    return analyser
  } catch {
    return analyser
  }
}

export function setMasterVolume(v: number): void {
  masterVolume = Math.max(0, Math.min(1, v))
  applyEffectiveVolume()
}

export function cancelMicroFade(): void {
  clearTimeout(momentFadeTimer)
  momentFadeTimer = undefined
  clearTimeout(momentFadeRestoreTimer)
  momentFadeRestoreTimer = undefined
  if (connected && ctx && momentFadeGain) {
    const now = ctx.currentTime
    momentFadeGain.gain.cancelScheduledValues(0)
    momentFadeGain.gain.setValueAtTime(1, now)
  } else if (!connected) {
    applyEffectiveVolume()
  }
}

/**
 * Clickless ~55ms micro-fade seek between track moment segments.
 * Uses Web Audio `momentFadeGain` when AudioContext is already active and running;
 * NEVER wakes AudioContext on pause or when idle.
 */
export function seekWithMicroFade(targetSec: number, onSeekApplied?: (appliedSec: number) => void): void {
  const el = decks[activeIdx]
  const safeTarget = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0)
  const clamped = isFinite(el.duration) && el.duration > 0 ? Math.min(safeTarget, Math.max(0, el.duration - 0.05)) : safeTarget

  cancelMicroFade()

  // Never wake AudioContext when paused/ended — just seek directly
  if (el.paused || el.ended) {
    el.currentTime = clamped
    onSeekApplied?.(clamped)
    return
  }

  // Path A: Web Audio graph already connected & running -> smooth 25ms out + 30ms in ramp via GainNode
  if (connected && ctx && momentFadeGain && ctx.state === 'running') {
    const fadeOutSec = 0.025
    const fadeInSec = 0.032
    const now = ctx.currentTime
    const param = momentFadeGain.gain
    const curVal = Number.isFinite(param.value) ? param.value : 1
    param.cancelScheduledValues(now)
    param.setValueAtTime(curVal, now)
    param.linearRampToValueAtTime(0.001, now + fadeOutSec)

    const deckAtStart = el
    momentFadeTimer = setTimeout(() => {
      momentFadeTimer = undefined
      if (decks[activeIdx] === deckAtStart) {
        deckAtStart.currentTime = clamped
        onSeekApplied?.(clamped)
      }
      // Always restore momentFadeGain to 1 even if deck switched or AudioContext paused/suspended
      if (ctx && momentFadeGain) {
        const t = ctx.currentTime
        momentFadeGain.gain.cancelScheduledValues(0)
        if (ctx.state === 'running') {
          momentFadeGain.gain.setValueAtTime(0.001, t)
          momentFadeGain.gain.linearRampToValueAtTime(1, t + fadeInSec)
        } else {
          momentFadeGain.gain.setValueAtTime(1, t)
        }
      }
    }, 26)
    return
  }

  // Path B: AudioContext not created/connected -> gentle fallback volume dip without creating AudioContext
  const baseVol = Math.max(0, Math.min(1, masterVolume * sleepMultiplier * getEffectiveDuckTarget()))
  el.volume = Math.min(baseVol, baseVol * 0.15)
  const deckAtStart = el
  momentFadeTimer = setTimeout(() => {
    momentFadeTimer = undefined
    if (decks[activeIdx] !== deckAtStart) return
    deckAtStart.currentTime = clamped
    onSeekApplied?.(clamped)
    momentFadeRestoreTimer = setTimeout(() => {
      momentFadeRestoreTimer = undefined
      if (!connected) applyEffectiveVolume()
    }, 26)
  }, 24)
}

const EQUAL_POWER_STEPS = 64

function buildEqualPowerFadeOut(fromGain: number): Float32Array {
  const curve = new Float32Array(EQUAL_POWER_STEPS)
  const start = Math.max(0.0001, Math.min(1, fromGain))
  for (let i = 0; i < EQUAL_POWER_STEPS; i++) {
    const t = i / (EQUAL_POWER_STEPS - 1)
    curve[i] = start * Math.cos(t * Math.PI * 0.5)
  }
  curve[EQUAL_POWER_STEPS - 1] = 0
  return curve
}

function buildEqualPowerFadeIn(): Float32Array {
  const curve = new Float32Array(EQUAL_POWER_STEPS)
  for (let i = 0; i < EQUAL_POWER_STEPS; i++) {
    const t = i / (EQUAL_POWER_STEPS - 1)
    curve[i] = Math.sin(t * Math.PI * 0.5)
  }
  curve[0] = 0.0001
  curve[EQUAL_POWER_STEPS - 1] = 1
  return curve
}

/**
 * Manual track switch: performs a fast, click-free 150ms equal-power micro-fade
 * between Deck A and Deck B whenever audio is currently playing.
 */
function sanitizePlayableStreamSrc(url: string): string {
  const clean = String(url || '').trim()
  // Deezer is strictly a metadata source — NEVER feed deezer.com or 30s cdns-preview-*.dzcdn.net directly to <audio>
  if (/(?:^|\/\/|\.)(?:deezer\.com|dzcdn\.net)(?:\/|$)/i.test(clean)) {
    console.error('[Wave Audio] Blocked direct Deezer/dzcdn URL from <audio>:', clean)
    return ''
  }
  return clean
}

function scheduleSafeGainCurve(param: AudioParam, curve: Float32Array, now: number, durationSec: number, fallbackTarget: number): void {
  const curVal = Number.isFinite(param.value) ? Math.max(0.0001, Math.min(1, param.value)) : fallbackTarget === 0 ? 1 : 0.0001
  try {
    // Clearing from t=0 cancels any active overlapping setValueCurveAtTime that cancelScheduledValues(now) would miss
    param.cancelScheduledValues(0)
    param.setValueCurveAtTime(curve, now, durationSec)
  } catch {
    try {
      param.cancelScheduledValues(0)
      param.setValueAtTime(curVal, now)
      param.linearRampToValueAtTime(fallbackTarget, now + durationSec)
    } catch {
      param.value = fallbackTarget
    }
  }
}

function scheduleSafeGainValue(param: AudioParam, value: number, now: number): void {
  try {
    param.cancelScheduledValues(0)
    param.setValueAtTime(value, now)
  } catch {
    param.value = value
  }
}

export function playImmediate(url: string, onFail: (err?: unknown) => void, onMicroFadeDone?: () => void): void {
  const safeUrl = sanitizePlayableStreamSrc(url)
  if (!safeUrl) {
    onFail(new Error('Blocked direct Deezer metadata/preview URL'))
    return
  }
  url = safeUrl
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
  resetNormalizeForNewTrack()

  const prevIdx: 0 | 1 = activeIdx
  const prevEl = decks[prevIdx]
  const wasPlaying = !prevEl.paused && !prevEl.ended && prevEl.currentTime > 0.05

  if (wasPlaying && ctx && deckGains.length === 2) {
    const microSec = 0.15
    const nextIdx: 0 | 1 = prevIdx === 0 ? 1 : 0
    activeIdx = nextIdx
    const nextEl = decks[nextIdx]

    const now = ctx.currentTime
    const prevGain = deckGains[prevIdx].gain
    const nextGain = deckGains[nextIdx].gain
    scheduleSafeGainCurve(prevGain, buildEqualPowerFadeOut(prevGain.value), now, microSec, 0)
    scheduleSafeGainCurve(nextGain, buildEqualPowerFadeIn(), now, microSec, 1)

    nextEl.src = url
    nextEl.currentTime = 0
    applyDeckPlaybackRate(nextEl)
    nextEl.play().catch(onFail)

    fadeCleanup = setTimeout(() => {
      if (activeIdx !== prevIdx) {
        prevEl.pause()
        prevEl.removeAttribute('src')
        prevEl.load()
      }
      onMicroFadeDone?.()
    }, 180)
    return
  }

  const otherIdx: 0 | 1 = activeIdx === 0 ? 1 : 0
  const other = decks[otherIdx]
  other.pause()
  other.removeAttribute('src')
  other.load()

  if (ctx && deckGains.length === 2) {
    const now = ctx.currentTime
    scheduleSafeGainValue(deckGains[otherIdx].gain, 0, now)
    scheduleSafeGainValue(deckGains[activeIdx].gain, 1, now)
  }

  const cur = decks[activeIdx]
  cur.src = url
  cur.currentTime = 0
  applyDeckPlaybackRate(cur)
  cur.play().catch(onFail)
  onMicroFadeDone?.()
}

/**
 * Automatic end-of-track dual-deck Crossfade using equal-power cosine/sine curves
 * on Deck A & Deck B GainNodes before EQ, Auto-Gain (AGC), and Effects.
 */
export function crossfadeTo(
  url: string,
  fadeSec: number,
  onFail: (err?: unknown) => void,
  onFadeDone?: () => void
): void {
  const safeUrl = sanitizePlayableStreamSrc(url)
  if (!safeUrl) {
    onFail(new Error('Blocked direct Deezer metadata/preview URL'))
    return
  }
  url = safeUrl
  if (fadeSec <= 0) {
    playImmediate(url, onFail, onFadeDone)
    return
  }
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
  resetNormalizeForNewTrack()
  const prevIdx: 0 | 1 = activeIdx
  const nextIdx: 0 | 1 = activeIdx === 0 ? 1 : 0
  activeIdx = nextIdx

  const prevEl = decks[prevIdx]
  const nextEl = decks[nextIdx]

  if (ctx && deckGains.length === 2) {
    const now = ctx.currentTime
    const prevGain = deckGains[prevIdx].gain
    const nextGain = deckGains[nextIdx].gain
    scheduleSafeGainCurve(prevGain, buildEqualPowerFadeOut(prevGain.value), now, fadeSec, 0)
    scheduleSafeGainCurve(nextGain, buildEqualPowerFadeIn(), now, fadeSec, 1)
  }

  nextEl.src = url
  nextEl.currentTime = 0
  applyDeckPlaybackRate(nextEl)
  nextEl.play().catch(onFail)

  fadeCleanup = setTimeout(() => {
    if (activeIdx !== prevIdx) {
      prevEl.pause()
      prevEl.removeAttribute('src')
      prevEl.load()
    }
    onFadeDone?.()
  }, fadeSec * 1000 + 200)
}

export function setEqGains(gains: number[]): void {
  pendingGains = gains.slice()
  filters.forEach((f, i) => {
    f.gain.value = pendingGains[i] ?? 0
  })
}

export function getAnalyser(): AnalyserNode | null {
  return analyser
}

let streamProxyBaseUrl = ''
let streamProxyToken = ''
let streamProxyInitPromise: Promise<void> | null = null

export function setStreamProxyConfig(baseUrl: string, token: string): void {
  streamProxyBaseUrl = (baseUrl || '').replace(/\/+$/, '')
  streamProxyToken = token || ''
}

export function hasStreamProxyConfig(): boolean {
  return Boolean(streamProxyBaseUrl)
}

/** Lazily fetches the active 127.0.0.1 stream proxy port/token if not yet populated. */
export function ensureStreamProxyConfig(): Promise<void> {
  if (streamProxyBaseUrl) return Promise.resolve()
  if (streamProxyInitPromise) return streamProxyInitPromise
  if (typeof window === 'undefined' || !window.api?.getStreamProxyInfo) return Promise.resolve()
  streamProxyInitPromise = window.api
    .getStreamProxyInfo()
    .then((info) => {
      if (info?.baseUrl) {
        setStreamProxyConfig(info.baseUrl, info.token)
      }
    })
    .catch(() => undefined)
    .finally(() => {
      streamProxyInitPromise = null
    })
  return streamProxyInitPromise
}

export function streamUrl(
  t: Track,
  forceFresh = false,
  forceOriginal = false,
  isPrefetch = false,
  playSeq = 0
): string {
  if (!streamProxyBaseUrl) {
    void ensureStreamProxyConfig()
  }
  const encodedId = encodeURIComponent(t.id)
  const base = streamProxyBaseUrl
    ? `${streamProxyBaseUrl}/stream/${encodedId}`
    : `wave://stream/${encodedId}`
  const params: string[] = []
  if (streamProxyBaseUrl && streamProxyToken) params.push(`token=${encodeURIComponent(streamProxyToken)}`)
  if (forceFresh) params.push('fresh=1')
  if (forceOriginal) params.push('original=1')
  if (isPrefetch) params.push('prefetch=1')
  if (playSeq > 0) params.push(`seq=${playSeq}`)
  if (forceFresh || forceOriginal) params.push(`t=${Date.now()}`)
  return params.length > 0 ? `${base}?${params.join('&')}` : base
}

export function fmt(s: number): string {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}
