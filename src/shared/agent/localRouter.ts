import {
  NAV_TARGET_LABELS,
  validateAgentAction,
  type AgentAction,
  type AgentAudioEffectKey,
  type AgentEqPresetName,
  type AgentNavigateTarget
} from './agentActions'
import { pickLocalReaction, type LocalReactionKey } from './personas'
import type { AgentEmotion, AgentPersonaPreset, VoiceCueKey } from './types'
import { mapLocalReactionToVoiceCue } from './voicePackManifest'

export type LocalRouteResult =
  | {
      matched: true
      actions: AgentAction[]
      replyText: string
      emotion: AgentEmotion
      source: 'local'
      voiceCueKey?: VoiceCueKey
    }
  | { matched: false }

function normalizeCommand(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'!?.,;()]+/g, ' ')
    .replace(/^(?:эй\s+|привет\s+|слушай\s+|агент\s+волна\s+|волна\s+|агент\s+|диджей\s+|dj\s+|пожалуйста\s+)+/i, '')
    .replace(/\s+(?:пожалуйста|плиз|please)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function makeMatched(
  persona: AgentPersonaPreset,
  userName: string | undefined,
  action: AgentAction,
  reactionKey: LocalReactionKey,
  value?: string | number
): LocalRouteResult {
  const checked = validateAgentAction(action)
  if (!checked.ok) return { matched: false }
  const { replyText, emotion } = pickLocalReaction(persona, reactionKey, { userName, value })
  const voiceCueKey = mapLocalReactionToVoiceCue(reactionKey)
  return {
    matched: true,
    actions: [checked.action],
    replyText,
    emotion,
    source: 'local',
    ...(voiceCueKey ? { voiceCueKey } : {})
  }
}

/**
 * Detects natural-language mood/vibe/dialogue requests that should go to Level 2 Cloud LLM
 * instead of being treated as a literal `play_query` track search.
 */
function isComplexMoodOrAlbumQuery(query: string): boolean {
  const q = query.toLowerCase()
  return (
    /(?:^|\s)(?:что[\s-]?нибудь|что[\s-]?то|подбери|посоветуй|собери|сделай\s+альбом|альбом|похожее\s+на|в\s+духе|под\s+настроение|для\s+(?:учебы|работы|сна|зала|тренировки|бега|кодинга|отдыха|ночи|дороги)|на\s+(?:ночь|вечер|утро)|меланхолич|спокойн|грустн|весел|бодр|энергичн|расслаб|без\s+вокала|инструментальн)/i.test(
      q
    ) ||
    /\b(?:something|recommend|similar\s+to|mood|vibe\s+for|workout|study|sleep|relaxing|melancholic)\b/i.test(q)
  )
}

function parseMinutesRuEn(text: string): number | null {
  const minMatch = /(\d{1,3})\s*(?:мин(?:ут[аы]?|\.)?|minutes?|mins?|m\b)/i.exec(text)
  if (minMatch) return Number(minMatch[1])
  const hourMatch = /(\d{1,2})\s*(?:час(?:а|ов)?|hours?|hrs?|h\b)/i.exec(text)
  if (hourMatch) return Number(hourMatch[1]) * 60
  const bareNum = /(?:таймер|timer|через)\s+(?:сна\s+)?(?:на\s+)?(\d{1,3})\b/i.exec(text)
  if (bareNum) return Number(bareNum[1])
  return null
}

function parseDurationSeconds(text: string): number | null {
  const mmss = /(\d{1,2}):(\d{2})/.exec(text)
  if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2])
  const minSec = /(\d{1,2})\s*(?:мин(?:ут[уы]?|\.)?|minutes?|mins?)(?:\s+(\d{1,2})\s*(?:сек(?:унд[уы]?|\.)?|seconds?|secs?)?)?/i.exec(
    text
  )
  if (minSec) return Number(minSec[1]) * 60 + (minSec[2] ? Number(minSec[2]) : 0)
  const onlySec = /(\d{1,4})\s*(?:сек(?:унд[ауы]?|\.)?|seconds?|secs?|s\b)/i.exec(text)
  if (onlySec) return Number(onlySec[1])
  const bare = /\s(\d{1,3})$/.exec(text)
  if (bare) return Number(bare[1])
  return null
}

function resolveNavTarget(raw: string): AgentNavigateTarget | null {
  const t = raw.trim().toLowerCase()
  if (/^(?:главн(?:ую|ая)|домой|дом|home)$/.test(t)) return 'home'
  if (/^(?:мою\s+волну|моя\s+волна|волну|волна|my\s+wave|wave)$/.test(t)) return 'wave'
  if (/^(?:дэйлист|дейлист|дей\s*лист|дэй\s*лист|daylist)$/.test(t)) return 'daylist'
  if (/^(?:любимые(?:\s+треки)?|лайки|избранное|мне\s+нравится|likes|liked|favorites)$/.test(t)) return 'likes'
  if (/^(?:плейлисты|мои\s+плейлисты|playlists)$/.test(t)) return 'playlists'
  if (/^(?:библиотеку|библиотека|медиатеку|медиатека|мою\s+медиатеку|library)$/.test(t)) return 'library'
  if (/^(?:локальную\s+библиотеку|локальные(?:\s+треки)?|local(?:\s+library)?)$/.test(t)) return 'local'
  if (/^(?:скачанное|скачанные(?:\s+треки)?|загрузки|офлайн|downloads|offline)$/.test(t)) return 'downloads'
  if (/^(?:радио|radio)$/.test(t)) return 'radio'
  if (/^(?:поиск|search)$/.test(t)) return 'search'
  if (/^(?:импорт|импорт\s+плейлистов|import)$/.test(t)) return 'import'
  if (/^(?:настройки|параметры|settings)$/.test(t)) return 'settings'
  return null
}

/**
 * Level 1 Offline Local Router (0 ms, 0 tokens, 0 internet).
 * Handles all common RU & EN Wave player commands deterministically.
 */
export function routeLocalCommand(
  rawText: string,
  opts: { persona: AgentPersonaPreset; userName?: string }
): LocalRouteResult {
  const { persona, userName } = opts
  const clean = normalizeCommand(rawText)
  if (!clean) return { matched: false }

  // 1. Audio Effects & Reset (highest priority — before search/play/navigation)
  if (
    /^(?:сбрось|выключи|отключи|отруби|убери|очисти|reset|clear|disable|turn\s+off|switch\s+off)\s+(?:все\s+)?(?:аудио[\s-]?)?(?:эффекты|fx|effects)(?:\s+и\s+эквалайзер)?$/i.test(
      clean
    ) ||
    /^(?:без\s+эффектов|чистый\s+звук|обычный\s+звук|нормальный\s+звук|стандартный\s+звук|верни\s+обычный\s+звук|normal\s+sound|clean\s+sound|no\s+effects)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'reset_effects' }, 'reset_effects')
  }

  const fxMatch =
    /^(?:(включи|вруби|выключи|отключи|отруби|убери|сбрось|активируй|поставь|запусти|сделай|добавь|накинь|переключи|enable|disable|turn\s+on|turn\s+off|switch\s+on|switch\s+off|activate|deactivate|toggle)\s+)?(?:(?:эффект|режим|звук|аудио)\s+)?(8d\s*(?:audio|sound|звук|аудио)?|8д\s*(?:аудио|звук)?|8\s*d(?:\s*(?:audio|sound|звук|аудио))?|объемный\s+звук|объемное\s+аудио|slowed\s*(?:\+|и|and|&|\/)?\s*reverb|slowed|reverb|слоуд\s*(?:\+|и|and|&|\/)?\s*реверб|слоу\s*(?:\+|и|and|&|\/)?\s*реверб|слоуд|слоу|реверб|замедление|замедли(?:\s+(?:трек|песню|музыку|звук))?|медленнее|nightcore|найт\s*кор|ускорь(?:\s+(?:трек|песню|музыку|звук))?|ускорение|быстрее|басс?\s*буст|bass\s*boost|басы|вокал|vocal)(?:\s+(?:эффект|режим|звук))?$/i.exec(
      clean
    )
  if (fxMatch) {
    const verb = (fxMatch[1] || '').toLowerCase()
    const target = fxMatch[2].toLowerCase()
    const isSpeedAction = /^(?:ускорь|быстрее|замедли|медленнее)/.test(target)
    const enable =
      /^(?:включи|вруби|активируй|поставь|запусти|сделай|добавь|накинь|enable|turn\s+on|switch\s+on|activate)$/.test(
        verb
      ) || (!verb && isSpeedAction)
    const disable = /^(?:выключи|отключи|отруби|убери|сбрось|disable|turn\s+off|switch\s+off|deactivate)$/.test(verb)
    let effect: AgentAudioEffectKey
    let label: string
    if (target.includes('8') || target.includes('объемн')) {
      effect = 'audio8d'
      label = '8D Audio'
    } else if (
      target.includes('night') ||
      target.includes('найт') ||
      target.includes('ускор') ||
      target.includes('быстр')
    ) {
      effect = 'nightcore'
      label = 'Nightcore'
    } else if (target.includes('bass') || target.includes('бас')) {
      effect = 'bassBoost'
      label = 'Bass Boost'
    } else if (target.includes('vocal') || target.includes('вокал')) {
      effect = 'vocal'
      label = 'Вокал EQ'
    } else {
      effect = 'slowedReverb'
      label = 'Slowed+Reverb'
    }
    return makeMatched(
      persona,
      userName,
      { type: 'toggle_effect', effect, ...(enable ? { enabled: true } : disable ? { enabled: false } : {}) },
      disable ? 'effect_off' : 'effect_on',
      label
    )
  }

  // 2. Game Mode (Игровой режим)
  if (
    /^(?:включи|активируй|запусти|enable|turn\s+on)\s+(?:игровой\s+режим|режим\s+игры|game\s*mode)$/i.test(clean) ||
    /^(?:игровой\s+режим|game\s*mode)\s+(?:вкл|on)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'set_game_mode', enabled: true }, 'game_mode_on')
  }
  if (
    /^(?:выключи|отключи|убери|disable|turn\s+off)\s+(?:игровой\s+режим|режим\s+игры|game\s*mode)$/i.test(clean) ||
    /^(?:игровой\s+режим|game\s*mode)\s+(?:выкл|off)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'set_game_mode', enabled: false }, 'game_mode_off')
  }
  if (/^(?:переключи\s+)?(?:игровой\s+режим|game\s*mode|toggle\s+game\s*mode)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_game_mode' }, 'game_mode_toggle')
  }

  // 2. Mini Player (MiniWidget)
  if (
    /^(?:открой|включи|покажи|запусти|open|show|enable)\s+(?:мини[\s-]?плеер|мини[\s-]?виджет|компактный\s+режим|mini[\s-]?player|mini[\s-]?widget)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'toggle_mini_player', open: true }, 'mini_open')
  }
  if (
    /^(?:закрой|выключи|скрой|убери|close|hide|disable)\s+(?:мини[\s-]?плеер|мини[\s-]?виджет|компактный\s+режим|mini[\s-]?player|mini[\s-]?widget)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'toggle_mini_player', open: false }, 'mini_close')
  }
  if (/^(?:переключи\s+)?(?:мини[\s-]?плеер|мини[\s-]?виджет|mini[\s-]?player|toggle\s+mini[\s-]?player)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'toggle_mini_player' }, 'mini_toggle')
  }

  // 3. Snowfall & New Year Atmosphere (before play_new_year so "новогоднюю тему" routes cleanly)
  if (/^(?:включи|запусти|покажи|enable|turn\s+on)\s+(?:снег|снегопад|snow|snowfall)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_snow', enabled: true }, 'snow_on')
  }
  if (/^(?:выключи|отключи|убери|скрой|disable|turn\s+off)\s+(?:снег|снегопад|snow|snowfall)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_snow', enabled: false }, 'snow_off')
  }
  if (
    /^(?:включи|активируй|поставь|enable|turn\s+on)\s+(?:новогоднюю\s+(?:тему|атмосферу)|новогодний\s+фон|елку|новогоднюю\s+елку|new\s+year\s+theme)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_new_year_theme', enabled: true }, 'ny_theme_on')
  }
  if (
    /^(?:выключи|отключи|убери|disable|turn\s+off)\s+(?:новогоднюю\s+(?:тему|атмосферу)|новогодний\s+фон|елку|новогоднюю\s+елку|new\s+year\s+theme)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_new_year_theme', enabled: false }, 'ny_theme_off')
  }

  // 4. Lyrics & Queue
  if (
    /^(?:открой|покажи|включи|open|show)\s+(?:текст(?:\s+песни|\s+трека)?|слова(?:\s+песни)?|караоке|lyrics)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'toggle_lyrics', open: true }, 'lyrics_open')
  }
  if (/^(?:закрой|скрой|выключи|убери|close|hide)\s+(?:текст(?:\s+песни|\s+трека)?|слова(?:\s+песни)?|караоке|lyrics)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'toggle_lyrics', open: false }, 'lyrics_close')
  }
  if (/^(?:текст(?:\s+песни|\s+трека)?|караоке|lyrics)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'toggle_lyrics' }, 'lyrics_toggle')
  }
  if (/^(?:(?:открой|покажи|open|show)\s+)?(?:очередь(?:\s+треков|\s+воспроизведения)?|queue)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'open_queue' }, 'open_queue')
  }

  // 5. Navigation between Wave sections
  const navMatch =
    /^(?:открой|перейди\s+в|перейди\s+на|покажи|зайди\s+в|open|go\s+to|show)\s+(?:раздел\s+|вкладку\s+)?(.+)$/i.exec(clean)
  if (navMatch) {
    const target = resolveNavTarget(navMatch[1])
    if (target) {
      return makeMatched(persona, userName, { type: 'navigate', target }, 'navigate', NAV_TARGET_LABELS[target])
    }
  }
  const directNav = resolveNavTarget(clean)
  if (directNav && directNav !== 'wave') {
    return makeMatched(persona, userName, { type: 'navigate', target: directNav }, 'navigate', NAV_TARGET_LABELS[directNav])
  }

  // 6. Track Moments (Stage 2)
  if (
    /^(?:играй\s+)?(?:только\s+моменты|моменты\s+трека|включи\s+моменты|режим\s+моментов|moments\s+only|only\s+moments|play\s+moments)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_moment_mode', mode: 'moments' }, 'moment_only')
  }
  if (
    /^(?:играй\s+)?(?:целиком|весь\s+трек|полный\s+трек|играй\s+полностью|обычный\s+режим|выключи\s+моменты|play\s+full|full\s+track)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_moment_mode', mode: 'full' }, 'moment_full')
  }
  if (
    /^(?:включи\s+)?(?:a[\s–-]?b\s*loop|а[\s–-]?б\s*(?:луп|цикл|повтор)|зацикли\s+момент|повтор\s+момента|ab\s+loop)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_moment_mode', mode: 'abLoop' }, 'moment_ab')
  }

  // 7. Sleep Timer
  if (
    /^(?:отмени|выключи|убери|сбрось|останови|cancel|stop|off|disable)\s+(?:таймер(?:\s+сна)?|sleep\s*timer)$/i.test(
      clean
    ) ||
    /^(?:таймер(?:\s+сна)?|sleep\s*timer)\s+(?:выкл|выключи|отмена|off|cancel)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'cancel_sleep_timer' }, 'sleep_cancel')
  }
  if (
    /(?:таймер(?:\s+сна)?|sleep\s*timer|выключи(?:сь)?|останови(?:сь)?).*(?:в\s+конце\s+трека|после\s+(?:этого\s+)?трека|end\s+of\s+track|after\s+track)/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'set_sleep_timer', mode: 'trackEnd' }, 'sleep_track_end')
  }
  if (/(?:таймер(?:\s+сна)?|sleep\s*timer|выключи\s+музыку\s+через|выключи\s+через|останови\s+через)/i.test(clean)) {
    const mins = parseMinutesRuEn(clean)
    if (mins != null && mins >= 1 && mins <= 180) {
      return makeMatched(persona, userName, { type: 'set_sleep_timer', mode: 'minutes', minutes: mins }, 'sleep_minutes', mins)
    }
  }

  // 8. Relative & Exact Seeking
  const relForward =
    /^(?:(?:перемотай|промотай|отмотай|мотай|прыгни|перейди|seek|skip|jump)\s+)?(?:вперед|forward)\s+(?:на\s+)?(.+)$/i.exec(
      clean
    ) || /^(?:перемотай|промотай)\s+(?:на\s+)?(\d{1,3}\s*(?:сек(?:унд[ауы]?|\.)?|мин(?:ут[ауы]?|\.)?))\s+вперед$/i.exec(clean)
  if (relForward) {
    const sec = parseDurationSeconds(relForward[1])
    if (sec != null && sec > 0 && sec <= 600) {
      return makeMatched(persona, userName, { type: 'seek_relative', deltaSeconds: sec }, 'seek_forward', sec)
    }
  }

  const relBack =
    /^(?:(?:перемотай|промотай|отмотай|мотай|верни|seek|rewind|jump)\s+)?(?:назад|back|backward|rewind)\s+(?:на\s+)?(.+)$/i.exec(
      clean
    ) ||
    /^(?:перемотай|отмотай)\s+(?:на\s+)?(\d{1,3}\s*(?:сек(?:унд[ауы]?|\.)?|мин(?:ут[ауы]?|\.)?))\s+назад$/i.exec(clean) ||
    /^rewind\s+(.+)$/i.exec(clean)
  if (relBack) {
    const sec = parseDurationSeconds(relBack[1])
    if (sec != null && sec > 0 && sec <= 600) {
      return makeMatched(persona, userName, { type: 'seek_relative', deltaSeconds: -sec }, 'seek_backward', sec)
    }
  }

  const exactSeek = /^(?:перемотай|перемотка|отмотай|seek)\s+(?:на\s+|к\s+|to\s+)?(.+)$/i.exec(clean)
  if (exactSeek) {
    const sec = parseDurationSeconds(exactSeek[1])
    if (sec != null && sec >= 0) {
      const mm = Math.floor(sec / 60)
      const ss = String(Math.floor(sec % 60)).padStart(2, '0')
      return makeMatched(persona, userName, { type: 'seek', seconds: sec }, 'seek', `${mm}:${ss}`)
    }
  }

  // 9. Playback: Pause / Play / Next / Prev
  if (/^(?:пауза|стоп|останови|поставь\s+на\s+паузу|приостанови|pause|stop)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'pause' }, 'pause')
  }
  if (/^(?:продолжи|продолжай|играй|пуск|плей|возобнови|включи\s+обратно|сними\s+с\s+паузы|play|resume|continue)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'play' }, 'play')
  }
  if (/^(?:дальше|следующий(?:\s+трек)?|скип|скипни|пропусти(?:\s+трек)?|некст|next(?:\s+track)?|skip)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'next' }, 'next')
  }
  if (/^(?:назад|предыдущий(?:\s+трек)?|прошлый(?:\s+трек)?|верни\s+трек|prev|previous(?:\s+track)?|back)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'prev' }, 'prev')
  }

  // 10. Repeat, Shuffle, Like / Unlike / Dislike
  if (
    /^(?:включи\s+)?(?:повтор\s+(?:трека|этого\s+трека|одного|1)|зацикли\s+трек|repeat\s+one|loop\s+track)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'set_repeat', mode: 'one' }, 'repeat_one')
  }
  if (/^(?:включи\s+)?(?:повтор\s+(?:всех|очереди|плейлиста)|repeat\s+all)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_repeat', mode: 'all' }, 'repeat_all')
  }
  if (/^(?:выключи|отключи|убери)\s+повтор|^(?:повтор\s+выкл|repeat\s+off|no\s+repeat)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_repeat', mode: 'off' }, 'repeat_off')
  }
  if (/^(?:включи\s+)?(?:шаффл|шафл|перемешай(?:\s+треки|\s+очередь)?|перемешивание|shuffle(?:\s+on)?)$/i.test(clean)) {
    const explicitOn = /(?:включи|перемешай|shuffle\s+on)/i.test(clean)
    return makeMatched(
      persona,
      userName,
      explicitOn ? { type: 'toggle_shuffle', enabled: true } : { type: 'toggle_shuffle' },
      explicitOn ? 'shuffle_on' : 'shuffle_toggle'
    )
  }
  if (/^(?:выключи|отключи)\s+(?:шаффл|шафл|перемешивание)|^(?:shuffle\s+off)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'toggle_shuffle', enabled: false }, 'shuffle_off')
  }
  if (
    /^(?:убери\s+лайк|сними\s+лайк|удали\s+из\s+(?:любимых|избранного)|разлайк|unlike(?:\s+track)?)$/i.test(clean)
  ) {
    return makeMatched(persona, userName, { type: 'unlike_current' }, 'unlike')
  }
  if (
    /^(?:дизлайк|дизлайкни|поставь\s+дизлайк|не\s+нравится(?:\s+(?:этот\s+)?трек)?|убери\s+этот\s+трек|больше\s+не\s+рекомендуй|не\s+рекомендуй|dislike(?:\s+track)?)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'dislike_current' }, 'dislike')
  }
  if (
    /^(?:лайк|лайкни|поставь\s+лайк|нравится|мне\s+нравится|в\s+любимые|в\s+избранное|добавь\s+в\s+(?:любимые|избранное)|like(?:\s+this|\s+track)?|favorite)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'like_current' }, 'like')
  }

  // 11. Volume & Mute
  if (/^(?:выключи\s+звук|без\s+звука|замуть|мьют|мут|mute)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'mute', muted: true }, 'mute_on')
  }
  if (/^(?:включи\s+звук|верни\s+звук|размуть|анмьют|unmute)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'mute', muted: false }, 'mute_off')
  }
  const exactVolMatch =
    /^(?:сделай\s+|поставь\s+|установи\s+)?(?:громкость|звук|volume)\s+(?:на\s+|to\s+)?(\d{1,3})\s*%?$/i.exec(clean)
  if (exactVolMatch) {
    const pct = Math.max(0, Math.min(100, Number(exactVolMatch[1])))
    return makeMatched(persona, userName, { type: 'set_volume', volume: pct / 100 }, 'volume_set', pct)
  }
  if (/^(?:тише|потише|сделай\s+потише|сделай\s+тише|убавь(?:\s+звук|\s+громкость)?|quieter|volume\s+down|softer)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'adjust_volume', delta: -0.15 }, 'volume_down')
  }
  if (/^(?:громче|погромче|сделай\s+погромче|сделай\s+громче|прибавь(?:\s+звук|\s+громкость)?|louder|volume\s+up)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'adjust_volume', delta: 0.15 }, 'volume_up')
  }

  // 14. Equalizer Presets
  if (/^(?:выключи|отключи|сбрось)\s+(?:эквалайзер|eq)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'set_eq_preset', preset: 'off' }, 'eq_preset', 'off')
  }
  const eqMatch =
    /^(?:включи\s+|поставь\s+)?(?:эквалайзер|пресет(?:\s+эквалайзера)?|eq)\s+(плоский|бас|басы|басс\s*буст|вокал|яркий|рок|электроника|flat|bass|vocal|bright|rock|electronic)$/i.exec(
      clean
    )
  if (eqMatch) {
    const rawPreset = eqMatch[1].toLowerCase()
    const map: Record<string, AgentEqPresetName> = {
      плоский: 'Плоский',
      flat: 'Плоский',
      бас: 'Бас',
      басы: 'Бас',
      'басс буст': 'Бас',
      bass: 'Бас',
      вокал: 'Вокал',
      vocal: 'Вокал',
      яркий: 'Яркий',
      bright: 'Яркий',
      рок: 'Рок',
      rock: 'Рок',
      электроника: 'Электроника',
      electronic: 'Электроника'
    }
    const preset = map[rawPreset]
    if (preset) {
      return makeMatched(persona, userName, { type: 'set_eq_preset', preset }, 'eq_preset', preset)
    }
  }

  // 15. My Wave, Vibe Switch, Track Radio, Mood Mix, New Year Compilation
  if (/^(?:смени|поменяй|другой)\s+(?:вайб(?:\s+волны)?|настроение\s+волны)|^(?:change\s+vibe)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'change_wave_vibe' }, 'change_vibe')
  }
  if (/^(?:включи|запусти|открой|start)?\s*(?:радио\s+по\s+(?:этому\s+)?треку|трек[\s-]?радио|track\s+radio)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'start_track_radio' }, 'track_radio')
  }
  const moodMixMatch =
    /^(?:включи|запусти|поставь)\s+микс\s+(?:для\s+)?(фокуса|работы|тренировки|зала|чилла|отдыха|focus|gym|chill)$/i.exec(clean)
  if (moodMixMatch) {
    const m = moodMixMatch[1].toLowerCase()
    const mood =
      m === 'фокуса' || m === 'работы' || m === 'focus'
        ? 'focus'
        : m === 'тренировки' || m === 'зала' || m === 'gym'
          ? 'gym'
          : 'chill'
    const label = mood === 'focus' ? 'Фокус' : mood === 'gym' ? 'Тренировка' : 'Чилл'
    return makeMatched(persona, userName, { type: 'start_mood_mix', mood }, 'mood_mix', label)
  }
  if (/^(?:(?:включи|запусти|поставь|start|play)\s+)?(?:мою\s+волну|моя\s+волна|волну|my\s+wave)$/i.test(clean)) {
    return makeMatched(persona, userName, { type: 'start_my_wave' }, 'start_wave')
  }
  if (
    /^(?:(?:включи|запусти|поставь|start|play)\s+)?(?:новогодн(?:яя|юю)\s+подборк[ау]|новогодний\s+плейлист|новогодние\s+хиты|новый\s+год|новогоднее\s+настроение|new\s+year(?:\s+playlist)?)$/i.test(
      clean
    )
  ) {
    return makeMatched(persona, userName, { type: 'play_new_year' }, 'play_new_year')
  }

  // 16. Play query ("включи [название/артист]" / "play [track]")
  const playMatch =
    /^(?:включи|поставь|сыграй|найди\s+и\s+включи|play)\s+(?:трек\s+|песню\s+|артиста\s+|исполнителя\s+|плейлист\s+)?(.+)$/i.exec(
      clean
    )
  if (playMatch) {
    const query = playMatch[1].trim()
    if (query.length >= 2 && query.length <= 140 && !isComplexMoodOrAlbumQuery(query)) {
      const kind = /(?:^|\s)(?:артиста|исполнителя)(?:\s|$)/i.test(clean)
        ? 'artist'
        : /(?:^|\s)плейлист(?:\s|$)/i.test(clean)
          ? 'playlist'
          : 'track'
      return makeMatched(persona, userName, { type: 'play_query', query, kind }, 'play_query', query)
    }
  }

  return { matched: false }
}
