import type { DaylistState, Track } from '../../shared/types'

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night'

export interface DaylistConfig {
   timeOfDay: TimeOfDay
   likedTracks: Track[]
   recentHistory: Track[]
   maxTracks?: number
}

export const DAYLIST_UPDATE_INTERVAL_MS = 8 * 60 * 60 * 1000

export function getCurrentTimeOfDay(): TimeOfDay {
   const hour = new Date().getHours()
   if (hour >= 5 && hour < 12) return 'morning'
   if (hour >= 12 && hour < 17) return 'afternoon'
   if (hour >= 17 && hour < 21) return 'evening'
   return 'night'
}

function getTrackEnergy(track: Track): number {
   const bpm = track.bpm || 100
   return Math.min(bpm / 200, 1)
}

export function getDaylistMeta(timeOfDay: TimeOfDay): { title: string; subtitle: string } {
   const configs: Record<TimeOfDay, { title: string; subtitle: string }> = {
      morning:   { title: '🌅 Утренний бодрый микс',  subtitle: 'Энергичные треки для пробуждения' },
      afternoon: { title: '☀️ Дневной фокус',          subtitle: 'Вдохновляющие треки для продуктивности' },
      evening:   { title: '🌆 Вечерний драйв',         subtitle: 'Смешанные энергичные и расслабляющие треки' },
      night:     { title: '🌙 Ночной атмосферный микс', subtitle: 'Чилаут треки для спокойного вечера' }
   }
   return configs[timeOfDay]
}

export const DAYLIST_GRADIENTS: Record<TimeOfDay, string> = {
   morning:   'from-amber-500/30 via-orange-500/20 to-sky-500/15',
   afternoon: 'from-yellow-500/30 via-orange-400/20 to-rose-500/15',
   evening:   'from-rose-500/30 via-pink-600/20 to-purple-700/15',
   night:     'from-indigo-700/30 via-purple-800/20 to-blue-900/15',
}

export const DAYLIST_GRADIENT_COLORS: Record<TimeOfDay, [string, string, string]> = {
   morning:   ['#FFA500', '#FFD700', '#87CEEB'],
   afternoon: ['#FFD700', '#FFA500', '#FF6347'],
   evening:   ['#FF6347', '#FF1493', '#4B0082'],
   night:     ['#191970', '#4B0082', '#000080'],
}

export function generateDaylistCover(timeOfDay: TimeOfDay): string {
   const icons: Record<TimeOfDay, string> = {
      morning: '🌅', afternoon: '☀️', evening: '🌆', night: '🌙'
   }
   const cols = DAYLIST_GRADIENT_COLORS[timeOfDay]
   const icon = icons[timeOfDay]
   const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0%"y1="0%"x2="100%"y2="100%"><stop offset="0%"style="stop-color:${cols[0]};stop-opacity:1"/><stop offset="50%"style="stop-color:${cols[1]};stop-opacity:1"/><stop offset="100%"style="stop-color:${cols[2]};stop-opacity:1"/></linearGradient></defs><rect width="320"height="320"fill="url(#g)"/><text x="160"y="175"font-size="120"text-anchor="middle"dominant-baseline="middle">${icon}</text></svg>`
   return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function generateCycleId(): string {
   return `daylist_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function shouldUpdateDaylist(generatedAt: number): boolean {
   return Date.now() - generatedAt >= DAYLIST_UPDATE_INTERVAL_MS
}

export function timeUntilNextUpdate(generatedAt: number): number {
   const nextUpdate = generatedAt + DAYLIST_UPDATE_INTERVAL_MS
   return Math.max(0, nextUpdate - Date.now())
}

export function formatTimeUntilUpdate(ms: number): string {
   if (ms <= 0) return 'сейчас'
   const hours = Math.floor(ms / (60 * 60 * 1000))
   const minutes = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000))
   return hours > 0 ? `через ${hours}ч ${minutes}м` : `через ${minutes}м`
}

export function buildDaylistState(config: DaylistConfig): DaylistState {
   const { timeOfDay, likedTracks, recentHistory, maxTracks = 60 } = config
   const now = Date.now()
   const nextUpdateAt = now + DAYLIST_UPDATE_INTERVAL_MS
   const { title, subtitle } = getDaylistMeta(timeOfDay)
   const cover = generateDaylistCover(timeOfDay)
   const cycleId = generateCycleId()

   const seen = new Set<string>()
   const pool: Track[] = []

   for (const t of [...recentHistory].reverse().slice(0, 100)) {
      if (!seen.has(t.id)) { pool.push(t); seen.add(t.id) }
   }
   for (const t of likedTracks) {
      if (!seen.has(t.id)) { pool.push(t); seen.add(t.id) }
   }

   if (pool.length < 5) {
      return { cycleId, timeOfDay, generatedAt: now, nextUpdateAt, title, subtitle, cover, tracks: pool.slice(0, maxTracks), savedCycleId: null }
   }

   let filtered = pool
   if (timeOfDay === 'morning') {
      const f = pool.filter((t) => (t.bpm || 100) > 110)
      if (f.length >= 15) filtered = f
   } else if (timeOfDay === 'afternoon') {
      const f = pool.filter((t) => { const b = t.bpm || 100; return b >= 90 && b <= 140 })
      if (f.length >= 15) filtered = f
   } else if (timeOfDay === 'evening') {
      const f = pool.filter((t) => { const b = t.bpm || 100; return b >= 80 && b <= 130 })
      if (f.length >= 15) filtered = f
   } else {
      const f = pool.filter((t) => (t.bpm || 100) < 100)
      if (f.length >= 15) filtered = f
   }

   filtered.sort((a, b) => {
      const dir = timeOfDay === 'morning' || timeOfDay === 'afternoon' ? 1 : -1
      return (getTrackEnergy(b) - getTrackEnergy(a)) * dir
   })

   const shuffled = [...filtered]
   for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
   }

   const tracks = shuffled.slice(0, Math.min(maxTracks, shuffled.length))
   return { cycleId, timeOfDay, generatedAt: now, nextUpdateAt, title, subtitle, cover, tracks, savedCycleId: null }
}
