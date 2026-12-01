import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  Disc3,
  ExternalLink,
  Flame,
  KeyRound,
  ListPlus,
  Loader2,
  Moon,
  Play,
  Radio,
  Send,
  Settings,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type { DjPersona } from '../../shared/types'
import { fmt } from './audio'
import { ArtistNameLinks, Cover, PlayingBars } from './components'
import { DjAlbumCover } from './DjAlbumView'
import { useStore } from './store'

const PERSONAS: {
  id: DjPersona
  label: string
  short: string
  desc: string
  badge?: string
  tooltip?: string
  icon: typeof Moon
}[] = [
  {
    id: 'night_host',
    label: 'Ночной ведущий',
    short: 'Ночной',
    desc: 'Спокойный, тёплый и атмосферный',
    icon: Moon
  },
  {
    id: 'sassy_critic',
    label: 'Дерзкий критик',
    short: 'Критик',
    desc: 'Жёсткая прожарка и нецензурная лексика',
    badge: '18+',
    tooltip: 'Жёсткая прожарка и нецензурная лексика',
    icon: Flame
  },
  {
    id: 'music_geek',
    label: 'Меломан-гик',
    short: 'Гик',
    desc: 'Короткие факты о треках и артистах',
    icon: BookOpen
  }
]

const QUICK_CHIPS_WAVE = [
  'Сделай бодрее',
  'Ночной чилл',
  'Похожее на текущий трек',
  'Без вокала, для работы'
] as const

const QUICK_CHIPS_ALBUM = [
  'Ночной синтвейв для кодинга',
  'Летний инди-рок в дорогу',
  'Агрессивный фонк для зала',
  'Уютный R&B и соул на вечер'
] as const

const PROVIDER_LABELS: Record<string, string> = {
  wave_builtin: 'Wave AI',
  gemini: 'Gemini',
  openai: 'OpenAI',
  groq: 'Groq',
  openrouter: 'OpenRouter'
}

export function DjChatDrawer() {
  const {
    djChatOpen,
    djChatFocusSeq,
    setDjChatOpen,
    djChatMessages,
    djChatBusy,
    djSpeaking,
    djRemainingRequests,
    djDailyLimit,
    skipDjSpeech,
    sendDjChatMessage,
    sendDjChatQuickChip,
    openDjAlbum,
    playDjAlbum,
    saveDjAlbumToLibrary,
    clearDjChat,
    playDjTrackNow,
    settings,
    updateSettings,
    current,
    playing,
    setView
  } = useStore()

  const [input, setInput] = useState('')
  const [chatIntent, setChatIntent] = useState<'wave' | 'album'>('wave')
  const [savingAlbumId, setSavingAlbumId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastVoiceRef = useRef<'dmitry' | 'svetlana'>('dmitry')

  const isBuiltin = settings.aiDjProvider === 'wave_builtin'
  const isDjReady = isBuiltin || settings.aiDjHasKey
  const isVoiceOn = settings.aiDjVoiceEnabled && settings.aiDjVoice !== 'off'

  useEffect(() => {
    if (settings.aiDjVoice === 'dmitry' || settings.aiDjVoice === 'svetlana') {
      lastVoiceRef.current = settings.aiDjVoice
    }
  }, [settings.aiDjVoice])

  useEffect(() => {
    if (!djChatOpen || !isDjReady) return
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 45)
    return () => clearTimeout(timer)
  }, [djChatOpen, djChatFocusSeq, isDjReady])

  useEffect(() => {
    if (!djChatOpen) return
    const el = listRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [djChatOpen, djChatMessages.length, djChatBusy])

  useEffect(() => {
    if (!djChatOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setDjChatOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [djChatOpen, setDjChatOpen])

  if (!djChatOpen) return null

  const activePersona = PERSONAS.find((p) => p.id === settings.aiDjPersona) ?? PERSONAS[0]

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!input.trim() || djChatBusy) return
    const text = input
    setInput('')
    void sendDjChatMessage(text, chatIntent)
  }

  const handleToggleVoice = (): void => {
    if (isVoiceOn) {
      if (djSpeaking) skipDjSpeech()
      void updateSettings({ aiDjVoice: 'off', aiDjVoiceEnabled: false })
    } else {
      void updateSettings({ aiDjVoice: lastVoiceRef.current, aiDjVoiceEnabled: true })
    }
  }

  return (
    <aside className="wave-glass-modal fixed top-14 bottom-[96px] right-3 z-40 w-[410px] max-w-[94vw] rounded-2xl bg-zinc-950/92 backdrop-blur-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden">
      {/* Drawer Header */}
      <div className="px-4 pt-3.5 pb-3 border-b border-white/10 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-all ${
                djSpeaking
                  ? 'bg-[#00F5D4]/25 text-[#00F5D4] border-[#00F5D4]/60 shadow-[0_0_16px_rgba(0,245,212,0.45)]'
                  : 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/30'
              }`}
            >
              <Radio size={16} className={djSpeaking ? 'animate-pulse' : ''} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-sm text-white whitespace-nowrap leading-tight">AI Диджей</div>
              <div
                className="text-[11px] text-zinc-400 truncate min-w-0 leading-tight mt-0.5"
                title={
                  isBuiltin
                    ? djRemainingRequests != null
                      ? `Wave AI (Бесплатно) · осталось ${djRemainingRequests}/${djDailyLimit} сегодня`
                      : 'Wave AI (Бесплатно · до 20 запросов в день)'
                    : settings.aiDjHasKey
                      ? `${PROVIDER_LABELS[settings.aiDjProvider] || settings.aiDjProvider} · ${settings.aiDjModel}`
                      : 'BYOK — работает по вашему API-ключу'
                }
              >
                {isBuiltin
                  ? djRemainingRequests != null
                    ? `Wave AI · осталось ${djRemainingRequests}/${djDailyLimit}`
                    : 'Wave AI (Бесплатно)'
                  : settings.aiDjHasKey
                    ? `${PROVIDER_LABELS[settings.aiDjProvider] || settings.aiDjProvider} · ${settings.aiDjModel}`
                    : 'BYOK — работает по вашему API-ключу'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isDjReady && (
              <>
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all ${
                    isVoiceOn
                      ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35'
                      : 'bg-white/5 text-zinc-400 hover:text-white border-white/10'
                  }`}
                  title={
                    isVoiceOn
                      ? `Голос: ${settings.aiDjVoice === 'svetlana' ? 'Светлана (Мягкий женский)' : 'Дмитрий (Радио-диджей)'} · плавное приглушение музыки`
                      : 'Озвучка диджея выключена'
                  }
                >
                  {isVoiceOn ? <Volume2 size={13} className="shrink-0" /> : <VolumeX size={13} className="shrink-0" />}
                  <span>{isVoiceOn ? (settings.aiDjVoice === 'svetlana' ? 'Светлана' : 'Дмитрий') : 'Без звука'}</span>
                </button>
                <button
                  type="button"
                  disabled={djChatMessages.length === 0 || djChatBusy}
                  onClick={clearDjChat}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-rose-300 hover:bg-rose-500/15 disabled:opacity-35 shrink-0 active:scale-95 transition-all"
                  title="Очистить диалог (история прослушанных треков сохранится)"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDjChatOpen(false)}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 active:scale-95 transition-all"
              title="Закрыть панель AI DJ"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Dedicated live speech bar: smoothly appears below header & above personas only while DJ speaks */}
        <div
          className={`grid transition-all duration-200 ease-out ${
            djSpeaking ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none -mt-2.5'
          }`}
        >
          <div className="overflow-hidden">
            <div className="rounded-xl bg-[#00F5D4]/12 border border-[#00F5D4]/30 px-3 py-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PlayingBars playing={djSpeaking} />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F5D4] whitespace-nowrap">
                  В эфире
                </span>
              </div>
              <button
                type="button"
                onClick={skipDjSpeech}
                className="px-2.5 py-1 rounded-lg bg-[#00F5D4]/18 hover:bg-[#00F5D4] text-[#00F5D4] hover:text-black border border-[#00F5D4]/40 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-95 transition-all"
                title="Пропустить реплику диджея и плавно вернуть громкость музыки"
              >
                <SkipForward size={12} className="shrink-0" />
                <span>Пропустить</span>
              </button>
            </div>
          </div>
        </div>

        {/* Persona Switcher (shown whenever built-in Wave AI or BYOK key is ready) */}
        {isDjReady && (
          <div className="grid grid-cols-3 gap-1 bg-black/45 border border-white/10 rounded-xl p-1">
            {PERSONAS.map((p) => {
              const Icon = p.icon
              const active = settings.aiDjPersona === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void updateSettings({ aiDjPersona: p.id })}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95 transition-all ${
                    active
                      ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                  title={p.tooltip ?? `${p.label} — ${p.desc}`}
                >
                  <Icon size={11} className="shrink-0" />
                  <span className="truncate">{p.short}</span>
                  {p.badge && (
                    <span
                      className={`px-1 py-[1px] rounded text-[8.5px] font-black leading-none shrink-0 ${
                        active
                          ? 'bg-black/25 text-black border border-black/20'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {p.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Body: BYOK Stub if external provider has no API Key, else Interactive Chat */}
      {!isDjReady ? (
        <div className="flex-1 overflow-y-auto p-5 flex flex-col justify-center gap-4">
          <div className="flex flex-col items-center text-center gap-2.5">
            <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#1DB954]/20 to-[#00F5D4]/20 border border-[#00F5D4]/35 flex items-center justify-center text-[#00F5D4] shadow-[0_0_28px_rgba(0,245,212,0.18)]">
              <KeyRound size={26} />
            </span>
            <h3 className="text-base font-extrabold text-white">Подключите свой API-ключ</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              AI Диджей работает по принципу <strong className="text-zinc-200">BYOK</strong> — напрямую с вашим ключом
              Google Gemini, OpenAI, Groq или OpenRouter. Он управляет «Моей волной», помнит прослушанные треки без
              повторов и озвучивает подводки.
            </p>
          </div>

          <div className="rounded-2xl bg-black/40 border border-white/10 p-3.5 flex flex-col gap-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Где взять бесплатный ключ за 1 минуту
            </div>
            <button
              type="button"
              onClick={() => void window.api.openExternal('https://aistudio.google.com/apikey')}
              className="w-full text-left rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 active:scale-[0.99] transition-all"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Google AI Studio (Gemini)</div>
                <div className="text-[11px] text-zinc-400 truncate">Бесплатный лимит для Gemini 3.8 Flash</div>
              </div>
              <ExternalLink size={14} className="text-[#00F5D4] shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => void window.api.openExternal('https://console.groq.com/keys')}
              className="w-full text-left rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 active:scale-[0.99] transition-all"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Groq Cloud (Llama 3.3 70B)</div>
                <div className="text-[11px] text-zinc-400 truncate">Бесплатный и мгновенный OpenAI-совместимый API</div>
              </div>
              <ExternalLink size={14} className="text-[#00F5D4] shrink-0" />
            </button>
          </div>

          <div className="rounded-xl bg-[#1DB954]/10 border border-[#1DB954]/25 px-3 py-2 flex items-center gap-2 text-[11px] text-zinc-300">
            <ShieldCheck size={15} className="text-accent shrink-0" />
            <span>Ключ шифруется локально через safeStorage и никогда не передаётся в Supabase.</span>
          </div>

          <button
            type="button"
            onClick={() => void updateSettings({ aiDjProvider: 'wave_builtin', aiDjModel: 'wave-ai' })}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg"
          >
            <Sparkles size={14} /> Включить бесплатный Wave AI (без ключа)
          </button>

          <button
            type="button"
            onClick={() => {
              setDjChatOpen(false)
              setView('settings')
            }}
            className="w-full py-2 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs active:scale-95 transition-all flex items-center justify-center gap-2"
          >
            <Settings size={14} /> Перейти в Настройки → AI Диджей
          </button>
        </div>
      ) : (
        <>
          {/* Chat Messages */}
          <div ref={listRef} className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
            {djChatMessages.length === 0 ? (
              <div className="my-auto py-8 px-3 flex flex-col items-center text-center gap-3">
                <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1DB954]/20 to-[#00F5D4]/20 border border-[#00F5D4]/30 flex items-center justify-center text-[#00F5D4]">
                  <Sparkles size={22} />
                </span>
                <div>
                  <div className="text-sm font-bold text-white">{activePersona.label} в студии</div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    {activePersona.desc}. Напиши, какой вайб нужен — я сразу соберу свежие треки в «Мою волну» без
                    повторов из твоей истории.
                  </p>
                </div>
              </div>
            ) : (
              djChatMessages.map((msg) => {
                const isUser = msg.role === 'user'
                const msgPersona = PERSONAS.find((p) => p.id === msg.persona) ?? activePersona
                return (
                  <div key={msg.id} className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                        isUser
                          ? 'bg-gradient-to-br from-[#1DB954]/25 to-[#00F5D4]/20 border-[#00F5D4]/35 text-white rounded-br-sm'
                          : msg.error
                            ? 'bg-rose-500/15 border-rose-500/35 text-rose-200 rounded-bl-sm'
                            : 'bg-white/[0.06] border-white/10 text-zinc-100 rounded-bl-sm'
                      }`}
                    >
                      {!isUser && !msg.error && (
                        <div className="text-[10px] font-bold text-[#00F5D4] mb-1 flex items-center gap-1">
                          <Radio size={10} /> {msgPersona.label}
                        </div>
                      )}
                      <div>{msg.text}</div>

                      {msg.error && msg.openSettingsCta && (
                        <button
                          type="button"
                          onClick={() => {
                            setDjChatOpen(false)
                            setView('settings')
                          }}
                          className="mt-2.5 w-full py-1.5 px-3 rounded-xl bg-white/12 hover:bg-[#00F5D4] text-white hover:text-black border border-white/20 hover:border-transparent text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                        >
                          <Settings size={12} /> Открыть настройки
                        </button>
                      )}

                      {/* Generated DJ Album Card (opens full album view instead of starting Wave radio) */}
                      {!isUser && msg.album && (
                        <div className="mt-2.5 pt-2.5 border-t border-white/10 flex flex-col gap-2.5">
                          <div
                            onClick={() => openDjAlbum(msg.album!)}
                            className="cursor-pointer rounded-xl bg-black/45 hover:bg-black/60 border border-[#00F5D4]/30 p-2.5 flex items-center gap-2.5 transition-all"
                          >
                            <DjAlbumCover
                              covers={msg.album.sideCovers.length ? msg.album.sideCovers : [msg.album.cover]}
                              title={msg.album.title}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#00F5D4] flex items-center gap-1">
                                <Disc3 size={10} /> DJ-альбом · {msg.album.tracks.length} тр.
                              </div>
                              <div className="text-xs font-bold text-white truncate mt-0.5">{msg.album.title}</div>
                              {msg.album.description && (
                                <div className="text-[10.5px] text-zinc-400 line-clamp-2 mt-0.5 leading-snug">
                                  {msg.album.description}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => openDjAlbum(msg.album!)}
                              className="flex-1 py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/18 text-white text-[11px] font-bold active:scale-95 transition-all whitespace-nowrap"
                            >
                              Открыть
                            </button>
                            <button
                              type="button"
                              onClick={() => playDjAlbum(msg.album!, 0, false)}
                              className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#1DB954] hover:bg-[#1ed760] text-black text-[11px] font-extrabold flex items-center justify-center gap-1 active:scale-95 transition-all whitespace-nowrap"
                            >
                              <Play size={11} className="fill-black" /> Слушать
                            </button>
                            <button
                              type="button"
                              disabled={savingAlbumId === msg.album.id || msg.album.savedPlaylistId != null}
                              onClick={async () => {
                                if (!msg.album) return
                                setSavingAlbumId(msg.album.id)
                                try {
                                  await saveDjAlbumToLibrary(msg.album)
                                } finally {
                                  setSavingAlbumId(null)
                                }
                              }}
                              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95 transition-all whitespace-nowrap ${
                                msg.album.savedPlaylistId != null
                                  ? 'bg-[#1DB954]/20 text-[#1ED760] border border-[#1DB954]/40'
                                  : 'bg-white/10 hover:bg-white/18 text-white'
                              }`}
                              title="Сохранить альбом в «Мою медиатеку»"
                            >
                              {savingAlbumId === msg.album.id ? (
                                <Loader2 size={11} className="animate-spin" />
                              ) : msg.album.savedPlaylistId != null ? (
                                <Check size={11} />
                              ) : (
                                <ListPlus size={11} />
                              )}
                              <span>{msg.album.savedPlaylistId != null ? 'Сохранено' : 'В медиатеку'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Compact Track Cards inserted into My Wave */}
                      {!isUser && !msg.album && msg.tracks && msg.tracks.length > 0 && (
                        <div className="mt-2.5 pt-2.5 border-t border-white/10 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                            <span className="font-semibold text-[#00F5D4]">
                              {msg.mode === 'append' ? 'Добавлено в волну' : 'Поставлено следующими в волну'}
                            </span>
                            <span className="tabular-nums">{msg.tracks.length} тр.</span>
                          </div>
                          {msg.tracks.map((tr) => {
                            const isNow = current?.id === tr.id
                            return (
                              <div
                                key={tr.id}
                                className={`rounded-xl px-2 py-1.5 border flex items-center justify-between gap-2 transition-colors ${
                                  isNow
                                    ? 'bg-accent/15 border-accent/40'
                                    : 'bg-black/40 border-white/10 hover:bg-black/55'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Cover src={tr.cover} className="w-8 h-8 rounded-lg shrink-0" />
                                  <div className="min-w-0">
                                    <div
                                      className={`text-[11.5px] font-semibold truncate leading-tight ${
                                        isNow ? 'text-accent' : 'text-white'
                                      }`}
                                      title={tr.title}
                                    >
                                      {tr.title}
                                    </div>
                                    <div className="text-[10.5px] text-zinc-400 truncate leading-tight mt-0.5 flex items-center gap-1.5">
                                      <span className="truncate">
                                        <ArtistNameLinks
                                          artist={tr.artist}
                                          artistId={tr.source === 'deezer' ? tr.artistId : undefined}
                                        />
                                      </span>
                                      {tr.duration > 0 && (
                                        <span className="text-[9.5px] text-zinc-500 tabular-nums shrink-0">
                                          · {fmt(tr.duration)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {isNow ? (
                                    <span className="px-1.5 py-0.5 rounded-full bg-accent/20 text-accent text-[9.5px] font-bold flex items-center gap-1">
                                      <PlayingBars playing={playing} /> Играет
                                    </span>
                                  ) : (
                                    <>
                                      <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-full bg-[#00F5D4]/12 text-[#00F5D4] border border-[#00F5D4]/25 text-[9px] font-bold whitespace-nowrap">
                                        В очереди волны
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => playDjTrackNow(tr)}
                                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-accent hover:text-black text-white text-[10px] font-bold flex items-center gap-1 active:scale-95 transition-all"
                                        title="Включить сейчас"
                                      >
                                        <Play size={10} className="fill-current" /> Включить
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            )}

            {djChatBusy && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-sm bg-white/[0.06] border border-[#00F5D4]/25 px-3.5 py-2.5 text-xs text-zinc-300 flex items-center gap-2">
                  <Loader2 size={13} className="animate-spin text-[#00F5D4] shrink-0" />
                  <span>
                    {chatIntent === 'album'
                      ? 'Диджей собирает DJ-альбом (12–20 реальных треков)…'
                      : 'Диджей подбирает свежие треки без повторов…'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Mode Toggle + Quick Suggestion Chips + Input Bar */}
          <div className="p-3 border-t border-white/10 bg-black/30 flex flex-col gap-2.5 shrink-0">
            <div className="grid grid-cols-2 gap-1 bg-black/45 border border-white/10 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setChatIntent('wave')}
                className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                  chatIntent === 'wave'
                    ? 'bg-white/15 text-white border border-white/15 shadow'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                <Radio size={12} className={chatIntent === 'wave' ? 'text-[#00F5D4]' : ''} />
                <span>Эфир / Волна</span>
              </button>
              <button
                type="button"
                onClick={() => setChatIntent('album')}
                className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                  chatIntent === 'album'
                    ? 'bg-gradient-to-r from-[#1DB954]/25 to-[#00F5D4]/25 text-[#00F5D4] border border-[#00F5D4]/40 shadow'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                <Disc3 size={12} />
                <span>Создать DJ-альбом</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(chatIntent === 'album' ? QUICK_CHIPS_ALBUM : QUICK_CHIPS_WAVE).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={djChatBusy}
                  onClick={() => void sendDjChatQuickChip(chip, chatIntent)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-[#00F5D4]/15 hover:text-[#00F5D4] border border-white/10 hover:border-[#00F5D4]/35 text-[11px] font-medium text-zinc-300 disabled:opacity-40 active:scale-95 transition-all"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  disabled={djChatBusy}
                  onChange={(e) => setInput(e.target.value.slice(0, 400))}
                  placeholder={
                    chatIntent === 'album'
                      ? 'Опишите тему для DJ-альбома из 12–20 треков…'
                      : 'Напиши диджею: что поставить в волну? (Enter)'
                  }
                  maxLength={400}
                  className="w-full bg-black/50 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none disabled:opacity-50 pr-12"
                />
                {input.length >= 300 && (
                  <span
                    className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] tabular-nums font-semibold ${
                      input.length >= 390 ? 'text-rose-400' : 'text-zinc-400'
                    }`}
                  >
                    {input.length}/400
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={djChatBusy || !input.trim()}
                className="p-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black hover:brightness-110 disabled:opacity-40 active:scale-95 transition-all shrink-0 shadow"
                title="Отправить (Enter)"
              >
                {djChatBusy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              </button>
            </form>
          </div>
        </>
      )}
    </aside>
  )
}
