import type { AudioEffectsState, AutoGainLevel, DjSpeechResponse, Track } from '../../shared/types'

const deckA = new Audio()
const deckB = new Audio()
const djAudio = new Audio()
for (const el of [deckA, deckB, djAudio]) {
  el.crossOrigin = 'anonymous'
  el.preload = 'auto'
}

export const decks = [deckA, deckB] as const
let activeIdx: 0 | 1 = 0

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
export const EQ_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']
export const EQ_PRESETS: Record<string, number[]> = {
  Плоский: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Бас: [8, 7, 5, 3, 1, 0, -1, -1, -2, -2],
  Вокал: [-2, -2, -1, 1, 3, 5, 4, 3, 1, 0],
  Яркий: [-2, -2, -1, 0, 1, 2, 4, 5, 6, 7],
  Рок: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  Электроника: [6, 5, 2, 0, -1, 1, 3, 4, 5, 6]
}

export const DEFAULT_AUDIO_EFFECTS: AudioEffectsState = {
  slowedReverb: false,
  nightcore: false,
  audio8d: false
}

const AGC_TARGET_RMS: Record<AutoGainLevel, number> = {
  quiet: 0.12, // ~ -18 LUFS (calm background)
  standard: 0.18, // ~ -14 LUFS (streaming standard)
  loud: 0.25 // ~ -10 LUFS (energetic / punchy)
}

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let agcAnalyser: AnalyserNode | null = null
let agcGain: GainNode | null = null
let dryGain: GainNode | null = null
let wetGain: GainNode | null = null
let reverbConvolver: ConvolverNode | null = null
let panner8d: StereoPannerNode | null = null
let lfo8d: OscillatorNode | null = null
let lfo8dDepth: GainNode | null = null
let limiter: DynamicsCompressorNode | null = null
let musicDuckGain: GainNode | null = null
let masterGainNode: GainNode | null = null
let filters: BiquadFilterNode[] = []
let deckGains: GainNode[] = []
let connected = false

let pendingGains: number[] = new Array(EQ_FREQS.length).fill(0)
let masterVolume = 0.8
let sleepMultiplier = 1
let currentSinkId = ''
let fadeCleanup: ReturnType<typeof setTimeout> | undefined
let djFallbackTimer: ReturnType<typeof setTimeout> | undefined
let djSpeakingActive = false

let effectsState: AudioEffectsState = { ...DEFAULT_AUDIO_EFFECTS }
let autoGainEnabled = true
let autoGainLevel: AutoGainLevel = 'standard'
let agcTimer: ReturnType<typeof setInterval> | undefined
let agcBuffer: Float32Array | null = null
let agcSmoothedRms = AGC_TARGET_RMS.standard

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

// Re-apply pitch/rate whenever Chromium loads a new media source on either deck
for (const el of decks) {
  el.addEventListener('loadedmetadata', () => applyDeckPlaybackRate(el))
  el.addEventListener('play', () => applyDeckPlaybackRate(el))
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

function applyEffectiveVolume(): void {
  const v = Math.max(0, Math.min(1, masterVolume * sleepMultiplier))
  if (connected && ctx && masterGainNode) {
    // Keep HTMLAudioElement at unity so pre-EQ/pre-master AGC measures true track loudness
    deckA.volume = 1
    deckB.volume = 1
    const now = ctx.currentTime
    masterGainNode.gain.setTargetAtTime(v, now, 0.018)
  } else {
    deckA.volume = v
    deckB.volume = v
  }
}

function applyEffectsToGraph(): void {
  for (const el of decks) applyDeckPlaybackRate(el)
  if (!ctx || !dryGain || !wetGain || !lfo8dDepth || !panner8d) return

  const now = ctx.currentTime
  const reverbWet = effectsState.slowedReverb ? 0.42 : effectsState.audio8d ? 0.22 : 0.0
  const reverbDry = effectsState.slowedReverb ? 0.82 : effectsState.audio8d ? 0.9 : 1.0

  dryGain.gain.setTargetAtTime(reverbDry, now, 0.08)
  wetGain.gain.setTargetAtTime(reverbWet, now, 0.08)

  if (effectsState.audio8d) {
    lfo8dDepth.gain.setTargetAtTime(0.88, now, 0.25)
  } else {
    lfo8dDepth.gain.setTargetAtTime(0, now, 0.12)
    panner8d.pan.setTargetAtTime(0, now, 0.12)
  }
}

function applyLimiterConfig(): void {
  if (!ctx || !limiter) return
  const now = ctx.currentTime
  if (autoGainEnabled) {
    // Soft mastering limiter to tame peaks & prevent clipping when EQ bass is boosted
    limiter.threshold.setTargetAtTime(-4, now, 0.05)
    limiter.knee.setTargetAtTime(10, now, 0.05)
    limiter.ratio.setTargetAtTime(8, now, 0.05)
    limiter.attack.setTargetAtTime(0.004, now, 0.02)
    limiter.release.setTargetAtTime(0.16, now, 0.05)
  } else {
    // Transparent bypass when Auto-Gain is switched off
    limiter.threshold.setTargetAtTime(0, now, 0.05)
    limiter.knee.setTargetAtTime(0, now, 0.05)
    limiter.ratio.setTargetAtTime(1, now, 0.05)
    if (agcGain) agcGain.gain.setTargetAtTime(1.0, now, 0.18)
  }
}

function resetAgcForNewTrack(): void {
  agcSmoothedRms = AGC_TARGET_RMS[autoGainLevel]
  if (ctx && agcGain) {
    agcGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.22)
  }
}

function startAgcLoop(): void {
  if (agcTimer) return
  agcTimer = setInterval(() => {
    if (!ctx || !agcAnalyser || !agcGain || !autoGainEnabled) return
    const active = decks[activeIdx]
    if (active.paused || active.ended || active.readyState < 2) return

    if (!agcBuffer || agcBuffer.length !== agcAnalyser.fftSize) {
      agcBuffer = new Float32Array(agcAnalyser.fftSize)
    }
    agcAnalyser.getFloatTimeDomainData(agcBuffer)
    let sumSq = 0
    for (let i = 0; i < agcBuffer.length; i++) {
      const s = agcBuffer[i]
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / agcBuffer.length)

    // Noise gate: ignore quiet intros, breaths, or silence (< -38 dBFS) to prevent sudden volume jumps
    if (rms < 0.014) return

    // Exponentially smooth RMS over ~1s for natural, musical loudness leveling
    agcSmoothedRms = agcSmoothedRms * 0.86 + rms * 0.14
    const target = AGC_TARGET_RMS[autoGainLevel]
    const desired = Math.max(0.38, Math.min(2.35, target / Math.max(0.015, agcSmoothedRms)))
    agcGain.gain.setTargetAtTime(desired, ctx.currentTime, 0.45)
  }, 120)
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
  autoGainEnabled = enabled
  autoGainLevel = level
  if (prevLevel !== level) {
    agcSmoothedRms = AGC_TARGET_RMS[level]
  }
  applyLimiterConfig()
}

export async function setAudioOutputDevice(sinkId: string): Promise<boolean> {
  currentSinkId = sinkId
  let ok = false
  try {
    if (ctx && typeof (ctx as unknown as SinkAware).setSinkId === 'function') {
      await (ctx as unknown as SinkAware).setSinkId!(sinkId)
      ok = true
    }
  } catch {
    /* ignore */
  }
  for (const el of [...decks, djAudio]) {
    try {
      if (typeof (el as unknown as SinkAware).setSinkId === 'function') {
        await (el as unknown as SinkAware).setSinkId!(sinkId)
        ok = true
      }
    } catch {
      /* ignore */
    }
  }
  return ok
}

export function setSleepFadeMultiplier(mult: number): void {
  sleepMultiplier = Math.max(0, Math.min(1, mult))
  applyEffectiveVolume()
}

/** Smooth Web Audio API GainNode audio ducking (25% while AI DJ speaks, 100% after). */
export function setMusicDucking(ducked: boolean): void {
  ensureAudioCtx()
  if (!ctx || !musicDuckGain) return
  const now = ctx.currentTime
  const g = musicDuckGain.gain
  g.cancelScheduledValues(now)
  g.setValueAtTime(g.value, now)
  g.linearRampToValueAtTime(ducked ? 0.25 : 1.0, now + (ducked ? 0.45 : 0.65))
}

export function stopDjVoice(): void {
  clearTimeout(djFallbackTimer)
  djSpeakingActive = false
  try {
    djAudio.pause()
    djAudio.removeAttribute('src')
    djAudio.load()
  } catch {
    /* ignore */
  }
  try {
    window.speechSynthesis?.cancel()
  } catch {
    /* ignore */
  }
  setMusicDucking(false)
}

export function playDjVoice(
  speech: DjSpeechResponse,
  onStart: () => void,
  onEnd: () => void
): void {
  stopDjVoice()
  djSpeakingActive = true
  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearTimeout(djFallbackTimer)
    djSpeakingActive = false
    setMusicDucking(false)
    onEnd()
  }

  const speakFallback = (): void => {
    if (finished || typeof window.speechSynthesis === 'undefined') {
      finish()
      return
    }
    try {
      window.speechSynthesis.cancel()
      const utter = new SpeechSynthesisUtterance(speech.text)
      utter.lang = 'ru-RU'
      utter.rate = 1.04
      utter.volume = Math.max(0.7, masterVolume)
      const voices = window.speechSynthesis.getVoices()
      const ruVoices = voices.filter((v) => /ru/i.test(v.lang))
      if (ruVoices.length) {
        const wantFemale = speech.voice === 'female'
        const picked =
          ruVoices.find((v) =>
            wantFemale ? /irina|svetlana|milena|katya|female|жен/i.test(v.name) : /pavel|dmitry|yuri|male|муж/i.test(v.name)
          ) ?? ruVoices[0]
        utter.voice = picked
      }
      utter.onend = finish
      utter.onerror = finish
      setMusicDucking(true)
      onStart()
      window.speechSynthesis.speak(utter)
      djFallbackTimer = setTimeout(finish, 20000)
    } catch {
      finish()
    }
  }

  if (speech.audioDataUrl) {
    setMusicDucking(true)
    onStart()
    djAudio.volume = Math.max(0.75, Math.min(1, masterVolume + 0.15))
    djAudio.src = speech.audioDataUrl
    djAudio.onended = finish
    djAudio.onerror = () => {
      if (djSpeakingActive) speakFallback()
      else finish()
    }
    djAudio.play().catch(() => {
      if (djSpeakingActive) speakFallback()
      else finish()
    })
    djFallbackTimer = setTimeout(finish, 22000)
  } else {
    speakFallback()
  }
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

      // Pre-EQ / Pre-Master RMS analyser for Auto-Gain Control (AGC)
      agcAnalyser = ctx.createAnalyser()
      agcAnalyser.fftSize = 2048
      agcGain = ctx.createGain()
      agcGain.gain.value = 1

      // 10-band equalizer
      filters = EQ_FREQS.map((f, i) => {
        const b = ctx!.createBiquadFilter()
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking'
        b.frequency.value = f
        b.Q.value = 1
        b.gain.value = pendingGains[i] ?? 0
        return b
      })

      // Parallel Dry/Wet Convolver Reverb + 8D StereoPanner with 0.15 Hz sine LFO
      dryGain = ctx.createGain()
      dryGain.gain.value = 1
      wetGain = ctx.createGain()
      wetGain.gain.value = 0
      reverbConvolver = ctx.createConvolver()
      reverbConvolver.buffer = createReverbImpulse(ctx)

      panner8d = ctx.createStereoPanner()
      panner8d.pan.value = 0
      lfo8d = ctx.createOscillator()
      lfo8d.type = 'sine'
      lfo8d.frequency.value = 0.15
      lfo8dDepth = ctx.createGain()
      lfo8dDepth.gain.value = 0
      lfo8d.connect(lfo8dDepth)
      lfo8dDepth.connect(panner8d.pan)
      lfo8d.start()

      // Soft peak limiter / compressor (protects against EQ bass boost clipping)
      limiter = ctx.createDynamicsCompressor()

      // Crossfade deck gains, AI DJ ducking gain, and final master volume gain
      deckGains = decks.map((_, i) => {
        const g = ctx!.createGain()
        g.gain.value = i === activeIdx ? 1 : 0
        return g
      })
      musicDuckGain = ctx.createGain()
      musicDuckGain.gain.value = 1
      masterGainNode = ctx.createGain()
      masterGainNode.gain.value = Math.max(0, Math.min(1, masterVolume * sleepMultiplier))
    }

    if (
      !connected &&
      analyser &&
      agcAnalyser &&
      agcGain &&
      dryGain &&
      wetGain &&
      reverbConvolver &&
      panner8d &&
      limiter &&
      musicDuckGain &&
      masterGainNode
    ) {
      // Decks -> DeckGains -> Pre-EQ AGC Analyser -> AGC Gain -> 10-Band EQ
      for (let i = 0; i < decks.length; i++) {
        const src = ctx.createMediaElementSource(decks[i])
        src.connect(deckGains[i])
        deckGains[i].connect(agcAnalyser)
      }
      agcAnalyser.connect(agcGain)
      agcGain.connect(filters[0])
      for (let i = 0; i < filters.length - 1; i++) {
        filters[i].connect(filters[i + 1])
      }

      // 10-Band EQ -> Dry/Wet Reverb -> 8D StereoPanner -> Limiter -> AI DJ Ducking -> Master Volume -> Analyser -> Output
      const eqOut = filters[filters.length - 1]
      eqOut.connect(dryGain)
      eqOut.connect(reverbConvolver)
      reverbConvolver.connect(wetGain)
      dryGain.connect(panner8d)
      wetGain.connect(panner8d)

      panner8d.connect(limiter)
      limiter.connect(musicDuckGain)
      musicDuckGain.connect(masterGainNode)
      masterGainNode.connect(analyser)
      analyser.connect(ctx.destination)

      connected = true
      applyEffectiveVolume()
      applyLimiterConfig()
      applyEffectsToGraph()
      startAgcLoop()
    }
    if (ctx.state === 'suspended') void ctx.resume()
    if (currentSinkId && typeof (ctx as unknown as SinkAware).setSinkId === 'function') {
      void (ctx as unknown as SinkAware).setSinkId!(currentSinkId).catch(() => undefined)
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
export function playImmediate(url: string, onFail: () => void, onMicroFadeDone?: () => void): void {
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
  resetAgcForNewTrack()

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
    prevGain.cancelScheduledValues(now)
    prevGain.setValueCurveAtTime(buildEqualPowerFadeOut(prevGain.value), now, microSec)

    nextGain.cancelScheduledValues(now)
    nextGain.setValueCurveAtTime(buildEqualPowerFadeIn(), now, microSec)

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
    deckGains[otherIdx].gain.cancelScheduledValues(now)
    deckGains[otherIdx].gain.setValueAtTime(0, now)
    deckGains[activeIdx].gain.cancelScheduledValues(now)
    deckGains[activeIdx].gain.setValueAtTime(1, now)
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
  onFail: () => void,
  onFadeDone?: () => void
): void {
  if (fadeSec <= 0) {
    playImmediate(url, onFail, onFadeDone)
    return
  }
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
  resetAgcForNewTrack()
  const prevIdx: 0 | 1 = activeIdx
  const nextIdx: 0 | 1 = activeIdx === 0 ? 1 : 0
  activeIdx = nextIdx

  const prevEl = decks[prevIdx]
  const nextEl = decks[nextIdx]

  if (ctx && deckGains.length === 2) {
    const now = ctx.currentTime
    const prevGain = deckGains[prevIdx].gain
    const nextGain = deckGains[nextIdx].gain
    prevGain.cancelScheduledValues(now)
    prevGain.setValueCurveAtTime(buildEqualPowerFadeOut(prevGain.value), now, fadeSec)

    nextGain.cancelScheduledValues(now)
    nextGain.setValueCurveAtTime(buildEqualPowerFadeIn(), now, fadeSec)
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

export function streamUrl(t: Track): string {
  return `wave://stream/${encodeURIComponent(t.id)}`
}

export function fmt(s: number): string {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}
