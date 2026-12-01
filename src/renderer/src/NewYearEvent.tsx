import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Play, Snowflake, Sparkles, X } from 'lucide-react'
import type { Track } from '../../shared/types'
import { useStore } from './store'
import {
  dispatchNewYearGreetingEvent,
  getNewYearEventSnapshotKey,
  getNewYearEventState,
  getNewYearGreetingText,
  hasShownNewYearGreeting,
  markNewYearGreetingShown,
  subscribeDebugDateChanges,
  type NewYearEventState
} from './utils/newYearEvent'

const BANNER_DISMISSED_PREFIX = 'wave_ny_banner_dismissed_'

export async function launchNewYearPlaylist(): Promise<boolean> {
  const { playList, notify } = useStore.getState()
  const queries = ['Новогодние хиты Новый год', 'Last Christmas All I Want for Christmas']
  const seen = new Set<string>()
  const collected: Track[] = []

  for (const q of queries) {
    try {
      const res = await window.api.search(q)
      const batch = [...(res.deezer ?? []), ...(res.youtube ?? [])]
      for (const t of batch) {
        const key = `${t.artist.toLowerCase().trim()}::${t.title.toLowerCase().trim()}`
        if (!seen.has(key)) {
          seen.add(key)
          collected.push(t)
        }
        if (collected.length >= 25) break
      }
    } catch {
      /* try next query */
    }
    if (collected.length >= 25) break
  }

  if (collected.length > 0) {
    playList(collected, 0)
    notify(`Запущена новогодняя подборка (${collected.length} треков)`)
    return true
  }
  notify('Не удалось загрузить новогоднюю подборку — проверьте подключение')
  return false
}

function useNewYearEventGate(): NewYearEventState {
  useSyncExternalStore(subscribeDebugDateChanges, getNewYearEventSnapshotKey, getNewYearEventSnapshotKey)
  return getNewYearEventState()
}

function NewYearCountdownBannerInner({ state }: { state: NewYearEventState }) {
  const dismissKey = `${BANNER_DISMISSED_PREFIX}${state.year}`
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(dismissKey) === '1'
    } catch {
      return false
    }
  })
  const [loading, setLoading] = useState(false)

  if (dismissed) return null

  const handleDismiss = (): void => {
    setDismissed(true)
    try {
      window.sessionStorage.setItem(dismissKey, '1')
    } catch {
      /* ignore */
    }
  }

  const handleLaunch = async (): Promise<void> => {
    if (loading) return
    setLoading(true)
    try {
      await launchNewYearPlaylist()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      data-testid="ny-event-banner"
      className="mb-5 rounded-2xl border border-amber-300/25 bg-gradient-to-r from-[#0b1f2c]/90 via-[#102b36]/85 to-[#1b2238]/90 px-4 py-3 shadow-lg flex items-center justify-between gap-3 flex-wrap"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-300/30 text-amber-300 flex items-center justify-center shrink-0">
          <Snowflake size={18} />
        </span>
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1">
            <Sparkles size={11} /> Новогоднее настроение Wave
          </div>
          <div className="text-sm font-bold text-white leading-snug truncate">{state.countdownText}</div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleLaunch()}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-300 to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-60 active:scale-95 transition-all shadow-md"
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} className="fill-black" />}
          <span>Новогодняя подборка</span>
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Скрыть новогодний баннер"
          title="Скрыть"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  )
}

/**
 * Strictly gated Stage 1 banner (Dec 1 – Dec 30).
 * Outside Dec 1–30 returns null immediately with zero DOM, zero effects, and 0% CPU.
 */
export function NewYearEventBanner() {
  const state = useNewYearEventGate()
  if (!state.active || state.phase !== 'countdown') return null
  return <NewYearCountdownBannerInner state={state} />
}

function NewYearGreetingModalInner({ year }: { year: number }) {
  const [visible, setVisible] = useState<boolean>(() => !hasShownNewYearGreeting(year))
  const [loading, setLoading] = useState(false)
  const greetingText = getNewYearGreetingText(year)

  useEffect(() => {
    if (!visible) return
    markNewYearGreetingShown(year)
    dispatchNewYearGreetingEvent(greetingText, year)
  }, [visible, year, greetingText])

  if (!visible) return null

  const handleLaunch = async (): Promise<void> => {
    if (loading) return
    setLoading(true)
    try {
      await launchNewYearPlaylist()
      setVisible(false)
    } finally {
      setLoading(false)
    }
  }

  return createPortal(
    <div
      data-testid="ny-greeting-modal"
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="wave-glass-modal relative w-full max-w-md rounded-3xl border border-amber-300/30 bg-gradient-to-b from-[#0f2433]/95 via-[#0e1b26]/95 to-[#0b0f17]/95 p-6 shadow-2xl text-white">
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Закрыть поздравление"
          className="absolute top-4 right-4 p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
        >
          <X size={16} />
        </button>

        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-300/25 to-[#00F5D4]/20 border border-amber-300/35 text-amber-300 flex items-center justify-center mb-4">
          <Sparkles size={22} />
        </div>

        <h2 className="text-xl font-extrabold tracking-tight text-white mb-2">
          С наступающим {year + 1} годом!
        </h2>

        <p className="text-sm text-zinc-200 leading-relaxed mb-5">{greetingText}</p>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLaunch()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-300 to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-60 active:scale-95 transition-all"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} className="fill-black" />}
            <span>Включить новогоднюю подборку</span>
          </button>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-xs active:scale-95 transition-all"
          >
            Спасибо!
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/**
 * Strictly gated Stage 2 one-time greeting card (Dec 31 only).
 * Outside Dec 31 returns null immediately with zero DOM, zero effects, and 0% CPU.
 */
export function NewYearGreetingModal() {
  const state = useNewYearEventGate()
  if (!state.active || state.phase !== 'greeting') return null
  return <NewYearGreetingModalInner key={state.year} year={state.year} />
}
