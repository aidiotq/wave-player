export interface Track {
  id: string
  title: string
  artist: string
  artistId?: number
  album: string
  albumId?: number
  duration: number
  cover: string
  genre: string
  bpm?: number
  source: 'local' | 'deezer' | 'youtube' | 'yandex' | 'spotify' | 'soundcloud'
  /** local: file path, deezer: track id, youtube: video id, yandex: track id, spotify: track id, soundcloud: track id */
  ref: string
  spotifyId?: string
  youtubeId?: string
  explicit?: boolean
  liked?: boolean
  cached?: boolean
  addedAt?: number
}

export interface LibraryStats {
  totalTracks: number
  likedCount: number
  cachedCount: number
  localCount: number
  historyCount: number
}

export interface ListeningHistoryEntry {
  id: number
  trackId: string
  title: string
  artist: string
  album: string
  duration: number
  cover: string
  source: Track['source']
  track: Track
  playedAt: number
  listenedSec: number
}

export interface ArtistStatItem {
  artist: string
  playCount: number
  totalSec: number
  coverUrl: string
}

export interface TrackStatItem {
  track: Track
  playCount: number
  totalSec: number
}

export interface SourceStatItem {
  source: Track['source']
  playCount: number
  fraction: number
}

export interface ListeningStatsSummary {
  totalSecToday: number
  totalSecWeek: number
  totalSecAllTime: number
  totalPlays: number
  topArtists: ArtistStatItem[]
  topTracks: TrackStatItem[]
  sourceDistribution: SourceStatItem[]
  mainVibeLabel: string
  peakTimeLabel: string
}

export interface HistoryRecordInput {
  track: Track
  listenedSec: number
  playedAt?: number
  updateRowId?: number
}

export interface HistoryGetOptions {
  limit?: number
  search?: string
}

export interface PlaylistInfo {
  id: number
  title: string
  cover: string
  count: number
}

export interface DaylistState {
  /** Unique cycle ID - changes when Daylist regenerates */
  cycleId: string
  /** Time of day when this cycle was generated */
  timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night'
  /** Timestamp when this cycle was generated */
  generatedAt: number
  /** Next auto-generate timestamp (generatedAt + 8 hours) */
  nextUpdateAt: number
  /** Display title (e.g. "🌅 Утро" or "☀️ Дневной фокус") */
  title: string
  /** Display subtitle (e.g. "Энергичные треки для пробуждения") */
  subtitle: string
  /** SVG data URL gradient cover */
  cover: string
  /** Current tracks in this cycle */
  tracks: Track[]
  /** If user saved this cycle, ID of saved playlist copy (doesn't block regeneration) */
  savedCycleId?: string | null
}

export interface LocalPlaylist {
  id: number
  title: string
  description?: string
  cover: string
  sourceUrl: string
  count: number
  createdAt: number
  cloudKey?: string
  isDaylist?: boolean
  daylistMeta?: {
    timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night'
    lastUpdated: number
    nextUpdateAt: number
  }
}

export interface UpdatePlaylistPayload {
  name: string
  description?: string
  coverPath?: string | null
  resetCover?: boolean
}

export interface PickPlaylistCoverResult {
  filePath: string
  fileName: string
  sizeBytes: number
  previewDataUrl: string
}

export interface RemoveTrackFromPlaylistResult {
  tracks: Track[]
  playlist: LocalPlaylist | null
}

export interface TrackRadioStation {
  id: string
  customTitle?: string
  seedTrack: Track
  tracks: Track[]
  featuredArtists: string[]
  sideCovers: string[]
  totalDurationSec: number
  updatedAt: number
}

export interface ArtistSummary {
  id: number
  name: string
  picture: string
  fans: number
}

export interface FollowedArtist {
  id: string
  deezerId: number
  name: string
  picture: string
  pictureUrl: string
  fans: number
  createdAt: number
  addedAt: number
}

export interface ArtistTracksPage {
  tracks: Track[]
  hasMore: boolean
  nextOffset: number
  total: number
}

export interface ArtistPageData {
  artist: ArtistSummary
  topTracks: Track[]
  relatedArtists: ArtistSummary[]
  hasMore?: boolean
  nextOffset?: number
  totalTracks?: number
  localTracksCount?: number
}

export interface ImportProgress {
  stage: 'parsing' | 'captcha' | 'matching' | 'done'
  done: number
  total: number
  found: number
  title?: string
}

export interface ImportResult {
  playlist: LocalPlaylist
  total: number
  matched: number
  tracks: Track[]
  warning?: string
}

export interface TransferProgress {
  target: 'spotify' | 'yandex' | 'youtube'
  title: string
  done: number
  total: number
  matched: number
  finished?: boolean
}

export interface TransferResult {
  target: 'spotify' | 'yandex' | 'youtube'
  title: string
  total: number
  transferred: number
}

export type AudioQuality = '320' | '192'

export interface OfflineDownloadProgress {
  title: string
  done: number
  total: number
  failed: number
  currentTrack?: string
  currentTrackId?: string
  finished?: boolean
  cancelled?: boolean
}

export interface OfflineTrackItem {
  trackKey: string
  trackId: string
  filePath: string
  title: string
  artist: string
  album: string
  duration: number
  source: Track['source']
  ref: string
  coverPath: string
  cover: string
  sizeBytes: number
  downloadedAt: number
}

export interface OfflineCacheStats {
  trackCount: number
  totalBytes: number
  totalMb: number
  cachePath: string
}

export interface StreamCacheStats {
  totalBytes: number
  totalMb: number
  maxBytes: number
  maxMb: number
  entryCount: number
  completeCount: number
  prefixCount: number
  cachePath: string
}

export type WavePerfProvider = 'CACHE' | 'YANDEX' | 'INNERTUBE' | 'SOUNDCLOUD' | 'PIPED' | 'YTDLP'

export interface WavePerfResolveEvent {
  trackId: string
  playSeq: number
  resolveMs: number
  provider: WavePerfProvider
  prefetchedBytes: boolean
}

export interface WavePerfMetrics {
  trackId: string
  provider: WavePerfProvider
  prefetchedBytes: boolean
  resolveMs: number
  bufferMs: number
  totalMs: number
  formatted: string
  timestamp: number
}

export interface StreamProxyInfo {
  baseUrl: string
  token: string
}

export interface CustomBgMiniState {
  enabled: boolean
  url: string
  blur: number
  dim: number
  glassOpacity: number
  pauseOnHide: boolean
  newYearTheme?: boolean
}

export interface SnowMiniState {
  enabled: boolean
  intensity: number
  speed: number
  scale: number
}

export interface CustomBgFileResult {
  fileName: string
  url: string
  sizeBytes: number
  version: number
  settings: AppSettings
}

export interface MiniProgressTick {
  progress: number
  duration: number
  playing: boolean
  loading?: boolean
}

export interface MiniPlayerState {
  track: {
    id: string
    title: string
    artist: string
    cover: string
    source: Track['source']
    duration: number
  } | null
  playing: boolean
  loading: boolean
  progress: number
  duration: number
  liked: boolean
  ambient: [string, string]
  customBg?: CustomBgMiniState
  snow?: SnowMiniState
  shuffle?: boolean
  repeat?: 'off' | 'all' | 'one'
  volume?: number
  muted?: boolean
  alwaysOnTop?: boolean
  gameMode?: boolean
  moments?: MiniMomentSegment[]
  momentMode?: MomentPlaybackMode
}

export interface MiniMomentSegment {
  startSec: number
  endSec: number
}

export type MiniPlayerCommand =
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'toggleLike' }
  | { type: 'seek'; sec: number }
  | { type: 'restore' }
  | { type: 'restoreWindow' }
  | { type: 'toggleShuffle' }
  | { type: 'cycleRepeat' }
  | { type: 'setVolume'; volume: number }
  | { type: 'toggleMute' }
  | { type: 'togglePin' }

export interface FallbackEvent {
  trackId: string
  from: 'yandex' | 'spotify' | 'soundcloud'
  via: 'yandex' | 'soundcloud' | 'ytdlp'
}

export interface SuperWaveMix {
  yandex: number
  spotify: number
  soundcloud: number
  local: number
}

export type DjFrequency = 3 | 5 | 8
export type DjVoice = 'dmitry' | 'svetlana' | 'off'
export type DjLlmProvider = 'wave_builtin' | 'groq' | 'gemini' | 'openai' | 'openrouter'
export type DjPersona = 'night_host' | 'sassy_critic' | 'music_geek'
export type DjChatMode = 'replace_next' | 'append' | 'album' | 'chat_only'
export type AutoGainLevel = 'quiet' | 'standard' | 'loud'

export interface AudioEffectsState {
  slowedReverb: boolean
  nightcore: boolean
  audio8d: boolean
}

export type DiscoveryMode = 'familiar' | 'balanced' | 'discovery'
export type WaveEnergy = 'low' | 'medium' | 'high'
export type BlacklistEntityType = 'track' | 'artist'

export interface WaveBlacklistEntry {
  id: number
  entityType: BlacklistEntityType
  entityKey: string
  displayName: string
  createdAt: number
}

export interface WavePromptProfile {
  rawPrompt: string
  genres: string[]
  seed_artists: string[]
  target_bpm_range: [number, number]
  energy: WaveEnergy
  instrumental_only: boolean
  mood_label: string
  via: 'llm' | 'local'
}

export interface TasteItem {
  name: string
  weight: number
}

export interface UserTasteSummary {
  topArtists: TasteItem[]
  topGenres: TasteItem[]
  updatedAt?: string
}

export interface BlendFriendProfile {
  userId: string
  username: string
  avatarUrl?: string
  topArtists: TasteItem[]
  topGenres: TasteItem[]
  compatibilityPercent?: number
}

export interface WaveOptions {
  vibe?: string
  seedTrack?: Track
  discoveryMode?: DiscoveryMode
  promptProfile?: WavePromptProfile | null
  timeAdapt?: boolean
  anchorTrack?: Track | null
  recentArtists?: string[]
  blendFriend?: BlendFriendProfile | null
}

export interface DjSpeechRequest {
  event: 'intro' | 'track' | 'vibe' | 'tuned' | 'manual'
  nextTrack?: Track
  prevTrack?: Track
  vibeLabel?: string
}

export interface TtsSynthesizeRequest {
  text: string
  voice?: string
  rate?: string
}

export interface TtsSynthesizeResult {
  ok: boolean
  audio: Uint8Array | null
  audioDataUrl: string | null
  mimeType?: 'audio/mpeg'
  voice?: string
  rate?: string
  error?: string
}

export interface DjSpeechResponse {
  text: string
  audio?: Uint8Array | null
  audioDataUrl: string | null
  voice: DjVoice
  persona?: DjPersona
  engine: 'edge-tts' | 'none'
}

export interface DjTtsResponse {
  audio?: Uint8Array | null
  audioDataUrl: string | null
  engine: 'edge-tts' | 'none'
  persona: DjPersona
}

export interface DjChatHistoryTurn {
  role: 'user' | 'dj'
  text: string
  /** Preserved mode from previous DJ response so the LLM sees consistent JSON in conversation history. */
  mode?: DjChatMode
  /** Number of tracks returned in the previous DJ response (used to reconstruct assistant JSON in history). */
  trackCount?: number
}

export interface DjGeneratedAlbum {
  id: string
  title: string
  description: string
  prompt: string
  cover: string
  sideCovers: string[]
  tracks: Track[]
  totalDurationSec: number
  createdAt: number
  savedPlaylistId?: number | null
  usedModel?: string
  remainingRequests?: number
  dailyLimit?: number
}

export interface DjAlbumRequest {
  prompt: string
  persona?: DjPersona
  currentTrack?: Pick<Track, 'id' | 'artist' | 'title' | 'genre' | 'bpm'> | null
}

export type DjAlbumIpcResult =
  | {
      ok: true
      album: DjGeneratedAlbum
      reply: string
      audio?: Uint8Array | null
      audioDataUrl: string | null
      engine: 'edge-tts' | 'none'
    }
  | { ok: false; error: string; limitExceeded?: boolean; openSettingsCta?: boolean; remainingRequests?: number }

export interface DjChatMessage {
  id: string
  role: 'user' | 'dj'
  text: string
  persona?: DjPersona
  mode?: DjChatMode
  tracks?: Track[]
  album?: DjGeneratedAlbum | null
  timestamp: number
  error?: boolean
  openSettingsCta?: boolean
}

export interface DjChatRequest {
  message: string
  history: DjChatHistoryTurn[]
  persona: DjPersona
  intent?: 'wave' | 'album'
  currentTrack?: Pick<Track, 'id' | 'artist' | 'title' | 'genre' | 'bpm'> | null
  queueTracks?: { id?: string; artist: string; title: string }[]
  /** Strict rules of the active AI DJ session (quick chips / background refill), injected into the system prompt. */
  sessionRules?: string
  /** "Similar to current track" request: the local similar-track engine may be used as a fallback. */
  similarToCurrent?: boolean
  /** Background wave refill: skip TTS synthesis for this reply. */
  silent?: boolean
  /** Upper bound of returned tracks (3–7, default 7). */
  maxTracks?: number
}

export interface DjChatResponse {
  reply: string
  mode: DjChatMode
  tracks: Track[]
  album?: DjGeneratedAlbum | null
  audio?: Uint8Array | null
  audioDataUrl: string | null
  engine: 'edge-tts' | 'none'
  retried?: boolean
  usedModel?: string
  remainingRequests?: number
  dailyLimit?: number
}

export type DjChatIpcResult =
  | ({ ok: true } & DjChatResponse)
  | { ok: false; error: string; limitExceeded?: boolean; openSettingsCta?: boolean; remainingRequests?: number }

export interface DjKeyTestRequest {
  provider?: DjLlmProvider
  model?: string
  apiKey?: string
}

export interface DjKeyTestResult {
  ok: boolean
  latencyMs?: number
  model?: string
  models?: DjModelOption[]
  message: string
}

export interface DjModelOption {
  id: string
  displayName: string
}

export interface DjListModelsRequest {
  provider?: DjLlmProvider
  apiKey?: string
}

export interface DjListModelsResult {
  ok: boolean
  models: DjModelOption[]
  error?: string
}

export interface DiscordPresencePayload {
  title: string
  artist: string
  album?: string
  cover?: string
  progress: number
  duration: number
  playing: boolean
}

export interface DiscordRpcStatus {
  enabled: boolean
  connected: boolean
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error'
  currentVersion: string
  latestVersion?: string
  releaseName?: string
  releaseUrl?: string
  progress?: number
  bytesPerSecond?: number
  error?: string
  isPackaged?: boolean
}

export interface UpdateAvailableEvent {
  version: string
  releaseName?: string
}

export interface UpdateProgressEvent {
  percent: number
  bytesPerSecond?: number
  transferred?: number
  total?: number
}

export interface UpdateDownloadedEvent {
  version: string
}

export interface UpdateNotAvailableEvent {
  version?: string
}

export interface UpdateErrorEvent {
  message: string
}

export interface JamTrackMeta {
  title: string
  artist: string
  album?: string
  duration?: number
  cover?: string
  source?: Track['source']
  ref?: string
  spotifyId?: string
}

export interface AppSettings {
  crossSyncLikes: boolean
  preferGlobalUncensored: boolean
  yandexQuality: AudioQuality
  superWaveMix: SuperWaveMix
  minimizeToTray: boolean
  aiDjEnabled: boolean
  aiDjVoiceEnabled: boolean
  aiDjPersona: DjPersona
  aiDjFrequency: DjFrequency
  aiDjVoice: DjVoice
  aiDjProvider: DjLlmProvider
  aiDjModel: string
  /** True when an encrypted BYOK API key is stored locally in Main Process safeStorage */
  aiDjHasKey: boolean
  /** Safe masked preview (e.g. "AIza••••3k9F") — raw API key never leaves Main Process */
  aiDjKeyMasked: string
  /** Agent Wave personalization, voice & avatar settings */
  agentPersona: import('./agent/types').AgentPersonaPreset
  agentUserName: string
  agentTalkativeness: import('./agent/types').AgentTalkativeness
  agentCustomPrompt: string
  agentHotkey: string
  agentSttIdleUnloadMin: number
  agentVoiceEnabled: boolean
  agentVoiceVolume: number
  agentAvatarHair: import('./agent/types').AgentAvatarHairPalette
  agentAvatarEyes: import('./agent/types').AgentAvatarEyeColor
  agentAvatarAccessory: import('./agent/types').AgentAvatarAccessory
  discordRpcEnabled: boolean
  autoGainEnabled: boolean
  autoGainLevel: AutoGainLevel
  audioOutputDeviceId: string
  customBgEnabled: boolean
  customBgFile: string
  customBgVersion: number
  customBgBlur: number
  customBgDim: number
  customBgGlassOpacity: number
  customBgPauseOnHide: boolean
  newYearThemeEnabled: boolean
  snowEnabled: boolean
  snowIntensity: number
  snowSpeed: number
  snowScale: number
  discoveryMode: DiscoveryMode
  waveTimeAdapt: boolean
  /** Performance mode: disable heavy effects even in focused window */
  gameModeEnabled: boolean
  /** Auto-suspend graphics when window is hidden or minimized */
  suspendGraphicsInBackground: boolean
}

export interface LyricLine {
  time: number
  text: string
}

export interface LyricsData {
  synced: LyricLine[]
  plain: string
}

export interface TrackBookmark {
  id: number
  trackKey: string
  timestampSec: number
  label: string
  createdAt: number
}

export interface TrackMoment {
  id: number
  trackKey: string
  startSec: number
  endSec: number
  label?: string
  createdAt: number
}

export type MomentPlaybackMode = 'moments' | 'abLoop' | 'full'

export interface AddMomentResult {
  ok: boolean
  moment?: TrackMoment
  moments: TrackMoment[]
  error?: string
}

export interface LyricsSearchMatch {
  id: string
  title: string
  artist: string
  album?: string
  duration?: number
  cover?: string
  snippet: string
  matchedQuery: string
  source: 'lrclib' | 'genius' | 'fallback'
}

export type MoodKind = 'focus' | 'gym' | 'chill'
export type WaveSource = 'auto' | 'autonomous' | 'yandex' | 'soundcloud' | 'hybrid'
export type IntegrationProvider = 'spotify' | 'yandex' | 'soundcloud' | 'youtube'
export type JamPrivacy = 'ask' | 'open' | 'closed'

export interface CloudIntegrationRecord {
  provider: IntegrationProvider
  accessToken: string
  refreshToken?: string | null
  providerUserId?: string | null
  providerUsername?: string | null
  expiresAt?: number | null
  updatedAt?: number | null
}

export interface CloudBookmarkInput {
  trackKey: string
  timestampSec: number
  label: string
  createdAt: number
}

export interface CloudMomentInput {
  trackId: string
  startSec: number
  endSec: number
  label: string
  updatedAt?: string
}

export interface CloudPlaylistPayload {
  clientKey: string
  title: string
  description: string
  coverUrl: string
  sourceUrl: string
  tracks: Track[]
  createdAt: number
  updatedAt?: string
}

export interface CloudTasteEntry {
  key: string
  name: string
  score: number
}

export interface CloudTasteProfilePayload {
  artists: CloudTasteEntry[]
  genres: CloudTasteEntry[]
  tags: CloudTasteEntry[]
  blacklist: { entityType: BlacklistEntityType; entityKey: string; displayName: string; createdAt: number }[]
  listeningTod: Record<string, { artist: string; weight: number; eventCount: number }[]>
}

export interface SoundCloudProfile {
  id: number
  username: string
  name: string
  avatar?: string
  permalinkUrl?: string
}

export interface SoundCloudStatus {
  connected: boolean
  profile?: SoundCloudProfile
  sessionExpired?: boolean
}

export interface SoundCloudPlaylistItem {
  id: string
  title: string
  cover: string
  count: number
  isLikes?: boolean
  isStream?: boolean
}

export interface YouTubeMusicProfile {
  name: string
  handle?: string
  avatar?: string
}

export interface YouTubeMusicStatus {
  connected: boolean
  profile?: YouTubeMusicProfile
}

export interface YouTubeMusicPlaylistItem {
  id: string
  browseId: string
  title: string
  subtitle?: string
  cover: string
  count: number
  isLikes?: boolean
}

export interface ServiceImportSummary {
  likedCount: number
  playlistsCount: number
  streamCount?: number
}

export interface SpotifyProfile {
  id: string
  name: string
  email?: string
  avatar?: string
  product?: string
}

export interface SpotifyStatus {
  connected: boolean
  expiresAt?: number
  profile?: SpotifyProfile
}

export interface SpotifyPlaylistItem {
  id: string
  title: string
  cover: string
  count: number
  isLiked?: boolean
}

export interface YandexProfile {
  uid: number
  login: string
  name: string
  avatar?: string
  plus?: boolean
}

export interface YandexStatus {
  connected: boolean
  profile?: YandexProfile
}

export interface YandexPlaylistItem {
  kind: number | 'likes'
  uid: number
  title: string
  cover: string
  count: number
  isLikes?: boolean
}

export interface SearchResult {
  artists: ArtistSummary[]
  deezer: Track[]
  youtube: Track[]
  hasMore: boolean
  nextOffset: number
  total?: number
}

export interface SearchOptions {
  limit?: number
  offset?: number
}

export type PlayEvent = 'finish' | 'skip' | 'skip_fast' | 'skip_mid' | 'replay' | 'dislike' | 'partial'
export type MediaCmd = 'play-pause' | 'next' | 'prev' | 'stop'

export interface Pref {
  kind: string
  key: string
  weight: number
}

export interface Api {
  search(q: string, opts?: SearchOptions): Promise<SearchResult>
  chart(): Promise<Track[]>
  chartPlaylists(): Promise<PlaylistInfo[]>
  playlistTracks(id: number): Promise<Track[]>
  upsert(t: Track[]): Promise<void>
  library(): Promise<Track[]>
  flags(): Promise<{ liked: string[]; cached: string[]; offlineKeys: string[] }>
  toggleLike(t: Track): Promise<boolean>
  likeAll(tracks: Track[]): Promise<string[]>
  record(id: string, listened: number, duration: number, event: PlayEvent): Promise<void>
  waveNext(
    count: number,
    exclude: string[],
    source?: WaveSource,
    mix?: SuperWaveMix,
    opts?: WaveOptions
  ): Promise<Track[]>
  listWaveBlacklist(): Promise<WaveBlacklistEntry[]>
  addWaveBlacklist(entityType: BlacklistEntityType, entityKey: string, displayName: string): Promise<WaveBlacklistEntry>
  removeWaveBlacklist(id: number): Promise<void>
  djSaveKey(apiKey: string): Promise<AppSettings>
  djTestKey(req?: DjKeyTestRequest): Promise<DjKeyTestResult>
  djListModels(req?: DjListModelsRequest): Promise<DjListModelsResult>
  djChat(req: DjChatRequest): Promise<DjChatIpcResult>
  djGenerateAlbum(req: DjAlbumRequest): Promise<DjAlbumIpcResult>
  djSpeak(req: DjSpeechRequest): Promise<DjSpeechResponse | null>
  djTts(text: string, persona?: DjPersona): Promise<DjTtsResponse>
  agentTurn(req: import('./agent/types').AgentTurnRequest): Promise<import('./agent/types').AgentTurnIpcResult>
  agentHotkeyStatus(): Promise<import('./agent/types').AgentHotkeyStatus>
  agentSetHotkey(accelerator: string): Promise<import('./agent/types').AgentHotkeyStatus>
  agentSttStatus(): Promise<import('./agent/types').AgentSttStatus>
  agentSttStart(): Promise<{ ok: boolean; error?: string; status: import('./agent/types').AgentSttStatus }>
  agentSttChunk(samples: Float32Array, sampleRate?: number): void
  agentSttStop(): Promise<void>
  agentSttCancel(): Promise<void>
  agentSttUnload(): Promise<import('./agent/types').AgentSttStatus>
  agentOpenSttFolder(): Promise<string>
  agentTtsStatus(): Promise<import('./agent/types').AgentTtsStatus>
  agentTtsSynthesize(
    req: import('./agent/types').AgentTtsSynthesizeRequest
  ): Promise<import('./agent/types').AgentTtsSynthesizeResult>
  djRecordPlayed(track: { artist: string; title: string }): Promise<void>
  prefetch(t: Track): Promise<boolean>
  cancelPrefetch(): Promise<void>
  getStreamProxyInfo(): Promise<StreamProxyInfo>
  getStreamCacheStats(): Promise<StreamCacheStats>
  clearStreamCache(): Promise<StreamCacheStats>
  reportStreamError(trackId: string, forceOriginal?: boolean): Promise<void>
  moodMix(mood: MoodKind): Promise<Track[]>
  download(t: Track): Promise<boolean>
  downloadPlaylist(tracks: Track[], title: string, quality: AudioQuality): Promise<OfflineDownloadProgress>
  cancelDownloadPlaylist(): Promise<void>
  listOfflineTracks(): Promise<OfflineTrackItem[]>
  deleteOfflineTrack(trackKeyOrId: string): Promise<boolean>
  getOfflineCacheStats(): Promise<OfflineCacheStats>
  clearOfflineCache(): Promise<OfflineCacheStats>
  openOfflineCacheFolder(): Promise<void>
  transferPlaylist(target: 'spotify' | 'yandex' | 'youtube', title: string, tracks: Track[]): Promise<TransferResult>
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  selectCustomBg(): Promise<CustomBgFileResult | null>
  clearCustomBg(): Promise<{ ok: boolean }>
  scanFolder(): Promise<{ added: number } | null>
  history(limit: number): Promise<Track[]>
  historyRecord(input: HistoryRecordInput): Promise<{ id: number } | null>
  historyRecordFlush(input: HistoryRecordInput): void
  historyGet(opts?: HistoryGetOptions): Promise<ListeningHistoryEntry[]>
  historyStats(): Promise<ListeningStatsSummary>
  historyClear(): Promise<{ ok: boolean }>
  prefs(): Promise<Pref[]>
  tasteSummary(): Promise<UserTasteSummary>
  resetPrefs(): Promise<void>
  stats(): Promise<LibraryStats>
  importUrl(url: string): Promise<ImportResult>
  importFile(): Promise<ImportResult | null>
  localPlaylists(): Promise<LocalPlaylist[]>
  localPlaylistTracks(id: number): Promise<Track[]>
  saveRecommendedPlaylist(id: number): Promise<LocalPlaylist>
  createLocalPlaylist(title: string, tracks: Track[], description?: string): Promise<LocalPlaylist>
  daylistUpsert(title: string, tracks: Track[], description?: string, daylistMeta?: { timeOfDay: string; lastUpdated: number; nextUpdateAt: number }): Promise<LocalPlaylist>
  updatePlaylist(id: number, payload: UpdatePlaylistPayload): Promise<LocalPlaylist>
  deletePlaylist(id: number): Promise<void>
  deleteLocalPlaylist(id: number): Promise<void>
  addTrackToPlaylist(playlistId: number, track: Track): Promise<RemoveTrackFromPlaylistResult & { added: boolean }>
  removeTrackFromPlaylist(playlistId: number, trackId: string): Promise<RemoveTrackFromPlaylistResult>
  pickPlaylistCover(): Promise<PickPlaylistCoverResult | null>
  generateTrackRadio(seedTrack: Track, opts?: { refresh?: boolean }): Promise<TrackRadioStation>
  generateArtistRadio(artist: ArtistSummary): Promise<TrackRadioStation>
  listRecentRadios(limit?: number): Promise<TrackRadioStation[]>
  updateRecentRadio(station: TrackRadioStation): Promise<TrackRadioStation[]>
  saveRadioAsPlaylist(title: string, tracks: Track[]): Promise<LocalPlaylist>
  getArtistPage(ref: {
    artistId?: number
    artistName?: string
    requestId?: string
    pageSize?: number
  }): Promise<ArtistPageData | null>
  getArtistTracksPage(ref: {
    artistId?: number
    artistName?: string
    offset: number
    limit?: number
    requestId?: string
  }): Promise<ArtistTracksPage>
  cancelArtistRequest(requestId?: string): Promise<void>
  listFollowedArtists(): Promise<FollowedArtist[]>
  followArtist(artist: ArtistSummary | { id?: string | number; name: string; picture?: string; pictureUrl?: string; fans?: number }): Promise<FollowedArtist[]>
  unfollowArtist(artistId: string | number): Promise<FollowedArtist[]>
  lyrics(title: string, artist: string, duration: number): Promise<LyricsData | null>
  searchByLyrics(query: string): Promise<LyricsSearchMatch[]>
  listBookmarks(trackKey: string): Promise<TrackBookmark[]>
  listAllBookmarks(): Promise<TrackBookmark[]>
  addBookmark(trackKey: string, timestampSec: number, label: string): Promise<TrackBookmark>
  deleteBookmark(id: number): Promise<void>
  mergeCloudBookmarks(items: CloudBookmarkInput[]): Promise<void>
  listMoments(trackKey: string): Promise<TrackMoment[]>
  listAllMoments(): Promise<TrackMoment[]>
  addMoment(
    trackKey: string,
    startSec: number,
    endSec: number,
    label?: string,
    maxDuration?: number
  ): Promise<AddMomentResult>
  deleteMoment(id: number): Promise<void>
  mergeCloudMoments(items: CloudMomentInput[]): Promise<void>
  listLikedTracks(): Promise<Track[]>
  mergeCloudLikes(tracks: Track[]): Promise<string[]>
  unlikeTracksByIds(ids: string[]): Promise<string[]>
  exportPlaylistsForCloud(): Promise<CloudPlaylistPayload[]>
  mergeCloudPlaylists(items: CloudPlaylistPayload[]): Promise<LocalPlaylist[]>
  deleteLocalPlaylistsByCloudKeys(keys: string[]): Promise<LocalPlaylist[]>
  mergeCloudFollowedArtists(items: FollowedArtist[]): Promise<FollowedArtist[]>
  exportTasteProfile(): Promise<CloudTasteProfilePayload>
  mergeCloudTasteProfile(profile: CloudTasteProfilePayload): Promise<void>
  authStorageGet(key: string): Promise<string | null>
  authStorageSet(key: string, value: string): Promise<void>
  authStorageRemove(key: string): Promise<void>
  setCompact(enabled: boolean): Promise<void>
  openMiniPlayer(initialState?: MiniPlayerState): Promise<void>
  closeMiniPlayer(restoreMain?: boolean): Promise<void>
  miniGetState(): Promise<MiniPlayerState | null>
  miniSendState(state: MiniPlayerState): void
  miniSendProgress(tick: MiniProgressTick): void
  miniSendCommand(cmd: MiniPlayerCommand): Promise<void>
  winMinimize(): Promise<void>
  winToggleMaximize(): Promise<void>
  winClose(): Promise<void>
  winIsMaximized(): Promise<boolean>
  winIsHidden(): Promise<boolean>
  winIsActive(): Promise<boolean>
  openExternal(url: string): Promise<void>
  setWaveAuthToken(token: string | null): Promise<void>
  spotifyStatus(): Promise<SpotifyStatus>
  spotifyLogin(): Promise<SpotifyStatus>
  spotifyLogout(): Promise<void>
  spotifyPlaylists(): Promise<SpotifyPlaylistItem[]>
  spotifyPlaylistTracks(id: string): Promise<Track[]>
  spotifySyncLikes(): Promise<Track[]>
  spotifyImportPlaylist(id: string, title: string): Promise<ImportResult>
  yandexStatus(): Promise<YandexStatus>
  yandexLogin(): Promise<YandexStatus>
  yandexLogout(): Promise<void>
  yandexPlaylists(): Promise<YandexPlaylistItem[]>
  yandexPlaylistTracks(uid: number, kind: number | 'likes'): Promise<Track[]>
  yandexSyncLikes(): Promise<Track[]>
  yandexWave(exclude: string[]): Promise<Track[]>
  soundcloudStatus(): Promise<SoundCloudStatus>
  soundcloudLogin(): Promise<SoundCloudStatus>
  soundcloudLoginWithToken(token: string): Promise<SoundCloudStatus>
  soundcloudLogout(): Promise<void>
  soundcloudPlaylists(): Promise<SoundCloudPlaylistItem[]>
  soundcloudPlaylistTracks(id: string): Promise<Track[]>
  soundcloudSyncLikes(): Promise<Track[]>
  soundcloudStream(): Promise<Track[]>
  soundcloudImportLibrary(): Promise<ServiceImportSummary>
  soundcloudWave(exclude: string[]): Promise<Track[]>
  youtubeStatus(): Promise<YouTubeMusicStatus>
  youtubeLogin(): Promise<YouTubeMusicStatus>
  youtubeLoginWithCookie(rawCookie: string): Promise<YouTubeMusicStatus>
  youtubeLogout(): Promise<void>
  youtubePlaylists(): Promise<YouTubeMusicPlaylistItem[]>
  youtubePlaylistTracks(browseId: string): Promise<Track[]>
  youtubeSyncLikes(): Promise<Track[]>
  youtubeImportLibrary(): Promise<ServiceImportSummary>
  exportServiceCredentials(provider: IntegrationProvider): Promise<CloudIntegrationRecord | null>
  exportAllServiceCredentials(): Promise<CloudIntegrationRecord[]>
  restoreCloudIntegrations(records: CloudIntegrationRecord[]): Promise<{
    spotify: SpotifyStatus
    yandex: YandexStatus
    soundcloud: SoundCloudStatus
    youtube: YouTubeMusicStatus
  }>
  clearAllServiceSessions(): Promise<void>
  discordUpdatePresence(payload: DiscordPresencePayload | null): Promise<void>
  discordStatus(): Promise<DiscordRpcStatus>
  discordLastActivity(): Promise<{
    type: number
    details: string
    state: string
    assets: {
      large_image: string
      large_text?: string
      small_image: string
      small_text: string
    }
    timestamps?: { start: number; end: number }
    buttons: Array<{ label: string; url: string }>
    instance: boolean
  } | null>
  checkUpdates(): Promise<UpdateStatus>
  installUpdate(): Promise<void>
  getUpdateStatus(): Promise<UpdateStatus>
  resolveJamTrack(meta: JamTrackMeta): Promise<Track | null>
  onMedia(cb: (c: MediaCmd) => void): () => void
  onScanProgress(cb: (n: number) => void): () => void
  onImportProgress(cb: (p: ImportProgress) => void): () => void
  onTransferProgress(cb: (p: TransferProgress) => void): () => void
  onDownloadProgress(cb: (p: OfflineDownloadProgress) => void): () => void
  onFallback(cb: (e: FallbackEvent) => void): () => void
  onPerfResolve(cb: (e: WavePerfResolveEvent) => void): () => void
  onSpotifyAuth(cb: (s: SpotifyStatus) => void): () => void
  onYandexAuth(cb: (s: YandexStatus) => void): () => void
  onSoundCloudAuth(cb: (s: SoundCloudStatus) => void): () => void
  onYouTubeAuth(cb: (s: YouTubeMusicStatus) => void): () => void
  onMaximized(cb: (v: boolean) => void): () => void
  onWindowHidden(cb: (hidden: boolean) => void): () => void
  onWindowActive(cb: (active: boolean) => void): () => void
  onUpdateAvailable(cb: (ev: UpdateAvailableEvent) => void): () => void
  onUpdateProgress(cb: (ev: UpdateProgressEvent) => void): () => void
  onUpdateDownloaded(cb: (ev: UpdateDownloadedEvent) => void): () => void
  onUpdateNotAvailable(cb: (ev: UpdateNotAvailableEvent) => void): () => void
  onUpdateError(cb: (ev: UpdateErrorEvent) => void): () => void
  onDiscordStatus(cb: (s: DiscordRpcStatus) => void): () => void
  onMiniState(cb: (s: MiniPlayerState) => void): () => void
  onMiniProgress(cb: (tick: MiniProgressTick) => void): () => void
  onMiniCommand(cb: (cmd: MiniPlayerCommand) => void): () => void
  onMiniOpen(cb: (open: boolean) => void): () => void
  onAgentHotkey(cb: () => void): () => void
  onAgentSttEvent(cb: (ev: import('./agent/types').AgentSttSessionEvent) => void): () => void
}
