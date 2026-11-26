import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  CloudDownload,
  Download,
  FileSpreadsheet,
  Flame,
  FolderPlus,
  Headphones,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search as SearchIcon,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
  X,
  Zap
} from 'lucide-react'
import type {
  AudioQuality,
  DjFrequency,
  DjLlmProvider,
  DjVoice,
  ImportProgress,
  LibraryStats,
  LocalPlaylist,
  MoodKind,
  PlaylistInfo,
  Pref,
  SearchResult,
  SpotifyPlaylistItem,
  Track,
  YandexPlaylistItem
} from '../../shared/types'
import { ContrastSlider, Cover, PlayingBars, PlaylistCard, SourceBadge, TrackList } from './components'
import { useStore } from './store'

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
  const trBusy = Boolean(transferProgress && !transferProgress.finished)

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
            <div className="inline-flex items-center rounded-full bg-white/10 border border-white/10 overflow-hidden">
              <button
                disabled={dlBusy}
                onClick={() => void downloadPlaylistOffline(tracks, title, settings.yandexQuality)}
                className="hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-sm px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                title="Скачать все треки и обложки на диск для офлайн-прослушивания"
              >
                <Download size={14} className="text-[#00F5D4]" />
                {isLikes ? 'Скачать Мне нравится' : 'Скачать плейлист'}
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
  const [chart, setChart] = useState<Track[]>([])
  const [lists, setLists] = useState<PlaylistInfo[]>([])
  const [hist, setHist] = useState<Track[]>([])
  const [plTracks, setPlTracks] = useState<{ title: string; tracks: Track[] } | null>(null)
  const { notify, startMoodMix, playList } = useStore()
  useEffect(() => {
    window.api.chart().then(setChart).catch(() => notify('Нет соединения с Deezer'))
    window.api.chartPlaylists().then(setLists).catch(() => undefined)
    window.api.history(12).then(setHist).catch(() => undefined)
  }, [notify])
  const open = async (p: PlaylistInfo): Promise<void> =>
    setPlTracks({ title: p.title, tracks: await window.api.playlistTracks(p.id) })
  const quickPlay = async (p: PlaylistInfo): Promise<void> => {
    const tracks = await window.api.playlistTracks(p.id)
    setPlTracks({ title: p.title, tracks })
    if (tracks.length) playList(tracks, 0)
  }
  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-white">Добро пожаловать</h1>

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

      {plTracks && (
        <div className="mt-8 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
          <div className="mb-4 flex flex-col gap-3">
            <h2 className="text-2xl font-bold text-white">{plTracks.title}</h2>
            <PlaylistActionBar title={plTracks.title} tracks={plTracks.tracks} />
          </div>
          <TrackList tracks={plTracks.tracks} />
        </div>
      )}
      {hist.length > 0 && (
        <>
          <H>Недавно слушали</H>
          <TrackList tracks={hist} />
        </>
      )}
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
          />
        ))}
      </div>
      <H>Топ чарта</H>
      <TrackList tracks={chart} />
    </div>
  )
}

export function SearchView() {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (q.trim().length < 2) return setRes(null)
    setBusy(true)
    const id = setTimeout(() => {
      window.api
        .search(q.trim())
        .then(setRes)
        .finally(() => setBusy(false))
    }, 450)
    return () => clearTimeout(id)
  }, [q])
  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-white mb-5">Поиск</h1>
      <div className="relative max-w-xl">
        <SearchIcon size={18} className="absolute left-4 top-3.5 text-zinc-400" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Трек, исполнитель или альбом…"
          className="w-full bg-zinc-900/70 backdrop-blur-xl border border-white/10 focus:border-[#00F5D4]/60 rounded-2xl py-3 pl-11 pr-4 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors shadow-inner"
        />
      </div>
      {busy && (
        <div className="flex items-center gap-2 text-zinc-400 mt-5 text-sm">
          <Loader2 size={16} className="animate-spin text-accent" /> Ищу треки…
        </div>
      )}
      {res && (
        <>
          <H>Deezer</H>
          <TrackList tracks={res.deezer} />
          <H>YouTube</H>
          <TrackList tracks={res.youtube} />
        </>
      )}
    </div>
  )
}

function playlistBadgeSource(url: string): 'spotify' | 'yandex' | 'local' {
  if (/spotify/i.test(url)) return 'spotify'
  if (/yandex/i.test(url)) return 'yandex'
  return 'local'
}

export function LibraryView() {
  const [tab, setTab] = useState<'all' | 'liked' | 'playlists' | 'yandex' | 'cached' | 'local'>('all')
  const [all, setAll] = useState<Track[]>([])
  const [scan, setScan] = useState<number | null>(null)
  const [loadingPl, setLoadingPl] = useState(false)
  const [openPl, setOpenPl] = useState<{
    title: string
    source: 'local' | 'yandex' | 'spotify'
    isLikes?: boolean
    localId?: number
    tracks: Track[]
  } | null>(null)
  const {
    liked,
    cached,
    localPlaylists,
    yandexPlaylists,
    spotifyPlaylists,
    spotify,
    yandex,
    refreshPlaylists,
    syncSpotifyLikes,
    syncYandexLikes,
    playList,
    likeAll,
    deletePlaylist,
    notify
  } = useStore()
  const reload = (): void => {
    void window.api.library().then(setAll)
    void refreshPlaylists()
  }
  useEffect(reload, [liked, cached, yandex.connected, spotify.connected])
  useEffect(() => window.api.onScanProgress(setScan), [])

  const list = all.filter((t) =>
    tab === 'liked'
      ? liked.has(t.id)
      : tab === 'yandex'
        ? t.source === 'yandex'
        : tab === 'cached'
          ? cached.has(t.id)
          : tab === 'local'
            ? t.source === 'local'
            : true
  )
  const doScan = async (): Promise<void> => {
    setScan(0)
    await window.api.scanFolder()
    setScan(null)
    reload()
  }
  const showLocalPlaylist = async (pl: LocalPlaylist): Promise<void> => {
    setLoadingPl(true)
    try {
      const tracks = await window.api.localPlaylistTracks(pl.id)
      setOpenPl({ title: pl.title, source: playlistBadgeSource(pl.sourceUrl), localId: pl.id, tracks })
    } finally {
      setLoadingPl(false)
    }
  }
  const showYandexPlaylist = async (pl: YandexPlaylistItem): Promise<void> => {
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
  const removePlaylist = async (id: number): Promise<void> => {
    await deletePlaylist(id)
    if (openPl?.localId === id) setOpenPl(null)
  }

  const totalPlaylists = yandexPlaylists.length + spotifyPlaylists.length + localPlaylists.length
  const tabs = [
    ['all', 'Все'],
    ['liked', 'Любимые'],
    ['playlists', `Плейлисты (${totalPlaylists})`],
    ['yandex', 'Яндекс'],
    ['cached', 'В кеше'],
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
      </div>

      {tab === 'playlists' ? (
        <div className="mt-6">
          {totalPlaylists === 0 ? (
            <p className="text-zinc-400 mt-4">
              Плейлистов пока нет. Войдите в Яндекс Музыку или Spotify в левой панели, либо импортируйте плейлист в разделе «Импорт музыки».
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

              {localPlaylists.map((pl) => (
                <PlaylistCard
                  key={`loc-${pl.id}`}
                  title={pl.title}
                  subtitle={`${pl.count} треков`}
                  cover={pl.cover}
                  badge={playlistBadgeSource(pl.sourceUrl)}
                  onOpen={() => void showLocalPlaylist(pl)}
                  onPlay={async () => {
                    const tracks = await window.api.localPlaylistTracks(pl.id)
                    if (tracks.length) playList(tracks, 0)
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
                      <button
                        onClick={() => void removePlaylist(pl.id)}
                        className="text-zinc-400 hover:text-rose-400 active:scale-95 transition-all"
                        title="Удалить плейлист"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  }
                />
              ))}
            </div>
          )}

          {loadingPl && (
            <div className="mt-6 flex items-center gap-2 text-zinc-400 text-sm">
              <Loader2 size={16} className="animate-spin text-accent" /> Загружаю треки плейлиста…
            </div>
          )}

          {openPl && (
            <div className="mt-8 rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-5">
              <div className="flex flex-col gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-2xl font-bold text-white">{openPl.title}</h2>
                    <SourceBadge source={openPl.source} />
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">{openPl.tracks.length} треков</div>
                </div>
                <PlaylistActionBar
                  title={openPl.title}
                  tracks={openPl.tracks}
                  isLikes={openPl.isLikes}
                  localId={openPl.localId}
                  onDelete={(id) => void removePlaylist(id)}
                />
              </div>
              <TrackList tracks={openPl.tracks} />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4">
          {list.length ? (
            <TrackList tracks={list} />
          ) : (
            <p className="text-zinc-400 mt-8">
              Здесь пока пусто. Добавьте папку с музыкой, войдите в Яндекс Музыку / Spotify или скачайте трек.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export function ImportView() {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [err, setErr] = useState('')
  const [imported, setImported] = useState<{ id: number; title: string; tracks: Track[]; total: number } | null>(null)
  const [spLists, setSpLists] = useState<SpotifyPlaylistItem[]>([])
  const [spLoading, setSpLoading] = useState(false)
  const {
    localPlaylists,
    refreshPlaylists,
    playList,
    likeAll,
    deletePlaylist,
    spotify,
    spotifyBusy,
    loginSpotify,
    logoutSpotify,
    notify
  } = useStore()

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

  const removeImported = async (id: number): Promise<void> => {
    await deletePlaylist(id)
    if (imported?.id === id) setImported(null)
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
              onDelete={(id) => void removeImported(id)}
            />
          </div>
          <TrackList tracks={imported.tracks} />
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
                subtitle={`${pl.count} треков`}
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
                    <button
                      onClick={() => void removeImported(pl.id)}
                      className="text-zinc-400 hover:text-rose-400 active:scale-95 transition-all"
                      title="Удалить плейлист"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                }
              />
            ))}
          </div>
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
    toggleAiDj,
    changeWaveVibe,
    waveMode,
    waveSource,
    setWaveSource,
    activeVibe,
    manualWaveIds,
    djSpeaking,
    current,
    playing,
    queue,
    index,
    prefetchInfo,
    yandex,
    spotify,
    settings,
    updateSettings,
    loginYandex
  } = useStore()
  const [prefs, setPrefs] = useState<Pref[]>([])
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const refresh = (): void => {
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
  const bothConnected = yandex.connected && spotify.connected
  const usingHybrid = waveSource === 'hybrid' || (waveSource === 'auto' && bothConnected)
  const usingYandex = !usingHybrid && yandex.connected && (waveSource === 'yandex' || waveSource === 'auto')
  const isWavePlaying = waveMode && Boolean(current) && playing

  const mix = settings.superWaveMix
  const mixSum = (yandex.connected ? mix.yandex : 0) + (spotify.connected ? mix.spotify : 0) + mix.local || 1
  const pctY = Math.round(((yandex.connected ? mix.yandex : 0) / mixSum) * 100)
  const pctS = Math.round(((spotify.connected ? mix.spotify : 0) / mixSum) * 100)
  const pctL = Math.max(0, 100 - pctY - pctS)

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
      <section className="relative overflow-hidden rounded-3xl bg-zinc-950/60 backdrop-blur-2xl border border-white/10 px-6 py-10 flex flex-col items-center text-center shadow-2xl">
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
          {usingHybrid ? 'Супер-волна' : 'Моя волна'}
        </h1>
        <p className="relative z-10 max-w-xl text-sm text-zinc-300 mt-2">
          {usingHybrid
            ? `Гибридный поток (${pctY}% Яндекс · ${pctS}% Spotify · ${pctL}% Локальный). Настраивайте баланс источников ползунками ниже.`
            : usingYandex
              ? 'Персональный поток рекомендаций Яндекс Музыки (/rotor/station/user:onyourwave) с адаптивным префетчем.'
              : 'Бесконечная автономная волна (70% вкусы · 20% похожие · 10% открытия). Скип до 15 сек сразу перестраивает хвост очереди.'}
        </p>

        {/* AI DJ & Change Vibe controls */}
        <div className="relative z-10 flex items-center justify-center gap-2.5 flex-wrap mt-5">
          <button
            onClick={() => void toggleAiDj()}
            className={`px-5 py-2 rounded-full text-xs font-bold flex items-center gap-2 active:scale-95 transition-all ${
              settings.aiDjEnabled
                ? 'bg-[#00F5D4]/20 text-[#00F5D4] ai-dj-pulse'
                : 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
            }`}
          >
            <Radio size={15} className={djSpeaking ? 'animate-pulse' : ''} />
            {settings.aiDjEnabled ? (djSpeaking ? 'AI DJ говорит…' : 'AI DJ активен') : 'Включить AI DJ'}
          </button>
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
          {bothConnected && (
            <button
              onClick={() => {
                setWaveSource('hybrid')
                void startWave('hybrid')
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all ${
                usingHybrid
                  ? 'bg-gradient-to-r from-[#FFCC00] to-[#1DB954] text-black border-transparent shadow-lg'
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
              !usingHybrid && !usingYandex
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

      {bothConnected && (
        <div className="mt-6 bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 font-bold text-white">
              <Sliders size={18} className="text-[#00F5D4]" /> Микшер «Супер-волны»
            </div>
            <span className="text-xs text-zinc-400">
              {pctY}% Яндекс · {pctS}% Spotify · {pctL}% Локальный
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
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
                <button
                  key={`${t.id}-${i}`}
                  onClick={() => jumpInQueue(i)}
                  className={`text-left flex items-center justify-between gap-3 px-3 py-2 rounded-xl active:scale-[0.99] transition-all border ${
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
                      <div className="text-xs text-zinc-400 truncate">{t.artist}</div>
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
                    <SourceBadge source={t.source} />
                  </div>
                </button>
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

export function SettingsView() {
  const {
    settings,
    updateSettings,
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
    notify
  } = useStore()
  const [apiKeyInput, setApiKeyInput] = useState(settings.aiDjApiKey ?? '')

  useEffect(() => {
    setApiKeyInput(settings.aiDjApiKey ?? '')
  }, [settings.aiDjApiKey])

  const saveApiKey = async (): Promise<void> => {
    await updateSettings({ aiDjApiKey: apiKeyInput.trim() })
    notify(apiKeyInput.trim() ? 'API-ключ AI DJ сохранён (зашифрован)' : 'API-ключ очищен — используется локальный движок')
  }

  return (
    <div className="max-w-3xl flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <Settings size={28} className="text-accent" />
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Настройки</h1>
      </div>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center gap-2 font-bold text-base text-white">
          <Radio size={18} className="text-[#00F5D4]" /> AI DJ (Голосовой диджей)
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="font-semibold text-sm text-white">Включить режим AI DJ</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Диджей делает живые подводки с озвучкой (Edge TTS + Audio Ducking музыки до 25%) и резервом на системный голос офлайн.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.aiDjEnabled}
            onClick={() => void updateSettings({ aiDjEnabled: !settings.aiDjEnabled })}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 active:scale-95 ${
              settings.aiDjEnabled ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                settings.aiDjEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-sm text-white">Частота комментариев</div>
              <div className="text-xs text-zinc-400">Как часто диджей выходит в эфир</div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs shrink-0">
              {([3, 5, 8] as DjFrequency[]).map((n) => (
                <button
                  key={n}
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

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-sm text-white">Голос диджея</div>
              <div className="text-xs text-zinc-400">Нейросетевой голос Edge TTS</div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs shrink-0">
              {([
                ['male', 'Мужской'],
                ['female', 'Женский']
              ] as [DjVoice, string][]).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => void updateSettings({ aiDjVoice: v })}
                  className={`px-3 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                    settings.aiDjVoice === v ? 'bg-[#00F5D4] text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border-t border-white/10 pt-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="font-semibold text-sm text-white">Опциональный API-ключ LLM (Gemini / OpenAI)</div>
              <div className="text-xs text-zinc-400">
                По умолчанию работает бесплатный локальный движок шаблонов. При наличии ключа реплики генерируются через LLM (ключ шифруется в safeStorage).
              </div>
            </div>
            <div className="flex bg-black/45 border border-white/10 rounded-full p-1 text-xs">
              {([
                ['auto', 'Авто'],
                ['gemini', 'Gemini'],
                ['openai', 'OpenAI']
              ] as [DjLlmProvider, string][]).map(([p, label]) => (
                <button
                  key={p}
                  onClick={() => void updateSettings({ aiDjLlmProvider: p })}
                  className={`px-3 py-1 rounded-full font-semibold active:scale-95 transition-all ${
                    settings.aiDjLlmProvider === p ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AIza... (Gemini) или sk-... (OpenAI) — необязательно"
              className="flex-1 bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
            <button
              onClick={() => void saveApiKey()}
              className="px-4 py-2 rounded-xl bg-accent text-black font-bold text-xs active:scale-95 transition-all shrink-0"
            >
              Сохранить
            </button>
            {settings.aiDjApiKey && (
              <button
                onClick={() => {
                  setApiKeyInput('')
                  void updateSettings({ aiDjApiKey: '' })
                  notify('API-ключ удалён')
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 text-xs font-semibold active:scale-95 transition-all shrink-0"
              >
                Очистить
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center gap-2 font-bold text-base text-white">
          <ArrowLeftRight size={18} className="text-[#00F5D4]" /> Кросс-синхронизация (Мост)
        </div>
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="font-semibold text-sm text-white">Синхронизировать лайки между сервисами</div>
            <div className="text-xs text-zinc-400 mt-0.5">
              При постановке или снятии лайка в плеере трек автоматически ищется и синхронизируется в обоих подключённых аккаунтах (Spotify + Яндекс Музыка).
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
          <Download size={18} className="text-accent" /> Аудио, трей и офлайн-кеш
        </div>
        <div className="flex items-center justify-between gap-4 flex-wrap">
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
          <div className="flex justify-between text-sm mb-1.5">
            <span className="font-semibold text-white">Плавный Crossfade между треками</span>
            <span className="text-[#00F5D4] font-semibold tabular-nums">
              {crossfade === 0 ? 'Выкл' : `${crossfade} сек`}
            </span>
          </div>
          <ContrastSlider value={crossfade} max={12} step={1} onChange={setCrossfade} className="w-full" />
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

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-3 shadow-lg">
        <div className="font-bold text-base text-white">Подключённые аккаунты</div>
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/35 border border-white/10">
          <div>
            <div className="font-semibold text-sm text-[#FFCC00]">Яндекс Музыка (Яндекс ID)</div>
            <div className="text-xs text-zinc-400">
              {yandex.connected
                ? `Подключён: ${yandex.profile?.name ?? yandex.profile?.login}`
                : 'Не подключён — войдите для прямого стриминга 320 кбит/с, «Моей волны» и офлайн-плейлистов'}
            </div>
          </div>
          {yandex.connected ? (
            <button
              onClick={() => void logoutYandex()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all"
            >
              Выйти
            </button>
          ) : (
            <button
              disabled={yandexBusy}
              onClick={() => void loginYandex()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#FFCC00] text-black active:scale-95 transition-all"
            >
              Войти
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/35 border border-white/10">
          <div>
            <div className="font-semibold text-sm text-[#1DB954]">Spotify (OAuth 2.0 PKCE)</div>
            <div className="text-xs text-zinc-400">
              {spotify.connected
                ? `Подключён: ${spotify.profile?.name ?? 'Spotify'}${spotify.profile?.email ? ` (${spotify.profile.email})` : ''}`
                : 'Не подключён — войдите для синхронизации лайков, переноса плейлистов и Супер-волны'}
            </div>
          </div>
          {spotify.connected ? (
            <button
              onClick={() => void logoutSpotify()}
              className="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 transition-all"
            >
              Выйти
            </button>
          ) : (
            <button
              disabled={spotifyBusy}
              onClick={() => void loginSpotify()}
              className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#1DB954] text-black active:scale-95 transition-all"
            >
              Войти
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
