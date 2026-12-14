import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  Clock,
  Flame,
  History,
  Play,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type { ListeningHistoryEntry, Track } from '../../shared/types'
import { useStore } from './store'
import { Cover, SourceBadge } from './components'

const SOURCE_LABELS: Record<Track['source'], { label: string; barClass: string }> = {
  yandex: { label: 'Яндекс Музыка', barClass: 'bg-[#FFCC00]' },
  spotify: { label: 'Spotify', barClass: 'bg-[#1ED760]' },
  soundcloud: { label: 'SoundCloud', barClass: 'bg-[#FF5500]' },
  youtube: { label: 'YouTube', barClass: 'bg-rose-500' },
  deezer: { label: 'Deezer', barClass: 'bg-purple-400' },
  local: { label: 'Локальные файлы', barClass: 'bg-sky-400' }
}

function formatListeningDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(Number(totalSec) || 0))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  if (hours > 0 && mins > 0) return `${hours}ч ${mins}м`
  if (hours > 0) return `${hours}ч`
  if (mins > 0) return `${mins} мин`
  if (safe > 0) return `${safe} сек`
  return '0 мин'
}

function formatClockTime(epochMs: number): string {
  try {
    const d = new Date(epochMs)
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  } catch {
    return ''
  }
}

function formatShortDate(epochMs: number): string {
  try {
    const d = new Date(epochMs)
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })
  } catch {
    return ''
  }
}

interface DayGroup {
  label: 'Сегодня' | 'Вчера' | 'Ранее'
  entries: ListeningHistoryEntry[]
}

function groupHistoryEntriesByDay(entries: ListeningHistoryEntry[]): DayGroup[] {
  if (!entries.length) return []
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startYesterday = startToday - 24 * 60 * 60 * 1000

  const today: ListeningHistoryEntry[] = []
  const yesterday: ListeningHistoryEntry[] = []
  const earlier: ListeningHistoryEntry[] = []

  for (const entry of entries) {
    if (entry.playedAt >= startToday) today.push(entry)
    else if (entry.playedAt >= startYesterday) yesterday.push(entry)
    else earlier.push(entry)
  }

  const out: DayGroup[] = []
  if (today.length) out.push({ label: 'Сегодня', entries: today })
  if (yesterday.length) out.push({ label: 'Вчера', entries: yesterday })
  if (earlier.length) out.push({ label: 'Ранее', entries: earlier })
  return out
}

export function HistoryStatsView() {
  const listeningHistory = useStore((s) => s.listeningHistory)
  const listeningStats = useStore((s) => s.listeningStats)
  const current = useStore((s) => s.current)
  const playing = useStore((s) => s.playing)
  const playList = useStore((s) => s.playList)
  const openArtistPage = useStore((s) => s.openArtistPage)
  const refreshListeningHistory = useStore((s) => s.refreshListeningHistory)
  const clearListeningHistory = useStore((s) => s.clearListeningHistory)

  const [tab, setTab] = useState<'history' | 'stats'>('history')
  const [search, setSearch] = useState('')
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  // Refresh fresh SQLite snapshot when opening the view or searching
  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshListeningHistory(search.trim() || undefined)
    }, search ? 180 : 0)
    return () => clearTimeout(timer)
  }, [search, refreshListeningHistory])

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!confirmClearOpen) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setConfirmClearOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmClearOpen])

  const dayGroups = useMemo(() => groupHistoryEntriesByDay(listeningHistory), [listeningHistory])
  const flatTracks = useMemo(() => listeningHistory.map((e) => e.track), [listeningHistory])

  const stats = listeningStats ?? {
    totalSecToday: 0,
    totalSecWeek: 0,
    totalSecAllTime: 0,
    totalPlays: 0,
    topArtists: [],
    topTracks: [],
    sourceDistribution: [],
    mainVibeLabel: 'Первые шаги',
    peakTimeLabel: 'Пока нет данных'
  }

  const handleConfirmClear = async (): Promise<void> => {
    if (clearing) return
    setClearing(true)
    try {
      await clearListeningHistory()
      setSearch('')
      setConfirmClearOpen(false)
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="max-w-5xl mx-auto pb-16 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1ED760]/25 via-[#00F5D4]/20 to-indigo-500/25 border border-[#00F5D4]/30 flex items-center justify-center shadow-[0_0_24px_rgba(0,245,212,0.16)]">
            {tab === 'history' ? (
              <History size={22} className="text-[#00F5D4]" />
            ) : (
              <BarChart3 size={22} className="text-[#1ED760]" />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">История и статистика</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Сохраняется локально в SQLite · всего прослушиваний: {stats.totalPlays}
            </p>
          </div>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-2xl bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                tab === 'history'
                  ? 'bg-gradient-to-r from-[#1DB954]/25 to-[#00F5D4]/25 text-[#00F5D4] border border-[#00F5D4]/40'
                  : 'text-zinc-400 hover:text-white border border-transparent'
              }`}
            >
              <History size={14} />
              <span>История ({listeningHistory.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('stats')}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                tab === 'stats'
                  ? 'bg-gradient-to-r from-[#1DB954]/25 to-[#00F5D4]/25 text-[#1ED760] border border-[#1ED760]/40'
                  : 'text-zinc-400 hover:text-white border border-transparent'
              }`}
            >
              <BarChart3 size={14} />
              <span>Статистика</span>
            </button>
          </div>

          {tab === 'history' && stats.totalPlays > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="h-9 px-3 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/40 text-xs font-semibold text-zinc-300 hover:text-rose-300 flex items-center gap-1.5 transition-all active:scale-95"
              title="Очистить историю прослушиваний"
            >
              <Trash2 size={14} />
              <span className="hidden sm:inline">Очистить историю</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: HISTORY */}
      {tab === 'history' ? (
        <div className="space-y-5">
          {/* Search input */}
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по истории (название, артист, альбом)…"
              className="w-full h-10 pl-10 pr-9 rounded-xl bg-zinc-900/75 border border-white/10 focus:border-[#00F5D4]/50 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"
                aria-label="Очистить поиск"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {dayGroups.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-10 text-center space-y-2">
              <History size={28} className="mx-auto text-zinc-500" />
              <div className="text-sm font-semibold text-zinc-200">
                {search.trim() ? 'Ничего не найдено в истории' : 'История прослушиваний пока пуста'}
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                {search.trim()
                  ? 'Попробуйте изменить поисковый запрос.'
                  : 'Включите любой трек и послушайте минимум 15 секунд — он автоматически сохранится здесь навсегда.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {dayGroups.map((group) => (
                <section key={group.label} className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-bold uppercase tracking-widest text-[#00F5D4]">{group.label}</h2>
                    <span className="text-[11px] text-zinc-500 tabular-nums">{group.entries.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {group.entries.map((entry) => {
                      const isCurrent = current?.id === entry.track.id
                      const flatIndex = flatTracks.findIndex((t) => t.id === entry.track.id)
                      const launchIdx = flatIndex >= 0 ? flatIndex : 0
                      return (
                        <div
                          key={entry.id}
                          onClick={() => playList(flatTracks, launchIdx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              playList(flatTracks, launchIdx)
                            }
                          }}
                          className={`group flex items-center gap-3 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                            isCurrent
                              ? 'bg-[#1ED760]/12 border-[#1ED760]/40'
                              : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] hover:border-white/15'
                          }`}
                        >
                          <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0">
                            <Cover src={entry.cover || entry.track.cover} className="w-11 h-11 rounded-lg" />
                            <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play size={16} className="text-white fill-white ml-0.5" />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-sm font-semibold truncate ${
                                isCurrent ? 'text-[#1ED760]' : 'text-white'
                              }`}
                            >
                              {entry.title}
                              {isCurrent && playing && (
                                <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-[#00F5D4]">
                                  Играет
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 min-w-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (entry.artist) void openArtistPage({ artistName: entry.artist })
                                }}
                                className="text-xs text-zinc-400 hover:text-white hover:underline truncate text-left"
                              >
                                {entry.artist || 'Неизвестный исполнитель'}
                              </button>
                              <SourceBadge source={entry.source} compact />
                            </div>
                          </div>

                          <div className="text-right shrink-0 pl-2">
                            <div className="text-xs font-semibold text-zinc-300 tabular-nums">
                              {group.label === 'Ранее'
                                ? `${formatShortDate(entry.playedAt)} · ${formatClockTime(entry.playedAt)}`
                                : formatClockTime(entry.playedAt)}
                            </div>
                            <div className="text-[11px] text-[#1ED760] tabular-nums">
                              {formatListeningDuration(entry.listenedSec)}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* TAB 2: STATISTICS */
        <div className="space-y-6">
          {/* Hero Vibe & Time Metrics */}
          <div className="rounded-2xl bg-gradient-to-br from-[#1DB954]/14 via-zinc-900/80 to-[#00F5D4]/12 border border-[#1ED760]/30 p-5 space-y-5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
                  <Sparkles size={13} className="text-[#00F5D4]" />
                  <span>Главный вайб</span>
                </div>
                <div className="text-2xl font-black text-[#00F5D4] tracking-tight">{stats.mainVibeLabel}</div>
                <div className="text-xs text-zinc-300 flex items-center gap-1.5">
                  <Clock size={12} className="text-zinc-400" />
                  <span>Пиковое время: {stats.peakTimeLabel}</span>
                </div>
              </div>
              <div className="px-4 py-2.5 rounded-2xl bg-black/35 border border-white/10 text-right">
                <div className="text-[10.5px] uppercase tracking-wider text-zinc-400">Всего прослушиваний</div>
                <div className="text-2xl font-black text-white tabular-nums">{stats.totalPlays}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-black/30 border border-white/10 p-3.5">
                <div className="text-[11px] text-zinc-400">Сегодня</div>
                <div className="text-xl font-bold text-white mt-0.5 tabular-nums">
                  {formatListeningDuration(stats.totalSecToday)}
                </div>
              </div>
              <div className="rounded-xl bg-black/30 border border-white/10 p-3.5">
                <div className="text-[11px] text-zinc-400">За 7 дней</div>
                <div className="text-xl font-bold text-white mt-0.5 tabular-nums">
                  {formatListeningDuration(stats.totalSecWeek)}
                </div>
              </div>
              <div className="rounded-xl bg-black/30 border border-white/10 p-3.5">
                <div className="text-[11px] text-zinc-400">За всё время</div>
                <div className="text-xl font-bold text-[#1ED760] mt-0.5 tabular-nums">
                  {formatListeningDuration(stats.totalSecAllTime)}
                </div>
              </div>
            </div>
          </div>

          {stats.totalPlays === 0 ? (
            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-8 text-center text-sm text-zinc-400">
              Послушайте несколько треков (минимум 15 секунд), чтобы собрать Топ-5 артистов, Топ-5 треков и распределение по источникам.
            </div>
          ) : (
            <>
              {/* Top 5 Artists + Top 5 Tracks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Top-5 Artists */}
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Flame size={16} className="text-[#1ED760]" />
                    <span>Топ-5 артистов</span>
                  </div>
                  <div className="space-y-2">
                    {stats.topArtists.map((item, idx) => (
                      <button
                        key={`${idx}_${item.artist}`}
                        type="button"
                        onClick={() => void openArtistPage({ artistName: item.artist })}
                        className="w-full flex items-center gap-3 p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] transition-all text-left"
                      >
                        <span
                          className={`w-6 text-center text-sm font-black tabular-nums ${
                            idx === 0 ? 'text-[#1ED760]' : 'text-[#00F5D4]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="w-10 h-10 rounded-full overflow-hidden shrink-0">
                          <Cover src={item.coverUrl} className="w-10 h-10 rounded-full" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-white truncate">{item.artist}</div>
                          <div className="text-[11px] text-zinc-400 tabular-nums">
                            {item.playCount} прослуш. · {formatListeningDuration(item.totalSec)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Top-5 Tracks */}
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Sparkles size={16} className="text-[#00F5D4]" />
                    <span>Топ-5 треков</span>
                  </div>
                  <div className="space-y-2">
                    {stats.topTracks.map((item, idx) => {
                      const topTrackList = stats.topTracks.map((t) => t.track)
                      const isCurrent = current?.id === item.track.id
                      return (
                        <button
                          key={`${idx}_${item.track.id}`}
                          type="button"
                          onClick={() => playList(topTrackList, idx)}
                          className={`w-full flex items-center gap-3 p-2 rounded-xl border transition-all text-left ${
                            isCurrent
                              ? 'bg-[#1ED760]/12 border-[#1ED760]/40'
                              : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.06]'
                          }`}
                        >
                          <span
                            className={`w-6 text-center text-sm font-black tabular-nums ${
                              idx === 0 ? 'text-[#1ED760]' : 'text-[#00F5D4]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0">
                            <Cover src={item.track.cover} className="w-10 h-10 rounded-lg" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-sm font-semibold truncate ${
                                isCurrent ? 'text-[#1ED760]' : 'text-white'
                              }`}
                            >
                              {item.track.title}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate tabular-nums">
                              {item.track.artist} · {item.playCount}× · {formatListeningDuration(item.totalSec)}
                            </div>
                          </div>
                          <Play size={14} className="text-zinc-400 shrink-0 mr-1" />
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Source Distribution */}
              {stats.sourceDistribution.length > 0 && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="text-sm font-bold text-white">Распределение по источникам</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {stats.sourceDistribution.map((src) => {
                      const meta = SOURCE_LABELS[src.source] ?? { label: src.source, barClass: 'bg-zinc-400' }
                      const pct = Math.round(src.fraction * 100)
                      return (
                        <div key={src.source} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-zinc-200">{meta.label}</span>
                            <span className="text-zinc-400 tabular-nums">
                              {src.playCount} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${meta.barClass} transition-all`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Clear History Confirmation Modal */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="wave-glass-modal w-full max-w-sm rounded-2xl bg-zinc-950/95 border border-white/15 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 size={18} />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Очистить историю?</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Все {stats.totalPlays} записей прослушиваний и статистика будут удалены без возможности восстановления.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                disabled={clearing}
                className="px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/14 text-xs font-semibold text-zinc-200 transition-colors"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmClear()}
                disabled={clearing}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs font-bold text-white transition-colors disabled:opacity-60"
              >
                {clearing ? 'Удаляю…' : 'Очистить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
