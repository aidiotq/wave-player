import { shell } from 'electron'
import { closeSync, openSync, readSync } from 'fs'
import { basename, extname, isAbsolute, relative, resolve } from 'path'

const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.opus', '.wma', '.webm'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const CUSTOM_BG_EXTS = new Set(['.gif', '.webp', '.png', '.jpg', '.jpeg'])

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

export function isAllowedBgFile(filePath: string): boolean {
  if (!filePath || filePath.includes('\0')) return false
  return CUSTOM_BG_EXTS.has(extname(filePath).toLowerCase())
}

/**
 * Verifies the real file magic bytes (PNG, JPEG, WebP, and optionally GIF)
 * so renamed executables/HTML/scripts cannot bypass extension validation.
 */
export function hasValidImageMagicBytes(filePath: string, allowGif = false): boolean {
  if (!filePath || filePath.includes('\0')) return false
  let fd = -1
  try {
    fd = openSync(filePath, 'r')
    const buf = Buffer.alloc(16)
    const bytesRead = readSync(fd, buf, 0, 16, 0)
    if (bytesRead < 12) return false

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    const isPng =
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    if (isPng) return true

    // JPEG: FF D8 FF
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
    if (isJpeg) return true

    // WebP: "RIFF" .... "WEBP"
    const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP'
    if (isWebp) return true

    // GIF: "GIF87a" or "GIF89a" (allowed only for custom backgrounds)
    if (allowGif) {
      const hdr = buf.subarray(0, 6).toString('ascii')
      if (hdr === 'GIF87a' || hdr === 'GIF89a') return true
    }

    return false
  } catch {
    return false
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd)
      } catch {
        /* ignore */
      }
    }
  }
}

function isPrivateIpv4Octets(a: number, b: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true // Link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true // RFC1918 172.16.0.0/12
  if (a === 192 && b === 168) return true // RFC1918 192.168.0.0/16
  if (a >= 224) return true // Multicast / reserved
  return false
}

/**
 * Returns true if `rawHostname` points to localhost, loopback, link-local (169.254.x.x),
 * RFC1918 private networks, or private/link-local IPv6 ranges (SSRF protection).
 */
export function isPrivateOrLoopbackHost(rawHostname: string): boolean {
  const host = String(rawHostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
  if (!host) return true
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }

  // Standard dotted IPv4 (Node's URL parser normalizes decimal/octal/hex IPv4 to dotted quad)
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const octets = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])]
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
    return isPrivateIpv4Octets(octets[0], octets[1])
  }

  // IPv6 literals
  if (host.includes(':')) {
    if (host === '::' || host === '::1' || /^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(host)) return true
    // IPv4-mapped IPv6 in hex form (e.g. ::ffff:7f00:1) or dotted form (::ffff:127.0.0.1)
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16)
      const a = (hi >> 8) & 0xff
      const b = hi & 0xff
      return isPrivateIpv4Octets(a, b)
    }
    const mappedDotted = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
    if (mappedDotted) {
      return isPrivateIpv4Octets(Number(mappedDotted[1]), Number(mappedDotted[2]))
    }
    // Unique-local fc00::/7 (fc.. / fd..) and link-local fe80::/10 (fe80..febf)
    if (/^(?:fc|fd)[0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true
  }

  return false
}

/**
 * Validates that a URL uses strictly `https:` or `http:`, has no embedded credentials (`user@host`),
 * blocks loopback/private/link-local hosts by default (SSRF protection),
 * and (when `allowedHosts` is given) matches an allowlisted hostname or subdomain.
 */
export function parseSafeHttpUrl(
  rawUrl: string,
  opts?: { allowedHosts?: readonly string[]; httpsOnly?: boolean; allowPrivateNetwork?: boolean }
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
  if (!opts?.allowPrivateNetwork && isPrivateOrLoopbackHost(u.hostname)) {
    return null
  }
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
  opts?: { allowedHosts?: readonly string[]; httpsOnly?: boolean; allowPrivateNetwork?: boolean }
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
