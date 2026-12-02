import { memo, useEffect, useId, useRef, useState } from 'react'
import type {
  AgentAvatarAccessory,
  AgentAvatarEyeColor,
  AgentAvatarHairPalette,
  AgentEmotion,
  AgentLifecycleState
} from '../../../shared/agent/types'
import { getTtsAnalyserNode } from './ttsPlayer'

export type AgentMouthViseme = 'closed' | 'small' | 'medium' | 'wide' | 'smile' | 'o'

export const AVATAR_HAIR_PALETTES: Record<
  AgentAvatarHairPalette,
  {
    label: string
    swatch: string
    base: string
    mid: string
    dark: string
    highlight: string
    accent: string
  }
> = {
  neon_cyan: {
    label: 'Неоново-голубой',
    swatch: '#00F5D4',
    base: '#38E8D8',
    mid: '#0EA5B7',
    dark: '#0A3B52',
    highlight: '#A7FFF4',
    accent: '#00F5D4'
  },
  sakura_pink: {
    label: 'Сакура розовый',
    swatch: '#F472B6',
    base: '#F9A8D4',
    mid: '#EC4899',
    dark: '#6B1845',
    highlight: '#FCE7F3',
    accent: '#F472B6'
  },
  silver_mist: {
    label: 'Серебристый',
    swatch: '#CBD5E1',
    base: '#E2E8F0',
    mid: '#94A3B8',
    dark: '#334155',
    highlight: '#FFFFFF',
    accent: '#38BDF8'
  },
  cyber_violet: {
    label: 'Фиолетовый',
    swatch: '#A78BFA',
    base: '#C4B5FD',
    mid: '#7C3AED',
    dark: '#2E1065',
    highlight: '#EDE9FE',
    accent: '#C084FC'
  },
  midnight_dark: {
    label: 'Тёмный неон',
    swatch: '#334155',
    base: '#334155',
    mid: '#1E293B',
    dark: '#090D16',
    highlight: '#64748B',
    accent: '#00F5D4'
  }
}

export const AVATAR_EYE_COLORS: Record<
  AgentAvatarEyeColor,
  { label: string; swatch: string; top: string; bottom: string; glow: string }
> = {
  cyan: { label: 'Бирюзовый', swatch: '#00F5D4', top: '#0B5E73', bottom: '#22F3DF', glow: '#A7FFF4' },
  emerald: { label: 'Изумрудный', swatch: '#10B981', top: '#065F46', bottom: '#34D399', glow: '#A7F3D0' },
  amber: { label: 'Янтарный', swatch: '#F59E0B', top: '#92400E', bottom: '#FBBF24', glow: '#FEF3C7' },
  violet: { label: 'Аметист', swatch: '#A855F7', top: '#4C1D95', bottom: '#C084FC', glow: '#F3E8FF' },
  rose: { label: 'Рубиновый', swatch: '#FB7185', top: '#881337', bottom: '#FB7185', glow: '#FFE4E6' }
}

export const AVATAR_ACCESSORY_OPTIONS: { id: AgentAvatarAccessory; label: string }[] = [
  { id: 'headphones', label: 'Наушники' },
  { id: 'wave_clip', label: 'Заколка-волна' },
  { id: 'cat_ears', label: 'Кошачьи ушки' },
  { id: 'none', label: 'Без аксессуара' }
]

interface AgentAvatarProps {
  state: AgentLifecycleState
  emotion: AgentEmotion
  hairPalette: AgentAvatarHairPalette
  eyeColor: AgentAvatarEyeColor
  accessory: AgentAvatarAccessory
  size?: number
  /** Set false when drawer/panel is hidden to guarantee 0% CPU and zero timers */
  active?: boolean
  windowHidden?: boolean
  className?: string
  testId?: string
}

const ALL_VISEMES: AgentMouthViseme[] = ['closed', 'small', 'medium', 'wide', 'smile', 'o']

function getRestingViseme(emotion: AgentEmotion): AgentMouthViseme {
  switch (emotion) {
    case 'happy':
    case 'wink':
      return 'smile'
    case 'thinking':
      return 'o'
    case 'tsundere':
      return 'closed'
    case 'chill':
    case 'neutral':
    default:
      return 'smile'
  }
}

export const AgentAvatar = memo(function AgentAvatar({
  state,
  emotion,
  hairPalette,
  eyeColor,
  accessory,
  size = 56,
  active = true,
  windowHidden = false,
  className = '',
  testId = 'agent-avatar'
}: AgentAvatarProps) {
  const uid = useId().replace(/:/g, '')
  const hair = AVATAR_HAIR_PALETTES[hairPalette] ?? AVATAR_HAIR_PALETTES.neon_cyan
  const eyes = AVATAR_EYE_COLORS[eyeColor] ?? AVATAR_EYE_COLORS.cyan

  const [docHidden, setDocHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  )
  const [blinking, setBlinking] = useState(false)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const mouthRefs = useRef<Record<AgentMouthViseme, SVGGElement | null>>({
    closed: null,
    small: null,
    medium: null,
    wide: null,
    smile: null,
    o: null
  })
  // Pre-allocated audio analysis buffer (ZERO per-frame allocations)
  const audioBufRef = useRef<Uint8Array | null>(null)
  const currentVisemeRef = useRef<AgentMouthViseme>(getRestingViseme(emotion))

  // Track document.visibilityState cleanly
  useEffect(() => {
    if (!active) return
    const onVis = (): void => {
      setDocHidden(document.visibilityState === 'hidden')
    }
    onVis()
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [active])

  const isVisible = active && !windowHidden && !docHidden
  const shouldLipSync = isVisible && state === 'speaking'
  // Strict 0% CPU rule: zero blink timers in idle or when hidden!
  const shouldBlink = isVisible && (state === 'listening' || state === 'thinking' || state === 'speaking')

  const applyVisemeDom = (next: AgentMouthViseme): void => {
    currentVisemeRef.current = next
    if (svgRef.current) {
      svgRef.current.dataset.viseme = next
    }
    for (const v of ALL_VISEMES) {
      const el = mouthRefs.current[v]
      if (el) {
        el.style.display = v === next ? 'inline' : 'none'
      }
    }
  }

  // Sync resting viseme whenever not speaking
  useEffect(() => {
    if (!shouldLipSync) {
      applyVisemeDom(getRestingViseme(emotion))
    }
  }, [shouldLipSync, emotion])

  // Real-time Web Audio AnalyserNode lip-sync loop — ONLY runs during `speaking` while visible!
  useEffect(() => {
    if (!shouldLipSync) {
      if (svgRef.current) svgRef.current.dataset.rafActive = 'false'
      return
    }

    let rafId = 0
    let alive = true
    let smoothedRms = 0
    let frameIdx = 0

    if (svgRef.current) svgRef.current.dataset.rafActive = 'true'

    const tick = (): void => {
      if (!alive) return
      frameIdx++
      const analyser = getTtsAnalyserNode()
      let nextViseme: AgentMouthViseme = 'closed'

      if (analyser) {
        const needed = analyser.fftSize
        if (!audioBufRef.current || audioBufRef.current.length !== needed) {
          audioBufRef.current = new Uint8Array(needed)
        }
        const buf = audioBufRef.current
        analyser.getByteTimeDomainData(buf)

        let sumSq = 0
        let zeroCrossings = 0
        let prevCentered = 0
        for (let i = 0; i < buf.length; i++) {
          const centered = (buf[i] - 128) / 128
          sumSq += centered * centered
          if (i > 0 && ((prevCentered < 0 && centered >= 0) || (prevCentered >= 0 && centered < 0))) {
            zeroCrossings++
          }
          prevCentered = centered
        }
        const rms = Math.sqrt(sumSq / buf.length)
        smoothedRms = smoothedRms * 0.45 + rms * 0.55

        // Map real audio envelope + zero-crossing rate to expressive anime visemes
        if (smoothedRms < 0.012) {
          nextViseme = emotion === 'happy' || emotion === 'wink' ? 'smile' : 'closed'
        } else if (smoothedRms < 0.032) {
          nextViseme = 'small'
        } else if (smoothedRms < 0.064) {
          nextViseme = zeroCrossings < 18 ? 'o' : 'medium'
        } else if (smoothedRms < 0.096) {
          nextViseme = zeroCrossings < 16 && frameIdx % 2 === 0 ? 'o' : 'medium'
        } else {
          nextViseme = 'wide'
        }
      } else {
        nextViseme = 'closed'
      }

      if (nextViseme !== currentVisemeRef.current) {
        applyVisemeDom(nextViseme)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      alive = false
      if (rafId) window.cancelAnimationFrame(rafId)
      if (svgRef.current) svgRef.current.dataset.rafActive = 'false'
    }
  }, [shouldLipSync, emotion])

  // Natural blinking ONLY while active (listening / thinking / speaking) — ZERO timers in idle!
  useEffect(() => {
    if (!shouldBlink) {
      setBlinking(false)
      return
    }

    let blinkTimer: ReturnType<typeof setTimeout> | undefined
    let openTimer: ReturnType<typeof setTimeout> | undefined
    let alive = true

    const scheduleNextBlink = (): void => {
      if (!alive) return
      const delay = 2600 + Math.floor(Math.random() * 2200)
      blinkTimer = setTimeout(() => {
        if (!alive) return
        setBlinking(true)
        openTimer = setTimeout(() => {
          if (!alive) return
          setBlinking(false)
          scheduleNextBlink()
        }, 120)
      }, delay)
    }

    scheduleNextBlink()

    return () => {
      alive = false
      clearTimeout(blinkTimer)
      clearTimeout(openTimer)
      setBlinking(false)
    }
  }, [shouldBlink])

  const restingViseme = getRestingViseme(emotion)
  const ringStroke =
    state === 'listening'
      ? '#FB7185'
      : state === 'speaking'
        ? hair.accent
        : state === 'thinking'
          ? '#FBBF24'
          : 'rgba(255,255,255,0.16)'

  const blushOpacity =
    emotion === 'tsundere' ? 0.58 : emotion === 'happy' || emotion === 'wink' ? 0.45 : 0.24

  // Determine eye rendering mode from emotion + blinking
  const eyeMode: 'blink' | 'happy_arc' | 'wink' | 'tsundere' | 'chill' | 'thinking' | 'open' =
    blinking
      ? 'blink'
      : emotion === 'happy' && state !== 'speaking'
        ? 'happy_arc'
        : emotion === 'wink'
          ? 'wink'
          : emotion === 'tsundere'
            ? 'tsundere'
            : emotion === 'chill'
              ? 'chill'
              : emotion === 'thinking'
                ? 'thinking'
                : 'open'

  const renderOpenEye = (
    cx: number,
    cy: number,
    opts?: { squint?: number; pupilDx?: number; pupilDy?: number; sparkle?: boolean }
  ) => {
    const squint = opts?.squint ?? 0
    const dx = opts?.pupilDx ?? 0
    const dy = opts?.pupilDy ?? 0
    return (
      <g>
        {/* Sclera */}
        <ellipse cx={cx} cy={cy + squint * 1.2} rx={10.2} ry={Math.max(5.5, 9.6 - squint * 2.2)} fill="#FFFDFB" />
        {/* Colored Iris */}
        <ellipse
          cx={cx + dx}
          cy={cy + 0.8 + dy + squint * 0.8}
          rx={6.6}
          ry={Math.max(4.6, 7.6 - squint * 1.6)}
          fill={`url(#${uid}-iris)`}
        />
        {/* Upper iris shadow */}
        <path
          d={`M ${cx - 6.4 + dx} ${cy - 2.5 + squint * 1.2} Q ${cx + dx} ${cy - 7 + squint * 1.5} ${cx + 6.4 + dx} ${cy - 2.5 + squint * 1.2} Q ${cx + dx} ${cy - 0.5 + squint} ${cx - 6.4 + dx} ${cy - 2.5 + squint * 1.2} Z`}
          fill={eyes.top}
          opacity="0.72"
        />
        {/* Pupil */}
        <ellipse
          cx={cx + dx}
          cy={cy + 1.2 + dy + squint * 0.5}
          rx={3.1}
          ry={Math.max(2.4, 3.8 - squint * 0.7)}
          fill="#10131C"
        />
        {/* Lower iris glow */}
        <ellipse
          cx={cx + dx}
          cy={cy + 5.2 + dy * 0.5}
          rx={3.8}
          ry={1.5}
          fill={eyes.glow}
          opacity="0.75"
        />
        {/* Dual specular highlights */}
        <circle cx={cx - 2.6 + dx * 0.5} cy={cy - 2.1 + squint * 0.7} r={2.3} fill="#FFFFFF" />
        <circle cx={cx + 2.8 + dx * 0.5} cy={cy + 2.4} r={1.15} fill="#FFFFFF" opacity="0.92" />
        {opts?.sparkle && <circle cx={cx + 3.2} cy={cy - 3.0} r={1.1} fill={eyes.glow} />}
        {/* Upper anime eyelash */}
        <path
          d={`M ${cx - 11.4} ${cy - 1.5 + squint * 2.1} Q ${cx} ${cy - 11.4 + squint * 4.2} ${cx + 11.4} ${cy - 1.5 + squint * 2.1}`}
          fill="none"
          stroke="#191626"
          strokeWidth={squint > 0 ? 3.2 : 2.9}
          strokeLinecap="round"
        />
        {/* Subtle lower lash */}
        <path
          d={`M ${cx - 6.5} ${cy + 8.6 - squint * 0.8} Q ${cx} ${cy + 10.2 - squint * 0.8} ${cx + 6.5} ${cy + 8.6 - squint * 0.8}`}
          fill="none"
          stroke="#3D3148"
          strokeWidth="1.15"
          strokeLinecap="round"
          opacity="0.55"
        />
      </g>
    )
  }

  return (
    <svg
      ref={svgRef}
      data-testid={testId}
      data-state={state}
      data-emotion={emotion}
      data-viseme={restingViseme}
      data-raf-active={shouldLipSync ? 'true' : 'false'}
      width={size}
      height={size}
      viewBox="0 0 160 160"
      role="img"
      aria-label={`Агент Волна (${emotion})`}
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <clipPath id={`${uid}-clip`}>
          <circle cx="80" cy="80" r="74" />
        </clipPath>
        <radialGradient id={`${uid}-bg`} cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#1B2335" />
          <stop offset="65%" stopColor="#0E131F" />
          <stop offset="100%" stopColor="#080B12" />
        </radialGradient>
        <linearGradient id={`${uid}-hair-back`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={hair.mid} />
          <stop offset="55%" stopColor={hair.dark} />
          <stop offset="100%" stopColor="#0B0F1A" />
        </linearGradient>
        <linearGradient id={`${uid}-hair-front`} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor={hair.base} />
          <stop offset="55%" stopColor={hair.mid} />
          <stop offset="100%" stopColor={hair.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-skin`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFF0E5" />
          <stop offset="75%" stopColor="#FCDCC7" />
          <stop offset="100%" stopColor="#F3C5AC" />
        </linearGradient>
        <linearGradient id={`${uid}-iris`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={eyes.top} />
          <stop offset="65%" stopColor={eyes.bottom} />
          <stop offset="100%" stopColor={eyes.glow} />
        </linearGradient>
        <linearGradient id={`${uid}-hoodie`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#262D42" />
          <stop offset="100%" stopColor="#121624" />
        </linearGradient>
      </defs>

      {/* Layer 1: Backdrop Disc */}
      <circle cx="80" cy="80" r="74" fill={`url(#${uid}-bg)`} />

      <g clipPath={`url(#${uid}-clip)`}>
        {/* Subtle studio top light arc (pure gradient, zero filters) */}
        <ellipse cx="80" cy="30" rx="58" ry="30" fill={hair.accent} opacity="0.11" />

        {/* Layer 2: Back Hair Silhouette & Flowing Strands */}
        <g data-layer="back-hair">
          <path
            d="M 28 74 C 24 106, 20 132, 26 158 L 134 158 C 140 132, 136 106, 132 74 C 130 34, 110 18, 80 18 C 50 18, 30 34, 28 74 Z"
            fill={`url(#${uid}-hair-back)`}
          />
          {/* Side twin tail tips peeking behind shoulders */}
          <path
            d="M 32 96 C 18 112, 14 134, 22 152 C 30 144, 36 130, 42 114 Z"
            fill={hair.mid}
            opacity="0.88"
          />
          <path
            d="M 128 96 C 142 112, 146 134, 138 152 C 130 144, 124 130, 118 114 Z"
            fill={hair.mid}
            opacity="0.88"
          />
        </g>

        {/* Layer 3: Neck & Cyber-Music Hoodie Outfit */}
        <g data-layer="outfit">
          {/* Shoulders / Hoodie */}
          <path
            d="M 26 158 C 32 132, 52 122, 80 122 C 108 122, 128 132, 134 158 Z"
            fill={`url(#${uid}-hoodie)`}
          />
          {/* Hoodie V-collar & neon trim */}
          <path
            d="M 55 125 L 80 148 L 105 125"
            fill="none"
            stroke={hair.accent}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M 64 125 L 80 141 L 96 125 Z" fill="#0B0F1A" />
          {/* Neck */}
          <path d="M 69 109 L 69 128 Q 80 135 91 128 L 91 109 Z" fill={`url(#${uid}-skin)`} />
          {/* Chin cast shadow on neck */}
          <path d="M 69 112 Q 80 123 91 112 L 91 119 Q 80 126 69 119 Z" fill="#D9A389" opacity="0.55" />
        </g>

        {/* Layer 4: Face Oval & Ears */}
        <g data-layer="face">
          {/* Ears (partially covered by hair / headphones) */}
          <ellipse cx="38" cy="83" rx="6.5" ry="9.5" fill="#F6CDB6" />
          <ellipse cx="122" cy="83" rx="6.5" ry="9.5" fill="#F6CDB6" />
          {/* Anime Face Oval */}
          <path
            d="M 41 64 C 40 90, 48 108, 66 116 C 74 119.5, 86 119.5, 94 116 C 112 108, 120 90, 119 64 C 119 40, 102 30, 80 30 C 58 30, 41 40, 41 64 Z"
            fill={`url(#${uid}-skin)`}
          />
          {/* Subtle anime nose dot */}
          <path d="M 79.2 89.5 L 80.5 91.6" stroke="#C8937B" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
        </g>

        {/* Layer 5: Blush */}
        <g data-layer="blush" opacity={blushOpacity}>
          <ellipse cx="53" cy="91" rx="8.5" ry="4.5" fill="#FF7EA5" />
          <ellipse cx="107" cy="91" rx="8.5" ry="4.5" fill="#FF7EA5" />
          {(emotion === 'happy' || emotion === 'wink' || emotion === 'tsundere') && (
            <g stroke="#FF5E92" strokeWidth="1.15" strokeLinecap="round" opacity="0.65">
              <line x1="49" y1="92.5" x2="51.5" y2="89.5" />
              <line x1="53.5" y1="92.5" x2="56" y2="89.5" />
              <line x1="104" y1="92.5" x2="106.5" y2="89.5" />
              <line x1="108.5" y1="92.5" x2="111" y2="89.5" />
            </g>
          )}
        </g>

        {/* Layer 6: Eyes */}
        <g data-layer="eyes">
          {eyeMode === 'blink' && (
            <g stroke="#191626" strokeWidth="2.8" strokeLinecap="round" fill="none">
              <path d="M 49 81 Q 59 85 69 81" />
              <path d="M 91 81 Q 101 85 111 81" />
            </g>
          )}

          {eyeMode === 'happy_arc' && (
            <g stroke="#191626" strokeWidth="3.1" strokeLinecap="round" fill="none">
              <path d="M 48 82 Q 59 71 70 82" />
              <path d="M 90 82 Q 101 71 112 82" />
              <path d="M 49 83.5 Q 59 75.5 69 83.5" stroke={eyes.bottom} strokeWidth="1.2" opacity="0.65" />
              <path d="M 91 83.5 Q 101 75.5 111 83.5" stroke={eyes.bottom} strokeWidth="1.2" opacity="0.65" />
            </g>
          )}

          {eyeMode === 'wink' && (
            <>
              {renderOpenEye(59, 79, { sparkle: true })}
              <g stroke="#191626" strokeWidth="3.1" strokeLinecap="round" fill="none">
                <path d="M 91 80 Q 101 72 111 81" />
                <path d="M 106 82 L 111 81" strokeWidth="2.2" />
              </g>
            </>
          )}

          {eyeMode === 'tsundere' && (
            <>
              {renderOpenEye(59, 79, { squint: 1.35, pupilDx: 0.6 })}
              {renderOpenEye(101, 79, { squint: 1.35, pupilDx: -0.6 })}
            </>
          )}

          {eyeMode === 'chill' && (
            <>
              {renderOpenEye(59, 80, { squint: 1.65 })}
              {renderOpenEye(101, 80, { squint: 1.65 })}
            </>
          )}

          {eyeMode === 'thinking' && (
            <>
              {renderOpenEye(59, 79, { pupilDx: 2.1, pupilDy: -1.4 })}
              {renderOpenEye(101, 79, { pupilDx: 2.1, pupilDy: -1.4 })}
            </>
          )}

          {eyeMode === 'open' && (
            <>
              {renderOpenEye(59, 79, { sparkle: state === 'speaking' || emotion === 'happy' })}
              {renderOpenEye(101, 79, { sparkle: state === 'speaking' || emotion === 'happy' })}
            </>
          )}
        </g>

        {/* Layer 7: Eyebrows (Emotion-synchronized) */}
        <g data-layer="eyebrows" stroke={hair.dark} strokeWidth="2.3" strokeLinecap="round" fill="none">
          {emotion === 'tsundere' && (
            <>
              <path d="M 48 64 L 68 69" />
              <path d="M 112 64 L 92 69" />
            </>
          )}
          {emotion === 'happy' && (
            <>
              <path d="M 49 65 Q 59 60 68 64" />
              <path d="M 92 64 Q 101 60 111 65" />
            </>
          )}
          {emotion === 'wink' && (
            <>
              <path d="M 49 64 Q 59 59.5 68 63.5" />
              <path d="M 92 65 Q 101 62 111 66" />
            </>
          )}
          {emotion === 'thinking' && (
            <>
              <path d="M 49 65 Q 59 63 68 65" />
              <path d="M 92 63 Q 101 58.5 111 62.5" />
            </>
          )}
          {emotion === 'chill' && (
            <>
              <path d="M 49 66.5 Q 59 65 68 66.5" />
              <path d="M 92 66.5 Q 101 65 111 66.5" />
            </>
          )}
          {emotion === 'neutral' && (
            <>
              <path d="M 49 65.5 Q 59 62.5 68 65" />
              <path d="M 92 65 Q 101 62.5 111 65.5" />
            </>
          )}
        </g>

        {/* Layer 8: Mouth Visemes (6 visemes switched via zero-re-render DOM refs during speech) */}
        <g data-layer="mouth">
          {/* closed */}
          <g
            ref={(el) => {
              mouthRefs.current.closed = el
            }}
            style={{ display: restingViseme === 'closed' ? 'inline' : 'none' }}
          >
            {emotion === 'tsundere' ? (
              <path
                d="M 73 102 Q 80 99.5 87 102.5"
                fill="none"
                stroke="#6E3B46"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            ) : (
              <path
                d="M 73.5 101.5 Q 80 103 86.5 101.5"
                fill="none"
                stroke="#6E3B46"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </g>

          {/* smile */}
          <g
            ref={(el) => {
              mouthRefs.current.smile = el
            }}
            style={{ display: restingViseme === 'smile' ? 'inline' : 'none' }}
          >
            <path
              d="M 71.5 99.5 Q 80 107.2 88.5 99.5"
              fill="none"
              stroke="#6E3B46"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>

          {/* small */}
          <g
            ref={(el) => {
              mouthRefs.current.small = el
            }}
            style={{ display: restingViseme === 'small' ? 'inline' : 'none' }}
          >
            <path
              d="M 73.5 99.8 Q 80 105.5 86.5 99.8 Q 80 101.2 73.5 99.8 Z"
              fill="#8D3B52"
              stroke="#5A2535"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </g>

          {/* medium */}
          <g
            ref={(el) => {
              mouthRefs.current.medium = el
            }}
            style={{ display: restingViseme === 'medium' ? 'inline' : 'none' }}
          >
            <path
              d="M 71.5 98.8 Q 80 100.5 88.5 98.8 C 88 106.2, 84 108.5, 80 108.5 C 76 108.5, 72 106.2, 71.5 98.8 Z"
              fill="#7A2940"
              stroke="#521D2D"
              strokeWidth="1.5"
            />
            <ellipse cx="80" cy="105.8" rx="4.6" ry="2.2" fill="#E87A96" opacity="0.88" />
          </g>

          {/* wide */}
          <g
            ref={(el) => {
              mouthRefs.current.wide = el
            }}
            style={{ display: restingViseme === 'wide' ? 'inline' : 'none' }}
          >
            <path
              d="M 69.5 98 C 74 99.8, 86 99.8, 90.5 98 C 90 108.5, 85.2 111.5, 80 111.5 C 74.8 111.5, 70 108.5, 69.5 98 Z"
              fill="#722339"
              stroke="#4D1928"
              strokeWidth="1.5"
            />
            <path d="M 72.5 99.2 Q 80 100.6 87.5 99.2 L 86.5 101.6 Q 80 102.4 73.5 101.6 Z" fill="#FFFFFF" opacity="0.9" />
            <ellipse cx="80" cy="108.2" rx="5.8" ry="2.6" fill="#EE829E" opacity="0.92" />
          </g>

          {/* o */}
          <g
            ref={(el) => {
              mouthRefs.current.o = el
            }}
            style={{ display: restingViseme === 'o' ? 'inline' : 'none' }}
          >
            <ellipse cx="80" cy="103" rx="4.4" ry="5.2" fill="#7A2940" stroke="#521D2D" strokeWidth="1.5" />
            <ellipse cx="80" cy="105.6" rx="2.6" ry="1.6" fill="#E87A96" opacity="0.85" />
          </g>
        </g>

        {/* Layer 9: Front Bangs, Cheek-Framing Locks & Anime Sheen */}
        <g data-layer="front-hair">
          {/* Crown & layered bangs */}
          <path
            d="M 32 72 C 30 34, 52 16, 80 16 C 108 16, 130 34, 128 72 C 124 54, 118 46, 112 44 L 114 70 C 107 60, 102 48, 97 43 L 94 72 C 88 60, 84 49, 80 44 L 74 73 C 68 62, 65 50, 62 44 L 54 71 C 50 58, 46 50, 44 46 L 44 74 C 39 64, 36 58, 32 72 Z"
            fill={`url(#${uid}-hair-front)`}
          />
          {/* Side cheek-framing locks */}
          <path
            d="M 34 62 C 32 88, 35 110, 45 124 C 42 106, 42 86, 45 66 Z"
            fill={hair.mid}
          />
          <path
            d="M 126 62 C 128 88, 125 110, 115 124 C 118 106, 118 86, 115 66 Z"
            fill={hair.mid}
          />
          {/* Glossy anime hair sheen curve */}
          <path
            d="M 52 43 Q 66 36 78 40 Q 92 36 108 43"
            fill="none"
            stroke={hair.highlight}
            strokeWidth="3.2"
            strokeLinecap="round"
            opacity="0.65"
          />
          <path
            d="M 60 47 Q 80 42 100 47"
            fill="none"
            stroke={hair.highlight}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.45"
          />
        </g>

        {/* Layer 10: Customizable Accessories */}
        {accessory === 'headphones' && (
          <g data-layer="accessory-headphones">
            {/* Over-head band */}
            <path
              d="M 29 76 C 28 24, 52 10, 80 10 C 108 10, 132 24, 131 76"
              fill="none"
              stroke="#1E2538"
              strokeWidth="7.5"
              strokeLinecap="round"
            />
            <path
              d="M 33 64 C 35 24, 55 13, 80 13 C 105 13, 125 24, 127 64"
              fill="none"
              stroke={hair.accent}
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.85"
            />
            {/* Left Earcup */}
            <rect x="21" y="65" width="14" height="32" rx="6.5" fill="#181F30" stroke="#334155" strokeWidth="1.5" />
            <rect x="24" y="71" width="4.5" height="20" rx="2.2" fill={hair.accent} opacity="0.92" />
            {/* Right Earcup */}
            <rect x="125" y="65" width="14" height="32" rx="6.5" fill="#181F30" stroke="#334155" strokeWidth="1.5" />
            <rect x="131.5" y="71" width="4.5" height="20" rx="2.2" fill={hair.accent} opacity="0.92" />
          </g>
        )}

        {accessory === 'wave_clip' && (
          <g data-layer="accessory-wave-clip">
            <rect
              x="95"
              y="46"
              width="22"
              height="9.5"
              rx="4.7"
              transform="rotate(-14 106 50.5)"
              fill="#141B2B"
              stroke={hair.accent}
              strokeWidth="1.8"
            />
            <path
              d="M 98 52 Q 102 47 106 51 T 114 49"
              fill="none"
              stroke={hair.accent}
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          </g>
        )}

        {accessory === 'cat_ears' && (
          <g data-layer="accessory-cat-ears">
            {/* Left cyber cat ear */}
            <path
              d="M 41 38 L 34 12 L 62 24 Z"
              fill="#181F30"
              stroke={hair.accent}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="M 44 34 L 40 19 L 55 26 Z" fill={hair.accent} opacity="0.72" />
            {/* Right cyber cat ear */}
            <path
              d="M 119 38 L 126 12 L 98 24 Z"
              fill="#181F30"
              stroke={hair.accent}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="M 116 34 L 120 19 L 105 26 Z" fill={hair.accent} opacity="0.72" />
          </g>
        )}
      </g>

      {/* Outer Status Ring */}
      <circle
        cx="80"
        cy="80"
        r="74"
        fill="none"
        stroke={ringStroke}
        strokeWidth={state === 'idle' ? '2.5' : '3.5'}
      />
    </svg>
  )
})
