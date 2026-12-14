import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Ban, Mic, Play, RotateCcw, SkipForward, Smartphone, Sparkles, Square, X } from 'lucide-react'
import { extractAmbientColors } from './ambient'
import { AgentAvatar } from './agent/AgentAvatar'
import { AgentWaveDrawer } from './agent/AgentWaveDrawer'
import { getAgentStateSnapshot, subscribeAgentState } from './agent/agentBus'
import { CustomBackground, JamPanel, LyricsView, PlayerBar, PlayingBars, Sidebar, TitleBar } from './components'
import { CreateDjAlbumModal, DjAlbumView } from './DjAlbumView'
import { ArtistView } from './ArtistView'
import { HistoryStatsView } from './HistoryStatsView'
import { NewYearTreeBackground, SnowfallOverlay } from './NewYearEffects'
import { NewYearGreetingModal } from './NewYearEvent'
import { DeletePlaylistModal, EditPlaylistModal } from './PlaylistModals'
import { RadioView } from './RadioView'
import { FriendsDrawer, JamRequestsToast, ServiceUnlockModal, WaveAuthModal } from './socialUi'
import { DownloadsView, HomeView, ImportView, LibraryView, LikedTracksView, SearchView, SettingsView, WaveView, DaylistView } from './views'
import { getCustomBgUrl, useStore } from './store'
import { computeCompensatedHandoffPositionMs } from './cloudSync'

export default function App() {
  const view = useStore((s) => s.view)
  const lyricsOpen = useStore((s) => s.lyricsOpen)
  const current = useStore((s) => s.current)
  const settings = useStore((s) => s.settings)
  const setAmbientStore = useStore((s) => s.setAmbient)
  const djSpeaking = useStore((s) => s.djSpeaking)
  const djCaption = useStore((s) => s.djCaption)
  const skipDjSpeech = useStore((s) => s.skipDjSpeech)
  const agentInterTrackBanner = useStore((s) => s.agentInterTrackBanner)
  const dismissAgentInterTrackBanner = useStore((s) => s.dismissAgentInterTrackBanner)
  const toggleAgentVoice = useStore((s) => s.toggleAgentVoice)
  const stopAgentSpeaking = useStore((s) => s.stopAgentSpeaking)
  const djChatOpen = useStore((s) => s.djChatOpen)
  const agentBusState = useSyncExternalStore(subscribeAgentState, getAgentStateSnapshot, getAgentStateSnapshot)
  const dislikePrompt = useStore((s) => s.dislikePrompt)
  const remoteHandoff = useStore((s) => s.social.remoteHandoff)
  const acceptRemoteHandoff = useStore((s) => s.acceptRemoteHandoff)
  const dismissRemoteHandoff = useStore((s) => s.dismissRemoteHandoff)
  const [handoffNowMs, setHandoffNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!remoteHandoff) return
    setHandoffNowMs(Date.now())
    if (!remoteHandoff.isPlaying) return
    const timer = setInterval(() => setHandoffNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [remoteHandoff])

  const handoffPosSec = remoteHandoff
    ? Math.floor(computeCompensatedHandoffPositionMs(remoteHandoff, handoffNowMs) / 1000)
    : 0
  const blacklistDislikedArtist = useStore((s) => s.blacklistDislikedArtist)
  const undoDislikeTrack = useStore((s) => s.undoDislikeTrack)
  const dismissDislikePrompt = useStore((s) => s.dismissDislikePrompt)
  const toast = useStore((s) => s.toast)
  const windowHidden = useStore((s) => s.windowHidden)
  const setWindowHidden = useStore((s) => s.setWindowHidden)
  const windowActive = useStore((s) => s.windowActive)
  const setWindowActive = useStore((s) => s.setWindowActive)
  const [ambient, setAmbient] = useState<[string, string]>([
    'rgba(29, 185, 84, 0.45)',
    'rgba(0, 245, 212, 0.32)'
  ])
  const newYearActive = Boolean(settings.newYearThemeEnabled)
  const customBgActive = Boolean(!newYearActive && settings.customBgEnabled && getCustomBgUrl(settings))
  const glassBgActive = newYearActive || customBgActive

  // Suspended = window fully hidden (tray/minimized) AND freeze-in-background is enabled
  const suspendedRef = useRef(false)
  const isSuspended = windowHidden && settings.suspendGraphicsInBackground

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--bg-blur', `${settings.customBgBlur}px`)
    root.style.setProperty('--bg-dim', String(settings.customBgDim / 100))
    root.style.setProperty('--glass-opacity', String(settings.customBgGlassOpacity / 100))
    root.classList.toggle('has-custom-bg', glassBgActive)
  }, [glassBgActive, settings.customBgBlur, settings.customBgDim, settings.customBgGlassOpacity])

  // Apply/remove GPU freeze & focus-pause classes when window is hidden/minimized or blurred
  useEffect(() => {
    document.documentElement.classList.toggle('window-hidden', windowHidden)
    document.documentElement.classList.toggle('window-inactive', !windowActive)
    document.documentElement.classList.toggle('app-suspended', isSuspended)
    suspendedRef.current = isSuspended
  }, [windowHidden, windowActive, isSuspended])

  // Apply/remove game-mode class
  useEffect(() => {
    document.documentElement.classList.toggle('game-mode', Boolean(settings.gameModeEnabled))
  }, [settings.gameModeEnabled])

  // Track visibility & active focus state from IPC (main process blur/focus/minimize/restore/hide/show) + document.visibilityState
  useEffect(() => {
    let winHidden = false
    let winFocused = true
    let docHidden = document.visibilityState !== 'visible'
    const sync = (): void => {
      const hidden = winHidden || docHidden
      setWindowHidden(hidden)
      setWindowActive(!hidden && winFocused)
    }
    const onVis = (): void => {
      docHidden = document.visibilityState !== 'visible'
      sync()
    }
    document.addEventListener('visibilitychange', onVis)
    const unsubWin = window.api.onWindowHidden((isHidden) => {
      winHidden = isHidden
      sync()
    })
    const unsubActive = window.api.onWindowActive((isActive) => {
      winFocused = isActive
      sync()
    })
    void window.api
      .winIsHidden()
      .then((isHidden) => {
        winHidden = isHidden
        sync()
      })
      .catch(() => undefined)
    void window.api
      .winIsActive()
      .then((isActive) => {
        winFocused = isActive
        sync()
      })
      .catch(() => undefined)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      unsubWin()
      unsubActive()
    }
  }, [setWindowHidden, setWindowActive])

  useEffect(() => {
    void useStore.getState().init()
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLButtonElement
      ) {
        return
      }
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          Boolean(target.closest('[contenteditable="true"], [role="textbox"], [role="button"], [role="switch"]')))
      ) {
        return
      }
      e.preventDefault()
      useStore.getState().toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Skip ambient extraction when window is hidden — wastes CPU with no visual benefit
  useEffect(() => {
    if (windowHidden) return
    let alive = true
    void extractAmbientColors(current?.cover, current?.title ?? '').then((colors) => {
      if (alive) {
        setAmbient(colors)
        setAmbientStore(colors)
      }
    })
    return () => {
      alive = false
    }
  }, [current?.id, current?.cover, setAmbientStore, windowHidden])

  // Show ambient glows only when: not suspended, not in game mode, and window is visible
  const showAmbient = !settings.gameModeEnabled && !windowHidden

  return (
    <div className="relative h-full flex flex-col bg-[#09090b] text-white overflow-hidden select-none">
      {/* New Year Tree preset or Custom GIF / WebP / Image background behind Glassmorphism UI */}
      {!settings.gameModeEnabled &&
        (newYearActive ? (
          <NewYearTreeBackground paused={windowHidden || !windowActive || settings.gameModeEnabled} />
        ) : (
          <CustomBackground />
        ))}

      {/* Adaptive Ambient Glow backdrop — hidden in game mode and when hidden */}
      {showAmbient && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0 ambient-glow">
          <div
            className={`absolute -top-36 left-1/4 w-[560px] h-[380px] rounded-full blur-[130px] transition-all duration-1000 ${
              newYearActive ? 'opacity-15' : customBgActive ? 'opacity-20' : 'opacity-45'
            }`}
            style={{ background: ambient[0] }}
          />
          <div
            className={`absolute -top-24 right-1/5 w-[460px] h-[320px] rounded-full blur-[130px] transition-all duration-1000 ${
              newYearActive ? 'opacity-10' : customBgActive ? 'opacity-15' : 'opacity-35'
            }`}
            style={{ background: ambient[1] }}
          />
        </div>
      )}

      <TitleBar />
      <JamPanel />
      <FriendsDrawer />
      <AgentWaveDrawer />
      <CreateDjAlbumModal />
      <WaveAuthModal />
      <ServiceUnlockModal />
      <EditPlaylistModal />
      <DeletePlaylistModal />
      <JamRequestsToast />
      <NewYearGreetingModal />

      <div className="relative z-10 flex flex-1 min-h-0 px-3 pb-3 gap-3">
        <Sidebar />
        <main className="wave-glass-panel relative flex-1 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 overflow-y-auto p-6 shadow-2xl">
          {/* Subtle top inner glow matching album cover */}
          <div
            className="pointer-events-none absolute top-0 left-0 right-0 h-56 opacity-25 transition-all duration-1000"
            style={{
              background: `radial-gradient(ellipse 75% 100% at 50% 0%, ${ambient[0]}, transparent 75%)`
            }}
          />
          <div className="relative z-10">
            {lyricsOpen ? (
              <LyricsView ambient={ambient} />
            ) : (
              <>
                {view === 'home' && <HomeView />}
                {view === 'search' && <SearchView />}
                {view === 'library' && <LibraryView />}
                {view === 'liked' && <LikedTracksView />}
                {view === 'history' && <HistoryStatsView />}
                {view === 'downloads' && <DownloadsView />}
                {view === 'wave' && <WaveView />}
                {view === 'radio' && <RadioView />}
                {view === 'dj-album' && <DjAlbumView />}
                {view === 'artist' && <ArtistView />}
                {view === 'import' && <ImportView />}
                {view === 'daylist' && <DaylistView />}
                {view === 'settings' && <SettingsView />}
              </>
            )}
          </div>
        </main>
      </div>

      <PlayerBar ambient={ambient} />

      {/* Smooth HTML5 Canvas snowfall overlay above glass panels (isolated GPU layer, pauses on blur/hide) */}
      <SnowfallOverlay
        enabled={settings.snowEnabled && !settings.gameModeEnabled && !windowHidden}
        intensity={settings.snowIntensity}
        speed={settings.snowSpeed}
        scale={settings.snowScale}
        paused={windowHidden || !windowActive || settings.gameModeEnabled}
      />

      {agentBusState.state === 'listening' && (
        <div
          data-testid="agent-listening-pill"
          className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 max-w-md w-[90vw] sm:w-auto bg-zinc-900/95 backdrop-blur-2xl border border-rose-400/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center shrink-0">
              <Mic size={16} />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                Агент Волна слушает…
              </div>
              <div className="text-xs text-zinc-200 truncate">
                Музыка приглушена · говорите команду
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void toggleAgentVoice()}
            className="px-3 py-1 rounded-xl bg-rose-500/20 hover:bg-rose-500 text-rose-100 hover:text-white border border-rose-400/40 text-xs font-bold shrink-0 active:scale-95 transition-all"
          >
            Стоп
          </button>
        </div>
      )}

      {agentBusState.state === 'speaking' && !djChatOpen && !djSpeaking && (
        <div
          data-testid="agent-speaking-pill"
          className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 max-w-xl w-[92vw] sm:w-auto bg-zinc-900/95 backdrop-blur-2xl border border-[#00F5D4]/45 text-white px-3.5 py-2 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AgentAvatar
              state={agentBusState.state}
              emotion={agentBusState.emotion}
              hairPalette={settings.agentAvatarHair}
              eyeColor={settings.agentAvatarEyes}
              accessory={settings.agentAvatarAccessory}
              size={38}
              active={!windowHidden && windowActive}
              windowHidden={windowHidden || !windowActive}
              testId="agent-avatar-pill"
            />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5D4]">
                Говорит Агент Волна
              </div>
              <div className="text-xs text-white/95 line-clamp-2">
                {agentBusState.lastReplyText || agentInterTrackBanner?.text || 'Озвучиваю ответ…'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={stopAgentSpeaking}
            className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-rose-500/35 text-zinc-100 border border-white/15 text-xs font-bold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-all"
          >
            <Square size={10} className="fill-current" /> Стоп
          </button>
        </div>
      )}

      {agentBusState.state !== 'listening' &&
        !(agentBusState.state === 'speaking' && !djChatOpen) &&
        !djSpeaking &&
        agentInterTrackBanner && (
        <div
          data-testid="agent-intertrack-banner"
          className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 max-w-xl w-[92vw] sm:w-auto bg-zinc-900/92 backdrop-blur-2xl border border-[#00F5D4]/35 text-white px-4 py-2.5 rounded-2xl shadow-2xl z-40 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-[#00F5D4]/15 border border-[#00F5D4]/35 text-[#00F5D4] flex items-center justify-center shrink-0">
              <Sparkles size={14} />
            </span>
            <div className="text-xs text-white/95 line-clamp-2">{agentInterTrackBanner.text}</div>
          </div>
          <button
            type="button"
            onClick={dismissAgentInterTrackBanner}
            className="p-1 rounded-lg text-zinc-400 hover:text-white shrink-0"
            title="Закрыть"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {djSpeaking && (
        <div className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 max-w-xl w-[92vw] sm:w-auto bg-zinc-900/92 backdrop-blur-2xl border border-[#00F5D4]/45 ai-dj-pulse text-white px-4 py-2.5 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#00F5D4]/15 border border-[#00F5D4]/35 text-[#00F5D4] flex items-center justify-center shrink-0">
              <PlayingBars playing />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5D4] flex items-center gap-1.5">
                <Sparkles size={11} className="shrink-0" />
                <span>Агент Волна</span>
              </div>
              <div className="text-xs sm:text-sm text-white/95 leading-snug line-clamp-2">
                {djCaption || 'Говорит Агент Волна…'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={skipDjSpeech}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-[#00F5D4] text-white hover:text-black border border-white/15 hover:border-transparent text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
            title="Пропустить реплику"
          >
            <SkipForward size={13} /> Пропустить
          </button>
        </div>
      )}

      {dislikePrompt && (
        <div className="wave-glass-modal fixed bottom-28 left-1/2 -translate-x-1/2 max-w-xl w-[92vw] bg-zinc-900/95 backdrop-blur-2xl border border-rose-500/35 text-white px-4 py-3 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
              <Ban size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Скрыто из волны: «{dislikePrompt.track.title}»
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                По умолчанию скрыт только трек · можно заблокировать артиста целиком
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={dismissDislikePrompt}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold active:scale-95 transition-all"
            >
              Только трек
            </button>
            <button
              onClick={() => void blacklistDislikedArtist()}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-500/35 text-[11px] font-bold active:scale-95 transition-all"
            >
              Скрыть всего артиста
            </button>
            <button
              onClick={() => void undoDislikeTrack()}
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white active:scale-95 transition-all"
              title="Отменить"
            >
              <RotateCcw size={13} />
            </button>
            <button
              onClick={dismissDislikePrompt}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white"
              title="Закрыть"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {remoteHandoff && !djSpeaking && !dislikePrompt && (
        <div className="wave-glass-modal fixed bottom-[104px] left-1/2 -translate-x-1/2 max-w-xl w-[92vw] sm:w-auto bg-zinc-900/94 backdrop-blur-2xl border border-emerald-400/45 text-white px-4 py-2.5 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
              <Smartphone size={17} />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <span>
                  {remoteHandoff.platform === 'android'
                    ? 'Продолжить с Android'
                    : `Продолжить с ${remoteHandoff.deviceName}`}
                </span>
                <span className="text-zinc-400">
                  · {Math.floor(Math.max(0, handoffPosSec) / 60)}:
                  {String(Math.floor(Math.max(0, handoffPosSec) % 60)).padStart(2, '0')}
                  {!remoteHandoff.isPlaying ? ' · Пауза' : ''}
                </span>
              </div>
              <div className="text-xs sm:text-sm text-white/95 truncate max-w-[260px] sm:max-w-[320px]">
                {remoteHandoff.track.artist} — {remoteHandoff.track.title}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void acceptRemoteHandoff()}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
            >
              <Play size={12} fill="currentColor" /> Продолжить здесь
            </button>
            <button
              type="button"
              onClick={dismissRemoteHandoff}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white active:scale-95 transition-all"
              title="Скрыть"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="wave-glass-modal fixed bottom-28 right-5 max-w-sm bg-zinc-900/95 backdrop-blur-2xl text-white border border-white/15 text-sm font-medium px-4 py-2.5 rounded-2xl shadow-2xl z-50 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-accent shrink-0 shadow-[0_0_8px_#1ed760]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
