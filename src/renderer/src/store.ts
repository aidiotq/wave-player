import { create } from 'zustand'
import type {
  AppSettings,
  ArtistPageData,
  ArtistSummary,
  AudioEffectsState,
  AudioQuality,
  BlendFriendProfile,
  DiscordRpcStatus,
  DiscoveryMode,
  DjChatMessage,
  DjGeneratedAlbum,
  DjKeyTestRequest,
  DjKeyTestResult,
  DjSpeechRequest,
  DjVoice,
  FallbackEvent,
  FollowedArtist,
  JamPrivacy,
  ListeningHistoryEntry,
  ListeningStatsSummary,
  LocalPlaylist,
  MiniPlayerState,
  MomentPlaybackMode,
  MoodKind,
  OfflineCacheStats,
  OfflineDownloadProgress,
  OfflineTrackItem,
  PlayEvent,
  SoundCloudPlaylistItem,
  SoundCloudStatus,
  SpotifyPlaylistItem,
  SpotifyStatus,
  StreamCacheStats,
  Track,
  TrackBookmark,
  TrackMoment,
  TrackRadioStation,
  TransferProgress,
  UpdatePlaylistPayload,
  UpdateStatus,
  WaveBlacklistEntry,
  WaveOptions,
  WavePerfMetrics,
  WavePerfProvider,
  WaveSource,
  YandexPlaylistItem,
  YandexStatus,
  YouTubeMusicPlaylistItem,
  YouTubeMusicStatus,
  DaylistState
} from '../../shared/types'
import {
  DEFAULT_AUDIO_EFFECTS,
  cancelMicroFade,
  crossfadeTo,
  decks,
  ensureAudioCtx,
  getActiveAudio,
  isActiveAudio,
  pauseAllDecks,
  playDjVoice,
  playImmediate,
  seekWithMicroFade,
  setAudioEffects,
  setAudioOutputDevice,
  setAutoGainConfig,
  setEqGains,
  setMasterVolume,
  setSleepFadeMultiplier,
  setStreamProxyConfig,
  stopDjVoice,
  streamUrl
} from './audio'
import { jamManager, jamTrackKey, trackToJamMeta, type JamState, type JamSyncPayload } from './jam'
import { prefetchManager, type PrefetchInfo } from './prefetch'
import { evaluateMomentPlayback, formatTimecode, sortMoments } from './utils/trackMoments'
import { buildDaylistState, getCurrentTimeOfDay, shouldUpdateDaylist, timeUntilNextUpdate, formatTimeUntilUpdate, type DaylistConfig, DAYLIST_UPDATE_INTERVAL_MS } from './daylist'
import { routeLocalCommand } from '../../shared/agent/localRouter'
import { pickInterTrackQuip, TALKATIVENESS_INTERVALS } from '../../shared/agent/personas'
import {
  DEFAULT_AGENT_HOTKEY,
  type AgentChatMessage,
  type AgentEmotion,
  type AgentHotkeyStatus,
  type AgentPlayerContext,
  type AgentSttStatus,
  type AgentTtsStatus
} from '../../shared/agent/types'
import { executeAgentActions } from './agent/actionExecutor'
import { emitAgentReply, setAgentLifecycleState } from './agent/agentBus'
import {
  initAgentTtsInterceptor,
  isTtsSpeaking,
  speakAgentCueNow,
  stopSpeaking
} from './agent/ttsPlayer'
import {
  bindVoiceCaptureEvents,
  isVoiceListening,
  isVoiceStarting,
  startVoiceCapture,
  stopVoiceCapture
} from './agent/voiceCapture'
import { NEW_YEAR_GREETING_EVENT } from './utils/newYearEvent'

import {
  cloudSync,
  computeCompensatedHandoffPositionMs,
  HANDOFF_HEARTBEAT_MS,
  hydrateCompactTrack,
  type CloudSyncState,
  type CloudSyncStatus
} from './cloudSync'
import {
  computeTasteCompatibility,
  socialManager,
  type AuthFlowResult,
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

export type View = 'home' | 'search' | 'library' | 'liked' | 'history' | 'downloads' | 'wave' | 'radio' | 'dj-album' | 'artist' | 'import' | 'settings' | 'playlist' | 'daylist'
export type LibraryTab = 'all' | 'playlists' | 'spotify' | 'yandex' | 'soundcloud' | 'youtube' | 'local'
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

export function getCustomBgUrl(
  settings: Pick<AppSettings, 'customBgFile' | 'customBgVersion'> | null | undefined
): string {
  const file = settings?.customBgFile?.trim()
  if (!file) return ''
  const v = settings?.customBgVersion ?? 0
  return `wave://custom-bg/${encodeURIComponent(file)}?v=${v}`
}

interface State {
  view: View
  navHistory: View[]
  navIndex: number
  globalSearchQuery: string
  libraryTab: LibraryTab
  sidebarCollapsed: boolean
  queue: Track[]
  index: number
  current: Track | null
  playing: boolean
  loading: boolean
  progress: number
  buffered: number
  duration: number
  volume: number
  crossfade: number
  repeat: Repeat
  shuffle: boolean
  waveMode: boolean
  waveSource: WaveSource
  activeVibe: string
  recentRadios: TrackRadioStation[]
  activeRadio: TrackRadioStation | null
  activeRadioSeed: Track | null
  activeRadioLoading: boolean
  playingRadio: { id: string; title: string; artist: string; seedTrack: Track } | null
  followedArtists: FollowedArtist[]
  followedArtistsLoaded: boolean
  activeDjAlbum: DjGeneratedAlbum | null
  djAlbumLoading: boolean
  djAlbumPromptHint: string
  playingDjAlbumId: string | null
  djAlbumModalOpen: boolean
  activeArtist: ArtistPageData | null
  activeArtistHint: { artistId?: number; artistName: string; picture?: string; fans?: number } | null
  activeArtistLoading: boolean
  activeArtistLoadingMore: boolean
  activeArtistLoadMoreFailed: boolean
  playingArtistId: number | null
  blendFriend: BlendFriendProfile | null
  activeReactions: (JamReactionEvent & { xPct: number })[]
  waveBlacklist: WaveBlacklistEntry[]
  dislikePrompt: { track: Track; trackEntryId: number } | null
  manualWaveIds: Set<string>
  /** Track IDs added by AI DJ (not manually by the user) — used to distinguish DJ-added from user-added */
  djWaveIds: Set<string>
  /** Active AI DJ session for infinite wave continuation */
  activeDjSession: {
    prompt: string
    rules: string
    playedKeys: Set<string>
  } | null
  djChatOpen: boolean
  djChatFocusSeq: number
  djChatMessages: DjChatMessage[]
  djChatBusy: boolean
  agentMessages: AgentChatMessage[]
  agentBusy: boolean
  agentSttStatus: AgentSttStatus | null
  agentTtsStatus: AgentTtsStatus | null
  agentHotkeyStatus: AgentHotkeyStatus | null
  agentInterTrackBanner: { text: string; emotion: AgentEmotion } | null
  djSpeaking: boolean
  djVoicePreviewBusy: boolean
  djCaption: string
  djRemainingRequests: number | null
  djDailyLimit: number
  prefetchInfo: PrefetchInfo
  sleepTimer: SleepTimerState
  sinkId: string
  lyricsOpen: boolean
  compact: boolean
  miniOpen: boolean
  windowHidden: boolean
  windowActive: boolean
  ambient: [string, string]
  liked: Set<string>
  cached: Set<string>
  offlineKeys: Set<string>
  offlineTracks: OfflineTrackItem[]
  listeningHistory: ListeningHistoryEntry[]
  listeningStats: ListeningStatsSummary | null
  offlineCacheStats: OfflineCacheStats
  streamCacheStats: StreamCacheStats
  lastPerf: WavePerfMetrics | null
  downloading: Set<string>
  fallbacks: Record<string, FallbackEvent>
  settings: AppSettings
  downloadProgress: OfflineDownloadProgress | null
  transferProgress: TransferProgress | null
  localPlaylists: LocalPlaylist[]
  daylistState: DaylistState | null
  openedLocalPlaylistId: number | null
  openedLocalPlaylistTracks: Track[]
  editingPlaylist: LocalPlaylist | null
  deletingPlaylist: LocalPlaylist | null
  spotify: SpotifyStatus
  spotifyBusy: boolean
  spotifyPlaylists: SpotifyPlaylistItem[]
  yandex: YandexStatus
  yandexBusy: boolean
  yandexPlaylists: YandexPlaylistItem[]
  soundcloud: SoundCloudStatus
  soundcloudBusy: boolean
  soundcloudImporting: boolean
  soundcloudPlaylists: SoundCloudPlaylistItem[]
  youtube: YouTubeMusicStatus
  youtubeBusy: boolean
  youtubeImporting: boolean
  youtubePlaylists: YouTubeMusicPlaylistItem[]
  social: SocialState
  cloudSync: CloudSyncState
  cloudSyncStatus: CloudSyncStatus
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
  moments: TrackMoment[]
  momentMode: MomentPlaybackMode
  abLoop: AbLoopState | null
  eq: number[]
  eqEnabled: boolean
  setEqEnabled(enabled: boolean): void
  toast: string
  setView(v: View): void
  goBack(): void
  goForward(): void
  setGlobalSearchQuery(q: string): void
  openGlobalSearch(q?: string): void
  setLibraryTab(tab: LibraryTab): void
  openLibraryTab(tab: LibraryTab): void
  toggleSidebarCollapsed(): void
  init(): Promise<void>
  refreshPlaylists(): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  toggleNewYearTheme(enabled: boolean): Promise<void>
  setAudioEffect(key: keyof AudioEffectsState, enabled: boolean): void
  resetAudioEffects(): void
  addBookmark(timestampSec: number, label: string): Promise<TrackBookmark | null>
  deleteBookmark(id: number): Promise<void>
  addMoment(startSec: number, endSec: number, label?: string): Promise<boolean>
  deleteMoment(id: number): Promise<void>
  setMomentMode(mode: MomentPlaybackMode): void
  setMomentAbLoop(moment: TrackMoment): void
  seekToMoment(moment: TrackMoment): void
  setAbLoop(a: TrackBookmark, b: TrackBookmark): void
  clearAbLoop(): void
  toggleJamPanel(): void
  createJamRoom(nickname?: string): void
  joinJamRoom(code: string, nickname?: string): void
  leaveJamRoom(): void
  checkUpdates(): Promise<void>
  installUpdate(): Promise<void>
  dismissUpdateBanner(): void
  downloadPlaylistOffline(tracks: Track[], title: string, quality?: AudioQuality): Promise<void>
  downloadSharedPlaylistOffline(title: string, tracks: SharedPlaylistTrack[]): Promise<void>
  cancelDownloadPlaylist(): Promise<void>
  refreshOfflineCache(): Promise<void>
  deleteOfflineTrack(trackKeyOrId: string): Promise<void>
  clearOfflineCache(): Promise<void>
  refreshStreamCacheStats(): Promise<void>
  clearStreamCache(): Promise<void>
  refreshListeningHistory(search?: string): Promise<void>
  clearListeningHistory(): Promise<void>
  setAmbient(colors: [string, string]): void
  setWindowHidden(hidden: boolean): void
  setWindowActive(active: boolean): void
  openMiniPlayer(): Promise<void>
  closeMiniPlayer(): Promise<void>
  transferPlaylistTo(target: 'spotify' | 'yandex' | 'youtube', title: string, tracks: Track[]): Promise<void>
  loginSpotify(): Promise<void>
  logoutSpotify(): Promise<void>
  syncSpotifyLikes(): Promise<void>
  loginYandex(): Promise<void>
  logoutYandex(): Promise<void>
  syncYandexLikes(): Promise<void>
  loginSoundCloud(): Promise<void>
  loginSoundCloudWithToken(token: string): Promise<boolean>
  logoutSoundCloud(): Promise<void>
  syncSoundCloudLikes(): Promise<void>
  importSoundCloudLibrary(): Promise<void>
  loginYouTubeMusic(): Promise<void>
  loginYouTubeMusicWithCookie(rawCookie: string): Promise<boolean>
  logoutYouTubeMusic(): Promise<void>
  syncYouTubeMusicLikes(): Promise<void>
  importYouTubeMusicLibrary(): Promise<void>
  toggleFriendsDrawer(): void
  setAuthModalOpen(open: boolean): void
  setUnlockModalOpen(open: boolean): void
  refreshWaveProfile(): Promise<boolean>
  waveSignIn(email: string, password: string): Promise<AuthFlowResult>
  waveSignUp(email: string, password: string, username: string): Promise<AuthFlowResult>
  waveVerifyOtp(email: string, token: string, pendingUsername?: string): Promise<void>
  waveResendOtp(email: string): Promise<void>
  waveSignOut(): Promise<void>
  syncCloudNow(): Promise<boolean>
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
  playOriginalUncensored(track: Track): Promise<void>
  jumpInQueue(targetIndex: number): void
  startWave(source?: WaveSource): Promise<void>
  setWaveSource(source: WaveSource): void
  setDiscoveryMode(mode: DiscoveryMode): Promise<void>
  toggleWaveTimeAdapt(): Promise<void>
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
  skipDjSpeech(): void
  previewDjVoice(voice: DjVoice): Promise<void>
  toggleDjChat(): void
  setDjChatOpen(open: boolean): void
  openDjChatWithFocus(): void
  setDjAlbumModalOpen(open: boolean): void
  generateDjAlbum(prompt: string): Promise<DjGeneratedAlbum | null>
  openDjAlbum(album: DjGeneratedAlbum): void
  playDjAlbum(album: DjGeneratedAlbum, startIndex?: number, shuffleStart?: boolean): void
  saveDjAlbumToLibrary(album: DjGeneratedAlbum): Promise<LocalPlaylist | null>
  createLocalPlaylist(title: string, tracks: Track[], description?: string): Promise<LocalPlaylist | null>
  sendDjChatMessage(
    text: string,
    intent?: 'wave' | 'album',
    opts?: { rules?: string; similar?: boolean; forceReplace?: boolean }
  ): Promise<void>
  /** Handles quick-chip buttons: injects strict genre/tempo rules, clears stale DJ tail, sets activeDjSession. */
  sendDjChatQuickChip(chip: string, intent?: 'wave' | 'album'): Promise<void>
  clearDjChat(): void
  sendAgentMessage(text: string, intent?: 'auto' | 'album'): Promise<void>
  clearAgentChat(): void
  toggleAgentVoice(): Promise<void>
  stopAgentSpeaking(): void
  previewAgentVoice(): Promise<void>
  refreshAgentSttStatus(): Promise<void>
  unloadAgentStt(): Promise<void>
  refreshAgentTtsStatus(): Promise<void>
  setAgentHotkey(accelerator: string): Promise<AgentHotkeyStatus>
  applyAgentWaveTracks(tracks: Track[], mode: 'replace_next' | 'append'): void
  dismissAgentInterTrackBanner(): void
  playDjTrackNow(track: Track): void
  saveDjApiKey(apiKey: string): Promise<void>
  testDjApiKey(req?: DjKeyTestRequest): Promise<DjKeyTestResult>
  changeWaveVibe(): Promise<void>
  addToWaveFlow(t: Track): Promise<void>
  tuneWaveByTrack(t: Track): Promise<void>
  openTrackRadio(seedTrack: Track, opts?: { refresh?: boolean; autoPlay?: boolean }): Promise<void>
  openRecentRadio(station: TrackRadioStation): void
  returnToPlayingRadio(): void
  playRadioStation(station: TrackRadioStation, startIndex?: number, shuffleStart?: boolean): void
  removeTrackFromActiveRadio(track: Track): Promise<void>
  saveActiveRadioAsPlaylist(): Promise<LocalPlaylist | null>
  openArtistPage(ref: { artistId?: number; artistName?: string; picture?: string; fans?: number }): Promise<void>
  loadMoreArtistTracks(): Promise<void>
  cancelArtistLoad(): void
  playArtistTracks(artistId: number, tracks: Track[], startIndex?: number, shuffleStart?: boolean): void
  toggleFollowArtist(artist: ArtistSummary): Promise<void>
  unfollowArtistById(artistId: string | number, name?: string): Promise<void>
  playFollowedArtist(artist: FollowedArtist): Promise<void>
  openArtistRadio(artist: ArtistSummary): Promise<void>
  setSleepTimer(preset: 'off' | 'trackEnd' | number): void
  setRepeatMode(mode: Repeat): void
  setOutputDevice(sinkId: string, label?: string): Promise<void>
  selectCustomBg(): Promise<void>
  clearCustomBg(): Promise<void>
  startMoodMix(mood: MoodKind, label: string): Promise<void>
  initDaylist(): Promise<void>
  generateDaylist(): Promise<void>
  saveDaylistAsPlaylist(): Promise<LocalPlaylist | null>
  toggle(): void
  next(auto?: boolean, useCrossfade?: boolean): Promise<void>
  prev(): void
  seek(t: number): void
  setVolume(v: number): void
  setCrossfade(sec: number): void
  cycleRepeat(): void
  toggleShuffle(): void
  toggleLyrics(): void
  setLyricsOpen(open: boolean): void
  toggleCompact(): Promise<void>
  toggleLike(t: Track): Promise<void>
  likeAll(tracks: Track[]): Promise<void>
  openLocalPlaylist(pl: LocalPlaylist): Promise<void>
  clearOpenedLocalPlaylist(): void
  openEditPlaylistModal(pl: LocalPlaylist): void
  closeEditPlaylistModal(): void
  openDeletePlaylistModal(pl: LocalPlaylist): void
  closeDeletePlaylistModal(): void
  updateLocalPlaylist(id: number, payload: UpdatePlaylistPayload): Promise<LocalPlaylist | null>
  saveRecommendedPlaylist(id: number): Promise<void>
  addTrackToPlaylist(id: number, track: Track): Promise<boolean>
  removeTrackFromPlaylist(playlistId: number, trackId: string): Promise<void>
  deletePlaylist(id: number): Promise<void>
  download(t: Track): Promise<void>
  setEq(g: number[]): void
  initDaylist(): Promise<void>
  generateDaylist(): Promise<void>
  saveDaylistAsPlaylist(): Promise<LocalPlaylist | null>
  acceptRemoteHandoff(): Promise<void>
  dismissRemoteHandoff(): void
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
const MAX_CONSECUTIVE_PLAY_ERRORS = 3

let recorded = false
let crossfading = false
let waveLoading = false
let djWaveLoading = false
let djSessionSeq = 0
let djRefillCount = 0
let playSeq = 0
let consecutivePlayErrors = 0
let retriedFreshForSeq = -1
let retriedOriginalForSeq = -1
let errorSkipTimer: ReturnType<typeof setTimeout> | undefined
let lastPreEndPrefetchKey = ''

/** Strict LLM rules for AI DJ quick chips (keys must match the chip labels in DjChatDrawer). */
const DJ_QUICK_CHIP_RULES: Record<string, string> = {
  'Сделай бодрее':
    'Только энергичные, драйвовые треки с высоким темпом от 120 BPM и выше и плотным ритмом. Никаких баллад, эмбиента и медленных композиций.',
  'Ночной чилл':
    'Только спокойный ночной вайб: медленный или средний темп до 100 BPM, мягкое атмосферное звучание (chillout, downtempo, lo-fi, ambient, спокойный R&B). Никаких агрессивных, громких и танцевальных треков.',
  'Без вокала, для работы':
    'СТРОГО инструментальные треки БЕЗ вокала и без речитатива: lo-fi, ambient, инструментальная электроника, неоклассика, пост-рок без слов. Любой трек с пением или рэпом запрещён. Ровная, не отвлекающая динамика для концентрации.'
}
let waveGenSeq = 0
let radioGenSeq = 0
let artistLoadSeq = 0
let artistPageAbort: AbortController | null = null
let artistMoreAbort: AbortController | null = null
let djTracksCounter = 0
let agentInterTrackCounter = 0
let agentInterTrackLastAt = 0
let agentInterTrackTimer: ReturnType<typeof setTimeout> | undefined
const AGENT_INTER_TRACK_COOLDOWN_MS = 20_000
let djSpeechSeq = 0
let pendingAfterDjSpeech: (() => void) | null = null
let djIntroTimer: ReturnType<typeof setTimeout> | undefined
let vibeCursor = -1
let toastTimer: ReturnType<typeof setTimeout> | undefined
let dislikePromptTimer: ReturnType<typeof setTimeout> | undefined
let sleepInterval: ReturnType<typeof setInterval> | undefined
let jamSyncSeq = 0
let bookmarkLoadSeq = 0
let pendingMomentStart: { seq: number; sec: number } | null = null
let momentJumpLockUntil = 0
let momentEndingSeq = -1
let userManuallySeekedSeq = -1
let settingsUpdateSeq = 0
let applyingRemoteJam = false
let pendingGuestSeek: { trackId: string; positionSec: number; sentAt: number; playing: boolean } | null = null
let lastMiniPushAt = 0
let ipcListenersBound = false
const ipcUnsubs: (() => void)[] = []
let handoffHeartbeatTimer: ReturnType<typeof setInterval> | undefined
let prefetchDelayTimer: ReturnType<typeof setTimeout> | undefined
let discordDelayTimer: ReturnType<typeof setTimeout> | undefined
let tasteDelayTimer: ReturnType<typeof setTimeout> | undefined
let waveRefillDelayTimer: ReturnType<typeof setTimeout> | undefined
let pendingRecordTimer: ReturnType<typeof setTimeout> | undefined
let prefetchedScheduledForSeq = -1
let plannedShuffleIndex: number | null = null
let initPromise: Promise<void> | null = null
let djAlbumGenSeq = 0

interface ActivePerfTracker {
  seq: number
  trackId: string
  startedAt: number
  resolveMs: number
  provider: WavePerfProvider
  prefetchedBytes: boolean
  resolved: boolean
  finalized: boolean
}
let activePerf: ActivePerfTracker | null = null

function readAudioBufferedEnd(el: HTMLAudioElement): number {
  try {
    const b = el.buffered
    if (!b || b.length === 0) return 0
    const cur = Number.isFinite(el.currentTime) ? el.currentTime : 0
    for (let i = 0; i < b.length; i++) {
      const start = b.start(i)
      const end = b.end(i)
      if (cur >= start - 0.5 && cur <= end + 0.5) {
        return Number.isFinite(end) ? end : 0
      }
    }
    const lastEnd = b.end(b.length - 1)
    return Number.isFinite(lastEnd) ? lastEnd : 0
  } catch {
    return 0
  }
}

export const useStore = create<State>((set, get) => {
  prefetchManager.onChange((prefetchInfo) => set({ prefetchInfo }))

  const buildMiniState = (): MiniPlayerState => {
    const s = get()
    const t = s.current
    const el = getActiveAudio()
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.duration || t?.duration || 0
    const prog = isFinite(el.currentTime) ? el.currentTime : s.progress
    return {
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
      ambient: s.ambient,
      customBg: {
        enabled: Boolean(s.settings.customBgEnabled && s.settings.customBgFile),
        url: getCustomBgUrl(s.settings),
        blur: s.settings.customBgBlur,
        dim: s.settings.customBgDim,
        glassOpacity: s.settings.customBgGlassOpacity,
        pauseOnHide: s.settings.customBgPauseOnHide,
        newYearTheme: Boolean(s.settings.newYearThemeEnabled)
      },
      snow: {
        enabled: Boolean(s.settings.snowEnabled),
        intensity: s.settings.snowIntensity,
        speed: s.settings.snowSpeed,
        scale: s.settings.snowScale
      },
      shuffle: s.shuffle,
      repeat: s.repeat,
      volume: s.volume,
      muted: s.volume === 0,
      alwaysOnTop: true,
      gameMode: s.settings.gameModeEnabled,
      moments: s.moments.length > 0 ? s.moments.map((m) => ({ startSec: m.startSec, endSec: m.endSec })) : undefined,
      momentMode: s.momentMode
    }
  }

  const syncMiniPlayer = (force = false): void => {
    const s = get()
    if (!s.miniOpen) return
    const now = Date.now()
    if (!force && now - lastMiniPushAt < 250) return
    lastMiniPushAt = now
    window.api.miniSendState(buildMiniState())
  }

  const syncMiniProgress = (force = false): void => {
    const s = get()
    if (!s.miniOpen) return
    const now = Date.now()
    if (!force && now - lastMiniPushAt < 250) return
    lastMiniPushAt = now
    const el = getActiveAudio()
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.duration || s.current?.duration || 0
    const prog = isFinite(el.currentTime) ? el.currentTime : s.progress
    window.api.miniSendProgress({
      progress: prog,
      duration: dur,
      playing: s.playing,
      loading: s.loading
    })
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
    eventType: CloudJamSyncPayload['eventType'] = 'heartbeat',
    opts?: { deferPresence?: boolean; skipHandoff?: boolean }
  ): void => {
    const s = get()
    const el = getActiveAudio()
    const positionSec = forceProgress ?? (isFinite(el.currentTime) ? el.currentTime : s.progress)
    const isPlaying = forcePlaying ?? s.playing
    const meta = trackToJamMeta(s.current)

    // Keep Supabase Realtime Presence updated (deferred +400ms on track_change to keep t=0ms 100% audio-only)
    if (!opts?.deferPresence) {
      socialManager.updateMyPresence(isPlaying, meta)
    }

    // Cross-device Handoff (Wave Sync v2: Broadcast `handoff_update` + `prefs["handoff"]`) — ALWAYS immediate!
    if (s.current && !applyingRemoteJam && !opts?.skipHandoff) {
      const effectPreset = s.audioEffects.nightcore
        ? 'nightcore'
        : s.audioEffects.slowedReverb
          ? 'slowed_reverb'
          : 'normal'
      socialManager.publishHandoffState(
        {
          track: s.current,
          queue: s.queue,
          queueIndex: s.index,
          positionMs: Math.max(0, Math.round(positionSec * 1000)),
          isPlaying,
          effectPreset
        },
        { reason: eventType }
      )
    }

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
  cloudSync.onStateChange((cloudSyncState) => {
    set({ cloudSync: cloudSyncState, cloudSyncStatus: cloudSyncState })
  })
  cloudSync.onHydrated(() => {
    void Promise.all([
      window.api.flags(),
      window.api.localPlaylists(),
      window.api.getSettings(),
      window.api.listFollowedArtists().catch(() => null)
    ]).then(([f, localPlaylists, settings, followedArtists]) => {
      set((st) => ({
        liked: new Set(f.liked),
        cached: new Set(f.cached),
        offlineKeys: new Set(f.offlineKeys),
        localPlaylists,
        settings,
        ...(followedArtists ? { followedArtists } : { followedArtists: st.followedArtists })
      }))
      setAutoGainConfig(settings.autoGainEnabled, settings.autoGainLevel)
      const cur = get().current
      if (cur) {
        const bKey = getTrackBookmarkKey(cur)
        void window.api.listMoments(bKey).then((moments) => set({ moments: sortMoments(moments) })).catch(() => undefined)
      }
    })
  })
  socialManager.onNotify((msg) => get().notify(msg))

  // Cross-device Handoff: immediately pause desktop when Android (or another device) claims playback
  // Suppress pause handoff re-broadcast so desktop never clobbers the claiming device!
  let suppressPauseHandoffUntil = 0
  socialManager.onHandoffClaimed(() => {
    suppressPauseHandoffUntil = Date.now() + 1800
    pauseAllDecks()
    set({ playing: false })
    get().notify('Воспроизведение продолжено на другом устройстве')
  })

  // ============================================================================
  // Persistent SQLite Listening History Session Tracker (>= 15s or short track end)
  // 1 row per play launch (no duplicates on pause/resume; updates listened_sec on end/switch/unload)
  // ============================================================================
  interface ListeningSession {
    seq: number
    track: Track
    startedAt: number
    accumulatedSec: number
    lastTickMs: number | null
    recordedRowId: number | null
    recordingInFlight: boolean
    lastFlushedSec: number
  }
  let listeningSession: ListeningSession | null = null
  const MIN_HISTORY_LISTEN_SEC = 15

  const startListeningSession = (track: Track, seq: number): void => {
    listeningSession = {
      seq,
      track,
      startedAt: Date.now(),
      accumulatedSec: 0,
      lastTickMs: null,
      recordedRowId: null,
      recordingInFlight: false,
      lastFlushedSec: 0
    }
  }

  const refreshHistorySnapshotAsync = (): void => {
    void Promise.all([
      window.api.historyGet({ limit: 500 }).catch(() => null),
      window.api.historyStats().catch(() => null)
    ]).then(([hist, stats]) => {
      set((st) => ({
        listeningHistory: hist ?? st.listeningHistory,
        listeningStats: stats ?? st.listeningStats
      }))
    })
  }

  const commitListeningSession = (session: ListeningSession, opts: { forceShortEnd?: boolean; syncUnload?: boolean } = {}): void => {
    const now = Date.now()
    if (session.lastTickMs !== null) {
      const deltaSec = Math.max(0, Math.min(3, (now - session.lastTickMs) / 1000))
      session.accumulatedSec += deltaSec
      session.lastTickMs = now
    }
    const sec = Math.round(session.accumulatedSec)
    const shortCompleted = Boolean(
      opts.forceShortEnd &&
        ((session.track.duration > 0 && session.track.duration < MIN_HISTORY_LISTEN_SEC && sec >= 2) || sec >= MIN_HISTORY_LISTEN_SEC)
    )
    const eligible = sec >= MIN_HISTORY_LISTEN_SEC || shortCompleted
    if (!eligible) return

    if (opts.syncUnload) {
      if (session.recordedRowId && sec <= session.lastFlushedSec) return
      session.lastFlushedSec = sec
      try {
        window.api.historyRecordFlush({
          track: session.track,
          listenedSec: sec,
          playedAt: session.startedAt,
          ...(session.recordedRowId ? { updateRowId: session.recordedRowId } : {})
        })
      } catch {
        /* ignore */
      }
      return
    }

    if (session.recordedRowId) {
      if (sec <= session.lastFlushedSec + 1) return
      session.lastFlushedSec = sec
      const rowId = session.recordedRowId
      void window.api
        .historyRecord({
          track: session.track,
          listenedSec: sec,
          playedAt: session.startedAt,
          updateRowId: rowId
        })
        .then(() => refreshHistorySnapshotAsync())
        .catch(() => undefined)
      return
    }

    if (session.recordingInFlight) return
    session.recordingInFlight = true
    session.lastFlushedSec = sec
    void window.api
      .historyRecord({
        track: session.track,
        listenedSec: sec,
        playedAt: session.startedAt
      })
      .then((res) => {
        session.recordingInFlight = false
        if (res?.id) {
          session.recordedRowId = res.id
          const latestSec = Math.round(session.accumulatedSec)
          if (latestSec > session.lastFlushedSec + 2) {
            session.lastFlushedSec = latestSec
            void window.api
              .historyRecord({
                track: session.track,
                listenedSec: latestSec,
                playedAt: session.startedAt,
                updateRowId: res.id
              })
              .then(() => refreshHistorySnapshotAsync())
              .catch(() => undefined)
            return
          }
        }
        refreshHistorySnapshotAsync()
      })
      .catch(() => {
        session.recordingInFlight = false
      })
  }

  const flushListeningSession = (opts: { forceShortEnd?: boolean; syncUnload?: boolean } = {}): void => {
    if (!listeningSession) return
    commitListeningSession(listeningSession, opts)
    listeningSession.lastTickMs = null
  }

  // Periodic 20s Handoff heartbeat while desktop is actively playing + cleanup timers & persist on window unload
  if (typeof window !== 'undefined') {
    clearInterval(handoffHeartbeatTimer)
    handoffHeartbeatTimer = setInterval(() => {
      const s = get()
      if (!s.playing || !s.current || !s.social.userId) return
      const el = getActiveAudio()
      const positionSec = isFinite(el.currentTime) ? el.currentTime : s.progress
      const effectPreset = s.audioEffects.nightcore
        ? 'nightcore'
        : s.audioEffects.slowedReverb
          ? 'slowed_reverb'
          : 'normal'
      socialManager.publishHandoffState(
        {
          track: s.current,
          queue: s.queue,
          queueIndex: s.index,
          positionMs: Math.max(0, Math.round(positionSec * 1000)),
          isPlaying: true,
          effectPreset
        },
        { reason: 'heartbeat' }
      )
    }, HANDOFF_HEARTBEAT_MS)

    window.addEventListener('beforeunload', () => {
      clearInterval(handoffHeartbeatTimer)
      handoffHeartbeatTimer = undefined
      clearInterval(sleepInterval)
      sleepInterval = undefined
      clearTimeout(prefetchDelayTimer)
      prefetchDelayTimer = undefined
      clearTimeout(discordDelayTimer)
      discordDelayTimer = undefined
      clearTimeout(tasteDelayTimer)
      tasteDelayTimer = undefined
      clearTimeout(waveRefillDelayTimer)
      waveRefillDelayTimer = undefined
      clearTimeout(pendingRecordTimer)
      pendingRecordTimer = undefined
      clearTimeout(errorSkipTimer)
      errorSkipTimer = undefined
      clearTimeout(agentInterTrackTimer)
      agentInterTrackTimer = undefined
      clearTimeout(dislikePromptTimer)
      dislikePromptTimer = undefined
      clearTimeout(toastTimer)
      toastTimer = undefined
      clearTimeout(djIntroTimer)
      djIntroTimer = undefined
      for (const unsub of ipcUnsubs) {
        try {
          unsub()
        } catch {
          /* ignore */
        }
      }
      ipcUnsubs.length = 0
      ipcListenersBound = false
      // Flush active listening history session synchronously to SQLite before window closes
      flushListeningSession({ syncUnload: true })
      const s = get()
      if (!s.current || !s.social.userId) return
      const el = getActiveAudio()
      const positionSec = isFinite(el.currentTime) ? el.currentTime : s.progress
      const effectPreset = s.audioEffects.nightcore
        ? 'nightcore'
        : s.audioEffects.slowedReverb
          ? 'slowed_reverb'
          : 'normal'
      socialManager.publishHandoffState(
        {
          track: s.current,
          queue: s.queue,
          queueIndex: s.index,
          positionMs: Math.max(0, Math.round(positionSec * 1000)),
          isPlaying: false,
          effectPreset
        },
        { reason: 'unload', forcePersist: true }
      )
    })
  }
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
  const refreshAllIntegrationsUi = (): void => {
    void Promise.all([
      window.api.spotifyStatus(),
      window.api.yandexStatus(),
      window.api.soundcloudStatus(),
      window.api.youtubeStatus(),
      window.api.flags()
    ]).then(([spotify, yandex, soundcloud, youtube, f]) => {
      set({ spotify, yandex, soundcloud, youtube, liked: new Set(f.liked), cached: new Set(f.cached) })
      void get().refreshPlaylists()
      const cur = get().current
      if (cur) {
        const bKey = getTrackBookmarkKey(cur)
        void window.api.listBookmarks(bKey).then((bookmarks) => set({ bookmarks })).catch(() => undefined)
        void window.api.listMoments(bKey).then((moments) => set({ moments: sortMoments(moments) })).catch(() => undefined)
      }
    })
  }
  socialManager.onIntegrationsSynced(refreshAllIntegrationsUi)
  cloudSync.onIntegrationsSynced(refreshAllIntegrationsUi)

  /**
   * Implicit feedback: classifies what happened with the current track synchronously (0 ms)
   * and defers the SQLite/tasteProfile `window.api.record(...)` write by +1500ms so switching tracks
   * NEVER stalls t = 0 ms audio startup!
   */
  const classifyAndDeferReport = (auto: boolean): PlayEvent | null => {
    const { current } = get()
    if (!current || recorded) return null
    recorded = true
    const el = getActiveAudio()
    const listened = el.currentTime
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : current.duration
    let ev: PlayEvent
    if (auto || (dur > 0 && listened / dur >= 0.75)) {
      ev = 'finish' // >=75% -> +2 artist, +1 genre
    } else if (listened < 15) {
      ev = 'skip_fast' // 0-15s -> -3 artist, -1.5 genre + live tail rebuild
    } else if (dur > 0 && listened / dur <= 0.4) {
      ev = 'skip_mid' // 15-40% -> soft -1.5 artist, no rebuild
    } else {
      ev = 'partial'
    }
    const trackId = current.id
    clearTimeout(pendingRecordTimer)
    pendingRecordTimer = setTimeout(() => {
      pendingRecordTimer = undefined
      void window.api.record(trackId, listened, dur, ev).catch(() => undefined)
    }, 1500)
    return ev
  }

  const report = (auto: boolean): Promise<PlayEvent | null> => Promise.resolve(classifyAndDeferReport(auto))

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
      blendFriend: s.blendFriend,
      timeAdapt: s.settings.waveTimeAdapt,
      anchorTrack: anchor,
      recentArtists,
      ...extra
    }
  }

  /** Computes and caches the exact upcoming track index, respecting Shuffle, Repeat, and Wave modes. */
  const resolveUpcomingIndex = (
    queue: Track[],
    currentIndex: number,
    shuffle: boolean,
    waveMode: boolean,
    repeat: Repeat
  ): number => {
    if (!queue.length) return -1
    if (shuffle && queue.length > 1 && !waveMode) {
      if (
        plannedShuffleIndex !== null &&
        plannedShuffleIndex >= 0 &&
        plannedShuffleIndex < queue.length &&
        plannedShuffleIndex !== currentIndex
      ) {
        return plannedShuffleIndex
      }
      let nextIdx = currentIndex
      do nextIdx = Math.floor(Math.random() * queue.length)
      while (nextIdx === currentIndex)
      plannedShuffleIndex = nextIdx
      return nextIdx
    }
    plannedShuffleIndex = null
    if (currentIndex + 1 < queue.length) return currentIndex + 1
    if (repeat === 'all' && queue.length > 0) return 0
    return -1
  }

  const syncPrefetch = (queue: Track[], index: number, extraPinned?: string): void => {
    const s = get()
    const pinned: string[] = []
    if (queue[index]) pinned.push(queue[index].id)
    if (extraPinned) pinned.push(extraPinned)
    const nextIdx = resolveUpcomingIndex(queue, index, s.shuffle, s.waveMode, s.repeat)
    const nextTrack = nextIdx >= 0 ? queue[nextIdx] : null
    prefetchManager.sync(queue, index, pinned, nextTrack)
  }

  /**
   * Low-priority background 512 KB byte prefetch scheduled 2s AFTER the current track
   * actually starts playing (`playing` event), so 100% of network/CPU goes to starting
   * the current track first while the next track (including Shuffle!) starts in 50-150ms.
   */
  const scheduleDelayedPrefetch = (queue: Track[], index: number, seq: number, extraPinned?: string): void => {
    clearTimeout(prefetchDelayTimer)
    prefetchDelayTimer = setTimeout(() => {
      prefetchDelayTimer = undefined
      if (seq !== playSeq) return
      const s = get()
      const curQ = s.queue.length ? s.queue : queue
      const curIdx = s.index >= 0 ? s.index : index
      syncPrefetch(curQ, curIdx, extraPinned)
    }, 2000)
  }

  const ensureWave = async (): Promise<void> => {
    const s = get()
    const remaining = s.queue.length - 1 - s.index
    // While an AI DJ session leads the queue, only the DJ refills it (see ensureDjWave)
    if (!s.waveMode || s.activeDjSession || waveLoading || remaining >= WAVE_REFILL_THRESHOLD) return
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
    lastPreEndPrefetchKey = ''
    prefetchManager.cancelStale()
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

  const cancelDjSpeech = (runPending: boolean): void => {
    djSpeechSeq++
    clearTimeout(djIntroTimer)
    const nextAction = pendingAfterDjSpeech
    pendingAfterDjSpeech = null
    stopDjVoice()
    set({ djSpeaking: false, djCaption: '' })
    if (runPending && nextAction) {
      nextAction()
    }
  }

  const isDjBackendReady = (st: AppSettings): boolean => st.aiDjProvider === 'wave_builtin' || st.aiDjHasKey
  const isDjVoiceActive = (st: AppSettings): boolean => st.aiDjVoiceEnabled && st.aiDjVoice !== 'off'

  const speakWithDucking = (
    speech: import('../../shared/types').DjSpeechResponse,
    afterSpeech: (() => void) | null = null
  ): void => {
    const hasAudio = Boolean((speech.audio && speech.audio.byteLength > 0) || speech.audioDataUrl)
    if (!hasAudio) {
      // Edge Neural TTS unavailable or voice disabled: silently skip audio without breaking DJ response
      afterSpeech?.()
      return
    }
    const seq = ++djSpeechSeq
    clearTimeout(djIntroTimer)
    pendingAfterDjSpeech = afterSpeech
    set({ djSpeaking: true, djCaption: speech.text })
    playDjVoice(
      speech,
      () => {
        if (seq === djSpeechSeq) set({ djSpeaking: true, djCaption: speech.text })
      },
      () => {
        if (seq !== djSpeechSeq) return
        const nextAction = pendingAfterDjSpeech
        pendingAfterDjSpeech = null
        set({ djSpeaking: false, djCaption: '' })
        nextAction?.()
      }
    )
  }

  /**
   * Background AI DJ wave auto-refill: when an activeDjSession is set and ≤4 unplayed
   * DJ tracks remain in queue, silently requests 5–6 more from AI DJ in the same direction.
   * Throttled: only one request at a time, with 3-second retry on failure.
   */
  let djWaveRetryTimer: ReturnType<typeof setTimeout> | undefined
  const ensureDjWave = async (): Promise<void> => {
    const s = get()
    if (!s.activeDjSession) return
    const unplayedDjCount = s.queue.slice(s.index + 1).filter((t) => s.djWaveIds.has(t.id)).length
    const currentIsDj = Boolean(s.current && s.djWaveIds.has(s.current.id))
    // The user switched to another playlist / wave: the DJ no longer leads the queue
    if (!s.waveMode || (!currentIsDj && unplayedDjCount === 0)) {
      set({ activeDjSession: null })
      return
    }
    const djReady = s.settings.aiDjProvider === 'wave_builtin' || s.settings.aiDjHasKey
    if (!djReady || djWaveLoading || s.djChatBusy || unplayedDjCount > 3) return

    djWaveLoading = true
    const session = s.activeDjSession
    const seq = djSessionSeq
    // Voice intro only on every 3rd background refill, the rest are silent
    const speakThisTime = djRefillCount++ % 3 === 2

    try {
      const curState = get()
      // Repeats are blocked in the main process (DJ played history + current queue)
      const autoMessage = `Продолжай эфир в том же направлении: ${session.prompt.slice(0, 220)}. Добавь 8-10 новых треков строго в этом же стиле, без повторов.`

      const res = await window.api.djChat({
        message: autoMessage,
        history: [],
        persona: curState.settings.aiDjPersona,
        intent: 'wave',
        sessionRules: session.rules || undefined,
        silent: !speakThisTime,
        maxTracks: 8,
        currentTrack: curState.current
          ? { id: curState.current.id, artist: curState.current.artist, title: curState.current.title, genre: curState.current.genre, bpm: curState.current.bpm }
          : null,
        queueTracks: curState.queue.map((q) => ({ id: q.id, artist: q.artist, title: q.title }))
      })

      // The user changed the direction or left the DJ wave while the request was in flight
      if (seq !== djSessionSeq || !get().activeDjSession) return

      if (res.ok && res.remainingRequests != null) {
        set({ djRemainingRequests: res.remainingRequests })
      }
      if (!res.ok || res.mode === 'chat_only' || !res.tracks.length) {
        const stNow = get()
        const queueEnded = stNow.queue.length - 1 - stNow.index <= 0
        if (queueEnded || (!res.ok && res.limitExceeded)) {
          // DJ cannot continue: hand the queue back to the regular wave so music never stops
          console.warn('[AI DJ refill]', queueEnded ? 'Queue ended' : 'Limit exceeded', { ok: res.ok, limitExceeded: !res.ok && res.limitExceeded })
          set({ activeDjSession: null, ...((!res.ok && res.limitExceeded) ? { djRemainingRequests: 0 } : {}) })
          get().notify('AI DJ не смог продолжить волну — дальше играет обычная «Моя волна»')
          void ensureWave()
        } else if (!res.ok) {
          // 1 silent retry in 3 seconds instead of immediate failure
          console.warn('[AI DJ refill]', 'Request failed, will retry in 3s', { error: res.error })
          clearTimeout(djWaveRetryTimer)
          djWaveRetryTimer = setTimeout(() => {
            if (seq === djSessionSeq) void ensureDjWave()
          }, 3000)
        }
        return
      }

      const newPlayedKeys = new Set(session.playedKeys)
      for (const tr of res.tracks) newPlayedKeys.add(`${tr.artist} — ${tr.title}`)
      set((st) => ({ activeDjSession: st.activeDjSession ? { ...st.activeDjSession, playedKeys: newPlayedKeys } : null }))

      const st2 = get()
      const nextDjIds = new Set(st2.djWaveIds)
      for (const tr of res.tracks) nextDjIds.add(tr.id)
      const merged = [...st2.queue, ...res.tracks]
      set({ queue: merged, djWaveIds: nextDjIds })
      syncPrefetch(merged, st2.index)

      // Only speak if nothing is currently playing — avoid flooding the air
      const afterSettings = get().settings
      if (isDjVoiceActive(afterSettings) && res.reply && (res.audio || res.audioDataUrl) && !get().djSpeaking) {
        speakWithDucking({ text: res.reply, audio: res.audio, audioDataUrl: res.audioDataUrl, voice: afterSettings.aiDjVoice, persona: afterSettings.aiDjPersona, engine: res.engine })
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      console.warn('[AI DJ refill]', 'Exception', { error: errMsg, seq, currentSeq: djSessionSeq })
      // Silently retry once in 3s on network/parsing errors
      if (seq === djSessionSeq) {
        clearTimeout(djWaveRetryTimer)
        djWaveRetryTimer = setTimeout(() => {
          if (seq === djSessionSeq) void ensureDjWave()
        }, 3000)
      }
    } finally {
      djWaveLoading = false
    }
  }

  const triggerDjSpeech = async (req: DjSpeechRequest, afterSpeech?: (() => void) | null): Promise<void> => {
    const st = get().settings
    if (!isDjBackendReady(st) || !st.aiDjEnabled || !isDjVoiceActive(st)) {
      afterSpeech?.()
      return
    }
    const seq = ++djSpeechSeq
    try {
      const speech = await window.api.djSpeak(req)
      if (seq !== djSpeechSeq) return
      const curSt = get().settings
      if (!speech || !curSt.aiDjEnabled || !isDjVoiceActive(curSt)) {
        afterSpeech?.()
        return
      }
      speakWithDucking(speech, afterSpeech ?? null)
    } catch {
      if (seq !== djSpeechSeq) return
      afterSpeech?.()
    }
  }

  const startTrackPlayback = (
    queue: Track[],
    i: number,
    t: Track,
    prevTrack: Track | null,
    useCrossfade: boolean,
    forceOriginal = false
  ): void => {
    flushListeningSession()
    recorded = false
    crossfading = false
    playSeq++
    const thisPlaySeq = playSeq
    startListeningSession(t, thisPlaySeq)
    prefetchedScheduledForSeq = -1
    plannedShuffleIndex = null
    clearTimeout(prefetchDelayTimer)
    prefetchDelayTimer = undefined
    clearTimeout(discordDelayTimer)
    discordDelayTimer = undefined
    clearTimeout(tasteDelayTimer)
    tasteDelayTimer = undefined
    clearTimeout(waveRefillDelayTimer)
    waveRefillDelayTimer = undefined
    // Immediately abort any active background byte prefetch on track switch
    void window.api.cancelPrefetch().catch(() => undefined)
    retriedFreshForSeq = -1
    retriedOriginalForSeq = forceOriginal ? thisPlaySeq : -1
    lastPreEndPrefetchKey = ''
    pendingMomentStart = null
    momentJumpLockUntil = 0
    momentEndingSeq = -1
    userManuallySeekedSeq = -1
    cancelMicroFade()
    clearTimeout(errorSkipTimer)
    errorSkipTimer = undefined
    const playableUrl = forceOriginal
      ? streamUrl(t, true, true, false, thisPlaySeq)
      : prefetchManager.getPlayableUrl(t, false, thisPlaySeq)
    const isOfflineDisk =
      !forceOriginal &&
      (t.source === 'local' || get().cached.has(t.id) || get().offlineKeys.has(getOfflineTrackKey(t)))
    const isInstant = (!forceOriginal && prefetchManager.isBuffered(t.id)) || isOfflineDisk
    activePerf = {
      seq: thisPlaySeq,
      trackId: t.id,
      startedAt: performance.now(),
      resolveMs: 0,
      provider: isOfflineDisk ? 'CACHE' : 'INNERTUBE',
      prefetchedBytes: isInstant,
      resolved: isOfflineDisk,
      finalized: false
    }
    const nextMomentMode: MomentPlaybackMode = get().momentMode === 'abLoop' ? 'moments' : get().momentMode
    set({
      queue,
      index: i,
      current: t,
      progress: 0,
      buffered: isInstant ? t.duration || 0 : 0,
      duration: t.duration,
      loading: !isInstant,
      bookmarks: [],
      moments: [],
      momentMode: nextMomentMode,
      abLoop: null
    })
    syncMiniPlayer(true)
    const onFail = (err?: unknown): void => {
      // Ignore benign AbortError caused by rapid track switching or fresh-retry src swap
      if (playSeq !== thisPlaySeq) return
      const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : ''
      if (errName === 'AbortError') return
      console.warn('[Wave Player] audio.play() rejected:', {
        trackId: t.id,
        title: `${t.artist} — ${t.title}`,
        source: t.source,
        url: playableUrl,
        error: err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '')
      })
      set({ playing: false, loading: false })
    }

    // Ensure non-local tracks (including Deezer metadata tracks) are persisted in main SQLite
    // so the 127.0.0.1 stream proxy always resolves canonical metadata without 404 races.
    if (t.source !== 'local') {
      void window.api.upsert([t]).catch(() => undefined)
    }

    // t = 0 ms: start audio IMMEDIATELY before any non-critical side effects!
    if (useCrossfade && get().crossfade > 0 && prevTrack && prevTrack.id !== t.id) {
      crossfadeTo(playableUrl, get().crossfade, onFail, () => {
        prefetchManager.releaseTrack(prevTrack.id)
      })
    } else {
      playImmediate(playableUrl, onFail, () => {
        if (prevTrack && prevTrack.id !== t.id) prefetchManager.releaseTrack(prevTrack.id)
      })
    }

    // Immediate Wave Sync v2 Handoff publication (preserving WaveHandoffState contract untouched),
    // while deferring Realtime Presence + Discord RPC to +400 ms!
    broadcastHostJam(true, 0, 'track_change', { deferPresence: true })

    // Load bookmarks/moments asynchronously without blocking audio start
    const bSeq = ++bookmarkLoadSeq
    const bKey = getTrackBookmarkKey(t)
    void window.api
      .listBookmarks(bKey)
      .then((list) => {
        if (bSeq === bookmarkLoadSeq) set({ bookmarks: list })
      })
      .catch(() => undefined)
    void window.api
      .listMoments(bKey)
      .then((rawList) => {
        if (bSeq !== bookmarkLoadSeq) return
        const sorted = sortMoments(rawList)
        set({ moments: sorted })
        syncMiniPlayer(true)
        if (sorted.length > 0 && get().momentMode === 'moments' && userManuallySeekedSeq !== thisPlaySeq) {
          const firstStart = sorted[0].startSec
          if (firstStart > 0.25) {
            const activeEl = getActiveAudio()
            if (activeEl.readyState >= 1) {
              if (activeEl.currentTime < firstStart - 0.15) {
                momentJumpLockUntil = Date.now() + 320
                seekWithMicroFade(firstStart, (sec) => {
                  set({ progress: sec })
                  syncDiscord(true, sec)
                  if (get().miniOpen) syncMiniProgress(true)
                })
              }
            } else {
              pendingMomentStart = { seq: thisPlaySeq, sec: firstStart }
            }
          }
        }
      })
      .catch(() => undefined)

    // +350 ms: wave queue refill check (cancelled on rapid skip)
    waveRefillDelayTimer = setTimeout(() => {
      waveRefillDelayTimer = undefined
      if (thisPlaySeq !== playSeq) return
      void ensureDjWave()
      void ensureWave()
    }, 350)

    // +400 ms: Discord RPC & Realtime Presence (cancelled on rapid skip)
    discordDelayTimer = setTimeout(() => {
      discordDelayTimer = undefined
      if (thisPlaySeq !== playSeq) return
      const curState = get()
      const el = getActiveAudio()
      const isNowPlaying = !el.paused && !el.ended ? true : curState.playing
      syncDiscord(isNowPlaying, isFinite(el.currentTime) ? el.currentTime : 0)
      socialManager.updateMyPresence(isNowPlaying, trackToJamMeta(curState.current))
    }, 400)

    // +1500 ms: taste/history played tracking for new track (cancelled on rapid skip)
    tasteDelayTimer = setTimeout(() => {
      tasteDelayTimer = undefined
      if (thisPlaySeq !== playSeq) return
      void window.api.djRecordPlayed({ artist: t.artist, title: t.title }).catch(() => undefined)
    }, 1500)
  }

  const playAt = (
    rawQueue: Track[],
    rawIndex: number,
    useCrossfade = false,
    djEventOverride?: DjSpeechRequest,
    skipDjIntro = false
  ): void => {
    // Interrupt any previous DJ speech if user manually switches or launches another track
    cancelDjSpeech(false)

    let queue = rawQueue
    let i = rawIndex
    if (get().waveMode && i > WAVE_HISTORY_LIMIT) {
      const trim = i - WAVE_HISTORY_LIMIT
      queue = queue.slice(trim)
      i = i - trim
    }
    const t = queue[i]
    if (!t) return
    const prevTrack = get().current

    // Start playback immediately, then let AI DJ smoothly duck music to 22% over the intro like live radio
    startTrackPlayback(queue, i, t, prevTrack, useCrossfade)

    const s = get()
    if (!skipDjIntro && isDjBackendReady(s.settings) && s.settings.aiDjEnabled && isDjVoiceActive(s.settings)) {
      let shouldSpeak = false
      let req: DjSpeechRequest | null = null
      if (djEventOverride) {
        djTracksCounter = 0
        shouldSpeak = true
        req = { ...djEventOverride, nextTrack: t, prevTrack: prevTrack ?? undefined }
      } else {
        djTracksCounter++
        const intervalTracks = s.settings.aiDjFrequency || 3
        if (djTracksCounter >= intervalTracks) {
          djTracksCounter = 0
          shouldSpeak = true
          const isManual = s.manualWaveIds.has(t.id)
          req = { event: isManual ? 'manual' : 'track', nextTrack: t, prevTrack: prevTrack ?? undefined }
        }
      }

      if (shouldSpeak && req) {
        void triggerDjSpeech(req)
      }
    }

    // Zero-CPU local remark between tracks controlled by agentTalkativeness (voiced via TTS if enabled)
    const talkInterval = TALKATIVENESS_INTERVALS[s.settings.agentTalkativeness] ?? 0
    if (
      talkInterval > 0 &&
      prevTrack &&
      prevTrack.id !== t.id &&
      !isVoiceListening() &&
      !isVoiceStarting() &&
      !isTtsSpeaking()
    ) {
      agentInterTrackCounter++
      const now = Date.now()
      const cooldownReady = now - agentInterTrackLastAt >= AGENT_INTER_TRACK_COOLDOWN_MS
      if (agentInterTrackCounter >= talkInterval && cooldownReady) {
        agentInterTrackCounter = 0
        agentInterTrackLastAt = now
        const quip = pickInterTrackQuip(s.settings.agentPersona, t, s.settings.agentUserName)
        clearTimeout(agentInterTrackTimer)
        set({ agentInterTrackBanner: { text: quip.replyText, emotion: quip.emotion } })
        void emitAgentReply({
          replyText: quip.replyText,
          emotion: quip.emotion,
          actions: [],
          source: 'inter_track',
          voiceCueKey: 'between_tracks',
          timestamp: now
        })
        agentInterTrackTimer = setTimeout(() => {
          set({ agentInterTrackBanner: null })
        }, s.settings.agentVoiceEnabled ? 9500 : 5500)
      }
    }
  }

  for (const el of decks) {
    const syncBufferedFromDeck = (): void => {
      if (!isActiveAudio(el)) return
      const nextBuf = readAudioBufferedEnd(el)
      const prevBuf = get().buffered
      const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : get().duration
      if (Math.abs(nextBuf - prevBuf) >= 0.4 || (dur > 0 && nextBuf >= dur - 0.1 && prevBuf < dur - 0.1)) {
        set({ buffered: nextBuf })
      }
    }
    el.addEventListener('progress', syncBufferedFromDeck)
    el.addEventListener('loadeddata', syncBufferedFromDeck)
    el.addEventListener('canplay', syncBufferedFromDeck)
    el.addEventListener('canplaythrough', syncBufferedFromDeck)
    el.addEventListener('timeupdate', () => {
      if (!isActiveAudio(el)) return
      const s = get()
      if (listeningSession && !el.paused && !el.ended && s.current && listeningSession.track.id === s.current.id) {
        const now = Date.now()
        if (listeningSession.lastTickMs !== null) {
          const dt = Math.max(0, Math.min(2, (now - listeningSession.lastTickMs) / 1000))
          listeningSession.accumulatedSec += dt
        }
        listeningSession.lastTickMs = now
        if (!listeningSession.recordedRowId && listeningSession.accumulatedSec >= MIN_HISTORY_LISTEN_SEC) {
          commitListeningSession(listeningSession)
        }
      }
      const cur = el.currentTime
      const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.duration
      // Avoid unnecessary React re-renders in the main window while hidden/minimized or for sub-200ms jitter
      if (!s.windowHidden) {
        const nextBuf = readAudioBufferedEnd(el)
        const prevBuf = s.buffered
        const bufChanged = Math.abs(nextBuf - prevBuf) >= 0.4 || (dur > 0 && nextBuf >= dur - 0.1 && prevBuf < dur - 0.1)
        const progChanged =
          Math.abs(cur - s.progress) >= 0.2 || cur < 0.25 || (dur > 0 && dur - cur < 1.5)
        if (bufChanged) {
          set({ progress: cur, buffered: nextBuf })
        } else if (progChanged) {
          set({ progress: cur })
        }
      }
      if (s.miniOpen) syncMiniProgress(false)
      // A-B Loop between two saved bookmarks or a single moment segment
      if (s.abLoop?.active && s.abLoop.endSec > s.abLoop.startSec + 0.25) {
        if (cur >= s.abLoop.endSec - 0.05 && Date.now() >= momentJumpLockUntil) {
          momentJumpLockUntil = Date.now() + 280
          seekWithMicroFade(s.abLoop.startSec, (sec) => {
            set({ progress: sec })
            syncDiscord(true, sec)
            if (get().miniOpen) syncMiniProgress(true)
          })
          return
        }
      } else if (
        s.momentMode === 'moments' &&
        s.moments.length > 0 &&
        s.playing &&
        Date.now() >= momentJumpLockUntil
      ) {
        const decision = evaluateMomentPlayback(cur, s.moments)
        if (decision.action === 'jump') {
          momentJumpLockUntil = Date.now() + 280
          seekWithMicroFade(decision.targetSec, (sec) => {
            set({ progress: sec })
            syncDiscord(true, sec)
            if (get().miniOpen) syncMiniProgress(true)
          })
          return
        }
        if (decision.action === 'end_track') {
          if (s.repeat === 'one') {
            momentJumpLockUntil = Date.now() + 320
            seekWithMicroFade(s.moments[0].startSec, (sec) => {
              set({ progress: sec })
              syncDiscord(true, sec)
              if (get().miniOpen) syncMiniProgress(true)
            })
            return
          }
          if (momentEndingSeq !== playSeq) {
            momentEndingSeq = playSeq
            void s.next(true, false)
            return
          }
        }
      }
      // Sleep timer "trackEnd" mode: smooth 10s fade-out before track ends
      if (s.sleepTimer.mode === 'trackEnd' && isFinite(dur) && dur > 12) {
        const left = dur - cur
        if (left <= 10) setSleepFadeMultiplier(Math.max(0, left / 10))
        else setSleepFadeMultiplier(1)
      }
      const momentsActive = s.momentMode === 'moments' && s.moments.length > 0 && !s.abLoop?.active
      const effectiveEnd = momentsActive ? s.moments[s.moments.length - 1].endSec : dur
      // Pre-resolve & cache next track stream URL ~15s before current track (or last moment) ends (event-driven, zero setInterval)
      if (
        s.playing &&
        s.current &&
        isFinite(effectiveEnd) &&
        effectiveEnd > 15 &&
        effectiveEnd - cur <= 15 &&
        !s.abLoop?.active &&
        s.repeat !== 'one'
      ) {
        const nextIdx = resolveUpcomingIndex(s.queue, s.index, s.shuffle, s.waveMode, s.repeat)
        const nextCandidate = nextIdx >= 0 ? s.queue[nextIdx] : undefined
        if (nextCandidate && nextCandidate.id !== s.current.id) {
          const preKey = `${s.current.id}->${nextCandidate.id}`
          if (lastPreEndPrefetchKey !== preKey) {
            lastPreEndPrefetchKey = preKey
            prefetchManager.ensureTrackReady(nextCandidate)
          }
        }
      }
      if (
        s.crossfade > 0 &&
        !crossfading &&
        !s.abLoop?.active &&
        !momentsActive &&
        s.playing &&
        s.repeat !== 'one' &&
        s.sleepTimer.mode !== 'trackEnd' &&
        dur > s.crossfade * 2 + 2 &&
        dur - cur <= s.crossfade
      ) {
        const hasNext = s.waveMode || s.repeat === 'all' || (s.shuffle && s.queue.length > 1) || s.index + 1 < s.queue.length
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
      if (!isActiveAudio(el)) return
      if (pendingMomentStart && pendingMomentStart.seq === playSeq && userManuallySeekedSeq !== playSeq) {
        const target = pendingMomentStart.sec
        pendingMomentStart = null
        const maxDur = isFinite(el.duration) && el.duration > 1 ? el.duration - 0.1 : target
        const clamped = Math.max(0, Math.min(target, maxDur))
        momentJumpLockUntil = Date.now() + 320
        el.currentTime = clamped
        set({ progress: clamped })
        syncDiscord(true, clamped)
        if (get().miniOpen) syncMiniProgress(true)
      }
      if (!pendingGuestSeek) return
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
        consecutivePlayErrors = 0
        clearTimeout(errorSkipTimer)
        errorSkipTimer = undefined

        // Finalize WavePerf telemetry on first `playing` event for this track start
        let perfPatch: { lastPerf?: WavePerfMetrics } = {}
        if (activePerf && activePerf.seq === playSeq && !activePerf.finalized) {
          activePerf.finalized = true
          const totalMs = Math.max(1, Math.round(performance.now() - activePerf.startedAt))
          const resolveMs = activePerf.resolved ? Math.min(totalMs, Math.max(0, Math.round(activePerf.resolveMs))) : 0
          const bufferMs = Math.max(0, totalMs - resolveMs)
          const formatted = `[WavePerf] ${activePerf.provider} prefetched=${activePerf.prefetchedBytes} resolve=${resolveMs}ms buffer=${bufferMs}ms total=${totalMs}ms`
          console.info(formatted)
          perfPatch = {
            lastPerf: {
              trackId: activePerf.trackId,
              provider: activePerf.provider,
              prefetchedBytes: activePerf.prefetchedBytes,
              resolveMs,
              bufferMs,
              totalMs,
              formatted,
              timestamp: Date.now()
            }
          }
        }

        if (listeningSession && listeningSession.lastTickMs === null) {
          listeningSession.lastTickMs = Date.now()
        }
        set({ playing: true, loading: false, ...perfPatch })
        syncMiniPlayer(true)
        broadcastHostJam(true, undefined, 'play', { deferPresence: true })

        // Schedule +2000ms background 512 KB byte prefetch AFTER current track is really playing!
        if (prefetchedScheduledForSeq !== playSeq) {
          prefetchedScheduledForSeq = playSeq
          const st = get()
          scheduleDelayedPrefetch(st.queue, st.index, playSeq)
        }

        // Update Discord/Presence once audio is actually playing (respecting +400ms debounce)
        const seqAtPlay = playSeq
        clearTimeout(discordDelayTimer)
        discordDelayTimer = setTimeout(() => {
          discordDelayTimer = undefined
          if (seqAtPlay !== playSeq) return
          syncDiscord(true)
          socialManager.updateMyPresence(true, trackToJamMeta(get().current))
        }, 400)
      }
    })
    el.addEventListener('pause', () => {
      if (isActiveAudio(el)) {
        // Ignore transient pause event fired while a new track is still loading at 0:00
        if (get().loading && el.currentTime < 0.05) return
        if (listeningSession) {
          if (listeningSession.lastTickMs !== null) {
            const dt = Math.max(0, Math.min(2, (Date.now() - listeningSession.lastTickMs) / 1000))
            listeningSession.accumulatedSec += dt
            listeningSession.lastTickMs = null
          }
          if (listeningSession.accumulatedSec >= MIN_HISTORY_LISTEN_SEC) {
            commitListeningSession(listeningSession)
          }
        }
        set({ playing: false })
        syncMiniPlayer(true)
        syncDiscord(false)
        const skipHandoff = Date.now() < suppressPauseHandoffUntil
        broadcastHostJam(false, undefined, 'pause', { skipHandoff })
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
      const curTrack = get().current
      const loop = get().abLoop
      if (loop?.active && loop.endSec > loop.startSec + 0.25) {
        el.currentTime = loop.startSec
        set({ progress: loop.startSec })
        void el.play().catch(() => undefined)
        syncDiscord(true, loop.startSec)
        return
      }
      // Guard against premature `ended` (e.g. truncated stream or 0:10 broken container on a full track >45s)
      const reportedDur = isFinite(el.duration) && el.duration > 0 ? el.duration : 0
      const momentsActive = get().momentMode === 'moments' && get().moments.length > 0
      if (
        curTrack &&
        curTrack.source !== 'local' &&
        curTrack.duration > 45 &&
        !momentsActive &&
        el.currentTime < 25 &&
        (reportedDur === 0 || reportedDur < 25) &&
        retriedOriginalForSeq !== playSeq
      ) {
        const seqAtEnd = playSeq
        retriedFreshForSeq = seqAtEnd
        retriedOriginalForSeq = seqAtEnd
        prefetchManager.invalidateTrack(curTrack.id)
        console.warn('[Wave Player] Premature ended (<25s for full track), retrying via global cascade:', {
          trackId: curTrack.id,
          title: `${curTrack.artist} — ${curTrack.title}`,
          source: curTrack.source,
          expectedDuration: curTrack.duration,
          reportedDuration: reportedDur,
          currentTime: el.currentTime,
          src: el.currentSrc || el.src
        })
        set({ loading: true })
        el.src = streamUrl(curTrack, true, true)
        el.currentTime = 0
        void el.play().catch(() => undefined)
        return
      }
      if (get().sleepTimer.mode === 'trackEnd') {
        flushListeningSession({ forceShortEnd: true })
        clearInterval(sleepInterval)
        pauseAllDecks()
        setSleepFadeMultiplier(1)
        set({ playing: false, sleepTimer: { mode: 'off' } })
        syncMiniPlayer(true)
        get().notify('Таймер сна: воспроизведение остановлено')
        return
      }
      flushListeningSession({ forceShortEnd: true })
      if (!crossfading) void get().next(true, false)
    })
    el.addEventListener('error', () => {
      const curTrack = get().current
      if (!isActiveAudio(el) || !curTrack) return
      const seqAtError = playSeq
      const mediaErr = el.error
      const codeNames: Record<number, string> = {
        1: 'MEDIA_ERR_ABORTED',
        2: 'MEDIA_ERR_NETWORK',
        3: 'MEDIA_ERR_DECODE',
        4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
      }
      const errInfo = {
        trackId: curTrack.id,
        title: `${curTrack.artist} — ${curTrack.title}`,
        source: curTrack.source,
        url: el.currentSrc || el.src,
        code: mediaErr?.code ?? 0,
        codeName: mediaErr ? (codeNames[mediaErr.code] ?? 'UNKNOWN') : 'NONE',
        message: mediaErr?.message || '',
        networkState: el.networkState,
        readyState: el.readyState
      }

      // Step 1: perform 1 automatic forceFresh re-resolve (blacklisting failed URL for 5 min) before skipping
      if (retriedFreshForSeq !== seqAtError && curTrack.source !== 'local') {
        retriedFreshForSeq = seqAtError
        console.warn('[Wave Player] Playback error, blacklisting URL (5m) and retrying with forceFresh=1:', errInfo)
        prefetchManager.invalidateTrack(curTrack.id)
        set({ loading: true })
        void window.api
          .reportStreamError(curTrack.id, false)
          .catch(() => undefined)
          .finally(() => {
            if (playSeq !== seqAtError) return
            el.src = streamUrl(curTrack, true, false, false, seqAtError)
            el.currentTime = 0
            void el.play().catch(() => undefined)
          })
        return
      }

      // Step 1b: perform 1 automatic global uncensored fallback re-resolve before skipping
      if (retriedOriginalForSeq !== seqAtError && curTrack.source !== 'local') {
        retriedOriginalForSeq = seqAtError
        console.warn('[Wave Player] Playback error after fresh retry, retrying via global cascade:', errInfo)
        prefetchManager.invalidateTrack(curTrack.id)
        set({ loading: true })
        void window.api
          .reportStreamError(curTrack.id, false)
          .catch(() => undefined)
          .finally(() => {
            if (playSeq !== seqAtError) return
            el.src = streamUrl(curTrack, true, true, false, seqAtError)
            el.currentTime = 0
            void el.play().catch(() => undefined)
          })
        return
      }

      // Step 2: guard against infinite skip loops when network/provider is down (stop after 3 consecutive failures)
      consecutivePlayErrors++
      recorded = true
      console.error('[Wave Player] Track playback failed permanently:', {
        ...errInfo,
        consecutivePlayErrors,
        maxConsecutivePlayErrors: MAX_CONSECUTIVE_PLAY_ERRORS
      })
      if (consecutivePlayErrors >= MAX_CONSECUTIVE_PLAY_ERRORS) {
        consecutivePlayErrors = 0
        clearTimeout(errorSkipTimer)
        errorSkipTimer = undefined
        el.pause()
        set({ playing: false, loading: false })
        syncMiniPlayer(true)
        get().notify(
          `Воспроизведение остановлено: ${MAX_CONSECUTIVE_PLAY_ERRORS} трека подряд не удалось загрузить. Проверьте сеть или попробуйте позже.`
        )
        return
      }

      get().notify(`Не удалось воспроизвести «${curTrack.title}» — перехожу к следующему треку`)
      clearTimeout(errorSkipTimer)
      errorSkipTimer = setTimeout(() => {
        if (playSeq !== seqAtError) return
        if (get().repeat === 'one') {
          pauseAllDecks()
          set({ playing: false, loading: false })
          syncMiniPlayer(true)
          return
        }
        void get().next(true, false)
      }, 600)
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

  const savedVolume = load('volume', 0.8)
  const volume = Number.isFinite(savedVolume) ? Math.max(0, Math.min(1, savedVolume)) : 0.8
  let lastAudibleVolume = volume || load('lastAudibleVolume', 0.8) || 0.8
  setMasterVolume(volume)
  const rawEq = load<number[]>('eq', [])
  const eq = rawEq.length === 10 ? rawEq : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const eqEnabled = load('eqEnabled', true)
  setEqGains(eqEnabled ? eq : eq.map(() => 0))
  const crossfade = load('crossfade', 4)
  const rawSavedSink = load<string>('sinkId', 'default')
  const sinkId = rawSavedSink && rawSavedSink.trim() ? rawSavedSink.trim() : 'default'
  const savedEffects = load<AudioEffectsState>('audioEffects', DEFAULT_AUDIO_EFFECTS)
  const audioEffects: AudioEffectsState = {
    slowedReverb: Boolean(savedEffects?.slowedReverb),
    nightcore: Boolean(savedEffects?.nightcore && !savedEffects?.slowedReverb),
    audio8d: Boolean(savedEffects?.audio8d)
  }
  setAudioEffects(audioEffects)

  return {
    view: 'home',
    navHistory: ['home'],
    navIndex: 0,
    globalSearchQuery: '',
    libraryTab: 'all',
    sidebarCollapsed: load<boolean>('sidebarCollapsed', false),
    queue: [],
    index: -1,
    current: null,
    playing: false,
    loading: false,
    progress: 0,
    buffered: 0,
    duration: 0,
    volume,
    crossfade,
    repeat: load<Repeat>('repeat', 'off'),
    shuffle: load('shuffle', false),
    waveMode: false,
    waveSource: load<WaveSource>('waveSource', 'auto'),
    activeVibe: '',
    recentRadios: [],
    activeRadio: null,
    activeRadioSeed: null,
    activeRadioLoading: false,
    playingRadio: null,
    followedArtists: [],
    followedArtistsLoaded: false,
    activeDjAlbum: null,
    djAlbumLoading: false,
    djAlbumPromptHint: '',
    playingDjAlbumId: null,
    djAlbumModalOpen: false,
    activeArtist: null,
    activeArtistHint: null,
    activeArtistLoading: false,
    activeArtistLoadingMore: false,
    activeArtistLoadMoreFailed: false,
    playingArtistId: null,
    blendFriend: null,
    activeReactions: [],
    waveBlacklist: [],
    dislikePrompt: null,
    manualWaveIds: new Set(),
    djWaveIds: new Set(),
    activeDjSession: null,
    djChatOpen: false,
    djChatFocusSeq: 0,
    djChatMessages: [],
    djChatBusy: false,
    agentMessages: [],
    agentBusy: false,
    agentSttStatus: null,
    agentTtsStatus: null,
    agentHotkeyStatus: null,
    agentInterTrackBanner: null,
    djSpeaking: false,
    djVoicePreviewBusy: false,
    djCaption: '',
    djRemainingRequests: null,
    djDailyLimit: 20,
    prefetchInfo: prefetchManager.getInfo(),
    sleepTimer: { mode: 'off' },
    sinkId,
    lyricsOpen: false,
    compact: false,
    miniOpen: false,
    windowHidden: false,
    windowActive: true,
    ambient: ['rgba(29, 185, 84, 0.45)', 'rgba(0, 245, 212, 0.32)'],
    liked: new Set(),
    cached: new Set(),
    offlineKeys: new Set(),
    offlineTracks: [],
    listeningHistory: [],
    listeningStats: null,
    offlineCacheStats: { trackCount: 0, totalBytes: 0, totalMb: 0, cachePath: '' },
    streamCacheStats: {
      totalBytes: 0,
      totalMb: 0,
      maxBytes: 250 * 1024 * 1024,
      maxMb: 250,
      entryCount: 0,
      completeCount: 0,
      prefixCount: 0,
      cachePath: ''
    },
    lastPerf: null,
    downloading: new Set(),
    fallbacks: {},
    settings: {
      crossSyncLikes: false,
      preferGlobalUncensored: true,
      yandexQuality: '320',
      superWaveMix: { yandex: 35, spotify: 30, soundcloud: 20, local: 15 },
      minimizeToTray: true,
      aiDjEnabled: false,
      aiDjVoiceEnabled: true,
      aiDjPersona: 'night_host',
      aiDjFrequency: 3,
      aiDjVoice: 'dmitry',
      aiDjProvider: 'wave_builtin',
      aiDjModel: 'wave-ai',
      aiDjHasKey: false,
      aiDjKeyMasked: '',
      agentPersona: 'cute_anime',
      agentUserName: '',
      agentTalkativeness: 'rare',
      agentCustomPrompt: '',
      agentHotkey: DEFAULT_AGENT_HOTKEY,
      agentSttIdleUnloadMin: 4,
      agentVoiceEnabled: true,
      agentVoiceVolume: 0.9,
      agentAvatarHair: 'neon_cyan',
      agentAvatarEyes: 'cyan',
      agentAvatarAccessory: 'headphones',
      discordRpcEnabled: true,
      autoGainEnabled: true,
      autoGainLevel: 'standard',
      audioOutputDeviceId: 'default',
      customBgEnabled: false,
      customBgFile: '',
      customBgVersion: 0,
      customBgBlur: 16,
      customBgDim: 55,
      customBgGlassOpacity: 55,
      customBgPauseOnHide: true,
      newYearThemeEnabled: false,
      snowEnabled: false,
      snowIntensity: 65,
      snowSpeed: 1.0,
      snowScale: 1.0,
      discoveryMode: 'balanced',
      waveTimeAdapt: true,
      gameModeEnabled: false,
      suspendGraphicsInBackground: true
    },
    downloadProgress: null,
    transferProgress: null,
    localPlaylists: [],
    daylistState: null,
    openedLocalPlaylistId: null,
    openedLocalPlaylistTracks: [],
    editingPlaylist: null,
    deletingPlaylist: null,
    spotify: { connected: false },
    spotifyBusy: false,
    spotifyPlaylists: [],
    yandex: { connected: false },
    yandexBusy: false,
    yandexPlaylists: [],
    soundcloud: { connected: false },
    soundcloudBusy: false,
    soundcloudImporting: false,
    soundcloudPlaylists: [],
    youtube: { connected: false },
    youtubeBusy: false,
    youtubeImporting: false,
    youtubePlaylists: [],
    social: socialManager.getState(),
    cloudSync: cloudSync.getState(),
    cloudSyncStatus: cloudSync.getStatus(),
    friendsOpen: false,
    authModalOpen: false,
    unlockModalOpen: false,
    discordStatus: { enabled: true, connected: false },
    updateStatus: { state: 'idle', currentVersion: '3.2.1' },
    updateDismissed: false,
    jam: jamManager.getState(),
    jamOpen: false,
    audioEffects,
    bookmarks: [],
    moments: [],
    momentMode: 'moments',
    abLoop: null,
    eq,
    eqEnabled,
    toast: '',

    dismissRemoteHandoff: () => {
      socialManager.dismissRemoteHandoff()
    },

    acceptRemoteHandoff: async () => {
      const handoff = get().social.remoteHandoff
      if (!handoff?.track?.title) return
      await socialManager.claimRemoteHandoff(handoff)

      // Apply transferred audio effect preset
      const preset = (handoff.effectPreset || 'normal').toLowerCase()
      const nextFx: AudioEffectsState = {
        ...DEFAULT_AUDIO_EFFECTS,
        nightcore: preset === 'nightcore',
        slowedReverb: preset === 'slowed_reverb' || preset === 'slowed'
      }
      setAudioEffects(nextFx)
      save('audioEffects', nextFx)
      set({ audioEffects: nextFx })

      const hydratedMain = hydrateCompactTrack(handoff.track)
      if (!hydratedMain) return
      const hydratedQueue = (handoff.queue ?? [])
        .map((ct) => hydrateCompactTrack(ct))
        .filter((t): t is Track => Boolean(t))
      const queue = hydratedQueue.length ? hydratedQueue : [hydratedMain]
      const startIndex = Math.max(0, Math.min(handoff.queueIndex ?? 0, queue.length - 1))
      const targetMs = computeCompensatedHandoffPositionMs(handoff)
      const targetSec = targetMs / 1000

      playAt(queue, startIndex, false)
      if (targetSec > 1) {
        const expectedSeq = playSeq
        let applied = false
        let fallbackTimer: ReturnType<typeof setTimeout> | undefined
        const el = getActiveAudio()
        const applyTargetSeek = (): void => {
          if (applied || playSeq !== expectedSeq) return
          const curEl = getActiveAudio()
          if (!Number.isFinite(curEl.duration) || curEl.duration <= 2) return
          applied = true
          if (fallbackTimer) {
            clearTimeout(fallbackTimer)
            fallbackTimer = undefined
          }
          curEl.removeEventListener('loadedmetadata', applyTargetSeek)
          curEl.currentTime = Math.min(targetSec, Math.max(0, curEl.duration - 1))
          set({ progress: curEl.currentTime })
        }
        el.addEventListener('loadedmetadata', applyTargetSeek, { once: true })
        fallbackTimer = setTimeout(() => {
          fallbackTimer = undefined
          applyTargetSeek()
          el.removeEventListener('loadedmetadata', applyTargetSeek)
        }, 1200)
      }
      // Overwrite prefs["handoff"] with this desktop device so re-sync never resurrects the claimed card
      socialManager.publishHandoffState(
        {
          track: queue[startIndex] ?? hydratedMain,
          queue,
          queueIndex: startIndex,
          positionMs: Math.round(targetSec * 1000),
          isPlaying: true,
          effectPreset: preset || 'normal'
        },
        { reason: 'play', forcePersist: true }
      )
      get().notify(`Продолжаем с ${handoff.deviceName}: ${handoff.track.artist} — ${handoff.track.title}`)
    },

    setView: (view) => {
      const prevView = get().view
      if (prevView === 'artist' && view !== 'artist') {
        get().cancelArtistLoad()
      }
      set((s) => {
        if (s.view === view) return { lyricsOpen: false }
        const trimmed = s.navHistory.slice(0, s.navIndex + 1)
        const nextHistory = [...trimmed, view].slice(-40)
        return {
          view,
          lyricsOpen: false,
          navHistory: nextHistory,
          navIndex: nextHistory.length - 1
        }
      })
    },

    goBack: () => {
      const prev = get()
      if (prev.navIndex <= 0) return
      const nextIdx = prev.navIndex - 1
      const nextView = prev.navHistory[nextIdx]
      if (prev.view === 'artist' && nextView !== 'artist') {
        get().cancelArtistLoad()
      }
      set({
        view: nextView,
        navIndex: nextIdx,
        lyricsOpen: false
      })
    },

    goForward: () => {
      const prev = get()
      if (prev.navIndex >= prev.navHistory.length - 1) return
      const nextIdx = prev.navIndex + 1
      const nextView = prev.navHistory[nextIdx]
      if (prev.view === 'artist' && nextView !== 'artist') {
        get().cancelArtistLoad()
      }
      set({
        view: nextView,
        navIndex: nextIdx,
        lyricsOpen: false
      })
    },

    setGlobalSearchQuery: (globalSearchQuery) => set({ globalSearchQuery }),

    openGlobalSearch: (q) => {
      if (q !== undefined) set({ globalSearchQuery: q })
      get().setView('search')
    },

    setLibraryTab: (libraryTab) => set({ libraryTab }),

    openLibraryTab: (libraryTab) => {
      set({
        libraryTab,
        ...(libraryTab !== 'playlists' ? { openedLocalPlaylistId: null, openedLocalPlaylistTracks: [] } : {})
      })
      get().setView('library')
    },

    toggleSidebarCollapsed: () =>
      set((s) => {
        const next = !s.sidebarCollapsed
        save('sidebarCollapsed', next)
        return { sidebarCollapsed: next }
      }),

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

    addMoment: async (startSec, endSec, label) => {
      const cur = get().current
      if (!cur) return false
      const key = getTrackBookmarkKey(cur)
      const el = getActiveAudio()
      const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : get().duration || cur.duration || undefined
      const res = await window.api.addMoment(key, startSec, endSec, label, dur)
      if (!res.ok) {
        get().notify(res.error || 'Не удалось сохранить момент')
        return false
      }
      if (get().current && getTrackBookmarkKey(get().current!) === key) {
        set({ moments: sortMoments(res.moments) })
        syncMiniPlayer(true)
      }
      if (res.moment) cloudSync.markMomentAdded(res.moment)
      const rangeText = `${formatTimecode(res.moment?.startSec ?? startSec)}–${formatTimecode(res.moment?.endSec ?? endSec)}`
      get().notify(res.moment?.label ? `Момент сохранён: «${res.moment.label}» (${rangeText})` : `Момент сохранён (${rangeText})`)
      return true
    },

    deleteMoment: async (id) => {
      const victim = get().moments.find((m) => m.id === id)
      await window.api.deleteMoment(id)
      if (victim) cloudSync.markMomentDeleted(victim)
      set((s) => {
        const nextMoments = s.moments.filter((m) => m.id !== id)
        const wasLoopingThis = s.abLoop && (s.abLoop.startId === -id || s.abLoop.endId === -id)
        const nextLoop = wasLoopingThis ? null : s.abLoop
        const nextMode: MomentPlaybackMode =
          wasLoopingThis ? (nextMoments.length > 0 ? 'moments' : 'full') : s.momentMode
        return { moments: nextMoments, abLoop: nextLoop, momentMode: nextMode }
      })
      syncMiniPlayer(true)
      get().notify('Момент удалён')
    },

    setMomentMode: (mode) => {
      const s = get()
      if (mode === 'full') {
        set({ momentMode: 'full', abLoop: null })
        syncMiniPlayer(true)
        get().notify('Режим: играть трек целиком')
        return
      }
      if (mode === 'moments') {
        set({ momentMode: 'moments', abLoop: null })
        syncMiniPlayer(true)
        if (s.moments.length > 0) {
          const el = getActiveAudio()
          const decision = evaluateMomentPlayback(el.currentTime, s.moments)
          if (decision.action === 'jump') {
            momentJumpLockUntil = Date.now() + 280
            seekWithMicroFade(decision.targetSec, (sec) => {
              set({ progress: sec })
              syncDiscord(undefined, sec)
              if (get().miniOpen) syncMiniProgress(true)
            })
          } else if (decision.action === 'end_track') {
            momentJumpLockUntil = Date.now() + 280
            seekWithMicroFade(s.moments[0].startSec, (sec) => {
              set({ progress: sec })
              syncDiscord(undefined, sec)
              if (get().miniOpen) syncMiniProgress(true)
            })
          }
        }
        get().notify('Режим: только сохранённые моменты')
        return
      }
      if (mode === 'abLoop') {
        if (s.abLoop?.active) {
          set({ momentMode: 'abLoop' })
          syncMiniPlayer(true)
          return
        }
        if (s.moments.length > 0) {
          const cur = getActiveAudio().currentTime
          const activeSeg =
            s.moments.find((m) => cur >= m.startSec && cur <= m.endSec) ?? s.moments[0]
          get().setMomentAbLoop(activeSeg)
        } else if (s.bookmarks.length >= 2) {
          get().setAbLoop(s.bookmarks[0], s.bookmarks[s.bookmarks.length - 1])
        } else {
          get().notify('Добавьте момент или две закладки для A–B Loop')
        }
      }
    },

    setMomentAbLoop: (moment) => {
      const next: AbLoopState = {
        startId: -moment.id,
        endId: -moment.id,
        startSec: moment.startSec,
        endSec: moment.endSec,
        active: true
      }
      set({ abLoop: next, momentMode: 'abLoop' })
      syncMiniPlayer(true)
      const el = getActiveAudio()
      if (el.currentTime < next.startSec || el.currentTime >= next.endSec) {
        momentJumpLockUntil = Date.now() + 280
        seekWithMicroFade(next.startSec, (sec) => {
          set({ progress: sec })
          syncDiscord(undefined, sec)
        })
      }
      get().notify(`A–B Loop: ${formatTimecode(next.startSec)} → ${formatTimecode(next.endSec)}`)
    },

    seekToMoment: (moment) => {
      userManuallySeekedSeq = playSeq
      pendingMomentStart = null
      momentEndingSeq = -1
      momentJumpLockUntil = Date.now() + 300
      seekWithMicroFade(moment.startSec, (sec) => {
        set({ progress: sec })
        syncMiniPlayer(true)
        syncDiscord(undefined, sec)
        broadcastHostJam(undefined, sec, 'seek')
      })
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
      set({ abLoop: next, momentMode: 'abLoop' })
      syncMiniPlayer(true)
      const el = getActiveAudio()
      if (el.currentTime < next.startSec || el.currentTime >= next.endSec) {
        momentJumpLockUntil = Date.now() + 280
        seekWithMicroFade(next.startSec, (sec) => {
          set({ progress: sec })
          syncDiscord(undefined, sec)
        })
      }
      const fmtSec = (v: number): string => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`
      get().notify(`A-B Loop включён: ${fmtSec(next.startSec)} → ${fmtSec(next.endSec)}`)
    },

    clearAbLoop: () => {
      set((s) => ({
        abLoop: null,
        momentMode: s.moments.length > 0 ? 'moments' : 'full'
      }))
      syncMiniPlayer(true)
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
      syncMiniPlayer(true)
    },

    resetAudioEffects: () => {
      const next: AudioEffectsState = { ...DEFAULT_AUDIO_EFFECTS }
      setAudioEffects(next)
      save('audioEffects', next)
      set({ audioEffects: next })
      syncMiniPlayer(true)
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
      set((s) => ({
        updateStatus: { ...s.updateStatus, state: 'checking', error: undefined }
      }))
      const st = await window.api.checkUpdates()
      set({ updateStatus: st })
      if (st.state === 'not-available') {
        get().notify(
          st.isPackaged === false
            ? `Версия v${st.currentVersion} (автообновления активны в установленной сборке)`
            : `Установлена актуальная версия v${st.currentVersion}`
        )
      } else if (st.state === 'available' && st.latestVersion) {
        get().notify(`Найдена версия v${st.latestVersion} — скачиваю в фоне…`)
      } else if (st.state === 'downloaded' && st.latestVersion) {
        set({ updateDismissed: false })
        get().notify(`Версия v${st.latestVersion} готова к установке`)
      } else if (st.state === 'error' && st.error) {
        get().notify(`Ошибка проверки обновлений: ${st.error}`)
      }
    },

    installUpdate: async () => {
      await window.api.installUpdate()
    },

    dismissUpdateBanner: () => set({ updateDismissed: true }),

    refreshPlaylists: async () => {
      const { spotify, yandex, soundcloud, youtube } = get()
      const [localPlaylists, spotifyPlaylists, yandexPlaylists, soundcloudPlaylists, youtubePlaylists] =
        await Promise.all([
          window.api.localPlaylists(),
          spotify.connected ? window.api.spotifyPlaylists().catch(() => []) : Promise.resolve([]),
          yandex.connected ? window.api.yandexPlaylists().catch(() => []) : Promise.resolve([]),
          soundcloud.connected ? window.api.soundcloudPlaylists().catch(() => []) : Promise.resolve([]),
          youtube.connected ? window.api.youtubePlaylists().catch(() => []) : Promise.resolve([])
        ])
      set({ localPlaylists, spotifyPlaylists, yandexPlaylists, soundcloudPlaylists, youtubePlaylists })
    },

    updateSettings: async (patch) => {
      const seq = ++settingsUpdateSeq
      // Optimistically apply visual/slider patches immediately for smooth 60fps real-time preview
      set((st) => ({ settings: { ...st.settings, ...patch } }))
      const bgChanged =
        patch.customBgEnabled !== undefined ||
        patch.customBgFile !== undefined ||
        patch.customBgVersion !== undefined ||
        patch.customBgBlur !== undefined ||
        patch.customBgDim !== undefined ||
        patch.customBgGlassOpacity !== undefined ||
        patch.customBgPauseOnHide !== undefined ||
        patch.newYearThemeEnabled !== undefined ||
        patch.snowEnabled !== undefined ||
        patch.snowIntensity !== undefined ||
        patch.snowSpeed !== undefined ||
        patch.snowScale !== undefined || patch.gameModeEnabled !== undefined
      if (bgChanged) syncMiniPlayer(true)

      const next = await window.api.updateSettings(patch)
      if (seq === settingsUpdateSeq) {
        set({ settings: next })
        if (bgChanged) syncMiniPlayer(true)
      }
      if (patch.aiDjVoiceEnabled === false) {
        cancelDjSpeech(true)
      }
      if (patch.autoGainEnabled !== undefined || patch.autoGainLevel !== undefined) {
        setAutoGainConfig(next.autoGainEnabled, next.autoGainLevel)
      }
      if (patch.discordRpcEnabled) {
        setTimeout(() => syncDiscord(), 600)
      }
      cloudSync.markPreferencesChanged()
    },

    selectCustomBg: async () => {
      try {
        const res = await window.api.selectCustomBg()
        if (!res) return
        set({ settings: res.settings })
        syncMiniPlayer(true)
        const mb = (res.sizeBytes / (1024 * 1024)).toFixed(1)
        get().notify(`Кастомный фон загружен (${mb} МБ)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось загрузить фон')
      }
    },

    clearCustomBg: async () => {
      try {
        await window.api.clearCustomBg()
        const next = await window.api.getSettings()
        set({ settings: next })
        syncMiniPlayer(true)
        get().notify('Кастомный фон сброшен')
      } catch {
        get().notify('Не удалось сбросить фон')
      }
    },

    toggleNewYearTheme: async (enabled) => {
      const cur = get().settings
      if (enabled) {
        // Save previous glass/blur values so turning the preset off restores user's custom setup cleanly
        save('wave_pre_ny_glass', {
          blur: cur.customBgBlur,
          dim: cur.customBgDim,
          glassOpacity: cur.customBgGlassOpacity
        })
        await get().updateSettings({
          newYearThemeEnabled: true,
          snowEnabled: true,
          customBgBlur: 12,
          customBgDim: 40,
          customBgGlassOpacity: 52
        })
        get().notify('Тема «Новогодняя ночь» включена 🎄')
      } else {
        const prev = load<{ blur?: number; dim?: number; glassOpacity?: number } | null>('wave_pre_ny_glass', null)
        await get().updateSettings({
          newYearThemeEnabled: false,
          snowEnabled: false,
          ...(prev && typeof prev.blur === 'number' ? { customBgBlur: prev.blur } : {}),
          ...(prev && typeof prev.dim === 'number' ? { customBgDim: prev.dim } : {}),
          ...(prev && typeof prev.glassOpacity === 'number' ? { customBgGlassOpacity: prev.glassOpacity } : {})
        })
        get().notify(
          cur.customBgEnabled && cur.customBgFile
            ? 'Новогодняя тема отключена — возвращён ваш кастомный фон'
            : 'Новогодняя тема отключена'
        )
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

    refreshStreamCacheStats: async () => {
      try {
        const streamCacheStats = await window.api.getStreamCacheStats()
        set({ streamCacheStats })
      } catch {
        /* ignore */
      }
    },

    clearStreamCache: async () => {
      const streamCacheStats = await window.api.clearStreamCache()
      prefetchManager.cancelStale()
      set({ streamCacheStats })
      get().notify('Кэш потоков очищен')
    },

    refreshListeningHistory: async (search) => {
      try {
        const [hist, stats] = await Promise.all([
          window.api.historyGet({ limit: 500, ...(search ? { search } : {}) }),
          window.api.historyStats()
        ])
        set({ listeningHistory: hist, listeningStats: stats })
      } catch {
        /* preserve existing snapshot on transient IPC failure */
      }
    },

    clearListeningHistory: async () => {
      await window.api.historyClear()
      const stats = await window.api.historyStats().catch(() => null)
      set({ listeningHistory: [], listeningStats: stats })
      get().notify('История прослушиваний очищена')
    },

    setAmbient: (ambient) => {
      set({ ambient })
      syncMiniPlayer(true)
    },

    setWindowHidden: (windowHidden) => {
      const prev = get().windowHidden
      if (prev === windowHidden) return
      if (!windowHidden) {
        const el = getActiveAudio()
        const cur = Number.isFinite(el.currentTime) ? el.currentTime : get().progress
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : get().duration
        set({
          windowHidden: false,
          progress: cur,
          duration: dur,
          buffered: readAudioBufferedEnd(el)
        })
        socialManager.handleAppResume('window-shown')
      } else {
        set({ windowHidden: true })
      }
    },

    setWindowActive: (windowActive) => {
      if (get().windowActive === windowActive) return
      set({ windowActive })
      if (windowActive) {
        socialManager.handleAppResume('window-active')
      }
    },

    openMiniPlayer: async () => {
      const snapshot = buildMiniState()
      set({ miniOpen: true, compact: false, lyricsOpen: false })
      await window.api.openMiniPlayer(snapshot)
    },

    closeMiniPlayer: async () => {
      set({ miniOpen: false })
      await window.api.closeMiniPlayer(true)
    },

    transferPlaylistTo: async (target, title, tracks) => {
      if (!tracks.length) return
      const label =
        target === 'spotify' ? 'Spotify' : target === 'youtube' ? 'YouTube Music' : 'Яндекс Музыку'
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
        void cloudSync.pushIntegration('spotify')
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
      void cloudSync.removeIntegration('spotify')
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
        cloudSync.markLikesBatchChanged()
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
        void cloudSync.pushIntegration('yandex')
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
      void cloudSync.removeIntegration('yandex')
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
        cloudSync.markLikesBatchChanged()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из Яндекса`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации Яндекс Музыки')
      }
    },

    loginSoundCloud: async () => {
      if (get().soundcloudBusy) return
      set({ soundcloudBusy: true })
      get().notify('Открываю окно входа SoundCloud…')
      try {
        const soundcloud = await window.api.soundcloudLogin()
        set({ soundcloud })
        void cloudSync.pushIntegration('soundcloud')
        void get().refreshPlaylists()
        get().notify(`SoundCloud подключён: @${soundcloud.profile?.username ?? soundcloud.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в SoundCloud')
      } finally {
        set({ soundcloudBusy: false })
      }
    },

    loginSoundCloudWithToken: async (token: string) => {
      if (get().soundcloudBusy) return false
      set({ soundcloudBusy: true })
      try {
        const soundcloud = await window.api.soundcloudLoginWithToken(token)
        set({ soundcloud })
        void cloudSync.pushIntegration('soundcloud')
        void get().refreshPlaylists()
        get().notify(`SoundCloud подключён: @${soundcloud.profile?.username ?? soundcloud.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
        return true
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось проверить токен SoundCloud')
        return false
      } finally {
        set({ soundcloudBusy: false })
      }
    },

    logoutSoundCloud: async () => {
      await window.api.soundcloudLogout()
      void cloudSync.removeIntegration('soundcloud')
      set({ soundcloud: { connected: false }, soundcloudPlaylists: [] })
      get().notify('Вы вышли из SoundCloud (активен гостевой режим)')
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
        cloudSync.markLikesBatchChanged()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из SoundCloud (учтено в «Моей волне»)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации SoundCloud')
      }
    },

    importSoundCloudLibrary: async () => {
      if (!get().soundcloud.connected || get().soundcloudImporting) return
      set({ soundcloudImporting: true })
      get().notify('Импортирую лайки, плейлисты и ленту Stream из SoundCloud…')
      try {
        const summary = await window.api.soundcloudImportLibrary()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        cloudSync.markLikesBatchChanged()
        cloudSync.markPlaylistsChanged()
        const streamPart = summary.streamCount ? `, Stream: ${summary.streamCount}` : ''
        get().notify(
          `SoundCloud импортирован: лайков ${summary.likedCount}, плейлистов ${summary.playlistsCount}${streamPart}`
        )
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка импорта медиатеки SoundCloud')
      } finally {
        set({ soundcloudImporting: false })
      }
    },

    loginYouTubeMusic: async () => {
      if (get().youtubeBusy) return
      set({ youtubeBusy: true })
      get().notify('Открываю окно входа YouTube Music…')
      try {
        const youtube = await window.api.youtubeLogin()
        set({ youtube })
        void cloudSync.pushIntegration('youtube')
        void get().refreshPlaylists()
        get().notify(`YouTube Music подключён: ${youtube.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в YouTube Music')
      } finally {
        set({ youtubeBusy: false })
      }
    },

    loginYouTubeMusicWithCookie: async (rawCookie: string) => {
      if (get().youtubeBusy) return false
      set({ youtubeBusy: true })
      try {
        const youtube = await window.api.youtubeLoginWithCookie(rawCookie)
        set({ youtube })
        void cloudSync.pushIntegration('youtube')
        void get().refreshPlaylists()
        get().notify(`YouTube Music подключён: ${youtube.profile?.name ?? 'OK'}`)
        setTimeout(() => {
          void window.api.flags().then((f) => set({ liked: new Set(f.liked), cached: new Set(f.cached) }))
        }, 3500)
        return true
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось войти в YouTube Music по Cookie')
        return false
      } finally {
        set({ youtubeBusy: false })
      }
    },

    logoutYouTubeMusic: async () => {
      await window.api.youtubeLogout()
      void cloudSync.removeIntegration('youtube')
      set({ youtube: { connected: false }, youtubePlaylists: [] })
      get().notify('Вы вышли из YouTube Music')
    },

    syncYouTubeMusicLikes: async () => {
      if (!get().youtube.connected) return
      get().notify('Синхронизирую любимые треки из YouTube Music…')
      try {
        const tracks = await window.api.youtubeSyncLikes()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        cloudSync.markLikesBatchChanged()
        get().notify(`Синхронизировано ${tracks.length} любимых треков из YouTube Music`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации YouTube Music')
      }
    },

    importYouTubeMusicLibrary: async () => {
      if (!get().youtube.connected || get().youtubeImporting) return
      set({ youtubeImporting: true })
      get().notify('Импортирую лайки и плейлисты из YouTube Music…')
      try {
        const summary = await window.api.youtubeImportLibrary()
        const f = await window.api.flags()
        set({ liked: new Set(f.liked), cached: new Set(f.cached) })
        await get().refreshPlaylists()
        socialManager.scheduleTasteSync()
        cloudSync.markLikesBatchChanged()
        cloudSync.markPlaylistsChanged()
        get().notify(
          `YouTube Music импортирован: лайков ${summary.likedCount}, плейлистов ${summary.playlistsCount}`
        )
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка импорта медиатеки YouTube Music')
      } finally {
        set({ youtubeImporting: false })
      }
    },

    toggleFriendsDrawer: () => {
      const willOpen = !get().friendsOpen
      set((s) => ({
        friendsOpen: !s.friendsOpen,
        djChatOpen: !s.friendsOpen ? false : s.djChatOpen
      }))
      if (willOpen) {
        socialManager.handleAppResume('friends-drawer')
      }
    },
    setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
    setUnlockModalOpen: (unlockModalOpen) => set({ unlockModalOpen }),
    refreshWaveProfile: async () => {
      const prof = await socialManager.refreshMyProfile()
      return Boolean(prof?.tgSubscribed)
    },
    waveSignIn: async (email, password) => {
      const res = await socialManager.signIn(email, password)
      if (!res.needsEmailConfirmation) {
        set({ authModalOpen: false })
      }
      return res
    },
    waveSignUp: async (email, password, username) => {
      const res = await socialManager.signUp(email, password, username)
      if (!res.needsEmailConfirmation) {
        set({ authModalOpen: false })
      }
      return res
    },
    waveVerifyOtp: async (email, token, pendingUsername) => {
      await socialManager.verifySignupOtp(email, token, pendingUsername)
      set({ authModalOpen: false })
    },
    waveResendOtp: async (email) => {
      await socialManager.resendSignupOtp(email)
    },
    waveSignOut: async () => {
      await socialManager.signOut()
      set({ friendsOpen: false })
    },
    syncCloudNow: async () => {
      const ok = await cloudSync.syncNow()
      if (ok) {
        get().notify('Облачные данные синхронизированы')
      } else {
        const st = cloudSync.getStatus()
        get().notify(st.errorMessage || 'Ошибка синхронизации — попробуйте ещё раз')
      }
      return ok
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
      if (initPromise) return initPromise
      initPromise = (async () => {
        const [
          f,
          localPlaylists,
          spotify,
          yandex,
          soundcloud,
          youtube,
          settings,
          discordStatus,
          updateStatus,
          waveBlacklist,
          offlineTracks,
          offlineCacheStats,
          streamCacheStats,
          streamProxyInfo,
          recentRadios,
          followedArtistsResult,
          initialHistoryResult,
          initialHistoryStats
        ] = await Promise.all([
          window.api.flags(),
          window.api.localPlaylists(),
          window.api.spotifyStatus(),
          window.api.yandexStatus(),
          window.api.soundcloudStatus(),
          window.api.youtubeStatus(),
          window.api.getSettings(),
          window.api.discordStatus(),
          window.api.getUpdateStatus(),
          window.api.listWaveBlacklist(),
          window.api.listOfflineTracks(),
          window.api.getOfflineCacheStats(),
          window.api.getStreamCacheStats().catch(() => ({
            totalBytes: 0,
            totalMb: 0,
            maxBytes: 250 * 1024 * 1024,
            maxMb: 250,
            entryCount: 0,
            completeCount: 0,
            prefixCount: 0,
            cachePath: ''
          })),
          window.api.getStreamProxyInfo().catch(() => ({ baseUrl: '', token: '' })),
          window.api.listRecentRadios(6).catch(() => [] as TrackRadioStation[]),
          window.api
            .listFollowedArtists()
            .then((list) => ({ ok: true as const, list }))
            .catch(() => ({ ok: false as const, list: [] as FollowedArtist[] })),
          window.api
            .historyGet({ limit: 500 })
            .then((list) => ({ ok: true as const, list }))
            .catch(() => ({ ok: false as const, list: [] as ListeningHistoryEntry[] })),
          window.api.historyStats().catch(() => null)
        ])
        if (streamProxyInfo?.baseUrl) {
          setStreamProxyConfig(streamProxyInfo.baseUrl, streamProxyInfo.token)
        }
        set((st) => ({
          liked: new Set(f.liked),
          cached: new Set(f.cached),
          offlineKeys: new Set(f.offlineKeys),
          offlineTracks,
          offlineCacheStats,
          streamCacheStats,
          localPlaylists,
          spotify,
          yandex,
          soundcloud,
          youtube,
          settings,
          discordStatus,
          updateStatus,
          waveBlacklist,
          recentRadios,
          // Never overwrite already-loaded followedArtists or listeningHistory with [] on transient IPC failure
          followedArtists: followedArtistsResult.ok ? followedArtistsResult.list : st.followedArtists,
          followedArtistsLoaded: true,
          listeningHistory: initialHistoryResult.ok ? initialHistoryResult.list : st.listeningHistory,
          listeningStats: initialHistoryStats ?? st.listeningStats
        }))

        // Restore daylistState from persisted Daylist playlist on startup
        const persistedDaylist = localPlaylists.find((pl) => pl.isDaylist)
        if (persistedDaylist?.daylistMeta) {
          try {
            const daylistTracks = await window.api.localPlaylistTracks(persistedDaylist.id)
            const restored: DaylistState = {
              cycleId: `daylist_${persistedDaylist.id}`,
              timeOfDay: persistedDaylist.daylistMeta.timeOfDay,
              generatedAt: persistedDaylist.daylistMeta.lastUpdated,
              nextUpdateAt: persistedDaylist.daylistMeta.nextUpdateAt,
              title: persistedDaylist.title,
              subtitle: persistedDaylist.description || '',
              cover: persistedDaylist.cover,
              tracks: daylistTracks,
              savedCycleId: null
            }
            set({ daylistState: restored })
            // If Daylist is stale (> 8 hours), regenerate it in the background
            if (shouldUpdateDaylist(restored.generatedAt)) {
              void get().generateDaylist()
            }
          } catch {
            // If tracks can't be loaded, regenerate
            void get().generateDaylist()
          }
        } else {
          // No Daylist exists yet — generate one after a short delay to allow UI to settle
          setTimeout(() => void get().generateDaylist(), 1000)
        }
        setAutoGainConfig(settings.autoGainEnabled, settings.autoGainLevel)
        const legacySink = get().sinkId
        const desiredOutput =
          settings.audioOutputDeviceId && settings.audioOutputDeviceId !== 'default'
            ? settings.audioOutputDeviceId
            : legacySink && legacySink !== 'default'
              ? legacySink
              : 'default'
        void setAudioOutputDevice(desiredOutput).then(({ appliedId }) => {
          save('sinkId', appliedId)
          set({ sinkId: appliedId })
          if (appliedId !== settings.audioOutputDeviceId) {
            void window.api
              .updateSettings({ audioOutputDeviceId: appliedId })
              .then((updated) => set({ settings: updated }))
              .catch(() => undefined)
          }
        })
        if (navigator.mediaDevices?.addEventListener) {
          navigator.mediaDevices.addEventListener('devicechange', () => {
            const activeId = get().sinkId || get().settings.audioOutputDeviceId || 'default'
            if (activeId === 'default') return
            void setAudioOutputDevice(activeId).then(({ appliedId, fellBackToDefault }) => {
              if (fellBackToDefault) {
                save('sinkId', appliedId)
                set({ sinkId: appliedId })
                void window.api
                  .updateSettings({ audioOutputDeviceId: appliedId })
                  .then((updated) => set({ settings: updated }))
                  .catch(() => undefined)
              }
            })
          })
        }
        void get().refreshPlaylists()
        void socialManager.init()
        if (ipcListenersBound) return
        ipcListenersBound = true
        ipcUnsubs.push(
          window.api.onPerfResolve((ev) => {
            if (activePerf && !activePerf.finalized && (ev.playSeq === activePerf.seq || ev.trackId === activePerf.trackId)) {
              activePerf.resolveMs = ev.resolveMs
              activePerf.provider = ev.provider
              activePerf.prefetchedBytes = ev.prefetchedBytes
              activePerf.resolved = true
            }
          }),
          window.api.onMiniOpen((miniOpen) => {
            set({ miniOpen })
            if (miniOpen) syncMiniPlayer(true)
          }),
          window.api.onMiniCommand((cmd) => {
            const s = get()
            if (cmd.type === 'toggle') s.toggle()
            else if (cmd.type === 'next') void s.next(false)
            else if (cmd.type === 'prev') s.prev()
            else if (cmd.type === 'seek') s.seek(cmd.sec)
            else if (cmd.type === 'toggleLike' && s.current) void s.toggleLike(s.current)
            else if (cmd.type === 'toggleShuffle') s.toggleShuffle()
            else if (cmd.type === 'cycleRepeat') s.cycleRepeat()
            else if (cmd.type === 'setVolume') s.setVolume(cmd.volume)
            else if (cmd.type === 'toggleMute') s.setVolume(s.volume > 0 ? 0 : lastAudibleVolume >= 0.05 ? lastAudibleVolume : 0.8)
          }),
          window.api.onDiscordStatus((discordStatus) => set({ discordStatus })),
          window.api.onAgentHotkey(() => {
            void get().toggleAgentVoice()
          })
        )
        initAgentTtsInterceptor(() => get().settings)
        window.addEventListener(NEW_YEAR_GREETING_EVENT, (ev: Event) => {
          const detail = (ev as CustomEvent<{ text?: string; year?: number }>).detail
          const greetingText = (detail?.text || '').trim()
          if (!greetingText) return
          const persona = get().settings.agentPersona
          const msg: AgentChatMessage = {
            id: `ny-${Date.now()}`,
            role: 'agent',
            text: greetingText,
            persona,
            emotion: 'happy',
            source: 'local',
            timestamp: Date.now()
          }
          set((st) => ({
            djChatOpen: true,
            djChatFocusSeq: st.djChatFocusSeq + 1,
            agentMessages: [...st.agentMessages, msg]
          }))
          void emitAgentReply({
            replyText: greetingText,
            emotion: 'happy',
            actions: [],
            source: 'local',
            voiceCueKey: 'new_year_greeting',
            timestamp: Date.now()
          })
        })
        bindVoiceCaptureEvents({
          onTranscript: (text) => {
            void get().sendAgentMessage(text, 'auto')
          },
          onError: (msg) => {
            get().notify(msg)
          },
          onLoadedChange: () => {
            void get().refreshAgentSttStatus()
          }
        })
        void Promise.all([
          window.api.agentSttStatus().catch(() => null),
          window.api.agentTtsStatus().catch(() => null),
          window.api.agentHotkeyStatus().catch(() => null)
        ]).then(([sttSt, ttsSt, hkSt]) => {
          set({
            ...(sttSt ? { agentSttStatus: sttSt } : {}),
            ...(ttsSt ? { agentTtsStatus: ttsSt } : {}),
            ...(hkSt ? { agentHotkeyStatus: hkSt } : {})
          })
        })
        ipcUnsubs.push(
          window.api.onUpdateAvailable((ev) => {
            set((st) => ({
              updateStatus: {
                ...st.updateStatus,
                state: 'available',
                latestVersion: ev.version,
                releaseName: ev.releaseName ?? `Wave v${ev.version}`,
                progress: 0,
                error: undefined
              }
            }))
          }),
          window.api.onUpdateProgress((ev) => {
            set((st) => ({
              updateStatus: {
                ...st.updateStatus,
                state: 'downloading',
                progress: ev.percent,
                bytesPerSecond: ev.bytesPerSecond,
                error: undefined
              }
            }))
          }),
          window.api.onUpdateDownloaded((ev) => {
            set((st) => ({
              updateDismissed: false,
              updateStatus: {
                ...st.updateStatus,
                state: 'downloaded',
                latestVersion: ev.version || st.updateStatus.latestVersion,
                progress: 100,
                bytesPerSecond: undefined,
                error: undefined
              }
            }))
          }),
          window.api.onUpdateNotAvailable((ev) => {
            set((st) => ({
              updateStatus:
                st.updateStatus.state === 'downloaded'
                  ? st.updateStatus
                  : {
                      ...st.updateStatus,
                      state: 'not-available',
                      latestVersion: ev.version ?? st.updateStatus.currentVersion,
                      error: undefined
                    }
            }))
          }),
          window.api.onUpdateError((ev) => {
            set((st) => ({
              updateStatus: {
                ...st.updateStatus,
                state: 'error',
                error: ev.message
              }
            }))
          }),
          window.api.onSpotifyAuth((s) => {
            const prevExp = get().spotify.expiresAt
            set({ spotify: s })
            // Immediately sync refreshed Spotify OAuth tokens up to Wave Cloud + nudge other devices
            if (
              s.connected &&
              s.expiresAt &&
              prevExp &&
              s.expiresAt !== prevExp &&
              !cloudSync.isApplyingRemoteIntegrations()
            ) {
              void cloudSync.pushIntegration('spotify')
            }
            void get().refreshPlaylists()
          }),
          window.api.onYandexAuth((s) => {
            set({ yandex: s })
            void get().refreshPlaylists()
          }),
          window.api.onSoundCloudAuth((s) => {
            const wasConnected = get().soundcloud.connected
            set({ soundcloud: s })
            if (wasConnected && !s.connected && s.sessionExpired) {
              get().notify('Сессия SoundCloud истекла — переключено на гостевой режим')
            }
            void get().refreshPlaylists()
          }),
          window.api.onYouTubeAuth((s) => {
            set({ youtube: s })
            void get().refreshPlaylists()
          }),
          window.api.onFallback((ev) => {
            set((st) => ({ fallbacks: { ...st.fallbacks, [ev.trackId]: ev } }))
          }),
          window.api.onDownloadProgress((p) => {
            set({ downloadProgress: p })
            if (p.done > 0) {
              void get().refreshOfflineCache()
            }
          }),
          window.api.onTransferProgress((p) => set({ transferProgress: p })),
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
        )
      })()
      return initPromise
    },

    playList: (tracks, i, wave = false) => {
      void report(false)
      consecutivePlayErrors = 0
      prefetchManager.cancelStale()
      waveGenSeq++
      set({ waveMode: wave, playingRadio: null, playingArtistId: null, playingDjAlbumId: null })
      playAt(tracks, i, false)
    },

    playOriginalUncensored: async (track) => {
      if (!track?.id || track.source === 'local') return
      void report(false)
      consecutivePlayErrors = 0
      prefetchManager.invalidateTrack(track.id)
      await window.api.upsert([track]).catch(() => undefined)
      const s = get()
      const prevTrack = s.current
      const existingIdx = s.queue.findIndex((q) => q.id === track.id)
      const nextQueue = existingIdx >= 0 ? s.queue : [track]
      const nextIdx = existingIdx >= 0 ? existingIdx : 0
      cancelDjSpeech(false)
      startTrackPlayback(nextQueue, nextIdx, track, prevTrack, false, true)
      get().notify('Включён оригинал (без цензуры / глобальный поиск)')
    },

    jumpInQueue: (targetIndex) => {
      const s = get()
      if (targetIndex < 0 || targetIndex >= s.queue.length) return
      if (targetIndex === s.index) {
        s.toggle()
        return
      }
      void report(false)
      consecutivePlayErrors = 0
      prefetchManager.cancelStale()
      playAt(s.queue, targetIndex, false)
    },

    setWaveSource: (waveSource) => {
      save('waveSource', waveSource)
      set({ waveSource })
    },

    setDiscoveryMode: async (mode) => {
      await get().updateSettings({ discoveryMode: mode })
      const labels: Record<DiscoveryMode, string> = {
        familiar: 'Любимое (85/15)',
        balanced: 'Баланс (75/25)',
        discovery: 'Открытия (25/75)'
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
      set({ blendFriend: blend, activeVibe: '', view: 'wave', friendsOpen: false })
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
      set({ waveMode: true, queue: fresh, playingRadio: null })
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
      set({ waveMode: false, playingRadio: null })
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
      cloudSync.markTasteChanged()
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
      cloudSync.markTasteChanged()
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
      const s = get()
      const djReady = s.settings.aiDjProvider === 'wave_builtin' || s.settings.aiDjHasKey
      if (!djReady) {
        set({ djChatOpen: true, friendsOpen: false })
        get().notify('Подключите свой API-ключ или включите «Wave AI (Бесплатно)» в Настройках → AI Диджей')
        return
      }
      const next = !s.settings.aiDjEnabled
      await get().updateSettings({ aiDjEnabled: next })
      if (!next) {
        cancelDjSpeech(true)
        get().notify('Реплики AI DJ в эфире выключены')
        return
      }
      djTracksCounter = 0
      get().notify('AI DJ в эфире!')
      const cur = get().current
      if (cur && isDjVoiceActive(get().settings)) {
        void triggerDjSpeech({ event: 'intro', nextTrack: cur })
      }
    },

    skipDjSpeech: () => {
      cancelDjSpeech(true)
    },

    previewDjVoice: async (voice) => {
      if (voice === 'off') {
        cancelDjSpeech(false)
        stopSpeaking()
        return
      }
      if (get().djVoicePreviewBusy) return
      cancelDjSpeech(false)
      set({ djVoicePreviewBusy: true })
      try {
        await get().previewAgentVoice()
      } finally {
        set({ djVoicePreviewBusy: false })
      }
    },

    toggleDjChat: () =>
      set((s) => ({
        djChatOpen: !s.djChatOpen,
        friendsOpen: !s.djChatOpen ? false : s.friendsOpen
      })),

    setDjChatOpen: (open) =>
      set((s) => ({
        djChatOpen: open,
        friendsOpen: open ? false : s.friendsOpen
      })),

    openDjChatWithFocus: () =>
      set((s) => ({
        djChatOpen: true,
        friendsOpen: false,
        djChatFocusSeq: s.djChatFocusSeq + 1
      })),

    setDjAlbumModalOpen: (djAlbumModalOpen) => set({ djAlbumModalOpen }),

    openDjAlbum: (album) => {
      set({ activeDjAlbum: album, djAlbumLoading: false })
      get().setView('dj-album')
    },

    generateDjAlbum: async (prompt) => {
      const clean = prompt.trim().slice(0, 400)
      if (!clean) return null
      const s = get()
      const djReady = s.settings.aiDjProvider === 'wave_builtin' || s.settings.aiDjHasKey
      if (!djReady) {
        get().notify('Включите бесплатный Wave AI или укажите API-ключ в Настройках → AI Диджей')
        return null
      }
      const seq = ++djAlbumGenSeq
      set({
        djAlbumLoading: true,
        djAlbumPromptHint: clean,
        activeDjAlbum: null
      })
      get().setView('dj-album')

      try {
        const curState = get()
        const res = await window.api.djGenerateAlbum({
          prompt: clean,
          persona: curState.settings.aiDjPersona,
          currentTrack: curState.current
            ? {
                id: curState.current.id,
                artist: curState.current.artist,
                title: curState.current.title,
                genre: curState.current.genre,
                bpm: curState.current.bpm
              }
            : null
        })
        if (seq !== djAlbumGenSeq) return null

        if (!res.ok) {
          set({ djAlbumLoading: false })
          if (res.limitExceeded || res.remainingRequests === 0) {
            set({ djRemainingRequests: 0 })
          }
          get().notify(res.error || 'Не удалось создать DJ-альбом')
          return null
        }

        if (res.album.remainingRequests != null) {
          set({
            djRemainingRequests: res.album.remainingRequests,
            ...(res.album.dailyLimit ? { djDailyLimit: res.album.dailyLimit } : {})
          })
        }

        set({
          activeDjAlbum: res.album,
          djAlbumLoading: false
        })
        get().notify(`DJ-альбом «${res.album.title}» готов (${res.album.tracks.length} тр.)`)

        const afterSettings = get().settings
        if (isDjVoiceActive(afterSettings) && res.reply && (res.audio || res.audioDataUrl)) {
          speakWithDucking({
            text: res.reply,
            audio: res.audio,
            audioDataUrl: res.audioDataUrl,
            voice: afterSettings.aiDjVoice,
            persona: afterSettings.aiDjPersona,
            engine: res.engine
          })
        }
        return res.album
      } catch (e) {
        if (seq !== djAlbumGenSeq) return null
        set({ djAlbumLoading: false })
        get().notify(e instanceof Error ? e.message : 'Не удалось создать DJ-альбом')
        return null
      }
    },

    playDjAlbum: (album, startIndex = 0, shuffleStart = false) => {
      if (!album.tracks.length) return
      const list = [...album.tracks]
      let idx = Math.max(0, Math.min(startIndex, list.length - 1))
      if (shuffleStart && list.length > 1) {
        for (let i = list.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[list[i], list[j]] = [list[j], list[i]]
        }
        idx = 0
      }
      void report(false)
      waveGenSeq++
      // Strictly finite album playback — NEVER hijack My Wave infinite radio mode
      set({
        waveMode: false,
        playingRadio: null,
        playingArtistId: null,
        playingDjAlbumId: album.id
      })
      playAt(list, idx, false)
    },

    saveDjAlbumToLibrary: async (album) => {
      if (!album.tracks.length) return null
      const created = await get().createLocalPlaylist(album.title, album.tracks, album.description)
      if (!created) return null
      set((st) => ({
        activeDjAlbum:
          st.activeDjAlbum?.id === album.id
            ? { ...st.activeDjAlbum, savedPlaylistId: created.id }
            : st.activeDjAlbum,
        djChatMessages: st.djChatMessages.map((m) =>
          m.album?.id === album.id ? { ...m, album: { ...m.album, savedPlaylistId: created.id } } : m
        )
      }))
      return created
    },

    createLocalPlaylist: async (title, tracks, description = '') => {
      const cleanTitle = title.trim()
      if (!cleanTitle) {
        get().notify('Введите название плейлиста')
        return null
      }
      try {
        const created = await window.api.createLocalPlaylist(cleanTitle, tracks, description)
        await get().refreshPlaylists()
        cloudSync.markPlaylistsChanged()
        get().notify(`Плейлист «${created.title}» создан (${created.count} тр.)`)
        return created
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось создать плейлист')
        return null
      }
    },

    clearDjChat: () => {
      djSessionSeq++
      set({ djChatMessages: [], agentMessages: [], activeDjSession: null })
      get().notify('Диалог очищен (история прослушанных треков сохранена)')
    },

    clearAgentChat: () => {
      djSessionSeq++
      set({ agentMessages: [], djChatMessages: [], activeDjSession: null })
      get().notify('Диалог Агента Волна очищен')
    },

    dismissAgentInterTrackBanner: () => {
      clearTimeout(agentInterTrackTimer)
      set({ agentInterTrackBanner: null })
    },

    refreshAgentSttStatus: async () => {
      try {
        const st = await window.api.agentSttStatus()
        set({ agentSttStatus: st })
      } catch {
        /* ignore */
      }
    },

    unloadAgentStt: async () => {
      try {
        const st = await window.api.agentSttUnload()
        set({ agentSttStatus: st })
        get().notify('Модели распознавания выгружены из RAM (0% CPU)')
      } catch {
        /* ignore */
      }
    },

    refreshAgentTtsStatus: async () => {
      try {
        const st = await window.api.agentTtsStatus()
        set({ agentTtsStatus: st })
      } catch {
        /* ignore */
      }
    },

    stopAgentSpeaking: () => {
      stopSpeaking()
    },

    previewAgentVoice: async () => {
      const s = get()
      const isTsundere = s.settings.agentPersona === 'tsundere'
      const outcome = await speakAgentCueNow('greeting', isTsundere ? 'tsundere' : 'happy', {
        force: true
      })
      if (!outcome.ok) {
        get().notify(outcome.error || 'Файлы встроенного войс-пака ещё не сгенерированы')
      }
    },

    setAgentHotkey: async (accelerator) => {
      const status = await window.api.agentSetHotkey(accelerator)
      set({ agentHotkeyStatus: status })
      if (status.registered) {
        set((st) => ({ settings: { ...st.settings, agentHotkey: status.accelerator } }))
        get().notify(`Хоткей Агента Волна: ${status.accelerator}`)
      } else if (status.error) {
        get().notify(status.error)
      }
      return status
    },

    toggleAgentVoice: async () => {
      stopSpeaking()
      if (isVoiceListening()) {
        await stopVoiceCapture()
        return
      }
      const res = await startVoiceCapture()
      void get().refreshAgentSttStatus()
      if (!res.ok && res.error) {
        get().notify(res.error)
      }
    },

    applyAgentWaveTracks: (tracks, mode) => {
      if (!tracks.length) return
      const latest = get()
      const nextDjIds = new Set(latest.djWaveIds)
      for (const tr of tracks) nextDjIds.add(tr.id)
      if (!latest.queue.length || latest.index < 0) {
        set({ waveMode: true, playingDjAlbumId: null, queue: tracks, index: 0, current: tracks[0], djWaveIds: nextDjIds })
        syncPrefetch(tracks, 0)
        startTrackPlayback(tracks, 0, tracks[0], null, false)
      } else if (mode === 'replace_next') {
        const head = latest.queue.slice(0, latest.index + 1)
        const merged = [...head, ...tracks]
        const targetIdx = head.length
        set({ waveMode: true, playingDjAlbumId: null, queue: merged, djWaveIds: nextDjIds })
        syncPrefetch(merged, targetIdx)
        void report(false)
        startTrackPlayback(merged, targetIdx, merged[targetIdx], latest.current, false)
      } else {
        const merged = [...latest.queue, ...tracks]
        set({ waveMode: true, playingDjAlbumId: null, queue: merged, djWaveIds: nextDjIds })
        syncPrefetch(merged, latest.index)
      }
    },

    sendAgentMessage: async (rawText, intent = 'auto') => {
      const clean = (rawText || '').trim().slice(0, 400)
      if (!clean || get().agentBusy) return
      // Cancel any currently playing voice reply so the new request responds cleanly
      stopSpeaking()
      const s = get()
      const persona = s.settings.agentPersona

      const userMsg: AgentChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: clean,
        timestamp: Date.now()
      }
      set((st) => ({ agentMessages: [...st.agentMessages, userMsg] }))

      // Level 1: 0 ms Offline Local Router (no tokens, no network)
      if (intent !== 'album') {
        const localHit = routeLocalCommand(clean, {
          persona,
          userName: s.settings.agentUserName
        })
        if (localHit.matched) {
          const execRes = await executeAgentActions(localHit.actions)
          const noteSuffix = execRes.notes.length ? ` (${execRes.notes[0]})` : ''
          const replyText = `${localHit.replyText}${noteSuffix}`
          const agentMsg: AgentChatMessage = {
            id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'agent',
            text: replyText,
            persona,
            emotion: localHit.emotion,
            source: 'local',
            actions: execRes.executed,
            timestamp: Date.now()
          }
          set((st) => ({ agentMessages: [...st.agentMessages, agentMsg] }))
          const voiceCueKey = localHit.voiceCueKey ?? execRes.voiceCueKey
          await emitAgentReply({
            replyText,
            emotion: localHit.emotion,
            actions: execRes.executed,
            source: 'local',
            ...(voiceCueKey ? { voiceCueKey } : {}),
            timestamp: Date.now()
          })
          return
        }
      }

      // Level 2: Cloud fallback via Main Process IPC
      set({ agentBusy: true })
      setAgentLifecycleState('thinking')
      try {
        const cur = get()
        const context: AgentPlayerContext = {
          playing: cur.playing,
          volume: cur.volume,
          muted: cur.volume <= 0.001,
          repeat: cur.repeat,
          shuffle: cur.shuffle,
          waveMode: cur.waveMode,
          momentMode: cur.momentMode,
          momentsCount: cur.moments.length,
          audioEffects: { ...cur.audioEffects },
          sleepTimerActive: cur.sleepTimer.mode !== 'off',
          currentTrack: cur.current
            ? {
                id: cur.current.id,
                artist: cur.current.artist,
                title: cur.current.title,
                genre: cur.current.genre,
                bpm: cur.current.bpm,
                duration: cur.current.duration
              }
            : null,
          queueTracks: cur.queue.slice(Math.max(0, cur.index - 2), cur.index + 16).map((q) => ({
            id: q.id,
            artist: q.artist,
            title: q.title
          }))
        }
        const history = cur.agentMessages
          .filter((m) => !m.error)
          .slice(-8)
          .map((m) => ({
            role: m.role,
            text: m.text,
            emotion: m.emotion
          }))

        const res = await window.api.agentTurn({
          message: clean,
          history,
          intent,
          context
        })

        if (!res.ok) {
          const errMsg: AgentChatMessage = {
            id: `err-${Date.now()}`,
            role: 'agent',
            text: res.error || 'Не удалось обработать запрос',
            persona: get().settings.agentPersona,
            emotion: 'thinking',
            timestamp: Date.now(),
            error: true,
            openSettingsCta: Boolean(res.openSettingsCta || res.limitExceeded)
          }
          set((st) => ({
            agentMessages: [...st.agentMessages, errMsg],
            ...(res.limitExceeded || res.remainingRequests === 0 ? { djRemainingRequests: 0 } : {})
          }))
          setAgentLifecycleState('idle')
          return
        }

        if (res.remainingRequests != null) {
          set({
            djRemainingRequests: res.remainingRequests,
            ...(res.dailyLimit ? { djDailyLimit: res.dailyLimit } : {})
          })
        }

        const execRes = res.actions.length ? await executeAgentActions(res.actions) : { executed: [], rejected: 0, notes: [] }
        if (res.album) {
          get().openDjAlbum(res.album)
        }

        const agentMsg: AgentChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'agent',
          text: res.replyText,
          persona: get().settings.agentPersona,
          emotion: res.emotion,
          source: res.source,
          actions: execRes.executed,
          tracks: res.tracks,
          album: res.album ?? null,
          timestamp: Date.now(),
          openSettingsCta: res.openSettingsCta
        }
        set((st) => ({ agentMessages: [...st.agentMessages, agentMsg] }))
        const cloudVoiceCueKey =
          res.source === 'offline_fallback'
            ? ('error_generic' as const)
            : execRes.executed.length === 1 && !res.tracks?.length && !res.album
              ? execRes.voiceCueKey
              : undefined
        await emitAgentReply({
          replyText: res.replyText,
          emotion: res.emotion,
          actions: execRes.executed,
          source: res.source,
          ...(cloudVoiceCueKey ? { voiceCueKey: cloudVoiceCueKey } : {}),
          timestamp: Date.now()
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка связи с Агентом Волна'
        set((st) => ({
          agentMessages: [
            ...st.agentMessages,
            {
              id: `err-${Date.now()}`,
              role: 'agent',
              text: msg,
              persona: get().settings.agentPersona,
              emotion: 'thinking',
              timestamp: Date.now(),
              error: true
            }
          ]
        }))
        setAgentLifecycleState('idle')
      } finally {
        set({ agentBusy: false })
      }
    },

    saveDjApiKey: async (apiKey) => {
      const next = await window.api.djSaveKey(apiKey)
      set({ settings: next })
      if (!next.aiDjHasKey) {
        clearTimeout(djIntroTimer)
        stopDjVoice()
        set({ djSpeaking: false, djCaption: '' })
        get().notify('API-ключ AI Диджея удалён')
      } else {
        get().notify('API-ключ сохранён локально (зашифрован через safeStorage)')
      }
    },

    testDjApiKey: async (req) => {
      return window.api.djTestKey(req)
    },

    sendDjChatMessage: async (text, intent, opts) => {
      const clean = text.trim().slice(0, 400)
      if (!clean || get().djChatBusy) return
      const s = get()
      const djReady = s.settings.aiDjProvider === 'wave_builtin' || s.settings.aiDjHasKey
      if (!djReady) {
        set({ djChatOpen: true })
        get().notify('Сначала укажите свой API-ключ или выберите «Wave AI (Бесплатно)» в Настройках')
        return
      }

      const userMsg: DjChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: clean,
        timestamp: Date.now()
      }
      const historyForAi = s.djChatMessages
        .filter((m) => !m.error)
        .slice(-8)
        .map((m) => ({
          role: m.role,
          text: m.text,
          mode: m.mode,
          trackCount: m.tracks?.length ?? 0
        }))

      set((st) => ({
        djChatMessages: [...st.djChatMessages, userMsg],
        djChatBusy: true
      }))

      try {
        const curState = get()
        const res = await window.api.djChat({
          message: clean,
          history: historyForAi,
          persona: curState.settings.aiDjPersona,
          intent,
          currentTrack: curState.current
            ? {
                id: curState.current.id,
                artist: curState.current.artist,
                title: curState.current.title,
                genre: curState.current.genre,
                bpm: curState.current.bpm
              }
            : null,
          queueTracks: curState.queue.map((q) => ({ id: q.id, artist: q.artist, title: q.title })),
          sessionRules: opts?.rules || undefined,
          similarToCurrent: opts?.similar
        })

        if (!res.ok) {
          const errText = res.error || 'Не удалось получить ответ от AI Диджея'
          const errMsg: DjChatMessage = {
            id: `err-${Date.now()}`,
            role: 'dj',
            text: errText,
            persona: get().settings.aiDjPersona,
            mode: 'chat_only',
            tracks: [],
            timestamp: Date.now(),
            error: true,
            openSettingsCta: Boolean(res.openSettingsCta || res.limitExceeded)
          }
          set((st) => ({
            djChatMessages: [...st.djChatMessages, errMsg],
            ...(res.limitExceeded || res.remainingRequests === 0 ? { djRemainingRequests: 0 } : {})
          }))
          get().notify(errText)
          return
        }

        if (res.remainingRequests != null) {
          set({
            djRemainingRequests: res.remainingRequests,
            ...(res.dailyLimit ? { djDailyLimit: res.dailyLimit } : {})
          })
        }

        // If Main Process auto-switched to a working BYOK model on HTTP 404 fallback, mirror it in UI immediately
        if (
          get().settings.aiDjProvider !== 'wave_builtin' &&
          res.usedModel &&
          res.usedModel !== get().settings.aiDjModel
        ) {
          set((st) => ({ settings: { ...st.settings, aiDjModel: res.usedModel! } }))
        }

        const afterSettings = get().settings
        const willSpeak = Boolean(
          isDjVoiceActive(afterSettings) && res.reply && (res.audio || res.audioDataUrl)
        )
        const latest = get()

        // DJ Album Mode: open full album view (cover, title, description, tracklist, Play & Save) — DO NOT hijack My Wave!
        if (res.mode === 'album' && res.album) {
          get().openDjAlbum(res.album)
        } else if (res.mode !== 'chat_only' && res.tracks.length > 0) {
          // Radio / Wave Stream Mode: insert returned unique tracks into "My Wave" and play under smooth ducking
          // Track DJ-added IDs separately from manually-added ones
          const nextDjIds = new Set(latest.djWaveIds)
          for (const tr of res.tracks) nextDjIds.add(tr.id)
          // activeDjSession: start/update with current prompt direction
          const prevSession = latest.activeDjSession
          const sessionPlayedKeys = new Set(prevSession?.playedKeys ?? [])
          for (const tr of res.tracks) sessionPlayedKeys.add(`${tr.artist} — ${tr.title}`)
          // A new user request always redefines the direction (and invalidates in-flight background refills)
          djSessionSeq++
          const newSession = {
            prompt: clean,
            rules: opts?.rules ?? '',
            playedKeys: sessionPlayedKeys
          }

          if (!latest.queue.length || latest.index < 0) {
            set({ waveMode: true, playingDjAlbumId: null, queue: res.tracks, index: 0, current: res.tracks[0], djWaveIds: nextDjIds, activeDjSession: newSession })
            syncPrefetch(res.tracks, 0)
            startTrackPlayback(res.tracks, 0, res.tracks[0], null, false)
            // Immediately request the next batch so 5-6 tracks appear in queue right after the DJ start reply
            void ensureDjWave()

          } else if (res.mode === 'replace_next' || opts?.forceReplace) {
            // Drops the whole unplayed tail (including the previous DJ batch) so the new mood starts right away
            const head = latest.queue.slice(0, latest.index + 1)
            const merged = [...head, ...res.tracks]
            const targetIdx = head.length
            set({ waveMode: true, playingDjAlbumId: null, queue: merged, djWaveIds: nextDjIds, activeDjSession: newSession })
            syncPrefetch(merged, targetIdx)
            void report(false)
            startTrackPlayback(merged, targetIdx, merged[targetIdx], latest.current, false)
          } else {
            const merged = [...latest.queue, ...res.tracks]
            set({ waveMode: true, playingDjAlbumId: null, queue: merged, djWaveIds: nextDjIds, activeDjSession: newSession })
            syncPrefetch(merged, latest.index)
            // If after filtering we have < 5 unplayed tracks, trigger background refill immediately
            const unplayedAfter = merged.length - 1 - latest.index
            if (unplayedAfter < 5) void ensureDjWave()
          }
        }

        const djMsg: DjChatMessage = {
          id: `dj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'dj',
          text: res.reply,
          persona: get().settings.aiDjPersona,
          mode: res.mode,
          tracks: res.tracks,
          album: res.album ?? null,
          timestamp: Date.now()
        }
        set((st) => ({
          djChatMessages: [...st.djChatMessages, djMsg]
        }))

        if (willSpeak) {
          speakWithDucking({
            text: res.reply,
            audio: res.audio,
            audioDataUrl: res.audioDataUrl,
            voice: afterSettings.aiDjVoice,
            persona: afterSettings.aiDjPersona,
            engine: res.engine
          })
        }

        // If after all processing we have < 5 unplayed tracks, trigger background refill
        if (res.mode !== 'chat_only' && res.tracks.length > 0) {
          const curSt = get()
          const unplayedCount = curSt.queue.length - 1 - curSt.index
          if (unplayedCount < 5) void ensureDjWave()
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Не удалось получить ответ от AI Диджея'
        const errMsg: DjChatMessage = {
          id: `err-${Date.now()}`,
          role: 'dj',
          text: msg,
          persona: get().settings.aiDjPersona,
          mode: 'chat_only',
          tracks: [],
          timestamp: Date.now(),
          error: true
        }
        set((st) => ({
          djChatMessages: [...st.djChatMessages, errMsg]
        }))
        get().notify(msg)
      } finally {
        set({ djChatBusy: false })
      }
    },

    sendDjChatQuickChip: async (chip, intent) => {
      if (intent === 'album') {
        await get().sendDjChatMessage(chip, 'album')
        return
      }
      const cur = get().current
      let rules = DJ_QUICK_CHIP_RULES[chip] ?? ''
      let similar = false
      if (chip === 'Похожее на текущий трек') {
        if (!cur) {
          get().notify('Сейчас ничего не играет — включите трек, и диджей подберёт похожее')
          return
        }
        similar = true
        rules = `Опорный трек: «${cur.artist} — ${cur.title}»${cur.genre ? ` (жанр: ${cur.genre})` : ''}${
          cur.bpm ? `, ${cur.bpm} BPM` : ''
        }. Подбирай ТОЛЬКО стилистически близкие к нему треки: тот же жанр и поджанр, схожие темп, настроение и звучание, от других артистов. Сам опорный трек не включай.`
      }
      await get().sendDjChatMessage(chip, 'wave', { rules, similar, forceReplace: true })
    },

    playDjTrackNow: (track) => {
      cancelDjSpeech(false)
      const s = get()
      const existingIdx = s.queue.findIndex((q) => q.id === track.id)
      if (existingIdx >= 0) {
        if (existingIdx === s.index && s.playing) {
          return
        }
        void report(false)
        set({ waveMode: true })
        playAt(s.queue, existingIdx, false, undefined, true)
        return
      }
      void report(false)
      const nextManual = new Set(s.manualWaveIds).add(track.id)
      if (!s.queue.length || s.index < 0) {
        set({ waveMode: true, queue: [track], manualWaveIds: nextManual })
        playAt([track], 0, false, undefined, true)
        return
      }
      const insertPos = s.index + 1
      const nextQueue = [...s.queue.slice(0, insertPos), track, ...s.queue.slice(insertPos)]
      set({ waveMode: true, queue: nextQueue, manualWaveIds: nextManual })
      playAt(nextQueue, insertPos, false, undefined, true)
    },

    changeWaveVibe: async () => {
      vibeCursor = (vibeCursor + 1) % WAVE_VIBES.length
      const vibe = WAVE_VIBES[vibeCursor]
      set({ activeVibe: vibe })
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
        set({ waveMode: true, manualWaveIds: manual, playingRadio: null })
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
      set({ queue: nextQueue, waveMode: true, manualWaveIds: manual, playingRadio: null })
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
        set({ waveMode: true, manualWaveIds: manual, activeVibe: `По треку «${t.title}»`, playingRadio: null })
        playAt(baseQueue, 0, false, { event: 'tuned' })
      } else {
        // Keep history up to current track, insert seed track right next, drop old stale tail
        const head = s.queue.slice(0, s.index + 1)
        baseQueue = [...head, t]
        trackIdx = head.length
        set({
          queue: baseQueue,
          waveMode: true,
          manualWaveIds: manual,
          activeVibe: `По треку «${t.title}»`,
          playingRadio: null
        })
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

    openTrackRadio: async (seedTrack, opts = {}) => {
      const seq = ++radioGenSeq
      const refresh = Boolean(opts.refresh)
      const cachedMatch = !refresh
        ? get().recentRadios.find(
            (r) =>
              r.seedTrack.id === seedTrack.id ||
              (r.seedTrack.artist.trim().toLowerCase() === seedTrack.artist.trim().toLowerCase() &&
                r.seedTrack.title.trim().toLowerCase() === seedTrack.title.trim().toLowerCase())
          ) ?? null
        : null

      get().setView('radio')
      set({
        activeRadioSeed: seedTrack,
        activeRadio: refresh ? get().activeRadio : cachedMatch,
        activeRadioLoading: true
      })

      try {
        const station = await window.api.generateTrackRadio(seedTrack, { refresh })
        if (seq !== radioGenSeq) return
        const recentRadios = await window.api.listRecentRadios(6).catch(() => get().recentRadios)
        set({
          activeRadio: station,
          activeRadioSeed: station.seedTrack,
          activeRadioLoading: false,
          recentRadios
        })
        if (refresh) {
          get().notify(`Подборка «${station.seedTrack.title} Radio» обновлена (${station.tracks.length} треков)`)
        }
        if (opts.autoPlay && station.tracks.length > 0) {
          get().playRadioStation(station, 0, false)
        }
      } catch (e) {
        if (seq !== radioGenSeq) return
        set({ activeRadioLoading: false })
        get().notify(e instanceof Error ? e.message : 'Не удалось создать радио по треку')
      }
    },

    openRecentRadio: (station) => {
      radioGenSeq++
      get().setView('radio')
      set({
        activeRadio: station,
        activeRadioSeed: station.seedTrack,
        activeRadioLoading: false
      })
    },

    returnToPlayingRadio: () => {
      const pr = get().playingRadio
      if (!pr) return
      const cur = get().activeRadio
      if (cur && cur.id === pr.id) {
        set({ view: 'radio', lyricsOpen: false })
        return
      }
      const fromRecent = get().recentRadios.find((r) => r.id === pr.id)
      if (fromRecent) {
        get().openRecentRadio(fromRecent)
      } else {
        void get().openTrackRadio(pr.seedTrack)
      }
    },

    playRadioStation: (station, startIndex = 0, shuffleStart = false) => {
      if (!station.tracks.length) return
      let list = [...station.tracks]
      let idx = Math.max(0, Math.min(startIndex, list.length - 1))
      if (shuffleStart && list.length > 1) {
        for (let i = list.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[list[i], list[j]] = [list[j], list[i]]
        }
        idx = 0
      }
      void report(false)
      waveGenSeq++
      set({
        waveMode: false,
        playingArtistId: null,
        playingDjAlbumId: null,
        playingRadio: {
          id: station.id,
          title: station.customTitle ? station.customTitle.replace(/\s+Radio$/i, '') : station.seedTrack.title,
          artist: station.seedTrack.artist,
          seedTrack: station.seedTrack
        }
      })
      playAt(list, idx, false)
    },

    removeTrackFromActiveRadio: async (track) => {
      const s = get()
      const curRadio = s.activeRadio
      if (!curRadio) return
      if (curRadio.tracks.length <= 1) {
        get().notify('Нельзя удалить единственный трек радиостанции')
        return
      }

      const nextTracks = curRadio.tracks.filter((t) => t.id !== track.id)
      const nextDuration = nextTracks.reduce((sum, t) => sum + Math.max(0, Number(t.duration) || 0), 0)
      const updatedStation: TrackRadioStation = {
        ...curRadio,
        tracks: nextTracks,
        totalDurationSec: nextDuration,
        updatedAt: Date.now()
      }

      set({ activeRadio: updatedStation })

      // Persist blacklist entry + updated recent radio station in SQLite
      await window.api.upsert([track]).catch(() => undefined)
      await window.api.addWaveBlacklist('track', track.id, `${track.artist} — ${track.title}`).catch(() => undefined)
      await window.api.record(track.id, 0, track.duration || 0, 'dislike').catch(() => undefined)
      const [waveBlacklist, recentRadios] = await Promise.all([
        window.api.listWaveBlacklist().catch(() => get().waveBlacklist),
        window.api.updateRecentRadio(updatedStation).catch(() => get().recentRadios)
      ])
      set({ waveBlacklist, recentRadios })

      // Keep active playback queue in sync if user is listening to this radio
      const latest = get()
      if (latest.playingRadio?.id === curRadio.id) {
        if (latest.current?.id === track.id) {
          void latest.next(false)
        } else {
          const filteredQueue = latest.queue.filter((q, idx) => idx === latest.index || q.id !== track.id)
          const newIdx = latest.current ? filteredQueue.findIndex((q) => q.id === latest.current!.id) : latest.index
          set({ queue: filteredQueue, index: Math.max(0, newIdx) })
        }
      }
      get().notify(`Убрано из радио и скрыто: «${track.title}»`)
    },

    saveActiveRadioAsPlaylist: async () => {
      const station = get().activeRadio
      if (!station || !station.tracks.length) return null
      const title = station.customTitle || `${station.seedTrack.title} Radio`
      try {
        const created = await window.api.saveRadioAsPlaylist(title, station.tracks)
        await get().refreshPlaylists()
        get().notify(`Плейлист «${title}» сохранён в «Мою медиатеку»`)
        return created
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось сохранить радио как плейлист')
        return null
      }
    },

    cancelArtistLoad: () => {
      if (artistPageAbort) {
        artistPageAbort.abort()
        artistPageAbort = null
      }
      if (artistMoreAbort) {
        artistMoreAbort.abort()
        artistMoreAbort = null
      }
      void window.api.cancelArtistRequest()
      set({ activeArtistLoading: false, activeArtistLoadingMore: false })
    },

    openArtistPage: async (ref) => {
      const cleanName = (ref.artistName || '').trim()
      if (!ref.artistId && !cleanName) return

      // Cancel any stale artist page / pagination requests immediately
      if (artistPageAbort) {
        artistPageAbort.abort()
        artistPageAbort = null
      }
      if (artistMoreAbort) {
        artistMoreAbort.abort()
        artistMoreAbort = null
      }
      void window.api.cancelArtistRequest()

      const seq = ++artistLoadSeq
      const controller = new AbortController()
      artistPageAbort = controller
      const requestId = `artist-page:${seq}`

      const cur = get().activeArtist
      const sameArtist =
        Boolean(cur) &&
        cur!.topTracks.length > 0 &&
        ((ref.artistId && cur!.artist.id === ref.artistId) ||
          (cleanName && cur!.artist.name.trim().toLowerCase() === cleanName.toLowerCase()))

      get().setView('artist')
      set({
        activeArtistHint: {
          artistId: ref.artistId,
          artistName: cleanName || cur?.artist.name || 'Исполнитель',
          picture: ref.picture,
          fans: ref.fans
        },
        activeArtist: sameArtist ? cur : null,
        activeArtistLoading: !sameArtist,
        activeArtistLoadingMore: false
      })

      try {
        const data = await window.api.getArtistPage({
          artistId: ref.artistId,
          artistName: cleanName,
          requestId,
          pageSize: 40
        })
        if (controller.signal.aborted || seq !== artistLoadSeq) return
        if (!data) {
          set({ activeArtistLoading: false })
          get().notify(`Исполнитель «${cleanName || ref.artistId}» не найден`)
          return
        }
        set({
          activeArtist: data,
          activeArtistHint: {
            artistId: data.artist.id,
            artistName: data.artist.name,
            picture: data.artist.picture,
            fans: data.artist.fans
          },
          activeArtistLoading: false,
          activeArtistLoadingMore: false
        })
      } catch {
        if (controller.signal.aborted || seq !== artistLoadSeq) return
        set({ activeArtistLoading: false })
        get().notify('Не удалось загрузить страницу исполнителя')
      } finally {
        if (artistPageAbort === controller) artistPageAbort = null
      }
    },

    loadMoreArtistTracks: async () => {
      const s = get()
      const active = s.activeArtist
      if (!active || !active.hasMore || s.activeArtistLoading || s.activeArtistLoadingMore) return

      if (artistMoreAbort) {
        artistMoreAbort.abort()
        artistMoreAbort = null
      }
      const seq = artistLoadSeq
      const controller = new AbortController()
      artistMoreAbort = controller
      const offset = active.nextOffset ?? active.topTracks.length
      const requestId = `artist-more:${seq}:${offset}`

      set({ activeArtistLoadingMore: true, activeArtistLoadMoreFailed: false })
      try {
        const page = await window.api.getArtistTracksPage({
          artistId: active.artist.id > 0 ? active.artist.id : undefined,
          artistName: active.artist.name,
          offset,
          limit: 40,
          requestId
        })
        if (controller.signal.aborted || seq !== artistLoadSeq) return
        const latest = get().activeArtist
        if (!latest || latest.artist.id !== active.artist.id || latest.artist.name !== active.artist.name) return

        const seenIds = new Set(latest.topTracks.map((t) => t.id))
        const appended = page.tracks.filter((t) => t?.id && !seenIds.has(t.id))
        const merged = appended.length ? [...latest.topTracks, ...appended] : latest.topTracks
        set({
          activeArtist: {
            ...latest,
            topTracks: merged,
            hasMore: appended.length > 0 && page.hasMore,
            nextOffset: page.nextOffset,
            totalTracks: Math.max(merged.length, page.total || merged.length)
          },
          activeArtistLoadingMore: false,
          activeArtistLoadMoreFailed: false
        })
      } catch {
        if (controller.signal.aborted || seq !== artistLoadSeq) return
        set({ activeArtistLoadingMore: false, activeArtistLoadMoreFailed: true })
      } finally {
        if (artistMoreAbort === controller) artistMoreAbort = null
      }
    },

    playArtistTracks: (artistId, tracks, startIndex = 0, shuffleStart = false) => {
      if (!tracks.length) return
      const list = [...tracks]
      let idx = Math.max(0, Math.min(startIndex, list.length - 1))
      if (shuffleStart && list.length > 1) {
        for (let i = list.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[list[i], list[j]] = [list[j], list[i]]
        }
        idx = 0
      }
      void report(false)
      waveGenSeq++
      set({ waveMode: false, playingRadio: null, playingDjAlbumId: null, playingArtistId: artistId })
      playAt(list, idx, false)
    },

    toggleFollowArtist: async (artist) => {
      const cleanName = String(artist?.name || '').trim()
      if (!cleanName) return
      // Guarantee SQLite hydration completes before any write so empty initial [] never races persistence
      if (initPromise && !get().followedArtistsLoaded) {
        await initPromise.catch(() => undefined)
      }
      const normName = cleanName.toLowerCase()
      const existing = get().followedArtists.find(
        (a) =>
          (artist.id > 0 && (a.deezerId === artist.id || a.id === String(artist.id))) ||
          a.name.trim().toLowerCase() === normName
      )
      try {
        const next = existing
          ? await window.api.unfollowArtist(existing.id || existing.deezerId || artist.id)
          : await window.api.followArtist(artist)
        set({ followedArtists: next })
        cloudSync.markFollowedArtistsChanged()
        get().notify(existing ? `Вы отписались от ${cleanName}` : `Вы подписались на ${cleanName}`)
      } catch {
        get().notify('Не удалось обновить подписку')
      }
    },

    unfollowArtistById: async (artistId, name) => {
      if (initPromise && !get().followedArtistsLoaded) {
        await initPromise.catch(() => undefined)
      }
      try {
        const next = await window.api.unfollowArtist(artistId)
        set({ followedArtists: next })
        cloudSync.markFollowedArtistsChanged()
        get().notify(name ? `Вы отписались от ${name}` : 'Вы отписались от исполнителя')
      } catch {
        get().notify('Не удалось отписаться')
      }
    },

    playFollowedArtist: async (artist) => {
      get().notify(`Включаю популярные треки ${artist.name}…`)
      try {
        const data = await window.api.getArtistPage({
          artistId: artist.deezerId > 0 ? artist.deezerId : undefined,
          artistName: artist.name
        })
        if (!data || !data.topTracks.length) {
          get().notify(`Не удалось найти треки ${artist.name}`)
          return
        }
        get().playArtistTracks(data.artist.id, data.topTracks, 0, false)
      } catch {
        get().notify(`Ошибка загрузки треков ${artist.name}`)
      }
    },

    openArtistRadio: async (artist) => {
      const seq = ++radioGenSeq
      const previewSeed: Track = {
        id: `artist-seed:${artist.id}`,
        title: artist.name,
        artist: artist.name,
        artistId: artist.id,
        album: '',
        duration: 0,
        cover: artist.picture || '',
        genre: '',
        source: 'deezer',
        ref: String(artist.id)
      }
      get().setView('radio')
      set({
        activeRadioSeed: previewSeed,
        activeRadio: null,
        activeRadioLoading: true
      })
      try {
        const station = await window.api.generateArtistRadio(artist)
        if (seq !== radioGenSeq) return
        const recentRadios = await window.api.listRecentRadios(6).catch(() => get().recentRadios)
        set({
          activeRadio: station,
          activeRadioSeed: station.seedTrack,
          activeRadioLoading: false,
          recentRadios
        })
      } catch (e) {
        if (seq !== radioGenSeq) return
        set({ activeRadioLoading: false })
        get().notify(e instanceof Error ? e.message : 'Не удалось создать радио по исполнителю')
      }
    },

    setSleepTimer: (preset) => {
      if (preset !== 'off' && preset !== 'trackEnd') {
        const mins = Math.round(Number(preset))
        if (!Number.isFinite(mins) || mins < 1 || mins > 180) return
        preset = mins
      }
      clearInterval(sleepInterval)
      setSleepFadeMultiplier(1)
      if (preset === 'off') {
        set({ sleepTimer: { mode: 'off' } })
        syncMiniPlayer(true)
        get().notify('Таймер сна отключён')
        return
      }
      if (preset === 'trackEnd') {
        set({ sleepTimer: { mode: 'trackEnd' } })
        syncMiniPlayer(true)
        get().notify('Таймер сна: остановка в конце трека')
        return
      }
      const endsAt = Date.now() + preset * 60 * 1000
      set({ sleepTimer: { mode: 'minutes', endsAt, remainingSec: preset * 60 } })
      syncMiniPlayer(true)
      get().notify(`Таймер сна установлен на ${preset} мин`)

      sleepInterval = setInterval(() => {
        const leftMs = endsAt - Date.now()
        const leftSec = Math.max(0, Math.ceil(leftMs / 1000))
        if (leftMs <= 0) {
          clearInterval(sleepInterval)
          getActiveAudio().pause()
          setSleepFadeMultiplier(1)
          set({ playing: false, sleepTimer: { mode: 'off' } })
          syncMiniPlayer(true)
          get().notify('Таймер сна: воспроизведение остановлено')
          return
        }
        // Smooth volume fade-out during the final 10 seconds
        if (leftMs <= 10_000) {
          setSleepFadeMultiplier(Math.max(0, leftMs / 10_000))
        }
        if (get().sleepTimer.remainingSec === leftSec) return
        set({ sleepTimer: { mode: 'minutes', endsAt, remainingSec: leftSec } })
        if (get().miniOpen) syncMiniPlayer(true)
      }, 250)
    },

    setRepeatMode: (mode) => {
      if (mode !== 'off' && mode !== 'all' && mode !== 'one') return
      save('repeat', mode)
      set({ repeat: mode })
      syncMiniPlayer(true)
    },

    setOutputDevice: async (id, label) => {
      const requested = (id || '').trim() || 'default'
      const { appliedId, fellBackToDefault } = await setAudioOutputDevice(requested)
      save('sinkId', appliedId)
      const next = await window.api.updateSettings({ audioOutputDeviceId: appliedId }).catch(() => get().settings)
      set({ sinkId: appliedId, settings: { ...next, audioOutputDeviceId: appliedId } })
      if (fellBackToDefault) {
        get().notify('Выбранное устройство недоступно — переключено на системное по умолчанию')
      } else {
        get().notify(`Вывод звука: ${appliedId === 'default' ? 'По умолчанию' : label || 'Выбрано устройство'}`)
      }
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
      set({ waveMode: true, activeVibe: '', playingRadio: null })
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
      set({ waveMode: false, playingRadio: null })
      playAt(tracks, 0, false)
    },

    toggle: () => {
      const { current, playing } = get()
      if (!current) return
      ensureAudioCtx()
      const el = getActiveAudio()
      if (playing) pauseAllDecks()
      else void el.play().catch(() => undefined)
    },

    next: async (auto = false, useCrossfade = false) => {
      const s = get()
      if (!s.current) return
      if (!auto) {
        consecutivePlayErrors = 0
        prefetchManager.cancelStale()
      }
      const skippedTrackId = s.current.id
      const ev = classifyAndDeferReport(auto)
      const el = getActiveAudio()
      if (auto && s.repeat === 'one') {
        const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : s.current.duration
        flushListeningSession({ forceShortEnd: true })
        void window.api.record(s.current.id, dur, dur, 'replay')
        recorded = false
        crossfading = false
        momentEndingSeq = -1
        startListeningSession(s.current, playSeq)
        const restartSec = s.momentMode === 'moments' && s.moments.length > 0 ? s.moments[0].startSec : 0
        el.currentTime = restartSec
        set({ progress: restartSec })
        void el.play().catch(() => undefined)
        return
      }
      let { queue } = s
      let i: number
      if (s.shuffle && queue.length > 1 && !s.waveMode) {
        i = resolveUpcomingIndex(queue, s.index, true, false, s.repeat)
        plannedShuffleIndex = null
      } else {
        plannedShuffleIndex = null
        i = s.index + 1
      }
      if (i >= queue.length && s.waveMode) {
        const seqAtStart = playSeq
        try {
          if (s.activeDjSession) {
            await ensureDjWave()
          } else {
            await ensureWave()
          }
        } catch {
          crossfading = false
          return
        }
        if (playSeq !== seqAtStart || !get().waveMode) {
          crossfading = false
          return
        }
        queue = get().queue
      }
      if (i >= queue.length) {
        if (s.repeat === 'all' || (!auto && queue.length)) i = 0
        else {
          crossfading = false
          pauseAllDecks()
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
          flushListeningSession()
          void window.api.record(s.current.id, el.currentTime, dur, 'replay')
          startListeningSession(s.current, playSeq)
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
      userManuallySeekedSeq = playSeq
      pendingMomentStart = null
      momentEndingSeq = -1
      cancelMicroFade()
      momentJumpLockUntil = Date.now() + 300
      el.currentTime = t
      crossfading = false
      set({ progress: t })
      syncMiniPlayer(true)
      syncDiscord(undefined, t)
      broadcastHostJam(undefined, t, 'seek')
    },

    setVolume: (v) => {
      if (!Number.isFinite(v)) return
      const volume = Math.max(0, Math.min(1, Math.round(v * 100) / 100))
      if (volume >= 0.05) {
        lastAudibleVolume = volume
        save('lastAudibleVolume', volume)
      }
      setMasterVolume(volume)
      save('volume', volume)
      set({ volume })
      syncMiniPlayer(true)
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
      if (r === 'one') {
        const cur = get().current
        if (cur) {
          const el = getActiveAudio()
          const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : cur.duration
          void window.api.record(cur.id, el.currentTime, dur, 'replay')
        }
      }
      syncMiniPlayer(true)
    },

    toggleShuffle: () => {
      const nextShuffle = !get().shuffle
      plannedShuffleIndex = null
      save('shuffle', nextShuffle)
      set({ shuffle: nextShuffle })
      const s = get()
      if (s.current && s.queue.length > 1) {
        scheduleDelayedPrefetch(s.queue, s.index, playSeq)
      }
      syncMiniPlayer(true)
    },

    toggleLyrics: () => set((s) => ({ lyricsOpen: !s.lyricsOpen })),
    setLyricsOpen: (open) => set({ lyricsOpen: open }),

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
      cloudSync.markLikeChanged(t, on)
    },

    likeAll: async (tracks) => {
      if (!tracks.length) return
      const allLiked = await window.api.likeAll(tracks)
      set({ liked: new Set(allLiked) })
      socialManager.scheduleTasteSync()
      cloudSync.markLikesBatchChanged()
      get().notify(`Добавлено в избранное: ${tracks.length} треков`)
    },

    openLocalPlaylist: async (pl) => {
      const viewToOpen = pl.isDaylist ? 'daylist' : 'library'
      get().setView(viewToOpen)
      set({ libraryTab: 'playlists', openedLocalPlaylistId: pl.id, openedLocalPlaylistTracks: [] })
      try {
        const tracks = await window.api.localPlaylistTracks(pl.id)
        if (get().openedLocalPlaylistId === pl.id) {
          set({ openedLocalPlaylistTracks: tracks })
        }
      } catch {
        if (get().openedLocalPlaylistId === pl.id) {
          set({ openedLocalPlaylistTracks: [] })
        }
      }
    },

    clearOpenedLocalPlaylist: () => set({ openedLocalPlaylistId: null, openedLocalPlaylistTracks: [] }),

    openEditPlaylistModal: (pl) => set({ editingPlaylist: pl }),

    closeEditPlaylistModal: () => set({ editingPlaylist: null }),

    openDeletePlaylistModal: (pl) => set({ deletingPlaylist: pl }),

    closeDeletePlaylistModal: () => set({ deletingPlaylist: null }),

    updateLocalPlaylist: async (id, payload) => {
      try {
        const updated = await window.api.updatePlaylist(id, payload)
        const localPlaylists = await window.api.localPlaylists()
        set({ localPlaylists, editingPlaylist: null })
        cloudSync.markPlaylistsChanged()
        get().notify(`Плейлист «${updated.title}» обновлён`)
        return updated
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось обновить плейлист')
        return null
      }
    },

    saveRecommendedPlaylist: async (id) => {
      try {
        const playlist = await window.api.saveRecommendedPlaylist(id)
        set((s) => ({ localPlaylists: [playlist, ...s.localPlaylists.filter((pl) => pl.id !== playlist.id)] }))
        cloudSync.markPlaylistsChanged()
        get().notify(`«${playlist.title}» сохранён в медиатеке`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось сохранить плейлист')
      }
    },

    addTrackToPlaylist: async (id, track) => {
      try {
        const { added, tracks, playlist } = await window.api.addTrackToPlaylist(id, track)
        set((s) => ({
          localPlaylists: s.localPlaylists.map((pl) => pl.id === id ? playlist ?? pl : pl),
          ...(s.openedLocalPlaylistId === id ? { openedLocalPlaylistTracks: tracks } : {})
        }))
        if (added) cloudSync.markPlaylistsChanged()
        get().notify(added ? 'Трек добавлен в плейлист' : 'Трек уже есть в плейлисте')
        return true
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось добавить трек')
        return false
      }
    },

    removeTrackFromPlaylist: async (playlistId, trackId) => {
      try {
        const res = await window.api.removeTrackFromPlaylist(playlistId, trackId)
        const localPlaylists = await window.api.localPlaylists()
        set((s) => ({
          localPlaylists,
          ...(s.openedLocalPlaylistId === playlistId ? { openedLocalPlaylistTracks: res.tracks } : {})
        }))
        cloudSync.markPlaylistsChanged()
        get().notify('Трек удалён из плейлиста')
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось удалить трек из плейлиста')
      }
    },

    deletePlaylist: async (id) => {
      // Guard: Daylist is a system playlist and must never be deleted
      const target = get().localPlaylists.find((pl) => pl.id === id)
      if (target?.isDaylist) {
        get().notify('Daylist — системный плейлист, его нельзя удалить')
        set({ deletingPlaylist: null })
        return
      }
      const wasOpened = get().openedLocalPlaylistId === id
      try {
        await window.api.deletePlaylist(id)
        const localPlaylists = await window.api.localPlaylists()
        set({
          localPlaylists,
          deletingPlaylist: null,
          ...(wasOpened
            ? {
                openedLocalPlaylistId: null,
                openedLocalPlaylistTracks: [],
                view: 'home'
              }
            : {})
        })
        const deletedKey =
          target?.cloudKey?.trim() || (target ? `pl_${target.createdAt}_${target.id}` : undefined)
        cloudSync.markPlaylistsChanged(deletedKey)
        get().notify('Плейлист удалён')
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось удалить плейлист')
      }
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

    generateDaylist: async () => {
      try {
        const allTracks = await window.api.library()
        const flags = await window.api.flags()
        const likedTracks = allTracks.filter((t) => flags.liked.includes(t.id))
        const recentHistory = await window.api.history(150)
        
        if (likedTracks.length === 0 && recentHistory.length === 0) {
          get().notify('Нет достаточно данных для создания Daylist')
          return
        }
        
        const daylistState = buildDaylistState({
          timeOfDay: getCurrentTimeOfDay(),
          likedTracks: likedTracks.length > 0 ? likedTracks : recentHistory.slice(0, 50),
          recentHistory: recentHistory.length > 0 ? recentHistory : likedTracks.slice(0, 100),
          maxTracks: 60
        })
        
        // Create or update the Daylist as a LocalPlaylist with isDaylist flag
        const daylistPlaylist = await window.api.daylistUpsert(
          daylistState.title,
          daylistState.tracks,
          daylistState.subtitle,
          {
            timeOfDay: daylistState.timeOfDay,
            lastUpdated: daylistState.generatedAt,
            nextUpdateAt: daylistState.nextUpdateAt
          }
        )
        
        // Update state atomically
        set((s) => {
          const otherPlaylists = s.localPlaylists.filter((pl) => !pl.isDaylist)
          return {
            daylistState,
            localPlaylists: daylistPlaylist ? [...otherPlaylists, daylistPlaylist] : s.localPlaylists
          }
        })
        
        get().notify(`«${daylistState.title}» готов (${daylistState.tracks.length} тр.)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось создать Daylist')
        console.error('Daylist generation error:', e)
      }
    },

    initDaylist: async () => {
      const current = get().daylistState
      if (!current || shouldUpdateDaylist(current.generatedAt)) {
        await get().generateDaylist()
      }
    },

    saveDaylistAsPlaylist: async () => {
      try {
        const daylistState = get().daylistState
        if (!daylistState) {
          get().notify('Daylist не найден')
          return null
        }
        
        const created = await window.api.createLocalPlaylist(
          daylistState.title,
          daylistState.tracks,
          daylistState.subtitle
        )
        
        if (created) {
          set((s) => ({
            daylistState: s.daylistState ? { ...s.daylistState, savedCycleId: String(created.id) } : null,
            localPlaylists: [...s.localPlaylists, created]
          }))
          get().notify(`Плейлист «${created.title}» сохранён в медиатеку`)
          return created
        }
        return null
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Не удалось сохранить плейлист')
        return null
      }
    },

    setEq: (g) => {
      if (!Array.isArray(g) || g.length !== 10 || !g.every(Number.isFinite)) return
      const eq = g.map((gain) => Math.max(-12, Math.min(12, gain)))
      setEqGains(get().eqEnabled ? eq : eq.map(() => 0))
      save('eq', eq)
      set({ eq })
      syncMiniPlayer(true)
    },

    setEqEnabled: (eqEnabled) => {
      const { eq } = get()
      setEqGains(eqEnabled ? eq : eq.map(() => 0))
      save('eqEnabled', eqEnabled)
      set({ eqEnabled })
      syncMiniPlayer(true)
    },

    notify: (msg) => {
      set({ toast: msg })
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => set({ toast: '' }), 2800)
    }
  }
})
