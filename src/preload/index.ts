import { contextBridge, ipcRenderer } from 'electron'
import type {
  Api,
  FallbackEvent,
  ImportProgress,
  MediaCmd,
  OfflineDownloadProgress,
  SpotifyStatus,
  TransferProgress,
  YandexStatus
} from '../shared/types'

const inv =
  (c: string) =>
  (...a: unknown[]) =>
    ipcRenderer.invoke(c, ...a)

const sub =
  <T>(channel: string) =>
  (cb: (v: T) => void) => {
    const fn = (_e: unknown, v: T): void => cb(v)
    ipcRenderer.on(channel, fn)
    return () => {
      ipcRenderer.removeListener(channel, fn)
    }
  }

const api = {
  search: inv('search'),
  chart: inv('chart'),
  chartPlaylists: inv('chartPlaylists'),
  playlistTracks: inv('playlistTracks'),
  upsert: inv('upsert'),
  library: inv('library'),
  flags: inv('flags'),
  toggleLike: inv('toggleLike'),
  likeAll: inv('likeAll'),
  record: inv('record'),
  waveNext: inv('waveNext'),
  djSpeak: inv('djSpeak'),
  prefetch: inv('prefetch'),
  moodMix: inv('moodMix'),
  download: inv('download'),
  downloadPlaylist: inv('downloadPlaylist'),
  cancelDownloadPlaylist: inv('cancelDownloadPlaylist'),
  transferPlaylist: inv('transferPlaylist'),
  getSettings: inv('getSettings'),
  updateSettings: inv('updateSettings'),
  scanFolder: inv('scanFolder'),
  history: inv('history'),
  prefs: inv('prefs'),
  resetPrefs: inv('resetPrefs'),
  stats: inv('stats'),
  importUrl: inv('importUrl'),
  importFile: inv('importFile'),
  localPlaylists: inv('localPlaylists'),
  localPlaylistTracks: inv('localPlaylistTracks'),
  deleteLocalPlaylist: inv('deleteLocalPlaylist'),
  lyrics: inv('lyrics'),
  setCompact: inv('setCompact'),
  winMinimize: inv('winMinimize'),
  winToggleMaximize: inv('winToggleMaximize'),
  winClose: inv('winClose'),
  winIsMaximized: inv('winIsMaximized'),
  openExternal: inv('openExternal'),
  spotifyStatus: inv('spotifyStatus'),
  spotifyLogin: inv('spotifyLogin'),
  spotifyLogout: inv('spotifyLogout'),
  spotifyPlaylists: inv('spotifyPlaylists'),
  spotifyPlaylistTracks: inv('spotifyPlaylistTracks'),
  spotifySyncLikes: inv('spotifySyncLikes'),
  spotifyImportPlaylist: inv('spotifyImportPlaylist'),
  yandexStatus: inv('yandexStatus'),
  yandexLogin: inv('yandexLogin'),
  yandexLogout: inv('yandexLogout'),
  yandexPlaylists: inv('yandexPlaylists'),
  yandexPlaylistTracks: inv('yandexPlaylistTracks'),
  yandexSyncLikes: inv('yandexSyncLikes'),
  yandexWave: inv('yandexWave'),
  onMedia: sub<MediaCmd>('media'),
  onScanProgress: sub<number>('scan:progress'),
  onImportProgress: sub<ImportProgress>('import:progress'),
  onTransferProgress: sub<TransferProgress>('transfer:progress'),
  onDownloadProgress: sub<OfflineDownloadProgress>('download:progress'),
  onFallback: sub<FallbackEvent>('track:fallback'),
  onSpotifyAuth: sub<SpotifyStatus>('spotify:auth'),
  onYandexAuth: sub<YandexStatus>('yandex:auth'),
  onMaximized: sub<boolean>('win:maximized')
} as unknown as Api

contextBridge.exposeInMainWorld('api', api)
