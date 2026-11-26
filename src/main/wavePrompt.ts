import type { DjLlmProvider, WaveEnergy, WavePromptProfile } from '../shared/types'
import { getSettings } from './db'

interface LocalKeywordRule {
  pattern: RegExp
  genres: string[]
  seedArtists?: string[]
  bpm?: [number, number]
  energy?: WaveEnergy
  instrumental?: boolean
  label: string
}

const LOCAL_RULES: LocalKeywordRule[] = [
  {
    pattern: /(ноч|дожд|ливень|спокойн|чилл|chill|rain|night|calm|sleep|уют|тихо|relax|ambient|эмбиент|лоу-?фай|lo-?fi)/i,
    genres: ['ambient', 'lo-fi', 'chillhop', 'synthwave'],
    seedArtists: ['Nujabes', 'Bonobo', 'Tycho', 'Ólafur Arnalds'],
    bpm: [70, 100],
    energy: 'low',
    label: 'Ночной чилл'
  },
  {
    pattern: /(синтвейв|ретровейв|synthwave|retrowave|киберпанк|cyberpunk|неон|80s|восьмидесят|vaporwave)/i,
    genres: ['synthwave', 'retrowave', 'electronic'],
    seedArtists: ['Kavinsky', 'The Midnight', 'Timecop1983', 'Carpenter Brut'],
    bpm: [92, 124],
    energy: 'medium',
    label: 'Синтвейв-атмосфера'
  },
  {
    pattern: /(поездк|дорог|машин|тачк|трасс|drive|road|highway|cruis|авто)/i,
    genres: ['synthwave', 'electronic', 'indie', 'deep house'],
    seedArtists: ['Kavinsky', 'The Weeknd', 'RÜFÜS DU SOL'],
    bpm: [96, 126],
    energy: 'medium',
    label: 'Дорожный вайб'
  },
  {
    pattern: /(спорт|качал|тренир|бег|gym|workout|фонк|phonk|агрессив|драйв|жестк|жёстк|кач|энерг|hard|bass|бас)/i,
    genres: ['phonk', 'electronic', 'rock', 'trap', 'metal'],
    seedArtists: ['Kordhell', 'DVRST', 'Ghostemane', 'PlayaPhonk'],
    bpm: [130, 170],
    energy: 'high',
    label: 'Максимум энергии'
  },
  {
    pattern: /(без слов|инструментал|фокус|кодинг|программ|учеб|учёб|работ|концентрац|focus|coding|study|instrumental|piano|пианин|классик)/i,
    genres: ['instrumental', 'lo-fi', 'ambient', 'classical'],
    seedArtists: ['Ludovico Einaudi', 'Max Richter', 'Lofi Girl', 'Nils Frahm'],
    bpm: [68, 108],
    energy: 'low',
    instrumental: true,
    label: 'Фокус без слов'
  },
  {
    pattern: /(груст|меланхол|печал|депресс|осен|думер|doomer|пост-?панк|post-?punk|sad|lonely)/i,
    genres: ['post-punk', 'indie', 'alternative', 'acoustic'],
    seedArtists: ['Molchat Doma', 'Cigarettes After Sex', 'Radiohead', 'Kino'],
    bpm: [76, 114],
    energy: 'low',
    label: 'Меланхоличный поток'
  },
  {
    pattern: /(вечеринк|тус|танц|клуб|party|dance|хаус|house|техно|techno|рейв|rave|dnb|drum and bass|драм)/i,
    genres: ['house', 'techno', 'dance', 'electronic', 'drum and bass'],
    seedArtists: ['Fred again..', 'Disclosure', 'Calvin Harris', 'Peggy Gou'],
    bpm: [122, 150],
    energy: 'high',
    label: 'Танцевальный ритм'
  },
  {
    pattern: /(джаз|jazz|соул|soul|r&b|rnb|блюз|blues|кофе|coffee|кафе|акустик|acoustic)/i,
    genres: ['jazz', 'soul', 'r&b', 'acoustic'],
    seedArtists: ['Frank Ocean', 'Daniel Caesar', 'Tom Misch', 'Norah Jones'],
    bpm: [72, 105],
    energy: 'low',
    label: 'Уютный соул и джаз'
  },
  {
    pattern: /(рок|rock|панк|punk|метал|metal|гранж|grunge|гитар|guitar|альтернатив)/i,
    genres: ['rock', 'alternative', 'indie rock', 'metal'],
    seedArtists: ['Arctic Monkeys', 'Linkin Park', 'Muse', 'Bring Me The Horizon'],
    bpm: [112, 155],
    energy: 'high',
    label: 'Рок-волна'
  },
  {
    pattern: /(рэп|rap|хип-?хоп|hip-?hop|трэп|trap|бит|флоу|underground)/i,
    genres: ['hip-hop', 'rap', 'trap'],
    seedArtists: ['Travis Scott', 'Kendrick Lamar', 'J. Cole', 'Drake'],
    bpm: [88, 142],
    energy: 'medium',
    label: 'Хип-хоп и грув'
  },
  {
    pattern: /(утр|бодр|солн|лет|радост|позитив|happy|morning|summer|sunny|свеж)/i,
    genres: ['pop', 'indie pop', 'funk', 'nu disco'],
    seedArtists: ['Daft Punk', 'Dua Lipa', 'Tame Impala', 'Jungle'],
    bpm: [108, 130],
    energy: 'medium',
    label: 'Бодрое настроение'
  }
]

function sanitizeProfile(
  rawPrompt: string,
  parsed: Partial<WavePromptProfile>,
  via: 'llm' | 'local'
): WavePromptProfile {
  const genres = Array.isArray(parsed.genres)
    ? parsed.genres.map((g) => String(g || '').trim()).filter(Boolean).slice(0, 6)
    : []
  const seed_artists = Array.isArray(parsed.seed_artists)
    ? parsed.seed_artists.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 6)
    : []
  const rawRange = Array.isArray(parsed.target_bpm_range) ? parsed.target_bpm_range : [90, 125]
  const minBpm = Math.max(50, Math.min(200, Math.round(Number(rawRange[0]) || 90)))
  const maxBpm = Math.max(minBpm + 10, Math.min(220, Math.round(Number(rawRange[1]) || 125)))
  const energy: WaveEnergy =
    parsed.energy === 'low' || parsed.energy === 'high' ? parsed.energy : 'medium'
  const moodClean = String(parsed.mood_label || '').trim()
  const fallbackLabel = rawPrompt.trim().slice(0, 42)
  const mood_label = moodClean ? moodClean.slice(0, 48) : fallbackLabel.charAt(0).toUpperCase() + fallbackLabel.slice(1)

  return {
    rawPrompt: rawPrompt.trim(),
    genres: genres.length ? genres : ['electronic', 'indie', 'pop'],
    seed_artists,
    target_bpm_range: [minBpm, maxBpm],
    energy,
    instrumental_only: Boolean(parsed.instrumental_only),
    mood_label,
    via
  }
}

function parseLocally(rawPrompt: string): WavePromptProfile {
  const clean = rawPrompt.trim()
  const genres = new Set<string>()
  const seedArtists = new Set<string>()
  let minSum = 0
  let maxSum = 0
  let bpmHits = 0
  let energyVotes = { low: 0, medium: 0, high: 0 }
  let instrumentalOnly = false
  const labels: string[] = []

  for (const rule of LOCAL_RULES) {
    if (rule.pattern.test(clean)) {
      for (const g of rule.genres) genres.add(g)
      for (const a of rule.seedArtists ?? []) seedArtists.add(a)
      if (rule.bpm) {
        minSum += rule.bpm[0]
        maxSum += rule.bpm[1]
        bpmHits++
      }
      if (rule.energy) energyVotes[rule.energy]++
      if (rule.instrumental) instrumentalOnly = true
      labels.push(rule.label)
    }
  }

  // If user didn't match any preset keyword, pass their own words as genre/search seed
  if (!genres.size) {
    const words = clean
      .split(/[,.;]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
    for (const w of words.slice(0, 3)) genres.add(w)
  }

  const targetBpm: [number, number] =
    bpmHits > 0 ? [Math.round(minSum / bpmHits), Math.round(maxSum / bpmHits)] : [92, 128]

  let energy: WaveEnergy = 'medium'
  if (energyVotes.high > energyVotes.low && energyVotes.high >= energyVotes.medium) energy = 'high'
  else if (energyVotes.low > energyVotes.high && energyVotes.low >= energyVotes.medium) energy = 'low'

  const labelText =
    clean.length <= 42
      ? clean.charAt(0).toUpperCase() + clean.slice(1)
      : labels[0] || `${clean.slice(0, 38)}…`

  return sanitizeProfile(
    clean,
    {
      genres: [...genres].slice(0, 5),
      seed_artists: [...seedArtists].slice(0, 5),
      target_bpm_range: targetBpm,
      energy,
      instrumental_only: instrumentalOnly,
      mood_label: labelText
    },
    'local'
  )
}

function extractJsonObject(text: string): Partial<WavePromptProfile> | null {
  const stripped = text
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(stripped.slice(start, end + 1)) as Partial<WavePromptProfile>
  } catch {
    return null
  }
}

async function parseWithLlm(
  prompt: string,
  apiKey: string,
  provider: DjLlmProvider
): Promise<WavePromptProfile | null> {
  const mode =
    provider !== 'auto'
      ? provider
      : apiKey.startsWith('AIza')
        ? 'gemini'
        : apiKey.startsWith('sk-')
          ? 'openai'
          : 'gemini'

  const systemPrompt = [
    'You are a music recommendation planner for Wave Player.',
    'Convert the user mood/activity description into STRICT valid JSON ONLY (no markdown, no explanation):',
    '{',
    '  "genres": string[],            // 2-5 English music genre tags suitable for Deezer/SoundCloud search',
    '  "seed_artists": string[],      // 3-5 well-known artists matching this mood',
    '  "target_bpm_range": [min, max],// integer BPM bounds, e.g. [75, 105]',
    '  "energy": "low" | "medium" | "high",',
    '  "instrumental_only": boolean,',
    '  "mood_label": string           // concise Russian display badge (2-4 words, e.g. "Ночной синтвейв")',
    '}'
  ].join('\n')

  try {
    if (mode === 'gemini') {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              maxOutputTokens: 260,
              temperature: 0.4,
              responseMimeType: 'application/json'
            }
          }),
          signal: AbortSignal.timeout(9000)
        }
      )
      if (!r.ok) return null
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const j = (await r.json()) as any
      const txt = String(j?.candidates?.[0]?.content?.parts?.[0]?.text ?? '')
      const obj = extractJsonObject(txt)
      return obj ? sanitizeProfile(prompt, obj, 'llm') : null
    }

    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt }
        ],
        max_tokens: 240,
        temperature: 0.4
      }),
      signal: AbortSignal.timeout(9000)
    })
    if (!r.ok) return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j = (await r.json()) as any
    const txt = String(j?.choices?.[0]?.message?.content ?? '')
    const obj = extractJsonObject(txt)
    return obj ? sanitizeProfile(prompt, obj, 'llm') : null
  } catch {
    return null
  }
}

export async function parseWavePrompt(rawPrompt: string): Promise<WavePromptProfile> {
  const clean = rawPrompt.trim()
  if (!clean) {
    return parseLocally('Сбалансированный поток')
  }
  const settings = getSettings()
  if (settings.aiDjApiKey) {
    const llmResult = await parseWithLlm(clean, settings.aiDjApiKey, settings.aiDjLlmProvider)
    if (llmResult) return llmResult
  }
  return parseLocally(clean)
}
