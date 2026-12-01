import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Heart, Loader2, Plus, Search, X } from 'lucide-react'
import type { Track } from '../../shared/types'
import { Cover, SourceBadge } from './components'
import { useStore } from './store'
import {
  dedupeTrackResults,
  getTrackDedupeKey,
  matchesTrackSearchQuery,
  scoreLocalTrackMatch
} from './trackSearchUtils'

export function SaveRecommendedButton({ id }: { id: number }) {
  const playlist = useStore((s) => s.localPlaylists.find((pl) => pl.sourceUrl === `https://www.deezer.com/playlist/${id}`))
  const save = useStore((s) => s.saveRecommendedPlaylist)
  const open = useStore((s) => s.openLocalPlaylist)
  const [busy, setBusy] = useState(false)
  return (
    <button type="button" disabled={busy} aria-label={playlist ? 'Открыть сохранённый плейлист' : 'Сохранить в медиатеку'}
      onClick={(e) => {
        e.stopPropagation()
        if (playlist) { void open(playlist); return }
        setBusy(true)
        void save(id).finally(() => setBusy(false))
      }}
      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 hover:text-[#00F5D4] active:scale-95 transition-all disabled:opacity-50">
      {busy ? <Loader2 size={14} className="animate-spin" /> : playlist ? <Check size={14} className="text-accent" /> : <Plus size={14} />}
      {playlist ? 'В медиатеке' : 'Сохранить в медиатеку'}
    </button>
  )
}

export function AddToPlaylistButton({ track }: { track: Track }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const playlists = useStore((s) => s.localPlaylists)
  const add = useStore((s) => s.addTrackToPlaylist)
  const create = useStore((s) => s.createLocalPlaylist)
  const notify = useStore((s) => s.notify)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', handler)
    return () => { window.removeEventListener('keydown', handler); trigger.current?.focus() }
  }, [open])
  const choose = async (id: number) => {
    setBusy(true)
    try { if (await add(id, track)) setOpen(false) } finally { setBusy(false) }
  }
  return (
    <>
      <button ref={trigger} type="button" onClick={(e) => { e.stopPropagation(); setOpen(true) }} title="Добавить в плейлист" aria-label="Добавить в плейлист" className="text-zinc-400 hover:text-[#00F5D4] active:scale-95 transition-all shrink-0 p-1 rounded-lg hover:bg-white/10"><Plus size={17} /></button>
      {open && createPortal(
        <div className="fixed inset-0 z-[10000] bg-black/55 backdrop-blur-sm flex items-center justify-center p-5" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Добавить в плейлист" onClick={(e) => e.stopPropagation()} className="wave-glass-modal w-full max-w-md rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 shadow-2xl p-5">
            <div className="flex items-center justify-between gap-3 mb-2"><h2 className="text-lg font-bold">Добавить в плейлист</h2><button type="button" onClick={() => setOpen(false)} aria-label="Закрыть" className="text-zinc-400 hover:text-white"><X size={18} /></button></div>
            <p className="text-xs text-zinc-400 truncate mb-4">{track.artist} — {track.title}</p>
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Найти или создать плейлист" aria-label="Название плейлиста" className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm outline-none focus:border-[#00F5D4]/60" />
            <div className="max-h-[45vh] overflow-y-auto my-3 flex flex-col gap-1">
              {playlists.filter((pl) => pl.title.toLowerCase().includes(query.trim().toLowerCase())).map((pl) => (
                <button key={pl.id} type="button" disabled={busy} onClick={() => void choose(pl.id)} className="text-left px-3 py-2 rounded-xl hover:bg-white/10 disabled:opacity-50 transition-colors"><span className="block text-sm font-semibold truncate">{pl.title}</span><span className="text-xs text-zinc-400">{pl.count} треков</span></button>
              ))}
              {!playlists.length && <p className="text-sm text-zinc-400 py-3">Создайте первый плейлист ниже.</p>}
            </div>
            <button type="button" disabled={busy || !query.trim()} onClick={async () => {
              setBusy(true)
              try { if (await create(query.trim(), [track])) setOpen(false) } catch { notify('Не удалось создать плейлист') } finally { setBusy(false) }
            }} className="w-full rounded-full py-2 bg-accent text-black font-bold text-sm disabled:opacity-40 active:scale-95 transition-all">Создать «{query.trim() || 'Новый плейлист'}» с этим треком</button>
          </div>
        </div>, document.body
      )}
    </>
  )
}


export function PlaylistTrackSearch({ playlistId, tracks }: { playlistId: number; tracks: Track[] }) {
  const [query, setQuery] = useState('')
  const [libraryTracks, setLibraryTracks] = useState<Track[]>([])
  const [remoteResults, setRemoteResults] = useState<Track[]>([])
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set())
  const abortRef = useRef<AbortController | null>(null)
  const liked = useStore((s) => s.liked)
  const add = useStore((s) => s.addTrackToPlaylist)

  useEffect(() => {
    let alive = true
    void window.api
      .library()
      .then((all) => {
        if (alive) setLibraryTracks(all)
      })
      .catch(() => {
        /* ignore */
      })
    return () => {
      alive = false
    }
  }, [playlistId])

  useEffect(() => {
    const trimmed = query.trim()
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    if (!trimmed) {
      setRemoteResults([])
      setFailed(false)
      setRemoteLoading(false)
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setRemoteLoading(true)
    setFailed(false)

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
          setFailed(true)
          setRemoteLoading(false)
        })
    }, 350)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, playlistId])

  const playlistIdSet = useMemo(() => new Set(tracks.map((t) => t.id)), [tracks])
  const playlistKeySet = useMemo(() => new Set(tracks.map((t) => getTrackDedupeKey(t))), [tracks])
  const libraryIdSet = useMemo(() => new Set(libraryTracks.map((t) => t.id)), [libraryTracks])

  const quickLiked = useMemo(() => {
    const favs = libraryTracks.filter((t) => liked.has(t.id))
    return dedupeTrackResults(favs).slice(0, 12)
  }, [libraryTracks, liked])

  const localMatches = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return []
    return libraryTracks
      .filter((t) => matchesTrackSearchQuery(t, trimmed))
      .sort(
        (a, b) =>
          scoreLocalTrackMatch({ ...b, liked: liked.has(b.id) }, trimmed) -
          scoreLocalTrackMatch({ ...a, liked: liked.has(a.id) }, trimmed)
      )
  }, [libraryTracks, query, liked])

  const displayResults = useMemo(() => {
    if (!query.trim()) return quickLiked
    return dedupeTrackResults([...localMatches, ...remoteResults]).slice(0, 50)
  }, [query, quickLiked, localMatches, remoteResults])

  const hasQuery = Boolean(query.trim())

  const handleAdd = async (track: Track): Promise<void> => {
    setBusyIds((prev) => new Set(prev).add(track.id))
    try {
      await add(playlistId, track)
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev)
        next.delete(track.id)
        return next
      })
    }
  }

  return (
    <section className="mt-6 pt-5 border-t border-white/10">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h3 className="text-lg font-bold text-white">Добавить треки</h3>
        {remoteLoading && (
          <span className="inline-flex items-center gap-1.5 text-xs text-[#00F5D4]">
            <Loader2 size={13} className="animate-spin" /> Ищем в каталоге…
          </span>
        )}
      </div>
      <div className="relative w-full max-w-lg">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
        <input
          id={`playlist-track-search-${playlistId}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Найти треки для плейлиста"
          placeholder="Найдите по автору, названию или «автор название» (библиотека + каталог)"
          className="w-full rounded-full bg-white/5 border border-white/15 focus:border-[#00F5D4]/60 pl-10 pr-9 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Очистить поиск"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {!hasQuery && quickLiked.length > 0 && (
        <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Быстрые подсказки из избранного
        </div>
      )}
      {failed && displayResults.length === 0 && (
        <p className="text-sm text-zinc-400 mt-3">Не удалось выполнить поиск в каталоге. Попробуйте ещё раз.</p>
      )}
      {!remoteLoading && !failed && hasQuery && displayResults.length === 0 && (
        <p className="text-sm text-zinc-400 mt-3">По запросу «{query.trim()}» треки не найдены</p>
      )}

      <div className="mt-2.5 flex flex-col gap-1">
        {displayResults.map((track) => {
          const exists = playlistIdSet.has(track.id) || playlistKeySet.has(getTrackDedupeKey(track))
          const isBusy = busyIds.has(track.id)
          const isFav = liked.has(track.id)
          const isInLib = libraryIdSet.has(track.id)
          return (
            <div
              key={track.id}
              className={`flex items-center gap-3 px-3 py-2 rounded-xl border transition-colors ${
                exists ? 'bg-accent/10 border-accent/25' : 'border-transparent hover:bg-white/5'
              }`}
            >
              <Cover src={track.cover} className="w-9 h-9 rounded-lg shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                  <span className="truncate">{track.title}</span>
                  {isFav && <Heart size={11} className="fill-accent text-accent shrink-0" />}
                  {isInLib && !isFav && (
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9.5px] font-semibold text-zinc-300 shrink-0">
                      Медиатека
                    </span>
                  )}
                  <SourceBadge source={track.source} compact />
                </div>
                <div className="text-xs text-zinc-400 truncate">{track.artist}</div>
              </div>
              <button
                type="button"
                disabled={exists || isBusy}
                onClick={() => void handleAdd(track)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold active:scale-95 transition-all shrink-0 ${
                  exists
                    ? 'border-accent/40 bg-accent/15 text-accent cursor-default'
                    : 'border-white/20 text-zinc-200 hover:border-accent hover:text-white disabled:opacity-50'
                }`}
              >
                {exists ? (
                  <>
                    <Check size={13} strokeWidth={2.5} /> Добавлено
                  </>
                ) : isBusy ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Добавляю…
                  </>
                ) : (
                  <>
                    <Plus size={13} /> Добавить
                  </>
                )}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
