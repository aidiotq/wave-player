import type {
  AgentEmotion,
  AgentLifecycleState,
  AgentReplyEvent,
  AgentStateSnapshot
} from '../../../shared/agent/types'

/**
 * Interceptor hook contract for Stage 3B (local `vits-piper` TTS & animated SVG lip-sync).
 * Registering an interceptor lets Stage 3B consume every replyText + emotion,
 * transition state -> 'speaking' -> 'idle', and stream audio/lip-sync frames
 * without modifying Agent Wave router, action executor, or drawer code.
 */
export type AgentReplyInterceptor = (
  event: AgentReplyEvent,
  controls: {
    setSpeaking: (speaking: boolean) => void
    setEmotion: (emotion: AgentEmotion) => void
  }
) => void | Promise<void>

type StateListener = () => void

let snapshot: AgentStateSnapshot = {
  state: 'idle',
  emotion: 'happy',
  lastReplyText: '',
  lastTranscript: '',
  updatedAt: Date.now()
}

const stateListeners = new Set<StateListener>()
const replyInterceptors = new Set<AgentReplyInterceptor>()

function notifyStateListeners(): void {
  for (const fn of stateListeners) {
    try {
      fn()
    } catch {
      /* ignore subscriber errors */
    }
  }
}

export function getAgentStateSnapshot(): AgentStateSnapshot {
  return snapshot
}

export function subscribeAgentState(listener: StateListener): () => void {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

export function updateAgentState(patch: Partial<Omit<AgentStateSnapshot, 'updatedAt'>>): void {
  const next: AgentStateSnapshot = {
    state: patch.state ?? snapshot.state,
    emotion: patch.emotion ?? snapshot.emotion,
    lastReplyText: patch.lastReplyText ?? snapshot.lastReplyText,
    lastTranscript: patch.lastTranscript ?? snapshot.lastTranscript,
    updatedAt: Date.now()
  }
  if (
    next.state === snapshot.state &&
    next.emotion === snapshot.emotion &&
    next.lastReplyText === snapshot.lastReplyText &&
    next.lastTranscript === snapshot.lastTranscript
  ) {
    return
  }
  snapshot = next
  notifyStateListeners()
}

export function setAgentLifecycleState(state: AgentLifecycleState): void {
  updateAgentState({ state })
}

export function setAgentEmotion(emotion: AgentEmotion): void {
  updateAgentState({ emotion })
}

/**
 * Registers a Stage 3B interceptor (e.g. vits-piper TTS + SVG lip-sync driver).
 * Returns an unsubscribe function.
 */
export function registerAgentReplyInterceptor(interceptor: AgentReplyInterceptor): () => void {
  replyInterceptors.add(interceptor)
  return () => {
    replyInterceptors.delete(interceptor)
  }
}

/**
 * Emits a completed agent reply into the state bus and invokes any registered Stage 3B interceptors.
 */
export async function emitAgentReply(event: AgentReplyEvent): Promise<void> {
  updateAgentState({
    emotion: event.emotion,
    lastReplyText: event.replyText
  })

  if (replyInterceptors.size === 0) {
    // No TTS interceptor registered yet (Stage 3A): return cleanly to idle
    if (snapshot.state === 'thinking') {
      updateAgentState({ state: 'idle' })
    }
    return
  }

  const controls = {
    setSpeaking: (speaking: boolean) => {
      updateAgentState({ state: speaking ? 'speaking' : 'idle' })
    },
    setEmotion: (emotion: AgentEmotion) => {
      updateAgentState({ emotion })
    }
  }

  for (const interceptor of replyInterceptors) {
    try {
      await interceptor(event, controls)
    } catch {
      /* never break reply delivery if a Stage 3B consumer fails */
    }
  }
}
