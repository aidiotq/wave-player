import type { TrackMoment } from '../../../shared/types'

export interface MomentValidationResult {
  valid: boolean
  startSec: number
  endSec: number
  error?: string
}

/** Parses `mm:ss` or `hh:mm:ss` or plain seconds string into non-negative seconds. */
export function parseTimecode(raw: string): number | null {
  const s = raw.trim().replace(',', '.')
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) {
    const val = Number(s)
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 10) / 10 : null
  }
  const parts = s.split(':').map((p) => p.trim())
  if (parts.length < 2 || parts.length > 3) return null
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null
  if (parts.length === 2) {
    const mins = Number(parts[0])
    const secs = Number(parts[1])
    if (secs >= 60) return null
    return Math.round((mins * 60 + secs) * 10) / 10
  }
  const hrs = Number(parts[0])
  const mins = Number(parts[1])
  const secs = Number(parts[2])
  if (mins >= 60 || secs >= 60) return null
  return Math.round((hrs * 3600 + mins * 60 + secs) * 10) / 10
}

export function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function sortMoments(list: TrackMoment[]): TrackMoment[] {
  return [...list].sort((a, b) => a.startSec - b.startSec || a.id - b.id)
}

export function validateMomentCandidate(
  startSec: number,
  endSec: number,
  existing: TrackMoment[],
  duration?: number
): MomentValidationResult {
  const start = Math.round(startSec * 10) / 10
  const end = Math.round(endSec * 10) / 10
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) {
    return { valid: false, startSec: 0, endSec: 0, error: 'Начало отрезка должно быть ≥ 0:00' }
  }
  if (end <= start + 1) {
    return { valid: false, startSec: start, endSec: end, error: 'Отрезок должен быть длиннее 1 секунды' }
  }
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && end > duration + 0.5) {
    return {
      valid: false,
      startSec: start,
      endSec: end,
      error: `Конец отрезка превышает длину трека (${formatTimecode(duration)})`
    }
  }
  const clampedEnd =
    typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? Math.min(end, Math.round(duration * 10) / 10)
      : end
  if (clampedEnd <= start + 1) {
    return { valid: false, startSec: start, endSec: clampedEnd, error: 'Отрезок должен быть длиннее 1 секунды' }
  }
  const overlaps = existing.some((m) => start < m.endSec && clampedEnd > m.startSec)
  if (overlaps) {
    return { valid: false, startSec: start, endSec: clampedEnd, error: 'Отрезок пересекается с существующим моментом' }
  }
  return { valid: true, startSec: start, endSec: clampedEnd }
}

export type MomentPlaybackDecision =
  | { action: 'play'; segmentIndex: number }
  | { action: 'jump'; targetSec: number; segmentIndex: number }
  | { action: 'end_track' }

/**
 * Pure event-driven state evaluator called on HTMLAudioElement `timeupdate`.
 * Assumes `moments` is sorted ascending by `startSec` and non-overlapping.
 */
export function evaluateMomentPlayback(currentSec: number, moments: TrackMoment[]): MomentPlaybackDecision {
  if (!moments.length) return { action: 'play', segmentIndex: -1 }
  const END_EPSILON = 0.08
  const START_TOLERANCE = 0.25

  for (let i = 0; i < moments.length; i++) {
    const seg = moments[i]
    if (currentSec < seg.startSec - START_TOLERANCE) {
      // In a gap before segment i -> jump straight to segment i
      return { action: 'jump', targetSec: seg.startSec, segmentIndex: i }
    }
    if (currentSec < seg.endSec - END_EPSILON) {
      // Currently inside segment i -> play normally
      return { action: 'play', segmentIndex: i }
    }
    // Reached or passed end of segment i -> check if there is a next segment
    const nextSeg = moments[i + 1]
    if (nextSeg) {
      if (currentSec < nextSeg.startSec - START_TOLERANCE) {
        return { action: 'jump', targetSec: nextSeg.startSec, segmentIndex: i + 1 }
      }
      // Already inside or past nextSeg, continue loop
      continue
    }
    return { action: 'end_track' }
  }
  return { action: 'end_track' }
}
