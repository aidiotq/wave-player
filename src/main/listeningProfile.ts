/**
 * Live Listening Profile & Time-of-Day Tracking
 */

import { db } from './db'

export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night'

export interface ListeningSession {
  trackId: string
  artist: string
  played_at: number
  listened_ms: number
  duration_ms: number
  timeOfDay: TimeOfDay
  event: 'finish' | 'skip' | 'skip_fast' | 'skip_mid' | 'replay' | 'like' | 'partial'
}

export function getCurrentTimeOfDay(): TimeOfDay {
  const h = new Date().getHours()
  if (h >= 6 && h < 12) return 'morning'
  if (h >= 12 && h < 18) return 'day'
  if (h >= 18 && h < 23) return 'evening'
  return 'night'
}

export function getListenThroughRatio(listened_ms: number, duration_ms: number): number {
  if (!duration_ms || duration_ms <= 0) return 0
  return listened_ms / duration_ms
}

export function getSkipIntensity(listened_ms: number): 'fast' | 'mid' | 'slow' {
  if (listened_ms < 20000) return 'fast'
  if (listened_ms < 60000) return 'mid'
  return 'slow'
}

function recordArtistAffinity(artist: string, event: string, tod: TimeOfDay): void {
  try {
    const delta = event === 'finish' ? 2 : event === 'skip_fast' ? -2 : event === 'replay' ? 1.5 : 0
    if (!delta) return

    db()
      .prepare(
        `INSERT INTO user_listening_profile (artist, tod, event_count, weight_delta, last_updated)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(artist, tod) DO UPDATE SET
           event_count = event_count + 1,
           weight_delta = weight_delta + excluded.weight_delta,
           last_updated = excluded.last_updated`
      )
      .run(artist, tod, delta, Date.now())
  } catch { /* ignore */ }
}

function recordTimeOfDayPreference(tod: TimeOfDay): void {
  try {
    db()
      .prepare(
        `INSERT INTO time_of_day_sessions (tod, session_count, last_session_at)
         VALUES (?, 1, ?)
         ON CONFLICT(tod) DO UPDATE SET
           session_count = session_count + 1,
           last_session_at = excluded.last_session_at`
      )
      .run(tod, Date.now())
  } catch { /* ignore */ }
}

function recordTrackInCooldown(trackId: string, tod: TimeOfDay): void {
  try {
    db()
      .prepare(
        `INSERT INTO track_cooldown (track_id, played_at, tod)
         VALUES (?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           played_at = excluded.played_at, tod = excluded.tod`
      )
      .run(trackId, Date.now(), tod)
  } catch { /* ignore */ }
}

export function recordListeningSession(session: ListeningSession): void {
  try {
    const ratio = getListenThroughRatio(session.listened_ms, session.duration_ms)
    const tod = session.timeOfDay
    recordTimeOfDayPreference(tod)

    if (ratio > 0.75 && session.event !== 'skip' && session.event !== 'skip_fast') {
      recordArtistAffinity(session.artist, 'finish', tod)
    }
    if (session.listened_ms < 20000 && session.event === 'skip_fast') {
      recordArtistAffinity(session.artist, 'skip_fast', tod)
    }
    recordTrackInCooldown(session.trackId, tod)
  } catch (err) {
    console.error('[listeningProfile] recordListeningSession error:', err)
  }
}

export function getTracksInCooldown(cooldownHours = 3.5): Set<string> {
  try {
    const cutoff = Date.now() - cooldownHours * 60 * 60 * 1000
    const rows = db()
      .prepare('SELECT track_id FROM track_cooldown WHERE played_at >= ?')
      .all(cutoff) as { track_id: string }[]

    return new Set(rows.map((r) => r.track_id))
  } catch {
    return new Set()
  }
}

export function getArtistAffinityByTod(
  tod: TimeOfDay
): Array<{ artist: string; weight: number; eventCount: number }> {
  try {
    return db()
      .prepare(
        `SELECT artist, weight_delta as weight, event_count FROM user_listening_profile
         WHERE tod = ? AND weight_delta > 0
         ORDER BY weight_delta DESC LIMIT 50`
      )
      .all(tod) as Array<{ artist: string; weight: number; eventCount: number }>
  } catch {
    return []
  }
}

export function getTimeOfDayDistribution(): Record<TimeOfDay, number> {
  try {
    const rows = db()
      .prepare('SELECT tod, session_count FROM time_of_day_sessions')
      .all() as Array<{ tod: TimeOfDay; session_count: number }>

    const dist: Record<TimeOfDay, number> = { morning: 0, day: 0, evening: 0, night: 0 }
    for (const row of rows) dist[row.tod] = row.session_count
    return dist
  } catch {
    return { morning: 0, day: 0, evening: 0, night: 0 }
  }
}

export function cleanupExpiredCooldowns(maxAgeHours = 4): void {
  try {
    const cutoff = Date.now() - maxAgeHours * 60 * 60 * 1000
    db().prepare('DELETE FROM track_cooldown WHERE played_at < ?').run(cutoff)
  } catch { /* ignore */ }
}

export function getListeningProfileStats(): {
  totalSessions: number
  uniqueArtists: number
  predominantTod: TimeOfDay
  avgListenThroughRatio: number
} {
  try {
    const totalSessions = (
      db().prepare('SELECT COUNT(*) as c FROM play_history').get() as { c: number }
    ).c

    const uniqueArtists = (
      db().prepare('SELECT COUNT(DISTINCT artist) as c FROM user_listening_profile').get() as { c: number }
    ).c

    const todDist = getTimeOfDayDistribution()
    const predominantTod = (
      Object.entries(todDist).sort(([, a], [, b]) => b - a)[0] || ['day', 0]
    )[0] as TimeOfDay

    const avgRatio = db()
      .prepare(
        'SELECT AVG(CAST(listened AS REAL) / CAST(duration AS REAL)) as avg FROM play_history WHERE duration > 0'
      )
      .get() as { avg: number | null }

    return {
      totalSessions,
      uniqueArtists,
      predominantTod,
      avgListenThroughRatio: avgRatio.avg ?? 0
    }
  } catch {
    return { totalSessions: 0, uniqueArtists: 0, predominantTod: 'day', avgListenThroughRatio: 0 }
  }
}
