import { create } from 'zustand'
import type {
  AppSettings,
  AudioEffectsState,
  AudioQuality,
  BlendFriendProfile,
  DiscordRpcStatus,
  DiscoveryMode,
  DjSpeechRequest,
  FallbackEvent,
  JamPrivacy,
  LocalPlaylist,
  MiniPlayerState,
  MoodKind,
  OfflineCacheStats,
  OfflineDownloadProgress,
  OfflineTrackItem,
  PlayEvent,
  SoundCloudPlaylistItem,
  SoundCloudStatus,
  SpotifyPlaylistItem,
  SpotifyStatus,
  Track,
  TrackBookmark,
  TransferProgress,
  UpdateStatus,
  WaveBlacklistEntry,
  WaveOptions,
  WavePromptProfile,
  WaveSource,
  YandexPlaylistItem,
  YandexStatus
} from '../../shared/types'
import {
  DEFAULT_AUDIO_EFFECTS,
  crossfadeTo,
  decks,
  ensureAudioCtx,
  getActiveAudio,
  isActiveAudio,
  playDjVoice,
  playImmediate,
  setAudioEffects,
  setAudioOutputDevice,
  setAutoGainConfig,
  setEqGains,
  setMasterVolume,
  setSleepFadeMultiplier,
  stopDjVoice
} from './audio'
import { jamManager, jamTrackKey, trackToJamMeta, type JamState, type JamSyncPayload } from './jam'
import { prefetchManager, type PrefetchInfo } from './prefetch'
import {
  computeTasteCompatibility,
  socialManager,
  type CloudJamSyncPayload,
  type IncomingJamRequest,
  type JamReactionEvent,
  type SharedPlaylist,
  type SharedPlaylistTrack,
  type SocialState,
  type WaveProfile
} from './supabaseSocial'

export const WAVE_VIBES = [
  'Ночной синт и чилл',
  'Драйв и тяжёлый бас',
  'Инди и мелодичный рок',
  'Электроника и грув',
  'Уютный R&B и соул',
  'Свежие открытия'
] as const

export type View = 'home' | 'search' | 'library' | 'downloads' | 'wave' | 'import' | 'settings'
export type Repeat = 'off' | 'all' | 'one'
export type SleepTimerMode = 'off' | 'minutes' | 'trackEnd'

export interface SleepTimerState {
  mode: SleepTimerMode
  endsAt?: number
  remainingSec?: number
}

export interface AbLoopState {
  startId: number
  endId: number
  startSec: number
  endSec: number
  active: boolean
}

export function getTrackBookmarkKey(t: Pick<Track, 'id' | 'artist' | 'title'>): string {
  const artist = (t.artist || '').trim().toLowerCase()
  const title = (t.title || '').trim().toLowerCase()
  return artist && title ? `${artist}::${title}` : t.id
}

export function getOfflineTrackKey(t: Pick<Track, 'id' | 'artist' | 'title'>): string {
  return getTrackBookmarkKey(t)
}

interface State {
  view: View
  queue: Track[]
  index: number
  current: Track | null
  playing: boolean
  loading: boolean
  progress: number
  duration: number
  volume: number
  crossfade: number
  repeat: Repeat
  shuffle: boolean
  waveMode: boolean
  waveSource: WaveSource
  activeVibe: string
  wavePrompt: WavePromptProfile | null
  wavePromptBusy: boolean
  blendFriend: BlendFriendProfile | null
  activeReactions: (JamReactionEvent & { xPct: number })[]
  waveBlacklist: WaveBlacklistEntry[]
  dislikePrompt: { track: Track; trackEntryId: number } | null
  manualWaveIds: Set<string>
  djSpeaking: boolean
  djCaption: string
  prefetchInfo: PrefetchInfo
  sleepTimer: SleepTimerState
  sinkId: string
  lyricsOpen: boolean
  compact: boolean
  miniOpen: boolean
  ambient: [string, string]
  liked: Set<string>
  cached: Set<string>
  offlineKeys: Set<string>
  offlineTracks: OfflineTrackItem[]
  offlineCacheStats: OfflineCacheStats
  downloading: Set<string>
  fallbacks: Record<string, FallbackEvent>
  settings: AppSettings
  downloadProgress: OfflineDownloadProgress | null
  transferProgress: TransferProgress | null
  localPlaylists: LocalPlaylist[]
  spotify: SpotifyStatus
  spotifyBusy: boolean
  spotifyPlaylists: SpotifyPlaylistItem[]
  yandex: YandexStatus
  yandexBusy: boolean
  yandexPlaylists: YandexPlaylistItem[]
  soundcloud: SoundCloudStatus
  soundcloudBusy: boolean
  soundcloudPlaylists: SoundCloudPlaylistItem[]
  social: SocialState
  friendsOpen: boolean
  authModalOpen: boolean
  unlockModalOpen: boolean
  discordStatus: DiscordRpcStatus
  updateStatus: UpdateStatus
  updateDismissed: boolean
  jam: JamState
  jamOpen: boolean
  audioEffects: AudioEffectsState
  bookmarks: TrackBookmark[]
  abLoop: AbLoopState | null
  eq: number[]
  toast: string
  setView(v: View): void
  init(): Promise<void>
  refreshPlaylists(): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  setAudioEffect(key: keyof AudioEffectsState, enabled: boolean): void
  resetAudioEffects(): void
  addBookmark(timestampSec: number, label: string): Promise<TrackBookmark | null>
  deleteBookmark(id: number): Promise<void>
  setAbLoop(a: TrackBookmark, b: TrackBookmark): void
  clearAbLoop(): void
  toggleJamPanel(): void
  createJamRoom(nickname?: string): void
  joinJamRoom(code: string, nickname?: string): void
  leaveJamRoom(): void
  checkUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  dismissUpdateBanner(): void
  downloadPlaylistOffline(tracks: Track[], title: string, quality?: AudioQuality): Promise<void>
  downloadSharedPlaylistOffline(title: string, tracks: SharedPlaylistTrack[]): Promise<void>
  cancelDownloadPlaylist(): Promise<void>
  refreshOfflineCache(): Promise<void>
  deleteOfflineTrack(trackKeyOrId: string): Promise<void>
  clearOfflineCache(): Promise<void>
  setAmbient(colors: [string, string]): void
  openMiniPlayer(): Promise<void>
  transferPlaylistTo(target: 'spotify' | 'yandex', title: string, tracks: Track[]): Promise<void>
  loginSpotify(): Promise<void>
  logoutSpotify(): Promise<void>
  syncSpotifyLikes(): Promise<void>
  loginYandex(): Promise<void>
  logoutYandex(): Promise<void>
  syncYandexLikes(): Promise<void>
  loginSoundCloud(): Promise<void>
  loginSoundCloudWithToken(token: string): Promise<void>
  logoutSoundCloud(): Promise<void>
  syncSoundCloudLikes(): Promise<void>
  toggleFriendsDrawer(): void
  setAuthModalOpen(open: boolean): void
  setUnlockModalOpen(open: boolean): void
  refreshWaveProfile(): Promise<boolean>
  waveSignIn(email: string, password: string): Promise<void>
  waveSignUp(email: string, password: string, username: string): Promise<void>
  waveSignOut(): Promise<void>
  updateWaveProfile(patch: { username?: string; avatarUrl?: string; jamPrivacy?: JamPrivacy }): Promise<void>
  sendFriendRequest(userId: string): Promise<void>
  acceptFriendRequest(friendshipId: string): Promise<void>
  removeFriendship(friendshipId: string): Promise<void>
  requestJoinFriendJam(friend: WaveProfile): Promise<void>
  approveJamRequest(req: IncomingJamRequest): Promise<void>
  declineJamRequest(req: IncomingJamRequest): Promise<void>
  kickCloudJamGuest(guestId: string): Promise<void>
  closeCloudJam(): Promise<void>
  leaveCloudJam(): Promise<void>
  playList(tracks: Track[], i: number, wave?: boolean): void
  jumpInQueue(targetIndex: number): void
  startWave(source?: WaveSource): Promise<void>
  setWaveSource(source: WaveSource): void
  setDiscoveryMode(mode: DiscoveryMode): Promise<void>
  toggleWaveTimeAdapt(): Promise<void>
  applyWavePrompt(promptText: string): Promise<void>
  clearWavePrompt(): Promise<void>
  startFriendBlend(friend: WaveProfile): Promise<void>
  clearFriendBlend(): Promise<void>
  setJamAllowGuestQueue(allow: boolean): void
  suggestTrackToJamQueue(track: Track): Promise<void>
  sendJamReaction(emoji: string): void
  createSharedPlaylist(title: string, friendIds: string[]): Promise<SharedPlaylist | null>
  deleteSharedPlaylist(playlistId: string): Promise<void>
  addTrackToSharedPlaylist(playlistId: string, track: Track): Promise<void>
  removeTrackFromSharedPlaylist(trackRowId: string): Promise<void>
  playSharedPlaylist(tracks: SharedPlaylistTrack[], startIndex: number): Promise<void>
  dislikeTrack(t: Track): Promise<void>
  blacklistDislikedArtist(): Promise<void>
  undoDislikeTrack(): Promise<void>
  dismissDislikePrompt(): void
  removeFromBlacklist(id: number): Promise<void>
  refreshBlacklist(): Promise<void>
  toggleAiDj(): Promise<void>
  changeWaveVibe(): Promise<void>
  addToWaveFlow(t: Track): Promise<void>
  tuneWaveByTrack(t: Track): Promise<void>
  setSleepTimer(preset: 'off' | 15 | 30 | 60 | 'trackEnd'): void
  setOutputDevice(sinkId: string, label?: string): Promise<void>
  startMoodMix(mood: MoodKind, label: string): Promise<void>
  toggle(): void
  next(auto?: boolean, useCrossfade?: boolean): Promise<void>
  prev(): void
  seek(t: number): void
  setVolume(v: number): void
  setCrossfade(sec: number): void
  cycleRepeat(): void
  toggleShuffle(): void
  toggleLyrics(): void
  toggleCompact(): Promise<void>
  toggleLike(t: Track): Promise<void>
  likeAll(tracks: Track[]): Promise<void>
  deletePlaylist(id: number): Promise<void>
  download(t: Track): Promise<void>
  setEq(g: number[]): void
  notify(msg: string): void
}

const load = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : d
  } catch {
    return d
  }
}
const save = (k: string, v: unknown): void => localStorage.setItem(k, JSON.stringify(v))

const WAVE_REFILL_THRESHOLD = 4
const WAVE_BATCH_SIZE = 9
const WAVE_HISTORY_LIMIT = 8

let recorded = false
let crossfading = false
let waveLoading = false
let waveGenSeq = 0
let djTracksCounter = 0
let djIntroTimer: ReturnType<typeof setTimeout> | undefined
let vibeCursor = -1
let toastTimer: ReturnType<typeof setTimeout> | undefined
let dislikePromptTimer: ReturnType<typeof setTimeout> | undefined
let sleepInterval: ReturnType<typeof setInterval> | undefined
let jamSyncSeq = 0
let bookmarkLoadSeq = 0
let applyingRemoteJam = false
let pendingGuestSeek: { trackId: string; positionSec: number; sentAt: number; playing: boolean } | null = null
let lastMiniPushAt = 0

export const useStore = create<State>((set, get) => {
  prefetchManager.onChange((prefetchInfo) => set({ prefetchInfo }))

  const syncMiniPlayer = (force = false): void => {
    const now = Date.now()
    if (!force && now - lastMiniPushAt < 250) return
    lastMiniPushAt = now
    const s = get()
    const t = s.current
    const el = getActiveAudio()
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.duration || t?.duration || 0
    const prog = isFinite(el.currentTime) ? el.currentTime : s.progress
    const payload: MiniPlayerState = {
      track: t
        ? {
            id: t.id,
            title: t.title,
            artist: t.artist,
            cover: t.cover,
            source: t.source,
            duration: dur
          }
        : null,
      playing: s.playing,
      loading: s.loading,
      progress: prog,
      duration: dur,
      liked: Boolean(t && s.liked.has(t.id)),
      ambient: s.ambient
    }
    window.api.miniSendState(payload)
  }

  const syncDiscord = (forcePlaying?: boolean, forceProgress?: number): void => {
    const s = get()
    if (!s.settings.discordRpcEnabled) return
    const t = s.current
    if (!t) {
      void window.api.discordUpdatePresence(null)
      return
    }
    const el = getActiveAudio()
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : t.duration
    const prog = forceProgress ?? (isFinite(el.currentTime) ? el.currentTime : s.progress)
    const isPlaying = forcePlaying ?? (!el.paused && !el.ended ? true : s.playing)
    void window.api.discordUpdatePresence({
      title: t.title,
      artist: t.artist,
      album: t.album || undefined,
      cover: t.cover || undefined,
      progress: prog,
      duration: dur,
      playing: isPlaying
    })
  }

  const broadcastHostJam = (
    forcePlaying?: boolean,
    forceProgress?: number,
    eventType: CloudJamSyncPayload['eventType'] = 'heartbeat'
  ): void => {
    const s = get()
    const el = getActiveAudio()
    const positionSec = forceProgress ?? (isFinite(el.currentTime) ? el.currentTime : s.progress)
    const isPlaying = forcePlaying ?? s.playing
    const meta = trackToJamMeta(s.current)

    // Always keep Supabase Realtime Presence updated with what I am listening to
    socialManager.updateMyPresence(isPlaying, meta)

    if (applyingRemoteJam) return
    if (s.jam.role === 'host' && s.jam.status === 'connected') {
      jamManager.broadcastSync({
        track: meta,
        positionSec,
        playing: isPlaying
      })
    }
    if (s.social.cloudJam.role === 'host') {
      socialManager.broadcastHostSync(eventType, {
        track: meta,
        positionSec,
        playing: isPlaying
      })
    }
  }

  jamManager.onStateChange((jam) => set({ jam }))
  jamManager.onNotify((msg) => get().notify(msg))
  const getHostPlaybackSnapshot = (): { track: ReturnType<typeof trackToJamMeta>; positionSec: number; playing: boolean } => {
    const s = get()
    const el = getActiveAudio()
    return {
      track: trackToJamMeta(s.current),
      positionSec: isFinite(el.currentTime) ? el.currentTime : s.progress,
      playing: s.playing
    }
  }
  jamManager.setHostSnapshotProvider(getHostPlaybackSnapshot)
  socialManager.setHostSnapshotProvider(getHostPlaybackSnapshot)
  socialManager.onStateChange((social) => {
    const prevSubscribed = Boolean(get().social.profile?.tgSubscribed)
    const nowSubscribed = Boolean(social.profile?.tgSubscribed)
    set((st) => ({
      social,
      unlockModalOpen: !prevSubscribed && nowSubscribed ? false : st.unlockModalOpen
    }))
  })
  socialManager.onNotify((msg) => get().notify(msg))
  socialManager.onJamReaction((ev) => {
    const item = { ...ev, xPct: 20 + Math.round(Math.random() * 60) }
    set((s) => ({ activeReactions: [...s.activeReactions.slice(-10), item] }))
    setTimeout(() => {
      set((s) => ({ activeReactions: s.activeReactions.filter((r) => r.id !== item.id) }))
    }, 2500)
  })
  socialManager.onGuestQueueAdd((ev) => {
    void (async () => {
      const resolved = await window.api.resolveJamTrack(ev.track)
      if (!resolved) {
        get().notify(`@${ev.suggestedBy} предложил «${ev.track.title}», но трек не найден`)
        return
      }
      const s = get()
      if (!s.queue.length || s.index < 0) {
        playAt([resolved], 0, false)
      } else {
        const insertAt = s.index + 1
        const nextQueue = [...s.queue.slice(0, insertAt), resolved, ...s.queue.slice(insertAt)]
        const manual = new Set(s.manualWaveIds).add(resolved.id)
        set({ queue: nextQueue, manualWaveIds: manual })
        syncPrefetch(nextQueue, s.index)
      }
      get().notify(`@${ev.suggestedBy} добавил в очередь: ${resolved.artist} — ${resolved.title}`)
    })()
  })
  socialManager.onIntegrationsSynced(() => {
    void Promise.all([
      window.api.spotifyStatus(),
      window.api.yandexStatus(),
      window.api.soundcloudStatus(),
      window.api.flags()
    ]).then(([spotify, yandex, soundcloud, f]) => {
      set({ spotify, yandex, soundcloud, liked: new Set(f.liked), cached: new Set(f.cached) })
      void get().refreshPlaylists()
      const cur = get().current
      if (cur) {
        void window.api.listBookmarks(getTrackBookmarkKey(cur)).then((bookmarks) => set({ bookmarks })).catch(() => undefined)
      }
    })
  })

  /** Implicit feedback: report what happened with the current track exactly once. */
  const report = async (auto: boolean): Promise<PlayEvent | null> => {
    const { current } = get()
    if (!current || recorded) return null
    recorded = true
    const el = getActiveAudio()
    const listened = el.currentTime
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : current.duration
    let ev: PlayEvent
    if (auto || (dur > 0 && listened / dur > 0.8)) {
      ev = 'finish' // >80% -> +2 artist, +1 genre
    } else if (listened < 15) {
      ev = 'skip_fast' // 0-15s -> -5 artist, -2 genre + live tail rebuild
    } else if (dur > 0 && listened / dur <= 0.4) {
      ev = 'skip_mid' // 15-40% -> soft -1.5 artist, no rebuild
    } else {
      ev = 'partial'
    }
    await window.api.record(current.id, listened, dur, ev)
    return ev
  }

  const buildWaveOptions = (baseQueue: Track[], extra: Partial<WaveOptions> = {}): WaveOptions => {
    const s = get()
    const anchor = extra.anchorTrack !== undefined ? extra.anchorTrack : baseQueue[baseQueue.length - 1] ?? s.current
    const recentArtists =
      extra.recentArtists ??
      baseQueue
        .slice(-5)
        .map((t) => t.artist)
        .filter(Boolean)
    return {
      discoveryMode: s.settings.discoveryMode,
      promptProfile: s.wavePrompt,
      blendFriend: s.blendFriend,
      timeAdapt: s.settings.waveTimeAdapt,
      anchorTrack: anchor,
      recentArtists,
      ...extra
    }
  }

  const syncPrefetch = (queue: Track[], index: number, extraPinned?: string): void => {
    const pinned: string[] = []
    if (queue[index]) pinned.push(queue[index].id)
    if (extraPinned) pinned.push(extraPinned)
    prefetchManager.sync(queue, index, pinned)
  }

  const ensureWave = async (): Promise<void> => {
    const s = get()
    const remaining = s.queue.length - 1 - s.index
    if (!s.waveMode || waveLoading || remaining >= WAVE_REFILL_THRESHOLD) return
    waveLoading = true
    const seq = waveGenSeq
    try {
      const curQ = get().queue
      const more = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        curQ.map((t) => t.id),
        get().waveSource,
        get().settings.superWaveMix,
        buildWaveOptions(curQ)
      )
      if (seq !== waveGenSeq || !get().waveMode) return
      if (more.length) {
        const nextQueue = [...get().queue, ...more]
        set({ queue: nextQueue })
        syncPrefetch(nextQueue, get().index)
      }
    } finally {
      waveLoading = false
    }
  }

  /**
   * Rebuilds the unplayed wave tail WITHOUT touching history, current track,
   * OR tracks manually added by the user (`manualWaveIds`).
   */
  const regenerateWaveTail = async (keepIndex: number, extraExcludedIds: string[] = []): Promise<void> => {
    const seq = ++waveGenSeq
    const s = get()
    const head = s.queue.slice(0, keepIndex + 1)
    const keptManual = s.queue.slice(keepIndex + 1).filter((t) => s.manualWaveIds.has(t.id))
    const preserved = [...head, ...keptManual]
    set({ queue: preserved })
    syncPrefetch(preserved, keepIndex)

    waveLoading = true
    try {
      const exclude = [...preserved.map((t) => t.id), ...extraExcludedIds]
      const fresh = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        exclude,
        get().waveSource,
        get().settings.superWaveMix,
        buildWaveOptions(preserved)
      )
      if (seq !== waveGenSeq || !get().waveMode) return
      const curState = get()
      const merged = [...curState.queue, ...fresh]
      set({ queue: merged })
      syncPrefetch(merged, curState.index)
    } finally {
      waveLoading = false
    }
  }

  const triggerDjSpeech = async (req: DjSpeechRequest): Promise<void> => {
    if (!get().settings.aiDjEnabled) return
    try {
      const speech = await window.api.djSpeak(req)
      if (!get().settings.aiDjEnabled) return
      set({ djCaption: speech.text })
      playDjVoice(
        speech,
        () => set({ djSpeaking: true }),
        () => set({ djSpeaking: false })
      )
    } catch {
      set({ djSpeaking: false })
    }
  }

  const playAt = (rawQueue: Track[], rawIndex: number, useCrossfade = false, djEventOverride?: DjSpeechRequest): void => {
    let queue = rawQueue
    let i = rawIndex
    // Sliding window for My Wave: keep last WAVE_HISTORY_LIMIT played tracks, smoothly drop older ones from front
    if (get().waveMode && i > WAVE_HISTORY_LIMIT) {
      const trim = i - WAVE_HISTORY_LIMIT
      queue = queue.slice(trim)
      i = i - trim
    }
    const t = queue[i]
    if (!t) return
    const prevTrack = get().current
    recorded = false
    crossfading = false
    clearTimeout(djIntroTimer)
    const playableUrl = prefetchManager.getPlayableUrl(t)
    const isOfflineDisk =
      t.source === 'local' || get().cached.has(t.id) || get().offlineKeys.has(getOfflineTrackKey(t))
    const isInstant = prefetchManager.isBuffered(t.id) || isOfflineDisk
    set({
      queue,
      index: i,
      current: t,
      progress: 0,
      duration: t.duration,
      loading: !isInstant,
      bookmarks: [],
      abLoop: null
    })
    syncMiniPlayer(true)
    const bSeq = ++bookmarkLoadSeq
    const bKey = getTrackBookmarkKey(t)
    void window.api
      .listBookmarks(bKey)
      .then((list) => {
        if (bSeq === bookmarkLoadSeq) set({ bookmarks: list })
      })
      .catch(() => undefined)
    const onFail = (): void => set({ playing: false, loading: false })

    if (useCrossfade && get().crossfade > 0 && prevTrack && prevTrack.id !== t.id) {
      // Keep fading-out track pinned in RAM only until crossfade finishes, then free it immediately
      syncPrefetch(queue, i, prevTrack.id)
      crossfadeTo(playableUrl, get().crossfade, onFail, () => {
        prefetchManager.releaseTrack(prevTrack.id)
      })
    } else {
      // Manual track switch uses a click-free 150ms micro-fade on Deck A/B
      if (prevTrack && prevTrack.id !== t.id) syncPrefetch(queue, i, prevTrack.id)
      playImmediate(playableUrl, onFail, () => {
        if (prevTrack && prevTrack.id !== t.id) prefetchManager.releaseTrack(prevTrack.id)
      })
      if (!prevTrack || prevTrack.id === t.id) syncPrefetch(queue, i)
    }
    void ensureWave()
    syncDiscord(true, 0)
    broadcastHostJam(true, 0, 'track_change')

    // AI DJ commentary scheduling (on track intro, every 3/5/8 tracks or on explicit event)
    const s = get()
    if (s.settings.aiDjEnabled) {
      if (djEventOverride) {
        djTracksCounter = 0
        djIntroTimer = setTimeout(() => {
          void triggerDjSpeech({ ...djEventOverride, nextTrack: t, prevTrack: prevTrack ?? undefined })
        }, 550)
      } else {
        djTracksCounter++
        if (djTracksCounter >= s.settings.aiDjFrequency) {
          djTracksCounter = 0
          const isManual = s.manualWaveIds.has(t.id)
          djIntroTimer = setTimeout(() => {
            void triggerDjSpeech({
              event: isManual ? 'manual' : 'track',
              nextTrack: t,
              prevTrack: prevTrack ?? undefined
            })
          }, 700)
        }
      }
    }
  }

  for (const el of decks) {
    el.addEventListener('timeupdate', () => {
      if (!isActiveAudio(el)) return
      const cur = el.currentTime
      const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : get().duration
      set({ progress: cur })
      syncMiniPlayer(false)
      const s = get()
      // A-B Loop between two saved bookmarks
      if (s.abLoop?.active && s.abLoop.endSec > s.abLoop.startSec + 0.25 && cur >= s.abLoop.endSec) {
        el.currentTime = s.abLoop.startSec
        set({ progress: s.abLoop.startSec })
        syncDiscord(true, s.abLoop.startSec)
        return
      }
      // Sleep timer "trackEnd" mode: smooth 10s fade-out before track ends
      if (s.sleepTimer.mode === 'trackEnd' && isFinite(dur) && dur > 12) {
        const left = dur - cur
        if (left <= 10) setSleepFadeMultiplier(Math.max(0, left / 10))
        else setSleepFadeMultiplier(1)
      }
      // Guarantee next track starts preloading at least 15s before current track ends so crossfade never stalls
      if (s.playing && isFinite(dur) && dur > 20 && dur - cur <= 16 && !s.abLoop?.active) {
        const nextCandidate = s.queue[s.index + 1] ?? (s.repeat === 'all' ? s.queue[0] : undefined)
        if (nextCandidate) prefetchManager.ensureTrackReady(nextCandidate)
      }
      if (
        s.crossfade > 0 &&
        !crossfading &&
        !s.abLoop?.active &&
        s.playing &&
        s.repeat !== 'one' &&
        s.sleepTimer.mode !== 'trackEnd' &&
        dur > s.crossfade * 2 + 2 &&
        dur - cur <= s.crossfade
      ) {
        const hasNext = s.waveMode || s.repeat === 'all' || s.shuffle || s.index + 1 < s.queue.length
        if (hasNext) {
          crossfading = true
          void s.next(true, true)
        }
      }
    })
    el.addEventListener('durationchange', () => {
      if (isActiveAudio(el) && isFinite(el.duration)) {
        set({ duration: el.duration })
        syncMiniPlayer(true)
        // Avoid falsely overriding Discord with playing=false before the audio element emits 'playing'
        if (!el.paused || get().playing) {
          syncDiscord(true)
        }
      }
    })
    el.addEventListener('loadedmetadata', () => {
      if (!isActiveAudio(el) || !pendingGuestSeek) return
      const cur = get().current
      if (!cur || cur.id !== pendingGuestSeek.trackId) return
      const p = pendingGuestSeek
      pendingGuestSeek = null
      applyingRemoteJam = true
      try {
        const elapsed = p.playing ? Math.min(8, Math.max(0, (Date.now() - p.sentAt) / 1000)) : 0
        const target = p.positionSec + elapsed
        const maxDur = isFinite(el.duration) && el.duration > 1 ? el.duration - 0.5 : target
        el.currentTime = Math.max(0, Math.min(target, maxDur))
        set({ progress: el.currentTime })
        if (p.playing) void el.play().catch(() => undefined)
        else el.pause()
      } finally {
        setTimeout(() => {
          applyingRemoteJam = false
        }, 250)
      }
    })
    el.addEventListener('playing', () => {
      if (isActiveAudio(el)) {
        set({ playing: true, loading: false })
        syncMiniPlayer(true)
        syncDiscord(true)
        broadcastHostJam(true, undefined, 'play')
      }
    })
    el.addEventListener('pause', () => {
      if (isActiveAudio(el)) {
        // Ignore transient pause event fired while a new track is still loading at 0:00
        if (get().loading && el.currentTime < 0.05) return
        set({ playing: false })
        syncMiniPlayer(true)
        syncDiscord(false)
        broadcastHostJam(false, undefined, 'pause')
      }
    })
    el.addEventListener('waiting', () => {
      if (isActiveAudio(el)) {
        set({ loading: true })
        syncMiniPlayer(true)
      }
    })
    el.addEventListener('ended', () => {
      if (!isActiveAudio(el)) return
      const loop = get().abLoop
      if (loop?.active && loop.endSec > loop.startSec + 0.25) {
        el.currentTime = loop.startSec
        set({ progress: loop.startSec })
        void el.play().catch(() => undefined)
        syncDiscord(true, loop.startSec)
        return
      }
      if (get().sleepTimer.mode === 'trackEnd') {
        clearInterval(sleepInterval)
        el.pause()
        setSleepFadeMultiplier(1)
        set({ playing: false, sleepTimer: { mode: 'off' } })
        get().notify('Таймер сна: воспроизведение остановлено')
        return
      }
      if (!crossfading) void get().next(true, false)
    })
    el.addEventListener('error', () => {
      if (!isActiveAudio(el) || !get().current) return
      get().notify('Не удалось воспроизвести трек — пропускаю')
      recorded = true
      setTimeout(() => void get().next(true, false), 600)
    })
  }

  const handleRemoteJamSync = (
    msg: Pick<JamSyncPayload, 'track' | 'positionSec' | 'playing' | 'sentAt'>,
    isGuestActive: () => boolean
  ): void => {
    const seq = ++jamSyncSeq
    void (async () => {
      if (!isGuestActive()) return
      const el = getActiveAudio()
      if (!msg.track) {
        applyingRemoteJam = true
        el.pause()
        set({ playing: false })
        setTimeout(() => {
          applyingRemoteJam = false
        }, 150)
        return
      }

      const cur = get().current
      const sameTrack = cur && jamTrackKey(cur) === jamTrackKey(msg.track)
      if (sameTrack) {
        applyingRemoteJam = true
        try {
          const latency = msg.playing ? Math.min(3, Math.max(0, (Date.now() - msg.sentAt) / 1000)) : 0
          const target = msg.positionSec + latency
          const maxDur = isFinite(el.duration) && el.duration > 1 ? el.duration - 0.5 : target
          const clamped = Math.max(0, Math.min(target, maxDur))
          if (Math.abs(el.currentTime - clamped) > 1.2) {
            el.currentTime = clamped
            set({ progress: clamped })
          }
          if (msg.playing && el.paused) {
            ensureAudioCtx()
            await el.play().catch(() => undefined)
          } else if (!msg.playing && !el.paused) {
            el.pause()
          }
        } finally {
          setTimeout(() => {
            applyingRemoteJam = false
          }, 200)
        }
        return
      }

      // Resolve host's track via guest's own available engine (Local / Yandex / Spotify / SoundCloud / Deezer / yt-dlp)
      const resolved = await window.api.resolveJamTrack(msg.track)
      if (seq !== jamSyncSeq || !isGuestActive()) return
      if (!resolved) {
        get().notify(`Jam: не удалось найти «${msg.track.artist} — ${msg.track.title}»`)
        return
      }
      applyingRemoteJam = true
      pendingGuestSeek = {
        trackId: resolved.id,
        positionSec: msg.positionSec,
        sentAt: msg.sentAt,
        playing: msg.playing
      }
      waveGenSeq++
      set({ waveMode: false })
      ensureAudioCtx()
      playAt([resolved], 0, false)
      setTimeout(() => {
        applyingRemoteJam = false
      }, 300)
    })()
  }

  jamManager.onRemoteSync((msg: JamSyncPayload) =>
    handleRemoteJamSync(msg, () => get().jam.role === 'guest')
  )
  socialManager.onRemoteSync((msg: CloudJamSyncPayload) =>
    handleRemoteJamSync(msg, () => get().social.cloudJam.role === 'guest')
  )

  const volume = load('volume', 0.8)
  setMasterVolume(volume)
  const rawEq = load<number[]>('eq', [])
  const eq = rawEq.length === 10 ? rawEq : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  setEqGains(eq)
  const crossfade = load('crossfade', 4)
  const sinkId = load('sinkId', '')
  if (sinkId) void setAudioOutputDevice(sinkId)
  const savedEffects = load<AudioEffectsState>('audioEffects', DEFAULT_AUDIO_EFFECTS)
  const audioEffects: AudioEffectsState = {
    slowedReverb: Boolean(savedEffects?.slowedReverb),
    nightcore: Boolean(savedEffects?.nightcore && !savedEffects?.slowedReverb),
    audio8d: Boolean(savedEffects?.audio8d)
  }
  setAudioEffects(audioEffects)

  return {
    view: 'home',
    queue: [],
    index: -1,
    current: null,
    playing: false,
    loading: false,
    progress: 0,
    duration: 0,
    volume,
    crossfade,
    repeat: load<Repeat>('repeat', 'off'),
    shuffle: load('shuffle', false),
    waveMode: false,
    waveSource: load<WaveSource>('waveSource', 'auto'),
    activeVibe: '',
    wavePrompt: null,
    wavePromptBusy: false,
    blendFriend: null,
    activeReactions: [],
    waveBlacklist: [],
    dislikePrompt: null,
    manualWaveIds: new Set(),
    djSpeaking: false,
    djCaption: '',
    prefetchInfo: prefetchManager.getInfo(),
    sleepTimer: { mode: 'off' },
    sinkId,
    lyricsOpen: false,
    compact: false,
    miniOpen: false,
    ambient: ['rgba(29, 185, 84, 0.45)', 'rgba(0, 245, 212, 0.32)'],
    liked: new Set(),
    cached: new Set(),
    offlineKeys: new Set(),
    offlineTracks: [],
    offlineCacheStats: { trackCount: 0, totalBytes: 0, totalMb: 0, cachePath: '' },
    downloading: new Set(),
    fallbacks: {},
    settings: {
      crossSyncLikes: false,
      yandexQuality: '320',
      superWaveMix: { yandex: 35, spotify: 30, soundcloud: 20, local: 15 },
      minimizeToTray: true,
      aiDjEnabled: false,
      aiDjFrequency: 3,
      aiDjVoice: 'male',
      aiDjLlmProvider: 'auto',
      aiDjApiKey: '',
      discordRpcEnabled: true,
      autoGainEnabled: true,
      autoGainLevel: 'standard',
      discoveryMode: 'balanced',
      waveTimeAdapt: true
    },
    downloadProgress: null,
    transferProgress: null,
    localPlaylists: [],
    spotify: { connected: false },
    spotifyBusy: false,
    spotifyPlaylists: [],
    yandex: { connected: false },
    yandexBusy: false,
    yandexPlaylists: [],
    soundcloud: { connected: false },
    soundcloudBusy: false,
    soundcloudPlaylists: [],
    social: socialManager.getState(),
    friendsOpen: false,
    authModalOpen: false,
    unlockModalOpen: false,
    discordStatus: { enabled: true, connected: false },
    updateStatus: { state: 'idle', currentVersion: '1.4.0' },
    updateDismissed: false,
    jam: jamManager.getState(),
    jamOpen: false,
    audioEffects,
    bookmarks: [],
    abLoop: null,
    eq,
    toast: '',

    setView: (view) => set({ view, lyricsOpen: false }),

    addBookmark: async (timestampSec, label) => {
      const cur = get().current
      if (!cur) return null
      const key = getTrackBookmarkKey(cur)
      const created = await window.api.addBookmark(key, timestampSec, label)
      void socialManager.pushBookmarkToCloud(created)
      const updated = await window.api.listBookmarks(key)
      if (get().current && getTrackBookmarkKey(get().current!) === key) {
        set({ bookmarks: updated })
      }
      get().notify(created.label ? `Метка сохранена: «${created.label}»` : 'Метка-таймкод сохранена')
      return created
    },

    deleteBookmark: async (id) => {
      const victim = get().bookmarks.find((b) => b.id === id)
      await window.api.deleteBookmark(id)
      if (victim) void socialManager.deleteBookmarkFromCloud(victim)
      set((s) => {
        const nextBookmarks = s.bookmarks.filter((b) => b.id !== id)
        const nextLoop = s.abLoop && (s.abLoop.startId === id || s.abLoop.endId === id) ? null : s.abLoop
        return { bookmarks: nextBookmarks, abLoop: nextLoop }
      })
      get().notify('Закладка удалена')
    },

    setAbLoop: (a, b) => {
      const [first, second] = a.timestampSec <= b.timestampSec ? [a, b] : [b, a]
      if (second.timestampSec - first.timestampSec < 0.3) {
        get().notify('Выберите две закладки на разном времени для A-B Loop')
        return
      }
      const next: AbLoopState = {
        startId: first.id,
        endId: second.id,
        startSec: first.timestampSec,
        endSec: second.timestampSec,
        active: true
      }
      set({ abLoop: next })
      const el = getActiveAudio()
      if (el.currentTime < next.startSec || el.currentTime >= next.endSec) {
        el.currentTime = next.startSec
        set({ progress: next.startSec })
        syncDiscord(undefined, next.startSec)
      }
      const fmtSec = (v: number): string => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`
      get().notify(`A-B Loop включён: ${fmtSec(next.startSec)} → ${fmtSec(next.endSec)}`)
    },

    clearAbLoop: () => {
      set({ abLoop: null })
      get().notify('A-B Loop выключен')
    },

    setAudioEffect: (key, enabled) => {
      const cur = get().audioEffects
      const next: AudioEffectsState = {
        ...cur,
        [key]: enabled
      }
      if (key === 'slowedReverb' && enabled) next.nightcore = false
      if (key === 'nightcore' && enabled) next.slowedReverb = false
      setAudioEffects(next)
      save('audioEffects', next)
      set({ audioEffects: next })
    },

    resetAudioEffects: () => {
      const next: AudioEffectsState = { ...DEFAULT_AUDIO_EFFECTS }
      setAudioEffects(next)
      save('audioEffects', next)
      set({ audioEffects: next })
      get().notify('Аудио-эффекты сброшены (Обычный режим)')
    },

    toggleJamPanel: () => set((s) => ({ jamOpen: !s.jamOpen })),

    createJamRoom: (nickname) => {
      const s = get()
      const fallbackName = s.yandex.profile?.name || s.spotify.profile?.name || 'Хост'
      jamManager.createRoom(nickname?.trim() || fallbackName)
    },

    joinJamRoom: (code, nickname) => {
      const s = get()
      const fallbackName = s.yandex.profile?.name || s.spotify.profile?.name || 'Гость'
      jamManager.joinRoom(code, nickname?.trim() || fallbackName)
    },

    leaveJamRoom: () => {
      pendingGuestSeek = null
      jamManager.leave()
    },

    checkUpdates: async () => {
      set({ updateDismissed: false })
      const st = await window.api.checkUpdates()
      set({ updateStatus: st })
      if (st.state === 'not-available') {
        get().notify(`Установлена актуальная версия v${st.currentVersion}`)
      } else if (st.state === 'available' && st.latestVersion) {
        get().notify(`Доступно обновление v${st.latestVersion}`)
      }
    },

    downloadUpdate: async () => {
      const st = await window.api.downloadUpdate()
      set({ updateStatus: st })
      if (st.state === 'downloaded') {
        get().notify(`Обновление v${st.latestVersion ?? ''} скачано`)
      } else if (st.state === 'error' && st.error) {
        get().notify(st.error)
      }
    },

    installUpdate: async () => {
      await window.api.installUpdate()
    },

    dismissUpdateBanner: () => set({ updateDismissed: true }),

    refreshPlaylists: async () => {
      const { spotify, yandex, soundcloud } = get()
      const [localPlaylists, spotifyPlaylists, yandexPlaylists, soundcloudPlaylists] = await Promise.all([
        window.api.localPlaylists(),
        spotify.connected ? window.api.spotifyPlaylists().catch(() => []) : Promise.resolve([]),
        yandex.connected ? window.api.yandexPlaylists().catch(() => []) : Promise.resolve([]),
        soundcloud.connected ? window.api.soundcloudPlaylists().catch(() => []) : Promise.resolve([])
      ])
      set({ localPlaylists, spotifyPlaylists, yandexPlaylists, soundcloudPlaylists })
    },

    updateSettings: async (patch) => {
      const next = await window.api.updateSettings(patch)
      set({ settings: next })
      if (patch.autoGainEnabled !== undefined || patch.autoGainLevel !== undefined) {
        setAutoGainConfig(next.autoGainEnabled, next.autoGainLevel)
      }
      if (patch.discordRpcEnabled) {
        setTimeout(() => syncDiscord(), 600)
      }
    },

    downloadPlaylistOffline: async (tracks, title, quality) => {
      if (!tracks.length) return
      const q = quality ?? get().settings.yandexQuality
      set({ downloadProgress: { title, done: 0, total: tracks.length, failed: 0 } })
      get().notify(`Скачиваю «${title}» для офлайна (${q} кбит/с)…`)
      try {
        const res = await window.api.downloadPlaylist(tracks, title, q)
        await get().refreshOfflineCache()
        set({ downloadProgress: res })
        get().notify(
          res.cancelled
            ? `Скачивание отменено (${res.done}/${res.total})`
            : `Сохранено для офлайна: ${res.done - res.failed} из ${res.total}`
        )
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка офлайн-скачивания')
        set({ downloadProgress: null })
      }
    },

    downloadSharedPlaylistOffline: async (title, tracks) => {
      if (!tracks.length) return
      get().notify(`Подготавливаю «${title}» для офлайн-скачивания…`)
      const resolved: Track[] = []
      for (const st of tracks) {
        const found = await window.api
          .resolveJamTrack({
            title: st.title,
            artist: st.artist,
            duration: st.duration,
            cover: st.coverUrl || undefined,
            spotifyId: st.sourceIds?.spotifyId || undefined,
            source: (st.sourceIds?.source as Track['source']) || undefined,
            ref: st.sourceIds?.ref || undefined
          })
          .catch(() => null)
        if (found) resolved.push(found)
      }
      if (!resolved.length) {
        get().notify('Не удалось сопоставить треки общего плейлиста для скачивания')
        return
      }
      await get().downloadPlaylistOffline(resolved, title)
    },

    cancelDownloadPlaylist: async () => {
      await window.api.cancelDownloadPlaylist()
    },

    refreshOfflineCache: async () => {
      const [f, offlineTracks, offlineCacheStats] = await Promise.all([
        window.api.flags(),
        window.api.listOfflineTracks(),
        window.api.getOfflineCacheStats()
      ])
      set({
        liked: new Set(f.liked),
        cached: new Set(f.cached),
        offlineKeys: new Set(f.offlineKeys),
        offlineTracks,
        offlineCacheStats
      })
    },

    deleteOfflineTrack: async (trackKeyOrId) => {
      const ok = await window.api.deleteOfflineTrack(trackKeyOrId)
      if (ok) {
        await get().refreshOfflineCache()
        get().notify('Трек удалён из офлайн-кэша')
      }
    },

    clearOfflineCache: async () => {
      const stats = await window.api.clearOfflineCache()
      const f = await window.api.flags()
      set({
        cached: new Set(f.cached),
        offlineKeys: new Set(f.offlineKeys),
        offlineTracks: [],
        offlineCacheStats: stats
      })
      get().notify('Офлайн-кэш полностью очищен')
    },

    setAmbient: (ambient) => {
      set({ ambient })
      syncMiniPlayer(true)
    },

    openMiniPlayer: async () => {
      syncMiniPlayer(true)
      await window.api.openMiniPlayer()
      set({ miniOpen: true, compact: false, lyricsOpen: false })
    },

    transferPlaylistTo: async (target, title, tracks) => {
      if (!tracks.length) return
      const label = target === 'spotify' ? 'Spotify' : 'Яндекс Музыку'
      set({ transferProgress: { target, title, done: 0, total: tracks.length, matched: 0 } })
      get().notify(`Переношу «${title}» в ${label}…`)
      try {
        const res = await window.api.transferPlaylist(target, title, tracks)
        await get().refreshPlaylists()
        get().notify(`Перенесено в ${label}: ${res.transferred} из ${res.total} треков`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : `Не удалось перенести в ${label}`)
        set({ transferProgress: null })
      }
    },

    loginSpotify: async () => {
      if (get().spotifyBusy) return
      const soc = get().social
      if (!soc.userId || soc.profile?.tgSubscribed !== true) {
        set({ unlockModalOpen: true })
        get().notify('Войдите в Wave аккаунт и подтвердите подписку на @aidiotq, чтобы подключить Spotify')
        return
      }
      set({ spotifyBusy: true })
      get().notify('Открываю авторизацию Spotify в браузере…')
      try {
        const spotify = await window.api.spotifyLogin()
        set({ spotify })
        void socialManager.pushIntegrationToCloud('spotify')
        void get().refreshPlaylists()
        get().notify(`Вход в Spotify выполнен: ${spotify.profile?.name ?? 'OK'}`)
        // Refresh liked flags after initial background Spotify likes sync finishes
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в Spotify')
      } finally {
        set({ spotifyBusy: false })
      }
    },

    logoutSpotify: async () => {
      await window.api.spotifyLogout()
      void socialManager.removeIntegrationFromCloud('spotify')
      set({ spotify: { connected: false }, spotifyPlaylists: [] })
      get().notify('Вы вышли из Spotify')
    },

    syncSpotifyLikes: async () => {
      if (!get().spotify.connected) return
      get().notify('Синхронизирую «Любимые треки» из Spotify…')
      try {
        const tracks = await window.api.spotifySyncLikes()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из Spotify (учтено в «Моей волне»)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации Spotify')
      }
    },

    loginYandex: async () => {
      if (get().yandexBusy) return
      const soc = get().social
      if (!soc.userId || soc.profile?.tgSubscribed !== true) {
        set({ unlockModalOpen: true })
        get().notify('Войдите в Wave аккаунт и подтвердите подписку на @aidiotq, чтобы подключить Яндекс Музыку')
        return
      }
      set({ yandexBusy: true })
      get().notify('Открываю окно входа Яндекс ID…')
      try {
        const yandex = await window.api.yandexLogin()
        set({ yandex })
        void socialManager.pushIntegrationToCloud('yandex')
        void get().refreshPlaylists()
        get().notify(`Яндекс Музыка подключена: ${yandex.profile?.name ?? 'OK'}`)
        // Refresh liked flags after initial background sync finishes
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в Яндекс Музыку')
      } finally {
        set({ yandexBusy: false })
      }
    },

    logoutYandex: async () => {
      await window.api.yandexLogout()
      void socialManager.removeIntegrationFromCloud('yandex')
      set({ yandex: { connected: false }, yandexPlaylists: [] })
      get().notify('Вы вышли из Яндекс Музыки')
    },

    syncYandexLikes: async () => {
      if (!get().yandex.connected) return
      get().notify('Синхронизирую «Мне нравится» из Яндекс Музыки…')
      try {
        const tracks = await window.api.yandexSyncLikes()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из Яндекса`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации Яндекс Музыки')
      }
    },

    loginSoundCloud: async () => {
      if (get().soundcloudBusy) return
      const soc = get().social
      if (!soc.userId || soc.profile?.tgSubscribed !== true) {
        set({ unlockModalOpen: true })
        get().notify('Войдите в Wave аккаунт и подтвердите подписку на @aidiotq, чтобы подключить SoundCloud')
        return
      }
      set({ soundcloudBusy: true })
      get().notify('Открываю окно входа SoundCloud…')
      try {
        const soundcloud = await window.api.soundcloudLogin()
        set({ soundcloud })
        void socialManager.pushIntegrationToCloud('soundcloud')
        void get().refreshPlaylists()
        get().notify(`SoundCloud подключён: ${soundcloud.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в SoundCloud')
      } finally {
        set({ soundcloudBusy: false })
      }
    },

    loginSoundCloudWithToken: async (token) => {
      if (get().soundcloudBusy) return
      const soc = get().social
      if (!soc.userId || soc.profile?.tgSubscribed !== true) {
        set({ unlockModalOpen: true })
        const msg = 'Войдите в Wave аккаунт и подтвердите подписку на @aidiotq, чтобы подключить SoundCloud'
        get().notify(msg)
        throw new Error(msg)
      }
      set({ soundcloudBusy: true })
      try {
        const soundcloud = await window.api.soundcloudLoginWithToken(token)
        set({ soundcloud })
        void socialManager.pushIntegrationToCloud('soundcloud')
        void get().refreshPlaylists()
        get().notify(`SoundCloud подключён: ${soundcloud.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Не удалось проверить токен SoundCloud'
        get().notify(msg)
        throw new Error(msg)
      } finally {
        set({ soundcloudBusy: false })
      }
    },

    logoutSoundCloud: async () => {
      await window.api.soundcloudLogout()
      void socialManager.removeIntegrationFromCloud('soundcloud')
      set({ soundcloud: { connected: false }, soundcloudPlaylists: [] })
      get().notify('Вы вышли из SoundCloud')
    },

    syncSoundCloudLikes: async () => {
      if (!get().soundcloud.connected) return
      get().notify('Синхронизирую Likes из SoundCloud…')
      try {
        const tracks = await window.api.soundcloudSyncLikes()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из SoundCloud (учтено в «Моей волне»)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации SoundCloud')
      }
    },

    toggleFriendsDrawer: () => set((s) => ({ friendsOpen: !s.friendsOpen })),
    setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
    setUnlockModalOpen: (unlockModalOpen) => set({ unlockModalOpen }),
    refreshWaveProfile: async () => {
      const prof = await socialManager.refreshMyProfile()
      return Boolean(prof?.tgSubscribed)
    },
    waveSignIn: async (email, password) => {
      await socialManager.signIn(email, password)
      set({ authModalOpen: false })
    },
    waveSignUp: async (email, password, username) => {
      await socialManager.signUp(email, password, username)
      set({ authModalOpen: false })
    },
    waveSignOut: async () => {
      await socialManager.signOut()
      set({ friendsOpen: false })
    },
    updateWaveProfile: async (patch) => {
      await socialManager.updateProfile(patch)
    },
    sendFriendRequest: async (userId) => {
      await socialManager.sendFriendRequest(userId)
    },
    acceptFriendRequest: async (friendshipId) => {
      await socialManager.acceptFriendRequest(friendshipId)
    },
    removeFriendship: async (friendshipId) => {
      await socialManager.removeFriendship(friendshipId)
    },
    requestJoinFriendJam: async (friend) => {
      await socialManager.requestJoinFriendJam(friend)
    },
    approveJamRequest: async (req) => {
      await socialManager.approveJamRequest(req)
    },
    declineJamRequest: async (req) => {
      await socialManager.declineJamRequest(req)
    },
    kickCloudJamGuest: async (guestId) => {
      await socialManager.kickGuest(guestId)
    },
    closeCloudJam: async () => {
      await socialManager.closeHostJam()
    },
    leaveCloudJam: async () => {
      pendingGuestSeek = null
      await socialManager.leaveCloudJam(true)
    },

    init: async () => {
      const [
        f,
        localPlaylists,
        spotify,
        yandex,
        soundcloud,
        settings,
        discordStatus,
        updateStatus,
        waveBlacklist,
        offlineTracks,
        offlineCacheStats
      ] = await Promise.all([
        window.api.flags(),
        window.api.localPlaylists(),
        window.api.spotifyStatus(),
        window.api.yandexStatus(),
        window.api.soundcloudStatus(),
        window.api.getSettings(),
        window.api.discordStatus(),
        window.api.getUpdateStatus(),
        window.api.listWaveBlacklist(),
        window.api.listOfflineTracks(),
        window.api.getOfflineCacheStats()
      ])
      set({
        liked: new Set(f.liked),
        cached: new Set(f.cached),
        offlineKeys: new Set(f.offlineKeys),
        offlineTracks,
        offlineCacheStats,
        localPlaylists,
        spotify,
        yandex,
        soundcloud,
        settings,
        discordStatus,
        updateStatus,
        waveBlacklist
      })
      setAutoGainConfig(settings.autoGainEnabled, settings.autoGainLevel)
      void get().refreshPlaylists()
      void socialManager.init()
      syncMiniPlayer(true)
      window.api.onMiniOpen((miniOpen) => {
        set({ miniOpen })
        if (miniOpen) syncMiniPlayer(true)
      })
      window.api.onMiniCommand((cmd) => {
        const s = get()
        if (cmd.type === 'toggle') s.toggle()
        else if (cmd.type === 'next') void s.next(false)
        else if (cmd.type === 'prev') s.prev()
        else if (cmd.type === 'seek') s.seek(cmd.sec)
        else if (cmd.type === 'toggleLike' && s.current) void s.toggleLike(s.current)
      })
      window.api.onDiscordStatus((discordStatus) => set({ discordStatus }))
      window.api.onUpdateStatus((updateStatus) => {
        set((st) => ({
          updateStatus,
          updateDismissed: updateStatus.state === 'available' ? false : st.updateDismissed
        }))
      })
      window.api.onSpotifyAuth((s) => {
        set({ spotify: s })
        void get().refreshPlaylists()
      })
      window.api.onYandexAuth((s) => {
        set({ yandex: s })
        void get().refreshPlaylists()
      })
      window.api.onSoundCloudAuth((s) => {
        set({ soundcloud: s })
        void get().refreshPlaylists()
      })
      window.api.onFallback((ev) => {
        set((st) => ({ fallbacks: { ...st.fallbacks, [ev.trackId]: ev } }))
      })
      window.api.onDownloadProgress((p) => {
        set({ downloadProgress: p })
        if (p.done > 0) {
          void get().refreshOfflineCache()
        }
      })
      window.api.onTransferProgress((p) => set({ transferProgress: p }))
      window.api.onMedia((c) => {
        const s = get()
        if (c === 'play-pause') s.toggle()
        else if (c === 'next') void s.next(false)
        else if (c === 'prev') s.prev()
        else if (c === 'stop') {
          const el = getActiveAudio()
          el.pause()
          el.currentTime = 0
        }
      })
    },

    playList: (tracks, i, wave = false) => {
      void report(false)
      waveGenSeq++
      set({ waveMode: wave })
      playAt(tracks, i, false)
    },

    jumpInQueue: (targetIndex) => {
      const s = get()
      if (targetIndex < 0 || targetIndex >= s.queue.length) return
      if (targetIndex === s.index) {
        s.toggle()
        return
      }
      void report(false)
      playAt(s.queue, targetIndex, false)
    },

    setWaveSource: (waveSource) => {
      save('waveSource', waveSource)
      set({ waveSource })
    },

    setDiscoveryMode: async (mode) => {
      await get().updateSettings({ discoveryMode: mode })
      const labels: Record<DiscoveryMode, string> = {
        familiar: 'Любимое (80/20)',
        balanced: 'Баланс (50/50)',
        discovery: 'Открытия (15/85)'
      }
      get().notify(`Режим волны: ${labels[mode]}`)
      const s = get()
      if (s.waveMode && s.index >= 0) {
        void regenerateWaveTail(s.index)
      }
    },

    toggleWaveTimeAdapt: async () => {
      const next = !get().settings.waveTimeAdapt
      await get().updateSettings({ waveTimeAdapt: next })
      get().notify(next ? 'Адаптация под время суток включена' : 'Адаптация под время суток отключена')
      const s = get()
      if (s.waveMode && s.index >= 0 && !s.wavePrompt) {
        void regenerateWaveTail(s.index)
      }
    },

    applyWavePrompt: async (promptText) => {
      const clean = promptText.trim()
      if (!clean || get().wavePromptBusy) return
      set({ wavePromptBusy: true })
      try {
        const profile = await window.api.parseWavePrompt(clean)
        set({ wavePrompt: profile, activeVibe: '' })
        const s = get()
        const seq = ++waveGenSeq
        const historyHead = s.waveMode && s.index >= 0 ? s.queue.slice(0, s.index + 1) : []
        const keptManual =
          s.waveMode && s.index >= 0 ? s.queue.slice(s.index + 1).filter((t) => s.manualWaveIds.has(t.id)) : []
        const preserved = [...historyHead, ...keptManual]
        const fresh = await window.api.waveNext(
          WAVE_BATCH_SIZE,
          preserved.map((t) => t.id),
          s.waveSource,
          s.settings.superWaveMix,
          buildWaveOptions(preserved, { promptProfile: profile, timeAdapt: false })
        )
        if (seq !== waveGenSeq) return
        if (!fresh.length) {
          get().notify('Не удалось подобрать треки под этот запрос — попробуйте переформулировать')
          return
        }
        if (s.waveMode && s.index >= 0) {
          // Smoothly rebuild unplayed tail while preserving history, current track, and manual tracks
          const merged = [...preserved, ...fresh]
          set({ queue: merged })
          syncPrefetch(merged, s.index)
          get().notify(`Волна настроена: «${profile.mood_label}» (${profile.via === 'llm' ? 'AI' : 'Локальный'})`)
        } else {
          void report(false)
          set({ waveMode: true, queue: fresh })
          playAt(fresh, 0, false, { event: 'vibe', vibeLabel: profile.mood_label })
          get().notify(`Волна запущена: «${profile.mood_label}»`)
        }
      } finally {
        set({ wavePromptBusy: false })
      }
    },

    clearWavePrompt: async () => {
      set({ wavePrompt: null })
      get().notify('Текстовый фильтр волны сброшен')
      const s = get()
      if (s.waveMode && s.index >= 0) {
        void regenerateWaveTail(s.index)
      }
    },

    startFriendBlend: async (friend) => {
      const s = get()
      if (!s.social.myTaste) {
        await socialManager.syncMyTasteSummary()
      }
      let friendTaste = get().social.friendTasteMap[friend.id]
      if (!friendTaste) {
        await socialManager.refreshFriendTastes()
        friendTaste = get().social.friendTasteMap[friend.id]
      }
      const compat = computeTasteCompatibility(get().social.myTaste, friendTaste)
      const blend: BlendFriendProfile = {
        userId: friend.id,
        username: friend.username,
        avatarUrl: friend.avatarUrl,
        topArtists: friendTaste?.topArtists ?? [],
        topGenres: friendTaste?.topGenres ?? [],
        compatibilityPercent: compat?.percent
      }
      set({ blendFriend: blend, wavePrompt: null, activeVibe: '', view: 'wave', friendsOpen: false })
      get().notify(`Запускаю Общий микс (Blend) с @${friend.username}…`)

      const seq = ++waveGenSeq
      const fresh = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        [],
        get().waveSource,
        get().settings.superWaveMix,
        buildWaveOptions([], { blendFriend: blend, promptProfile: null, timeAdapt: false })
      )
      if (seq !== waveGenSeq) return
      if (!fresh.length) {
        get().notify('Недостаточно данных о вкусах для Blend — поставьте несколько лайков')
        return
      }
      void report(false)
      set({ waveMode: true, queue: fresh })
      playAt(fresh, 0, false, { event: 'vibe', vibeLabel: `Общий микс с @${friend.username}` })
    },

    clearFriendBlend: async () => {
      set({ blendFriend: null })
      get().notify('Режим Blend отключён')
      const s = get()
      if (s.waveMode && s.index >= 0) {
        void regenerateWaveTail(s.index)
      }
    },

    setJamAllowGuestQueue: (allow) => {
      socialManager.setAllowGuestQueue(allow)
      get().notify(allow ? 'Гости могут предлагать треки в очередь' : 'Добавление треков гостями отключено')
    },

    suggestTrackToJamQueue: async (track) => {
      const meta = trackToJamMeta(track)
      if (!meta) return
      await socialManager.suggestTrackToJamQueue(meta)
    },

    sendJamReaction: (emoji) => {
      socialManager.sendJamReaction(emoji)
    },

    createSharedPlaylist: async (title, friendIds) => {
      return socialManager.createSharedPlaylist(title, friendIds)
    },

    deleteSharedPlaylist: async (playlistId) => {
      await socialManager.deleteSharedPlaylist(playlistId)
    },

    addTrackToSharedPlaylist: async (playlistId, track) => {
      await socialManager.addTrackToSharedPlaylist(playlistId, track)
    },

    removeTrackFromSharedPlaylist: async (trackRowId) => {
      await socialManager.removeTrackFromSharedPlaylist(trackRowId)
    },

    playSharedPlaylist: async (tracks, startIndex) => {
      const target = tracks[startIndex]
      if (!target) return
      get().notify(`Подбираю «${target.title}» через ваш аудиодвижок…`)
      const toMeta = (st: SharedPlaylistTrack) => ({
        title: st.title,
        artist: st.artist,
        duration: st.duration,
        cover: st.coverUrl || undefined,
        spotifyId: st.sourceIds?.spotifyId || undefined,
        source: (st.sourceIds?.source as Track['source']) || undefined,
        ref: st.sourceIds?.ref || undefined
      })
      const first = await window.api.resolveJamTrack(toMeta(target))
      if (!first) {
        get().notify(`Не удалось найти аудиопоток для «${target.artist} — ${target.title}»`)
        return
      }
      void report(false)
      waveGenSeq++
      set({ waveMode: false })
      playAt([first], 0, false)

      // Resolve remaining shared playlist tracks in background in playback order so playback continues smoothly
      const tail = [...tracks.slice(startIndex + 1), ...tracks.slice(0, startIndex)]
      const startTrackId = first.id
      void (async () => {
        const resolvedTail: Track[] = []
        for (const item of tail.slice(0, 30)) {
          const r = await window.api.resolveJamTrack(toMeta(item)).catch(() => null)
          if (r && r.id !== startTrackId) resolvedTail.push(r)
        }
        const cur = get()
        if (resolvedTail.length && !cur.waveMode && cur.current?.id === startTrackId) {
          const merged = [first, ...resolvedTail]
          set({ queue: merged, index: 0 })
          syncPrefetch(merged, 0)
        }
      })()
    },

    refreshBlacklist: async () => {
      const waveBlacklist = await window.api.listWaveBlacklist()
      set({ waveBlacklist })
    },

    removeFromBlacklist: async (id) => {
      await window.api.removeWaveBlacklist(id)
      const waveBlacklist = await window.api.listWaveBlacklist()
      set({ waveBlacklist })
      get().notify('Удалено из чёрного списка волны')
    },

    dismissDislikePrompt: () => {
      clearTimeout(dislikePromptTimer)
      set({ dislikePrompt: null })
    },

    dislikeTrack: async (t) => {
      await window.api.upsert([t])
      const entry = await window.api.addWaveBlacklist('track', t.id, `${t.artist} — ${t.title}`)
      await window.api.record(t.id, 0, t.duration || 0, 'dislike')
      const waveBlacklist = await window.api.listWaveBlacklist()
      const s = get()
      const isCurrent = s.current?.id === t.id

      // Remove future occurrences of this track from queue
      if (s.queue.length > 0 && !isCurrent) {
        const keptBefore = s.queue.slice(0, s.index + 1)
        const keptAfter = s.queue.slice(s.index + 1).filter((x) => x.id !== t.id)
        const nextQueue = [...keptBefore, ...keptAfter]
        set({ queue: nextQueue, waveBlacklist })
        syncPrefetch(nextQueue, s.index)
      } else {
        set({ waveBlacklist })
      }

      clearTimeout(dislikePromptTimer)
      set({ dislikePrompt: { track: t, trackEntryId: entry.id } })
      dislikePromptTimer = setTimeout(() => set({ dislikePrompt: null }), 8500)

      if (isCurrent) {
        recorded = true // already recorded as dislike
        await get().next(false, false)
        const after = get()
        if (after.waveMode && after.index >= 0) {
          void regenerateWaveTail(after.index, [t.id])
        }
      }
    },

    blacklistDislikedArtist: async () => {
      const dp = get().dislikePrompt
      if (!dp) return
      clearTimeout(dislikePromptTimer)
      const primaryArtist =
        dp.track.artist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)[0]?.trim() || dp.track.artist.trim()
      if (primaryArtist) {
        await window.api.addWaveBlacklist('artist', primaryArtist.toLowerCase(), primaryArtist)
      }
      const waveBlacklist = await window.api.listWaveBlacklist()
      const s = get()
      const lowerArtist = primaryArtist.toLowerCase()
      const keptBefore = s.queue.slice(0, s.index + 1)
      const keptAfter = s.queue
        .slice(s.index + 1)
        .filter((x) => !x.artist.toLowerCase().includes(lowerArtist))
      set({ queue: [...keptBefore, ...keptAfter], waveBlacklist, dislikePrompt: null })
      if (s.waveMode && s.index >= 0) {
        void regenerateWaveTail(s.index)
      }
      get().notify(`Артист «${primaryArtist}» добавлен в чёрный список волны`)
    },

    undoDislikeTrack: async () => {
      const dp = get().dislikePrompt
      if (!dp) return
      clearTimeout(dislikePromptTimer)
      await window.api.removeWaveBlacklist(dp.trackEntryId)
      const waveBlacklist = await window.api.listWaveBlacklist()
      set({ waveBlacklist, dislikePrompt: null })
      get().notify('Дизлайк отменён')
    },

    toggleAiDj: async () => {
      const next = !get().settings.aiDjEnabled
      await get().updateSettings({ aiDjEnabled: next })
      if (!next) {
        clearTimeout(djIntroTimer)
        stopDjVoice()
        set({ djSpeaking: false, djCaption: '' })
        get().notify('AI DJ выключен')
        return
      }
      djTracksCounter = 0
      get().notify('AI DJ в эфире!')
      const cur = get().current
      if (cur) {
        void triggerDjSpeech({ event: 'intro', nextTrack: cur })
      } else {
        await get().startWave()
      }
    },

    changeWaveVibe: async () => {
      vibeCursor = (vibeCursor + 1) % WAVE_VIBES.length
      const vibe = WAVE_VIBES[vibeCursor]
      set({ activeVibe: vibe, wavePrompt: null })
      get().notify(`Меняю вайб: ${vibe}…`)
      const s = get()
      const seq = ++waveGenSeq
      const historyHead = s.waveMode && s.index >= 0 ? s.queue.slice(0, s.index + 1) : []
      const exclude = historyHead.map((t) => t.id)
      const fresh = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        exclude,
        s.waveSource,
        s.settings.superWaveMix,
        buildWaveOptions(historyHead, { vibe, promptProfile: null, timeAdapt: false })
      )
      if (seq !== waveGenSeq || !fresh.length) return
      void report(false)
      const nextQueue = [...historyHead, ...fresh]
      const targetIdx = historyHead.length
      set({ waveMode: true, queue: nextQueue })
      playAt(nextQueue, targetIdx, false, { event: 'vibe', vibeLabel: vibe })
    },

    addToWaveFlow: async (t) => {
      await window.api.upsert([t])
      const s = get()
      const manual = new Set(s.manualWaveIds).add(t.id)
      if (!s.queue.length || s.index < 0) {
        set({ waveMode: true, manualWaveIds: manual })
        playAt([t], 0, false)
        get().notify('Трек добавлен в поток «Моей волны»')
        return
      }
      // Insert right after current track (or at the end of contiguous manually added block) without resetting history
      let insertPos = s.index + 1
      while (insertPos < s.queue.length && s.manualWaveIds.has(s.queue[insertPos].id)) {
        insertPos++
      }
      const nextQueue = [...s.queue.slice(0, insertPos), t, ...s.queue.slice(insertPos)]
      set({ queue: nextQueue, waveMode: true, manualWaveIds: manual })
      syncPrefetch(nextQueue, s.index)
      void ensureWave()
      get().notify('Трек добавлен в поток «Моей волны»')
    },

    tuneWaveByTrack: async (t) => {
      await window.api.upsert([t])
      const s = get()
      const manual = new Set(s.manualWaveIds).add(t.id)
      const seq = ++waveGenSeq

      let baseQueue: Track[]
      let trackIdx: number
      if (!s.queue.length || s.index < 0) {
        baseQueue = [t]
        trackIdx = 0
        set({ waveMode: true, manualWaveIds: manual, activeVibe: `По треку «${t.title}»` })
        playAt(baseQueue, 0, false, { event: 'tuned' })
      } else {
        // Keep history up to current track, insert seed track right next, drop old stale tail
        const head = s.queue.slice(0, s.index + 1)
        baseQueue = [...head, t]
        trackIdx = head.length
        set({ queue: baseQueue, waveMode: true, manualWaveIds: manual, activeVibe: `По треку «${t.title}»` })
        syncPrefetch(baseQueue, s.index)
      }

      get().notify(`Трек добавлен в поток «Моей волны» — настраиваю волну под «${t.title}»`)

      waveLoading = true
      try {
        const exclude = baseQueue.map((x) => x.id)
        const fresh = await window.api.waveNext(
          WAVE_BATCH_SIZE,
          exclude,
          s.waveSource,
          s.settings.superWaveMix,
          buildWaveOptions(baseQueue, { seedTrack: t, anchorTrack: t, promptProfile: null, timeAdapt: false })
        )
        if (seq !== waveGenSeq) return
        const cur = get()
        // Keep current queue up to inserted track + append freshly tuned tail
        const keepEnd = Math.max(cur.index + 1, trackIdx + 1)
        const merged = [...cur.queue.slice(0, keepEnd), ...fresh]
        set({ queue: merged })
        syncPrefetch(merged, cur.index)
        if (cur.settings.aiDjEnabled && cur.index !== trackIdx) {
          void triggerDjSpeech({ event: 'tuned', nextTrack: t, prevTrack: cur.current ?? undefined })
        }
      } finally {
        waveLoading = false
      }
    },

    setSleepTimer: (preset) => {
      clearInterval(sleepInterval)
      setSleepFadeMultiplier(1)
      if (preset === 'off') {
        set({ sleepTimer: { mode: 'off' } })
        get().notify('Таймер сна отключён')
        return
      }
      if (preset === 'trackEnd') {
        set({ sleepTimer: { mode: 'trackEnd' } })
        get().notify('Таймер сна: остановка в конце трека')
        return
      }
      const endsAt = Date.now() + preset * 60 * 1000
      set({ sleepTimer: { mode: 'minutes', endsAt, remainingSec: preset * 60 } })
      get().notify(`Таймер сна установлен на ${preset} мин`)

      sleepInterval = setInterval(() => {
        const leftMs = endsAt - Date.now()
        const leftSec = Math.max(0, Math.ceil(leftMs / 1000))
        if (leftMs <= 0) {
          clearInterval(sleepInterval)
          getActiveAudio().pause()
          setSleepFadeMultiplier(1)
          set({ playing: false, sleepTimer: { mode: 'off' } })
          get().notify('Таймер сна: воспроизведение остановлено')
          return
        }
        // Smooth volume fade-out during the final 10 seconds
        if (leftMs <= 10_000) {
          setSleepFadeMultiplier(Math.max(0, leftMs / 10_000))
        }
        set({ sleepTimer: { mode: 'minutes', endsAt, remainingSec: leftSec } })
      }, 250)
    },

    setOutputDevice: async (id, label) => {
      const ok = await setAudioOutputDevice(id)
      save('sinkId', id)
      set({ sinkId: id })
      get().notify(ok ? `Вывод звука: ${label || 'По умолчанию'}` : 'Не удалось переключить аудиоустройство')
    },

    startWave: async (source) => {
      const effectiveSource = source ?? get().waveSource
      if (source) {
        save('waveSource', source)
        set({ waveSource: source })
      }
      get().notify('Запускаю «Мою волну»…')
      waveGenSeq++
      const first = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        [],
        effectiveSource,
        get().settings.superWaveMix,
        buildWaveOptions([], { anchorTrack: get().current })
      )
      if (!first.length) {
        get().notify('Нет треков для волны — проверьте подключение')
        return
      }
      void report(false)
      set({ waveMode: true, activeVibe: '' })
      playAt(first, 0, false, get().settings.aiDjEnabled ? { event: 'intro' } : undefined)
    },

    startMoodMix: async (mood, label) => {
      get().notify(`Подбираю микс: ${label}…`)
      const tracks = await window.api.moodMix(mood)
      if (!tracks.length) {
        get().notify('Не удалось подобрать треки — проверьте сеть')
        return
      }
      void report(false)
      waveGenSeq++
      set({ waveMode: false })
      playAt(tracks, 0, false)
    },

    toggle: () => {
      const { current, playing } = get()
      if (!current) return
      ensureAudioCtx()
      const el = getActiveAudio()
      if (playing) el.pause()
      else void el.play()
    },

    next: async (auto = false, useCrossfade = false) => {
      const s = get()
      if (!s.current) return
      const skippedTrackId = s.current.id
      const ev = await report(auto)
      const el = getActiveAudio()
      if (auto && s.repeat === 'one') {
        recorded = false
        crossfading = false
        el.currentTime = 0
        void el.play()
        return
      }
      let { queue } = s
      let i: number
      if (s.shuffle && queue.length > 1 && !s.waveMode) {
        do i = Math.floor(Math.random() * queue.length)
        while (i === s.index)
      } else i = s.index + 1
      if (i >= queue.length && s.waveMode) {
        await ensureWave()
        queue = get().queue
      }
      if (i >= queue.length) {
        if (s.repeat === 'all' || (!auto && queue.length)) i = 0
        else {
          el.pause()
          set({ playing: false, progress: 0 })
          return
        }
      }
      playAt(queue, i, useCrossfade)

      // Real-time wave adaptation: ONLY fast skip (0-15s) immediately rebuilds non-manual tail;
      // mid skip (15-40%) applies soft -1.5 penalty without rebuilding the queue.
      if (s.waveMode && !auto && (ev === 'skip_fast' || ev === 'skip')) {
        void regenerateWaveTail(i, [skippedTrackId])
      }
    },

    prev: () => {
      const s = get()
      if (!s.current) return
      const el = getActiveAudio()
      if (el.currentTime > 3 || s.index <= 0) {
        // Implicit Replay feedback (+4 artist, +2 genre) when restarting current track
        const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.current.duration
        if (el.currentTime > 3) {
          void window.api.record(s.current.id, el.currentTime, dur, 'replay')
        }
        recorded = false
        el.currentTime = 0
        set({ progress: 0 })
        syncDiscord(undefined, 0)
        broadcastHostJam(undefined, 0, 'seek')
        return
      }
      void report(false)
      playAt(s.queue, s.index - 1, false)
    },

    seek: (t) => {
      const el = getActiveAudio()
      el.currentTime = t
      crossfading = false
      set({ progress: t })
      syncMiniPlayer(true)
      syncDiscord(undefined, t)
      broadcastHostJam(undefined, t, 'seek')
    },

    setVolume: (v) => {
      setMasterVolume(v)
      save('volume', v)
      set({ volume: v })
    },

    setCrossfade: (sec) => {
      const v = Math.max(0, Math.min(12, Math.round(sec)))
      save('crossfade', v)
      set({ crossfade: v })
    },

    cycleRepeat: () => {
      const r: Repeat = get().repeat === 'off' ? 'all' : get().repeat === 'all' ? 'one' : 'off'
      save('repeat', r)
      set({ repeat: r })
    },

    toggleShuffle: () => {
      save('shuffle', !get().shuffle)
      set({ shuffle: !get().shuffle })
    },

    toggleLyrics: () => set((s) => ({ lyricsOpen: !s.lyricsOpen })),

    toggleCompact: async () => {
      await get().openMiniPlayer()
    },

    toggleLike: async (t) => {
      const on = await window.api.toggleLike(t)
      const liked = new Set(get().liked)
      if (on) liked.add(t.id)
      else liked.delete(t.id)
      set({ liked })
      syncMiniPlayer(true)
      socialManager.scheduleTasteSync()
    },

    likeAll: async (tracks) => {
      if (!tracks.length) return
      const allLiked = await window.api.likeAll(tracks)
      set({ liked: new Set(allLiked) })
      socialManager.scheduleTasteSync()
      get().notify(`Добавлено в избранное: ${tracks.length} треков`)
    },

    deletePlaylist: async (id) => {
      await window.api.deleteLocalPlaylist(id)
      const localPlaylists = await window.api.localPlaylists()
      set({ localPlaylists })
      get().notify('Плейлист удалён')
    },

    download: async (t) => {
      const key = getOfflineTrackKey(t)
      if (t.source === 'local' || get().cached.has(t.id) || get().offlineKeys.has(key) || get().downloading.has(t.id)) {
        return
      }
      set({ downloading: new Set(get().downloading).add(t.id) })
      get().notify(`Скачиваю для офлайна: ${t.title}`)
      let ok = false
      try {
        ok = await window.api.download(t)
      } catch {
        ok = false
      }
      const d = new Set(get().downloading)
      d.delete(t.id)
      set({ downloading: d })
      if (ok) {
        await get().refreshOfflineCache()
      }
      get().notify(ok ? `Сохранено в «Скачанное»: ${t.title}` : 'Не удалось скачать трек')
    },

    setEq: (g) => {
      setEqGains(g)
      save('eq', g)
      set({ eq: g })
    },

    notify: (msg) => {
      set({ toast: msg })
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => set({ toast: '' }), 2800)
    }
  }
})
