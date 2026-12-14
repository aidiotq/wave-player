import { app, BrowserWindow, safeStorage, session } from 'electron'
import { createHash } from 'crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { CloudIntegrationRecord, YouTubeMusicProfile, YouTubeMusicStatus } from '../shared/types'
import { getAppIconPath } from './icon'
import { isSafeHttpUrl } from './security'

export const YTM_ORIGIN = 'https://music.youtube.com'
const YTM_LOGIN_URL = 'https://music.youtube.com'
const YTM_PARTITION = 'persist:wave-ytm-auth'

const CHROME_MAJOR = (process.versions.chrome || '131.0.0.0').split('.')[0] || '131'
/** Pure desktop Chrome Windows User-Agent without Electron/ or Wave/ tokens so Google Sign-In works reliably. */
export const YTM_CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`
const YTM_SEC_CH_UA = `"Chromium";v="${CHROME_MAJOR}", "Google Chrome";v="${CHROME_MAJOR}", "Not?A_Brand";v="99"`
const YTM_ACCEPT_LANG = 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'

export interface StoredNetscapeCookie {
  domain: string
  path: string
  secure: boolean
  expirationDate: number
  name: string
  value: string
}

interface StoredYouTubeMusicAuth {
  cookies: string
  cookieEntries?: StoredNetscapeCookie[]
  profile: YouTubeMusicProfile
  updatedAt?: number
}

type ProfileFetcher = (cookies: string) => Promise<YouTubeMusicProfile | null>

let auth: StoredYouTubeMusicAuth | null = null
let statusListener: ((s: YouTubeMusicStatus) => void) | null = null
let profileFetcher: ProfileFetcher | null = null
let loginWin: BrowserWindow | null = null
let tempCookiesHash = ''
let cachedTempCookiesPath: string | null = null
let exitHookRegistered = false

function authFilePath(): string {
  return join(app.getPath('userData'), 'youtube-music-auth.bin')
}

function tempCookiesFilePath(): string {
  return join(app.getPath('userData'), '.wave-ytm-cookies.txt')
}

function setHeaderCaseInsensitive(headers: Record<string, string>, name: string, value: string): void {
  const lower = name.toLowerCase()
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower && k !== name) {
      delete headers[k]
    }
  }
  headers[name] = value
}

function ytmSession(): Electron.Session {
  const ses = session.fromPartition(YTM_PARTITION)
  ses.setUserAgent(YTM_CHROME_UA, 'ru-RU,ru,en-US,en')
  return ses
}

function emitStatus(): void {
  statusListener?.(getYouTubeMusicStatus())
}

export function registerYouTubeProfileFetcher(fn: ProfileFetcher): void {
  profileFetcher = fn
}

export function onYouTubeMusicStatusChange(cb: (s: YouTubeMusicStatus) => void): void {
  statusListener = cb
}

export function getYouTubeMusicStatus(): YouTubeMusicStatus {
  if (!auth) return { connected: false }
  return { connected: true, profile: auth.profile }
}

export function isYouTubeMusicConnected(): boolean {
  return Boolean(auth?.cookies)
}

export function getYouTubeMusicCookies(): string | null {
  return auth?.cookies ?? null
}

// ---------------------------------------------------------------------------
// Cookie Parsing & SAPISIDHASH Signer
// ---------------------------------------------------------------------------

export function normalizeRawCookieHeader(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^cookie\s*:\s*/i, '')
    .replace(/[\r\n]+/g, '; ')
    .replace(/;\s*;+/g, '; ')
    .replace(/^;\s*|;\s*$/g, '')
    .trim()
}

export function parseCookieMap(cookieHeader: string): Record<string, string> {
  const out: Record<string, string> = {}
  const clean = normalizeRawCookieHeader(cookieHeader)
  if (!clean) return out
  for (const part of clean.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const name = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (name && value) {
      out[name] = value
    }
  }
  return out
}

/** Validates at least SAPISID or __Secure-3PAPISID (used for manual cookie paste). */
export function hasSapisidCookie(cookieHeader: string): boolean {
  const map = parseCookieMap(cookieHeader)
  return Boolean(map['SAPISID'] || map['__Secure-3PAPISID'])
}

/** Validates full authenticated YouTube session cookies (SAPISID/__Secure-3PAPISID + SID/LOGIN_INFO/__Secure-3PSID). */
export function hasRequiredYouTubeAuthCookies(cookieHeader: string): boolean {
  const map = parseCookieMap(cookieHeader)
  const hasApiSid = Boolean(map['SAPISID'] || map['__Secure-3PAPISID'])
  const hasSession = Boolean(map['SID'] || map['LOGIN_INFO'] || map['__Secure-3PSID'])
  return hasApiSid && hasSession
}

function sha1Hex(input: string): string {
  return createHash('sha1').update(input, 'utf-8').digest('hex')
}

/**
 * Computes Google InnerTube `SAPISIDHASH` header value:
 * `SHA-1("${nowSec} ${sapisid} ${origin}")` -> `"SAPISIDHASH ${nowSec}_${sha1Hex}"`.
 */
export function buildSapisidHash(
  sapisid: string,
  origin = YTM_ORIGIN,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  const hash = sha1Hex(`${nowSec} ${sapisid} ${origin}`)
  return `SAPISIDHASH ${nowSec}_${hash}`
}

/**
 * Builds the full `Authorization` header combining `SAPISIDHASH` with `SAPISID1PHASH` / `SAPISID3PHASH`
 * when `__Secure-1PAPISID` / `__Secure-3PAPISID` cookies are present.
 */
export function buildYouTubeAuthorizationHeader(
  cookieHeader: string,
  origin = YTM_ORIGIN,
  nowSec = Math.floor(Date.now() / 1000)
): string | null {
  const map = parseCookieMap(cookieHeader)
  const parts: string[] = []
  const sapisid = map['SAPISID'] || map['__Secure-3PAPISID']
  if (sapisid) {
    parts.push(buildSapisidHash(sapisid, origin, nowSec))
  }
  const p1 = map['__Secure-1PAPISID']
  if (p1) {
    parts.push(`SAPISID1PHASH ${nowSec}_${sha1Hex(`${nowSec} ${p1} ${origin}`)}`)
  }
  const p3 = map['__Secure-3PAPISID']
  if (p3) {
    parts.push(`SAPISID3PHASH ${nowSec}_${sha1Hex(`${nowSec} ${p3} ${origin}`)}`)
  }
  return parts.length ? parts.join(' ') : null
}

export function buildYouTubeAuthHeaders(
  cookieHeader: string,
  origin = YTM_ORIGIN,
  nowSec = Math.floor(Date.now() / 1000)
): Record<string, string> {
  const cleanCookie = normalizeRawCookieHeader(cookieHeader)
  const authorization = buildYouTubeAuthorizationHeader(cleanCookie, origin, nowSec)
  if (!authorization) return {}
  return {
    Authorization: authorization,
    'X-Origin': origin,
    Origin: origin,
    Referer: `${origin}/`,
    Cookie: cleanCookie,
    'X-Goog-AuthUser': '0',
    'User-Agent': YTM_CHROME_UA,
    'Accept-Language': YTM_ACCEPT_LANG
  }
}

// ---------------------------------------------------------------------------
// Encrypted Persistence (safeStorage) & Netscape Temp Cookies for yt-dlp
// ---------------------------------------------------------------------------

export function cleanupTempYtDlpCookiesFile(): void {
  tempCookiesHash = ''
  cachedTempCookiesPath = null
  const fp = tempCookiesFilePath()
  if (existsSync(fp)) {
    try {
      unlinkSync(fp)
    } catch {
      /* ignore */
    }
  }
}

export function invalidateTempYtDlpCookiesCache(): void {
  tempCookiesHash = ''
  cachedTempCookiesPath = null
}

/**
 * Materializes a temporary Netscape HTTP Cookie File inside `userData` (strictly outside git, never logged)
 * for `yt-dlp --cookies` when the user is authenticated in YouTube Music.
 * Written once per session/auth change and cached in memory to avoid disk I/O on every track.
 */
export function ensureTempYtDlpCookiesFile(): string | null {
  if (!auth?.cookies) return null
  if (cachedTempCookiesPath) {
    return cachedTempCookiesPath
  }
  const fp = tempCookiesFilePath()
  const hash = sha1Hex(auth.cookies)
  if (tempCookiesHash === hash && existsSync(fp)) {
    cachedTempCookiesPath = fp
    return fp
  }

  const lines: string[] = ['# Netscape HTTP Cookie File', '# Generated locally by Wave for yt-dlp']
  const defaultExp = Math.floor(Date.now() / 1000) + 180 * 24 * 3600

  if (auth.cookieEntries && auth.cookieEntries.length > 0) {
    for (const c of auth.cookieEntries) {
      if (!c.name || !c.value) continue
      const cleanName = c.name.replace(/[\t\r\n]/g, '')
      const cleanVal = c.value.replace(/[\t\r\n]/g, '')
      if (!cleanName || !cleanVal) continue
      const rawDom = (c.domain || '.youtube.com').replace(/[\t\r\n]/g, '')
      const domain = rawDom || '.youtube.com'
      const includeSub = domain.startsWith('.') ? 'TRUE' : 'FALSE'
      const path = (c.path || '/').replace(/[\t\r\n]/g, '') || '/'
      const secure = c.secure || cleanName.startsWith('__Secure-') || cleanName.startsWith('__Host-') ? 'TRUE' : 'FALSE'
      const exp = Number.isFinite(c.expirationDate) && c.expirationDate > 0 ? Math.floor(c.expirationDate) : defaultExp
      lines.push(`${domain}\t${includeSub}\t${path}\t${secure}\t${exp}\t${cleanName}\t${cleanVal}`)
    }
  } else {
    const map = parseCookieMap(auth.cookies)
    for (const [name, value] of Object.entries(map)) {
      const cleanName = name.replace(/[\t\r\n]/g, '')
      const cleanVal = value.replace(/[\t\r\n]/g, '')
      if (!cleanName || !cleanVal) continue
      const secure =
        cleanName.startsWith('__Secure-') || cleanName.startsWith('__Host-') || /SAPISID|APISID|SSID|HSID|SID/i.test(cleanName)
          ? 'TRUE'
          : 'FALSE'
      lines.push(`.youtube.com\tTRUE\t/\t${secure}\t${defaultExp}\t${cleanName}\t${cleanVal}`)
    }
  }

  if (lines.length <= 2) return null

  try {
    writeFileSync(fp, `${lines.join('\n')}\n`, { encoding: 'utf-8', mode: 0o600 })
    tempCookiesHash = hash
    cachedTempCookiesPath = fp
    if (!exitHookRegistered) {
      exitHookRegistered = true
      process.once('exit', () => cleanupTempYtDlpCookiesFile())
    }
    return fp
  } catch {
    return null
  }
}

function saveAuth(next: StoredYouTubeMusicAuth | null): void {
  const stamped = next ? { ...next, updatedAt: next.updatedAt && next.updatedAt > 0 ? next.updatedAt : Date.now() } : null
  auth = stamped
  const fp = authFilePath()
  if (!stamped) {
    cleanupTempYtDlpCookiesFile()
    if (existsSync(fp)) {
      try {
        unlinkSync(fp)
      } catch {
        /* ignore */
      }
    }
    emitStatus()
    return
  }

  // Refresh Netscape temp file cache on next yt-dlp call
  tempCookiesHash = ''
  cachedTempCookiesPath = null
  const raw = JSON.stringify(stamped)
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(raw)
      writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), enc]), { mode: 0o600 })
    }
  } catch {
    /* keep session in memory only if OS encryption fails; never write plaintext cookies to disk */
  }
  emitStatus()
}

function loadAuth(): StoredYouTubeMusicAuth | null {
  const fp = authFilePath()
  if (!existsSync(fp)) return null
  try {
    const buf = readFileSync(fp)
    if (buf.length < 4) return null
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    if (tag !== 'ENC1' || !safeStorage.isEncryptionAvailable()) return null
    const jsonStr = safeStorage.decryptString(payload)
    const parsed = JSON.parse(jsonStr) as StoredYouTubeMusicAuth
    if (parsed?.cookies && hasSapisidCookie(parsed.cookies)) {
      return {
        cookies: normalizeRawCookieHeader(parsed.cookies),
        cookieEntries: Array.isArray(parsed.cookieEntries) ? parsed.cookieEntries : undefined,
        profile: parsed.profile?.name ? parsed.profile : { name: 'YouTube Music' },
        updatedAt: Number.isFinite(Number(parsed.updatedAt)) && Number(parsed.updatedAt) > 0 ? Number(parsed.updatedAt) : undefined
      }
    }
  } catch {
    /* corrupted or re-keyed OS keychain */
  }
  return null
}

async function resolveProfileSafe(cookies: string, fallbackName?: string): Promise<YouTubeMusicProfile> {
  if (profileFetcher) {
    try {
      const prof = await profileFetcher(cookies)
      if (prof?.name) return prof
    } catch {
      /* fallback below */
    }
  }
  return { name: fallbackName?.trim() || 'YouTube Music' }
}

export function initYouTubeMusicAuth(): void {
  auth = loadAuth()
  if (auth) {
    void resolveProfileSafe(auth.cookies, auth.profile?.name)
      .then((profile) => {
        if (auth && profile.name && (profile.name !== auth.profile.name || profile.avatar !== auth.profile.avatar)) {
          saveAuth({ ...auth, profile })
        }
      })
      .catch(() => undefined)
  }
}

export function logoutYouTubeMusic(): void {
  if (loginWin && !loginWin.isDestroyed()) loginWin.close()
  loginWin = null
  saveAuth(null)
  const storages: ('cookies' | 'localstorage' | 'cachestorage')[] = ['cookies', 'localstorage', 'cachestorage']
  void ytmSession().clearStorageData({ storages }).catch(() => undefined)
}

export function getStoredYouTubeMusicCredentials(): CloudIntegrationRecord | null {
  if (!auth?.cookies) return null
  return {
    provider: 'youtube',
    accessToken: auth.cookies,
    refreshToken: null,
    providerUserId: auth.profile.handle || null,
    providerUsername: auth.profile.name || 'YouTube Music',
    expiresAt: null,
    updatedAt: auth.updatedAt ?? null
  }
}

export async function restoreYouTubeMusicCredentials(rec: CloudIntegrationRecord): Promise<YouTubeMusicStatus> {
  const cleanCookies = normalizeRawCookieHeader(rec.accessToken || '')
  if (!cleanCookies || !hasSapisidCookie(cleanCookies)) return getYouTubeMusicStatus()
  const restoredUpdatedAt = rec.updatedAt && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0 ? Math.round(rec.updatedAt) : Date.now()
  const profile = await resolveProfileSafe(cleanCookies, rec.providerUsername || 'YouTube Music')
  if (!profile.handle && rec.providerUserId) {
    profile.handle = rec.providerUserId
  }
  saveAuth({ cookies: cleanCookies, profile, updatedAt: restoredUpdatedAt })
  return getYouTubeMusicStatus()
}

// ---------------------------------------------------------------------------
// Manual Cookie Login & Electron BrowserWindow Login
// ---------------------------------------------------------------------------

export async function loginYouTubeMusicWithCookie(rawCookie: string): Promise<YouTubeMusicStatus> {
  const clean = normalizeRawCookieHeader(rawCookie)
  if (!clean || !hasSapisidCookie(clean)) {
    throw new Error('Не найдены cookie SAPISID или __Secure-3PAPISID — скопируйте заголовок Cookie из music.youtube.com')
  }

  let profile: YouTubeMusicProfile | null = null
  if (profileFetcher) {
    profile = await profileFetcher(clean).catch(() => null)
  }
  if (!profile?.name && !hasRequiredYouTubeAuthCookies(clean)) {
    throw new Error('Не удалось подтвердить сессию YouTube Music — проверьте, что вставлены все cookies аккаунта (SAPISID и SID/LOGIN_INFO)')
  }

  saveAuth({
    cookies: clean,
    profile: profile?.name ? profile : { name: 'YouTube Music' }
  })
  return getYouTubeMusicStatus()
}

async function collectYoutubeSessionCookies(ses: Electron.Session): Promise<{
  cookieHeader: string
  entries: StoredNetscapeCookie[]
}> {
  const [ytCookies, musicCookies] = await Promise.all([
    ses.cookies.get({ domain: 'youtube.com' }).catch(() => [] as Electron.Cookie[]),
    ses.cookies.get({ domain: 'music.youtube.com' }).catch(() => [] as Electron.Cookie[])
  ])

  const byName = new Map<string, Electron.Cookie>()
  for (const c of ytCookies) {
    if (c.name && c.value) byName.set(c.name, c)
  }
  for (const c of musicCookies) {
    if (c.name && c.value) byName.set(c.name, c)
  }

  const pairs: string[] = []
  const entries: StoredNetscapeCookie[] = []
  for (const c of byName.values()) {
    pairs.push(`${c.name}=${c.value}`)
    entries.push({
      domain: c.domain || '.youtube.com',
      path: c.path || '/',
      secure: Boolean(c.secure),
      expirationDate: typeof c.expirationDate === 'number' ? c.expirationDate : 0,
      name: c.name,
      value: c.value
    })
  }
  return { cookieHeader: pairs.join('; '), entries }
}

export async function loginYouTubeMusic(parent: BrowserWindow | null): Promise<YouTubeMusicStatus> {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.focus()
    throw new Error('Окно входа в YouTube Music уже открыто')
  }

  const captured = await new Promise<{ cookieHeader: string; entries: StoredNetscapeCookie[] }>((resolve, reject) => {
    let settled = false
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    const childWins = new Set<BrowserWindow>()

    const ses = ytmSession()
    const uaFilter = {
      urls: [
        '*://*.youtube.com/*',
        '*://youtube.com/*',
        '*://*.google.com/*',
        '*://google.com/*',
        '*://*.googleusercontent.com/*'
      ]
    }

    const win = new BrowserWindow({
      width: 560,
      height: 760,
      parent: parent ?? undefined,
      modal: false,
      autoHideMenuBar: true,
      backgroundColor: '#0f0f0f',
      icon: getAppIconPath(),
      title: 'Вход в YouTube Music — Wave',
      webPreferences: {
        partition: YTM_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        devTools: false
      }
    })
    win.setMenuBarVisibility(false)
    win.webContents.setUserAgent(YTM_CHROME_UA)
    win.webContents.on('will-navigate', (event, url) => {
      if (!isSafeHttpUrl(url, { httpsOnly: true })) {
        event.preventDefault()
      }
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (!isSafeHttpUrl(url, { httpsOnly: true })) return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          icon: getAppIconPath(),
          webPreferences: {
            partition: YTM_PARTITION,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            devTools: false
          }
        }
      }
    })
    win.webContents.on('did-create-window', (childWin) => {
      childWins.add(childWin)
      childWin.on('closed', () => childWins.delete(childWin))
      childWin.webContents.setUserAgent(YTM_CHROME_UA)
      childWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      childWin.webContents.on('will-navigate', (event, url) => {
        if (!isSafeHttpUrl(url, { httpsOnly: true })) {
          event.preventDefault()
        }
      })
    })
    win.webContents.on('devtools-opened', () => {
      if (!win.isDestroyed()) win.webContents.closeDevTools()
    })
    win.webContents.on('before-input-event', (event, input) => {
      if (
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && ['i', 'j', 'c'].includes(input.key.toLowerCase()))
      ) {
        event.preventDefault()
      }
    })
    loginWin = win

    const cleanup = (): void => {
      if (settleTimer) {
        clearTimeout(settleTimer)
        settleTimer = undefined
      }
      for (const cw of childWins) {
        if (!cw.isDestroyed()) {
          try {
            cw.destroy()
          } catch {
            /* ignore */
          }
        }
      }
      childWins.clear()
      try {
        ses.webRequest.onBeforeSendHeaders(uaFilter, null)
      } catch {
        /* ignore */
      }
    }

    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      cleanup()
      loginWin = null
      if (!win.isDestroyed()) {
        win.removeAllListeners()
        win.destroy()
      }
      fn()
    }

    const checkAuthCookies = async (): Promise<void> => {
      if (settled) return
      try {
        const { cookieHeader } = await collectYoutubeSessionCookies(ses)
        if (!hasRequiredYouTubeAuthCookies(cookieHeader)) return
        // Wait briefly so Google finishes setting all companion SAPISID/1P/3P cookies on youtube.com
        if (!settleTimer) {
          settleTimer = setTimeout(() => {
            settleTimer = undefined
            if (settled) return
            void collectYoutubeSessionCookies(ses)
              .then((finalSnap) => {
                if (hasRequiredYouTubeAuthCookies(finalSnap.cookieHeader)) {
                  done(() => resolve(finalSnap))
                }
              })
              .catch(() => undefined)
          }, 450)
        }
      } catch {
        /* ignore transient read errors */
      }
    }

    // Force clean desktop Chrome UA & Sec-CH-UA headers so Google never flags the embedded browser
    ses.webRequest.onBeforeSendHeaders(uaFilter, (details, callback) => {
      const headers = { ...details.requestHeaders }
      setHeaderCaseInsensitive(headers, 'User-Agent', YTM_CHROME_UA)
      setHeaderCaseInsensitive(headers, 'Sec-CH-UA', YTM_SEC_CH_UA)
      setHeaderCaseInsensitive(headers, 'Sec-CH-UA-Mobile', '?0')
      setHeaderCaseInsensitive(headers, 'Sec-CH-UA-Platform', '"Windows"')
      setHeaderCaseInsensitive(headers, 'Accept-Language', YTM_ACCEPT_LANG)
      callback({ requestHeaders: headers })
    })

    win.webContents.on('did-navigate', () => void checkAuthCookies())
    win.webContents.on('did-finish-load', () => void checkAuthCookies())
    win.webContents.on('did-navigate-in-page', () => void checkAuthCookies())
    win.on('closed', () => {
      if (!settled) done(() => reject(new Error('Окно входа YouTube Music закрыто')))
    })

    void win.loadURL(YTM_LOGIN_URL, { userAgent: YTM_CHROME_UA }).catch(() => {
      if (!settled) done(() => reject(new Error('Не удалось загрузить страницу входа YouTube Music')))
    })
  })

  const profile = await resolveProfileSafe(captured.cookieHeader, 'YouTube Music')
  saveAuth({
    cookies: captured.cookieHeader,
    cookieEntries: captured.entries,
    profile
  })
  return getYouTubeMusicStatus()
}
