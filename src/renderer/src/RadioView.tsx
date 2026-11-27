import { memo, useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Heart,
  ListPlus,
  Loader2,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Shuffle
} from 'lucide-react'
import type { Track, TrackRadioStation } from '../../shared/types'
import { extractAmbientColors } from './ambient'
import { fmt } from './audio'
import {
  ArtistNameLinks,
  Cover,
  PlayingBars,
  SourceBadge,
  TrackContextMenu,
  type TrackMenuAnchor
} from './components'
import { getOfflineTrackKey, useStore } from './store'

export interface RadioPalette {
  headerTop: string
  headerMid: string
  collageStart: string
  collageMid: string
  collageEnd: string
  accentGlow: string
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [160, 70, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [Math.round(h * 60), Math.round(s * 100), Math.round(l * 100)]
}

function parseColorHue(color: string, fallbackSeed: string): number {
  const rgba = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(color)
  if (rgba) {
    const [h, s] = rgbToHsl(Number(rgba[1]), Number(rgba[2]), Number(rgba[3]))
    if (s >= 12) return h
  }
  const hsla = /hsla?\(\s*([\d.]+)/i.exec(color)
  if (hsla) return Math.round(Number(hsla[1])) % 360

  let hash = 0
  for (let i = 0; i < fallbackSeed.length; i++) hash = (hash * 31 + fallbackSeed.charCodeAt(i)) >>> 0
  return hash % 360
}

function buildPaletteFromAmbient(ambient: [string, string], seedText: string): RadioPalette {
  const h1 = parseColorHue(ambient[0], seedText)
  const h2 = (h1 + 26) % 360
  const h3 = (h1 + 54) % 360
  return {
    headerTop: `hsla(${h1}, 76%, 48%, 0.56)`,
    headerMid: `hsla(${h2}, 72%, 34%, 0.24)`,
    collageStart: `hsl(${h1}, 88%, 78%)`,
    collageMid: `hsl(${h2}, 90%, 66%)`,
    collageEnd: `hsl(${h3}, 82%, 58%)`,
    accentGlow: `hsla(${h1}, 92%, 68%, 0.55)`
  }
}

export function useRadioPalette(coverUrl?: string, seedText = ''): RadioPalette {
  const [palette, setPalette] = useState<RadioPalette>(() =>
    buildPaletteFromAmbient(['rgba(29, 185, 84, 0.55)', 'rgba(0, 245, 212, 0.42)'], seedText)
  )

  useEffect(() => {
    let alive = true
    void extractAmbientColors(coverUrl, seedText).then((colors) => {
      if (alive) setPalette(buildPaletteFromAmbient(colors, seedText))
    })
    return () => {
      alive = false
    }
  }, [coverUrl, seedText])

  return palette
}

export function formatTrackCountRu(count: number): string {
  const mod100 = Math.abs(count) % 100
  const mod10 = mod100 % 10
  if (mod100 >= 11 && mod100 <= 19) return `${count} треков`
  if (mod10 === 1) return `${count} трек`
  if (mod10 >= 2 && mod10 <= 4) return `${count} трека`
  return `${count} треков`
}

export function formatDurationRu(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec || 0))
  const totalMin = Math.max(1, Math.round(safe / 60))
  const hours = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  if (hours <= 0) return `${mins} мин`
  return mins > 0 ? `${hours} ч ${mins} мин` : `${hours} ч`
}

function CollageCircle({
  src,
  className,
  fallbackLabel
}: {
  src?: string
  className: string
  fallbackLabel?: string
}) {
  const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [src])

  return (
    <div className={`rounded-full overflow-hidden bg-zinc-900/90 flex items-center justify-center ${className}`}>
      {src && !bad ? (
        <img
          src={src}
          alt=""
          onError={() => setBad(true)}
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-950 flex items-center justify-center text-white/70 font-black">
          {fallbackLabel ? (
            <span className="text-xs uppercase">{fallbackLabel.slice(0, 2)}</span>
          ) : (
            <Music2 size={16} />
          )}
        </div>
      )}
    </div>
  )
}

export function RadioCollageCover({
  seedTrack,
  sideCovers = [],
  size = 'lg',
  palette: providedPalette
}: {
  seedTrack: Pick<Track, 'title' | 'artist' | 'cover'>
  sideCovers?: string[]
  size?: 'lg' | 'sm'
  palette?: RadioPalette
}) {
  const autoPalette = useRadioPalette(
    providedPalette ? undefined : seedTrack.cover,
    `${seedTrack.artist}-${seedTrack.title}`
  )
  const pal = providedPalette ?? autoPalette
  const isLg = size === 'lg'

  return (
    <div
      className={`relative overflow-hidden select-none shrink-0 ${
        isLg
          ? 'w-48 h-48 sm:w-56 sm:h-56 rounded-2xl shadow-[0_22px_50px_rgba(0,0,0,0.58)] ring-1 ring-white/25'
          : 'w-16 h-16 rounded-xl shadow-md ring-1 ring-white/20'
      }`}
      style={{
        background: `linear-gradient(135deg, ${pal.collageStart} 0%, ${pal.collageMid} 52%, ${pal.collageEnd} 100%)`
      }}
    >
      {/* Subtle luminous neon highlights + soft concentric radio wave rings */}
      <div
        className="pointer-events-none absolute -top-8 -left-8 w-2/3 h-2/3 rounded-full opacity-55 blur-xl"
        style={{ background: 'rgba(255,255,255,0.65)' }}
      />
      <div
        className="pointer-events-none absolute -bottom-10 -right-8 w-2/3 h-2/3 rounded-full opacity-35 blur-xl"
        style={{ background: 'rgba(0,0,0,0.45)' }}
      />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className={`rounded-full border border-zinc-950/15 ${
            isLg ? 'w-[86%] h-[86%]' : 'w-[90%] h-[90%]'
          }`}
        />
        <div
          className={`absolute rounded-full border border-white/35 ${
            isLg ? 'w-[68%] h-[68%]' : 'w-[70%] h-[70%]'
          }`}
        />
      </div>

      {/* Top corners: Wave Radio mark + RADIO label in top-right */}
      {isLg ? (
        <>
          <div className="absolute top-3 left-3 z-30 flex items-center gap-1 text-zinc-950/80">
            <Radio size={15} strokeWidth={2.5} />
          </div>
          <div className="absolute top-2.5 right-3 z-30 px-2 py-0.5 rounded-md bg-zinc-950/12 backdrop-blur-sm border border-zinc-950/10 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-950">
            RADIO
          </div>
        </>
      ) : (
        <div className="absolute top-1 right-1 z-30 px-1 py-[1px] rounded bg-zinc-950/75 text-[7px] font-black uppercase tracking-[0.12em] text-[#00F5D4] leading-none shadow">
          RADIO
        </div>
      )}

      {/* Three overlapping circles: two smaller flankers + larger central seed track cover */}
      <div
        className={`absolute inset-x-0 flex items-center justify-center ${
          isLg ? 'top-[18%] bottom-[24%]' : 'top-[22%] bottom-[12%]'
        }`}
      >
        <CollageCircle
          src={sideCovers[0]}
          fallbackLabel={seedTrack.artist}
          className={`absolute z-10 ${
            isLg
              ? 'w-[40%] h-[40%] left-[8%] ring-2 ring-white/60 shadow-[0_8px_18px_rgba(0,0,0,0.35)]'
              : 'w-[44%] h-[44%] left-[4%] ring-1 ring-white/65 shadow'
          }`}
        />
        <CollageCircle
          src={sideCovers[1]}
          fallbackLabel={seedTrack.title}
          className={`absolute z-10 ${
            isLg
              ? 'w-[40%] h-[40%] right-[8%] ring-2 ring-white/60 shadow-[0_8px_18px_rgba(0,0,0,0.35)]'
              : 'w-[44%] h-[44%] right-[4%] ring-1 ring-white/65 shadow'
          }`}
        />
        <CollageCircle
          src={seedTrack.cover}
          fallbackLabel={seedTrack.title}
          className={`relative z-20 ${
            isLg
              ? 'w-[54%] h-[54%] ring-[3px] ring-white/90 shadow-[0_14px_30px_rgba(0,0,0,0.48)]'
              : 'w-[58%] h-[58%] ring-2 ring-white/90 shadow-[0_4px_12px_rgba(0,0,0,0.5)]'
          }`}
        />
      </div>

      {/* Bottom track title on large radio collage cover */}
      {isLg && (
        <div className="absolute inset-x-0 bottom-0 z-30 px-3.5 pb-3 pt-5 bg-gradient-to-t from-black/35 via-black/10 to-transparent">
          <div className="font-black text-[15px] leading-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] line-clamp-2">
            {seedTrack.title}
          </div>
        </div>
      )}
    </div>
  )
}

const RadioTrackRow = memo(function RadioTrackRow({
  track,
  index,
  station,
  isSeed,
  onPlay,
  onRemove
}: {
  track: Track
  index: number
  station: TrackRadioStation
  isSeed: boolean
  onPlay: () => void
  onRemove: () => void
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
        className={`track-row-opt group grid grid-cols-[2.25rem_minmax(0,1.6fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.6fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.06] transition-colors ${
          active ? 'bg-white/[0.08] border border-white/10' : 'border border-transparent'
        }`}
      >
        {/* Track # / Play button / PlayingBars */}
        <button
          type="button"
          onClick={() => (active ? toggle() : onPlay())}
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

        {/* Cover + Title + Artist */}
        <div className="flex items-center gap-3 min-w-0">
          <Cover src={track.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`truncate font-semibold text-sm ${active ? 'text-accent' : 'text-white'}`}>
                {track.title}
              </span>
              {isSeed && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 text-[9.5px] font-bold uppercase tracking-wider shrink-0">
                  Основа
                </span>
              )}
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

        {/* Album column */}
        <div className="hidden md:block truncate text-xs text-zinc-400" title={track.album || ''}>
          {track.album || '—'}
        </div>

        {/* Row actions: Like, Offline Download, Remove/Not recommend, Context Menu */}
        <div className="flex items-center gap-2 text-zinc-400">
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

          {!isSeed && station.tracks.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRemove()
              }}
              className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-rose-400 p-1 rounded-lg hover:bg-rose-500/15 active:scale-95 transition-all"
              title="Не рекомендовать и убрать из радио"
            >
              <Ban size={15} />
            </button>
          )}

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

        {/* Duration */}
        <div className="text-right text-xs text-zinc-400 tabular-nums">{fmt(track.duration)}</div>
      </div>

      {menuAnchor && <TrackContextMenu track={track} anchor={menuAnchor} onClose={() => setMenuAnchor(null)} />}
    </>
  )
})

export function RadioView() {
  const {
    activeRadio,
    activeRadioSeed,
    activeRadioLoading,
    recentRadios,
    playingRadio,
    playing,
    social,
    yandex,
    spotify,
    soundcloud,
    openTrackRadio,
    openRecentRadio,
    playRadioStation,
    removeTrackFromActiveRadio,
    saveActiveRadioAsPlaylist,
    toggle,
    setView
  } = useStore(
    useShallow((s) => ({
      activeRadio: s.activeRadio,
      activeRadioSeed: s.activeRadioSeed,
      activeRadioLoading: s.activeRadioLoading,
      recentRadios: s.recentRadios,
      playingRadio: s.playingRadio,
      playing: s.playing,
      social: s.social,
      yandex: s.yandex,
      spotify: s.spotify,
      soundcloud: s.soundcloud,
      openTrackRadio: s.openTrackRadio,
      openRecentRadio: s.openRecentRadio,
      playRadioStation: s.playRadioStation,
      removeTrackFromActiveRadio: s.removeTrackFromActiveRadio,
      saveActiveRadioAsPlaylist: s.saveActiveRadioAsPlaylist,
      toggle: s.toggle,
      setView: s.setView
    }))
  )

  const [savedNotice, setSavedNotice] = useState(false)
  const [savingPl, setSavingPl] = useState(false)

  const seed = activeRadio?.seedTrack ?? activeRadioSeed
  const palette = useRadioPalette(seed?.cover, seed ? `${seed.artist}-${seed.title}` : 'radio')

  useEffect(() => {
    setSavedNotice(false)
  }, [activeRadio?.id, activeRadio?.updatedAt])

  const displayUsername =
    social.profile?.username ||
    yandex.profile?.name ||
    spotify.profile?.name ||
    soundcloud.profile?.name ||
    'вас'

  if (!seed) {
    return (
      <div className="py-12 flex flex-col items-center justify-center text-center gap-4">
        <span className="w-16 h-16 rounded-2xl bg-[#00F5D4]/15 border border-[#00F5D4]/30 text-[#00F5D4] flex items-center justify-center">
          <Radio size={30} />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold text-white">Радио по треку</h1>
          <p className="text-sm text-zinc-400 mt-1 max-w-md">
            Нажмите правой кнопкой мыши (или «три точки») на любой трек и выберите «Перейти к радио по треку», чтобы
            собрать волну похожей музыки.
          </p>
        </div>
        {recentRadios.length > 0 && (
          <div className="w-full max-w-3xl mt-4 text-left">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">Недавние радиостанции</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recentRadios.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => openRecentRadio(st)}
                  className="group flex items-center gap-3 p-2.5 rounded-2xl bg-zinc-900/60 hover:bg-zinc-800/75 border border-white/10 hover:border-white/20 text-left transition-all active:scale-[0.98]"
                >
                  <RadioCollageCover seedTrack={st.seedTrack} sideCovers={st.sideCovers} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm text-white truncate">{st.seedTrack.title} Radio</div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5">{st.seedTrack.artist}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setView('home')}
          className="px-5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-semibold text-white active:scale-95 transition-all"
        >
          На главную
        </button>
      </div>
    )
  }

  const tracks = activeRadio?.tracks ?? []
  const isThisRadioPlaying = Boolean(activeRadio && playingRadio?.id === activeRadio.id)
  const featured = activeRadio?.featuredArtists ?? []
  const subtitleText =
    featured.length > 0
      ? `С участием ${featured.join(', ')} и другими`
      : activeRadioLoading
        ? `Подбираем похожие треки и артистов на основе «${seed.artist}»…`
        : `На основе «${seed.artist} — ${seed.title}» и похожих исполнителей`

  const handleMainPlay = (): void => {
    if (!activeRadio || !activeRadio.tracks.length) return
    if (isThisRadioPlaying) {
      toggle()
      return
    }
    playRadioStation(activeRadio, 0, false)
  }

  const handleSavePlaylist = async (): Promise<void> => {
    if (savingPl || !activeRadio?.tracks.length) return
    setSavingPl(true)
    try {
      const created = await saveActiveRadioAsPlaylist()
      if (created) setSavedNotice(true)
    } finally {
      setSavingPl(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      {/* Spotify-inspired Radio Hero Header with cover-extracted gradient melting into Dark Glassmorphism */}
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

            {activeRadioLoading && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/40 border border-[#00F5D4]/30 text-[11px] font-semibold text-[#00F5D4]">
                <Loader2 size={12} className="animate-spin" />
                Подбираем треки в вайб…
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6">
            <RadioCollageCover
              seedTrack={seed}
              sideCovers={activeRadio?.sideCovers ?? []}
              size="lg"
              palette={palette}
            />

            <div className="min-w-0 flex-1 flex flex-col gap-2">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/15 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#00F5D4]">
                <Radio size={12} />
                <span>{activeRadio?.customTitle ? 'Радио по исполнителю' : 'Радио по треку'}</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-[1.06] drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)] break-words">
                {activeRadio?.customTitle || `${seed.title} Radio`}
              </h1>

              <p className="text-sm sm:text-[15px] text-zinc-200/95 font-medium leading-snug">{subtitleText}</p>

              <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-300/90 mt-1">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <span className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_#1ed760]" />
                  Создано для {displayUsername}
                </span>
                {tracks.length > 0 && (
                  <>
                    <span className="text-zinc-500">•</span>
                    <span className="tabular-nums">
                      {formatTrackCountRu(tracks.length)}, {formatDurationRu(activeRadio?.totalDurationSec ?? 0)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Action Bar: Play/Pause, Shuffle, Save as Playlist, Refresh Selection */}
          <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-white/10">
            <button
              type="button"
              disabled={!activeRadio || !tracks.length}
              onClick={handleMainPlay}
              className="h-12 px-6 rounded-full bg-accent hover:bg-[#1ed760] disabled:opacity-45 text-black font-extrabold text-sm flex items-center gap-2 shadow-[0_10px_28px_rgba(30,215,96,0.42)] hover:scale-[1.03] active:scale-95 transition-all"
            >
              {isThisRadioPlaying && playing ? (
                <>
                  <Pause size={18} className="fill-black" /> Пауза
                </>
              ) : (
                <>
                  <Play size={18} className="fill-black ml-0.5" /> Слушать радио
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!activeRadio || tracks.length < 2}
              onClick={() => activeRadio && playRadioStation(activeRadio, 0, true)}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-white/16 disabled:opacity-40 border border-white/15 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md"
              title="Запустить радио в случайном порядке"
            >
              <Shuffle size={15} className="text-[#00F5D4]" /> Перемешать
            </button>

            <button
              type="button"
              disabled={!activeRadio || !tracks.length || savingPl}
              onClick={() => void handleSavePlaylist()}
              className={`h-11 px-4 rounded-full border font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md disabled:opacity-40 ${
                savedNotice
                  ? 'bg-accent/20 border-accent/45 text-accent'
                  : 'bg-white/10 hover:bg-white/16 border-white/15 text-white'
              }`}
              title="Сохранить эту радио-подборку как обычный плейлист в медиатеке"
            >
              {savingPl ? (
                <Loader2 size={15} className="animate-spin" />
              ) : savedNotice ? (
                <Check size={15} />
              ) : (
                <ListPlus size={15} className="text-accent" />
              )}
              {savedNotice ? 'Сохранено в медиатеку' : 'Сохранить как плейлист'}
            </button>

            <button
              type="button"
              disabled={activeRadioLoading}
              onClick={() => void openTrackRadio(seed, { refresh: true })}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-white/16 disabled:opacity-50 border border-white/15 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-95 transition-all backdrop-blur-md"
              title="Перегенерировать свежую подборку похожих треков"
            >
              <RefreshCw size={15} className={activeRadioLoading ? 'animate-spin text-[#00F5D4]' : 'text-zinc-300'} />
              Обновить подборку
            </button>
          </div>
        </div>
      </section>

      {/* Track Table */}
      <section className="rounded-2xl bg-zinc-900/40 backdrop-blur-xl border border-white/10 p-3 sm:p-4 shadow-xl">
        {/* Table Column Header */}
        <div className="grid grid-cols-[2.25rem_minmax(0,1.6fr)_auto_3.25rem] md:grid-cols-[2.25rem_minmax(0,1.6fr)_minmax(0,1fr)_auto_3.25rem] items-center gap-3 px-3 pb-2.5 mb-2 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
          <div className="text-center">#</div>
          <div>Название</div>
          <div className="hidden md:block">Альбом</div>
          <div className="sr-only">Действия</div>
          <div className="flex justify-end pr-0.5">
            <Clock size={13} />
          </div>
        </div>

        {activeRadioLoading && tracks.length === 0 ? (
          <div className="flex flex-col gap-2 py-2">
            {Array.from({ length: 10 }).map((_, idx) => (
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
        ) : tracks.length === 0 ? (
          <div className="py-12 text-center text-sm text-zinc-400">
            Не удалось подобрать похожие треки — проверьте интернет и нажмите «Обновить подборку».
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {tracks.map((tr, idx) => (
              <RadioTrackRow
                key={`${tr.id}-${idx}`}
                track={tr}
                index={idx}
                station={activeRadio!}
                isSeed={idx === 0}
                onPlay={() => activeRadio && playRadioStation(activeRadio, idx, false)}
                onRemove={() => void removeTrackFromActiveRadio(tr)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
