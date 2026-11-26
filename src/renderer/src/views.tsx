import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeftRight,
  Ban,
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
  KeyRound,
  Link2,
  ListMusic,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mic2,
  Moon,
  Music2,
  Pause,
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
  Sparkles,
  Trash2,
  Wand2,
  X,
  Zap
} from 'lucide-react'
import type {
  AudioQuality,
  AutoGainLevel,
  DiscoveryMode,
  DjFrequency,
  DjLlmProvider,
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
import { fmt } from './audio'
import { ContrastSlider, Cover, PlayingBars, PlaylistCard, SourceBadge, TrackList } from './components'
import { SharedPlaylistsSection } from './socialUi'
import { getOfflineTrackKey, useStore } from './store'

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
  const [q, setQ] = useState('')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [lyricMatches, setLyricMatches] = useState<LyricsSearchMatch[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const { playList, notify } = useStore()

  useEffect(() => {
    const clean = q.trim()
    if (clean.length < 2) {
      setRes(null)
      setLyricMatches(null)
      setBusy(false)
      return
    }
    let alive = true
    setBusy(true)
    const id = setTimeout(() => {
      if (mode === 'title') {
        window.api
          .search(clean)
          .then((data) => {
            if (alive) setRes(data)
          })
          .catch(() => {
            if (alive) setRes(null)
          })
          .finally(() => {
            if (alive) setBusy(false)
          })
      } else {
        window.api
          .searchByLyrics(clean)
          .then((list) => {
            if (alive) setLyricMatches(list)
          })
          .catch(() => {
            if (alive) setLyricMatches([])
          })
          .finally(() => {
            if (alive) setBusy(false)
          })
      }
    }, mode === 'lyrics' ? 520 : 450)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [q, mode])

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
          <H>Deezer</H>
          <TrackList tracks={res.deezer} />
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

export function LibraryView() {
  const [tab, setTab] = useState<'all' | 'liked' | 'playlists' | 'yandex' | 'soundcloud' | 'cached' | 'local'>('all')
  const [plSubTab, setPlSubTab] = useState<'personal' | 'shared'>('personal')
  const [all, setAll] = useState<Track[]>([])
  const [scan, setScan] = useState<number | null>(null)
  const [loadingPl, setLoadingPl] = useState(false)
  const [openPl, setOpenPl] = useState<{
    title: string
    source: 'local' | 'yandex' | 'spotify' | 'soundcloud'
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
    deletePlaylist,
    notify
  } = useStore()
  const reload = (): void => {
    void window.api.library().then(setAll)
    void refreshPlaylists()
  }
  useEffect(reload, [liked, cached, yandex.connected, spotify.connected, soundcloud.connected])
  useEffect(() => window.api.onScanProgress(setScan), [])

  const list = all.filter((t) =>
    tab === 'liked'
      ? liked.has(t.id)
      : tab === 'yandex'
        ? t.source === 'yandex'
        : tab === 'soundcloud'
          ? t.source === 'soundcloud'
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
  const openSoundCloudPlaylist = async (pl: SoundCloudPlaylistItem, autoPlay = false): Promise<void> => {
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
  const removePlaylist = async (id: number): Promise<void> => {
    await deletePlaylist(id)
    if (openPl?.localId === id) setOpenPl(null)
  }

  const totalPlaylists =
    yandexPlaylists.length +
    spotifyPlaylists.length +
    soundcloudPlaylists.length +
    localPlaylists.length +
    social.sharedPlaylists.length
  const tabs = [
    ['all', 'Все'],
    ['liked', 'Любимые'],
    ['playlists', `Плейлисты (${totalPlaylists})`],
    ['yandex', 'Яндекс'],
    ['soundcloud', 'SoundCloud'],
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

          {plSubTab === 'personal' && loadingPl && (
            <div className="mt-6 flex items-center gap-2 text-zinc-400 text-sm">
              <Loader2 size={16} className="animate-spin text-accent" /> Загружаю треки плейлиста…
            </div>
          )}

          {plSubTab === 'personal' && openPl && (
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

function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 МБ'
  const mb = bytes / (1024 * 1024)
  return mb >= 100 ? `${mb.toFixed(0)} МБ` : `${mb.toFixed(1)} МБ`
}

export function DownloadsView() {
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
  } = useStore()
  const [filter, setFilter] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    void refreshOfflineCache()
  }, [refreshOfflineCache])

  const filtered = offlineTracks.filter((item) => {
    const q = filter.trim().toLowerCase()
    if (!q) return true
    return (
      item.title.toLowerCase().includes(q) ||
      item.artist.toLowerCase().includes(q) ||
      item.album.toLowerCase().includes(q)
    )
  })

  const asTracks: Track[] = filtered.map((it) => ({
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
  }))

  const playShuffled = (): void => {
    if (!asTracks.length) return
    const copy = [...asTracks]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    playList(copy, 0)
  }

  return (
    <div>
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
        <div className="relative max-w-md mt-5">
          <SearchIcon size={16} className="absolute left-3.5 top-2.5 text-zinc-400" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Поиск среди скачанных треков…"
            className="w-full bg-zinc-900/70 backdrop-blur-xl border border-white/10 focus:border-[#00F5D4]/60 rounded-xl py-2 pl-10 pr-8 text-xs text-white placeholder:text-zinc-500 outline-none transition-colors"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="absolute right-2.5 top-2 text-zinc-400 hover:text-white"
            >
              <X size={14} />
            </button>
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
          <p className="text-sm text-zinc-400 mt-4">По запросу «{filter}» среди скачанных треков ничего не найдено.</p>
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
                  className={`group grid grid-cols-[2.25rem_1fr_auto_auto] items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-all ${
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
    setDiscoveryMode,
    toggleWaveTimeAdapt,
    applyWavePrompt,
    clearWavePrompt,
    clearFriendBlend,
    dislikeTrack,
    toggleLike,
    download,
    liked,
    cached,
    offlineKeys,
    downloading,
    activeVibe,
    wavePrompt,
    wavePromptBusy,
    blendFriend,
    manualWaveIds,
    djSpeaking,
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
  } = useStore()
  const [prefs, setPrefs] = useState<Pref[]>([])
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const [promptInput, setPromptInput] = useState(wavePrompt?.rawPrompt ?? '')
  useEffect(() => {
    setPromptInput(wavePrompt?.rawPrompt ?? '')
  }, [wavePrompt?.rawPrompt])

  const hourNow = new Date().getHours()
  const timeOfDayLabel =
    hourNow >= 6 && hourNow < 12
      ? 'Утро · бодрый темп'
      : hourNow >= 12 && hourNow < 18
        ? 'День · баланс'
        : hourNow >= 18 && hourNow < 23
          ? 'Вечер · атмосфера'
          : 'Ночь · спокойный поток'

  const submitPrompt = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!promptInput.trim()) return
    await applyWavePrompt(promptInput)
  }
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
      {/* AI Prompt Wave Bar ("Волна по текстовому запросу") */}
      <form
        onSubmit={(e) => void submitPrompt(e)}
        className="mb-4 rounded-2xl bg-zinc-900/55 backdrop-blur-2xl border border-white/10 focus-within:border-[#00F5D4]/50 px-3.5 py-2.5 flex items-center gap-2.5 shadow-lg transition-colors"
      >
        <Sparkles size={17} className="text-[#00F5D4] shrink-0" />
        <input
          type="text"
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          placeholder="Опишите настроение... например: ночная поездка под дождем, спокойный синтвейв"
          className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none min-w-0"
        />
        {(wavePrompt || promptInput) && (
          <button
            type="button"
            onClick={() => {
              setPromptInput('')
              if (wavePrompt) void clearWavePrompt()
            }}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
            title="Сбросить текстовый запрос"
          >
            <X size={15} />
          </button>
        )}
        <button
          type="submit"
          disabled={wavePromptBusy || !promptInput.trim()}
          className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 disabled:opacity-45 active:scale-95 transition-all flex items-center gap-1.5 shrink-0 shadow"
        >
          {wavePromptBusy ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
          Настроить
        </button>
      </form>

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
        {wavePrompt && (
          <div className="relative z-10 mt-2.5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#00F5D4]/20 to-indigo-500/20 border border-[#00F5D4]/45 shadow-[0_0_20px_rgba(0,245,212,0.22)]">
            <Sparkles size={13} className="text-[#00F5D4]" />
            <span className="text-xs font-bold text-white">{wavePrompt.mood_label}</span>
            <span className="text-[10.5px] text-[#00F5D4] font-semibold">
              {wavePrompt.target_bpm_range[0]}–{wavePrompt.target_bpm_range[1]} BPM
              {wavePrompt.instrumental_only ? ' · без слов' : ''}
            </span>
            <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[10px] text-zinc-200 font-semibold">
              {wavePrompt.via === 'llm' ? 'AI' : 'Локальный'}
            </span>
            <button
              onClick={() => void clearWavePrompt()}
              className="p-0.5 rounded-full hover:bg-white/15 text-zinc-300 hover:text-white"
              title="Сбросить AI-запрос"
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
              settings.waveTimeAdapt && !wavePrompt && !activeVibe
                ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35'
                : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
            }`}
            title="Адаптировать энергию и жанры потока под текущее время суток на ПК"
          >
            <Clock size={13} />
            <span>Время суток: {settings.waveTimeAdapt ? (wavePrompt ? 'приостановлено (AI)' : timeOfDayLabel) : 'Выкл'}</span>
          </button>
        </div>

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

export function SettingsView() {
  const {
    settings,
    updateSettings,
    discordStatus,
    updateStatus,
    checkUpdates,
    downloadUpdate,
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
    setView,
    notify
  } = useStore()
  const [apiKeyInput, setApiKeyInput] = useState(settings.aiDjApiKey ?? '')
  const [confirmCacheClear, setConfirmCacheClear] = useState(false)
  const [scTokenOpen, setScTokenOpen] = useState(false)
  const [scTokenInput, setScTokenInput] = useState('')
  const [scTokenShow, setScTokenShow] = useState(false)
  const [scTokenError, setScTokenError] = useState('')
  const servicesUnlocked = Boolean(social.userId && social.profile?.tgSubscribed === true)

  useEffect(() => {
    setApiKeyInput(settings.aiDjApiKey ?? '')
  }, [settings.aiDjApiKey])

  useEffect(() => {
    void refreshBlacklist()
    void refreshOfflineCache()
  }, [])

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

      <section className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-3.5 shadow-lg">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2 font-bold text-base text-white">
              <CloudDownload size={18} className="text-[#00F5D4]" /> Обновления (GitHub Releases)
            </div>
            <div className="text-xs text-zinc-400 mt-0.5">
              Текущая версия: <span className="text-white font-semibold">v{updateStatus.currentVersion}</span> · Репозиторий{' '}
              <button
                onClick={() => void window.api.openExternal('https://github.com/aidiotq/wave-player/releases')}
                className="text-[#00F5D4] hover:underline"
              >
                aidiotq/wave-player
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {updateStatus.state === 'available' && (
              <button
                onClick={() => void downloadUpdate()}
                className="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs active:scale-95 transition-all"
              >
                Обновить до v{updateStatus.latestVersion}
              </button>
            )}
            {updateStatus.state === 'downloaded' && (
              <button
                onClick={() => void installUpdate()}
                className="px-4 py-1.5 rounded-full bg-[#1ED760] text-black font-bold text-xs active:scale-95 transition-all"
              >
                {updateStatus.mode === 'native' ? 'Установить и перезапустить' : 'Открыть файл'}
              </button>
            )}
            <button
              disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
              onClick={() => void checkUpdates()}
              className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition-all"
            >
              {updateStatus.state === 'checking' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              {updateStatus.state === 'checking' ? 'Проверяю…' : 'Проверить обновления'}
            </button>
          </div>
        </div>
        {updateStatus.state === 'downloading' && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs text-zinc-300">
              <span>Скачиваю v{updateStatus.latestVersion}…</span>
              <span className="text-[#00F5D4] font-semibold tabular-nums">{updateStatus.progress ?? 0}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] transition-all duration-150"
                style={{ width: `${updateStatus.progress ?? 0}%` }}
              />
            </div>
          </div>
        )}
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
              <div className="font-semibold text-sm text-white">Автовыравнивание громкости (Auto-Gain + Лимитер)</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Плавно выравнивает тихие и громкие треки из разных источников (Spotify, Яндекс, SoundCloud, локальные) к единому уровню через RMS AGC и защищает от перегруза при поднятых басах в эквалайзере.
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
    </div>
  )
}
