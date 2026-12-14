/**
 * Persistent Resolved Source Map Cache (LRU up to 5000 entries)
 *
 * Maps normalized `artist::title` (lowercase, ё -> е, without Deluxe/Remastered/feat.)
 * to known fast provider IDs `{ ytVideoId?, yandexId?, scTrackId?, updatedAt }`.
 *
 * - Read ONCE at startup into an in-memory Map (O(1) lookup, 0ms on track switch)
 * - Strictly asynchronous debounced persistence (3000ms, fs.promises.writeFile + atomic rename)
 * - Zero fs.writeFileSync calls during track switches
 */

import { app } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'

export interface SourceMapEntry {
  ytVideoId?: string
  yandexId?: string
  scTrackId?: string
  updatedAt: number
}

const MAX_ENTRIES = 5000
const SAVE_DEBOUNCE_MS = 3000
const MAP_FILENAME = 'resolved-source-map.json'

const cache = new Map<string, SourceMapEntry>()
let initialized = false
let loadingPromise: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let dirty = false
let writing = false

const FEAT_CREDITS_RE = /(?:^|\s|[([{])(?:feat(?:uring)?|ft|prod(?:uced by)?)(?:\.\s*|\s+).*$/iu
const STRIP_BRACKET_META_RE =
  /^(?:deluxe(?:\s+(?:edition|version))?|super\s+deluxe.*|expanded(?:\s+(?:edition|version))?|special(?:\s+(?:edition|version))?|collector'?s?(?:\s+edition)?|anniversary(?:\s+edition)?|bonus\s+track(?:\s+(?:edition|version))?|(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|remaster\b.*|official(?:\s+(?:music\s+)?(?:video|audio|lyric\s+video|visualizer))?|audio\s+only|lyrics?(?:\s+video)?|explicit|clean(?:\s+version)?|uncensored|radio\s+edit|album\s+version|single\s+version|feat(?:uring)?\b.*|ft\.?\b.*)$/iu
const TRAILING_EDITION_RE =
  /\s+[-–—|]\s+(?:(?:\d{4}\s+)?remaster(?:ed)?\b.*|deluxe\b.*|expanded\b.*|special\s+edition\b.*|bonus\s+track\b.*|radio\s+edit\b.*|official\s+(?:audio|video)\b.*)$/iu

function normalizePart(raw: string): string {
  return String(raw || '')
    .replace(/ё/gi, 'е')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/gu, (_all, a, b, c) => {
      const part = String(a ?? b ?? c ?? '').trim()
      return STRIP_BRACKET_META_RE.test(part) || FEAT_CREDITS_RE.test(part) ? ' ' : ` ${part} `
    })
    .replace(TRAILING_EDITION_RE, ' ')
    .replace(FEAT_CREDITS_RE, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeArtist(raw: string): string {
  const primary = String(raw || '')
    .replace(/\s+-\s+Topic$/i, '')
    .split(/\s*(?:,|;|×|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)[0]
  return normalizePart(primary || raw)
}

/**
 * Builds canonical stable key `artist::title` (lowercase, ё -> е, stripped of Deluxe/Remastered/feat.).
 */
export function makeSourceMapKey(artist: string, title: string): string {
  const a = normalizeArtist(artist)
  const t = normalizePart(title)
  if (!a && !t) return ''
  return `${a}::${t}`
}

function mapFilePath(): string {
  return join(app.getPath('userData'), MAP_FILENAME)
}

/**
 * Loads `resolved-source-map.json` once asynchronously at app startup.
 * Safe to call multiple times; subsequent calls return immediately.
 */
export function initSourceMapCache(): Promise<void> {
  if (initialized) return Promise.resolve()
  if (loadingPromise) return loadingPromise

  loadingPromise = (async () => {
    try {
      const filePath = mapFilePath()
      const raw = await fsp.readFile(filePath, 'utf8')
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>
        const entriesObj =
          obj.entries && typeof obj.entries === 'object' && !Array.isArray(obj.entries)
            ? (obj.entries as Record<string, unknown>)
            : obj

        const loaded: Array<[string, SourceMapEntry]> = []
        for (const [k, v] of Object.entries(entriesObj)) {
          if (!k || !v || typeof v !== 'object') continue
          const rec = v as Record<string, unknown>
          const entry: SourceMapEntry = {
            updatedAt: Number(rec.updatedAt) || Date.now()
          }
          if (typeof rec.ytVideoId === 'string' && /^[a-zA-Z0-9_-]{6,20}$/.test(rec.ytVideoId)) {
            entry.ytVideoId = rec.ytVideoId
          }
          if (typeof rec.yandexId === 'string' && rec.yandexId.trim()) {
            entry.yandexId = rec.yandexId.trim()
          }
          if (typeof rec.scTrackId === 'string' && rec.scTrackId.trim()) {
            entry.scTrackId = rec.scTrackId.trim()
          }
          if (entry.ytVideoId || entry.yandexId || entry.scTrackId) {
            loaded.push([k, entry])
          }
        }
        // Keep oldest -> newest so Map insertion order reflects LRU recency
        loaded.sort((a, b) => a[1].updatedAt - b[1].updatedAt)
        const trimmed = loaded.slice(-MAX_ENTRIES)
        for (const [k, v] of trimmed) {
          if (!cache.has(k)) {
            cache.set(k, v)
          }
        }
      }
    } catch {
      /* file does not exist yet or malformed -> start clean */
    } finally {
      initialized = true
      loadingPromise = null
    }
  })()

  return loadingPromise
}

async function persistToDisk(): Promise<void> {
  if (!dirty || writing) return
  writing = true
  dirty = false
  try {
    const filePath = mapFilePath()
    const tmpPath = `${filePath}.tmp`
    const entries: Record<string, SourceMapEntry> = {}
    for (const [k, v] of cache.entries()) {
      entries[k] = v
    }
    const payload = JSON.stringify({ version: 1, entries })
    await fsp.writeFile(tmpPath, payload, 'utf8')
    await fsp.rename(tmpPath, filePath)
  } catch {
    /* best-effort async persistence */
  } finally {
    writing = false
    if (dirty) {
      scheduleSave()
    }
  }
}

function scheduleSave(): void {
  dirty = true
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = undefined
    void persistToDisk()
  }, SAVE_DEBOUNCE_MS)
}

/** Flush pending writes asynchronously (e.g. on app quit). */
export async function flushSourceMapCache(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = undefined
  }
  await persistToDisk()
}

/**
 * O(1) RAM lookup for resolved provider IDs (refreshes LRU recency).
 */
export function getSourceMapEntry(artist: string, title: string): SourceMapEntry | null {
  const key = makeSourceMapKey(artist, title)
  if (!key) return null
  const hit = cache.get(key)
  if (!hit) return null
  // Refresh LRU recency
  cache.delete(key)
  cache.set(key, hit)
  return hit
}

/**
 * Inserts or merges resolved provider IDs into the persistent 5000-entry LRU map
 * and schedules an async 3-second debounced disk write.
 */
export function upsertSourceMapEntry(
  artist: string,
  title: string,
  patch: Partial<Pick<SourceMapEntry, 'ytVideoId' | 'yandexId' | 'scTrackId'>>
): void {
  const key = makeSourceMapKey(artist, title)
  if (!key) return

  const existing = cache.get(key)
  const next: SourceMapEntry = {
    ...(existing ?? {}),
    updatedAt: Date.now()
  }

  let changed = !existing
  if (patch.ytVideoId && /^[a-zA-Z0-9_-]{6,20}$/.test(patch.ytVideoId)) {
    if (next.ytVideoId !== patch.ytVideoId) {
      next.ytVideoId = patch.ytVideoId
      changed = true
    }
  }
  if (patch.yandexId && patch.yandexId.trim()) {
    const clean = patch.yandexId.trim()
    if (next.yandexId !== clean) {
      next.yandexId = clean
      changed = true
    }
  }
  if (patch.scTrackId && patch.scTrackId.trim()) {
    const clean = patch.scTrackId.trim()
    if (next.scTrackId !== clean) {
      next.scTrackId = clean
      changed = true
    }
  }

  if (!next.ytVideoId && !next.yandexId && !next.scTrackId) return

  cache.delete(key)
  cache.set(key, next)

  // Enforce 5000-entry LRU limit
  while (cache.size > MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value
    if (!oldestKey) break
    cache.delete(oldestKey)
    changed = true
  }

  if (changed) {
    scheduleSave()
  }
}

/**
 * Removes a single provider ID from an entry if it became stale/unavailable.
 */
export function invalidateSourceMapField(
  artist: string,
  title: string,
  field: 'ytVideoId' | 'yandexId' | 'scTrackId'
): void {
  const key = makeSourceMapKey(artist, title)
  if (!key) return
  const existing = cache.get(key)
  if (!existing || !existing[field]) return

  const next: SourceMapEntry = { ...existing, updatedAt: Date.now() }
  delete next[field]
  if (!next.ytVideoId && !next.yandexId && !next.scTrackId) {
    cache.delete(key)
  } else {
    cache.set(key, next)
  }
  scheduleSave()
}

export function getSourceMapSize(): number {
  return cache.size
}
