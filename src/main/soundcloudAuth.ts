import { app, BrowserWindow, safeStorage, session } from 'electron'
import { createWriteStream, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type {
  CloudIntegrationRecord,
  ImportProgress,
  ServiceImportSummary,
  SoundCloudPlaylistItem,
  SoundCloudProfile,
  SoundCloudStatus,
  Track
} from '../shared/types'
import {
  addPreferenceWeight,
  db,
  hydrateTracks,
  listLocalPlaylists,
  saveLocalPlaylist,
  splitArtistNames,
  updateLocalPlaylist,
  upsertTracks
} from './db'
import { getAppIconPath } from './icon'
import { isSafeHttpUrl, resolveSafeChildPath, sanitizeFileBase } from './security'

const SC_API = 'https://api-v2.soundcloud.com'
const SC_SIGNIN_URL = 'https://soundcloud.com/signin'
const SC_PARTITION = 'persist:soundcloud-auth'
const SC_LEGACY_PARTITION = 'persist:soundcloud'
const CHROME_MAJOR = (process.versions.chrome || '130.0.0.0').split('.')[0] || '130'
const SC_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`
const SC_SEC_CH_UA = `"Chromium";v="${CHROME_MAJOR}", "Google Chrome";v="${CHROME_MAJOR}", "Not?A_Brand";v="99"`
const SC_ACCEPT_LANG = 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'

function setHeaderCaseInsensitive(headers: Record<string, string>, name: string, value: string): void {
  const lower = name.toLowerCase()
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower && k !== name) {
      delete headers[k]
    }
  }
  headers[name] = value
}

function applyChromeHeaders(headers: Record<string, string>): Record<string, string> {
  setHeaderCaseInsensitive(headers, 'User-Agent', SC_UA)
  setHeaderCaseInsensitive(headers, 'Sec-CH-UA', SC_SEC_CH_UA)
  setHeaderCaseInsensitive(headers, 'Sec-CH-UA-Mobile', '?0')
  setHeaderCaseInsensitive(headers, 'Sec-CH-UA-Platform', '"Windows"')
  setHeaderCaseInsensitive(headers, 'Accept-Language', SC_ACCEPT_LANG)
  return headers
}

interface StoredSoundCloudAuth {
  oauthToken: string
  clientId: string
  uid: number
  profile: SoundCloudProfile
  updatedAt?: number
}

let auth: StoredSoundCloudAuth | null = null
let sessionExpired = false
let cachedClientId = ''
let cachedClientIdLoadedFromDisk = false
let clientIdRefreshInFlight: Promise<string> | null = null
let statusListener: ((s: SoundCloudStatus) => void) | null = null
let loginWin: BrowserWindow | null = null

const CLIENT_ID_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24h persistent disk cache
const MIN_FULL_TRACK_BYTES = 250 * 1024 // 250 KB minimum for full tracks (>45s)
const MIN_FULL_TRACK_DURATION_SEC = 25
const HLS_BUFFER_CACHE_MAX = 4
const HLS_BUFFER_CACHE_TTL_MS = 10 * 60 * 1000

const streamCache = new Map<
  string,
  { url: string; protocol: 'progressive' | 'hls'; mimeType: string; durationSec: number; isFmp4: boolean; exp: number }
>()

const hlsBufferCache = new Map<
  string,
  { buf: Buffer; mimeType: string; durationSec: number; isFmp4: boolean; exp: number }
>()

const hlsAssemblyInFlight = new Map<
  string,
  Promise<{ buf: Buffer; mimeType: string; durationSec: number; isFmp4: boolean }>
>()

function tokenFilePath(): string {
  return join(app.getPath('userData'), 'soundcloud-auth.bin')
}

function clientIdCacheFilePath(): string {
  return join(app.getPath('userData'), 'soundcloud-client-id.json')
}

function loadCachedClientIdFromDisk(): string {
  if (cachedClientIdLoadedFromDisk) return cachedClientId
  cachedClientIdLoadedFromDisk = true
  try {
    const fp = clientIdCacheFilePath()
    if (!existsSync(fp)) return ''
    const parsed = JSON.parse(readFileSync(fp, 'utf-8')) as { clientId?: unknown; savedAt?: unknown } | null
    const cid = typeof parsed?.clientId === 'string' ? parsed.clientId.trim() : ''
    const savedAt = Number(parsed?.savedAt ?? 0)
    if (cid.length >= 16 && Number.isFinite(savedAt) && Date.now() - savedAt < CLIENT_ID_CACHE_TTL_MS) {
      cachedClientId = cid
      return cid
    }
  } catch {
    /* ignore corrupt cache */
  }
  return ''
}

function persistClientIdToDisk(cid: string): void {
  const clean = cid.trim()
  if (clean.length < 16) return
  cachedClientId = clean
  cachedClientIdLoadedFromDisk = true
  try {
    writeFileSync(
      clientIdCacheFilePath(),
      JSON.stringify({ clientId: clean, savedAt: Date.now() }),
      { encoding: 'utf-8', mode: 0o600 }
    )
  } catch {
    /* non-fatal */
  }
}

function clearCachedClientId(): void {
  cachedClientId = ''
  cachedClientIdLoadedFromDisk = true
  try {
    const fp = clientIdCacheFilePath()
    if (existsSync(fp)) unlinkSync(fp)
  } catch {
    /* ignore */
  }
}

function scSession(): Electron.Session {
  const ses = session.fromPartition(SC_PARTITION)
  ses.setUserAgent(SC_UA, 'ru-RU,ru,en-US,en')
  return ses
}

function emitStatus(): void {
  statusListener?.(getSoundCloudStatus())
}

export function onSoundCloudStatusChange(cb: (s: SoundCloudStatus) => void): void {
  statusListener = cb
}

export function getSoundCloudStatus(): SoundCloudStatus {
  if (!auth) return sessionExpired ? { connected: false, sessionExpired: true } : { connected: false }
  return { connected: true, profile: auth.profile }
}

function handleExpiredOAuthToken(): void {
  if (!auth) return
  sessionExpired = true
  streamCache.clear()
  saveAuth(null)
}

export function getSoundCloudToken(): string | null {
  return auth?.oauthToken ?? null
}

export function invalidateSoundCloudUrl(id: string): void {
  streamCache.delete(id)
  hlsBufferCache.delete(id)
  hlsAssemblyInFlight.delete(id)
}

function saveAuth(next: StoredSoundCloudAuth | null): void {
  const stamped = next ? { ...next, updatedAt: next.updatedAt && next.updatedAt > 0 ? next.updatedAt : Date.now() } : null
  auth = stamped
  if (stamped) sessionExpired = false
  if (stamped?.clientId) persistClientIdToDisk(stamped.clientId)
  const fp = tokenFilePath()
  if (!stamped) {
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
  const raw = JSON.stringify(stamped)
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(raw)
      writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), enc]))
    }
  } catch {
    /* keep session in memory only if OS encryption fails; never write plaintext tokens to disk */
  }
  emitStatus()
}

function loadAuth(): StoredSoundCloudAuth | null {
  const fp = tokenFilePath()
  if (!existsSync(fp)) return null
  try {
    const buf = readFileSync(fp)
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    let jsonStr: string
    let needsReencrypt = false
    if (tag === 'ENC1') {
      if (!safeStorage.isEncryptionAvailable()) return null
      jsonStr = safeStorage.decryptString(payload)
    } else if (tag === 'RAW1') {
      jsonStr = payload.toString('utf-8')
      needsReencrypt = true
    } else {
      return null
    }
    const parsed = JSON.parse(jsonStr) as StoredSoundCloudAuth
    if (parsed?.oauthToken && parsed?.clientId) {
      if (needsReencrypt && safeStorage.isEncryptionAvailable()) {
        try {
          const enc = safeStorage.encryptString(JSON.stringify(parsed))
          writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), enc]))
        } catch {
          /* ignore */
        }
      }
      return parsed
    }
  } catch {
    /* ignore */
  }
  return null
}

/** Scrape a working SoundCloud API v2 client_id from SoundCloud's web bundles (with 24h persistent disk cache). */
async function discoverClientId(forceRefresh = false): Promise<string> {
  if (!forceRefresh) {
    if (auth?.clientId) return auth.clientId
    if (cachedClientId) return cachedClientId
    const diskCid = loadCachedClientIdFromDisk()
    if (diskCid) return diskCid
  } else {
    clearCachedClientId()
  }
  if (clientIdRefreshInFlight) return clientIdRefreshInFlight

  clientIdRefreshInFlight = (async (): Promise<string> => {
    const htmlRes = await fetch('https://soundcloud.com', {
      headers: { 'User-Agent': SC_UA },
      signal: AbortSignal.timeout(10000)
    })
    if (!htmlRes.ok) throw new Error('Не удалось получить SoundCloud client_id')
    const html = await htmlRes.text()
    const scriptUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)]
      .map((m) => m[0])
      .reverse()
      .slice(0, 8)

    // Probe bundles in small parallel batches of 3 to minimize cold-start latency
    for (let i = 0; i < scriptUrls.length; i += 3) {
      const batch = scriptUrls.slice(i, i + 3)
      const foundList = await Promise.all(
        batch.map(async (scriptUrl): Promise<string | null> => {
          try {
            const r = await fetch(scriptUrl, {
              headers: { 'User-Agent': SC_UA },
              signal: AbortSignal.timeout(8000)
            })
            if (!r.ok) return null
            const js = await r.text()
            const m =
              js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/) || js.match(/client_id=([a-zA-Z0-9]{20,40})/)
            return m?.[1] ?? null
          } catch {
            return null
          }
        })
      )
      const hit = foundList.find((x): x is string => Boolean(x))
      if (hit) {
        persistClientIdToDisk(hit)
        if (auth && hit !== auth.clientId) {
          saveAuth({ ...auth, clientId: hit })
        }
        return hit
      }
    }
    throw new Error('Не удалось определить client_id SoundCloud')
  })()

  try {
    return await clientIdRefreshInFlight
  } finally {
    clientIdRefreshInFlight = null
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function scFetch(
  pathOrUrl: string,
  oauthToken: string,
  clientId: string,
  init: RequestInit = {},
  timeoutMs = 15000,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) throw new Error('Aborted')
  const u = new URL(pathOrUrl.startsWith('http') ? pathOrUrl : SC_API + pathOrUrl)
  if (clientId) {
    // Always apply the current client_id (overwriting any stale client_id in URLs on 401/403 retry)
    u.searchParams.set('client_id', clientId)
  }
  const headers: Record<string, string> = {
    'User-Agent': SC_UA,
    'Sec-CH-UA': SC_SEC_CH_UA,
    'Sec-CH-UA-Mobile': '?0',
    'Sec-CH-UA-Platform': '"Windows"',
    'Accept-Language': SC_ACCEPT_LANG,
    Accept: 'application/json, text/plain, */*',
    ...(init.headers as Record<string, string> | undefined)
  }
  if (oauthToken) {
    headers.Authorization = `OAuth ${oauthToken}`
  }
  const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)]
  if (externalSignal) signals.push(externalSignal)
  return scSession().fetch(u.toString(), {
    ...init,
    headers,
    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
  })
}

async function scFetchWithRefresh(
  pathOrUrl: string,
  oauthToken: string,
  clientId: string,
  init: RequestInit = {},
  timeoutMs = 15000,
  opts?: { allowGuestFallback?: boolean; signal?: AbortSignal }
): Promise<Response> {
  const allowGuestFallback = opts?.allowGuestFallback !== false
  const signal = opts?.signal
  let cid = clientId || cachedClientId || (await discoverClientId(false))
  let r = await scFetch(pathOrUrl, oauthToken, cid, init, timeoutMs, signal)
  let refreshedClientId = false

  // Hybrid 401 fallback: if OAuth token expired, auto-disable broken token, notify UI,
  // and retry at most once in guest client_id mode (with at most 1 client_id refresh — never loops).
  if (r.status === 401 && oauthToken && allowGuestFallback) {
    const isAuthOnlyEndpoint = /\/me(?:\/|\?|$)|\/stream(?:\/|\?|$)/i.test(pathOrUrl)
    if (!isAuthOnlyEndpoint) {
      let guestRes = await scFetch(pathOrUrl, '', cid, init, timeoutMs, signal)
      if ((guestRes.status === 401 || guestRes.status === 403) && !refreshedClientId) {
        refreshedClientId = true
        try {
          cid = await discoverClientId(true)
          guestRes = await scFetch(pathOrUrl, '', cid, init, timeoutMs, signal)
        } catch {
          /* keep guestRes */
        }
      }
      if (guestRes.ok) {
        handleExpiredOAuthToken()
        return guestRes
      }
      return guestRes
    } else {
      refreshedClientId = true
      try {
        cid = await discoverClientId(true)
        r = await scFetch(pathOrUrl, oauthToken, cid, init, timeoutMs, signal)
        if (r.status === 401) {
          handleExpiredOAuthToken()
        }
        return r
      } catch {
        // Never wipe OAuth session on transient network/abort errors; only confirmed 401 expires token
        return r
      }
    }
  }

  if ((r.status === 401 || r.status === 403) && !refreshedClientId) {
    refreshedClientId = true
    try {
      cid = await discoverClientId(true)
      r = await scFetch(pathOrUrl, oauthToken, cid, init, timeoutMs, signal)
      if (r.status === 401 && oauthToken && allowGuestFallback) {
        const guestRes = await scFetch(pathOrUrl, '', cid, init, timeoutMs, signal)
        if (guestRes.ok) {
          handleExpiredOAuthToken()
          return guestRes
        }
      }
    } catch {
      /* keep original response */
    }
  }
  return r
}

async function scJson(
  pathOrUrl: string,
  oauthToken: string,
  clientId: string,
  init: RequestInit = {},
  opts?: { allowGuestFallback?: boolean; signal?: AbortSignal; timeoutMs?: number }
): Promise<any> {
  const r = await scFetchWithRefresh(pathOrUrl, oauthToken, clientId, init, opts?.timeoutMs ?? 15000, opts)
  if (!r.ok) throw new Error(`SoundCloud API HTTP ${r.status}`)
  const text = await r.text().catch(() => '')
  if (!text.trim()) return null
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('SoundCloud API returned invalid JSON')
  }
}

function mapCover(url?: string): string {
  if (!url) return ''
  return url.replace(/-large\./i, '-t500x500.').replace(/^http:\/\//i, 'https://')
}

export function mapSoundCloudTrack(raw: any): Track | null {
  const t = raw?.track ?? raw
  if (!t?.id || !t?.title) return null
  const artist = String(t.publisher_metadata?.artist || t.user?.username || 'SoundCloud Artist').trim()
  const title = String(t.title).trim()
  return {
    id: `sc:${t.id}`,
    title,
    artist: artist || 'SoundCloud Artist',
    album: String(t.publisher_metadata?.album_title || ''),
    duration: Math.round(Number(t.duration ?? t.full_duration ?? 0) / 1000),
    cover: mapCover(t.artwork_url || t.user?.avatar_url),
    genre: String(t.genre || ''),
    source: 'soundcloud',
    ref: String(t.id)
  }
}

async function fetchMe(oauthToken: string, clientId: string): Promise<{ uid: number; profile: SoundCloudProfile }> {
  const j = await scJson('/me', oauthToken, clientId, {}, { allowGuestFallback: false })
  if (!j?.id) throw new Error('Не удалось получить профиль SoundCloud')
  const uid = Number(j.id)
  return {
    uid,
    profile: {
      id: uid,
      username: String(j.permalink || j.username || `user_${uid}`),
      name: String(j.full_name || j.username || `User ${uid}`),
      avatar: mapCover(j.avatar_url),
      permalinkUrl: typeof j.permalink_url === 'string' ? j.permalink_url : undefined
    }
  }
}

function normalizeSoundCloudTokenInput(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^(?:OAuth|Bearer)\s+/i, '')
    .replace(/^oauth_token=/i, '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
}

export async function loginSoundCloudWithToken(rawToken: string): Promise<SoundCloudStatus> {
  const oauthToken = normalizeSoundCloudTokenInput(rawToken)
  if (!oauthToken || oauthToken.length < 8) {
    throw new Error('Введите корректный oauth_token SoundCloud')
  }
  const clientId = cachedClientId || (await discoverClientId(false))
  let me: { uid: number; profile: SoundCloudProfile }
  try {
    me = await fetchMe(oauthToken, clientId)
  } catch {
    throw new Error('Токен SoundCloud недействителен или истёк (GET /me)')
  }
  saveAuth({ oauthToken, clientId: cachedClientId || clientId, uid: me.uid, profile: me.profile })
  return getSoundCloudStatus()
}

export function initSoundCloudAuth(): void {
  loadCachedClientIdFromDisk()
  auth = loadAuth()
  if (auth) {
    if (auth.clientId) persistClientIdToDisk(auth.clientId)
    void fetchMe(auth.oauthToken, auth.clientId)
      .then(({ uid, profile }) => {
        if (auth) saveAuth({ ...auth, uid, profile })
      })
      .catch(async (err) => {
        // If we got 401/403, force-refresh client_id once
        const msg = String(err?.message || '')
        if (/HTTP (401|403)/.test(msg) && auth) {
          try {
            const freshClientId = await discoverClientId(true)
            if (auth) {
              const { uid, profile } = await fetchMe(auth.oauthToken, freshClientId)
              if (auth) saveAuth({ ...auth, clientId: freshClientId, uid, profile })
            }
          } catch {
            // client_id refresh failed — keep stored credentials for manual re-login
          }
        }
      })
  }
}

export function logoutSoundCloud(): void {
  sessionExpired = false
  streamCache.clear()
  hlsBufferCache.clear()
  hlsAssemblyInFlight.clear()
  if (loginWin && !loginWin.isDestroyed()) loginWin.close()
  loginWin = null
  saveAuth(null)
  const storages: ('cookies' | 'localstorage' | 'cachestorage')[] = ['cookies', 'localstorage', 'cachestorage']
  void scSession().clearStorageData({ storages }).catch(() => undefined)
  void session.fromPartition(SC_LEGACY_PARTITION).clearStorageData({ storages }).catch(() => undefined)
}

export function getStoredSoundCloudCredentials(): CloudIntegrationRecord | null {
  if (!auth) return null
  return {
    provider: 'soundcloud',
    accessToken: auth.oauthToken,
    // Store client_id in refreshToken column so cloud restore preserves both oauth_token & client_id
    refreshToken: auth.clientId,
    providerUserId: String(auth.uid),
    providerUsername: auth.profile.username || auth.profile.name,
    expiresAt: null,
    updatedAt: auth.updatedAt ?? null
  }
}

export async function restoreSoundCloudCredentials(rec: CloudIntegrationRecord): Promise<SoundCloudStatus> {
  const oauthToken = rec.accessToken?.trim()
  if (!oauthToken) return getSoundCloudStatus()
  const clientId = (rec.refreshToken || '').trim() || (await discoverClientId())
  const restoredUpdatedAt = rec.updatedAt && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0 ? Math.round(rec.updatedAt) : Date.now()
  try {
    const { uid, profile } = await fetchMe(oauthToken, clientId)
    saveAuth({ oauthToken, clientId, uid, profile, updatedAt: restoredUpdatedAt })
  } catch {
    const fallbackUid = Number(rec.providerUserId || 0)
    if (fallbackUid > 0) {
      saveAuth({
        oauthToken,
        clientId,
        uid: fallbackUid,
        profile: {
          id: fallbackUid,
          username: rec.providerUsername || `sc_${fallbackUid}`,
          name: rec.providerUsername || 'SoundCloud'
        },
        updatedAt: restoredUpdatedAt
      })
    }
  }
  return getSoundCloudStatus()
}

export async function loginSoundCloud(parent: BrowserWindow | null): Promise<SoundCloudStatus> {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.focus()
    throw new Error('Окно входа в SoundCloud уже открыто')
  }

  const captured = await new Promise<{ oauthToken: string; clientId: string }>((resolve, reject) => {
    let settled = false
    let foundToken = ''
    let foundClientId = cachedClientId || loadCachedClientIdFromDisk() || ''
    let clientIdFallbackTimer: ReturnType<typeof setTimeout> | undefined
    const childWins = new Set<BrowserWindow>()

    const ses = scSession()
    const stealthPreload = join(__dirname, '../preload/scStealth.js')
    const scUrlFilter = { urls: ['*://*.soundcloud.com/*', '*://soundcloud.com/*'] }

    const win = new BrowserWindow({
      width: 560,
      height: 740,
      parent: parent ?? undefined,
      modal: false,
      autoHideMenuBar: true,
      backgroundColor: '#121212',
      icon: getAppIconPath(),
      title: 'Вход в SoundCloud — Wave',
      webPreferences: {
        partition: SC_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        devTools: false,
        preload: existsSync(stealthPreload) ? stealthPreload : undefined
      }
    })
    win.setMenuBarVisibility(false)
    win.webContents.setUserAgent(SC_UA)
    win.webContents.on('will-navigate', (event, url) => {
      if (!isSafeHttpUrl(url, { httpsOnly: true })) {
        event.preventDefault()
      }
    })
    // Allow only HTTPS OAuth popups (e.g., Sign in with Google/Apple) with strict sandboxed preferences
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (!isSafeHttpUrl(url, { httpsOnly: true })) return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          icon: getAppIconPath(),
          webPreferences: {
            partition: SC_PARTITION,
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

    const tryComplete = async (): Promise<void> => {
      if (settled) return
      if (!foundToken) {
        try {
          const cookies = await ses.cookies.get({ name: 'oauth_token' })
          const tok = cookies.find((c) => /soundcloud\.com/i.test(c.domain || ''))?.value?.trim()
          if (tok && tok.length > 8) foundToken = tok
        } catch {
          /* ignore */
        }
      }
      if (foundToken && foundClientId) {
        done(() => resolve({ oauthToken: foundToken, clientId: foundClientId }))
      } else if (foundToken && !clientIdFallbackTimer) {
        // Give SoundCloud API v2 network requests 1.5s to reveal fresh client_id; otherwise scrape bundle
        clientIdFallbackTimer = setTimeout(() => {
          clientIdFallbackTimer = undefined
          if (settled) return
          if (foundClientId) {
            done(() => resolve({ oauthToken: foundToken, clientId: foundClientId }))
          } else {
            void discoverClientId(true)
              .then((cid) => done(() => resolve({ oauthToken: foundToken, clientId: cid })))
              .catch((err) => done(() => reject(err)))
          }
        }, 1500)
      }
    }

    const onCookieChanged = (_event: Electron.Event, cookie: Electron.Cookie, _cause: string, removed: boolean): void => {
      if (settled || removed) return
      if (cookie.name === 'oauth_token' && /soundcloud\.com/i.test(cookie.domain || '')) {
        const val = cookie.value?.trim()
        if (val && val.length > 8) {
          foundToken = val
          void tryComplete()
        }
      }
    }

    const cleanup = (): void => {
      if (clientIdFallbackTimer) {
        clearTimeout(clientIdFallbackTimer)
        clientIdFallbackTimer = undefined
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
        ses.cookies.removeListener('changed', onCookieChanged)
      } catch {
        /* ignore */
      }
      try {
        ses.webRequest.onBeforeRequest(scUrlFilter, null)
      } catch {
        /* ignore */
      }
      try {
        ses.webRequest.onBeforeSendHeaders(scUrlFilter, null)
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

    ses.cookies.on('changed', onCookieChanged)

    // Capture fresh client_id and oauth_token query params from outgoing requests
    ses.webRequest.onBeforeRequest(scUrlFilter, (details, callback) => {
      try {
        const u = new URL(details.url)
        const cid = u.searchParams.get('client_id')?.trim()
        if (cid && cid.length >= 16) foundClientId = cid
        const qTok = u.searchParams.get('oauth_token')?.trim()
        if (qTok && qTok.length > 8) foundToken = qTok
        if (foundToken) void tryComplete()
      } catch {
        /* ignore */
      }
      callback({ cancel: false })
    })

    // Apply consistent Chrome headers on SoundCloud requests AND capture Authorization token + client_id
    ses.webRequest.onBeforeSendHeaders(scUrlFilter, (details, callback) => {
      const headers = applyChromeHeaders({ ...details.requestHeaders })
      try {
        const u = new URL(details.url)
        const cid = u.searchParams.get('client_id')?.trim()
        if (cid && cid.length >= 16) foundClientId = cid

        if (u.hostname.endsWith('soundcloud.com')) {
          for (const [k, v] of Object.entries(headers)) {
            if (k.toLowerCase() === 'authorization' && typeof v === 'string') {
              const m = v.match(/^(?:OAuth|Bearer)\s+([^\s]+)/i)
              if (m?.[1] && m[1].length > 8) foundToken = m[1]
            }
          }
          if (foundToken) void tryComplete()
        }
      } catch {
        /* ignore */
      }
      callback({ requestHeaders: headers })
    })

    win.webContents.on('did-navigate', () => void tryComplete())
    win.webContents.on('did-navigate-in-page', () => void tryComplete())
    win.on('closed', () => {
      if (!settled) done(() => reject(new Error('Окно входа SoundCloud закрыто')))
    })

    void win.loadURL(SC_SIGNIN_URL, { userAgent: SC_UA }).catch(() => {
      if (!settled) done(() => reject(new Error('Не удалось загрузить страницу входа SoundCloud')))
    })
  })

  const { uid, profile } = await fetchMe(captured.oauthToken, captured.clientId)
  saveAuth({ oauthToken: captured.oauthToken, clientId: captured.clientId, uid, profile })
  return getSoundCloudStatus()
}

export async function fetchSoundCloudLikes(syncToDb = true, maxTracks = 500): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в SoundCloud')
  const byId = new Map<string, Track>()
  const endpoints = [
    `${SC_API}/me/likes/tracks?limit=100&linked_partitioning=1`,
    `${SC_API}/users/${auth.uid}/track_likes?limit=200&linked_partitioning=1`
  ]

  for (const startUrl of endpoints) {
    let nextUrl: string | null = startUrl
    let pages = 0
    while (nextUrl && byId.size < maxTracks && pages < 8) {
      pages++
      try {
        const data = await scJson(nextUrl, auth.oauthToken, auth.clientId)
        for (const entry of Array.isArray(data?.collection) ? data.collection : []) {
          if (byId.size >= maxTracks) break
          const t = mapSoundCloudTrack(entry?.track ?? entry)
          if (t && !byId.has(t.id)) byId.set(t.id, t)
        }
        nextUrl = typeof data?.next_href === 'string' && data.next_href ? data.next_href : null
      } catch {
        break
      }
    }
    if (byId.size > 0) break
  }

  const tracks = [...byId.values()]

  if (syncToDb && tracks.length) {
    const now = Date.now()
    const stamped = tracks.map((t, idx) => ({
      ...t,
      addedAt: t.addedAt && t.addedAt > 0 ? t.addedAt : now - idx * 1000
    }))
    const alreadyLiked = new Set(
      (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
    )
    upsertTracks(stamped)
    const mark = db().prepare('UPDATE tracks SET liked=1, added_at=CASE WHEN COALESCE(added_at,0)>0 THEN added_at ELSE ? END WHERE id=?')
    db().transaction((list: Track[]) => {
      for (const t of list) mark.run(t.addedAt ?? now, t.id)
    })(stamped)

    // Feed newly liked SoundCloud artists & genres (+5 weight) into local user_preferences for My Wave
    const newlyLiked = stamped.filter((t) => !alreadyLiked.has(t.id))
    const seenArtists = new Set<string>()
    const seenGenres = new Set<string>()
    for (const t of newlyLiked) {
      for (const name of splitArtistNames(t.artist)) {
        const key = name.toLowerCase()
        if (!seenArtists.has(key)) {
          seenArtists.add(key)
          addPreferenceWeight('artist', name, 5)
        }
      }
      if (t.genre) {
        const gKey = t.genre.toLowerCase()
        if (!seenGenres.has(gKey)) {
          seenGenres.add(gKey)
          addPreferenceWeight('genre', t.genre, 3)
        }
      }
    }
  }

  return hydrateTracks(tracks)
}

export async function fetchSoundCloudStreamFeed(limit = 40): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в SoundCloud')
  const safeLimit = Math.max(10, Math.min(80, limit))
  const data = await scJson(`/stream?limit=${safeLimit}`, auth.oauthToken, auth.clientId)
  const out = new Map<string, Track>()
  for (const entry of Array.isArray(data?.collection) ? data.collection : []) {
    if (out.size >= safeLimit) break
    const rawTrack = entry?.track ?? (entry?.kind === 'track' ? entry : null)
    if (!rawTrack || isSoundCloudPreviewOnly(rawTrack, 0)) continue
    const t = mapSoundCloudTrack(rawTrack)
    if (t && !out.has(t.id)) out.set(t.id, t)
  }
  return hydrateTracks([...out.values()])
}

export async function listSoundCloudPlaylists(): Promise<SoundCloudPlaylistItem[]> {
  if (!auth) return []
  const out: SoundCloudPlaylistItem[] = []

  try {
    const me = await scJson('/me', auth.oauthToken, auth.clientId)
    out.push({
      id: 'likes',
      title: 'Любимые треки SoundCloud',
      cover: '',
      count: Number(me?.likes_count ?? 0),
      isLikes: true
    })
  } catch {
    out.push({
      id: 'likes',
      title: 'Любимые треки SoundCloud',
      cover: '',
      count: 0,
      isLikes: true
    })
  }

  out.push({
    id: 'stream',
    title: 'SoundCloud Stream',
    cover: '',
    count: 40,
    isStream: true
  })

  const seenIds = new Set<string>(['likes', 'stream'])
  const playlistEndpoints = [
    '/me/playlists?limit=50&linked_partitioning=1',
    `/users/${auth.uid}/playlists_without_albums?limit=50&linked_partitioning=1`
  ]
  for (const ep of playlistEndpoints) {
    try {
      const data = await scJson(ep, auth.oauthToken, auth.clientId)
      const col = Array.isArray(data?.collection) ? data.collection : Array.isArray(data) ? data : []
      for (const p of col) {
        if (!p?.id) continue
        const pid = String(p.id)
        if (seenIds.has(pid)) continue
        seenIds.add(pid)
        const cover = mapCover(p.artwork_url || p.tracks?.[0]?.artwork_url)
        out.push({
          id: pid,
          title: String(p.title || 'Плейлист SoundCloud'),
          cover,
          count: Number(p.track_count ?? p.tracks?.length ?? 0)
        })
      }
      if (seenIds.size > 2) break
    } catch {
      /* try next endpoint */
    }
  }

  return out
}

export async function importSoundCloudLibrary(): Promise<ServiceImportSummary> {
  if (!auth) throw new Error('Сначала войдите в SoundCloud')
  const likedTracks = await fetchSoundCloudLikes(true, 500)
  const playlists = (await listSoundCloudPlaylists()).filter((p) => !p.isLikes && !p.isStream).slice(0, 20)
  const streamTracks = await fetchSoundCloudStreamFeed(35).catch(() => [] as Track[])
  const existingBySource = new Map(listLocalPlaylists().map((p) => [p.sourceUrl, p]))

  let playlistsCount = 0
  for (const pl of playlists) {
    try {
      const tracks = await fetchSoundCloudPlaylistTracks(pl.id)
      if (!tracks.length) continue
      const sourceUrl = `https://soundcloud.com/playlists/${encodeURIComponent(pl.id)}`
      if (!existingBySource.has(sourceUrl)) {
        const created = saveLocalPlaylist(pl.title, tracks, sourceUrl, 'Импортировано из SoundCloud')
        const cover = pl.cover || tracks[0]?.cover || ''
        if (cover) {
          updateLocalPlaylist(created.id, { title: created.title, description: created.description ?? '', cover })
        }
      }
      playlistsCount++
    } catch {
      /* skip broken playlist */
    }
  }

  if (streamTracks.length) {
    const streamSource = 'https://soundcloud.com/stream'
    const existingStream = existingBySource.get(streamSource)
    if (!existingStream) {
      const created = saveLocalPlaylist(
        'SoundCloud Stream',
        streamTracks,
        streamSource,
        'Лента подписок SoundCloud'
      )
      const cover = streamTracks[0]?.cover || ''
      if (cover) {
        updateLocalPlaylist(created.id, { title: created.title, description: created.description ?? '', cover })
      }
    }
  }

  return {
    likedCount: likedTracks.length,
    playlistsCount,
    streamCount: streamTracks.length
  }
}

async function fetchSoundCloudTracksByIdsWithCreds(
  ids: string[],
  oauthToken: string,
  clientId: string,
  onChunk?: (done: number, total: number) => void
): Promise<Track[]> {
  if (!ids.length) return []
  const out: Track[] = []
  let processed = 0
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50)
    try {
      const list = await scJson(`/tracks?ids=${encodeURIComponent(chunk.join(','))}`, oauthToken, clientId)
      for (const raw of Array.isArray(list) ? list : []) {
        const t = mapSoundCloudTrack(raw)
        if (t) out.push(t)
      }
    } catch {
      /* skip chunk */
    }
    processed += chunk.length
    onChunk?.(processed, ids.length)
  }
  return out
}

async function fetchSoundCloudTracksByIds(ids: string[]): Promise<Track[]> {
  if (!auth || !ids.length) return []
  return fetchSoundCloudTracksByIdsWithCreds(ids, auth.oauthToken, auth.clientId)
}

export function isSoundCloudUrl(url: string): boolean {
  return /^https?:\/\/(?:(?:www|m|on)\.)?soundcloud\.com\//i.test(url) || /^https?:\/\/soundcloud\.app\.goo\.gl\//i.test(url)
}

async function normalizeSoundCloudUrl(rawUrl: string): Promise<string> {
  let target = rawUrl.trim()
  // Expand short share links (on.soundcloud.com / soundcloud.app.goo.gl)
  if (/^https?:\/\/(?:on\.soundcloud\.com|soundcloud\.app\.goo\.gl)\//i.test(target)) {
    try {
      const r = await fetch(target, {
        redirect: 'follow',
        headers: { 'User-Agent': SC_UA, 'Accept-Language': SC_ACCEPT_LANG },
        signal: AbortSignal.timeout(12000)
      })
      if (r.url && /soundcloud\.com/i.test(r.url)) {
        target = r.url
      }
    } catch {
      /* keep original url */
    }
  }
  try {
    const u = new URL(target)
    if (u.hostname.toLowerCase() === 'm.soundcloud.com') {
      u.hostname = 'soundcloud.com'
    }
    // Strip tracking params while preserving secret_token / si
    for (const key of [...u.searchParams.keys()]) {
      if (/^(?:utm_|ref$|fbclid$|gclid$)/i.test(key)) {
        u.searchParams.delete(key)
      }
    }
    return u.toString()
  } catch {
    return target
  }
}

async function hydrateRawSoundCloudTrackList(
  rawTracks: any[],
  oauthToken: string,
  clientId: string,
  title: string,
  onProgress?: (p: ImportProgress) => void
): Promise<Track[]> {
  const mappedById = new Map<string, Track>()
  const missingIds: string[] = []
  const order: string[] = []

  for (const entry of rawTracks) {
    if (!entry?.id) continue
    const idStr = String(entry.id)
    order.push(idStr)
    if (entry.title) {
      const t = mapSoundCloudTrack(entry)
      if (t) mappedById.set(idStr, t)
    } else {
      missingIds.push(idStr)
    }
  }

  const total = order.length
  if (total > 0) {
    onProgress?.({ stage: 'matching', done: mappedById.size, total, found: mappedById.size, title })
  }

  if (missingIds.length) {
    const hydrated = await fetchSoundCloudTracksByIdsWithCreds(missingIds, oauthToken, clientId, (chunkDone) => {
      onProgress?.({
        stage: 'matching',
        done: Math.min(total, mappedById.size + chunkDone),
        total,
        found: Math.min(total, mappedById.size + chunkDone),
        title
      })
    })
    for (const t of hydrated) mappedById.set(t.ref, t)
  }

  const ordered = order.map((id) => mappedById.get(id)).filter((t): t is Track => Boolean(t))
  return hydrateTracks(ordered)
}

/**
 * Resolves and imports ANY SoundCloud URL directly via SoundCloud API v2 (+ __sc_hydration fallback):
 * - Discover / System playlists (e.g. /discover/sets/personalized-tracks::user:id, charts, stations, weekly)
 * - Public & private playlists/albums (/user/sets/slug, /s-secret)
 * - Short links (on.soundcloud.com/...) & mobile links (m.soundcloud.com/...)
 * - User likes (/user/likes) & user tracks (/user/tracks)
 * - Single tracks (/user/track-slug)
 */
export async function importSoundCloudUrl(
  rawUrl: string,
  onProgress?: (p: ImportProgress) => void
): Promise<{ title: string; tracks: Track[]; normalizedUrl: string }> {
  const cleanUrl = await normalizeSoundCloudUrl(rawUrl)
  const oauthToken = auth?.oauthToken ?? ''
  const clientId = auth?.clientId || cachedClientId || (await discoverClientId())

  // Special case: user likes or user tracks page (e.g. https://soundcloud.com/<user>/likes)
  const userSubMatch = cleanUrl.match(/^https?:\/\/(?:www\.)?soundcloud\.com\/([^/?#]+)\/(likes|tracks)(?:\/|\?|$)/i)
  if (userSubMatch && !['discover', 'charts', 'stream', 'feed'].includes(userSubMatch[1].toLowerCase())) {
    const userSlug = userSubMatch[1]
    const subKind = userSubMatch[2].toLowerCase()
    const userObj = await scJson(
      `/resolve?url=${encodeURIComponent(`https://soundcloud.com/${userSlug}`)}`,
      oauthToken,
      clientId
    )
    if (userObj?.id) {
      const title =
        subKind === 'likes'
          ? `Likes · ${userObj.username || userSlug}`
          : `Треки · ${userObj.username || userSlug}`
      const endpoint =
        subKind === 'likes'
          ? `${SC_API}/users/${userObj.id}/track_likes?limit=200&linked_partitioning=1`
          : `${SC_API}/users/${userObj.id}/tracks?limit=200&linked_partitioning=1`
      const tracks: Track[] = []
      let nextUrl: string | null = endpoint
      let pages = 0
      while (nextUrl && pages < 5) {
        pages++
        const page = await scJson(nextUrl, oauthToken, clientId)
        for (const entry of Array.isArray(page?.collection) ? page.collection : []) {
          const t = mapSoundCloudTrack(entry?.track ?? entry)
          if (t) tracks.push(t)
        }
        onProgress?.({ stage: 'matching', done: tracks.length, total: tracks.length, found: tracks.length, title })
        nextUrl = typeof page?.next_href === 'string' && page.next_href ? page.next_href : null
      }
      if (tracks.length) {
        return { title, tracks: hydrateTracks(tracks), normalizedUrl: cleanUrl }
      }
    }
  }

  // Primary path: official SoundCloud API v2 /resolve (handles system-playlists, playlists, tracks, users!)
  let resolved: any = null
  const urlNoQuery = cleanUrl.split('?')[0]
  for (const candidateUrl of cleanUrl === urlNoQuery ? [cleanUrl] : [cleanUrl, urlNoQuery]) {
    try {
      resolved = await scJson(`/resolve?url=${encodeURIComponent(candidateUrl)}`, oauthToken, clientId)
      if (resolved && (resolved.tracks || resolved.id || resolved.urn)) break
    } catch {
      /* try next form */
    }
  }

  // Fallback path: scrape window.__sc_hydration directly from the SoundCloud web page
  if (!resolved) {
    try {
      const pageRes = await scSession().fetch(cleanUrl, {
        headers: {
          'User-Agent': SC_UA,
          'Sec-CH-UA': SC_SEC_CH_UA,
          'Sec-CH-UA-Mobile': '?0',
          'Sec-CH-UA-Platform': '"Windows"',
          'Accept-Language': SC_ACCEPT_LANG
        },
        signal: AbortSignal.timeout(15000)
      })
      if (pageRes.ok) {
        const html = await pageRes.text()
        const hyd = html.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);/)
        if (hyd?.[1]) {
          const entries = JSON.parse(hyd[1]) as { hydratable?: string; data?: any }[]
          const match =
            entries.find((e) => e.hydratable === 'systemPlaylist' && e.data) ??
            entries.find((e) => e.hydratable === 'playlist' && e.data) ??
            entries.find((e) => e.hydratable === 'sound' && e.data)
          if (match?.data) resolved = match.data
        }
      }
    } catch {
      /* handled below */
    }
  }

  if (!resolved) {
    throw new Error('Не удалось загрузить данные плейлиста SoundCloud по этой ссылке')
  }

  // Case 1: Single track
  if (resolved.kind === 'track' || (!Array.isArray(resolved.tracks) && resolved.title && resolved.id && resolved.user)) {
    const single = mapSoundCloudTrack(resolved)
    if (!single) throw new Error('Не удалось распознать трек SoundCloud')
    const hydrated = hydrateTracks([single])
    return { title: single.title, tracks: hydrated, normalizedUrl: cleanUrl }
  }

  // Case 2: Playlist or System Playlist (/discover/sets/...)
  if (Array.isArray(resolved.tracks)) {
    const title = String(resolved.title || resolved.short_title || 'Плейлист SoundCloud').trim()
    const tracks = await hydrateRawSoundCloudTrackList(resolved.tracks, oauthToken, clientId, title, onProgress)
    if (!tracks.length) {
      throw new Error('В этом плейлисте SoundCloud не найдено доступных треков')
    }
    return { title, tracks, normalizedUrl: cleanUrl }
  }

  // Case 3: User profile URL -> import artist's uploaded tracks
  if (resolved.kind === 'user' && resolved.id) {
    const title = `Треки · ${resolved.username || 'SoundCloud'}`
    const page = await scJson(`/users/${resolved.id}/tracks?limit=200&linked_partitioning=1`, oauthToken, clientId)
    const tracks: Track[] = []
    for (const entry of Array.isArray(page?.collection) ? page.collection : []) {
      const t = mapSoundCloudTrack(entry)
      if (t) tracks.push(t)
    }
    if (tracks.length) {
      return { title, tracks: hydrateTracks(tracks), normalizedUrl: cleanUrl }
    }
  }

  throw new Error('Не удалось извлечь треки по этой ссылке SoundCloud')
}

export async function fetchSoundCloudPlaylistTracks(playlistId: string): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в SoundCloud')
  if (playlistId === 'likes') return fetchSoundCloudLikes(true)
  if (playlistId === 'stream') return fetchSoundCloudStreamFeed(40)

  const pl = await scJson(`/playlists/${encodeURIComponent(playlistId)}`, auth.oauthToken, auth.clientId)
  const rawTracks: any[] = Array.isArray(pl?.tracks) ? pl.tracks : []
  const mappedById = new Map<string, Track>()
  const missingIds: string[] = []
  const order: string[] = []

  for (const entry of rawTracks) {
    if (!entry?.id) continue
    const idStr = String(entry.id)
    order.push(idStr)
    if (entry.title) {
      const t = mapSoundCloudTrack(entry)
      if (t) mappedById.set(idStr, t)
    } else {
      missingIds.push(idStr)
    }
  }

  if (missingIds.length) {
    const hydrated = await fetchSoundCloudTracksByIds(missingIds)
    for (const t of hydrated) mappedById.set(t.ref, t)
  }

  const ordered = order.map((id) => mappedById.get(id)).filter((t): t is Track => Boolean(t))
  return hydrateTracks(ordered)
}

export async function searchSoundCloudTrack(artist: string, title: string): Promise<Track | null> {
  if (!auth) return null
  const q = `${artist} ${title}`.trim()
  if (!q) return null
  try {
    const data = await scJson(`/search/tracks?q=${encodeURIComponent(q)}&limit=5`, auth.oauthToken, auth.clientId)
    const first = Array.isArray(data?.collection) ? data.collection[0] : null
    const mapped = mapSoundCloudTrack(first)
    return mapped ? (hydrateTracks([mapped])[0] ?? mapped) : null
  } catch {
    return null
  }
}

function isPlayableSoundCloudTranscoding(tr: any): boolean {
  if (!tr || tr.snipped || typeof tr.url !== 'string') return false
  const proto = String(tr?.format?.protocol || '').toLowerCase()
  const mime = String(tr?.format?.mime_type || '').toLowerCase()
  if (proto === 'progressive') return true
  if (proto === 'hls' && (/audio\/mp4/i.test(mime) || /audio\/mpeg\b/i.test(mime) || /audio\/ogg/i.test(mime))) {
    return true
  }
  return false
}

function isSoundCloudPreviewOnly(raw: any, expectedDurationSec = 0): boolean {
  if (!raw || typeof raw !== 'object') return true
  const policy = String(raw.policy || '').toUpperCase()
  if (policy === 'SNIP' || policy === 'BLOCK') return true
  const durMs = Number(raw.duration ?? 0)
  const fullDurMs = Number(raw.full_duration ?? 0)
  if (fullDurMs > 45_000 && durMs > 0 && durMs <= 32_000) return true
  if (expectedDurationSec > 45 && durMs > 0 && durMs <= 32_000) return true
  const transcodings: any[] = Array.isArray(raw?.media?.transcodings) ? raw.media.transcodings : []
  // Reject tracks that only offer snipped 30s previews or DRM-encrypted HLS (cbc/ctr-encrypted-hls)
  if (transcodings.length > 0 && !transcodings.some(isPlayableSoundCloudTranscoding)) return true
  return false
}

/** Searches SoundCloud (works with or without login via web client_id) and excludes 30s Go+ previews and DRM-only tracks. */
export async function searchSoundCloudTracks(
  artist: string,
  title: string,
  limit = 5,
  expectedDurationSec = 0,
  signal?: AbortSignal
): Promise<Track[]> {
  if (signal?.aborted) return []
  const q = `${artist} ${title}`.trim()
  if (!q) return []
  const safeLimit = Math.max(1, Math.min(15, limit))
  try {
    const oauthToken = auth?.oauthToken ?? ''
    const clientId = auth?.clientId || cachedClientId || (await discoverClientId(false))
    const data = await scJson(
      `/search/tracks?q=${encodeURIComponent(q)}&limit=${Math.min(30, Math.max(20, safeLimit * 3))}`,
      oauthToken,
      clientId,
      {},
      { signal, timeoutMs: 6000 }
    )
    const items: any[] = Array.isArray(data?.collection) ? data.collection : []
    return items
      .filter((item) => !isSoundCloudPreviewOnly(item, expectedDurationSec))
      .slice(0, safeLimit)
      .map((item) => mapSoundCloudTrack(item))
      .filter((t): t is Track => Boolean(t))
  } catch {
    return []
  }
}

export async function syncSoundCloudLike(track: Track, liked: boolean): Promise<void> {
  if (!auth) return
  try {
    let scId = track.source === 'soundcloud' ? track.ref : ''
    if (!scId) {
      const found = await searchSoundCloudTrack(track.artist, track.title)
      if (found) scId = found.ref
    }
    if (!scId) return
    await scFetchWithRefresh(
      `/users/${auth.uid}/track_likes/${encodeURIComponent(scId)}`,
      auth.oauthToken,
      auth.clientId,
      { method: liked ? 'PUT' : 'DELETE' },
      10000
    )
  } catch {
    /* silent */
  }
}

export async function syncSoundCloudLikeBatch(tracks: Track[]): Promise<void> {
  if (!auth || !tracks.length) return
  for (const t of tracks.slice(0, 40)) {
    await syncSoundCloudLike(t, true)
  }
}

export async function fetchSoundCloudWaveTracks(count: number, excludeIds: string[]): Promise<Track[]> {
  if (!auth) return []
  const skip = new Set(excludeIds)
  const pool: Track[] = []

  // Seed 1: Related tracks from user's SoundCloud liked tracks in SQLite
  const scLiked = db()
    .prepare("SELECT ref FROM tracks WHERE source='soundcloud' AND liked=1 ORDER BY RANDOM() LIMIT 4")
    .all() as { ref: string }[]

  for (const row of scLiked) {
    try {
      const data = await scJson(
        `/tracks/${encodeURIComponent(row.ref)}/related?limit=15`,
        auth.oauthToken,
        auth.clientId
      )
      for (const raw of Array.isArray(data?.collection) ? data.collection : []) {
        const t = mapSoundCloudTrack(raw)
        if (t && !skip.has(t.id)) pool.push(t)
      }
    } catch {
      /* continue */
    }
  }

  // Seed 2: Top artists from user_preferences searched on SoundCloud
  if (pool.length < count) {
    const topArtists = db()
      .prepare("SELECT key FROM user_preferences WHERE kind='artist' AND weight>0 ORDER BY weight DESC LIMIT 8")
      .all() as { key: string }[]
    const sample = topArtists.sort(() => Math.random() - 0.5).slice(0, 3)
    for (const a of sample) {
      try {
        const data = await scJson(
          `/search/tracks?q=${encodeURIComponent(a.key)}&limit=10`,
          auth.oauthToken,
          auth.clientId
        )
        for (const raw of Array.isArray(data?.collection) ? data.collection : []) {
          const t = mapSoundCloudTrack(raw)
          if (t && !skip.has(t.id)) pool.push(t)
        }
      } catch {
        /* continue */
      }
    }
  }

  // Shuffle & deduplicate with artist cap
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const out: Track[] = []
  const artistCap = new Map<string, number>()
  for (const t of pool) {
    if (out.length >= count) break
    const ak = t.artist.toLowerCase()
    if (skip.has(t.id) || (artistCap.get(ak) ?? 0) >= 2) continue
    skip.add(t.id)
    artistCap.set(ak, (artistCap.get(ak) ?? 0) + 1)
    out.push(t)
  }
  return hydrateTracks(out)
}

function parseTotalBytesFromResponse(res: Response): number {
  const cr = res.headers.get('content-range')
  if (cr) {
    const m = /\/(\d+)\s*$/.exec(cr)
    if (m?.[1]) return Number(m[1]) || 0
  }
  const cl = res.headers.get('content-length')
  if (cl && res.status === 200) {
    return Number(cl) || 0
  }
  return 0
}

function serveBufferWithRange(buf: Buffer, mimeType: string, rangeHeader: string): Response {
  const size = buf.byteLength
  if (size <= 0) {
    return new Response('empty stream', { status: 502 })
  }
  const baseHeaders: Record<string, string> = {
    'Content-Type': mimeType || 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges'
  }
  const range = (rangeHeader || '').trim()
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(range)
    if (m) {
      let start = 0
      let end = size - 1
      if (m[1] === '' && m[2] !== '') {
        // Suffix byte range: bytes=-N
        const suffix = Number(m[2])
        start = Math.max(0, size - suffix)
      } else {
        start = m[1] ? Number(m[1]) : 0
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes */${size}`
          }
        })
      }
      const slice = buf.subarray(start, end + 1)
      return new Response(new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength), {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Content-Length': String(slice.byteLength)
        }
      })
    }
  }
  return new Response(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(size)
    }
  })
}

function cacheHlsBuffer(
  trackId: string,
  entry: { buf: Buffer; mimeType: string; durationSec: number; isFmp4: boolean }
): void {
  if (hlsBufferCache.has(trackId)) {
    hlsBufferCache.delete(trackId)
  }
  while (hlsBufferCache.size >= HLS_BUFFER_CACHE_MAX) {
    const oldestKey = hlsBufferCache.keys().next().value
    if (!oldestKey) break
    hlsBufferCache.delete(oldestKey)
  }
  hlsBufferCache.set(trackId, {
    ...entry,
    exp: Date.now() + HLS_BUFFER_CACHE_TTL_MS
  })
}

interface Mp4BoxSlice {
  type: string
  buf: Buffer
}

function splitMp4Boxes(data: Buffer): Mp4BoxSlice[] {
  const boxes: Mp4BoxSlice[] = []
  let offset = 0
  while (offset + 8 <= data.length) {
    let size = data.readUInt32BE(offset)
    const type = data.subarray(offset + 4, offset + 8).toString('ascii')
    if (size === 1) {
      if (offset + 16 > data.length) break
      const extSize = Number(data.readBigUInt64BE(offset + 8))
      if (!Number.isFinite(extSize) || extSize < 16 || offset + extSize > data.length) break
      size = extSize
    } else if (size === 0) {
      size = data.length - offset
    }
    if (size < 8 || offset + size > data.length) {
      // Preserve trailing bytes verbatim if box framing ends unexpectedly
      boxes.push({ type: 'raw ', buf: data.subarray(offset) })
      break
    }
    boxes.push({ type, buf: data.subarray(offset, offset + size) })
    offset += size
  }
  return boxes
}

function wrapMp4Container(type: string, children: Buffer[]): Buffer {
  let bodyLen = 0
  for (const c of children) bodyLen += c.length
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + bodyLen, 0)
  header.write(type, 4, 4, 'ascii')
  return Buffer.concat([header, ...children])
}

function patchDurationInFullBox(box: Buffer, durationTicks: number, v0Offset: number, v1Offset: number): Buffer {
  const copy = Buffer.from(box)
  const version = copy[8]
  if (version === 1) {
    if (v1Offset + 8 <= copy.length) {
      copy.writeBigUInt64BE(BigInt(Math.max(0, Math.round(durationTicks))), v1Offset)
    }
  } else if (v0Offset + 4 <= copy.length) {
    copy.writeUInt32BE(Math.min(0xffffffff, Math.max(0, Math.round(durationTicks))), v0Offset)
  }
  return copy
}

/**
 * Fixes concatenated SoundCloud fMP4 (audio/mp4) HLS streams for Chromium's <audio> element:
 * 1. Strips per-segment `sidx` and `styp` boxes (each `sidx` only indexes a single ~10s chunk,
 *    which causes Chromium/FFmpeg to report `0:10` total duration and fire `ended` early).
 * 2. Patches `mvhd`, `tkhd`, and `mdhd` durations to the full M3U8 `#EXTINF` duration.
 * 3. Injects/updates `mehd` inside `mvex` with the full movie-extends duration.
 */
export function patchFmp4DurationAndStripSidx(buf: Buffer, totalDurationSec: number): Buffer {
  if (!buf.length || !Number.isFinite(totalDurationSec) || totalDurationSec <= 0) return buf
  const topBoxes = splitMp4Boxes(buf)
  if (!topBoxes.length) return buf

  const outBoxes: Buffer[] = []
  let patchedMoov = false

  for (const box of topBoxes) {
    // Drop per-segment styp & sidx boxes so FFmpeg doesn't clamp duration to the first 10s segment
    if (box.type === 'styp' || box.type === 'sidx') continue

    if (box.type === 'moov' && !patchedMoov) {
      patchedMoov = true
      const moovChildren = splitMp4Boxes(box.buf.subarray(8))
      let mvhdTimescale = 1000
      for (const ch of moovChildren) {
        if (ch.type === 'mvhd' && ch.buf.length >= 28) {
          const ver = ch.buf[8]
          mvhdTimescale = ver === 1 ? ch.buf.readUInt32BE(28) : ch.buf.readUInt32BE(20)
          if (!mvhdTimescale) mvhdTimescale = 1000
          break
        }
      }
      const mvhdDurTicks = Math.round(totalDurationSec * mvhdTimescale)

      let hasMvex = false
      const rebuiltMoovChildren: Buffer[] = []
      for (const ch of moovChildren) {
        if (ch.type === 'mvhd') {
          // mvhd: v0 timescale@20 duration@24; v1 timescale@28 duration@32
          rebuiltMoovChildren.push(patchDurationInFullBox(ch.buf, mvhdDurTicks, 24, 32))
        } else if (ch.type === 'trak') {
          const trakKids = splitMp4Boxes(ch.buf.subarray(8))
          const rebuiltTrakKids: Buffer[] = []
          for (const tk of trakKids) {
            if (tk.type === 'tkhd') {
              // tkhd: v0 duration@28; v1 duration@36
              rebuiltTrakKids.push(patchDurationInFullBox(tk.buf, mvhdDurTicks, 28, 36))
            } else if (tk.type === 'mdia') {
              const mdiaKids = splitMp4Boxes(tk.buf.subarray(8))
              const rebuiltMdiaKids: Buffer[] = []
              for (const mk of mdiaKids) {
                if (mk.type === 'mdhd' && mk.buf.length >= 28) {
                  const ver = mk.buf[8]
                  const mdhdTs = (ver === 1 ? mk.buf.readUInt32BE(28) : mk.buf.readUInt32BE(20)) || mvhdTimescale
                  const mdhdDurTicks = Math.round(totalDurationSec * mdhdTs)
                  rebuiltMdiaKids.push(patchDurationInFullBox(mk.buf, mdhdDurTicks, 24, 32))
                } else {
                  rebuiltMdiaKids.push(mk.buf)
                }
              }
              rebuiltTrakKids.push(wrapMp4Container('mdia', rebuiltMdiaKids))
            } else {
              rebuiltTrakKids.push(tk.buf)
            }
          }
          rebuiltMoovChildren.push(wrapMp4Container('trak', rebuiltTrakKids))
        } else if (ch.type === 'mvex') {
          hasMvex = true
          const mvexKids = splitMp4Boxes(ch.buf.subarray(8)).filter((mk) => mk.type !== 'mehd')
          const mehd = Buffer.alloc(16)
          mehd.writeUInt32BE(16, 0)
          mehd.write('mehd', 4, 4, 'ascii')
          mehd.writeUInt32BE(0, 8) // version 0, flags 0
          mehd.writeUInt32BE(Math.min(0xffffffff, Math.max(0, mvhdDurTicks)), 12)
          rebuiltMoovChildren.push(wrapMp4Container('mvex', [mehd, ...mvexKids.map((k) => k.buf)]))
        } else {
          rebuiltMoovChildren.push(ch.buf)
        }
      }

      if (!hasMvex) {
        const mehd = Buffer.alloc(16)
        mehd.writeUInt32BE(16, 0)
        mehd.write('mehd', 4, 4, 'ascii')
        mehd.writeUInt32BE(0, 8)
        mehd.writeUInt32BE(Math.min(0xffffffff, Math.max(0, mvhdDurTicks)), 12)
        rebuiltMoovChildren.push(wrapMp4Container('mvex', [mehd]))
      }

      outBoxes.push(wrapMp4Container('moov', rebuiltMoovChildren))
    } else {
      outBoxes.push(box.buf)
    }
  }

  return Buffer.concat(outBoxes)
}

async function downloadSegmentWithRetry(segUrl: string, signal?: AbortSignal, maxRetries = 3): Promise<Buffer> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (signal?.aborted) throw new Error('Aborted')
    const signals: AbortSignal[] = [AbortSignal.timeout(15000)]
    if (signal) signals.push(signal)
    try {
      const r = await fetch(segUrl, {
        headers: { 'User-Agent': SC_UA },
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
      })
      if (r.ok) {
        const ab = await r.arrayBuffer()
        if (ab.byteLength > 0) return Buffer.from(ab)
        lastErr = new Error('Empty HLS segment')
      } else {
        lastErr = new Error(`HLS segment HTTP ${r.status}`)
        if (r.status === 401 || r.status === 403 || r.status === 404) {
          // Non-transient CDN/auth error — fail fast so caller can re-resolve fresh URL
          throw lastErr
        }
      }
    } catch (e) {
      lastErr = e
      if (signal?.aborted) throw e
      if (e instanceof Error && /HTTP (401|403|404)/.test(e.message)) throw e
    }
    if (attempt + 1 < maxRetries) {
      await new Promise((res) => setTimeout(res, 250 * (attempt + 1)))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to download SoundCloud HLS segment')
}

async function downloadAllSegmentsOrdered(
  urls: string[],
  signal?: AbortSignal,
  concurrency = 4
): Promise<Buffer[]> {
  const results = new Array<Buffer>(urls.length)
  let nextIdx = 0
  let failedErr: unknown = null
  const workerCount = Math.max(1, Math.min(concurrency, urls.length))

  const workers = Array.from({ length: workerCount }, async () => {
    while (!failedErr) {
      if (signal?.aborted) {
        failedErr = new Error('Aborted')
        return
      }
      const idx = nextIdx++
      if (idx >= urls.length) return
      try {
        results[idx] = await downloadSegmentWithRetry(urls[idx], signal, 3)
      } catch (e) {
        failedErr = e
        return
      }
    }
  })

  await Promise.all(workers)
  if (failedErr) throw failedErr
  return results
}

export async function resolveSoundCloudStream(
  trackId: string,
  forceFresh = false,
  expectedDurationSec = 0,
  opts?: { allowFmp4?: boolean; progressiveOnly?: boolean; signal?: AbortSignal }
): Promise<{ url: string; protocol: 'progressive' | 'hls'; mimeType: string; durationSec: number; isFmp4: boolean }> {
  const allowFmp4 = opts?.allowFmp4 !== false
  const progressiveOnly = Boolean(opts?.progressiveOnly)
  const signal = opts?.signal

  if (!forceFresh) {
    const hit = streamCache.get(trackId)
    if (hit && hit.exp > Date.now()) {
      if (progressiveOnly && hit.protocol !== 'progressive') {
        throw new Error('SOUNDCLOUD_FMP4_ONLY')
      }
      if (!allowFmp4 && hit.isFmp4) {
        throw new Error('SOUNDCLOUD_FMP4_ONLY')
      }
      return {
        url: hit.url,
        protocol: hit.protocol,
        mimeType: hit.mimeType,
        durationSec: hit.durationSec,
        isFmp4: hit.isFmp4
      }
    }
  } else {
    streamCache.delete(trackId)
  }

  const oauthToken = auth?.oauthToken ?? ''
  const clientId = auth?.clientId || cachedClientId || (await discoverClientId(false))

  const data = await scJson(`/tracks/${encodeURIComponent(trackId)}`, oauthToken, clientId, {}, { signal, timeoutMs: 8000 })
  if (!data || typeof data !== 'object' || isSoundCloudPreviewOnly(data, expectedDurationSec)) {
    throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
  }
  const durationSec = Math.round(Number(data?.duration ?? 0) / 1000)
  if (expectedDurationSec > 45 && durationSec > 0 && durationSec < MIN_FULL_TRACK_DURATION_SEC) {
    throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
  }

  const transcodings: any[] = Array.isArray(data?.media?.transcodings) ? data.media.transcodings : []
  if (!transcodings.length) throw new Error('UNAVAILABLE')

  // Strict format priority:
  // 1. Progressive MP3 (audio/mpeg) — native byte-range seeking, exact duration
  const progressiveMp3 = transcodings.find(
    (tr) =>
      tr?.format?.protocol === 'progressive' &&
      !tr?.snipped &&
      typeof tr?.url === 'string' &&
      /audio\/mpeg\b/i.test(String(tr?.format?.mime_type || ''))
  )
  // 1b. Any other non-snipped progressive stream
  const progressiveOther = transcodings.find(
    (tr) => tr?.format?.protocol === 'progressive' && !tr?.snipped && typeof tr?.url === 'string'
  )
  // 2. HLS MPEG (audio/mpeg MP3 segments) — concatenates cleanly in Chromium without fMP4 duration bugs
  const hlsMp3 = transcodings.find(
    (tr) =>
      tr?.format?.protocol === 'hls' &&
      !tr?.snipped &&
      typeof tr?.url === 'string' &&
      /audio\/mpeg\b/i.test(String(tr?.format?.mime_type || ''))
  )
  // 3. Last resort only: HLS fMP4 AAC (160k preferred, then 96k)
  const hlsAac =
    transcodings.find(
      (tr) =>
        tr?.format?.protocol === 'hls' &&
        !tr?.snipped &&
        typeof tr?.url === 'string' &&
        /audio\/mp4/i.test(String(tr?.format?.mime_type || '')) &&
        /160/i.test(String(tr?.preset || ''))
    ) ??
    transcodings.find(
      (tr) =>
        tr?.format?.protocol === 'hls' &&
        !tr?.snipped &&
        typeof tr?.url === 'string' &&
        /audio\/mp4/i.test(String(tr?.format?.mime_type || ''))
    )
  // 4. Last resort fallback: HLS Ogg Opus
  const hlsOgg = transcodings.find(
    (tr) =>
      tr?.format?.protocol === 'hls' &&
      !tr?.snipped &&
      typeof tr?.url === 'string' &&
      /audio\/ogg/i.test(String(tr?.format?.mime_type || ''))
  )

  if (progressiveOnly && !progressiveMp3 && !progressiveOther) {
    throw new Error('SOUNDCLOUD_FMP4_ONLY')
  }

  const mp3Choice = progressiveMp3 ?? progressiveOther ?? hlsMp3
  if (!mp3Choice && !allowFmp4) {
    if (hlsAac || hlsOgg) {
      throw new Error('SOUNDCLOUD_FMP4_ONLY')
    }
    throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
  }

  const chosen = progressiveOnly ? (progressiveMp3 ?? progressiveOther) : (mp3Choice ?? hlsAac ?? hlsOgg)
  if (!chosen || typeof chosen.url !== 'string') throw new Error('SOUNDCLOUD_PREVIEW_ONLY')

  const rawMime = String(chosen?.format?.mime_type || '').toLowerCase()
  const mimeType = rawMime.includes('audio/mp4')
    ? 'audio/mp4'
    : rawMime.includes('audio/ogg')
      ? 'audio/ogg'
      : 'audio/mpeg'
  const chosenProto = String(chosen?.format?.protocol || '').toLowerCase()
  const isFmp4 = chosenProto === 'hls' && mimeType === 'audio/mp4'

  const trackAuth = typeof data?.track_authorization === 'string' ? data.track_authorization : ''
  const transUrl = new URL(chosen.url)
  if (trackAuth) transUrl.searchParams.set('track_authorization', trackAuth)
  const streamMeta = await scJson(transUrl.toString(), oauthToken, clientId, {}, { signal, timeoutMs: 8000 })
  if (!streamMeta?.url) throw new Error('UNAVAILABLE')

  const entry = {
    url: String(streamMeta.url),
    protocol: (chosenProto === 'progressive' ? 'progressive' : 'hls') as 'progressive' | 'hls',
    mimeType,
    durationSec,
    isFmp4,
    exp: Date.now() + 20 * 60 * 1000
  }
  streamCache.set(trackId, entry)
  return {
    url: entry.url,
    protocol: entry.protocol,
    mimeType: entry.mimeType,
    durationSec: entry.durationSec,
    isFmp4: entry.isFmp4
  }
}

export async function fetchSoundCloudStreamResponse(
  trackId: string,
  rangeHeader: string,
  forceFresh = false,
  externalSignal?: AbortSignal,
  expectedDurationSec = 0,
  opts?: { allowFmp4?: boolean; progressiveOnly?: boolean }
): Promise<Response> {
  const allowFmp4 = opts?.allowFmp4 !== false
  const progressiveOnly = Boolean(opts?.progressiveOnly)

  if (forceFresh) {
    invalidateSoundCloudUrl(trackId)
  } else if (!progressiveOnly) {
    const bufHit = hlsBufferCache.get(trackId)
    if (bufHit && bufHit.exp > Date.now() && (allowFmp4 || !bufHit.isFmp4)) {
      return serveBufferWithRange(bufHit.buf, bufHit.mimeType, rangeHeader)
    }
  }

  const resolved = await resolveSoundCloudStream(trackId, forceFresh, expectedDurationSec, {
    allowFmp4,
    progressiveOnly,
    signal: externalSignal
  })
  const { url, protocol, mimeType, durationSec, isFmp4 } = resolved
  if (!isSafeHttpUrl(url, { httpsOnly: true })) {
    throw new Error('Blocked unsafe SoundCloud stream URL')
  }

  const effectiveExpectedDur = Math.max(expectedDurationSec || 0, durationSec || 0)

  if (protocol === 'progressive') {
    const signals: AbortSignal[] = [AbortSignal.timeout(20000)]
    if (externalSignal) signals.push(externalSignal)
    const res = await fetch(url, {
      headers: {
        Range: rangeHeader || 'bytes=0-',
        'User-Agent': SC_UA
      },
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
    })
    if ((res.status === 401 || res.status === 403) && !forceFresh) {
      void res.body?.cancel().catch(() => undefined)
      clearCachedClientId()
      invalidateSoundCloudUrl(trackId)
      return fetchSoundCloudStreamResponse(trackId, rangeHeader, true, externalSignal, expectedDurationSec, opts)
    }
    const totalBytes = parseTotalBytesFromResponse(res)
    if (effectiveExpectedDur > 45 && totalBytes > 0 && totalBytes < MIN_FULL_TRACK_BYTES) {
      void res.body?.cancel().catch(() => undefined)
      invalidateSoundCloudUrl(trackId)
      console.warn(
        `[SoundCloud] Rejecting truncated progressive stream for ${trackId}: ${totalBytes} bytes for ${effectiveExpectedDur}s track`
      )
      throw new Error('SOUNDCLOUD_TRUNCATED_STREAM')
    }
    return res
  }

  // HLS (audio/mpeg or audio/mp4 fMP4): assemble full validated buffer once (deduped across concurrent Range requests)
  // so Chromium receives exact Content-Length, Accept-Ranges: bytes, 206 Partial Content, and full track duration.
  // Run the shared job with its own timeout detached from Request 1's AbortSignal so a cancelled range request
  // never poisons concurrent waiters; each caller races its own externalSignal against the shared job.
  let job = !forceFresh ? hlsAssemblyInFlight.get(trackId) : undefined
  if (!job) {
    job = (async () => {
      const assemblySignal = AbortSignal.timeout(90_000)
      const m3u8Res = await fetch(url, {
        headers: { 'User-Agent': SC_UA },
        signal: AbortSignal.timeout(15000)
      })
      if (!m3u8Res.ok) {
        if (m3u8Res.status === 401 || m3u8Res.status === 403) {
          clearCachedClientId()
          streamCache.delete(trackId)
        }
        throw new Error(`SoundCloud HLS HTTP ${m3u8Res.status}`)
      }
      const m3u8 = await m3u8Res.text()

      let totalExtInf = 0
      for (const m of m3u8.matchAll(/#EXTINF:([0-9.]+)/g)) {
        totalExtInf += Number(m[1]) || 0
      }
      // Strictly reject 30s Go+ previews and <25s truncated playlists for full tracks (>45s)
      if (effectiveExpectedDur > 45 && totalExtInf > 0 && (totalExtInf < MIN_FULL_TRACK_DURATION_SEC || totalExtInf <= 33)) {
        invalidateSoundCloudUrl(trackId)
        console.warn(
          `[SoundCloud] Rejecting short HLS playlist for ${trackId}: extinf=${totalExtInf.toFixed(1)}s vs expected=${effectiveExpectedDur}s`
        )
        throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
      }

      const mapMatch = m3u8.match(/#EXT-X-MAP:URI="([^"]+)"/i)
      const initUrls: string[] = []
      if (mapMatch?.[1]) {
        try {
          const resolvedInit = mapMatch[1].startsWith('http') ? mapMatch[1] : new URL(mapMatch[1], url).toString()
          if (isSafeHttpUrl(resolvedInit, { httpsOnly: true })) {
            initUrls.push(resolvedInit)
          }
        } catch {
          /* ignore */
        }
      }
      const segUrls = [
        ...initUrls,
        ...m3u8
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#'))
          .map((l) => {
            try {
              return l.startsWith('http') ? l : new URL(l, url).toString()
            } catch {
              return ''
            }
          })
          .filter((segUrl) => isSafeHttpUrl(segUrl, { httpsOnly: true }))
      ]

      if (!segUrls.length) {
        invalidateSoundCloudUrl(trackId)
        throw new Error('Пустой HLS-плейлист SoundCloud')
      }

      const segBuffers = await downloadAllSegmentsOrdered(segUrls, assemblySignal, 4)
      let assembled = Buffer.concat(segBuffers)

      // Strict byte-size check: reject defective/truncated streams (<250 KB for full tracks >45s) and NEVER cache
      if (effectiveExpectedDur > 45 && assembled.byteLength < MIN_FULL_TRACK_BYTES) {
        invalidateSoundCloudUrl(trackId)
        console.warn(
          `[SoundCloud] Rejecting undersized HLS stream for ${trackId}: ${assembled.byteLength} bytes for ${effectiveExpectedDur}s track`
        )
        throw new Error('SOUNDCLOUD_TRUNCATED_STREAM')
      }

      const finalDurSec = totalExtInf > 0 ? totalExtInf : effectiveExpectedDur
      if (isFmp4 && finalDurSec > 0) {
        assembled = patchFmp4DurationAndStripSidx(assembled, finalDurSec)
      }

      const assembledEntry = {
        buf: assembled,
        mimeType: mimeType || 'audio/mpeg',
        durationSec: Math.round(finalDurSec),
        isFmp4
      }
      cacheHlsBuffer(trackId, assembledEntry)
      return assembledEntry
    })()

    hlsAssemblyInFlight.set(trackId, job)
    void job
      .catch(() => undefined)
      .finally(() => {
        if (hlsAssemblyInFlight.get(trackId) === job) {
          hlsAssemblyInFlight.delete(trackId)
        }
      })
  }

  try {
    const assembled = await (externalSignal
      ? new Promise<Awaited<typeof job>>((resolve, reject) => {
          if (externalSignal.aborted) {
            reject(externalSignal.reason ?? new DOMException('Aborted', 'AbortError'))
            return
          }
          const onAbort = () => reject(externalSignal.reason ?? new DOMException('Aborted', 'AbortError'))
          externalSignal.addEventListener('abort', onAbort, { once: true })
          job!.then(
            (val) => {
              externalSignal.removeEventListener('abort', onAbort)
              resolve(val)
            },
            (err) => {
              externalSignal.removeEventListener('abort', onAbort)
              reject(err)
            }
          )
        })
      : job)
    return serveBufferWithRange(assembled.buf, assembled.mimeType, rangeHeader)
  } catch (err) {
    if (!forceFresh && err instanceof Error && /HTTP (401|403)/.test(err.message)) {
      clearCachedClientId()
      invalidateSoundCloudUrl(trackId)
      return fetchSoundCloudStreamResponse(trackId, rangeHeader, true, externalSignal, expectedDurationSec, opts)
    }
    throw err
  }
}

export async function downloadSoundCloudTrackToFile(
  trackRef: string,
  destDir: string,
  safeBase: string
): Promise<string | null> {
  try {
    mkdirSync(destDir, { recursive: true })
    const res = await fetchSoundCloudStreamResponse(trackRef, 'bytes=0-')
    if (!res.ok && res.status !== 206) return null
    if (!res.body) return null
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    const ext = ct.includes('audio/mp4') ? '.m4a' : ct.includes('audio/ogg') ? '.ogg' : '.mp3'
    const outPath = resolveSafeChildPath(destDir, `${sanitizeFileBase(safeBase, 'sc_track')}${ext}`)
    if (!outPath) return null
    const nodeStream = Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream)
    await pipeline(nodeStream, createWriteStream(outPath))
    return existsSync(outPath) ? outPath : null
  } catch {
    return null
  }
}

export async function downloadSoundCloudToCache(track: Track): Promise<boolean> {
  const cacheDir = join(app.getPath('userData'), 'offline_cache')
  const safeName = track.id.replace(/[^a-zA-Z0-9_-]/g, '_')
  const outPath = await downloadSoundCloudTrackToFile(track.ref, cacheDir, safeName)
  if (!outPath) return false
  db().prepare('UPDATE tracks SET cached_path=? WHERE id=?').run(outPath, track.id)
  return true
}
