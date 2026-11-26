import { shell } from 'electron'
import { basename, extname, isAbsolute, relative, resolve } from 'path'

const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.opus', '.wma', '.webm'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

function normForCompare(p: string): string {
  const abs = resolve(p)
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

/**
 * Strictly verifies that `targetPath` resolves strictly inside `rootDir` (blocks Path Traversal `..`,
 * prefix confusion like `/cache` vs `/cache_evil`, and null bytes).
 */
export function isPathInsideDir(targetPath: string, rootDir: string): boolean {
  if (!targetPath || !rootDir || targetPath.includes('\0') || rootDir.includes('\0')) return false
  const root = normForCompare(rootDir)
  const target = normForCompare(targetPath)
  const rel = relative(root, target)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Resolves a single-segment filename strictly inside `rootDir`.
 * Returns `null` if the filename contains path separators, `..`, null bytes, or escapes `rootDir`.
 */
export function resolveSafeChildPath(rootDir: string, rawFileName: string): string | null {
  if (!rootDir || !rawFileName) return null
  if (rawFileName.includes('\0') || rawFileName.includes('/') || rawFileName.includes('\\')) return null
  const name = basename(rawFileName).trim()
  if (!name || name === '.' || name === '..' || name !== rawFileName.trim()) return null
  const candidate = resolve(rootDir, name)
  return isPathInsideDir(candidate, rootDir) ? candidate : null
}

/** Sanitizes a filename stem to strictly safe ASCII `[a-zA-Z0-9_-]` characters. */
export function sanitizeFileBase(raw: string, fallback = 'track'): string {
  const clean = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 64)
  return clean || fallback
}

export function isAllowedAudioFile(filePath: string): boolean {
  if (!filePath || filePath.includes('\0')) return false
  return AUDIO_EXTS.has(extname(filePath).toLowerCase())
}

export function isAllowedImageFile(filePath: string): boolean {
  if (!filePath || filePath.includes('\0')) return false
  return IMAGE_EXTS.has(extname(filePath).toLowerCase())
}

/**
 * Validates that a URL uses strictly `https:` or `http:`, has no embedded credentials (`user@host`),
 * and (when `allowedHosts` is given) matches an allowlisted hostname or subdomain.
 */
export function parseSafeHttpUrl(
  rawUrl: string,
  opts?: { allowedHosts?: readonly string[]; httpsOnly?: boolean }
): URL | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.includes('\0') || /[\r\n]/.test(trimmed)) return null
  let u: URL
  try {
    u = new URL(trimmed)
  } catch {
    return null
  }
  const proto = u.protocol.toLowerCase()
  if (opts?.httpsOnly ? proto !== 'https:' : proto !== 'https:' && proto !== 'http:') {
    return null
  }
  if (u.username || u.password) return null
  if (opts?.allowedHosts?.length) {
    const host = u.hostname.toLowerCase()
    const ok = opts.allowedHosts.some((allowed) => {
      const a = allowed.toLowerCase()
      return host === a || host.endsWith(`.${a}`)
    })
    if (!ok) return null
  }
  return u
}

export function isSafeHttpUrl(
  rawUrl: string,
  opts?: { allowedHosts?: readonly string[]; httpsOnly?: boolean }
): boolean {
  return parseSafeHttpUrl(rawUrl, opts) !== null
}

/** Safely opens an external HTTP(S) URL via `shell.openExternal`, rejecting `file://`, `.exe`, `javascript:`, etc. */
export async function openSafeExternalUrl(
  rawUrl: string,
  opts?: { allowedHosts?: readonly string[]; httpsOnly?: boolean }
): Promise<boolean> {
  const safe = parseSafeHttpUrl(rawUrl, opts)
  if (!safe) return false
  await shell.openExternal(safe.toString())
  return true
}

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
