import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeftRight,
  ArrowUpDown,
  Ban,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudDownload,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Flag,
  Headphones,
  Heart,
  History,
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
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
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
  User,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { SUPPORT_CONFIG } from '../../config/support'
import type {
  AutoGainLevel,
  FollowedArtist,
  LocalPlaylist,
  LyricsData,
  MomentPlaybackMode,
  OfflineTrackItem,
  Track,
  TrackBookmark,
  TrackMoment
} from '../../shared/types'
import { EQ_LABELS, EQ_PRESETS, fmt, getAnalyser } from './audio'
import { PlaylistContextMenu } from './PlaylistModals'
import { getCustomBgUrl, getOfflineTrackKey, useStore, type AbLoopState } from './store'
import { parseTimecode, validateMomentCandidate } from './utils/trackMoments'
import {
  dedupeTrackResults,
  getTrackDedupeKey,
  matchesTrackSearchQuery,
  scoreLocalTrackMatch
} from './trackSearchUtils'

export function CustomBackground() {
  const settings = useStore((s) => s.settings)
  const windowHidden = useStore((s) => s.windowHidden)
  const [broken, setBroken] = useState(false)

  const bgUrl = getCustomBgUrl(settings)
  const active = Boolean(settings.customBgEnabled && !settings.gameModeEnabled && bgUrl && !broken)

  useEffect(() => {
    setBroken(false)
  }, [bgUrl])

  if (!active) return null
  const shouldPause = Boolean(windowHidden)

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
      aria-hidden="true"
    >
      {!shouldPause && (
        <img
          src={bgUrl}
          alt=""
          onError={() => setBroken(true)}
          className="w-full h-full object-cover"
          style={{
            filter: 'blur(var(--bg-blur, 16px))',
            transform: 'scale(1.12)',
            willChange: 'transform'
          }}
        />
      )}
      <div
        className="absolute inset-0 transition-colors duration-200"
        style={{ background: 'rgba(8, 8, 12, var(--bg-dim, 0.55))' }}
      />
    </div>
  )
}

function TopProfileMenuPopover({
  triggerRef,
  onClose,
  onOpenSupport
}: {
  triggerRef: React.RefObject<HTMLButtonElement | null>
  onClose: () => void
  onOpenSupport: () => void
}) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 56, right: 14 })
  const {
    view,
    setView,
    social,
    setAuthModalOpen,
    setUnlockModalOpen,
    waveSignOut,
    toggleFriendsDrawer,
    openDjChatWithFocus,
    djSpeaking,
    offlineCount,
    yandex,
    yandexBusy,
    loginYandex,
    logoutYandex,
    spotify,
    spotifyBusy,
    loginSpotify,
    logoutSpotify,
    soundcloud,
    soundcloudBusy,
    loginSoundCloud,
    logoutSoundCloud,
    youtube,
    youtubeBusy,
    loginYouTubeMusic,
    logoutYouTubeMusic,
    updateStatus,
    installUpdate
  } = useStore(
    useShallow((s) => ({
      view: s.view,
      setView: s.setView,
      social: s.social,
      setAuthModalOpen: s.setAuthModalOpen,
      setUnlockModalOpen: s.setUnlockModalOpen,
      waveSignOut: s.waveSignOut,
      toggleFriendsDrawer: s.toggleFriendsDrawer,
      openDjChatWithFocus: s.openDjChatWithFocus,
      djSpeaking: s.djSpeaking,
      offlineCount: s.offlineCacheStats.trackCount,
      yandex: s.yandex,
      yandexBusy: s.yandexBusy,
      loginYandex: s.loginYandex,
      logoutYandex: s.logoutYandex,
      spotify: s.spotify,
      spotifyBusy: s.spotifyBusy,
      loginSpotify: s.loginSpotify,
      logoutSpotify: s.logoutSpotify,
      soundcloud: s.soundcloud,
      soundcloudBusy: s.soundcloudBusy,
      loginSoundCloud: s.loginSoundCloud,
      logoutSoundCloud: s.logoutSoundCloud,
      youtube: s.youtube,
      youtubeBusy: s.youtubeBusy,
      loginYouTubeMusic: s.loginYouTubeMusic,
      logoutYouTubeMusic: s.logoutYouTubeMusic,
      updateStatus: s.updateStatus,
      installUpdate: s.installUpdate
    }))
  )

  const servicesUnlocked = Boolean(social.userId && social.profile?.tgSubscribed === true)

  useLayoutEffect(() => {
    const update = (): void => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      setPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right))
      })
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [triggerRef])

  useEffect(() => {
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as Node | null
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, triggerRef])

  const go = (target: 'downloads' | 'history' | 'import' | 'settings'): void => {
    setView(target)
    onClose()
  }

  return createPortal(
    <div
      ref={popoverRef}
      style={{ top: pos.top, right: pos.right }}
      className="wave-glass-modal fixed z-[100] w-[308px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-80px)] overflow-y-auto rounded-2xl bg-zinc-950/94 backdrop-blur-2xl border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.72)] p-2.5 flex flex-col gap-2"
    >
      {/* Wave Cloud / Account */}
      {social.profile ? (
        <div className="rounded-xl bg-white/5 border border-white/10 p-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose()
              toggleFriendsDrawer()
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg hover:bg-white/5 p-0.5 transition-colors"
          >
            {social.profile.avatarUrl ? (
              <img
                src={social.profile.avatarUrl}
                alt={social.profile.username}
                loading="lazy"
                decoding="async"
                className="w-9 h-9 rounded-full object-cover border border-[#00F5D4]/40 shrink-0"
              />
            ) : (
              <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1DB954] via-[#00F5D4] to-indigo-500 text-black font-black text-sm flex items-center justify-center shrink-0 shadow">
                {social.profile.username.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">@{social.profile.username}</div>
              <div className="text-[10.5px] text-[#00F5D4] truncate">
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
            type="button"
            onClick={() => {
              onClose()
              void waveSignOut()
            }}
            className="text-zinc-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
            title="Выйти из Wave аккаунта"
          >
            <LogOut size={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            onClose()
            setAuthModalOpen(true)
          }}
          className="w-full rounded-xl bg-gradient-to-r from-[#1DB954]/18 via-white/5 to-[#00F5D4]/18 hover:from-[#1DB954]/28 hover:to-[#00F5D4]/28 border border-[#00F5D4]/30 p-2.5 flex items-center gap-2.5 text-left active:scale-[0.98] transition-all"
        >
          <span className="w-8 h-8 rounded-full bg-[#00F5D4]/20 text-[#00F5D4] flex items-center justify-center shrink-0">
            <LogIn size={15} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">Войти в Wave аккаунт</div>
            <div className="text-[10.5px] text-zinc-400 truncate">Облако, друзья и Jam</div>
          </div>
        </button>
      )}

      {/* Secondary / Utility Navigation */}
      <div className="flex flex-col gap-0.5">
        <button
          type="button"
          onClick={() => go('downloads')}
          className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold transition-all active:scale-[0.99] ${
            view === 'downloads'
              ? 'bg-white/12 text-white'
              : 'text-zinc-200 hover:text-white hover:bg-white/8'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Download size={15} className="text-[#1ED760] shrink-0" />
            <span className="truncate">Скачанное</span>
          </span>
          {offlineCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-zinc-200 tabular-nums shrink-0">
              {offlineCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => go('history')}
          className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-xs font-semibold transition-all active:scale-[0.99] ${
            view === 'history'
              ? 'bg-white/12 text-white'
              : 'text-zinc-200 hover:text-white hover:bg-white/8'
          }`}
        >
          <History size={15} className="text-[#00F5D4] shrink-0" />
          <span className="truncate">История и статистика</span>
        </button>

        <button
          type="button"
          onClick={() => go('import')}
          className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-xs font-semibold transition-all active:scale-[0.99] ${
            view === 'import'
              ? 'bg-white/12 text-white'
              : 'text-zinc-200 hover:text-white hover:bg-white/8'
          }`}
        >
          <CloudDownload size={15} className="text-sky-400 shrink-0" />
          <span className="truncate">Импорт музыки</span>
        </button>

        <button
          type="button"
          onClick={() => go('settings')}
          className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-xs font-semibold transition-all active:scale-[0.99] ${
            view === 'settings'
              ? 'bg-white/12 text-white'
              : 'text-zinc-200 hover:text-white hover:bg-white/8'
          }`}
        >
          <Settings size={15} className="text-zinc-300 shrink-0" />
          <span className="truncate">Настройки</span>
        </button>
      </div>

      {/* Music Services */}
      <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
        <div className="px-2 text-[10px] font-bold uppercase tracking-widest text-zinc-500">
          Музыкальные сервисы
        </div>

        {yandex.connected ? (
          <div className="rounded-xl bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2 border border-[#FFCC00]/25">
            <div className="flex items-center gap-2 min-w-0">
              {yandex.profile?.avatar ? (
                <img
                  src={yandex.profile.avatar}
                  alt="Яндекс"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#FFCC00] text-black font-extrabold text-[11px] flex items-center justify-center shrink-0">
                  Я
                </span>
              )}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white truncate">
                  {yandex.profile?.name ?? 'Яндекс'}
                </div>
                <div className="text-[10px] text-[#FFCC00] truncate">Яндекс Музыка</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logoutYandex()}
              className="text-zinc-400 hover:text-rose-400 p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
              title="Выйти из Яндекс Музыки"
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose()
              if (servicesUnlocked) void loginYandex()
              else setUnlockModalOpen(true)
            }}
            disabled={yandexBusy}
            className="bg-[#FFCC00]/90 hover:bg-[#FFCC00] disabled:opacity-60 text-black rounded-xl px-2.5 py-1.5 flex items-center justify-center gap-1.5 font-bold text-xs active:scale-[0.98] transition-all"
          >
            {yandexBusy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : servicesUnlocked ? (
              <LogIn size={13} />
            ) : (
              <Lock size={12} />
            )}
            <span className="truncate">
              {yandexBusy ? 'Вход в Яндекс…' : servicesUnlocked ? 'Войти через Яндекс Музыку' : 'Яндекс Музыка · Открыть'}
            </span>
          </button>
        )}

        {spotify.connected ? (
          <div className="rounded-xl bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2 border border-[#1DB954]/25">
            <div className="flex items-center gap-2 min-w-0">
              {spotify.profile?.avatar ? (
                <img
                  src={spotify.profile.avatar}
                  alt="Spotify"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#1DB954] text-black font-bold text-[10px] flex items-center justify-center shrink-0">
                  SP
                </span>
              )}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white truncate">
                  {spotify.profile?.name ?? 'Spotify'}
                </div>
                <div className="text-[10px] text-[#1DB954] truncate">Spotify подключён</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logoutSpotify()}
              className="text-zinc-400 hover:text-rose-400 p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
              title="Выйти из Spotify"
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose()
              if (servicesUnlocked) void loginSpotify()
              else setUnlockModalOpen(true)
            }}
            disabled={spotifyBusy}
            className="bg-[#1DB954]/90 hover:bg-[#1ed760] disabled:opacity-60 text-black rounded-xl px-2.5 py-1.5 flex items-center justify-center gap-1.5 font-bold text-xs active:scale-[0.98] transition-all"
          >
            {spotifyBusy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : servicesUnlocked ? (
              <LogIn size={13} />
            ) : (
              <Lock size={12} />
            )}
            <span className="truncate">
              {spotifyBusy ? 'Ожидание входа…' : servicesUnlocked ? 'Войти через Spotify' : 'Spotify · Открыть'}
            </span>
          </button>
        )}

        {soundcloud.connected ? (
          <div className="rounded-xl bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2 border border-[#FF5500]/30">
            <div className="flex items-center gap-2 min-w-0">
              {soundcloud.profile?.avatar ? (
                <img
                  src={soundcloud.profile.avatar}
                  alt="SoundCloud"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#FF5500] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                  SC
                </span>
              )}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white truncate">
                  @{soundcloud.profile?.username ?? soundcloud.profile?.name ?? 'SoundCloud'}
                </div>
                <div className="text-[10px] text-[#FF7733] truncate">SoundCloud подключён</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logoutSoundCloud()}
              className="text-zinc-400 hover:text-rose-400 p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
              title="Выйти из SoundCloud"
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose()
              void loginSoundCloud()
            }}
            disabled={soundcloudBusy}
            className="bg-[#FF5500]/90 hover:bg-[#FF661A] disabled:opacity-60 text-white rounded-xl px-2.5 py-1.5 flex items-center justify-center gap-1.5 font-bold text-xs active:scale-[0.98] transition-all"
          >
            {soundcloudBusy ? <Loader2 size={13} className="animate-spin" /> : <LogIn size={13} />}
            <span className="truncate">
              {soundcloudBusy ? 'Вход в SoundCloud…' : 'SoundCloud · Войти (гостевой активен)'}
            </span>
          </button>
        )}

        {youtube.connected ? (
          <div className="rounded-xl bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2 border border-[#FF0033]/30">
            <div className="flex items-center gap-2 min-w-0">
              {youtube.profile?.avatar ? (
                <img
                  src={youtube.profile.avatar}
                  alt="YouTube Music"
                  className="w-6 h-6 rounded-full object-cover shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#FF0033] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                  YT
                </span>
              )}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white truncate">
                  {youtube.profile?.name ?? 'YouTube Music'}
                </div>
                <div className="text-[10px] text-[#FF5577] truncate">YouTube Music подключён</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logoutYouTubeMusic()}
              className="text-zinc-400 hover:text-rose-400 p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all shrink-0"
              title="Выйти из YouTube Music"
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose()
              void loginYouTubeMusic()
            }}
            disabled={youtubeBusy}
            className="bg-[#FF0033]/90 hover:bg-[#ff1a47] disabled:opacity-60 text-white rounded-xl px-2.5 py-1.5 flex items-center justify-center gap-1.5 font-bold text-xs active:scale-[0.98] transition-all"
          >
            {youtubeBusy ? <Loader2 size={13} className="animate-spin" /> : <LogIn size={13} />}
            <span className="truncate">
              {youtubeBusy ? 'Вход в YouTube Music…' : 'Войти в YouTube Music'}
            </span>
          </button>
        )}
      </div>

      {/* Update ready + Support */}
      <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
        {updateStatus.state === 'downloaded' && (
          <button
            type="button"
            onClick={() => {
              onClose()
              void installUpdate()
            }}
            className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shadow-md"
          >
            <RefreshCw size={13} strokeWidth={2.5} />
            <span>Обновить до v{updateStatus.latestVersion ?? 'новой'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenSupport()
          }}
          className="rounded-xl bg-white/5 hover:bg-white/10 p-2 flex items-center gap-2.5 text-left active:scale-[0.98] transition-all group border border-white/5"
        >
          <span className="w-7 h-7 rounded-lg bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0 group-hover:bg-amber-400 group-hover:text-black transition-colors">
            <Coffee size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">Поддержать проект</div>
            <div className="text-[10.5px] text-zinc-400 group-hover:text-amber-300 transition-colors truncate">
              {SUPPORT_CONFIG.authorHandle} · Кофе
            </div>
          </div>
        </button>
      </div>
    </div>,
    document.body
  )
}

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [supportOpen, setSupportOpen] = useState(false)
  const [logoFailed, setLogoFailed] = useState(false)
  const profileBtnRef = useRef<HTMLButtonElement>(null)
  const {
    view,
    setView,
    navHistory,
    navIndex,
    goBack,
    goForward,
    globalSearchQuery,
    setGlobalSearchQuery,
    openGlobalSearch,
    jam,
    jamOpen,
    toggleJamPanel,
    social,
    friendsOpen,
    toggleFriendsDrawer,
    updateStatus,
    updateDismissed
  } = useStore(
    useShallow((s) => ({
      view: s.view,
      setView: s.setView,
      navHistory: s.navHistory,
      navIndex: s.navIndex,
      goBack: s.goBack,
      goForward: s.goForward,
      globalSearchQuery: s.globalSearchQuery,
      setGlobalSearchQuery: s.setGlobalSearchQuery,
      openGlobalSearch: s.openGlobalSearch,
      jam: s.jam,
      jamOpen: s.jamOpen,
      toggleJamPanel: s.toggleJamPanel,
      social: s.social,
      friendsOpen: s.friendsOpen,
      toggleFriendsDrawer: s.toggleFriendsDrawer,
      updateStatus: s.updateStatus,
      updateDismissed: s.updateDismissed
    }))
  )

  useEffect(() => {
    void window.api.winIsMaximized().then(setMaximized).catch(() => undefined)
    return window.api.onMaximized(setMaximized)
  }, [])

  const canGoBack = navIndex > 0
  const canGoForward = navIndex < navHistory.length - 1
  const jamActive = jam.role !== 'off'
  const participantCount = jam.role === 'host' ? jam.peers.length + 1 : jam.role === 'guest' ? Math.max(2, jam.peers.length + 1) : 0
  const onlineFriendsCount = social.friends.filter((f) => Boolean(social.onlineMap[f.profile.id])).length
  const pendingCount = social.incomingRequests.length + social.incomingJamRequests.length
  const cloudJamActive = social.cloudJam.role !== 'off'
  const hasUpdateDot = updateStatus.state === 'downloaded' && !updateDismissed

  return (
    <>
      <header className="drag-region relative z-30 h-14 px-3.5 flex items-center justify-between gap-2 shrink-0">
        {/* Left: Logo + Back/Forward + Circular Home + My Wave */}
        <div className="no-drag flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setView('home')}
            className="w-8 h-8 rounded-xl overflow-hidden flex items-center justify-center shadow-[0_0_14px_rgba(30,215,96,0.35)] hover:brightness-110 active:scale-95 transition-all shrink-0 mr-1 bg-zinc-900"
            title="Wave — Главная"
          >
            {!logoFailed ? (
              <img
                src="wave://app-icon"
                alt="Wave"
                draggable={false}
                onError={() => setLogoFailed(true)}
                className="w-8 h-8 object-cover"
              />
            ) : (
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#1ED760]" fill="currentColor" aria-hidden="true">
                <rect x="2" y="10" width="2.4" height="4" rx="1.2" />
                <rect x="6" y="6" width="2.4" height="12" rx="1.2" />
                <rect x="10.8" y="3" width="2.4" height="18" rx="1.2" />
                <rect x="15.6" y="7" width="2.4" height="10" rx="1.2" />
                <rect x="19.6" y="10" width="2.4" height="4" rx="1.2" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={goBack}
            disabled={!canGoBack}
            className="w-8 h-8 rounded-full bg-white/6 hover:bg-white/14 disabled:opacity-30 disabled:hover:bg-white/6 border border-white/10 flex items-center justify-center text-zinc-200 hover:text-white active:scale-95 transition-all shrink-0"
            title="Назад"
            aria-label="Назад"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={goForward}
            disabled={!canGoForward}
            className="w-8 h-8 rounded-full bg-white/6 hover:bg-white/14 disabled:opacity-30 disabled:hover:bg-white/6 border border-white/10 flex items-center justify-center text-zinc-200 hover:text-white active:scale-95 transition-all shrink-0"
            title="Вперёд"
            aria-label="Вперёд"
          >
            <ChevronRight size={16} />
          </button>

          <button
            type="button"
            onClick={() => setView('home')}
            className={`w-9 h-9 rounded-full flex items-center justify-center border active:scale-95 transition-all shrink-0 ml-1 ${
              view === 'home'
                ? 'bg-white/18 text-white border-white/25 shadow-[0_0_16px_rgba(255,255,255,0.12)]'
                : 'bg-zinc-900/70 hover:bg-white/12 text-zinc-300 hover:text-white border-white/10'
            }`}
            title="Главная"
            aria-label="Главная"
          >
            <Home size={17} />
          </button>

          <button
            type="button"
            onClick={() => setView('wave')}
            className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-bold border active:scale-95 transition-all shrink-0 ${
              view === 'wave'
                ? 'bg-gradient-to-r from-[#1DB954]/25 to-[#00F5D4]/25 text-[#00F5D4] border-[#00F5D4]/45 shadow-[0_0_16px_rgba(0,245,212,0.22)]'
                : 'bg-zinc-900/70 hover:bg-white/12 text-zinc-300 hover:text-white border-white/10'
            }`}
            title="Моя волна"
          >
            <Sparkles size={14} className={view === 'wave' ? 'text-[#00F5D4] shrink-0' : 'text-[#1ED760] shrink-0'} />
            <span className="hidden lg:inline whitespace-nowrap">Моя волна</span>
          </button>
        </div>

        {/* Center: Global Spotify-style Search Pill */}
        <div className="no-drag flex-1 min-w-0 max-w-md lg:max-w-lg mx-1">
          <div
            className={`h-10 rounded-full bg-zinc-900/75 hover:bg-zinc-800/80 focus-within:bg-zinc-900/95 backdrop-blur-xl border transition-all flex items-center pl-3.5 pr-2 gap-2 shadow-inner ${
              view === 'search'
                ? 'border-[#00F5D4]/50 shadow-[0_0_18px_rgba(0,245,212,0.12)]'
                : 'border-white/10 focus-within:border-[#00F5D4]/55'
            }`}
          >
            <button
              type="button"
              onClick={() => openGlobalSearch(globalSearchQuery)}
              className={`shrink-0 transition-colors ${
                view === 'search' ? 'text-[#00F5D4]' : 'text-zinc-400 hover:text-white'
              }`}
              title="Открыть глобальный поиск"
              aria-label="Поиск"
            >
              <Search size={16} />
            </button>
            <input
              type="text"
              value={globalSearchQuery}
              onChange={(e) => {
                const nextVal = e.target.value
                setGlobalSearchQuery(nextVal)
                if (view !== 'search') setView('search')
              }}
              onFocus={() => {
                if (globalSearchQuery.trim().length > 0 && view !== 'search') {
                  setView('search')
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  openGlobalSearch(globalSearchQuery)
                }
              }}
              placeholder="Что хочешь послушать?"
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-white placeholder:text-zinc-400 outline-none"
            />
            {globalSearchQuery && (
              <button
                type="button"
                onClick={() => setGlobalSearchQuery('')}
                className="w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 active:scale-90 transition-all shrink-0"
                title="Очистить поиск"
                aria-label="Очистить поиск"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Right: Friends, Jam, Profile/Menu + Window Controls */}
        <div className="no-drag flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleFriendsDrawer}
            className={`relative h-8 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-semibold active:scale-95 transition-all border shrink-0 ${
              cloudJamActive
                ? 'bg-[#1DB954]/20 text-[#1ED760] border-[#1DB954]/45 shadow-[0_0_14px_rgba(30,215,96,0.3)]'
                : friendsOpen
                  ? 'bg-white/15 text-white border-white/25'
                  : 'bg-white/6 text-zinc-300 hover:text-white hover:bg-white/12 border-white/10'
            }`}
            title="Друзья, живой статус и облачный Jam"
          >
            <Users size={14} className="shrink-0" />
            <span className="hidden xl:inline whitespace-nowrap">Друзья</span>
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
            type="button"
            onClick={toggleJamPanel}
            className={`h-8 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-semibold active:scale-95 transition-all border shrink-0 ${
              jamActive
                ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45 shadow-[0_0_14px_rgba(0,245,212,0.3)]'
                : jamOpen
                  ? 'bg-white/15 text-white border-white/20'
                  : 'bg-white/6 text-zinc-300 hover:text-white hover:bg-white/12 border-white/10'
            }`}
            title="P2P Jam-комнаты по коду (6 символов)"
          >
            <Headphones size={14} className="shrink-0" />
            <span className={`${jamActive ? 'inline' : 'hidden xl:inline'} whitespace-nowrap`}>
              {jamActive ? `Jam · ${jam.code}` : 'Jam'}
            </span>
            {jamActive && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#00F5D4]/20 text-[10px] font-bold tabular-nums">
                {participantCount}
              </span>
            )}
          </button>

          {/* Compact Profile / Menu trigger */}
          <button
            ref={profileBtnRef}
            type="button"
            onClick={() => setProfileMenuOpen((v) => !v)}
            aria-expanded={profileMenuOpen}
            aria-label="Профиль и меню"
            title="Профиль, Настройки, Агент Волна, Скачанное и сервисы"
            className={`relative h-9 pl-1.5 pr-2.5 rounded-full flex items-center gap-1.5 border active:scale-95 transition-all shrink-0 ${
              profileMenuOpen
                ? 'bg-white/18 text-white border-white/30 shadow-[0_0_16px_rgba(0,245,212,0.2)]'
                : 'bg-zinc-900/75 hover:bg-white/14 text-zinc-200 hover:text-white border-white/12'
            }`}
          >
            {social.profile?.avatarUrl ? (
              <img
                src={social.profile.avatarUrl}
                alt={social.profile.username}
                loading="lazy"
                decoding="async"
                className="w-6 h-6 rounded-full object-cover border border-[#00F5D4]/45 shrink-0"
              />
            ) : social.profile ? (
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-[#1DB954] via-[#00F5D4] to-indigo-500 text-black font-black text-[11px] flex items-center justify-center shrink-0">
                {social.profile.username.charAt(0).toUpperCase()}
              </span>
            ) : (
              <span className="w-6 h-6 rounded-full bg-white/12 text-zinc-200 flex items-center justify-center shrink-0">
                <User size={13} />
              </span>
            )}
            <MoreHorizontal size={15} className="text-zinc-300 shrink-0" />
            {hasUpdateDot && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#1ED760] ring-2 ring-[#09090b]" />
            )}
          </button>

          <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => void window.api.winMinimize()}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
            title="Свернуть"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            onClick={() => void window.api.winToggleMaximize()}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
            title={maximized ? 'Восстановить' : 'Развернуть'}
          >
            {maximized ? <Copy size={12} /> : <Square size={12} />}
          </button>
          <button
            type="button"
            onClick={() => void window.api.winClose()}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-rose-500/80 active:scale-95 transition-all shrink-0"
            title="Закрыть"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {profileMenuOpen && (
        <TopProfileMenuPopover
          triggerRef={profileBtnRef}
          onClose={() => setProfileMenuOpen(false)}
          onOpenSupport={() => setSupportOpen(true)}
        />
      )}
      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} />}
    </>
  )
}

export function JamPanel() {
  const { jam, jamOpen, toggleJamPanel, createJamRoom, joinJamRoom, leaveJamRoom, yandex, spotify, notify } = useStore(
    useShallow((s) => ({
      jam: s.jam,
      jamOpen: s.jamOpen,
      toggleJamPanel: s.toggleJamPanel,
      createJamRoom: s.createJamRoom,
      joinJamRoom: s.joinJamRoom,
      leaveJamRoom: s.leaveJamRoom,
      yandex: s.yandex,
      spotify: s.spotify,
      notify: s.notify
    }))
  )
  const defaultNick = yandex.profile?.name || spotify.profile?.name || ''
  const [nick, setNick] = useState(defaultNick)
  const [codeInput, setCodeInput] = useState('')
  const [copied, setCopied] = useState(false)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (!nick && defaultNick) setNick(defaultNick)
  }, [defaultNick])

  useEffect(() => {
    if (!jamOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') toggleJamPanel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [jamOpen, toggleJamPanel])

  useEffect(() => {
    return () => clearTimeout(copiedTimerRef.current)
  }, [])

  if (!jamOpen) return null

  const copyCode = async (): Promise<void> => {
    if (!jam.code) return
    try {
      await navigator.clipboard.writeText(jam.code)
      setCopied(true)
      notify(`Код Jam-комнаты ${jam.code} скопирован`)
      clearTimeout(copiedTimerRef.current)
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1800)
    } catch {
      notify('Не удалось скопировать код')
    }
  }

  return (
    <div className="wave-glass-modal fixed top-16 right-4 z-50 w-[350px] max-w-[92vw] rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 shadow-2xl p-4 flex flex-col gap-3.5">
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

function SidebarUpdatePill({ compact = false }: { compact?: boolean }) {
  const updateStatus = useStore((s) => s.updateStatus)
  const updateDismissed = useStore((s) => s.updateDismissed)
  const installUpdate = useStore((s) => s.installUpdate)
  const dismissUpdateBanner = useStore((s) => s.dismissUpdateBanner)

  // Stay silent during background download; show pill only when update is fully downloaded
  if (updateDismissed || updateStatus.state !== 'downloaded') return null

  const ver = updateStatus.latestVersion ? `v${updateStatus.latestVersion}` : ''

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => void installUpdate()}
        title={`Доступна версия ${ver} — перезапустить и обновить`}
        className="wave-glass-panel mx-auto w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1DB954]/25 to-[#00F5D4]/25 border border-[#1ED760]/45 text-[#1ED760] hover:brightness-110 active:scale-95 transition-all flex items-center justify-center shadow-lg shrink-0"
      >
        <RefreshCw size={18} strokeWidth={2.3} />
      </button>
    )
  }

  return (
    <div className="wave-glass-panel rounded-2xl bg-gradient-to-br from-[#1DB954]/18 via-zinc-900/80 to-[#00F5D4]/15 backdrop-blur-xl border border-[#1ED760]/40 p-2.5 flex flex-col gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-[#1ED760]/20 border border-[#1ED760]/40 text-[#1ED760] flex items-center justify-center shrink-0">
            <Download size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">Доступна версия {ver}</div>
            <div className="text-[10px] text-zinc-300 truncate">Готово к установке</div>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissUpdateBanner}
          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
          title="Установить позже при выходе"
        >
          <X size={13} />
        </button>
      </div>
      <button
        type="button"
        onClick={() => void installUpdate()}
        className="w-full py-1.5 px-3 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-[11.5px] hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-md"
      >
        <RefreshCw size={12} strokeWidth={2.5} /> Перезапустить и обновить
      </button>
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

export const SourceBadge = memo(function SourceBadge({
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
})

export const Cover = memo(function Cover({ src, className = '' }: { src?: string; className?: string }) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [src])
  return src && !bad ? (
    <img
      src={src}
      alt=""
      onError={() => setBad(true)}
      className={`object-cover bg-zinc-800/80 ${className}`}
      loading="lazy"
      decoding="async"
    />
  ) : (
    <div className={`bg-zinc-800/80 flex items-center justify-center text-zinc-500 ${className}`}>
      <Music2 size={20} />
    </div>
  )
})

/** Renders clickable artist name(s) that open ArtistView cleanly without triggering parent row clicks. */
export function ArtistNameLinks({
  artist,
  artistId,
  className = ''
}: {
  artist?: string
  artistId?: number
  className?: string
}) {
  const openArtistPage = useStore((s) => s.openArtistPage)
  const raw = (artist || '').trim()
  if (!raw) return null

  const tokens = raw.split(/(\s*(?:,|&|\bfeat\.?|\bft\.?|\bfeaturing|\bx\b)\s*)/i).filter((t) => t !== '')
  const isSep = (s: string): boolean => /^(?:\s*(?:,|&|\bfeat\.?|\bft\.?|\bfeaturing|\bx\b)\s*)$/i.test(s)
  const nameTokens = tokens.filter((t) => !isSep(t) && t.trim().length > 0)

  if (nameTokens.length <= 1) {
    return (
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation()
          void openArtistPage({ artistId, artistName: raw })
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            void openArtistPage({ artistId, artistName: raw })
          }
        }}
        className={`hover:underline hover:text-white cursor-pointer transition-colors ${className}`}
        title={`Открыть страницу исполнителя ${raw}`}
      >
        {raw}
      </span>
    )
  }

  let artistIdx = 0
  return (
    <span className={className}>
      {tokens.map((tok, i) => {
        if (isSep(tok)) {
          return <span key={i}>{tok}</span>
        }
        const clean = tok.trim()
        if (!clean) return <span key={i}>{tok}</span>
        const curIdx = artistIdx++
        return (
          <span
            key={i}
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation()
              void openArtistPage({
                artistId: curIdx === 0 ? artistId : undefined,
                artistName: clean
              })
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.stopPropagation()
                void openArtistPage({
                  artistId: curIdx === 0 ? artistId : undefined,
                  artistName: clean
                })
              }
            }}
            className="hover:underline hover:text-white cursor-pointer transition-colors"
            title={`Открыть страницу исполнителя ${clean}`}
          >
            {clean}
          </span>
        )
      })}
    </span>
  )
}

export const PlaylistCard = memo(function PlaylistCard({
  title,
  subtitle,
  cover,
  customCover,
  badge,
  borderClass = 'border-white/10',
  onOpen,
  onPlay,
  onContextMenu,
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
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void
  footer?: React.ReactNode
}) {
  return (
    <div
      onContextMenu={onContextMenu}
      className={`group relative rounded-2xl bg-zinc-900/60 hover:bg-zinc-800/70 border ${borderClass} hover:border-white/20 p-3.5 transition-colors duration-200 flex flex-col gap-2.5 shadow-lg`}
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
})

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
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [dragVal, setDragVal] = useState<number | null>(null)
  const safeMax = max > 0 ? max : 1
  const shownValue = dragging && dragVal !== null ? dragVal : value
  const pct = Math.max(0, Math.min(100, (shownValue / safeMax) * 100))

  const valueFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return value
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const raw = ratio * safeMax
    if (step > 0) {
      const snapped = Math.round(raw / step) * step
      return Math.max(0, Math.min(safeMax, Number(snapped.toFixed(6))))
    }
    return Math.max(0, Math.min(safeMax, raw))
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const next = valueFromClientX(e.clientX)
    setDragging(true)
    setDragVal(next)
    onChange(next)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    const next = valueFromClientX(e.clientX)
    setDragVal(next)
    onChange(next)
  }

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    setDragging(false)
    setDragVal(null)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const delta = step > 0 ? step : safeMax / 20
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      onChange(Math.min(safeMax, Number((value + delta).toFixed(6))))
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(Math.max(0, Number((value - delta).toFixed(6))))
    }
  }

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Number(shownValue.toFixed(2))}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={handleKeyDown}
      className={`group relative h-4 flex items-center cursor-pointer select-none touch-none outline-none ${className}`}
    >
      {/* Thin rounded track (4px) */}
      <div className="relative w-full h-[4px] rounded-full bg-white/20 overflow-hidden pointer-events-none">
        <div
          className={`h-full rounded-full transition-colors duration-150 ${
            dragging ? 'bg-[#1ed760]' : 'bg-[#1db954]'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Crisp white Spotify-style thumb: appears on hover/drag, slightly scales up on press */}
      <span
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-150 ${
          dragging
            ? 'opacity-100 scale-[1.18]'
            : 'opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100'
        }`}
        style={{ left: `${pct}%` }}
      />
    </div>
  )
}

function SupportModal({ onClose }: { onClose: () => void }) {
  const notify = useStore((s) => s.notify)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(copyTimerRef.current)
    }
  }, [onClose])

  const copyWallet = async (id: string, address: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address)
      setCopiedId(id)
      notify('Скопировано')
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000)
    } catch {
      notify('Не удалось скопировать адрес')
    }
  }

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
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
    </div>,
    document.body
  )
}

function CreatePlaylistModal({ onClose }: { onClose: () => void }) {
  const { current, liked, localPlaylists, createLocalPlaylist, setView } = useStore(
    useShallow((s) => ({
      current: s.current,
      liked: s.liked,
      localPlaylists: s.localPlaylists,
      createLocalPlaylist: s.createLocalPlaylist,
      setView: s.setView
    }))
  )
  const [title, setTitle] = useState(() => `Мой плейлист #${localPlaylists.length + 1}`)
  const [allLibraryTracks, setAllLibraryTracks] = useState<Track[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [remoteResults, setRemoteResults] = useState<Track[]>([])
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState(false)
  const [selectedTracks, setSelectedTracks] = useState<Track[]>(() => (current ? [current] : []))
  const [saving, setSaving] = useState(false)
  const searchAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let alive = true
    void window.api
      .library()
      .then((all) => {
        if (!alive) return
        if (current && !all.some((t) => t.id === current.id)) {
          setAllLibraryTracks([current, ...all])
        } else {
          setAllLibraryTracks(all)
        }
      })
      .catch(() => {
        if (alive && current) setAllLibraryTracks([current])
      })
    return () => {
      alive = false
    }
  }, [current])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Debounced external catalog search with AbortController cancellation
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (searchAbortRef.current) {
      searchAbortRef.current.abort()
      searchAbortRef.current = null
    }
    if (!trimmed) {
      setRemoteResults([])
      setRemoteLoading(false)
      setRemoteError(false)
      return
    }

    const controller = new AbortController()
    searchAbortRef.current = controller
    setRemoteLoading(true)
    setRemoteError(false)

    const timer = setTimeout(() => {
      if (controller.signal.aborted) return
      void window.api
        .search(trimmed, { limit: 25 })
        .then((res) => {
          if (controller.signal.aborted) return
          setRemoteResults([...(res.deezer ?? []), ...(res.youtube ?? [])])
          setRemoteLoading(false)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setRemoteResults([])
          setRemoteError(true)
          setRemoteLoading(false)
        })
    }, 350)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [searchQuery])

  const selectedIdSet = useMemo(() => new Set(selectedTracks.map((t) => t.id)), [selectedTracks])
  const selectedKeySet = useMemo(() => new Set(selectedTracks.map((t) => getTrackDedupeKey(t))), [selectedTracks])
  const libraryIdSet = useMemo(() => new Set(allLibraryTracks.map((t) => t.id)), [allLibraryTracks])

  const isSelected = (tr: Track): boolean =>
    selectedIdSet.has(tr.id) || selectedKeySet.has(getTrackDedupeKey(tr))

  const quickSuggestions = useMemo(() => {
    const favs = allLibraryTracks.filter((t) => liked.has(t.id))
    const base = favs.length ? favs : allLibraryTracks.slice(0, 40)
    const pool = current && !base.some((t) => t.id === current.id) ? [current, ...base] : base
    return dedupeTrackResults(pool).slice(0, 60)
  }, [allLibraryTracks, liked, current])

  const localMatches = useMemo(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) return []
    return allLibraryTracks
      .filter((t) => matchesTrackSearchQuery(t, trimmed))
      .sort(
        (a, b) =>
          scoreLocalTrackMatch({ ...b, liked: liked.has(b.id) }, trimmed) -
          scoreLocalTrackMatch({ ...a, liked: liked.has(a.id) }, trimmed)
      )
  }, [allLibraryTracks, searchQuery, liked])

  const displayTracks = useMemo(() => {
    if (!searchQuery.trim()) return quickSuggestions
    return dedupeTrackResults([...localMatches, ...remoteResults]).slice(0, 80)
  }, [searchQuery, quickSuggestions, localMatches, remoteResults])

  const toggleTrack = (track: Track): void => {
    const trackKey = getTrackDedupeKey(track)
    setSelectedTracks((prev) => {
      const exists = prev.some((t) => t.id === track.id || getTrackDedupeKey(t) === trackKey)
      if (exists) {
        return prev.filter((t) => t.id !== track.id && getTrackDedupeKey(t) !== trackKey)
      }
      return [...prev, track]
    })
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!title.trim() || saving) return
    setSaving(true)
    try {
      const created = await createLocalPlaylist(title.trim(), selectedTracks)
      if (created) {
        setView('library')
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  const hasQuery = Boolean(searchQuery.trim())

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-lg bg-zinc-900/92 backdrop-blur-2xl border border-white/15 rounded-2xl p-5 shadow-2xl flex flex-col gap-3.5 max-h-[88vh]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-full bg-white/10 border border-white/10 text-[#00F5D4] flex items-center justify-center shrink-0">
              <ListPlus size={19} />
            </span>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Новый плейлист</h2>
              <div className="text-[11px] text-zinc-400">Сохранится в «Мою медиатеку»</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white active:scale-95 transition-all"
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-zinc-400 mb-1.5">Название плейлиста</label>
          <input
            autoFocus
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например: Ночная поездка"
            maxLength={100}
            className="w-full bg-black/45 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none"
          />
        </div>

        <div className="flex flex-col gap-2 min-h-0 flex-1">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск треков по автору или названию (библиотека + каталог)..."
              aria-label="Поиск треков по автору и названию"
              className="w-full bg-black/45 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder:text-zinc-500 outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
                title="Очистить поиск"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1.5">
              <span>
                {hasQuery ? 'Результаты поиска' : 'Быстрый выбор (избранное)'} ·{' '}
                <b className="text-white">{selectedTracks.length}</b> выбрано
              </span>
              {remoteLoading && (
                <span className="inline-flex items-center gap-1 text-[#00F5D4]">
                  <Loader2 size={11} className="animate-spin" /> каталог…
                </span>
              )}
            </span>
            <div className="flex items-center gap-2.5">
              {selectedTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTracks([])}
                  className="text-[11px] font-semibold text-zinc-400 hover:text-rose-300 transition-colors"
                >
                  Снять выбор
                </button>
              )}
              {!hasQuery && quickSuggestions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTracks((prev) =>
                      prev.length >= quickSuggestions.length ? [] : dedupeTrackResults(quickSuggestions)
                    )
                  }
                  className="text-[11px] font-semibold text-[#00F5D4] hover:underline"
                >
                  {selectedTracks.length >= quickSuggestions.length
                    ? 'Снять всё'
                    : `Выбрать все (${quickSuggestions.length})`}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1 overflow-y-auto max-h-64 pr-1">
            {displayTracks.length === 0 ? (
              <div className="rounded-xl bg-black/30 border border-white/5 px-3 py-5 text-center text-xs text-zinc-400">
                {remoteLoading
                  ? 'Ищем треки в каталоге…'
                  : hasQuery
                    ? remoteError
                      ? 'Не удалось получить результаты из каталога. Попробуйте другой запрос.'
                      : `По запросу «${searchQuery.trim()}» ничего не найдено.`
                    : 'Пока нет сохранённых треков — введите автора или название выше, либо создайте пустой плейлист.'}
              </div>
            ) : (
              displayTracks.map((tr) => {
                const checked = isSelected(tr)
                const isInLib = libraryIdSet.has(tr.id)
                const isFav = liked.has(tr.id)
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => toggleTrack(tr)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl border flex items-center gap-2.5 transition-all ${
                      checked
                        ? 'bg-accent/15 border-accent/35 text-white'
                        : 'bg-white/[0.03] hover:bg-white/[0.08] border-transparent text-zinc-200'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        checked ? 'bg-accent border-accent text-black' : 'border-white/25 bg-black/40'
                      }`}
                    >
                      {checked && <Check size={11} strokeWidth={3} />}
                    </span>
                    <Cover src={tr.cover} className="w-8 h-8 rounded-lg shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{tr.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{tr.artist}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isFav && <Heart size={11} className="fill-accent text-accent" />}
                      {isInLib && !isFav && (
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9.5px] font-semibold text-zinc-300">
                          Медиатека
                        </span>
                      )}
                      <SourceBadge source={tr.source} compact />
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 active:scale-95 transition-all"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className="px-5 py-2 rounded-full bg-accent hover:bg-[#1ed760] disabled:opacity-45 text-black text-xs font-extrabold active:scale-95 transition-all shadow-[0_6px_20px_rgba(30,215,96,0.35)] flex items-center gap-1.5"
          >
            {saving && <Loader2 size={13} className="animate-spin" />}
            Создать плейлист{selectedTracks.length > 0 ? ` (${selectedTracks.length})` : ''}
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}

function CreateMenuPopover({
  triggerRef,
  onClose,
  onOpenPlaylistModal
}: {
  triggerRef: React.RefObject<HTMLButtonElement>
  onClose: () => void
  onOpenPlaylistModal: () => void
}) {
  const { current, recentRadios, setView, setDjAlbumModalOpen, openTrackRadio, openRecentRadio, notify } = useStore(
    useShallow((s) => ({
      current: s.current,
      recentRadios: s.recentRadios,
      setView: s.setView,
      setDjAlbumModalOpen: s.setDjAlbumModalOpen,
      openTrackRadio: s.openTrackRadio,
      openRecentRadio: s.openRecentRadio,
      notify: s.notify
    }))
  )
  const popoverRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({ left: 276, top: 88, ready: false })

  useLayoutEffect(() => {
    const updatePos = (): void => {
      const btn = triggerRef.current
      const pop = popoverRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const popH = pop?.getBoundingClientRect().height || 310
      const popW = pop?.getBoundingClientRect().width || 336
      const sidebarEl = btn.closest('aside')
      const sidebarRight = sidebarEl ? sidebarEl.getBoundingClientRect().right : rect.right
      const left = Math.min(window.innerWidth - popW - 12, sidebarRight + 12)
      const maxTop = Math.max(48, window.innerHeight - popH - 104)
      const top = Math.max(48, Math.min(rect.top - 10, maxTop))
      setPos({ left, top, ready: true })
    }
    updatePos()
    window.addEventListener('resize', updatePos)
    return () => window.removeEventListener('resize', updatePos)
  }, [triggerRef])

  useEffect(() => {
    const onMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (popoverRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, triggerRef])

  const handleTrackRadio = (): void => {
    onClose()
    if (current) {
      void openTrackRadio(current)
    } else if (recentRadios.length > 0) {
      openRecentRadio(recentRadios[0])
    } else {
      setView('radio')
      notify('Включите любой трек, чтобы запустить радио по нему')
    }
  }

  return createPortal(
    <div
      ref={popoverRef}
      style={{
        left: pos.left,
        top: pos.top,
        visibility: pos.ready ? 'visible' : 'hidden'
      }}
      className="wave-glass-modal fixed z-50 w-[336px] max-w-[calc(100vw-24px)] rounded-2xl bg-zinc-900/92 backdrop-blur-xl border border-white/10 p-2 shadow-[0_24px_64px_rgba(0,0,0,0.78)] flex flex-col gap-0.5"
    >
      <button
        type="button"
        onClick={() => {
          onClose()
          onOpenPlaylistModal()
        }}
        className="group w-full text-left p-2.5 rounded-xl hover:bg-white/10 active:scale-[0.99] transition-all flex items-center gap-3.5"
      >
        <span className="w-11 h-11 rounded-full bg-white/10 group-hover:bg-white/15 text-white flex items-center justify-center shrink-0 transition-colors">
          <ListPlus size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white leading-snug">Плейлист</div>
          <div className="text-xs text-zinc-400 leading-snug line-clamp-2 mt-0.5">
            Соберите свой плейлист из любимых треков
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose()
          setDjAlbumModalOpen(true)
        }}
        className="group w-full text-left p-2.5 rounded-xl hover:bg-white/10 active:scale-[0.99] transition-all flex items-center gap-3.5"
      >
        <span className="w-11 h-11 rounded-full bg-white/10 group-hover:bg-[#00F5D4]/20 text-[#00F5D4] flex items-center justify-center shrink-0 transition-colors">
          <Sparkles size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white leading-snug">AI-альбом / плейлист</div>
          <div className="text-xs text-zinc-400 leading-snug line-clamp-2 mt-0.5">
            Агент Волна соберёт готовый альбом из 12–20 треков
          </div>
        </div>
      </button>

      <div className="my-1.5 mx-2 border-t border-white/10" />

      <button
        type="button"
        onClick={() => {
          onClose()
          setView('import')
        }}
        className="group w-full text-left p-2.5 rounded-xl hover:bg-white/10 active:scale-[0.99] transition-all flex items-center gap-3.5"
      >
        <span className="w-11 h-11 rounded-full bg-white/10 group-hover:bg-white/15 text-zinc-100 flex items-center justify-center shrink-0 transition-colors">
          <CloudDownload size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white leading-snug">Импорт плейлиста</div>
          <div className="text-xs text-zinc-400 leading-snug line-clamp-2 mt-0.5">
            Перенесите треки из Spotify или Яндекса
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={handleTrackRadio}
        className="group w-full text-left p-2.5 rounded-xl hover:bg-white/10 active:scale-[0.99] transition-all flex items-center gap-3.5"
      >
        <span className="w-11 h-11 rounded-full bg-white/10 group-hover:bg-accent/20 text-accent flex items-center justify-center shrink-0 transition-colors">
          <Radio size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white leading-snug">Радио по треку</div>
          <div className="text-xs text-zinc-400 leading-snug line-clamp-2 mt-0.5">
            {current ? `Бесконечный поток похожей музыки · ${current.title}` : 'Бесконечный поток похожей музыки'}
          </div>
        </div>
      </button>
    </div>,
    document.body
  )
}

function ArtistSidebarContextMenu({
  artist,
  anchor,
  onClose
}: {
  artist: FollowedArtist
  anchor: { x: number; y: number }
  onClose: () => void
}) {
  const { playFollowedArtist, unfollowArtistById, openArtistRadio } = useStore(
    useShallow((s) => ({
      playFollowedArtist: s.playFollowedArtist,
      unfollowArtistById: s.unfollowArtistById,
      openArtistRadio: s.openArtistRadio
    }))
  )
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchor.x,
    top: anchor.y,
    ready: false
  })

  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    const w = rect?.width || 224
    const h = rect?.height || 136
    const left = Math.max(12, Math.min(anchor.x, window.innerWidth - w - 12))
    const top = Math.max(44, Math.min(anchor.y, window.innerHeight - h - 96))
    setPos({ left, top, ready: true })
  }, [anchor])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('contextmenu', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('contextmenu', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden', zIndex: 9999 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className="wave-glass-modal fixed w-56 rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.78)] flex flex-col gap-0.5"
    >
      <button
        type="button"
        onClick={() => {
          onClose()
          void playFollowedArtist(artist)
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Play size={14} className="text-accent fill-accent shrink-0" />
        <span>Включить треки</span>
      </button>
      <button
        type="button"
        onClick={() => {
          onClose()
          void openArtistRadio({
            id: artist.deezerId,
            name: artist.name,
            picture: artist.pictureUrl,
            fans: artist.fans
          })
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#00F5D4]/15 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Radio size={14} className="text-[#00F5D4] shrink-0" />
        <span>Радио по исполнителю</span>
      </button>
      <div className="my-1 border-t border-white/10" />
      <button
        type="button"
        onClick={() => {
          onClose()
          void unfollowArtistById(artist.id || artist.deezerId, artist.name)
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/15 text-xs font-semibold text-rose-300 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <UserMinus size={14} className="text-rose-400 shrink-0" />
        <span>Отписаться</span>
      </button>
    </div>,
    document.body
  )
}

function pluralTracksRu(n: number): string {
  const mod100 = n % 100
  const mod10 = n % 10
  if (mod100 >= 11 && mod100 <= 14) return 'треков'
  if (mod10 === 1) return 'трек'
  if (mod10 >= 2 && mod10 <= 4) return 'трека'
  return 'треков'
}

function offlineItemToTrack(item: OfflineTrackItem): Track {
  return {
    id: item.trackId,
    title: item.title,
    artist: item.artist,
    album: item.album,
    duration: item.duration,
    cover: item.cover,
    genre: '',
    source: item.source,
    ref: item.ref,
    cached: true
  }
}

type SidebarLibFilter = 'all' | 'playlists' | 'artists' | 'downloads'
type SidebarSortMode = 'recent' | 'alpha'

type SidebarLibraryEntry =
  | { kind: 'playlist'; id: string; sortName: string; sortTime: number; playlist: LocalPlaylist }
  | { kind: 'artist'; id: string; sortName: string; sortTime: number; artist: FollowedArtist }

export function Sidebar() {
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false)
  const [libFilter, setLibFilter] = useState<SidebarLibFilter>('all')
  const [sortMode, setSortMode] = useState<SidebarSortMode>('recent')
  const [searchOpen, setSearchOpen] = useState(false)
  const [miniQuery, setMiniQuery] = useState('')
  const [artistMenu, setArtistMenu] = useState<{ artist: FollowedArtist; x: number; y: number } | null>(null)
  const [playlistMenu, setPlaylistMenu] = useState<{ playlist: LocalPlaylist; x: number; y: number } | null>(null)
  const createBtnRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const {
    view,
    setView,
    libraryTab,
    openLibraryTab,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    liked,
    followedArtists,
    localPlaylists,
    openedLocalPlaylistId,
    openLocalPlaylist,
    activeArtist,
    activeArtistHint,
    openArtistPage,
    offlineTracks,
    offlineCount,
    historyCount,
    playList
  } = useStore(
    useShallow((s) => ({
      view: s.view,
      setView: s.setView,
      libraryTab: s.libraryTab,
      openLibraryTab: s.openLibraryTab,
      sidebarCollapsed: s.sidebarCollapsed,
      toggleSidebarCollapsed: s.toggleSidebarCollapsed,
      liked: s.liked,
      followedArtists: s.followedArtists,
      localPlaylists: s.localPlaylists,
      openedLocalPlaylistId: s.openedLocalPlaylistId,
      openLocalPlaylist: s.openLocalPlaylist,
      activeArtist: s.activeArtist,
      activeArtistHint: s.activeArtistHint,
      openArtistPage: s.openArtistPage,
      offlineTracks: s.offlineTracks,
      offlineCount: s.offlineCacheStats.trackCount,
      historyCount: s.listeningStats?.totalPlays ?? s.listeningHistory.length,
      playList: s.playList
    }))
  )

  useEffect(() => {
    if (searchOpen && !sidebarCollapsed) {
      searchInputRef.current?.focus()
    }
  }, [searchOpen, sidebarCollapsed])

  const normalizedQuery = miniQuery.trim().toLowerCase()

  const toggleFilter = (next: Exclude<SidebarLibFilter, 'all'>): void => {
    setLibFilter((cur) => (cur === next ? 'all' : next))
  }

  const showLikedPinned = useMemo(() => {
    if (libFilter !== 'all' && libFilter !== 'playlists') return false
    if (!normalizedQuery) return true
    return 'любимые треки избранное плейлист'.includes(normalizedQuery)
  }, [libFilter, normalizedQuery])

  const unifiedEntries = useMemo<SidebarLibraryEntry[]>(() => {
    if (libFilter === 'downloads') return []
    const list: SidebarLibraryEntry[] = []

    if (libFilter === 'all' || libFilter === 'playlists') {
      for (const pl of localPlaylists) {
        if (
          normalizedQuery &&
          !pl.title.toLowerCase().includes(normalizedQuery) &&
          !(pl.description || '').toLowerCase().includes(normalizedQuery)
        ) {
          continue
        }
        list.push({
          kind: 'playlist',
          id: `pl-${pl.id}`,
          sortName: pl.title,
          sortTime: pl.createdAt || 0,
          playlist: pl
        })
      }
    }

    if (libFilter === 'all' || libFilter === 'artists') {
      for (const artist of followedArtists) {
        if (normalizedQuery && !artist.name.toLowerCase().includes(normalizedQuery)) {
          continue
        }
        list.push({
          kind: 'artist',
          id: `fa-${artist.id}`,
          sortName: artist.name,
          sortTime: artist.addedAt || artist.createdAt || 0,
          artist
        })
      }
    }

    list.sort((a, b) => {
      if (sortMode === 'alpha') {
        return a.sortName.localeCompare(b.sortName, 'ru', { sensitivity: 'base' })
      }
      if (b.sortTime !== a.sortTime) return b.sortTime - a.sortTime
      return a.sortName.localeCompare(b.sortName, 'ru', { sensitivity: 'base' })
    })

    return list
  }, [libFilter, localPlaylists, followedArtists, normalizedQuery, sortMode])

  const filteredDownloads = useMemo(() => {
    if (libFilter !== 'downloads') return []
    const matched = normalizedQuery
      ? offlineTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(normalizedQuery) ||
            t.artist.toLowerCase().includes(normalizedQuery) ||
            (t.album || '').toLowerCase().includes(normalizedQuery)
        )
      : [...offlineTracks]
    matched.sort((a, b) => {
      if (sortMode === 'alpha') {
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' })
      }
      return (b.downloadedAt || 0) - (a.downloadedAt || 0)
    })
    return matched
  }, [libFilter, offlineTracks, normalizedQuery, sortMode])

  const isLikedActive = view === 'liked' && openedLocalPlaylistId == null
  const isDownloadsActive = view === 'downloads'
  const filterPills: { id: Exclude<SidebarLibFilter, 'all'>; label: string }[] = [
    { id: 'playlists', label: 'Плейлисты' },
    { id: 'artists', label: 'Исполнители' },
    { id: 'downloads', label: 'Скачанное' }
  ]

  return (
    <aside
      className={`${
        sidebarCollapsed ? 'w-[76px]' : 'w-72'
      } shrink-0 flex flex-col gap-2.5 transition-[width] duration-200`}
    >
      <div className="wave-glass-panel rounded-2xl bg-zinc-900/55 backdrop-blur-xl border border-white/10 flex-1 min-h-0 flex flex-col shadow-xl overflow-hidden">
        {/* Header: Моя медиатека + '+' + Collapse/Expand */}
        {sidebarCollapsed ? (
          <div className="p-2.5 pb-2 flex flex-col items-center gap-2 border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              className="w-10 h-10 rounded-xl bg-white/6 hover:bg-white/14 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center active:scale-95 transition-all"
              title="Развернуть «Мою медиатеку»"
              aria-label="Развернуть медиатеку"
            >
              <PanelLeftOpen size={18} />
            </button>
            <button
              type="button"
              onClick={() => openLibraryTab('all')}
              className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white flex items-center justify-center active:scale-95 transition-all shadow-md hover:scale-105"
              title="Открыть Мою медиатеку"
              aria-label="Медиатека"
            >
              <Library size={18} />
            </button>
            <button
              ref={createBtnRef}
              type="button"
              onClick={() => setCreateMenuOpen((v) => !v)}
              aria-expanded={createMenuOpen}
              aria-label={createMenuOpen ? 'Закрыть меню создания' : 'Создать плейлист, AI-подборку или радио'}
              title={createMenuOpen ? 'Закрыть' : 'Создать'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all duration-200 active:scale-95 ${
                createMenuOpen
                  ? 'bg-zinc-800/95 border-white/25 text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
                  : 'bg-white/10 hover:bg-white/16 border-white/10 text-zinc-200 hover:text-white'
              }`}
            >
              <Plus
                size={17}
                strokeWidth={2.5}
                className={`transition-transform duration-200 ${createMenuOpen ? 'rotate-45' : 'rotate-0'}`}
              />
            </button>
          </div>
        ) : (
          <div className="px-3 pt-3 pb-2 flex flex-col gap-2.5 shrink-0 border-b border-white/8">
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => openLibraryTab('all')}
                className="flex items-center gap-2 min-w-0 text-left text-zinc-200 hover:text-white transition-colors group"
                title="Открыть всю медиатеку"
              >
                <Library size={18} className="text-[#1ED760] shrink-0 group-hover:scale-105 transition-transform" />
                <span className="font-bold text-sm tracking-tight truncate">Моя медиатека</span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  ref={createBtnRef}
                  type="button"
                  onClick={() => setCreateMenuOpen((v) => !v)}
                  aria-expanded={createMenuOpen}
                  aria-label={createMenuOpen ? 'Закрыть меню создания' : 'Создать плейлист, AI-подборку или радио'}
                  title={createMenuOpen ? 'Закрыть' : 'Создать'}
                  className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all duration-200 active:scale-95 ${
                    createMenuOpen
                      ? 'bg-zinc-800/95 border-white/25 text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
                      : 'bg-white/8 hover:bg-white/15 border-white/10 text-zinc-200 hover:text-white'
                  }`}
                >
                  <Plus
                    size={16}
                    strokeWidth={2.5}
                    className={`transition-transform duration-200 ${createMenuOpen ? 'rotate-45' : 'rotate-0'}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  className="w-8 h-8 rounded-full bg-white/6 hover:bg-white/14 border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center active:scale-95 transition-all"
                  title="Свернуть медиатеку"
                  aria-label="Свернуть медиатеку"
                >
                  <PanelLeftClose size={15} />
                </button>
              </div>
            </div>

            {/* Filter pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {libFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setLibFilter('all')}
                  className="w-6 h-6 rounded-full bg-white/12 hover:bg-white/20 text-zinc-200 hover:text-white flex items-center justify-center active:scale-90 transition-all shrink-0"
                  title="Сбросить фильтр"
                  aria-label="Сбросить фильтр"
                >
                  <X size={12} />
                </button>
              )}
              {filterPills.map((pill) => {
                const active = libFilter === pill.id
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => toggleFilter(pill.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold active:scale-95 transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white text-black font-bold shadow-[0_4px_14px_rgba(255,255,255,0.2)]'
                        : 'bg-white/8 hover:bg-white/14 text-zinc-300 hover:text-white border border-white/8'
                    }`}
                  >
                    {pill.label}
                  </button>
                )
              })}
            </div>

            {/* Mini-search & Sort row */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              {searchOpen ? (
                <div className="flex-1 min-w-0 h-7 rounded-full bg-black/40 border border-white/15 focus-within:border-[#00F5D4]/55 flex items-center pl-2.5 pr-1.5 gap-1.5">
                  <Search size={12} className="text-zinc-400 shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={miniQuery}
                    onChange={(e) => setMiniQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setMiniQuery('')
                        setSearchOpen(false)
                      }
                    }}
                    onBlur={() => {
                      if (!miniQuery.trim()) setSearchOpen(false)
                    }}
                    placeholder="Фильтр…"
                    className="flex-1 min-w-0 bg-transparent text-[11.5px] text-white placeholder:text-zinc-500 outline-none"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setMiniQuery('')
                      setSearchOpen(false)
                    }}
                    className="text-zinc-400 hover:text-white p-0.5 rounded-full hover:bg-white/10 shrink-0"
                    title="Закрыть поиск"
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="w-7 h-7 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center active:scale-95 transition-all shrink-0"
                  title="Поиск в медиатеке"
                  aria-label="Поиск в медиатеке"
                >
                  <Search size={14} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setSortMode((m) => (m === 'recent' ? 'alpha' : 'recent'))}
                className="h-7 px-2 rounded-lg hover:bg-white/10 text-[11px] font-semibold text-zinc-400 hover:text-white flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap shrink-0"
                title="Переключить сортировку"
              >
                <span>{sortMode === 'recent' ? 'Недавние' : 'По алфавиту'}</span>
                <ArrowUpDown size={12} className="shrink-0" />
              </button>
            </div>
          </div>
        )}

        {/* Unified Scrollable Library List */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto ${
            sidebarCollapsed ? 'px-2 py-2.5 flex flex-col items-center gap-2' : 'p-2 flex flex-col gap-1'
          }`}
        >
          {/* Pinned: Моя медиатека (clickable pinned header above Liked) */}
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => openLibraryTab('all')}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left border border-transparent hover:bg-white/6 transition-all active:scale-[0.98] group mb-1"
              title="Открыть всю медиатеку — Плейлисты & Исполнители"
            >
              <span className="w-11 h-11 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-md group-hover:scale-105 transition-transform">
                <Library size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate text-white">Моя медиатека</div>
                <div className="text-[11px] text-zinc-400 truncate mt-0.5">Плейлисты &amp; Исполнители</div>
              </div>
            </button>
          )}

          {/* Pinned: Любимые треки */}
          {showLikedPinned && (
            <button
              type="button"
              onClick={() => setView('liked')}
              title={`Любимые треки · ${liked.size} ${pluralTracksRu(liked.size)}`}
              className={`group flex items-center transition-all active:scale-[0.98] border ${
                sidebarCollapsed
                  ? `w-12 h-12 rounded-xl justify-center p-0 ${
                      isLikedActive
                        ? 'ring-2 ring-[#00F5D4] border-transparent shadow-[0_0_16px_rgba(0,245,212,0.35)]'
                        : 'border-transparent hover:scale-105'
                    }`
                  : `w-full gap-2.5 px-2 py-1.5 rounded-xl text-left ${
                      isLikedActive
                        ? 'bg-white/12 border-[#00F5D4]/45 text-white shadow-[0_0_16px_rgba(0,245,212,0.14)]'
                        : 'border-transparent hover:bg-white/6 text-zinc-200 hover:text-white'
                    }`
              }`}
            >
              <span
                className={`${
                  sidebarCollapsed ? 'w-12 h-12 rounded-xl' : 'w-11 h-11 rounded-lg'
                } bg-gradient-to-br from-indigo-500 via-[#1DB954] to-[#00F5D4] text-white flex items-center justify-center shrink-0 shadow-md`}
              >
                <Heart size={sidebarCollapsed ? 20 : 18} className="fill-white" />
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className={`text-[13px] font-semibold truncate ${isLikedActive ? 'text-[#00F5D4]' : 'text-white'}`}>
                    Любимые треки
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1 mt-0.5">
                    <Pin size={10} className="text-[#1ED760] shrink-0 fill-[#1ED760]" />
                    <span className="truncate">
                      Плейлист • {liked.size} {pluralTracksRu(liked.size)}
                    </span>
                  </div>
                </div>
              )}
            </button>
          )}

          {/* Pinned: История и статистика */}
          {showLikedPinned && (
            <button
              type="button"
              onClick={() => setView('history')}
              title={`История и статистика · ${historyCount}`}
              className={`group flex items-center transition-all active:scale-[0.98] border ${
                sidebarCollapsed
                  ? `w-12 h-12 rounded-xl justify-center p-0 ${
                      view === 'history'
                        ? 'ring-2 ring-[#00F5D4] border-transparent shadow-[0_0_16px_rgba(0,245,212,0.35)]'
                        : 'border-transparent hover:scale-105'
                    }`
                  : `w-full gap-2.5 px-2 py-1.5 rounded-xl text-left ${
                      view === 'history'
                        ? 'bg-white/12 border-[#00F5D4]/45 text-white shadow-[0_0_16px_rgba(0,245,212,0.14)]'
                        : 'border-transparent hover:bg-white/6 text-zinc-200 hover:text-white'
                    }`
              }`}
            >
              <span
                className={`${
                  sidebarCollapsed ? 'w-12 h-12 rounded-xl' : 'w-11 h-11 rounded-lg'
                } bg-gradient-to-br from-cyan-500 via-teal-500 to-emerald-500 text-black flex items-center justify-center shrink-0 shadow-md`}
              >
                <History size={sidebarCollapsed ? 20 : 18} strokeWidth={2.3} />
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className={`text-[13px] font-semibold truncate ${view === 'history' ? 'text-[#00F5D4]' : 'text-white'}`}>
                    История и статистика
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {historyCount > 0 ? `Прослушиваний • ${historyCount}` : 'Хронология и топы'}
                  </div>
                </div>
              )}
            </button>
          )}

          {/* Downloads filter view */}
          {libFilter === 'downloads' && (
            <>
              <button
                type="button"
                onClick={() => setView('downloads')}
                title={`Скачанные треки · ${offlineCount} ${pluralTracksRu(offlineCount)}`}
                className={`group flex items-center transition-all active:scale-[0.98] border ${
                  sidebarCollapsed
                    ? `w-12 h-12 rounded-xl justify-center p-0 ${
                        isDownloadsActive ? 'ring-2 ring-[#00F5D4] border-transparent' : 'border-transparent hover:scale-105'
                      }`
                    : `w-full gap-2.5 px-2 py-1.5 rounded-xl text-left ${
                        isDownloadsActive
                          ? 'bg-white/12 border-[#00F5D4]/45 text-white'
                          : 'border-transparent hover:bg-white/6 text-zinc-200 hover:text-white'
                      }`
                }`}
              >
                <span
                  className={`${
                    sidebarCollapsed ? 'w-12 h-12 rounded-xl' : 'w-11 h-11 rounded-lg'
                  } bg-gradient-to-br from-emerald-500 to-cyan-500 text-black flex items-center justify-center shrink-0 shadow-md`}
                >
                  <Download size={sidebarCollapsed ? 20 : 18} strokeWidth={2.4} />
                </span>
                {!sidebarCollapsed && (
                  <div className="min-w-0 flex-1">
                    <div className={`text-[13px] font-semibold truncate ${isDownloadsActive ? 'text-[#00F5D4]' : 'text-white'}`}>
                      Скачанное
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                      Офлайн • {offlineCount} {pluralTracksRu(offlineCount)}
                    </div>
                  </div>
                )}
              </button>

              {!sidebarCollapsed && filteredDownloads.length > 0 && (
                <div className="mt-1 pt-1.5 border-t border-white/8 flex flex-col gap-0.5">
                  {filteredDownloads.slice(0, 60).map((item, idx) => (
                    <button
                      key={`sb-dl-${item.trackKey}`}
                      type="button"
                      onClick={() => playList(filteredDownloads.map(offlineItemToTrack), idx)}
                      title={`${item.artist} — ${item.title}`}
                      className="group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left hover:bg-white/6 active:scale-[0.98] transition-all"
                    >
                      <Cover src={item.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-zinc-200 group-hover:text-white truncate">
                          {item.title}
                        </div>
                        <div className="text-[10.5px] text-zinc-400 truncate">{item.artist}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {!sidebarCollapsed && filteredDownloads.length === 0 && (
                <div className="px-3 py-6 text-center text-xs text-zinc-400">
                  {normalizedQuery ? 'Ничего не найдено в скачанном' : 'Пока нет скачанных треков'}
                </div>
              )}
            </>
          )}

          {/* Playlists & Followed Artists unified list */}
          {libFilter !== 'downloads' &&
            unifiedEntries.map((entry) => {
              if (entry.kind === 'playlist') {
                const pl = entry.playlist
                const isPlActive = view === 'library' && openedLocalPlaylistId === pl.id
                return (
                  <button
                    key={entry.id}
                    type="button"
                    title={pl.description ? `${pl.title} — ${pl.description}` : `${pl.title} · Плейлист`}
                    onClick={() => void openLocalPlaylist(pl)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setArtistMenu(null)
                      setPlaylistMenu({ playlist: pl, x: e.clientX, y: e.clientY })
                    }}
                    className={`group flex items-center transition-all active:scale-[0.98] border ${
                      sidebarCollapsed
                        ? `w-12 h-12 rounded-xl justify-center p-0 ${
                            isPlActive
                              ? 'ring-2 ring-[#00F5D4] border-transparent shadow-[0_0_14px_rgba(0,245,212,0.3)]'
                              : 'border-transparent hover:scale-105'
                          }`
                        : `w-full gap-2.5 px-2 py-1.5 rounded-xl text-left ${
                            isPlActive
                              ? 'bg-white/12 border-[#00F5D4]/45 text-white shadow-[0_0_16px_rgba(0,245,212,0.14)]'
                              : 'border-transparent hover:bg-white/6 text-zinc-300 hover:text-white'
                          }`
                    }`}
                  >
                    <Cover
                      src={pl.cover}
                      className={`${sidebarCollapsed ? 'w-12 h-12 rounded-xl' : 'w-11 h-11 rounded-lg'} shrink-0 shadow`}
                    />
                    {!sidebarCollapsed && (
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[13px] font-semibold truncate ${
                            isPlActive ? 'text-[#00F5D4]' : 'text-zinc-100 group-hover:text-white'
                          }`}
                        >
                          {pl.title}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                          Плейлист • {pl.count} {pluralTracksRu(pl.count)}
                        </div>
                      </div>
                    )}
                  </button>
                )
              }

              const artist = entry.artist
              const currentArtistId = activeArtist?.artist.id ?? activeArtistHint?.artistId
              const currentArtistName = (activeArtist?.artist.name ?? activeArtistHint?.artistName ?? '').trim().toLowerCase()
              const isArtistActive =
                view === 'artist' &&
                ((artist.deezerId > 0 && currentArtistId === artist.deezerId) ||
                  (currentArtistName !== '' && currentArtistName === artist.name.trim().toLowerCase()))
              return (
                <button
                  key={entry.id}
                  type="button"
                  title={`${artist.name} · Исполнитель`}
                  onClick={() =>
                    void openArtistPage({
                      artistId: artist.deezerId > 0 ? artist.deezerId : undefined,
                      artistName: artist.name,
                      picture: artist.pictureUrl,
                      fans: artist.fans
                    })
                  }
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setPlaylistMenu(null)
                    setArtistMenu({ artist, x: e.clientX, y: e.clientY })
                  }}
                  className={`group flex items-center transition-all active:scale-[0.98] border ${
                    sidebarCollapsed
                      ? `w-12 h-12 rounded-full justify-center p-0 ${
                          isArtistActive
                            ? 'ring-2 ring-[#00F5D4] border-transparent shadow-[0_0_14px_rgba(0,245,212,0.35)]'
                            : 'border-transparent hover:scale-105'
                        }`
                      : `w-full gap-2.5 px-2 py-1.5 rounded-xl text-left ${
                          isArtistActive
                            ? 'bg-white/12 border-[#00F5D4]/45 text-white shadow-[0_0_16px_rgba(0,245,212,0.14)]'
                            : 'border-transparent hover:bg-white/6 text-zinc-300 hover:text-white'
                        }`
                  }`}
                >
                  {artist.pictureUrl ? (
                    <img
                      src={artist.pictureUrl}
                      alt={artist.name}
                      className={`${
                        sidebarCollapsed ? 'w-12 h-12' : 'w-11 h-11'
                      } rounded-full object-cover shrink-0 bg-zinc-800 transition-all ${
                        isArtistActive
                          ? 'ring-2 ring-[#00F5D4] shadow-[0_0_12px_rgba(0,245,212,0.45)]'
                          : 'ring-1 ring-white/15 group-hover:ring-white/30'
                      }`}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span
                      className={`${
                        sidebarCollapsed ? 'w-12 h-12 text-sm' : 'w-11 h-11 text-xs'
                      } rounded-full bg-gradient-to-br from-zinc-700 to-zinc-900 flex items-center justify-center font-black text-white shrink-0 ${
                        isArtistActive ? 'ring-2 ring-[#00F5D4]' : 'ring-1 ring-white/15'
                      }`}
                    >
                      {artist.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  {!sidebarCollapsed && (
                    <div className="min-w-0 flex-1">
                      <div className={`text-[13px] font-semibold truncate ${isArtistActive ? 'text-[#00F5D4]' : 'text-white'}`}>
                        {artist.name}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate mt-0.5">Исполнитель</div>
                    </div>
                  )}
                </button>
              )
            })}

          {!sidebarCollapsed && libFilter !== 'downloads' && !showLikedPinned && unifiedEntries.length === 0 && (
            <div className="px-3 py-8 text-center flex flex-col items-center gap-2">
              <div className="text-xs text-zinc-400">
                {normalizedQuery
                  ? `По запросу «${miniQuery.trim()}» ничего не найдено`
                  : libFilter === 'artists'
                    ? 'Вы ещё не подписаны ни на одного исполнителя'
                    : 'Плейлистов пока нет'}
              </div>
              {(normalizedQuery || libFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setMiniQuery('')
                    setSearchOpen(false)
                    setLibFilter('all')
                  }}
                  className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/16 text-[11px] font-semibold text-white transition-all active:scale-95"
                >
                  Показать всё
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <SidebarUpdatePill compact={sidebarCollapsed} />

      {createMenuOpen && (
        <CreateMenuPopover
          triggerRef={createBtnRef}
          onClose={() => setCreateMenuOpen(false)}
          onOpenPlaylistModal={() => setCreatePlaylistOpen(true)}
        />
      )}
      {artistMenu && (
        <ArtistSidebarContextMenu
          artist={artistMenu.artist}
          anchor={{ x: artistMenu.x, y: artistMenu.y }}
          onClose={() => setArtistMenu(null)}
        />
      )}
      {playlistMenu && (
        <PlaylistContextMenu
          playlist={playlistMenu.playlist}
          anchor={{ x: playlistMenu.x, y: playlistMenu.y }}
          onClose={() => setPlaylistMenu(null)}
        />
      )}
      {createPlaylistOpen && <CreatePlaylistModal onClose={() => setCreatePlaylistOpen(false)} />}
    </aside>
  )
}

export interface TrackMenuAnchor {
  x: number
  y: number
  triggerTop?: number
  triggerBottom?: number
  triggerLeft?: number
  triggerRight?: number
}

export function TrackContextMenu({
  track,
  anchor,
  onClose,
  onRemoveFromPlaylist
}: {
  track: Track
  anchor: TrackMenuAnchor
  onClose: () => void
  onRemoveFromPlaylist?: () => void
}) {
  const {
    liked,
    cached,
    offlineKeys,
    social,
    addToWaveFlow,
    tuneWaveByTrack,
    playOriginalUncensored,
    openTrackRadio,
    openArtistPage,
    toggleLike,
    dislikeTrack,
    addTrackToSharedPlaylist,
    suggestTrackToJamQueue,
    download,
    deleteOfflineTrack
  } = useStore(
    useShallow((s) => ({
      liked: s.liked,
      cached: s.cached,
      offlineKeys: s.offlineKeys,
      social: s.social,
      addToWaveFlow: s.addToWaveFlow,
      tuneWaveByTrack: s.tuneWaveByTrack,
      playOriginalUncensored: s.playOriginalUncensored,
      openTrackRadio: s.openTrackRadio,
      openArtistPage: s.openArtistPage,
      toggleLike: s.toggleLike,
      dislikeTrack: s.dislikeTrack,
      addTrackToSharedPlaylist: s.addTrackToSharedPlaylist,
      suggestTrackToJamQueue: s.suggestTrackToJamQueue,
      download: s.download,
      deleteOfflineTrack: s.deleteOfflineTrack
    }))
  )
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
      className="wave-glass-modal fixed bg-zinc-900/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] flex flex-col gap-0.5 overflow-y-auto"
    >
      <button
        onClick={() => {
          void openTrackRadio(track)
          onClose()
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#00F5D4]/15 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Radio size={15} className="text-[#00F5D4] shrink-0" />
        <span>Перейти к радио по треку</span>
      </button>
      {track.artist && (
        <button
          onClick={() => {
            void openArtistPage({
              artistId: track.source === 'deezer' ? track.artistId : undefined,
              artistName: track.artist.split(/,|&|\bfeat\.?|\bft\.?/i)[0].trim() || track.artist
            })
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Users size={15} className="text-zinc-300 shrink-0" />
          <span>Перейти к исполнителю</span>
        </button>
      )}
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
      {track.source !== 'local' && (
        <button
          onClick={() => {
            void playOriginalUncensored(track)
            onClose()
          }}
          className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#00F5D4]/15 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Sparkles size={15} className="text-[#00F5D4] shrink-0" />
          <span>Оригинал (без цензуры)</span>
        </button>
      )}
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
      {onRemoveFromPlaylist && (
        <>
          <div className="my-1 border-t border-white/10" />
          <button
            onClick={() => {
              onRemoveFromPlaylist()
              onClose()
            }}
            className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/15 text-xs font-semibold text-rose-300 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
          >
            <Trash2 size={15} className="text-rose-400 shrink-0" />
            <span>Удалить из этого плейлиста</span>
          </button>
        </>
      )}
    </div>,
    document.body
  )
}

export const TrackRow = memo(function TrackRow({
  t,
  i,
  list,
  wave = false,
  onRemoveFromPlaylist
}: {
  t: Track
  i: number
  list: Track[]
  wave?: boolean
  onRemoveFromPlaylist?: (track: Track) => void
}) {
  const offlineKey = getOfflineTrackKey(t)
  const active = useStore((s) => s.current?.id === t.id)
  const isPlayingActive = useStore((s) => s.current?.id === t.id && s.playing)
  const isLiked = useStore((s) => s.liked.has(t.id))
  const isCached = useStore(
    (s) => t.source === 'local' || s.cached.has(t.id) || s.offlineKeys.has(offlineKey)
  )
  const isDownloading = useStore(
    (s) =>
      s.downloading.has(t.id) ||
      Boolean(s.downloadProgress && !s.downloadProgress.finished && s.downloadProgress.currentTrackId === t.id)
  )
  const fb = useStore((s) => s.fallbacks[t.id])
  const playList = useStore((s) => s.playList)
  const toggle = useStore((s) => s.toggle)
  const toggleLike = useStore((s) => s.toggleLike)
  const download = useStore((s) => s.download)
  const [menuAnchor, setMenuAnchor] = useState<TrackMenuAnchor | null>(null)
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
        className={`track-row-opt group grid grid-cols-[2.25rem_1fr_auto_auto] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-colors ${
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
                <PlayingBars playing={isPlayingActive} />
              </span>
              <span className="hidden group-hover:inline-flex text-accent">
                {isPlayingActive ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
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
              {t.explicit && (
                <span
                  title="Explicit"
                  className="inline-flex items-center justify-center w-4 h-4 rounded bg-white/18 text-zinc-200 text-[9.5px] font-black leading-none shrink-0"
                >
                  E
                </span>
              )}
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
              <ArtistNameLinks artist={t.artist} artistId={t.source === 'deezer' ? t.artistId : undefined} />
              {t.bpm ? ` · ${t.bpm} BPM` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-zinc-400">
          <button onClick={() => void toggleLike(t)} title="Лайк" className="active:scale-95 transition-transform">
            <Heart
              size={17}
              className={isLiked ? 'fill-accent text-accent' : 'opacity-0 group-hover:opacity-100 hover:text-white'}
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
      {menuAnchor && (
        <TrackContextMenu
          track={t}
          anchor={menuAnchor}
          onClose={() => setMenuAnchor(null)}
          onRemoveFromPlaylist={onRemoveFromPlaylist ? () => onRemoveFromPlaylist(t) : undefined}
        />
      )}
    </>
  )
})

export const TrackList = memo(function TrackList({
  tracks,
  wave = false,
  onRemoveFromPlaylist
}: {
  tracks: Track[]
  wave?: boolean
  onRemoveFromPlaylist?: (track: Track) => void
}) {
  const seen = new Map<string, number>()
  return (
    <div className="flex flex-col gap-0.5">
      {tracks.map((t, i) => {
        const occ = seen.get(t.id) ?? 0
        seen.set(t.id, occ + 1)
        const stableKey = occ === 0 ? t.id : `${t.id}#${occ}`
        return (
          <TrackRow
            key={stableKey}
            t={t}
            i={i}
            list={tracks}
            wave={wave}
            onRemoveFromPlaylist={onRemoveFromPlaylist}
          />
        )
      })}
    </div>
  )
})

export function Visualizer() {
  const ref = useRef<HTMLCanvasElement>(null)
  const playing = useStore((s) => s.playing)
  const windowHidden = useStore((s) => s.windowHidden)
  const windowActive = useStore((s) => s.windowActive)
  const gameModeEnabled = useStore((s) => s.settings.gameModeEnabled)

  const active = playing && !windowHidden && windowActive && !gameModeEnabled

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const g = c.getContext('2d')
    if (!g) return
    const w = c.width
    const h = c.height
    const n = 34
    const bw = w / n
    const barW = Math.max(2, bw - 2)

    const drawIdle = (): void => {
      g.clearRect(0, 0, w, h)
      g.fillStyle = 'rgba(255,255,255,0.16)'
      for (let i = 0; i < n; i++) {
        g.fillRect(i * bw + 1, h - 3, barW, 3)
      }
    }

    if (!active) {
      drawIdle()
      return
    }

    const grad = g.createLinearGradient(0, h, 0, 0)
    grad.addColorStop(0, '#1DB954')
    grad.addColorStop(0.55, '#00F5D4')
    grad.addColorStop(1, '#E0FFFF')

    let raf = 0
    let lastDraw = 0
    let data: Uint8Array | null = null

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      if (now - lastDraw < 32) return
      lastDraw = now

      const a = getAnalyser()
      g.clearRect(0, 0, w, h)
      const binCount = a ? a.frequencyBinCount : n
      if (!data || data.length !== binCount) {
        data = new Uint8Array(binCount)
      }
      if (a) a.getByteFrequencyData(data)

      for (let i = 0; i < n; i++) {
        const v = (data[Math.floor((i / n) * data.length * 0.8)] ?? 0) / 255
        const bh = Math.max(3, v * (h - 2))
        const x = i * bw + 1
        const y = h - bh
        g.fillStyle = v > 0.02 ? grad : 'rgba(255,255,255,0.16)'
        g.fillRect(x, y, barW, bh)
        if (v > 0.25) {
          g.fillStyle = '#E0FFFF'
          g.fillRect(x, Math.max(0, y - 2), barW, 1.5)
        }
      }
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [active])

  return (
    <div className="hidden xl:block bg-black/45 border border-white/10 rounded-xl px-2 py-1 shrink-0 shadow-inner">
      <canvas ref={ref} width={140} height={32} className="w-[140px] h-[32px] block" />
    </div>
  )
}

function EqPanel({ onClose }: { onClose: () => void }) {
  const { eq, eqEnabled, setEqEnabled, setEq, crossfade, setCrossfade, settings, updateSettings } = useStore(
    useShallow((s) => ({
      eq: s.eq,
      eqEnabled: s.eqEnabled,
      setEqEnabled: s.setEqEnabled,
      setEq: s.setEq,
      crossfade: s.crossfade,
      setCrossfade: s.setCrossfade,
      settings: s.settings,
      updateSettings: s.updateSettings
    }))
  )
  const levels: { id: AutoGainLevel; label: string }[] = [
    { id: 'quiet', label: 'Тихий' },
    { id: 'standard', label: 'Стандарт' },
    { id: 'loud', label: 'Громкий' }
  ]
  return createPortal(
    <div className="wave-glass-modal fixed bottom-[104px] right-4 w-[450px] max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-[60]">
      <div className="flex justify-between items-center mb-3">
        <b className="text-white text-sm">10-полосный эквалайзер и звук</b>
        <button type="button" role="switch" aria-label="Эквалайзер" aria-checked={eqEnabled} onClick={() => setEqEnabled(!eqEnabled)} className={eqEnabled ? 'text-xs text-accent' : 'text-xs text-zinc-400'}>{eqEnabled ? 'Вкл' : 'Выкл'}</button>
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
            <div className="text-[10.5px] text-zinc-400">Плавная нормализация (~-14 dBFS) + мягкий лимитер от клиппинга</div>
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
    </div>,
    document.body
  )
}

function EffectsPanel({ onClose }: { onClose: () => void }) {
  const { audioEffects, setAudioEffect, resetAudioEffects } = useStore(
    useShallow((s) => ({
      audioEffects: s.audioEffects,
      setAudioEffect: s.setAudioEffect,
      resetAudioEffects: s.resetAudioEffects
    }))
  )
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

  return createPortal(
    <div className="wave-glass-modal fixed bottom-[104px] right-14 w-80 max-w-[92vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-[60] flex flex-col gap-3">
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
    </div>,
    document.body
  )
}

export function LyricsView({ ambient }: { ambient: [string, string] }) {
  const { current, progress, seek, toggleLyrics } = useStore(
    useShallow((s) => ({
      current: s.current,
      progress: s.progress,
      seek: s.seek,
      toggleLyrics: s.toggleLyrics
    }))
  )
  const [data, setData] = useState<LyricsData | null>(null)
  const [loading, setLoading] = useState(false)
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!current) {
      setData(null)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setData(null)
    // Defer lyrics fetch by +600ms after track switch so t = 0ms stays 100% dedicated to audio start
    const timer = setTimeout(() => {
      if (!alive) return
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
    }, 600)
    return () => {
      alive = false
      clearTimeout(timer)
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
              <div className="text-zinc-400 truncate text-sm">
                <ArtistNameLinks artist={current.artist} artistId={current.source === 'deezer' ? current.artistId : undefined} />
              </div>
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
              <div className="text-xs font-bold truncate">{t?.title ?? 'Wave'}</div>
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
  const { sleepTimer, setSleepTimer } = useStore(
    useShallow((s) => ({
      sleepTimer: s.sleepTimer,
      setSleepTimer: s.setSleepTimer
    }))
  )
  const options: { id: 'off' | 15 | 30 | 60 | 'trackEnd'; label: string }[] = [
    { id: 15, label: '15 минут' },
    { id: 30, label: '30 минут' },
    { id: 60, label: '60 минут' },
    { id: 'trackEnd', label: 'Конец текущего трека' },
    { id: 'off', label: 'Выключить таймер' }
  ]
  return createPortal(
    <div className="wave-glass-modal fixed bottom-[104px] right-24 w-64 bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-3.5 shadow-2xl border border-white/15 z-[60]">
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
    </div>,
    document.body
  )
}

function ProgressBarWithBookmarks({
  value,
  buffered = 0,
  max,
  bookmarks,
  moments,
  momentMode,
  abLoop,
  onSeek,
  onSeekMoment,
  onPreviewChange
}: {
  value: number
  buffered?: number
  max: number
  bookmarks: TrackBookmark[]
  moments: TrackMoment[]
  momentMode: MomentPlaybackMode
  abLoop: AbLoopState | null
  onSeek: (sec: number) => void
  onSeekMoment?: (moment: TrackMoment) => void
  onPreviewChange?: (sec: number | null) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<TrackBookmark | null>(null)
  const [hoveredMoment, setHoveredMoment] = useState<TrackMoment | null>(null)
  const [dragging, setDragging] = useState(false)
  const [dragSec, setDragSec] = useState<number | null>(null)

  const safeMax = max > 0 ? max : 1
  const shownValue = dragging && dragSec !== null ? dragSec : value
  const pct = Math.max(0, Math.min(100, (shownValue / safeMax) * 100))
  const bufferedPct = Math.max(pct, Math.min(100, (buffered / safeMax) * 100))
  const loopStartPct = abLoop?.active ? Math.max(0, Math.min(100, (abLoop.startSec / safeMax) * 100)) : 0
  const loopEndPct = abLoop?.active ? Math.max(loopStartPct, Math.min(100, (abLoop.endSec / safeMax) * 100)) : 0

  const secFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return value
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Math.max(0, Math.min(safeMax, ratio * safeMax))
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || max <= 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const sec = secFromClientX(e.clientX)
    setDragging(true)
    setDragSec(sec)
    onPreviewChange?.(sec)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    const sec = secFromClientX(e.clientX)
    setDragSec(sec)
    onPreviewChange?.(sec)
  }

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, commit: boolean): void => {
    if (!dragging) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    const finalSec = dragSec ?? secFromClientX(e.clientX)
    setDragging(false)
    setDragSec(null)
    onPreviewChange?.(null)
    if (commit) onSeek(finalSec)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (max <= 0) return
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek(Math.min(safeMax, value + 5))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek(Math.max(0, value - 5))
    }
  }

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Позиция воспроизведения"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(shownValue)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, true)}
      onPointerCancel={(e) => finishDrag(e, false)}
      onKeyDown={handleKeyDown}
      className="group relative h-4 flex items-center flex-1 cursor-pointer select-none touch-none outline-none"
    >
      {/* Thin rounded Spotify track (4px) */}
      <div className="relative w-full h-[4px] rounded-full bg-white/20 overflow-hidden pointer-events-none">
        {/* Buffered audio indicator (light gray, visible to the right of played progress) */}
        {bufferedPct > pct && (
          <div
            className="absolute top-0 bottom-0 left-0 rounded-full bg-white/45 transition-[width] duration-200 ease-out"
            style={{ width: `${bufferedPct}%` }}
          />
        )}

        {/* Saved multi-segment moments highlights */}
        {max > 0 &&
          moments.map((m) => {
            const startPct = Math.max(0, Math.min(100, (m.startSec / safeMax) * 100))
            const endPct = Math.max(startPct, Math.min(100, (m.endSec / safeMax) * 100))
            const widthPct = Math.max(0.6, endPct - startPct)
            const isLooped = Boolean(abLoop?.active && abLoop.startId === -m.id)
            const isMomentsActive = momentMode === 'moments' && !abLoop?.active
            return (
              <div
                key={`seg-${m.id}`}
                data-moment-segment={m.id}
                className={`absolute top-0 bottom-0 rounded-full ${
                  isLooped
                    ? 'bg-amber-400/70'
                    : isMomentsActive
                      ? 'bg-[#00F5D4]/65 shadow-[0_0_8px_rgba(0,245,212,0.55)]'
                      : 'bg-[#00F5D4]/30'
                }`}
                style={{ left: `${startPct}%`, width: `${widthPct}%` }}
              />
            )
          })}

        {/* A-B Loop highlight */}
        {abLoop?.active && loopEndPct > loopStartPct && (
          <div
            className="absolute top-0 bottom-0 rounded-full bg-amber-400/60 shadow-[0_0_8px_rgba(251,191,36,0.7)]"
            style={{ left: `${loopStartPct}%`, width: `${loopEndPct - loopStartPct}%` }}
          />
        )}

        {/* Played progress fill (#1db954) */}
        <div
          className={`relative h-full rounded-full transition-colors duration-150 ${
            dragging ? 'bg-[#1ed760]' : 'bg-[#1db954]'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Crisp white Spotify thumb (12px -> ~14px while dragging) */}
      <span
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10 w-3 h-3 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-150 ${
          dragging
            ? 'opacity-100 scale-[1.18]'
            : 'opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100'
        }`}
        style={{ left: `${pct}%` }}
      />

      {/* Interactive start markers for saved moment segments */}
      {max > 0 && moments.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-20">
          {moments.map((m) => {
            const leftPct = Math.max(0, Math.min(100, (m.startSec / safeMax) * 100))
            const isHovered = hoveredMoment?.id === m.id
            const isLooped = Boolean(abLoop?.active && abLoop.startId === -m.id)
            return (
              <div
                key={`mk-${m.id}`}
                className="pointer-events-auto absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                style={{ left: `${leftPct}%` }}
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseEnter={() => setHoveredMoment(m)}
                  onMouseLeave={() => setHoveredMoment((cur) => (cur?.id === m.id ? null : cur))}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (onSeekMoment) onSeekMoment(m)
                    else onSeek(m.startSec)
                  }}
                  aria-label={`Момент ${fmt(m.startSec)}–${fmt(m.endSec)} ${m.label || ''}`}
                  className={`block w-1.5 h-2.5 rounded-full transition-transform duration-150 ring-1 ring-zinc-950/90 hover:scale-125 active:scale-95 ${
                    isLooped
                      ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                      : momentMode === 'moments'
                        ? 'bg-[#00F5D4] shadow-[0_0_8px_rgba(0,245,212,0.9)]'
                        : 'bg-[#00F5D4]/60'
                  }`}
                />
                {isHovered && (
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-40 whitespace-nowrap max-w-[240px] rounded-xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 px-2.5 py-1.5 shadow-2xl flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#00F5D4] tabular-nums">
                      {fmt(m.startSec)}–{fmt(m.endSec)}
                    </span>
                    <span className="text-[11px] text-white font-medium truncate">
                      {m.label || 'Любимый момент'}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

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
                  onPointerDown={(e) => e.stopPropagation()}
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
  const {
    current,
    duration,
    bookmarks,
    moments,
    momentMode,
    abLoop,
    seek,
    seekToMoment,
    addBookmark,
    deleteBookmark,
    addMoment,
    deleteMoment,
    setMomentMode,
    setMomentAbLoop,
    setAbLoop,
    clearAbLoop
  } = useStore(
    useShallow((s) => ({
      current: s.current,
      duration: s.duration,
      bookmarks: s.bookmarks,
      moments: s.moments,
      momentMode: s.momentMode,
      abLoop: s.abLoop,
      seek: s.seek,
      seekToMoment: s.seekToMoment,
      addBookmark: s.addBookmark,
      deleteBookmark: s.deleteBookmark,
      addMoment: s.addMoment,
      deleteMoment: s.deleteMoment,
      setMomentMode: s.setMomentMode,
      setMomentAbLoop: s.setMomentAbLoop,
      setAbLoop: s.setAbLoop,
      clearAbLoop: s.clearAbLoop
    }))
  )

  const [tab, setTab] = useState<'moments' | 'bookmarks'>('moments')
  const [startInput, setStartInput] = useState<string>(() => fmt(Math.floor(useStore.getState().progress)))
  const [endInput, setEndInput] = useState<string>(() => {
    const p = Math.floor(useStore.getState().progress)
    const maxD = useStore.getState().duration || 0
    const suggested = maxD > 0 ? Math.min(Math.floor(maxD), p + 20) : p + 20
    return fmt(suggested)
  })
  const [momentLabel, setMomentLabel] = useState('')
  const [momentError, setMomentError] = useState<string | null>(null)
  const [savingMoment, setSavingMoment] = useState(false)

  const [capturedSec, setCapturedSec] = useState<number>(() => Math.floor(useStore.getState().progress))
  const [label, setLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const [pickA, setPickA] = useState<TrackBookmark | null>(null)
  const [pickB, setPickB] = useState<TrackBookmark | null>(null)

  useEffect(() => {
    const p = Math.floor(useStore.getState().progress)
    const maxD = useStore.getState().duration || 0
    setStartInput(fmt(p))
    setEndInput(fmt(maxD > 0 ? Math.min(Math.floor(maxD), p + 20) : p + 20))
    setMomentError(null)
    setCapturedSec(p)
    setPickA(null)
    setPickB(null)
  }, [current?.id])

  if (!current) return null

  const captureStartNow = (): void => {
    const p = Math.floor(useStore.getState().progress)
    setStartInput(fmt(p))
    setMomentError(null)
  }

  const captureEndNow = (): void => {
    const p = Math.floor(useStore.getState().progress)
    setEndInput(fmt(p))
    setMomentError(null)
  }

  const saveMoment = async (): Promise<void> => {
    if (savingMoment) return
    const parsedStart = parseTimecode(startInput)
    const parsedEnd = parseTimecode(endInput)
    if (parsedStart === null || parsedEnd === null) {
      setMomentError('Введите время в формате мм:сс (например, 0:45)')
      return
    }
    const maxDur = duration > 0 ? duration : current.duration || undefined
    const check = validateMomentCandidate(parsedStart, parsedEnd, moments, maxDur)
    if (!check.valid) {
      setMomentError(check.error || 'Некорректный отрезок')
      return
    }
    setSavingMoment(true)
    setMomentError(null)
    try {
      const ok = await addMoment(check.startSec, check.endSec, momentLabel.trim() || undefined)
      if (ok) {
        setMomentLabel('')
        const nextStart = Math.min(maxDur ?? check.endSec + 10, check.endSec + 5)
        const nextEnd = maxDur ? Math.min(maxDur, nextStart + 20) : nextStart + 20
        setStartInput(fmt(Math.floor(nextStart)))
        setEndInput(fmt(Math.floor(nextEnd)))
      }
    } finally {
      setSavingMoment(false)
    }
  }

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

  return createPortal(
    <div className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 w-[420px] max-w-[94vw] bg-zinc-900/95 backdrop-blur-2xl rounded-2xl p-4 shadow-2xl border border-white/15 z-[60] flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 flex items-center justify-center shrink-0">
            <Bookmark size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white leading-tight">Моменты и закладки</div>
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

      {/* Mode Switcher: Только моменты / A–B Loop / Играть целиком */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/50 border border-white/10 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => setMomentMode('moments')}
          className={`py-1.5 px-2 rounded-lg transition-all ${
            momentMode === 'moments' && !abLoop?.active
              ? 'bg-[#00F5D4] text-black shadow-sm'
              : 'text-zinc-300 hover:text-white hover:bg-white/5'
          }`}
        >
          Только моменты
        </button>
        <button
          type="button"
          onClick={() => setMomentMode('abLoop')}
          className={`py-1.5 px-2 rounded-lg transition-all ${
            abLoop?.active || momentMode === 'abLoop'
              ? 'bg-amber-400 text-black shadow-sm'
              : 'text-zinc-300 hover:text-white hover:bg-white/5'
          }`}
        >
          A–B Loop
        </button>
        <button
          type="button"
          onClick={() => setMomentMode('full')}
          className={`py-1.5 px-2 rounded-lg transition-all ${
            momentMode === 'full' && !abLoop?.active
              ? 'bg-white text-black shadow-sm'
              : 'text-zinc-300 hover:text-white hover:bg-white/5'
          }`}
        >
          Играть целиком
        </button>
      </div>

      {/* Section tabs: Отрезки (Моменты) vs Точечные закладки */}
      <div className="flex items-center gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setTab('moments')}
          className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
            tab === 'moments'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          Отрезки ({moments.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('bookmarks')}
          className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
            tab === 'bookmarks'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          Метки ({bookmarks.length})
        </button>
      </div>

      {tab === 'moments' ? (
        <>
          <div className="rounded-xl bg-black/45 border border-white/10 p-2.5 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span>Начало (мм:сс)</span>
                  <button
                    type="button"
                    onClick={captureStartNow}
                    className="inline-flex items-center gap-0.5 text-[#00F5D4] hover:underline font-semibold"
                    title="Взять текущую позицию трека"
                  >
                    <Clock size={10} /> Сейчас
                  </button>
                </div>
                <input
                  type="text"
                  value={startInput}
                  onChange={(e) => {
                    setStartInput(e.target.value)
                    setMomentError(null)
                  }}
                  placeholder="0:30"
                  className="w-full bg-zinc-950/80 border border-white/10 focus:border-[#00F5D4]/60 rounded-lg px-2.5 py-1 text-xs text-white tabular-nums outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span>Конец (мм:сс)</span>
                  <button
                    type="button"
                    onClick={captureEndNow}
                    className="inline-flex items-center gap-0.5 text-[#00F5D4] hover:underline font-semibold"
                    title="Взять текущую позицию трека"
                  >
                    <Clock size={10} /> Сейчас
                  </button>
                </div>
                <input
                  type="text"
                  value={endInput}
                  onChange={(e) => {
                    setEndInput(e.target.value)
                    setMomentError(null)
                  }}
                  placeholder="1:05"
                  className="w-full bg-zinc-950/80 border border-white/10 focus:border-[#00F5D4]/60 rounded-lg px-2.5 py-1 text-xs text-white tabular-nums outline-none"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={momentLabel}
                onChange={(e) => setMomentLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveMoment()
                }}
                placeholder="Название момента (необязательно, напр. Припев)"
                maxLength={80}
                className="flex-1 bg-zinc-950/75 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none"
              />
              <button
                type="button"
                disabled={savingMoment}
                onClick={() => void saveMoment()}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-50 active:scale-95 transition-all flex items-center gap-1 shrink-0"
              >
                <Plus size={13} strokeWidth={2.5} /> Добавить
              </button>
            </div>
            {momentError && <div className="text-[11px] text-rose-400 px-0.5">{momentError}</div>}
          </div>

          <div className="flex flex-col gap-1 max-h-52 overflow-y-auto pr-0.5">
            {moments.length === 0 ? (
              <div className="text-xs text-zinc-400 text-center py-4">
                Добавьте один или несколько отрезков — в режиме «Только моменты» плеер будет проигрывать только их и
                плавно переходить к следующему треку.
              </div>
            ) : (
              moments.map((m, idx) => {
                const isLooped = Boolean(abLoop?.active && abLoop.startId === -m.id)
                return (
                  <div
                    key={m.id}
                    className={`group rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                      isLooped
                        ? 'bg-amber-400/12 border-amber-400/35'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => seekToMoment(m)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left active:scale-[0.99] transition-transform"
                      title="Перейти к началу этого момента"
                    >
                      <span className="px-1.5 py-0.5 rounded-md bg-[#00F5D4]/15 text-[#00F5D4] font-bold text-[11px] tabular-nums shrink-0">
                        {fmt(m.startSec)}–{fmt(m.endSec)}
                      </span>
                      <span className="text-xs text-white truncate">{m.label || `Момент ${idx + 1}`}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => (isLooped ? clearAbLoop() : setMomentAbLoop(m))}
                        className={`px-1.5 h-6 rounded-lg text-[10px] font-black active:scale-95 transition-all border ${
                          isLooped
                            ? 'bg-amber-400 text-black border-amber-300'
                            : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/15 border-white/10'
                        }`}
                        title={isLooped ? 'Выключить A–B Loop' : 'Зациклить этот отрезок (A–B Loop)'}
                      >
                        A-B
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteMoment(m.id)}
                        className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                        title="Удалить момент"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </>
      ) : (
        <>
          <div className="rounded-xl bg-black/45 border border-white/10 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-zinc-400">Новая метка на таймкоде</span>
              <button
                type="button"
                onClick={() => setCapturedSec(Math.floor(useStore.getState().progress))}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 font-bold tabular-nums hover:bg-[#00F5D4]/25 active:scale-95 transition-all"
                title="Обновить до текущей секунды воспроизведения"
              >
                <Clock size={11} /> {fmt(capturedSec)}
              </button>
            </div>
            <div className="flex gap-2">
              <input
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
        </>
      )}
    </div>,
    document.body
  )
}

/** Isolated progress bar & timer so 4Hz audio timeupdate ticks never re-render PlayerBar or track lists. */
const PlayerProgressSection = memo(function PlayerProgressSection({
  hasTrack,
  panelBookmarksOpen,
  onToggleBookmarks
}: {
  hasTrack: boolean
  panelBookmarksOpen: boolean
  onToggleBookmarks: () => void
}) {
  const progress = useStore((s) => s.progress)
  const buffered = useStore((s) => s.buffered)
  const duration = useStore((s) => s.duration)
  const bookmarks = useStore((s) => s.bookmarks)
  const moments = useStore((s) => s.moments)
  const momentMode = useStore((s) => s.momentMode)
  const abLoop = useStore((s) => s.abLoop)
  const seek = useStore((s) => s.seek)
  const seekToMoment = useStore((s) => s.seekToMoment)
  const setMomentMode = useStore((s) => s.setMomentMode)
  const [previewSec, setPreviewSec] = useState<number | null>(null)
  const loopActive = Boolean(abLoop?.active)
  const hasMoments = moments.length > 0
  const playingFull = momentMode === 'full' && !loopActive
  const displayedSec = previewSec !== null ? previewSec : progress
  const totalBadgeCount = moments.length + bookmarks.length

  return (
    <div className="flex items-center gap-2 w-full text-xs text-zinc-400 tabular-nums">
      <span className="w-10 text-right">{fmt(displayedSec)}</span>
      <ProgressBarWithBookmarks
        value={progress}
        buffered={buffered}
        max={duration || 0}
        bookmarks={bookmarks}
        moments={moments}
        momentMode={momentMode}
        abLoop={abLoop}
        onSeek={seek}
        onSeekMoment={seekToMoment}
        onPreviewChange={setPreviewSec}
      />
      <span className="w-10">{fmt(duration)}</span>
      {hasTrack && hasMoments && (
        <button
          type="button"
          onClick={() => setMomentMode(playingFull ? 'moments' : 'full')}
          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold leading-tight active:scale-95 transition-all shrink-0 border ${
            playingFull
              ? 'bg-white/15 text-white border-white/25 hover:bg-white/20'
              : 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35 hover:bg-[#00F5D4]/25'
          }`}
          title={
            playingFull
              ? 'Сейчас трек играет целиком · нажмите, чтобы слушать только сохранённые моменты'
              : 'Сейчас играют только моменты · нажмите, чтобы временно послушать трек целиком'
          }
        >
          {playingFull ? 'Целиком' : 'Моменты'}
        </button>
      )}
      <button
        type="button"
        disabled={!hasTrack}
        onClick={onToggleBookmarks}
        className={`relative p-1 rounded-lg disabled:opacity-30 active:scale-95 transition-all flex items-center gap-1 shrink-0 ${
          loopActive
            ? 'text-amber-300 bg-amber-400/15 border border-amber-400/35 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
            : panelBookmarksOpen || totalBadgeCount > 0
              ? 'text-[#00F5D4] bg-[#00F5D4]/10 border border-[#00F5D4]/25'
              : 'text-zinc-400 hover:text-white hover:bg-white/10 border border-transparent'
        }`}
        title={
          loopActive
            ? `A–B Loop (${fmt(abLoop!.startSec)} → ${fmt(abLoop!.endSec)}) · Моменты и закладки`
            : 'Моменты в треке, закладки-таймкоды и A–B Loop'
        }
      >
        <Flag size={13} />
        {loopActive ? (
          <span className="text-[10px] font-black leading-none pr-0.5">A-B</span>
        ) : totalBadgeCount > 0 ? (
          <span className="text-[10px] font-bold leading-none pr-0.5">{totalBadgeCount}</span>
        ) : null}
      </button>
    </div>
  )
})

export function PlayerBar({ ambient }: { ambient: [string, string] }) {
  const s = useStore(
    useShallow((st) => ({
      current: st.current,
      playing: st.playing,
      loading: st.loading,
      liked: st.liked,
      shuffle: st.shuffle,
      repeat: st.repeat,
      volume: st.volume,
      lyricsOpen: st.lyricsOpen,
      miniOpen: st.miniOpen,
      sleepTimer: st.sleepTimer,
      audioEffects: st.audioEffects,
      fallbacks: st.fallbacks,
      playingRadio: st.playingRadio,
      activeReactions: st.activeReactions,
      djChatOpen: st.djChatOpen,
      djSpeaking: st.djSpeaking,
      settings: st.settings,
      returnToPlayingRadio: st.returnToPlayingRadio,
      openTrackRadio: st.openTrackRadio,
      toggleLike: st.toggleLike,
      dislikeTrack: st.dislikeTrack,
      toggleShuffle: st.toggleShuffle,
      prev: st.prev,
      toggle: st.toggle,
      next: st.next,
      cycleRepeat: st.cycleRepeat,
      toggleDjChat: st.toggleDjChat,
      toggleLyrics: st.toggleLyrics,
      openMiniPlayer: st.openMiniPlayer,
      setVolume: st.setVolume
    }))
  )
  const [panel, setPanel] = useState<'none' | 'eq' | 'fx' | 'sleep' | 'bookmarks'>('none')
  const togglePanel = (p: 'eq' | 'fx' | 'sleep' | 'bookmarks'): void =>
    setPanel((cur) => (cur === p ? 'none' : p))
  useEffect(() => {
    if (panel === 'none') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPanel('none')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [panel])
  const t = s.current
  const btn = 'text-zinc-400 hover:text-white active:scale-95 transition-all'
  const sleepActive = s.sleepTimer.mode !== 'off'
  const fxActive = s.audioEffects.slowedReverb || s.audioEffects.nightcore || s.audioEffects.audio8d
  return (
    <footer className="wave-glass-panel relative z-20 mx-3 mb-3 h-[84px] rounded-2xl bg-zinc-950/80 backdrop-blur-2xl border border-white/10 shadow-2xl px-4 grid grid-cols-[minmax(220px,1fr)_minmax(290px,490px)_auto] items-center gap-4">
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
              <div className="truncate font-semibold text-sm text-white leading-tight" title={t.title}>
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
                  <ArtistNameLinks artist={t.artist} artistId={t.source === 'deezer' ? t.artistId : undefined} />
                </span>
              </div>
              {s.playingRadio && (
                <button
                  type="button"
                  onClick={() => s.returnToPlayingRadio()}
                  className="mt-1 inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-full bg-[#00F5D4]/12 hover:bg-[#00F5D4]/22 border border-[#00F5D4]/30 text-[10px] font-bold text-[#00F5D4] leading-none active:scale-95 transition-all"
                  title={`Открыть страницу «${s.playingRadio.title} Radio»`}
                >
                  <Radio size={10} className="shrink-0" />
                  <span className="truncate">Радио: {s.playingRadio.title}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0 pl-1">
              <button
                type="button"
                onClick={() => void s.openTrackRadio(t)}
                className="text-zinc-400 hover:text-[#00F5D4] active:scale-95 transition-all shrink-0"
                title="Перейти к радио по треку"
              >
                <Radio size={17} />
              </button>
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
        <PlayerProgressSection
          hasTrack={Boolean(t)}
          panelBookmarksOpen={panel === 'bookmarks'}
          onToggleBookmarks={() => togglePanel('bookmarks')}
        />
      </div>

      <div className="flex items-center justify-end gap-2">
        <Visualizer />
        <button
          data-testid="agent-wave-toggle-btn"
          onClick={() => s.toggleDjChat()}
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shrink-0 ${
            s.djChatOpen || s.djSpeaking
              ? 'bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/40'
              : 'bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/10'
          }`}
          title={`Открыть «Агента Волна» (голосовой хоткей: ${s.settings.agentHotkey})`}
        >
          <Sparkles size={13} className="text-[#00F5D4]" />
          Волна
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
          title="Плавающий мини-плеер поверх окон"
        >
          <PictureInPicture2 size={17} />
        </button>
        <button onClick={() => s.setVolume(s.volume > 0 ? 0 : 0.8)} className={btn} title="Звук">
          {s.volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <ContrastSlider value={s.volume} max={1} step={0.01} onChange={s.setVolume} className="w-20" />
      </div>
      {panel === 'eq' && <EqPanel onClose={() => setPanel('none')} />}
      {panel === 'fx' && <EffectsPanel onClose={() => setPanel('none')} />}
      {panel === 'sleep' && <SleepTimerPanel onClose={() => setPanel('none')} />}
      {panel === 'bookmarks' && <BookmarksPanel onClose={() => setPanel('none')} />}
    </footer>
  )
}