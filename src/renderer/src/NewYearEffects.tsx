import { useEffect, useId, useRef, useState } from 'react'

export interface SnowfallOverlayProps {
  enabled: boolean
  /** Number of snowflakes (20..150) */
  intensity: number
  /** Fall speed multiplier (0.5..2.5) */
  speed: number
  /** Size & glow brightness multiplier (0.5..1.5) */
  scale: number
  /** External pause flag (e.g. main window minimized/hidden to tray) */
  paused?: boolean
  /** 'fixed' for main window, 'absolute' for MiniWidget / preview cards */
  positioning?: 'fixed' | 'absolute'
  /** Scale count proportionally for compact containers such as MiniWidget */
  densityMultiplier?: number
}

interface Snowflake {
  x: number
  y: number
  depth: number
  baseRadius: number
  baseOpacity: number
  vy: number
  swayAmp: number
  swayFreq: number
  swayPhase: number
  driftX: number
  spriteIdx: number
}

function createSnowSprites(): HTMLCanvasElement[] {
  const palettes: [string, string, string][] = [
    ['rgba(255,255,255,1)', 'rgba(240,249,255,0.58)', 'rgba(240,249,255,0)'],
    ['rgba(255,255,255,0.96)', 'rgba(186,230,253,0.52)', 'rgba(186,230,253,0)'],
    ['rgba(255,252,240,0.96)', 'rgba(204,251,241,0.45)', 'rgba(204,251,241,0)']
  ]
  return palettes.map(([inner, mid, outer]) => {
    const size = 32
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const g = c.getContext('2d')
    if (g) {
      const half = size / 2
      const grad = g.createRadialGradient(half, half, 0, half, half, half)
      grad.addColorStop(0, inner)
      grad.addColorStop(0.32, mid)
      grad.addColorStop(1, outer)
      g.fillStyle = grad
      g.fillRect(0, 0, size, size)
    }
    return c
  })
}

function makeFlake(width: number, height: number, spawnAtTop: boolean): Snowflake {
  const depth = 0.28 + Math.random() * 0.72
  return {
    x: Math.random() * Math.max(1, width),
    y: spawnAtTop ? -12 - Math.random() * Math.min(80, height * 0.25) : Math.random() * Math.max(1, height),
    depth,
    baseRadius: (1.5 + Math.random() * 2.9) * (0.45 + depth * 0.85),
    baseOpacity: (0.24 + Math.random() * 0.56) * (0.45 + depth * 0.65),
    vy: (24 + Math.random() * 44) * (0.45 + depth * 0.8),
    swayAmp: (7 + Math.random() * 20) * (0.5 + depth * 0.65),
    swayFreq: 0.45 + Math.random() * 0.85,
    swayPhase: Math.random() * Math.PI * 2,
    driftX: (-4 + Math.random() * 14) * (0.4 + depth * 0.6),
    spriteIdx: Math.floor(Math.random() * 3)
  }
}

export function SnowfallOverlay({
  enabled,
  intensity,
  speed,
  scale,
  paused = false,
  positioning = 'fixed',
  densityMultiplier = 1
}: SnowfallOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const flakesRef = useRef<Snowflake[]>([])
  const spritesRef = useRef<HTMLCanvasElement[] | null>(null)
  const elapsedRef = useRef(0)
  const [docHidden, setDocHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && document.visibilityState !== 'visible'
  )

  const configRef = useRef({
    targetCount: Math.max(8, Math.round(intensity * densityMultiplier)),
    speed,
    scale
  })
  configRef.current = {
    targetCount: Math.max(8, Math.round(intensity * densityMultiplier)),
    speed,
    scale
  }

  useEffect(() => {
    const onVis = (): void => setDocHidden(document.visibilityState !== 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Clear cached snow flakes when snowfall is completely disabled/unmounted
  useEffect(() => {
    if (!enabled) {
      flakesRef.current = []
      spritesRef.current = null
    }
  }, [enabled])

  const isPaused = paused || docHidden

  useEffect(() => {
    if (!enabled || isPaused) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    if (!spritesRef.current) {
      spritesRef.current = createSnowSprites()
    }
    const sprites = spritesRef.current
    const flakes = flakesRef.current

    let width = 0
    let height = 0

    const syncSize = (): void => {
      const rect = canvas.getBoundingClientRect()
      const nextW = Math.max(1, Math.round(rect.width))
      const nextH = Math.max(1, Math.round(rect.height))
      if (nextW === width && nextH === height && canvas.width === nextW && canvas.height === nextH) return
      width = nextW
      height = nextH
      // Use 1x backing resolution for soft radial bokeh sprites — visually identical at 2-4x lower fill cost
      canvas.width = width
      canvas.height = height
      ctx.setTransform(1, 0, 0, 1, 0, 0)
    }

    syncSize()

    const initialCount = configRef.current.targetCount
    if (flakes.length === 0) {
      for (let i = 0; i < initialCount; i++) {
        flakes.push(makeFlake(width, height, false))
      }
    }

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null
    ro?.observe(canvas)
    window.addEventListener('resize', syncSize)

    // Cap snowfall rendering to ~25–27 FPS (within 24–30 FPS budget) using timer + rAF
    // so high-refresh displays (144/165Hz) don't wake the renderer 165 times/sec
    const MIN_FRAME_MS = 38
    let rafId = 0
    let timerId: ReturnType<typeof setTimeout> | undefined
    let alive = true
    let lastDraw = performance.now() - MIN_FRAME_MS

    const scheduleNext = (): void => {
      if (!alive) return
      timerId = setTimeout(() => {
        timerId = undefined
        if (!alive) return
        rafId = window.requestAnimationFrame(tick)
      }, MIN_FRAME_MS)
    }

    const tick = (now: number): void => {
      if (!alive) return
      const deltaMs = now - lastDraw
      const dt = Math.min(0.1, Math.max(0.001, deltaMs / 1000))
      lastDraw = now
      elapsedRef.current += dt
      const elapsed = elapsedRef.current

      const { targetCount, speed: spd, scale: scl } = configRef.current

      // Smoothly adjust snowflake count without resetting live flakes
      while (flakes.length < targetCount) {
        flakes.push(makeFlake(width, height, flakes.length > 0 && Math.random() < 0.55))
      }
      if (flakes.length > targetCount) {
        flakes.length = targetCount
      }

      ctx.clearRect(0, 0, width, height)

      // Brightness boost scales gently alongside snowflake size (0.5..1.5)
      const brightnessBoost = 0.65 + scl * 0.38

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i]
        f.y += f.vy * spd * dt
        f.x += f.driftX * spd * dt

        const swayOffset = Math.sin(elapsed * f.swayFreq + f.swayPhase) * f.swayAmp
        const drawX = f.x + swayOffset
        const drawR = Math.max(1.2, f.baseRadius * scl * 1.45)

        if (f.y - drawR > height + 8) {
          flakes[i] = makeFlake(width, height, true)
          continue
        }
        if (f.x < -36) f.x = width + 30
        else if (f.x > width + 36) f.x = -30

        const alpha = Math.min(0.95, Math.max(0.08, f.baseOpacity * brightnessBoost))
        ctx.globalAlpha = alpha
        const sprite = sprites[f.spriteIdx] || sprites[0]
        ctx.drawImage(sprite, drawX - drawR, f.y - drawR, drawR * 2, drawR * 2)
      }
      ctx.globalAlpha = 1
      scheduleNext()
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      alive = false
      if (timerId !== undefined) clearTimeout(timerId)
      if (rafId) window.cancelAnimationFrame(rafId)
      ro?.disconnect()
      window.removeEventListener('resize', syncSize)
    }
  }, [enabled, isPaused])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ contain: 'strict', transform: 'translateZ(0)' }}
      className={`${positioning === 'absolute' ? 'absolute' : 'fixed'} inset-0 pointer-events-none z-40 w-full h-full select-none`}
    />
  )
}

export interface NewYearTreeBackgroundProps {
  /** Override blur in px (for MiniWidget / Settings preview); defaults to CSS var(--bg-blur, 12px) */
  blurPx?: number
  /** Override dimming alpha 0..1; defaults to CSS var(--bg-dim, 0.40) */
  dimOpacity?: number
  /** Pause CSS animations when window is hidden/minimized */
  paused?: boolean
  /** 'fixed' for main window background, 'absolute' for MiniWidget / preview cards */
  positioning?: 'fixed' | 'absolute'
  /** Compact framing centered on the tree (great for MiniWidget & Settings card) */
  compact?: boolean
  background?: boolean
}

interface GarlandLight {
  x: number
  y: number
  color: string
  r: number
  dur: number
  delay: number
}

interface Ornament {
  x: number
  y: number
  r: number
  kind: 'gold' | 'ruby' | 'emerald' | 'pearl'
  glow: string
}

const GARLAND_LIGHTS: GarlandLight[] = [
  // Tier 1 (upper)
  { x: 585, y: 206, color: '#fff3cf', r: 4.5, dur: 3.4, delay: -0.4 },
  { x: 618, y: 222, color: '#ffd166', r: 5.0, dur: 4.2, delay: -1.7 },
  { x: 652, y: 224, color: '#ff5c7c', r: 4.8, dur: 3.8, delay: -2.6 },
  { x: 686, y: 214, color: '#34f5c5', r: 4.6, dur: 4.6, delay: -0.9 },
  { x: 714, y: 200, color: '#fff3cf', r: 4.4, dur: 3.5, delay: -2.1 },

  // Tier 2
  { x: 526, y: 304, color: '#ffd166', r: 5.4, dur: 4.1, delay: -1.1 },
  { x: 565, y: 325, color: '#fff3cf', r: 5.0, dur: 3.3, delay: -2.8 },
  { x: 608, y: 336, color: '#34f5c5', r: 5.2, dur: 4.9, delay: -0.5 },
  { x: 654, y: 337, color: '#ff9e44', r: 5.5, dur: 3.7, delay: -1.9 },
  { x: 699, y: 328, color: '#ff4d6d', r: 5.0, dur: 4.4, delay: -3.1 },
  { x: 742, y: 312, color: '#fff3cf', r: 5.2, dur: 3.6, delay: -0.7 },
  { x: 774, y: 294, color: '#ffd166', r: 4.8, dur: 5.0, delay: -2.3 },

  // Tier 3
  { x: 470, y: 422, color: '#34f5c5', r: 5.5, dur: 4.5, delay: -1.6 },
  { x: 514, y: 446, color: '#ffd166', r: 6.0, dur: 3.6, delay: -0.2 },
  { x: 562, y: 461, color: '#ff4d6d', r: 5.6, dur: 4.8, delay: -2.9 },
  { x: 614, y: 468, color: '#fff3cf', r: 5.8, dur: 3.2, delay: -1.4 },
  { x: 668, y: 466, color: '#ffd166', r: 6.2, dur: 4.3, delay: -3.5 },
  { x: 720, y: 456, color: '#34f5c5', r: 5.4, dur: 3.9, delay: -0.8 },
  { x: 770, y: 438, color: '#ff9e44', r: 5.8, dur: 4.7, delay: -2.4 },
  { x: 816, y: 414, color: '#fff3cf', r: 5.2, dur: 3.5, delay: -1.2 },

  // Tier 4
  { x: 416, y: 548, color: '#ff9e44', r: 6.0, dur: 4.4, delay: -2.0 },
  { x: 466, y: 576, color: '#fff3cf', r: 6.2, dur: 3.7, delay: -0.6 },
  { x: 522, y: 594, color: '#34f5c5', r: 5.8, dur: 5.1, delay: -3.2 },
  { x: 580, y: 604, color: '#ff4d6d', r: 6.0, dur: 3.9, delay: -1.5 },
  { x: 640, y: 606, color: '#ffd166', r: 6.5, dur: 4.6, delay: -2.7 },
  { x: 702, y: 600, color: '#fff3cf', r: 6.0, dur: 3.3, delay: -0.9 },
  { x: 762, y: 585, color: '#ffd166', r: 6.2, dur: 4.8, delay: -1.8 },
  { x: 818, y: 564, color: '#34f5c5', r: 5.8, dur: 3.8, delay: -3.0 },
  { x: 868, y: 538, color: '#ff4d6d', r: 5.6, dur: 4.2, delay: -0.4 },

  // Tier 5 (lower skirt)
  { x: 374, y: 678, color: '#ffd166', r: 6.2, dur: 4.0, delay: -1.3 },
  { x: 444, y: 702, color: '#ff4d6d', r: 6.0, dur: 4.9, delay: -2.5 },
  { x: 524, y: 716, color: '#fff3cf', r: 6.4, dur: 3.4, delay: -0.5 },
  { x: 608, y: 722, color: '#34f5c5', r: 6.2, dur: 4.7, delay: -3.4 },
  { x: 696, y: 718, color: '#ff9e44', r: 6.5, dur: 3.8, delay: -1.7 },
  { x: 782, y: 706, color: '#ffd166', r: 6.2, dur: 4.5, delay: -2.9 },
  { x: 860, y: 686, color: '#fff3cf', r: 5.8, dur: 3.6, delay: -0.8 },
  { x: 918, y: 664, color: '#34f5c5', r: 5.6, dur: 5.2, delay: -2.2 }
]

const ORNAMENTS: Ornament[] = [
  { x: 632, y: 178, r: 12, kind: 'gold', glow: 'rgba(255, 209, 102, 0.55)' },
  { x: 675, y: 244, r: 14, kind: 'ruby', glow: 'rgba(255, 77, 109, 0.52)' },
  { x: 582, y: 266, r: 13, kind: 'pearl', glow: 'rgba(255, 245, 214, 0.5)' },
  { x: 642, y: 294, r: 15, kind: 'emerald', glow: 'rgba(16, 185, 129, 0.52)' },
  { x: 724, y: 356, r: 16, kind: 'gold', glow: 'rgba(255, 209, 102, 0.55)' },
  { x: 544, y: 374, r: 16, kind: 'ruby', glow: 'rgba(255, 77, 109, 0.55)' },
  { x: 618, y: 398, r: 14, kind: 'pearl', glow: 'rgba(255, 245, 214, 0.5)' },
  { x: 694, y: 414, r: 15, kind: 'emerald', glow: 'rgba(16, 185, 129, 0.52)' },
  { x: 780, y: 472, r: 17, kind: 'ruby', glow: 'rgba(255, 77, 109, 0.55)' },
  { x: 492, y: 496, r: 17, kind: 'gold', glow: 'rgba(255, 209, 102, 0.58)' },
  { x: 584, y: 520, r: 18, kind: 'emerald', glow: 'rgba(16, 185, 129, 0.55)' },
  { x: 676, y: 530, r: 16, kind: 'pearl', glow: 'rgba(255, 245, 214, 0.55)' },
  { x: 748, y: 546, r: 18, kind: 'gold', glow: 'rgba(255, 209, 102, 0.58)' },
  { x: 446, y: 616, r: 18, kind: 'pearl', glow: 'rgba(255, 245, 214, 0.52)' },
  { x: 540, y: 644, r: 20, kind: 'ruby', glow: 'rgba(255, 77, 109, 0.58)' },
  { x: 636, y: 656, r: 19, kind: 'gold', glow: 'rgba(255, 209, 102, 0.6)' },
  { x: 734, y: 648, r: 19, kind: 'emerald', glow: 'rgba(16, 185, 129, 0.55)' },
  { x: 834, y: 616, r: 18, kind: 'ruby', glow: 'rgba(255, 77, 109, 0.55)' },
  { x: 882, y: 672, r: 16, kind: 'gold', glow: 'rgba(255, 209, 102, 0.55)' },
  { x: 412, y: 676, r: 16, kind: 'emerald', glow: 'rgba(16, 185, 129, 0.5)' }
]

const AMBIENT_BOKEH = [
  { x: 145, y: 180, r: 52, color: '#ffd166', dur: 6.4, delay: -1.2 },
  { x: 255, y: 390, r: 38, color: '#34f5c5', dur: 5.8, delay: -3.1 },
  { x: 120, y: 580, r: 62, color: '#ff6b81', dur: 7.2, delay: -0.7 },
  { x: 310, y: 660, r: 34, color: '#fff3cf', dur: 5.2, delay: -2.4 },
  { x: 1055, y: 190, r: 54, color: '#34f5c5', dur: 6.8, delay: -2.8 },
  { x: 1120, y: 420, r: 46, color: '#ffd166', dur: 5.6, delay: -0.9 },
  { x: 1030, y: 610, r: 58, color: '#ff5c7c', dur: 6.9, delay: -3.6 },
  { x: 940, y: 260, r: 30, color: '#fff3cf', dur: 4.9, delay: -1.7 }
]

const NIGHT_STARS = [
  { x: 96, y: 74, r: 1.8, dur: 3.4, delay: -0.5 },
  { x: 210, y: 110, r: 1.5, dur: 4.2, delay: -2.1 },
  { x: 332, y: 64, r: 2.0, dur: 3.8, delay: -1.2 },
  { x: 446, y: 98, r: 1.4, dur: 4.6, delay: -3.0 },
  { x: 520, y: 54, r: 1.7, dur: 3.2, delay: -0.8 },
  { x: 776, y: 62, r: 1.9, dur: 4.1, delay: -1.9 },
  { x: 892, y: 106, r: 1.5, dur: 3.6, delay: -2.7 },
  { x: 1018, y: 72, r: 2.1, dur: 4.5, delay: -0.4 },
  { x: 1132, y: 128, r: 1.6, dur: 3.9, delay: -2.3 }
]

export function NewYearTreeBackground({
  blurPx,
  dimOpacity,
  paused = false,
  positioning = 'fixed',
  compact = false,
  background = false
}: NewYearTreeBackgroundProps) {
  const uid = useId().replace(/:/g, '')
  const [docHidden, setDocHidden] = useState<boolean>(() => typeof document !== 'undefined' && document.hidden)

  useEffect(() => {
    const onVis = (): void => setDocHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const isPaused = paused || docHidden
  const blurFilter = blurPx !== undefined ? `blur(${blurPx}px)` : 'blur(var(--bg-blur, 12px))'
  const dimBg =
    dimOpacity !== undefined ? `rgba(8, 8, 12, ${dimOpacity})` : 'rgba(8, 8, 12, var(--bg-dim, 0.40))'

  const ballFill = (kind: Ornament['kind']): string => {
    if (kind === 'gold') return `url(#${uid}-ball-gold)`
    if (kind === 'ruby') return `url(#${uid}-ball-ruby)`
    if (kind === 'emerald') return `url(#${uid}-ball-emerald)`
    return `url(#${uid}-ball-pearl)`
  }

  return (
    <div
      className={`${positioning === 'absolute' ? 'absolute' : 'fixed'} inset-0 z-0 pointer-events-none overflow-hidden select-none ${
        isPaused ? 'ny-paused' : ''
      } ${background ? 'z-0' : ''}`}
      aria-hidden="true"
    >
      {/* Blurred & slightly scaled animated festive night scene so blur never leaves light borders */}
      <div
        className="w-full h-full"
        style={{
          filter: blurFilter,
          transform: 'scale(1.12)',
          willChange: 'transform',
          background:
            'radial-gradient(ellipse 68% 72% at 54% 62%, rgba(255, 194, 84, 0.16), rgba(13, 74, 58, 0.22) 44%, rgba(5, 11, 24, 0.96) 82%), linear-gradient(180deg, #040814 0%, #071527 42%, #081c22 76%, #050a12 100%)'
        }}
      >
        <svg
          viewBox={compact ? '220 40 840 720' : '0 0 1280 760'}
          preserveAspectRatio="xMidYMid slice"
          className="w-full h-full block"
        >
          <defs>
            {/* Soft warm halo behind the Christmas tree */}
            <radialGradient id={`${uid}-tree-aura`} cx="50%" cy="56%" r="48%">
              <stop offset="0%" stopColor="#ffd166" stopOpacity="0.34" />
              <stop offset="42%" stopColor="#10b981" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#040814" stopOpacity="0" />
            </radialGradient>

            {/* Layered dark pine foliage gradients */}
            <linearGradient id={`${uid}-pine-deep`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#124a36" />
              <stop offset="55%" stopColor="#092d21" />
              <stop offset="100%" stopColor="#041711" />
            </linearGradient>
            <linearGradient id={`${uid}-pine-mid`} x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="#195c44" />
              <stop offset="50%" stopColor="#0c3a2a" />
              <stop offset="100%" stopColor="#051c14" />
            </linearGradient>
            <linearGradient id={`${uid}-pine-top`} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#1e6f52" />
              <stop offset="60%" stopColor="#0e4230" />
              <stop offset="100%" stopColor="#062118" />
            </linearGradient>

            {/* Star topper halo */}
            <radialGradient id={`${uid}-star-glow`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fff8dc" stopOpacity="1" />
              <stop offset="32%" stopColor="#ffd166" stopOpacity="0.72" />
              <stop offset="68%" stopColor="#ff9f1c" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ff9f1c" stopOpacity="0" />
            </radialGradient>

            {/* 4 Festive glass ornament finishes */}
            <radialGradient id={`${uid}-ball-gold`} cx="35%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#fff7d6" />
              <stop offset="35%" stopColor="#ffd166" />
              <stop offset="75%" stopColor="#c98a18" />
              <stop offset="100%" stopColor="#5e3a04" />
            </radialGradient>
            <radialGradient id={`${uid}-ball-ruby`} cx="35%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#ffc2cf" />
              <stop offset="35%" stopColor="#ff3b6b" />
              <stop offset="75%" stopColor="#a4133c" />
              <stop offset="100%" stopColor="#4a081b" />
            </radialGradient>
            <radialGradient id={`${uid}-ball-emerald`} cx="35%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#ccfbf1" />
              <stop offset="35%" stopColor="#10e5a8" />
              <stop offset="75%" stopColor="#058460" />
              <stop offset="100%" stopColor="#023d2d" />
            </radialGradient>
            <radialGradient id={`${uid}-ball-pearl`} cx="35%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="40%" stopColor="#fef3c7" />
              <stop offset="78%" stopColor="#d6c6a5" />
              <stop offset="100%" stopColor="#6b5e4c" />
            </radialGradient>

            {/* Soft ground snow mist */}
            <radialGradient id={`${uid}-snow-ground`} cx="50%" cy="100%" r="65%">
              <stop offset="0%" stopColor="#a7f3d0" stopOpacity="0.2" />
              <stop offset="45%" stopColor="#bae6fd" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#040814" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Subtle night stars (static inside blurred SVG to avoid 60–165Hz full-screen blur & backdrop-filter repaints) */}
          {NIGHT_STARS.map((s, idx) => (
            <circle
              key={`st-${idx}`}
              cx={s.x}
              cy={s.y}
              r={s.r}
              fill="#e0f2fe"
              opacity="0.82"
            />
          ))}

          {/* Wide ambient bokeh orbs around edges for rich glass illumination across the full window */}
          {AMBIENT_BOKEH.map((b, idx) => (
            <circle
              key={`bk-${idx}`}
              cx={b.x}
              cy={b.y}
              r={b.r}
              fill={b.color}
              opacity="0.44"
            />
          ))}

          {/* Warm aura behind the tree */}
          <ellipse cx="640" cy="450" rx="430" ry="340" fill={`url(#${uid}-tree-aura)`} />

          {/* Soft wintry mist at the bottom */}
          <ellipse cx="640" cy="755" rx="640" ry="125" fill={`url(#${uid}-snow-ground)`} />

          {/* Fluffy multi-tiered Christmas tree silhouette (organic drooping boughs) */}
          <g>
            {/* Base trunk shadow */}
            <rect x="614" y="690" width="52" height="72" rx="10" fill="#1b120c" opacity="0.85" />

            {/* Tier 5 (widest lower skirt) */}
            <path
              d="M640 430 C748 518 852 605 958 688 Q892 710 830 694 Q770 726 704 712 Q640 736 576 712 Q510 726 450 694 Q388 710 322 688 C428 605 532 518 640 430 Z"
              fill={`url(#${uid}-pine-deep)`}
            />

            {/* Tier 4 */}
            <path
              d="M640 342 C734 422 824 498 906 574 Q846 594 790 580 Q736 608 684 596 Q640 618 596 596 Q544 608 490 580 Q434 594 374 574 C456 498 546 422 640 342 Z"
              fill={`url(#${uid}-pine-mid)`}
            />

            {/* Tier 3 */}
            <path
              d="M640 256 C718 326 792 392 854 458 Q802 476 756 464 Q712 488 672 478 Q640 496 608 478 Q568 488 524 464 Q478 476 426 458 C488 392 562 326 640 256 Z"
              fill={`url(#${uid}-pine-deep)`}
            />

            {/* Tier 2 */}
            <path
              d="M640 176 C702 238 756 292 802 346 Q760 362 722 352 Q688 370 660 362 Q640 376 620 362 Q592 370 558 352 Q520 362 478 346 C524 292 578 238 640 176 Z"
              fill={`url(#${uid}-pine-mid)`}
            />

            {/* Tier 1 (crown) */}
            <path
              d="M640 104 C684 156 720 198 748 238 Q716 250 688 242 Q662 256 640 248 Q618 256 592 242 Q564 250 532 238 C560 198 596 156 640 104 Z"
              fill={`url(#${uid}-pine-top)`}
            />
          </g>

          {/* Subtle golden garland threads draping across the boughs */}
          <g fill="none" stroke="rgba(255, 224, 152, 0.24)" strokeWidth="2.5" strokeLinecap="round">
            <path d="M578 202 Q648 242 718 198" />
            <path d="M518 300 Q648 362 780 290" />
            <path d="M462 418 Q646 496 824 410" />
            <path d="M408 544 Q644 636 876 534" />
            <path d="M366 674 Q646 748 926 660" />
          </g>

          {/* Glowing bokeh fairy lights along the garlands */}
          <g>
            {GARLAND_LIGHTS.map((l, idx) => (
              <g key={`gl-${idx}`}>
                <circle cx={l.x} cy={l.y} r={l.r * 3.8} fill={l.color} opacity="0.24" />
                <circle cx={l.x} cy={l.y} r={l.r * 2.0} fill={l.color} opacity="0.5" />
                <circle cx={l.x} cy={l.y} r={l.r} fill={l.color} opacity="0.96" />
              </g>
            ))}
          </g>

          {/* Glossy Christmas baubles (gold, ruby, emerald, warm white) */}
          <g>
            {ORNAMENTS.map((o, idx) => (
              <g key={`or-${idx}`}>
                <circle cx={o.x} cy={o.y} r={o.r * 2.15} fill={o.glow} opacity="0.34" />
                <circle cx={o.x} cy={o.y} r={o.r} fill={ballFill(o.kind)} />
                <circle
                  cx={o.x - o.r * 0.3}
                  cy={o.y - o.r * 0.32}
                  r={Math.max(2.2, o.r * 0.26)}
                  fill="#ffffff"
                  opacity="0.72"
                />
              </g>
            ))}
          </g>

          {/* Radiant golden star on top of the tree */}
          <g>
            <circle cx="640" cy="96" r="78" fill={`url(#${uid}-star-glow)`} />
            <path
              d="M640 54 L649 82 L678 86 L654 103 L662 132 L640 115 L618 132 L626 103 L602 86 L631 82 Z"
              fill="#fff3c4"
            />
            <circle cx="640" cy="96" r="10" fill="#ffffff" opacity="0.92" />
          </g>
        </svg>
      </div>

      {/* Adjustable dimming veil so tracks and UI typography always remain crisp and legible */}
      <div
        className="absolute inset-0 transition-colors duration-200"
        style={{ background: dimBg }}
      />
    </div>
  )
}
