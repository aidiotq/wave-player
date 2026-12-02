import type { AgentAction } from './agentActions'
import type { LocalReactionKey } from './personas'
import type { AgentEmotion, AgentPersonaPreset } from './types'
import voicePackData from './voicePackData.json'

export type VoicePackPreset = 'cute' | 'tsundere'

export type ChatEmotionVoiceCueKey =
  | 'chat_happy'
  | 'chat_wink'
  | 'chat_tsundere'
  | 'chat_chill'
  | 'chat_thinking'
  | 'chat_neutral'

export type VoiceCueKey =
  | 'greeting'
  | 'listening_ack'
  | 'play'
  | 'pause'
  | 'next'
  | 'prev'
  | 'seek'
  | 'shuffle_on'
  | 'repeat_on'
  | 'volume_up'
  | 'volume_down'
  | 'volume_set'
  | 'game_mode_on'
  | 'game_mode_off'
  | 'mini_player_on'
  | 'mini_player_off'
  | 'moments_on'
  | 'moments_full'
  | 'effect_on'
  | 'effect_off'
  | 'effects_reset'
  | 'timer_set'
  | 'timer_cancel'
  | 'like'
  | 'dislike'
  | 'between_tracks'
  | 'new_year_greeting'
  | 'done_generic'
  | 'error_generic'
  | ChatEmotionVoiceCueKey

export interface VoicePackPhrase {
  /** Clean text displayed in chat */
  text: string
  /** Text with explicit `+` before stressed vowel for F5-TTS_RUSSIAN */
  stressText: string
}

export const VOICE_PACK_PRESETS: readonly VoicePackPreset[] = ['cute', 'tsundere'] as const

export const VOICE_CUE_KEYS: readonly VoiceCueKey[] = [
  'greeting',
  'listening_ack',
  'play',
  'pause',
  'next',
  'prev',
  'seek',
  'shuffle_on',
  'repeat_on',
  'volume_up',
  'volume_down',
  'volume_set',
  'game_mode_on',
  'game_mode_off',
  'mini_player_on',
  'mini_player_off',
  'moments_on',
  'moments_full',
  'effect_on',
  'effect_off',
  'effects_reset',
  'timer_set',
  'timer_cancel',
  'like',
  'dislike',
  'between_tracks',
  'new_year_greeting',
  'done_generic',
  'error_generic',
  'chat_happy',
  'chat_wink',
  'chat_tsundere',
  'chat_chill',
  'chat_thinking',
  'chat_neutral'
] as const

export interface VoicePackManifestData {
  cute: Record<VoiceCueKey, readonly VoicePackPhrase[]>
  tsundere?: Partial<Record<VoiceCueKey, readonly VoicePackPhrase[]>>
}

export const VOICE_PACK_MANIFEST: VoicePackManifestData =
  voicePackData as unknown as VoicePackManifestData

export interface VoicePackFileEntry {
  preset: VoicePackPreset
  cueKey: VoiceCueKey
  /** 1-based variation index used in filename `<cueKey>_<index>.mp3` */
  index: number
  filename: string
  relativePath: string
  text: string
  stressText: string
}

/**
 * Maps Agent Wave persona preset to offline voice pack preset.
 * `tsundere` maps to `'tsundere'` (with automatic runtime fallback to `'cute'` if missing).
 */
export function personaToVoicePackPreset(persona?: AgentPersonaPreset | string): VoicePackPreset {
  return persona === 'tsundere' ? 'tsundere' : 'cute'
}

export function isVoiceCueKey(raw: unknown): raw is VoiceCueKey {
  return typeof raw === 'string' && (VOICE_CUE_KEYS as readonly string[]).includes(raw)
}

/**
 * Maps any AgentEmotion to its free-chat anime voice reaction cue (`chat_<emotion>`).
 */
export function emotionToChatVoiceCue(emotion?: AgentEmotion | string): ChatEmotionVoiceCueKey {
  switch (emotion) {
    case 'happy':
      return 'chat_happy'
    case 'wink':
      return 'chat_wink'
    case 'tsundere':
      return 'chat_tsundere'
    case 'chill':
      return 'chat_chill'
    case 'thinking':
      return 'chat_thinking'
    case 'neutral':
    default:
      return 'chat_neutral'
  }
}

/**
 * Returns every expected offline audio file entry in `resources/voice/pack/<preset>/<cueKey>_<n>.mp3`.
 * Defaults to `'cute'` (the built-in zero-config anime pack); optional `'tsundere'` only includes defined overrides.
 */
export function getVoicePackFileEntries(
  presetFilter: VoicePackPreset | 'all' = 'cute'
): VoicePackFileEntry[] {
  const presets: readonly VoicePackPreset[] =
    presetFilter === 'all' ? VOICE_PACK_PRESETS : [presetFilter]
  const out: VoicePackFileEntry[] = []

  for (const preset of presets) {
    const presetMap = preset === 'cute' ? VOICE_PACK_MANIFEST.cute : VOICE_PACK_MANIFEST.tsundere
    if (!presetMap) continue
    for (const cueKey of VOICE_CUE_KEYS) {
      const phrases = presetMap[cueKey]
      if (!phrases || phrases.length === 0) continue
      for (let i = 0; i < phrases.length; i++) {
        const index = i + 1
        const filename = `${cueKey}_${index}.mp3`
        out.push({
          preset,
          cueKey,
          index,
          filename,
          relativePath: `${preset}/${filename}`,
          text: phrases[i].text,
          stressText: phrases[i].stressText
        })
      }
    }
  }

  return out
}

export function getTotalExpectedVoicePackFiles(preset: VoicePackPreset = 'cute'): number {
  return getVoicePackFileEntries(preset).length
}

/**
 * Picks a display phrase from the voice pack manifest with automatic fallback to `cute`.
 */
export function pickVoicePackPhrase(
  cueKey: VoiceCueKey,
  persona: AgentPersonaPreset = 'cute_anime',
  preferredIndex?: number
): VoicePackPhrase | null {
  const preset = personaToVoicePackPreset(persona)
  const presetPhrases = preset === 'tsundere' ? VOICE_PACK_MANIFEST.tsundere?.[cueKey] : undefined
  const phrases = presetPhrases && presetPhrases.length > 0 ? presetPhrases : VOICE_PACK_MANIFEST.cute[cueKey] ?? []
  if (phrases.length === 0) return null
  if (typeof preferredIndex === 'number' && preferredIndex >= 1 && preferredIndex <= phrases.length) {
    return phrases[preferredIndex - 1]
  }
  return phrases[Math.floor(Math.random() * phrases.length)]
}

export function pickVoicePackLine(
  cueKey: VoiceCueKey,
  persona: AgentPersonaPreset = 'cute_anime',
  preferredIndex?: number
): string {
  return pickVoicePackPhrase(cueKey, persona, preferredIndex)?.text ?? ''
}

/**
 * Maps a LocalRouter reaction key to an offline voice-pack cue key.
 * Returns `undefined` for dynamic queries (`play_query`) so `agentBus` plays a `chat_<emotion>` anime reaction.
 */
export function mapLocalReactionToVoiceCue(reactionKey: LocalReactionKey): VoiceCueKey | undefined {
  switch (reactionKey) {
    case 'play':
      return 'play'
    case 'pause':
      return 'pause'
    case 'next':
      return 'next'
    case 'prev':
      return 'prev'
    case 'seek':
    case 'seek_forward':
    case 'seek_backward':
      return 'seek'
    case 'shuffle_on':
    case 'shuffle_toggle':
      return 'shuffle_on'
    case 'shuffle_off':
      return 'done_generic'
    case 'repeat_one':
    case 'repeat_all':
      return 'repeat_on'
    case 'repeat_off':
      return 'done_generic'
    case 'volume_up':
      return 'volume_up'
    case 'volume_down':
    case 'mute_on':
      return 'volume_down'
    case 'volume_set':
    case 'mute_off':
      return 'volume_set'
    case 'game_mode_on':
      return 'game_mode_on'
    case 'game_mode_off':
      return 'game_mode_off'
    case 'game_mode_toggle':
      return 'done_generic'
    case 'mini_open':
      return 'mini_player_on'
    case 'mini_close':
      return 'mini_player_off'
    case 'mini_toggle':
      return 'done_generic'
    case 'moment_only':
    case 'moment_ab':
      return 'moments_on'
    case 'moment_full':
      return 'moments_full'
    case 'effect_on':
    case 'eq_preset':
      return 'effect_on'
    case 'effect_off':
      return 'effect_off'
    case 'reset_effects':
      return 'effects_reset'
    case 'sleep_minutes':
    case 'sleep_track_end':
      return 'timer_set'
    case 'sleep_cancel':
      return 'timer_cancel'
    case 'like':
      return 'like'
    case 'dislike':
      return 'dislike'
    case 'unlike':
    case 'navigate':
    case 'lyrics_open':
    case 'lyrics_close':
    case 'lyrics_toggle':
    case 'open_queue':
    case 'snow_on':
    case 'snow_off':
    case 'ny_theme_on':
    case 'ny_theme_off':
    case 'start_wave':
    case 'change_vibe':
    case 'track_radio':
    case 'mood_mix':
      return 'done_generic'
    case 'play_new_year':
      return 'new_year_greeting'
    case 'play_query':
      return undefined
    case 'offline_fallback':
      return 'error_generic'
    default:
      return undefined
  }
}

/**
 * Infers an offline voice-pack cue key from an executed AgentAction.
 */
export function mapActionToVoiceCue(action: AgentAction): VoiceCueKey | undefined {
  switch (action.type) {
    case 'play':
      return 'play'
    case 'pause':
      return 'pause'
    case 'toggle_playback':
      return 'play'
    case 'next':
      return 'next'
    case 'prev':
      return 'prev'
    case 'seek':
    case 'seek_relative':
      return 'seek'
    case 'toggle_shuffle':
      return action.enabled === false ? 'done_generic' : 'shuffle_on'
    case 'set_repeat':
      return action.mode === 'off' ? 'done_generic' : 'repeat_on'
    case 'adjust_volume':
      return action.delta >= 0 ? 'volume_up' : 'volume_down'
    case 'set_volume':
      return 'volume_set'
    case 'mute':
      return action.muted === false ? 'volume_set' : 'volume_down'
    case 'set_game_mode':
      return action.enabled === false ? 'game_mode_off' : 'game_mode_on'
    case 'toggle_mini_player':
      return action.open === false ? 'mini_player_off' : 'mini_player_on'
    case 'set_moment_mode':
      return action.mode === 'full' ? 'moments_full' : 'moments_on'
    case 'toggle_effect':
      return action.enabled === false ? 'effect_off' : 'effect_on'
    case 'set_eq_preset':
      return action.preset === 'off' ? 'effect_off' : 'effect_on'
    case 'reset_effects':
      return 'effects_reset'
    case 'set_sleep_timer':
      return 'timer_set'
    case 'cancel_sleep_timer':
      return 'timer_cancel'
    case 'like_current':
      return 'like'
    case 'dislike_current':
      return 'dislike'
    case 'play_new_year':
      return 'new_year_greeting'
    case 'play_query':
    case 'queue_wave_tracks':
    case 'generate_album':
      // Dynamic content — fall through to `chat_<emotion>` reaction in agentBus
      return undefined
    default:
      return 'done_generic'
  }
}
