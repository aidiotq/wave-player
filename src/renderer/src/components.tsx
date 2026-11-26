import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeftRight,
  Ban,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  CloudDownload,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Flag,
  Headphones,
  Heart,
  Home,
  Library,
  ListPlus,
  Loader2,
  Lock,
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
  Plus,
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
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { SUPPORT_CONFIG } from '../../config/support'
import type { AutoGainLevel, LyricsData, Track, TrackBookmark } from '../../shared/types'
import { EQ_LABELS, EQ_PRESETS, fmt, getAnalyser } from './audio'
import { getOfflineTrackKey, useStore, type AbLoopState, type View } from './store'

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const current = useStore((s) => s.current)
  const jam = useStore((s) => s.jam)
  const jamOpen = useStore((s) => s.jamOpen)
  const toggleJamPanel = useStore((s) => s.toggleJamPanel)
  const social = useStore((s) => s.social)
  const friendsOpen = useStore((s) => s.friendsOpen)
  const toggleFriendsDrawer = useStore((s) => s.toggleFriendsDrawer)

  useEffect(() => {
    void window.api.winIsMaximized().then(setMaximized).catch(() => undefined)
    return window.api.onMaximized(setMaximized)
  }, [])

  const jamActive = jam.role !== 'off'
  const participantCount = jam.role === 'host' ? jam.peers.length + 1 : jam.role === 'guest' ? Math.max(2, jam.peers.length + 1) : 0
  const onlineFriendsCount = social.friends.filter((f) => Boolean(social.onlineMap[f.profile.id])).length
  const pendingCount = social.incomingRequests.length + social.incomingJamRequests.length
  const cloudJamActive = social.cloudJam.role !== 'off'

  return (
    <header className="drag-region relative z-30 h-10 px-4 flex items-center justify-between shrink-0">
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

      <div className="no-drag flex items-center gap-1.5">
        <button
          onClick={toggleFriendsDrawer}
          className={`relative h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold active:scale-95 transition-all border ${
            cloudJamActive
              ? 'bg-[#1DB954]/20 text-[#1ED760] border-[#1DB954]/45 shadow-[0_0_14px_rgba(30,215,96,0.3)]'
              : friendsOpen
                ? 'bg-white/15 text-white border-white/25'
                : 'bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10 border-white/10'
          }`}
          title="Друзья, живой статус и облачный Jam"
        >
          <Users size={13} />
          <span>Друзья</span>
          {onlineFriendsCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-[#1ED760]/20 text-[#1ED760] text-[10px] font-bold tabular-nums">
              {onlineFriendsCount}
            </span>
          )}
          {pendingCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24] animate-pulse" />
          )}
        </button>

        <button
          onClick={toggleJamPanel}
          className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold active:scale-95 transition-all border ${
            jamActive
              ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45 shadow-[0_0_14px_rgba(0,245,212,0.3)]'
              : jamOpen
                ? 'bg-white/15 text-white border-white/20'
                : 'bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10 border-white/10'
          }`}
          title="P2P Jam-комнаты по коду (6 символов)"
        >
          <Headphones size={13} />
          <span>{jamActive ? `Jam · ${jam.code}` : 'Jam'}</span>
          {jamActive && (
            <span className="px-1.5 py-0.2 rounded-full bg-[#00F5D4]/20 text-[10px] font-bold tabular-nums">
              {participantCount}
            </span>
          )}
        </button>

        <div className="w-px h-4 bg-white/10 mx-0.5" />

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

export function JamPanel() {
  const { jam, jamOpen, toggleJamPanel, createJamRoom, joinJamRoom, leaveJamRoom, yandex, spotify, notify } =
    useStore()
  const defaultNick = yandex.profile?.name || spotify.profile?.name || ''
  const [nick, setNick] = useState(defaultNick)
  const [codeInput, setCodeInput] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!nick && defaultNick) setNick(defaultNick)
  }, [defaultNick])

  if (!jamOpen) return null

  const copyCode = async (): Promise<void> => {
    if (!jam.code) return
    try {
      await navigator.clipboard.writeText(jam.code)
      setCopied(true)
      notify(`Код Jam-комнаты ${jam.code} скопирован`)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      notify('Не удалось скопировать код')
    }
  }

  return (
    <div className="fixed top-12 right-4 z-50 w-[350px] max-w-[92vw] rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 shadow-2xl p-4 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 flex items-center justify-center">
            <Users size={16} />
          </span>
          <div>
            <div className="font-bold text-sm text-white">Jam-комната (P2P)</div>
            <div className="text-[11px] text-zinc-400">Совместное прослушивание без серверов</div>
          </div>
        </div>
        <button
          onClick={toggleJamPanel}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
          title="Закрыть панель"
        >
          <X size={15} />
        </button>
      </div>

      {jam.role === 'off' ? (
        <>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Ваше имя в комнате</label>
            <input
              type="text"
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              placeholder="Например, Дима"
              maxLength={24}
              className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          <button
            onClick={() => createJamRoom(nick)}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all shadow-lg flex items-center justify-center gap-2"
          >
            <Headphones size={15} /> Создать Jam-комнату
          </button>

          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <span className="flex-1 h-px bg-white/10" />
            <span>или подключиться к другу</span>
            <span className="flex-1 h-px bg-white/10" />
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && codeInput.length === 6) joinJamRoom(codeInput, nick)
              }}
              placeholder="КОД (6 СИМВ.)"
              maxLength={6}
              className="flex-1 bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3 py-2 text-sm font-mono tracking-[0.22em] text-center text-white placeholder:text-zinc-500 placeholder:tracking-normal uppercase outline-none"
            />
            <button
              disabled={codeInput.length !== 6}
              onClick={() => joinJamRoom(codeInput, nick)}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white font-semibold text-xs active:scale-95 transition-all shrink-0"
            >
              Войти
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-xl bg-black/45 border border-[#00F5D4]/25 p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5D4]">
                {jam.role === 'host' ? 'Вы хост · Код комнаты' : 'Подключён как гость'}
              </div>
              <div className="text-2xl font-black font-mono tracking-[0.22em] text-white mt-0.5">{jam.code}</div>
            </div>
            <button
              onClick={() => void copyCode()}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-[#00F5D4] hover:text-black text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Готово' : 'Код'}
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-zinc-300">
            {jam.status === 'connecting' ? (
              <>
                <Loader2 size={14} className="animate-spin text-[#00F5D4]" />
                <span>Устанавливаю P2P-соединение…</span>
              </>
            ) : jam.status === 'connected' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#1ED760] shadow-[0_0_8px_#1ED760]" />
                <span>
                  {jam.role === 'host'
                    ? 'Синхронизация активна · делитесь кодом'
                    : `Хост: ${jam.hostName || 'подключён'} · синхронизация ±1с`}
                </span>
              </>
            ) : (
              <span className="text-rose-300">{jam.error || 'Ошибка соединения'}</span>
            )}
          </div>

          {jam.role === 'guest' && jam.lastSyncLabel && (
            <div className="text-[11px] text-zinc-400 bg-white/5 border border-white/10 rounded-xl px-3 py-2 truncate">
              Сейчас у хоста: <span className="text-white font-medium">{jam.lastSyncLabel}</span>
            </div>
          )}

          <div className="border-t border-white/10 pt-2.5">
            <div className="text-[11px] font-semibold text-zinc-400 mb-1.5">
              Участники ({jam.role === 'host' ? jam.peers.length + 1 : Math.max(1, jam.peers.length + 1)})
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="px-2.5 py-1 rounded-full bg-[#1DB954]/15 text-[#1ED760] border border-[#1DB954]/30 text-[11px] font-semibold">
                {jam.role === 'host' ? `${jam.nickname} (Хост)` : `${jam.hostName || 'Хост'} (Хост)`}
              </span>
              {jam.peers.map((p) => (
                <span
                  key={p.id}
                  className="px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 border border-white/10 text-[11px] font-medium"
                >
                  {p.name}
                </span>
              ))}
              {jam.role === 'host' && jam.peers.length === 0 && (
                <span className="text-[11px] text-zinc-500">Ждём подключения друзей…</span>
              )}
            </div>
          </div>

          <button
            onClick={leaveJamRoom}
            className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-bold active:scale-95 transition-all"
          >
            {jam.role === 'host' ? 'Закрыть Jam-комнату' : 'Выйти из Jam'}
          </button>
        </div>
      )}

      {jam.error && jam.role === 'off' && <div className="text-xs text-rose-300">{jam.error}</div>}
    </div>
  )
}

export function UpdateBanner() {
  const { updateStatus, updateDismissed, downloadUpdate, installUpdate, dismissUpdateBanner } = useStore()
  if (updateDismissed) return null
  if (
    updateStatus.state !== 'available' &&
    updateStatus.state !== 'downloading' &&
    updateStatus.state !== 'downloaded' &&
    updateStatus.state !== 'error'
  ) {
    return null
  }

  const ver = updateStatus.latestVersion ? `v${updateStatus.latestVersion}` : ''
  const pct = updateStatus.progress ?? 0

  return (
    <div className="mb-4 rounded-2xl bg-gradient-to-r from-[#1DB954]/15 via-zinc-900/80 to-[#00F5D4]/15 backdrop-blur-xl border border-[#00F5D4]/30 px-4 py-3 flex flex-col gap-2 shadow-lg">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#00F5D4]/15 text-[#00F5D4] flex items-center justify-center shrink-0">
            {updateStatus.state === 'downloading' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : updateStatus.state === 'downloaded' ? (
              <CheckCircle2 size={16} className="text-[#1ED760]" />
            ) : (
              <Download size={16} />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">
              {updateStatus.state === 'available' && `Доступно обновление Wave Player ${ver}`}
              {updateStatus.state === 'downloading' && `Скачиваю обновление ${ver}… ${pct}%`}
              {updateStatus.state === 'downloaded' && `Обновление ${ver} готово к установке`}
              {updateStatus.state === 'error' && `Ошибка обновления: ${updateStatus.error || 'попробуйте позже'}`}
            </div>
            <div className="text-xs text-zinc-400">
              Текущая версия: v{updateStatus.currentVersion} · GitHub Releases (aidiotq/wave-player)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {updateStatus.state === 'available' && (
            <button
              onClick={() => void downloadUpdate()}
              className="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all shadow-md"
            >
              Обновить до {ver}
            </button>
          )}
          {updateStatus.state === 'downloaded' && (
            <button
              onClick={() => void installUpdate()}
              className="px-4 py-1.5 rounded-full bg-[#1ED760] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all shadow-md"
            >
              {updateStatus.mode === 'native' ? 'Установить и перезапустить' : 'Открыть скачанный файл'}
            </button>
          )}
          {updateStatus.state !== 'downloading' && (
            <button
              onClick={dismissUpdateBanner}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
              title="Скрыть"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {updateStatus.state === 'downloading' && (
        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(0,245,212,0.65)] transition-all duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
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
    soundcloud: { label: 'SoundCloud', short: 'SC', cls: 'bg-[#FF5500]/15 text-[#FF7733] border-[#FF5500]/35' },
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
  const soundcloud = useStore((s) => s.soundcloud)
  const soundcloudBusy = useStore((s) => s.soundcloudBusy)
  const loginSoundCloud = useStore((s) => s.loginSoundCloud)
  const logoutSoundCloud = useStore((s) => s.logoutSoundCloud)
  const social = useStore((s) => s.social)
  const offlineCount = useStore((s) => s.offlineCacheStats.trackCount)
  const setAuthModalOpen = useStore((s) => s.setAuthModalOpen)
  const setUnlockModalOpen = useStore((s) => s.setUnlockModalOpen)
  const waveSignOut = useStore((s) => s.waveSignOut)
  const toggleFriendsDrawer = useStore((s) => s.toggleFriendsDrawer)
  const servicesUnlocked = Boolean(social.userId && social.profile?.tgSubscribed === true)
  const items: { id: View; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'home', label: 'Главная', icon: Home },
    { id: 'search', label: 'Поиск', icon: Search },
    { id: 'library', label: 'Моя медиатека', icon: Library },
    { id: 'downloads', label: 'Скачанное', icon: Download, badge: offlineCount },
    { id: 'wave', label: 'Моя волна', icon: Sparkles },
    { id: 'import', label: 'Импорт музыки', icon: CloudDownload },
    { id: 'settings', label: 'Настройки', icon: Settings }
  ]
  return (
    <aside className="w-64 shrink-0 flex flex-col gap-2.5">
      {/* Wave Player Cloud Profile Card (voluntary) */}
      <div className="rounded-2xl bg-zinc-900/55 backdrop-blur-xl border border-white/10 p-2.5 shadow-xl">
        {social.profile ? (
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={toggleFriendsDrawer}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl p-1 hover:bg-white/5 transition-colors"
              title="Открыть панель друзей и настройки Jam"
            >
              {social.profile.avatarUrl ? (
                <img
                  src={social.profile.avatarUrl}
                  className="w-9 h-9 rounded-full object-cover border border-[#00F5D4]/40 shrink-0"
                />
              ) : (
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1DB954] via-[#00F5D4] to-indigo-500 text-black font-black text-sm flex items-center justify-center shrink-0 shadow">
                  {social.profile.username.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">@{social.profile.username}</div>
                <div className="text-[10px] text-[#00F5D4] truncate">
                  Wave Cloud ·{' '}
                  {social.profile.jamPrivacy === 'open'
                    ? 'Джем открыт'
                    : social.profile.jamPrivacy === 'closed'
                      ? 'Джем закрыт'
                      : 'По запросу'}
                </div>
              </div>
            </button>
            <button
              onClick={() => void waveSignOut()}
              className="text-zinc-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-white/5 active:scale-95 transition-all shrink-0"
              title="Выйти из аккаунта Wave Player"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => setAuthModalOpen(true)}
            className="w-full rounded-xl bg-gradient-to-r from-[#1DB954]/15 via-white/5 to-[#00F5D4]/15 hover:from-[#1DB954]/25 hover:to-[#00F5D4]/25 border border-[#00F5D4]/25 p-2.5 flex items-center gap-2.5 text-left active:scale-95 transition-all"
          >
            <span className="w-8 h-8 rounded-full bg-[#00F5D4]/20 text-[#00F5D4] flex items-center justify-center shrink-0">
              <LogIn size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">Войти в Wave аккаунт</div>
              <div className="text-[10px] text-zinc-400 truncate">Облако, друзья и Jam</div>
            </div>
          </button>
        )}
      </div>

      <nav className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-3 flex flex-col gap-1 flex-1 min-h-0 overflow-y-auto shadow-xl">
        <div className="px-3 pt-1 pb-2 text-[11px] font-bold uppercase tracking-widest text-zinc-500">Навигация</div>
        {items.map(({ id, label, icon: Icon, badge }) => {
          const active = view === id
          return (
            <button
              key={id}
              onClick={() => setView(id)}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl font-semibold text-sm active:scale-95 transition-all ${
                active
                  ? 'text-white bg-white/10 border border-white/10 shadow-inner'
                  : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <Icon size={19} className={active ? 'text-accent shrink-0' : 'shrink-0'} />
                <span className="truncate">{label}</span>
              </span>
              {badge != null && badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                    active ? 'bg-accent/20 text-accent' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {badge}
                </span>
              )}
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
            onClick={() => (servicesUnlocked ? void loginYandex() : setUnlockModalOpen(true))}
            disabled={yandexBusy}
            className="bg-[#FFCC00]/90 hover:bg-[#FFCC00] disabled:opacity-60 text-black rounded-xl px-3 py-2 flex items-center justify-center gap-2 font-bold text-xs active:scale-95 transition-all shadow-md"
          >
            {yandexBusy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : servicesUnlocked ? (
              <LogIn size={14} />
            ) : (
              <Lock size={13} />
            )}
            {yandexBusy ? 'Вход в Яндекс…' : servicesUnlocked ? 'Войти через Яндекс Музыку' : 'Яндекс Музыка · Открыть'}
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
            onClick={() => (servicesUnlocked ? void loginSpotify() : setUnlockModalOpen(true))}
            disabled={spotifyBusy}
            className="bg-[#1DB954]/90 hover:bg-[#1ed760] disabled:opacity-60 text-black rounded-xl px-3 py-2 flex items-center justify-center gap-2 font-bold text-xs active:scale-95 transition-all shadow-md"
          >
            {spotifyBusy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : servicesUnlocked ? (
              <LogIn size={14} />
            ) : (
              <Lock size={13} />
            )}
            {spotifyBusy ? 'Ожидание входа…' : servicesUnlocked ? 'Войти через Spotify' : 'Spotify · Открыть'}
          </button>
        )}

        {soundcloud.connected ? (
          <div className="rounded-xl bg-black/30 p-2 flex items-center justify-between gap-2 border border-[#FF5500]/30">
            <div className="flex items-center gap-2 min-w-0">
              {soundcloud.profile?.avatar ? (
                <img src={soundcloud.profile.avatar} className="w-7 h-7 rounded-full object-cover shrink-0" />
              ) : (
                <span className="w-7 h-7 rounded-full bg-[#FF5500] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  SC
                </span>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {soundcloud.profile?.name ?? 'SoundCloud'}
                </div>
                <div className="text-[10px] text-[#FF7733] truncate">SoundCloud подключён</div>
              </div>
            </div>
            <button
              onClick={() => void logoutSoundCloud()}
              className="text-zinc-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-white/5 active:scale-95 transition-all shrink-0"
              title="Выйти из SoundCloud"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => (servicesUnlocked ? void loginSoundCloud() : setUnlockModalOpen(true))}
            disabled={soundcloudBusy}
            className="bg-[#FF5500]/90 hover:bg-[#FF661A] disabled:opacity-60 text-white rounded-xl px-3 py-2 flex items-center justify-center gap-2 font-bold text-xs active:scale-95 transition-all shadow-md"
          >
            {soundcloudBusy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : servicesUnlocked ? (
              <LogIn size={14} />
            ) : (
              <Lock size={13} />
            )}
            {soundcloudBusy ? 'Вход в SoundCloud…' : servicesUnlocked ? 'Войти через SoundCloud' : 'SoundCloud · Открыть'}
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

interface TrackMenuAnchor {
  x: number
  y: number
  triggerTop?: number
  triggerBottom?: number
  triggerLeft?: number
  triggerRight?: number
}

function TrackContextMenu({
  track,
  anchor,
  onClose
}: {
  track: Track
  anchor: TrackMenuAnchor
  onClose: () => void
}) {
  const {
    liked,
    cached,
    offlineKeys,
    social,
    addToWaveFlow,
    tuneWaveByTrack,
    toggleLike,
    dislikeTrack,
    addTrackToSharedPlaylist,
    suggestTrackToJamQueue,
    download,
    deleteOfflineTrack
  } = useStore()
  const isLiked = liked.has(track.id)
  const offlineKey = getOfflineTrackKey(track)
  const isCached = track.source === 'local' || cached.has(track.id) || offlineKeys.has(offlineKey)
  const menuRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{ left: number; top: number; maxHeight: number; ready: boolean }>({
    left: anchor.x,
    top: anchor.y,
    maxHeight: 420,
    ready: false
  })

  useLayoutEffect(() => {
    const computePosition = (): void => {
      const el = menuRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const menuW = rect.width || 276
      const menuH = rect.height || 220

      const edgePad = 12
      const footerEl = document.querySelector('footer')
      const footerReserve = footerEl ? Math.ceil(footerEl.getBoundingClientRect().height) + 12 : 96
      const safeTop = edgePad
      const safeBottom = Math.max(safeTop + 160, window.innerHeight - footerReserve - edgePad)
      const safeLeft = edgePad
      const safeRight = window.innerWidth - edgePad
      const maxHeight = Math.max(160, safeBottom - safeTop)

      // Smart Y positioning: prefer opening below trigger; if clipped at bottom, flip upward above 3-dots trigger
      const belowTop = anchor.triggerBottom != null ? anchor.triggerBottom + 6 : anchor.y
      const aboveTop = (anchor.triggerTop != null ? anchor.triggerTop : anchor.y) - Math.min(menuH, maxHeight) - 6

      let top: number
      if (belowTop + menuH <= safeBottom) {
        top = belowTop
      } else if (aboveTop >= safeTop) {
        top = aboveTop
      } else {
        const spaceBelow = safeBottom - belowTop
        const spaceAbove = (anchor.triggerTop ?? anchor.y) - safeTop
        if (spaceAbove > spaceBelow) {
          top = Math.max(safeTop, (anchor.triggerTop ?? anchor.y) - Math.min(menuH, maxHeight) - 6)
        } else {
          top = Math.max(safeTop, Math.min(belowTop, safeBottom - Math.min(menuH, maxHeight)))
        }
      }

      // Smart X clamping: align right edge to trigger button if opened via 3-dots, otherwise anchor.x; clamp to viewport
      const preferredLeft = anchor.triggerRight != null ? anchor.triggerRight - menuW : anchor.x
      const left = Math.max(safeLeft, Math.min(preferredLeft, safeRight - menuW))

      setLayout({ left, top, maxHeight, ready: true })
    }

    computePosition()
    window.addEventListener('resize', computePosition)
    return () => window.removeEventListener('resize', computePosition)
  }, [anchor, social.sharedPlaylists.length, social.cloudJam.role, social.cloudJam.allowGuestQueue, isCached])

  useEffect(() => {
    const onPointerDown = (e: MouseEvent): void => {
      if (menuRef.current?.contains(e.target as Node)) return
      onClose()
    }
    const onContext = (e: MouseEvent): void => {
      if (menuRef.current?.contains(e.target as Node)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onScroll = (e: Event): void => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return
      onClose()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('contextmenu', onContext)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('contextmenu', onContext)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={menuRef}
      style={{
        left: layout.left,
        top: layout.top,
        maxHeight: layout.maxHeight,
        width: 276,
        zIndex: 9999,
        visibility: layout.ready ? 'visible' : 'hidden'
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className="fixed bg-zinc-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] flex flex-col gap-0.5 overflow-y-auto"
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
      <button
        onClick={() => {
          void dislikeTrack(track)
          onClose()
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/15 text-xs font-medium text-zinc-200 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Ban size={15} className="text-rose-400 shrink-0" />
        <span>Больше не предлагать в волне</span>
      </button>
      {social.cloudJam.role === 'guest' && social.cloudJam.allowGuestQueue && (
        <button
          onClick={() => {
            void suggestTrackToJamQueue(track)
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#00F5D4]/15 text-xs font-semibold text-[#00F5D4] flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Headphones size={15} className="shrink-0" />
          <span>Предложить в очередь Jam</span>
        </button>
      )}
      {social.sharedPlaylists.length > 0 && (
        <>
          <div className="my-1 border-t border-white/10" />
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            В общий плейлист
          </div>
          {social.sharedPlaylists.slice(0, 4).map((pl) => (
            <button
              key={pl.id}
              onClick={() => {
                void addTrackToSharedPlaylist(pl.id, track)
                onClose()
              }}
              className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2 active:scale-95 transition-all"
            >
              <Users size={13} className="text-[#00F5D4] shrink-0" />
              <span className="truncate">{pl.title}</span>
            </button>
          ))}
        </>
      )}
      {track.source !== 'local' && !isCached && (
        <button
          onClick={() => {
            void download(track)
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Download size={15} className="text-[#00F5D4] shrink-0" />
          <span>Скачать для офлайна</span>
        </button>
      )}
      {track.source !== 'local' && isCached && (
        <button
          onClick={() => {
            void deleteOfflineTrack(offlineKey)
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/15 text-xs font-medium text-zinc-300 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Trash2 size={15} className="text-rose-400 shrink-0" />
          <span>Удалить из офлайн-кэша</span>
        </button>
      )}
    </div>,
    document.body
  )
}

export function TrackRow({ t, i, list, wave = false }: { t: Track; i: number; list: Track[]; wave?: boolean }) {
  const {
    current,
    playing,
    liked,
    cached,
    offlineKeys,
    downloading,
    downloadProgress,
    fallbacks,
    playList,
    toggle,
    toggleLike,
    download
  } = useStore()
  const [menuAnchor, setMenuAnchor] = useState<TrackMenuAnchor | null>(null)
  const active = current?.id === t.id
  const isCached = t.source === 'local' || cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t))
  const isDownloading =
    downloading.has(t.id) ||
    Boolean(downloadProgress && !downloadProgress.finished && downloadProgress.currentTrackId === t.id)
  const fb = fallbacks[t.id]
  return (
    <>
      <div
        onDoubleClick={() => playList(list, i, wave)}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setMenuAnchor({
            x: e.clientX,
            y: e.clientY,
            triggerTop: e.clientY,
            triggerBottom: e.clientY
          })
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
                  title={`Анти-блок: воспроизводится через ${fb.via === 'yandex' ? 'Яндекс Музыку' : fb.via === 'soundcloud' ? 'SoundCloud' : 'yt-dlp'}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  <ArrowLeftRight size={10} />
                  {fb.via === 'yandex' ? 'Я' : fb.via === 'soundcloud' ? 'SC' : 'YT'}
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
              onClick={(e) => {
                e.stopPropagation()
                if (!isCached && !isDownloading) void download(t)
              }}
              className="active:scale-95 transition-transform"
              title={
                isDownloading
                  ? 'Скачивается в офлайн-кэш…'
                  : isCached
                    ? 'Сохранено для офлайна — играет мгновенно с диска без сети'
                    : 'Скачать трек для офлайна'
              }
            >
              {isDownloading ? (
                <Loader2 size={17} className="animate-spin text-[#00F5D4]" />
              ) : isCached ? (
                <CheckCircle2 size={17} className="text-accent drop-shadow-[0_0_6px_rgba(30,215,96,0.45)]" />
              ) : (
                <Download size={17} className="text-zinc-400 opacity-75 group-hover:opacity-100 hover:text-[#00F5D4] transition-all" />
              )}
            </button>
          )}
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              if (menuAnchor) {
                setMenuAnchor(null)
                return
              }
              const rect = e.currentTarget.getBoundingClientRect()
              setMenuAnchor({
                x: rect.right,
                y: rect.bottom + 6,
                triggerTop: rect.top,
                triggerBottom: rect.bottom,
                triggerLeft: rect.left,
                triggerRight: rect.right
              })
            }}
            className={`hover:text-white p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all ${
              menuAnchor ? 'opacity-100 text-white bg-white/10' : 'opacity-0 group-hover:opacity-100'
            }`}
            title="Действия с треком"
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
        <div className="w-12 text-right text-xs text-zinc-400 tabular-nums">{fmt(t.duration)}</div>
      </div>
      {menuAnchor && <TrackContextMenu track={t} anchor={menuAnchor} onClose={() => setMenuAnchor(null)} />}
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
    <div className="hidden xl:block bg-black/45 border border-white/10 rounded-xl px-2 py-1 shrink-0 shadow-inner">
      <canvas ref={ref} width={140} height={32} className="w-[140px] h-[32px] block" />
    </div>
  )
}

function EqPanel({ onClose }: { onClose: () => void }) {
  const { eq, setEq, crossfade, setCrossfade, settings, updateSettings } = useStore()
  const levels: { id: AutoGainLevel; label: string }[] = [
    { id: 'quiet', label: 'Тихий' },
    { id: 'standard', label: 'Стандарт' },
    { id: 'loud', label: 'Громкий' }
  ]
  return (
    <div className="absolute bottom-24 right-4 w-[450px] max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-30">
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
      <div className="border-t border-white/10 pt-3 mb-3">
        <div className="flex justify-between items-center text-xs mb-2">
          <span className="text-zinc-300 font-medium">Кроссфейд (Equal-Power)</span>
          <div className="flex items-center gap-1">
            {[0, 2, 4, 6].map((sec) => (
              <button
                key={sec}
                onClick={() => setCrossfade(sec)}
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold active:scale-95 transition-all ${
                  crossfade === sec ? 'bg-[#00F5D4] text-black' : 'bg-white/10 text-zinc-300 hover:text-white'
                }`}
              >
                {sec === 0 ? 'Выкл' : `${sec}с`}
              </button>
            ))}
          </div>
        </div>
        <ContrastSlider value={crossfade} max={12} step={1} onChange={setCrossfade} className="w-full" />
      </div>

      <div className="border-t border-white/10 pt-3 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-white">Автовыравнивание громкости</div>
            <div className="text-[10.5px] text-zinc-400">AGC RMS + лимитер от перегруза при поднятых басах</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoGainEnabled}
            onClick={() => void updateSettings({ autoGainEnabled: !settings.autoGainEnabled })}
            className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.autoGainEnabled ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                settings.autoGainEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </label>

        {settings.autoGainEnabled && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-400">Целевой уровень</span>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-0.5 text-[11px]">
              {levels.map((lv) => (
                <button
                  key={lv.id}
                  onClick={() => void updateSettings({ autoGainLevel: lv.id })}
                  className={`px-2.5 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                    settings.autoGainLevel === lv.id ? 'bg-[#00F5D4] text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {lv.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function EffectsPanel({ onClose }: { onClose: () => void }) {
  const { audioEffects, setAudioEffect, resetAudioEffects } = useStore()
  const anyActive = audioEffects.slowedReverb || audioEffects.nightcore || audioEffects.audio8d

  const items: {
    key: 'slowedReverb' | 'nightcore' | 'audio8d'
    title: string
    subtitle: string
    accent: string
  }[] = [
    {
      key: 'slowedReverb',
      title: 'Slowed + Reverb',
      subtitle: 'Скорость 0.85×, пониженный тон и мягкое объёмное эхо',
      accent: 'from-indigo-500/20 to-purple-500/15 border-indigo-400/35'
    },
    {
      key: 'nightcore',
      title: 'Nightcore',
      subtitle: 'Ускорение 1.22× с повышенным тоном (preservesPitch: off)',
      accent: 'from-pink-500/20 to-rose-500/15 border-pink-400/35'
    },
    {
      key: 'audio8d',
      title: '8D Audio',
      subtitle: 'Плавное круговое панорамирование LFO ~0.15 Гц + лёгкий реверб',
      accent: 'from-[#00F5D4]/20 to-[#1DB954]/15 border-[#00F5D4]/40'
    }
  ]

  return (
    <div className="absolute bottom-24 right-14 w-80 max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-30 flex flex-col gap-3">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-1.5 font-bold text-sm text-white">
          <Sparkles size={15} className="text-[#00F5D4]" /> Аудио-эффекты
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs active:scale-95 transition-all">
          Закрыть
        </button>
      </div>

      <div className="flex flex-col gap-2">
        {items.map((item) => {
          const on = audioEffects[item.key]
          return (
            <label
              key={item.key}
              className={`rounded-xl p-3 border cursor-pointer flex items-center justify-between gap-3 transition-all ${
                on ? `bg-gradient-to-r ${item.accent}` : 'bg-black/35 border-white/10 hover:bg-white/5'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">{item.title}</div>
                <div className="text-[11px] text-zinc-400 leading-snug mt-0.5">{item.subtitle}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => setAudioEffect(item.key, !on)}
                className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
                  on ? 'bg-[#00F5D4]' : 'bg-white/20'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    on ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </label>
          )
        })}
      </div>

      <button
        disabled={!anyActive}
        onClick={resetAudioEffects}
        className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-semibold text-white active:scale-95 transition-all"
      >
        Сбросить (Обычный)
      </button>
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

function ProgressBarWithBookmarks({
  value,
  max,
  bookmarks,
  abLoop,
  onSeek
}: {
  value: number
  max: number
  bookmarks: TrackBookmark[]
  abLoop: AbLoopState | null
  onSeek: (sec: number) => void
}) {
  const [hovered, setHovered] = useState<TrackBookmark | null>(null)
  const safeMax = max > 0 ? max : 1
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100))
  const loopStartPct = abLoop?.active ? Math.max(0, Math.min(100, (abLoop.startSec / safeMax) * 100)) : 0
  const loopEndPct = abLoop?.active ? Math.max(loopStartPct, Math.min(100, (abLoop.endSec / safeMax) * 100)) : 0

  return (
    <div className="group slider-group relative h-5 flex items-center flex-1">
      <div className="relative w-full h-1 group-hover:h-1.5 transition-all rounded-full bg-white/20 overflow-hidden pointer-events-none">
        {abLoop?.active && loopEndPct > loopStartPct && (
          <div
            className="absolute top-0 bottom-0 rounded-full bg-amber-400/50 shadow-[0_0_10px_rgba(251,191,36,0.75)]"
            style={{ left: `${loopStartPct}%`, width: `${loopEndPct - loopStartPct}%` }}
          />
        )}
        <div
          className="relative h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(29,185,84,0.65)]"
          style={{ width: `${pct}%` }}
        />
      </div>

      <input
        type="range"
        min={0}
        max={safeMax}
        step={0.25}
        value={Math.min(value, safeMax)}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="wave-slider absolute inset-0 w-full h-full m-0"
      />

      {max > 0 && bookmarks.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-20">
          {bookmarks.map((b) => {
            const leftPct = Math.max(0, Math.min(100, (b.timestampSec / safeMax) * 100))
            const isA = abLoop?.active && abLoop.startId === b.id
            const isB = abLoop?.active && abLoop.endId === b.id
            const isLoopEdge = Boolean(isA || isB)
            const isHovered = hovered?.id === b.id
            return (
              <div
                key={b.id}
                className="pointer-events-auto absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                style={{ left: `${leftPct}%` }}
              >
                <button
                  type="button"
                  onMouseEnter={() => setHovered(b)}
                  onMouseLeave={() => setHovered((cur) => (cur?.id === b.id ? null : cur))}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSeek(b.timestampSec)
                  }}
                  aria-label={`${fmt(b.timestampSec)} ${b.label || 'Закладка'}`}
                  className={`block rounded-full transition-all duration-150 ring-2 ring-zinc-950/90 hover:scale-150 active:scale-95 ${
                    isLoopEdge
                      ? 'w-2.5 h-2.5 bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.95)]'
                      : 'w-2 h-2 bg-[#00F5D4] shadow-[0_0_9px_rgba(0,245,212,0.95)]'
                  }`}
                />
                {isHovered && (
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-40 whitespace-nowrap max-w-[230px] rounded-xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 px-2.5 py-1.5 shadow-2xl flex items-center gap-1.5">
                    {isLoopEdge && (
                      <span className="px-1 py-0.2 rounded bg-amber-400/20 text-amber-300 text-[10px] font-black">
                        {isA ? 'A' : 'B'}
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-[#00F5D4] tabular-nums">{fmt(b.timestampSec)}</span>
                    <span className="text-[11px] text-white font-medium truncate">
                      {b.label || 'Закладка-таймкод'}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function BookmarksPanel({ onClose }: { onClose: () => void }) {
  const { current, progress, bookmarks, abLoop, seek, addBookmark, deleteBookmark, setAbLoop, clearAbLoop } = useStore()
  const [capturedSec, setCapturedSec] = useState<number>(() => Math.floor(progress))
  const [label, setLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const [pickA, setPickA] = useState<TrackBookmark | null>(null)
  const [pickB, setPickB] = useState<TrackBookmark | null>(null)

  useEffect(() => {
    setCapturedSec(Math.floor(progress))
    setPickA(null)
    setPickB(null)
  }, [current?.id])

  if (!current) return null

  const saveBookmark = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    try {
      const text = label.trim() || `Метка ${fmt(capturedSec)}`
      await addBookmark(capturedSec, text)
      setLabel('')
      setCapturedSec(Math.floor(useStore.getState().progress))
    } finally {
      setSaving(false)
    }
  }

  const handlePickPoint = (point: 'A' | 'B', bm: TrackBookmark): void => {
    if (point === 'A') {
      if (abLoop?.active && abLoop.startId === bm.id) {
        clearAbLoop()
        setPickA(null)
        return
      }
      setPickA(bm)
      const other = pickB ?? (abLoop?.active ? bookmarks.find((x) => x.id === abLoop.endId) ?? null : null)
      if (other && other.id !== bm.id) {
        setAbLoop(bm, other)
        setPickA(null)
        setPickB(null)
      }
    } else {
      if (abLoop?.active && abLoop.endId === bm.id) {
        clearAbLoop()
        setPickB(null)
        return
      }
      setPickB(bm)
      const other =
        pickA ??
        (abLoop?.active ? bookmarks.find((x) => x.id === abLoop.startId) ?? null : null) ??
        bookmarks.find((x) => x.id !== bm.id && x.timestampSec < bm.timestampSec) ??
        null
      if (other && other.id !== bm.id) {
        setAbLoop(other, bm)
        setPickA(null)
        setPickB(null)
      }
    }
  }

  return (
    <div className="absolute bottom-24 left-1/2 -translate-x-1/2 w-[390px] max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-30 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 flex items-center justify-center shrink-0">
            <Bookmark size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white leading-tight">Закладки-таймкоды</div>
            <div className="text-[11px] text-zinc-400 truncate">
              {current.artist} — {current.title}
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
          title="Закрыть"
        >
          <X size={15} />
        </button>
      </div>

      <div className="rounded-xl bg-black/45 border border-white/10 p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-zinc-400">Новая метка на таймкоде</span>
          <button
            type="button"
            onClick={() => setCapturedSec(Math.floor(progress))}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 font-bold tabular-nums hover:bg-[#00F5D4]/25 active:scale-95 transition-all"
            title="Обновить до текущей секунды воспроизведения"
          >
            <Clock size={11} /> {fmt(capturedSec)}
          </button>
        </div>
        <div className="flex gap-2">
          <input
            autoFocus
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveBookmark()
            }}
            placeholder="Например: Любимый дроп"
            maxLength={80}
            className="flex-1 bg-zinc-950/75 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none"
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveBookmark()}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-50 active:scale-95 transition-all flex items-center gap-1 shrink-0"
          >
            <Plus size={13} strokeWidth={2.5} /> Метка
          </button>
        </div>
      </div>

      {abLoop?.active ? (
        <div className="rounded-xl bg-amber-400/15 border border-amber-400/35 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Repeat size={14} className="text-amber-300 shrink-0" />
            <div className="text-xs text-amber-100 font-semibold truncate tabular-nums">
              A–B Loop: {fmt(abLoop.startSec)} → {fmt(abLoop.endSec)}
            </div>
          </div>
          <button
            onClick={clearAbLoop}
            className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 text-amber-200 text-[11px] font-bold active:scale-95 transition-all shrink-0"
          >
            Выкл
          </button>
        </div>
      ) : pickA ? (
        <div className="text-[11px] text-[#00F5D4] bg-[#00F5D4]/10 border border-[#00F5D4]/25 rounded-xl px-3 py-1.5 flex items-center justify-between">
          <span>Точка A: {fmt(pickA.timestampSec)} — выберите B на второй метке</span>
          <button onClick={() => setPickA(null)} className="text-zinc-400 hover:text-white ml-2">
            Отмена
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-1 max-h-52 overflow-y-auto pr-0.5">
        {bookmarks.length === 0 ? (
          <div className="text-xs text-zinc-400 text-center py-4">
            У этого трека пока нет закладок. Сохраните любимый момент — точка появится прямо на полосе перемотки.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-[11px] text-zinc-400 px-1 pb-1">
              <span>Метки трека ({bookmarks.length})</span>
              {bookmarks.length >= 2 && !abLoop?.active && (
                <button
                  onClick={() => setAbLoop(bookmarks[0], bookmarks[bookmarks.length - 1])}
                  className="text-[#00F5D4] hover:underline font-semibold flex items-center gap-1"
                  title="Зациклить отрезок между первой и последней меткой"
                >
                  <Repeat size={11} /> Быстрый A–B Loop
                </button>
              )}
            </div>
            {bookmarks.map((bm) => {
              const isA = (abLoop?.active && abLoop.startId === bm.id) || pickA?.id === bm.id
              const isB = (abLoop?.active && abLoop.endId === bm.id) || pickB?.id === bm.id
              return (
                <div
                  key={bm.id}
                  className="group rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => seek(bm.timestampSec)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left active:scale-[0.99] transition-transform"
                    title="Перейти к этому таймкоду"
                  >
                    <span className="px-1.5 py-0.5 rounded-md bg-[#00F5D4]/15 text-[#00F5D4] font-bold text-[11px] tabular-nums shrink-0">
                      {fmt(bm.timestampSec)}
                    </span>
                    <span className="text-xs text-white truncate">{bm.label || 'Закладка'}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {bookmarks.length >= 2 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePickPoint('A', bm)}
                          className={`w-6 h-6 rounded-lg text-[10px] font-black active:scale-95 transition-all border ${
                            isA
                              ? 'bg-amber-400 text-black border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                              : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/15 border-white/10'
                          }`}
                          title="Установить начало петли A"
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePickPoint('B', bm)}
                          className={`w-6 h-6 rounded-lg text-[10px] font-black active:scale-95 transition-all border ${
                            isB
                              ? 'bg-amber-400 text-black border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                              : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/15 border-white/10'
                          }`}
                          title="Установить конец петли B"
                        >
                          B
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteBookmark(bm.id)}
                      className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                      title="Удалить метку"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

export function PlayerBar({ ambient }: { ambient: [string, string] }) {
  const s = useStore()
  const [panel, setPanel] = useState<'none' | 'eq' | 'fx' | 'sleep' | 'device' | 'bookmarks'>('none')
  const togglePanel = (p: 'eq' | 'fx' | 'sleep' | 'device' | 'bookmarks'): void =>
    setPanel((cur) => (cur === p ? 'none' : p))
  const t = s.current
  const btn = 'text-zinc-400 hover:text-white active:scale-95 transition-all'
  const sleepActive = s.sleepTimer.mode !== 'off'
  const fxActive = s.audioEffects.slowedReverb || s.audioEffects.nightcore || s.audioEffects.audio8d
  const loopActive = Boolean(s.abLoop?.active)
  return (
    <footer className="relative z-20 mx-3 mb-3 h-[84px] rounded-2xl bg-zinc-950/80 backdrop-blur-2xl border border-white/10 shadow-2xl px-4 grid grid-cols-[minmax(220px,1fr)_minmax(290px,490px)_auto] items-center gap-4">
      <div className="flex items-center gap-3 min-w-0">
        {t && (
          <div className="relative shrink-0">
            {/* Soft Ambient Glow behind the current track artwork */}
            <div
              className="pointer-events-none absolute -inset-2 rounded-2xl blur-xl opacity-65 transition-all duration-1000"
              style={{ background: ambient[0] }}
            />
            <Cover src={t.cover} className="relative z-10 w-14 h-14 rounded-xl shadow-xl border border-white/10" />
            {s.activeReactions.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-30 overflow-visible">
                {s.activeReactions.map((r) => (
                  <div
                    key={r.id}
                    style={{ left: `${r.xPct}%` }}
                    className="jam-reaction-float absolute bottom-2 flex flex-col items-center select-none"
                  >
                    <span className="text-2xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]">{r.emoji}</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-black/75 border border-white/15 text-[9px] font-bold text-[#00F5D4] whitespace-nowrap -mt-1">
                      @{r.fromUsername}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {t && (
          <>
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="truncate font-semibold text-sm text-white" title={t.title}>
                {t.title}
              </div>
              <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                <SourceBadge source={t.source} compact />
                {s.fallbacks[t.id] && (
                  <span
                    title={`Анти-блок: воспроизводится через ${s.fallbacks[t.id].via === 'yandex' ? 'Яндекс Музыку' : s.fallbacks[t.id].via === 'soundcloud' ? 'SoundCloud' : 'yt-dlp'}`}
                    className="inline-flex items-center text-amber-300 shrink-0"
                  >
                    <ArrowLeftRight size={11} />
                  </span>
                )}
                <span className="truncate text-xs text-zinc-400" title={t.artist}>
                  {t.artist}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 pl-1">
              <button onClick={() => void s.toggleLike(t)} className={`${btn} shrink-0`} title="Лайк">
                <Heart size={18} className={s.liked.has(t.id) ? 'fill-accent text-accent' : ''} />
              </button>
              <button
                onClick={() => void s.dislikeTrack(t)}
                className="text-zinc-400 hover:text-rose-400 active:scale-95 transition-all shrink-0"
                title="Дизлайк — больше не предлагать в волне"
              >
                <Ban size={17} />
              </button>
            </div>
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
        <div className="flex items-center gap-2 w-full text-xs text-zinc-400 tabular-nums">
          <span className="w-10 text-right">{fmt(s.progress)}</span>
          <ProgressBarWithBookmarks
            value={s.progress}
            max={s.duration || 1}
            bookmarks={s.bookmarks}
            abLoop={s.abLoop}
            onSeek={s.seek}
          />
          <span className="w-10">{fmt(s.duration)}</span>
          <button
            type="button"
            disabled={!t}
            onClick={() => togglePanel('bookmarks')}
            className={`relative p-1 rounded-lg disabled:opacity-30 active:scale-95 transition-all flex items-center gap-1 shrink-0 ${
              loopActive
                ? 'text-amber-300 bg-amber-400/15 border border-amber-400/35 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
                : panel === 'bookmarks' || s.bookmarks.length > 0
                  ? 'text-[#00F5D4] bg-[#00F5D4]/10 border border-[#00F5D4]/25'
                  : 'text-zinc-400 hover:text-white hover:bg-white/10 border border-transparent'
            }`}
            title={
              loopActive
                ? `A–B Loop (${fmt(s.abLoop!.startSec)} → ${fmt(s.abLoop!.endSec)}) · Закладки-таймкоды`
                : 'Закладки-таймкоды и A–B Loop'
            }
          >
            <Flag size={13} />
            {loopActive ? (
              <span className="text-[10px] font-black leading-none pr-0.5">A-B</span>
            ) : s.bookmarks.length > 0 ? (
              <span className="text-[10px] font-bold leading-none pr-0.5">{s.bookmarks.length}</span>
            ) : null}
          </button>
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
          onClick={() => togglePanel('fx')}
          className={`relative active:scale-95 transition-transform ${panel === 'fx' || fxActive ? 'text-[#00F5D4]' : btn}`}
          title="Аудио-эффекты (Slowed + Reverb, Nightcore, 8D Audio)"
        >
          <Sparkles size={17} />
          {fxActive && (
            <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#00F5D4] shadow-[0_0_6px_#00F5D4]" />
          )}
        </button>
        <button
          onClick={() => togglePanel('eq')}
          className={panel === 'eq' ? 'text-[#00F5D4] active:scale-95 transition-transform' : btn}
          title="Эквалайзер, Crossfade и автовыравнивание"
        >
          <SlidersHorizontal size={17} />
        </button>
        <button
          onClick={() => void s.openMiniPlayer()}
          className={s.miniOpen ? 'text-[#00F5D4] active:scale-95 transition-transform' : btn}
          title="Плавающий мини-плеер поверх окон (320×110)"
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
      {panel === 'fx' && <EffectsPanel onClose={() => setPanel('none')} />}
      {panel === 'sleep' && <SleepTimerPanel onClose={() => setPanel('none')} />}
      {panel === 'device' && <AudioDevicePanel onClose={() => setPanel('none')} />}
      {panel === 'bookmarks' && <BookmarksPanel onClose={() => setPanel('none')} />}
    </footer>
  )
}
