import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  CloudDownload,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Headphones,
  Heart,
  Home,
  Library,
  ListPlus,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  Mic2,
  Minus,
  Moon,
  MoreHorizontal,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { SUPPORT_CONFIG } from '../../config/support'
import type { LyricsData, Track } from '../../shared/types'
import { EQ_LABELS, EQ_PRESETS, fmt, getAnalyser } from './audio'
import { useStore, type View } from './store'

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const current = useStore((s) => s.current)

  useEffect(() => {
    void window.api.winIsMaximized().then(setMaximized).catch(() => undefined)
    return window.api.onMaximized(setMaximized)
  }, [])

  return (
    <header className="drag-region relative z-20 h-10 px-4 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#1ED760] to-[#00F5D4] text-black flex items-center justify-center shadow-[0_0_12px_rgba(30,215,96,0.45)] shrink-0">
          <Music2 size={14} strokeWidth={2.5} />
        </span>
        <span className="font-bold text-sm tracking-tight text-white">Wave Player</span>
        {current && (
          <span className="hidden md:inline-block text-xs text-zinc-400 truncate max-w-sm pl-2 border-l border-white/10">
            {current.artist} — {current.title}
          </span>
        )}
      </div>

      <div className="no-drag flex items-center gap-1">
        <button
          onClick={() => void window.api.winMinimize()}
          className="w-8 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
          title="Свернуть"
        >
          <Minus size={14} />
        </button>
        <button
          onClick={() => void window.api.winToggleMaximize()}
          className="w-8 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
          title={maximized ? 'Восстановить' : 'Развернуть'}
        >
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          onClick={() => void window.api.winClose()}
          className="w-8 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-rose-500/80 active:scale-95 transition-all"
          title="Закрыть"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}

export function PlayingBars({ playing }: { playing: boolean }) {
  return (
    <span className="inline-flex items-end gap-[2.5px] h-4 w-4 justify-center" aria-hidden="true">
      <span
        className={`w-[3px] rounded-full bg-gradient-to-t from-[#1DB954] to-[#00F5D4] ${
          playing ? 'eq-bar-1' : 'h-1.5 opacity-60'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-gradient-to-t from-[#1DB954] to-[#00F5D4] ${
          playing ? 'eq-bar-2' : 'h-2.5 opacity-60'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-gradient-to-t from-[#1DB954] to-[#00F5D4] ${
          playing ? 'eq-bar-3' : 'h-1 opacity-60'
        }`}
      />
    </span>
  )
}

export function SourceBadge({
  source,
  compact = false
}: {
  source: Track['source'] | 'spotify' | 'yandex' | 'local'
  compact?: boolean
}) {
  const cfg: Record<string, { label: string; short: string; cls: string }> = {
    yandex: { label: 'Яндекс', short: 'Я', cls: 'bg-[#FFCC00]/15 text-[#FFCC00] border-[#FFCC00]/30' },
    spotify: { label: 'Spotify', short: 'SP', cls: 'bg-[#1DB954]/15 text-[#1DB954] border-[#1DB954]/30' },
    local: { label: 'Локальный', short: 'ПК', cls: 'bg-sky-400/15 text-sky-300 border-sky-400/30' },
    deezer: { label: 'Deezer', short: 'DZ', cls: 'bg-purple-400/15 text-purple-300 border-purple-400/30' },
    youtube: { label: 'YouTube', short: 'YT', cls: 'bg-rose-400/15 text-rose-300 border-rose-400/30' }
  }
  const item = cfg[source] ?? cfg.local
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none border shrink-0 ${item.cls}`}
    >
      {compact ? item.short : item.label}
    </span>
  )
}

export function Cover({ src, className = '' }: { src?: string; className?: string }) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [src])
  return src && !bad ? (
    <img src={src} onError={() => setBad(true)} className={`object-cover bg-zinc-800/80 ${className}`} loading="lazy" />
  ) : (
    <div className={`bg-zinc-800/80 flex items-center justify-center text-zinc-500 ${className}`}>
      <Music2 size={20} />
    </div>
  )
}

export function PlaylistCard({
  title,
  subtitle,
  cover,
  customCover,
  badge,
  borderClass = 'border-white/10',
  onOpen,
  onPlay,
  footer
}: {
  title: string
  subtitle: string
  cover?: string
  customCover?: React.ReactNode
  badge?: Track['source'] | 'spotify' | 'yandex' | 'local'
  borderClass?: string
  onOpen: () => void
  onPlay?: () => void
  footer?: React.ReactNode
}) {
  return (
    <div
      className={`group relative rounded-2xl bg-zinc-900/50 hover:bg-zinc-800/60 backdrop-blur-xl border ${borderClass} hover:border-white/20 p-3.5 transition-all duration-200 flex flex-col gap-2.5 shadow-lg`}
    >
      <div className="relative cursor-pointer" onClick={onOpen}>
        {customCover ?? <Cover src={cover} className="w-full aspect-square rounded-xl shadow-md" />}
        {onPlay && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onPlay()
            }}
            className="absolute bottom-2.5 right-2.5 w-11 h-11 rounded-full bg-accent text-black flex items-center justify-center shadow-[0_8px_24px_rgba(30,215,96,0.45)] opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 active:scale-95 transition-all duration-200"
            title="Воспроизвести"
          >
            <Play size={20} className="ml-0.5 fill-black" />
          </button>
        )}
      </div>
      <div className="min-w-0 cursor-pointer" onClick={onOpen}>
        <div className="flex items-center justify-between gap-1.5">
          <div className="font-semibold text-sm text-white truncate">{title}</div>
          {badge && <SourceBadge source={badge} />}
        </div>
        <div className="text-xs text-zinc-400 truncate mt-0.5">{subtitle}</div>
      </div>
      {footer}
    </div>
  )
}

export function ContrastSlider({
  value,
  max,
  step = 0.5,
  onChange,
  className = 'flex-1'
}: {
  value: number
  max: number
  step?: number
  onChange: (v: number) => void
  className?: string
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className={`group slider-group relative h-4 flex items-center ${className}`}>
      <div className="w-full h-1 group-hover:h-1.5 transition-all rounded-full bg-white/20 overflow-hidden pointer-events-none">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(29,185,84,0.65)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={max || 1}
        step={step}
        value={Math.min(value, max || 1)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="wave-slider absolute inset-0 w-full h-full m-0"
      />
    </div>
  )
}

function SupportModal({ onClose }: { onClose: () => void }) {
  const notify = useStore((s) => s.notify)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const copyWallet = async (id: string, address: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address)
      setCopiedId(id)
      notify('Скопировано')
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000)
    } catch {
      notify('Не удалось скопировать адрес')
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-zinc-900/90 backdrop-blur-2xl border border-white/15 rounded-2xl p-6 shadow-2xl flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-xl bg-amber-400/15 text-amber-300 border border-amber-400/30 flex items-center justify-center shrink-0">
              <Coffee size={22} />
            </span>
            <div>
              <h2 className="text-xl font-bold text-white">{SUPPORT_CONFIG.title}</h2>
              <div className="text-xs text-zinc-400">Добровольная поддержка развития плеера</div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white active:scale-95 transition-all"
            title="Закрыть"
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-sm text-zinc-300 leading-relaxed">{SUPPORT_CONFIG.message}</p>

        <div className="flex flex-col gap-2.5">
          {SUPPORT_CONFIG.links.map((item) => (
            <button
              key={item.id}
              onClick={() => void window.api.openExternal(item.url)}
              className={`text-left p-4 rounded-2xl bg-gradient-to-br border hover:scale-[1.01] active:scale-95 transition-all flex items-center justify-between gap-3 ${item.accent}`}
            >
              <div className="min-w-0">
                <div className="font-bold text-base text-white truncate">{item.label}</div>
                <div className="text-xs text-white/75 truncate mt-0.5">{item.subtitle}</div>
              </div>
              <ExternalLink size={17} className="shrink-0 opacity-85" />
            </button>
          ))}
        </div>

        {SUPPORT_CONFIG.wallets.length > 0 && (
          <div className="border-t border-white/10 pt-4">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2.5">Криптокошельки</div>
            <div className="flex flex-col gap-2">
              {SUPPORT_CONFIG.wallets.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      {w.label} <span className="text-zinc-400 font-normal">· {w.network}</span>
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono truncate">{w.address}</div>
                  </div>
                  <button
                    onClick={() => void copyWallet(w.id, w.address)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-accent hover:text-black text-xs font-semibold flex items-center gap-1.5 shrink-0 active:scale-95 transition-all"
                  >
                    {copiedId === w.id ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === w.id ? 'Скопировано' : 'Копировать'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function Sidebar() {
  const [supportOpen, setSupportOpen] = useState(false)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const spotify = useStore((s) => s.spotify)
  const spotifyBusy = useStore((s) => s.spotifyBusy)
  const loginSpotify = useStore((s) => s.loginSpotify)
  const logoutSpotify = useStore((s) => s.logoutSpotify)
  const yandex = useStore((s) => s.yandex)
  const yandexBusy = useStore((s) => s.yandexBusy)
  const loginYandex = useStore((s) => s.loginYandex)
  const logoutYandex = useStore((s) => s.logoutYandex)
  const items: { id: View; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Главная', icon: Home },
    { id: 'search', label: 'Поиск', icon: Search },
    { id: 'library', label: 'Моя медиатека', icon: Library },
    { id: 'wave', label: 'Моя волна', icon: Sparkles },
    { id: 'import', label: 'Импорт музыки', icon: CloudDownload },
    { id: 'settings', label: 'Настройки', icon: Settings }
  ]
  return (
    <aside className="w-64 shrink-0 flex flex-col gap-2.5">
      <nav className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-3 flex flex-col gap-1 flex-1 min-h-0 overflow-y-auto shadow-xl">
        <div className="px-3 pt-1 pb-2 text-[11px] font-bold uppercase tracking-widest text-zinc-500">Навигация</div>
        {items.map(({ id, label, icon: Icon }) => {
          const active = view === id
          return (
            <button
              key={id}
              onClick={() => setView(id)}
              className={`flex items-center gap-3.5 px-3 py-2.5 rounded-xl font-semibold text-sm active:scale-95 transition-all ${
                active
                  ? 'text-white bg-white/10 border border-white/10 shadow-inner'
                  : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <Icon size={19} className={active ? 'text-accent' : ''} />
              {label}
            </button>
          )
        })}
      </nav>

      <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-2.5 flex flex-col gap-2 shadow-xl">
        {yandex.connected ? (
          <div className="rounded-xl bg-black/30 p-2 flex items-center justify-between gap-2 border border-[#FFCC00]/25">
            <div className="flex items-center gap-2 min-w-0">
              {yandex.profile?.avatar ? (
                <img src={yandex.profile.avatar} className="w-7 h-7 rounded-full object-cover shrink-0" />
              ) : (
                <span className="w-7 h-7 rounded-full bg-[#FFCC00] text-black font-extrabold text-xs flex items-center justify-center shrink-0">
                  Я
                </span>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{yandex.profile?.name ?? 'Яндекс'}</div>
                <div className="text-[10px] text-[#FFCC00] truncate">Яндекс Музыка</div>
              </div>
            </div>
            <button
              onClick={() => void logoutYandex()}
              className="text-zinc-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-white/5 active:scale-95 transition-all shrink-0"
              title="Выйти из Яндекс Музыки"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => void loginYandex()}
            disabled={yandexBusy}
            className="bg-[#FFCC00]/90 hover:bg-[#FFCC00] disabled:opacity-60 text-black rounded-xl px-3 py-2 flex items-center justify-center gap-2 font-bold text-xs active:scale-95 transition-all shadow-md"
          >
            {yandexBusy ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
            {yandexBusy ? 'Вход в Яндекс…' : 'Войти через Яндекс Музыку'}
          </button>
        )}

        {spotify.connected ? (
          <div className="rounded-xl bg-black/30 p-2 flex items-center justify-between gap-2 border border-[#1DB954]/25">
            <div className="flex items-center gap-2 min-w-0">
              {spotify.profile?.avatar ? (
                <img src={spotify.profile.avatar} className="w-7 h-7 rounded-full object-cover shrink-0" />
              ) : (
                <span className="w-7 h-7 rounded-full bg-[#1DB954] text-black font-bold text-xs flex items-center justify-center shrink-0">
                  SP
                </span>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {spotify.profile?.name ?? 'Spotify'}
                </div>
                <div className="text-[10px] text-[#1DB954] truncate">Spotify подключён</div>
              </div>
            </div>
            <button
              onClick={() => void logoutSpotify()}
              className="text-zinc-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-white/5 active:scale-95 transition-all shrink-0"
              title="Выйти из Spotify"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => void loginSpotify()}
            disabled={spotifyBusy}
            className="bg-[#1DB954]/90 hover:bg-[#1ed760] disabled:opacity-60 text-black rounded-xl px-3 py-2 flex items-center justify-center gap-2 font-bold text-xs active:scale-95 transition-all shadow-md"
          >
            {spotifyBusy ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
            {spotifyBusy ? 'Ожидание входа…' : 'Войти через Spotify'}
          </button>
        )}

        <button
          onClick={() => setSupportOpen(true)}
          className="rounded-xl bg-white/5 hover:bg-white/10 p-2.5 flex items-center gap-2.5 text-left active:scale-95 transition-all group border border-white/5"
        >
          <span className="w-8 h-8 rounded-lg bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0 group-hover:bg-amber-400 group-hover:text-black transition-colors">
            <Coffee size={15} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">Поддержать проект</div>
            <div className="text-[11px] text-zinc-400 group-hover:text-amber-300 transition-colors truncate">
              {SUPPORT_CONFIG.authorHandle} · Кофе
            </div>
          </div>
        </button>
      </div>

      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} />}
    </aside>
  )
}

function TrackContextMenu({
  track,
  pos,
  onClose
}: {
  track: Track
  pos: { x: number; y: number }
  onClose: () => void
}) {
  const { liked, cached, addToWaveFlow, tuneWaveByTrack, toggleLike, download } = useStore()
  const isLiked = liked.has(track.id)
  const isCached = track.source === 'local' || cached.has(track.id)

  useEffect(() => {
    const onDown = (): void => onClose()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('click', onDown)
    window.addEventListener('contextmenu', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', onDown)
      window.removeEventListener('contextmenu', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const menuW = 276
  const menuH = 196
  const left = Math.max(8, Math.min(pos.x, window.innerWidth - menuW - 8))
  const top = Math.max(8, Math.min(pos.y, window.innerHeight - menuH - 8))

  return (
    <div
      style={{ left, top, width: menuW }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className="fixed z-50 bg-zinc-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-1.5 shadow-2xl flex flex-col gap-0.5"
    >
      <button
        onClick={() => {
          void addToWaveFlow(track)
          onClose()
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <ListPlus size={15} className="text-[#00F5D4] shrink-0" />
        <span>Добавить в поток «Моей волны»</span>
      </button>
      <button
        onClick={() => {
          void tuneWaveByTrack(track)
          onClose()
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Sparkles size={15} className="text-accent shrink-0" />
        <span>Настроить волну по этому треку</span>
      </button>
      <div className="my-1 border-t border-white/10" />
      <button
        onClick={() => {
          void toggleLike(track)
          onClose()
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Heart size={15} className={isLiked ? 'fill-accent text-accent shrink-0' : 'text-zinc-400 shrink-0'} />
        <span>{isLiked ? 'Убрать из избранного' : 'Добавить в избранное'}</span>
      </button>
      {track.source !== 'local' && !isCached && (
        <button
          onClick={() => {
            void download(track)
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Download size={15} className="text-zinc-400 shrink-0" />
          <span>Скачать офлайн</span>
        </button>
      )}
    </div>
  )
}

export function TrackRow({ t, i, list, wave = false }: { t: Track; i: number; list: Track[]; wave?: boolean }) {
  const { current, playing, liked, cached, downloading, fallbacks, playList, toggle, toggleLike, download } = useStore()
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null)
  const active = current?.id === t.id
  const isCached = t.source === 'local' || cached.has(t.id)
  const fb = fallbacks[t.id]
  return (
    <>
      <div
        onDoubleClick={() => playList(list, i, wave)}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setMenuPos({ x: e.clientX, y: e.clientY })
        }}
        className={`group grid grid-cols-[2.25rem_1fr_auto_auto] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-all ${
          active ? 'bg-white/[0.07] border border-white/10' : 'border border-transparent'
        }`}
      >
        <button
          onClick={() => (active ? toggle() : playList(list, i, wave))}
          className="w-8 h-8 flex items-center justify-center text-zinc-400 active:scale-95 transition-transform"
        >
          {active ? (
            <>
              <span className="group-hover:hidden">
                <PlayingBars playing={playing} />
              </span>
              <span className="hidden group-hover:inline-flex text-accent">
                {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
              </span>
            </>
          ) : (
            <Play size={16} className="group-hover:text-white transition-colors" />
          )}
        </button>
        <div className="flex items-center gap-3 min-w-0">
          <Cover src={t.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`truncate font-semibold text-sm ${active ? 'text-accent' : 'text-white'}`}>{t.title}</span>
              <SourceBadge source={t.source} />
              {fb && (
                <span
                  title={`Анти-блок: воспроизводится через ${fb.via === 'yandex' ? 'Яндекс Музыку' : 'yt-dlp'}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  <ArrowLeftRight size={10} />
                  {fb.via === 'yandex' ? 'Я' : 'YT'}
                </span>
              )}
              {isCached && t.source !== 'local' && (
                <span
                  title="Доступно офлайн — воспроизводится с диска без интернета"
                  className="inline-flex items-center text-accent shrink-0"
                >
                  <CheckCircle2 size={13} />
                </span>
              )}
            </div>
            <div className="truncate text-xs text-zinc-400 mt-0.5">
              {t.artist}
              {t.bpm ? ` · ${t.bpm} BPM` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-zinc-400">
          <button onClick={() => void toggleLike(t)} title="Лайк" className="active:scale-95 transition-transform">
            <Heart
              size={17}
              className={liked.has(t.id) ? 'fill-accent text-accent' : 'opacity-0 group-hover:opacity-100 hover:text-white'}
            />
          </button>
          {t.source !== 'local' && (
            <button
              onClick={() => void download(t)}
              className="active:scale-95 transition-transform"
              title={isCached ? 'Доступно офлайн (сохранено на диск)' : 'Скачать в кеш для офлайн-прослушивания'}
            >
              {downloading.has(t.id) ? (
                <Loader2 size={17} className="animate-spin text-[#00F5D4]" />
              ) : isCached ? (
                <Check size={17} className="text-accent" />
              ) : (
                <Download size={17} className="opacity-0 group-hover:opacity-100 hover:text-white" />
              )}
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation()
              const rect = e.currentTarget.getBoundingClientRect()
              setMenuPos({ x: rect.right - 260, y: rect.bottom + 6 })
            }}
            className="opacity-0 group-hover:opacity-100 hover:text-white p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all"
            title="Действия с треком"
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
        <div className="w-12 text-right text-xs text-zinc-400 tabular-nums">{fmt(t.duration)}</div>
      </div>
      {menuPos && <TrackContextMenu track={t} pos={menuPos} onClose={() => setMenuPos(null)} />}
    </>
  )
}

export function TrackList({ tracks, wave = false }: { tracks: Track[]; wave?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      {tracks.map((t, i) => (
        <TrackRow key={t.id + i} t={t} i={i} list={tracks} wave={wave} />
      ))}
    </div>
  )
}

export function Visualizer() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let raf = 0
    const c = ref.current!
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, c.height, 0, 0)
    grad.addColorStop(0, '#1DB954')
    grad.addColorStop(0.55, '#00F5D4')
    grad.addColorStop(1, '#E0FFFF')

    const draw = (): void => {
      raf = requestAnimationFrame(draw)
      const a = getAnalyser()
      const w = c.width
      const h = c.height
      g.clearRect(0, 0, w, h)
      const n = 34
      const data = new Uint8Array(a ? a.frequencyBinCount : n)
      a?.getByteFrequencyData(data)
      const bw = w / n
      for (let i = 0; i < n; i++) {
        const v = (data[Math.floor((i / n) * data.length * 0.8)] ?? 0) / 255
        const bh = Math.max(3, v * (h - 2))
        const x = i * bw + 1
        const barW = Math.max(2, bw - 2)
        const y = h - bh
        g.fillStyle = v > 0.02 ? grad : 'rgba(255,255,255,0.16)'
        g.fillRect(x, y, barW, bh)
        if (v > 0.25) {
          g.fillStyle = '#E0FFFF'
          g.fillRect(x, Math.max(0, y - 2), barW, 1.5)
        }
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div className="bg-black/45 border border-white/10 rounded-xl px-2 py-1 shrink-0 shadow-inner">
      <canvas ref={ref} width={164} height={32} className="w-[164px] h-[32px] block" />
    </div>
  )
}

function EqPanel({ onClose }: { onClose: () => void }) {
  const { eq, setEq, crossfade, setCrossfade } = useStore()
  return (
    <div className="absolute bottom-24 right-4 w-[440px] max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-30">
      <div className="flex justify-between items-center mb-3">
        <b className="text-white text-sm">10-полосный эквалайзер и звук</b>
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs active:scale-95 transition-all">
          Закрыть
        </button>
      </div>
      <div className="flex gap-1.5 flex-wrap mb-4">
        {Object.entries(EQ_PRESETS).map(([name, g]) => (
          <button
            key={name}
            onClick={() => setEq(g)}
            className="px-2.5 py-1 text-xs rounded-full bg-white/10 hover:bg-accent hover:text-black active:scale-95 transition-all"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="bg-black/45 border border-white/10 rounded-xl p-3 flex justify-between gap-1.5 mb-4">
        {eq.map((v, i) => (
          <div key={i} className="flex flex-col items-center gap-2 flex-1">
            <span className="text-[10px] text-[#00F5D4] font-semibold tabular-nums">
              {v > 0 ? '+' : ''}
              {v}
            </span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={v}
              onChange={(e) => setEq(eq.map((x, j) => (j === i ? Number(e.target.value) : x)))}
              className="eq-slider h-24"
              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
            />
            <span className="text-[10px] text-zinc-400">{EQ_LABELS[i]}</span>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 pt-3">
        <div className="flex justify-between items-center text-xs mb-1.5">
          <span className="text-zinc-300 font-medium">Кроссфейд (плавный переход)</span>
          <span className="text-[#00F5D4] font-semibold tabular-nums">
            {crossfade === 0 ? 'Выкл' : `${crossfade} сек`}
          </span>
        </div>
        <ContrastSlider value={crossfade} max={12} step={1} onChange={setCrossfade} className="w-full" />
      </div>
    </div>
  )
}

export function LyricsView({ ambient }: { ambient: [string, string] }) {
  const { current, progress, seek, toggleLyrics } = useStore()
  const [data, setData] = useState<LyricsData | null>(null)
  const [loading, setLoading] = useState(false)
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!current) {
      setData(null)
      return
    }
    let alive = true
    setLoading(true)
    setData(null)
    window.api
      .lyrics(current.title, current.artist, current.duration)
      .then((res) => {
        if (alive) setData(res)
      })
      .catch(() => {
        if (alive) setData(null)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [current?.id])

  const activeIdx = useMemo(() => {
    if (!data?.synced.length) return -1
    let idx = -1
    for (let i = 0; i < data.synced.length; i++) {
      if (data.synced[i].time <= progress + 0.15) idx = i
      else break
    }
    return idx
  }, [data, progress])

  useEffect(() => {
    activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeIdx])

  if (!current) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-3 py-24">
        <Mic2 size={40} className="text-accent" />
        <p>Включите любой трек, чтобы увидеть текст песни</p>
      </div>
    )
  }

  return (
    <div className="relative min-h-full rounded-2xl overflow-hidden">
      <div
        className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[520px] h-[300px] rounded-full blur-[110px] opacity-35 transition-all duration-1000"
        style={{ background: ambient[0] }}
      />
      <div className="relative z-10 max-w-3xl mx-auto py-4 px-2">
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-white/10">
          <div className="flex items-center gap-4 min-w-0">
            <Cover src={current.cover} className="w-16 h-16 rounded-xl shadow-xl shrink-0" />
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wider text-[#00F5D4] font-bold">Текст песни · LRCLIB</div>
              <h1 className="text-2xl font-extrabold truncate text-white">{current.title}</h1>
              <div className="text-zinc-400 truncate text-sm">{current.artist}</div>
            </div>
          </div>
          <button
            onClick={toggleLyrics}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white active:scale-95 transition-all"
            title="Закрыть текст"
          >
            <X size={20} />
          </button>
        </div>

        <div className="py-8">
          {loading && (
            <div className="flex items-center gap-3 text-zinc-400 text-lg">
              <Loader2 size={22} className="animate-spin text-accent" /> Ищу текст на lrclib.net…
            </div>
          )}

          {!loading && !data && (
            <div className="text-zinc-400 text-lg py-10">
              Текст для «{current.title}» не найден в базе LRCLIB.
            </div>
          )}

          {!loading && data && data.synced.length > 0 && (
            <div className="flex flex-col gap-3">
              {data.synced.map((line, i) => {
                const isActive = i === activeIdx
                const isPast = i < activeIdx
                return (
                  <button
                    key={`${line.time}-${i}`}
                    ref={isActive ? activeRef : undefined}
                    onClick={() => seek(line.time)}
                    className={`text-left transition-all duration-300 leading-snug rounded-xl px-2.5 py-1 hover:bg-white/5 active:scale-[0.99] ${
                      isActive
                        ? 'text-3xl font-extrabold text-white drop-shadow-[0_0_16px_rgba(0,245,212,0.5)] scale-[1.01] origin-left'
                        : isPast
                          ? 'text-xl font-semibold text-white/30'
                          : 'text-xl font-semibold text-white/55 hover:text-white/85'
                    }`}
                  >
                    {line.text || '♪ ♪ ♪'}
                  </button>
                )
              })}
            </div>
          )}

          {!loading && data && data.synced.length === 0 && data.plain && (
            <pre className="whitespace-pre-wrap font-sans text-xl leading-relaxed text-white/85">{data.plain}</pre>
          )}
        </div>
      </div>
    </div>
  )
}

export function CompactPlayer({ ambient }: { ambient: [string, string] }) {
  const s = useStore()
  const t = s.current
  const pct = s.duration > 0 ? Math.min(100, (s.progress / s.duration) * 100) : 0
  return (
    <div className="drag-region relative h-full w-full bg-[#09090b] text-white flex flex-col justify-between p-2.5 select-none border border-white/15 overflow-hidden">
      <div
        className="pointer-events-none absolute -top-10 -left-10 w-40 h-40 rounded-full blur-2xl opacity-45 transition-all duration-1000"
        style={{ background: ambient[0] }}
      />
      <div className="relative z-10 flex items-center gap-2.5 min-w-0">
        <Cover src={t?.cover} className="w-16 h-16 rounded-xl shrink-0 shadow-lg" />
        <div className="flex-1 min-w-0 flex flex-col justify-between h-16">
          <div className="flex items-start justify-between gap-1">
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t?.title ?? 'Wave Player'}</div>
              <div className="text-[11px] text-zinc-400 truncate">{t?.artist ?? 'Нет активного трека'}</div>
            </div>
            <button
              onClick={() => void s.toggleCompact()}
              className="no-drag text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
              title="Развернуть плеер"
            >
              <Maximize2 size={13} />
            </button>
          </div>
          <div className="no-drag flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <button onClick={s.prev} className="text-zinc-400 hover:text-white active:scale-95 transition-transform">
                <SkipBack size={16} />
              </button>
              <button
                onClick={s.toggle}
                className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow"
              >
                {s.loading ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : s.playing ? (
                  <Pause size={14} />
                ) : (
                  <Play size={14} className="ml-0.5" />
                )}
              </button>
              <button
                onClick={() => void s.next(false)}
                className="text-zinc-400 hover:text-white active:scale-95 transition-transform"
              >
                <SkipForward size={16} />
              </button>
            </div>
            {t && (
              <button
                onClick={() => void s.toggleLike(t)}
                className="text-zinc-400 hover:text-white active:scale-95 transition-transform"
              >
                <Heart size={15} className={s.liked.has(t.id) ? 'fill-accent text-accent' : ''} />
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="no-drag relative z-10 w-full h-1 bg-white/20 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(29,185,84,0.7)]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function SleepTimerPanel({ onClose }: { onClose: () => void }) {
  const { sleepTimer, setSleepTimer } = useStore()
  const options: { id: 'off' | 15 | 30 | 60 | 'trackEnd'; label: string }[] = [
    { id: 15, label: '15 минут' },
    { id: 30, label: '30 минут' },
    { id: 60, label: '60 минут' },
    { id: 'trackEnd', label: 'Конец текущего трека' },
    { id: 'off', label: 'Выключить таймер' }
  ]
  return (
    <div className="absolute bottom-24 right-24 w-64 bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-3.5 shadow-2xl border border-white/15 z-30">
      <div className="flex justify-between items-center mb-2">
        <div className="flex items-center gap-1.5 font-bold text-sm text-white">
          <Moon size={15} className="text-[#00F5D4]" /> Таймер сна
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs active:scale-95 transition-all">
          Закрыть
        </button>
      </div>
      <div className="text-[11px] text-zinc-400 mb-2.5">Плавное затухание громкости за 10 сек до паузы</div>
      <div className="flex flex-col gap-1">
        {options.map((opt) => {
          const active =
            (opt.id === 'off' && sleepTimer.mode === 'off') ||
            (opt.id === 'trackEnd' && sleepTimer.mode === 'trackEnd')
          return (
            <button
              key={String(opt.id)}
              onClick={() => {
                setSleepTimer(opt.id)
                onClose()
              }}
              className={`text-left px-3 py-2 rounded-xl text-xs font-medium active:scale-95 transition-all flex items-center justify-between ${
                active ? 'bg-accent/20 text-accent' : 'hover:bg-white/10 text-white/90'
              }`}
            >
              <span>{opt.label}</span>
              {active && <Check size={14} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function AudioDevicePanel({ onClose }: { onClose: () => void }) {
  const { sinkId, setOutputDevice } = useStore()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => {
        if (alive) setDevices(list.filter((d) => d.kind === 'audiooutput'))
      })
      .catch(() => {
        if (alive) setDevices([])
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="absolute bottom-24 right-4 w-72 bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-3.5 shadow-2xl border border-white/15 z-30">
      <div className="flex justify-between items-center mb-2.5">
        <div className="flex items-center gap-1.5 font-bold text-sm text-white">
          <Headphones size={15} className="text-[#00F5D4]" /> Устройство вывода
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs active:scale-95 transition-all">
          Закрыть
        </button>
      </div>
      {loading ? (
        <div className="text-xs text-zinc-400 py-2 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Поиск аудиоустройств…
        </div>
      ) : devices.length === 0 ? (
        <div className="text-xs text-zinc-400 py-2">Аудиоустройства вывода не обнаружены</div>
      ) : (
        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
          {devices.map((d, idx) => {
            const id = d.deviceId === 'default' ? '' : d.deviceId
            const active = sinkId === id || (sinkId === '' && d.deviceId === 'default')
            const label = d.label || (d.deviceId === 'default' ? 'Системное по умолчанию' : `Выход #${idx + 1}`)
            return (
              <button
                key={`${d.deviceId}-${idx}`}
                onClick={() => {
                  void setOutputDevice(id, label)
                  onClose()
                }}
                className={`text-left px-3 py-2 rounded-xl text-xs font-medium active:scale-95 transition-all flex items-center justify-between gap-2 ${
                  active ? 'bg-accent/20 text-accent' : 'hover:bg-white/10 text-white/90'
                }`}
              >
                <span className="truncate">{label}</span>
                {active && <Check size={14} className="shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function PlayerBar({ ambient }: { ambient: [string, string] }) {
  const s = useStore()
  const [panel, setPanel] = useState<'none' | 'eq' | 'sleep' | 'device'>('none')
  const togglePanel = (p: 'eq' | 'sleep' | 'device'): void => setPanel((cur) => (cur === p ? 'none' : p))
  const t = s.current
  const btn = 'text-zinc-400 hover:text-white active:scale-95 transition-all'
  const sleepActive = s.sleepTimer.mode !== 'off'
  return (
    <footer className="relative z-20 mx-3 mb-3 h-[84px] rounded-2xl bg-zinc-950/80 backdrop-blur-2xl border border-white/10 shadow-2xl px-5 grid grid-cols-[1fr_minmax(300px,560px)_1fr] items-center gap-4">
      <div className="flex items-center gap-3.5 min-w-0">
        {t && (
          <div className="relative shrink-0">
            {/* Soft Ambient Glow behind the current track artwork */}
            <div
              className="pointer-events-none absolute -inset-2 rounded-2xl blur-xl opacity-65 transition-all duration-1000"
              style={{ background: ambient[0] }}
            />
            <Cover src={t.cover} className="relative z-10 w-14 h-14 rounded-xl shadow-xl border border-white/10" />
          </div>
        )}
        {t && (
          <>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate font-semibold text-sm text-white">{t.title}</span>
                <SourceBadge source={t.source} compact />
                {s.fallbacks[t.id] && (
                  <span
                    title={`Анти-блок: воспроизводится через ${s.fallbacks[t.id].via === 'yandex' ? 'Яндекс Музыку' : 'yt-dlp'}`}
                    className="inline-flex items-center text-amber-300 shrink-0"
                  >
                    <ArrowLeftRight size={13} />
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-zinc-400 mt-0.5">{t.artist}</div>
            </div>
            <button onClick={() => void s.toggleLike(t)} className={btn} title="Лайк">
              <Heart size={18} className={s.liked.has(t.id) ? 'fill-accent text-accent' : ''} />
            </button>
          </>
        )}
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-5">
          <button
            onClick={s.toggleShuffle}
            className={`${s.shuffle ? 'text-accent active:scale-95 transition-transform' : btn}`}
            title="Перемешать"
          >
            <Shuffle size={17} />
          </button>
          <button onClick={s.prev} className={btn} title="Предыдущий">
            <SkipBack size={21} />
          </button>
          <button
            onClick={s.toggle}
            className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-[0_0_20px_rgba(255,255,255,0.28)]"
          >
            {s.loading ? (
              <Loader2 size={20} className="animate-spin" />
            ) : s.playing ? (
              <Pause size={20} />
            ) : (
              <Play size={20} className="ml-0.5" />
            )}
          </button>
          <button onClick={() => void s.next(false)} className={btn} title="Следующий">
            <SkipForward size={21} />
          </button>
          <button
            onClick={s.cycleRepeat}
            className={`${s.repeat !== 'off' ? 'text-accent active:scale-95 transition-transform' : btn}`}
            title="Повтор"
          >
            {s.repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
          </button>
        </div>
        <div className="flex items-center gap-2.5 w-full text-xs text-zinc-400 tabular-nums">
          <span className="w-10 text-right">{fmt(s.progress)}</span>
          <ContrastSlider value={s.progress} max={s.duration || 1} step={0.5} onChange={s.seek} className="flex-1" />
          <span className="w-10">{fmt(s.duration)}</span>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Visualizer />
        <button
          onClick={() => void s.toggleAiDj()}
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shrink-0 ${
            s.settings.aiDjEnabled
              ? 'bg-[#00F5D4]/15 text-[#00F5D4] ai-dj-pulse'
              : 'bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10'
          }`}
          title={s.settings.aiDjEnabled ? 'Выключить AI DJ' : 'Включить режим AI DJ'}
        >
          <Radio size={13} className={s.djSpeaking ? 'animate-pulse' : ''} />
          DJ
        </button>
        <button
          onClick={s.toggleLyrics}
          className={s.lyricsOpen ? 'text-[#00F5D4] active:scale-95 transition-transform' : btn}
          title="Текст песни (Караоке)"
        >
          <Mic2 size={17} />
        </button>
        <button
          onClick={() => togglePanel('sleep')}
          className={`flex items-center gap-1 active:scale-95 transition-all ${sleepActive || panel === 'sleep' ? 'text-[#00F5D4]' : btn}`}
          title="Таймер сна"
        >
          <Moon size={17} />
          {sleepActive && (
            <span className="text-[10px] font-bold tabular-nums">
              {s.sleepTimer.mode === 'trackEnd' ? '1тр' : fmt(s.sleepTimer.remainingSec ?? 0)}
            </span>
          )}
        </button>
        <button
          onClick={() => togglePanel('eq')}
          className={panel === 'eq' ? 'text-[#00F5D4] active:scale-95 transition-transform' : btn}
          title="Эквалайзер и Crossfade"
        >
          <SlidersHorizontal size={17} />
        </button>
        <button
          onClick={() => void s.toggleCompact()}
          className={btn}
          title="Мини-плеер поверх окон (300×110)"
        >
          <PictureInPicture2 size={17} />
        </button>
        <button
          onClick={() => togglePanel('device')}
          className={panel === 'device' || s.sinkId ? 'text-[#00F5D4] active:scale-95 transition-transform' : btn}
          title="Выбор устройства вывода звука"
        >
          <Headphones size={17} />
        </button>
        <button onClick={() => s.setVolume(s.volume > 0 ? 0 : 0.8)} className={btn} title="Звук">
          {s.volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <ContrastSlider value={s.volume} max={1} step={0.01} onChange={s.setVolume} className="w-20" />
      </div>
      {panel === 'eq' && <EqPanel onClose={() => setPanel('none')} />}
      {panel === 'sleep' && <SleepTimerPanel onClose={() => setPanel('none')} />}
      {panel === 'device' && <AudioDevicePanel onClose={() => setPanel('none')} />}
    </footer>
  )
}
