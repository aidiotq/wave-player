import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Check,
  Disc3,
  Flame,
  Heart,
  ListPlus,
  Loader2,
  Mic,
  MicOff,
  Moon,
  Play,
  Radio,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { formatAgentActionBadge } from '../../../shared/agent/agentActions'
import { AGENT_PERSONA_LIST } from '../../../shared/agent/personas'
import type { AgentEmotion, AgentPersonaPreset } from '../../../shared/agent/types'
import { fmt } from '../audio'
import { ArtistNameLinks, Cover, PlayingBars } from '../components'
import { DjAlbumCover } from '../DjAlbumView'
import { useStore } from '../store'
import { AgentAvatar } from './AgentAvatar'
import { getAgentStateSnapshot, subscribeAgentState } from './agentBus'

const PERSONA_ICONS: Record<AgentPersonaPreset, typeof Sparkles> = {
  cute_anime: Heart,
  tsundere: Flame,
  chill_friend: Moon,
  calm_dj: Radio
}

const EMOTION_LABELS: Record<AgentEmotion, { label: string; tone: string }> = {
  happy: { label: 'happy', tone: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
  wink: { label: 'wink', tone: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30' },
  tsundere: { label: 'tsundere', tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30' },
  chill: { label: 'chill', tone: 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30' },
  thinking: { label: 'thinking', tone: 'text-amber-300 bg-amber-500/15 border-amber-500/30' },
  neutral: { label: 'neutral', tone: 'text-zinc-300 bg-white/10 border-white/15' }
}

const STATE_LABELS = {
  idle: { text: 'Готова', cls: 'text-zinc-400' },
  listening: { text: 'Слушаю…', cls: 'text-rose-300 font-bold' },
  thinking: { text: 'Думаю…', cls: 'text-[#00F5D4] font-bold' },
  speaking: { text: 'Говорит…', cls: 'text-emerald-300 font-bold' }
} as const

const QUICK_CHIPS_AGENT = [
  'Пауза',
  'Следующий трек',
  'Громкость 40%',
  'Включи 8D',
  'Играй только моменты',
  'Таймер на 20 минут'
] as const

const QUICK_CHIPS_ALBUM = [
  'Ночной синтвейв для кодинга',
  'Летний инди-рок в дорогу',
  'Агрессивный фонк для зала',
  'Уютный R&B и соул на вечер'
] as const

export function AgentWaveDrawer() {
  const {
    djChatOpen,
    djChatFocusSeq,
    setDjChatOpen,
    agentMessages,
    agentBusy,
    agentSttStatus,
    sendAgentMessage,
    clearAgentChat,
    toggleAgentVoice,
    stopAgentSpeaking,
    openDjAlbum,
    playDjAlbum,
    saveDjAlbumToLibrary,
    playDjTrackNow,
    settings,
    updateSettings,
    current,
    playing,
    windowHidden,
    setView
  } = useStore()

  const busState = useSyncExternalStore(subscribeAgentState, getAgentStateSnapshot, getAgentStateSnapshot)

  const [input, setInput] = useState('')
  const [chatIntent, setChatIntent] = useState<'auto' | 'album'>('auto')
  const [savingAlbumId, setSavingAlbumId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!djChatOpen) return
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 45)
    return () => clearTimeout(timer)
  }, [djChatOpen, djChatFocusSeq])

  useEffect(() => {
    if (!djChatOpen) return
    const el = listRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [djChatOpen, agentMessages.length, agentBusy])

  useEffect(() => {
    if (!djChatOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setDjChatOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [djChatOpen, setDjChatOpen])

  if (!djChatOpen) return null

  const activePersona =
    AGENT_PERSONA_LIST.find((p) => p.id === settings.agentPersona) ?? AGENT_PERSONA_LIST[0]
  const isListening = busState.state === 'listening'
  const isSpeaking = busState.state === 'speaking'
  const stateBadge = STATE_LABELS[busState.state]
  const emotionBadge = EMOTION_LABELS[busState.emotion] ?? EMOTION_LABELS.happy

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!input.trim() || agentBusy) return
    const text = input
    setInput('')
    void sendAgentMessage(text, chatIntent)
  }

  return (
    <aside
      data-testid="agent-wave-drawer"
      className="wave-glass-modal fixed top-14 bottom-[96px] right-3 z-40 w-[420px] max-w-[94vw] rounded-2xl bg-zinc-950/94 backdrop-blur-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 pt-3.5 pb-3 border-b border-white/10 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <AgentAvatar
              state={busState.state}
              emotion={busState.emotion}
              hairPalette={settings.agentAvatarHair}
              eyeColor={settings.agentAvatarEyes}
              accessory={settings.agentAvatarAccessory}
              size={48}
              active={djChatOpen}
              windowHidden={windowHidden}
              testId="agent-avatar-header"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-white whitespace-nowrap leading-tight">Агент Волна</span>
                <span
                  data-testid="agent-emotion-badge"
                  className={`px-1.5 py-[1px] rounded-full border text-[9.5px] font-bold ${emotionBadge.tone}`}
                >
                  {emotionBadge.label}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 truncate leading-tight mt-0.5 flex items-center gap-1.5">
                <span data-testid="agent-state-label" className={stateBadge.cls}>
                  {stateBadge.text}
                </span>
                <span>·</span>
                <span className="truncate">{activePersona.label}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="agent-voice-toggle"
              onClick={() => {
                const next = !settings.agentVoiceEnabled
                if (!next) stopAgentSpeaking()
                void updateSettings({ agentVoiceEnabled: next })
              }}
              className={`p-1.5 rounded-xl border shrink-0 active:scale-95 transition-all ${
                settings.agentVoiceEnabled
                  ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35 hover:bg-[#00F5D4]/25'
                  : 'text-zinc-400 border-transparent hover:text-white hover:bg-white/10'
              }`}
              title={settings.agentVoiceEnabled ? 'Озвучка голосом включена (нажмите, чтобы выключить)' : 'Озвучка голосом выключена (нажмите, чтобы включить)'}
            >
              {settings.agentVoiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button
              type="button"
              onClick={() => {
                setDjChatOpen(false)
                setView('settings')
              }}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 active:scale-95 transition-all"
              title="Настройки Агента Волна (характер, аватар, хоткей, голос)"
            >
              <Settings size={14} />
            </button>
            <button
              type="button"
              disabled={agentMessages.length === 0 || agentBusy}
              onClick={clearAgentChat}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-rose-300 hover:bg-rose-500/15 disabled:opacity-35 shrink-0 active:scale-95 transition-all"
              title="Очистить историю чата"
            >
              <Trash2 size={14} />
            </button>
            <button
              type="button"
              onClick={() => setDjChatOpen(false)}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 active:scale-95 transition-all"
              title="Закрыть панель Агента Волна"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 4 Character Presets Switcher */}
        <div className="grid grid-cols-4 gap-1 bg-black/45 border border-white/10 rounded-xl p-1">
          {AGENT_PERSONA_LIST.map((p) => {
            const Icon = PERSONA_ICONS[p.id]
            const active = settings.agentPersona === p.id
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`agent-preset-${p.id}`}
                onClick={() => void updateSettings({ agentPersona: p.id })}
                className={`py-1.5 px-1.5 rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1 active:scale-95 transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
                title={`${p.label} — ${p.desc}`}
              >
                <Icon size={11} className="shrink-0" />
                <span className="truncate">{p.short}</span>
              </button>
            )
          })}
        </div>

        {/* Active Listening Indicator */}
        {isListening && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-3 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <PlayingBars playing />
              <span className="text-[11px] font-bold text-rose-200 truncate">
                Слушаю микрофон (музыка приглушена)…
              </span>
            </div>
            <button
              type="button"
              onClick={() => void toggleAgentVoice()}
              className="px-2 py-0.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 text-[10.5px] font-bold shrink-0"
            >
              Стоп
            </button>
          </div>
        )}
        {/* Active Speaking Indicator */}
        {isSpeaking && !isListening && (
          <div className="rounded-xl bg-[#00F5D4]/12 border border-[#00F5D4]/35 px-3 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <PlayingBars playing />
              <span className="text-[11px] font-bold text-[#00F5D4] truncate">
                Говорит Агент Волна (музыка приглушена)…
              </span>
            </div>
            <button
              type="button"
              data-testid="agent-stop-speaking-btn"
              onClick={stopAgentSpeaking}
              className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-rose-500/35 text-zinc-100 text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-all"
            >
              <Square size={9} className="fill-current" /> Стоп
            </button>
          </div>
        )}
      </div>

      {/* Chat Messages */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
        {agentMessages.length === 0 ? (
          <div className="my-auto py-6 px-3 flex flex-col items-center text-center gap-3">
            <AgentAvatar
              state={busState.state}
              emotion={busState.emotion}
              hairPalette={settings.agentAvatarHair}
              eyeColor={settings.agentAvatarEyes}
              accessory={settings.agentAvatarAccessory}
              size={92}
              active={djChatOpen}
              windowHidden={windowHidden}
              testId="agent-avatar-welcome"
            />
            <div>
              <div className="text-sm font-bold text-white">
                Агент Волна · {activePersona.label}
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                {activePersona.greeting(settings.agentUserName)}
              </p>
              <p className="text-[11px] text-zinc-500 mt-2">
                Локальные команды работают мгновенно и офлайн (0 мс). Хоткей микрофона:{' '}
                <span className="text-zinc-300 font-mono">{settings.agentHotkey}</span>
              </p>
            </div>
          </div>
        ) : (
          agentMessages.map((msg) => {
            const isUser = msg.role === 'user'
            const msgPersona =
              AGENT_PERSONA_LIST.find((p) => p.id === msg.persona) ?? activePersona
            const msgEmo = msg.emotion ? EMOTION_LABELS[msg.emotion] : null
            return (
              <div key={msg.id} className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                    isUser
                      ? 'bg-gradient-to-br from-[#1DB954]/25 to-[#00F5D4]/20 border-[#00F5D4]/35 text-white rounded-br-sm'
                      : msg.error
                        ? 'bg-rose-500/15 border-rose-500/35 text-rose-200 rounded-bl-sm'
                        : 'bg-white/[0.06] border-white/10 text-zinc-100 rounded-bl-sm'
                  }`}
                >
                  {!isUser && !msg.error && (
                    <div className="text-[10px] font-bold text-[#00F5D4] mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1">
                        <Sparkles size={10} /> {msgPersona.label}
                        {msg.source === 'local' && (
                          <span className="text-[9px] font-semibold px-1.5 py-[1px] rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            офлайн · 0 мс
                          </span>
                        )}
                      </span>
                      {msgEmo && (
                        <span className={`text-[9px] px-1.5 py-[1px] rounded-full border ${msgEmo.tone}`}>
                          {msgEmo.label}
                        </span>
                      )}
                    </div>
                  )}

                  <div>{msg.text}</div>

                  {/* Executed Whitelist Action Chips */}
                  {!isUser && msg.actions && msg.actions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {msg.actions.map((act, idx) => (
                        <span
                          key={`${msg.id}-act-${idx}`}
                          className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#00F5D4]/12 border border-[#00F5D4]/30 text-[#00F5D4] text-[10px] font-semibold"
                        >
                          {formatAgentActionBadge(act)}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.openSettingsCta && (
                    <button
                      type="button"
                      onClick={() => {
                        setDjChatOpen(false)
                        setView('settings')
                      }}
                      className="mt-2.5 w-full py-1.5 px-3 rounded-xl bg-white/12 hover:bg-[#00F5D4] text-white hover:text-black border border-white/20 hover:border-transparent text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                    >
                      <Settings size={12} /> Настройки Агента Волна
                    </button>
                  )}

                  {/* Generated Album Card */}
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
                            <Disc3 size={10} /> AI-альбом · {msg.album.tracks.length} тр.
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

                  {/* Curated Track Cards */}
                  {!isUser && !msg.album && msg.tracks && msg.tracks.length > 0 && (
                    <div className="mt-2.5 pt-2.5 border-t border-white/10 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                        <span className="font-semibold text-[#00F5D4]">Поставлено в волну</span>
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
                                <button
                                  type="button"
                                  onClick={() => playDjTrackNow(tr)}
                                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-accent hover:text-black text-white text-[10px] font-bold flex items-center gap-1 active:scale-95 transition-all"
                                >
                                  <Play size={10} className="fill-current" /> Включить
                                </button>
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

        {agentBusy && (
          <div className="flex items-start">
            <div className="rounded-2xl rounded-bl-sm bg-white/[0.06] border border-[#00F5D4]/25 px-3.5 py-2.5 text-xs text-zinc-300 flex items-center gap-2">
              <Loader2 size={13} className="animate-spin text-[#00F5D4] shrink-0" />
              <span>
                {chatIntent === 'album'
                  ? 'Агент Волна собирает AI-альбом…'
                  : 'Агент Волна обрабатывает запрос…'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Mode Toggle + Quick Chips + Mic & Text Input */}
      <div className="p-3 border-t border-white/10 bg-black/30 flex flex-col gap-2.5 shrink-0">
        <div className="grid grid-cols-2 gap-1 bg-black/45 border border-white/10 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setChatIntent('auto')}
            className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
              chatIntent === 'auto'
                ? 'bg-white/15 text-white border border-white/15 shadow'
                : 'text-zinc-400 hover:text-white border border-transparent'
            }`}
          >
            <Sparkles size={12} className={chatIntent === 'auto' ? 'text-[#00F5D4]' : ''} />
            <span>Команды и чат</span>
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
            <span>Создать AI-альбом</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(chatIntent === 'album' ? QUICK_CHIPS_ALBUM : QUICK_CHIPS_AGENT).map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={agentBusy}
              onClick={() => void sendAgentMessage(chip, chatIntent)}
              className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-[#00F5D4]/15 hover:text-[#00F5D4] border border-white/10 hover:border-[#00F5D4]/35 text-[11px] font-medium text-zinc-300 disabled:opacity-40 active:scale-95 transition-all"
            >
              {chip}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <button
            type="button"
            data-testid="agent-mic-btn"
            onClick={() => void toggleAgentVoice()}
            className={`p-2.5 rounded-xl border active:scale-95 transition-all shrink-0 ${
              isListening
                ? 'bg-rose-500 text-white border-rose-400 shadow-[0_0_16px_rgba(244,63,94,0.45)]'
                : agentSttStatus?.modelsReady
                  ? 'bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 text-[#00F5D4] border-[#00F5D4]/35'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white border-white/10'
            }`}
            title={
              isListening
                ? 'Остановить запись микрофона'
                : agentSttStatus?.modelsReady
                  ? `Голосовая команда (${settings.agentHotkey})`
                  : `Голосовой ввод (${settings.agentHotkey}) — модели STT не установлены`
            }
          >
            {isListening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>

          <div className="relative flex-1">
            <input
              ref={inputRef}
              data-testid="agent-chat-input"
              type="text"
              value={input}
              disabled={agentBusy}
              onChange={(e) => setInput(e.target.value.slice(0, 400))}
              placeholder={
                chatIntent === 'album'
                  ? 'Опишите тему для AI-альбома из 12–20 треков…'
                  : 'Команда или вайб: «тише», «включи 8D», «таймер 20 мин»…'
              }
              maxLength={400}
              className="w-full bg-black/50 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none disabled:opacity-50 pr-10"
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
            data-testid="agent-chat-send"
            disabled={agentBusy || !input.trim()}
            className="p-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black hover:brightness-110 disabled:opacity-40 active:scale-95 transition-all shrink-0 shadow"
            title="Отправить (Enter)"
          >
            {agentBusy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </form>
      </div>
    </aside>
  )
}
