// Supabase Edge Function (Deno) — Telegram Webhook for @wavesecur_bot
// Verifies membership in Telegram channel @aidiotq and unlocks music services in public.profiles.
//
// Required secrets (set via `supabase secrets set ...`):
//   TG_BOT_TOKEN=<token from @BotFather>
//   TG_CHANNEL_ID=@aidiotq
//   SUPABASE_URL=https://<project>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
// Optional secret:
//   TG_WEBHOOK_SECRET=<optional secret_token set in Telegram setWebhook>

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_MEMBER_STATUSES = new Set(['member', 'administrator', 'creator'])
const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff'
}

function isValidTelegramId(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
}

function isValidChatId(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id !== 0
}

function constantTimeEquals(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const ba = enc.encode(a)
  const bb = enc.encode(b)
  if (ba.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i]
  }
  return diff === 0
}

interface TelegramUser {
  id: number
  username?: string
  first_name?: string
}

interface TelegramMessage {
  message_id?: number
  from?: TelegramUser
  chat?: { id: number; type?: string }
  text?: string
}

interface TelegramCallbackQuery {
  id: string
  from?: TelegramUser
  message?: TelegramMessage
  data?: string
}

interface TelegramUpdate {
  update_id?: number
  message?: TelegramMessage
  edited_message?: TelegramMessage
  callback_query?: TelegramCallbackQuery
}

async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<void> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    disable_web_page_preview: true
  }
  if (replyMarkup) payload.reply_markup = replyMarkup

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  if (!res.ok) {
    console.error('[telegram-webhook] sendMessage failed:', res.status, await res.text().catch(() => ''))
  }
}

async function answerCallbackQuery(botToken: string, callbackQueryId: string, text?: string): Promise<void> {
  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text })
  }).catch(() => undefined)
}

async function isChannelMember(botToken: string, channelId: string, telegramUserId: number): Promise<boolean> {
  const url =
    `https://api.telegram.org/bot${botToken}/getChatMember` +
    `?chat_id=${encodeURIComponent(channelId)}&user_id=${encodeURIComponent(String(telegramUserId))}`

  const res = await fetch(url)
  if (!res.ok) {
    console.error('[telegram-webhook] getChatMember HTTP error:', res.status, await res.text().catch(() => ''))
    return false
  }
  const data = (await res.json()) as {
    ok?: boolean
    result?: { status?: string; is_member?: boolean }
    description?: string
  }
  if (!data?.ok) {
    console.warn('[telegram-webhook] getChatMember not ok:', data?.description)
    return false
  }
  const status = String(data.result?.status || '').toLowerCase()
  if (ALLOWED_MEMBER_STATUSES.has(status)) return true
  if (status === 'restricted' && data.result?.is_member === true) return true
  return false
}

function buildChannelDisplay(channelId: string): { handle: string; url: string } {
  const clean = channelId.trim() || '@aidiotq'
  if (clean.startsWith('@')) {
    return { handle: clean, url: `https://t.me/${clean.slice(1)}` }
  }
  return { handle: '@aidiotq', url: 'https://t.me/aidiotq' }
}

async function handleVerification(params: {
  botToken: string
  channelId: string
  supabaseUrl: string
  serviceRoleKey: string
  chatId: number
  tgUserId: number
  supabaseUserId: string
}): Promise<void> {
  const { botToken, channelId, supabaseUrl, serviceRoleKey, chatId, tgUserId, supabaseUserId } = params
  const { handle, url } = buildChannelDisplay(channelId)

  const subscribed = await isChannelMember(botToken, channelId, tgUserId)
  if (!subscribed) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `Подписка на канал ${handle} пока не обнаружена.\n\n` +
        `1. Подпишитесь на канал: ${url}\n` +
        `2. После подписки нажмите кнопку проверки ниже или отправьте /start ещё раз.`,
      {
        inline_keyboard: [
          [{ text: `📢 Подписаться на ${handle}`, url }],
          [{ text: '✅ Я подписался — проверить снова', callback_data: `verify:${supabaseUserId}` }]
        ]
      }
    )
    return
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  })

  const { data: updated, error } = await supabase
    .from('profiles')
    .update({
      tg_subscribed: true,
      tg_user_id: tgUserId,
      tg_verified_at: new Date().toISOString()
    })
    .eq('id', supabaseUserId)
    .select('id, username')
    .maybeSingle()

  if (error) {
    console.error('[telegram-webhook] Supabase profiles update error:', error.message)
    await sendTelegramMessage(
      botToken,
      chatId,
      '⚠️ Не удалось обновить статус в базе данных. Попробуйте нажать /start ещё раз через пару секунд.'
    )
    return
  }

  if (!updated) {
    await sendTelegramMessage(
      botToken,
      chatId,
      '⚠️ Профиль Wave Player не найден. Убедитесь, что вы вошли в аккаунт в приложении, и снова перейдите по кнопке «Подтвердить через бота».'
    )
    return
  }

  await sendTelegramMessage(
    botToken,
    chatId,
    `✅ Подписка на ${handle} подтверждена! Вернись в Wave Player — доступ к Spotify, Яндекс Музыке и SoundCloud открыт`
  )
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ ok: true, service: 'wave-player-telegram-webhook' }), {
      status: 200,
      headers: JSON_HEADERS
    })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: JSON_HEADERS
    })
  }

  const webhookSecret = Deno.env.get('TG_WEBHOOK_SECRET')?.trim()
  if (webhookSecret) {
    const hdr = req.headers.get('x-telegram-bot-api-secret-token')?.trim() ?? ''
    if (!hdr || !constantTimeEquals(hdr, webhookSecret)) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: JSON_HEADERS
      })
    }
  }

  const botToken = Deno.env.get('TG_BOT_TOKEN')?.trim()
  const channelId = Deno.env.get('TG_CHANNEL_ID')?.trim() || '@aidiotq'
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim()

  if (!botToken || !supabaseUrl || !serviceRoleKey) {
    console.error('[telegram-webhook] Missing required server configuration')
    return new Response(JSON.stringify({ ok: false, error: 'Service unavailable' }), {
      status: 500,
      headers: JSON_HEADERS
    })
  }

  let update: TelegramUpdate
  try {
    update = (await req.json()) as TelegramUpdate
  } catch {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: JSON_HEADERS })
  }

  try {
    // 1. Inline retry button callback ("verify:<supabase_user_id>")
    if (update.callback_query) {
      const cq = update.callback_query
      const tgUserId = cq.from?.id
      const chatId = cq.message?.chat?.id ?? tgUserId
      const dataStr = typeof cq.data === 'string' ? cq.data.trim() : ''
      if (typeof cq.id === 'string' && cq.id) {
        await answerCallbackQuery(botToken, cq.id)
      }

      if (isValidTelegramId(tgUserId) && isValidChatId(chatId) && dataStr.startsWith('verify:')) {
        const userId = dataStr.slice('verify:'.length).trim()
        if (UUID_RE.test(userId)) {
          await handleVerification({
            botToken,
            channelId,
            supabaseUrl,
            serviceRoleKey,
            chatId,
            tgUserId,
            supabaseUserId: userId
          })
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: JSON_HEADERS
      })
    }

    // 2. Standard /start <supabase_user_id> command
    const msg = update.message ?? update.edited_message
    const text = typeof msg?.text === 'string' ? msg.text.trim() : ''
    const tgUserId = msg?.from?.id
    const chatId = msg?.chat?.id

    if (isValidTelegramId(tgUserId) && isValidChatId(chatId) && /^\/start(?:@\w+)?(?:\s+|$)/i.test(text)) {
      const payload = text.replace(/^\/start(?:@\w+)?/i, '').trim()

      if (UUID_RE.test(payload)) {
        await handleVerification({
          botToken,
          channelId,
          supabaseUrl,
          serviceRoleKey,
          chatId,
          tgUserId,
          supabaseUserId: payload
        })
      } else {
        const { handle, url } = buildChannelDisplay(channelId)
        await sendTelegramMessage(
          botToken,
          chatId,
          `Привет! Чтобы разблокировать Spotify, Яндекс Музыку и SoundCloud в Wave Player:\n\n` +
            `1. Войдите в аккаунт Wave Player в приложении.\n` +
            `2. Подпишитесь на канал ${handle}: ${url}\n` +
            `3. В Wave Player нажмите «Разблокировать доступ» → «2. Подтвердить через бота» — ссылка передаст ваш ID автоматически.`,
          {
            inline_keyboard: [[{ text: `📢 Перейти в ${handle}`, url }]]
          }
        )
      }
    }
  } catch (err) {
    console.error('[telegram-webhook] Unhandled error:', err instanceof Error ? err.message : 'unknown')
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: JSON_HEADERS
  })
})
