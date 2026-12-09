import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { Image as ImageIcon, Loader2, Music2, Pencil, Play, RotateCcw, Trash2, X } from 'lucide-react'
import type { LocalPlaylist } from '../../shared/types'
import { useStore } from './store'

export function PlaylistContextMenu({
  playlist,
  anchor,
  onClose
}: {
  playlist: LocalPlaylist
  anchor: { x: number; y: number }
  onClose: () => void
}) {
  const { openLocalPlaylist, playList, openEditPlaylistModal, openDeletePlaylistModal, notify } = useStore(
    useShallow((s) => ({
      openLocalPlaylist: s.openLocalPlaylist,
      playList: s.playList,
      openEditPlaylistModal: s.openEditPlaylistModal,
      openDeletePlaylistModal: s.openDeletePlaylistModal,
      notify: s.notify
    }))
  )
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchor.x,
    top: anchor.y,
    ready: false
  })

  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    const w = rect?.width || 228
    const h = rect?.height || 160
    const left = Math.max(12, Math.min(anchor.x, window.innerWidth - w - 12))
    const top = Math.max(44, Math.min(anchor.y, window.innerHeight - h - 96))
    setPos({ left, top, ready: true })
  }, [anchor])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('contextmenu', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('contextmenu', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden', zIndex: 9999 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className="wave-glass-modal fixed w-56 rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.78)] flex flex-col gap-0.5"
    >
      <button
        type="button"
        onClick={() => {
          onClose()
          void openLocalPlaylist(playlist)
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Music2 size={14} className="text-[#00F5D4] shrink-0" />
        <span>Открыть плейлист</span>
      </button>
      <button
        type="button"
        onClick={async () => {
          onClose()
          const tracks = await window.api.localPlaylistTracks(playlist.id)
          if (tracks.length) playList(tracks, 0)
          else notify('В этом плейлисте пока нет треков')
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Play size={14} className="text-accent fill-accent shrink-0" />
        <span>Воспроизвести</span>
      </button>
      <div className="my-1 border-t border-white/10" />
      <button
        type="button"
        onClick={() => {
          onClose()
          openEditPlaylistModal(playlist)
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs font-semibold text-zinc-100 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Pencil size={14} className="text-zinc-300 shrink-0" />
        <span>Редактировать</span>
      </button>
      {!playlist.isDaylist && (
      <button
        type="button"
        onClick={() => {
          onClose()
          openDeletePlaylistModal(playlist)
        }}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/15 text-xs font-semibold text-rose-300 hover:text-rose-200 flex items-center gap-2.5 active:scale-95 transition-all"
      >
        <Trash2 size={14} className="text-rose-400 shrink-0" />
        <span>Удалить</span>
      </button>
      )}
    </div>,
    document.body
  )
}

export function EditPlaylistModal() {
  const playlist = useStore((s) => s.editingPlaylist)
  const closeEditPlaylistModal = useStore((s) => s.closeEditPlaylistModal)
  const updateLocalPlaylist = useStore((s) => s.updateLocalPlaylist)
  const notify = useStore((s) => s.notify)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [coverPreview, setCoverPreview] = useState('')
  const [coverFilePath, setCoverFilePath] = useState<string | undefined>(undefined)
  const [resetCover, setResetCover] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!playlist) return
    setName(playlist.title || '')
    setDescription(playlist.description || '')
    setCoverPreview(playlist.cover || '')
    setCoverFilePath(undefined)
    setResetCover(false)
    setSaving(false)
    setErr('')
  }, [playlist])

  useEffect(() => {
    if (!playlist) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !saving) closeEditPlaylistModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playlist, saving, closeEditPlaylistModal])

  if (!playlist) return null

  const handlePickCover = async (): Promise<void> => {
    setErr('')
    try {
      const picked = await window.api.pickPlaylistCover()
      if (!picked) return
      setCoverFilePath(picked.filePath)
      setCoverPreview(picked.previewDataUrl)
      setResetCover(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Не удалось выбрать обложку'
      setErr(msg)
      notify(msg)
    }
  }

  const handleResetCover = (): void => {
    setCoverFilePath(undefined)
    setCoverPreview('')
    setResetCover(true)
    setErr('')
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setErr('Введите название плейлиста')
      return
    }
    if (saving) return
    setSaving(true)
    setErr('')
    try {
      const updated = await updateLocalPlaylist(playlist.id, {
        name: cleanName.slice(0, 80),
        description: description.trim().slice(0, 250),
        ...(resetCover ? { resetCover: true, coverPath: null } : coverFilePath ? { coverPath: coverFilePath } : {})
      })
      if (!updated) {
        setSaving(false)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Не удалось сохранить изменения')
      setSaving(false)
    }
  }

  return createPortal(
    <div
      onClick={() => {
        if (!saving) closeEditPlaylistModal()
      }}
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-lg bg-zinc-900/92 backdrop-blur-2xl border border-white/15 rounded-2xl p-6 shadow-[0_24px_64px_rgba(0,0,0,0.82)] flex flex-col gap-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-white/10 border border-white/10 text-[#00F5D4] flex items-center justify-center shrink-0">
              <Pencil size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white leading-tight truncate">Редактировать плейлист</h2>
              <div className="text-[11px] text-zinc-400 truncate">Измените название, описание и обложку</div>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={closeEditPlaylistModal}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white active:scale-95 transition-all disabled:opacity-40"
            title="Закрыть (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
          {/* Cover picker */}
          <div className="flex flex-col items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handlePickCover()}
              className="group relative w-36 h-36 rounded-2xl overflow-hidden bg-zinc-800/80 border border-white/15 shadow-xl flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-[#00F5D4]/60"
              title="Выбрать новую обложку (PNG, JPG, WebP до 10 МБ)"
            >
              {coverPreview ? (
                <img src={coverPreview} alt={name || 'Обложка'} className="w-full h-full object-cover" loading="lazy" decoding="async" />
              ) : (
                <Music2 size={36} className="text-zinc-500" />
              )}
              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5 text-white text-xs font-semibold">
                <ImageIcon size={20} className="text-[#00F5D4]" />
                <span>Выбрать фото</span>
              </div>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handlePickCover()}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-semibold text-zinc-200 hover:text-white active:scale-95 transition-all"
              >
                Выбрать файл
              </button>
              {(coverPreview || playlist.cover) && !resetCover && (
                <button
                  type="button"
                  onClick={handleResetCover}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/30 text-[11px] font-semibold text-zinc-400 hover:text-rose-200 flex items-center gap-1 active:scale-95 transition-all"
                  title="Сбросить обложку к стандартной"
                >
                  <RotateCcw size={11} /> Сбросить
                </button>
              )}
            </div>
            <div className="text-[10px] text-zinc-500 text-center">PNG, JPG, WebP · до 10 МБ</div>
          </div>

          {/* Fields */}
          <div className="flex-1 w-full flex flex-col gap-3.5 min-w-0">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-semibold text-zinc-300">
                  Название <span className="text-rose-400">*</span>
                </label>
                <span className={`text-[10.5px] tabular-nums ${name.length >= 80 ? 'text-amber-300' : 'text-zinc-500'}`}>
                  {name.length}/80
                </span>
              </div>
              <input
                autoFocus
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value.slice(0, 80))
                  if (err) setErr('')
                }}
                placeholder="Название плейлиста"
                maxLength={80}
                className="w-full bg-black/45 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-semibold text-zinc-300">Описание</label>
                <span
                  className={`text-[10.5px] tabular-nums ${description.length >= 250 ? 'text-amber-300' : 'text-zinc-500'}`}
                >
                  {description.length}/250
                </span>
              </div>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value.slice(0, 250))}
                placeholder="Добавьте короткое описание настроения или подборки…"
                maxLength={250}
                className="w-full resize-none bg-black/45 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors leading-relaxed"
              />
            </div>
          </div>
        </div>

        {err && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3.5 py-2 text-xs text-rose-200">
            {err}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={saving}
            onClick={closeEditPlaylistModal}
            className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 active:scale-95 transition-all disabled:opacity-40"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!name.trim() || saving}
            className="px-5 py-2 rounded-full bg-accent hover:bg-[#1ed760] disabled:opacity-45 text-black text-xs font-extrabold active:scale-95 transition-all shadow-[0_6px_20px_rgba(30,215,96,0.35)] flex items-center gap-1.5"
          >
            {saving && <Loader2 size={13} className="animate-spin" />}
            Сохранить
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}

export function DeletePlaylistModal() {
  const playlist = useStore((s) => s.deletingPlaylist)
  const closeDeletePlaylistModal = useStore((s) => s.closeDeletePlaylistModal)
  const deletePlaylist = useStore((s) => s.deletePlaylist)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setBusy(false)
  }, [playlist])

  useEffect(() => {
    if (!playlist) return
    // Auto-close if someone tries to delete Daylist (should never happen, but safety measure)
    if (playlist.isDaylist) {
      closeDeletePlaylistModal()
      return
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) closeDeletePlaylistModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playlist, busy, closeDeletePlaylistModal])

  if (!playlist || playlist.isDaylist) return null

  const confirmDelete = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await deletePlaylist(playlist.id)
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      onClick={() => {
        if (!busy) closeDeletePlaylistModal()
      }}
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-md bg-zinc-900/94 backdrop-blur-2xl border border-rose-500/25 rounded-2xl p-6 shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
              <Trash2 size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white leading-snug break-words">
                Удалить плейлист «{playlist.title}»?
              </h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Это действие нельзя отменить. Плейлист и его список треков будут удалены из вашей медиатеки.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={closeDeletePlaylistModal}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white active:scale-95 transition-all shrink-0"
            title="Закрыть"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={busy}
            onClick={closeDeletePlaylistModal}
            className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 active:scale-95 transition-all disabled:opacity-40"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirmDelete()}
            className="px-5 py-2 rounded-full bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-extrabold active:scale-95 transition-all shadow-[0_6px_22px_rgba(244,63,94,0.42)] flex items-center gap-1.5"
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            Удалить
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
