import { createClient, type RealtimeChannel, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js'
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from '../../config/supabase'
import { cloudSync, type HandoffPayload } from './cloudSync'
export type { HandoffPayload }

export interface HandoffClaimPayload {
  claimedByDeviceId: string
  claimedAtMs: number
}
import type {
  CloudBookmarkInput,
  CloudIntegrationRecord,
  IntegrationProvider,
  JamPrivacy,
  JamTrackMeta,
  TasteItem,
  Track,
  TrackBookmark,
  UserTasteSummary
} from '../../shared/types'

export interface WaveProfile {
  id: string
  username: string
  avatarUrl: string
  jamPrivacy: JamPrivacy
  tgSubscribed: boolean
  tgUserId?: number | null
  tgVerifiedAt?: string | null
  plan: string
}

export interface AuthFlowResult {
  needsEmailConfirmation: boolean
  email: string
  username?: string
}

export interface FriendPresence {
  userId: string
  username: string
  avatarUrl: string
  jamPrivacy: JamPrivacy
  playing: boolean
  track: JamTrackMeta | null
  updatedAt: number
}

export interface FriendEntry {
  friendshipId: string
  profile: WaveProfile
  status: 'pending' | 'accepted'
  direction: 'incoming' | 'outgoing' | 'friend'
}

export interface IncomingJamRequest {
  requestId: string
  guestId: string
  guestUsername: string
  guestAvatar: string
  createdAt: number
}

export interface CloudJamGuest {
  userId: string
  username: string
  avatarUrl: string
  joinedAt: number
}

export interface CloudJamState {
  role: 'off' | 'host' | 'guest'
  hostId: string | null
  hostUsername: string | null
  pendingHostId: string | null
  pendingHostUsername: string | null
  guests: CloudJamGuest[]
  allowGuestQueue: boolean
  lastSyncLabel: string
}

export interface SharedPlaylistMember {
  userId: string
  username: string
  avatarUrl: string
  role: 'owner' | 'editor'
}

export interface SharedPlaylist {
  id: string
  ownerId: string
  title: string
  coverUrl: string
  createdAt: string
  members: SharedPlaylistMember[]
  trackCount: number
}

export interface SharedPlaylistTrack {
  id: string
  playlistId: string
  addedBy: string
  addedByUsername: string
  addedByAvatar: string
  title: string
  artist: string
  duration: number
  coverUrl: string
  sourceIds: Record<string, string>
  addedAt: string
}

export interface JamReactionEvent {
  id: string
  emoji: string
  fromUsername: string
  sentAt: number
}

export interface JamQueueAddEvent {
  track: JamTrackMeta
  suggestedBy: string
  guestId: string
}

export interface TasteCompatibility {
  percent: number
  sharedArtists: string[]
  sharedGenres: string[]
}

export interface CloudJamSyncPayload {
  eventType: 'track_change' | 'play' | 'pause' | 'seek' | 'heartbeat'
  track: JamTrackMeta | null
  positionSec: number
  playing: boolean
  allowGuestQueue?: boolean
  sentAt: number
  hostId: string
  hostUsername: string
}

export type RealtimeConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'polling' | 'offline'

export interface SocialState {
  configured: boolean
  ready: boolean
  busy: boolean
  realtimeStatus: RealtimeConnectionStatus
  realtimeError: string | null
  userId: string | null
  email: string | null
  emailConfirmed: boolean
  profile: WaveProfile | null
  friends: FriendEntry[]
  incomingRequests: FriendEntry[]
  outgoingRequests: FriendEntry[]
  onlineMap: Record<string, FriendPresence>
  incomingJamRequests: IncomingJamRequest[]
  cloudJam: CloudJamState
  sharedPlaylists: SharedPlaylist[]
  myTaste: UserTasteSummary | null
  friendTasteMap: Record<string, UserTasteSummary>
  remoteHandoff: HandoffPayload | null
}

const DEFAULT_CLOUD_JAM: CloudJamState = {
  role: 'off',
  hostId: null,
  hostUsername: null,
  pendingHostId: null,
  pendingHostUsername: null,
  guests: [],
  allowGuestQueue: true,
  lastSyncLabel: ''
}

export function computeTasteCompatibility(
  mine: UserTasteSummary | null | undefined,
  theirs: UserTasteSummary | null | undefined
): TasteCompatibility | null {
  if (!mine || !theirs) return null
  if (!mine.topArtists.length && !mine.topGenres.length) return null
  if (!theirs.topArtists.length && !theirs.topGenres.length) return null

  const normMap = (items: TasteItem[]): Map<string, { name: string; weight: number }> => {
    const m = new Map<string, { name: string; weight: number }>()
    for (const it of items) {
      const k = (it.name || '').trim().toLowerCase()
      if (k) m.set(k, { name: it.name.trim(), weight: Math.max(1, Number(it.weight) || 1) })
    }
    return m
  }

  const myA = normMap(mine.topArtists)
  const frA = normMap(theirs.topArtists)
  const sharedArtists: string[] = []
  let artistOverlap = 0
  let artistUnion = 0
  const allArtistKeys = new Set([...myA.keys(), ...frA.keys()])
  for (const k of allArtistKeys) {
    const a = myA.get(k)
    const b = frA.get(k)
    if (a && b) {
      sharedArtists.push(a.name)
      artistOverlap += Math.min(a.weight, b.weight) + 3
      artistUnion += Math.max(a.weight, b.weight) + 3
    } else {
      artistUnion += (a?.weight ?? b?.weight ?? 1) * 0.55
    }
  }
  const artistScore = artistUnion > 0 ? Math.min(1, artistOverlap / artistUnion) : 0

  const myG = normMap(mine.topGenres)
  const frG = normMap(theirs.topGenres)
  const sharedGenres: string[] = []
  let genreOverlap = 0
  let genreUnion = 0
  const allGenreKeys = new Set([...myG.keys(), ...frG.keys()])
  for (const k of allGenreKeys) {
    const a = myG.get(k)
    const b = frG.get(k)
    if (a && b) {
      sharedGenres.push(a.name)
      genreOverlap += Math.min(a.weight, b.weight) + 2
      genreUnion += Math.max(a.weight, b.weight) + 2
    } else {
      genreUnion += (a?.weight ?? b?.weight ?? 1) * 0.6
    }
  }
  const genreScore = genreUnion > 0 ? Math.min(1, genreOverlap / genreUnion) : 0

  const hasGenres = myG.size > 0 && frG.size > 0
  const raw = hasGenres ? artistScore * 0.7 + genreScore * 0.3 : artistScore
  // Musical curve: boost partial overlaps gently so 3-5 shared top artists feel meaningfully high (like Spotify Blend)
  const curved = Math.pow(Math.max(0, Math.min(1, raw)), 0.72)
  const percent = Math.max(8, Math.min(99, Math.round(curved * 100)))
  return {
    percent,
    sharedArtists: sharedArtists.slice(0, 8),
    sharedGenres: sharedGenres.slice(0, 5)
  }
}

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
}

function sanitizeHttpUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s) return ''
  try {
    const u = new URL(s)
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString()
    }
  } catch {
    /* reject invalid or non-http(s) URL */
  }
  return ''
}

export function translateAuthError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? '').trim()
  if (!msg) return 'Не удалось выполнить запрос. Попробуйте ещё раз.'
  if (/invalid login credentials/i.test(msg)) return 'Неверный email или пароль'
  if (/email not confirmed/i.test(msg)) return 'Почта ещё не подтверждена — введите 6-значный код из письма'
  if (/token has expired|otp.*expired|expired/i.test(msg)) return 'Код подтверждения истёк — запросите новый код'
  if (/invalid.*otp|invalid.*token|token.*invalid|otp.*invalid|unable to verify/i.test(msg)) {
    return 'Неверный 6-значный код. Проверьте письмо и попробуйте ещё раз.'
  }
  if (/rate limit|over_email_send_rate_limit|for security purposes|too many requests|email rate limit/i.test(msg)) {
    return 'Слишком частые запросы писем — подождите минуту перед повторной отправкой'
  }
  if (/user already registered|already been registered/i.test(msg)) {
    return 'Аккаунт с этим email уже зарегистрирован — попробуйте войти'
  }
  if (/password should be at least|weak_password/i.test(msg)) {
    return 'Пароль должен содержать минимум 6 символов'
  }
  if (/unable to validate email|invalid email|email_address_invalid/i.test(msg)) {
    return 'Введите корректный адрес электронной почты'
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Нет подключения к интернету. Плеер продолжает работать в офлайн-режиме.'
  }
  return msg
}

function createSafeAuthStorage(): SupportedStorage {
  const hasIpc = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.api?.authStorageGet === 'function' &&
    typeof window.api?.authStorageSet === 'function' &&
    typeof window.api?.authStorageRemove === 'function'

  return {
    getItem: async (key: string): Promise<string | null> => {
      if (hasIpc()) {
        try {
          const encrypted = await window.api.authStorageGet(key)
          if (encrypted !== null) return encrypted
          // Seamless one-time migration from legacy plaintext localStorage to Electron safeStorage
          const legacy = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
          if (legacy !== null) {
            await window.api.authStorageSet(key, legacy).catch(() => undefined)
            try {
              localStorage.removeItem(key)
            } catch {
              /* ignore */
            }
            return legacy
          }
          return null
        } catch {
          /* fallback below */
        }
      }
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
      } catch {
        return null
      }
    },
    setItem: async (key: string, value: string): Promise<void> => {
      if (hasIpc()) {
        try {
          await window.api.authStorageSet(key, value)
          try {
            localStorage.removeItem(key)
          } catch {
            /* ignore */
          }
          return
        } catch {
          /* fallback below */
        }
      }
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
      } catch {
        /* ignore */
      }
    },
    removeItem: async (key: string): Promise<void> => {
      if (hasIpc()) {
        try {
          await window.api.authStorageRemove(key)
        } catch {
          /* ignore */
        }
      }
      try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(key)
      } catch {
        /* ignore */
      }
    }
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapProfileRow(row: any): WaveProfile {
  const privacy: JamPrivacy =
    row?.jam_privacy === 'open' || row?.jam_privacy === 'closed' ? row.jam_privacy : 'ask'
  return {
    id: String(row.id),
    username: String(row.username || 'user'),
    avatarUrl: sanitizeHttpUrl(row.avatar_url),
    jamPrivacy: privacy,
    tgSubscribed: Boolean(row?.tg_subscribed),
    tgUserId: row?.tg_user_id != null ? Number(row.tg_user_id) : null,
    tgVerifiedAt: row?.tg_verified_at ? String(row.tg_verified_at) : null,
    plan: row?.plan ? String(row.plan) : 'free'
  }
}

const PRESENCE_HEARTBEAT_MS = 50_000 // Periodic presence ping (Realtime track + HTTP updated_at)
const HTTP_POLL_INTERVAL_MS = 50_000 // Fallback HTTP friends status polling when window is visible
const HTTP_ONLINE_TTL_MS = 135_000 // Consider a friend online via HTTP fallback if seen within ~2.25 min
const HTTP_PING_MIN_GAP_MS = 35_000 // Throttle own profiles.updated_at HTTP pings
const RESUME_REFRESH_MIN_GAP_MS = 8_000 // Throttle focus/visible HTTP refreshes
const RECONNECT_BASE_MS = 2_000
const RECONNECT_MAX_MS = 30_000

function isBrowserOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

function isDocumentVisible(): boolean {
  return typeof document === 'undefined' ? true : document.visibilityState === 'visible'
}

class SupabaseSocialManager {
  private client: SupabaseClient | null = null
  private state: SocialState = {
    configured: isSupabaseConfigured(),
    ready: false,
    busy: false,
    realtimeStatus: 'idle',
    realtimeError: null,
    userId: null,
    email: null,
    emailConfirmed: false,
    profile: null,
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    onlineMap: {},
    incomingJamRequests: [],
    cloudJam: { ...DEFAULT_CLOUD_JAM },
    sharedPlaylists: [],
    myTaste: null,
    friendTasteMap: {},
    remoteHandoff: null
  }

  private presenceCh: RealtimeChannel | null = null
  private handoffCh: RealtimeChannel | null = null
  private handoffSubscribed = false
  private desktopDeviceId: string = (() => {
    try {
      const existing = typeof localStorage !== 'undefined' ? localStorage.getItem('wave_device_id') : null
      if (existing && existing.trim()) return existing.trim()
      const fresh = `win-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`
      if (typeof localStorage !== 'undefined') localStorage.setItem('wave_device_id', fresh)
      return fresh
    } catch {
      return `win-${Date.now().toString(36)}`
    }
  })()
  private dismissedHandoffUpdatedAtMs = 0
  private lastHandoffPersistMs = 0
  private signalCh: RealtimeChannel | null = null
  private profileCh: RealtimeChannel | null = null
  private friendshipsCh: RealtimeChannel | null = null
  private sharedListsCh: RealtimeChannel | null = null
  private jamRoomCh: RealtimeChannel | null = null
  private authSubActive = false
  private lifecycleListenersBound = false
  private intentionalTeardown = false
  private presenceSubscribed = false
  private realtimeSeq = 0
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined
  private presenceHeartbeatTimer: ReturnType<typeof setInterval> | undefined
  private friendsPollTimer: ReturnType<typeof setInterval> | undefined
  private lastHttpPingAt = 0
  private lastHttpPollAt = 0
  private lastResumeAt = 0
  private realtimeOnlineMap: Record<string, FriendPresence> = {}
  private httpOnlineMap: Record<string, FriendPresence> = {}
  private jamHeartbeat: ReturnType<typeof setInterval> | undefined
  private pendingReqTimer: ReturnType<typeof setTimeout> | undefined
  private tasteSyncTimer: ReturnType<typeof setTimeout> | undefined

  private lastPlaybackSnapshot: { playing: boolean; track: JamTrackMeta | null } = {
    playing: false,
    track: null
  }

  private stateListeners = new Set<(s: SocialState) => void>()
  private remoteSyncListeners = new Set<(msg: CloudJamSyncPayload) => void>()
  private reactionListeners = new Set<(ev: JamReactionEvent) => void>()
  private queueAddListeners = new Set<(ev: JamQueueAddEvent) => void>()
  private notifyListeners = new Set<(msg: string) => void>()
  private integrationsSyncedListeners = new Set<() => void>()
  private handoffClaimListeners = new Set<(claim: HandoffClaimPayload) => void>()
  private hostSnapshotProvider: (() => { track: JamTrackMeta | null; positionSec: number; playing: boolean }) | null =
    null

  constructor() {
    cloudSync.onHandoffHydrated((payload) => {
      this.handleIncomingHandoffState(payload)
    })
  }

  getDeviceId(): string {
    return this.desktopDeviceId
  }

  onHandoffClaimed(cb: (claim: HandoffClaimPayload) => void): () => void {
    this.handoffClaimListeners.add(cb)
    return () => this.handoffClaimListeners.delete(cb)
  }

  private handleIncomingHandoffState(payload: HandoffPayload | null | undefined): void {
    if (!payload || !payload.deviceId || payload.deviceId === this.desktopDeviceId) return
    if (!payload.track?.title) return
    const ageMs = Date.now() - Number(payload.updatedAtMs || 0)
    if (ageMs < -60_000 || ageMs > 24 * 60 * 60 * 1000) return
    if (Number(payload.updatedAtMs || 0) <= this.dismissedHandoffUpdatedAtMs) return
    this.emit({ remoteHandoff: payload })
  }

  publishHandoffState(
    input: {
      track: Track
      queue: Track[]
      queueIndex: number
      positionSec: number
      playing: boolean
      effectPreset: string
    },
    forcePersist = false
  ): void {
    if (!this.state.userId || !input.track?.title || input.track.source === 'local') return
    const safeQueue = input.queue.filter((t) => t.source !== 'local')
    const idxInSafe = safeQueue.findIndex((t) => t.id === input.track.id)
    const effectiveQueue = idxInSafe >= 0 ? safeQueue : [input.track, ...safeQueue]
    const rawIdx = idxInSafe >= 0 ? idxInSafe : 0
    const start = Math.max(0, Math.min(rawIdx - 5, Math.max(0, effectiveQueue.length - 30)))
    const windowQueue = effectiveQueue.slice(start, start + 30)
    const adjustedIdx = Math.max(0, Math.min(rawIdx - start, windowQueue.length - 1))

    const payload: HandoffPayload = {
      deviceId: this.desktopDeviceId,
      deviceName: 'Wave ПК (Windows)',
      platform: 'windows',
      track: input.track,
      queue: windowQueue,
      queueIndex: adjustedIdx,
      positionSec: Math.max(0, Number(input.positionSec) || 0),
      playing: Boolean(input.playing),
      effectPreset: input.effectPreset || 'normal',
      updatedAtMs: Date.now()
    }

    if (this.handoffCh && this.handoffSubscribed) {
      void this.handoffCh
        .send({ type: 'broadcast', event: 'handoff_state', payload })
        .catch(() => undefined)
    }

    const now = Date.now()
    if (forcePersist || now - this.lastHandoffPersistMs >= 18_000) {
      this.lastHandoffPersistMs = now
      void cloudSync.saveHandoffToPrefs(payload)
    }
  }

  async claimRemoteHandoff(handoff: HandoffPayload): Promise<void> {
    this.dismissedHandoffUpdatedAtMs = Math.max(this.dismissedHandoffUpdatedAtMs, Number(handoff.updatedAtMs || 0))
    this.emit({ remoteHandoff: null })
    if (this.handoffCh && this.handoffSubscribed) {
      await this.handoffCh
        .send({
          type: 'broadcast',
          event: 'handoff_claim',
          payload: {
            claimedByDeviceId: this.desktopDeviceId,
            claimedAtMs: Date.now()
          } satisfies HandoffClaimPayload
        })
        .catch(() => undefined)
    }
  }

  dismissRemoteHandoff(): void {
    const cur = this.state.remoteHandoff
    if (cur) {
      this.dismissedHandoffUpdatedAtMs = Math.max(this.dismissedHandoffUpdatedAtMs, Number(cur.updatedAtMs || 0))
    }
    this.emit({ remoteHandoff: null })
  }

  getState(): SocialState {
    return this.state
  }

  onStateChange(cb: (s: SocialState) => void): () => void {
    this.stateListeners.add(cb)
    return () => this.stateListeners.delete(cb)
  }

  onRemoteSync(cb: (msg: CloudJamSyncPayload) => void): () => void {
    this.remoteSyncListeners.add(cb)
    return () => this.remoteSyncListeners.delete(cb)
  }

  onJamReaction(cb: (ev: JamReactionEvent) => void): () => void {
    this.reactionListeners.add(cb)
    return () => this.reactionListeners.delete(cb)
  }

  onGuestQueueAdd(cb: (ev: JamQueueAddEvent) => void): () => void {
    this.queueAddListeners.add(cb)
    return () => this.queueAddListeners.delete(cb)
  }

  onNotify(cb: (msg: string) => void): () => void {
    this.notifyListeners.add(cb)
    return () => this.notifyListeners.delete(cb)
  }

  onIntegrationsSynced(cb: () => void): () => void {
    this.integrationsSyncedListeners.add(cb)
    return () => this.integrationsSyncedListeners.delete(cb)
  }

  setHostSnapshotProvider(
    fn: () => { track: JamTrackMeta | null; positionSec: number; playing: boolean }
  ): void {
    this.hostSnapshotProvider = fn
  }

  private emit(patch: Partial<SocialState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.stateListeners) fn(this.state)
  }

  private emitJam(patch: Partial<CloudJamState>): void {
    this.emit({ cloudJam: { ...this.state.cloudJam, ...patch } })
  }

  private notify(msg: string): void {
    for (const fn of this.notifyListeners) fn(msg)
  }

  private ensureClient(): SupabaseClient | null {
    if (!isSupabaseConfigured()) return null
    if (!this.client) {
      this.client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          storage: createSafeAuthStorage(),
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false
        },
        realtime: {
          params: { eventsPerSecond: 10 }
        }
      })
    }
    return this.client
  }

  private bindLifecycleListeners(): void {
    if (this.lifecycleListenersBound || typeof window === 'undefined') return
    this.lifecycleListenersBound = true

    window.addEventListener('online', () => {
      this.handleAppResume('network-online')
    })
    window.addEventListener('offline', () => {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = undefined
      this.presenceSubscribed = false
      if (this.state.userId) {
        console.warn('[Wave Social] Network offline — pausing Realtime until connectivity returns')
        this.emit({ realtimeStatus: 'offline', realtimeError: 'Нет подключения к сети' })
      }
    })
    window.addEventListener('focus', () => {
      this.handleAppResume('window-focus')
    })
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.handleAppResume('visibility-visible')
        }
      })
    }
    const onUnload = (): void => {
      this.handleAppClose()
    }
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('pagehide', onUnload)
  }

  private handleAppClose(): void {
    this.intentionalTeardown = true
    this.stopPresenceLoops()
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    if (this.presenceCh) {
      try {
        void this.presenceCh.untrack().catch(() => undefined)
      } catch {
        /* ignore during unload */
      }
    }
  }

  handleAppResume(reason = 'resume'): void {
    if (!this.state.userId || !this.state.profile) return
    if (!isBrowserOnline()) {
      this.emit({ realtimeStatus: 'offline', realtimeError: 'Нет подключения к сети' })
      return
    }
    const now = Date.now()
    const isNetworkEvent = reason === 'network-online'
    const isDrawerOpen = reason === 'friends-drawer'
    const channelHealthy =
      this.presenceSubscribed &&
      this.presenceCh !== null &&
      String((this.presenceCh as unknown as { state?: string }).state || '') === 'joined'

    if (!channelHealthy || isNetworkEvent) {
      this.reconnectAttempt = 0
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = undefined
      if (!channelHealthy) {
        console.info(`[Wave Social] Reconnecting Realtime presence (${reason})`)
        this.setupRealtimeChannels()
      } else {
        void this.trackMyPresence()
      }
    } else {
      void this.trackMyPresence()
    }

    if (isNetworkEvent || isDrawerOpen || now - this.lastResumeAt >= RESUME_REFRESH_MIN_GAP_MS) {
      this.lastResumeAt = now
      void this.pingMyPresenceHttp(isNetworkEvent)
      void this.refreshFriendsHttpPresence(true)
      void this.refreshFriendships()
    }
  }

  private rebuildMergedOnlineMap(): void {
    const now = Date.now()
    const merged: Record<string, FriendPresence> = {}

    // 1. HTTP fallback entries (online if updated_at is fresh within ~2.25 min)
    for (const [uid, entry] of Object.entries(this.httpOnlineMap)) {
      if (now - entry.updatedAt <= HTTP_ONLINE_TTL_MS) {
        merged[uid] = entry
      } else {
        delete this.httpOnlineMap[uid]
      }
    }

    // 2. Live Realtime Presence takes priority (includes real-time current track & playing state)
    for (const [uid, entry] of Object.entries(this.realtimeOnlineMap)) {
      merged[uid] = entry
    }

    this.emit({ onlineMap: merged })
  }

  private syncPresenceState(ch: RealtimeChannel): void {
    const raw = ch.presenceState<FriendPresence>()
    const nextRealtime: Record<string, FriendPresence> = {}
    for (const [key, list] of Object.entries(raw)) {
      const latest = Array.isArray(list) ? list[list.length - 1] : null
      if (latest && latest.userId) {
        nextRealtime[key] = latest
      }
    }
    this.realtimeOnlineMap = nextRealtime
    this.rebuildMergedOnlineMap()
  }

  private startPresenceLoops(): void {
    this.stopPresenceLoops()
    if (!this.state.userId) return

    // Heartbeat stays active even while minimized/blurred (fires once per 50s -> <0.001% CPU)
    // so WebSocket presence & HTTP updated_at stay alive while playing music in the background.
    this.presenceHeartbeatTimer = setInterval(() => {
      if (!this.state.userId || !this.state.profile || !isBrowserOnline()) return
      const channelHealthy =
        this.presenceSubscribed &&
        this.presenceCh !== null &&
        String((this.presenceCh as unknown as { state?: string }).state || '') === 'joined'
      if (channelHealthy) {
        void this.trackMyPresence()
      } else if (!this.reconnectTimer) {
        this.scheduleRealtimeReconnect('heartbeat-check')
      }
      void this.pingMyPresenceHttp(false)
    }, PRESENCE_HEARTBEAT_MS)

    // Fallback HTTP friends poll: runs every 50s ONLY while the window is visible (0% background CPU)
    this.friendsPollTimer = setInterval(() => {
      if (!this.state.userId || !isBrowserOnline() || !isDocumentVisible()) return
      void this.refreshFriendsHttpPresence(false)
    }, HTTP_POLL_INTERVAL_MS)
  }

  private stopPresenceLoops(): void {
    clearInterval(this.presenceHeartbeatTimer)
    this.presenceHeartbeatTimer = undefined
    clearInterval(this.friendsPollTimer)
    this.friendsPollTimer = undefined
  }

  private async pingMyPresenceHttp(force = false): Promise<void> {
    const sb = this.ensureClient()
    const prof = this.state.profile
    if (!sb || !prof || !isBrowserOnline()) return
    const now = Date.now()
    if (!force && now - this.lastHttpPingAt < HTTP_PING_MIN_GAP_MS) return
    this.lastHttpPingAt = now
    try {
      const { error } = await sb
        .from('profiles')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', prof.id)
      if (error) {
        console.warn('[Wave Social] HTTP presence heartbeat failed:', error.message)
      }
    } catch (err) {
      console.warn('[Wave Social] HTTP presence heartbeat error:', err instanceof Error ? err.message : String(err))
    }
  }

  async refreshFriendsHttpPresence(force = false): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId || !isBrowserOnline()) return
    const now = Date.now()
    if (!force && now - this.lastHttpPollAt < 15_000) return
    const friends = this.state.friends
    if (!friends.length) {
      if (Object.keys(this.httpOnlineMap).length > 0) {
        this.httpOnlineMap = {}
        this.rebuildMergedOnlineMap()
      }
      return
    }
    this.lastHttpPollAt = now
    try {
      const ids = friends.map((f) => f.profile.id)
      const { data, error } = await sb
        .from('profiles')
        .select('id, username, avatar_url, jam_privacy, updated_at')
        .in('id', ids)
      if (error || !data) {
        if (error) console.warn('[Wave Social] HTTP friends presence poll failed:', error.message)
        return
      }
      const nextHttp: Record<string, FriendPresence> = {}
      const checkNow = Date.now()
      for (const row of data as any[]) {
        const uid = String(row.id || '')
        if (!uid) continue
        const updatedMs = row.updated_at ? Date.parse(String(row.updated_at)) : 0
        if (updatedMs > 0 && checkNow - updatedMs <= HTTP_ONLINE_TTL_MS) {
          const prev = this.state.onlineMap[uid]
          const privacy: JamPrivacy =
            row.jam_privacy === 'open' || row.jam_privacy === 'closed' ? row.jam_privacy : 'ask'
          nextHttp[uid] = {
            userId: uid,
            username: String(row.username || prev?.username || 'user'),
            avatarUrl: sanitizeHttpUrl(row.avatar_url) || prev?.avatarUrl || '',
            jamPrivacy: privacy,
            playing: prev?.playing ?? false,
            track: prev?.track ?? null,
            updatedAt: updatedMs
          }
        }
      }
      this.httpOnlineMap = nextHttp
      this.rebuildMergedOnlineMap()
      if (!this.presenceSubscribed && this.state.realtimeStatus !== 'connected') {
        this.emit({ realtimeStatus: 'polling' })
      }
    } catch (err) {
      console.warn('[Wave Social] HTTP friends presence poll error:', err instanceof Error ? err.message : String(err))
    }
  }

  private scheduleRealtimeReconnect(reason: string): void {
    if (this.intentionalTeardown || !this.state.userId || !this.state.profile) return
    if (!isBrowserOnline()) {
      this.emit({ realtimeStatus: 'offline', realtimeError: 'Нет подключения к сети' })
      return
    }
    if (this.reconnectTimer) return
    const attempt = this.reconnectAttempt++
    const baseDelay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * Math.pow(2, Math.min(attempt, 5)))
    const jitter = Math.round(baseDelay * Math.random() * 0.2)
    const delayMs = baseDelay + jitter
    console.warn(`[Wave Social] Scheduling Realtime reconnect in ${delayMs}ms (attempt #${attempt + 1}, reason=${reason})`)
    this.emit({
      realtimeStatus: 'reconnecting',
      realtimeError: `Переподключение к серверу (${reason})`
    })
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined
      if (this.intentionalTeardown || !this.state.userId || !this.state.profile) return
      if (!isBrowserOnline()) return
      void this.ensureRealtimeAuthSynced().finally(() => {
        this.setupRealtimeChannels()
      })
    }, delayMs)
  }

  private async ensureRealtimeAuthSynced(): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    try {
      const { data } = await sb.auth.getSession()
      const token = data.session?.access_token
      if (token) {
        await sb.realtime.setAuth(token)
        void window.api.setWaveAuthToken(token).catch(() => undefined)
      }
    } catch {
      /* ignore */
    }
  }

  async init(): Promise<void> {
    this.bindLifecycleListeners()
    const sb = this.ensureClient()
    if (!sb) {
      this.emit({ configured: false, ready: true })
      return
    }
    if (!this.authSubActive) {
      this.authSubActive = true
      sb.auth.onAuthStateChange((event, session) => {
        const token = session?.access_token ?? null
        void window.api.setWaveAuthToken(token).catch(() => undefined)
        if (token) {
          void sb.realtime.setAuth(token)
        }
        if (session?.user) {
          this.emit({ emailConfirmed: Boolean(session.user.email_confirmed_at) })
          if (event === 'TOKEN_REFRESHED' && this.state.profile && !this.presenceSubscribed) {
            this.handleAppResume('token-refreshed')
          }
        }
      })
    }
    try {
      const { data } = await sb.auth.getSession()
      const token = data.session?.access_token ?? null
      void window.api.setWaveAuthToken(token).catch(() => undefined)
      if (token) {
        await sb.realtime.setAuth(token)
      }
      const user = data.session?.user
      if (user) {
        await this.hydrateSignedInUser(user.id, user.email ?? null, Boolean(user.email_confirmed_at), false)
      }
    } catch (err) {
      console.warn('[Wave Social] init failed (offline or server unreachable):', err instanceof Error ? err.message : String(err))
    } finally {
      this.emit({ configured: true, ready: true })
    }
  }

  async signUp(email: string, password: string, rawUsername: string): Promise<AuthFlowResult> {
    const sb = this.ensureClient()
    if (!sb) throw new Error('Supabase не настроен (укажите ключи в src/config/supabase.ts)')

    const cleanEmail = email.trim()
    const username = normalizeUsername(rawUsername)
    if (username.length < 3 || username.length > 24) {
      throw new Error('Username должен содержать от 3 до 24 латинских букв, цифр или _')
    }
    if (!cleanEmail || password.length < 6) {
      throw new Error('Введите корректный email и пароль (минимум 6 символов)')
    }

    this.emit({ busy: true })
    try {
      // Check username uniqueness before creating account (works for anon via check_username_available RPC)
      const { data: available, error: rpcErr } = await sb.rpc('check_username_available', { u: username })
      if (!rpcErr && available === false) {
        throw new Error(`Имя @${username} уже занято — выберите другое`)
      }

      const { data, error } = await sb.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { username } }
      })
      if (error) throw new Error(translateAuthError(error))

      const user = data.user
      if (!user) throw new Error('Не удалось создать аккаунт')
      if (Array.isArray(user.identities) && user.identities.length === 0) {
        throw new Error('Аккаунт с этим email уже зарегистрирован — попробуйте войти')
      }
      if (!data.session) {
        return { needsEmailConfirmation: true, email: cleanEmail, username }
      }

      void window.api.setWaveAuthToken(data.session.access_token).catch(() => undefined)

      // Ensure profile row exists with exact chosen username
      const { error: profErr } = await sb.from('profiles').upsert(
        {
          id: user.id,
          username,
          avatar_url: '',
          jam_privacy: 'ask'
        },
        { onConflict: 'id' }
      )
      if (profErr && /unique|duplicate|23505/i.test(profErr.message)) {
        throw new Error(`Имя @${username} уже занято — выберите другое`)
      }

      await this.hydrateSignedInUser(user.id, user.email ?? cleanEmail, Boolean(user.email_confirmed_at), true)
      this.notify(`Добро пожаловать в Wave Player, @${username}!`)
      return { needsEmailConfirmation: false, email: cleanEmail, username }
    } finally {
      this.emit({ busy: false })
    }
  }

  async signIn(email: string, password: string): Promise<AuthFlowResult> {
    const sb = this.ensureClient()
    if (!sb) throw new Error('Supabase не настроен (укажите ключи в src/config/supabase.ts)')

    const cleanEmail = email.trim()
    this.emit({ busy: true })
    try {
      const { data, error } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password
      })
      if (error) {
        if (/email not confirmed/i.test(error.message) || error.code === 'email_not_confirmed') {
          return { needsEmailConfirmation: true, email: cleanEmail }
        }
        throw new Error(translateAuthError(error))
      }
      const user = data.user
      if (!user) throw new Error('Не удалось выполнить вход')
      void window.api.setWaveAuthToken(data.session?.access_token ?? null).catch(() => undefined)

      await this.hydrateSignedInUser(user.id, user.email ?? cleanEmail, Boolean(user.email_confirmed_at), true)
      this.notify(`Вы вошли как @${this.state.profile?.username ?? 'Wave User'}`)
      return { needsEmailConfirmation: false, email: cleanEmail }
    } finally {
      this.emit({ busy: false })
    }
  }

  async verifySignupOtp(email: string, rawToken: string, pendingUsername?: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) throw new Error('Supabase не настроен (укажите ключи в src/config/supabase.ts)')

    const cleanEmail = email.trim()
    const cleanToken = rawToken.replace(/\D/g, '').slice(0, 6)
    if (cleanToken.length !== 6) {
      throw new Error('Введите 6-значный код подтверждения из письма')
    }

    this.emit({ busy: true })
    try {
      const { data, error } = await sb.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'signup'
      })
      if (error) throw new Error(translateAuthError(error))
      const user = data.user ?? data.session?.user
      if (!user) throw new Error('Не удалось подтвердить почту — попробуйте ещё раз')
      void window.api.setWaveAuthToken(data.session?.access_token ?? null).catch(() => undefined)

      if (pendingUsername) {
        const cleanU = normalizeUsername(pendingUsername)
        if (cleanU.length >= 3 && cleanU.length <= 24) {
          const { data: existing } = await sb.from('profiles').select('id').eq('id', user.id).maybeSingle()
          if (!existing) {
            await sb
              .from('profiles')
              .upsert({ id: user.id, username: cleanU, avatar_url: '', jam_privacy: 'ask' }, { onConflict: 'id' })
              .then(() => undefined)
          }
        }
      }

      await this.hydrateSignedInUser(user.id, user.email ?? cleanEmail, true, true)
      this.notify(`Почта подтверждена! Добро пожаловать, @${this.state.profile?.username ?? 'Wave User'}`)
    } finally {
      this.emit({ busy: false })
    }
  }

  async resendSignupOtp(email: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) throw new Error('Supabase не настроен (укажите ключи в src/config/supabase.ts)')
    const cleanEmail = email.trim()
    if (!cleanEmail) throw new Error('Укажите email для повторной отправки кода')

    this.emit({ busy: true })
    try {
      const { error } = await sb.auth.resend({ type: 'signup', email: cleanEmail })
      if (error) throw new Error(translateAuthError(error))
      this.notify('Новый 6-значный код отправлен на почту')
    } finally {
      this.emit({ busy: false })
    }
  }

  async signOut(): Promise<void> {
    const sb = this.ensureClient()
    cloudSync.detach()
    this.stopPresenceLoops()
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    this.realtimeOnlineMap = {}
    this.httpOnlineMap = {}
    await this.teardownRealtime()
    if (sb) {
      await sb.auth.signOut().catch(() => undefined)
    }
    // Clear local OAuth sessions of Spotify, Yandex Music, and SoundCloud so switching accounts never mixes tokens
    await window.api.setWaveAuthToken(null).catch(() => undefined)
    await window.api.clearAllServiceSessions().catch(() => undefined)
    this.emit({
      realtimeStatus: 'idle',
      realtimeError: null,
      userId: null,
      email: null,
      emailConfirmed: false,
      profile: null,
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      onlineMap: {},
      incomingJamRequests: [],
      cloudJam: { ...DEFAULT_CLOUD_JAM },
      sharedPlaylists: [],
      myTaste: null,
      friendTasteMap: {},
      remoteHandoff: null
    })
    for (const fn of this.integrationsSyncedListeners) fn()
    this.notify('Вы вышли из аккаунта Wave Player — локальные сессии сервисов очищены')
  }

  private async hydrateSignedInUser(
    userId: string,
    email: string | null,
    emailConfirmed: boolean,
    announceSync: boolean
  ): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return

    await this.ensureRealtimeAuthSynced()

    let profile: WaveProfile | null = null
    try {
      const { data: row, error: profFetchErr } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle()
      if (profFetchErr) {
        console.warn('[Wave Social] Failed to fetch profile:', profFetchErr.message)
      }
      if (row) {
        profile = mapProfileRow(row)
      } else {
        const fallbackUsername = `wave_${userId.replace(/-/g, '').slice(0, 8)}`
        const { data: created } = await sb
          .from('profiles')
          .upsert({ id: userId, username: fallbackUsername, avatar_url: '', jam_privacy: 'ask' }, { onConflict: 'id' })
          .select('*')
          .single()
        profile = created
          ? mapProfileRow(created)
          : { id: userId, username: fallbackUsername, avatarUrl: '', jamPrivacy: 'ask', tgSubscribed: false, plan: 'free' }
      }
    } catch (err) {
      console.warn('[Wave Social] Profile hydration error:', err instanceof Error ? err.message : String(err))
      profile = {
        id: userId,
        username: `wave_${userId.replace(/-/g, '').slice(0, 8)}`,
        avatarUrl: '',
        jamPrivacy: 'ask',
        tgSubscribed: false,
        plan: 'free'
      }
    }

    this.emit({ userId, email, emailConfirmed, profile })

    // Start Realtime channels & presence heartbeat IMMEDIATELY — never block behind slow cloud sync!
    this.intentionalTeardown = false
    this.reconnectAttempt = 0
    this.setupRealtimeChannels()
    this.startPresenceLoops()
    void this.pingMyPresenceHttp(true)

    await Promise.allSettled([
      this.refreshFriendships().then(() => this.refreshFriendsHttpPresence(true)),
      this.syncIntegrationsAfterLogin(announceSync),
      this.syncBookmarksAfterLogin(),
      this.refreshSharedPlaylists(),
      this.syncMyTasteSummary(),
      cloudSync.syncOnSignIn(sb, userId)
    ])
  }

  async refreshMyProfile(): Promise<WaveProfile | null> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId) return null
    const { data: sesData } = await sb.auth.getSession()
    void window.api.setWaveAuthToken(sesData.session?.access_token ?? null).catch(() => undefined)

    const { data: row, error } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (error || !row) return this.state.profile
    const wasSubscribed = Boolean(this.state.profile?.tgSubscribed)
    const next = mapProfileRow(row)
    this.emit({ profile: next })
    if (!wasSubscribed && next.tgSubscribed) {
      this.notify('✅ Подписка на @aidiotq подтверждена! Доступ к Spotify, Яндекс Музыке и SoundCloud открыт')
      void this.syncIntegrationsAfterLogin(false)
    }
    return next
  }

  async updateProfile(patch: { username?: string; avatarUrl?: string; jamPrivacy?: JamPrivacy }): Promise<void> {
    const sb = this.ensureClient()
    const cur = this.state.profile
    if (!sb || !cur) return

    const updateObj: Record<string, unknown> = {}
    if (patch.username !== undefined) {
      const clean = normalizeUsername(patch.username)
      if (clean.length < 3 || clean.length > 24) throw new Error('Username: от 3 до 24 символов (a-z, 0-9, _)')
      updateObj.username = clean
    }
    if (patch.avatarUrl !== undefined) {
      const rawAvatar = patch.avatarUrl.trim()
      if (rawAvatar && !sanitizeHttpUrl(rawAvatar)) {
        throw new Error('Ссылка на аватар должна начинаться с https:// или http://')
      }
      updateObj.avatar_url = rawAvatar ? sanitizeHttpUrl(rawAvatar) : ''
    }
    if (patch.jamPrivacy !== undefined) updateObj.jam_privacy = patch.jamPrivacy

    const { data, error } = await sb.from('profiles').update(updateObj).eq('id', cur.id).select('*').single()
    if (error) throw new Error(error.message)
    const next = mapProfileRow(data)
    this.emit({ profile: next })
    void this.trackMyPresence()

    // If owner switched jamPrivacy to 'closed', immediately close active host jam
    if (next.jamPrivacy === 'closed' && this.state.cloudJam.role === 'host') {
      await this.closeHostJam()
    }
  }

  // ---------------------------------------------------------------------------
  // Cloud Integrations Sync (Spotify, Yandex Music, SoundCloud <-> safeStorage)
  // ---------------------------------------------------------------------------

  private async syncIntegrationsAfterLogin(announce: boolean): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId || this.state.profile?.tgSubscribed !== true) return

    try {
      const { data } = await sb.from('user_integrations').select('*').eq('user_id', userId)
      const cloudRows: CloudIntegrationRecord[] = (data ?? [])
        .map((r: any) => {
          const prov = String(r.provider || '').trim().toLowerCase()
          const expRaw = r.expires_at
          const expNum =
            expRaw == null || expRaw === ''
              ? null
              : Number.isFinite(Number(expRaw))
                ? Number(expRaw)
                : Number.isFinite(Date.parse(String(expRaw)))
                  ? Date.parse(String(expRaw))
                  : null
          return {
            provider: prov as IntegrationProvider,
            accessToken: String(r.access_token || ''),
            refreshToken: r.refresh_token ? String(r.refresh_token) : null,
            providerUserId: r.provider_user_id ? String(r.provider_user_id) : null,
            providerUsername: r.provider_username ? String(r.provider_username) : null,
            expiresAt: expNum
          }
        })
        .filter((r) => ['spotify', 'yandex', 'soundcloud', 'youtube'].includes(r.provider) && Boolean(r.accessToken))

      if (cloudRows.length > 0) {
        await window.api.restoreCloudIntegrations(cloudRows)
        if (announce) {
          const names = cloudRows.map((r) =>
            r.provider === 'spotify'
              ? 'Spotify'
              : r.provider === 'yandex'
                ? 'Яндекс'
                : r.provider === 'youtube'
                  ? 'YouTube Music'
                  : 'SoundCloud'
          )
          this.notify(`Подтянуты сервисы аккаунта: ${names.join(', ')}`)
        }
      }

      // Push any locally connected services that aren't in cloud yet
      const cloudProviders = new Set(cloudRows.map((r) => r.provider))
      const localAll = await window.api.exportAllServiceCredentials()
      for (const localRec of localAll) {
        if (!cloudProviders.has(localRec.provider)) {
          await this.upsertIntegrationRecord(localRec)
        }
      }

      for (const fn of this.integrationsSyncedListeners) fn()
    } catch {
      /* ignore network hiccups */
    }
  }

  private async upsertIntegrationRecord(rec: CloudIntegrationRecord): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId || !rec.accessToken) return
    try {
      await sb
        .from('user_integrations')
        .upsert(
          {
            user_id: userId,
            provider: rec.provider,
            access_token: rec.accessToken,
            refresh_token: rec.refreshToken ?? null,
            provider_user_id: rec.providerUserId ?? null,
            provider_username: rec.providerUsername ?? null,
            expires_at: rec.expiresAt && Number.isFinite(rec.expiresAt) ? Math.round(rec.expiresAt) : null,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id,provider' }
        )
        .then(() => undefined)
    } catch {
      /* silently ignore RLS/constraint errors (400/403/23514) */
    }
  }

  async pushIntegrationToCloud(provider: IntegrationProvider): Promise<void> {
    if (!this.state.userId) return
    try {
      const rec = await window.api.exportServiceCredentials(provider)
      if (rec) await this.upsertIntegrationRecord(rec)
    } catch {
      /* silent */
    }
  }

  async removeIntegrationFromCloud(provider: IntegrationProvider): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId) return
    try {
      await sb.from('user_integrations').delete().eq('user_id', userId).eq('provider', provider)
    } catch {
      /* silent */
    }
  }

  // ---------------------------------------------------------------------------
  // Cloud Bookmarks Sync (cloud_bookmarks <-> SQLite track_bookmarks)
  // ---------------------------------------------------------------------------

  private async syncBookmarksAfterLogin(): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId) return
    try {
      const { data } = await sb.from('cloud_bookmarks').select('*').eq('user_id', userId)
      const cloudItems: CloudBookmarkInput[] = (data ?? []).map((r: any) => ({
        trackKey: String(r.track_key || ''),
        timestampSec: Number(r.timestamp_sec || 0),
        label: String(r.label || ''),
        createdAt: Number(r.created_at || Date.now())
      }))
      if (cloudItems.length) {
        await window.api.mergeCloudBookmarks(cloudItems)
      }

      // Push local bookmarks up to cloud (idempotent via unique constraint)
      const localAll = await window.api.listAllBookmarks()
      if (localAll.length) {
        await sb.from('cloud_bookmarks').upsert(
          localAll.map((b) => ({
            user_id: userId,
            track_key: b.trackKey,
            timestamp_sec: b.timestampSec,
            label: b.label,
            created_at: b.createdAt
          })),
          { onConflict: 'user_id,track_key,timestamp_sec,label' }
        )
      }
    } catch {
      /* silent */
    }
  }

  async pushBookmarkToCloud(bm: TrackBookmark): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId) return
    try {
      await sb.from('cloud_bookmarks').upsert(
        {
          user_id: userId,
          track_key: bm.trackKey,
          timestamp_sec: bm.timestampSec,
          label: bm.label,
          created_at: bm.createdAt
        },
        { onConflict: 'user_id,track_key,timestamp_sec,label' }
      )
    } catch {
      /* silent */
    }
  }

  async deleteBookmarkFromCloud(bm: TrackBookmark): Promise<void> {
    const sb = this.ensureClient()
    const userId = this.state.userId
    if (!sb || !userId) return
    try {
      await sb
        .from('cloud_bookmarks')
        .delete()
        .eq('user_id', userId)
        .eq('track_key', bm.trackKey)
        .eq('timestamp_sec', bm.timestampSec)
        .eq('label', bm.label)
    } catch {
      /* silent */
    }
  }

  // ---------------------------------------------------------------------------
  // Friends System (search by @username, requests, accept/decline/remove)
  // ---------------------------------------------------------------------------

  async searchUsers(rawQuery: string): Promise<WaveProfile[]> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) return []
    const q = normalizeUsername(rawQuery)
    if (q.length < 2) return []
    const { data, error } = await sb
      .from('profiles')
      .select('id, username, avatar_url, jam_privacy')
      .ilike('username', `%${q}%`)
      .neq('id', myId)
      .limit(12)
    if (error || !data) return []
    return data.map(mapProfileRow)
  }

  async refreshFriendships(): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) return

    try {
      const { data: rows, error } = await sb
        .from('friendships')
        .select('id, requester_id, addressee_id, status')
        .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`)
      if (error || !rows) {
        if (error) console.warn('[Wave Social] refreshFriendships failed:', error.message)
        return
      }

      const otherIds = [...new Set(rows.map((r: any) => (r.requester_id === myId ? r.addressee_id : r.requester_id)))]
      const profileMap = new Map<string, WaveProfile>()
      const freshHttpMap: Record<string, FriendPresence> = {}
      const now = Date.now()
      if (otherIds.length) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id, username, avatar_url, jam_privacy, updated_at')
          .in('id', otherIds)
        for (const p of profs ?? []) {
          const mapped = mapProfileRow(p)
          profileMap.set(mapped.id, mapped)
          const updatedMs = (p as any).updated_at ? Date.parse(String((p as any).updated_at)) : 0
          if (updatedMs > 0 && now - updatedMs <= HTTP_ONLINE_TTL_MS) {
            const prev = this.state.onlineMap[mapped.id]
            freshHttpMap[mapped.id] = {
              userId: mapped.id,
              username: mapped.username,
              avatarUrl: mapped.avatarUrl,
              jamPrivacy: mapped.jamPrivacy,
              playing: prev?.playing ?? false,
              track: prev?.track ?? null,
              updatedAt: updatedMs
            }
          }
        }
      }

      const friends: FriendEntry[] = []
      const incomingRequests: FriendEntry[] = []
      const outgoingRequests: FriendEntry[] = []

      for (const r of rows) {
        const isRequester = r.requester_id === myId
        const otherId = String(isRequester ? r.addressee_id : r.requester_id)
        const prof = profileMap.get(otherId)
        if (!prof) continue
        if (r.status === 'accepted') {
          friends.push({ friendshipId: String(r.id), profile: prof, status: 'accepted', direction: 'friend' })
        } else if (isRequester) {
          outgoingRequests.push({ friendshipId: String(r.id), profile: prof, status: 'pending', direction: 'outgoing' })
        } else {
          incomingRequests.push({ friendshipId: String(r.id), profile: prof, status: 'pending', direction: 'incoming' })
        }
      }

      const acceptedIds = new Set(friends.map((f) => f.profile.id))
      const filteredHttp: Record<string, FriendPresence> = {}
      for (const [uid, entry] of Object.entries(freshHttpMap)) {
        if (acceptedIds.has(uid)) filteredHttp[uid] = entry
      }
      this.httpOnlineMap = filteredHttp

      this.emit({ friends, incomingRequests, outgoingRequests })
      this.rebuildMergedOnlineMap()
      void this.refreshFriendTastes()
    } catch (err) {
      console.warn('[Wave Social] refreshFriendships error:', err instanceof Error ? err.message : String(err))
    }
  }

  async sendFriendRequest(targetUserId: string): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId || targetUserId === myId) return

    // Check if reverse pending request already exists -> accept it automatically!
    const existingIncoming = this.state.incomingRequests.find((r) => r.profile.id === targetUserId)
    if (existingIncoming) {
      await this.acceptFriendRequest(existingIncoming.friendshipId)
      return
    }

    const { error } = await sb.from('friendships').insert({
      requester_id: myId,
      addressee_id: targetUserId,
      status: 'pending'
    })
    if (error) throw new Error(error.message)
    await this.refreshFriendships()
    this.notify('Заявка в друзья отправлена')
  }

  async acceptFriendRequest(friendshipId: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    const { error } = await sb.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId)
    if (error) throw new Error(error.message)
    await this.refreshFriendships()
    this.notify('Заявка в друзья принята')
  }

  async removeFriendship(friendshipId: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    const { error } = await sb.from('friendships').delete().eq('id', friendshipId)
    if (error) throw new Error(error.message)
    await this.refreshFriendships()
  }

  // ---------------------------------------------------------------------------
  // Supabase Realtime Presence + Personal Jam Signaling
  // ---------------------------------------------------------------------------

  private setupRealtimeChannels(): void {
    const sb = this.ensureClient()
    const prof = this.state.profile
    if (!sb || !prof) return
    if (!isBrowserOnline()) {
      this.emit({ realtimeStatus: 'offline', realtimeError: 'Нет подключения к сети' })
      return
    }

    const mySeq = ++this.realtimeSeq
    this.emit({ realtimeStatus: this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting' })

    void this.teardownRealtime(false).then(() => {
      if (mySeq !== this.realtimeSeq || this.intentionalTeardown || !this.state.profile) return
      const currentProf = this.state.profile

      // 1. Live Presence Lobby (with automatic exponential backoff reconnect on drop)
      const presence = sb.channel('wave:presence', {
        config: { presence: { key: currentProf.id } }
      })
      presence
        .on('presence', { event: 'sync' }, () => {
          if (mySeq !== this.realtimeSeq) return
          this.syncPresenceState(presence)
        })
        .on('presence', { event: 'join' }, () => {
          if (mySeq !== this.realtimeSeq) return
          this.syncPresenceState(presence)
        })
        .on('presence', { event: 'leave' }, () => {
          if (mySeq !== this.realtimeSeq) return
          this.syncPresenceState(presence)
        })
        .subscribe((status, err) => {
          if (mySeq !== this.realtimeSeq) return
          if (status === 'SUBSCRIBED') {
            this.presenceSubscribed = true
            this.reconnectAttempt = 0
            clearTimeout(this.reconnectTimer)
            this.reconnectTimer = undefined
            this.emit({ realtimeStatus: 'connected', realtimeError: null })
            void this.trackMyPresence()
            this.syncPresenceState(presence)
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            this.presenceSubscribed = false
            if (!this.intentionalTeardown && this.state.userId) {
              console.warn('[Wave Social] Presence channel disconnected:', status, err?.message ?? '')
              this.scheduleRealtimeReconnect(status)
            }
          }
        })
      this.presenceCh = presence

      // 2. Personal Jam Signaling Channel
      const signal = sb.channel(`wave:jam-signal:${currentProf.id}`, {
        config: { broadcast: { self: false } }
      })
      signal
        .on('broadcast', { event: 'jam_request' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          void this.handleIncomingJamRequest(payload as IncomingJamRequest)
        })
        .on('broadcast', { event: 'jam_response' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          void this.handleJamResponse(payload as any)
        })
        .on('broadcast', { event: 'jam_kick' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          if (this.state.cloudJam.role === 'guest' && this.state.cloudJam.hostId === payload?.hostId) {
            void this.leaveCloudJam(false)
            this.notify('Владелец отключил вас от джема')
          }
        })
        .on('broadcast', { event: 'jam_closed' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          if (this.state.cloudJam.role === 'guest' && this.state.cloudJam.hostId === payload?.hostId) {
            void this.leaveCloudJam(false)
            this.notify(`@${payload?.hostUsername || 'Хост'} закрыл джем`)
          }
        })
        .subscribe((status, err) => {
          if (mySeq !== this.realtimeSeq) return
          if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !this.intentionalTeardown) {
            console.warn('[Wave Social] Signal channel error:', status, err?.message ?? '')
          }
        })
      this.signalCh = signal

      // 3. Realtime Own Profile Updates (instant tg_subscribed unlock without app restart!)
      const profCh = sb
        .channel(`wave:profile:${currentProf.id}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${currentProf.id}` },
          (payload) => {
            if (mySeq !== this.realtimeSeq) return
            const nextRow = payload.new as any
            if (!nextRow?.id) return
            const prevProfile = this.state.profile
            const wasSubscribed = Boolean(prevProfile?.tgSubscribed)
            const nextProfile = mapProfileRow(nextRow)
            // Skip redundant state emit when only updated_at changed from our own HTTP presence ping
            if (
              prevProfile &&
              prevProfile.username === nextProfile.username &&
              prevProfile.avatarUrl === nextProfile.avatarUrl &&
              prevProfile.jamPrivacy === nextProfile.jamPrivacy &&
              prevProfile.tgSubscribed === nextProfile.tgSubscribed &&
              prevProfile.plan === nextProfile.plan
            ) {
              return
            }
            this.emit({ profile: nextProfile })
            if (!wasSubscribed && nextProfile.tgSubscribed) {
              this.notify('✅ Подписка на @aidiotq подтверждена! Доступ к Spotify, Яндекс Музыке и SoundCloud открыт')
              void this.syncIntegrationsAfterLogin(false)
            }
          }
        )
        .subscribe()
      this.profileCh = profCh

      // 4. Realtime Friendships DB Changes
      const fr = sb
        .channel(`wave:friendships:${currentProf.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'friendships' },
          () => {
            if (mySeq !== this.realtimeSeq) return
            void this.refreshFriendships()
          }
        )
        .subscribe()
      this.friendshipsCh = fr

      // 5. Realtime Shared Playlists membership/header changes
      const spl = sb
        .channel(`wave:shared-playlists:${currentProf.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_playlists' }, () => {
          if (mySeq !== this.realtimeSeq) return
          void this.refreshSharedPlaylists()
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_playlist_members' }, () => {
          if (mySeq !== this.realtimeSeq) return
          void this.refreshSharedPlaylists()
        })
        .subscribe()
      this.sharedListsCh = spl

      // 6. Cross-device Handoff Broadcast Channel (PC <-> Android)
      const handoff = sb.channel(`wave:handoff:${currentProf.id}`, {
        config: { broadcast: { self: false } }
      })
      handoff
        .on('broadcast', { event: 'handoff_state' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          this.handleIncomingHandoffState(payload as HandoffPayload)
        })
        .on('broadcast', { event: 'handoff_claim' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          const claim = payload as HandoffClaimPayload | undefined
          if (!claim?.claimedByDeviceId || claim.claimedByDeviceId === this.desktopDeviceId) return
          this.emit({ remoteHandoff: null })
          for (const fn of this.handoffClaimListeners) fn(claim)
        })
        .subscribe((status) => {
          if (mySeq !== this.realtimeSeq) return
          this.handoffSubscribed = status === 'SUBSCRIBED'
        })
      this.handoffCh = handoff
    })
  }

  private async teardownRealtime(markIntentional = true): Promise<void> {
    if (markIntentional) {
      this.intentionalTeardown = true
      this.realtimeSeq++
    }
    this.presenceSubscribed = false
    this.handoffSubscribed = false
    clearInterval(this.jamHeartbeat)
    clearTimeout(this.pendingReqTimer)
    clearTimeout(this.tasteSyncTimer)
    const sb = this.client
    const oldPresence = this.presenceCh
    const oldHandoff = this.handoffCh
    const oldSignal = this.signalCh
    const oldProfile = this.profileCh
    const oldFriendships = this.friendshipsCh
    const oldSharedLists = this.sharedListsCh
    const oldJamRoom = this.jamRoomCh
    this.jamRoomCh = null
    this.presenceCh = null
    this.handoffCh = null
    this.signalCh = null
    this.profileCh = null
    this.friendshipsCh = null
    this.sharedListsCh = null
    if (sb) {
      if (oldPresence) {
        await oldPresence.untrack().catch(() => undefined)
        await sb.removeChannel(oldPresence).catch(() => undefined)
      }
      if (oldHandoff) await sb.removeChannel(oldHandoff).catch(() => undefined)
      if (oldJamRoom) await sb.removeChannel(oldJamRoom).catch(() => undefined)
      if (oldSignal) await sb.removeChannel(oldSignal).catch(() => undefined)
      if (oldProfile) await sb.removeChannel(oldProfile).catch(() => undefined)
      if (oldFriendships) await sb.removeChannel(oldFriendships).catch(() => undefined)
      if (oldSharedLists) await sb.removeChannel(oldSharedLists).catch(() => undefined)
    }
  }

  updateMyPresence(playing: boolean, track: JamTrackMeta | null): void {
    this.lastPlaybackSnapshot = { playing, track }
    void this.trackMyPresence()
    void this.pingMyPresenceHttp(false)
  }

  private async trackMyPresence(): Promise<void> {
    const prof = this.state.profile
    if (!this.presenceCh || !prof || !this.presenceSubscribed) return
    try {
      await this.presenceCh.track({
        userId: prof.id,
        username: prof.username,
        avatarUrl: prof.avatarUrl,
        jamPrivacy: prof.jamPrivacy,
        playing: this.lastPlaybackSnapshot.playing,
        track: this.lastPlaybackSnapshot.track,
        updatedAt: Date.now()
      } satisfies FriendPresence)
    } catch {
      /* ignore before channel subscribed */
    }
  }

  private async sendSignal(targetUserId: string, event: string, payload: Record<string, unknown>): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    const ch = sb.channel(`wave:jam-signal:${targetUserId}`, {
      config: { broadcast: { self: false, ack: true } }
    })
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        void sb.removeChannel(ch).catch(() => undefined)
        resolve()
      }, 4500)
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void ch
            .send({ type: 'broadcast', event, payload })
            .finally(() => {
              clearTimeout(timer)
              setTimeout(() => void sb.removeChannel(ch).catch(() => undefined), 300)
              resolve()
            })
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer)
          void sb.removeChannel(ch).catch(() => undefined)
          resolve()
        }
      })
    })
  }

  // ---------------------------------------------------------------------------
  // Approved Cloud Jam (ask / open / closed + Broadcast Sync)
  // ---------------------------------------------------------------------------

  async requestJoinFriendJam(friend: WaveProfile): Promise<void> {
    const me = this.state.profile
    if (!me) {
      this.notify('Войдите в аккаунт Wave Player, чтобы подключаться к джемам друзей')
      return
    }
    const live = this.state.onlineMap[friend.id]
    const privacy = live?.jamPrivacy ?? friend.jamPrivacy
    if (privacy === 'closed') {
      this.notify(`У @${friend.username} закрыт доступ к джему`)
      return
    }
    if (this.state.cloudJam.role === 'host') {
      await this.closeHostJam()
    } else if (this.state.cloudJam.role === 'guest') {
      await this.leaveCloudJam(true)
    }

    const requestId = `${me.id}-${Date.now()}`
    this.emitJam({
      pendingHostId: friend.id,
      pendingHostUsername: friend.username
    })
    this.notify(
      privacy === 'open'
        ? `Подключаюсь к джему @${friend.username}…`
        : `Запрос отправлен @${friend.username} — ожидаем подтверждения…`
    )

    await this.sendSignal(friend.id, 'jam_request', {
      requestId,
      guestId: me.id,
      guestUsername: me.username,
      guestAvatar: me.avatarUrl,
      createdAt: Date.now()
    })

    clearTimeout(this.pendingReqTimer)
    this.pendingReqTimer = setTimeout(() => {
      if (this.state.cloudJam.pendingHostId === friend.id) {
        this.emitJam({ pendingHostId: null, pendingHostUsername: null })
        this.notify(`@${friend.username} не ответил на запрос в джем`)
      }
    }, 35_000)
  }

  private async handleIncomingJamRequest(req: IncomingJamRequest): Promise<void> {
    const me = this.state.profile
    if (!me || !req?.guestId || req.guestId === me.id) return

    if (me.jamPrivacy === 'closed') {
      await this.sendSignal(req.guestId, 'jam_response', {
        requestId: req.requestId,
        accepted: false,
        reason: 'closed',
        hostId: me.id,
        hostUsername: me.username
      })
      return
    }

    if (me.jamPrivacy === 'open') {
      await this.approveJamRequest(req)
      return
    }

    // Mode 'ask': show interactive toast notification to owner
    const dedup = this.state.incomingJamRequests.filter((x) => x.guestId !== req.guestId)
    this.emit({ incomingJamRequests: [...dedup, req] })
  }

  async approveJamRequest(req: IncomingJamRequest): Promise<void> {
    const me = this.state.profile
    if (!me) return
    this.emit({
      incomingJamRequests: this.state.incomingJamRequests.filter((x) => x.requestId !== req.requestId)
    })

    if (this.state.cloudJam.role === 'guest') {
      await this.leaveCloudJam(true)
    }

    await this.ensureHostRoomSubscribed()
    const guests = this.state.cloudJam.guests.filter((g) => g.userId !== req.guestId)
    guests.push({
      userId: req.guestId,
      username: req.guestUsername,
      avatarUrl: req.guestAvatar || '',
      joinedAt: Date.now()
    })
    this.emitJam({
      role: 'host',
      hostId: me.id,
      hostUsername: me.username,
      guests
    })

    await this.sendSignal(req.guestId, 'jam_response', {
      requestId: req.requestId,
      accepted: true,
      hostId: me.id,
      hostUsername: me.username
    })
    this.notify(`@${req.guestUsername} подключился к вашему джему`)

    // Send initial snapshot shortly after guest subscribes
    setTimeout(() => this.broadcastHostSync('heartbeat'), 900)
  }

  async declineJamRequest(req: IncomingJamRequest): Promise<void> {
    const me = this.state.profile
    this.emit({
      incomingJamRequests: this.state.incomingJamRequests.filter((x) => x.requestId !== req.requestId)
    })
    if (!me) return
    await this.sendSignal(req.guestId, 'jam_response', {
      requestId: req.requestId,
      accepted: false,
      reason: 'declined',
      hostId: me.id,
      hostUsername: me.username
    })
  }

  private async handleJamResponse(payload: {
    accepted: boolean
    reason?: string
    hostId: string
    hostUsername: string
  }): Promise<void> {
    clearTimeout(this.pendingReqTimer)
    this.emitJam({ pendingHostId: null, pendingHostUsername: null })
    if (!payload.accepted) {
      this.notify(
        payload.reason === 'closed'
          ? `У @${payload.hostUsername} закрыт джем`
          : `@${payload.hostUsername} отклонил запрос в джем`
      )
      return
    }
    await this.joinHostRoomAsGuest(payload.hostId, payload.hostUsername)
  }

  private async ensureHostRoomSubscribed(): Promise<void> {
    const sb = this.ensureClient()
    const me = this.state.profile
    if (!sb || !me) return
    if (this.jamRoomCh && this.state.cloudJam.role === 'host') return

    if (this.jamRoomCh) {
      await sb.removeChannel(this.jamRoomCh).catch(() => undefined)
      this.jamRoomCh = null
    }

    const room = sb.channel(`wave:jam-room:${me.id}`, {
      config: { broadcast: { self: false } }
    })
    room
      .on('broadcast', { event: 'guest_leave' }, ({ payload }) => {
        const gid = String(payload?.guestId || '')
        if (!gid) return
        const left = this.state.cloudJam.guests.find((g) => g.userId === gid)
        const nextGuests = this.state.cloudJam.guests.filter((g) => g.userId !== gid)
        this.emitJam({ guests: nextGuests })
        if (left) this.notify(`@${left.username} вышел из вашего джема`)
      })
      .on('broadcast', { event: 'guest_request_sync' }, () => {
        this.broadcastHostSync('heartbeat')
      })
      .on('broadcast', { event: 'queue_add' }, ({ payload }) => {
        const ev = payload as JamQueueAddEvent
        if (!ev?.track) return
        if (!this.state.cloudJam.allowGuestQueue) return
        for (const fn of this.queueAddListeners) fn(ev)
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const ev = payload as JamReactionEvent
        if (!ev?.emoji) return
        for (const fn of this.reactionListeners) fn(ev)
      })

    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 3000)
      room.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(t)
          resolve()
        }
      })
    })
    this.jamRoomCh = room

    clearInterval(this.jamHeartbeat)
    this.jamHeartbeat = setInterval(() => {
      if (this.state.cloudJam.role === 'host' && this.state.cloudJam.guests.length > 0) {
        this.broadcastHostSync('heartbeat')
      }
    }, 4000)
  }

  private async joinHostRoomAsGuest(hostId: string, hostUsername: string): Promise<void> {
    const sb = this.ensureClient()
    const me = this.state.profile
    if (!sb || !me) return

    if (this.jamRoomCh) {
      await sb.removeChannel(this.jamRoomCh).catch(() => undefined)
      this.jamRoomCh = null
    }

    const room = sb.channel(`wave:jam-room:${hostId}`, {
      config: { broadcast: { self: false } }
    })
    room
      .on('broadcast', { event: 'jam_sync' }, ({ payload }) => {
        const sync = payload as CloudJamSyncPayload
        if (!sync) return
        const label = sync.track ? `${sync.track.artist} — ${sync.track.title}` : ''
        this.emitJam({
          lastSyncLabel: label,
          allowGuestQueue: sync.allowGuestQueue ?? this.state.cloudJam.allowGuestQueue
        })
        for (const fn of this.remoteSyncListeners) fn(sync)
      })
      .on('broadcast', { event: 'jam_settings' }, ({ payload }) => {
        if (typeof payload?.allowGuestQueue === 'boolean') {
          this.emitJam({ allowGuestQueue: payload.allowGuestQueue })
        }
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const ev = payload as JamReactionEvent
        if (!ev?.emoji) return
        for (const fn of this.reactionListeners) fn(ev)
      })
      .on('broadcast', { event: 'jam_kick' }, ({ payload }) => {
        if (payload?.guestId === me.id) {
          void this.leaveCloudJam(false)
          this.notify('Владелец отключил вас от джема')
        }
      })
      .on('broadcast', { event: 'jam_closed' }, () => {
        void this.leaveCloudJam(false)
        this.notify(`@${hostUsername} закрыл джем`)
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void room.send({
            type: 'broadcast',
            event: 'guest_request_sync',
            payload: { guestId: me.id, guestUsername: me.username }
          })
        }
      })

    this.jamRoomCh = room
    this.emitJam({
      role: 'guest',
      hostId,
      hostUsername,
      guests: [],
      lastSyncLabel: ''
    })
    this.notify(`Вы подключены к джему @${hostUsername}`)
  }

  broadcastHostSync(
    eventType: CloudJamSyncPayload['eventType'],
    override?: { track?: JamTrackMeta | null; positionSec?: number; playing?: boolean }
  ): void {
    const me = this.state.profile
    if (this.state.cloudJam.role !== 'host' || !this.jamRoomCh || !me) return
    if (this.state.cloudJam.guests.length === 0) return

    const snap = this.hostSnapshotProvider?.() ?? {
      track: this.lastPlaybackSnapshot.track,
      positionSec: 0,
      playing: this.lastPlaybackSnapshot.playing
    }
    const payload: CloudJamSyncPayload = {
      eventType,
      track: override?.track !== undefined ? override.track : snap.track,
      positionSec: override?.positionSec ?? snap.positionSec,
      playing: override?.playing ?? snap.playing,
      allowGuestQueue: this.state.cloudJam.allowGuestQueue,
      sentAt: Date.now(),
      hostId: me.id,
      hostUsername: me.username
    }
    void this.jamRoomCh.send({
      type: 'broadcast',
      event: 'jam_sync',
      payload
    })
  }

  setAllowGuestQueue(allow: boolean): void {
    this.emitJam({ allowGuestQueue: allow })
    if (this.state.cloudJam.role === 'host' && this.jamRoomCh) {
      void this.jamRoomCh.send({
        type: 'broadcast',
        event: 'jam_settings',
        payload: { allowGuestQueue: allow }
      })
    }
  }

  async suggestTrackToJamQueue(track: JamTrackMeta): Promise<void> {
    const me = this.state.profile
    if (this.state.cloudJam.role !== 'guest' || !this.jamRoomCh || !me) return
    if (!this.state.cloudJam.allowGuestQueue) {
      this.notify('Хост отключил добавление треков гостями')
      return
    }
    await this.jamRoomCh.send({
      type: 'broadcast',
      event: 'queue_add',
      payload: {
        track,
        suggestedBy: me.username,
        guestId: me.id
      } satisfies JamQueueAddEvent
    })
    this.notify(`Трек предложен в очередь @${this.state.cloudJam.hostUsername}: ${track.title}`)
  }

  sendJamReaction(emoji: string): void {
    const me = this.state.profile
    const ev: JamReactionEvent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      emoji,
      fromUsername: me?.username || 'Вы',
      sentAt: Date.now()
    }
    // Emit immediately for local user too
    for (const fn of this.reactionListeners) fn(ev)
    if (this.jamRoomCh) {
      void this.jamRoomCh.send({
        type: 'broadcast',
        event: 'reaction',
        payload: ev
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Taste Summary & Friend Compatibility (Blend)
  // ---------------------------------------------------------------------------

  scheduleTasteSync(): void {
    if (!this.state.userId) return
    clearTimeout(this.tasteSyncTimer)
    this.tasteSyncTimer = setTimeout(() => {
      void this.syncMyTasteSummary()
    }, 2000)
  }

  async syncMyTasteSummary(): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) return
    try {
      const summary = await window.api.tasteSummary()
      this.emit({ myTaste: summary })
      await sb.from('user_taste_summary').upsert(
        {
          user_id: myId,
          top_artists: summary.topArtists,
          top_genres: summary.topGenres,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'user_id' }
      )
    } catch {
      /* silent */
    }
  }

  async refreshFriendTastes(): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) return
    const friendIds = this.state.friends.map((f) => f.profile.id)
    if (!friendIds.length) {
      this.emit({ friendTasteMap: {} })
      return
    }
    try {
      const { data } = await sb
        .from('user_taste_summary')
        .select('user_id, top_artists, top_genres, updated_at')
        .in('user_id', friendIds)
      const map: Record<string, UserTasteSummary> = {}
      for (const r of data ?? []) {
        map[String(r.user_id)] = {
          topArtists: Array.isArray(r.top_artists) ? (r.top_artists as TasteItem[]) : [],
          topGenres: Array.isArray(r.top_genres) ? (r.top_genres as TasteItem[]) : [],
          updatedAt: r.updated_at ? String(r.updated_at) : undefined
        }
      }
      this.emit({ friendTasteMap: map })
    } catch {
      /* silent */
    }
  }

  // ---------------------------------------------------------------------------
  // Cross-Platform Shared Playlists (Realtime tracks)
  // ---------------------------------------------------------------------------

  async refreshSharedPlaylists(): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) {
      this.emit({ sharedPlaylists: [] })
      return
    }
    try {
      const { data: pls } = await sb
        .from('shared_playlists')
        .select('id, owner_id, title, cover_url, created_at')
        .order('created_at', { ascending: false })
      if (!pls?.length) {
        this.emit({ sharedPlaylists: [] })
        return
      }
      const plIds = pls.map((p: any) => String(p.id))
      const [{ data: membersRows }, { data: trackRows }] = await Promise.all([
        sb.from('shared_playlist_members').select('playlist_id, user_id, role').in('playlist_id', plIds),
        sb.from('shared_playlist_tracks').select('id, playlist_id').in('playlist_id', plIds)
      ])

      const allUserIds = [
        ...new Set([
          ...pls.map((p: any) => String(p.owner_id)),
          ...(membersRows ?? []).map((m: any) => String(m.user_id))
        ])
      ]
      const profMap = new Map<string, WaveProfile>()
      if (allUserIds.length) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id, username, avatar_url, jam_privacy')
          .in('id', allUserIds)
        for (const p of profs ?? []) profMap.set(String(p.id), mapProfileRow(p))
      }

      const counts = new Map<string, number>()
      for (const tr of trackRows ?? []) {
        const pid = String(tr.playlist_id)
        counts.set(pid, (counts.get(pid) ?? 0) + 1)
      }

      const list: SharedPlaylist[] = pls.map((p: any) => {
        const pid = String(p.id)
        const mems: SharedPlaylistMember[] = (membersRows ?? [])
          .filter((m: any) => String(m.playlist_id) === pid)
          .map((m: any) => {
            const prof = profMap.get(String(m.user_id))
            return {
              userId: String(m.user_id),
              username: prof?.username ?? 'user',
              avatarUrl: prof?.avatarUrl ?? '',
              role: m.role === 'owner' ? 'owner' : 'editor'
            }
          })
        return {
          id: pid,
          ownerId: String(p.owner_id),
          title: String(p.title),
          coverUrl: sanitizeHttpUrl(p.cover_url),
          createdAt: String(p.created_at || ''),
          members: mems,
          trackCount: counts.get(pid) ?? 0
        }
      })

      this.emit({ sharedPlaylists: list })
    } catch {
      /* silent */
    }
  }

  async createSharedPlaylist(title: string, friendUserIds: string[]): Promise<SharedPlaylist | null> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) throw new Error('Войдите в аккаунт Wave Player')
    const cleanTitle = title.trim()
    if (!cleanTitle) throw new Error('Введите название плейлиста')

    const { data: pl, error } = await sb
      .from('shared_playlists')
      .insert({ owner_id: myId, title: cleanTitle, cover_url: '' })
      .select('id, owner_id, title, cover_url, created_at')
      .single()
    if (error || !pl) throw new Error(error?.message || 'Не удалось создать совместный плейлист')

    const uniqueFriends = [...new Set(friendUserIds.filter((id) => id && id !== myId))]
    const memberInserts = [
      { playlist_id: pl.id, user_id: myId, role: 'owner' },
      ...uniqueFriends.map((uid) => ({ playlist_id: pl.id, user_id: uid, role: 'editor' }))
    ]
    await sb.from('shared_playlist_members').insert(memberInserts)
    await this.refreshSharedPlaylists()
    this.notify(`Создан совместный плейлист «${cleanTitle}»`)
    return this.state.sharedPlaylists.find((x) => x.id === String(pl.id)) ?? null
  }

  async deleteSharedPlaylist(playlistId: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    await sb.from('shared_playlists').delete().eq('id', playlistId)
    await this.refreshSharedPlaylists()
    this.notify('Совместный плейлист удалён')
  }

  async fetchSharedPlaylistTracks(playlistId: string): Promise<SharedPlaylistTrack[]> {
    const sb = this.ensureClient()
    if (!sb) return []
    const { data: rows } = await sb
      .from('shared_playlist_tracks')
      .select('id, playlist_id, added_by, title, artist, duration, cover_url, source_ids, added_at')
      .eq('playlist_id', playlistId)
      .order('added_at', { ascending: true })
    if (!rows?.length) return []

    const adderIds = [...new Set(rows.map((r: any) => String(r.added_by)))]
    const profMap = new Map<string, WaveProfile>()
    if (adderIds.length) {
      const { data: profs } = await sb
        .from('profiles')
        .select('id, username, avatar_url, jam_privacy')
        .in('id', adderIds)
      for (const p of profs ?? []) profMap.set(String(p.id), mapProfileRow(p))
    }

    return rows.map((r: any) => {
      const adder = profMap.get(String(r.added_by))
      return {
        id: String(r.id),
        playlistId: String(r.playlist_id),
        addedBy: String(r.added_by),
        addedByUsername: adder?.username ?? 'друг',
        addedByAvatar: adder?.avatarUrl ?? '',
        title: String(r.title),
        artist: String(r.artist || ''),
        duration: Number(r.duration || 0),
        coverUrl: sanitizeHttpUrl(r.cover_url),
        sourceIds: (r.source_ids && typeof r.source_ids === 'object' ? r.source_ids : {}) as Record<string, string>,
        addedAt: String(r.added_at || '')
      }
    })
  }

  subscribeSharedPlaylistTracks(
    playlistId: string,
    onUpdate: (tracks: SharedPlaylistTrack[]) => void
  ): () => void {
    const sb = this.ensureClient()
    if (!sb) return () => undefined
    const ch = sb
      .channel(`wave:shared-tracks:${playlistId}:${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shared_playlist_tracks', filter: `playlist_id=eq.${playlistId}` },
        () => {
          void this.fetchSharedPlaylistTracks(playlistId).then(onUpdate)
          void this.refreshSharedPlaylists()
        }
      )
      .subscribe()
    return () => {
      void sb.removeChannel(ch).catch(() => undefined)
    }
  }

  async addTrackToSharedPlaylist(playlistId: string, track: Track): Promise<void> {
    const sb = this.ensureClient()
    const myId = this.state.userId
    if (!sb || !myId) throw new Error('Войдите в аккаунт Wave Player')

    const sourceIds: Record<string, string> = {
      source: track.source,
      ref: track.ref
    }
    if (track.spotifyId || track.source === 'spotify') sourceIds.spotifyId = track.spotifyId || track.ref
    if (track.source === 'yandex') sourceIds.yandexId = track.ref
    if (track.source === 'soundcloud') sourceIds.soundcloudId = track.ref
    if (track.source === 'deezer') sourceIds.deezerId = track.ref
    if (track.source === 'youtube') sourceIds.youtubeId = track.ref

    const safeCover = sanitizeHttpUrl(track.cover)
    const { error } = await sb.from('shared_playlist_tracks').insert({
      playlist_id: playlistId,
      added_by: myId,
      title: track.title,
      artist: track.artist,
      duration: Math.round(track.duration || 0),
      cover_url: safeCover,
      source_ids: sourceIds
    })
    if (error) throw new Error(error.message)

    // Set playlist cover if it was empty and track has cover
    const pl = this.state.sharedPlaylists.find((p) => p.id === playlistId)
    if (pl && !pl.coverUrl && safeCover) {
      await sb.from('shared_playlists').update({ cover_url: safeCover }).eq('id', playlistId)
    }
    await this.refreshSharedPlaylists()
    this.notify(`Добавлено в общий плейлист: ${track.title}`)
  }

  async removeTrackFromSharedPlaylist(trackRowId: string): Promise<void> {
    const sb = this.ensureClient()
    if (!sb) return
    await sb.from('shared_playlist_tracks').delete().eq('id', trackRowId)
    await this.refreshSharedPlaylists()
  }

  async kickGuest(guestId: string): Promise<void> {
    const me = this.state.profile
    if (this.state.cloudJam.role !== 'host' || !me) return
    const target = this.state.cloudJam.guests.find((g) => g.userId === guestId)
    const nextGuests = this.state.cloudJam.guests.filter((g) => g.userId !== guestId)
    this.emitJam({ guests: nextGuests })
    if (this.jamRoomCh) {
      await this.jamRoomCh
        .send({ type: 'broadcast', event: 'jam_kick', payload: { guestId, hostId: me.id } })
        .catch(() => undefined)
    }
    await this.sendSignal(guestId, 'jam_kick', { hostId: me.id, hostUsername: me.username })
    if (target) this.notify(`@${target.username} отключён от джема`)
  }

  async closeHostJam(): Promise<void> {
    const me = this.state.profile
    const sb = this.client
    clearInterval(this.jamHeartbeat)
    const guests = [...this.state.cloudJam.guests]
    if (this.jamRoomCh && me) {
      await this.jamRoomCh
        .send({ type: 'broadcast', event: 'jam_closed', payload: { hostId: me.id, hostUsername: me.username } })
        .catch(() => undefined)
      if (sb) await sb.removeChannel(this.jamRoomCh).catch(() => undefined)
      this.jamRoomCh = null
    }
    if (me) {
      for (const g of guests) {
        void this.sendSignal(g.userId, 'jam_closed', { hostId: me.id, hostUsername: me.username })
      }
    }
    this.emitJam({ ...DEFAULT_CLOUD_JAM })
    this.notify('Джем закрыт')
  }

  async leaveCloudJam(notifyHost = true): Promise<void> {
    const me = this.state.profile
    const sb = this.client
    clearTimeout(this.pendingReqTimer)
    if (this.jamRoomCh) {
      if (notifyHost && me && this.state.cloudJam.role === 'guest') {
        await this.jamRoomCh
          .send({ type: 'broadcast', event: 'guest_leave', payload: { guestId: me.id, guestUsername: me.username } })
          .catch(() => undefined)
      }
      if (sb) await sb.removeChannel(this.jamRoomCh).catch(() => undefined)
      this.jamRoomCh = null
    }
    this.emitJam({ ...DEFAULT_CLOUD_JAM })
  }
}

export const socialManager = new SupabaseSocialManager()
