import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Download,
  Heart,
  Loader2,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Radio,
  Shuffle,
  UserCheck,
  UserPlus
} from 'lucide-react'
import type { ArtistSummary, Track } from '../../shared/types'
import { fmt } from './audio'
import {
  ArtistNameLinks,
  Cover,
  PlayingBars,
  SourceBadge,
  TrackContextMenu,
  type TrackMenuAnchor
} from './components'
import { useRadioPalette } from './RadioView'
import { getOfflineTrackKey, useStore } from './store'

export function formatFansRu(fans: number): string {
  const n = Math.max(0, Math.round(Number(fans) || 0))
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M слушателей`
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K слушателей`
  }
  if (n > 0) {
    return `${n.toLocaleString('ru-RU')} слушателей`
  }
  return 'Исполнитель'
}

export const ArtistAvatar = memo(function ArtistAvatar({
  src,
  name,
  className = ''
}: {
  src?: string
  name: string
  className?: string
}) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [src])

  return src && !bad ? (
    <img
      src={src}
      alt={name}
      onError={() => setBad(true)}
      className={`rounded-full object-cover bg-zinc-800/80 ${className}`}
      loading="lazy"
      decoding="async"
    />
  ) : (
    <div
      className={`rounded-full bg-gradient-to-br from-zinc-700 to-zinc-900 flex items-center justify-center text-white/80 font-black select-none ${className}`}
    >
      {name ? name.trim().charAt(0).toUpperCase() : <Music2 size={24} />}
    </div>
  )
})

function ArtistMorePopover({
  anchorRect,
  artist,
  topTracks,
  onClose
}: {
  anchorRect: DOMRect
  artist: ArtistSummary
  topTracks: Track[]
  onClose: () => void
}) {
  const { openArtistRadio, likeAll } = useStore(
    useShallow((s) => ({
      openArtistRadio: s.openArtistRadio,
      likeAll: s.likeAll
    }))
  )
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchorRect.left,
    top: anchorRect.bottom + 8,
    ready: false
  })

  useLayoutEffect(() => {
    const el = ref.current
    const w = el?.getBoundingClientRect().width || 256
    const h = el?.getBoundingClientRect().height || 110
    const left = Math.max(12, Math.min(anchorRect.left, window.innerWidth - w - 12))
    const top =
      anchorRect.bottom + 8 + h <= window.innerHeight - 96
        ? anchorRect.bottom + 8
        : Math.max(48, anchorRect.top - h - 8)
    setPos({ left, top, ready: true })
  }, [anchorRect])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
      className="wave-glass-modal fixed z-[60] w-64 rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 p-1.5 shadow-[0_20px_56px_rgba(0,0,0,0.78)] flex flex-col gap-0.5"
    >
      <button
        type="button"
        onClick={() => {
          onClose()
          void openArtistRadio(artist)
        }}
        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#00F5D4]/15 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Radio size={15} className="text-[#00F5D4] shrink-0" />
        <span>Радио по исполнителю</span>
      </button>
      {topTracks.length > 0 && (
        <button
          type="button"
          onClick={() => {
            onClose()
            void likeAll(topTracks)
          }}
          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2.5 active:scale-95 transition-all"
        >
          <Heart size={15} className="text-accent shrink-0" />
          <span>Добавить популярные в избранное</span>
        </button>
      )}
    </div>,
    document.body
  )
}

const ArtistTrackRow = memo(function ArtistTrackRow({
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
        onClick={onPlay}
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
        className={`track-row-opt group cursor-pointer grid grid-cols-[2.25rem_minmax(0,1.7fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.7fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.06] transition-colors ${
          active ? 'bg-white/[0.08] border border-white/10' : 'border border-transparent'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            if (active) toggle()
            else onPlay()
          }}
          className="w-8 h-8 flex items-center justify-center text-zinc-400 active:scale-95 transition-transform"
          title={active ? (isPlayingActive ? 'Пауза' : 'Продолжить') : 'Воспроизвести'}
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
              <span className="text-xs font-medium tabular-nums text-zinc-400 group-hover:hidden">{index + 1}</span>
              <Play size={15} className="hidden group-hover:inline-block text-white ml-0.5" />
            </>
          )}
        </button>

        <div className="flex items-center gap-3 min-w-0">
          <Cover src={track.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`truncate font-semibold text-sm ${active ? 'text-accent' : 'text-white'}`}>
                {track.title}
              </span>
              {track.explicit && (
                <span
                  title="Explicit (оригинал без цензуры)"
                  className="inline-flex items-center justify-center w-4 h-4 rounded bg-white/18 text-zinc-200 text-[9.5px] font-black leading-none shrink-0"
                >
                  E
                </span>
              )}
              <SourceBadge source={track.source} compact />
              {fb && (
                <span
                  title={`Анти-блок: воспроизводится через ${fb.via === 'yandex' ? 'Яндекс Музыку' : fb.via === 'soundcloud' ? 'SoundCloud' : 'yt-dlp'}`}
                  className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-md text-[9.5px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  <ArrowLeftRight size={9} />
                  {fb.via === 'yandex' ? 'Я' : fb.via === 'soundcloud' ? 'SC' : 'YT'}
                </span>
              )}
              {isCached && track.source !== 'local' && (
                <span title="Доступно офлайн" className="inline-flex items-center text-accent shrink-0">
                  <CheckCircle2 size={12} />
                </span>
              )}
            </div>
            <div className="truncate text-xs text-zinc-400 mt-0.5">
              <ArtistNameLinks artist={track.artist} artistId={track.source === 'deezer' ? track.artistId : undefined} />
            </div>
          </div>
        </div>

        <div className="hidden md:block truncate text-xs text-zinc-400" title={track.album || ''}>
          {track.album || '—'}
        </div>

        <div className="flex items-center gap-2 text-zinc-400" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => void toggleLike(track)}
            title="Лайк"
            className="active:scale-95 transition-transform"
          >
            <Heart
              size={16}
              className={
                isLiked
                  ? 'fill-accent text-accent'
                  : 'opacity-0 group-hover:opacity-100 hover:text-white'
              }
            />
          </button>

          {track.source !== 'local' && (
            <button
              type="button"
              onClick={() => {
                if (!isCached && !isDownloading) void download(track)
              }}
              className="active:scale-95 transition-transform"
              title={
                isDownloading
                  ? 'Скачивается…'
                  : isCached
                    ? 'Сохранено для офлайна'
                    : 'Скачать трек для офлайна'
              }
            >
              {isDownloading ? (
                <Loader2 size={15} className="animate-spin text-[#00F5D4]" />
              ) : isCached ? (
                <CheckCircle2 size={15} className="text-accent" />
              ) : (
                <Download
                  size={15}
                  className="opacity-0 group-hover:opacity-100 hover:text-[#00F5D4] transition-all"
                />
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

export function ArtistView() {
  const {
    activeArtist,
    activeArtistHint,
    activeArtistLoading,
    activeArtistLoadingMore,
    activeArtistLoadMoreFailed,
    followedArtists,
    playingArtistId,
    playing,
    playArtistTracks,
    toggleFollowArtist,
    openArtistPage,
    loadMoreArtistTracks,
    openArtistRadio,
    toggle,
    setView
  } = useStore(
    useShallow((s) => ({
      activeArtist: s.activeArtist,
      activeArtistHint: s.activeArtistHint,
      activeArtistLoading: s.activeArtistLoading,
      activeArtistLoadingMore: s.activeArtistLoadingMore,
      activeArtistLoadMoreFailed: s.activeArtistLoadMoreFailed,
      followedArtists: s.followedArtists,
      playingArtistId: s.playingArtistId,
      playing: s.playing,
      playArtistTracks: s.playArtistTracks,
      toggleFollowArtist: s.toggleFollowArtist,
      openArtistPage: s.openArtistPage,
      loadMoreArtistTracks: s.loadMoreArtistTracks,
      openArtistRadio: s.openArtistRadio,
      toggle: s.toggle,
      setView: s.setView
    }))
  )
  const [moreRect, setMoreRect] = useState<DOMRect | null>(null)
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null)

  const artist: ArtistSummary | null = activeArtist?.artist ?? (activeArtistHint
    ? {
        id: activeArtistHint.artistId || 0,
        name: activeArtistHint.artistName,
        picture: activeArtistHint.picture || '',
        fans: activeArtistHint.fans || 0
      }
    : null)

  const palette = useRadioPalette(artist?.picture, artist?.name || 'artist')

  useEffect(() => {
    setMoreRect(null)
  }, [artist?.id, artist?.name])

  const hasMoreTracks = Boolean(activeArtist?.hasMore)

  // Passive scroll-triggered pagination (zero intervals / zero idle CPU)
  useEffect(() => {
    const el = loadMoreSentinelRef.current
    if (!el || !hasMoreTracks || activeArtistLoading || activeArtistLoadingMore || activeArtistLoadMoreFailed) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreArtistTracks()
        }
      },
      { rootMargin: '240px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMoreTracks, activeArtistLoading, activeArtistLoadingMore, activeArtistLoadMoreFailed, loadMoreArtistTracks, activeArtist?.topTracks.length])

  if (!artist) {
    return (
      <div className="py-16 flex flex-col items-center justify-center text-center gap-3 text-zinc-400">
        <Music2 size={36} className="text-[#00F5D4]" />
        <div className="text-lg font-bold text-white">Исполнитель не выбран</div>
        <p className="text-xs max-w-sm">Нажмите на имя любого артиста в поиске, плеере или списке треков.</p>
        <button
          type="button"
          onClick={() => setView('search')}
          className="mt-2 px-5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white active:scale-95 transition-all"
        >
          Перейти к поиску
        </button>
      </div>
    )
  }

  const topTracks = activeArtist?.topTracks ?? []
  const relatedArtists = activeArtist?.relatedArtists ?? []
  const localTracksCount = activeArtist?.localTracksCount ?? 0
  const normArtistName = artist.name.trim().toLowerCase()
  const isFollowed = followedArtists.some(
    (a) =>
      (artist.id > 0 && (a.deezerId === artist.id || a.id === String(artist.id))) ||
      (normArtistName !== '' && a.name.trim().toLowerCase() === normArtistName)
  )
  const isPlayingThisArtist = Boolean(artist.id > 0 && playingArtistId === artist.id)

  const handleMainPlay = (): void => {
    if (!topTracks.length) return
    if (isPlayingThisArtist) {
      toggle()
      return
    }
    playArtistTracks(artist.id, topTracks, 0, false)
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      {/* Artist Hero Header with avatar-extracted gradient fading into Dark Glassmorphism */}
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
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setView('home')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/35 hover:bg-black/55 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white active:scale-95 transition-all"
            >
              <ArrowLeft size={14} /> Назад
            </button>

            {activeArtistLoading && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/40 border border-[#00F5D4]/30 text-[11px] font-semibold text-[#00F5D4]">
                <Loader2 size={12} className="animate-spin" />
                Загружаем треки артиста…
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6">
            <ArtistAvatar
              src={artist.picture}
              name={artist.name}
              className="w-44 h-44 sm:w-52 sm:h-52 shadow-[0_22px_54px_rgba(0,0,0,0.62)] ring-2 ring-white/20 shrink-0 text-5xl"
            />

            <div className="min-w-0 flex-1 flex flex-col gap-2">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/15 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#00F5D4]">
                <BadgeCheck size={13} />
                <span>Исполнитель</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-[1.06] drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)] break-words">
                {artist.name}
              </h1>

              <div className="text-sm text-zinc-200/90 font-medium mt-0.5 tabular-nums">
                {artist.fans > 0 ? formatFansRu(artist.fans) : 'Популярные треки из каталога Deezer'}
              </div>
            </div>
          </div>

          {/* Action Bar: Play/Pause, Shuffle, Follow/Following capsule, More (...) -> Artist Radio */}
          <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-white/10">
            <button
              type="button"
              disabled={!topTracks.length}
              onClick={handleMainPlay}
              className="h-12 px-6 rounded-full bg-accent hover:bg-[#1ed760] disabled:opacity-45 text-black font-extrabold text-sm flex items-center gap-2 shadow-[0_10px_28px_rgba(30,215,96,0.42)] hover:scale-[1.03] active:scale-95 transition-all"
            >
              {isPlayingThisArtist && playing ? (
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
              disabled={topTracks.length < 2}
              onClick={() => playArtistTracks(artist.id, topTracks, 0, true)}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-white/16 disabled:opacity-40 border border-white/15 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md"
              title="Перемешать популярные треки исполнителя"
            >
              <Shuffle size={15} className="text-[#00F5D4]" /> Перемешать
            </button>

            <button
              type="button"
              disabled={!artist.name.trim()}
              onClick={() => void toggleFollowArtist(artist)}
              className={`h-11 px-5 rounded-full border font-bold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md disabled:opacity-40 ${
                isFollowed
                  ? 'bg-[#00F5D4]/15 hover:bg-rose-500/20 border-[#00F5D4]/45 hover:border-rose-400/45 text-[#00F5D4] hover:text-rose-200'
                  : 'bg-white/10 hover:bg-white/20 border-white/25 text-white'
              }`}
            >
              {isFollowed ? <UserCheck size={15} /> : <UserPlus size={15} />}
              <span>{isFollowed ? 'Вы подписаны' : 'Подписаться'}</span>
            </button>

            <button
              type="button"
              disabled={artist.id <= 0 && !topTracks.length}
              onClick={() => void openArtistRadio(artist)}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-[#00F5D4]/18 disabled:opacity-40 border border-white/15 hover:border-[#00F5D4]/40 text-white hover:text-[#00F5D4] font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md"
              title="Запустить радио по исполнителю"
            >
              <Radio size={15} className="text-[#00F5D4]" /> Радио
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (moreRect) setMoreRect(null)
                else setMoreRect(e.currentTarget.getBoundingClientRect())
              }}
              className={`w-11 h-11 rounded-full border flex items-center justify-center active:scale-95 transition-all backdrop-blur-md ${
                moreRect
                  ? 'bg-white/20 border-white/30 text-white'
                  : 'bg-white/10 hover:bg-white/16 border-white/15 text-zinc-200 hover:text-white'
              }`}
              title="Ещё действия (Радио по исполнителю)"
            >
              <MoreHorizontal size={18} />
            </button>
          </div>
        </div>
      </section>

      {moreRect && (
        <ArtistMorePopover
          anchorRect={moreRect}
          artist={artist}
          topTracks={topTracks}
          onClose={() => setMoreRect(null)}
        />
      )}

      {/* Full Discography Tracks Table */}
      <section className="rounded-2xl bg-zinc-900/40 backdrop-blur-xl border border-white/10 p-3 sm:p-4 shadow-xl">
        <div className="flex items-center justify-between gap-2 px-3 pb-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-white">Все треки</h2>
            {localTracksCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#00F5D4]/12 border border-[#00F5D4]/30 text-[11px] font-semibold text-[#00F5D4]">
                из медиатеки: {localTracksCount}
              </span>
            )}
          </div>
          {topTracks.length > 0 && (
            <span className="text-xs text-zinc-400 tabular-nums">
              {topTracks.length} треков{hasMoreTracks ? '+' : ''}
            </span>
          )}
        </div>

        <div className="grid grid-cols-[2.25rem_minmax(0,1.7fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.7fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 pb-2.5 mb-2 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
          <div className="text-center">#</div>
          <div>Название</div>
          <div className="hidden md:block">Альбом</div>
          <div className="sr-only">Действия</div>
          <div className="flex justify-end pr-0.5">
            <Clock size={13} />
          </div>
        </div>

        {activeArtistLoading && topTracks.length === 0 ? (
          <div className="flex flex-col gap-2 py-2">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 rounded-xl bg-white/[0.04] border border-white/[0.04] animate-pulse flex items-center gap-3 px-3"
              >
                <div className="w-6 h-4 rounded bg-white/10" />
                <div className="w-10 h-10 rounded-lg bg-white/10 shrink-0" />
                <div className="flex-1 flex flex-col gap-1.5">
                  <div className="h-3.5 w-48 max-w-[60%] rounded bg-white/10" />
                  <div className="h-2.5 w-32 max-w-[40%] rounded bg-white/5" />
                </div>
                <div className="w-10 h-3 rounded bg-white/10" />
              </div>
            ))}
          </div>
        ) : topTracks.length === 0 ? (
          <div className="py-12 text-center text-sm text-zinc-400">
            Треки для «{artist.name}» не найдены.
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-0.5">
              {topTracks.map((tr, idx) => (
                <ArtistTrackRow
                  key={`${tr.id}-${idx}`}
                  track={tr}
                  index={idx}
                  onPlay={() => playArtistTracks(artist.id, topTracks, idx, false)}
                />
              ))}
            </div>

            {hasMoreTracks && (
              <div ref={loadMoreSentinelRef} className="px-3 pt-4 pb-1 flex items-center justify-center">
                <button
                  type="button"
                  disabled={activeArtistLoadingMore}
                  onClick={() => void loadMoreArtistTracks()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 hover:border-[#00F5D4]/40 text-xs font-bold text-white active:scale-95 transition-all disabled:opacity-60"
                >
                  {activeArtistLoadingMore ? (
                    <>
                      <Loader2 size={14} className="animate-spin text-[#00F5D4]" />
                      Загружаем ещё треки…
                    </>
                  ) : (
                    <>Загрузить ещё</>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Related Artists row */}
      {relatedArtists.length > 0 && (
        <section>
          <h2 className="text-xl font-bold tracking-tight text-white mb-3.5">Похожие исполнители</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3.5">
            {relatedArtists.slice(0, 8).map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() =>
                  void openArtistPage({
                    artistId: rel.id,
                    artistName: rel.name,
                    picture: rel.picture,
                    fans: rel.fans
                  })
                }
                className="group rounded-2xl bg-zinc-900/50 hover:bg-zinc-800/65 backdrop-blur-xl border border-white/10 hover:border-white/20 p-3.5 flex flex-col items-center text-center gap-2.5 active:scale-[0.98] transition-all shadow-lg"
              >
                <ArtistAvatar
                  src={rel.picture}
                  name={rel.name}
                  className="w-28 h-28 shadow-xl ring-1 ring-white/15 group-hover:scale-[1.03] transition-transform text-2xl"
                />
                <div className="min-w-0 w-full">
                  <div className="font-bold text-sm text-white group-hover:text-[#00F5D4] truncate transition-colors">
                    {rel.name}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {rel.fans > 0 ? formatFansRu(rel.fans) : 'Исполнитель'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
