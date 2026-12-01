import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from '../../config/supabase'
import type { DjLlmProvider, DjPersona, Track } from '../../shared/types'
import {
  AGENT_GEMINI_RESPONSE_SCHEMA,
  AGENT_GEMINI_TOOL_DECLARATIONS,
  convertToolCallToAgentAction,
  validateAgentActions,
  type AgentAction
} from '../../shared/agent/agentActions'
import { routeLocalCommand } from '../../shared/agent/localRouter'
import {
  AGENT_PERSONAS,
  buildAgentSystemPrompt,
  pickLocalReaction
} from '../../shared/agent/personas'
import {
  normalizeAgentEmotion,
  normalizeAgentPersona,
  type AgentEmotion,
  type AgentPersonaPreset,
  type AgentTurnIpcResult,
  type AgentTurnRequest
} from '../../shared/agent/types'
import { generateDjAlbum, listDjModels, resolveVerifiedAgentTracks, WaveBuiltinLimitError } from '../aiDj'
import {
  getDefaultDjModel,
  getDjApiKey,
  getLocalTasteSummary,
  getOrCreateDeviceId,
  getSettings,
  listDjPlayedHistory,
  listWaveBlacklist,
  sanitizeDjModelName,
  updateSettings
} from '../db'

const MAX_USER_INPUT_CHARS = 400
const MAX_REPLY_CHARS = 360
const GEMINI_FALLBACK_MODEL = 'gemini-3.8-flash'

function cleanGeminiModel(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/^(?:models\/)+/i, '')
    .replace(/\s+/g, '')
    .trim()
  return cleaned || getDefaultDjModel('gemini')
}

function wrapUntrustedUserInput(raw: string): string {
  const trimmed = String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\/?\s*user_request\s*>/gi, ' ')
    .trim()
    .slice(0, MAX_USER_INPUT_CHARS)
  return `<user_request>\n${trimmed}\n</user_request>`
}

function cleanReplyText(raw: string): string {
  return String(raw || '')
    .replace(/[*_`~#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_REPLY_CHARS)
}

function mapPersonaToLegacyProxy(persona: AgentPersonaPreset): DjPersona {
  if (persona === 'tsundere') return 'sassy_critic'
  if (persona === 'chill_friend') return 'music_geek'
  return 'night_host'
}

interface ParsedCloudPayload {
  replyText: string
  emotion: AgentEmotion
  actions: AgentAction[]
  moodMode: 'none' | 'replace_next' | 'append'
  moodTracks: { artist: string; title: string }[]
}

function parseCloudJsonResponse(
  rawText: string,
  extraToolActions: AgentAction[],
  fallbackEmotion: AgentEmotion
): ParsedCloudPayload {
  let stripped = String(rawText || '')
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim()
  stripped = stripped
    .replace(/(?<=:\s*"[^"]*)\n/g, '\\n')
    .replace(/(?<=:\s*"[^"]*)\t/g, '\\t')
    .replace(/,\s*([}\]])/g, '$1')

  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start !== -1 && end > start) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const obj = JSON.parse(stripped.slice(start, end + 1)) as any
      const replyText = cleanReplyText(
        typeof obj?.replyText === 'string'
          ? obj.replyText
          : typeof obj?.reply === 'string'
            ? obj.reply
            : ''
      )
      const emotion = normalizeAgentEmotion(obj?.emotion, fallbackEmotion)
      const actions = validateAgentActions([...extraToolActions, ...(Array.isArray(obj?.actions) ? obj.actions : [])])
      const rawMoodMode = typeof obj?.moodMode === 'string' ? obj.moodMode.trim() : ''
      const moodMode: 'none' | 'replace_next' | 'append' =
        rawMoodMode === 'replace_next' || rawMoodMode === 'append'
          ? rawMoodMode
          : obj?.mode === 'replace_next' || obj?.mode === 'append'
            ? obj.mode
            : 'none'
      const rawTracks = Array.isArray(obj?.moodTracks)
        ? obj.moodTracks
        : Array.isArray(obj?.tracks)
          ? obj.tracks
          : []
      const moodTracks: { artist: string; title: string }[] = []
      for (const item of rawTracks.slice(0, 14)) {
        if (!item || typeof item !== 'object') continue
        const artist = typeof item.artist === 'string' ? item.artist.trim().slice(0, 120) : ''
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : ''
        if (artist && title) moodTracks.push({ artist, title })
      }
      return {
        replyText: replyText || (actions.length ? 'Готово!' : 'Я на связи — скажи, какую музыку поставить.'),
        emotion,
        actions,
        moodMode: moodTracks.length ? (moodMode === 'none' ? 'replace_next' : moodMode) : 'none',
        moodTracks
      }
    } catch {
      /* fall through */
    }
  }

  return {
    replyText: cleanReplyText(stripped) || (extraToolActions.length ? 'Готово!' : 'Я на связи!'),
    emotion: fallbackEmotion,
    actions: validateAgentActions(extraToolActions),
    moodMode: 'none',
    moodTracks: []
  }
}

async function callGeminiAgentOnce(opts: {
  model: string
  apiKey: string
  systemMsg: string
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[]
  withSchema: boolean
  withTools: boolean
  timeoutMs: number
}): Promise<{
  ok: boolean
  status: number
  text: string
  toolActions: AgentAction[]
  rawError: string
}> {
  const cleanModel = cleanGeminiModel(opts.model)
  const cleanKey = (opts.apiKey || '').trim()
  const baseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`
  const url = `${baseUrl}?key=${encodeURIComponent(cleanKey)}`

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.systemMsg }] },
    contents: opts.contents,
    generationConfig: {
      maxOutputTokens: 650,
      temperature: 0.75,
      ...(opts.withSchema
        ? {
            responseMimeType: 'application/json',
            responseSchema: AGENT_GEMINI_RESPONSE_SCHEMA
          }
        : {
            responseMimeType: 'application/json'
          })
    }
  }

  if (opts.withTools) {
    body.tools = [{ functionDeclarations: AGENT_GEMINI_TOOL_DECLARATIONS }]
    body.toolConfig = { functionCallingConfig: { mode: 'AUTO' } }
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs)
    })
  } catch (e) {
    return {
      ok: false,
      status: 0,
      text: '',
      toolActions: [],
      rawError: e instanceof Error ? e.message : 'Network error'
    }
  }

  if (!res.ok) {
    const rawError = await res.text().catch(() => '')
    return { ok: false, status: res.status, text: '', toolActions: [], rawError }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await res.json()) as any
  const parts = Array.isArray(json?.candidates?.[0]?.content?.parts) ? json.candidates[0].content.parts : []
  const textParts: string[] = []
  const toolActions: AgentAction[] = []

  for (const part of parts) {
    if (typeof part?.text === 'string' && part.text.trim()) {
      textParts.push(part.text)
    }
    if (part?.functionCall && typeof part.functionCall.name === 'string') {
      const converted = convertToolCallToAgentAction(
        part.functionCall.name,
        part.functionCall.args as Record<string, unknown> | undefined
      )
      if (converted) toolActions.push(converted)
    }
  }

  return {
    ok: true,
    status: res.status,
    text: textParts.join('\n').trim(),
    toolActions,
    rawError: ''
  }
}

async function callGeminiAgentWithFallback(opts: {
  model: string
  apiKey: string
  systemMsg: string
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[]
}): Promise<{ text: string; toolActions: AgentAction[]; usedModel: string }> {
  let usedModel = cleanGeminiModel(opts.model)

  // First try structured JSON responseSchema (guaranteed { replyText, emotion, actions[] } in 1 RTT)
  let attempt = await callGeminiAgentOnce({
    ...opts,
    model: usedModel,
    withSchema: true,
    withTools: false,
    timeoutMs: 22_000
  })

  // If HTTP 400 on strict responseSchema, retry with plain JSON mode
  if (!attempt.ok && attempt.status === 400) {
    attempt = await callGeminiAgentOnce({
      ...opts,
      model: usedModel,
      withSchema: false,
      withTools: false,
      timeoutMs: 22_000
    })
  }

  // If HTTP 404, auto-discover fresh flash model
  if (!attempt.ok && attempt.status === 404) {
    const live = await listDjModels({ provider: 'gemini', apiKey: opts.apiKey }).catch(() => ({ ok: false, models: [] }))
    const alt = live.ok && live.models.length ? live.models[0].id : GEMINI_FALLBACK_MODEL
    if (alt && alt !== usedModel) {
      const retry = await callGeminiAgentOnce({
        ...opts,
        model: alt,
        withSchema: true,
        withTools: false,
        timeoutMs: 22_000
      })
      if (retry.ok) {
        attempt = retry
        usedModel = alt
        if (getSettings().aiDjProvider === 'gemini') {
          updateSettings({ aiDjModel: alt })
        }
      }
    }
  }

  if (!attempt.ok) {
    throw new Error(
      attempt.status === 0
        ? 'Нет подключения к Google Gemini'
        : attempt.status === 429
          ? 'Превышен лимит запросов Google Gemini — подождите 15–30 секунд'
          : `Google Gemini (HTTP ${attempt.status})`
    )
  }

  return { text: attempt.text, toolActions: attempt.toolActions, usedModel }
}

async function callWaveBuiltinAgent(opts: {
  systemMsg: string
  history: { role: 'user' | 'assistant'; content: string }[]
  userMsg: string
  persona: AgentPersonaPreset
}): Promise<{
  text: string
  usedModel: string
  remainingRequests?: number
  dailyLimit?: number
}> {
  if (!isSupabaseConfigured()) {
    throw new Error('Встроенный Wave AI не настроен')
  }
  const endpoint = `${SUPABASE_URL}/functions/v1/ai-dj-proxy`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'x-device-id': getOrCreateDeviceId()
    },
    body: JSON.stringify({
      messages: [{ role: 'system', content: opts.systemMsg }, ...opts.history, { role: 'user', content: opts.userMsg }],
      persona: mapPersonaToLegacyProxy(opts.persona),
      max_tokens: 500,
      json_mode: true,
      temperature: 0.75
    }),
    signal: AbortSignal.timeout(22_000)
  })
  const rawText = await res.text().catch(() => '')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let parsed: any = null
  try {
    parsed = JSON.parse(rawText)
  } catch {
    parsed = null
  }
  if (res.status === 429) {
    throw new WaveBuiltinLimitError(
      String(parsed?.error || '').trim() ||
        'Дневной лимит встроенного Wave AI исчерпан (20/20). Добавьте свой API-ключ в Настройках.'
    )
  }
  if (!res.ok) {
    throw new Error(`Wave AI (HTTP ${res.status})`)
  }
  const text = String(parsed?.text ?? '').trim()
  if (!text) throw new Error('Wave AI вернул пустой ответ')
  return {
    text,
    usedModel: String(parsed?.model || 'wave-ai'),
    remainingRequests: Number.isFinite(Number(parsed?.remaining)) ? Number(parsed.remaining) : undefined,
    dailyLimit: Number.isFinite(Number(parsed?.limit)) ? Number(parsed.limit) : 20
  }
}

async function callOpenAiCompatAgent(opts: {
  provider: Exclude<DjLlmProvider, 'gemini' | 'wave_builtin'>
  model: string
  apiKey: string
  systemMsg: string
  history: { role: 'user' | 'assistant'; content: string }[]
  userMsg: string
}): Promise<{ text: string; usedModel: string }> {
  const endpoint =
    opts.provider === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : opts.provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions'
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey.trim()}`
  }
  if (opts.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/aidiotq/wave-player'
    headers['X-Title'] = 'Wave Player'
  }
  const messages = [
    { role: 'system', content: opts.systemMsg },
    ...opts.history,
    { role: 'user', content: opts.userMsg }
  ]
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: opts.model,
      messages,
      max_tokens: 650,
      temperature: 0.75,
      response_format: { type: 'json_object' }
    }),
    signal: AbortSignal.timeout(22_000)
  })
  if (!res.ok) {
    throw new Error(`${opts.provider} (HTTP ${res.status})`)
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await res.json()) as any
  const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
  if (!text) throw new Error('Провайдер вернул пустой ответ')
  return { text, usedModel: opts.model }
}

/**
 * Unified hybrid turn handler for «Агент Волна»:
 * - Level 1: 0 ms offline local router (when intent !== 'album')
 * - Level 2: Cloud LLM with strict agentActions.ts schema + verified mood tracks + album builder
 * - Safe offline fallback when key is missing or network is unavailable (never crashes).
 */
export async function runAgentTurn(req: AgentTurnRequest): Promise<AgentTurnIpcResult> {
  const settings = getSettings()
  const persona = normalizeAgentPersona(settings.agentPersona)
  const userName = settings.agentUserName
  const defaultEmotion = AGENT_PERSONAS[persona].defaultEmotion

  const userMessageClean = String(req?.message || '').trim().slice(0, MAX_USER_INPUT_CHARS)
  if (!userMessageClean) {
    return { ok: false, error: 'Введите сообщение или команду для Агента Волна.' }
  }

  // Level 1: Fast offline local command router (0 ms, 0 tokens)
  if (req.intent !== 'album') {
    const localHit = routeLocalCommand(userMessageClean, { persona, userName })
    if (localHit.matched) {
      return {
        ok: true,
        replyText: localHit.replyText,
        emotion: localHit.emotion,
        actions: localHit.actions,
        source: 'local'
      }
    }
  }

  // Direct album creation mode (preserves AI DJ Album builder under Agent Wave)
  if (req.intent === 'album') {
    try {
      const generated = await generateDjAlbum({
        prompt: userMessageClean,
        persona: mapPersonaToLegacyProxy(persona),
        currentTrack: req.context?.currentTrack ?? null
      })
      return {
        ok: true,
        replyText: generated.reply,
        emotion: 'happy',
        actions: [],
        source: 'cloud',
        tracks: generated.album.tracks,
        album: generated.album,
        usedModel: generated.album.usedModel,
        remainingRequests: generated.album.remainingRequests,
        dailyLimit: generated.album.dailyLimit
      }
    } catch (err) {
      if (err instanceof WaveBuiltinLimitError) {
        return {
          ok: false,
          error: err.message,
          limitExceeded: true,
          openSettingsCta: true,
          remainingRequests: 0
        }
      }
      const fallback = pickLocalReaction(persona, 'offline_fallback', { userName })
      return {
        ok: true,
        replyText: `${fallback.replyText} (${err instanceof Error ? err.message : 'ошибка сборки альбома'})`,
        emotion: 'thinking',
        actions: [],
        source: 'offline_fallback',
        openSettingsCta: true
      }
    }
  }

  // Level 2: Cloud fallback (Gemini / Wave AI / Groq / OpenAI / OpenRouter)
  const provider = settings.aiDjProvider
  const apiKey = provider === 'wave_builtin' ? '' : getDjApiKey()

  // Graceful offline fallback when no API key is configured
  if (provider !== 'wave_builtin' && !apiKey) {
    const fb = pickLocalReaction(persona, 'offline_fallback', { userName })
    return {
      ok: true,
      replyText: fb.replyText,
      emotion: fb.emotion,
      actions: [],
      source: 'offline_fallback',
      openSettingsCta: true
    }
  }

  const taste = getLocalTasteSummary()
  const topArtists = taste.topArtists.slice(0, 10).map((a) => a.name)
  const recentHistory = listDjPlayedHistory(45).map((h) =>
    h.artist && h.title ? `${h.artist} — ${h.title}` : h.trackKey
  )
  const blacklist = listWaveBlacklist()
  const bannedArtists = blacklist.filter((b) => b.entityType === 'artist').map((b) => b.displayName || b.entityKey)
  const bannedTracks = blacklist.filter((b) => b.entityType === 'track').map((b) => b.displayName || b.entityKey)

  const systemMsg = buildAgentSystemPrompt({
    persona,
    userName,
    customCharacter: settings.agentCustomPrompt,
    context: req.context,
    topArtists,
    recentHistory,
    bannedArtists,
    bannedTracks,
    sessionRules: req.sessionRules
  })

  const safeHistory = (req.history ?? []).slice(-6).map((h) => ({
    role: (h.role === 'agent' ? 'assistant' : 'user') as 'user' | 'assistant',
    content: h.role === 'agent' ? cleanReplyText(h.text) : wrapUntrustedUserInput(h.text)
  }))
  const wrappedUserMsg = wrapUntrustedUserInput(userMessageClean)

  try {
    let rawText = ''
    let toolActions: AgentAction[] = []
    let usedModel = sanitizeDjModelName(provider, settings.aiDjModel)
    let remainingRequests: number | undefined
    let dailyLimit: number | undefined

    if (provider === 'gemini') {
      const contents = [
        ...safeHistory.map((h) => ({
          role: (h.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
          parts: [{ text: h.content }]
        })),
        { role: 'user' as const, parts: [{ text: wrappedUserMsg }] }
      ]
      const res = await callGeminiAgentWithFallback({
        model: usedModel,
        apiKey,
        systemMsg,
        contents
      })
      rawText = res.text
      toolActions = res.toolActions
      usedModel = res.usedModel
    } else if (provider === 'wave_builtin') {
      const res = await callWaveBuiltinAgent({
        systemMsg,
        history: safeHistory,
        userMsg: wrappedUserMsg,
        persona
      })
      rawText = res.text
      usedModel = res.usedModel
      remainingRequests = res.remainingRequests
      dailyLimit = res.dailyLimit
    } else {
      const res = await callOpenAiCompatAgent({
        provider,
        model: usedModel,
        apiKey,
        systemMsg,
        history: safeHistory,
        userMsg: wrappedUserMsg
      })
      rawText = res.text
      usedModel = res.usedModel
    }

    const parsed = parseCloudJsonResponse(rawText, toolActions, defaultEmotion)
    const actions: AgentAction[] = [...parsed.actions]
    let resolvedTracks: Track[] = []

    // If cloud LLM proposed moodTracks, verify against real catalog before returning
    if (parsed.moodMode !== 'none' && parsed.moodTracks.length > 0) {
      resolvedTracks = await resolveVerifiedAgentTracks(parsed.moodTracks, {
        currentTrack: req.context?.currentTrack ?? null,
        queueTracks: req.context?.queueTracks ?? [],
        maxTracks: 9
      })
      if (resolvedTracks.length > 0) {
        actions.push({
          type: 'queue_wave_tracks',
          mode: parsed.moodMode,
          tracks: resolvedTracks
        })
      }
    }

    return {
      ok: true,
      replyText: parsed.replyText,
      emotion: parsed.emotion,
      actions: validateAgentActions(actions),
      source: 'cloud',
      ...(resolvedTracks.length ? { tracks: resolvedTracks } : {}),
      usedModel,
      ...(remainingRequests != null ? { remainingRequests } : {}),
      ...(dailyLimit != null ? { dailyLimit } : {})
    }
  } catch (err) {
    if (err instanceof WaveBuiltinLimitError) {
      return {
        ok: false,
        error: err.message,
        emotion: 'thinking',
        limitExceeded: true,
        openSettingsCta: true,
        remainingRequests: 0
      }
    }
    // Safe offline/network fallback — NEVER crash or leave user stuck
    const fb = pickLocalReaction(persona, 'offline_fallback', { userName })
    return {
      ok: true,
      replyText: fb.replyText,
      emotion: 'thinking',
      actions: [],
      source: 'offline_fallback',
      openSettingsCta: provider !== 'wave_builtin' && !apiKey
    }
  }
}
