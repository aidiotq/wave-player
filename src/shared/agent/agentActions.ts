import type { MomentPlaybackMode, MoodKind, Track, WaveSource } from '../types'

export const AGENT_EQ_PRESET_NAMES = [
  'Плоский',
  'Бас',
  'Вокал',
  'Яркий',
  'Рок',
  'Электроника',
  'off'
] as const

export type AgentEqPresetName = (typeof AGENT_EQ_PRESET_NAMES)[number]

export type AgentAudioEffectKey = 'slowedReverb' | 'nightcore' | 'audio8d' | 'bassBoost' | 'vocal'

export type AgentRepeatMode = 'off' | 'all' | 'one'

export type AgentSearchKind = 'track' | 'artist' | 'playlist'

export type AgentNavigateTarget =
  | 'home'
  | 'wave'
  | 'daylist'
  | 'likes'
  | 'playlists'
  | 'library'
  | 'local'
  | 'downloads'
  | 'radio'
  | 'search'
  | 'import'
  | 'settings'

export type AgentAction =
  // Playback control & seeking
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle_playback' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; seconds: number }
  | { type: 'seek_relative'; deltaSeconds: number }
  | { type: 'set_repeat'; mode: AgentRepeatMode }
  | { type: 'toggle_shuffle'; enabled?: boolean }
  | { type: 'like_current' }
  | { type: 'unlike_current' }
  | { type: 'dislike_current' }
  // Volume, audio effects & equalizer
  | { type: 'set_volume'; volume: number }
  | { type: 'adjust_volume'; delta: number }
  | { type: 'mute'; muted?: boolean }
  | { type: 'toggle_effect'; effect: AgentAudioEffectKey; enabled?: boolean }
  | { type: 'set_eq_preset'; preset: AgentEqPresetName }
  | { type: 'reset_effects' }
  // App modes, windows & visual atmosphere
  | { type: 'set_game_mode'; enabled?: boolean }
  | { type: 'toggle_mini_player'; open?: boolean }
  | { type: 'navigate'; target: AgentNavigateTarget }
  | { type: 'toggle_lyrics'; open?: boolean }
  | { type: 'open_queue' }
  | { type: 'set_snow'; enabled?: boolean }
  | { type: 'set_new_year_theme'; enabled?: boolean }
  // Search, Wave, Radio & playback launch
  | { type: 'play_query'; query: string; kind?: AgentSearchKind }
  | { type: 'start_my_wave'; source?: WaveSource; vibe?: string }
  | { type: 'change_wave_vibe' }
  | { type: 'start_track_radio' }
  | { type: 'start_mood_mix'; mood: MoodKind }
  | { type: 'play_new_year' }
  | { type: 'generate_album'; prompt: string }
  | { type: 'queue_wave_tracks'; mode: 'replace_next' | 'append'; tracks: Track[] }
  // Sleep timer
  | { type: 'set_sleep_timer'; mode: 'minutes'; minutes: number }
  | { type: 'set_sleep_timer'; mode: 'trackEnd' }
  | { type: 'cancel_sleep_timer' }
  // Track moments (Stage 2)
  | { type: 'set_moment_mode'; mode: MomentPlaybackMode }

export const ALLOWED_AGENT_ACTION_TYPES = new Set<AgentAction['type']>([
  'play',
  'pause',
  'toggle_playback',
  'next',
  'prev',
  'seek',
  'seek_relative',
  'set_repeat',
  'toggle_shuffle',
  'like_current',
  'unlike_current',
  'dislike_current',
  'set_volume',
  'adjust_volume',
  'mute',
  'toggle_effect',
  'set_eq_preset',
  'reset_effects',
  'set_game_mode',
  'toggle_mini_player',
  'navigate',
  'toggle_lyrics',
  'open_queue',
  'set_snow',
  'set_new_year_theme',
  'play_query',
  'start_my_wave',
  'change_wave_vibe',
  'start_track_radio',
  'start_mood_mix',
  'play_new_year',
  'generate_album',
  'queue_wave_tracks',
  'set_sleep_timer',
  'cancel_sleep_timer',
  'set_moment_mode'
])

/** Explicit bounds for schema validation */
export const AGENT_ACTION_LIMITS = {
  MIN_VOLUME: 0,
  MAX_VOLUME: 1,
  MIN_VOLUME_DELTA: -0.5,
  MAX_VOLUME_DELTA: 0.5,
  MIN_SLEEP_MINUTES: 1,
  MAX_SLEEP_MINUTES: 180,
  MAX_SEEK_SECONDS: 86_400,
  MAX_RELATIVE_SEEK_SECONDS: 600,
  MAX_QUERY_CHARS: 160,
  MAX_PROMPT_CHARS: 240,
  MAX_ACTIONS_PER_TURN: 6
} as const

const ALLOWED_REPEAT_MODES = new Set<string>(['off', 'all', 'one'])
const ALLOWED_EFFECTS = new Set<string>(['slowedReverb', 'nightcore', 'audio8d', 'bassBoost', 'vocal'])
const ALLOWED_EQ_PRESETS = new Set<string>(AGENT_EQ_PRESET_NAMES)
const ALLOWED_MOMENT_MODES = new Set<string>(['moments', 'full', 'abLoop'])
const ALLOWED_SEARCH_KINDS = new Set<string>(['track', 'artist', 'playlist'])
const ALLOWED_WAVE_SOURCES = new Set<string>(['auto', 'autonomous', 'yandex', 'soundcloud', 'hybrid'])
const ALLOWED_MOOD_KINDS = new Set<string>(['focus', 'gym', 'chill'])
const ALLOWED_NAV_TARGETS = new Set<string>([
  'home',
  'wave',
  'daylist',
  'likes',
  'playlists',
  'library',
  'local',
  'downloads',
  'radio',
  'search',
  'import',
  'settings'
])

/** Rejects any payload attempting system/file/shell execution fields */
const FORBIDDEN_KEYS = new Set<string>([
  'cmd',
  'command',
  'exec',
  'shell',
  'eval',
  'script',
  'filePath',
  'filepath',
  'path',
  'fs',
  'spawn',
  'process',
  '__proto__',
  'constructor',
  'prototype'
])

function sanitizeTextField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function normalizeEqPreset(raw: unknown): AgentEqPresetName | null {
  const s = sanitizeTextField(raw, 40)
  if (!s) return null
  if (ALLOWED_EQ_PRESETS.has(s)) return s as AgentEqPresetName
  const low = s.toLowerCase()
  const aliases: Record<string, AgentEqPresetName> = {
    flat: 'Плоский',
    плоский: 'Плоский',
    bass: 'Бас',
    bassboost: 'Бас',
    'bass boost': 'Бас',
    бас: 'Бас',
    басы: 'Бас',
    'басс буст': 'Бас',
    'бас буст': 'Бас',
    vocal: 'Вокал',
    вокал: 'Вокал',
    bright: 'Яркий',
    яркий: 'Яркий',
    rock: 'Рок',
    рок: 'Рок',
    electronic: 'Электроника',
    электроника: 'Электроника',
    edm: 'Электроника',
    off: 'off',
    выкл: 'off',
    выключить: 'off'
  }
  return aliases[low] ?? null
}

function normalizeEffectKey(raw: unknown): AgentAudioEffectKey | null {
  const s = sanitizeTextField(raw, 40)
  if (ALLOWED_EFFECTS.has(s)) return s as AgentAudioEffectKey
  const low = s.toLowerCase().replace(/[\s_+-]+/g, '')
  if (low === 'slowedreverb' || low === 'slowed' || low === 'reverb' || low === 'реверб' || low === 'слоудреверб') {
    return 'slowedReverb'
  }
  if (low === 'nightcore' || low === 'найткор') return 'nightcore'
  if (low === 'audio8d' || low === '8d' || low === '8даудио' || low === '8д') return 'audio8d'
  if (low === 'bassboost' || low === 'bass' || low === 'басбуст' || low === 'бассбуст' || low === 'бас') {
    return 'bassBoost'
  }
  if (low === 'vocal' || low === 'вокал') return 'vocal'
  return null
}

function normalizeNavTarget(raw: unknown): AgentNavigateTarget | null {
  const s = sanitizeTextField(raw, 40).toLowerCase()
  if (!s) return null
  if (ALLOWED_NAV_TARGETS.has(s)) return s as AgentNavigateTarget
  const aliases: Record<string, AgentNavigateTarget> = {
    liked: 'likes',
    favorites: 'likes',
    любимые: 'likes',
    главная: 'home',
    волна: 'wave',
    дэйлист: 'daylist',
    дейлист: 'daylist',
    плейлисты: 'playlists',
    библиотека: 'library',
    медиатека: 'library',
    локальная: 'local',
    скачанное: 'downloads',
    загрузки: 'downloads',
    радио: 'radio',
    поиск: 'search',
    импорт: 'import',
    настройки: 'settings'
  }
  return aliases[s] ?? null
}

function hasForbiddenKeys(obj: Record<string, unknown>): boolean {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true
  }
  return false
}

export type ValidateActionResult =
  | { ok: true; action: AgentAction }
  | { ok: false; error: string }

/**
 * Validates and normalizes any candidate action against the strict whitelist.
 * Returns { ok: false } for unknown actions, invalid types, out-of-range values,
 * or forbidden system/file fields.
 */
export function validateAgentAction(raw: unknown): ValidateActionResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Action must be a plain object' }
  }
  const obj = raw as Record<string, unknown>
  if (hasForbiddenKeys(obj)) {
    return { ok: false, error: 'Forbidden action field detected' }
  }

  // Normalize camelCase aliases that LLMs occasionally emit
  const rawType = typeof obj.type === 'string' ? obj.type.trim() : ''
  const aliasMap: Record<string, AgentAction['type']> = {
    setGameMode: 'set_game_mode',
    toggleGameMode: 'set_game_mode',
    toggleMiniPlayer: 'toggle_mini_player',
    setEffect: 'toggle_effect',
    toggleEffect: 'toggle_effect',
    seekRelative: 'seek_relative',
    toggleShuffle: 'toggle_shuffle',
    setRepeat: 'set_repeat',
    likeCurrent: 'like_current',
    unlikeCurrent: 'unlike_current',
    dislikeCurrent: 'dislike_current',
    resetEffects: 'reset_effects',
    toggleLyrics: 'toggle_lyrics',
    openQueue: 'open_queue'
  }
  const type = (aliasMap[rawType] ?? rawType) as AgentAction['type']

  if (!ALLOWED_AGENT_ACTION_TYPES.has(type)) {
    return { ok: false, error: `Unknown or disallowed action type: ${rawType || '(empty)'}` }
  }

  switch (type) {
    case 'play':
      return { ok: true, action: { type: 'play' } }
    case 'pause':
      return { ok: true, action: { type: 'pause' } }
    case 'toggle_playback':
      return { ok: true, action: { type: 'toggle_playback' } }
    case 'next':
      return { ok: true, action: { type: 'next' } }
    case 'prev':
      return { ok: true, action: { type: 'prev' } }
    case 'like_current':
      return { ok: true, action: { type: 'like_current' } }
    case 'unlike_current':
      return { ok: true, action: { type: 'unlike_current' } }
    case 'dislike_current':
      return { ok: true, action: { type: 'dislike_current' } }
    case 'reset_effects':
      return { ok: true, action: { type: 'reset_effects' } }
    case 'open_queue':
      return { ok: true, action: { type: 'open_queue' } }
    case 'change_wave_vibe':
      return { ok: true, action: { type: 'change_wave_vibe' } }
    case 'start_track_radio':
      return { ok: true, action: { type: 'start_track_radio' } }
    case 'play_new_year':
      return { ok: true, action: { type: 'play_new_year' } }
    case 'cancel_sleep_timer':
      return { ok: true, action: { type: 'cancel_sleep_timer' } }

    case 'seek': {
      const sec = Number(obj.seconds)
      if (!Number.isFinite(sec) || sec < 0 || sec > AGENT_ACTION_LIMITS.MAX_SEEK_SECONDS) {
        return { ok: false, error: 'seek.seconds must be within 0..86400' }
      }
      return { ok: true, action: { type: 'seek', seconds: Math.round(sec * 10) / 10 } }
    }

    case 'seek_relative': {
      const delta = Number(obj.deltaSeconds ?? obj.seconds ?? obj.delta)
      if (
        !Number.isFinite(delta) ||
        delta === 0 ||
        Math.abs(delta) > AGENT_ACTION_LIMITS.MAX_RELATIVE_SEEK_SECONDS
      ) {
        return { ok: false, error: 'seek_relative.deltaSeconds must be non-zero within -600..600' }
      }
      return { ok: true, action: { type: 'seek_relative', deltaSeconds: Math.round(delta * 10) / 10 } }
    }

    case 'set_repeat': {
      const mode = typeof obj.mode === 'string' ? obj.mode.trim() : ''
      if (!ALLOWED_REPEAT_MODES.has(mode)) {
        return { ok: false, error: 'set_repeat.mode must be off | all | one' }
      }
      return { ok: true, action: { type: 'set_repeat', mode: mode as AgentRepeatMode } }
    }

    case 'toggle_shuffle': {
      if (obj.enabled !== undefined && typeof obj.enabled !== 'boolean') {
        return { ok: false, error: 'toggle_shuffle.enabled must be boolean' }
      }
      return {
        ok: true,
        action: obj.enabled === undefined ? { type: 'toggle_shuffle' } : { type: 'toggle_shuffle', enabled: obj.enabled }
      }
    }

    case 'set_volume': {
      let vol = Number(obj.volume)
      if (!Number.isFinite(vol)) {
        return { ok: false, error: 'set_volume.volume must be a finite number' }
      }
      if (vol > 1 && vol <= 100) {
        vol = vol / 100
      }
      if (vol < AGENT_ACTION_LIMITS.MIN_VOLUME || vol > AGENT_ACTION_LIMITS.MAX_VOLUME) {
        return { ok: false, error: 'set_volume.volume must be within 0..1' }
      }
      return { ok: true, action: { type: 'set_volume', volume: Math.round(vol * 100) / 100 } }
    }

    case 'adjust_volume': {
      const delta = Number(obj.delta)
      if (
        !Number.isFinite(delta) ||
        delta < AGENT_ACTION_LIMITS.MIN_VOLUME_DELTA ||
        delta > AGENT_ACTION_LIMITS.MAX_VOLUME_DELTA ||
        delta === 0
      ) {
        return { ok: false, error: 'adjust_volume.delta must be within -0.5..0.5' }
      }
      return { ok: true, action: { type: 'adjust_volume', delta: Math.round(delta * 100) / 100 } }
    }

    case 'mute': {
      if (obj.muted !== undefined && typeof obj.muted !== 'boolean') {
        return { ok: false, error: 'mute.muted must be boolean' }
      }
      return {
        ok: true,
        action: obj.muted === undefined ? { type: 'mute' } : { type: 'mute', muted: obj.muted }
      }
    }

    case 'toggle_effect': {
      const effect = normalizeEffectKey(obj.effect)
      if (!effect) {
        return { ok: false, error: 'toggle_effect.effect must be slowedReverb | nightcore | audio8d | bassBoost | vocal' }
      }
      if (obj.enabled !== undefined && typeof obj.enabled !== 'boolean') {
        return { ok: false, error: 'toggle_effect.enabled must be boolean' }
      }
      return {
        ok: true,
        action:
          obj.enabled === undefined
            ? { type: 'toggle_effect', effect }
            : { type: 'toggle_effect', effect, enabled: obj.enabled }
      }
    }

    case 'set_eq_preset': {
      const preset = normalizeEqPreset(obj.preset)
      if (!preset) {
        return { ok: false, error: 'Invalid EQ preset name' }
      }
      return { ok: true, action: { type: 'set_eq_preset', preset } }
    }

    case 'set_game_mode': {
      if (obj.enabled !== undefined && typeof obj.enabled !== 'boolean') {
        return { ok: false, error: 'set_game_mode.enabled must be boolean' }
      }
      return {
        ok: true,
        action: obj.enabled === undefined ? { type: 'set_game_mode' } : { type: 'set_game_mode', enabled: obj.enabled }
      }
    }

    case 'toggle_mini_player': {
      const flag = obj.open !== undefined ? obj.open : obj.enabled
      if (flag !== undefined && typeof flag !== 'boolean') {
        return { ok: false, error: 'toggle_mini_player.open must be boolean' }
      }
      return {
        ok: true,
        action: flag === undefined ? { type: 'toggle_mini_player' } : { type: 'toggle_mini_player', open: flag }
      }
    }

    case 'navigate': {
      const target = normalizeNavTarget(obj.target ?? obj.view)
      if (!target) {
        return { ok: false, error: 'Invalid navigate.target' }
      }
      return { ok: true, action: { type: 'navigate', target } }
    }

    case 'toggle_lyrics': {
      const flag = obj.open !== undefined ? obj.open : obj.enabled
      if (flag !== undefined && typeof flag !== 'boolean') {
        return { ok: false, error: 'toggle_lyrics.open must be boolean' }
      }
      return {
        ok: true,
        action: flag === undefined ? { type: 'toggle_lyrics' } : { type: 'toggle_lyrics', open: flag }
      }
    }

    case 'set_snow': {
      if (obj.enabled !== undefined && typeof obj.enabled !== 'boolean') {
        return { ok: false, error: 'set_snow.enabled must be boolean' }
      }
      return {
        ok: true,
        action: obj.enabled === undefined ? { type: 'set_snow' } : { type: 'set_snow', enabled: obj.enabled }
      }
    }

    case 'set_new_year_theme': {
      if (obj.enabled !== undefined && typeof obj.enabled !== 'boolean') {
        return { ok: false, error: 'set_new_year_theme.enabled must be boolean' }
      }
      return {
        ok: true,
        action:
          obj.enabled === undefined ? { type: 'set_new_year_theme' } : { type: 'set_new_year_theme', enabled: obj.enabled }
      }
    }

    case 'start_mood_mix': {
      const mood = typeof obj.mood === 'string' ? obj.mood.trim().toLowerCase() : ''
      if (!ALLOWED_MOOD_KINDS.has(mood)) {
        return { ok: false, error: 'start_mood_mix.mood must be focus | gym | chill' }
      }
      return { ok: true, action: { type: 'start_mood_mix', mood: mood as MoodKind } }
    }

    case 'play_query': {
      const query = sanitizeTextField(obj.query, AGENT_ACTION_LIMITS.MAX_QUERY_CHARS)
      if (!query) {
        return { ok: false, error: 'play_query.query must be a non-empty string' }
      }
      const rawKind = typeof obj.kind === 'string' ? obj.kind.trim() : ''
      const kind = ALLOWED_SEARCH_KINDS.has(rawKind) ? (rawKind as AgentSearchKind) : undefined
      return {
        ok: true,
        action: kind ? { type: 'play_query', query, kind } : { type: 'play_query', query }
      }
    }

    case 'start_my_wave': {
      const rawSource = typeof obj.source === 'string' ? obj.source.trim() : ''
      const source = ALLOWED_WAVE_SOURCES.has(rawSource) ? (rawSource as WaveSource) : undefined
      const vibe = sanitizeTextField(obj.vibe, 100) || undefined
      return {
        ok: true,
        action: {
          type: 'start_my_wave',
          ...(source ? { source } : {}),
          ...(vibe ? { vibe } : {})
        }
      }
    }

    case 'generate_album': {
      const prompt = sanitizeTextField(obj.prompt, AGENT_ACTION_LIMITS.MAX_PROMPT_CHARS)
      if (!prompt) {
        return { ok: false, error: 'generate_album.prompt must be non-empty' }
      }
      return { ok: true, action: { type: 'generate_album', prompt } }
    }

    case 'queue_wave_tracks': {
      const mode = obj.mode === 'append' ? 'append' : 'replace_next'
      if (!Array.isArray(obj.tracks) || obj.tracks.length === 0) {
        return { ok: false, error: 'queue_wave_tracks.tracks must be a non-empty array' }
      }
      const safeTracks: Track[] = []
      for (const item of obj.tracks.slice(0, 24)) {
        if (!item || typeof item !== 'object') continue
        const tr = item as Track
        if (typeof tr.id !== 'string' || !tr.id.trim() || typeof tr.title !== 'string' || typeof tr.artist !== 'string') {
          continue
        }
        if (tr.source === 'local') continue
        safeTracks.push(tr)
      }
      if (!safeTracks.length) {
        return { ok: false, error: 'queue_wave_tracks contains no valid tracks' }
      }
      return { ok: true, action: { type: 'queue_wave_tracks', mode, tracks: safeTracks } }
    }

    case 'set_sleep_timer': {
      if (obj.mode === 'trackEnd') {
        return { ok: true, action: { type: 'set_sleep_timer', mode: 'trackEnd' } }
      }
      const mins = Math.round(Number(obj.minutes))
      if (
        !Number.isFinite(mins) ||
        mins < AGENT_ACTION_LIMITS.MIN_SLEEP_MINUTES ||
        mins > AGENT_ACTION_LIMITS.MAX_SLEEP_MINUTES
      ) {
        return {
          ok: false,
          error: `set_sleep_timer.minutes must be ${AGENT_ACTION_LIMITS.MIN_SLEEP_MINUTES}..${AGENT_ACTION_LIMITS.MAX_SLEEP_MINUTES}`
        }
      }
      return { ok: true, action: { type: 'set_sleep_timer', mode: 'minutes', minutes: mins } }
    }

    case 'set_moment_mode': {
      const mode = typeof obj.mode === 'string' ? obj.mode.trim() : ''
      if (!ALLOWED_MOMENT_MODES.has(mode)) {
        return { ok: false, error: 'set_moment_mode.mode must be moments | full | abLoop' }
      }
      return { ok: true, action: { type: 'set_moment_mode', mode: mode as MomentPlaybackMode } }
    }
  }
}

export function validateAgentActions(rawList: unknown): AgentAction[] {
  if (!Array.isArray(rawList)) return []
  const validated: AgentAction[] = []
  for (const item of rawList) {
    if (validated.length >= AGENT_ACTION_LIMITS.MAX_ACTIONS_PER_TURN) break
    const res = validateAgentAction(item)
    if (res.ok) validated.push(res.action)
  }
  return validated
}

/**
 * Converts a Gemini FunctionCall ({ name, args }) directly into a validated AgentAction.
 */
export function convertToolCallToAgentAction(name: string, args: Record<string, unknown> | undefined): AgentAction | null {
  const safeArgs = args && typeof args === 'object' ? args : {}
  const res = validateAgentAction({ type: name, ...safeArgs })
  return res.ok ? res.action : null
}

/**
 * Official Gemini API FunctionDeclarations derived directly from the whitelist.
 * Automatically picked up by agentCloud.ts.
 */
export const AGENT_GEMINI_TOOL_DECLARATIONS = [
  {
    name: 'play',
    description: 'Возобновить воспроизведение текущего трека',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'pause',
    description: 'Поставить воспроизведение на паузу',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'next',
    description: 'Переключить на следующий трек',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'prev',
    description: 'Вернуться к предыдущему треку или началу текущего',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'seek',
    description: 'Перемотать текущий трек на точную позицию в секундах',
    parameters: {
      type: 'OBJECT',
      properties: {
        seconds: { type: 'NUMBER', description: 'Позиция в секундах (>= 0)' }
      },
      required: ['seconds']
    }
  },
  {
    name: 'seek_relative',
    description: 'Перемотать текущий трек вперёд (+N) или назад (-N) на указанное число секунд',
    parameters: {
      type: 'OBJECT',
      properties: {
        deltaSeconds: { type: 'NUMBER', description: 'Смещение в секундах (-600..600)' }
      },
      required: ['deltaSeconds']
    }
  },
  {
    name: 'set_repeat',
    description: 'Установить режим повтора: off (выкл), all (все), one (один трек)',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: { type: 'STRING', enum: ['off', 'all', 'one'] }
      },
      required: ['mode']
    }
  },
  {
    name: 'toggle_shuffle',
    description: 'Включить, выключить или переключить перемешивание треков (shuffle)',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: { type: 'BOOLEAN', description: 'true включить, false выключить; не указывать для переключения' }
      }
    }
  },
  {
    name: 'like_current',
    description: 'Поставить лайк (добавить в любимые) текущему треку',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'unlike_current',
    description: 'Убрать лайк с текущего трека',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'dislike_current',
    description: 'Дизлайкнуть текущий трек (пропустить и больше не рекомендовать в волне)',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'set_volume',
    description: 'Установить точную громкость плеера от 0.0 до 1.0 (например 0.4 = 40%)',
    parameters: {
      type: 'OBJECT',
      properties: {
        volume: { type: 'NUMBER', description: 'Уровень громкости 0..1' }
      },
      required: ['volume']
    }
  },
  {
    name: 'adjust_volume',
    description: 'Изменить громкость относительно текущей на delta (-0.5..0.5)',
    parameters: {
      type: 'OBJECT',
      properties: {
        delta: { type: 'NUMBER', description: 'Изменение от -0.5 до +0.5' }
      },
      required: ['delta']
    }
  },
  {
    name: 'mute',
    description: 'Отключить или вернуть звук (mute)',
    parameters: {
      type: 'OBJECT',
      properties: {
        muted: { type: 'BOOLEAN' }
      }
    }
  },
  {
    name: 'toggle_effect',
    description: 'Включить или выключить аудио-эффект: slowedReverb, nightcore, audio8d, bassBoost или vocal',
    parameters: {
      type: 'OBJECT',
      properties: {
        effect: { type: 'STRING', enum: ['slowedReverb', 'nightcore', 'audio8d', 'bassBoost', 'vocal'] },
        enabled: { type: 'BOOLEAN' }
      },
      required: ['effect']
    }
  },
  {
    name: 'set_eq_preset',
    description: 'Включить пресет эквалайзера (Плоский, Бас, Вокал, Яркий, Рок, Электроника) или выключить (off)',
    parameters: {
      type: 'OBJECT',
      properties: {
        preset: { type: 'STRING', enum: ['Плоский', 'Бас', 'Вокал', 'Яркий', 'Рок', 'Электроника', 'off'] }
      },
      required: ['preset']
    }
  },
  {
    name: 'reset_effects',
    description: 'Сбросить все аудио-эффекты и эквалайзер на чистый звук',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'set_game_mode',
    description: 'Включить, выключить или переключить игровой режим (минимум нагрузки CPU/GPU)',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: { type: 'BOOLEAN', description: 'true включить, false выключить; не указывать для переключения' }
      }
    }
  },
  {
    name: 'toggle_mini_player',
    description: 'Открыть, закрыть или переключить мини-плеер поверх окон (MiniWidget)',
    parameters: {
      type: 'OBJECT',
      properties: {
        open: { type: 'BOOLEAN', description: 'true открыть, false закрыть; не указывать для переключения' }
      }
    }
  },
  {
    name: 'navigate',
    description: 'Перейти в раздел плеера Wave (главная, моя волна, дэйлист, любимые, плейлисты, библиотека, локальные, скачанное, радио, поиск, импорт, настройки)',
    parameters: {
      type: 'OBJECT',
      properties: {
        target: {
          type: 'STRING',
          enum: ['home', 'wave', 'daylist', 'likes', 'playlists', 'library', 'local', 'downloads', 'radio', 'search', 'import', 'settings']
        }
      },
      required: ['target']
    }
  },
  {
    name: 'toggle_lyrics',
    description: 'Открыть, закрыть или переключить текст песни (Караоке)',
    parameters: {
      type: 'OBJECT',
      properties: {
        open: { type: 'BOOLEAN' }
      }
    }
  },
  {
    name: 'open_queue',
    description: 'Открыть экран очереди воспроизведения / волны',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'set_snow',
    description: 'Включить или выключить эффект снегопада в интерфейсе',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: { type: 'BOOLEAN' }
      }
    }
  },
  {
    name: 'set_new_year_theme',
    description: 'Включить или выключить новогоднюю атмосферу/фон с ёлкой и снегом',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: { type: 'BOOLEAN' }
      }
    }
  },
  {
    name: 'play_query',
    description: 'Найти и сразу включить конкретный трек, артиста или плейлист',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
        kind: { type: 'STRING', enum: ['track', 'artist', 'playlist'] }
      },
      required: ['query']
    }
  },
  {
    name: 'start_my_wave',
    description: 'Запустить персональный бесконечный поток «Моя волна»',
    parameters: {
      type: 'OBJECT',
      properties: {
        vibe: { type: 'STRING' }
      }
    }
  },
  {
    name: 'change_wave_vibe',
    description: 'Сменить текущий вайб «Моей волны» на следующий',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'start_track_radio',
    description: 'Запустить радио по текущему треку (похожие композиции)',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'start_mood_mix',
    description: 'Запустить готовый микс по настроению: focus (фокус/работа), gym (тренировка), chill (отдых)',
    parameters: {
      type: 'OBJECT',
      properties: {
        mood: { type: 'STRING', enum: ['focus', 'gym', 'chill'] }
      },
      required: ['mood']
    }
  },
  {
    name: 'play_new_year',
    description: 'Запустить новогоднюю музыкальную подборку Wave',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'generate_album',
    description: 'Собрать готовый AI-альбом / плейлист из 12–20 треков по описанию',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'set_sleep_timer',
    description: 'Установить таймер сна на количество минут (1..180) или до конца текущего трека (trackEnd)',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: { type: 'STRING', enum: ['minutes', 'trackEnd'] },
        minutes: { type: 'INTEGER' }
      },
      required: ['mode']
    }
  },
  {
    name: 'cancel_sleep_timer',
    description: 'Отменить активный таймер сна',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'set_moment_mode',
    description: 'Переключить режим моментов трека: moments (только моменты), full (играть целиком), abLoop (A–B Loop)',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: { type: 'STRING', enum: ['moments', 'full', 'abLoop'] }
      },
      required: ['mode']
    }
  }
] as const

/**
 * Gemini Structured JSON responseSchema guaranteeing { replyText, emotion, actions[], moodTracks? }.
 */
export const AGENT_GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    replyText: {
      type: 'STRING',
      description: 'Короткая живая реплика на русском в стиле выбранного характера (1–2 предложения, без markdown)'
    },
    emotion: {
      type: 'STRING',
      enum: ['happy', 'wink', 'tsundere', 'chill', 'thinking', 'neutral']
    },
    actions: {
      type: 'ARRAY',
      description: 'Список действий из белого списка agentActions (пустой массив, если действий не требуется)',
      items: {
        type: 'OBJECT',
        properties: {
          type: {
            type: 'STRING',
            enum: [
              'play',
              'pause',
              'toggle_playback',
              'next',
              'prev',
              'seek',
              'seek_relative',
              'set_repeat',
              'toggle_shuffle',
              'like_current',
              'unlike_current',
              'dislike_current',
              'set_volume',
              'adjust_volume',
              'mute',
              'toggle_effect',
              'set_eq_preset',
              'reset_effects',
              'set_game_mode',
              'toggle_mini_player',
              'navigate',
              'toggle_lyrics',
              'open_queue',
              'set_snow',
              'set_new_year_theme',
              'play_query',
              'start_my_wave',
              'change_wave_vibe',
              'start_track_radio',
              'start_mood_mix',
              'play_new_year',
              'generate_album',
              'set_sleep_timer',
              'cancel_sleep_timer',
              'set_moment_mode'
            ]
          },
          seconds: { type: 'NUMBER' },
          deltaSeconds: { type: 'NUMBER' },
          mode: { type: 'STRING' },
          enabled: { type: 'BOOLEAN' },
          open: { type: 'BOOLEAN' },
          target: { type: 'STRING' },
          mood: { type: 'STRING' },
          volume: { type: 'NUMBER' },
          delta: { type: 'NUMBER' },
          muted: { type: 'BOOLEAN' },
          effect: { type: 'STRING' },
          preset: { type: 'STRING' },
          query: { type: 'STRING' },
          kind: { type: 'STRING' },
          vibe: { type: 'STRING' },
          prompt: { type: 'STRING' },
          minutes: { type: 'INTEGER' }
        },
        required: ['type']
      }
    },
    moodMode: {
      type: 'STRING',
      enum: ['none', 'replace_next', 'append'],
      description: 'Используй replace_next или append ТОЛЬКО если пользователь просит подобрать музыку под настроение/вайб'
    },
    moodTracks: {
      type: 'ARRAY',
      description: '8–10 реально существующих треков под запрошенное настроение (если moodMode != none)',
      items: {
        type: 'OBJECT',
        properties: {
          artist: { type: 'STRING' },
          title: { type: 'STRING' }
        },
        required: ['artist', 'title']
      }
    }
  },
  required: ['replyText', 'emotion', 'actions']
} as const

export const NAV_TARGET_LABELS: Record<AgentNavigateTarget, string> = {
  home: 'Главная',
  wave: 'Моя волна',
  daylist: 'Daylist',
  likes: 'Любимые треки',
  playlists: 'Плейлисты',
  library: 'Медиатека',
  local: 'Локальные треки',
  downloads: 'Скачанное',
  radio: 'Радио',
  search: 'Поиск',
  import: 'Импорт',
  settings: 'Настройки'
}

export function formatAgentActionBadge(action: AgentAction): string {
  switch (action.type) {
    case 'play':
      return '▶ Воспроизведение'
    case 'pause':
      return '⏸ Пауза'
    case 'toggle_playback':
      return '⏯ Пауза / Плей'
    case 'next':
      return '⏭ Следующий трек'
    case 'prev':
      return '⏮ Предыдущий трек'
    case 'seek':
      return `⏩ Перемотка ${Math.floor(action.seconds / 60)}:${String(Math.floor(action.seconds % 60)).padStart(2, '0')}`
    case 'seek_relative':
      return action.deltaSeconds > 0
        ? `⏩ Вперёд +${Math.round(action.deltaSeconds)} с`
        : `⏪ Назад ${Math.round(action.deltaSeconds)} с`
    case 'set_repeat':
      return action.mode === 'one' ? '🔂 Повтор трека' : action.mode === 'all' ? '🔁 Повтор очереди' : '🔁 Повтор выкл'
    case 'toggle_shuffle':
      return action.enabled === false ? '🔀 Шаффл выкл' : action.enabled === true ? '🔀 Шаффл вкл' : '🔀 Шаффл'
    case 'like_current':
      return '♥ Лайк треку'
    case 'unlike_current':
      return '♡ Убран лайк'
    case 'dislike_current':
      return '👎 Дизлайк и пропуск'
    case 'set_volume':
      return `🔊 Громкость ${Math.round(action.volume * 100)}%`
    case 'adjust_volume':
      return action.delta > 0 ? `🔊 Громче (+${Math.round(action.delta * 100)}%)` : `🔉 Тише (${Math.round(action.delta * 100)}%)`
    case 'mute':
      return action.muted === false ? '🔊 Звук вкл' : '🔇 Без звука'
    case 'toggle_effect': {
      const name =
        action.effect === 'audio8d'
          ? '8D Audio'
          : action.effect === 'slowedReverb'
            ? 'Slowed+Reverb'
            : action.effect === 'nightcore'
              ? 'Nightcore'
              : action.effect === 'bassBoost'
                ? 'Bass Boost'
                : 'Вокал EQ'
      return action.enabled === false ? `✨ ${name} выкл` : action.enabled === true ? `✨ ${name} вкл` : `✨ ${name}`
    }
    case 'set_eq_preset':
      return action.preset === 'off' ? '🎛 EQ выкл' : `🎛 EQ: ${action.preset}`
    case 'reset_effects':
      return '✨ Эффекты сброшены'
    case 'set_game_mode':
      return action.enabled === false
        ? '🎮 Игровой режим выкл'
        : action.enabled === true
          ? '🎮 Игровой режим вкл'
          : '🎮 Игровой режим'
    case 'toggle_mini_player':
      return action.open === false
        ? '🪟 Закрыть мини-плеер'
        : action.open === true
          ? '🪟 Мини-плеер'
          : '🪟 Переключить мини-плеер'
    case 'navigate':
      return `🧭 Раздел: ${NAV_TARGET_LABELS[action.target]}`
    case 'toggle_lyrics':
      return action.open === false ? '🎤 Закрыть текст' : action.open === true ? '🎤 Текст песни' : '🎤 Текст песни'
    case 'open_queue':
      return '📋 Очередь'
    case 'set_snow':
      return action.enabled === false ? '❄ Снег выкл' : '❄ Снег вкл'
    case 'set_new_year_theme':
      return action.enabled === false ? '🎄 Новогодняя тема выкл' : '🎄 Новогодняя тема вкл'
    case 'play_query':
      return `🔎 Включаю: ${action.query}`
    case 'start_my_wave':
      return action.vibe ? `🌊 Моя волна · ${action.vibe}` : '🌊 Моя волна'
    case 'change_wave_vibe':
      return '🌊 Смена вайба волны'
    case 'start_track_radio':
      return '📻 Радио по треку'
    case 'start_mood_mix':
      return `🎧 Микс: ${action.mood === 'focus' ? 'Фокус' : action.mood === 'gym' ? 'Тренировка' : 'Чилл'}`
    case 'play_new_year':
      return '❄ Новогодняя подборка'
    case 'generate_album':
      return `💿 AI-альбом: ${action.prompt.slice(0, 28)}`
    case 'queue_wave_tracks':
      return action.mode === 'append'
        ? `➕ В волну (+${action.tracks.length} тр.)`
        : `🌊 Обновлена волна (${action.tracks.length} тр.)`
    case 'set_sleep_timer':
      return action.mode === 'trackEnd' ? '🌙 Таймер: конец трека' : `🌙 Таймер: ${action.minutes} мин`
    case 'cancel_sleep_timer':
      return '🌙 Таймер отменён'
    case 'set_moment_mode':
      return action.mode === 'moments'
        ? '✂ Только моменты'
        : action.mode === 'abLoop'
          ? '🔁 A–B Loop'
          : '🎵 Играть целиком'
  }
}
