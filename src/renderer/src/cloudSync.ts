import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AppSettings,
  CloudMomentInput,
  CloudPlaylistPayload,
  CloudTasteProfilePayload,
  Track,
  TrackMoment
} from '../../shared/types'

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error'

export interface CloudSyncState {
  status: CloudSyncStatus
  lastSyncedAt: number | null
  pendingChanges: number
  error: string | null
}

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

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

function isNetworkFailure(err: unknown): boolean {
  if (!isOnline()) return true
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|err_internet|offline/i.test(msg)
}

function sanitizeTrackMeta(t: Track): Track {
  const cover = /^https?:\/\//i.test(t.cover || '') ? t.cover.trim() : ''
  return {
    id: String(t.id || '').trim(),
    title: String(t.title || '').trim().slice(0, 240),
    artist: String(t.artist || '').trim().slice(0, 240),
    ...(t.artistId ? { artistId: Number(t.artistId) } : {}),
    album: String(t.album || '').trim().slice(0, 240),
    ...(t.albumId ? { albumId: Number(t.albumId) } : {}),
    duration: Number.isFinite(Number(t.duration)) ? Math.max(0, Number(t.duration)) : 0,
    cover,
    genre: String(t.genre || '').trim().slice(0, 80),
    ...(t.bpm ? { bpm: Math.round(Number(t.bpm)) } : {}),
    source: t.source,
    ref: t.source === 'local' ? '' : String(t.ref || '').trim().slice(0, 300),
    ...(t.spotifyId ? { spotifyId: String(t.spotifyId).trim().slice(0, 120) } : {}),
    liked: true,
    ...(t.addedAt && Number.isFinite(Number(t.addedAt)) ? { addedAt: Math.round(Number(t.addedAt)) } : {})
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
class WaveCloudSyncManager {
  private client: SupabaseClient | null = null
  private userId: string | null = null

  private state: CloudSyncState = {
    status: isOnline() ? 'idle' : 'offline',
    lastSyncedAt: null,
    pendingChanges: 0,
    error: null
  }

  private debounceTimer: ReturnType<typeof setTimeout> | undefined
  private flushing = false
  private fullSyncRunning = false
  private networkListenersBound = false

  // Event-driven dirty queues (0% CPU in idle — no polling intervals)
  private likeUpserts = new Map<string, Track>()
  private likeDeletes = new Set<string>()
  private likesBatchDirty = false
  private playlistsDirty = false
  private playlistDeletes = new Set<string>()
  private momentUpserts = new Map<string, TrackMoment>()
  private momentDeletes = new Map<string, { trackId: string; startSec: number; endSec: number }>()
  private tasteDirty = false
  private prefsDirty = false

  private stateListeners = new Set<(s: CloudSyncState) => void>()
  private hydratedListeners = new Set<() => void>()

  constructor() {
    this.bindNetworkListeners()
  }

  private bindNetworkListeners(): void {
    if (this.networkListenersBound || typeof window === 'undefined') return
    this.networkListenersBound = true
    window.addEventListener('online', () => {
      if (!this.userId) {
        this.emit({ status: 'idle', error: null })
        return
      }
      if (this.countPending() > 0) {
        this.scheduleFlush(500)
      } else {
        void this.syncNow()
      }
    })
    window.addEventListener('offline', () => {
      clearTimeout(this.debounceTimer)
      this.emit({ status: 'offline', error: null })
    })
  }

  getState(): CloudSyncState {
    return this.state
  }

  onStateChange(cb: (s: CloudSyncState) => void): () => void {
    this.stateListeners.add(cb)
    return () => this.stateListeners.delete(cb)
  }

  onHydrated(cb: () => void): () => void {
    this.hydratedListeners.add(cb)
    return () => this.hydratedListeners.delete(cb)
  }

  private emit(patch: Partial<CloudSyncState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.stateListeners) fn(this.state)
  }

  private notifyHydrated(): void {
    for (const fn of this.hydratedListeners) fn()
  }

  private countPending(): number {
    return (
      this.likeUpserts.size +
      this.likeDeletes.size +
      (this.likesBatchDirty ? 1 : 0) +
      (this.playlistsDirty ? 1 : 0) +
      this.playlistDeletes.size +
      this.momentUpserts.size +
      this.momentDeletes.size +
      (this.tasteDirty ? 1 : 0) +
      (this.prefsDirty ? 1 : 0)
    )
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
  }

  attach(client: SupabaseClient, userId: string): void {
    this.client = client
    this.userId = userId
  }

  detach(): void {
    this.clearQueues()
    this.client = null
    this.userId = null
    this.emit({
      status: isOnline() ? 'idle' : 'offline',
      lastSyncedAt: null,
      pendingChanges: 0,
      error: null
    })
  }

  // ---------------------------------------------------------------------------
  // Event-driven user change markers (debounced 2s, zero polling)
  // ---------------------------------------------------------------------------

  private scheduleFlush(delayMs = 2000): void {
    this.emit({ pendingChanges: this.countPending() })
    if (!this.client || !this.userId) return
    if (!isOnline()) {
      this.emit({ status: 'offline', error: null })
      return
    }
    clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      void this.flushPending()
    }, delayMs)
  }

  markLikeChanged(track: Track, liked: boolean): void {
    if (!this.userId || !track?.id || track.source === 'local') return
    if (liked) {
      this.likeDeletes.delete(track.id)
      this.likeUpserts.set(track.id, sanitizeTrackMeta(track))
    } else {
      this.likeUpserts.delete(track.id)
      this.likeDeletes.add(track.id)
    }
    this.tasteDirty = true
    this.scheduleFlush(1800)
  }

  markLikesBatchChanged(): void {
    if (!this.userId) return
    this.likesBatchDirty = true
    this.tasteDirty = true
    this.scheduleFlush(2200)
  }

  markPlaylistsChanged(deletedClientKey?: string): void {
    if (!this.userId) return
    if (deletedClientKey && deletedClientKey.trim()) {
      this.playlistDeletes.add(deletedClientKey.trim())
    }
    this.playlistsDirty = true
    this.scheduleFlush(2000)
  }

  markMomentAdded(moment: TrackMoment): void {
    if (!this.userId || !moment?.trackKey) return
    const key = `${moment.trackKey}::${moment.startSec}::${moment.endSec}`
    this.momentDeletes.delete(key)
    this.momentUpserts.set(key, moment)
    this.scheduleFlush(1800)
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
    this.scheduleFlush(1800)
  }

  markTasteChanged(): void {
    if (!this.userId) return
    this.tasteDirty = true
    this.scheduleFlush(2500)
  }

  markPreferencesChanged(): void {
    if (!this.userId) return
    this.prefsDirty = true
    this.scheduleFlush(2000)
  }

  // ---------------------------------------------------------------------------
  // Initial sign-in bidirectional merge (local-first: never erases local data!)
  // ---------------------------------------------------------------------------

  async syncOnSignIn(client: SupabaseClient, userId: string): Promise<void> {
    this.attach(client, userId)
    await this.syncNow()
  }

  async syncNow(): Promise<boolean> {
    const sb = this.client
    const userId = this.userId
    if (!sb || !userId) return false
    if (!isOnline()) {
      this.emit({ status: 'offline', error: null, pendingChanges: this.countPending() })
      return false
    }
    if (this.fullSyncRunning) return true
    this.fullSyncRunning = true
    this.emit({ status: 'syncing', error: null })

    try {
      // Flush any queued explicit deletions/updates before bidirectional pull-merge
      if (this.countPending() > 0) {
        await this.flushPendingInternal(sb, userId)
      }

      const [likesRes, playlistsRes, momentsRes, tasteRes, prefsRes] = await Promise.all([
        sb.from('user_likes').select('track_id, track_meta, created_at').eq('user_id', userId),
        sb
          .from('user_playlists')
          .select('client_key, title, description, cover_url, source_url, tracks, created_at, updated_at')
          .eq('user_id', userId),
        sb.from('user_track_moments').select('track_id, start_sec, end_sec, label, updated_at').eq('user_id', userId),
        sb
          .from('user_taste_profile')
          .select('artists, genres, tags, blacklist, listening_tod, updated_at')
          .eq('user_id', userId)
          .maybeSingle(),
        sb.from('user_preferences').select('prefs, updated_at').eq('user_id', userId).maybeSingle()
      ])

      const firstErr =
        likesRes.error || playlistsRes.error || momentsRes.error || tasteRes.error || prefsRes.error
      if (firstErr) throw firstErr

      // 1. LIKES: merge cloud -> local, then push any local-only likes up to cloud
      const cloudLikesRows = likesRes.data ?? []
      const cloudLikeIds = new Set<string>()
      const cloudTracksToMerge: Track[] = []
      for (const r of cloudLikesRows as any[]) {
        const tid = String(r.track_id || '').trim()
        if (!tid) continue
        cloudLikeIds.add(tid)
        const meta = r.track_meta && typeof r.track_meta === 'object' ? (r.track_meta as Partial<Track>) : {}
        if (meta.title && meta.source && meta.source !== 'local') {
          cloudTracksToMerge.push({
            id: tid,
            title: String(meta.title),
            artist: String(meta.artist || ''),
            artistId: meta.artistId ? Number(meta.artistId) : undefined,
            album: String(meta.album || ''),
            albumId: meta.albumId ? Number(meta.albumId) : undefined,
            duration: Number(meta.duration || 0),
            cover: String(meta.cover || ''),
            genre: String(meta.genre || ''),
            bpm: meta.bpm ? Number(meta.bpm) : undefined,
            source: meta.source,
            ref: String(meta.ref || ''),
            spotifyId: meta.spotifyId ? String(meta.spotifyId) : undefined,
            liked: true,
            addedAt: meta.addedAt ? Number(meta.addedAt) : r.created_at ? Date.parse(String(r.created_at)) : Date.now()
          })
        }
      }
      if (cloudTracksToMerge.length > 0) {
        await window.api.mergeCloudLikes(cloudTracksToMerge)
      }
      const localLiked = (await window.api.listLikedTracks()).filter((t) => t.source !== 'local')
      const missingLikesInCloud = localLiked.filter((t) => !cloudLikeIds.has(t.id))
      if (missingLikesInCloud.length > 0) {
        await this.upsertLikesChunked(sb, userId, missingLikesInCloud)
      }

      // 2. PLAYLISTS: merge cloud -> local (union, never wipes local or Daylist), then push local playlists up
      const cloudPlaylistsRows = playlistsRes.data ?? []
      const cloudPayloads: CloudPlaylistPayload[] = (cloudPlaylistsRows as any[]).map((r) => ({
        clientKey: String(r.client_key || ''),
        title: String(r.title || ''),
        description: String(r.description || ''),
        coverUrl: String(r.cover_url || ''),
        sourceUrl: String(r.source_url || ''),
        tracks: Array.isArray(r.tracks) ? (r.tracks as Track[]) : [],
        createdAt: r.created_at ? Date.parse(String(r.created_at)) || Date.now() : Date.now(),
        updatedAt: r.updated_at ? String(r.updated_at) : undefined
      }))
      if (cloudPayloads.length > 0) {
        await window.api.mergeCloudPlaylists(cloudPayloads)
      }
      const localPlaylists = await window.api.exportPlaylistsForCloud()
      if (localPlaylists.length > 0) {
        await this.upsertPlaylists(sb, userId, localPlaylists)
      }

      // 3. TRACK MOMENTS: merge cloud -> local, then push local moments up
      const cloudMomentsRows = momentsRes.data ?? []
      const cloudMoments: CloudMomentInput[] = (cloudMomentsRows as any[]).map((r) => ({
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
        await this.upsertMoments(sb, userId, localMoments)
      }

      // 4. TASTE PROFILE: merge cloud -> local if present, then push merged profile up
      const cloudTaste = tasteRes.data as any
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
        await sb.from('user_taste_profile').upsert(
          {
            user_id: userId,
            artists: mergedTaste.artists,
            genres: mergedTaste.genres,
            tags: mergedTaste.tags,
            blacklist: mergedTaste.blacklist,
            listening_tod: mergedTaste.listeningTod,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id' }
        )
      }

      // 5. PREFERENCES: apply cloud portable preferences if present, otherwise upload local portable preferences
      const cloudPrefsRow = prefsRes.data as any
      const remotePrefs = sanitizeRemotePreferences(cloudPrefsRow?.prefs)
      if (Object.keys(remotePrefs).length > 0) {
        await window.api.updateSettings(remotePrefs)
      } else {
        const localSettings = await window.api.getSettings()
        await sb.from('user_preferences').upsert(
          {
            user_id: userId,
            prefs: extractSyncablePreferences(localSettings),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id' }
        )
      }

      this.notifyHydrated()
      this.emit({
        status: 'synced',
        lastSyncedAt: Date.now(),
        pendingChanges: this.countPending(),
        error: null
      })
      return true
    } catch (err) {
      if (isNetworkFailure(err)) {
        this.emit({ status: 'offline', error: null, pendingChanges: this.countPending() })
      } else {
        this.emit({
          status: 'error',
          error: err instanceof Error ? err.message : 'Ошибка синхронизации',
          pendingChanges: this.countPending()
        })
      }
      return false
    } finally {
      this.fullSyncRunning = false
    }
  }

  private async flushPending(): Promise<void> {
    const sb = this.client
    const userId = this.userId
    if (!sb || !userId || this.flushing) return
    if (!isOnline()) {
      this.emit({ status: 'offline', error: null, pendingChanges: this.countPending() })
      return
    }
    if (this.countPending() === 0) return

    this.flushing = true
    this.emit({ status: 'syncing', error: null })
    try {
      await this.flushPendingInternal(sb, userId)
      this.emit({
        status: 'synced',
        lastSyncedAt: Date.now(),
        pendingChanges: this.countPending(),
        error: null
      })
    } catch (err) {
      if (isNetworkFailure(err)) {
        this.emit({ status: 'offline', error: null, pendingChanges: this.countPending() })
      } else {
        this.emit({
          status: 'error',
          error: err instanceof Error ? err.message : 'Ошибка синхронизации',
          pendingChanges: this.countPending()
        })
      }
    } finally {
      this.flushing = false
    }
  }

  private async flushPendingInternal(sb: SupabaseClient, userId: string): Promise<void> {
    // 1. Likes upserts & deletes
    if (this.likesBatchDirty) {
      const localLiked = (await window.api.listLikedTracks()).filter((t) => t.source !== 'local')
      await this.upsertLikesChunked(sb, userId, localLiked)
      this.likesBatchDirty = false
      this.likeUpserts.clear()
    } else if (this.likeUpserts.size > 0) {
      const batch = [...this.likeUpserts.values()]
      await this.upsertLikesChunked(sb, userId, batch)
      for (const t of batch) this.likeUpserts.delete(t.id)
    }

    if (this.likeDeletes.size > 0) {
      const ids = [...this.likeDeletes]
      const { error } = await sb.from('user_likes').delete().eq('user_id', userId).in('track_id', ids)
      if (error) throw error
      for (const id of ids) this.likeDeletes.delete(id)
    }

    // 2. Playlists deletes & upserts
    if (this.playlistDeletes.size > 0) {
      const keys = [...this.playlistDeletes]
      const { error } = await sb.from('user_playlists').delete().eq('user_id', userId).in('client_key', keys)
      if (error) throw error
      for (const k of keys) this.playlistDeletes.delete(k)
    }
    if (this.playlistsDirty) {
      const localPlaylists = await window.api.exportPlaylistsForCloud()
      if (localPlaylists.length > 0) {
        await this.upsertPlaylists(sb, userId, localPlaylists)
      }
      this.playlistsDirty = false
    }

    // 3. Moments deletes & upserts
    if (this.momentDeletes.size > 0) {
      const entries = [...this.momentDeletes.entries()]
      for (const [k, m] of entries) {
        const { error } = await sb
          .from('user_track_moments')
          .delete()
          .eq('user_id', userId)
          .eq('track_id', m.trackId)
          .eq('start_sec', m.startSec)
          .eq('end_sec', m.endSec)
        if (error) throw error
        this.momentDeletes.delete(k)
      }
    }
    if (this.momentUpserts.size > 0) {
      const entries = [...this.momentUpserts.entries()]
      await this.upsertMoments(
        sb,
        userId,
        entries.map(([, m]) => m)
      )
      for (const [k] of entries) this.momentUpserts.delete(k)
    }

    // 4. Taste profile
    if (this.tasteDirty) {
      const taste = await window.api.exportTasteProfile()
      const { error } = await sb.from('user_taste_profile').upsert(
        {
          user_id: userId,
          artists: taste.artists,
          genres: taste.genres,
          tags: taste.tags,
          blacklist: taste.blacklist,
          listening_tod: taste.listeningTod,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'user_id' }
      )
      if (error) throw error
      this.tasteDirty = false
    }

    // 5. Portable preferences
    if (this.prefsDirty) {
      const settings = await window.api.getSettings()
      const { error } = await sb.from('user_preferences').upsert(
        {
          user_id: userId,
          prefs: extractSyncablePreferences(settings),
          updated_at: new Date().toISOString()
        },
        { onConflict: 'user_id' }
      )
      if (error) throw error
      this.prefsDirty = false
    }
  }

  private async upsertLikesChunked(sb: SupabaseClient, userId: string, tracks: Track[]): Promise<void> {
    const CHUNK = 100
    for (let i = 0; i < tracks.length; i += CHUNK) {
      const slice = tracks.slice(i, i + CHUNK).map((t) => ({
        user_id: userId,
        track_id: t.id,
        track_meta: sanitizeTrackMeta(t),
        created_at: new Date(t.addedAt && t.addedAt > 0 ? t.addedAt : Date.now()).toISOString(),
        updated_at: new Date().toISOString()
      }))
      const { error } = await sb.from('user_likes').upsert(slice, { onConflict: 'user_id,track_id' })
      if (error) throw error
    }
  }

  private async upsertPlaylists(
    sb: SupabaseClient,
    userId: string,
    playlists: CloudPlaylistPayload[]
  ): Promise<void> {
    const rows = playlists.map((pl) => ({
      user_id: userId,
      client_key: pl.clientKey,
      title: pl.title,
      description: pl.description,
      cover_url: pl.coverUrl,
      source_url: pl.sourceUrl,
      tracks: pl.tracks.slice(0, 500),
      track_count: pl.tracks.length,
      created_at: new Date(pl.createdAt > 0 ? pl.createdAt : Date.now()).toISOString(),
      updated_at: new Date().toISOString()
    }))
    const { error } = await sb.from('user_playlists').upsert(rows, { onConflict: 'user_id,client_key' })
    if (error) throw error
  }

  private async upsertMoments(sb: SupabaseClient, userId: string, moments: TrackMoment[]): Promise<void> {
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
    const { error } = await sb
      .from('user_track_moments')
      .upsert(rows, { onConflict: 'user_id,track_id,start_sec,end_sec' })
    if (error) throw error
  }
}

export const cloudSync = new WaveCloudSyncManager()
