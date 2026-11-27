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
  explicit?: boolean
  liked?: boolean
  cached?: boolean
}

export interface LibraryStats {
  totalTracks: number
  likedCount: number
  cachedCount: number
  localCount: number
  historyCount: number
}

export interface PlaylistInfo {
  id: number
  title: string
  cover: string
  count: number
}

export interface LocalPlaylist {
  id: number
  title: string
  description?: string
  cover: string
  sourceUrl: string
  count: number
  createdAt: number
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

export interface ArtistPageData {
  artist: ArtistSummary
  topTracks: Track[]
  relatedArtists: ArtistSummary[]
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
}

export interface TransferProgress {
  target: 'spotify' | 'yandex'
  title: string
  done: number
  total: number
  matched: number
  finished?: boolean
}

export interface TransferResult {
  target: 'spotify' | 'yandex'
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
}

export type MiniPlayerCommand =
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'toggleLike' }
  | { type: 'seek'; sec: number }
  | { type: 'restore' }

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
export type IntegrationProvider = 'spotify' | 'yandex' | 'soundcloud'
export type JamPrivacy = 'ask' | 'open' | 'closed'

export interface CloudIntegrationRecord {
  provider: IntegrationProvider
  accessToken: string
  refreshToken?: string | null
  providerUserId?: string | null
  providerUsername?: string | null
  expiresAt?: number | null
}

export interface CloudBookmarkInput {
  trackKey: string
  timestampSec: number
  label: string
  createdAt: number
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
}

export interface SoundCloudPlaylistItem {
  id: string
  title: string
  cover: string
  count: number
  isLikes?: boolean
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
  tts: {
    synthesize(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult>
  }
  djRecordPlayed(track: { artist: string; title: string }): Promise<void>
  prefetch(t: Track): Promise<boolean>
  moodMix(mood: MoodKind): Promise<Track[]>
  download(t: Track): Promise<boolean>
  downloadPlaylist(tracks: Track[], title: string, quality: AudioQuality): Promise<OfflineDownloadProgress>
  cancelDownloadPlaylist(): Promise<void>
  listOfflineTracks(): Promise<OfflineTrackItem[]>
  deleteOfflineTrack(trackKeyOrId: string): Promise<boolean>
  getOfflineCacheStats(): Promise<OfflineCacheStats>
  clearOfflineCache(): Promise<OfflineCacheStats>
  openOfflineCacheFolder(): Promise<void>
  transferPlaylist(target: 'spotify' | 'yandex', title: string, tracks: Track[]): Promise<TransferResult>
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  selectCustomBg(): Promise<CustomBgFileResult | null>
  clearCustomBg(): Promise<{ ok: boolean }>
  scanFolder(): Promise<{ added: number } | null>
  history(limit: number): Promise<Track[]>
  prefs(): Promise<Pref[]>
  tasteSummary(): Promise<UserTasteSummary>
  resetPrefs(): Promise<void>
  stats(): Promise<LibraryStats>
  importUrl(url: string): Promise<ImportResult>
  importFile(): Promise<ImportResult | null>
  localPlaylists(): Promise<LocalPlaylist[]>
  localPlaylistTracks(id: number): Promise<Track[]>
  createLocalPlaylist(title: string, tracks: Track[], description?: string): Promise<LocalPlaylist>
  updatePlaylist(id: number, payload: UpdatePlaylistPayload): Promise<LocalPlaylist>
  deletePlaylist(id: number): Promise<void>
  deleteLocalPlaylist(id: number): Promise<void>
  removeTrackFromPlaylist(playlistId: number, trackId: string): Promise<RemoveTrackFromPlaylistResult>
  pickPlaylistCover(): Promise<PickPlaylistCoverResult | null>
  generateTrackRadio(seedTrack: Track, opts?: { refresh?: boolean }): Promise<TrackRadioStation>
  generateArtistRadio(artist: ArtistSummary): Promise<TrackRadioStation>
  listRecentRadios(limit?: number): Promise<TrackRadioStation[]>
  updateRecentRadio(station: TrackRadioStation): Promise<TrackRadioStation[]>
  saveRadioAsPlaylist(title: string, tracks: Track[]): Promise<LocalPlaylist>
  getArtistPage(ref: { artistId?: number; artistName?: string }): Promise<ArtistPageData | null>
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
  setCompact(enabled: boolean): Promise<void>
  openMiniPlayer(): Promise<void>
  closeMiniPlayer(restoreMain?: boolean): Promise<void>
  miniGetState(): Promise<MiniPlayerState | null>
  miniSendState(state: MiniPlayerState): void
  miniSendCommand(cmd: MiniPlayerCommand): Promise<void>
  winMinimize(): Promise<void>
  winToggleMaximize(): Promise<void>
  winClose(): Promise<void>
  winIsMaximized(): Promise<boolean>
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
  soundcloudWave(exclude: string[]): Promise<Track[]>
  exportServiceCredentials(provider: IntegrationProvider): Promise<CloudIntegrationRecord | null>
  exportAllServiceCredentials(): Promise<CloudIntegrationRecord[]>
  restoreCloudIntegrations(records: CloudIntegrationRecord[]): Promise<{
    spotify: SpotifyStatus
    yandex: YandexStatus
    soundcloud: SoundCloudStatus
  }>
  clearAllServiceSessions(): Promise<void>
  discordUpdatePresence(payload: DiscordPresencePayload | null): Promise<void>
  discordStatus(): Promise<DiscordRpcStatus>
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
  onSpotifyAuth(cb: (s: SpotifyStatus) => void): () => void
  onYandexAuth(cb: (s: YandexStatus) => void): () => void
  onSoundCloudAuth(cb: (s: SoundCloudStatus) => void): () => void
  onMaximized(cb: (v: boolean) => void): () => void
  onWindowHidden(cb: (hidden: boolean) => void): () => void
  onUpdateAvailable(cb: (ev: UpdateAvailableEvent) => void): () => void
  onUpdateProgress(cb: (ev: UpdateProgressEvent) => void): () => void
  onUpdateDownloaded(cb: (ev: UpdateDownloadedEvent) => void): () => void
  onUpdateNotAvailable(cb: (ev: UpdateNotAvailableEvent) => void): () => void
  onUpdateError(cb: (ev: UpdateErrorEvent) => void): () => void
  onDiscordStatus(cb: (s: DiscordRpcStatus) => void): () => void
  onMiniState(cb: (s: MiniPlayerState) => void): () => void
  onMiniCommand(cb: (cmd: MiniPlayerCommand) => void): () => void
  onMiniOpen(cb: (open: boolean) => void): () => void
}
