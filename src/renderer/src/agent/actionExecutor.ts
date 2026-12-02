import {
  formatAgentActionBadge,
  validateAgentAction,
  type AgentAction
} from '../../../shared/agent/agentActions'
import type { VoiceCueKey } from '../../../shared/agent/types'
import { mapActionToVoiceCue } from '../../../shared/agent/voicePackManifest'
import { getActiveAudio } from '../audio'
import { EQ_PRESETS } from '../equalizer'
import { launchNewYearPlaylist } from '../NewYearEvent'
import { useStore } from '../store'

export interface ActionExecutionSummary {
  executed: AgentAction[]
  rejected: number
  notes: string[]
  voiceCueKey?: VoiceCueKey
}

/**
 * Single validated execution gateway between «Агент Волна» and the Wave player store.
 * Every action is re-validated against `agentActions.ts` before touching player state.
 */
export async function executeAgentActions(rawActions: AgentAction[]): Promise<ActionExecutionSummary> {
  const executed: AgentAction[] = []
  let rejected = 0
  const notes: string[] = []

  for (const candidate of rawActions) {
    const check = validateAgentAction(candidate)
    if (!check.ok) {
      rejected++
      continue
    }
    const action = check.action
    const store = useStore.getState()

    switch (action.type) {
      case 'play': {
        if (store.current && !store.playing) {
          store.toggle()
        } else if (!store.current && store.queue.length > 0) {
          store.playList(store.queue, Math.max(0, store.index))
        } else if (!store.current) {
          await store.startWave()
        }
        executed.push(action)
        break
      }

      case 'pause': {
        if (store.playing) store.toggle()
        executed.push(action)
        break
      }

      case 'toggle_playback': {
        store.toggle()
        executed.push(action)
        break
      }

      case 'next': {
        await store.next(false, false)
        executed.push(action)
        break
      }

      case 'prev': {
        store.prev()
        executed.push(action)
        break
      }

      case 'seek': {
        const el = getActiveAudio()
        const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : store.duration
        const maxDur = dur > 0 ? Math.max(0, dur - 0.5) : action.seconds
        store.seek(Math.max(0, Math.min(action.seconds, maxDur)))
        executed.push(action)
        break
      }

      case 'seek_relative': {
        const el = getActiveAudio()
        const curPos = Number.isFinite(el.currentTime) && el.currentTime > 0 ? el.currentTime : store.progress
        const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : store.duration
        const rawTarget = curPos + action.deltaSeconds
        const clamped = dur > 0 ? Math.max(0, Math.min(rawTarget, Math.max(0, dur - 0.5))) : Math.max(0, rawTarget)
        store.seek(clamped)
        executed.push(action)
        break
      }

      case 'set_repeat': {
        store.setRepeatMode(action.mode)
        executed.push(action)
        break
      }

      case 'toggle_shuffle': {
        if (action.enabled === undefined) {
          store.toggleShuffle()
        } else if (store.shuffle !== action.enabled) {
          store.toggleShuffle()
        }
        executed.push(action)
        break
      }

      case 'like_current': {
        if (store.current) {
          if (!store.liked.has(store.current.id)) {
            await store.toggleLike(store.current)
          }
          executed.push(action)
        } else {
          notes.push('Сейчас нет активного трека для лайка')
        }
        break
      }

      case 'unlike_current': {
        if (store.current) {
          if (store.liked.has(store.current.id)) {
            await store.toggleLike(store.current)
          }
          executed.push(action)
        } else {
          notes.push('Сейчас нет активного трека')
        }
        break
      }

      case 'dislike_current': {
        if (store.current) {
          await store.dislikeTrack(store.current)
          executed.push(action)
        } else {
          notes.push('Сейчас ничего не играет')
        }
        break
      }

      case 'set_volume': {
        store.setVolume(action.volume)
        executed.push(action)
        break
      }

      case 'adjust_volume': {
        const nextVol = Math.max(0, Math.min(1, Math.round((store.volume + action.delta) * 100) / 100))
        store.setVolume(nextVol)
        executed.push(action)
        break
      }

      case 'mute': {
        if (action.muted === true) {
          if (store.volume > 0) store.setVolume(0)
        } else if (action.muted === false) {
          if (store.volume === 0) store.setVolume(0.7)
        } else {
          store.setVolume(store.volume > 0 ? 0 : 0.7)
        }
        executed.push(action)
        break
      }

      case 'toggle_effect': {
        if (action.effect === 'bassBoost' || action.effect === 'vocal') {
          const presetKey = action.effect === 'bassBoost' ? 'Бас' : 'Вокал'
          const enable = action.enabled === undefined ? !store.eqEnabled : action.enabled
          if (enable) {
            store.setEqEnabled(true)
            store.setEq([...EQ_PRESETS[presetKey]])
          } else {
            store.setEq([...EQ_PRESETS['Плоский']])
            store.setEqEnabled(false)
          }
        } else {
          const curVal = store.audioEffects[action.effect]
          const nextVal = action.enabled === undefined ? !curVal : action.enabled
          store.setAudioEffect(action.effect, nextVal)
        }
        executed.push(action)
        break
      }

      case 'set_eq_preset': {
        if (action.preset === 'off') {
          store.setEqEnabled(false)
        } else {
          const gains = EQ_PRESETS[action.preset]
          if (gains) {
            store.setEqEnabled(true)
            store.setEq([...gains])
          }
        }
        executed.push(action)
        break
      }

      case 'reset_effects': {
        store.resetAudioEffects()
        store.setEq([...EQ_PRESETS['Плоский']])
        store.setEqEnabled(false)
        executed.push(action)
        break
      }

      case 'set_game_mode': {
        const nextEnabled = action.enabled === undefined ? !store.settings.gameModeEnabled : action.enabled
        await store.updateSettings({ gameModeEnabled: nextEnabled })
        executed.push(action)
        break
      }

      case 'toggle_mini_player': {
        const shouldOpen = action.open === undefined ? !store.miniOpen : action.open
        if (shouldOpen) {
          await store.openMiniPlayer()
        } else {
          await store.closeMiniPlayer()
        }
        executed.push(action)
        break
      }

      case 'navigate': {
        if (store.lyricsOpen) store.setLyricsOpen(false)
        switch (action.target) {
          case 'home':
            store.setView('home')
            break
          case 'wave':
            store.setView('wave')
            break
          case 'daylist':
            store.setView('daylist')
            break
          case 'likes':
            store.setView('liked')
            break
          case 'playlists':
            store.openLibraryTab('playlists')
            break
          case 'library':
            store.openLibraryTab('all')
            break
          case 'local':
            store.openLibraryTab('local')
            break
          case 'downloads':
            store.setView('downloads')
            break
          case 'radio':
            store.setView('radio')
            break
          case 'search':
            store.setView('search')
            break
          case 'import':
            store.setView('import')
            break
          case 'settings':
            store.setView('settings')
            break
        }
        executed.push(action)
        break
      }

      case 'toggle_lyrics': {
        if (action.open === undefined) {
          store.toggleLyrics()
        } else {
          store.setLyricsOpen(action.open)
        }
        executed.push(action)
        break
      }

      case 'open_queue': {
        if (store.lyricsOpen) store.setLyricsOpen(false)
        store.setView('wave')
        executed.push(action)
        break
      }

      case 'set_snow': {
        const nextSnow = action.enabled === undefined ? !store.settings.snowEnabled : action.enabled
        await store.updateSettings({ snowEnabled: nextSnow })
        executed.push(action)
        break
      }

      case 'set_new_year_theme': {
        const nextNy = action.enabled === undefined ? !store.settings.newYearThemeEnabled : action.enabled
        await store.toggleNewYearTheme(nextNy)
        executed.push(action)
        break
      }

      case 'play_query': {
        try {
          const res = await window.api.search(action.query)
          if (action.kind === 'artist' && res.artists?.length) {
            const topArtist = res.artists[0]
            await store.openArtistPage({
              artistId: topArtist.id,
              artistName: topArtist.name,
              picture: topArtist.picture,
              fans: topArtist.fans
            })
            const tracks = [...(res.deezer ?? []), ...(res.youtube ?? [])]
            if (tracks.length) {
              store.playList(tracks, 0)
            }
          } else {
            const tracks = [...(res.deezer ?? []), ...(res.youtube ?? [])]
            if (tracks.length > 0) {
              store.playList(tracks, 0)
            } else {
              notes.push(`Ничего не найдено по запросу «${action.query}»`)
            }
          }
          executed.push(action)
        } catch {
          notes.push(`Поиск «${action.query}» недоступен офлайн`)
        }
        break
      }

      case 'start_my_wave': {
        await store.startWave(action.source)
        executed.push(action)
        break
      }

      case 'change_wave_vibe': {
        await store.changeWaveVibe()
        executed.push(action)
        break
      }

      case 'start_track_radio': {
        if (store.current) {
          await store.openTrackRadio(store.current, { autoPlay: true })
          executed.push(action)
        } else {
          notes.push('Сначала включите трек, чтобы запустить радио по нему')
        }
        break
      }

      case 'start_mood_mix': {
        const labels = { focus: 'Фокус', gym: 'Тренировка', chill: 'Чилл' } as const
        await store.startMoodMix(action.mood, labels[action.mood])
        executed.push(action)
        break
      }

      case 'play_new_year': {
        await launchNewYearPlaylist()
        executed.push(action)
        break
      }

      case 'generate_album': {
        await store.generateDjAlbum(action.prompt)
        executed.push(action)
        break
      }

      case 'queue_wave_tracks': {
        store.applyAgentWaveTracks(action.tracks, action.mode)
        executed.push(action)
        break
      }

      case 'set_sleep_timer': {
        if (action.mode === 'trackEnd') {
          store.setSleepTimer('trackEnd')
        } else {
          store.setSleepTimer(action.minutes)
        }
        executed.push(action)
        break
      }

      case 'cancel_sleep_timer': {
        store.setSleepTimer('off')
        executed.push(action)
        break
      }

      case 'set_moment_mode': {
        store.setMomentMode(action.mode)
        executed.push(action)
        break
      }
    }
  }

  if (executed.length > 0) {
    useStore.getState().notify(`Агент Волна: ${formatAgentActionBadge(executed[0])}`)
  }

  const voiceCueKey = executed.length > 0 ? mapActionToVoiceCue(executed[0]) : undefined
  return { executed, rejected, notes, ...(voiceCueKey ? { voiceCueKey } : {}) }
}
