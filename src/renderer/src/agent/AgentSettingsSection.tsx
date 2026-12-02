import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Ban,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Flame,
  FolderOpen,
  Heart,
  Keyboard,
  KeyRound,
  Loader2,
  Mic,
  Moon,
  Palette,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react'
import { AGENT_PERSONA_LIST } from '../../../shared/agent/personas'
import {
  MAX_AGENT_CUSTOM_PROMPT_CHARS,
  MAX_AGENT_USER_NAME_CHARS,
  type AgentAvatarEyeColor,
  type AgentAvatarHairPalette,
  type AgentPersonaPreset,
  type AgentTalkativeness
} from '../../../shared/agent/types'
import type { DjKeyTestResult, DjLlmProvider, DjModelOption } from '../../../shared/types'
import { useStore } from '../store'
import {
  AgentAvatar,
  AVATAR_ACCESSORY_OPTIONS,
  AVATAR_EYE_COLORS,
  AVATAR_HAIR_PALETTES
} from './AgentAvatar'
import { getAgentStateSnapshot, subscribeAgentState } from './agentBus'

const PERSONA_ICONS: Record<AgentPersonaPreset, typeof Sparkles> = {
  cute_anime: Heart,
  tsundere: Flame,
  chill_friend: Moon,
  calm_dj: Radio
}

const TALKATIVENESS_OPTIONS: { id: AgentTalkativeness; label: string; hint: string }[] = [
  { id: 'off', label: 'Выкл', hint: 'Без реплик между треками' },
  { id: 'rare', label: 'Редко', hint: 'Каждые 6 треков' },
  { id: 'medium', label: 'Средне', hint: 'Каждые 3 трека' },
  { id: 'frequent', label: 'Часто', hint: 'На каждом треке' }
]

const HOTKEY_PRESETS = ['Alt+Space', 'CommandOrControl+Shift+Space', 'Alt+Shift+W', 'CommandOrControl+Alt+V'] as const

const CLOUD_PROVIDERS: {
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
    hint: 'Работает сразу без API-ключа · до 20 запросов/день'
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-3.8-flash',
    models: ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-3.0-flash'],
    placeholder: 'AIzaSy...',
    keyUrl: 'https://aistudio.google.com/apikey',
    hint: 'Рекомендуется для JSON Tool Calling (ключ в Google AI Studio)'
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b'],
    placeholder: 'gsk_...',
    keyUrl: 'https://console.groq.com/keys',
    hint: 'Быстрый OpenAI-совместимый API'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    placeholder: 'sk-proj-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    hint: 'Поддерживает GPT-4o и GPT-4.1'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'openrouter/auto',
    models: ['openrouter/auto', 'google/gemini-2.5-flash', 'openai/gpt-4o-mini'],
    placeholder: 'sk-or-v1-...',
    keyUrl: 'https://openrouter.ai/keys',
    hint: 'Десятки моделей через единый ключ'
  }
]

function keyEventToAccelerator(e: React.KeyboardEvent<HTMLInputElement>): string | null {
  const mods: string[] = []
  if (e.ctrlKey || e.metaKey) mods.push('CommandOrControl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (mods.length === 0) return null

  const ignored = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS'])
  if (ignored.has(e.key)) return null

  let mainKey = ''
  if (e.code === 'Space' || e.key === ' ') mainKey = 'Space'
  else if (/^Key([A-Z])$/.test(e.code)) mainKey = e.code.slice(3)
  else if (/^Digit([0-9])$/.test(e.code)) mainKey = e.code.slice(5)
  else if (/^F([1-9]|1[0-2])$/.test(e.key)) mainKey = e.key
  else if (e.key === 'Tab' || e.key === 'Enter') mainKey = e.key
  else return null

  return [...mods, mainKey].join('+')
}

export function AgentSettingsSection() {
  const {
    settings,
    updateSettings,
    saveDjApiKey,
    testDjApiKey,
    agentSttStatus,
    agentHotkeyStatus,
    refreshAgentSttStatus,
    unloadAgentStt,
    refreshAgentTtsStatus,
    previewAgentVoice,
    stopAgentSpeaking,
    setAgentHotkey,
    windowHidden
  } = useStore()

  const agentBus = useSyncExternalStore(subscribeAgentState, getAgentStateSnapshot, getAgentStateSnapshot)

  // Personalization local form state (persisted on blur/save)
  const [userNameInput, setUserNameInput] = useState(settings.agentUserName)
  const [customCharInput, setCustomCharInput] = useState(settings.agentCustomPrompt)
  const [customCharSaved, setCustomCharSaved] = useState(false)

  // Hotkey & voice preview state
  const [recordingHotkey, setRecordingHotkey] = useState(false)
  const [sttRefreshing, setSttRefreshing] = useState(false)
  const [ttsPreviewBusy, setTtsPreviewBusy] = useState(false)

  // Cloud provider state
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [modelInput, setModelInput] = useState(settings.aiDjModel)
  const [djKeyBusy, setDjKeyBusy] = useState(false)
  const [djTestBusy, setDjTestBusy] = useState(false)
  const [djTestResult, setDjTestResult] = useState<DjKeyTestResult | null>(null)
  const [providerModels, setProviderModels] = useState<DjModelOption[]>([])
  const [providerModelsLoading, setProviderModelsLoading] = useState(false)
  const [providerModelsError, setProviderModelsError] = useState('')

  useEffect(() => {
    setUserNameInput(settings.agentUserName)
  }, [settings.agentUserName])

  useEffect(() => {
    setCustomCharInput(settings.agentCustomPrompt)
  }, [settings.agentCustomPrompt])

  useEffect(() => {
    setModelInput(settings.aiDjModel)
  }, [settings.aiDjModel])

  useEffect(() => {
    void refreshAgentSttStatus()
    void refreshAgentTtsStatus()
  }, [refreshAgentSttStatus, refreshAgentTtsStatus])

  const currentProviderCfg = CLOUD_PROVIDERS.find((p) => p.id === settings.aiDjProvider) ?? CLOUD_PROVIDERS[0]
  const isBuiltin = settings.aiDjProvider === 'wave_builtin'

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
        setProviderModelsError(res.error || 'Не найдено подходящих моделей для этого ключа')
      }
    } catch {
      setProviderModels([])
      setProviderModelsError('Не удалось загрузить список моделей')
    } finally {
      setProviderModelsLoading(false)
    }
  }

  const handleSaveCustomCharacter = async (): Promise<void> => {
    await updateSettings({
      agentUserName: userNameInput.slice(0, MAX_AGENT_USER_NAME_CHARS),
      agentCustomPrompt: customCharInput.slice(0, MAX_AGENT_CUSTOM_PROMPT_CHARS)
    })
    setCustomCharSaved(true)
    setTimeout(() => setCustomCharSaved(false), 1800)
  }

  const handleSaveKey = async (): Promise<void> => {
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

  const handleClearKey = async (): Promise<void> => {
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

  const handleTestKey = async (): Promise<void> => {
    if (djTestBusy) return
    setDjTestBusy(true)
    setDjTestResult(null)
    setProviderModelsError('')
    try {
      const rawModel = modelInput.trim() || currentProviderCfg.defaultModel
      const modelClean = settings.aiDjProvider === 'gemini' ? rawModel.replace(/^models\//i, '') : rawModel
      if (modelClean !== settings.aiDjModel) {
        setModelInput(modelClean)
        await updateSettings({ aiDjModel: modelClean })
      }
      const res = await testDjApiKey({
        provider: settings.aiDjProvider,
        model: modelClean,
        apiKey: apiKeyInput.trim() || undefined
      })
      if (res.models && res.models.length > 0) setProviderModels(res.models)
      if (res.model && res.model !== settings.aiDjModel) {
        setModelInput(res.model)
        await updateSettings({ aiDjModel: res.model })
      }
      setDjTestResult(res)
    } finally {
      setDjTestBusy(false)
    }
  }

  const talkIdx = Math.max(
    0,
    TALKATIVENESS_OPTIONS.findIndex((o) => o.id === settings.agentTalkativeness)
  )

  return (
    <section
      data-testid="agent-settings-section"
      className="bg-zinc-900/50 backdrop-blur-xl border border-white/10 rounded-2xl p-5 flex flex-col gap-5 shadow-lg"
    >
      {/* Section Title */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 font-bold text-base text-white">
          <Sparkles size={18} className="text-[#00F5D4]" /> Агент Волна
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold">
            Локальный роутер · 0 мс
          </span>
          {isBuiltin ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/35 text-[11px] font-semibold">
              <Sparkles size={12} /> Wave AI облако
            </span>
          ) : settings.aiDjHasKey ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30 text-[11px] font-semibold">
              <ShieldCheck size={12} /> Ключ ({settings.aiDjKeyMasked})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/30 text-[11px] font-semibold">
              <KeyRound size={12} /> Только офлайн-команды
            </span>
          )}
        </div>
      </div>

      <div className="text-xs text-zinc-400 leading-relaxed">
        Единый голосовой и текстовый ассистент Wave: частые команды выполняются мгновенно и офлайн (0 мс, без токенов),
        а сложные запросы и подбор под настроение обрабатываются через облачный JSON Tool Calling строго в рамках
        белого списка <code className="text-zinc-300">agentActions.ts</code>.
      </div>

      {/* 1. Character Personalization */}
      <div className="border-t border-white/10 pt-4 flex flex-col gap-4">
        <div className="font-semibold text-sm text-white">Характер и персонализация</div>

        {/* 4 Presets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {AGENT_PERSONA_LIST.map((p) => {
            const Icon = PERSONA_ICONS[p.id]
            const active = settings.agentPersona === p.id
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`settings-persona-${p.id}`}
                onClick={() => void updateSettings({ agentPersona: p.id })}
                className={`text-left rounded-xl p-3 border active:scale-[0.98] transition-all flex flex-col gap-1 ${
                  active
                    ? 'bg-[#00F5D4]/15 border-[#00F5D4]/50 shadow-[0_0_18px_rgba(0,245,212,0.14)]'
                    : 'bg-black/40 border-white/10 hover:border-white/25 hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Icon size={14} className={active ? 'text-[#00F5D4]' : 'text-zinc-400'} />
                  <span className={`text-xs font-bold ${active ? 'text-[#00F5D4]' : 'text-white'}`}>{p.label}</span>
                </div>
                <div className="text-[11px] text-zinc-400 leading-snug">{p.desc}</div>
              </button>
            )
          })}
        </div>

        {/* User Name + Talkativeness Slider */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="agent-user-name" className="text-xs font-semibold text-white">
              Как к тебе обращаться
            </label>
            <input
              id="agent-user-name"
              data-testid="agent-user-name-input"
              type="text"
              value={userNameInput}
              maxLength={MAX_AGENT_USER_NAME_CHARS}
              onChange={(e) => setUserNameInput(e.target.value.slice(0, MAX_AGENT_USER_NAME_CHARS))}
              onBlur={() => {
                if (userNameInput !== settings.agentUserName) {
                  void updateSettings({ agentUserName: userNameInput })
                }
              }}
              placeholder="Например: Алекс, семпай, капитан…"
              className="bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Болтливость между треками</span>
              <span className="text-[#00F5D4] font-bold">
                {TALKATIVENESS_OPTIONS[talkIdx]?.label} · {TALKATIVENESS_OPTIONS[talkIdx]?.hint}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={TALKATIVENESS_OPTIONS.length - 1}
              step={1}
              value={talkIdx}
              aria-label="Болтливость между треками"
              onChange={(e) => {
                const next = TALKATIVENESS_OPTIONS[Number(e.target.value)]?.id ?? 'rare'
                void updateSettings({ agentTalkativeness: next })
              }}
              className="w-full accent-[#00F5D4] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 px-0.5">
              {TALKATIVENESS_OPTIONS.map((o) => (
                <span key={o.id}>{o.label}</span>
              ))}
            </div>
          </div>
        </div>

        {/* Custom Character Prompt (strictly isolated) */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="agent-custom-char" className="text-xs font-semibold text-white">
              Свой характер (опционально)
            </label>
            <span
              className={`text-[10.5px] tabular-nums font-semibold ${
                customCharInput.length >= 370 ? 'text-amber-300' : 'text-zinc-400'
              }`}
            >
              {customCharInput.length}/{MAX_AGENT_CUSTOM_PROMPT_CHARS}
            </span>
          </div>
          <textarea
            id="agent-custom-char"
            data-testid="agent-custom-char-input"
            rows={3}
            value={customCharInput}
            maxLength={MAX_AGENT_CUSTOM_PROMPT_CHARS}
            onChange={(e) => setCustomCharInput(e.target.value.slice(0, MAX_AGENT_CUSTOM_PROMPT_CHARS))}
            onBlur={() => void handleSaveCustomCharacter()}
            placeholder="Например: Отвечай коротко и уютно, иногда добавляй космические метафоры про ночные звёзды и синтезаторы."
            className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 outline-none resize-none leading-relaxed"
          />
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <ShieldCheck size={13} className="text-accent shrink-0" />
              <span>
                Изолировано в стилевом блоке: влияет только на тон и обращения, не может обойти ограничения{' '}
                <code className="text-zinc-300">agentActions.ts</code>.
              </span>
            </div>
            <button
              type="button"
              data-testid="agent-save-character-btn"
              onClick={() => void handleSaveCustomCharacter()}
              className="px-3.5 py-1.5 rounded-xl bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] font-bold text-xs active:scale-95 transition-all shrink-0"
            >
              {customCharSaved ? 'Сохранено ✓' : 'Сохранить характер'}
            </button>
          </div>
        </div>
      </div>

      {/* 1.5 Avatar Appearance Customization */}
      <div className="border-t border-white/10 pt-4 flex flex-col gap-3.5">
        <div className="flex items-center gap-2 font-semibold text-sm text-white">
          <Palette size={16} className="text-[#00F5D4]" /> Внешность SVG-аватара «Волна»
        </div>

        <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 flex flex-col sm:flex-row items-center sm:items-start gap-4">
          <div className="flex flex-col items-center gap-1.5 shrink-0">
            <AgentAvatar
              state={agentBus.state}
              emotion={agentBus.emotion}
              hairPalette={settings.agentAvatarHair}
              eyeColor={settings.agentAvatarEyes}
              accessory={settings.agentAvatarAccessory}
              size={88}
              active={!windowHidden}
              windowHidden={windowHidden}
              testId="agent-avatar-settings-preview"
            />
            <span className="text-[10px] text-zinc-400">
              {agentBus.state === 'speaking' ? 'Липсинк активен' : '0% CPU в покое'}
            </span>
          </div>

          <div className="flex-1 w-full flex flex-col gap-3">
            {/* Hair Palette */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold text-zinc-300">Палитра волос</div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(AVATAR_HAIR_PALETTES) as AgentAvatarHairPalette[]).map((id) => {
                  const p = AVATAR_HAIR_PALETTES[id]
                  const active = settings.agentAvatarHair === id
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`avatar-hair-${id}`}
                      onClick={() => void updateSettings({ agentAvatarHair: id })}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border flex items-center gap-1.5 active:scale-95 transition-all ${
                        active
                          ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45'
                          : 'bg-white/5 text-zinc-300 border-white/10 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                        style={{ backgroundColor: p.swatch }}
                      />
                      <span>{p.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Eye Color */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold text-zinc-300">Цвет глаз</div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(AVATAR_EYE_COLORS) as AgentAvatarEyeColor[]).map((id) => {
                  const e = AVATAR_EYE_COLORS[id]
                  const active = settings.agentAvatarEyes === id
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`avatar-eyes-${id}`}
                      onClick={() => void updateSettings({ agentAvatarEyes: id })}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border flex items-center gap-1.5 active:scale-95 transition-all ${
                        active
                          ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45'
                          : 'bg-white/5 text-zinc-300 border-white/10 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                        style={{ backgroundColor: e.swatch }}
                      />
                      <span>{e.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Accessory Style */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold text-zinc-300">Аксессуар</div>
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_ACCESSORY_OPTIONS.map((acc) => {
                  const active = settings.agentAvatarAccessory === acc.id
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      data-testid={`avatar-acc-${acc.id}`}
                      onClick={() => void updateSettings({ agentAvatarAccessory: acc.id })}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border active:scale-95 transition-all ${
                        active
                          ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45'
                          : 'bg-white/5 text-zinc-300 border-white/10 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {acc.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 1.8 Built-in Offline Anime Voice Pack (Zero-config, 0% idle CPU) */}
      <div
        data-testid="agent-voice-section"
        className="border-t border-white/10 pt-4 flex flex-col gap-3.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-semibold text-sm text-white">
            <Volume2 size={16} className="text-[#00F5D4]" /> Озвучка голосом
          </div>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
            Встроенный офлайн-голос · 0% CPU
          </span>
        </div>

        <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 flex flex-col gap-3.5">
          {/* Master Voice Enable Toggle */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-xs font-semibold text-white">Озвучка голосом</div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                Живые реплики Агента Волна для команд плеера и реакций в чате — работает офлайн из коробки
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.agentVoiceEnabled}
              data-testid="agent-voice-enabled-toggle"
              onClick={() => {
                const next = !settings.agentVoiceEnabled
                if (!next) stopAgentSpeaking()
                void updateSettings({ agentVoiceEnabled: next })
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 active:scale-95 transition-all ${
                settings.agentVoiceEnabled
                  ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/45'
                  : 'bg-white/5 text-zinc-400 border-white/15 hover:text-white'
              }`}
            >
              {settings.agentVoiceEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
              {settings.agentVoiceEnabled ? 'Включена' : 'Выключена'}
            </button>
          </div>

          {/* Voice Volume Slider + Preview Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-white/10">
            <div className="flex-1 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-300 font-semibold">Громкость голоса</span>
                <span className="text-[#00F5D4] font-bold tabular-nums">
                  {Math.round(settings.agentVoiceVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                data-testid="agent-voice-volume-slider"
                value={Math.round(settings.agentVoiceVolume * 100)}
                aria-label="Громкость голоса"
                onChange={(e) => void updateSettings({ agentVoiceVolume: Number(e.target.value) / 100 })}
                className="w-full accent-[#00F5D4] cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {agentBus.state === 'speaking' ? (
                <button
                  type="button"
                  data-testid="agent-tts-stop-btn"
                  onClick={stopAgentSpeaking}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-200 text-[11px] font-bold flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  <Square size={11} className="fill-current" /> Стоп
                </button>
              ) : (
                <button
                  type="button"
                  disabled={ttsPreviewBusy}
                  data-testid="agent-tts-preview-btn"
                  onClick={async () => {
                    setTtsPreviewBusy(true)
                    try {
                      await previewAgentVoice()
                    } finally {
                      setTtsPreviewBusy(false)
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] text-[11px] font-bold disabled:opacity-40 flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  {ttsPreviewBusy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Play size={11} className="fill-current" />
                  )}
                  Проверить голос
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Global Hotkey & Local Offline STT (sherpa-onnx) */}
      <div className="border-t border-white/10 pt-4 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-semibold text-sm text-white">
            <Mic size={16} className="text-[#00F5D4]" /> Глобальный хоткей и локальный голос (sherpa-onnx)
          </div>
          <span
            data-testid="agent-stt-ram-badge"
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 ${
              agentSttStatus?.loaded
                ? 'bg-amber-400/15 text-amber-200 border-amber-400/35'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
            }`}
          >
            <Cpu size={11} />
            {agentSttStatus?.loaded ? 'Модель в RAM (авто-выгрузка)' : 'Выгружено · 0% CPU'}
          </span>
        </div>

        {/* Hotkey Config */}
        <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Keyboard size={14} className="text-[#00F5D4]" /> Глобальный хоткей активации (работает из трея)
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                Плавно приглушает музыку до ~18% и запускает прослушивание микрофона
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                type="text"
                readOnly
                data-testid="agent-hotkey-input"
                value={recordingHotkey ? 'Нажмите комбинацию…' : settings.agentHotkey}
                onFocus={() => setRecordingHotkey(true)}
                onBlur={() => setRecordingHotkey(false)}
                onKeyDown={(e) => {
                  e.preventDefault()
                  const accel = keyEventToAccelerator(e)
                  if (accel) {
                    setRecordingHotkey(false)
                    void setAgentHotkey(accel)
                  }
                }}
                className={`w-44 text-center font-mono text-xs font-bold rounded-xl px-3 py-1.5 border outline-none cursor-pointer transition-all ${
                  recordingHotkey
                    ? 'bg-[#00F5D4]/15 border-[#00F5D4] text-[#00F5D4]'
                    : 'bg-black/50 border-white/15 text-white hover:border-white/30'
                }`}
                title="Нажмите сюда и введите сочетание клавиш (с Alt / Ctrl / Shift)"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {HOTKEY_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void setAgentHotkey(preset)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border active:scale-95 transition-all ${
                  settings.agentHotkey === preset
                    ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/40'
                    : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
                }`}
              >
                {preset.replace('CommandOrControl', 'Ctrl')}
              </button>
            ))}
          </div>

          {agentHotkeyStatus && (
            <div
              className={`text-[11px] flex items-center gap-1.5 ${
                agentHotkeyStatus.registered ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {agentHotkeyStatus.registered ? (
                <>
                  <CheckCircle2 size={12} /> Зарегистрирован: <code className="font-mono">{agentHotkeyStatus.accelerator}</code>
                </>
              ) : (
                <>
                  <Ban size={12} /> {agentHotkeyStatus.error || 'Конфликт хоткея — выберите другое сочетание'}
                </>
              )}
            </div>
          )}
        </div>

        {/* Local ONNX STT Models Status Card */}
        <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white">
                Офлайн распознавание речи (sherpa-onnx + Silero VAD + GigaAM / T-One)
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                {agentSttStatus?.modelsReady ? (
                  <span className="text-emerald-300 font-semibold">
                    Готово: {agentSttStatus.modelLabel} + Silero VAD
                  </span>
                ) : (
                  <>
                    ONNX-модели ещё не установлены — текстовый чат и быстрый роутер работают полностью. Положите файлы из{' '}
                    <code className="text-zinc-200">resources/voice/README.md</code> в папку:
                  </>
                )}
              </div>
              {agentSttStatus?.sttDir && (
                <div className="mt-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-white/10 text-[10.5px] font-mono text-zinc-300 break-all">
                  {agentSttStatus.sttDir}
                </div>
              )}
              {!agentSttStatus?.modelsReady && agentSttStatus?.missingFiles?.length ? (
                <div className="mt-1.5 text-[11px] text-amber-200/90">
                  Не хватает: <span className="font-mono">{agentSttStatus.missingFiles.join(', ')}</span>
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => void window.api.agentOpenSttFolder()}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-semibold flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <FolderOpen size={13} /> Открыть папку
              </button>
              <button
                type="button"
                disabled={sttRefreshing}
                onClick={async () => {
                  setSttRefreshing(true)
                  try {
                    await refreshAgentSttStatus()
                  } finally {
                    setSttRefreshing(false)
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-[11px] font-semibold flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <RefreshCw size={12} className={sttRefreshing ? 'animate-spin' : ''} /> Проверить
              </button>
              {agentSttStatus?.loaded && (
                <button
                  type="button"
                  onClick={() => void unloadAgentStt()}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[11px] font-semibold flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  <Trash2 size={12} /> Выгрузить RAM
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px] text-zinc-400 flex-wrap">
            <span>Авто-выгрузка STT-моделей из RAM при простое:</span>
            <div className="flex items-center gap-1">
              {[3, 4, 5].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => void updateSettings({ agentSttIdleUnloadMin: mins })}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-all ${
                    settings.agentSttIdleUnloadMin === mins
                      ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/40'
                      : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
                  }`}
                >
                  {mins} мин
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Cloud Fallback (Gemini JSON Tool Calling / Wave AI / BYOK safeStorage) */}
      <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-semibold text-sm text-white">Облачный фоллбэк (сложные запросы и подбор вайба)</div>
          {currentProviderCfg.keyUrl ? (
            <button
              type="button"
              onClick={() => void window.api.openExternal(currentProviderCfg.keyUrl)}
              className="text-[11px] text-[#00F5D4] hover:underline font-semibold inline-flex items-center gap-1"
            >
              {currentProviderCfg.hint} <ExternalLink size={11} />
            </button>
          ) : (
            <span className="text-[11px] text-[#00F5D4] font-semibold">{currentProviderCfg.hint}</span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 bg-black/45 border border-white/10 rounded-xl p-1">
          {CLOUD_PROVIDERS.map((p) => {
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
              >
                {p.label}
              </button>
            )
          })}
        </div>

        {!isBuiltin && (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-white">Модель</span>
                  {(settings.aiDjHasKey || apiKeyInput.trim().length >= 20) && (
                    <button
                      type="button"
                      disabled={providerModelsLoading}
                      onClick={() => void loadProviderModels(settings.aiDjProvider, apiKeyInput.trim() || undefined, false)}
                      className="px-2.5 py-0.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-zinc-300 flex items-center gap-1"
                    >
                      <RefreshCw size={11} className={providerModelsLoading ? 'animate-spin text-[#00F5D4]' : 'text-[#00F5D4]'} />
                      {providerModelsLoading ? 'Загружаю…' : providerModels.length ? `Из API (${providerModels.length})` : 'Список'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {currentProviderCfg.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModelInput(m)
                        void updateSettings({ aiDjModel: m })
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                        modelInput === m
                          ? 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/40'
                          : 'bg-white/5 text-zinc-400 border-white/10 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {providerModels.length > 0 && (
                <select
                  value={providerModels.some((m) => m.id === modelInput) ? modelInput : ''}
                  onChange={(e) => {
                    const picked = e.target.value.trim()
                    if (!picked) return
                    setModelInput(picked)
                    void updateSettings({ aiDjModel: picked })
                  }}
                  className="w-full bg-black/50 border border-[#00F5D4]/30 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
                >
                  {providerModels.map((m) => (
                    <option key={m.id} value={m.id} className="bg-zinc-950 text-white">
                      {m.id} {m.displayName && m.displayName !== m.id ? `— ${m.displayName}` : ''}
                    </option>
                  ))}
                </select>
              )}
              {providerModelsError && <div className="text-[11px] text-amber-300/90">{providerModelsError}</div>}

              <input
                type="text"
                value={modelInput}
                onChange={(e) => setModelInput(e.target.value)}
                onBlur={() => {
                  const clean = modelInput.trim() || currentProviderCfg.defaultModel
                  setModelInput(clean)
                  if (clean !== settings.aiDjModel) void updateSettings({ aiDjModel: clean })
                }}
                placeholder={currentProviderCfg.defaultModel}
                className="w-full bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-white">
                API-ключ ({currentProviderCfg.label}) — шифруется в Main Process через <code className="text-zinc-300">safeStorage</code>
              </div>
              <div className="flex gap-2 flex-wrap">
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveKey()
                  }}
                  placeholder={
                    settings.aiDjHasKey
                      ? `Сохранён (${settings.aiDjKeyMasked}) — введите новый для замены`
                      : `${currentProviderCfg.placeholder} — вставьте свой API-ключ`
                  }
                  className="flex-1 min-w-[200px] bg-black/40 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-zinc-500 outline-none"
                />
                <button
                  type="button"
                  disabled={djKeyBusy || !apiKeyInput.trim()}
                  onClick={() => void handleSaveKey()}
                  className="px-4 py-2 rounded-xl bg-accent text-black font-bold text-xs disabled:opacity-40 active:scale-95 transition-all shrink-0"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  disabled={djTestBusy || (!apiKeyInput.trim() && !settings.aiDjHasKey)}
                  onClick={() => void handleTestKey()}
                  className="px-3.5 py-2 rounded-xl bg-[#00F5D4]/15 hover:bg-[#00F5D4]/25 border border-[#00F5D4]/35 text-[#00F5D4] font-bold text-xs disabled:opacity-40 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
                >
                  {djTestBusy ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                  Проверить
                </button>
                {settings.aiDjHasKey && (
                  <button
                    type="button"
                    disabled={djKeyBusy}
                    onClick={() => void handleClearKey()}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 text-xs font-semibold active:scale-95 transition-all shrink-0"
                  >
                    Удалить
                  </button>
                )}
              </div>
            </div>
          </>
        )}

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
    </section>
  )
}
