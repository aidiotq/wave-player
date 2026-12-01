export const WAVE_DEBUG_DATE_KEY = 'wave_debug_date'
export const WAVE_DEBUG_DATE_EVENT = 'wave:debug-date-change'
export const NEW_YEAR_GREETING_EVENT = 'wave:new-year-greeting'

export type NewYearEventPhase = 'off' | 'countdown' | 'greeting'

export interface NewYearEventState {
  active: boolean
  phase: NewYearEventPhase
  year: number
  month: number
  day: number
  daysLeft: number
  countdownText: string
  dateKey: string
}

/**
 * Parses `YYYY-MM-DD` strictly in local time. Returns null if invalid.
 */
export function parseDebugDateString(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const d = new Date(year, month - 1, day)
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
  return d
}

export function getEffectiveEventDate(): Date {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const override = parseDebugDateString(window.localStorage.getItem(WAVE_DEBUG_DATE_KEY))
      if (override) return override
    }
  } catch {
    /* ignore storage errors */
  }
  return new Date()
}

export function pluralizeDaysRu(days: number): 'день' | 'дня' | 'дней' {
  const abs = Math.abs(Math.floor(days))
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 >= 11 && mod100 <= 14) return 'дней'
  if (mod10 === 1) return 'день'
  if (mod10 >= 2 && mod10 <= 4) return 'дня'
  return 'дней'
}

export function formatNewYearCountdown(daysLeft: number): string {
  const n = Math.max(0, Math.floor(daysLeft))
  const verb = n % 10 === 1 && n % 100 !== 11 ? 'остался' : 'осталось'
  return `До Нового года ${verb} ${n} ${pluralizeDaysRu(n)}`
}

/**
 * Pure date gate: strictly active ONLY from December 1 to December 31 inclusive.
 * Jan 1 – Nov 30 returns `{ active: false, phase: 'off' }`.
 */
export function getNewYearEventState(date: Date = getEffectiveEventDate()): NewYearEventState {
  const year = date.getFullYear()
  const monthIndex = date.getMonth() // 0-indexed: 11 = December
  const day = date.getDate()
  const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`

  if (monthIndex !== 11 || day < 1 || day > 31) {
    return {
      active: false,
      phase: 'off',
      year,
      month: monthIndex + 1,
      day,
      daysLeft: 0,
      countdownText: '',
      dateKey
    }
  }

  if (day === 31) {
    return {
      active: true,
      phase: 'greeting',
      year,
      month: 12,
      day: 31,
      daysLeft: 0,
      countdownText: 'С наступающим Новым годом!',
      dateKey
    }
  }

  const daysLeft = 31 - day
  return {
    active: true,
    phase: 'countdown',
    year,
    month: 12,
    day,
    daysLeft,
    countdownText: formatNewYearCountdown(daysLeft),
    dateKey
  }
}

export function getNewYearGreetingStorageKey(year: number): string {
  return `wave_ny_greeting_shown_${year}`
}

export function hasShownNewYearGreeting(year: number): boolean {
  try {
    return window.localStorage.getItem(getNewYearGreetingStorageKey(year)) === '1'
  } catch {
    return false
  }
}

export function markNewYearGreetingShown(year: number): void {
  try {
    window.localStorage.setItem(getNewYearGreetingStorageKey(year), '1')
  } catch {
    /* ignore */
  }
}

export function getNewYearGreetingText(year: number): string {
  return `С наступающим ${year + 1} годом! Спасибо, что весь этот год слушали музыку вместе с Wave. Пусть в новом году рядом всегда звучат любимые треки, вдохновение и тёплые моменты!`
}

export function dispatchNewYearGreetingEvent(text: string, year: number): void {
  try {
    window.dispatchEvent(
      new CustomEvent(NEW_YEAR_GREETING_EVENT, {
        detail: { text, year }
      })
    )
  } catch {
    /* ignore */
  }
}

/**
 * DevTools helper to switch debug date immediately without reloading.
 * Usage in DevTools console: `window.__waveSetDebugDate('2026-12-01')` or `window.__waveSetDebugDate(null)`
 */
export function setWaveDebugDate(dateStr: string | null): NewYearEventState {
  try {
    if (dateStr) {
      window.localStorage.setItem(WAVE_DEBUG_DATE_KEY, dateStr)
    } else {
      window.localStorage.removeItem(WAVE_DEBUG_DATE_KEY)
    }
    window.dispatchEvent(new Event(WAVE_DEBUG_DATE_EVENT))
  } catch {
    /* ignore */
  }
  return getNewYearEventState()
}

export function subscribeDebugDateChanges(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onStorage = (e: StorageEvent): void => {
    if (!e.key || e.key === WAVE_DEBUG_DATE_KEY || e.key.startsWith('wave_ny_greeting_shown_')) {
      onStoreChange()
    }
  }
  window.addEventListener(WAVE_DEBUG_DATE_EVENT, onStoreChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(WAVE_DEBUG_DATE_EVENT, onStoreChange)
    window.removeEventListener('storage', onStorage)
  }
}

export function getNewYearEventSnapshotKey(): string {
  const st = getNewYearEventState()
  return `${st.dateKey}|${st.phase}|${st.daysLeft}`
}

declare global {
  interface Window {
    __waveSetDebugDate?: (dateStr: string | null) => NewYearEventState
  }
}

if (typeof window !== 'undefined') {
  window.__waveSetDebugDate = setWaveDebugDate
}
