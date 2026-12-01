import type { DjGeneratedAlbum, Track } from '../types'
import type { AgentAction } from './agentActions'

export type AgentPersonaPreset = 'cute_anime' | 'tsundere' | 'chill_friend' | 'calm_dj'

export type AgentTalkativeness = 'off' | 'rare' | 'medium' | 'frequent'

export type AgentEmotion = 'happy' | 'wink' | 'tsundere' | 'chill' | 'thinking' | 'neutral'

export type AgentLifecycleState = 'idle' | 'listening' | 'thinking' | 'speaking'

export type AgentResponseSource = 'local' | 'cloud' | 'offline_fallback' | 'inter_track'

export interface AgentStateSnapshot {
  state: AgentLifecycleState
  emotion: AgentEmotion
  lastReplyText: string
  lastTranscript: string
  updatedAt: number
}

export interface AgentReplyEvent {
  replyText: string
  emotion: AgentEmotion
  actions: AgentAction[]
  source: AgentResponseSource
  timestamp: number
}

export interface AgentChatHistoryTurn {
  role: 'user' | 'agent'
  text: string
  emotion?: AgentEmotion
  actionSummary?: string
}

export interface AgentChatMessage {
  id: string
  role: 'user' | 'agent'
  text: string
  persona?: AgentPersonaPreset
  emotion?: AgentEmotion
  source?: AgentResponseSource
  actions?: AgentAction[]
  tracks?: Track[]
  album?: DjGeneratedAlbum | null
  timestamp: number
  error?: boolean
  openSettingsCta?: boolean
}

export interface AgentPlayerContext {
  playing: boolean
  volume: number
  muted: boolean
  repeat: 'off' | 'all' | 'one'
  shuffle: boolean
  waveMode: boolean
  momentMode: 'moments' | 'abLoop' | 'full'
  momentsCount: number
  audioEffects: {
    slowedReverb: boolean
    nightcore: boolean
    audio8d: boolean
  }
  sleepTimerActive: boolean
  currentTrack: Pick<Track, 'id' | 'artist' | 'title' | 'genre' | 'bpm' | 'duration'> | null
  queueTracks?: { id?: string; artist: string; title: string }[]
}

export interface AgentTurnRequest {
  message: string
  history: AgentChatHistoryTurn[]
  intent?: 'auto' | 'wave' | 'album'
  sessionRules?: string
  similarToCurrent?: boolean
  context?: AgentPlayerContext
}

export interface AgentTurnResponse {
  ok: true
  replyText: string
  emotion: AgentEmotion
  actions: AgentAction[]
  source: AgentResponseSource
  tracks?: Track[]
  album?: DjGeneratedAlbum | null
  usedModel?: string
  remainingRequests?: number
  dailyLimit?: number
  limitExceeded?: boolean
  openSettingsCta?: boolean
}

export type AgentTurnIpcResult =
  | AgentTurnResponse
  | {
      ok: false
      error: string
      emotion?: AgentEmotion
      limitExceeded?: boolean
      openSettingsCta?: boolean
      remainingRequests?: number
    }

export type AgentSttModelKind =
  | 'tone-ctc'
  | 'gigaam-ctc'
  | 'gigaam-transducer'
  | 'nemo-ctc'
  | 'transducer'
  | 'none'

export interface AgentSttStatus {
  engineAvailable: boolean
  modelsReady: boolean
  loaded: boolean
  modelKind: AgentSttModelKind
  modelLabel: string
  vadReady: boolean
  sttDir: string
  missingFiles: string[]
  activeSession: boolean
  idleUnloadMinutes: number
  error?: string
}

export interface AgentHotkeyStatus {
  accelerator: string
  registered: boolean
  conflict?: boolean
  error?: string
}

export type AgentSttSessionEvent =
  | { type: 'speech_start' }
  | { type: 'partial'; text: string }
  | { type: 'auto_stop'; reason: 'silence' | 'max_duration' }
  | { type: 'final'; text: string; durationMs?: number }
  | { type: 'status'; loaded: boolean }
  | { type: 'error'; message: string }

export const MAX_AGENT_CUSTOM_PROMPT_CHARS = 400
export const MAX_AGENT_USER_NAME_CHARS = 40
export const DEFAULT_AGENT_HOTKEY = 'Alt+Space'

export function normalizeAgentPersona(raw: unknown): AgentPersonaPreset {
  if (raw === 'cute_anime' || raw === 'tsundere' || raw === 'chill_friend' || raw === 'calm_dj') {
    return raw
  }
  // Smooth migration from legacy AI DJ personas
  if (raw === 'night_host') return 'calm_dj'
  if (raw === 'sassy_critic') return 'tsundere'
  if (raw === 'music_geek') return 'chill_friend'
  return 'cute_anime'
}

export function normalizeAgentTalkativeness(raw: unknown): AgentTalkativeness {
  if (raw === 'off' || raw === 'rare' || raw === 'medium' || raw === 'frequent') {
    return raw
  }
  return 'rare'
}

export function normalizeAgentEmotion(raw: unknown, fallback: AgentEmotion = 'happy'): AgentEmotion {
  if (
    raw === 'happy' ||
    raw === 'wink' ||
    raw === 'tsundere' ||
    raw === 'chill' ||
    raw === 'thinking' ||
    raw === 'neutral'
  ) {
    return raw
  }
  return fallback
}
