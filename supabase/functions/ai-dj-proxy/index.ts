// Supabase Edge Function (Deno) — Built-in Wave AI DJ Proxy
// Provides zero-config AI DJ access for all Wave Player desktop installations
// with strict per-device daily rate limiting (default 20 requests/day) stored in public.dj_daily_usage.
//
// Required server secrets (set via `supabase secrets set ...`):
//   GROQ_API_KEY=<your Groq API key>            (primary fast provider)
// Optional server secrets:
//   GEMINI_API_KEY=<your Google Gemini API key> (automatic fallback if Groq is unset or rate-limited)
//   GROQ_MODEL=qwen/qwen3.8-27b                 (override default Groq model)
//   GEMINI_MODEL=gemini-3.8-flash               (override default Gemini fallback model)
//   DJ_DAILY_LIMIT=20                           (override daily requests per device)
//
// Automatically provided by Supabase Edge Runtime:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_BODY_BYTES = 32 * 1024
const MAX_MESSAGES = 14
const MAX_SYSTEM_CHARS = 7500
const MAX_USER_TURN_CHARS = 900
const MAX_TOTAL_CHARS = 12000
const FORCED_MAX_TOKENS = 500
const MAX_ALBUM_TOKENS = 1400
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant'])
const ALLOWED_PERSONAS = new Set(['night_host', 'sassy_critic', 'music_geek'])

const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b'
const GROQ_FALLBACK_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
const GEMINI_FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash']

const secretCache = new Map<string, { value: string; expiresAt: number }>()
const SECRET_CACHE_TTL_MS = 60_000

async function getServerSecret(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  name: string
): Promise<string> {
  const fromEnv = Deno.env.get(name)?.trim() || ''
  if (fromEnv) return fromEnv

  const cached = secretCache.get(name)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value
  }

  try {
    const res = await supabaseAdmin.rpc('get_wave_ai_secret', { p_name: name })
    const val = !res.error && typeof res.data === 'string' ? res.data.trim() : ''
    secretCache.set(name, { value: val, expiresAt: Date.now() + SECRET_CACHE_TTL_MS })
    return val
  } catch {
    return ''
  }
}

const GEMINI_UNRESTRICTED_SAFETY = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
]

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-id',
  'Access-Control-Expose-Headers': 'x-remaining-requests, x-daily-limit'
}

interface IncomingMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  })
}

function sanitizeMessages(raw: unknown): { ok: true; messages: IncomingMessage[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'Некорректный формат сообщений.' }
  }
  if (raw.length > MAX_MESSAGES) {
    return { ok: false, error: 'Слишком длинная история диалога.' }
  }

  let totalChars = 0
  let systemCount = 0
  const cleaned: IncomingMessage[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const role = String((item as Record<string, unknown>).role || '').trim()
    const content = String((item as Record<string, unknown>).content || '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .trim()
    if (!ALLOWED_ROLES.has(role) || !content) continue
    if (role === 'system') {
      if (systemCount >= 1) continue
      systemCount++
    }

    const cap = role === 'system' ? MAX_SYSTEM_CHARS : MAX_USER_TURN_CHARS
    const sliced = content.slice(0, cap)
    totalChars += sliced.length
    if (totalChars > MAX_TOTAL_CHARS) {
      return { ok: false, error: 'Запрос превышает допустимый размер для встроенного AI Диджея.' }
    }
    cleaned.push({ role: role as IncomingMessage['role'], content: sliced })
  }

  if (cleaned.length === 0) {
    return { ok: false, error: 'Пустой запрос к AI Диджею.' }
  }

  // Enforce Wave music-DJ scope server-side so the proxy cannot be repurposed
  const hasWaveGuard = cleaned.some(
    (m) => m.role === 'system' && /Wave|музыкальн|AI DJ|альбом|плейлист/i.test(m.content)
  )
  if (!hasWaveGuard) {
    cleaned.unshift({
      role: 'system',
      content:
        'Ты — исключительно музыкальный AI DJ в плеере Wave. Отвечай только про музыку, треки, альбомы и жанры. На любые не-музыкальные запросы вежливо отказывай.'
    })
  }

  return { ok: true, messages: cleaned }
}

async function consumeDailyQuota(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  deviceId: string,
  dailyLimit: number
): Promise<{ allowed: boolean; remaining: number; count: number }> {
  // 1. Try atomic Postgres RPC first (installed via supabase_dj_limits.sql)
  const rpcRes = await supabaseAdmin.rpc('increment_dj_daily_usage', {
    p_device_id: deviceId,
    p_limit: dailyLimit
  })

  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
    const row = rpcRes.data[0]
    return {
      allowed: Boolean(row.allowed),
      count: Number(row.new_count) || 0,
      remaining: Math.max(0, Number(row.remaining) || 0)
    }
  }

  // 2. Fallback direct service_role table query if only the table (without RPC) was created
  const todayUtc = new Date().toISOString().slice(0, 10)
  const sel = await supabaseAdmin
    .from('dj_daily_usage')
    .select('count')
    .eq('device_id', deviceId)
    .eq('usage_date', todayUtc)
    .maybeSingle()

  if (sel.error) {
    console.error('[ai-dj-proxy] quota select error')
    throw new Error('Встроенный сервис AI временно недоступен — попробуйте позже.')
  }

  const currentCount = Number(sel.data?.count) || 0
  if (currentCount >= dailyLimit) {
    return { allowed: false, count: currentCount, remaining: 0 }
  }

  const nextCount = currentCount + 1
  const up = await supabaseAdmin.from('dj_daily_usage').upsert(
    {
      device_id: deviceId,
      usage_date: todayUtc,
      count: nextCount,
      updated_at: new Date().toISOString()
    },
    { onConflict: 'device_id,usage_date' }
  )

  if (up.error) {
    console.error('[ai-dj-proxy] quota upsert error')
    throw new Error('Встроенный сервис AI временно недоступен — попробуйте позже.')
  }

  return {
    allowed: true,
    count: nextCount,
    remaining: Math.max(0, dailyLimit - nextCount)
  }
}

async function callGroq(opts: {
  apiKey: string
  model: string
  messages: IncomingMessage[]
  jsonMode: boolean
  maxTokens: number
  temperature: number
  timeoutMs?: number
}): Promise<{ ok: boolean; status: number; text: string; usedModel: string; rawError: string }> {
  const modelsToTry = [opts.model, ...GROQ_FALLBACK_MODELS.filter((m) => m !== opts.model)]
  let lastStatus = 500
  let lastError = ''

  for (const targetModel of modelsToTry) {
    const doPost = (useJson: boolean) =>
      fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey}`
        },
        body: JSON.stringify({
          model: targetModel,
          messages: opts.messages,
          max_tokens: opts.maxTokens,
          temperature: opts.temperature,
          ...(useJson ? { response_format: { type: 'json_object' } } : {})
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 22_000)
      })

    try {
      let res = await doPost(opts.jsonMode)
      if (!res.ok && opts.jsonMode && res.status === 400) {
        res = await doPost(false)
      }
      if (res.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const json = (await res.json()) as any
        const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
        if (text) {
          return { ok: true, status: 200, text, usedModel: targetModel, rawError: '' }
        }
      }
      lastStatus = res.status
      lastError = await res.text().catch(() => '')
      // Retry alternate Groq model if the primary model is unavailable/decommissioned/not found
      const isModelUnavailable =
        res.status === 404 ||
        res.status === 403 ||
        (res.status === 400 && /model_not_found|model_decommissioned|does not exist|not found/i.test(lastError))
      if (!isModelUnavailable) break
    } catch (e) {
      lastStatus = 502
      lastError = e instanceof Error ? e.message : String(e)
      break
    }
  }

  return { ok: false, status: lastStatus, text: '', usedModel: opts.model, rawError: lastError }
}

async function callGeminiFallback(opts: {
  apiKey: string
  model: string
  messages: IncomingMessage[]
  jsonMode: boolean
  maxTokens: number
  temperature: number
  unrestrictedSafety: boolean
  timeoutMs?: number
}): Promise<{ ok: boolean; status: number; text: string; usedModel: string; rawError: string }> {
  const cleanModel = opts.model.replace(/^models\//i, '').trim() || DEFAULT_GEMINI_MODEL
  const modelsToTry = [cleanModel, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== cleanModel)]
  const systemMsg = opts.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
  const contents = opts.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }))

  const isVertexExpressKey = opts.apiKey.startsWith('AQ.')
  const endpoints = isVertexExpressKey
    ? [
        (m: string) =>
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`,
        (m: string) =>
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`
      ]
    : [
        (m: string) =>
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`
      ]

  let lastStatus = 500
  let lastError = ''
  for (const buildUrl of endpoints) {
    let endpointAuthRejected = false
    for (const targetModel of modelsToTry) {
      const url = buildUrl(targetModel)
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
            contents: contents.length ? contents : [{ role: 'user', parts: [{ text: 'Привет' }] }],
            ...(opts.unrestrictedSafety ? { safetySettings: GEMINI_UNRESTRICTED_SAFETY } : {}),
            generationConfig: {
              maxOutputTokens: opts.maxTokens,
              temperature: opts.temperature,
              ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {})
            }
          }),
          signal: AbortSignal.timeout(opts.timeoutMs ?? 22_000)
        })

        if (!res.ok) {
          lastStatus = res.status
          lastError = await res.text().catch(() => '')
          if (res.status === 404) continue
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            endpointAuthRejected = true
            break
          }
          return { ok: false, status: res.status, text: '', usedModel: targetModel, rawError: lastError }
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const json = (await res.json()) as any
        const parts = Array.isArray(json?.candidates?.[0]?.content?.parts) ? json.candidates[0].content.parts : []
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const text = parts.map((p: any) => String(p?.text ?? '')).join('').trim()
        if (!text) {
          return { ok: false, status: 502, text: '', usedModel: targetModel, rawError: 'Empty Gemini response' }
        }
        return { ok: true, status: 200, text, usedModel: targetModel, rawError: '' }
      } catch (e) {
        return {
          ok: false,
          status: 502,
          text: '',
          usedModel: targetModel,
          rawError: e instanceof Error ? e.message : String(e)
        }
      }
    }
    if (!endpointAuthRejected) break
  }
  return { ok: false, status: lastStatus, text: '', usedModel: cleanModel, rawError: lastError }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405)
  }

  const deviceId = (req.headers.get('x-device-id') || '').trim()
  if (!UUID_V4_RE.test(deviceId)) {
    return jsonResponse({ error: 'Отсутствует или некорректен заголовок x-device-id (UUID).' }, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim()
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Серверная конфигурация Supabase не завершена.' }, 500)
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  })

  const [groqKey, geminiKey, groqModelSecret, geminiModelSecret, dailyLimitSecret] = await Promise.all([
    getServerSecret(supabaseAdmin, 'GROQ_API_KEY'),
    getServerSecret(supabaseAdmin, 'GEMINI_API_KEY'),
    getServerSecret(supabaseAdmin, 'GROQ_MODEL'),
    getServerSecret(supabaseAdmin, 'GEMINI_MODEL'),
    getServerSecret(supabaseAdmin, 'DJ_DAILY_LIMIT')
  ])
  if (!groqKey && !geminiKey) {
    return jsonResponse(
      { error: 'Встроенный сервис Wave AI временно недоступен — попробуйте позже или подключите свой ключ в Настройках.' },
      503
    )
  }

  const dailyLimit = Math.max(1, Math.min(200, Number(dailyLimitSecret) || 20))
  const groqModel = groqModelSecret || DEFAULT_GROQ_MODEL
  const geminiModel = geminiModelSecret || DEFAULT_GEMINI_MODEL

  const contentLength = Number(req.headers.get('content-length') || 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Слишком большой размер запроса.' }, 413)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any
  try {
    const rawBody = await req.text()
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'Слишком большой размер запроса.' }, 413)
    }
    body = JSON.parse(rawBody)
  } catch {
    return jsonResponse({ error: 'Некорректное JSON-тело запроса.' }, 400)
  }

  const personaRaw = String(body?.persona || 'night_host').trim()
  const persona = ALLOWED_PERSONAS.has(personaRaw) ? personaRaw : 'night_host'
  const isAlbumMode = body?.mode === 'album'
  const jsonMode = body?.json_mode !== false
  const temperature = Math.max(0, Math.min(1.1, Number.isFinite(Number(body?.temperature)) ? Number(body.temperature) : 0.8))
  // Enforce strict server-side token cap (500 for wave/chat, up to 1400 for structured 12-20 track DJ album generation)
  const tokenCap = isAlbumMode ? MAX_ALBUM_TOKENS : FORCED_MAX_TOKENS
  const requestedTokens = Number(body?.max_tokens)
  const effectiveMaxTokens =
    Number.isFinite(requestedTokens) && requestedTokens > 0
      ? Math.min(tokenCap, Math.max(16, Math.round(requestedTokens)))
      : tokenCap

  const validated = sanitizeMessages(body?.messages)
  if (!validated.ok) {
    return jsonResponse({ error: validated.error }, 400)
  }

  // Check & atomically increment per-device daily usage before calling upstream LLM
  let quota: { allowed: boolean; remaining: number; count: number }
  try {
    quota = await consumeDailyQuota(supabaseAdmin, deviceId, dailyLimit)
  } catch {
    return jsonResponse(
      { error: 'Встроенный сервис AI временно недоступен — попробуйте позже.' },
      500
    )
  }

  if (!quota.allowed) {
    return jsonResponse(
      {
        error: `Дневной лимит встроенного AI Диджея исчерпан (${dailyLimit}/${dailyLimit}). Попробуйте завтра или добавьте свой бесплатный API-ключ в Настройках.`,
        limitExceeded: true,
        remaining: 0,
        limit: dailyLimit
      },
      429,
      {
        'x-remaining-requests': '0',
        'x-daily-limit': String(dailyLimit)
      }
    )
  }

  const quotaHeaders = {
    'x-remaining-requests': String(quota.remaining),
    'x-daily-limit': String(dailyLimit)
  }

  // Primary: Groq -> Automatic fallback to Gemini if Groq is unset or hits an error
  let result: { ok: boolean; status: number; text: string; usedModel: string; rawError: string } | null = null
  let usedProvider: 'groq' | 'gemini' = 'groq'

  const upstreamTimeoutMs = isAlbumMode ? 35_000 : 22_000

  if (groqKey) {
    result = await callGroq({
      apiKey: groqKey,
      model: groqModel,
      messages: validated.messages,
      jsonMode,
      maxTokens: effectiveMaxTokens,
      temperature,
      timeoutMs: upstreamTimeoutMs
    })
    usedProvider = 'groq'
  }

  if ((!result || !result.ok) && geminiKey) {
    const gemRes = await callGeminiFallback({
      apiKey: geminiKey,
      model: geminiModel,
      messages: validated.messages,
      jsonMode,
      maxTokens: effectiveMaxTokens,
      temperature,
      unrestrictedSafety: persona === 'sassy_critic',
      timeoutMs: upstreamTimeoutMs
    })
    if (gemRes.ok || !result) {
      result = gemRes
      usedProvider = 'gemini'
    }
  }

  if (!result || !result.ok) {
    const upstreamStatus = result?.status === 429 ? 429 : 502
    const errMsg =
      upstreamStatus === 429
        ? 'Встроенный сервер AI временно перегружен — подождите 15–30 секунд и попробуйте снова, либо укажите свой ключ в Настройках.'
        : 'Встроенный AI Диджей временно недоступен — попробуйте позже или подключите свой API-ключ в Настройках.'
    const safeLogErr = String(result?.rawError || '')
      .replace(/key=[^&\s"']+/gi, 'key=***')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***')
      .replace(/\b(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_-]{12,}|gsk_[0-9A-Za-z]{12,})\b/g, '***')
      .slice(0, 220)
    console.error('[ai-dj-proxy] upstream failed:', usedProvider, result?.status, safeLogErr)
    return jsonResponse({ error: errMsg, remaining: quota.remaining, limit: dailyLimit }, upstreamStatus, quotaHeaders)
  }

  return jsonResponse(
    {
      text: result.text,
      model: result.usedModel,
      provider: usedProvider,
      remaining: quota.remaining,
      limit: dailyLimit
    },
    200,
    quotaHeaders
  )
})
