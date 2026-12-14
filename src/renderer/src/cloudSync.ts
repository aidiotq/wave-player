import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../config/supabase'
import type {
  AppSettings,
  CloudIntegrationRecord,
  CloudMomentInput,
  CloudPlaylistPayload,
  CloudTasteProfilePayload,
  FollowedArtist,
  IntegrationProvider,
  Track,
  TrackMoment
} from '../../shared/types'

// -----------------------------------------------------------------------------
// Wave Sync v2 — Public Types & Constants
// -----------------------------------------------------------------------------

export const SUPPORTED_INTEGRATION_PROVIDERS: readonly IntegrationProvider[] = [
  'spotify',
  'yandex',
  'youtube',
  'soundcloud'
]

export type SyncScope = 'likes' | 'playlists' | 'integrations' | 'all'

export type CloudSyncStateValue = 'idle' | 'syncing' | 'synced' | 'error'

export interface CloudSyncStatus {
  state: CloudSyncStateValue
  lastSyncedAt?: number
  errorMessage?: string
  pendingChanges: number
}

/** Alias kept for compatibility with existing imports. */
export type CloudSyncState = CloudSyncStatus

/** Compact cloud track format — strictly excludes local paths and transient stream URLs. */
export interface CloudCompactTrack {
  id: string
  title: string
  artist: string
  album: string
  duration: number
  cover: string
  source: Exclude<Track['source'], 'local'>
  ref: string
  spotifyId?: string
  yandexId?: string
  ytVideoId?: string
  scTrackId?: string
  addedAt?: number
}

/** Unified PC <-> Android Handoff state (Wave Sync v2). */
export interface WaveHandoffState {
  deviceId: string
  deviceName: string
  platform: 'windows' | 'android'
  track: CloudCompactTrack
  positionMs: number
  isPlaying: boolean
  queue: CloudCompactTrack[]
  queueIndex: number
  updatedAtMs: number
  effectPreset?: string
}

/** Alias kept for compatibility with existing imports. */
export type HandoffPayload = WaveHandoffState

export interface HandoffClaimPayload {
  claimedByDeviceId: string
  claimedAtMs: number
}

export interface SyncNudgePayload {
  type: 'sync_nudge'
  deviceId: string
  scope: SyncScope
  ts: number
}

export interface SyncTombstones {
  likes: Record<string, number>
  playlists: Record<string, number>
}

export const WAVE_SYNC_CHANNEL_PREFIX = 'wave:sync:'
export const HANDOFF_MAX_QUEUE_ITEMS = 50
export const HANDOFF_MAX_AGE_MS = 10 * 60 * 1000 // 10 minutes
export const HANDOFF_PAUSED_HIDE_MS = 2 * 60 * 1000 // 2 minutes
export const HANDOFF_SEEK_DEBOUNCE_MS = 1500
export const HANDOFF_HEARTBEAT_MS = 20_000

const LIKE_PAGE_SIZE = 1000
const LIKE_MAX_FETCH = 5000
const LIKE_UPSERT_CHUNK = 200
const LIKE_DELETE_CHUNK = 50
const PLAYLIST_MAX_TRACKS = 3000
const PLAYLIST_LARGE_THRESHOLD = 400
const PLAYLIST_SMALL_BATCH_MAX = 3
const PLAYLIST_SMALL_BATCH_MAX_TRACKS = 600
const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const TOMBSTONE_MAX_ENTRIES = 500
const NUDGE_DEBOUNCE_MS = 500
const AUTO_RETRY_COOLDOWN_MS = 10_000

const LS_PENDING_KEY = 'wave_sync_v2_pending'
const LS_TOMBSTONES_KEY = 'wave_sync_v2_tombstones'
const LS_PLAYLIST_DELETES_KEY = 'wave_sync_v2_playlist_deletes'
const LS_LIKE_DELETES_KEY = 'wave_sync_v2_like_deletes'

/** Portable cross-device settings (strictly excludes local Windows paths, audio devices, hotkeys, and API keys). */
const SYNCABLE_SETTING_KEYS: (keyof AppSettings)[] = [
  'crossSyncLikes',
  'yandexQuality',
  'superWaveMix',
  'aiDjEnabled',
  'aiDjVoiceEnabled',
  'aiDjPersona',
  'aiDjFrequency',
  'aiDjVoice',
  'agentPersona',
  'agentUserName',
  'agentTalkativeness',
  'agentCustomPrompt',
  'agentVoiceEnabled',
  'agentVoiceVolume',
  'agentAvatarHair',
  'agentAvatarEyes',
  'agentAvatarAccessory',
  'autoGainEnabled',
  'autoGainLevel',
  'customBgBlur',
  'customBgDim',
  'customBgGlassOpacity',
  'newYearThemeEnabled',
  'snowEnabled',
  'snowIntensity',
  'snowSpeed',
  'snowScale',
  'discoveryMode',
  'waveTimeAdapt'
]

// -----------------------------------------------------------------------------
// Async Mutex Utility
// -----------------------------------------------------------------------------

class AsyncMutex {
  private tail: Promise<void> = Promise.resolve()

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void
    const next = new Promise<void>((resolve) => {
      release = resolve
    })
    const prev = this.tail
    this.tail = prev.then(() => next)
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }
}

class PostgrestHttpError extends Error {
  status: number
  code: string
  details: string

  constructor(status: number, message: string, code = '', details = '') {
    super(message)
    this.name = 'PostgrestHttpError'
    this.status = status
    this.code = code
    this.details = details
  }
}

// -----------------------------------------------------------------------------
// Pure Validation, Sanitization, Deduplication & Handoff Helpers
// -----------------------------------------------------------------------------

function isSupportedIntegrationProvider(raw: string): raw is IntegrationProvider {
  return (SUPPORTED_INTEGRATION_PROVIDERS as readonly string[]).includes(raw)
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

function isNetworkFailure(err: unknown): boolean {
  if (!isOnline()) return true
  if (err instanceof PostgrestHttpError) {
    return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504
  }
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|err_internet|offline|timeout|aborted/i.test(
    msg
  )
}

function isIgnorableIntegrationWriteError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const rec = err as { code?: unknown; status?: unknown; message?: unknown; details?: unknown }
  const code = String(rec.code ?? '')
  const status = Number(rec.status ?? 0)
  const msg = `${String(rec.message ?? '')} ${String(rec.details ?? '')}`.toLowerCase()
  return (
    status === 400 ||
    status === 403 ||
    code === '23514' ||
    code === '42501' ||
    msg.includes('23514') ||
    msg.includes('row-level security') ||
    msg.includes('check constraint') ||
    msg.includes('permission denied')
  )
}

function parseFlexibleTimestampMs(raw: unknown): number | null {
  if (raw == null || raw === '') return null
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 10_000_000_000 ? Math.round(raw * 1000) : Math.round(raw)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const num = Number(trimmed)
    if (Number.isFinite(num) && num > 0) {
      return num < 10_000_000_000 ? Math.round(num * 1000) : Math.round(num)
    }
    const parsed = Date.parse(trimmed)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return null
}

function isRemoteHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const s = raw.trim()
  return /^https?:\/\//i.test(s)
}

/** Detects transient/expiring audio stream URLs that must never be persisted to cloud metadata. */
function isTransientStreamUrl(raw: string): boolean {
  const s = raw.trim().toLowerCase()
  if (!s) return false
  if (s.startsWith('blob:') || s.startsWith('data:') || s.startsWith('file://') || s.startsWith('content://')) {
    return true
  }
  if (!/^https?:\/\//i.test(s)) return false
  return (
    s.includes('googlevideo.com') ||
    s.includes('cf-media.sndcdn.com') ||
    s.includes('cf-hls-media.sndcdn.com') ||
    s.includes('storage.yandex.net') ||
    s.includes('s3.mds.yandex.net') ||
    s.includes('dzcdn.net/stream') ||
    s.includes('signature=') ||
    s.includes('expires=') ||
    s.includes('policy=') ||
    s.includes('key-pair-id=') ||
    s.includes('x-amz-signature=') ||
    s.includes('&sig=') ||
    s.includes('?sig=') ||
    s.includes('token=') ||
    s.endsWith('.m3u8') ||
    s.endsWith('.mp4') ||
    s.endsWith('.mp3') ||
    s.endsWith('.webm')
  )
}

export function isLocalTrackForCloud(
  track: CloudTrackLike | null | undefined
): boolean {
  if (!track) return true
  const src = String(track.source || '').trim().toLowerCase()
  if (src === 'local') return true
  const refLower = String(track.ref || '').trim().toLowerCase()
  const idLower = String(track.id || '').trim().toLowerCase()
  return (
    refLower.startsWith('file://') ||
    refLower.startsWith('content://') ||
    refLower.startsWith('wave://') ||
    refLower.startsWith('/') ||
    /^[a-z]:[\\/]/i.test(refLower) ||
    refLower.startsWith('\\\\') ||
    idLower.startsWith('local:') ||
    idLower.startsWith('local_') ||
    idLower.startsWith('file://') ||
    idLower.startsWith('content://')
  )
}

function normalizeCloudSource(raw: unknown): Exclude<Track['source'], 'local'> | null {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'deezer' || s === 'youtube' || s === 'yandex' || s === 'spotify' || s === 'soundcloud') {
    return s
  }
  return null
}

export type CloudTrackLike = Partial<Omit<Track, 'source'>> &
  Partial<Omit<CloudCompactTrack, 'source'>> & {
    source?: Track['source'] | string
  }

/**
 * Strips local files, transient streaming URLs, and bloated metadata, keeping only compact cloud fields.
 */
export function sanitizeTrackForCloud(
  raw: CloudTrackLike | null | undefined
): CloudCompactTrack | null {
  if (!raw || isLocalTrackForCloud(raw)) return null
  const id = String(raw.id || '').trim().slice(0, 160)
  const title = String(raw.title || '').trim().slice(0, 240)
  const source = normalizeCloudSource(raw.source)
  if (!id || !title || !source) return null

  const artist = String(raw.artist || '').trim().slice(0, 240)
  const album = String(raw.album || '').trim().slice(0, 240)
  const duration = Number.isFinite(Number(raw.duration)) ? Math.max(0, Math.round(Number(raw.duration))) : 0
  const cover = isRemoteHttpUrl(raw.cover) ? raw.cover.trim().slice(0, 500) : ''

  const rawRef = String(raw.ref || '').trim()
  const safeRef = rawRef && !isTransientStreamUrl(rawRef) ? rawRef.slice(0, 240) : ''

  const rawSpotifyId = String(raw.spotifyId || '').trim()
  const spotifyId =
    rawSpotifyId ||
    (source === 'spotify' && safeRef && !/^https?:\/\//i.test(safeRef) ? safeRef.replace(/^sp:/i, '') : '')

  const rawYandexId = String(raw.yandexId || '').trim()
  const yandexId =
    rawYandexId ||
    (source === 'yandex' && safeRef && !/^https?:\/\//i.test(safeRef) ? safeRef.replace(/^ym:/i, '') : '')

  const rawYtVideoId = String(raw.ytVideoId || (raw as Partial<Track>).youtubeId || '').trim()
  const ytVideoId =
    rawYtVideoId ||
    (source === 'youtube' && safeRef && !/^https?:\/\//i.test(safeRef) ? safeRef.replace(/^yt:/i, '') : '')

  const rawScTrackId = String(raw.scTrackId || '').trim()
  const scTrackId =
    rawScTrackId ||
    (source === 'soundcloud' && safeRef && !/^https?:\/\//i.test(safeRef) ? safeRef.replace(/^sc:/i, '') : '')

  const finalRef = safeRef || yandexId || spotifyId || ytVideoId || scTrackId || ''
  const addedAt =
    raw.addedAt && Number.isFinite(Number(raw.addedAt)) && Number(raw.addedAt) > 0
      ? Math.round(Number(raw.addedAt))
      : undefined

  return {
    id,
    title,
    artist,
    album,
    duration,
    cover,
    source,
    ref: finalRef,
    ...(spotifyId ? { spotifyId: spotifyId.slice(0, 120) } : {}),
    ...(yandexId ? { yandexId: yandexId.slice(0, 120) } : {}),
    ...(ytVideoId ? { ytVideoId: ytVideoId.slice(0, 120) } : {}),
    ...(scTrackId ? { scTrackId: scTrackId.slice(0, 120) } : {}),
    ...(addedAt ? { addedAt } : {})
  }
}

/** Converts a compact cloud track (or legacy cloud track) back to a desktop Track object. */
export function hydrateCompactTrack(
  raw: CloudTrackLike | null | undefined,
  fallbackId?: string,
  fallbackAddedAt?: number
): Track | null {
  if (!raw) return null
  const withId: CloudTrackLike = {
    ...raw,
    id: String(raw.id || fallbackId || '').trim()
  }
  const compact = sanitizeTrackForCloud(withId)
  if (!compact) return null
  return {
    id: compact.id,
    title: compact.title,
    artist: compact.artist,
    album: compact.album,
    duration: compact.duration,
    cover: compact.cover,
    genre: '',
    source: compact.source,
    ref: compact.ref,
    ...(compact.spotifyId ? { spotifyId: compact.spotifyId } : {}),
    ...(compact.ytVideoId ? { youtubeId: compact.ytVideoId } : {}),
    liked: true,
    addedAt: compact.addedAt ?? (fallbackAddedAt && fallbackAddedAt > 0 ? Math.round(fallbackAddedAt) : undefined)
  }
}

function normalizeEditionText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(
      /[\(\[\{]\s*(?:super\s+)?(?:deluxe|remaster(?:ed)?|anniversary|expanded|special|bonus|collector'?s|explicit|clean|radio\s+edit|album\s+version|single\s+version|original\s+mix|\d{4}\s+remaster(?:ed)?)[^\)\]\}]*[\)\]\}]/gi,
      ' '
    )
    .replace(
      /\s+[-–—]\s*(?:super\s+)?(?:deluxe|remaster(?:ed)?|anniversary|expanded|special\s+edition|bonus\s+track|radio\s+edit|\d{4}\s+remaster(?:ed)?).*$/i,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Semantic deduplication key: normalized `artist::title` (`ё -> е`, without `(Deluxe)` / `(Remastered)`),
 * falling back to lowercased `id`.
 */
export function normalizeTrackDedupKey(
  track: Pick<Track, 'id' | 'artist' | 'title'> | Pick<CloudCompactTrack, 'id' | 'artist' | 'title'>
): string {
  const normArtist = normalizeEditionText(String(track.artist || ''))
  const normTitle = normalizeEditionText(String(track.title || ''))
  if (normArtist && normTitle) {
    return `${normArtist}::${normTitle}`
  }
  return String(track.id || '').trim().toLowerCase()
}

export function pruneTombstones(raw: Partial<SyncTombstones> | null | undefined, nowMs = Date.now()): SyncTombstones {
  const cutoff = nowMs - TOMBSTONE_MAX_AGE_MS
  const entries: { kind: 'likes' | 'playlists'; key: string; ts: number }[] = []

  const collect = (kind: 'likes' | 'playlists', rec: unknown): void => {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return
    for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
      const cleanKey = k.trim()
      const ts = parseFlexibleTimestampMs(v)
      if (!cleanKey || !ts || ts < cutoff) continue
      entries.push({ kind, key: cleanKey, ts })
    }
  }

  collect('likes', raw?.likes)
  collect('playlists', raw?.playlists)

  // Enforce global cap of 500 newest tombstones
  entries.sort((a, b) => b.ts - a.ts)
  const limited = entries.slice(0, TOMBSTONE_MAX_ENTRIES)

  const likes: Record<string, number> = {}
  const playlists: Record<string, number> = {}
  for (const e of limited) {
    if (e.kind === 'likes') likes[e.key] = e.ts
    else playlists[e.key] = e.ts
  }
  return { likes, playlists }
}

function mergeTombstoneMaps(
  local: SyncTombstones,
  remote: SyncTombstones,
  clearedLikes: Map<string, number>,
  nowMs = Date.now()
): SyncTombstones {
  const likes: Record<string, number> = { ...remote.likes }
  for (const [k, ts] of Object.entries(local.likes)) {
    if (!likes[k] || ts > likes[k]) likes[k] = ts
  }
  // If user re-liked a track locally AFTER the remote tombstone timestamp, drop that tombstone
  for (const [k, reLikedAt] of clearedLikes.entries()) {
    if (likes[k] && reLikedAt >= likes[k]) {
      delete likes[k]
    }
  }

  const playlists: Record<string, number> = { ...remote.playlists }
  for (const [k, ts] of Object.entries(local.playlists)) {
    if (!playlists[k] || ts > playlists[k]) playlists[k] = ts
  }

  return pruneTombstones({ likes, playlists }, nowMs)
}

export function computeCompensatedHandoffPositionMs(
  handoff: WaveHandoffState,
  nowMs = Date.now()
): number {
  const baseMs = Math.max(0, Number(handoff.positionMs) || 0)
  const rawMs = handoff.isPlaying ? baseMs + Math.max(0, nowMs - Number(handoff.updatedAtMs || nowMs)) : baseMs
  const durationSec = Number(handoff.track?.duration || 0)
  if (durationSec > 0) {
    const maxMs = Math.max(0, durationSec * 1000 - (durationSec > 3 ? 1000 : 0))
    return Math.min(rawMs, maxMs)
  }
  return rawMs
}

export function isHandoffValidForDisplay(
  handoff: WaveHandoffState | null | undefined,
  myDeviceId: string,
  nowMs = Date.now()
): boolean {
  if (!handoff || !handoff.deviceId || handoff.deviceId === myDeviceId) return false
  if (!handoff.track?.title || isLocalTrackForCloud(handoff.track)) return false
  const updatedAtMs = Number(handoff.updatedAtMs || 0)
  if (!Number.isFinite(updatedAtMs) || updatedAtMs <= 0) return false
  const ageMs = nowMs - updatedAtMs
  if (ageMs < -60_000 || ageMs >= HANDOFF_MAX_AGE_MS) return false
  if (!handoff.isPlaying && ageMs >= HANDOFF_PAUSED_HIDE_MS) return false
  return true
}

/**
 * Parses incoming Wave Sync v2 `WaveHandoffState` (also tolerating legacy `positionSec`/`playing` fields).
 */
export function parseIncomingHandoff(raw: unknown): WaveHandoffState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const deviceId = String(obj.deviceId || '').trim()
  if (!deviceId) return null

  const compactTrack = sanitizeTrackForCloud(obj.track as CloudTrackLike)
  if (!compactTrack) return null

  const rawQueue = Array.isArray(obj.queue) ? obj.queue : []
  const compactQueue: CloudCompactTrack[] = []
  for (const qItem of rawQueue) {
    const c = sanitizeTrackForCloud(qItem as CloudTrackLike)
    if (c) compactQueue.push(c)
    if (compactQueue.length >= HANDOFF_MAX_QUEUE_ITEMS) break
  }
  const effectiveQueue = compactQueue.length > 0 ? compactQueue : [compactTrack]
  const rawIdx = Number(obj.queueIndex ?? 0)
  const queueIndex = Number.isFinite(rawIdx)
    ? Math.max(0, Math.min(Math.round(rawIdx), effectiveQueue.length - 1))
    : 0

  const positionMs =
    typeof obj.positionMs === 'number' && Number.isFinite(obj.positionMs)
      ? Math.max(0, Math.round(obj.positionMs))
      : typeof obj.positionSec === 'number' && Number.isFinite(obj.positionSec)
        ? Math.max(0, Math.round(obj.positionSec * 1000))
        : 0

  const isPlaying =
    typeof obj.isPlaying === 'boolean'
      ? obj.isPlaying
      : typeof obj.playing === 'boolean'
        ? obj.playing
        : false

  const updatedAtMs = parseFlexibleTimestampMs(obj.updatedAtMs) ?? Date.now()
  const platformRaw = String(obj.platform || '').trim().toLowerCase()
  const platform: 'windows' | 'android' = platformRaw === 'android' ? 'android' : 'windows'
  const deviceName =
    String(obj.deviceName || '').trim() || (platform === 'android' ? 'Wave Android' : 'Wave ПК (Windows)')
  const effectPreset = typeof obj.effectPreset === 'string' && obj.effectPreset.trim() ? obj.effectPreset.trim() : undefined

  return {
    deviceId,
    deviceName,
    platform,
    track: compactTrack,
    positionMs,
    isPlaying,
    queue: effectiveQueue,
    queueIndex,
    updatedAtMs,
    ...(effectPreset ? { effectPreset } : {})
  }
}

export function buildWaveHandoffState(input: {
  deviceId: string
  deviceName: string
  platform: 'windows' | 'android'
  track: Track
  queue: Track[]
  queueIndex: number
  positionMs: number
  isPlaying: boolean
  effectPreset?: string
}): WaveHandoffState | null {
  const compactTrack = sanitizeTrackForCloud(input.track)
  if (!compactTrack) return null

  const compactQueue: CloudCompactTrack[] = []
  let activeIdxInSafe = -1
  for (let i = 0; i < input.queue.length; i++) {
    const c = sanitizeTrackForCloud(input.queue[i])
    if (!c) continue
    if (activeIdxInSafe === -1 && (i === input.queueIndex || c.id === compactTrack.id)) {
      activeIdxInSafe = compactQueue.length
    }
    compactQueue.push(c)
  }

  let effectiveQueue = compactQueue
  let rawIdx = activeIdxInSafe
  if (rawIdx < 0) {
    effectiveQueue = [compactTrack, ...compactQueue]
    rawIdx = 0
  }

  // Slice max 50 tracks centered around queueIndex
  const halfBefore = 12
  const start = Math.max(0, Math.min(rawIdx - halfBefore, Math.max(0, effectiveQueue.length - HANDOFF_MAX_QUEUE_ITEMS)))
  const windowQueue = effectiveQueue.slice(start, start + HANDOFF_MAX_QUEUE_ITEMS)
  const adjustedIdx = Math.max(0, Math.min(rawIdx - start, windowQueue.length - 1))

  return {
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    platform: input.platform,
    track: compactTrack,
    positionMs: Math.max(0, Math.round(Number(input.positionMs) || 0)),
    isPlaying: Boolean(input.isPlaying),
    queue: windowQueue,
    queueIndex: adjustedIdx,
    updatedAtMs: Date.now(),
    ...(input.effectPreset ? { effectPreset: input.effectPreset } : {})
  }
}

function extractSyncablePreferences(settings: AppSettings): Partial<AppSettings> {
  const out: Record<string, unknown> = {}
  for (const k of SYNCABLE_SETTING_KEYS) {
    out[k] = settings[k]
  }
  return out as Partial<AppSettings>
}

function sanitizeRemotePreferences(raw: unknown): Partial<AppSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const src = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of SYNCABLE_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) {
      out[k] = src[k]
    }
  }
  return out as Partial<AppSettings>
}

function parseFollowedArtistsFromPrefs(prefsObj: Record<string, unknown>): FollowedArtist[] {
  const raw = prefsObj.followed_artists
  if (!Array.isArray(raw)) return []
  const out: FollowedArtist[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const name = String(rec.name || '').trim()
    if (!name) continue
    const deezerId = Number(rec.deezerId || 0) || 0
    const id = String(rec.id || '').trim() || (deezerId > 0 ? String(deezerId) : `name:${name.toLowerCase()}`)
    const pic = isRemoteHttpUrl(rec.picture)
      ? rec.picture.trim()
      : isRemoteHttpUrl(rec.pictureUrl)
        ? rec.pictureUrl.trim()
        : ''
    const ts = parseFlexibleTimestampMs(rec.createdAt) ?? parseFlexibleTimestampMs(rec.addedAt) ?? Date.now()
    out.push({
      id,
      deezerId,
      name,
      picture: pic,
      pictureUrl: pic,
      fans: Math.max(0, Math.round(Number(rec.fans) || 0)),
      createdAt: ts,
      addedAt: ts
    })
  }
  return out
}

function formatSyncError(err: unknown): string {
  if (!isOnline()) return 'Нет подключения к сети'
  if (err instanceof PostgrestHttpError) {
    if (err.status === 401) return 'Сессия истекла — войдите заново'
    if (err.status === 403) return 'Нет доступа к облачной синхронизации'
    if (err.status === 413) return 'Слишком большой размер плейлиста для облака'
    if (err.status >= 500) return `Сервер временно недоступен (HTTP ${err.status})`
    return err.message || `Ошибка облака (HTTP ${err.status})`
  }
  if (err instanceof Error && err.message.trim()) return err.message.trim()
  return 'Ошибка синхронизации'
}

// -----------------------------------------------------------------------------
// Wave Sync v2 Manager
// -----------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
class WaveCloudSyncManager {
  private client: SupabaseClient | null = null
  private userId: string | null = null
  private deviceId = 'win-desktop'
  private accessToken: string | null = null

  private readonly refreshMutex = new AsyncMutex()
  private readonly prefsMutex = new AsyncMutex()
  private readonly syncMutex = new AsyncMutex()

  private statusState: CloudSyncStatus = {
    state: 'idle',
    lastSyncedAt: undefined,
    errorMessage: undefined,
    pendingChanges: 0
  }

  private hasPendingSync = false
  private lastAutoRetryAt = 0
  private debounceTimer: ReturnType<typeof setTimeout> | undefined
  private flushing = false
  private lifecycleBound = false

  // Realtime channel `wave:sync:<userId>` (strictly single active instance)
  private syncChannel: RealtimeChannel | null = null
  private syncChannelSubscribed = false
  private realtimeSeq = 0
  private teardownRealtimeInFlight: Promise<void> | null = null
  private nudgeTimer: ReturnType<typeof setTimeout> | undefined
  private pendingNudgeScopes = new Set<SyncScope>()
  private latestNudgeTs = 0

  // Event-driven dirty outbox queues
  private likeUpserts = new Map<string, Track>()
  private likeDeletes = new Set<string>()
  private likesBatchDirty = false
  private playlistsDirty = false
  private playlistDeletes = new Set<string>()
  private momentUpserts = new Map<string, TrackMoment>()
  private momentDeletes = new Map<string, { trackId: string; startSec: number; endSec: number }>()
  private tasteDirty = false
  private prefsDirty = false
  private followedArtistsDirty = false
  private tombstonesDirty = false
  private pendingIntegrationPushes = new Set<IntegrationProvider>()
  private pendingIntegrationDeletes = new Set<IntegrationProvider>()

  // Local tombstones & re-like tracking
  private localTombstones: SyncTombstones = { likes: {}, playlists: {} }
  private locallyReLikedAt = new Map<string, number>()
  private lastSyncRev = 0
  private lastKnownCloudProviders = new Set<IntegrationProvider>()
  private applyingRemoteIntegrations = false
  private lastRestoredIntegrationTokens = new Map<IntegrationProvider, { fingerprint: string; at: number }>()

  // Listeners
  private stateListeners = new Set<(s: CloudSyncStatus) => void>()
  private hydratedListeners = new Set<() => void>()
  private integrationsSyncedListeners = new Set<() => void>()
  private handoffListeners = new Set<(h: WaveHandoffState | null) => void>()
  private handoffClaimListeners = new Set<(claim: HandoffClaimPayload) => void>()

  private cachedHandoff: WaveHandoffState | null = null
  private lastHandoffPersistMs = 0

  constructor() {
    this.restoreLocalOutboxMeta()
    this.bindLifecycleListeners()
  }

  // ---------------------------------------------------------------------------
  // Local Outbox Persistence (survives network drops & restarts)
  // ---------------------------------------------------------------------------

  private restoreLocalOutboxMeta(): void {
    if (typeof localStorage === 'undefined') return
    try {
      this.hasPendingSync = localStorage.getItem(LS_PENDING_KEY) === '1'
      const rawTomb = localStorage.getItem(LS_TOMBSTONES_KEY)
      if (rawTomb) {
        this.localTombstones = pruneTombstones(JSON.parse(rawTomb) as Partial<SyncTombstones>)
      }
      const rawLikeDel = localStorage.getItem(LS_LIKE_DELETES_KEY)
      if (rawLikeDel) {
        const arr = JSON.parse(rawLikeDel)
        if (Array.isArray(arr)) {
          for (const id of arr) {
            if (typeof id === 'string' && id.trim()) this.likeDeletes.add(id.trim())
          }
        }
      }
      const rawPlDel = localStorage.getItem(LS_PLAYLIST_DELETES_KEY)
      if (rawPlDel) {
        const arr = JSON.parse(rawPlDel)
        if (Array.isArray(arr)) {
          for (const k of arr) {
            if (typeof k === 'string' && k.trim()) this.playlistDeletes.add(k.trim())
          }
        }
      }
      if (this.hasPendingSync) {
        this.tombstonesDirty = true
        this.statusState = { ...this.statusState, pendingChanges: this.countPending() }
      }
    } catch (err) {
      console.warn('[WaveSync v2] Failed to restore local outbox state:', err instanceof Error ? err.message : String(err))
    }
  }

  private persistLocalOutboxMeta(): void {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(LS_PENDING_KEY, this.hasPendingSync ? '1' : '0')
      localStorage.setItem(LS_TOMBSTONES_KEY, JSON.stringify(pruneTombstones(this.localTombstones)))
      localStorage.setItem(LS_LIKE_DELETES_KEY, JSON.stringify([...this.likeDeletes]))
      localStorage.setItem(LS_PLAYLIST_DELETES_KEY, JSON.stringify([...this.playlistDeletes]))
    } catch (err) {
      console.warn('[WaveSync v2] Failed to persist local outbox state:', err instanceof Error ? err.message : String(err))
    }
  }

  // ---------------------------------------------------------------------------
  // Network & Window Lifecycle (Auto-Retry with 10s Cooldown)
  // ---------------------------------------------------------------------------

  private bindLifecycleListeners(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return
    this.lifecycleBound = true

    window.addEventListener('online', () => {
      if (!this.userId) return
      console.info('[WaveSync v2] Network online — flushing pending sync changes')
      this.resubscribeRealtime()
      if (this.hasPendingSync || this.countPending() > 0) {
        this.scheduleFlush(350)
      } else {
        void this.pullScope('all')
      }
    })

    window.addEventListener('offline', () => {
      clearTimeout(this.debounceTimer)
      if (this.userId && (this.hasPendingSync || this.countPending() > 0)) {
        this.emit({
          state: 'error',
          errorMessage: 'Нет подключения к сети — изменения будут отправлены автоматически',
          pendingChanges: this.countPending()
        })
      }
    })

    const onAppForeground = (reason: string): void => {
      if (!this.userId || !isOnline()) return
      const now = Date.now()
      if (now - this.lastAutoRetryAt < AUTO_RETRY_COOLDOWN_MS) return
      this.lastAutoRetryAt = now

      if (this.hasPendingSync || this.countPending() > 0) {
        console.info(`[WaveSync v2] Auto-retrying pending sync on ${reason}`)
        void this.flushPending()
      } else {
        // Light handoff / prefs freshness check when returning to the app
        void this.refreshRemoteHandoffOnly()
      }
    }

    window.addEventListener('focus', () => onAppForeground('focus'))
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          onAppForeground('visibilitychange')
        }
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Public State & Listener API
  // ---------------------------------------------------------------------------

  getState(): CloudSyncStatus {
    return this.statusState
  }

  getStatus(): CloudSyncStatus {
    return this.statusState
  }

  isApplyingRemoteIntegrations(): boolean {
    return this.applyingRemoteIntegrations
  }

  onStateChange(cb: (s: CloudSyncStatus) => void): () => void {
    this.stateListeners.add(cb)
    return () => this.stateListeners.delete(cb)
  }

  onHydrated(cb: () => void): () => void {
    this.hydratedListeners.add(cb)
    return () => this.hydratedListeners.delete(cb)
  }

  onIntegrationsSynced(cb: () => void): () => void {
    this.integrationsSyncedListeners.add(cb)
    return () => this.integrationsSyncedListeners.delete(cb)
  }

  onHandoffHydrated(cb: (h: WaveHandoffState | null) => void): () => void {
    this.handoffListeners.add(cb)
    return () => this.handoffListeners.delete(cb)
  }

  onHandoffClaimed(cb: (claim: HandoffClaimPayload) => void): () => void {
    this.handoffClaimListeners.add(cb)
    return () => this.handoffClaimListeners.delete(cb)
  }

  private emit(patch: Partial<CloudSyncStatus>): void {
    this.statusState = { ...this.statusState, ...patch }
    for (const fn of this.stateListeners) fn(this.statusState)
  }

  private notifyHydrated(): void {
    for (const fn of this.hydratedListeners) fn()
  }

  private notifyIntegrationsSynced(): void {
    for (const fn of this.integrationsSyncedListeners) fn()
  }

  private notifyHandoff(h: WaveHandoffState | null): void {
    for (const fn of this.handoffListeners) fn(h)
  }

  private notifyHandoffClaim(claim: HandoffClaimPayload): void {
    for (const fn of this.handoffClaimListeners) fn(claim)
  }

  // ---------------------------------------------------------------------------
  // Session Attachment, Token Sync & `authorizedFetch` under `refreshMutex`
  // ---------------------------------------------------------------------------

  setAccessToken(token: string | null): void {
    this.accessToken = token && token.trim() ? token.trim() : null
  }

  attach(client: SupabaseClient, userId: string, deviceId?: string): void {
    this.client = client
    this.userId = userId
    if (deviceId && deviceId.trim()) {
      this.deviceId = deviceId.trim()
    }
    this.ensureRealtimeChannel()
  }

  detach(): void {
    void this.teardownRealtimeChannel()
    clearTimeout(this.nudgeTimer)
    this.nudgeTimer = undefined
    this.pendingNudgeScopes.clear()
    this.clearQueues()
    this.cachedHandoff = null
    this.localTombstones = { likes: {}, playlists: {} }
    this.lastSyncRev = 0
    this.latestNudgeTs = 0
    this.lastKnownCloudProviders.clear()
    this.lastRestoredIntegrationTokens.clear()
    this.locallyReLikedAt.clear()
    this.client = null
    this.userId = null
    this.accessToken = null
    this.hasPendingSync = false
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(LS_PENDING_KEY)
        localStorage.removeItem(LS_TOMBSTONES_KEY)
        localStorage.removeItem(LS_LIKE_DELETES_KEY)
        localStorage.removeItem(LS_PLAYLIST_DELETES_KEY)
      } catch {
        /* ignore */
      }
    }
    this.emit({
      state: 'idle',
      lastSyncedAt: undefined,
      errorMessage: undefined,
      pendingChanges: 0
    })
  }

  private async getValidAccessToken(): Promise<string> {
    const sb = this.client
    if (!sb) throw new Error('Supabase клиент не инициализирован')

    if (this.accessToken) {
      return this.accessToken
    }

    const { data, error } = await sb.auth.getSession()
    if (error) {
      throw new Error(`Ошибка получения сессии: ${error.message}`)
    }
    const session = data.session
    if (!session?.access_token) {
      throw new PostgrestHttpError(401, 'Требуется повторный вход в Wave Cloud')
    }
    const expiresAtMs = (session.expires_at ?? 0) * 1000
    if (expiresAtMs > 0 && Date.now() >= expiresAtMs - 30_000) {
      const fresh = await this.refreshAccessTokenLocked(session.access_token)
      if (!fresh) {
        throw new PostgrestHttpError(401, 'Сессия истекла — войдите заново')
      }
      return fresh
    }
    this.accessToken = session.access_token
    return session.access_token
  }

  /**
   * Serializes JWT refresh under `refreshMutex` with `failedAccessToken` check so concurrent
   * HTTP 401 responses perform exactly ONE token refresh and reuse the fresh token.
   */
  private async refreshAccessTokenLocked(failedAccessToken: string): Promise<string | null> {
    return this.refreshMutex.runExclusive(async () => {
      const sb = this.client
      if (!sb) return null

      // If another concurrent caller already rotated the JWT while we waited, reuse it immediately!
      if (this.accessToken && this.accessToken !== failedAccessToken) {
        return this.accessToken
      }

      const { data: curData } = await sb.auth.getSession()
      const currentSessionToken = curData.session?.access_token ?? null
      if (currentSessionToken && currentSessionToken !== failedAccessToken) {
        this.accessToken = currentSessionToken
        return currentSessionToken
      }

      const { data, error } = await sb.auth.refreshSession()
      if (error) {
        console.warn('[WaveSync v2] refreshSession failed:', error.message)
        if (isNetworkFailure(error)) {
          throw error
        }
        this.accessToken = null
        return null
      }

      const freshToken = data.session?.access_token ?? null
      if (!freshToken) {
        this.accessToken = null
        return null
      }

      this.accessToken = freshToken
      try {
        await sb.realtime.setAuth(freshToken)
      } catch (rtErr) {
        console.warn('[WaveSync v2] realtime.setAuth after refresh failed:', rtErr instanceof Error ? rtErr.message : String(rtErr))
      }
      try {
        await window.api.setWaveAuthToken(freshToken)
      } catch (ipcErr) {
        console.warn('[WaveSync v2] setWaveAuthToken IPC failed:', ipcErr instanceof Error ? ipcErr.message : String(ipcErr))
      }
      return freshToken
    })
  }

  /**
   * Single authenticated HTTP entry point for all Wave Sync v2 PostgREST calls.
   * Handles 401 refresh + single retry under `refreshMutex` without dropping the session.
   */
  async authorizedFetch(
    pathOrUrl: string,
    init: RequestInit = {}
  ): Promise<Response> {
    if (!isOnline()) {
      throw new PostgrestHttpError(0, 'Нет подключения к сети')
    }
    const base = SUPABASE_URL.trim().replace(/\/+$/, '')
    const url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${base}${pathOrUrl}`

    const executeWithToken = async (token: string): Promise<Response> => {
      const headers = new Headers(init.headers)
      headers.set('apikey', SUPABASE_ANON_KEY)
      headers.set('Authorization', `Bearer ${token}`)
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
      }
      const timeoutSignal = AbortSignal.timeout(20_000)
      const signal =
        init.signal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([init.signal, timeoutSignal])
          : init.signal ?? timeoutSignal
      return fetch(url, {
        ...init,
        headers,
        signal
      })
    }

    const token = await this.getValidAccessToken()
    let res = await executeWithToken(token)

    if (res.status === 401) {
      const freshToken = await this.refreshAccessTokenLocked(token)
      if (!freshToken) {
        throw new PostgrestHttpError(401, 'Сессия истекла — войдите заново')
      }
      res = await executeWithToken(freshToken)
    }

    return res
  }

  private async throwIfNotOk(res: Response, context: string): Promise<void> {
    if (res.ok) return
    let message = `${context} (HTTP ${res.status})`
    let code = ''
    let details = ''
    try {
      const text = await res.text()
      if (text) {
        try {
          const parsed = JSON.parse(text) as Record<string, unknown>
          code = String(parsed.code || '')
          details = String(parsed.details || parsed.hint || '')
          if (typeof parsed.message === 'string' && parsed.message.trim()) {
            message = parsed.message.trim()
          }
        } catch {
          message = `${context} (HTTP ${res.status}): ${text.slice(0, 180)}`
        }
      }
    } catch (readErr) {
      console.warn('[WaveSync v2] Failed reading error body:', readErr instanceof Error ? readErr.message : String(readErr))
    }
    throw new PostgrestHttpError(res.status, message, code, details)
  }

  // ---------------------------------------------------------------------------
  // Realtime Broadcast Channel `wave:sync:<userId>` (Zero Duplicates on Reconnect)
  // ---------------------------------------------------------------------------

  private ensureRealtimeChannel(): void {
    const sb = this.client
    const userId = this.userId
    if (!sb || !userId || !isOnline()) return

    const channelName = `${WAVE_SYNC_CHANNEL_PREFIX}${userId}`
    const existingState = String((this.syncChannel as unknown as { state?: string } | null)?.state || '')
    if (this.syncChannel && this.syncChannelSubscribed && existingState === 'joined') {
      return
    }

    this.resubscribeRealtime()
  }

  resubscribeRealtime(): void {
    const sb = this.client
    const userId = this.userId
    if (!sb || !userId || !isOnline()) return

    const mySeq = ++this.realtimeSeq
    void this.teardownRealtimeChannel(false).then(() => {
      if (mySeq !== this.realtimeSeq || !this.client || this.userId !== userId) return
      const channelName = `${WAVE_SYNC_CHANNEL_PREFIX}${userId}`
      const ch = sb.channel(channelName, {
        config: { broadcast: { self: false } }
      })

      ch.on('broadcast', { event: 'sync_nudge' }, ({ payload }) => {
        if (mySeq !== this.realtimeSeq) return
        const nudge = payload as Partial<SyncNudgePayload> | undefined
        if (!nudge || !nudge.deviceId || nudge.deviceId === this.deviceId) return
        const scope: SyncScope =
          nudge.scope === 'likes' ||
          nudge.scope === 'playlists' ||
          nudge.scope === 'integrations' ||
          nudge.scope === 'all'
            ? nudge.scope
            : 'all'
        this.scheduleNudgePull(scope, Number(nudge.ts) || Date.now())
      })
        .on('broadcast', { event: 'handoff_update' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          const parsed = parseIncomingHandoff(payload)
          if (!parsed || parsed.deviceId === this.deviceId) return
          this.cachedHandoff = parsed
          this.notifyHandoff(parsed)
        })
        .on('broadcast', { event: 'handoff_claim' }, ({ payload }) => {
          if (mySeq !== this.realtimeSeq) return
          const claim = payload as Partial<HandoffClaimPayload> | undefined
          if (!claim?.claimedByDeviceId || claim.claimedByDeviceId === this.deviceId) return
          this.notifyHandoffClaim({
            claimedByDeviceId: String(claim.claimedByDeviceId),
            claimedAtMs: Number(claim.claimedAtMs) || Date.now()
          })
        })
        .subscribe((status, err) => {
          if (mySeq !== this.realtimeSeq) return
          this.syncChannelSubscribed = status === 'SUBSCRIBED'
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn('[WaveSync v2] Realtime channel error:', status, err?.message ?? '')
          }
        })

      this.syncChannel = ch
    })
  }

  private async teardownRealtimeChannel(bumpSeq = true): Promise<void> {
    if (bumpSeq) this.realtimeSeq++
    this.syncChannelSubscribed = false
    const old = this.syncChannel
    this.syncChannel = null
    const sb = this.client
    const prev = this.teardownRealtimeInFlight
    const task = (async () => {
      if (prev) await prev.catch(() => undefined)
      if (old && sb) {
        try {
          await sb.removeChannel(old)
        } catch (err) {
          console.warn('[WaveSync v2] removeChannel failed:', err instanceof Error ? err.message : String(err))
        }
      }
    })()
    this.teardownRealtimeInFlight = task
    try {
      await task
    } finally {
      if (this.teardownRealtimeInFlight === task) {
        this.teardownRealtimeInFlight = null
      }
    }
  }

  private scheduleNudgePull(scope: SyncScope, nudgeTs: number): void {
    this.pendingNudgeScopes.add(scope)
    if (nudgeTs > this.latestNudgeTs) this.latestNudgeTs = nudgeTs
    clearTimeout(this.nudgeTimer)
    this.nudgeTimer = setTimeout(() => {
      const scopes = new Set(this.pendingNudgeScopes)
      const ts = this.latestNudgeTs
      this.pendingNudgeScopes.clear()
      void this.executeNudgePull(scopes, ts)
    }, NUDGE_DEBOUNCE_MS)
  }

  private async executeNudgePull(scopes: Set<SyncScope>, nudgeTs: number): Promise<void> {
    if (!this.userId || !isOnline()) return
    if (scopes.has('all') || scopes.size >= 3) {
      await this.pullScope('all', nudgeTs)
      return
    }
    for (const sc of scopes) {
      await this.pullScope(sc, nudgeTs)
    }
  }

  async sendSyncNudge(scope: SyncScope): Promise<void> {
    if (!this.userId || !this.syncChannel || !this.syncChannelSubscribed) return
    const payload: SyncNudgePayload = {
      type: 'sync_nudge',
      deviceId: this.deviceId,
      scope,
      ts: Date.now()
    }
    try {
      await this.syncChannel.send({
        type: 'broadcast',
        event: 'sync_nudge',
        payload
      })
    } catch (err) {
      console.warn('[WaveSync v2] sendSyncNudge failed:', err instanceof Error ? err.message : String(err))
    }
  }

  // ---------------------------------------------------------------------------
  // Safe `patchUserPrefs` under `prefsMutex`
  // ---------------------------------------------------------------------------

  private async fetchRawUserPrefs(userId: string): Promise<Record<string, unknown>> {
    const res = await this.authorizedFetch(
      `/rest/v1/user_preferences?select=prefs,updated_at&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      { method: 'GET' }
    )
    await this.throwIfNotOk(res, 'Чтение user_preferences')
    const rows = (await res.json()) as any[]
    const rawPrefs = rows?.[0]?.prefs
    if (rawPrefs && typeof rawPrefs === 'object' && !Array.isArray(rawPrefs)) {
      return rawPrefs as Record<string, unknown>
    }
    return {}
  }

  /**
   * Reads fresh `user_preferences.prefs` from server, merges ONLY the changed keys
   * without wiping Android or unknown fields, and saves back under `prefsMutex`.
   */
  async patchUserPrefs(
    partialPatch:
      | Record<string, unknown>
      | ((remotePrefs: Record<string, unknown>) => Record<string, unknown>),
    bumpRev = false
  ): Promise<Record<string, unknown>> {
    const userId = this.userId
    if (!userId) throw new Error('Не выполнен вход в Wave Cloud')

    return this.prefsMutex.runExclusive(async () => {
      const remotePrefs = await this.fetchRawUserPrefs(userId)
      const patchObj = typeof partialPatch === 'function' ? partialPatch(remotePrefs) : partialPatch
      const nextPrefs: Record<string, unknown> = {
        ...remotePrefs,
        ...patchObj
      }
      if (bumpRev) {
        const remoteRev = Number(remotePrefs.sync_rev) || 0
        const nextRev = Math.max(remoteRev, this.lastSyncRev) + 1
        this.lastSyncRev = nextRev
        nextPrefs.sync_rev = nextRev
      }

      const res = await this.authorizedFetch('/rest/v1/user_preferences?on_conflict=user_id', {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify({
          user_id: userId,
          prefs: nextPrefs,
          updated_at: new Date().toISOString()
        })
      })
      await this.throwIfNotOk(res, 'Сохранение user_preferences')
      return nextPrefs
    })
  }

  // ---------------------------------------------------------------------------
  // Unified Fast Handoff (`prefs["handoff"]` + Broadcast `handoff_update`)
  // ---------------------------------------------------------------------------

  async publishHandoff(
    handoff: WaveHandoffState,
    opts: { persistToPrefs?: boolean } = {}
  ): Promise<void> {
    if (!this.userId || !handoff.track?.title || isLocalTrackForCloud(handoff.track)) return
    this.cachedHandoff = handoff

    // 1. Instant <1s Realtime Broadcast (`handoff_update` on `wave:sync:<userId>`)
    if (this.syncChannel && this.syncChannelSubscribed) {
      try {
        await this.syncChannel.send({
          type: 'broadcast',
          event: 'handoff_update',
          payload: handoff
        })
      } catch (err) {
        console.warn('[WaveSync v2] Broadcast handoff_update failed:', err instanceof Error ? err.message : String(err))
      }
    }

    // 2. Durable `user_preferences.prefs["handoff"]` via `patchUserPrefs`
    const now = Date.now()
    const shouldPersist = opts.persistToPrefs ?? (now - this.lastHandoffPersistMs >= 15_000)
    if (shouldPersist && isOnline()) {
      this.lastHandoffPersistMs = now
      try {
        await this.patchUserPrefs({ handoff }, false)
      } catch (err) {
        console.warn('[WaveSync v2] Persist handoff to prefs failed:', err instanceof Error ? err.message : String(err))
      }
    }
  }

  async sendHandoffClaim(): Promise<void> {
    if (!this.userId || !this.syncChannel || !this.syncChannelSubscribed) return
    const payload: HandoffClaimPayload = {
      claimedByDeviceId: this.deviceId,
      claimedAtMs: Date.now()
    }
    try {
      await this.syncChannel.send({
        type: 'broadcast',
        event: 'handoff_claim',
        payload
      })
    } catch (err) {
      console.warn('[WaveSync v2] Broadcast handoff_claim failed:', err instanceof Error ? err.message : String(err))
    }
  }

  async refreshRemoteHandoffOnly(): Promise<void> {
    const userId = this.userId
    if (!userId || !isOnline()) return
    try {
      const rawPrefs = await this.fetchRawUserPrefs(userId)
      const parsed = parseIncomingHandoff(rawPrefs.handoff)
      if (parsed && isHandoffValidForDisplay(parsed, this.deviceId)) {
        this.cachedHandoff = parsed
        this.notifyHandoff(parsed)
      } else if (this.cachedHandoff !== null) {
        this.cachedHandoff = null
        this.notifyHandoff(null)
      } else {
        this.notifyHandoff(null)
      }
    } catch (err) {
      console.warn('[WaveSync v2] refreshRemoteHandoffOnly failed:', err instanceof Error ? err.message : String(err))
    }
  }

  // ---------------------------------------------------------------------------
  // Event-Driven Local Change Markers & Offline Outbox
  // ---------------------------------------------------------------------------

  private countRawPending(): number {
    return (
      this.likeUpserts.size +
      this.likeDeletes.size +
      (this.likesBatchDirty ? 1 : 0) +
      (this.playlistsDirty ? 1 : 0) +
      this.playlistDeletes.size +
      this.momentUpserts.size +
      this.momentDeletes.size +
      (this.tasteDirty ? 1 : 0) +
      (this.prefsDirty ? 1 : 0) +
      (this.followedArtistsDirty ? 1 : 0) +
      (this.tombstonesDirty ? 1 : 0) +
      this.pendingIntegrationPushes.size +
      this.pendingIntegrationDeletes.size
    )
  }

  private countPending(): number {
    const base = this.countRawPending()
    return base > 0 ? base : this.hasPendingSync ? 1 : 0
  }

  private clearQueues(): void {
    clearTimeout(this.debounceTimer)
    this.likeUpserts.clear()
    this.likeDeletes.clear()
    this.likesBatchDirty = false
    this.playlistsDirty = false
    this.playlistDeletes.clear()
    this.momentUpserts.clear()
    this.momentDeletes.clear()
    this.tasteDirty = false
    this.prefsDirty = false
    this.followedArtistsDirty = false
    this.tombstonesDirty = false
    this.pendingIntegrationPushes.clear()
    this.pendingIntegrationDeletes.clear()
  }

  private scheduleFlush(delayMs = 1800): void {
    this.hasPendingSync = this.countPending() > 0
    this.persistLocalOutboxMeta()
    this.emit({ pendingChanges: this.countPending() })
    if (!this.client || !this.userId) return
    if (!isOnline()) {
      this.emit({
        state: 'error',
        errorMessage: 'Нет подключения к сети — изменения будут отправлены автоматически',
        pendingChanges: this.countPending()
      })
      return
    }
    clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      void this.flushPending()
    }, delayMs)
  }

  markLikeChanged(track: Track, liked: boolean): void {
    if (!this.userId || !track?.id || isLocalTrackForCloud(track)) return
    const now = Date.now()
    if (liked) {
      this.likeDeletes.delete(track.id)
      // Re-like removes key from tombstones so it is never re-deleted on merge
      if (this.localTombstones.likes[track.id]) {
        delete this.localTombstones.likes[track.id]
        this.tombstonesDirty = true
      }
      this.locallyReLikedAt.set(track.id, now)
      // Always stamp fresh `addedAt: now` on re-like so it beats any older remote tombstone
      this.likeUpserts.set(track.id, { ...track, addedAt: now })
    } else {
      this.likeUpserts.delete(track.id)
      this.locallyReLikedAt.delete(track.id)
      this.likeDeletes.add(track.id)
      this.localTombstones.likes[track.id] = now
      this.localTombstones = pruneTombstones(this.localTombstones, now)
      this.tombstonesDirty = true
    }
    this.tasteDirty = true
    this.scheduleFlush(1400)
  }

  markLikesBatchChanged(): void {
    if (!this.userId) return
    this.likesBatchDirty = true
    this.tasteDirty = true
    this.scheduleFlush(2000)
  }

  markPlaylistsChanged(deletedClientKey?: string): void {
    if (!this.userId) return
    const now = Date.now()
    if (deletedClientKey && deletedClientKey.trim()) {
      const cleanKey = deletedClientKey.trim()
      this.playlistDeletes.add(cleanKey)
      this.localTombstones.playlists[cleanKey] = now
      this.localTombstones = pruneTombstones(this.localTombstones, now)
      this.tombstonesDirty = true
    }
    this.playlistsDirty = true
    this.scheduleFlush(1600)
  }

  markFollowedArtistsChanged(): void {
    if (!this.userId) return
    this.followedArtistsDirty = true
    this.scheduleFlush(1600)
  }

  markMomentAdded(moment: TrackMoment): void {
    if (!this.userId || !moment?.trackKey) return
    const key = `${moment.trackKey}::${moment.startSec}::${moment.endSec}`
    this.momentDeletes.delete(key)
    this.momentUpserts.set(key, moment)
    this.scheduleFlush(1600)
  }

  markMomentDeleted(moment: TrackMoment): void {
    if (!this.userId || !moment?.trackKey) return
    const key = `${moment.trackKey}::${moment.startSec}::${moment.endSec}`
    this.momentUpserts.delete(key)
    this.momentDeletes.set(key, {
      trackId: moment.trackKey,
      startSec: moment.startSec,
      endSec: moment.endSec
    })
    this.scheduleFlush(1600)
  }

  markTasteChanged(): void {
    if (!this.userId) return
    this.tasteDirty = true
    this.scheduleFlush(2200)
  }

  markPreferencesChanged(): void {
    if (!this.userId) return
    this.prefsDirty = true
    this.scheduleFlush(1800)
  }

  // ---------------------------------------------------------------------------
  // 4-Service Integrations Instant Sync (`user_integrations`)
  // ---------------------------------------------------------------------------

  private async upsertIntegrationRow(userId: string, rec: CloudIntegrationRecord): Promise<boolean> {
    if (!rec?.accessToken || !isSupportedIntegrationProvider(rec.provider)) return false
    const updatedAtIso = new Date(
      rec.updatedAt && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0 ? rec.updatedAt : Date.now()
    ).toISOString()

    try {
      const res = await this.authorizedFetch('/rest/v1/user_integrations?on_conflict=user_id,provider', {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify({
          user_id: userId,
          provider: rec.provider,
          access_token: rec.accessToken,
          refresh_token: rec.refreshToken ?? null,
          provider_user_id: rec.providerUserId ?? null,
          provider_username: rec.providerUsername ?? null,
          expires_at: rec.expiresAt && Number.isFinite(rec.expiresAt) ? Math.round(rec.expiresAt) : null,
          updated_at: updatedAtIso
        })
      })
      await this.throwIfNotOk(res, `Сохранение интеграции ${rec.provider}`)
      this.lastKnownCloudProviders.add(rec.provider)
      return true
    } catch (err) {
      if (isIgnorableIntegrationWriteError(err)) {
        console.warn(`[WaveSync v2] Integration write skipped (${rec.provider}) due to RLS/constraint`)
        return false
      }
      throw err
    }
  }

  async pushIntegration(provider: IntegrationProvider): Promise<void> {
    if (!this.userId || !isSupportedIntegrationProvider(provider)) return
    if (this.applyingRemoteIntegrations) return

    this.pendingIntegrationDeletes.delete(provider)
    if (!isOnline()) {
      this.pendingIntegrationPushes.add(provider)
      this.hasPendingSync = true
      this.persistLocalOutboxMeta()
      this.emit({
        state: 'error',
        errorMessage: 'Нет подключения к сети — токен сервиса отправится при восстановлении связи',
        pendingChanges: this.countPending()
      })
      return
    }

    try {
      const rec = await window.api.exportServiceCredentials(provider)
      if (!rec) return
      const restored = this.lastRestoredIntegrationTokens.get(provider)
      const fp = `${rec.accessToken}|${rec.refreshToken ?? ''}`
      if (restored && restored.fingerprint === fp && Date.now() - restored.at < 15_000) {
        return
      }
      const ok = await this.upsertIntegrationRow(this.userId, { ...rec, updatedAt: Date.now() })
      this.pendingIntegrationPushes.delete(provider)
      if (ok) {
        await this.sendSyncNudge('integrations')
      }
      this.emit({
        state: this.countPending() === 0 ? 'synced' : this.statusState.state,
        lastSyncedAt: ok ? Date.now() : this.statusState.lastSyncedAt,
        errorMessage: undefined,
        pendingChanges: this.countPending()
      })
    } catch (err) {
      console.warn(`[WaveSync v2] pushIntegration(${provider}) failed:`, err instanceof Error ? err.message : String(err))
      if (isNetworkFailure(err)) {
        this.pendingIntegrationPushes.add(provider)
        this.hasPendingSync = true
        this.persistLocalOutboxMeta()
      }
      this.emit({
        state: 'error',
        errorMessage: formatSyncError(err),
        pendingChanges: this.countPending()
      })
    }
  }

  async removeIntegration(provider: IntegrationProvider): Promise<void> {
    if (!this.userId || !isSupportedIntegrationProvider(provider)) return
    this.pendingIntegrationPushes.delete(provider)
    this.lastKnownCloudProviders.delete(provider)

    if (!isOnline()) {
      this.pendingIntegrationDeletes.add(provider)
      this.hasPendingSync = true
      this.persistLocalOutboxMeta()
      this.emit({
        state: 'error',
        errorMessage: 'Нет подключения к сети — выход из сервиса синхронизируется позже',
        pendingChanges: this.countPending()
      })
      return
    }

    try {
      const res = await this.authorizedFetch(
        `/rest/v1/user_integrations?user_id=eq.${encodeURIComponent(this.userId)}&provider=eq.${encodeURIComponent(provider)}`,
        { method: 'DELETE' }
      )
      await this.throwIfNotOk(res, `Удаление интеграции ${provider}`)
      this.pendingIntegrationDeletes.delete(provider)
      await this.sendSyncNudge('integrations')
    } catch (err) {
      console.warn(`[WaveSync v2] removeIntegration(${provider}) failed:`, err instanceof Error ? err.message : String(err))
      if (isNetworkFailure(err)) {
        this.pendingIntegrationDeletes.add(provider)
        this.hasPendingSync = true
        this.persistLocalOutboxMeta()
      }
      this.emit({
        state: 'error',
        errorMessage: formatSyncError(err),
        pendingChanges: this.countPending()
      })
    }
  }

  private async logoutLocalProvider(provider: IntegrationProvider): Promise<void> {
    if (provider === 'spotify') await window.api.spotifyLogout()
    else if (provider === 'yandex') await window.api.yandexLogout()
    else if (provider === 'soundcloud') await window.api.soundcloudLogout()
    else if (provider === 'youtube') await window.api.youtubeLogout()
  }

  private async syncIntegrationsScope(userId: string, nudgeTs?: number): Promise<void> {
    // 1. Flush pending explicit deletes/pushes first
    if (this.pendingIntegrationDeletes.size > 0) {
      for (const provider of [...this.pendingIntegrationDeletes]) {
        const res = await this.authorizedFetch(
          `/rest/v1/user_integrations?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(provider)}`,
          { method: 'DELETE' }
        )
        await this.throwIfNotOk(res, `Удаление интеграции ${provider}`)
        this.pendingIntegrationDeletes.delete(provider)
        this.lastKnownCloudProviders.delete(provider)
      }
    }
    if (this.pendingIntegrationPushes.size > 0) {
      for (const provider of [...this.pendingIntegrationPushes]) {
        const rec = await window.api.exportServiceCredentials(provider)
        if (rec) await this.upsertIntegrationRow(userId, rec)
        this.pendingIntegrationPushes.delete(provider)
      }
    }

    // 2. Pull cloud rows with `updated_at`
    const res = await this.authorizedFetch(
      `/rest/v1/user_integrations?select=provider,access_token,refresh_token,provider_user_id,provider_username,expires_at,updated_at&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'GET' }
    )
    if (res.status === 403) {
      console.warn('[WaveSync v2] user_integrations SELECT forbidden (RLS)')
      return
    }
    await this.throwIfNotOk(res, 'Чтение user_integrations')
    const rows = (await res.json()) as any[]

    const cloudMap = new Map<IntegrationProvider, CloudIntegrationRecord>()
    for (const r of Array.isArray(rows) ? rows : []) {
      const provider = String(r.provider || '').trim().toLowerCase()
      const accessToken = String(r.access_token || '').trim()
      if (!isSupportedIntegrationProvider(provider) || !accessToken) continue
      cloudMap.set(provider, {
        provider,
        accessToken,
        refreshToken: r.refresh_token ? String(r.refresh_token) : null,
        providerUserId: r.provider_user_id ? String(r.provider_user_id) : null,
        providerUsername: r.provider_username ? String(r.provider_username) : null,
        expiresAt: parseFlexibleTimestampMs(r.expires_at),
        updatedAt: parseFlexibleTimestampMs(r.updated_at) ?? Date.now()
      })
    }

    const localList = await window.api.exportAllServiceCredentials()
    const localMap = new Map<IntegrationProvider, CloudIntegrationRecord>()
    for (const l of localList) {
      if (isSupportedIntegrationProvider(l.provider)) localMap.set(l.provider, l)
    }

    const toRestoreLocally: CloudIntegrationRecord[] = []
    const toPushCloud: CloudIntegrationRecord[] = []
    const toLogoutLocally: IntegrationProvider[] = []

    for (const provider of SUPPORTED_INTEGRATION_PROVIDERS) {
      const cloudRec = cloudMap.get(provider)
      const localRec = localMap.get(provider)
      const cloudUpdated = Number(cloudRec?.updatedAt ?? 0)
      const localUpdated = Number(localRec?.updatedAt ?? 0)

      if (cloudRec && !localRec) {
        toRestoreLocally.push(cloudRec)
      } else if (cloudRec && localRec) {
        const tokenDiffers =
          cloudRec.accessToken !== localRec.accessToken ||
          (cloudRec.refreshToken ?? '') !== (localRec.refreshToken ?? '')
        if (tokenDiffers && cloudUpdated >= localUpdated) {
          toRestoreLocally.push(cloudRec)
        } else if (tokenDiffers && localUpdated > cloudUpdated + 1000) {
          toPushCloud.push(localRec)
        }
      } else if (!cloudRec && localRec) {
        // If another device explicitly logged out a previously synced provider, mirror logout locally
        if (nudgeTs && this.lastKnownCloudProviders.has(provider) && localUpdated < nudgeTs) {
          toLogoutLocally.push(provider)
        } else {
          toPushCloud.push(localRec)
        }
      }
    }

    // Apply fresher cloud tokens / remote logouts live via IPC without restarting the app
    if (toRestoreLocally.length > 0 || toLogoutLocally.length > 0) {
      this.applyingRemoteIntegrations = true
      try {
        if (toRestoreLocally.length > 0) {
          const restoreTs = Date.now()
          for (const rec of toRestoreLocally) {
            this.lastRestoredIntegrationTokens.set(rec.provider, {
              fingerprint: `${rec.accessToken}|${rec.refreshToken ?? ''}`,
              at: restoreTs
            })
          }
          await window.api.restoreCloudIntegrations(toRestoreLocally)
          const doneTs = Date.now()
          for (const rec of toRestoreLocally) {
            this.lastRestoredIntegrationTokens.set(rec.provider, {
              fingerprint: `${rec.accessToken}|${rec.refreshToken ?? ''}`,
              at: doneTs
            })
          }
        }
        for (const p of toLogoutLocally) {
          this.lastRestoredIntegrationTokens.delete(p)
          await this.logoutLocalProvider(p)
        }
      } finally {
        this.applyingRemoteIntegrations = false
      }
      this.notifyIntegrationsSynced()
    }

    let pushedAny = false
    for (const rec of toPushCloud) {
      const ok = await this.upsertIntegrationRow(userId, rec)
      if (ok) pushedAny = true
    }

    // Update observed cloud providers set
    this.lastKnownCloudProviders = new Set([
      ...cloudMap.keys(),
      ...(pushedAny ? toPushCloud.map((r) => r.provider) : [])
    ])
  }

  // ---------------------------------------------------------------------------
  // Likes & Playlists Sync Primitives (Paginated GET, Batched Upsert, Tombstones)
  // ---------------------------------------------------------------------------

  private async fetchAllCloudLikes(userId: string): Promise<{ trackId: string; track: Track; createdMs: number }[]> {
    const out: { trackId: string; track: Track; createdMs: number }[] = []
    for (let from = 0; from < LIKE_MAX_FETCH; from += LIKE_PAGE_SIZE) {
      const to = from + LIKE_PAGE_SIZE - 1
      const res = await this.authorizedFetch(
        `/rest/v1/user_likes?select=track_id,track_meta,created_at,updated_at&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc,track_id.asc`,
        {
          method: 'GET',
          headers: {
            Range: `${from}-${to}`
          }
        }
      )
      if (res.status === 416) break
      await this.throwIfNotOk(res, `Загрузка user_likes (${from}-${to})`)
      const chunk = (await res.json()) as any[]
      if (!Array.isArray(chunk) || chunk.length === 0) break

      for (const row of chunk) {
        const tid = String(row.track_id || '').trim()
        if (!tid) continue
        const createdMs =
          parseFlexibleTimestampMs(row.track_meta?.addedAt) ??
          parseFlexibleTimestampMs(row.created_at) ??
          parseFlexibleTimestampMs(row.updated_at) ??
          0
        const hydrated = hydrateCompactTrack(row.track_meta, tid, createdMs || undefined)
        if (hydrated) {
          out.push({ trackId: tid, track: hydrated, createdMs })
        }
      }
      if (chunk.length < LIKE_PAGE_SIZE) break
    }
    return out
  }

  private async upsertLikesChunked(userId: string, tracks: Track[]): Promise<void> {
    const compacted: { track: CloudCompactTrack; addedAtMs: number }[] = []
    const seenIds = new Set<string>()
    for (const t of tracks) {
      const c = sanitizeTrackForCloud(t)
      if (!c || seenIds.has(c.id)) continue
      seenIds.add(c.id)
      compacted.push({
        track: c,
        addedAtMs: c.addedAt && c.addedAt > 0 ? c.addedAt : Date.now()
      })
    }
    if (!compacted.length) return

    const nowIso = new Date().toISOString()
    for (let i = 0; i < compacted.length; i += LIKE_UPSERT_CHUNK) {
      const slice = compacted.slice(i, i + LIKE_UPSERT_CHUNK).map(({ track, addedAtMs }) => ({
        user_id: userId,
        track_id: track.id,
        track_meta: track,
        created_at: new Date(addedAtMs).toISOString(),
        updated_at: nowIso
      }))
      const res = await this.authorizedFetch('/rest/v1/user_likes?on_conflict=user_id,track_id', {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify(slice)
      })
      await this.throwIfNotOk(res, 'Сохранение user_likes')
    }
  }

  private async deleteLikesFromCloud(userId: string, trackIds: string[]): Promise<void> {
    const clean = [...new Set(trackIds.map((id) => id.trim()).filter(Boolean))]
    if (!clean.length) return

    for (let i = 0; i < clean.length; i += LIKE_DELETE_CHUNK) {
      const chunk = clean.slice(i, i + LIKE_DELETE_CHUNK)
      if (chunk.length === 1) {
        const res = await this.authorizedFetch(
          `/rest/v1/user_likes?user_id=eq.${encodeURIComponent(userId)}&track_id=eq.${encodeURIComponent(chunk[0])}`,
          { method: 'DELETE' }
        )
        await this.throwIfNotOk(res, 'Удаление лайка из облака')
      } else {
        const inList = chunk.map((id) => `"${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')
        const res = await this.authorizedFetch(
          `/rest/v1/user_likes?user_id=eq.${encodeURIComponent(userId)}&track_id=in.(${encodeURIComponent(inList)})`,
          { method: 'DELETE' }
        )
        await this.throwIfNotOk(res, 'Пакетное удаление лайков из облака')
      }
    }
  }

  private async fetchCloudPlaylists(userId: string): Promise<CloudPlaylistPayload[]> {
    const res = await this.authorizedFetch(
      `/rest/v1/user_playlists?select=client_key,title,description,cover_url,source_url,tracks,created_at,updated_at&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'GET' }
    )
    await this.throwIfNotOk(res, 'Загрузка user_playlists')
    const rows = (await res.json()) as any[]
    if (!Array.isArray(rows)) return []

    const out: CloudPlaylistPayload[] = []
    for (const r of rows) {
      const clientKey = String(r.client_key || '').trim()
      const title = String(r.title || '').trim()
      if (!clientKey || !title) continue
      const rawTracks = Array.isArray(r.tracks) ? r.tracks : []
      const dedupedTracks: Track[] = []
      const seenKeys = new Set<string>()
      for (const rawT of rawTracks) {
        const hydrated = hydrateCompactTrack(rawT)
        if (!hydrated) continue
        const dk = normalizeTrackDedupKey(hydrated)
        if (seenKeys.has(dk)) continue
        seenKeys.add(dk)
        dedupedTracks.push(hydrated)
        if (dedupedTracks.length >= PLAYLIST_MAX_TRACKS) break
      }
      const rawSourceUrl = String(r.source_url || '').trim()
      const safeSourceUrl = /^(https?:\/\/|spotify:|yandex:)/i.test(rawSourceUrl) ? rawSourceUrl.slice(0, 300) : ''
      out.push({
        clientKey,
        title,
        description: String(r.description || ''),
        coverUrl: isRemoteHttpUrl(r.cover_url) ? String(r.cover_url).trim() : '',
        sourceUrl: safeSourceUrl,
        tracks: dedupedTracks,
        createdAt: parseFlexibleTimestampMs(r.created_at) ?? Date.now(),
        updatedAt: r.updated_at ? String(r.updated_at) : undefined
      })
    }
    return out
  }

  private async upsertPlaylistsBatched(userId: string, playlists: CloudPlaylistPayload[]): Promise<void> {
    if (!playlists.length) return
    const nowIso = new Date().toISOString()

    const buildRow = (pl: CloudPlaylistPayload, trackLimit: number) => {
      const compactTracks: CloudCompactTrack[] = []
      const seenKeys = new Set<string>()
      for (const t of pl.tracks) {
        const c = sanitizeTrackForCloud(t)
        if (!c) continue
        const dk = normalizeTrackDedupKey(c)
        if (seenKeys.has(dk)) continue
        seenKeys.add(dk)
        compactTracks.push(c)
        if (compactTracks.length >= trackLimit) break
      }
      const rawSourceUrl = String(pl.sourceUrl || '').trim()
      const safeSourceUrl = /^(https?:\/\/|spotify:|yandex:)/i.test(rawSourceUrl) ? rawSourceUrl.slice(0, 300) : ''
      return {
        user_id: userId,
        client_key: pl.clientKey,
        title: pl.title.trim().slice(0, 80),
        description: String(pl.description || '').trim().slice(0, 250),
        cover_url: isRemoteHttpUrl(pl.coverUrl) ? pl.coverUrl.trim() : '',
        source_url: safeSourceUrl,
        tracks: compactTracks,
        track_count: compactTracks.length,
        created_at: new Date(pl.createdAt > 0 ? pl.createdAt : Date.now()).toISOString(),
        updated_at: nowIso
      }
    }

    const smallPlaylists: CloudPlaylistPayload[] = []
    const largePlaylists: CloudPlaylistPayload[] = []
    for (const pl of playlists) {
      if (!pl.clientKey || pl.sourceUrl?.startsWith('daylist:')) continue
      if (pl.tracks.length > PLAYLIST_LARGE_THRESHOLD) {
        largePlaylists.push(pl)
      } else {
        smallPlaylists.push(pl)
      }
    }

    // Small playlists: send in batches of 2–3 playlists (capped by track count too)
    let batch: ReturnType<typeof buildRow>[] = []
    let batchTracks = 0
    const flushSmallBatch = async (): Promise<void> => {
      if (!batch.length) return
      const payload = batch
      batch = []
      batchTracks = 0
      const res = await this.authorizedFetch('/rest/v1/user_playlists?on_conflict=user_id,client_key', {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify(payload)
      })
      await this.throwIfNotOk(res, 'Сохранение user_playlists (batch)')
    }

    for (const pl of smallPlaylists) {
      const row = buildRow(pl, PLAYLIST_MAX_TRACKS)
      if (
        batch.length >= PLAYLIST_SMALL_BATCH_MAX ||
        (batch.length > 0 && batchTracks + row.tracks.length > PLAYLIST_SMALL_BATCH_MAX_TRACKS)
      ) {
        await flushSmallBatch()
      }
      batch.push(row)
      batchTracks += row.tracks.length
    }
    await flushSmallBatch()

    // Large playlists (> 400 tracks): strictly 1 playlist per request (up to 3000 tracks)
    for (const pl of largePlaylists) {
      const tryLimits = [PLAYLIST_MAX_TRACKS, 1500, 500]
      let saved = false
      let lastErr: unknown = null
      for (const limit of tryLimits) {
        try {
          const row = buildRow(pl, limit)
          const res = await this.authorizedFetch('/rest/v1/user_playlists?on_conflict=user_id,client_key', {
            method: 'POST',
            headers: {
              Prefer: 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify([row])
          })
          await this.throwIfNotOk(res, `Сохранение плейлиста «${pl.title}»`)
          saved = true
          break
        } catch (err) {
          lastErr = err
          const isPayloadTooLarge =
            (err instanceof PostgrestHttpError && err.status === 413) ||
            /413|too large|payload/i.test(err instanceof Error ? err.message : String(err))
          if (!isPayloadTooLarge) throw err
          console.warn(`[WaveSync v2] Playlist "${pl.title}" hit payload limit at ${limit} tracks — retrying smaller cloud slice`)
        }
      }
      if (!saved && lastErr) throw lastErr
    }
  }

  private async deletePlaylistsFromCloud(userId: string, clientKeys: string[]): Promise<void> {
    const clean = [...new Set(clientKeys.map((k) => k.trim()).filter(Boolean))]
    for (const key of clean) {
      const res = await this.authorizedFetch(
        `/rest/v1/user_playlists?user_id=eq.${encodeURIComponent(userId)}&client_key=eq.${encodeURIComponent(key)}`,
        { method: 'DELETE' }
      )
      await this.throwIfNotOk(res, `Удаление плейлиста ${key}`)
    }
  }

  // ---------------------------------------------------------------------------
  // Scoped Bidirectional Sync (`likes`, `playlists`, `integrations`, `all`)
  // ---------------------------------------------------------------------------

  private async syncLikesScope(
    userId: string,
    mergedTombstones: SyncTombstones
  ): Promise<{ tombstonesMutated: boolean }> {
    let tombstonesMutated = false

    const cloudLikes = await this.fetchAllCloudLikes(userId)
    const localLikesAll = await window.api.listLikedTracks()
    const localCloudSafe = localLikesAll.filter((t) => !isLocalTrackForCloud(t))

    const cloudDeleteIds: string[] = []
    const localUnlikeIds: string[] = []

    // 1. Apply tombstones to local likes first
    const survivingLocal: Track[] = []
    const localByDedup = new Map<string, Track>()
    const localIds = new Set<string>()
    for (const t of localCloudSafe) {
      const tombTs = mergedTombstones.likes[t.id]
      const itemTs = t.addedAt && t.addedAt > 0 ? t.addedAt : 0
      const reLikedTs = this.locallyReLikedAt.get(t.id) ?? 0
      const effectiveTs = Math.max(itemTs, reLikedTs)

      if (tombTs && effectiveTs < tombTs) {
        localUnlikeIds.push(t.id)
        continue
      }
      if (tombTs && effectiveTs >= tombTs) {
        delete mergedTombstones.likes[t.id]
        tombstonesMutated = true
      }

      const dk = normalizeTrackDedupKey(t)
      if (!localByDedup.has(dk)) {
        localByDedup.set(dk, t)
        localIds.add(t.id)
        survivingLocal.push(t)
      }
    }

    // 2. Filter & deduplicate cloud likes against tombstones and local likes
    const cloudByDedup = new Map<string, Track>()
    const cloudIds = new Set<string>()
    const cloudToMergeLocal: Track[] = []

    for (const row of cloudLikes) {
      const tombTs = mergedTombstones.likes[row.trackId]
      if (tombTs && row.createdMs < tombTs) {
        cloudDeleteIds.push(row.trackId)
        continue
      }
      if (tombTs && row.createdMs >= tombTs) {
        delete mergedTombstones.likes[row.trackId]
        tombstonesMutated = true
      }

      const dk = normalizeTrackDedupKey(row.track)
      if (cloudByDedup.has(dk)) {
        // Duplicate track in cloud — keep first (newest), skip duplicate
        continue
      }
      cloudByDedup.set(dk, row.track)
      cloudIds.add(row.trackId)

      if (!localIds.has(row.trackId) && !localByDedup.has(dk)) {
        cloudToMergeLocal.push(row.track)
      }
    }

    // 3. Apply local unlikes from fresher tombstones
    if (localUnlikeIds.length > 0) {
      await window.api.unlikeTracksByIds(localUnlikeIds)
    }
    // 4. Clean up stale cloud rows that were tombstoned
    if (cloudDeleteIds.length > 0) {
      await this.deleteLikesFromCloud(userId, cloudDeleteIds)
    }
    // 5. Merge unique cloud likes into local SQLite
    if (cloudToMergeLocal.length > 0) {
      await window.api.mergeCloudLikes(cloudToMergeLocal)
    }
    // 6. Push local-only unique likes up to cloud (200/batch)
    const missingInCloud = survivingLocal.filter(
      (t) => !cloudIds.has(t.id) && !cloudByDedup.has(normalizeTrackDedupKey(t))
    )
    if (missingInCloud.length > 0) {
      await this.upsertLikesChunked(userId, missingInCloud)
    }

    return { tombstonesMutated }
  }

  private async syncPlaylistsScope(
    userId: string,
    mergedTombstones: SyncTombstones
  ): Promise<{ tombstonesMutated: boolean }> {
    let tombstonesMutated = false

    const cloudPlaylists = await this.fetchCloudPlaylists(userId)
    const localPlaylists = await window.api.exportPlaylistsForCloud()

    const localKeysToDelete: string[] = []
    const cloudKeysToDelete: string[] = []

    // 1. Check local playlists against tombstones
    const survivingLocal: CloudPlaylistPayload[] = []
    for (const pl of localPlaylists) {
      const tombTs = mergedTombstones.playlists[pl.clientKey]
      const updatedMs = parseFlexibleTimestampMs(pl.updatedAt) ?? pl.createdAt ?? 0
      if (tombTs && updatedMs < tombTs) {
        localKeysToDelete.push(pl.clientKey)
        continue
      }
      if (tombTs && updatedMs >= tombTs) {
        delete mergedTombstones.playlists[pl.clientKey]
        tombstonesMutated = true
      }
      survivingLocal.push(pl)
    }

    // 2. Check cloud playlists against tombstones
    const survivingCloud: CloudPlaylistPayload[] = []
    const cloudByKey = new Map<string, CloudPlaylistPayload>()
    for (const cpl of cloudPlaylists) {
      const tombTs = mergedTombstones.playlists[cpl.clientKey]
      const updatedMs = parseFlexibleTimestampMs(cpl.updatedAt) ?? cpl.createdAt ?? 0
      if (tombTs && updatedMs < tombTs) {
        cloudKeysToDelete.push(cpl.clientKey)
        continue
      }
      if (tombTs && updatedMs >= tombTs) {
        delete mergedTombstones.playlists[cpl.clientKey]
        tombstonesMutated = true
      }
      survivingCloud.push(cpl)
      cloudByKey.set(cpl.clientKey, cpl)
    }

    // 3. Apply tombstone deletions locally and in cloud
    if (localKeysToDelete.length > 0) {
      await window.api.deleteLocalPlaylistsByCloudKeys(localKeysToDelete)
    }
    if (cloudKeysToDelete.length > 0) {
      await this.deletePlaylistsFromCloud(userId, cloudKeysToDelete)
    }

    // 4. Merge surviving cloud playlists into local SQLite (deduping tracks against existing playlists)
    if (survivingCloud.length > 0) {
      await window.api.mergeCloudPlaylists(survivingCloud)
    }

    // 5. Export final local playlists & push any new or locally richer playlists up in safe batches
    const afterMergeLocal = (await window.api.exportPlaylistsForCloud()).filter(
      (pl) => !mergedTombstones.playlists[pl.clientKey]
    )
    const toPush: CloudPlaylistPayload[] = []
    for (const pl of afterMergeLocal) {
      const cloudPl = cloudByKey.get(pl.clientKey)
      if (!cloudPl) {
        toPush.push(pl)
        continue
      }
      // Push if local has more/different deduplicated tracks or updated metadata
      const cloudKeys = new Set(cloudPl.tracks.map((t) => normalizeTrackDedupKey(t)))
      const localKeys = new Set(pl.tracks.map((t) => normalizeTrackDedupKey(t)))
      let localDiffers = localKeys.size !== cloudKeys.size
      if (!localDiffers) {
        for (const k of localKeys) {
          if (!cloudKeys.has(k)) {
            localDiffers = true
            break
          }
        }
      }
      if (
        localDiffers ||
        pl.title !== cloudPl.title ||
        pl.description !== cloudPl.description
      ) {
        toPush.push(pl)
      }
    }

    if (toPush.length > 0) {
      await this.upsertPlaylistsBatched(userId, toPush)
    }

    return { tombstonesMutated }
  }

  private async syncMomentsAndTaste(userId: string): Promise<void> {
    // Track moments
    const momentsRes = await this.authorizedFetch(
      `/rest/v1/user_track_moments?select=track_id,start_sec,end_sec,label,updated_at&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'GET' }
    )
    if (momentsRes.ok) {
      const rows = (await momentsRes.json()) as any[]
      const cloudMoments: CloudMomentInput[] = (Array.isArray(rows) ? rows : []).map((r) => ({
        trackId: String(r.track_id || ''),
        startSec: Number(r.start_sec || 0),
        endSec: Number(r.end_sec || 0),
        label: String(r.label || ''),
        updatedAt: r.updated_at ? String(r.updated_at) : undefined
      }))
      if (cloudMoments.length > 0) {
        await window.api.mergeCloudMoments(cloudMoments)
      }
      const localMoments = await window.api.listAllMoments()
      if (localMoments.length > 0) {
        await this.upsertMoments(userId, localMoments)
      }
    }

    // Taste profile
    const tasteRes = await this.authorizedFetch(
      `/rest/v1/user_taste_profile?select=artists,genres,tags,blacklist,listening_tod,updated_at&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      { method: 'GET' }
    )
    if (tasteRes.ok) {
      const rows = (await tasteRes.json()) as any[]
      const cloudTaste = rows?.[0]
      if (cloudTaste) {
        const payload: CloudTasteProfilePayload = {
          artists: Array.isArray(cloudTaste.artists) ? cloudTaste.artists : [],
          genres: Array.isArray(cloudTaste.genres) ? cloudTaste.genres : [],
          tags: Array.isArray(cloudTaste.tags) ? cloudTaste.tags : [],
          blacklist: Array.isArray(cloudTaste.blacklist) ? cloudTaste.blacklist : [],
          listeningTod:
            cloudTaste.listening_tod && typeof cloudTaste.listening_tod === 'object' ? cloudTaste.listening_tod : {}
        }
        await window.api.mergeCloudTasteProfile(payload)
      }
      const mergedTaste = await window.api.exportTasteProfile()
      if (
        mergedTaste.artists.length > 0 ||
        mergedTaste.genres.length > 0 ||
        mergedTaste.tags.length > 0 ||
        mergedTaste.blacklist.length > 0 ||
        Object.keys(mergedTaste.listeningTod).length > 0
      ) {
        const upRes = await this.authorizedFetch('/rest/v1/user_taste_profile?on_conflict=user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: userId,
            artists: mergedTaste.artists,
            genres: mergedTaste.genres,
            tags: mergedTaste.tags,
            blacklist: mergedTaste.blacklist,
            listening_tod: mergedTaste.listeningTod,
            updated_at: new Date().toISOString()
          })
        })
        await this.throwIfNotOk(upRes, 'Сохранение user_taste_profile')
      }
    }
  }

  private async upsertMoments(userId: string, moments: TrackMoment[]): Promise<void> {
    const rows = moments
      .filter((m) => m.trackKey && m.endSec > m.startSec)
      .map((m) => ({
        user_id: userId,
        track_id: m.trackKey,
        start_sec: m.startSec,
        end_sec: m.endSec,
        label: m.label ?? '',
        updated_at: new Date().toISOString()
      }))
    if (!rows.length) return
    const res = await this.authorizedFetch(
      '/rest/v1/user_track_moments?on_conflict=user_id,track_id,start_sec,end_sec',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows)
      }
    )
    await this.throwIfNotOk(res, 'Сохранение user_track_moments')
  }

  // ---------------------------------------------------------------------------
  // Public Sync Entry Points: `syncOnSignIn`, `syncNow`, `pullScope`, `flushPending`
  // ---------------------------------------------------------------------------

  async syncOnSignIn(client: SupabaseClient, userId: string, deviceId?: string): Promise<void> {
    this.attach(client, userId, deviceId)
    await this.syncNow()
  }

  async syncNow(): Promise<boolean> {
    return this.pullScope('all')
  }

  async pullScope(scope: SyncScope, nudgeTs?: number): Promise<boolean> {
    const userId = this.userId
    if (!this.client || !userId) return false
    if (!isOnline()) {
      this.emit({
        state: 'error',
        errorMessage: 'Нет подключения к сети',
        pendingChanges: this.countPending()
      })
      return false
    }

    return this.syncMutex.runExclusive(async () => {
      this.emit({ state: 'syncing', errorMessage: undefined, pendingChanges: this.countPending() })
      try {
        // Flush any locally queued deletes/updates BEFORE pulling so deletions never resurrect
        if (this.countPending() > 0) {
          await this.flushPendingInternal(userId, false)
        }

        if (scope === 'integrations') {
          await this.syncIntegrationsScope(userId, nudgeTs)
          this.emit({
            state: 'synced',
            lastSyncedAt: Date.now(),
            errorMessage: undefined,
            pendingChanges: this.countPending()
          })
          return true
        }

        // Load latest remote prefs (for `sync_tombstones`, `handoff`, `followed_artists`, portable settings)
        const remotePrefs = await this.fetchRawUserPrefs(userId)
        const remoteTombstones = pruneTombstones(remotePrefs.sync_tombstones as Partial<SyncTombstones> | undefined)
        const mergedTombstones = mergeTombstoneMaps(this.localTombstones, remoteTombstones, this.locallyReLikedAt)
        this.localTombstones = mergedTombstones
        this.lastSyncRev = Math.max(this.lastSyncRev, Number(remotePrefs.sync_rev) || 0)

        let tombstonesChanged =
          JSON.stringify(remoteTombstones) !== JSON.stringify(mergedTombstones)

        if (scope === 'likes' || scope === 'all') {
          const r = await this.syncLikesScope(userId, mergedTombstones)
          if (r.tombstonesMutated) tombstonesChanged = true
        }

        if (scope === 'playlists' || scope === 'all') {
          const r = await this.syncPlaylistsScope(userId, mergedTombstones)
          if (r.tombstonesMutated) tombstonesChanged = true
        }

        if (scope === 'all') {
          await this.syncMomentsAndTaste(userId)

          // Handoff hydration
          const remoteHandoff = parseIncomingHandoff(remotePrefs.handoff)
          if (remoteHandoff && isHandoffValidForDisplay(remoteHandoff, this.deviceId)) {
            this.cachedHandoff = remoteHandoff
            this.notifyHandoff(remoteHandoff)
          } else {
            this.cachedHandoff = null
            this.notifyHandoff(null)
          }

          // Portable preferences + followed_artists merge
          const remoteSettings = sanitizeRemotePreferences(remotePrefs)
          const prefsPatch: Record<string, unknown> = {}
          if (Object.keys(remoteSettings).length > 0) {
            await window.api.updateSettings(remoteSettings)
          } else {
            const localSettings = await window.api.getSettings()
            Object.assign(prefsPatch, extractSyncablePreferences(localSettings))
          }

          const cloudFollowed = parseFollowedArtistsFromPrefs(remotePrefs)
          if (cloudFollowed.length > 0) {
            await window.api.mergeCloudFollowedArtists(cloudFollowed)
          }
          const localFollowed = await window.api.listFollowedArtists()
          if (localFollowed.length > 0 && localFollowed.length !== cloudFollowed.length) {
            prefsPatch.followed_artists = localFollowed
          }

          if (tombstonesChanged || Object.keys(prefsPatch).length > 0) {
            await this.patchUserPrefs((latestRemotePrefs) => {
              const patch: Record<string, unknown> = { ...prefsPatch }
              if (tombstonesChanged) {
                const latestRemoteTomb = pruneTombstones(
                  latestRemotePrefs.sync_tombstones as Partial<SyncTombstones> | undefined
                )
                const reMerged = mergeTombstoneMaps(mergedTombstones, latestRemoteTomb, this.locallyReLikedAt)
                this.localTombstones = reMerged
                patch.sync_tombstones = reMerged
              }
              return patch
            }, tombstonesChanged)
          }

          // Integrations bidirectional sync
          await this.syncIntegrationsScope(userId, nudgeTs)
        } else if (tombstonesChanged) {
          await this.patchUserPrefs((latestRemotePrefs) => {
            const latestRemoteTomb = pruneTombstones(
              latestRemotePrefs.sync_tombstones as Partial<SyncTombstones> | undefined
            )
            const reMerged = mergeTombstoneMaps(mergedTombstones, latestRemoteTomb, this.locallyReLikedAt)
            this.localTombstones = reMerged
            return { sync_tombstones: reMerged }
          }, true)
        }

        this.localTombstones = pruneTombstones(mergedTombstones)
        this.hasPendingSync = this.countRawPending() > 0
        this.persistLocalOutboxMeta()
        this.notifyHydrated()
        this.emit({
          state: 'synced',
          lastSyncedAt: Date.now(),
          errorMessage: undefined,
          pendingChanges: this.countPending()
        })
        return true
      } catch (err) {
        console.warn(`[WaveSync v2] pullScope(${scope}) failed:`, err instanceof Error ? err.message : String(err))
        if (isNetworkFailure(err)) {
          this.hasPendingSync = true
          this.persistLocalOutboxMeta()
        }
        this.emit({
          state: 'error',
          errorMessage: formatSyncError(err),
          pendingChanges: this.countPending()
        })
        return false
      }
    })
  }

  async flushPending(): Promise<void> {
    const userId = this.userId
    if (!this.client || !userId || this.flushing) return
    if (!isOnline()) {
      this.hasPendingSync = this.countPending() > 0
      this.persistLocalOutboxMeta()
      this.emit({
        state: 'error',
        errorMessage: 'Нет подключения к сети — изменения будут отправлены автоматически',
        pendingChanges: this.countPending()
      })
      return
    }
    if (this.countPending() === 0) return

    this.flushing = true
    this.emit({ state: 'syncing', errorMessage: undefined, pendingChanges: this.countPending() })
    try {
      await this.syncMutex.runExclusive(async () => {
        await this.flushPendingInternal(userId, true)
      })
      this.hasPendingSync = this.countRawPending() > 0
      this.persistLocalOutboxMeta()
      this.emit({
        state: 'synced',
        lastSyncedAt: Date.now(),
        errorMessage: undefined,
        pendingChanges: this.countPending()
      })
    } catch (err) {
      console.warn('[WaveSync v2] flushPending failed:', err instanceof Error ? err.message : String(err))
      if (isNetworkFailure(err)) {
        this.hasPendingSync = true
        this.persistLocalOutboxMeta()
      }
      this.emit({
        state: 'error',
        errorMessage: formatSyncError(err),
        pendingChanges: this.countPending()
      })
    } finally {
      this.flushing = false
      if (this.userId && isOnline() && this.countRawPending() > 0) {
        this.scheduleFlush(400)
      }
    }
  }

  private async flushPendingInternal(userId: string, sendNudges: boolean): Promise<void> {
    const nudgedScopes = new Set<SyncScope>()

    // 1. Likes upserts & explicit deletes
    if (this.likesBatchDirty) {
      this.likesBatchDirty = false
      const snapUpsertIds = [...this.likeUpserts.keys()]
      try {
        const localLiked = (await window.api.listLikedTracks()).filter((t) => !isLocalTrackForCloud(t))
        await this.upsertLikesChunked(userId, localLiked)
        for (const id of snapUpsertIds) this.likeUpserts.delete(id)
        nudgedScopes.add('likes')
      } catch (err) {
        this.likesBatchDirty = true
        throw err
      }
    } else if (this.likeUpserts.size > 0) {
      const snapEntries = [...this.likeUpserts.entries()]
      await this.upsertLikesChunked(
        userId,
        snapEntries.map(([, t]) => t)
      )
      for (const [id, t] of snapEntries) {
        if (this.likeUpserts.get(id) === t) this.likeUpserts.delete(id)
      }
      nudgedScopes.add('likes')
    }

    if (this.likeDeletes.size > 0) {
      const ids = [...this.likeDeletes]
      await this.deleteLikesFromCloud(userId, ids)
      for (const id of ids) this.likeDeletes.delete(id)
      nudgedScopes.add('likes')
    }

    // 2. Playlists explicit deletes & batched upserts
    if (this.playlistDeletes.size > 0) {
      const keys = [...this.playlistDeletes]
      await this.deletePlaylistsFromCloud(userId, keys)
      for (const k of keys) this.playlistDeletes.delete(k)
      nudgedScopes.add('playlists')
    }

    if (this.playlistsDirty) {
      this.playlistsDirty = false
      try {
        const localPlaylists = await window.api.exportPlaylistsForCloud()
        if (localPlaylists.length > 0) {
          await this.upsertPlaylistsBatched(userId, localPlaylists)
        }
        nudgedScopes.add('playlists')
      } catch (err) {
        this.playlistsDirty = true
        throw err
      }
    }

    // 3. Moments deletes & upserts
    if (this.momentDeletes.size > 0) {
      const entries = [...this.momentDeletes.entries()]
      for (const [k, m] of entries) {
        const res = await this.authorizedFetch(
          `/rest/v1/user_track_moments?user_id=eq.${encodeURIComponent(userId)}&track_id=eq.${encodeURIComponent(m.trackId)}&start_sec=eq.${encodeURIComponent(String(m.startSec))}&end_sec=eq.${encodeURIComponent(String(m.endSec))}`,
          { method: 'DELETE' }
        )
        await this.throwIfNotOk(res, 'Удаление момента')
        this.momentDeletes.delete(k)
      }
    }
    if (this.momentUpserts.size > 0) {
      const entries = [...this.momentUpserts.entries()]
      await this.upsertMoments(
        userId,
        entries.map(([, m]) => m)
      )
      for (const [k] of entries) this.momentUpserts.delete(k)
    }

    // 4. Taste profile
    if (this.tasteDirty) {
      this.tasteDirty = false
      try {
        const taste = await window.api.exportTasteProfile()
        const res = await this.authorizedFetch('/rest/v1/user_taste_profile?on_conflict=user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: userId,
            artists: taste.artists,
            genres: taste.genres,
            tags: taste.tags,
            blacklist: taste.blacklist,
            listening_tod: taste.listeningTod,
            updated_at: new Date().toISOString()
          })
        })
        await this.throwIfNotOk(res, 'Сохранение user_taste_profile')
      } catch (err) {
        this.tasteDirty = true
        throw err
      }
    }

    // 5. Pending integration pushes / deletes
    if (this.pendingIntegrationDeletes.size > 0) {
      for (const p of [...this.pendingIntegrationDeletes]) {
        const res = await this.authorizedFetch(
          `/rest/v1/user_integrations?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(p)}`,
          { method: 'DELETE' }
        )
        await this.throwIfNotOk(res, `Удаление интеграции ${p}`)
        this.pendingIntegrationDeletes.delete(p)
        this.lastKnownCloudProviders.delete(p)
        nudgedScopes.add('integrations')
      }
    }
    if (this.pendingIntegrationPushes.size > 0) {
      for (const p of [...this.pendingIntegrationPushes]) {
        const rec = await window.api.exportServiceCredentials(p)
        if (rec) await this.upsertIntegrationRow(userId, rec)
        this.pendingIntegrationPushes.delete(p)
        nudgedScopes.add('integrations')
      }
    }

    // 6. Safe `patchUserPrefs` for settings, `followed_artists`, and `sync_tombstones`
    if (this.prefsDirty || this.followedArtistsDirty || this.tombstonesDirty) {
      const doPrefs = this.prefsDirty
      const doFollowed = this.followedArtistsDirty
      const doTombstones = this.tombstonesDirty
      this.prefsDirty = false
      this.followedArtistsDirty = false
      this.tombstonesDirty = false
      try {
        const settings = doPrefs ? await window.api.getSettings() : null
        const followed = doFollowed ? await window.api.listFollowedArtists() : null

        await this.patchUserPrefs((remotePrefs) => {
          const patch: Record<string, unknown> = {}
          if (settings) {
            Object.assign(patch, extractSyncablePreferences(settings))
          }
          if (followed) {
            patch.followed_artists = followed
          }
          if (doTombstones) {
            const remoteTomb = pruneTombstones(remotePrefs.sync_tombstones as Partial<SyncTombstones> | undefined)
            const merged = mergeTombstoneMaps(this.localTombstones, remoteTomb, this.locallyReLikedAt)
            this.localTombstones = merged
            patch.sync_tombstones = merged
          }
          return patch
        }, true)
      } catch (err) {
        if (doPrefs) this.prefsDirty = true
        if (doFollowed) this.followedArtistsDirty = true
        if (doTombstones) this.tombstonesDirty = true
        throw err
      }
    }

    // 7. Broadcast `sync_nudge` to other devices (PC <-> Android)
    if (sendNudges && nudgedScopes.size > 0) {
      if (nudgedScopes.size >= 3) {
        await this.sendSyncNudge('all')
      } else {
        for (const scope of nudgedScopes) {
          await this.sendSyncNudge(scope)
        }
      }
    }
  }
}

export const cloudSync = new WaveCloudSyncManager()
