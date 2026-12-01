import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Ban,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Clock,
  CloudDownload,
  Compass,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  HardDrive,
  Headphones,
  Heart,
  Image as ImageIcon,
  Info,
  KeyRound,
  Library,
  Link2,
  ListMusic,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mic2,
  Moon,
  MoreHorizontal,
  Music2,
  Pause,
  Pencil,
  Play,
  Quote,
  Radio,
  RefreshCw,
  RotateCcw,
  Search as SearchIcon,
  Settings,
  ShieldCheck,
  Shuffle,
  Sliders,
  Snowflake,
  Sparkles,
  Trash2,
  Trees,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap
} from 'lucide-react'
import type {
  AudioQuality,
  AutoGainLevel,
  DiscoveryMode,
  DjFrequency,
  DjKeyTestResult,
  DjLlmProvider,
  DjModelOption,
  DjPersona,
  DjVoice,
  ImportProgress,
  LibraryStats,
  LocalPlaylist,
  LyricsSearchMatch,
  MoodKind,
  PlaylistInfo,
  Pref,
  SearchResult,
  SoundCloudPlaylistItem,
  SpotifyPlaylistItem,
  Track,
  YandexPlaylistItem
} from '../../shared/types'
import { enumerateAudioOutputDevices, fmt } from './audio'
import { ContrastSlider, Cover, PlayingBars, PlaylistCard, SourceBadge, TrackList } from './components'
import { ArtistAvatar, formatFansRu } from './ArtistView'
import { NewYearTreeBackground } from './NewYearEffects'
import { PlaylistContextMenu } from './PlaylistModals'
import { PlaylistTrackSearch, SaveRecommendedButton } from './PlaylistLibrary'
import { RadioCollageCover } from './RadioView'
import { SharedPlaylistsSection } from './socialUi'
import { getCustomBgUrl, getOfflineTrackKey, useStore } from './store'

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-xl font-bold tracking-tight text-white mt-8 mb-3.5">{children}</h2>
)

function PlaylistActionBar({
  title,
  tracks,
  isLikes = false,
  localId,
  onDelete
}: {
  title: string
  tracks: Track[]
  isLikes?: boolean
  localId?: number
  onDelete?: (id: number) => void
}) {
  const {
    playList,
    likeAll,
    cached,
    offlineKeys,
    spotify,
    yandex,
    settings,
    updateSettings,
    downloadProgress,
    downloadPlaylistOffline,
    cancelDownloadPlaylist,
    transferProgress,
    transferPlaylistTo
  } = useStore()
  const dlBusy = Boolean(downloadProgress && !downloadProgress.finished)
  const dlThis = Boolean(dlBusy && downloadProgress?.title === title)
  const trBusy = Boolean(transferProgress && !transferProgress.finished)
  const downloadableTracks = tracks.filter((t) => t.source !== 'local')
  const offlineSavedCount = downloadableTracks.filter(
    (t) => cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t))
  ).length
  const allOffline = downloadableTracks.length > 0 && offlineSavedCount >= downloadableTracks.length

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        {tracks.length > 0 && (
          <>
            <button
              onClick={() => playList(tracks, 0)}
              className="bg-accent text-black font-bold text-sm rounded-full px-5 py-2 flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-transform shadow-[0_6px_20px_rgba(30,215,96,0.35)]"
            >
              <Play size={14} className="fill-black" /> Играть все
            </button>
            <button
              onClick={() => void likeAll(tracks)}
              className="bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-sm rounded-full px-4 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <Heart size={14} className="text-accent" /> Все в избранное
            </button>
            <div
              className={`inline-flex items-center rounded-full border overflow-hidden ${
                allOffline
                  ? 'bg-accent/15 border-accent/35'
                  : 'bg-white/10 border-white/10'
              }`}
            >
              <button
                disabled={dlBusy}
                onClick={() => void downloadPlaylistOffline(tracks, title, settings.yandexQuality)}
                className="hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-sm px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                title="Скачать все треки и обложки в offline_cache для офлайн-прослушивания"
              >
                {dlThis ? (
                  <Loader2 size={14} className="animate-spin text-[#00F5D4]" />
                ) : allOffline ? (
                  <CheckCircle2 size={15} className="text-accent" />
                ) : (
                  <Download size={14} className="text-[#00F5D4]" />
                )}
                {dlThis
                  ? `Скачиваю (${downloadProgress?.done ?? 0}/${downloadProgress?.total ?? tracks.length})…`
                  : allOffline
                    ? 'Сохранено для офлайна'
                    : isLikes
                      ? 'Скачать плейлист для офлайна'
                      : offlineSavedCount > 0
                        ? `Скачать для офлайна (${offlineSavedCount}/${downloadableTracks.length})`
                        : 'Скачать плейлист для офлайна'}
              </button>
              <select
                value={settings.yandexQuality}
                onChange={(e) => void updateSettings({ yandexQuality: e.target.value as AudioQuality })}
                className="bg-black/40 text-xs text-[#00F5D4] font-semibold px-2.5 py-2 outline-none border-l border-white/10 cursor-pointer"
                title="Качество скачивания"
              >
                <option value="320" className="bg-zinc-900">
                  320k
                </option>
                <option value="192" className="bg-zinc-900">
                  192k
                </option>
              </select>
            </div>
            {spotify.connected && (
              <button
                disabled={trBusy}
                onClick={() => void transferPlaylistTo('spotify', title, tracks)}
                className="bg-[#1DB954]/15 hover:bg-[#1DB954]/25 disabled:opacity-50 text-[#1DB954] border border-[#1DB954]/30 font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                title="Перенести этот плейлист в подключённый аккаунт Spotify"
              >
                <ArrowLeftRight size={13} /> В Spotify
              </button>
            )}
            {yandex.connected && (
              <button
                disabled={trBusy}
                onClick={() => void transferPlaylistTo('yandex', title, tracks)}
                className="bg-[#FFCC00]/15 hover:bg-[#FFCC00]/25 disabled:opacity-50 text-[#FFCC00] border border-[#FFCC00]/30 font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                title="Перенести этот плейлист в подключённый аккаунт Яндекс Музыки"
              >
                <ArrowLeftRight size={13} /> В Яндекс
              </button>
            )}
          </>
        )}
        {localId != null && onDelete && (
          <button
            onClick={() => onDelete(localId)}
            className="bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-rose-300 font-semibold text-sm rounded-full px-4 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
          >
            <Trash2 size={14} /> Удалить
          </button>
        )}
      </div>

      {downloadProgress && (!downloadProgress.finished || downloadProgress.title === title) && (
        <div className="bg-black/45 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs mb-2">
            <span className="truncate font-medium text-white">
              {downloadProgress.finished
                ? downloadProgress.cancelled
                  ? `Загрузка отменена: ${downloadProgress.done}/${downloadProgress.total}`
                  : `Офлайн-загрузка завершена: ${downloadProgress.done - downloadProgress.failed} из ${downloadProgress.total}`
                : `Скачиваю: ${downloadProgress.currentTrack ?? downloadProgress.title}`}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[#00F5D4] font-semibold tabular-nums">
                {downloadProgress.done} / {downloadProgress.total}
              </span>
              {!downloadProgress.finished && (
                <button
                  onClick={() => void cancelDownloadPlaylist()}
                  className="text-zinc-400 hover:text-rose-400 active:scale-95 transition-all"
                  title="Отменить загрузку"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] transition-all duration-200"
              style={{
                width: `${downloadProgress.total ? Math.round((downloadProgress.done / downloadProgress.total) * 100) : 0}%`
              }}
            />
          </div>
        </div>
      )}

      {transferProgress && (!transferProgress.finished || transferProgress.title === title) && (
        <div className="bg-black/45 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs mb-2">
            <span className="truncate font-medium text-white">
              {transferProgress.finished
                ? `Перенесено в ${transferProgress.target === 'spotify' ? 'Spotify' : 'Яндекс Музыку'}: ${transferProgress.matched} из ${transferProgress.total}`
                : `Переношу «${transferProgress.title}» в ${transferProgress.target === 'spotify' ? 'Spotify' : 'Яндекс Музыку'}…`}
            </span>
            <span className="text-accent font-semibold tabular-nums shrink-0">
              {transferProgress.done} / {transferProgress.total} (найдено: {transferProgress.matched})
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] transition-all duration-200"
              style={{
                width: `${transferProgress.total ? Math.round((transferProgress.done / transferProgress.total) * 100) : 0}%`
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

const MOODS: { id: MoodKind; title: string; subtitle: string; gradient: string; icon: typeof Headphones }[] = [
  {
    id: 'focus',
    title: 'Для фокуса / Кодинг',
    subtitle: '70–110 BPM · Ambient, Lo-Fi, Instrumental',
    gradient: 'from-cyan-500/20 via-teal-900/35 to-zinc-900/60',
    icon: Headphones
  },
  {
    id: 'gym',
    title: 'Тяжёлый бас / Спортзал',
    subtitle: '120+ BPM · Phonk, Rap, Hard Rock, Bass',
    gradient: 'from-rose-500/20 via-orange-900/35 to-zinc-900/60',
    icon: Flame
  },
  {
    id: 'chill',
    title: 'Ночной чилл',
    subtitle: '65–105 BPM · R&B, Soul, Chillhop, Indie',
    gradient: 'from-indigo-500/20 via-purple-900/35 to-zinc-900/60',
    icon: Moon
  }
]

export function HomeView() {
  const [filter, setFilter] = useState<'all' | 'music' | 'radio' | 'playlists'>('all')
  const [chart, setChart] = useState<Track[]>([])
  const [lists, setLists] = useState<PlaylistInfo[]>([])
  const [hist, setHist] = useState<Track[]>([])
  const [plTracks, setPlTracks] = useState<{ id?: number; title: string; tracks: Track[] } | null>(null)
  const [playlistMenu, setPlaylistMenu] = useState<{ playlist: LocalPlaylist; x: number; y: number } | null>(null)
  const {
    current,
    notify,
    startMoodMix,
    playList,
    localPlaylists,
    openLocalPlaylist,
    followedArtists,
    openArtistPage,
    playFollowedArtist,
    recentRadios,
    openTrackRadio,
    openRecentRadio,
    playRadioStation,
    playingRadio,
    playing,
    toggle,
    generateDaylist
  } = useStore(
    useShallow((s) => ({
      current: s.current,
      notify: s.notify,
      startMoodMix: s.startMoodMix,
      playList: s.playList,
      localPlaylists: s.localPlaylists,
      openLocalPlaylist: s.openLocalPlaylist,
      followedArtists: s.followedArtists,
      openArtistPage: s.openArtistPage,
      playFollowedArtist: s.playFollowedArtist,
      recentRadios: s.recentRadios,
      openTrackRadio: s.openTrackRadio,
      openRecentRadio: s.openRecentRadio,
      playRadioStation: s.playRadioStation,
      playingRadio: s.playingRadio,
      playing: s.playing,
      toggle: s.toggle,
      generateDaylist: s.generateDaylist
    }))
  )
  useEffect(() => {
    window.api.chart().then(setChart).catch(() => notify('Нет соединения с Deezer'))
    window.api.chartPlaylists().then(setLists).catch(() => undefined)
    window.api.history(12).then(setHist).catch(() => undefined)
  }, [notify])
  const open = async (p: PlaylistInfo): Promise<void> =>
    setPlTracks({ id: p.id, title: p.title, tracks: await window.api.playlistTracks(p.id) })
  const quickPlay = async (p: PlaylistInfo): Promise<void> => {
    const tracks = await window.api.playlistTracks(p.id)
    setPlTracks({ id: p.id, title: p.title, tracks })
    if (tracks.length) playList(tracks, 0)
  }
  const quickPlayLocalPl = async (p: LocalPlaylist): Promise<void> => {
    const tracks = await window.api.localPlaylistTracks(p.id)
    setPlTracks({ title: p.title, tracks })
    if (tracks.length) playList(tracks, 0)
  }

  const filterChips: { id: 'all' | 'music' | 'radio' | 'playlists'; label: string }[] = [
    { id: 'all', label: 'Все' },
    { id: 'music', label: 'Музыка' },
    { id: 'radio', label: 'Радио' },
    { id: 'playlists', label: 'Плейлисты' }
  ]

  const radioSeeds = (current ? [current, ...hist.filter((t) => t.id !== current.id)] : hist.length ? hist : chart).slice(
    0,
    6
  )

  return (
    <div>
      {/* Top Spotify-style oval pill filters */}
      <div className="flex items-center gap-2 flex-wrap mb-5">
        {filterChips.map((chip) => {
          const active = filter === chip.id
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`rounded-full px-4 py-1.5 text-xs transition-all active:scale-95 ${
                active
                  ? 'bg-white text-black font-bold shadow-[0_4px_16px_rgba(255,255,255,0.22)]'
                  : 'bg-white/10 hover:bg-white/15 text-zinc-200 hover:text-white border border-white/10 backdrop-blur-md font-semibold'
              }`}
            >
              {chip.label}
            </button>
          )
        })}
      </div>

      <h1 className="text-3xl font-extrabold tracking-tight text-white">Добро пожаловать</h1>


      {(filter === 'all' || filter === 'radio') && recentRadios.length > 0 && (
        <>
          <H>Недавние радиостанции</H>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentRadios.slice(0, 6).map((st) => {
              const isPlayingThis = playingRadio?.id === st.id
              const subtitle =
                st.featuredArtists.length > 0
                  ? `С участием ${st.featuredArtists.slice(0, 2).join(', ')} и др.`
                  : st.seedTrack.artist
              return (
                <div
                  key={st.id}
                  onClick={() => openRecentRadio(st)}
                  className={`group relative cursor-pointer rounded-2xl bg-zinc-900/55 hover:bg-zinc-800/70 backdrop-blur-xl border p-2.5 pr-3.5 transition-all duration-200 flex items-center gap-3 shadow-lg ${
                    isPlayingThis ? 'border-[#00F5D4]/45 bg-zinc-800/65' : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <RadioCollageCover seedTrack={st.seedTrack} sideCovers={st.sideCovers} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`font-bold text-sm truncate ${
                          isPlayingThis ? 'text-[#00F5D4]' : 'text-white'
                        }`}
                      >
                        {st.customTitle || `${st.seedTrack.title} Radio`}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5">{subtitle}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (isPlayingThis) toggle()
                      else playRadioStation(st, 0, false)
                    }}
                    className={`w-10 h-10 rounded-full bg-accent text-black flex items-center justify-center shadow-[0_8px_20px_rgba(30,215,96,0.42)] hover:scale-105 active:scale-95 transition-all shrink-0 ${
                      isPlayingThis ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                    title={isPlayingThis && playing ? 'Пауза' : 'Слушать радио'}
                  >
                    {isPlayingThis && playing ? (
                      <Pause size={17} className="fill-black" />
                    ) : (
                      <Play size={17} className="ml-0.5 fill-black" />
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}

      {filter === 'radio' && (
        <>
          <H>Запустить радио по треку</H>
          {radioSeeds.length === 0 ? (
            <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-6 text-sm text-zinc-400">
              Нажмите ПКМ или «три точки» на любом треке и выберите «Перейти к радио по треку», чтобы создать радиостанцию.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {radioSeeds.map((tr) => (
                <button
                  key={`rseed-${tr.id}`}
                  type="button"
                  onClick={() => void openTrackRadio(tr)}
                  className="group text-left rounded-2xl bg-zinc-900/55 hover:bg-zinc-800/70 backdrop-blur-xl border border-white/10 hover:border-[#00F5D4]/35 p-3 flex items-center gap-3 active:scale-[0.99] transition-all shadow-lg"
                >
                  <Cover src={tr.cover} className="w-12 h-12 rounded-xl shrink-0 shadow" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white group-hover:text-[#00F5D4] truncate transition-colors">
                      {tr.title} Radio
                    </div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5">{tr.artist}</div>
                  </div>
                  <span className="w-9 h-9 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 flex items-center justify-center shrink-0 group-hover:bg-[#00F5D4] group-hover:text-black transition-colors">
                    <Radio size={15} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {(filter === 'all' || filter === 'music') && followedArtists.length > 0 && (
        <>
          <H>Любимые исполнители</H>
          <div className="flex gap-4 overflow-x-auto pb-2 -mx-1 px-1">
            {followedArtists.map((artist) => (
              <div
                key={`home-fa-${artist.id}`}
                onClick={() =>
                  void openArtistPage({
                    artistId: artist.deezerId > 0 ? artist.deezerId : undefined,
                    artistName: artist.name,
                    picture: artist.pictureUrl,
                    fans: artist.fans
                  })
                }
                className="group relative shrink-0 w-[166px] cursor-pointer rounded-2xl bg-zinc-900/55 hover:bg-zinc-800/75 backdrop-blur-xl border border-white/10 hover:border-white/25 p-3.5 transition-all duration-200 shadow-lg"
              >
                <div className="relative w-28 h-28 mx-auto">
                  <ArtistAvatar
                    src={artist.pictureUrl}
                    name={artist.name}
                    className="w-28 h-28 shadow-xl ring-1 ring-white/15 group-hover:ring-white/30 transition-all"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      void playFollowedArtist(artist)
                    }}
                    className="absolute right-0 bottom-0 w-10 h-10 rounded-full bg-accent text-black flex items-center justify-center shadow-[0_8px_22px_rgba(30,215,96,0.48)] opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 active:scale-95 transition-all duration-200"
                    title={`Включить треки ${artist.name}`}
                  >
                    <Play size={18} className="ml-0.5 fill-black" />
                  </button>
                </div>
                <div className="mt-3 font-bold text-sm text-white truncate text-center" title={artist.name}>
                  {artist.name}
                </div>
                <div className="text-xs text-zinc-400 truncate text-center mt-0.5">Исполнитель</div>
              </div>
            ))}
          </div>
        </>
      )}

      {(filter === 'all' || filter === 'music') && (
        <>
          <H>Умный микс по настроению / BPM</H>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {MOODS.map(({ id, title, subtitle, gradient, icon: Icon }) => (
              <button
                key={id}
                onClick={() => void startMoodMix(id, title)}
                className={`group text-left p-4 rounded-2xl bg-gradient-to-br ${gradient} backdrop-blur-xl border border-white/10 hover:border-white/25 active:scale-[0.98] transition-all flex items-center justify-between gap-3 shadow-lg`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-bold text-base text-white">
                    <Icon size={18} className="text-[#00F5D4] shrink-0" />
                    <span className="truncate">{title}</span>
                  </div>
                  <div className="text-xs text-zinc-400 mt-1 truncate">{subtitle}</div>
                </div>
                <span className="w-11 h-11 rounded-full bg-accent text-black flex items-center justify-center shrink-0 opacity-90 group-hover:scale-105 transition-transform shadow-[0_6px_20px_rgba(30,215,96,0.4)]">
                  <Play size={18} className="ml-0.5 fill-black" />
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {(filter === 'all' || filter === 'playlists') && plTracks && (
        <div className="mt-8 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-2xl font-bold text-white">{plTracks.title}</h2>
              {plTracks.id && <SaveRecommendedButton id={plTracks.id} />}
            </div>
            <PlaylistActionBar title={plTracks.title} tracks={plTracks.tracks} />
          </div>
          <TrackList tracks={plTracks.tracks} />
        </div>
      )}

      {(filter === 'all' || filter === 'music') && hist.length > 0 && (
        <>
          <H>Недавно слушали</H>
          <TrackList tracks={hist} />
        </>
      )}

      {filter === 'playlists' && localPlaylists.length > 0 && (
        <>
          <H>Ваши плейлисты</H>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-4">
            {localPlaylists.map((p) => (
              <PlaylistCard
                key={`home-loc-${p.id}`}
                title={p.title}
                subtitle={p.description ? `${p.count} тр. · ${p.description}` : `${p.count} треков`}
                cover={p.cover}
                badge={playlistBadgeSource(p.sourceUrl)}
                onOpen={() => void openLocalPlaylist(p)}
                onPlay={() => void quickPlayLocalPl(p)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setPlaylistMenu({ playlist: p, x: e.clientX, y: e.clientY })
                }}
              />
            ))}
          </div>
        </>
      )}

      {playlistMenu && (
        <PlaylistContextMenu
          playlist={playlistMenu.playlist}
          anchor={{ x: playlistMenu.x, y: playlistMenu.y }}
          onClose={() => setPlaylistMenu(null)}
        />
      )}

      {(filter === 'all' || filter === 'playlists') && (
        <>
          <H>Популярные плейлисты</H>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-4">
            {lists.map((p) => (
              <PlaylistCard
                key={p.id}
                title={p.title}
                subtitle={`${p.count} треков`}
                cover={p.cover}
                onOpen={() => void open(p)}
                onPlay={() => void quickPlay(p)}
                footer={<SaveRecommendedButton id={p.id} />}
              />
            ))}
          </div>
        </>
      )}

      {(filter === 'all' || filter === 'music') && (
        <>
          <H>Топ чарта</H>
          <TrackList tracks={chart} />
        </>
      )}
    </div>
  )
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function HighlightedLyricSnippet({ snippet, query }: { snippet: string; query: string }) {
  const cleanQ = query.trim()
  if (!cleanQ) return <>{snippet}</>

  const terms = [
    cleanQ,
    ...cleanQ
      .split(/\s+/)
      .map((w) => w.replace(/[^\p{L}\p{N}]+/gu, ''))
      .filter((w) => w.length >= 2)
  ]
  const uniqueTerms = [...new Set(terms)].sort((a, b) => b.length - a.length)
  if (!uniqueTerms.length) return <>{snippet}</>

  const rx = new RegExp(`(${uniqueTerms.map(escapeRegex).join('|')})`, 'giu')
  const parts = snippet.split(rx)
  const lowerSet = new Set(uniqueTerms.map((t) => t.toLowerCase()))

  return (
    <>
      {parts.map((part, idx) =>
        lowerSet.has(part.toLowerCase()) ? (
          <mark
            key={idx}
            className="bg-[#00F5D4]/20 text-[#00F5D4] font-semibold px-1 py-0.2 rounded-md border border-[#00F5D4]/25"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  )
}

export function SearchView() {
  const [mode, setMode] = useState<'title' | 'lyrics'>('title')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [lyricMatches, setLyricMatches] = useState<LyricsSearchMatch[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const searchSeqRef = useRef(0)
  const { q, setQ, playList, notify, openArtistPage, playArtistTracks } = useStore(
    useShallow((s) => ({
      q: s.globalSearchQuery,
      setQ: s.setGlobalSearchQuery,
      playList: s.playList,
      notify: s.notify,
      openArtistPage: s.openArtistPage,
      playArtistTracks: s.playArtistTracks
    }))
  )

  useEffect(() => {
    const clean = q.trim()
    const seq = ++searchSeqRef.current
    setLoadingMore(false)
    if (clean.length < 2) {
      setRes(null)
      setLyricMatches(null)
      setBusy(false)
      return
    }
    setBusy(true)
    const id = setTimeout(() => {
      if (mode === 'title') {
        window.api
          .search(clean, { limit: 30, offset: 0 })
          .then((data) => {
            if (seq === searchSeqRef.current) setRes(data)
          })
          .catch(() => {
            if (seq === searchSeqRef.current) setRes(null)
          })
          .finally(() => {
            if (seq === searchSeqRef.current) setBusy(false)
          })
      } else {
        window.api
          .searchByLyrics(clean)
          .then((list) => {
            if (seq === searchSeqRef.current) setLyricMatches(list)
          })
          .catch(() => {
            if (seq === searchSeqRef.current) setLyricMatches([])
          })
          .finally(() => {
            if (seq === searchSeqRef.current) setBusy(false)
          })
      }
    }, mode === 'lyrics' ? 320 : 280)
    return () => {
      clearTimeout(id)
    }
  }, [q, mode])

  const loadMoreDeezer = useCallback(async () => {
    const clean = q.trim()
    if (!res || !res.hasMore || loadingMore || clean.length < 2) return
    const seq = searchSeqRef.current
    const offset = res.nextOffset ?? res.deezer.length
    setLoadingMore(true)
    try {
      const nextPage = await window.api.search(clean, { limit: 30, offset })
      if (seq !== searchSeqRef.current) return
      setRes((cur) => {
        if (!cur) return cur
        const existingIds = new Set(cur.deezer.map((t) => t.id))
        const uniqueNew = nextPage.deezer.filter((t) => !existingIds.has(t.id))
        return {
          ...cur,
          deezer: [...cur.deezer, ...uniqueNew],
          hasMore: uniqueNew.length > 0 && nextPage.hasMore,
          nextOffset: nextPage.nextOffset,
          total: nextPage.total ?? cur.total
        }
      })
    } catch {
      if (seq === searchSeqRef.current) notify('Не удалось загрузить ещё треки')
    } finally {
      if (seq === searchSeqRef.current) setLoadingMore(false)
    }
  }, [q, res, loadingMore, notify])

  const playLyricMatch = async (m: LyricsSearchMatch): Promise<void> => {
    if (resolvingId) return
    setResolvingId(m.id)
    try {
      const track = await window.api.resolveJamTrack({
        title: m.title,
        artist: m.artist,
        album: m.album,
        duration: m.duration,
        cover: m.cover
      })
      if (!track) {
        notify(`Не удалось найти аудиопоток для «${m.artist} — ${m.title}»`)
        return
      }
      playList([track], 0)
    } catch {
      notify(`Ошибка при запуске «${m.title}»`)
    } finally {
      setResolvingId(null)
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Поиск</h1>
        <div className="inline-flex items-center p-1 rounded-2xl bg-zinc-900/75 backdrop-blur-xl border border-white/10 shadow-lg">
          <button
            type="button"
            onClick={() => setMode('title')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all ${
              mode === 'title'
                ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Music2 size={14} /> По названию
          </button>
          <button
            type="button"
            onClick={() => setMode('lyrics')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all ${
              mode === 'lyrics'
                ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Mic2 size={14} /> По тексту песни
          </button>
        </div>
      </div>

      <div className="relative max-w-2xl">
        {mode === 'lyrics' ? (
          <Quote size={18} className="absolute left-4 top-3.5 text-[#00F5D4]" />
        ) : (
          <SearchIcon size={18} className="absolute left-4 top-3.5 text-zinc-400" />
        )}
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={
            mode === 'lyrics'
              ? 'Введите строчку из песни, например: we don’t talk anymore или я роняю запад…'
              : 'Трек, исполнитель или альбом…'
          }
          className="w-full bg-zinc-900/70 backdrop-blur-xl border border-white/10 focus:border-[#00F5D4]/60 rounded-2xl py-3 pl-11 pr-10 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors shadow-inner"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            className="absolute right-3 top-3 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
            title="Очистить"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {mode === 'lyrics' && !q.trim() && (
        <p className="text-xs text-zinc-400 mt-3 max-w-2xl">
          Поиск по строчке через LRCLIB (с автоматическим резервным поиском по текстам). Клик по найденной карточке
          сразу подберёт и запустит трек через ваш доступный движок (Яндекс / Spotify / Deezer / yt-dlp).
        </p>
      )}

      {busy && (
        <div className="flex items-center gap-2 text-zinc-400 mt-5 text-sm">
          <Loader2 size={16} className="animate-spin text-accent" />
          {mode === 'lyrics' ? 'Ищу совпадения по строчке в текстах песен…' : 'Ищу треки…'}
        </div>
      )}

      {mode === 'title' && res && (
        <>
          {res.artists && res.artists.length > 0 && (
            <div className="mt-7 flex flex-col gap-6">
              {/* Top Result + Matching Artists */}
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,360px)_1fr] gap-5 items-start">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-white mb-3.5">Лучший результат</h2>
                  {(() => {
                    const top = res.artists[0]
                    return (
                      <div
                        onClick={() =>
                          void openArtistPage({
                            artistId: top.id,
                            artistName: top.name,
                            picture: top.picture,
                            fans: top.fans
                          })
                        }
                        className="group relative cursor-pointer rounded-2xl bg-gradient-to-br from-white/[0.08] via-zinc-900/65 to-zinc-950/75 hover:bg-zinc-800/75 backdrop-blur-xl border border-white/10 hover:border-white/25 p-5 transition-all shadow-xl flex flex-col gap-3.5"
                      >
                        <ArtistAvatar
                          src={top.picture}
                          name={top.name}
                          className="w-24 h-24 shadow-[0_14px_32px_rgba(0,0,0,0.55)] ring-2 ring-white/15 text-3xl"
                        />
                        <div className="min-w-0 pr-12">
                          <div className="text-2xl font-black text-white group-hover:text-[#00F5D4] truncate transition-colors">
                            {top.name}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-full bg-white/12 border border-white/10 text-[11px] font-bold text-white">
                              Исполнитель
                            </span>
                            {top.fans > 0 && (
                              <span className="text-xs text-zinc-400 tabular-nums">{formatFansRu(top.fans)}</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void window.api
                              .getArtistPage({ artistId: top.id, artistName: top.name })
                              .then((page) => {
                                if (page?.topTracks.length) playArtistTracks(page.artist.id, page.topTracks, 0, false)
                              })
                              .catch(() => undefined)
                          }}
                          className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-accent text-black flex items-center justify-center shadow-[0_10px_28px_rgba(30,215,96,0.45)] opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 active:scale-95 transition-all duration-200"
                          title={`Включить треки ${top.name}`}
                        >
                          <Play size={20} className="ml-0.5 fill-black" />
                        </button>
                      </div>
                    )
                  })()}
                </div>

                {res.artists.length > 1 && (
                  <div>
                    <h2 className="text-xl font-bold tracking-tight text-white mb-3.5">Исполнители</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {res.artists.slice(0, 8).map((a) => (
                        <button
                          key={`sa-${a.id}`}
                          type="button"
                          onClick={() =>
                            void openArtistPage({
                              artistId: a.id,
                              artistName: a.name,
                              picture: a.picture,
                              fans: a.fans
                            })
                          }
                          className="group rounded-2xl bg-zinc-900/50 hover:bg-zinc-800/70 backdrop-blur-xl border border-white/10 hover:border-white/20 p-3.5 flex flex-col items-center text-center gap-2.5 active:scale-[0.98] transition-all shadow-lg"
                        >
                          <ArtistAvatar
                            src={a.picture}
                            name={a.name}
                            className="w-24 h-24 shadow-lg ring-1 ring-white/15 group-hover:scale-[1.03] transition-transform text-2xl"
                          />
                          <div className="min-w-0 w-full">
                            <div className="font-bold text-sm text-white group-hover:text-[#00F5D4] truncate transition-colors">
                              {a.name}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate mt-0.5">Исполнитель</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mt-8 mb-3.5">
            <h2 className="text-xl font-bold tracking-tight text-white">
              Deezer{' '}
              {res.deezer.length > 0 && (
                <span className="text-xs font-semibold text-zinc-400 tabular-nums ml-1.5">
                  ({res.deezer.length})
                </span>
              )}
            </h2>
          </div>
          <TrackList tracks={res.deezer} />
          {res.hasMore && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMoreDeezer()}
                className="px-6 py-2.5 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-60 border border-white/15 hover:border-[#00F5D4]/40 text-sm font-bold text-white flex items-center gap-2 active:scale-95 transition-all shadow-lg backdrop-blur-md"
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={15} className="animate-spin text-[#00F5D4]" />
                    <span>Загрузка…</span>
                  </>
                ) : (
                  <span>Загрузить ещё</span>
                )}
              </button>
            </div>
          )}
          <H>YouTube</H>
          <TrackList tracks={res.youtube} />
        </>
      )}

      {mode === 'lyrics' && !busy && lyricMatches && (
        <div className="mt-6 flex flex-col gap-3 max-w-3xl">
          {lyricMatches.length === 0 ? (
            <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-6 text-sm text-zinc-400">
              По строчке «{q.trim()}» ничего не найдено. Попробуйте ввести 3–6 слов из припева или куплета без опечаток.
            </div>
          ) : (
            lyricMatches.map((m) => {
              const isResolving = resolvingId === m.id
              const badgeLabel = m.source === 'lrclib' ? 'LRCLIB' : m.source === 'genius' ? 'Genius' : 'Резервный'
              const badgeCls =
                m.source === 'lrclib'
                  ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/30'
                  : m.source === 'genius'
                    ? 'bg-amber-400/15 text-amber-300 border-amber-400/30'
                    : 'bg-white/10 text-zinc-300 border-white/15'
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={Boolean(resolvingId)}
                  onClick={() => void playLyricMatch(m)}
                  className="group w-full text-left rounded-2xl bg-zinc-900/55 hover:bg-zinc-800/70 backdrop-blur-xl border border-white/10 hover:border-[#00F5D4]/40 p-4 transition-all active:scale-[0.99] shadow-lg flex items-start gap-4 disabled:opacity-60"
                >
                  <div className="relative shrink-0">
                    <Cover src={m.cover} className="w-14 h-14 rounded-xl shadow-md" />
                    <span
                      className={`absolute inset-0 rounded-xl bg-black/55 flex items-center justify-center transition-opacity ${
                        isResolving ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isResolving ? (
                        <Loader2 size={20} className="animate-spin text-[#00F5D4]" />
                      ) : (
                        <Play size={20} className="ml-0.5 text-accent fill-accent" />
                      )}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-base text-white group-hover:text-[#00F5D4] transition-colors truncate">
                          {m.title}
                        </div>
                        <div className="text-xs text-zinc-400 truncate mt-0.5">
                          {m.artist}
                          {m.album ? ` · ${m.album}` : ''}
                          {m.duration ? ` · ${fmt(m.duration)}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${badgeCls}`}
                      >
                        {badgeLabel}
                      </span>
                    </div>

                    <div className="rounded-xl bg-black/35 border-l-2 border-[#00F5D4]/60 px-3 py-2 text-xs text-zinc-200 leading-relaxed whitespace-pre-line">
                      <HighlightedLyricSnippet snippet={m.snippet} query={m.matchedQuery} />
                    </div>
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

function playlistBadgeSource(url: string): 'spotify' | 'yandex' | 'soundcloud' | 'local' {
  if (/spotify/i.test(url)) return 'spotify'
  if (/yandex/i.test(url)) return 'yandex'
  if (/soundcloud/i.test(url)) return 'soundcloud'
  return 'local'
}

function PlaylistHeaderMorePopover({
  anchorRect,
  playlist,
  onClose
}: {
  anchorRect: DOMRect
  playlist: LocalPlaylist
  onClose: () => void
}) {
  const { openEditPlaylistModal, openDeletePlaylistModal } = useStore()
  const left = Math.max(12, Math.min(anchorRect.right - 224, window.innerWidth - 236))
  const top =
    anchorRect.bottom + 8 + 112 <= window.innerHeight - 96
      ? anchorRect.bottom + 8
      : Math.max(48, anchorRect.top - 112)

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-pl-header-menu="true"]')) return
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
      data-pl-header-menu="true"
      style={{ left, top }}
      className="wave-glass-modal fixed z-[65] w-56 rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 p-1.5 shadow-[0_20px_56px_rgba(0,0,0,0.78)] flex flex-col gap-0.5"
    >
      <button
        type="button"
        onClick={() => {
          onClose()
          openEditPlaylistModal(playlist)
        }}
        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Pencil size={14} className="text-[#00F5D4] shrink-0" />
        <span>Редактировать плейлист</span>
      </button>
      <div className="my-0.5 border-t border-white/10" />
      <button
        type="button"
        onClick={() => {
          onClose()
          openDeletePlaylistModal(playlist)
        }}
        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-rose-500/15 text-xs font-semibold text-rose-300 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Trash2 size={14} className="text-rose-400 shrink-0" />
        <span>Удалить плейлист</span>
      </button>
    </div>,
    document.body
  )
}

type TrackSortField = 'addedAt' | 'custom' | 'title' | 'artist' | 'duration'
type TrackSortDir = 'desc' | 'asc'

function readStoredSort<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw && (allowed as readonly string[]).includes(raw)) return raw as T
  } catch {
    /* ignore */
  }
  return fallback
}

function saveStoredSort(key: string, val: string): void {
  try {
    localStorage.setItem(key, val)
  } catch {
    /* ignore */
  }
}

function sortTracksList(tracks: Track[], sortBy: TrackSortField, dir: TrackSortDir): Track[] {
  if (sortBy === 'custom') {
    return dir === 'asc' ? tracks : [...tracks].reverse()
  }
  const factor = dir === 'desc' ? -1 : 1
  return tracks
    .map((t, idx) => ({ t, idx }))
    .sort((a, b) => {
      let cmp = 0
      if (sortBy === 'addedAt') {
        cmp = (a.t.addedAt ?? 0) - (b.t.addedAt ?? 0)
      } else if (sortBy === 'title') {
        cmp = a.t.title.localeCompare(b.t.title, 'ru')
      } else if (sortBy === 'artist') {
        cmp = a.t.artist.localeCompare(b.t.artist, 'ru')
      } else if (sortBy === 'duration') {
        cmp = (a.t.duration || 0) - (b.t.duration || 0)
      }
      if (cmp !== 0) return cmp * factor
      return a.idx - b.idx
    })
    .map((x) => x.t)
}

export function LikedTracksView() {
  const liked = useStore((s) => s.liked)
  const playList = useStore((s) => s.playList)
  const cached = useStore((s) => s.cached)
  const offlineKeys = useStore((s) => s.offlineKeys)
  const settings = useStore((s) => s.settings)
  const downloadProgress = useStore((s) => s.downloadProgress)
  const downloadPlaylistOffline = useStore((s) => s.downloadPlaylistOffline)
  const current = useStore((s) => s.current)
  const playing = useStore((s) => s.playing)
  const notify = useStore((s) => s.notify)
  const [tracks, setTracks] = useState<Track[]>([])
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<TrackSortField>(() =>
    readStoredSort('wave_liked_sort', ['addedAt', 'custom', 'title', 'artist', 'duration'] as const, 'addedAt')
  )
  const [sortDir, setSortDir] = useState<TrackSortDir>(() =>
    readStoredSort('wave_liked_sort_dir', ['desc', 'asc'] as const, 'desc')
  )
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    window.api.library().then((all) => {
      if (alive) setTracks(all.filter((t) => liked.has(t.id)))
    }).catch(() => {
      if (alive) { setFailed(true); notify('Не удалось загрузить любимые треки') }
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [liked, notify])
  const genreTags = useMemo(() => {
    const genreMap = new Map<string, number>()
    for (const track of tracks) {
      if (track.genre) {
        for (const g of track.genre.split(',').map((g) => g.trim()).filter(Boolean)) {
          genreMap.set(g, (genreMap.get(g) ?? 0) + 1)
        }
      }
    }
    return Array.from(genreMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([genre]) => genre)
  }, [tracks])
  let filtered = tracks.filter((t) => liked.has(t.id) && `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(query.trim().toLowerCase()))
  if (selectedGenre) {
    filtered = filtered.filter((t) => t.genre?.split(',').map((g) => g.trim()).includes(selectedGenre) ?? false)
  }
  filtered = sortTracksList(filtered, sortBy, sortDir)
  const updateLikedSort = (nextField: TrackSortField): void => {
    setSortBy(nextField)
    saveStoredSort('wave_liked_sort', nextField)
    const defaultDir: TrackSortDir = nextField === 'addedAt' ? 'desc' : 'asc'
    setSortDir(defaultDir)
    saveStoredSort('wave_liked_sort_dir', defaultDir)
  }
  const toggleLikedSortDir = (): void => {
    const nextDir: TrackSortDir = sortDir === 'desc' ? 'asc' : 'desc'
    setSortDir(nextDir)
    saveStoredSort('wave_liked_sort_dir', nextDir)
  }
  const totalDuration = tracks.reduce((sum, t) => sum + t.duration, 0)
  const durationStr = `${Math.floor(totalDuration / 3600)} ч ${Math.floor((totalDuration % 3600) / 60)} мин`
  const dlProgress = downloadProgress && typeof downloadProgress === 'object' && downloadProgress.title === 'Любимые треки' ? downloadProgress : null
  const downloadableTracks = tracks.filter((t) => t.source !== 'local')
  const offlineSavedCount = downloadableTracks.filter((t) => cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t))).length
  const allOffline = downloadableTracks.length > 0 && offlineSavedCount >= downloadableTracks.length
  return (
    <div>
      <div className="rounded-2xl bg-gradient-to-br from-indigo-500/30 via-emerald-500/10 to-transparent border border-white/10 p-6 flex items-end gap-6 flex-wrap shadow-xl">
        <div className="w-40 h-40 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-400 to-[#00F5D4] flex items-center justify-center shadow-2xl shrink-0">
          <Heart size={70} className="fill-white text-white drop-shadow-lg" />
        </div>
        <div className="min-w-0 pb-1">
          <div className="text-xs font-semibold uppercase tracking-widest text-zinc-300">Плейлист</div>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-white">Любимые треки</h1>
          <div className="mt-3 text-sm text-zinc-300">{liked.size} треков · {durationStr}</div>
        </div>
      </div>
      <div className="my-5 flex items-center justify-between gap-4 flex-wrap pb-5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <button type="button" disabled={loading || failed || !filtered.length} onClick={() => playList(filtered, 0)} className="w-14 h-14 rounded-full bg-accent text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-40 shadow-lg">
            {current && tracks.some((t) => t.id === current.id) && playing ? <Pause size={25} className="fill-black" /> : <Play size={25} className="fill-black ml-1" />}
          </button>
          <button type="button" disabled={loading || failed || !filtered.length} onClick={() => playList([...filtered].sort(() => Math.random() - 0.5), 0)} className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-sm flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-40">
            <Shuffle size={15} className="text-[#00F5D4]" /> Перемешать
          </button>
          <button type="button" onClick={() => void downloadPlaylistOffline(tracks, 'Любимые треки', settings.yandexQuality)} disabled={Boolean(dlProgress) || allOffline || loading} className={`px-4 py-2.5 rounded-full font-semibold text-sm flex items-center gap-1.5 active:scale-95 transition-all ${allOffline ? 'bg-accent/15 text-accent border border-accent/30' : 'bg-white/10 hover:bg-white/15 border border-white/10 text-white'}`}>
            {dlProgress ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
          </button>
        </div>
        <div className="flex gap-2 items-center">
          <div className="relative"><button type="button" onClick={() => setSearchOpen(!searchOpen)} className="p-2.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white transition-all"><SearchIcon size={18} /></button>{searchOpen && (<div className="absolute right-0 top-full mt-2 bg-zinc-900/95 backdrop-blur-xl border border-white/15 rounded-2xl p-2.5 w-56 shadow-xl z-20"><input autoFocus type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Найти трек..." className="w-full bg-black/40 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-400 outline-none transition-colors" /></div>)}</div>
          <select
            value={sortBy}
            onChange={(e) => updateLikedSort(e.target.value as TrackSortField)}
            className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white outline-none cursor-pointer transition-colors"
          >
            <option value="addedAt" className="bg-zinc-900">По дате добавления</option>
            <option value="title" className="bg-zinc-900">По названию</option>
            <option value="artist" className="bg-zinc-900">По исполнителю</option>
            <option value="duration" className="bg-zinc-900">По длительности</option>
          </select>
          <button
            type="button"
            onClick={toggleLikedSortDir}
            className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1 active:scale-95 transition-all"
            title={sortDir === 'desc' ? 'Сначала новые / по убыванию' : 'Сначала старые / по возрастанию'}
          >
            {sortDir === 'desc' ? <ArrowDown size={13} className="text-[#00F5D4]" /> : <ArrowUp size={13} className="text-[#00F5D4]" />}
            <span>{sortBy === 'addedAt' ? (sortDir === 'desc' ? 'Новые' : 'Старые') : sortDir === 'desc' ? 'Я–А' : 'А–Я'}</span>
          </button>
        </div>
      </div>
      {genreTags.length > 0 && (<div className="mb-5 pb-5 border-b border-white/10"><div className="flex items-center gap-2 overflow-x-auto pb-2 -mx-1 px-1">{genreTags.map((genre) => (<button key={genre} onClick={() => setSelectedGenre(selectedGenre === genre ? null : genre)} className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap active:scale-95 transition-all ${selectedGenre === genre ? 'bg-accent text-black shadow' : 'bg-white/10 hover:bg-white/15 text-zinc-200 border border-white/10'}`}>{genre}{selectedGenre === genre && <Check size={12} className="inline ml-1" />}</button>))}</div></div>)}
      {dlProgress && (<div className="mb-5 bg-black/45 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5"><div className="flex items-center justify-between gap-2 text-xs mb-2"><span className="truncate font-medium text-white">Скачиваю: {dlProgress.currentTrack || 'Любимые треки'}</span><span className="text-[#00F5D4] font-semibold tabular-nums">{dlProgress.done} / {dlProgress.total}</span></div><div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden"><div className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4]" style={{ width: `${dlProgress.total ? Math.round((dlProgress.done / dlProgress.total) * 100) : 0}%` }} /></div></div>)}
      {loading ? <p className="text-zinc-400">Загрузка…</p> : failed ? <p className="text-zinc-400">Не удалось загрузить коллекцию. Откройте этот экран ещё раз.</p> : filtered.length ? <TrackList tracks={filtered} /> : <p className="py-8 text-center text-sm text-zinc-400">{query ? 'Ничего не найдено' : 'Нажмите сердечко у трека, чтобы добавить его сюда'}</p>}
    </div>
  )
}

export function LibraryView() {
  const setView = useStore((s) => s.setView)
  const [plSubTab, setPlSubTab] = useState<'personal' | 'shared'>('personal')
  const [all, setAll] = useState<Track[]>([])
  const [localQuery, setLocalQuery] = useState('')
  const [libSortBy, setLibSortBy] = useState<TrackSortField>(() =>
    readStoredSort('wave_library_sort', ['addedAt', 'title', 'artist', 'duration'] as const, 'addedAt')
  )
  const [libSortDir, setLibSortDir] = useState<TrackSortDir>(() =>
    readStoredSort('wave_library_sort_dir', ['desc', 'asc'] as const, 'desc')
  )
  const [plSortBy, setPlSortBy] = useState<TrackSortField>(() =>
    readStoredSort('wave_playlist_sort', ['addedAt', 'custom', 'title', 'artist', 'duration'] as const, 'addedAt')
  )
  const [plSortDir, setPlSortDir] = useState<TrackSortDir>(() =>
    readStoredSort('wave_playlist_sort_dir', ['desc', 'asc'] as const, 'desc')
  )
  const [scan, setScan] = useState<number | null>(null)
  const [loadingPl, setLoadingPl] = useState(false)
  const [playlistMenu, setPlaylistMenu] = useState<{ playlist: LocalPlaylist; x: number; y: number } | null>(null)
  const [headerMoreRect, setHeaderMoreRect] = useState<DOMRect | null>(null)
  const [openPl, setOpenPl] = useState<{
    title: string
    source: 'local' | 'yandex' | 'spotify' | 'soundcloud'
    isLikes?: boolean
    tracks: Track[]
  } | null>(null)
  const {
    tab,
    setTab,
    liked,
    cached,
    localPlaylists,
    openedLocalPlaylistId,
    openedLocalPlaylistTracks,
    openLocalPlaylist,
    clearOpenedLocalPlaylist,
    openEditPlaylistModal,
    openDeletePlaylistModal,
    removeTrackFromPlaylist,
    yandexPlaylists,
    spotifyPlaylists,
    soundcloudPlaylists,
    spotify,
    yandex,
    soundcloud,
    social,
    refreshPlaylists,
    syncSpotifyLikes,
    syncYandexLikes,
    syncSoundCloudLikes,
    playList,
    likeAll,
    notify
  } = useStore(
    useShallow((s) => ({
      tab: s.libraryTab,
      setTab: s.setLibraryTab,
      liked: s.liked,
      cached: s.cached,
      localPlaylists: s.localPlaylists,
      openedLocalPlaylistId: s.openedLocalPlaylistId,
      openedLocalPlaylistTracks: s.openedLocalPlaylistTracks,
      openLocalPlaylist: s.openLocalPlaylist,
      clearOpenedLocalPlaylist: s.clearOpenedLocalPlaylist,
      openEditPlaylistModal: s.openEditPlaylistModal,
      openDeletePlaylistModal: s.openDeletePlaylistModal,
      removeTrackFromPlaylist: s.removeTrackFromPlaylist,
      yandexPlaylists: s.yandexPlaylists,
      spotifyPlaylists: s.spotifyPlaylists,
      soundcloudPlaylists: s.soundcloudPlaylists,
      spotify: s.spotify,
      yandex: s.yandex,
      soundcloud: s.soundcloud,
      social: s.social,
      refreshPlaylists: s.refreshPlaylists,
      syncSpotifyLikes: s.syncSpotifyLikes,
      syncYandexLikes: s.syncYandexLikes,
      syncSoundCloudLikes: s.syncSoundCloudLikes,
      playList: s.playList,
      likeAll: s.likeAll,
      notify: s.notify
    }))
  )
  const reload = useCallback((): void => {
    void window.api.library().then(setAll)
    void refreshPlaylists()
  }, [refreshPlaylists])
  useEffect(reload, [reload, liked, cached, yandex.connected, spotify.connected, soundcloud.connected])
  useEffect(() => window.api.onScanProgress(setScan), [])

  // When a local playlist is opened (from Sidebar, HomeView or card), jump straight to Playlists -> Personal
  useEffect(() => {
    if (openedLocalPlaylistId != null) {
      setTab('playlists')
      setPlSubTab('personal')
      setOpenPl(null)
      setHeaderMoreRect(null)
    }
  }, [openedLocalPlaylistId, setTab])

  const activeLocalPl = useMemo(
    () => (openedLocalPlaylistId != null ? localPlaylists.find((p) => p.id === openedLocalPlaylistId) ?? null : null),
    [openedLocalPlaylistId, localPlaylists]
  )

  const list = useMemo(
    () =>
      all.filter((t) =>
        tab === 'yandex'
          ? t.source === 'yandex'
          : tab === 'soundcloud'
            ? t.source === 'soundcloud'
            : tab === 'local'
              ? t.source === 'local'
              : true
      ),
    [all, tab]
  )

  const filteredList = useMemo(() => {
    const clean = localQuery.trim().toLowerCase()
    const base = !clean
      ? list
      : list.filter(
          (t) =>
            t.title.toLowerCase().includes(clean) ||
            t.artist.toLowerCase().includes(clean) ||
            (t.album || '').toLowerCase().includes(clean)
        )
    return sortTracksList(base, libSortBy, libSortDir)
  }, [list, localQuery, libSortBy, libSortDir])

  const sortedLocalPlaylistTracks = useMemo(
    () => sortTracksList(openedLocalPlaylistTracks, plSortBy, plSortDir),
    [openedLocalPlaylistTracks, plSortBy, plSortDir]
  )

  const sortedOpenPlTracks = useMemo(
    () => (openPl ? sortTracksList(openPl.tracks, plSortBy, plSortDir) : []),
    [openPl, plSortBy, plSortDir]
  )

  const updateLibSort = (nextField: TrackSortField): void => {
    setLibSortBy(nextField)
    saveStoredSort('wave_library_sort', nextField)
    const defaultDir: TrackSortDir = nextField === 'addedAt' ? 'desc' : 'asc'
    setLibSortDir(defaultDir)
    saveStoredSort('wave_library_sort_dir', defaultDir)
  }

  const toggleLibSortDir = (): void => {
    const nextDir: TrackSortDir = libSortDir === 'desc' ? 'asc' : 'desc'
    setLibSortDir(nextDir)
    saveStoredSort('wave_library_sort_dir', nextDir)
  }

  const updatePlSort = (nextField: TrackSortField): void => {
    setPlSortBy(nextField)
    saveStoredSort('wave_playlist_sort', nextField)
    const defaultDir: TrackSortDir = nextField === 'addedAt' ? 'desc' : 'asc'
    setPlSortDir(defaultDir)
    saveStoredSort('wave_playlist_sort_dir', defaultDir)
  }

  const togglePlSortDir = (): void => {
    const nextDir: TrackSortDir = plSortDir === 'desc' ? 'asc' : 'desc'
    setPlSortDir(nextDir)
    saveStoredSort('wave_playlist_sort_dir', nextDir)
  }
  const doScan = async (): Promise<void> => {
    setScan(0)
    await window.api.scanFolder()
    setScan(null)
    reload()
  }
  const showLocalPlaylist = async (pl: LocalPlaylist): Promise<void> => {
    setOpenPl(null)
    setLoadingPl(true)
    try {
      await openLocalPlaylist(pl)
    } finally {
      setLoadingPl(false)
    }
  }
  const showYandexPlaylist = async (pl: YandexPlaylistItem): Promise<void> => {
    clearOpenedLocalPlaylist()
    setLoadingPl(true)
    try {
      const tracks = await window.api.yandexPlaylistTracks(pl.uid, pl.kind)
      setOpenPl({ title: pl.title, source: 'yandex', isLikes: pl.isLikes, tracks })
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Не удалось загрузить плейлист Яндекс Музыки')
    } finally {
      setLoadingPl(false)
    }
  }
  const openSpotifyPlaylist = async (pl: SpotifyPlaylistItem, autoPlay = false): Promise<void> => {
    clearOpenedLocalPlaylist()
    setLoadingPl(true)
    try {
      const tracks = await window.api.spotifyPlaylistTracks(pl.id)
      setOpenPl({ title: pl.title, source: 'spotify', isLikes: pl.isLiked, tracks })
      if (pl.isLiked) {
        const f = await window.api.flags()
        useStore.setState({ liked: new Set(f.liked), cached: new Set(f.cached) })
      }
      if (!tracks.length) {
        notify('В плейлисте Spotify нет доступных треков (см. консоль для ответа API)')
      } else if (autoPlay) {
        playList(tracks, 0)
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Ошибка загрузки плейлиста Spotify')
    } finally {
      setLoadingPl(false)
    }
  }
  const openSoundCloudPlaylist = async (pl: SoundCloudPlaylistItem, autoPlay = false): Promise<void> => {
    clearOpenedLocalPlaylist()
    setLoadingPl(true)
    try {
      const tracks = await window.api.soundcloudPlaylistTracks(pl.id)
      setOpenPl({ title: pl.title, source: 'soundcloud', isLikes: pl.isLikes, tracks })
      if (pl.isLikes) {
        const f = await window.api.flags()
        useStore.setState({ liked: new Set(f.liked), cached: new Set(f.cached) })
      }
      if (!tracks.length) {
        notify('В плейлисте SoundCloud нет доступных треков')
      } else if (autoPlay) {
        playList(tracks, 0)
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Ошибка загрузки плейлиста SoundCloud')
    } finally {
      setLoadingPl(false)
    }
  }

  const totalPlaylists =
    yandexPlaylists.length +
    spotifyPlaylists.length +
    soundcloudPlaylists.length +
    localPlaylists.length +
    social.sharedPlaylists.length
  const tabs = [
    ['all', 'Все'],
    ['playlists', `Плейлисты (${totalPlaylists})`],
    ['yandex', 'Яндекс'],
    ['soundcloud', 'SoundCloud'],
    ['local', 'Локальные']
  ] as const

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Моя медиатека</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {spotify.connected && (
            <button
              onClick={() => void syncSpotifyLikes()}
              className="flex items-center gap-2 bg-[#1DB954]/15 hover:bg-[#1DB954]/25 text-[#1ED760] border border-[#1DB954]/30 font-semibold rounded-full px-4 py-2 text-sm active:scale-95 transition-all"
            >
              <RefreshCw size={15} /> Синхронизировать Spotify
            </button>
          )}
          {yandex.connected && (
            <button
              onClick={() => void syncYandexLikes()}
              className="flex items-center gap-2 bg-[#FFCC00]/15 hover:bg-[#FFCC00]/25 text-[#FFCC00] border border-[#FFCC00]/30 font-semibold rounded-full px-4 py-2 text-sm active:scale-95 transition-all"
            >
              <RefreshCw size={15} /> Синхронизировать Яндекс
            </button>
          )}
          {soundcloud.connected && (
            <button
              onClick={() => void syncSoundCloudLikes()}
              className="flex items-center gap-2 bg-[#FF5500]/15 hover:bg-[#FF5500]/25 text-[#FF7733] border border-[#FF5500]/35 font-semibold rounded-full px-4 py-2 text-sm active:scale-95 transition-all"
            >
              <RefreshCw size={15} /> Синхронизировать SoundCloud
            </button>
          )}
          <button
            onClick={() => void doScan()}
            className="flex items-center gap-2 bg-accent text-black font-bold rounded-full px-4 py-2 hover:scale-105 active:scale-95 transition-transform text-sm shadow-[0_6px_20px_rgba(30,215,96,0.3)]"
          >
            <FolderPlus size={17} /> {scan !== null ? `Сканирую… ${scan}` : 'Добавить папку'}
          </button>
        </div>
      </div>
      <div className="flex gap-2 mt-5 flex-wrap">
        {tabs.map(([id, l]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-4 py-1.5 rounded-full text-sm active:scale-95 transition-all border ${
              tab === id
                ? 'bg-white text-black font-bold border-white shadow'
                : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/10'
            }`}
          >
            {l}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setView('downloads')}
          className="px-4 py-1.5 rounded-full text-sm active:scale-95 transition-all border bg-white/5 hover:bg-white/10 text-zinc-300 border-white/10 flex items-center gap-1.5"
        >
          <Download size={14} className="text-[#00F5D4]" /> Скачанное
        </button>
      </div>

      {tab === 'playlists' ? (
        <div className="mt-6">
          <div className="flex items-center gap-2 mb-5">
            <button
              onClick={() => setPlSubTab('personal')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                plSubTab === 'personal'
                  ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black border-transparent shadow'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/10'
              }`}
            >
              Мои плейлисты ({yandexPlaylists.length + spotifyPlaylists.length + soundcloudPlaylists.length + localPlaylists.length})
            </button>
            <button
              onClick={() => setPlSubTab('shared')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                plSubTab === 'shared'
                  ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black border-transparent shadow'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/10'
              }`}
            >
              Совместные ({social.sharedPlaylists.length})
            </button>
          </div>

          {plSubTab === 'shared' ? (
            <SharedPlaylistsSection />
          ) : yandexPlaylists.length + spotifyPlaylists.length + soundcloudPlaylists.length + localPlaylists.length === 0 ? (
            <p className="text-zinc-400 mt-4">
              Плейлистов пока нет. Войдите в Яндекс Музыку, Spotify или SoundCloud в левой панели, либо импортируйте плейлист в разделе «Импорт музыки».
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
              {yandexPlaylists.map((pl) => (
                <PlaylistCard
                  key={`ym-${pl.uid}-${pl.kind}`}
                  title={pl.title}
                  subtitle={`${pl.count} треков`}
                  cover={pl.cover}
                  badge="yandex"
                  borderClass="border-[#FFCC00]/20"
                  customCover={
                    pl.isLikes ? (
                      <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-[#FFCC00] via-amber-600 to-zinc-950 flex items-center justify-center shadow-md">
                        <Heart size={42} className="fill-white text-white drop-shadow" />
                      </div>
                    ) : undefined
                  }
                  onOpen={() => void showYandexPlaylist(pl)}
                  onPlay={async () => {
                    const tracks = await window.api.yandexPlaylistTracks(pl.uid, pl.kind)
                    if (tracks.length) playList(tracks, 0)
                  }}
                />
              ))}

              {spotifyPlaylists.map((pl) => (
                <PlaylistCard
                  key={`sp-${pl.id}`}
                  title={pl.title}
                  subtitle={`${pl.count} треков`}
                  cover={pl.cover}
                  badge="spotify"
                  borderClass="border-[#1DB954]/20"
                  customCover={
                    pl.isLiked ? (
                      <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-indigo-500 to-[#1DB954] flex items-center justify-center shadow-md">
                        <Heart size={42} className="fill-white text-white drop-shadow" />
                      </div>
                    ) : undefined
                  }
                  onOpen={() => void openSpotifyPlaylist(pl, false)}
                  onPlay={() => void openSpotifyPlaylist(pl, true)}
                />
              ))}

              {soundcloudPlaylists.map((pl) => (
                <PlaylistCard
                  key={`sc-${pl.id}`}
                  title={pl.title}
                  subtitle={`${pl.count} треков`}
                  cover={pl.cover}
                  badge="soundcloud"
                  borderClass="border-[#FF5500]/25"
                  customCover={
                    pl.isLikes ? (
                      <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-[#FF5500] via-orange-600 to-zinc-950 flex items-center justify-center shadow-md">
                        <Heart size={42} className="fill-white text-white drop-shadow" />
                      </div>
                    ) : undefined
                  }
                  onOpen={() => void openSoundCloudPlaylist(pl, false)}
                  onPlay={() => void openSoundCloudPlaylist(pl, true)}
                />
              ))}

              {localPlaylists.map((pl) => (
                <PlaylistCard
                  key={`loc-${pl.id}`}
                  title={pl.title}
                  subtitle={pl.description ? `${pl.count} тр. · ${pl.description}` : `${pl.count} треков`}
                  cover={pl.cover}
                  badge={playlistBadgeSource(pl.sourceUrl)}
                  borderClass={openedLocalPlaylistId === pl.id ? 'border-[#00F5D4]/50' : 'border-white/10'}
                  onOpen={() => void showLocalPlaylist(pl)}
                  onPlay={async () => {
                    const tracks = await window.api.localPlaylistTracks(pl.id)
                    if (tracks.length) playList(tracks, 0)
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setPlaylistMenu({ playlist: pl, x: e.clientX, y: e.clientY })
                  }}
                  footer={
                    <div className="flex items-center justify-between pt-1 border-t border-white/5">
                      <button
                        onClick={async () => {
                          const tracks = await window.api.localPlaylistTracks(pl.id)
                          if (tracks.length) void likeAll(tracks)
                        }}
                        className="text-xs text-zinc-400 hover:text-accent flex items-center gap-1 active:scale-95 transition-all"
                        title="Добавить все треки в избранное"
                      >
                        <Heart size={13} /> В избранное
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEditPlaylistModal(pl)
                          }}
                          className="p-1 rounded-lg text-zinc-400 hover:text-[#00F5D4] hover:bg-white/10 active:scale-95 transition-all"
                          title="Редактировать плейлист"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openDeletePlaylistModal(pl)
                          }}
                          className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                          title="Удалить плейлист"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  }
                />
              ))}
            </div>
          )}

          {plSubTab === 'personal' && loadingPl && (
            <div className="mt-6 flex items-center gap-2 text-zinc-400 text-sm">
              <Loader2 size={16} className="animate-spin text-accent" /> Загружаю треки плейлиста…
            </div>
          )}

          {plSubTab === 'personal' && activeLocalPl && (
            <div className="mt-8 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5 shadow-xl">
              <div className="flex flex-col gap-4 mb-5">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => openEditPlaylistModal(activeLocalPl)}
                      className="group relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden shrink-0 border border-white/15 shadow-lg focus:outline-none focus:ring-2 focus:ring-[#00F5D4]/60"
                      title="Нажмите, чтобы изменить обложку и данные плейлиста"
                    >
                      <Cover src={activeLocalPl.cover} className="w-full h-full" />
                      <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white">
                        <Pencil size={16} className="text-[#00F5D4]" />
                        <span>Изменить</span>
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditPlaylistModal(activeLocalPl)}
                          className="group inline-flex items-center gap-2 text-left min-w-0 max-w-full"
                          title="Редактировать плейлист"
                        >
                          <h2 className="text-2xl sm:text-3xl font-extrabold text-white group-hover:text-[#00F5D4] transition-colors truncate">
                            {activeLocalPl.title}
                          </h2>
                          <Pencil
                            size={15}
                            className="text-zinc-500 opacity-0 group-hover:opacity-100 group-hover:text-[#00F5D4] transition-all shrink-0"
                          />
                        </button>
                        <SourceBadge source={playlistBadgeSource(activeLocalPl.sourceUrl)} />
                      </div>
                      {activeLocalPl.description && (
                        <p className="text-xs sm:text-sm text-zinc-300 mt-1.5 leading-relaxed max-w-2xl whitespace-pre-line break-words">
                          {activeLocalPl.description}
                        </p>
                      )}
                      <div className="text-xs text-zinc-400 mt-1.5">
                        Пользовательский плейлист · {openedLocalPlaylistTracks.length} треков
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById(`playlist-track-search-${activeLocalPl.id}`)
                        input?.scrollIntoView({ block: 'center' })
                        input?.focus({ preventScroll: true })
                      }}
                      className="rounded-full border border-white/15 bg-white/5 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 active:scale-95 transition-all"
                    >
                      + Добавить треки
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditPlaylistModal(activeLocalPl)}
                      className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 active:scale-95 transition-all"
                      title="Редактировать плейлист"
                    >
                      <Pencil size={13} className="text-[#00F5D4]" /> Редактировать
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        if (headerMoreRect) setHeaderMoreRect(null)
                        else setHeaderMoreRect(e.currentTarget.getBoundingClientRect())
                      }}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center active:scale-95 transition-all ${
                        headerMoreRect
                          ? 'bg-white/20 border-white/30 text-white'
                          : 'bg-white/10 hover:bg-white/15 border-white/10 text-zinc-300 hover:text-white'
                      }`}
                      title="Ещё действия с плейлистом"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <PlaylistActionBar
                    title={activeLocalPl.title}
                    tracks={sortedLocalPlaylistTracks}
                    localId={activeLocalPl.id}
                    onDelete={() => openDeletePlaylistModal(activeLocalPl)}
                  />
                  {openedLocalPlaylistTracks.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={plSortBy}
                        onChange={(e) => updatePlSort(e.target.value as TrackSortField)}
                        aria-label="Сортировка плейлиста"
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white outline-none cursor-pointer transition-colors"
                      >
                        <option value="addedAt" className="bg-zinc-900">По дате добавления</option>
                        <option value="custom" className="bg-zinc-900">Порядок плейлиста</option>
                        <option value="title" className="bg-zinc-900">По названию</option>
                        <option value="artist" className="bg-zinc-900">По исполнителю</option>
                        <option value="duration" className="bg-zinc-900">По длительности</option>
                      </select>
                      <button
                        type="button"
                        onClick={togglePlSortDir}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1 active:scale-95 transition-all"
                        title={plSortDir === 'desc' ? 'Сначала новые / по убыванию' : 'Сначала старые / по возрастанию'}
                      >
                        {plSortDir === 'desc' ? <ArrowDown size={13} className="text-[#00F5D4]" /> : <ArrowUp size={13} className="text-[#00F5D4]" />}
                        <span>{plSortBy === 'addedAt' ? (plSortDir === 'desc' ? 'Новые' : 'Старые') : plSortDir === 'desc' ? '↓' : '↑'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {openedLocalPlaylistTracks.length === 0 ? (
                <div className="py-8 text-center text-sm text-zinc-400">
                  В этом плейлисте пока нет треков.
                </div>
              ) : (
                <TrackList
                  tracks={sortedLocalPlaylistTracks}
                  onRemoveFromPlaylist={(tr) => void removeTrackFromPlaylist(activeLocalPl.id, tr.id)}
                />
              )}
              <PlaylistTrackSearch key={activeLocalPl.id} playlistId={activeLocalPl.id} tracks={openedLocalPlaylistTracks} />
            </div>
          )}

          {plSubTab === 'personal' && !activeLocalPl && openPl && (
            <div className="mt-8 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
              <div className="flex flex-col gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-2xl font-bold text-white">{openPl.title}</h2>
                    <SourceBadge source={openPl.source} />
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">{openPl.tracks.length} треков</div>
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <PlaylistActionBar
                    title={openPl.title}
                    tracks={sortedOpenPlTracks}
                    isLikes={openPl.isLikes}
                  />
                  {openPl.tracks.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={plSortBy}
                        onChange={(e) => updatePlSort(e.target.value as TrackSortField)}
                        aria-label="Сортировка плейлиста"
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white outline-none cursor-pointer transition-colors"
                      >
                        <option value="addedAt" className="bg-zinc-900">По дате добавления</option>
                        <option value="custom" className="bg-zinc-900">Порядок плейлиста</option>
                        <option value="title" className="bg-zinc-900">По названию</option>
                        <option value="artist" className="bg-zinc-900">По исполнителю</option>
                        <option value="duration" className="bg-zinc-900">По длительности</option>
                      </select>
                      <button
                        type="button"
                        onClick={togglePlSortDir}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1 active:scale-95 transition-all"
                        title={plSortDir === 'desc' ? 'Сначала новые / по убыванию' : 'Сначала старые / по возрастанию'}
                      >
                        {plSortDir === 'desc' ? <ArrowDown size={13} className="text-[#00F5D4]" /> : <ArrowUp size={13} className="text-[#00F5D4]" />}
                        <span>{plSortBy === 'addedAt' ? (plSortDir === 'desc' ? 'Новые' : 'Старые') : plSortDir === 'desc' ? '↓' : '↑'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <TrackList tracks={sortedOpenPlTracks} />
            </div>
          )}

          {playlistMenu && (
            <PlaylistContextMenu
              playlist={playlistMenu.playlist}
              anchor={{ x: playlistMenu.x, y: playlistMenu.y }}
              onClose={() => setPlaylistMenu(null)}
            />
          )}
          {headerMoreRect && activeLocalPl && (
            <PlaylistHeaderMorePopover
              anchorRect={headerMoreRect}
              playlist={activeLocalPl}
              onClose={() => setHeaderMoreRect(null)}
            />
          )}
        </div>
      ) : (
        <div className="mt-5">
          {list.length > 0 && (
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                <input
                  type="text"
                  value={localQuery}
                  onChange={(e) => setLocalQuery(e.target.value)}
                  placeholder="Поиск по трекам, артистам, альбомам..."
                  className="w-full bg-zinc-900/70 backdrop-blur-xl border border-white/10 focus:border-[#00F5D4]/60 rounded-2xl py-2.5 pl-10 pr-9 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none transition-colors shadow-inner"
                />
                {localQuery && (
                  <button
                    type="button"
                    onClick={() => setLocalQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
                    title="Очистить поиск"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {localQuery.trim() && (
                  <span className="text-xs text-zinc-400 tabular-nums">
                    Найдено: <b className="text-white">{filteredList.length}</b> из {list.length}
                  </span>
                )}
                <select
                  value={libSortBy}
                  onChange={(e) => updateLibSort(e.target.value as TrackSortField)}
                  aria-label="Сортировка библиотеки"
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white outline-none cursor-pointer transition-colors"
                >
                  <option value="addedAt" className="bg-zinc-900">По дате добавления</option>
                  <option value="title" className="bg-zinc-900">По названию</option>
                  <option value="artist" className="bg-zinc-900">По исполнителю</option>
                  <option value="duration" className="bg-zinc-900">По длительности</option>
                </select>
                <button
                  type="button"
                  onClick={toggleLibSortDir}
                  className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1 active:scale-95 transition-all"
                  title={libSortDir === 'desc' ? 'Сначала новые / по убыванию' : 'Сначала старые / по возрастанию'}
                >
                  {libSortDir === 'desc' ? <ArrowDown size={13} className="text-[#00F5D4]" /> : <ArrowUp size={13} className="text-[#00F5D4]" />}
                  <span>{libSortBy === 'addedAt' ? (libSortDir === 'desc' ? 'Новые' : 'Старые') : libSortDir === 'desc' ? 'Я–А' : 'А–Я'}</span>
                </button>
              </div>
            </div>
          )}

          {list.length === 0 ? (
            <p className="text-zinc-400 mt-8">
              Здесь пока пусто. Добавьте папку с музыкой, войдите в Яндекс Музыку / Spotify или скачайте трек.
            </p>
          ) : filteredList.length === 0 ? (
            <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-8 text-center flex flex-col items-center gap-3 mt-2">
              <span className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
                <SearchIcon size={22} />
              </span>
              <div className="text-sm font-semibold text-white">
                По запросу «{localQuery.trim()}» ничего не найдено
              </div>
              <button
                type="button"
                onClick={() => setLocalQuery('')}
                className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white active:scale-95 transition-all"
              >
                Сбросить поиск
              </button>
            </div>
          ) : (
            <TrackList tracks={filteredList} />
          )}
        </div>
      )}
    </div>
  )
}

function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 МБ'
  const mb = bytes / (1024 * 1024)
  return mb >= 100 ? `${mb.toFixed(0)} МБ` : `${mb.toFixed(1)} МБ`
}

export function DownloadsView() {
  const setView = useStore((s) => s.setView)
  const {
    offlineTracks,
    offlineCacheStats,
    current,
    playing,
    liked,
    playList,
    toggle,
    toggleLike,
    deleteOfflineTrack,
    clearOfflineCache,
    refreshOfflineCache
  } = useStore(
    useShallow((s) => ({
      offlineTracks: s.offlineTracks,
      offlineCacheStats: s.offlineCacheStats,
      current: s.current,
      playing: s.playing,
      liked: s.liked,
      playList: s.playList,
      toggle: s.toggle,
      toggleLike: s.toggleLike,
      deleteOfflineTrack: s.deleteOfflineTrack,
      clearOfflineCache: s.clearOfflineCache,
      refreshOfflineCache: s.refreshOfflineCache
    }))
  )
  const [filter, setFilter] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    void refreshOfflineCache()
  }, [refreshOfflineCache])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return offlineTracks
    return offlineTracks.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.artist.toLowerCase().includes(q) ||
        (item.album || '').toLowerCase().includes(q)
    )
  }, [offlineTracks, filter])

  const asTracks: Track[] = useMemo(
    () =>
      filtered.map((it) => ({
        id: it.trackId,
        title: it.title,
        artist: it.artist,
        album: it.album,
        duration: it.duration,
        cover: it.cover,
        genre: '',
        source: it.source,
        ref: it.ref,
        liked: liked.has(it.trackId),
        cached: true
      })),
    [filtered, liked]
  )

  const playShuffled = useCallback((): void => {
    if (!asTracks.length) return
    const copy = [...asTracks]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    playList(copy, 0)
  }, [asTracks, playList])

  return (
    <div>
      <button
        type="button"
        onClick={() => setView('library')}
        className="mb-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-zinc-400 hover:bg-white/10 hover:text-white active:scale-95 transition-all"
      >
        <Library size={14} /> Моя медиатека
      </button>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#1DB954]/25 to-[#00F5D4]/20 border border-[#00F5D4]/30 text-[#00F5D4] flex items-center justify-center shadow-lg">
              <Download size={22} />
            </span>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white">Скачанное</h1>
              <div className="text-xs text-zinc-400 mt-0.5 flex items-center gap-2 flex-wrap">
                <span className="text-accent font-semibold flex items-center gap-1">
                  <CheckCircle2 size={12} /> Офлайн-доступ без интернета
                </span>
                <span>·</span>
                <span>{offlineCacheStats.trackCount} треков</span>
                <span>·</span>
                <span className="text-[#00F5D4] font-semibold tabular-nums">
                  {formatBytesMb(offlineCacheStats.totalBytes)} на диске
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {asTracks.length > 0 && (
            <>
              <button
                onClick={() => playList(asTracks, 0)}
                className="bg-accent text-black font-bold text-sm rounded-full px-5 py-2 flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-transform shadow-[0_6px_20px_rgba(30,215,96,0.35)]"
              >
                <Play size={14} className="fill-black" /> Играть все
              </button>
              <button
                onClick={playShuffled}
                className="bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-sm rounded-full px-4 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <Shuffle size={14} className="text-[#00F5D4]" /> Перемешать
              </button>
            </>
          )}
          <button
            onClick={() => void window.api.openOfflineCacheFolder()}
            className="bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
            title="Открыть папку offline_cache в Проводнике"
          >
            <FolderOpen size={14} /> Папка кэша
          </button>
          {offlineCacheStats.trackCount > 0 && (
            <button
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true)
                  setTimeout(() => setConfirmClear(false), 4500)
                  return
                }
                setConfirmClear(false)
                void clearOfflineCache()
              }}
              className={`border font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all ${
                confirmClear
                  ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.45)]'
                  : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
              }`}
            >
              <Trash2 size={14} />
              {confirmClear ? 'Подтвердить очистку' : 'Очистить кэш'}
            </button>
          )}
        </div>
      </div>

      {offlineTracks.length > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap mt-5">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Поиск по трекам, артистам, альбомам..."
              className="w-full bg-zinc-900/70 backdrop-blur-xl border border-white/10 focus:border-[#00F5D4]/60 rounded-2xl py-2.5 pl-10 pr-9 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none transition-colors shadow-inner"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
                title="Очистить поиск"
              >
                <X size={14} />
              </button>
            )}
          </div>
          {filter.trim() && (
            <span className="text-xs text-zinc-400 tabular-nums">
              Найдено: <b className="text-white">{filtered.length}</b> из {offlineTracks.length}
            </span>
          )}
        </div>
      )}

      <div className="mt-5">
        {offlineTracks.length === 0 ? (
          <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-8 text-center flex flex-col items-center gap-3">
            <span className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
              <HardDrive size={26} />
            </span>
            <div className="text-base font-bold text-white">Офлайн-кэш пока пуст</div>
            <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
              Нажмите иконку <Download size={12} className="inline text-[#00F5D4] mx-0.5" /> на карточке любого трека или
              кнопку <span className="text-white font-semibold">«Скачать плейлист для офлайна»</span> в шапке плейлиста.
              Сохранённые треки запускаются мгновенно с диска без запросов в сеть.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-8 text-center flex flex-col items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
              <SearchIcon size={22} />
            </span>
            <div className="text-sm font-semibold text-white">
              По запросу «{filter.trim()}» ничего не найдено
            </div>
            <button
              type="button"
              onClick={() => setFilter('')}
              className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white active:scale-95 transition-all"
            >
              Сбросить поиск
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filtered.map((item, idx) => {
              const track = asTracks[idx]
              const active = current?.id === track.id
              const dateStr = new Date(item.downloadedAt).toLocaleDateString('ru-RU', {
                day: '2-digit',
                month: 'short'
              })
              return (
                <div
                  key={item.trackKey}
                  onDoubleClick={() => playList(asTracks, idx)}
                  className={`track-row-opt group grid grid-cols-[2.25rem_1fr_auto_auto] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-colors ${
                    active ? 'bg-white/[0.07] border border-white/10' : 'border border-transparent'
                  }`}
                >
                  <button
                    onClick={() => (active ? toggle() : playList(asTracks, idx))}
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
                    <Cover src={item.cover} className="w-10 h-10 rounded-lg shrink-0 shadow" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`truncate font-semibold text-sm ${active ? 'text-accent' : 'text-white'}`}>
                          {item.title}
                        </span>
                        <SourceBadge source={item.source} compact />
                        <span
                          title="Доступно офлайн — играет напрямую с диска"
                          className="inline-flex items-center text-accent shrink-0"
                        >
                          <CheckCircle2 size={13} />
                        </span>
                      </div>
                      <div className="truncate text-xs text-zinc-400 mt-0.5">
                        {item.artist}
                        {item.album ? ` · ${item.album}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 text-zinc-400">
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10.5px] font-semibold text-zinc-300 tabular-nums">
                      {formatBytesMb(item.sizeBytes)}
                    </span>
                    <span className="hidden md:inline text-[11px] text-zinc-500 tabular-nums">{dateStr}</span>
                    <button
                      onClick={() => void toggleLike(track)}
                      title="Лайк"
                      className="active:scale-95 transition-transform"
                    >
                      <Heart
                        size={16}
                        className={liked.has(track.id) ? 'fill-accent text-accent' : 'opacity-0 group-hover:opacity-100 hover:text-white'}
                      />
                    </button>
                    <button
                      onClick={() => void deleteOfflineTrack(item.trackKey)}
                      className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                      title="Удалить с диска"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="w-12 text-right text-xs text-zinc-400 tabular-nums">{fmt(item.duration)}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export function ImportView() {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [err, setErr] = useState('')
  const [imported, setImported] = useState<{ id: number; title: string; tracks: Track[]; total: number } | null>(null)
  const [playlistMenu, setPlaylistMenu] = useState<{ playlist: LocalPlaylist; x: number; y: number } | null>(null)
  const [spLists, setSpLists] = useState<SpotifyPlaylistItem[]>([])
  const [spLoading, setSpLoading] = useState(false)
  const {
    localPlaylists,
    refreshPlaylists,
    playList,
    likeAll,
    openEditPlaylistModal,
    openDeletePlaylistModal,
    removeTrackFromPlaylist,
    spotify,
    spotifyBusy,
    loginSpotify,
    logoutSpotify,
    notify
  } = useStore(
    useShallow((s) => ({
      localPlaylists: s.localPlaylists,
      refreshPlaylists: s.refreshPlaylists,
      playList: s.playList,
      likeAll: s.likeAll,
      openEditPlaylistModal: s.openEditPlaylistModal,
      openDeletePlaylistModal: s.openDeletePlaylistModal,
      removeTrackFromPlaylist: s.removeTrackFromPlaylist,
      spotify: s.spotify,
      spotifyBusy: s.spotifyBusy,
      loginSpotify: s.loginSpotify,
      logoutSpotify: s.logoutSpotify,
      notify: s.notify
    }))
  )

  useEffect(() => window.api.onImportProgress(setProgress), [])

  useEffect(() => {
    if (!spotify.connected) {
      setSpLists([])
      return
    }
    setSpLoading(true)
    window.api
      .spotifyPlaylists()
      .then(setSpLists)
      .catch(() => setSpLists([]))
      .finally(() => setSpLoading(false))
  }, [spotify.connected])

  const runSpotifyImport = async (pl: SpotifyPlaylistItem): Promise<void> => {
    if (busy) return
    setBusy(true)
    setErr('')
    setProgress({ stage: 'parsing', done: 0, total: pl.count, found: 0, title: pl.title })
    try {
      const res = await window.api.spotifyImportPlaylist(pl.id, pl.title)
      setImported({ id: res.playlist.id, title: res.playlist.title, tracks: res.tracks, total: res.total })
      await refreshPlaylists()
      notify(`Импортировано ${res.matched} из ${res.total} треков`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const runUrlImport = async (): Promise<void> => {
    if (!url.trim() || busy) return
    setBusy(true)
    setErr('')
    setProgress({ stage: 'parsing', done: 0, total: 0, found: 0 })
    try {
      const res = await window.api.importUrl(url.trim())
      setImported({ id: res.playlist.id, title: res.playlist.title, tracks: res.tracks, total: res.total })
      setUrl('')
      await refreshPlaylists()
      notify(`Импортировано ${res.matched} из ${res.total} треков`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const runFileImport = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      const res = await window.api.importFile()
      if (res) {
        setImported({ id: res.playlist.id, title: res.playlist.title, tracks: res.tracks, total: res.total })
        await refreshPlaylists()
        notify(`Импортировано ${res.matched} из ${res.total} треков`)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Keep imported preview in sync if user edits or deletes it via global modals
  useEffect(() => {
    if (!imported) return
    const match = localPlaylists.find((p) => p.id === imported.id)
    if (!match) setImported(null)
    else if (match.title !== imported.title) setImported((cur) => (cur ? { ...cur, title: match.title } : null))
  }, [localPlaylists, imported])

  const requestDeleteImported = (id: number): void => {
    const match = localPlaylists.find((p) => p.id === id)
    if (match) openDeletePlaylistModal(match)
  }

  const pct =
    progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-2">
        <CloudDownload size={30} className="text-accent" />
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Импорт музыки</h1>
      </div>
      <p className="text-zinc-400 text-sm mb-6">
        Переносите публичные и личные плейлисты из Spotify, Яндекс Музыки, SoundCloud, Deezer и YouTube или загружайте экспорт CSV / JSON.
      </p>

      <div className="mb-5 bg-gradient-to-r from-[#1DB954]/15 via-zinc-900/60 to-zinc-900/50 backdrop-blur-xl border border-[#1DB954]/30 rounded-2xl p-5 shadow-lg">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="font-bold text-base flex items-center gap-2 text-white">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1DB954] shadow-[0_0_10px_#1DB954]" />
              Spotify OAuth 2.0 (PKCE)
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              {spotify.connected
                ? `Вы вошли как ${spotify.profile?.name ?? 'Spotify'}${spotify.profile?.email ? ` (${spotify.profile.email})` : ''} · Токен обновляется автоматически`
                : 'Войдите через Spotify, чтобы импортировать «Любимые треки» и личные/приватные плейлисты напрямую.'}
            </p>
          </div>
          {spotify.connected ? (
            <button
              onClick={() => void logoutSpotify()}
              className="bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 text-white font-semibold rounded-full px-4 py-2 text-xs flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <LogOut size={14} /> Выйти из Spotify
            </button>
          ) : (
            <button
              onClick={() => void loginSpotify()}
              disabled={spotifyBusy}
              className="bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-50 text-black font-bold rounded-full px-5 py-2.5 text-sm flex items-center gap-2 active:scale-95 transition-all shadow-md"
            >
              {spotifyBusy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
              {spotifyBusy ? 'Ожидание браузера…' : 'Войти через Spotify'}
            </button>
          )}
        </div>

        {spotify.connected && (
          <div className="mt-4">
            {spLoading ? (
              <div className="text-xs text-zinc-400 flex items-center gap-2">
                <Loader2 size={14} className="animate-spin text-[#1DB954]" /> Загружаю ваши плейлисты Spotify…
              </div>
            ) : spLists.length > 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-3 mt-2 max-h-64 overflow-y-auto pr-1">
                {spLists.map((pl) => (
                  <button
                    key={pl.id}
                    disabled={busy}
                    onClick={() => void runSpotifyImport(pl)}
                    className="text-left p-2.5 rounded-xl bg-black/35 hover:bg-white/10 disabled:opacity-50 border border-white/10 active:scale-95 transition-all flex items-center gap-2.5"
                  >
                    {pl.isLiked ? (
                      <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-500 to-[#1DB954] flex items-center justify-center shrink-0">
                        <Heart size={18} className="fill-white text-white" />
                      </div>
                    ) : (
                      <Cover src={pl.cover} className="w-10 h-10 rounded-lg shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate text-white">{pl.title}</div>
                      <div className="text-[11px] text-zinc-400">{pl.count} треков</div>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2 bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center gap-2 font-semibold mb-3 text-white">
            <Link2 size={18} className="text-[#00F5D4]" /> Импорт по публичной ссылке
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={url}
              disabled={busy}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runUrlImport()
              }}
              placeholder="Ссылка (Spotify, Яндекс Музыка, SoundCloud, Deezer) или код <iframe>..."
              className="flex-1 bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors"
            />
            <button
              onClick={() => void runUrlImport()}
              disabled={busy || !url.trim()}
              className="bg-accent disabled:opacity-40 text-black font-bold rounded-xl px-5 py-2.5 text-sm hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-2 shrink-0"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : null}
              Импорт
            </button>
          </div>
          <div className="text-xs text-zinc-400 mt-2.5">
            Поддержка: Яндекс Музыка (ссылка /playlists/…, /users/…, /iframe/… или HTML-код {'<iframe>'}), Spotify, Deezer, SoundCloud и YouTube.
          </div>
        </div>

        <div className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-lg">
          <div>
            <div className="flex items-center gap-2 font-semibold mb-2 text-white">
              <FileSpreadsheet size={18} className="text-accent" /> Импорт CSV / JSON
            </div>
            <p className="text-xs text-zinc-400">
              Колонки CSV: <code className="text-white/85">Artist, Track, Album</code> (совместимо с Exportify и бэкапами).
            </p>
          </div>
          <button
            onClick={() => void runFileImport()}
            disabled={busy}
            className="w-full bg-white/10 hover:bg-white/15 border border-white/10 disabled:opacity-40 text-white font-semibold rounded-xl py-2.5 text-sm active:scale-95 transition-all"
          >
            Выбрать CSV / JSON файл
          </button>
        </div>
      </div>

      {progress && (busy || progress.stage === 'done') && (
        <div className="mt-5 bg-black/45 backdrop-blur-xl border border-white/10 rounded-2xl p-4">
          <div className="flex justify-between text-sm mb-2">
            <span className="font-medium text-white">
              {progress.stage === 'parsing'
                ? 'Извлекаю список треков…'
                : progress.stage === 'captcha'
                  ? 'Яндекс Музыка запросила проверку — пройдите капчу в открывшемся окне…'
                  : progress.stage === 'matching'
                    ? `Подбираю треки и обложки${progress.title ? ` («${progress.title}»)` : ''}…`
                    : `Готово: «${progress.title}»`}
            </span>
            <span className="text-[#00F5D4] font-semibold tabular-nums">
              {progress.total > 0 ? `${progress.done} / ${progress.total} (найдено: ${progress.found})` : '…'}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(29,185,84,0.6)] transition-all duration-200"
              style={{ width: progress.stage === 'parsing' ? '20%' : `${pct}%` }}
            />
          </div>
        </div>
      )}

      {err && (
        <div className="mt-4 bg-rose-500/15 border border-rose-500/40 text-rose-200 rounded-2xl p-4 text-sm">{err}</div>
      )}

      {imported && (
        <div className="mt-6 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
          <div className="flex flex-col gap-3 mb-4">
            <div>
              <h2 className="text-2xl font-bold text-white">{imported.title}</h2>
              <div className="text-xs text-zinc-400">
                Сопоставлено {imported.tracks.length} из {imported.total} треков · Сохранено в «Мою медиатеку»
              </div>
            </div>
            <PlaylistActionBar
              title={imported.title}
              tracks={imported.tracks}
              localId={imported.id}
              onDelete={(id) => requestDeleteImported(id)}
            />
          </div>
          <TrackList
            tracks={imported.tracks}
            onRemoveFromPlaylist={(tr) => {
              void removeTrackFromPlaylist(imported.id, tr.id).then(() => {
                setImported((cur) =>
                  cur && cur.id === imported.id
                    ? { ...cur, tracks: cur.tracks.filter((x) => x.id !== tr.id) }
                    : cur
                )
              })
            }}
          />
        </div>
      )}

      {localPlaylists.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center gap-2 text-lg font-bold mb-3.5 text-white">
            <ListMusic size={20} className="text-accent" /> Сохранённые импорты
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(185px,1fr))] gap-4">
            {localPlaylists.map((pl) => (
              <PlaylistCard
                key={pl.id}
                title={pl.title}
                subtitle={pl.description ? `${pl.count} тр. · ${pl.description}` : `${pl.count} треков`}
                cover={pl.cover}
                badge={playlistBadgeSource(pl.sourceUrl)}
                onOpen={async () => {
                  const tracks = await window.api.localPlaylistTracks(pl.id)
                  setImported({ id: pl.id, title: pl.title, tracks, total: tracks.length })
                }}
                onPlay={async () => {
                  const tracks = await window.api.localPlaylistTracks(pl.id)
                  if (tracks.length) playList(tracks, 0)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setPlaylistMenu({ playlist: pl, x: e.clientX, y: e.clientY })
                }}
                footer={
                  <div className="flex items-center justify-between pt-1 border-t border-white/5">
                    <button
                      onClick={async () => {
                        const tracks = await window.api.localPlaylistTracks(pl.id)
                        if (tracks.length) void likeAll(tracks)
                      }}
                      className="text-xs text-zinc-400 hover:text-accent flex items-center gap-1 active:scale-95 transition-all"
                      title="Добавить все треки в избранное"
                    >
                      <Heart size={13} /> В избранное
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openEditPlaylistModal(pl)
                        }}
                        className="p-1 rounded-lg text-zinc-400 hover:text-[#00F5D4] hover:bg-white/10 active:scale-95 transition-all"
                        title="Редактировать плейлист"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openDeletePlaylistModal(pl)
                        }}
                        className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                        title="Удалить плейлист"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                }
              />
            ))}
          </div>
          {playlistMenu && (
            <PlaylistContextMenu
              playlist={playlistMenu.playlist}
              anchor={{ x: playlistMenu.x, y: playlistMenu.y }}
              onClose={() => setPlaylistMenu(null)}
            />
          )}
        </div>
      )}
    </div>
  )
}

export function WaveView() {
  const {
    startWave,
    startMoodMix,
    jumpInQueue,
    toggle,
    changeWaveVibe,
    waveMode,
    waveSource,
    setWaveSource,
    setDiscoveryMode,
    toggleWaveTimeAdapt,
    clearFriendBlend,
    dislikeTrack,
    toggleLike,
    download,
    liked,
    cached,
    offlineKeys,
    downloading,
    activeVibe,
    blendFriend,
    manualWaveIds,
    current,
    playing,
    queue,
    index,
    prefetchInfo,
    yandex,
    spotify,
    soundcloud,
    settings,
    updateSettings,
    loginYandex,
    loginSoundCloud
  } = useStore(
    useShallow((s) => ({
      startWave: s.startWave,
      startMoodMix: s.startMoodMix,
      jumpInQueue: s.jumpInQueue,
      toggle: s.toggle,
      changeWaveVibe: s.changeWaveVibe,
      waveMode: s.waveMode,
      waveSource: s.waveSource,
      setWaveSource: s.setWaveSource,
      setDiscoveryMode: s.setDiscoveryMode,
      toggleWaveTimeAdapt: s.toggleWaveTimeAdapt,
      clearFriendBlend: s.clearFriendBlend,
      dislikeTrack: s.dislikeTrack,
      toggleLike: s.toggleLike,
      download: s.download,
      liked: s.liked,
      cached: s.cached,
      offlineKeys: s.offlineKeys,
      downloading: s.downloading,
      activeVibe: s.activeVibe,
      blendFriend: s.blendFriend,
      manualWaveIds: s.manualWaveIds,
      current: s.current,
      playing: s.playing,
      queue: s.queue,
      index: s.index,
      prefetchInfo: s.prefetchInfo,
      yandex: s.yandex,
      spotify: s.spotify,
      soundcloud: s.soundcloud,
      settings: s.settings,
      updateSettings: s.updateSettings,
      loginYandex: s.loginYandex,
      loginSoundCloud: s.loginSoundCloud
    }))
  )
  const [prefs, setPrefs] = useState<Pref[]>([])
  const [stats, setStats] = useState<LibraryStats | null>(null)

  const hourNow = new Date().getHours()
  const timeOfDayLabel =
    hourNow >= 6 && hourNow < 12
      ? 'Утро · бодрый темп'
      : hourNow >= 12 && hourNow < 18
        ? 'День · баланс'
        : hourNow >= 18 && hourNow < 23
          ? 'Вечер · атмосфера'
          : 'Ночь · спокойный поток'

  const refresh = (): void => {
    if (document.hidden || useStore.getState().windowHidden) return
    void window.api.prefs().then(setPrefs)
    void window.api.stats().then(setStats)
  }
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 5000)
    return () => clearInterval(id)
  }, [])
  const reset = async (): Promise<void> => {
    await window.api.resetPrefs()
    refresh()
  }
  const top = (k: string): Pref[] => prefs.filter((p) => p.kind === k && p.weight > 0).slice(0, 8)
  const waveWindow = waveMode && queue.length > 0 ? queue : []
  const bufferedSet = new Set(prefetchInfo.bufferedIds)
  const connectedServices = Number(yandex.connected) + Number(spotify.connected) + Number(soundcloud.connected)
  const multiConnected = connectedServices >= 2
  const usingHybrid = waveSource === 'hybrid' || (waveSource === 'auto' && multiConnected)
  const usingYandex = !usingHybrid && yandex.connected && (waveSource === 'yandex' || waveSource === 'auto')
  const usingSoundCloud =
    !usingHybrid && !usingYandex && soundcloud.connected && (waveSource === 'soundcloud' || waveSource === 'auto')
  const isWavePlaying = waveMode && Boolean(current) && playing

  const mix = settings.superWaveMix
  const mixSum =
    (yandex.connected ? mix.yandex : 0) +
      (spotify.connected ? mix.spotify : 0) +
      (soundcloud.connected ? mix.soundcloud : 0) +
      mix.local || 1
  const pctY = Math.round(((yandex.connected ? mix.yandex : 0) / mixSum) * 100)
  const pctS = Math.round(((spotify.connected ? mix.spotify : 0) / mixSum) * 100)
  const pctSC = Math.round(((soundcloud.connected ? mix.soundcloud : 0) / mixSum) * 100)
  const pctL = Math.max(0, 100 - pctY - pctS - pctSC)

  const Bars = ({ items }: { items: Pref[] }) => (
    <div className="flex flex-col gap-2.5">
      {items.length === 0 && <p className="text-zinc-400 text-sm">Пока нет данных — слушайте и ставьте лайки</p>}
      {items.map((p) => (
        <div key={p.key} className="text-sm">
          <div className="flex justify-between mb-1">
            <span className="truncate text-white font-medium">{p.key}</span>
            <span className="text-zinc-400 tabular-nums text-xs">{p.weight.toFixed(0)}</span>
          </div>
          <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(0,245,212,0.5)]"
              style={{ width: `${Math.min(100, p.weight)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )

  return (
    <div>
      {/* Hero section with animated pulsing gradient orb & centered Play button */}
      <section className="relative overflow-hidden rounded-3xl bg-zinc-950/60 backdrop-blur-2xl border border-white/10 px-6 py-9 flex flex-col items-center text-center shadow-2xl">
        {/* Background halo */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(30,215,96,0.22),rgba(0,245,212,0.08)_40%,transparent_72%)]" />

        {/* Pulsing Orb + Big Play Button */}
        <div className="relative w-44 h-44 flex items-center justify-center mb-6">
          <div
            className="wave-orb-ring pointer-events-none absolute inset-2 rounded-full border border-[#00F5D4]/40"
            style={{ animationDelay: '0s' }}
          />
          <div
            className="wave-orb-ring pointer-events-none absolute inset-2 rounded-full border border-[#1ED760]/35"
            style={{ animationDelay: '1.4s' }}
          />
          <div
            className={`pointer-events-none absolute inset-0 rounded-full blur-2xl opacity-75 ${
              isWavePlaying ? 'wave-orb-pulse-fast' : 'wave-orb-pulse'
            }`}
            style={{
              background: usingHybrid
                ? 'conic-gradient(from 0deg, #FFCC00, #1ED760, #00F5D4, #6366f1, #FFCC00)'
                : usingYandex
                  ? 'conic-gradient(from 0deg, #FFCC00, #fb923c, #1ED760, #FFCC00)'
                  : 'conic-gradient(from 0deg, #1DB954, #00F5D4, #38bdf8, #1DB954)'
            }}
          />
          <div
            className="wave-orb-spin pointer-events-none absolute inset-3 rounded-full opacity-90 shadow-[inset_0_0_30px_rgba(255,255,255,0.3)]"
            style={{
              background: usingHybrid
                ? 'conic-gradient(from 45deg, #FFCC00, #1ED760, #00F5D4, #818cf8, #FFCC00)'
                : usingYandex
                  ? 'conic-gradient(from 45deg, #FFCC00, #f59e0b, #1ED760, #FFCC00)'
                  : 'conic-gradient(from 45deg, #1DB954, #00F5D4, #22d3ee, #1DB954)'
            }}
          />
          <button
            onClick={() => (waveMode && current ? toggle() : void startWave())}
            className="relative z-10 w-20 h-20 rounded-full bg-white text-black flex items-center justify-center shadow-[0_0_40px_rgba(255,255,255,0.5)] hover:scale-105 active:scale-95 transition-all"
            title={isWavePlaying ? 'Пауза' : 'Запустить Мою волну'}
          >
            {isWavePlaying ? (
              <Pause size={32} className="fill-black" />
            ) : (
              <Play size={34} className="ml-1 fill-black" />
            )}
          </button>
        </div>

        <h1 className="relative z-10 text-4xl font-extrabold tracking-tight text-white">
          {blendFriend ? `Blend с @${blendFriend.username}` : usingHybrid ? 'Супер-волна' : 'Моя волна'}
        </h1>
        {blendFriend && (
          <div className="relative z-10 mt-2.5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-indigo-500/25 via-[#00F5D4]/20 to-[#1DB954]/20 border border-[#00F5D4]/50 shadow-[0_0_22px_rgba(0,245,212,0.28)]">
            <Sparkles size={13} className="text-[#00F5D4]" />
            <span className="text-xs font-bold text-white">Общий микс 50/50 с @{blendFriend.username}</span>
            {blendFriend.compatibilityPercent != null && (
              <span className="px-2 py-0.2 rounded-full bg-[#00F5D4]/20 text-[#00F5D4] text-[10.5px] font-extrabold">
                Совпадение {blendFriend.compatibilityPercent}%
              </span>
            )}
            <button
              onClick={() => void clearFriendBlend()}
              className="p-0.5 rounded-full hover:bg-white/15 text-zinc-300 hover:text-white"
              title="Выйти из режима Blend"
            >
              <X size={12} />
            </button>
          </div>
        )}
        <p className="relative z-10 max-w-xl text-sm text-zinc-300 mt-2">
          {usingHybrid
            ? `Гибридный поток (${[yandex.connected && `${pctY}% Яндекс`, spotify.connected && `${pctS}% Spotify`, soundcloud.connected && `${pctSC}% SoundCloud`, `${pctL}% Локальный`].filter(Boolean).join(' · ')}). Настраивайте баланс источников ползунками ниже.`
            : usingYandex
              ? 'Персональный поток рекомендаций Яндекс Музыки (/rotor/station/user:onyourwave) с адаптивным префетчем.'
              : usingSoundCloud
                ? 'Поток рекомендаций SoundCloud на базе ваших Likes и весов user_preferences.'
                : 'Умный поток с Smooth Flow по BPM/энергии, анти-повтором 48ч и неявным обучением по скипам и повторам.'}
        </p>

        {/* Discovery Ratio ("Знакомое <-> Открытия") + Time-of-Day toggle */}
        <div className="relative z-10 mt-5 flex items-center justify-center gap-3 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-full bg-black/50 border border-white/10 backdrop-blur-xl shadow-inner">
            {(
              [
                ['familiar', 'Любимое', '80/20'],
                ['balanced', 'Баланс', '50/50'],
                ['discovery', 'Открытия', '15/85']
              ] as [DiscoveryMode, string, string][]
            ).map(([modeId, label, ratio]) => {
              const active = settings.discoveryMode === modeId
              return (
                <button
                  key={modeId}
                  onClick={() => void setDiscoveryMode(modeId)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all ${
                    active
                      ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {modeId === 'discovery' && <Compass size={12} />}
                  <span>{label}</span>
                  <span className={`text-[10px] ${active ? 'text-black/75' : 'text-zinc-500'}`}>{ratio}</span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => void toggleWaveTimeAdapt()}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold border flex items-center gap-2 active:scale-95 transition-all ${
              settings.waveTimeAdapt && !activeVibe
                ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35'
                : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
            }`}
            title="Адаптировать энергию и жанры потока под текущее время суток на ПК"
          >
            <Clock size={13} />
            <span>Время суток: {settings.waveTimeAdapt ? timeOfDayLabel : 'Выкл'}</span>
          </button>
        </div>

        {/* Change Vibe control */}
        <div className="relative z-10 flex items-center justify-center gap-2.5 flex-wrap mt-5">
          <button
            onClick={() => void changeWaveVibe()}
            className="px-5 py-2 rounded-full text-xs font-bold bg-gradient-to-r from-indigo-500/25 to-cyan-500/25 hover:from-indigo-500/35 hover:to-cyan-500/35 text-white border border-white/15 flex items-center gap-2 active:scale-95 transition-all shadow-lg"
          >
            <Wand2 size={14} className="text-[#00F5D4]" />
            Сменить вайб{activeVibe ? `: ${activeVibe}` : ''}
          </button>
        </div>

        {/* Source & Balance Pills */}
        <div className="relative z-10 flex items-center justify-center gap-2 flex-wrap mt-3.5">
          {multiConnected && (
            <button
              onClick={() => {
                setWaveSource('hybrid')
                void startWave('hybrid')
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                usingHybrid
                  ? 'bg-gradient-to-r from-[#FFCC00] via-[#1DB954] to-[#FF5500] text-black border-transparent shadow-lg'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-200 border-white/10'
              }`}
            >
              Супер-волна
            </button>
          )}
          <button
            onClick={() => {
              setWaveSource('autonomous')
              void startWave('autonomous')
            }}
            className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
              !usingHybrid && !usingYandex && !usingSoundCloud
                ? 'bg-accent text-black border-transparent shadow-lg'
                : 'bg-white/5 hover:bg-white/10 text-zinc-200 border-white/10'
            }`}
          >
            Автономная 70/20/10
          </button>
          {yandex.connected ? (
            <button
              onClick={() => {
                setWaveSource('yandex')
                void startWave('yandex')
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                usingYandex
                  ? 'bg-[#FFCC00] text-black border-transparent shadow-lg'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-200 border-white/10'
              }`}
            >
              Яндекс Ротор
            </button>
          ) : (
            <button
              onClick={() => void loginYandex()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#FFCC00]/15 hover:bg-[#FFCC00]/25 text-[#FFCC00] border border-[#FFCC00]/30 active:scale-95 transition-all"
            >
              + Подключить Яндекс
            </button>
          )}
          {soundcloud.connected ? (
            <button
              onClick={() => {
                setWaveSource('soundcloud')
                void startWave('soundcloud')
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                usingSoundCloud
                  ? 'bg-[#FF5500] text-white border-transparent shadow-lg'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-200 border-white/10'
              }`}
            >
              SoundCloud
            </button>
          ) : (
            <button
              onClick={() => void loginSoundCloud()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#FF5500]/15 hover:bg-[#FF5500]/25 text-[#FF7733] border border-[#FF5500]/35 active:scale-95 transition-all"
            >
              + Подключить SoundCloud
            </button>
          )}
          {waveMode && current && (
            <button
              onClick={() => void startWave()}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 active:scale-95 transition-all flex items-center gap-1"
            >
              <RefreshCw size={12} /> Обновить
            </button>
          )}
        </div>

        {/* Mood Chips + Prefetch Chip */}
        <div className="relative z-10 flex items-center justify-center gap-2 flex-wrap mt-3">
          {MOODS.map(({ id, title, icon: Icon }) => (
            <button
              key={id}
              onClick={() => void startMoodMix(id, title)}
              className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/10 active:scale-95 transition-all flex items-center gap-1.5"
            >
              <Icon size={12} className="text-[#00F5D4]" />
              {title}
            </button>
          ))}
          <span className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-black/45 text-zinc-300 border border-white/10 flex items-center gap-1.5">
            <Zap size={12} className="text-[#00F5D4]" />
            Префетч: {prefetchInfo.depth} тр. ({prefetchInfo.speedMbps} Мбит/с · ОЗУ: {prefetchInfo.bufferedIds.length})
          </span>
        </div>
      </section>

      {multiConnected && (
        <div className="mt-6 bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-white">
              <Sliders size={18} className="text-[#00F5D4]" /> Микшер «Супер-волны»
            </div>
            <span className="text-xs text-zinc-400">
              {[
                yandex.connected && `${pctY}% Яндекс`,
                spotify.connected && `${pctS}% Spotify`,
                soundcloud.connected && `${pctSC}% SoundCloud`,
                `${pctL}% Локальный`
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {yandex.connected && (
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-[#FFCC00]">Яндекс Музыка</span>
                  <span className="tabular-nums text-zinc-300">{pctY}%</span>
                </div>
                <ContrastSlider
                  value={mix.yandex}
                  max={100}
                  step={5}
                  onChange={(v) => void updateSettings({ superWaveMix: { ...mix, yandex: v } })}
                  className="w-full"
                />
              </div>
            )}
            {spotify.connected && (
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-[#1DB954]">Spotify</span>
                  <span className="tabular-nums text-zinc-300">{pctS}%</span>
                </div>
                <ContrastSlider
                  value={mix.spotify}
                  max={100}
                  step={5}
                  onChange={(v) => void updateSettings({ superWaveMix: { ...mix, spotify: v } })}
                  className="w-full"
                />
              </div>
            )}
            {soundcloud.connected && (
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-[#FF7733]">SoundCloud</span>
                  <span className="tabular-nums text-zinc-300">{pctSC}%</span>
                </div>
                <ContrastSlider
                  value={mix.soundcloud}
                  max={100}
                  step={5}
                  onChange={(v) => void updateSettings({ superWaveMix: { ...mix, soundcloud: v } })}
                  className="w-full"
                />
              </div>
            )}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-semibold text-[#00F5D4]">Локальный алгоритм</span>
                <span className="tabular-nums text-zinc-300">{pctL}%</span>
              </div>
              <ContrastSlider
                value={mix.local}
                max={100}
                step={5}
                onChange={(v) => void updateSettings({ superWaveMix: { ...mix, local: v } })}
                className="w-full"
              />
            </div>
          </div>
        </div>
      )}

      {waveWindow.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center justify-between gap-3 mb-3.5 flex-wrap">
            <div>
              <h3 className="font-bold text-lg text-white">
                Лента «Моей волны» ({index} в истории · {Math.max(0, waveWindow.length - 1 - index)} впереди)
              </h3>
              <div className="text-xs text-zinc-400">
                Кликните по любому прошлому или будущему треку, чтобы переключиться без потери очереди
              </div>
            </div>
            <span className="text-xs text-zinc-400 flex items-center gap-1">
              <Zap size={12} className="text-[#00F5D4]" /> В буфере — мгновенный старт из ОЗУ
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {waveWindow.map((t, i) => {
              const isPast = i < index
              const isCurrent = i === index
              return (
                <div
                  key={`${t.id}-${i}`}
                  onClick={() => jumpInQueue(i)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      jumpInQueue(i)
                    }
                  }}
                  className={`group cursor-pointer text-left flex items-center justify-between gap-3 px-3 py-2 rounded-xl active:scale-[0.99] transition-all border ${
                    isCurrent
                      ? 'bg-accent/15 border-accent/45 shadow-[0_0_20px_rgba(30,215,96,0.14)]'
                      : isPast
                        ? 'bg-zinc-900/35 border-white/5 opacity-60 hover:opacity-100 hover:bg-white/5'
                        : 'bg-zinc-900/50 border-white/5 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 flex items-center justify-center shrink-0">
                      {isCurrent ? (
                        <PlayingBars playing={playing} />
                      ) : (
                        <span className="text-xs tabular-nums text-zinc-400">
                          {isPast ? `${i - index}` : `+${i - index}`}
                        </span>
                      )}
                    </span>
                    <Cover src={t.cover} className="w-9 h-9 rounded-lg shrink-0" />
                    <div className="min-w-0">
                      <div className={`text-sm truncate ${isCurrent ? 'text-accent font-bold' : 'text-white font-medium'}`}>
                        {t.title}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {t.artist}
                        {t.bpm ? ` · ${t.bpm} BPM` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {manualWaveIds.has(t.id) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30">
                        Добавлено вручную
                      </span>
                    )}
                    {isCurrent && (
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-accent text-black">
                        Сейчас
                      </span>
                    )}
                    {isPast && <span className="text-[11px] text-zinc-400">Прослушано</span>}
                    {!isPast && !isCurrent && bufferedSet.has(t.id) && (
                      <span className="text-[11px] text-[#00F5D4] flex items-center gap-1 font-semibold">
                        <Zap size={12} /> В буфере
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void toggleLike(t)
                      }}
                      className={`p-1 rounded-lg hover:bg-white/10 transition-all ${
                        liked.has(t.id) ? 'text-accent' : 'text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-white'
                      }`}
                      title="Нравится"
                    >
                      <Heart size={14} className={liked.has(t.id) ? 'fill-accent' : ''} />
                    </button>
                    {t.source !== 'local' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          const savedOff = cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t))
                          if (!savedOff && !downloading.has(t.id)) void download(t)
                        }}
                        className="p-1 rounded-lg hover:bg-white/10 transition-all"
                        title={
                          cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t))
                            ? 'Сохранено для офлайна'
                            : 'Скачать трек для офлайна'
                        }
                      >
                        {downloading.has(t.id) ? (
                          <Loader2 size={14} className="animate-spin text-[#00F5D4]" />
                        ) : cached.has(t.id) || offlineKeys.has(getOfflineTrackKey(t)) ? (
                          <CheckCircle2 size={14} className="text-accent" />
                        ) : (
                          <Download size={14} className="text-zinc-400 opacity-75 group-hover:opacity-100 hover:text-[#00F5D4]" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void dislikeTrack(t)
                      }}
                      className="p-1 rounded-lg text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-rose-400 hover:bg-rose-500/10 transition-all"
                      title="Больше не предлагать в волне"
                    >
                      <Ban size={14} />
                    </button>
                    <SourceBadge source={t.source} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-8">
        <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
          <h3 className="font-bold mb-3.5 text-white">Любимые жанры</h3>
          <Bars items={top('genre')} />
        </div>
        <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
          <h3 className="font-bold mb-3.5 text-white">Любимые артисты</h3>
          <Bars items={top('artist')} />
        </div>
      </div>
      {stats && (
        <div className="mt-6 flex gap-6 text-xs text-zinc-400 flex-wrap">
          <span>Треков в базе: {stats.totalTracks}</span>
          <span>Лайков: {stats.likedCount}</span>
          <span>В кеше: {stats.cachedCount}</span>
          <span>Прослушиваний: {stats.historyCount}</span>
        </div>
      )}
      <button
        onClick={() => void reset()}
        className="mt-4 flex items-center gap-2 text-zinc-400 hover:text-white text-xs active:scale-95 transition-all"
      >
        <RotateCcw size={14} /> Сбросить предпочтения
      </button>
    </div>
  )
}

export function DaylistView() {
  const {
    playList,
    localPlaylists,
    openedLocalPlaylistId,
    openedLocalPlaylistTracks,
    saveDaylistAsPlaylist
  } = useStore(
    useShallow((s) => ({
      playList: s.playList,
      localPlaylists: s.localPlaylists,
      openedLocalPlaylistId: s.openedLocalPlaylistId,
      openedLocalPlaylistTracks: s.openedLocalPlaylistTracks,
      saveDaylistAsPlaylist: s.saveDaylistAsPlaylist
    }))
  )

  const daylist = localPlaylists.find((pl) => pl.isDaylist)
  if (!daylist) return <div className="p-4 text-zinc-400">Daylist не найден</div>

  return (
    <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
      <div className="mb-5 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-white">{daylist.title}</h2>
          <div className="text-sm text-zinc-400 mt-1">{daylist.description}</div>
        </div>
        <button
          onClick={() => void saveDaylistAsPlaylist()}
          className="flex items-center gap-2 bg-accent text-black font-bold text-sm rounded-full px-4 py-2 hover:scale-105 active:scale-95 transition-transform shadow-[0_6px_20px_rgba(30,215,96,0.35)]"
          title="Сохранить эту версию Daylist как постоянный плейлист"
        >
          <BookmarkPlus size={16} /> Сохранить плейлист
        </button>
      </div>
      <PlaylistActionBar title={daylist.title} tracks={openedLocalPlaylistTracks} />
      <TrackList tracks={openedLocalPlaylistTracks} />
    </div>
  )
}

export function SettingsView() {
  const {
    settings,
    updateSettings,
    selectCustomBg,
    clearCustomBg,
    toggleNewYearTheme,
    saveDjApiKey,
    testDjApiKey,
    djSpeaking,
    djVoicePreviewBusy,
    previewDjVoice,
    skipDjSpeech,
    discordStatus,
    updateStatus,
    checkUpdates,
    installUpdate,
    crossfade,
    setCrossfade,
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
    loginSoundCloudWithToken,
    logoutSoundCloud,
    social,
    setAuthModalOpen,
    setUnlockModalOpen,
    waveSignOut,
    waveBlacklist,
    removeFromBlacklist,
    refreshBlacklist,
    offlineCacheStats,
    refreshOfflineCache,
    clearOfflineCache,
    sinkId,
    setOutputDevice,
    setView,
    notify,
    windowHidden
  } = useStore()
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [modelInput, setModelInput] = useState(settings.aiDjModel)
  const [djKeyBusy, setDjKeyBusy] = useState(false)
  const [djTestBusy, setDjTestBusy] = useState(false)
  const [djTestResult, setDjTestResult] = useState<DjKeyTestResult | null>(null)
  const [providerModels, setProviderModels] = useState<DjModelOption[]>([])
  const [providerModelsLoading, setProviderModelsLoading] = useState(false)
  const [providerModelsError, setProviderModelsError] = useState('')
  const [confirmCacheClear, setConfirmCacheClear] = useState(false)
  const [scTokenOpen, setScTokenOpen] = useState(false)
  const [scTokenInput, setScTokenInput] = useState('')
  const [scTokenShow, setScTokenShow] = useState(false)
  const [scTokenError, setScTokenError] = useState('')
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([])
  const [audioDevicesLoading, setAudioDevicesLoading] = useState(false)
  const [bgBusy, setBgBusy] = useState(false)
  const [bgPreviewBroken, setBgPreviewBroken] = useState(false)
  const servicesUnlocked = Boolean(social.userId && social.profile?.tgSubscribed === true)
  const customBgUrl = getCustomBgUrl(settings)
  const customBgExt = settings.customBgFile ? settings.customBgFile.split('.').pop()?.toUpperCase() || 'IMG' : ''

  useEffect(() => {
    setBgPreviewBroken(false)
  }, [customBgUrl])

  const handleSelectCustomBg = async (): Promise<void> => {
    if (bgBusy) return
    setBgBusy(true)
    try {
      await selectCustomBg()
    } finally {
      setBgBusy(false)
    }
  }

  const handleClearCustomBg = async (): Promise<void> => {
    if (bgBusy) return
    setBgBusy(true)
    try {
      await clearCustomBg()
    } finally {
      setBgBusy(false)
    }
  }

  const loadAudioDevices = async (announce = false): Promise<void> => {
    setAudioDevicesLoading(true)
    try {
      const list = await enumerateAudioOutputDevices()
      setAudioDevices(list)
      const activeId = sinkId || settings.audioOutputDeviceId || 'default'
      if (activeId !== 'default' && list.length > 0 && !list.some((d) => d.deviceId === activeId)) {
        await setOutputDevice('default', 'Системное по умолчанию')
      } else if (announce) {
        notify(`Обновлено: найдено ${list.length} аудиоустройств`)
      }
    } finally {
      setAudioDevicesLoading(false)
    }
  }

  useEffect(() => {
    setModelInput(settings.aiDjModel)
  }, [settings.aiDjModel])

  useEffect(() => {
    void refreshBlacklist()
    void refreshOfflineCache()
    void loadAudioDevices(false)
    const onDeviceChange = (): void => {
      void loadAudioDevices(false)
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
    }
  }, [])

  const DJ_PROVIDERS: {
    id: DjLlmProvider
    label: string
    defaultModel: string
    models: string[]
    placeholder: string
    keyUrl: string
    hint: string
  }[] = [
    {
      id: 'wave_builtin',
      label: 'Wave AI (Бесплатно)',
      defaultModel: 'wave-ai',
      models: ['wave-ai'],
      placeholder: '',
      keyUrl: '',
      hint: 'Работает сразу без API-ключа • до 20 запросов в день'
    },
    {
      id: 'groq',
      label: 'Groq',
      defaultModel: 'llama-3.3-70b-versatile',
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b'],
      placeholder: 'gsk_...',
      keyUrl: 'https://console.groq.com/keys',
      hint: 'Бесплатный и сверхбыстрый OpenAI-совместимый API'
    },
    {
      id: 'gemini',
      label: 'Google Gemini',
      defaultModel: 'gemini-3.8-flash',
      models: ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-3.0-flash'],
      placeholder: 'AIzaSy...',
      keyUrl: 'https://aistudio.google.com/apikey',
      hint: 'Бесплатный ключ в Google AI Studio'
    },
    {
      id: 'openai',
      label: 'OpenAI',
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
      placeholder: 'sk-proj-...',
      keyUrl: 'https://platform.openai.com/api-keys',
      hint: 'Поддерживает модели GPT-4o и GPT-4.1'
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      defaultModel: 'openrouter/auto',
      models: ['openrouter/auto', 'google/gemini-2.5-flash', 'openai/gpt-4o-mini'],
      placeholder: 'sk-or-v1-...',
      keyUrl: 'https://openrouter.ai/keys',
      hint: 'Доступ к десяткам моделей через единый ключ'
    }
  ]

  const currentDjProviderCfg = DJ_PROVIDERS.find((p) => p.id === settings.aiDjProvider) ?? DJ_PROVIDERS[0]
  const isBuiltinDj = settings.aiDjProvider === 'wave_builtin'
  const isDjReady = isBuiltinDj || settings.aiDjHasKey

  const loadProviderModels = async (
    targetProvider: DjLlmProvider = settings.aiDjProvider,
    explicitKey?: string,
    autoPickIfMissing = false
  ): Promise<void> => {
    if (targetProvider === 'wave_builtin') {
      setProviderModels([])
      setProviderModelsError('')
      return
    }
    const keyToUse = explicitKey !== undefined ? explicitKey.trim() : apiKeyInput.trim()
    if (!keyToUse && !settings.aiDjHasKey) {
      setProviderModels([])
      setProviderModelsError('')
      return
    }
    setProviderModelsLoading(true)
    setProviderModelsError('')
    try {
      const res = await window.api.djListModels({
        provider: targetProvider,
        apiKey: keyToUse || undefined
      })
      if (res.ok && res.models.length > 0) {
        setProviderModels(res.models)
        const curRaw = (modelInput || settings.aiDjModel || '').trim()
        const curClean = targetProvider === 'gemini' ? curRaw.replace(/^models\//i, '') : curRaw
        if (autoPickIfMissing && !res.models.some((m) => m.id === curClean)) {
          const picked = res.models[0].id
          setModelInput(picked)
          await updateSettings({ aiDjModel: picked })
        }
      } else {
        setProviderModels([])
        setProviderModelsError(res.error || 'Не найдено подходящих чат-моделей для этого ключа')
      }
    } catch {
      setProviderModels([])
      setProviderModelsError('Не удалось получить список доступных моделей')
    } finally {
      setProviderModelsLoading(false)
    }
  }

  useEffect(() => {
    if (settings.aiDjProvider === 'wave_builtin') {
      setProviderModels([])
      setProviderModelsError('')
      return
    }
    const typedKey = apiKeyInput.trim()
    if (!settings.aiDjHasKey && typedKey.length < 20) {
      setProviderModels([])
      setProviderModelsError('')
      return
    }
    const delay = typedKey.length >= 20 ? 550 : 0
    const timer = setTimeout(() => {
      void loadProviderModels(settings.aiDjProvider, typedKey || undefined, false)
    }, delay)
    return () => clearTimeout(timer)
  }, [settings.aiDjProvider, settings.aiDjHasKey, apiKeyInput])

  const handleSaveDjKey = async (): Promise<void> => {
    if (!apiKeyInput.trim() || djKeyBusy) return
    setDjKeyBusy(true)
    setDjTestResult(null)
    try {
      const keyToSave = apiKeyInput.trim()
      await saveDjApiKey(keyToSave)
      setApiKeyInput('')
      void loadProviderModels(settings.aiDjProvider, '', true)
    } finally {
      setDjKeyBusy(false)
    }
  }

  const handleClearDjKey = async (): Promise<void> => {
    if (djKeyBusy) return
    setDjKeyBusy(true)
    setDjTestResult(null)
    setProviderModels([])
    setProviderModelsError('')
    try {
      setApiKeyInput('')
      await saveDjApiKey('')
    } finally {
      setDjKeyBusy(false)
    }
  }

  const handleTestDjKey = async (): Promise<void> => {
    if (djTestBusy) return
    setDjTestBusy(true)
    setDjTestResult(null)
    setProviderModelsError('')
    try {
      const rawModel = modelInput.trim() || currentDjProviderCfg.defaultModel
      const modelClean = settings.aiDjProvider === 'gemini' ? rawModel.replace(/^models\//i, '') : rawModel
      if (modelClean !== settings.aiDjModel) {
        setModelInput(modelClean)
        await updateSettings({ aiDjModel: modelClean })
      }
      // testDjApiKey fetches provider's live model list first and auto-picks a working chat model if missing
      const res = await testDjApiKey({
        provider: settings.aiDjProvider,
        model: modelClean,
        apiKey: apiKeyInput.trim() || undefined
      })
      if (res.models && res.models.length > 0) {
        setProviderModels(res.models)
      }
      if (res.model && res.model !== settings.aiDjModel) {
        setModelInput(res.model)
        await updateSettings({ aiDjModel: res.model })
      }
      setDjTestResult(res)
    } finally {
      setDjTestBusy(false)
    }
  }

  return (
    <div className="max-w-3xl flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <Settings size={28} className="text-accent" />
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Настройки</h1>
      </div>

      {/* Appearance / Personalization: New Year Mode + Custom GIF / Photo Background */}
      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 font-bold text-base text-white">
            <ImageIcon size={18} className="text-[#00F5D4]" /> Внешний вид / Персонализация
          </div>
          {settings.newYearThemeEnabled ? (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/35 flex items-center gap-1">
              <Trees size={12} /> Новогодняя ночь активна
            </span>
          ) : settings.customBgEnabled && customBgUrl ? (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30">
              {customBgExt} активен
            </span>
          ) : null}
        </div>

        {/* Festive New Year decoration block */}
        <div className="rounded-2xl bg-black/35 border border-white/10 p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 font-bold text-sm text-white">
              <Snowflake size={16} className="text-sky-300" /> Новогоднее оформление
            </div>
            {settings.snowEnabled && (
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-sky-400/15 text-sky-200 border border-sky-400/30">
                Снегопад: {settings.snowIntensity} · {settings.snowSpeed.toFixed(1)}x
              </span>
            )}
          </div>

          {/* One-click preset card: New Year Tree behind glass */}
          <div
            onClick={() => void toggleNewYearTheme(!settings.newYearThemeEnabled)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                void toggleNewYearTheme(!settings.newYearThemeEnabled)
              }
            }}
            className={`group relative overflow-hidden rounded-2xl border p-4 cursor-pointer transition-all active:scale-[0.995] ${
              settings.newYearThemeEnabled
                ? 'border-amber-400/60 shadow-[0_0_28px_rgba(255,209,102,0.18)]'
                : 'border-white/15 hover:border-white/25'
            }`}
          >
            {/* Live offline miniature preview of the New Year Tree behind frosted glass */}
            <NewYearTreeBackground
              positioning="absolute"
              compact
              paused={windowHidden || settings.gameModeEnabled}
              blurPx={Math.min(7, Math.round(settings.customBgBlur * 0.45))}
              dimOpacity={Math.max(0.28, settings.customBgDim / 100)}
            />
            <div
              className="relative z-10 flex items-center justify-between gap-4 rounded-xl border border-white/15 backdrop-blur-md px-4 py-3"
              style={{ backgroundColor: `rgba(12, 12, 16, ${Math.min(0.8, settings.customBgGlassOpacity / 100 + 0.12)})` }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                    settings.newYearThemeEnabled
                      ? 'bg-amber-400/20 border-amber-300/50 text-amber-300'
                      : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  }`}
                >
                  <Trees size={20} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-white">Новогодняя ёлка (Тема)</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-amber-200 border border-amber-300/25">
                      Офлайн
                    </span>
                  </div>
                  <div className="text-xs text-zinc-300 mt-0.5 leading-snug">
                    Пушистая ель с шариками и переливающимся боке за стеклом + мягкий снегопад. Включается в один клик.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.newYearThemeEnabled}
                onClick={(e) => {
                  e.stopPropagation()
                  void toggleNewYearTheme(!settings.newYearThemeEnabled)
                }}
                className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
                  settings.newYearThemeEnabled ? 'bg-gradient-to-r from-amber-400 to-[#00F5D4]' : 'bg-white/20'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.newYearThemeEnabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Standalone Snowfall toggle (works over any theme or custom GIF) */}
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-semibold text-sm text-white">Снегопад</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Плавный снег поверх любой темы, стандартного фона или вашей GIF (автоматически ставится на паузу при сворачивании).
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.snowEnabled}
              onClick={() => void updateSettings({ snowEnabled: !settings.snowEnabled })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
                settings.snowEnabled ? 'bg-sky-400' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.snowEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </label>

          {/* 3 Snowfall Sliders: Intensity, Speed, Size/Brightness */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                label: 'Интенсивность',
                value: settings.snowIntensity,
                min: 20,
                max: 150,
                step: 1,
                display: `${settings.snowIntensity} шт.`,
                onChange: (v: number) => void updateSettings({ snowIntensity: v })
              },
              {
                label: 'Скорость падения',
                value: settings.snowSpeed,
                min: 0.5,
                max: 2.5,
                step: 0.1,
                display: `${settings.snowSpeed.toFixed(1)}x`,
                onChange: (v: number) => void updateSettings({ snowSpeed: v })
              },
              {
                label: 'Размер / яркость',
                value: settings.snowScale,
                min: 0.5,
                max: 1.5,
                step: 0.05,
                display: `${settings.snowScale.toFixed(2)}×`,
                onChange: (v: number) => void updateSettings({ snowScale: v })
              }
            ].map((sl) => {
              const fillPct = Math.max(0, Math.min(100, ((sl.value - sl.min) / (sl.max - sl.min)) * 100))
              return (
                <div key={sl.label} className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-zinc-200 truncate">{sl.label}</span>
                    <span className="font-bold text-sky-300 tabular-nums shrink-0">{sl.display}</span>
                  </div>
                  <div className="group slider-group relative w-full h-4 flex items-center">
                    <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden pointer-events-none">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-[#00F5D4]"
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={sl.min}
                      max={sl.max}
                      step={sl.step}
                      value={sl.value}
                      onChange={(e) => sl.onChange(Number(e.target.value))}
                      aria-label={sl.label}
                      className="wave-slider absolute inset-0 w-full h-full m-0"
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-white/10 pt-4">
          <div>
            <div className="font-semibold text-sm text-white">Кастомный фон (GIF / фото)</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Установите анимированный GIF, WebP или изображение за стеклянным интерфейсом и мини-плеером (до 30 МБ).
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.customBgEnabled && !settings.newYearThemeEnabled}
            onClick={() => {
              if (!settings.customBgFile) {
                void handleSelectCustomBg()
              } else if (settings.newYearThemeEnabled) {
                void updateSettings({ newYearThemeEnabled: false, customBgEnabled: true })
              } else {
                void updateSettings({ customBgEnabled: !settings.customBgEnabled })
              }
            }}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.customBgEnabled && !settings.newYearThemeEnabled ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.customBgEnabled && !settings.newYearThemeEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>

        <div className="border-t border-white/10 pt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
          {/* Live mini-preview of the loaded GIF/image with real-time blur, dim and glass density */}
          <div className="relative w-full sm:w-56 h-32 rounded-xl overflow-hidden border border-white/15 bg-black/50 shrink-0 flex items-center justify-center">
            {customBgUrl && !bgPreviewBroken ? (
              <>
                <img
                  src={customBgUrl}
                  alt="Превью фона"
                  onError={() => setBgPreviewBroken(true)}
                  className="w-full h-full object-cover"
                  style={{
                    filter: `blur(${Math.round(settings.customBgBlur * 0.55)}px)`,
                    transform: 'scale(1.12)'
                  }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ background: `rgba(8, 8, 12, ${settings.customBgDim / 100})` }}
                />
                <div
                  className="relative z-10 px-3 py-1.5 rounded-xl border border-white/15 backdrop-blur-md shadow-lg text-center"
                  style={{ backgroundColor: `rgba(12, 12, 16, ${settings.customBgGlassOpacity / 100})` }}
                >
                  <div className="text-[11px] font-bold text-white leading-tight">Wave Glass</div>
                  <div className="text-[10px] text-zinc-300 mt-0.5">
                    {settings.customBgEnabled ? `${customBgExt} · Вкл` : `${customBgExt} · Выкл`}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-zinc-500 px-3 text-center">
                <ImageIcon size={24} className="opacity-75" />
                <span className="text-[11px] font-medium">GIF, WebP, PNG, JPG</span>
                <span className="text-[10px] text-zinc-600">до 30 МБ</span>
              </div>
            )}
          </div>

          <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
            <div className="text-xs text-zinc-400 leading-relaxed">
              Файл безопасно копируется внутрь профиля приложения — исходную картинку на ПК можно переместить или удалить.
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={bgBusy}
                onClick={() => void handleSelectCustomBg()}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-50 active:scale-95 transition-all flex items-center gap-1.5 shadow-md"
              >
                {bgBusy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                Загрузить GIF или изображение
              </button>
              <button
                type="button"
                disabled={bgBusy || !settings.customBgFile}
                onClick={() => void handleClearCustomBg()}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-zinc-200 hover:text-rose-200 border border-white/10 disabled:opacity-35 text-xs font-semibold active:scale-95 transition-all flex items-center gap-1.5"
              >
                <Trash2 size={13} /> Сбросить
              </button>
              {(settings.customBgBlur !== 16 || settings.customBgDim !== 55 || settings.customBgGlassOpacity !== 55) && (
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      customBgBlur: 16,
                      customBgDim: 55,
                      customBgGlassOpacity: 55
                    })
                  }
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border border-white/10 text-xs font-medium active:scale-95 transition-all flex items-center gap-1"
                  title="Вернуть стандартные значения размытия, затемнения и стекла"
                >
                  <RotateCcw size={12} /> Сбросить ползунки
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 3 Real-time sliders: Blur, Dim, Glass Opacity */}
        <div className="border-t border-white/10 pt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: 'Размытие фона (Blur)',
              value: settings.customBgBlur,
              min: 0,
              max: 40,
              unit: 'px',
              onChange: (v: number) => void updateSettings({ customBgBlur: v })
            },
            {
              label: 'Затемнение фона',
              value: settings.customBgDim,
              min: 10,
              max: 85,
              unit: '%',
              onChange: (v: number) => void updateSettings({ customBgDim: v })
            },
            {
              label: 'Плотность стекла',
              value: settings.customBgGlassOpacity,
              min: 20,
              max: 90,
              unit: '%',
              onChange: (v: number) => void updateSettings({ customBgGlassOpacity: v })
            }
          ].map((sl) => {
            const fillPct = Math.max(0, Math.min(100, ((sl.value - sl.min) / (sl.max - sl.min)) * 100))
            return (
              <div key={sl.label} className="rounded-xl bg-black/35 border border-white/10 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-zinc-200 truncate">{sl.label}</span>
                  <span className="font-bold text-[#00F5D4] tabular-nums shrink-0">
                    {sl.value}
                    {sl.unit}
                  </span>
                </div>
                <div className="group slider-group relative w-full h-4 flex items-center">
                  <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden pointer-events-none">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4]"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={sl.min}
                    max={sl.max}
                    step={1}
                    value={sl.value}
                    onChange={(e) => sl.onChange(Number(e.target.value))}
                    aria-label={sl.label}
                    className="wave-slider absolute inset-0 w-full h-full m-0"
                  />
                </div>
              </div>
            )
          })}
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer border-t border-white/10 pt-4">
          <div>
            <div className="font-semibold text-sm text-white">Скрывать фон при сворачивании</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Останавливает отрисовку анимированного GIF при сворачивании в трей или скрытии окна для экономии GPU.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.customBgPauseOnHide}
            onClick={() => void updateSettings({ customBgPauseOnHide: !settings.customBgPauseOnHide })}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.customBgPauseOnHide ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.customBgPauseOnHide ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 font-bold text-base text-white">
            <Radio size={18} className="text-[#00F5D4]" /> AI Диджей
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {isBuiltinDj ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/35 text-[11px] font-semibold">
                <Sparkles size={12} /> Wave AI активен (бесплатно)
              </span>
            ) : settings.aiDjHasKey ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 text-[11px] font-semibold">
                <ShieldCheck size={12} /> Ключ сохранён ({settings.aiDjKeyMasked})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/30 text-[11px] font-semibold">
                <KeyRound size={12} /> Требуется ваш API-ключ
              </span>
            )}
          </div>
        </div>

        <div className="text-xs text-zinc-400 leading-relaxed">
          Интерактивный AI Диджей с чатом, памятью прослушанных треков (двойная защита от повторов) и прямой вставкой
          подборок в «Мою волну». По умолчанию работает встроенный <strong className="text-zinc-200">Wave AI</strong>{' '}
          (без ключа, до 20 запросов/день), а для безлимита можно подключить свой ключ (хранится локально в{' '}
          <code className="text-zinc-300">safeStorage</code>).
        </div>

        {/* Provider selection */}
        <div className="border-t border-white/10 pt-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="font-semibold text-sm text-white">AI-провайдер</div>
            {currentDjProviderCfg.keyUrl ? (
              <button
                type="button"
                onClick={() => void window.api.openExternal(currentDjProviderCfg.keyUrl)}
                className="text-[11px] text-[#00F5D4] hover:underline font-semibold inline-flex items-center gap-1"
              >
                {currentDjProviderCfg.hint} <ExternalLink size={11} />
              </button>
            ) : (
              <span className="text-[11px] text-[#00F5D4] font-semibold">{currentDjProviderCfg.hint}</span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 bg-black/45 border border-white/10 rounded-xl p-1">
            {DJ_PROVIDERS.map((p) => {
              const active = settings.aiDjProvider === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setDjTestResult(null)
                    setProviderModels([])
                    setProviderModelsError('')
                    setModelInput(p.defaultModel)
                    void updateSettings({ aiDjProvider: p.id, aiDjModel: p.defaultModel })
                  }}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-bold active:scale-95 transition-all truncate ${
                    active ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow' : 'text-zinc-400 hover:text-white'
                  }`}
                  title={p.label}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
        </div>

        {isBuiltinDj ? (
          <div className="rounded-2xl bg-gradient-to-br from-[#1DB954]/12 via-black/45 to-[#00F5D4]/12 border border-[#00F5D4]/30 p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#00F5D4]/15 border border-[#00F5D4]/35 text-[#00F5D4] flex items-center justify-center shrink-0">
                  <Sparkles size={19} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-sm text-white">Встроенный Wave AI (Бесплатно)</div>
                  <div className="text-xs text-zinc-300 mt-0.5">
                    Работает сразу без API-ключа • до 20 запросов в день
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                    Запросы идут через защищённый сервер Wave Player по анонимному ID устройства. Хотите безлимит и
                    выбор любой модели — выберите Groq, Google Gemini, OpenAI или OpenRouter выше и добавьте свой ключ.
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={djTestBusy}
                onClick={() => void handleTestDjKey()}
                className="px-3.5 py-2 rounded-xl bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] font-bold text-xs disabled:opacity-40 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
              >
                {djTestBusy ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                Проверить сервер
              </button>
            </div>

            {djTestResult && (
              <div
                className={`rounded-xl px-3.5 py-2 text-xs border flex items-center gap-2 ${
                  djTestResult.ok
                    ? 'bg-accent/15 border-accent/35 text-accent'
                    : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                }`}
              >
                {djTestResult.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <Ban size={14} className="shrink-0" />}
                <span>{djTestResult.message}</span>
              </div>
            )}
          </div>
        ) : (
          <>
        {/* Model selection (live auto-loaded model list across Gemini, Groq, OpenAI, and OpenRouter) */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-white">Модель</span>
              {(settings.aiDjHasKey || apiKeyInput.trim().length >= 20) && (
                <button
                  type="button"
                  disabled={providerModelsLoading}
                  onClick={() => void loadProviderModels(settings.aiDjProvider, apiKeyInput.trim() || undefined, false)}
                  className="px-2.5 py-0.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1 disabled:opacity-50 active:scale-95 transition-all"
                  title={`Загрузить список доступных моделей ${currentDjProviderCfg.label} по вашему ключу`}
                >
                  <RefreshCw size={11} className={providerModelsLoading ? 'animate-spin text-[#00F5D4]' : 'text-[#00F5D4]'} />
                  {providerModelsLoading
                    ? 'Загружаю…'
                    : providerModels.length
                      ? `Из API (${providerModels.length})`
                      : 'Загрузить список'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(() => {
                const parseVer = (id: string): [number, number] => {
                  const m = /gemini-(\d+)(?:\.(\d+))?/i.exec(id)
                  return m ? [Number(m[1]) || 0, Number(m[2]) || 0] : [0, 0]
                }
                const quickChips: string[] =
                  settings.aiDjProvider === 'gemini' && providerModels.length > 0
                    ? providerModels
                        .filter((m) => /flash/i.test(m.id))
                        .sort((a, b) => {
                          const [aMaj, aMin] = parseVer(a.id)
                          const [bMaj, bMin] = parseVer(b.id)
                          if (aMaj !== bMaj) return bMaj - aMaj
                          if (aMin !== bMin) return bMin - aMin
                          const aLite = /lite|preview|exp/i.test(a.id) ? 1 : 0
                          const bLite = /lite|preview|exp/i.test(b.id) ? 1 : 0
                          if (aLite !== bLite) return aLite - bLite
                          return a.id.localeCompare(b.id)
                        })
                        .slice(0, 3)
                        .map((m) => m.id)
                    : currentDjProviderCfg.models
                const chipsToRender = quickChips.length > 0 ? quickChips : currentDjProviderCfg.models
                return chipsToRender.map((m) => {
                  const normalizedCur = settings.aiDjProvider === 'gemini' ? modelInput.replace(/^models\//i, '') : modelInput
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModelInput(m)
                        setDjTestResult(null)
                        void updateSettings({ aiDjModel: m })
                      }}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border active:scale-95 transition-all ${
                        normalizedCur === m
                          ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/40'
                          : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  )
                })
              })()}
            </div>
          </div>

          {providerModels.length > 0 && (() => {
            const normalizedCur = settings.aiDjProvider === 'gemini' ? modelInput.replace(/^models\//i, '') : modelInput
            const inList = providerModels.some((m) => m.id === normalizedCur)
            return (
              <select
                value={inList ? normalizedCur : ''}
                onChange={(e) => {
                  const rawPicked = e.target.value.trim()
                  const picked = settings.aiDjProvider === 'gemini' ? rawPicked.replace(/^models\//i, '') : rawPicked
                  if (!picked) return
                  setModelInput(picked)
                  setDjTestResult(null)
                  void updateSettings({ aiDjModel: picked })
                }}
                className="w-full bg-black/50 border border-[#00F5D4]/30 focus:border-[#00F5D4]/70 rounded-xl px-3.5 py-2 text-xs text-white outline-none cursor-pointer"
              >
                {!inList && (
                  <option value="" className="bg-zinc-950 text-zinc-400">
                    Выберите доступную модель {currentDjProviderCfg.label} из списка…
                  </option>
                )}
                {providerModels.map((m) => (
                  <option key={m.id} value={m.id} className="bg-zinc-950 text-white">
                    {m.id} {m.displayName && m.displayName !== m.id ? `— ${m.displayName}` : ''}
                  </option>
                ))}
              </select>
            )
          })()}

          {providerModelsError && (
            <div className="text-[11px] text-amber-300/90">{providerModelsError}</div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              onBlur={() => {
                const raw = modelInput.trim() || currentDjProviderCfg.defaultModel
                const clean = settings.aiDjProvider === 'gemini' ? raw.replace(/^models\//i, '') : raw
                setModelInput(clean)
                if (clean !== settings.aiDjModel) void updateSettings({ aiDjModel: clean })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const raw = modelInput.trim() || currentDjProviderCfg.defaultModel
                  const clean = settings.aiDjProvider === 'gemini' ? raw.replace(/^models\//i, '') : raw
                  setModelInput(clean)
                  void updateSettings({ aiDjModel: clean })
                }
              }}
              placeholder={currentDjProviderCfg.defaultModel}
              className="flex-1 bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-zinc-500 outline-none"
            />
          </div>
        </div>

        {/* API Key Input + Save / Test / Delete */}
        <div className="flex flex-col gap-2.5">
          <div className="font-semibold text-sm text-white">API-ключ ({currentDjProviderCfg.label})</div>
          <div className="flex gap-2 flex-wrap">
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveDjKey()
              }}
              placeholder={
                settings.aiDjHasKey
                  ? `Сохранён (${settings.aiDjKeyMasked}) — введите новый ключ для замены`
                  : `${currentDjProviderCfg.placeholder} — вставьте свой API-ключ`
              }
              className="flex-1 min-w-[200px] bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-zinc-500 outline-none"
            />
            <button
              type="button"
              disabled={djKeyBusy || !apiKeyInput.trim()}
              onClick={() => void handleSaveDjKey()}
              className="px-4 py-2 rounded-xl bg-accent text-black font-bold text-xs disabled:opacity-40 active:scale-95 transition-all shrink-0"
            >
              Сохранить
            </button>
            <button
              type="button"
              disabled={djTestBusy || (!apiKeyInput.trim() && !settings.aiDjHasKey)}
              onClick={() => void handleTestDjKey()}
              className="px-3.5 py-2 rounded-xl bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] font-bold text-xs disabled:opacity-40 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
            >
              {djTestBusy ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
              Проверить ключ
            </button>
            {settings.aiDjHasKey && (
              <button
                type="button"
                disabled={djKeyBusy}
                onClick={() => void handleClearDjKey()}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 text-xs font-semibold active:scale-95 transition-all shrink-0"
              >
                Удалить
              </button>
            )}
          </div>

          {djTestResult && (
            <div
              className={`rounded-xl px-3.5 py-2 text-xs border flex items-center gap-2 ${
                djTestResult.ok
                  ? 'bg-accent/15 border-accent/35 text-accent'
                  : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
              }`}
            >
              {djTestResult.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <Ban size={14} className="shrink-0" />}
              <span>{djTestResult.message}</span>
            </div>
          )}
        </div>
          </>
        )}

        {/* Persona, Voice & Radio commentary settings */}
        <div className="border-t border-white/10 pt-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="font-semibold text-sm text-white">Персона диджея</div>
              <div className="text-xs text-zinc-400">Стиль общения в чате и голосовых подводках</div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs shrink-0 flex-wrap">
              {(
                [
                  ['night_host', 'Ночной ведущий'],
                  ['sassy_critic', 'Дерзкий критик'],
                  ['music_geek', 'Меломан-гик']
                ] as [DjPersona, string][]
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void updateSettings({ aiDjPersona: p })}
                  title={p === 'sassy_critic' ? 'Жёсткая прожарка и нецензурная лексика' : undefined}
                  className={`px-3 py-1 rounded-full font-semibold active:scale-95 transition-all inline-flex items-center gap-1.5 ${
                    settings.aiDjPersona === p ? 'bg-[#00F5D4] text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{label}</span>
                  {p === 'sassy_critic' && (
                    <span
                      className={`px-1 py-[1px] rounded text-[9px] font-black leading-none ${
                        settings.aiDjPersona === p
                          ? 'bg-black/20 text-black'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      18+
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-black/35 border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="font-semibold text-sm text-white">Голос диджея (Microsoft Edge Neural TTS)</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Бесплатные нейросетевые русские голоса с радийной обработкой и плавным приглушением музыки до 22% на время речи.
                </div>
              </div>
              <button
                type="button"
                disabled={djVoicePreviewBusy || (!djSpeaking && settings.aiDjVoice === 'off')}
                onClick={() => {
                  if (djSpeaking) {
                    skipDjSpeech()
                  } else {
                    void previewDjVoice(settings.aiDjVoice)
                  }
                }}
                className={`px-3.5 py-2 rounded-xl border font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all flex items-center gap-1.5 shrink-0 ${
                  djSpeaking
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/40 text-rose-200'
                    : 'bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border-[#00F5D4]/35 text-[#00F5D4]'
                }`}
                title={
                  settings.aiDjVoice === 'off'
                    ? 'Выберите голос «Дмитрий» или «Светлана», чтобы прослушать пример'
                    : 'Озвучить короткую радио-фразу выбранным голосом'
                }
              >
                {djVoicePreviewBusy ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : djSpeaking ? (
                  <VolumeX size={13} />
                ) : (
                  <Volume2 size={13} />
                )}
                <span>{djVoicePreviewBusy ? 'Синтез…' : djSpeaking ? 'Остановить' : 'Проверить голос'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'dmitry' as DjVoice,
                    title: 'Дмитрий',
                    badge: 'Радио-диджей',
                    desc: 'ru-RU-DmitryNeural · +5%'
                  },
                  {
                    id: 'svetlana' as DjVoice,
                    title: 'Светлана',
                    badge: 'Мягкий женский',
                    desc: 'ru-RU-SvetlanaNeural · +3%'
                  },
                  {
                    id: 'off' as DjVoice,
                    title: 'Без озвучки',
                    badge: 'Тихий режим',
                    desc: 'Только текст в чате'
                  }
                ] as const
              ).map((opt) => {
                const active = settings.aiDjVoice === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id === 'off' && djSpeaking) skipDjSpeech()
                      void updateSettings({ aiDjVoice: opt.id })
                    }}
                    className={`text-left rounded-xl px-3.5 py-2.5 border active:scale-[0.98] transition-all flex flex-col gap-0.5 ${
                      active
                        ? 'bg-[#00F5D4]/15 border-[#00F5D4]/50 shadow-[0_0_18px_rgba(0,245,212,0.12)]'
                        : 'bg-black/40 border-white/10 hover:border-white/25 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold ${active ? 'text-[#00F5D4]' : 'text-white'}`}>
                        {opt.title}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                          active ? 'bg-[#00F5D4]/25 text-[#00F5D4]' : 'bg-white/5 text-zinc-400'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate">{opt.desc}</div>
                  </button>
                )
              })}
            </div>
          </div>

          <label className={`flex items-center justify-between gap-4 ${isDjReady ? 'cursor-pointer' : 'opacity-50'}`}>
            <div>
              <div className="font-semibold text-sm text-white">Короткие реплики диджея в эфире</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Раз в несколько треков диджей выходит в эфир поверх плавно приглушённой музыки с короткой подводкой к песне.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              disabled={!isDjReady}
              aria-checked={isDjReady && settings.aiDjEnabled}
              onClick={() => void updateSettings({ aiDjEnabled: !settings.aiDjEnabled })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 disabled:cursor-not-allowed active:scale-95 ${
                isDjReady && settings.aiDjEnabled ? 'bg-accent' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  isDjReady && settings.aiDjEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </label>

          <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
            <div>
              <div className="font-semibold text-sm text-white">Частота реплик в эфире</div>
              <div className="text-xs text-zinc-400">Как часто диджей делает голосовую подводку между треками</div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs shrink-0">
              {([3, 5, 8] as DjFrequency[]).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => void updateSettings({ aiDjFrequency: n })}
                  className={`px-3 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                    settings.aiDjFrequency === n ? 'bg-accent text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {n} тр.
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-bold text-base text-white">
            <Gamepad2 size={18} className="text-indigo-400" /> Discord Rich Presence
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
              discordStatus.connected
                ? 'bg-[#1DB954]/15 text-[#1ED760] border-[#1DB954]/35'
                : !discordStatus.enabled
                  ? 'bg-white/5 text-zinc-400 border-white/10'
                  : 'bg-white/5 text-zinc-300 border-white/10'
            }`}
          >
            {discordStatus.connected
              ? 'Подключён к Discord'
              : !discordStatus.enabled
                ? 'Выключено'
                : 'Ожидание запуска Discord'}
          </span>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="font-semibold text-sm text-white">Показывать текущий трек в статусе Discord</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Отображает название трека, артиста, обложку, оставшееся время (endTimestamp) и кнопку со ссылкой на GitHub. Если Discord не запущен — тихо пропускает подключение без ошибок.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.discordRpcEnabled}
            onClick={() => void updateSettings({ discordRpcEnabled: !settings.discordRpcEnabled })}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.discordRpcEnabled ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.discordRpcEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center gap-2 font-bold text-base text-white">
          <ArrowLeftRight size={18} className="text-[#00F5D4]" /> Кросс-синхронизация (Мост)
        </div>
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="font-semibold text-sm text-white">Синхронизировать лайки между сервисами</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              При постановке или снятии лайка в плеере трек автоматически ищется и синхронизируется в подключённых аккаунтах (Spotify + Яндекс Музыка + SoundCloud).
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.crossSyncLikes}
            onClick={() => void updateSettings({ crossSyncLikes: !settings.crossSyncLikes })}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.crossSyncLikes ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.crossSyncLikes ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>
        <div className="text-xs text-zinc-400 border-t border-white/10 pt-3">
          Умный Анти-блок (Fallback) активен всегда: если трек недоступен по региону в одном сервисе, плеер автоматически находит его во втором подключённом сервисе или через yt-dlp и отмечает иконкой замены.
        </div>
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center gap-2 font-bold text-base text-white">
          <Headphones size={18} className="text-accent" /> Звук / Аудио, трей и офлайн-кеш
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="font-semibold text-sm text-white">Устройство вывода звука</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Выбор гарнитуры, колонок или ЦАП. При отключении выбранного устройства звук автоматически перейдёт на системное по умолчанию.
              </div>
            </div>
            <button
              type="button"
              disabled={audioDevicesLoading}
              onClick={() => void loadAudioDevices(true)}
              className="px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-all shrink-0"
              title="Обновить список устройств вывода"
            >
              <RefreshCw size={13} className={audioDevicesLoading ? 'animate-spin text-[#00F5D4]' : 'text-[#00F5D4]'} />
              Обновить
            </button>
          </div>
          {(() => {
            const activeSink = sinkId || settings.audioOutputDeviceId || 'default'
            const nonDefaultDevices = audioDevices.filter((d) => d.deviceId && d.deviceId !== 'default')
            const defaultDevice = audioDevices.find((d) => d.deviceId === 'default')
            const defaultLabel = defaultDevice?.label
              ? `По умолчанию (${defaultDevice.label.replace(/^Default\s*-\s*/i, '')})`
              : 'Системное устройство по умолчанию'
            const hasSavedDevice = activeSink === 'default' || nonDefaultDevices.some((d) => d.deviceId === activeSink)
            return (
              <select
                value={hasSavedDevice ? activeSink : 'default'}
                onChange={(e) => {
                  const id = e.target.value || 'default'
                  const selectedOpt = e.target.options[e.target.selectedIndex]
                  void setOutputDevice(id, selectedOpt?.textContent || undefined)
                }}
                className="w-full bg-black/50 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none transition-colors cursor-pointer"
              >
                <option value="default" className="bg-zinc-950 text-white">
                  {defaultLabel}
                </option>
                {nonDefaultDevices.map((d, idx) => (
                  <option key={`${d.deviceId}-${idx}`} value={d.deviceId} className="bg-zinc-950 text-white">
                    {d.label || `Устройство вывода #${idx + 1}`}
                  </option>
                ))}
              </select>
            )
          })()}
        </div>

        <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="font-semibold text-sm text-white">Качество стриминга и скачивания Яндекс Музыки</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Используется для прямого воспроизведения и кнопки «Скачать плейлист» (вместе с обложками для офлайн-режима).
            </div>
          </div>
          <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs">
            {(['320', '192'] as const).map((q) => (
              <button
                key={q}
                onClick={() => void updateSettings({ yandexQuality: q })}
                className={`px-4 py-1.5 rounded-full font-semibold active:scale-95 transition-all ${
                  settings.yandexQuality === q ? 'bg-accent text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {q === '320' ? '320 кбит/с (Макс)' : '192 кбит/с'}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-white/10 pt-4">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
            <div>
              <div className="font-semibold text-sm text-white">Плавный Crossfade между треками (Deck A ↔ Deck B)</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Equal-Power сведение в конце трека + быстрый микро-фейд 150 мс при ручном переключении.
              </div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs shrink-0">
              {[0, 2, 4, 6].map((sec) => (
                <button
                  key={sec}
                  onClick={() => setCrossfade(sec)}
                  className={`px-3 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                    crossfade === sec ? 'bg-[#00F5D4] text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {sec === 0 ? 'Выкл' : `${sec} сек`}
                </button>
              ))}
            </div>
          </div>
          <ContrastSlider value={crossfade} max={12} step={1} onChange={setCrossfade} className="w-full" />
        </div>

        <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-semibold text-sm text-white">Автовыравнивание громкости (Нормализация + Лимитер)</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Плавно выравнивает громкость разных треков к уровню ~-14 dBFS с порогом тишины -45 dBFS (без «накачки» тихих вступлений), безопасным диапазоном 0.45–1.65x и мягким лимитером от клиппинга.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoGainEnabled}
              onClick={() => void updateSettings({ autoGainEnabled: !settings.autoGainEnabled })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
                settings.autoGainEnabled ? 'bg-accent' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  settings.autoGainEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </label>

          {settings.autoGainEnabled && (
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <div className="font-semibold text-xs text-zinc-200">Целевой уровень громкости</div>
                <div className="text-[11px] text-zinc-400">
                  Итоговый звук всегда строго подчиняется эквалайзеру и главному ползунку громкости.
                </div>
              </div>
              <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs">
                {(
                  [
                    ['quiet', 'Тихий'],
                    ['standard', 'Стандарт'],
                    ['loud', 'Громкий']
                  ] as [AutoGainLevel, string][]
                ).map(([lvl, label]) => (
                  <button
                    key={lvl}
                    onClick={() => void updateSettings({ autoGainLevel: lvl })}
                    className={`px-3.5 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                      settings.autoGainLevel === lvl ? 'bg-[#00F5D4] text-black' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="font-semibold text-sm text-white flex items-center gap-2">
                <HardDrive size={15} className="text-[#00F5D4]" /> Управление офлайн-кэшем (offline_cache)
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Скачанные треки хранятся локально и воспроизводятся мгновенно без запросов в сеть.
              </div>
            </div>
            <div className="px-3.5 py-1.5 rounded-xl bg-black/45 border border-[#00F5D4]/25 text-right shrink-0">
              <div className="text-base font-extrabold text-[#00F5D4] tabular-nums leading-tight">
                {formatBytesMb(offlineCacheStats.totalBytes)}
              </div>
              <div className="text-[10.5px] text-zinc-400 tabular-nums">
                {offlineCacheStats.trackCount} треков на диске
              </div>
            </div>
          </div>

          {offlineCacheStats.cachePath && (
            <div className="text-[11px] text-zinc-400 font-mono bg-black/35 border border-white/5 rounded-xl px-3 py-2 truncate">
              {offlineCacheStats.cachePath}
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setView('downloads')}
              className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <Download size={13} className="text-[#00F5D4]" /> Открыть «Скачанное»
            </button>
            <button
              type="button"
              onClick={() => void window.api.openOfflineCacheFolder()}
              className="px-3.5 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <FolderOpen size={13} /> Открыть папку
            </button>
            <button
              type="button"
              disabled={offlineCacheStats.trackCount === 0 && offlineCacheStats.totalBytes === 0}
              onClick={() => {
                if (!confirmCacheClear) {
                  setConfirmCacheClear(true)
                  setTimeout(() => setConfirmCacheClear(false), 4500)
                  return
                }
                setConfirmCacheClear(false)
                void clearOfflineCache()
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 active:scale-95 transition-all border ${
                confirmCacheClear
                  ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.45)]'
                  : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/30'
              }`}
            >
              <Trash2 size={13} />
              {confirmCacheClear ? 'Подтвердить очистку кэша' : 'Очистить офлайн-кэш'}
            </button>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-4 cursor-pointer">
          <div>
            <div className="font-semibold text-sm text-white">Сворачивать в трей при закрытии</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              При нажатии на крестик окно скрывается в системный трей Windows, а музыка продолжает играть. Полный выход — через меню иконки в трее.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.minimizeToTray}
            onClick={() => void updateSettings({ minimizeToTray: !settings.minimizeToTray })}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.minimizeToTray ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.minimizeToTray ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>
      </section>

       {/* ===== PERFORMANCE & OPTIMIZATION SETTINGS ===== */}
       <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
         <div className="flex items-center gap-2 font-bold text-base text-white mb-2">
           <Zap size={18} className="text-yellow-400" /> Производительность
         </div>

         <label className="flex items-center justify-between gap-4 cursor-pointer">
           <div>
             <div className="font-semibold text-sm text-white">Игровой режим (Экономия ресурсов)</div>
             <div className="text-xs text-zinc-400 mt-0.5">
               Отключает размытие стекла, эффекты фона и снег — даже в открытом окне. Идеально для игр на втором мониторе.
             </div>
           </div>
           <button
             type="button"
             role="switch"
             aria-checked={settings.gameModeEnabled}
             onClick={() => void updateSettings({ gameModeEnabled: !settings.gameModeEnabled })}
             className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
               settings.gameModeEnabled ? 'bg-accent' : 'bg-white/20'
             }`}
           >
             <span
               className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                 settings.gameModeEnabled ? 'translate-x-6' : 'translate-x-0'
               }`}
             />
           </button>
         </label>

         <div className="border-t border-white/10" />

         <label className="flex items-center justify-between gap-4 cursor-pointer">
           <div>
             <div className="font-semibold text-sm text-white">Замораживать графику в фоне</div>
             <div className="text-xs text-zinc-400 mt-0.5">
               Останавливает анимации и отключает размытие при сворачивании в трей. Музыка, медиаклавиши и автопереключение треков работают без изменений.
             </div>
           </div>
           <button
             type="button"
             role="switch"
             aria-checked={settings.suspendGraphicsInBackground}
             onClick={() => void updateSettings({ suspendGraphicsInBackground: !settings.suspendGraphicsInBackground })}
             className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
               settings.suspendGraphicsInBackground ? 'bg-accent' : 'bg-white/20'
             }`}
           >
             <span
               className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                 settings.suspendGraphicsInBackground ? 'translate-x-6' : 'translate-x-0'
               }`}
             />
           </button>
         </label>
       </section>



      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-3 shadow-lg">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-bold text-base text-white">Подключённые аккаунты</div>
          {servicesUnlocked ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 text-[11px] font-semibold">
              <ShieldCheck size={12} /> Доступ открыт · @aidiotq подтверждён
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setUnlockModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 border border-amber-400/35 text-[11px] font-bold active:scale-95 transition-all"
            >
              <Lock size={11} /> Подтвердите @aidiotq для подключения сервисов
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/35 border border-[#00F5D4]/20">
          <div>
            <div className="font-semibold text-sm text-[#00F5D4]">Wave Player Cloud (Supabase)</div>
            <div className="text-xs text-zinc-400">
              {social.profile
                ? `Вы вошли как @${social.profile.username}${social.email ? ` (${social.email})` : ''} · ${
                    social.profile.tgSubscribed
                      ? 'Подписка на @aidiotq подтверждена'
                      : 'Требуется подтверждение подписки на @aidiotq'
                  }`
                : 'Обязателен для разблокировки Spotify / Яндекс / SoundCloud, облачной привязки, закладок, друзей и Jam'}
            </div>
          </div>
          {social.profile ? (
            <button
              onClick={() => void waveSignOut()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all shrink-0"
            >
              Выйти
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black active:scale-95 transition-all shrink-0"
            >
              Войти
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/35 border border-white/10">
          <div>
            <div className="font-semibold text-sm text-[#FFCC00]">Яндекс Музыка (Яндекс ID)</div>
            <div className="text-xs text-zinc-400">
              {yandex.connected
                ? `Подключён: ${yandex.profile?.name ?? yandex.profile?.login}`
                : servicesUnlocked
                  ? 'Не подключён — войдите для прямого стриминга 320 кбит/с, «Моей волны» и офлайн-плейлистов'
                  : 'Заблокировано — войдите в Wave аккаунт и подтвердите подписку на @aidiotq'}
            </div>
          </div>
          {yandex.connected ? (
            <button
              onClick={() => void logoutYandex()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all shrink-0"
            >
              Выйти
            </button>
          ) : servicesUnlocked ? (
            <button
              disabled={yandexBusy}
              onClick={() => void loginYandex()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#FFCC00] text-black active:scale-95 transition-all shrink-0"
            >
              Подключить
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUnlockModalOpen(true)}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-[#00F5D4]/20 text-zinc-200 hover:text-[#00F5D4] border border-white/15 hover:border-[#00F5D4]/40 flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
            >
              <Lock size={12} /> Разблокировать доступ
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/35 border border-white/10">
          <div>
            <div className="font-semibold text-sm text-[#1DB954]">Spotify (OAuth 2.0 PKCE)</div>
            <div className="text-xs text-zinc-400">
              {spotify.connected
                ? `Подключён: ${spotify.profile?.name ?? 'Spotify'}${spotify.profile?.email ? ` (${spotify.profile.email})` : ''}`
                : servicesUnlocked
                  ? 'Не подключён — войдите для синхронизации лайков, переноса плейлистов и Супер-волны'
                  : 'Заблокировано — войдите в Wave аккаунт и подтвердите подписку на @aidiotq'}
            </div>
          </div>
          {spotify.connected ? (
            <button
              onClick={() => void logoutSpotify()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all shrink-0"
            >
              Выйти
            </button>
          ) : servicesUnlocked ? (
            <button
              disabled={spotifyBusy}
              onClick={() => void loginSpotify()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#1DB954] text-black active:scale-95 transition-all shrink-0"
            >
              Подключить
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUnlockModalOpen(true)}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-[#00F5D4]/20 text-zinc-200 hover:text-[#00F5D4] border border-white/15 hover:border-[#00F5D4]/40 flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
            >
              <Lock size={12} /> Разблокировать доступ
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-black/35 border border-white/10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-sm text-[#FF7733]">SoundCloud (API v2 OAuth)</div>
              <div className="text-xs text-zinc-400">
                {soundcloud.connected
                  ? `Подключён: ${soundcloud.profile?.name ?? soundcloud.profile?.username}`
                  : servicesUnlocked
                    ? 'Не подключён — войдите для Likes, плейлистов, прямого стриминга HLS/progressive и «Моей волны»'
                    : 'Заблокировано — войдите в Wave аккаунт и подтвердите подписку на @aidiotq'}
              </div>
            </div>
            {soundcloud.connected ? (
              <button
                onClick={() => void logoutSoundCloud()}
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all shrink-0"
              >
                Выйти
              </button>
            ) : servicesUnlocked ? (
              <button
                disabled={soundcloudBusy}
                onClick={() => void loginSoundCloud()}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#FF5500] hover:bg-[#FF661A] disabled:opacity-50 text-white active:scale-95 transition-all shrink-0"
              >
                {soundcloudBusy ? 'Вход…' : 'Войти в SoundCloud'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setUnlockModalOpen(true)}
                className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-[#00F5D4]/20 text-zinc-200 hover:text-[#00F5D4] border border-white/15 hover:border-[#00F5D4]/40 flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
              >
                <Lock size={12} /> Разблокировать доступ
              </button>
            )}
          </div>
          {!soundcloud.connected && servicesUnlocked && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5 flex-wrap">
              <span className="text-[11px] text-zinc-500">
                Если антибот SoundCloud блокирует встроенное окно входа:
              </span>
              <button
                type="button"
                onClick={() => {
                  setScTokenError('')
                  setScTokenOpen(true)
                }}
                className="text-xs font-semibold text-[#FF7733] hover:text-[#FF9955] hover:underline flex items-center gap-1.5 transition-colors"
              >
                <KeyRound size={12} /> Не пускает? Войти через токен из браузера
              </button>
            </div>
          )}
        </div>

        {scTokenOpen &&
          createPortal(
            <div
              onClick={() => !soundcloudBusy && setScTokenOpen(false)}
              className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-[#FF5500]/35 p-5 shadow-2xl flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-[#FF5500]/20 text-[#FF7733] border border-[#FF5500]/35 flex items-center justify-center shrink-0">
                      <KeyRound size={18} />
                    </span>
                    <div>
                      <h3 className="text-base font-bold text-white">Вход в SoundCloud через токен из браузера</h3>
                      <div className="text-[11px] text-zinc-400">
                        Запасной способ, если антибот SoundCloud блокирует окно входа
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScTokenOpen(false)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                    title="Закрыть"
                  >
                    <X size={16} />
                  </button>
                </div>

                <ol className="text-xs text-zinc-300 space-y-2 bg-black/40 border border-white/10 rounded-xl p-3.5 list-decimal list-inside leading-relaxed">
                  <li>
                    Откройте{' '}
                    <button
                      type="button"
                      onClick={() => void window.api.openExternal('https://soundcloud.com')}
                      className="text-[#FF7733] hover:underline font-semibold inline-flex items-center gap-1"
                    >
                      soundcloud.com <ExternalLink size={11} />
                    </button>{' '}
                    в обычном браузере (Chrome / Edge / Firefox) и войдите в свой аккаунт.
                  </li>
                  <li>
                    Нажмите <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10.5px]">F12</kbd> → вкладка{' '}
                    <span className="text-white font-semibold">Application</span> (Приложение) →{' '}
                    <span className="text-white font-semibold">Cookies</span> →{' '}
                    <code className="text-[#00F5D4]">https://soundcloud.com</code>.
                  </li>
                  <li>
                    Найдите куку <code className="text-[#FF7733] font-bold">oauth_token</code> и скопируйте её значение (Value).
                  </li>
                  <li>
                    Вставьте токен ниже — Wave Player проверит его через API SoundCloud, автоматически подтянет{' '}
                    <code className="text-zinc-200">client_id</code> и сохранит привязку локально и в Wave Cloud.
                  </li>
                </ol>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!scTokenInput.trim() || soundcloudBusy) return
                    setScTokenError('')
                    void loginSoundCloudWithToken(scTokenInput)
                      .then(() => {
                        setScTokenInput('')
                        setScTokenOpen(false)
                      })
                      .catch((err) => {
                        setScTokenError(err instanceof Error ? err.message : 'Не удалось проверить токен')
                      })
                  }}
                  className="flex flex-col gap-3"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                      Значение куки <code className="text-[#FF7733]">oauth_token</code>
                    </label>
                    <div className="relative">
                      <input
                        autoFocus
                        type={scTokenShow ? 'text' : 'password'}
                        value={scTokenInput}
                        onChange={(e) => setScTokenInput(e.target.value)}
                        placeholder="Например: 2-298421-123456789-AbCdEfGhIjKlMn"
                        className="w-full bg-black/50 border border-white/15 focus:border-[#FF5500]/70 rounded-xl pl-3.5 pr-10 py-2.5 text-xs font-mono text-white placeholder:text-zinc-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setScTokenShow((v) => !v)}
                        className="absolute right-2.5 top-2 p-1 text-zinc-400 hover:text-white"
                        title={scTokenShow ? 'Скрыть токен' : 'Показать токен'}
                      >
                        {scTokenShow ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  {scTokenError && (
                    <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                      {scTokenError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={soundcloudBusy}
                      onClick={() => setScTokenOpen(false)}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 active:scale-95 transition-all"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={soundcloudBusy || !scTokenInput.trim()}
                      className="px-5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#FF661A] disabled:opacity-45 text-white font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-all shadow-md"
                    >
                      {soundcloudBusy ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
                      {soundcloudBusy ? 'Проверяю токен…' : 'Подключить SoundCloud'}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )}
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-3 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-base text-white">
            <Ban size={18} className="text-rose-400" /> Чёрный список волны ({waveBlacklist.length})
          </div>
          <span className="text-xs text-zinc-400">Эти треки и артисты полностью исключены из «Моей волны»</span>
        </div>

        {waveBlacklist.length === 0 ? (
          <div className="rounded-xl bg-black/30 border border-white/5 p-4 text-xs text-zinc-400">
            Чёрный список пуст. Нажмите иконку <Ban size={12} className="inline text-rose-400 mx-0.5" /> рядом с лайком на любом треке, чтобы скрыть его или всего артиста.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-1">
            {waveBlacklist.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                      item.entityType === 'artist'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        : 'bg-white/10 text-zinc-300 border-white/15'
                    }`}
                  >
                    {item.entityType === 'artist' ? 'Артист' : 'Трек'}
                  </span>
                  <span className="text-xs font-semibold text-white truncate">{item.displayName}</span>
                </div>
                <button
                  onClick={() => void removeFromBlacklist(item.id)}
                  className="px-3 py-1 rounded-full bg-white/10 hover:bg-accent hover:text-black text-[11px] font-bold active:scale-95 transition-all shrink-0"
                >
                  Разблокировать
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* About & Automatic Updates (Spotify-style background NSIS updates) */}
      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#00F5D4]/15 border border-[#00F5D4]/30 text-[#00F5D4] flex items-center justify-center shrink-0">
              <Info size={18} />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-base text-white">О программе</span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-white tabular-nums">
                  Wave Player v{updateStatus.currentVersion}
                </span>
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Автоматические обновления через{' '}
                <button
                  type="button"
                  onClick={() => void window.api.openExternal('https://github.com/aidiotq/wave-player/releases')}
                  className="text-[#00F5D4] hover:underline font-medium"
                >
                  GitHub Releases (aidiotq/wave-player)
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {updateStatus.state === 'downloaded' && (
              <button
                type="button"
                onClick={() => void installUpdate()}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5 shadow-md"
              >
                <RefreshCw size={13} strokeWidth={2.5} /> Перезапустить и обновить
              </button>
            )}
            <button
              type="button"
              disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
              onClick={() => void checkUpdates()}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/10 text-white font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition-all"
            >
              {updateStatus.state === 'checking' ? (
                <Loader2 size={13} className="animate-spin text-[#00F5D4]" />
              ) : (
                <CloudDownload size={13} className="text-[#00F5D4]" />
              )}
              {updateStatus.state === 'checking' ? 'Проверяю…' : 'Проверить обновления'}
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/10 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs text-zinc-300 flex items-center gap-2 min-w-0">
              {updateStatus.state === 'checking' && (
                <>
                  <Loader2 size={13} className="animate-spin text-[#00F5D4] shrink-0" />
                  <span>Проверяю наличие обновлений на GitHub…</span>
                </>
              )}
              {updateStatus.state === 'available' && (
                <>
                  <CloudDownload size={13} className="text-[#00F5D4] shrink-0" />
                  <span>
                    Найдена версия <strong className="text-white">v{updateStatus.latestVersion}</strong> — запускаю тихую загрузку в фоне…
                  </span>
                </>
              )}
              {updateStatus.state === 'downloading' && (
                <>
                  <Loader2 size={13} className="animate-spin text-[#00F5D4] shrink-0" />
                  <span>
                    Скачиваю обновление <strong className="text-white">v{updateStatus.latestVersion}</strong> в фоне
                    {updateStatus.bytesPerSecond
                      ? ` (${(updateStatus.bytesPerSecond / (1024 * 1024)).toFixed(1)} МБ/с)`
                      : ''}
                  </span>
                </>
              )}
              {updateStatus.state === 'downloaded' && (
                <>
                  <CheckCircle2 size={13} className="text-[#1ED760] shrink-0" />
                  <span>
                    Доступна версия <strong className="text-white">v{updateStatus.latestVersion}</strong> — нажмите «Перезапустить и обновить» или закройте плеер для автоматической установки.
                  </span>
                </>
              )}
              {updateStatus.state === 'not-available' && (
                <>
                  <CheckCircle2 size={13} className="text-accent shrink-0" />
                  <span>
                    {updateStatus.isPackaged === false
                      ? `Установлена версия v${updateStatus.currentVersion} (режим разработки — автообновление активно в установленной NSIS-сборке).`
                      : `Установлена последняя версия Wave Player (v${updateStatus.currentVersion}).`}
                  </span>
                </>
              )}
              {updateStatus.state === 'error' && (
                <span className="text-rose-300">
                  Ошибка проверки обновлений: {updateStatus.error || 'проверьте подключение к интернету'}
                </span>
              )}
              {updateStatus.state === 'idle' && (
                <span className="text-zinc-400">
                  Фоновая проверка обновлений каждые 2 часа · тихая загрузка и установка без UAC.
                </span>
              )}
            </div>

            {updateStatus.state === 'downloading' && (
              <span className="text-xs font-bold text-[#00F5D4] tabular-nums shrink-0">
                {updateStatus.progress ?? 0}%
              </span>
            )}
          </div>

          {(updateStatus.state === 'downloading' || updateStatus.state === 'available') && (
            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] shadow-[0_0_8px_rgba(0,245,212,0.55)] transition-all duration-200"
                style={{ width: `${Math.max(updateStatus.state === 'available' ? 4 : 0, updateStatus.progress ?? 0)}%` }}
              />
            </div>
          )}
        </div>
      </section>
    </div>
  )
}