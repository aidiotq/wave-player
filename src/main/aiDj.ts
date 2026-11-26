import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import type { DjLlmProvider, DjSpeechRequest, DjSpeechResponse, DjVoice } from '../shared/types'
import { db, getSettings } from './db'

interface DjContext {
  partOfDay: 'morning' | 'day' | 'evening' | 'night'
  greeting: string
  topArtist: string | null
  lastLiked: { title: string; artist: string } | null
}

let lastPhrase = ''

function getPartOfDay(): { partOfDay: DjContext['partOfDay']; greeting: string } {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return { partOfDay: 'morning', greeting: 'Доброе утро' }
  if (h >= 12 && h < 18) return { partOfDay: 'day', greeting: 'Отличного дня' }
  if (h >= 18 && h < 23) return { partOfDay: 'evening', greeting: 'Добрый вечер' }
  return { partOfDay: 'night', greeting: 'Доброй ночи' }
}

function gatherContext(): DjContext {
  const { partOfDay, greeting } = getPartOfDay()
  let topArtist: string | null = null
  let lastLiked: { title: string; artist: string } | null = null
  try {
    const topRow = db()
      .prepare(
        `SELECT t.artist, COUNT(*) c FROM play_history h
         JOIN tracks t ON t.id = h.track_id
         WHERE t.artist != ''
         GROUP BY t.artist ORDER BY c DESC LIMIT 1`
      )
      .get() as { artist: string } | undefined
    if (topRow?.artist) topArtist = topRow.artist

    const likedRow = db()
      .prepare("SELECT title, artist FROM tracks WHERE liked=1 AND title != '' ORDER BY added_at DESC LIMIT 1")
      .get() as { title: string; artist: string } | undefined
    if (likedRow) lastLiked = likedRow
  } catch {
    /* ignore */
  }
  return { partOfDay, greeting, topArtist, lastLiked }
}

function pickUnique(options: string[]): string {
  const filtered = options.filter((o) => o !== lastPhrase)
  const list = filtered.length ? filtered : options
  const chosen = list[Math.floor(Math.random() * list.length)]
  lastPhrase = chosen
  return chosen
}

function buildLocalScript(req: DjSpeechRequest, ctx: DjContext): string {
  const nt = req.nextTrack
  const pt = req.prevTrack
  const nextDesc = nt ? `${nt.artist} — «${nt.title}»` : 'новый трек из твоей волны'
  const genreChanged = Boolean(nt?.genre && pt?.genre && nt.genre.toLowerCase() !== pt.genre.toLowerCase())

  if (req.event === 'vibe') {
    const vibe = req.vibeLabel || 'новый вайб'
    return pickUnique([
      `Меняем курс! Переключаю волну на вайб «${vibe}», начинаем с ${nextDesc}.`,
      `Поймал настрой — заходим в «${vibe}». В эфире ${nextDesc}!`,
      `Освежаем атмосферу: теперь у нас «${vibe}». Лови ${nextDesc}.`,
      `Круто, сменили волну на «${vibe}»! Пусть задаст тон ${nextDesc}.`
    ])
  }

  if (req.event === 'tuned' && nt) {
    return pickUnique([
      `Настроил всю волну под звучание ${nt.artist}! Запускаю «${nt.title}» и подбираю похожий грув.`,
      `Отличный ориентир — ${nextDesc}. Перестроил очередь под этот вайб, поехали!`,
      `Зафиксировал настроение трека «${nt.title}». Дальше пойдём ровно в этом стиле!`
    ])
  }

  if (req.event === 'manual' && nt) {
    return pickUnique([
      `Принял твой заказ в эфир! Ставлю ${nextDesc}.`,
      `Отличный выбор — вставляю прямо в поток ${nextDesc}.`,
      `Ты у пульта! Следующим звучит ${nextDesc}.`
    ])
  }

  if (req.event === 'intro') {
    const timeLine =
      ctx.partOfDay === 'morning'
        ? `${ctx.greeting}! Включаю AI Диджея, чтобы зарядить твоё утро правильным ритмом.`
        : ctx.partOfDay === 'night'
          ? `${ctx.greeting}! В эфире ночной AI Диджей, собираю для тебя идеальный саундтрек.`
          : `${ctx.greeting}! С тобой AI Диджей Wave Player — сейчас раскачаем твою волну.`
    return nt ? `${timeLine} Открывает сет ${nextDesc}.` : timeLine
  }

  // Regular track commentary using rich real context
  const pool: string[] = []

  if (genreChanged && nt?.genre) {
    pool.push(
      `Плавно меняем жанр на ${nt.genre}. Дальше в потоке — ${nextDesc}.`,
      `Добавим немного ${nt.genre} в наш микс! Включаю ${nextDesc}.`
    )
  }

  if (ctx.lastLiked && nt && ctx.lastLiked.title !== nt.title) {
    pool.push(
      `Видел, как тебе зашёл трек «${ctx.lastLiked.title}» от ${ctx.lastLiked.artist}. Думаю, ${nextDesc} тоже попадёт в цель!`,
      `Продолжаем настроение после твоего лайка ${ctx.lastLiked.artist} — сейчас зазвучит ${nextDesc}.`
    )
  }

  if (ctx.topArtist && nt) {
    if (nt.artist.toLowerCase().includes(ctx.topArtist.toLowerCase())) {
      pool.push(
        `Твой фаворит из истории снова в деле — встречаем ${nextDesc}!`,
        `Знаю, ты часто слушаешь ${ctx.topArtist}, поэтому не мог пройти мимо «${nt.title}».`
      )
    } else {
      pool.push(
        `Раз в твоём топе держится ${ctx.topArtist}, попробуй-ка этот поворот: ${nextDesc}.`,
        `Разбавим твои любимые треки ${ctx.topArtist} свежим звучанием — на очереди ${nextDesc}.`
      )
    }
  }

  if (ctx.partOfDay === 'morning') {
    pool.push(
      `Утро набирает обороты! Для бодрого старта ставлю ${nextDesc}.`,
      `Идеальный утренний бит уже здесь — слушаем ${nextDesc}.`
    )
  } else if (ctx.partOfDay === 'evening') {
    pool.push(
      `Вечерний эфир в самом разгаре. Лови отличную волну: ${nextDesc}.`,
      `Самое время выдохнуть после дня под ${nextDesc}.`
    )
  } else if (ctx.partOfDay === 'night') {
    pool.push(
      `Ночной вайб на максимуме. В наушниках — ${nextDesc}.`,
      `Глубокая ночь и правильная музыка: следующий трек — ${nextDesc}.`
    )
  } else {
    pool.push(
      `Держим отличный темп! Дальше по курсу — ${nextDesc}.`,
      `Энергия в потоке не сбавляет: включаю ${nextDesc}.`
    )
  }

  if (nt?.bpm && nt.bpm > 0) {
    pool.push(
      nt.bpm >= 122
        ? `Ускоряемся до ${nt.bpm} ударов в минуту! На очереди ${nextDesc}.`
        : `Чуть замедлим темп до уютных ${nt.bpm} BPM — слушаем ${nextDesc}.`
    )
  }

  return pickUnique(pool)
}

async function generateLlmScript(
  req: DjSpeechRequest,
  ctx: DjContext,
  apiKey: string,
  provider: DjLlmProvider
): Promise<string | null> {
  const mode =
    provider !== 'auto'
      ? provider
      : apiKey.startsWith('AIza')
        ? 'gemini'
        : apiKey.startsWith('sk-')
          ? 'openai'
          : 'gemini'

  const prompt = [
    'Ты — харизматичный, живой русскоязычный радиодиджей музыкального плеера Wave Player.',
    'Напиши ОДНУ короткую подводку (строго 1–2 естественных предложения, до 170 символов) для озвучки голосом.',
    'Без эмодзи, без хэштегов, без markdown, без кавычек вокруг всей фразы.',
    `Время суток: ${ctx.partOfDay} (${ctx.greeting}).`,
    `Событие: ${req.event}.`,
    req.vibeLabel ? `Новый вайб: ${req.vibeLabel}.` : '',
    req.nextTrack
      ? `Следующий трек: ${req.nextTrack.artist} — ${req.nextTrack.title}${req.nextTrack.genre ? ` (жанр: ${req.nextTrack.genre})` : ''}.`
      : '',
    req.prevTrack ? `Предыдущий трек: ${req.prevTrack.artist} — ${req.prevTrack.title}.` : '',
    ctx.lastLiked ? `Последний лайк пользователя: ${ctx.lastLiked.artist} — ${ctx.lastLiked.title}.` : '',
    ctx.topArtist ? `Топ-артист из истории: ${ctx.topArtist}.` : ''
  ]
    .filter(Boolean)
    .join('\n')

  try {
    if (mode === 'gemini') {
      const r = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 110, temperature: 0.9 }
          }),
          signal: AbortSignal.timeout(7000)
        }
      )
      if (!r.ok) return null
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const j = (await r.json()) as any
      const text = String(j?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim()
      return cleanDjText(text)
    }

    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 100,
        temperature: 0.9
      }),
      signal: AbortSignal.timeout(7000)
    })
    if (!r.ok) return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j = (await r.json()) as any
    const text = String(j?.choices?.[0]?.message?.content ?? '').trim()
    return cleanDjText(text)
  } catch {
    return null
  }
}

function cleanDjText(text: string): string | null {
  const cleaned = text
    .replace(/[*_#`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length < 10) return null
  return cleaned.slice(0, 260)
}

async function synthesizeEdgeTts(text: string, voice: DjVoice): Promise<string | null> {
  const voiceName = voice === 'female' ? 'ru-RU-SvetlanaNeural' : 'ru-RU-DmitryNeural'
  let tts: MsEdgeTTS | null = null
  try {
    tts = new MsEdgeTTS({ connectionTimeoutMs: 4500, synthesisTimeoutMs: 6500 })
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(text, { rate: '+4%', volume: '+0%', pitch: '+0Hz' })
    const chunks: Buffer[] = []
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const buf = Buffer.concat(chunks)
    if (buf.length < 256) return null
    return `data:audio/mpeg;base64,${buf.toString('base64')}`
  } catch {
    return null
  } finally {
    try {
      tts?.close()
    } catch {
      /* ignore */
    }
  }
}

export async function generateDjSpeech(req: DjSpeechRequest): Promise<DjSpeechResponse> {
  const settings = getSettings()
  const ctx = gatherContext()

  let text: string | null = null
  if (settings.aiDjApiKey) {
    text = await generateLlmScript(req, ctx, settings.aiDjApiKey, settings.aiDjLlmProvider)
  }
  if (!text) {
    text = buildLocalScript(req, ctx)
  }

  const audioDataUrl = await synthesizeEdgeTts(text, settings.aiDjVoice)
  return {
    text,
    audioDataUrl,
    voice: settings.aiDjVoice,
    engine: audioDataUrl ? 'edge-tts' : 'speech-synthesis'
  }
}
