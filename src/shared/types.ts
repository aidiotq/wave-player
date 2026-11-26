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
  source: 'local' | 'deezer' | 'youtube' | 'yandex' | 'spotify'
  /** local: file path, deezer: track id, youtube: video id, yandex: track id, spotify: track id */
  ref: string
  spotifyId?: string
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
  cover: string
  sourceUrl: string
  count: number
  createdAt: number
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
  finished?: boolean
  cancelled?: boolean
}

export interface FallbackEvent {
  trackId: string
  from: 'yandex' | 'spotify'
  via: 'yandex' | 'ytdlp'
}

export interface SuperWaveMix {
  yandex: number
  spotify: number
  local: number
}

export type DjFrequency = 3 | 5 | 8
export type DjVoice = 'male' | 'female'
export type DjLlmProvider = 'auto' | 'gemini' | 'openai'

export interface WaveOptions {
  vibe?: string
  seedTrack?: Track
}

export interface DjSpeechRequest {
  event: 'intro' | 'track' | 'vibe' | 'tuned' | 'manual'
  nextTrack?: Track
  prevTrack?: Track
  vibeLabel?: string
}

export interface DjSpeechResponse {
  text: string
  audioDataUrl: string | null
  voice: DjVoice
  engine: 'edge-tts' | 'speech-synthesis'
}

export interface AppSettings {
  crossSyncLikes: boolean
  yandexQuality: AudioQuality
  superWaveMix: SuperWaveMix
  minimizeToTray: boolean
  aiDjEnabled: boolean
  aiDjFrequency: DjFrequency
  aiDjVoice: DjVoice
  aiDjLlmProvider: DjLlmProvider
  aiDjApiKey: string
}

export interface LyricLine {
  time: number
  text: string
}

export interface LyricsData {
  synced: LyricLine[]
  plain: string
}

export type MoodKind = 'focus' | 'gym' | 'chill'
export type WaveSource = 'auto' | 'autonomous' | 'yandex' | 'hybrid'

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
  deezer: Track[]
  youtube: Track[]
}

export type PlayEvent = 'finish' | 'skip' | 'partial'
export type MediaCmd = 'play-pause' | 'next' | 'prev' | 'stop'

export interface Pref {
  kind: string
  key: string
  weight: number
}

export interface Api {
  search(q: string): Promise<SearchResult>
  chart(): Promise<Track[]>
  chartPlaylists(): Promise<PlaylistInfo[]>
  playlistTracks(id: number): Promise<Track[]>
  upsert(t: Track[]): Promise<void>
  library(): Promise<Track[]>
  flags(): Promise<{ liked: string[]; cached: string[] }>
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
  djSpeak(req: DjSpeechRequest): Promise<DjSpeechResponse>
  prefetch(t: Track): Promise<boolean>
  moodMix(mood: MoodKind): Promise<Track[]>
  download(t: Track): Promise<boolean>
  downloadPlaylist(tracks: Track[], title: string, quality: AudioQuality): Promise<OfflineDownloadProgress>
  cancelDownloadPlaylist(): Promise<void>
  transferPlaylist(target: 'spotify' | 'yandex', title: string, tracks: Track[]): Promise<TransferResult>
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  scanFolder(): Promise<{ added: number } | null>
  history(limit: number): Promise<Track[]>
  prefs(): Promise<Pref[]>
  resetPrefs(): Promise<void>
  stats(): Promise<LibraryStats>
  importUrl(url: string): Promise<ImportResult>
  importFile(): Promise<ImportResult | null>
  localPlaylists(): Promise<LocalPlaylist[]>
  localPlaylistTracks(id: number): Promise<Track[]>
  deleteLocalPlaylist(id: number): Promise<void>
  lyrics(title: string, artist: string, duration: number): Promise<LyricsData | null>
  setCompact(enabled: boolean): Promise<void>
  winMinimize(): Promise<void>
  winToggleMaximize(): Promise<void>
  winClose(): Promise<void>
  winIsMaximized(): Promise<boolean>
  openExternal(url: string): Promise<void>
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
  onMedia(cb: (c: MediaCmd) => void): () => void
  onScanProgress(cb: (n: number) => void): () => void
  onImportProgress(cb: (p: ImportProgress) => void): () => void
  onTransferProgress(cb: (p: TransferProgress) => void): () => void
  onDownloadProgress(cb: (p: OfflineDownloadProgress) => void): () => void
  onFallback(cb: (e: FallbackEvent) => void): () => void
  onSpotifyAuth(cb: (s: SpotifyStatus) => void): () => void
  onYandexAuth(cb: (s: YandexStatus) => void): () => void
  onMaximized(cb: (v: boolean) => void): () => void
}
