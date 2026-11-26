import type { DjSpeechResponse, Track } from '../../shared/types'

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

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let musicDuckGain: GainNode | null = null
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

type SinkAware = { setSinkId?: (id: string) => Promise<void> }

function applyEffectiveVolume(): void {
  const v = Math.max(0, Math.min(1, masterVolume * sleepMultiplier))
  deckA.volume = v
  deckB.volume = v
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
      analyser = ctx.createAnalyser()
      analyser.fftSize = 128
      analyser.smoothingTimeConstant = 0.78
      filters = EQ_FREQS.map((f, i) => {
        const b = ctx!.createBiquadFilter()
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking'
        b.frequency.value = f
        b.Q.value = 1
        b.gain.value = pendingGains[i] ?? 0
        return b
      })
      deckGains = decks.map((_, i) => {
        const g = ctx!.createGain()
        g.gain.value = i === activeIdx ? 1 : 0
        return g
      })
      musicDuckGain = ctx.createGain()
      musicDuckGain.gain.value = 1
    }
    if (!connected && analyser && musicDuckGain) {
      for (let i = 0; i < decks.length; i++) {
        const src = ctx.createMediaElementSource(decks[i])
        src.connect(deckGains[i])
        deckGains[i].connect(filters[0])
      }
      for (let i = 0; i < filters.length - 1; i++) {
        filters[i].connect(filters[i + 1])
      }
      filters[filters.length - 1].connect(musicDuckGain)
      musicDuckGain.connect(analyser)
      analyser.connect(ctx.destination)
      connected = true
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

export function playImmediate(url: string, onFail: () => void): void {
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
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
  cur.play().catch(onFail)
}

export function crossfadeTo(
  url: string,
  fadeSec: number,
  onFail: () => void,
  onFadeDone?: () => void
): void {
  if (fadeSec <= 0) {
    playImmediate(url, onFail)
    onFadeDone?.()
    return
  }
  clearTimeout(fadeCleanup)
  ensureAudioCtx()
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
    prevGain.setValueAtTime(Math.max(0.0001, prevGain.value), now)
    prevGain.linearRampToValueAtTime(0, now + fadeSec)

    nextGain.cancelScheduledValues(now)
    nextGain.setValueAtTime(0.0001, now)
    nextGain.linearRampToValueAtTime(1, now + fadeSec)
  }

  nextEl.src = url
  nextEl.currentTime = 0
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
