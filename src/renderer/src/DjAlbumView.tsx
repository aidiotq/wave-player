import { memo, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  Download,
  Heart,
  ListPlus,
  Loader2,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
  X
} from 'lucide-react'
import type { Track } from '../../shared/types'
import { fmt } from './audio'
import {
  ArtistNameLinks,
  Cover,
  PlayingBars,
  SourceBadge,
  TrackContextMenu,
  type TrackMenuAnchor
} from './components'
import { formatDurationRu, formatTrackCountRu, useRadioPalette } from './RadioView'
import { getOfflineTrackKey, useStore } from './store'

const ALBUM_PROMPT_PRESETS = [
  'Ночной синтвейв и киберпанк для кодинга',
  'Летний инди-рок в дорогу на закате',
  'Энергичный фонк и трэп для тренировки',
  'Уютный lo-fi, соул и R&B на дождливый вечер',
  'Лучший альтернативный рок 2000-х',
  'Атмосферная электроника без вокала для фокуса'
] as const

export function DjAlbumCover({
  covers,
  title,
  size = 'lg'
}: {
  covers: string[]
  title: string
  size?: 'lg' | 'sm'
}) {
  const unique = covers.filter(Boolean).slice(0, 4)
  const isLg = size === 'lg'

  if (unique.length >= 4) {
    return (
      <div
        className={`relative overflow-hidden grid grid-cols-2 grid-rows-2 bg-zinc-900 shrink-0 ${
          isLg
            ? 'w-48 h-48 sm:w-56 sm:h-56 rounded-2xl shadow-[0_22px_50px_rgba(0,0,0,0.62)] ring-1 ring-white/20'
            : 'w-14 h-14 rounded-xl shadow-md ring-1 ring-white/15'
        }`}
      >
        {unique.map((src, i) => (
          <Cover key={`${src}-${i}`} src={src} className="w-full h-full" />
        ))}
        {isLg && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-md border border-white/15 text-[10px] font-black uppercase tracking-[0.18em] text-[#00F5D4] flex items-center gap-1">
            <Sparkles size={10} /> DJ ALBUM
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br from-emerald-500/30 via-zinc-900 to-cyan-500/30 shrink-0 ${
        isLg
          ? 'w-48 h-48 sm:w-56 sm:h-56 rounded-2xl shadow-[0_22px_50px_rgba(0,0,0,0.62)] ring-1 ring-white/20'
          : 'w-14 h-14 rounded-xl shadow-md ring-1 ring-white/15'
      }`}
    >
      {unique[0] ? (
        <Cover src={unique[0]} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#00F5D4] p-3 text-center">
          <Disc3 size={isLg ? 48 : 22} className="opacity-85" />
          {isLg && <span className="text-xs font-bold text-white/80 line-clamp-2">{title}</span>}
        </div>
      )}
      {isLg && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-md border border-white/15 text-[10px] font-black uppercase tracking-[0.18em] text-[#00F5D4] flex items-center gap-1">
          <Sparkles size={10} /> DJ ALBUM
        </div>
      )}
    </div>
  )
}

const DjAlbumTrackRow = memo(function DjAlbumTrackRow({
  track,
  index,
  onPlay
}: {
  track: Track
  index: number
  onPlay: () => void
}) {
  const offlineKey = getOfflineTrackKey(track)
  const active = useStore((s) => s.current?.id === track.id)
  const isPlayingActive = useStore((s) => s.current?.id === track.id && s.playing)
  const isLiked = useStore((s) => s.liked.has(track.id))
  const isCached = useStore(
    (s) => track.source === 'local' || s.cached.has(track.id) || s.offlineKeys.has(offlineKey)
  )
  const isDownloading = useStore(
    (s) =>
      s.downloading.has(track.id) ||
      Boolean(s.downloadProgress && !s.downloadProgress.finished && s.downloadProgress.currentTrackId === track.id)
  )
  const fb = useStore((s) => s.fallbacks[track.id])
  const toggle = useStore((s) => s.toggle)
  const toggleLike = useStore((s) => s.toggleLike)
  const download = useStore((s) => s.download)
  const [menuAnchor, setMenuAnchor] = useState<TrackMenuAnchor | null>(null)

  return (
    <>
      <div
        onDoubleClick={onPlay}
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
        className={`track-row-opt group grid grid-cols-[2.25rem_minmax(0,1.7fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.7fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 py-2 rounded-xl transition-colors border ${
          active
            ? 'bg-white/[0.08] border-[#00F5D4]/30 shadow-[0_0_20px_rgba(0,245,212,0.08)]'
            : 'border-transparent hover:bg-white/[0.05]'
        }`}
      >
        <button
          type="button"
          onClick={() => (active ? toggle() : onPlay())}
          className="w-8 h-8 flex items-center justify-center text-zinc-400 active:scale-95 transition-transform"
          title={active && isPlayingActive ? 'Пауза' : 'Воспроизвести'}
        >
          {active ? (
            <>
              <span className="group-hover:hidden">
                <PlayingBars playing={isPlayingActive} />
              </span>
              <span className="hidden group-hover:inline-flex text-accent">
                {isPlayingActive ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
              </span>
            </>
          ) : (
            <>
              <span className="text-xs font-semibold tabular-nums text-zinc-400 group-hover:hidden">{index + 1}</span>
              <Play size={15} className="hidden group-hover:inline-block text-white ml-0.5" />
            </>
          )}
        </button>

        <div className="flex items-center gap-3 min-w-0">
          <Cover src={track.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`truncate font-semibold text-sm ${active ? 'text-accent' : 'text-white'}`}>
                {track.title}
              </span>
              {track.explicit && (
                <span
                  title="Explicit"
                  className="inline-flex items-center justify-center w-4 h-4 rounded bg-white/18 text-zinc-200 text-[9.5px] font-black leading-none shrink-0"
                >
                  E
                </span>
              )}
              <SourceBadge source={track.source} compact />
              {fb && (
                <span
                  title={`Анти-блок: ${fb.via}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  <ArrowLeftRight size={10} />
                </span>
              )}
            </div>
            <div className="truncate text-xs text-zinc-400 mt-0.5">
              <ArtistNameLinks artist={track.artist} artistId={track.source === 'deezer' ? track.artistId : undefined} />
            </div>
          </div>
        </div>

        <div className="hidden md:block truncate text-xs text-zinc-400" title={track.album}>
          {track.album || '—'}
        </div>

        <div className="flex items-center gap-2 text-zinc-400">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              void toggleLike(track)
            }}
            title={isLiked ? 'Убрать из избранного' : 'Добавить в избранное'}
            className="active:scale-95 transition-transform"
          >
            <Heart
              size={16}
              className={isLiked ? 'fill-accent text-accent' : 'opacity-0 group-hover:opacity-100 hover:text-white'}
            />
          </button>

          {track.source !== 'local' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                if (!isCached && !isDownloading) void download(track)
              }}
              className="active:scale-95 transition-transform"
              title={
                isDownloading
                  ? 'Скачивается…'
                  : isCached
                    ? 'Доступно офлайн'
                    : 'Скачать для офлайна'
              }
            >
              {isDownloading ? (
                <Loader2 size={15} className="animate-spin text-[#00F5D4]" />
              ) : isCached ? (
                <CheckCircle2 size={15} className="text-accent" />
              ) : (
                <Download size={15} className="opacity-0 group-hover:opacity-100 hover:text-[#00F5D4] transition-all" />
              )}
            </button>
          )}

          <button
            type="button"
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
            <MoreHorizontal size={15} />
          </button>
        </div>

        <div className="text-right text-xs text-zinc-400 tabular-nums">{fmt(track.duration)}</div>
      </div>

      {menuAnchor && <TrackContextMenu track={track} anchor={menuAnchor} onClose={() => setMenuAnchor(null)} />}
    </>
  )
})

export function DjAlbumView() {
  const {
    activeDjAlbum,
    djAlbumLoading,
    djAlbumPromptHint,
    playingDjAlbumId,
    playing,
    playDjAlbum,
    saveDjAlbumToLibrary,
    generateDjAlbum,
    setDjAlbumModalOpen,
    openLocalPlaylist,
    localPlaylists,
    toggle,
    goBack,
    setView
  } = useStore(
    useShallow((s) => ({
      activeDjAlbum: s.activeDjAlbum,
      djAlbumLoading: s.djAlbumLoading,
      djAlbumPromptHint: s.djAlbumPromptHint,
      playingDjAlbumId: s.playingDjAlbumId,
      playing: s.playing,
      playDjAlbum: s.playDjAlbum,
      saveDjAlbumToLibrary: s.saveDjAlbumToLibrary,
      generateDjAlbum: s.generateDjAlbum,
      setDjAlbumModalOpen: s.setDjAlbumModalOpen,
      openLocalPlaylist: s.openLocalPlaylist,
      localPlaylists: s.localPlaylists,
      toggle: s.toggle,
      goBack: s.goBack,
      setView: s.setView
    }))
  )

  const [saving, setSaving] = useState(false)
  const palette = useRadioPalette(activeDjAlbum?.cover, activeDjAlbum?.title || 'dj-album')

  if (djAlbumLoading && !activeDjAlbum) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-center gap-4">
        <span className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#1DB954]/20 to-[#00F5D4]/20 border border-[#00F5D4]/35 text-[#00F5D4] flex items-center justify-center shadow-[0_0_32px_rgba(0,245,212,0.22)]">
          <Loader2 size={30} className="animate-spin" />
        </span>
        <div className="max-w-md">
          <h1 className="text-xl font-extrabold text-white">Агент Волна собирает ваш альбом…</h1>
          <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
            {djAlbumPromptHint
              ? `Подбираю 12–20 реальных треков по теме «${djAlbumPromptHint}», проверяю наличие в каталоге и убираю повторы.`
              : 'Подбираю треки, проверяю совпадения в каталоге и собираю полноценный плейлист.'}
          </p>
        </div>
      </div>
    )
  }

  if (!activeDjAlbum) {
    return (
      <div className="py-16 flex flex-col items-center justify-center text-center gap-3 text-zinc-400">
        <Disc3 size={40} className="text-[#00F5D4]" />
        <div className="text-lg font-bold text-white">DJ-альбом пока не создан</div>
        <p className="text-xs max-w-sm">
          Опишите настроение или жанр — Агент Волна соберёт готовый альбом из 12–20 реальных треков с обложкой и описанием.
        </p>
        <button
          type="button"
          onClick={() => setDjAlbumModalOpen(true)}
          className="mt-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black text-xs font-extrabold active:scale-95 transition-all shadow-lg flex items-center gap-1.5"
        >
          <Sparkles size={14} /> Создать DJ-альбом
        </button>
      </div>
    )
  }

  const isPlayingThis = playingDjAlbumId === activeDjAlbum.id
  const savedPlaylist =
    activeDjAlbum.savedPlaylistId != null
      ? localPlaylists.find((p) => p.id === activeDjAlbum.savedPlaylistId) ?? null
      : null
  const isSaved = Boolean(savedPlaylist || activeDjAlbum.savedPlaylistId != null)

  const handleMainPlay = (): void => {
    if (!activeDjAlbum.tracks.length) return
    if (isPlayingThis) {
      toggle()
      return
    }
    playDjAlbum(activeDjAlbum, 0, false)
  }

  const handleSave = async (): Promise<void> => {
    if (saving) return
    if (savedPlaylist) {
      void openLocalPlaylist(savedPlaylist)
      return
    }
    setSaving(true)
    try {
      await saveDjAlbumToLibrary(activeDjAlbum)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      <section className="relative rounded-3xl overflow-hidden border border-white/10 shadow-2xl bg-zinc-950/55 backdrop-blur-2xl">
        <div
          className="pointer-events-none absolute inset-0 transition-all duration-700"
          style={{
            background: `linear-gradient(180deg, ${palette.headerTop} 0%, ${palette.headerMid} 58%, rgba(9,9,11,0.12) 100%)`
          }}
        />
        <div
          className="pointer-events-none absolute -top-24 -left-16 w-80 h-80 rounded-full blur-[110px] opacity-55 transition-all duration-700"
          style={{ background: palette.accentGlow }}
        />

        <div className="relative z-10 p-6 sm:p-7 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                goBack()
                if (useStore.getState().view === 'dj-album') setView('home')
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/35 hover:bg-black/55 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white active:scale-95 transition-all"
            >
              <ArrowLeft size={14} /> Назад
            </button>

            <div className="flex items-center gap-2">
              {djAlbumLoading && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/45 border border-[#00F5D4]/35 text-[11px] font-semibold text-[#00F5D4]">
                  <Loader2 size={12} className="animate-spin" />
                  Обновляем подборку…
                </span>
              )}
              <button
                type="button"
                onClick={() => setDjAlbumModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/16 border border-white/15 text-xs font-semibold text-white active:scale-95 transition-all"
              >
                <Sparkles size={13} className="text-[#00F5D4]" /> Новый DJ-альбом
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6">
            <DjAlbumCover
              covers={activeDjAlbum.sideCovers.length ? activeDjAlbum.sideCovers : [activeDjAlbum.cover]}
              title={activeDjAlbum.title}
              size="lg"
            />

            <div className="min-w-0 flex-1 flex flex-col gap-2">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/15 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#00F5D4]">
                <Sparkles size={12} />
                <span>AI-альбом Волны</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-[1.06] drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)] break-words">
                {activeDjAlbum.title}
              </h1>

              {activeDjAlbum.description && (
                <p className="text-sm text-zinc-200/90 leading-relaxed max-w-2xl">{activeDjAlbum.description}</p>
              )}

              <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-300/90 font-medium mt-0.5 tabular-nums">
                <span className="font-bold text-white">Агент Волна</span>
                <span>•</span>
                <span>{formatTrackCountRu(activeDjAlbum.tracks.length)}</span>
                {activeDjAlbum.totalDurationSec > 0 && (
                  <>
                    <span>•</span>
                    <span>{formatDurationRu(activeDjAlbum.totalDurationSec)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-white/10">
            <button
              type="button"
              disabled={!activeDjAlbum.tracks.length}
              onClick={handleMainPlay}
              className="h-12 px-6 rounded-full bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black font-extrabold text-sm flex items-center gap-2 shadow-[0_10px_28px_rgba(29,185,84,0.42)] hover:scale-[1.03] active:scale-95 transition-all"
            >
              {isPlayingThis && playing ? (
                <>
                  <Pause size={18} className="fill-black" /> Пауза
                </>
              ) : (
                <>
                  <Play size={18} className="fill-black ml-0.5" /> Слушать
                </>
              )}
            </button>

            <button
              type="button"
              disabled={activeDjAlbum.tracks.length < 2}
              onClick={() => playDjAlbum(activeDjAlbum, 0, true)}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-white/16 disabled:opacity-40 border border-white/15 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md"
              title="Перемешать треки альбома"
            >
              <Shuffle size={15} className="text-[#00F5D4]" /> Перемешать
            </button>

            <button
              type="button"
              disabled={saving || !activeDjAlbum.tracks.length}
              onClick={() => void handleSave()}
              className={`h-11 px-5 rounded-full border font-bold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md disabled:opacity-45 ${
                isSaved
                  ? 'bg-[#1DB954]/20 hover:bg-[#1DB954]/30 border-[#1DB954]/45 text-[#1ED760]'
                  : 'bg-white/10 hover:bg-white/20 border-white/20 text-white'
              }`}
            >
              {saving ? (
                <Loader2 size={15} className="animate-spin" />
              ) : isSaved ? (
                <Check size={15} />
              ) : (
                <ListPlus size={15} />
              )}
              <span>{isSaved ? 'Сохранено в медиатеке' : 'Сохранить в медиатеку'}</span>
            </button>

            {activeDjAlbum.prompt && (
              <button
                type="button"
                disabled={djAlbumLoading}
                onClick={() => void generateDjAlbum(activeDjAlbum.prompt)}
                className="h-11 px-4 rounded-full bg-white/8 hover:bg-white/15 disabled:opacity-40 border border-white/12 text-zinc-200 hover:text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all"
                title="Сгенерировать новый вариант альбома по этому же описанию"
              >
                <RefreshCw size={14} className={djAlbumLoading ? 'animate-spin text-[#00F5D4]' : ''} />
                <span>Пересобрать</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Full Tracklist */}
      <section className="rounded-2xl bg-zinc-900/40 backdrop-blur-xl border border-white/10 p-3 sm:p-4 shadow-xl">
        <div className="grid grid-cols-[2.25rem_minmax(0,1.7fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.7fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 pb-2.5 mb-2 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
          <div className="text-center">#</div>
          <div>Название</div>
          <div className="hidden md:block">Альбом</div>
          <div className="sr-only">Действия</div>
          <div className="flex justify-end pr-0.5">
            <Clock size={13} />
          </div>
        </div>

        {activeDjAlbum.tracks.length === 0 ? (
          <div className="py-10 text-center text-sm text-zinc-400">
            <Music2 size={28} className="mx-auto mb-2 text-zinc-500" />
            В альбоме пока нет треков.
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {activeDjAlbum.tracks.map((tr, idx) => (
              <DjAlbumTrackRow
                key={`${tr.id}-${idx}`}
                track={tr}
                index={idx}
                onPlay={() => playDjAlbum(activeDjAlbum, idx, false)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export function CreateDjAlbumModal() {
  const { djAlbumModalOpen, setDjAlbumModalOpen, djAlbumLoading, generateDjAlbum, settings, setView } = useStore(
    useShallow((s) => ({
      djAlbumModalOpen: s.djAlbumModalOpen,
      setDjAlbumModalOpen: s.setDjAlbumModalOpen,
      djAlbumLoading: s.djAlbumLoading,
      generateDjAlbum: s.generateDjAlbum,
      settings: s.settings,
      setView: s.setView
    }))
  )
  const [prompt, setPrompt] = useState('')
  const isDjReady = settings.aiDjProvider === 'wave_builtin' || settings.aiDjHasKey

  useEffect(() => {
    if (!djAlbumModalOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !djAlbumLoading) setDjAlbumModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [djAlbumModalOpen, djAlbumLoading, setDjAlbumModalOpen])

  if (!djAlbumModalOpen) return null

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const clean = prompt.trim()
    if (!clean || djAlbumLoading) return
    setDjAlbumModalOpen(false)
    setPrompt('')
    await generateDjAlbum(clean)
  }

  return createPortal(
    <div
      onClick={() => {
        if (!djAlbumLoading) setDjAlbumModalOpen(false)
      }}
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-lg bg-zinc-900/94 backdrop-blur-2xl border border-white/15 rounded-2xl p-5 shadow-2xl flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#1DB954]/25 to-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] flex items-center justify-center shrink-0">
              <Disc3 size={20} />
            </span>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Создать DJ-альбом</h2>
              <div className="text-[11px] text-zinc-400">
                Агент Волна соберёт готовый альбом из 12–20 реальных треков с обложкой и описанием
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={djAlbumLoading}
            onClick={() => setDjAlbumModalOpen(false)}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white active:scale-95 transition-all"
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        {!isDjReady ? (
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3.5 text-xs text-amber-100 flex flex-col gap-2.5">
            <div>Для создания DJ-альбома включите бесплатный Wave AI или добавьте свой API-ключ в Настройках.</div>
            <button
              type="button"
              onClick={() => {
                setDjAlbumModalOpen(false)
                setView('settings')
              }}
              className="self-start px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-all"
            >
              Открыть Настройки
            </button>
          </div>
        ) : (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1.5">
                Опишите вайб, жанр, эпоху или сценарий
              </label>
              <textarea
                autoFocus
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value.slice(0, 400))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSubmit(e)
                  }
                }}
                placeholder="Например: Мрачный ночной синтвейв для поездки по пустому городу под дождём"
                className="w-full resize-none bg-black/45 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold text-zinc-400">Быстрые идеи:</div>
              <div className="flex flex-wrap gap-1.5">
                {ALBUM_PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPrompt(preset)}
                    className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-[#00F5D4]/15 hover:text-[#00F5D4] border border-white/10 hover:border-[#00F5D4]/35 text-[11px] text-zinc-300 active:scale-95 transition-all text-left"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDjAlbumModalOpen(false)}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 active:scale-95 transition-all"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={!prompt.trim() || djAlbumLoading}
                className="px-5 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black text-xs font-extrabold active:scale-95 transition-all shadow-[0_6px_20px_rgba(29,185,84,0.38)] flex items-center gap-1.5"
              >
                <Sparkles size={14} />
                Собрать DJ-альбом
              </button>
            </div>
          </>
        )}
      </form>
    </div>,
    document.body
  )
}
