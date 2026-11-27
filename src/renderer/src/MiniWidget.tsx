import { useEffect, useState } from 'react'
import { Heart, Loader2, Maximize2, Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import type { MiniPlayerCommand, MiniPlayerState } from '../../shared/types'
import { NewYearTreeBackground, SnowfallOverlay } from './NewYearEffects'

function fmtMini(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00'
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const DEFAULT_STATE: MiniPlayerState = {
  track: null,
  playing: false,
  loading: false,
  progress: 0,
  duration: 0,
  liked: false,
  ambient: ['rgba(29, 185, 84, 0.45)', 'rgba(0, 245, 212, 0.32)']
}

export default function MiniWidget() {
  const [state, setState] = useState<MiniPlayerState>(DEFAULT_STATE)
  const [coverBroken, setCoverBroken] = useState(false)
  const [bgBroken, setBgBroken] = useState(false)
  const [docHidden, setDocHidden] = useState<boolean>(() => typeof document !== 'undefined' && document.hidden)
  const [dragSec, setDragSec] = useState<number | null>(null)

  const send = (cmd: MiniPlayerCommand): void => {
    void window.api.miniSendCommand(cmd)
  }

  useEffect(() => {
    let alive = true
    void window.api
      .miniGetState()
      .then((initial) => {
        if (alive && initial) setState(initial)
      })
      .catch(() => undefined)
    const unsub = window.api.onMiniState((next) => {
      setState(next)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Space') {
        e.preventDefault()
        send({ type: 'toggle' })
      } else if (e.key === 'Escape') {
        e.preventDefault()
        send({ type: 'restore' })
      }
    }
    const onVis = (): void => setDocHidden(document.hidden)
    window.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      unsub()
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  useEffect(() => {
    setCoverBroken(false)
    setDragSec(null)
  }, [state.track?.id, state.track?.cover])

  useEffect(() => {
    setBgBroken(false)
  }, [state.customBg?.url])

  const t = state.track
  const safeDuration = state.duration > 0 ? state.duration : t?.duration || 1
  const shownProgress = dragSec !== null ? dragSec : state.progress
  const pct = safeDuration > 0 ? Math.max(0, Math.min(100, (shownProgress / safeDuration) * 100)) : 0
  const bg = state.customBg
  const nyTheme = Boolean(bg?.newYearTheme)
  const customFileActive = Boolean(!nyTheme && bg?.enabled && bg.url && !bgBroken)
  const anyBgActive = nyTheme || customFileActive
  const pauseBg = Boolean((bg?.pauseOnHide ?? true) && docHidden)
  const snow = state.snow

  return (
    <div className="w-full h-full p-1 bg-transparent select-none overflow-hidden">
      <div
        className={`drag-region relative w-full h-full rounded-2xl border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.7)] px-2.5 pt-2 pb-1.5 flex flex-col justify-between overflow-hidden text-white ${
          anyBgActive ? 'bg-[#09090b]' : 'bg-zinc-950/88 backdrop-blur-2xl'
        }`}
      >
        {/* Synced New Year Tree preset or Custom GIF / Image background for Floating Mini-Player */}
        {nyTheme && bg ? (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
            <NewYearTreeBackground
              positioning="absolute"
              compact
              blurPx={bg.blur}
              dimOpacity={bg.dim / 100}
              paused={pauseBg}
            />
            <div
              className="absolute inset-0"
              style={{
                background: `rgba(12, 12, 16, ${Math.min(0.85, (bg.glassOpacity / 100) * 0.6)})`
              }}
            />
          </div>
        ) : customFileActive && bg ? (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
            {!pauseBg && (
              <img
                src={bg.url}
                alt=""
                onError={() => setBgBroken(true)}
                className="w-full h-full object-cover"
                style={{
                  filter: `blur(${bg.blur}px)`,
                  transform: 'scale(1.12)'
                }}
              />
            )}
            <div
              className="absolute inset-0"
              style={{ background: `rgba(8, 8, 12, ${bg.dim / 100})` }}
            />
            <div
              className="absolute inset-0"
              style={{
                background: `rgba(12, 12, 16, ${Math.min(0.85, (bg.glassOpacity / 100) * 0.65)})`
              }}
            />
          </div>
        ) : null}

        {/* Ambient glow synced with current cover */}
        <div
          className={`pointer-events-none absolute -top-12 -left-10 w-36 h-36 rounded-full blur-2xl transition-all duration-700 ${
            nyTheme ? 'opacity-15' : customFileActive ? 'opacity-25' : 'opacity-55'
          }`}
          style={{ background: state.ambient[0] }}
        />
        <div
          className={`pointer-events-none absolute -bottom-12 -right-8 w-32 h-32 rounded-full blur-2xl transition-all duration-700 ${
            nyTheme ? 'opacity-10' : customFileActive ? 'opacity-20' : 'opacity-40'
          }`}
          style={{ background: state.ambient[1] }}
        />

        {/* Synced Snowfall overlay inside Floating Mini-Player */}
        {snow?.enabled && (
          <SnowfallOverlay
            enabled={snow.enabled}
            intensity={snow.intensity}
            speed={snow.speed}
            scale={snow.scale}
            paused={docHidden}
            positioning="absolute"
            densityMultiplier={0.35}
          />
        )}

        {/* Top row: cover + meta + controls + restore button */}
        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
          <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/10 shadow-lg bg-zinc-800/80 flex items-center justify-center">
            {t?.cover && !coverBroken ? (
              <img
                src={t.cover}
                onError={() => setCoverBroken(true)}
                className="w-full h-full object-cover"
                alt=""
              />
            ) : (
              <Music2 size={20} className="text-zinc-500" />
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col justify-between h-14">
            <div className="flex items-start justify-between gap-1">
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold text-white truncate leading-tight" title={t?.title ?? 'Wave Player'}>
                  {t?.title ?? 'Wave'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate leading-tight mt-0.5" title={t?.artist ?? ''}>
                  {t?.artist ?? 'Нет активного трека'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => send({ type: 'restore' })}
                className="no-drag text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0 -mt-0.5 -mr-0.5"
                title="Вернуться в главное окно (Esc)"
              >
                <Maximize2 size={13} />
              </button>
            </div>

            <div className="no-drag flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!t}
                  onClick={() => send({ type: 'prev' })}
                  className="text-zinc-300 hover:text-white disabled:opacity-35 p-0.5 active:scale-95 transition-all"
                  title="Предыдущий трек"
                >
                  <SkipBack size={15} />
                </button>
                <button
                  type="button"
                  disabled={!t}
                  onClick={() => send({ type: 'toggle' })}
                  className="w-7 h-7 rounded-full bg-white text-black disabled:opacity-40 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-[0_0_14px_rgba(255,255,255,0.3)]"
                  title={state.playing ? 'Пауза (Space)' : 'Воспроизвести (Space)'}
                >
                  {state.loading ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : state.playing ? (
                    <Pause size={14} />
                  ) : (
                    <Play size={14} className="ml-0.5 fill-black" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!t}
                  onClick={() => send({ type: 'next' })}
                  className="text-zinc-300 hover:text-white disabled:opacity-35 p-0.5 active:scale-95 transition-all"
                  title="Следующий трек"
                >
                  <SkipForward size={15} />
                </button>
              </div>

              <button
                type="button"
                disabled={!t}
                onClick={() => send({ type: 'toggleLike' })}
                className="text-zinc-400 hover:text-white disabled:opacity-30 p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all"
                title={state.liked ? 'Убрать из избранного' : 'В избранное'}
              >
                <Heart size={15} className={state.liked ? 'fill-accent text-accent' : ''} />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom row: thin interactive progress bar */}
        <div className="no-drag relative z-10 flex items-center gap-2 pt-1">
          <span className="text-[9.5px] text-zinc-400 tabular-nums leading-none w-7 shrink-0">
            {fmtMini(shownProgress)}
          </span>
          <div className="group slider-group relative flex-1 h-4 flex items-center">
            <div className="w-full h-[4px] rounded-full bg-white/20 overflow-hidden pointer-events-none">
              <div
                className="h-full rounded-full bg-[#1db954]"
                style={{ width: `${pct}%` }}
              />
            </div>
            <input
              type="range"
              disabled={!t}
              min={0}
              max={safeDuration}
              step={0.25}
              value={Math.min(shownProgress, safeDuration)}
              onPointerDown={(e) => setDragSec(Number((e.target as HTMLInputElement).value))}
              onChange={(e) => {
                const v = Number(e.target.value)
                setDragSec(v)
                send({ type: 'seek', sec: v })
              }}
              onPointerUp={() => setDragSec(null)}
              onPointerCancel={() => setDragSec(null)}
              className="wave-slider mini-slider absolute inset-0 w-full h-full m-0"
              aria-label="Перемотка трека"
            />
          </div>
          <span className="text-[9.5px] text-zinc-400 tabular-nums leading-none w-7 text-right shrink-0">
            {fmtMini(state.duration)}
          </span>
        </div>
      </div>
    </div>
  )
}
