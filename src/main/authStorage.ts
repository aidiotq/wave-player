import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'

/**
 * Encrypted key-value store for Supabase Auth session tokens using Electron safeStorage.
 * Falls back gracefully to local file storage when OS keychain encryption is unavailable.
 */

const FILE_NAME = 'wave-auth-session.bin'
const MAX_KEY_LEN = 160
const MAX_VALUE_LEN = 65_536
const MAX_ENTRIES = 24

let cache: Record<string, string> | null = null

function storagePath(): string {
  return join(app.getPath('userData'), FILE_NAME)
}

function sanitizeKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_KEY_LEN || trimmed.includes('\0')) return null
  return trimmed
}

function loadStore(): Record<string, string> {
  if (cache) return cache
  const fp = storagePath()
  if (!existsSync(fp)) {
    cache = {}
    return cache
  }
  try {
    const buf = readFileSync(fp)
    if (buf.length < 4) {
      cache = {}
      return cache
    }
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    let jsonStr = ''
    if (tag === 'ENC1' && safeStorage.isEncryptionAvailable()) {
      jsonStr = safeStorage.decryptString(payload)
    } else if (tag === 'RAW1') {
      jsonStr = payload.toString('utf-8')
    } else {
      cache = {}
      return cache
    }
    const parsed = JSON.parse(jsonStr) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') next[k] = v
      }
      cache = next
      return cache
    }
  } catch {
    /* corrupted or re-keyed OS keychain — start fresh without crashing */
  }
  cache = {}
  return cache
}

function persistStore(store: Record<string, string>): void {
  const fp = storagePath()
  const keys = Object.keys(store)
  if (!keys.length) {
    if (existsSync(fp)) {
      try {
        unlinkSync(fp)
      } catch {
        /* ignore */
      }
    }
    return
  }
  const serialized = JSON.stringify(store)
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(serialized)
      writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), encrypted]), { mode: 0o600 })
    } else {
      writeFileSync(fp, Buffer.concat([Buffer.from('RAW1'), Buffer.from(serialized, 'utf-8')]), { mode: 0o600 })
    }
  } catch {
    /* ignore write failures in restricted environments */
  }
}

export function authStorageGet(rawKey: unknown): string | null {
  const key = sanitizeKey(rawKey)
  if (!key) return null
  const store = loadStore()
  return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null
}

export function authStorageSet(rawKey: unknown, rawValue: unknown): void {
  const key = sanitizeKey(rawKey)
  if (!key || typeof rawValue !== 'string' || rawValue.length > MAX_VALUE_LEN) return
  const store = loadStore()
  if (!Object.prototype.hasOwnProperty.call(store, key) && Object.keys(store).length >= MAX_ENTRIES) {
    return
  }
  store[key] = rawValue
  persistStore(store)
}

export function authStorageRemove(rawKey: unknown): void {
  const key = sanitizeKey(rawKey)
  if (!key) return
  const store = loadStore()
  if (!Object.prototype.hasOwnProperty.call(store, key)) return
  delete store[key]
  persistStore(store)
}
