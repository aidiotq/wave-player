import { useEffect, useState } from 'react'
import { Ban, Radio, RotateCcw, X } from 'lucide-react'
import { extractAmbientColors } from './ambient'
import { JamPanel, LyricsView, PlayerBar, Sidebar, TitleBar, UpdateBanner } from './components'
import { FriendsDrawer, JamRequestsToast, ServiceUnlockModal, WaveAuthModal } from './socialUi'
import { DownloadsView, HomeView, ImportView, LibraryView, SearchView, SettingsView, WaveView } from './views'
import { useStore } from './store'

export default function App() {
  const view = useStore((s) => s.view)
  const lyricsOpen = useStore((s) => s.lyricsOpen)
  const current = useStore((s) => s.current)
  const setAmbientStore = useStore((s) => s.setAmbient)
  const djSpeaking = useStore((s) => s.djSpeaking)
  const djCaption = useStore((s) => s.djCaption)
  const dislikePrompt = useStore((s) => s.dislikePrompt)
  const blacklistDislikedArtist = useStore((s) => s.blacklistDislikedArtist)
  const undoDislikeTrack = useStore((s) => s.undoDislikeTrack)
  const dismissDislikePrompt = useStore((s) => s.dismissDislikePrompt)
  const toast = useStore((s) => s.toast)
  const [ambient, setAmbient] = useState<[string, string]>([
    'rgba(29, 185, 84, 0.45)',
    'rgba(0, 245, 212, 0.32)'
  ])

  useEffect(() => {
    void useStore.getState().init()
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target
      if (
        e.code === 'Space' &&
        !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault()
        useStore.getState().toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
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
  }, [current?.id, current?.cover, setAmbientStore])

  return (
    <div className="relative h-full flex flex-col bg-[#09090b] text-white overflow-hidden select-none">
      {/* Adaptive Ambient Glow backdrop reacting smoothly to current track cover */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute -top-36 left-1/4 w-[560px] h-[380px] rounded-full blur-[130px] opacity-45 transition-all duration-1000"
          style={{ background: ambient[0] }}
        />
        <div
          className="absolute -top-24 right-1/5 w-[460px] h-[320px] rounded-full blur-[130px] opacity-35 transition-all duration-1000"
          style={{ background: ambient[1] }}
        />
      </div>

      <TitleBar />
      <JamPanel />
      <FriendsDrawer />
      <WaveAuthModal />
      <ServiceUnlockModal />
      <JamRequestsToast />

      <div className="relative z-10 flex flex-1 min-h-0 px-3 pb-3 gap-3">
        <Sidebar />
        <main className="relative flex-1 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 overflow-y-auto p-6 shadow-2xl">
          {/* Subtle top inner glow matching album cover */}
          <div
            className="pointer-events-none absolute top-0 left-0 right-0 h-56 opacity-25 transition-all duration-1000"
            style={{
              background: `radial-gradient(ellipse 75% 100% at 50% 0%, ${ambient[0]}, transparent 75%)`
            }}
          />
          <div className="relative z-10">
            <UpdateBanner />
            {lyricsOpen ? (
              <LyricsView ambient={ambient} />
            ) : (
              <>
                {view === 'home' && <HomeView />}
                {view === 'search' && <SearchView />}
                {view === 'library' && <LibraryView />}
                {view === 'downloads' && <DownloadsView />}
                {view === 'wave' && <WaveView />}
                {view === 'import' && <ImportView />}
                {view === 'settings' && <SettingsView />}
              </>
            )}
          </div>
        </main>
      </div>

      <PlayerBar ambient={ambient} />

      {djSpeaking && djCaption && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 max-w-xl bg-zinc-900/90 backdrop-blur-2xl border border-[#00F5D4]/45 ai-dj-pulse text-white px-5 py-3 rounded-2xl shadow-2xl z-40 flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-[#00F5D4]/20 text-[#00F5D4] flex items-center justify-center shrink-0">
            <Radio size={17} className="animate-pulse" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5D4]">AI DJ в эфире</div>
            <div className="text-sm text-white/95 leading-snug">{djCaption}</div>
          </div>
        </div>
      )}

      {dislikePrompt && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 max-w-xl w-[92vw] bg-zinc-900/95 backdrop-blur-2xl border border-rose-500/35 text-white px-4 py-3 rounded-2xl shadow-2xl z-50 flex items-center justify-between gap-3 flex-wrap">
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

      {toast && (
        <div className="fixed bottom-28 right-5 max-w-sm bg-zinc-900/95 backdrop-blur-2xl text-white border border-white/15 text-sm font-medium px-4 py-2.5 rounded-2xl shadow-2xl z-50 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-accent shrink-0 shadow-[0_0_8px_#1ed760]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
