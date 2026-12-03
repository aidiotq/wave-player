import { useEffect, useRef, useState } from 'react'
import {
  Heart,
  Loader2,
  Maximize2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { MiniPlayerCommand, MiniPlayerState, MiniProgressTick } from '../../shared/types'
import { NewYearTreeBackground, SnowfallOverlay } from './NewYearEffects'

function fmtMini(sec: number | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '0:00'
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function clampUnitVolume(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0.8
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100))
}

const DEFAULT_MINI_STATE: MiniPlayerState = {
  track: null,
  playing: false,
  loading: false,
  progress: 0,
  duration: 0,
  liked: false,
  ambient: ['rgba(29,185,84,0.45)', 'rgba(0,245,212,0.32)'],
  shuffle: false,
  repeat: 'off',
  volume: 0.8,
  muted: false,
  alwaysOnTop: true,
  gameMode: false
}

const DRAG = { WebkitAppRegion: 'drag' } as React.CSSProperties
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

const iconBtnBase =
  'no-drag inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors active:scale-95 outline-none focus:outline-none cursor-pointer'
const iconBtnIdle = 'text-zinc-300 hover:bg-white/12 hover:text-white'
const iconBtnActive = 'text-[#1ed760] hover:bg-[#1ed760]/18'

export default function MiniWidget({ initialState }: { initialState?: MiniPlayerState | null }) {
  const [state, setState] = useState<MiniPlayerState>(() =>
    initialState ? { ...DEFAULT_MINI_STATE, ...initialState } : DEFAULT_MINI_STATE
  )
  const [localVol, setLocalVol] = useState<number>(() => clampUnitVolume(initialState?.volume))
  const [isDraggingVol, setIsDraggingVol] = useState(false)
  const [isDraggingProg, setIsDraggingProg] = useState(false)
  const [dragProgSec, setDragProgSec] = useState(0)
  const [docHidden, setDocHidden] = useState<boolean>(() => typeof document !== 'undefined' && document.hidden)

  const progRef = useRef<HTMLDivElement>(null)
  const volRef = useRef<HTMLDivElement>(null)
  const isDraggingVolRef = useRef(false)
  const isDraggingProgRef = useRef(false)
  const localVolRef = useRef(clampUnitVolume(initialState?.volume))
  const dragProgSecRef = useRef(0)
  const volCooldownUntilRef = useRef(0)
  const progCooldownUntilRef = useRef(0)

  const send = (cmd: MiniPlayerCommand): void => {
    void window.api.miniSendCommand(cmd)
  }

  useEffect(() => {
    const onVis = (): void => setDocHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    let mounted = true

    if (!initialState) {
      window.api
        .miniGetState()
        .then((st) => {
          if (!mounted || !st) return
          setState({ ...DEFAULT_MINI_STATE, ...st })
          const v = clampUnitVolume(st.volume)
          localVolRef.current = v
          setLocalVol(v)
        })
        .catch(() => undefined)
    }

    const unsubState = window.api.onMiniState((s: MiniPlayerState) => {
      if (!mounted || !s) return
      const now = Date.now()
      setState((prev) => ({
        ...DEFAULT_MINI_STATE,
        ...s,
        progress: isDraggingProgRef.current || now < progCooldownUntilRef.current ? prev.progress : s.progress
      }))
      if (!isDraggingVolRef.current && now >= volCooldownUntilRef.current) {
        const v = clampUnitVolume(s.volume)
        localVolRef.current = v
        setLocalVol(v)
      }
    })

    const unsubProgress = window.api.onMiniProgress((tick: MiniProgressTick) => {
      if (!mounted || !tick) return
      const now = Date.now()
      setState((prev) => ({
        ...prev,
        progress: isDraggingProgRef.current || now < progCooldownUntilRef.current ? prev.progress : tick.progress,
        duration: Number.isFinite(tick.duration) && tick.duration > 0 ? tick.duration : prev.duration,
        playing: tick.playing,
        ...(tick.loading !== undefined ? { loading: tick.loading } : {})
      }))
    })

    let cleanedUp = false
    const cleanup = (): void => {
      if (cleanedUp) return
      cleanedUp = true
      mounted = false
      unsubState()
      unsubProgress()
      window.removeEventListener('pagehide', cleanup)
      window.removeEventListener('beforeunload', cleanup)
    }

    window.addEventListener('pagehide', cleanup)
    window.addEventListener('beforeunload', cleanup)

    return cleanup
  }, [initialState])

  const dur = state.duration > 0 ? state.duration : state.track?.duration || 0
  const curProg = isDraggingProg ? dragProgSec : state.progress
  const progPct = dur > 0 ? Math.max(0, Math.min(100, (curProg / dur) * 100)) : 0
  const dispVol = state.muted && !isDraggingVol ? 0 : localVol
  const dispVolPct = Math.round(dispVol * 100)
  const isSuspended = docHidden || Boolean(state.gameMode)

  const computeProgSec = (clientX: number): number => {
    const el = progRef.current
    if (!el || dur <= 0) return 0
    const rect = el.getBoundingClientRect()
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    return frac * dur
  }

  const onProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || dur <= 0) return
    e.stopPropagation()
    isDraggingProgRef.current = true
    setIsDraggingProg(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    const sec = computeProgSec(e.clientX)
    dragProgSecRef.current = sec
    setDragProgSec(sec)
  }

  const onProgressPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingProgRef.current) return
    const sec = computeProgSec(e.clientX)
    dragProgSecRef.current = sec
    setDragProgSec(sec)
  }

  const onProgressPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingProgRef.current) return
    isDraggingProgRef.current = false
    setIsDraggingProg(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    const sec = dragProgSecRef.current
    progCooldownUntilRef.current = Date.now() + 300
    setState((prev) => ({ ...prev, progress: sec }))
    send({ type: 'seek', sec })
  }

  const computeVolUnit = (clientX: number): number => {
    const el = volRef.current
    if (!el) return localVolRef.current
    const rect = el.getBoundingClientRect()
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    return Math.round(frac * 100) / 100
  }

  const commitVolume = (nextVol: number): void => {
    const clamped = clampUnitVolume(nextVol)
    localVolRef.current = clamped
    setLocalVol(clamped)
    volCooldownUntilRef.current = Date.now() + 300
    setState((prev) => ({ ...prev, volume: clamped, muted: clamped === 0 }))
    send({ type: 'setVolume', volume: clamped })
  }

  const onVolumePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    isDraggingVolRef.current = true
    setIsDraggingVol(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    commitVolume(computeVolUnit(e.clientX))
  }

  const onVolumePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingVolRef.current) return
    commitVolume(computeVolUnit(e.clientX))
  }

  const onVolumePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isDraggingVolRef.current) return
    isDraggingVolRef.current = false
    setIsDraggingVol(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    commitVolume(localVolRef.current)
  }

  const onVolumeWheel = (e: React.WheelEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const delta = e.deltaY > 0 ? -0.05 : 0.05
    commitVolume(localVolRef.current + delta)
  }

  const repeatOn = Boolean(state.repeat && state.repeat !== 'off')

  return (
    <div
      style={DRAG}
      className={`w-screen h-screen rounded-2xl overflow-hidden select-none relative bg-zinc-950 text-white ${
        isSuspended ? 'ny-paused' : ''
      }`}
    >
      {/* Background layer (z-0, non-interactive) */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
        {!isSuspended && state.customBg?.newYearTheme ? (
          <NewYearTreeBackground positioning="absolute" compact paused={isSuspended} blurPx={8} dimOpacity={0.35} />
        ) : !isSuspended && state.customBg?.enabled && state.customBg.url ? (
          <img
            src={state.customBg.url}
            alt=""
            className="absolute inset-0 w-full h-full object-cover scale-110"
            style={{
              filter: `blur(${Math.min(18, Math.round((state.customBg.blur ?? 8) * 0.5))}px)`,
              opacity: Math.max(0.25, 1 - (state.customBg.dim ?? 45) / 100)
            }}
          />
        ) : !isSuspended && state.track?.cover ? (
          <img
            src={state.track.cover}
            alt=""
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-40"
          />
        ) : null}

        {!isSuspended && state.snow?.enabled && (
          <SnowfallOverlay
            enabled={Boolean(state.snow.enabled && !isSuspended)}
            intensity={state.snow.intensity}
            speed={state.snow.speed}
            scale={state.snow.scale}
            paused={isSuspended}
            positioning="absolute"
            densityMultiplier={0.32}
          />
        )}

        <div
          className={`absolute inset-0 ${
            isSuspended ? 'bg-zinc-950/95' : 'bg-zinc-950/65 backdrop-blur-xl'
          }`}
        />
      </div>

      {/* Main compact horizontal card layout (z-10) */}
      <div className="relative z-10 flex flex-col justify-between w-full h-full px-3 pt-2.5 pb-2">
        {/* Top row: Left cover (60x60) | Center title/artist + playback controls | Right expand + volume/like */}
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Left: Square rounded cover ~60x60 */}
          <div className="w-[60px] h-[60px] rounded-xl overflow-hidden bg-white/10 shrink-0 shadow-lg flex items-center justify-center">
            {state.track?.cover ? (
              <img
                src={state.track.cover}
                alt=""
                draggable={false}
                className="w-full h-full object-cover"
              />
            ) : (
              <Music2 size={24} strokeWidth={2} className="text-zinc-400" />
            )}
          </div>

          {/* Center: Title + Artist on top, Prev / Play-Pause / Next / Repeat on bottom */}
          <div className="flex-1 min-w-0 h-[60px] flex flex-col justify-between py-0.5">
            <div className="min-w-0 pr-1">
              <div className="text-[13px] font-bold text-white leading-tight truncate">
                {state.track?.title || 'Ничего не играет'}
              </div>
              <div className="text-[11px] text-zinc-400 leading-tight truncate mt-0.5">
                {state.track?.artist || 'Wave'}
              </div>
            </div>

            <div className="flex items-center gap-1 no-drag" style={NO_DRAG}>
              <button
                type="button"
                onClick={() => send({ type: 'prev' })}
                style={NO_DRAG}
                title="Предыдущий трек"
                aria-label="Предыдущий трек"
                className={`${iconBtnBase} ${iconBtnIdle}`}
              >
                <SkipBack size={15} strokeWidth={2} className="fill-current" />
              </button>

              <button
                type="button"
                onClick={() => send({ type: 'toggle' })}
                style={NO_DRAG}
                title={state.playing ? 'Пауза' : 'Воспроизвести'}
                aria-label={state.playing ? 'Пауза' : 'Воспроизвести'}
                className="no-drag inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black hover:scale-105 active:scale-95 transition-transform shadow-md outline-none focus:outline-none cursor-pointer"
              >
                {state.loading ? (
                  <Loader2 size={14} strokeWidth={2.2} className="animate-spin text-black" />
                ) : state.playing ? (
                  <Pause size={13} strokeWidth={2} className="fill-black text-black" />
                ) : (
                  <Play size={13} strokeWidth={2} className="fill-black text-black ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => send({ type: 'next' })}
                style={NO_DRAG}
                title="Следующий трек"
                aria-label="Следующий трек"
                className={`${iconBtnBase} ${iconBtnIdle}`}
              >
                <SkipForward size={15} strokeWidth={2} className="fill-current" />
              </button>

              <button
                type="button"
                onClick={() => send({ type: 'cycleRepeat' })}
                style={NO_DRAG}
                title={
                  state.repeat === 'one'
                    ? 'Повтор одного трека'
                    : state.repeat === 'all'
                      ? 'Повтор плейлиста'
                      : 'Повтор выключен'
                }
                aria-label="Повтор"
                className={`${iconBtnBase} ${repeatOn ? iconBtnActive : iconBtnIdle}`}
              >
                {state.repeat === 'one' ? (
                  <Repeat1 size={14} strokeWidth={2.2} />
                ) : (
                  <Repeat size={14} strokeWidth={2} />
                )}
              </button>
            </div>
          </div>

          {/* Right: Maximize2 top-right, Volume + Like bottom-right */}
          <div className="h-[60px] shrink-0 flex flex-col items-end justify-between py-0.5 no-drag" style={NO_DRAG}>
            <button
              type="button"
              onClick={() => send({ type: 'restoreWindow' })}
              style={NO_DRAG}
              title="Развернуть в основное окно"
              aria-label="Развернуть в основное окно"
              className={`${iconBtnBase} ${iconBtnIdle} -mt-0.5 -mr-0.5`}
            >
              <Maximize2 size={14} strokeWidth={2} />
            </button>

            <div className="flex items-center gap-1 no-drag" style={NO_DRAG} onWheel={onVolumeWheel}>
              <button
                type="button"
                onClick={() => send({ type: 'toggleMute' })}
                style={NO_DRAG}
                title={dispVol === 0 ? 'Включить звук' : `Громкость ${dispVolPct}% (клик — без звука)`}
                aria-label={dispVol === 0 ? 'Включить звук' : 'Выключить звук'}
                className={`${iconBtnBase} ${iconBtnIdle}`}
              >
                {dispVol === 0 ? (
                  <VolumeX size={14} strokeWidth={2} />
                ) : dispVol < 0.5 ? (
                  <Volume1 size={14} strokeWidth={2} />
                ) : (
                  <Volume2 size={14} strokeWidth={2} />
                )}
              </button>

              <div
                ref={volRef}
                role="slider"
                aria-label="Громкость"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={dispVolPct}
                style={NO_DRAG}
                onPointerDown={onVolumePointerDown}
                onPointerMove={onVolumePointerMove}
                onPointerUp={onVolumePointerUp}
                onPointerCancel={onVolumePointerUp}
                className="no-drag w-[46px] h-5 flex items-center cursor-pointer group/vol px-[4px] touch-none"
              >
                <div className="w-full h-1 bg-white/20 rounded-full relative">
                  <div
                    className="absolute inset-y-0 left-0 bg-[#1ed760] rounded-full"
                    style={{ width: `${dispVolPct}%` }}
                  />
                  <div
                    className={`w-2 h-2 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.75)] absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-opacity ${
                      isDraggingVol ? 'opacity-100 scale-110' : 'opacity-0 group-hover/vol:opacity-100'
                    }`}
                    style={{ left: `${dispVolPct}%` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => send({ type: 'toggleLike' })}
                style={NO_DRAG}
                title={state.liked ? 'Убрать из любимых' : 'В любимые'}
                aria-label={state.liked ? 'Убрать из любимых' : 'В любимые'}
                className={`${iconBtnBase} ${state.liked ? iconBtnActive : iconBtnIdle}`}
              >
                <Heart size={14} strokeWidth={2} className={state.liked ? 'fill-[#1ed760] text-[#1ed760]' : ''} />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom full-width progress bar row */}
        <div className="flex items-center gap-2 select-none no-drag pt-1" style={NO_DRAG}>
          <span className="text-[10px] text-zinc-400 font-mono tabular-nums w-8 text-right shrink-0">
            {fmtMini(curProg)}
          </span>
          <div
            ref={progRef}
            role="slider"
            aria-label="Позиция трека"
            aria-valuemin={0}
            aria-valuemax={Math.round(dur)}
            aria-valuenow={Math.round(curProg)}
            style={NO_DRAG}
            onPointerDown={onProgressPointerDown}
            onPointerMove={onProgressPointerMove}
            onPointerUp={onProgressPointerUp}
            onPointerCancel={onProgressPointerUp}
            className="no-drag flex-1 h-4 flex items-center cursor-pointer group/prog px-[5px] touch-none"
          >
            <div className="w-full h-1 bg-white/20 rounded-full relative">
              {dur > 0 &&
                state.moments &&
                state.moments.length > 0 &&
                state.moments.map((m, idx) => {
                  const leftPct = Math.max(0, Math.min(100, (m.startSec / dur) * 100))
                  const rightPct = Math.max(leftPct, Math.min(100, (m.endSec / dur) * 100))
                  const widthPct = Math.max(0.8, rightPct - leftPct)
                  const activeMoments = state.momentMode !== 'full'
                  return (
                    <div
                      key={`mm-${idx}`}
                      className={`absolute inset-y-0 rounded-full pointer-events-none ${
                        activeMoments ? 'bg-[#00F5D4]/65' : 'bg-[#00F5D4]/25'
                      }`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  )
                })}
              <div
                className="absolute inset-y-0 left-0 bg-[#1ed760] rounded-full"
                style={{ width: `${progPct}%` }}
              />
              <div
                className={`w-2.5 h-2.5 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.75)] absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-[opacity,transform] ${
                  isDraggingProg
                    ? 'opacity-100 scale-110'
                    : 'opacity-0 scale-90 group-hover/prog:opacity-100 group-hover/prog:scale-100'
                }`}
                style={{ left: `${progPct}%` }}
              />
            </div>
          </div>
          <span className="text-[10px] text-zinc-400 font-mono tabular-nums w-8 text-left shrink-0">
            {fmtMini(dur)}
          </span>
        </div>
      </div>
    </div>
  )
}
