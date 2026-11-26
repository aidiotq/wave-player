import { create } from 'zustand'
import type {
  AppSettings,
  AudioQuality,
  DjSpeechRequest,
  FallbackEvent,
  LocalPlaylist,
  MoodKind,
  OfflineDownloadProgress,
  SpotifyPlaylistItem,
  SpotifyStatus,
  Track,
  TransferProgress,
  WaveSource,
  YandexPlaylistItem,
  YandexStatus
} from '../../shared/types'
import {
  crossfadeTo,
  decks,
  ensureAudioCtx,
  getActiveAudio,
  isActiveAudio,
  playDjVoice,
  playImmediate,
  setAudioOutputDevice,
  setEqGains,
  setMasterVolume,
  setSleepFadeMultiplier,
  stopDjVoice
} from './audio'
import { prefetchManager, type PrefetchInfo } from './prefetch'

export const WAVE_VIBES = [
  'Ночной синт и чилл',
  'Драйв и тяжёлый бас',
  'Инди и мелодичный рок',
  'Электроника и грув',
  'Уютный R&B и соул',
  'Свежие открытия'
] as const

export type View = 'home' | 'search' | 'library' | 'wave' | 'import' | 'settings'
export type Repeat = 'off' | 'all' | 'one'
export type SleepTimerMode = 'off' | 'minutes' | 'trackEnd'

export interface SleepTimerState {
  mode: SleepTimerMode
  endsAt?: number
  remainingSec?: number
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
  manualWaveIds: Set<string>
  djSpeaking: boolean
  djCaption: string
  prefetchInfo: PrefetchInfo
  sleepTimer: SleepTimerState
  sinkId: string
  lyricsOpen: boolean
  compact: boolean
  liked: Set<string>
  cached: Set<string>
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
  eq: number[]
  toast: string
  setView(v: View): void
  init(): Promise<void>
  refreshPlaylists(): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  downloadPlaylistOffline(tracks: Track[], title: string, quality?: AudioQuality): Promise<void>
  cancelDownloadPlaylist(): Promise<void>
  transferPlaylistTo(target: 'spotify' | 'yandex', title: string, tracks: Track[]): Promise<void>
  loginSpotify(): Promise<void>
  logoutSpotify(): Promise<void>
  syncSpotifyLikes(): Promise<void>
  loginYandex(): Promise<void>
  logoutYandex(): Promise<void>
  syncYandexLikes(): Promise<void>
  playList(tracks: Track[], i: number, wave?: boolean): void
  jumpInQueue(targetIndex: number): void
  startWave(source?: WaveSource): Promise<void>
  setWaveSource(source: WaveSource): void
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
let sleepInterval: ReturnType<typeof setInterval> | undefined

export const useStore = create<State>((set, get) => {
  prefetchManager.onChange((prefetchInfo) => set({ prefetchInfo }))

  /** Reinforcement: report what happened with the current track exactly once. Returns event type. */
  const report = async (auto: boolean): Promise<'finish' | 'skip' | 'partial' | null> => {
    const { current } = get()
    if (!current || recorded) return null
    recorded = true
    const el = getActiveAudio()
    const listened = el.currentTime
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : current.duration
    if (listened < 0.5 && !auto) {
      // Instant skip still counts as a skip in wave mode
      await window.api.record(current.id, listened, dur, 'skip')
      return 'skip'
    }
    let ev: 'finish' | 'skip' | 'partial'
    if (auto || (dur > 0 && listened / dur > 0.8)) ev = 'finish'
    else if (listened < 15) ev = 'skip'
    else ev = 'partial'
    await window.api.record(current.id, listened, dur, ev)
    return ev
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
      const more = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        get().queue.map((t) => t.id),
        get().waveSource,
        get().settings.superWaveMix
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
   * Real-time reaction on <15s skip in My Wave:
   * keeps played tracks + the already-prefetched current track (index),
   * discards the stale tail after it, and regenerates 9 fresh tracks with updated weights.
   */
  const regenerateWaveTail = async (keepIndex: number, skippedId: string): Promise<void> => {
    const seq = ++waveGenSeq
    const head = get().queue.slice(0, keepIndex + 1)
    set({ queue: head })
    syncPrefetch(head, keepIndex)

    waveLoading = true
    try {
      const exclude = [...head.map((t) => t.id), skippedId]
      const fresh = await window.api.waveNext(
        WAVE_BATCH_SIZE,
        exclude,
        get().waveSource,
        get().settings.superWaveMix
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
    const isInstant = prefetchManager.isBuffered(t.id) || t.source === 'local'
    set({ queue, index: i, current: t, progress: 0, duration: t.duration, loading: !isInstant })
    const onFail = (): void => set({ playing: false, loading: false })

    if (useCrossfade && get().crossfade > 0 && prevTrack && prevTrack.id !== t.id) {
      // Keep fading-out track pinned in RAM only until crossfade finishes, then free it immediately
      syncPrefetch(queue, i, prevTrack.id)
      crossfadeTo(playableUrl, get().crossfade, onFail, () => {
        prefetchManager.releaseTrack(prevTrack.id)
      })
    } else {
      playImmediate(playableUrl, onFail)
      syncPrefetch(queue, i)
    }
    void ensureWave()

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
      const s = get()
      // Sleep timer "trackEnd" mode: smooth 10s fade-out before track ends
      if (s.sleepTimer.mode === 'trackEnd' && isFinite(dur) && dur > 12) {
        const left = dur - cur
        if (left <= 10) setSleepFadeMultiplier(Math.max(0, left / 10))
        else setSleepFadeMultiplier(1)
      }
      if (
        s.crossfade > 0 &&
        !crossfading &&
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
      if (isActiveAudio(el) && isFinite(el.duration)) set({ duration: el.duration })
    })
    el.addEventListener('playing', () => {
      if (isActiveAudio(el)) set({ playing: true, loading: false })
    })
    el.addEventListener('pause', () => {
      if (isActiveAudio(el)) set({ playing: false })
    })
    el.addEventListener('waiting', () => {
      if (isActiveAudio(el)) set({ loading: true })
    })
    el.addEventListener('ended', () => {
      if (!isActiveAudio(el)) return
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

  const volume = load('volume', 0.8)
  setMasterVolume(volume)
  const rawEq = load<number[]>('eq', [])
  const eq = rawEq.length === 10 ? rawEq : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  setEqGains(eq)
  const crossfade = load('crossfade', 3)
  const sinkId = load('sinkId', '')
  if (sinkId) void setAudioOutputDevice(sinkId)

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
    manualWaveIds: new Set(),
    djSpeaking: false,
    djCaption: '',
    prefetchInfo: prefetchManager.getInfo(),
    sleepTimer: { mode: 'off' },
    sinkId,
    lyricsOpen: false,
    compact: false,
    liked: new Set(),
    cached: new Set(),
    downloading: new Set(),
    fallbacks: {},
    settings: {
      crossSyncLikes: false,
      yandexQuality: '320',
      superWaveMix: { yandex: 45, spotify: 35, local: 20 },
      minimizeToTray: true,
      aiDjEnabled: false,
      aiDjFrequency: 3,
      aiDjVoice: 'male',
      aiDjLlmProvider: 'auto',
      aiDjApiKey: ''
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
    eq,
    toast: '',

    setView: (view) => set({ view, lyricsOpen: false }),

    refreshPlaylists: async () => {
      const { spotify, yandex } = get()
      const [localPlaylists, spotifyPlaylists, yandexPlaylists] = await Promise.all([
        window.api.localPlaylists(),
        spotify.connected ? window.api.spotifyPlaylists().catch(() => []) : Promise.resolve([]),
        yandex.connected ? window.api.yandexPlaylists().catch(() => []) : Promise.resolve([])
      ])
      set({ localPlaylists, spotifyPlaylists, yandexPlaylists })
    },

    updateSettings: async (patch) => {
      const next = await window.api.updateSettings(patch)
      set({ settings: next })
    },

    downloadPlaylistOffline: async (tracks, title, quality) => {
      if (!tracks.length) return
      const q = quality ?? get().settings.yandexQuality
      set({ downloadProgress: { title, done: 0, total: tracks.length, failed: 0 } })
      get().notify(`Скачиваю «${title}» (${q} кбит/с)…`)
      try {
        const res = await window.api.downloadPlaylist(tracks, title, q)
        const f = await window.api.flags()
        set({ cached: new Set(f.cached), downloadProgress: res })
        get().notify(
          res.cancelled
            ? `Скачивание отменено (${res.done}/${res.total})`
            : `Скачано офлайн: ${res.done - res.failed} из ${res.total}`
        )
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка офлайн-скачивания')
        set({ downloadProgress: null })
      }
    },

    cancelDownloadPlaylist: async () => {
      await window.api.cancelDownloadPlaylist()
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
      set({ spotifyBusy: true })
      get().notify('Открываю авторизацию Spotify в браузере…')
      try {
        const spotify = await window.api.spotifyLogin()
        set({ spotify })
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
        get().notify(`Синхронизировано ${tracks.length} любимых треков из Spotify (учтено в «Моей волне»)`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации Spotify')
      }
    },

    loginYandex: async () => {
      if (get().yandexBusy) return
      set({ yandexBusy: true })
      get().notify('Открываю окно входа Яндекс ID…')
      try {
        const yandex = await window.api.yandexLogin()
        set({ yandex })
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
        get().notify(`Синхронизировано ${tracks.length} любимых треков из Яндекса`)
      } catch (e) {
        get().notify(e instanceof Error ? e.message : 'Ошибка синхронизации Яндекс Музыки')
      }
    },

    init: async () => {
      const [f, localPlaylists, spotify, yandex, settings] = await Promise.all([
        window.api.flags(),
        window.api.localPlaylists(),
        window.api.spotifyStatus(),
        window.api.yandexStatus(),
        window.api.getSettings()
      ])
      set({ liked: new Set(f.liked), cached: new Set(f.cached), localPlaylists, spotify, yandex, settings })
      void get().refreshPlaylists()
      window.api.onSpotifyAuth((s) => {
        set({ spotify: s })
        void get().refreshPlaylists()
      })
      window.api.onYandexAuth((s) => {
        set({ yandex: s })
        void get().refreshPlaylists()
      })
      window.api.onFallback((ev) => {
        set((st) => ({ fallbacks: { ...st.fallbacks, [ev.trackId]: ev } }))
      })
      window.api.onDownloadProgress((p) => {
        set({ downloadProgress: p })
        if (p.done > 0) {
          void window.api.flags().then((fl) => set({ cached: new Set(fl.cached) }))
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
      set({ activeVibe: vibe })
      get().notify(`Меняю вайб: ${vibe}…`)
      const s = get()
      const seq = ++waveGenSeq
      const historyHead = s.waveMode && s.index >= 0 ? s.queue.slice(0, s.index + 1) : []
      const exclude = historyHead.map((t) => t.id)
      const fresh = await window.api.waveNext(WAVE_BATCH_SIZE, exclude, s.waveSource, s.settings.superWaveMix, {
        vibe
      })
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
        const fresh = await window.api.waveNext(WAVE_BATCH_SIZE, exclude, s.waveSource, s.settings.superWaveMix, {
          seedTrack: t
        })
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
        get().settings.superWaveMix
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

      // Real-time wave adaptation: if user skipped in first 15s, regenerate stale tail (keeping prefetched track i!)
      if (s.waveMode && !auto && ev === 'skip') {
        void regenerateWaveTail(i, skippedTrackId)
      }
    },

    prev: () => {
      const s = get()
      if (!s.current) return
      const el = getActiveAudio()
      if (el.currentTime > 3 || s.index <= 0) {
        el.currentTime = 0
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
      const next = !get().compact
      await window.api.setCompact(next)
      set({ compact: next, lyricsOpen: false })
    },

    toggleLike: async (t) => {
      const on = await window.api.toggleLike(t)
      const liked = new Set(get().liked)
      if (on) liked.add(t.id)
      else liked.delete(t.id)
      set({ liked })
    },

    likeAll: async (tracks) => {
      if (!tracks.length) return
      const allLiked = await window.api.likeAll(tracks)
      set({ liked: new Set(allLiked) })
      get().notify(`Добавлено в избранное: ${tracks.length} треков`)
    },

    deletePlaylist: async (id) => {
      await window.api.deleteLocalPlaylist(id)
      const localPlaylists = await window.api.localPlaylists()
      set({ localPlaylists })
      get().notify('Плейлист удалён')
    },

    download: async (t) => {
      if (t.source === 'local' || get().cached.has(t.id) || get().downloading.has(t.id)) return
      set({ downloading: new Set(get().downloading).add(t.id) })
      get().notify(`Скачиваю: ${t.title}`)
      let ok = false
      try {
        ok = await window.api.download(t)
      } catch {
        ok = false
      }
      const d = new Set(get().downloading)
      d.delete(t.id)
      const cached = new Set(get().cached)
      if (ok) cached.add(t.id)
      set({ downloading: d, cached })
      get().notify(ok ? `Сохранено в кеш: ${t.title}` : 'Не удалось скачать трек')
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
