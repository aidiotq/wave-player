import { app, BrowserWindow, safeStorage, session } from 'electron'
import { createWriteStream, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type {
  CloudIntegrationRecord,
  ImportProgress,
  SoundCloudPlaylistItem,
  SoundCloudProfile,
  SoundCloudStatus,
  Track
} from '../shared/types'
import { addPreferenceWeight, db, hydrateTracks, splitArtistNames, upsertTracks } from './db'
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
}

let auth: StoredSoundCloudAuth | null = null
let cachedClientId = ''
let clientIdRefreshInFlight: Promise<string> | null = null
let statusListener: ((s: SoundCloudStatus) => void) | null = null
let loginWin: BrowserWindow | null = null

const streamCache = new Map<string, { url: string; protocol: 'progressive' | 'hls'; mimeType: string; exp: number }>()

function tokenFilePath(): string {
  return join(app.getPath('userData'), 'soundcloud-auth.bin')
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
  if (!auth) return { connected: false }
  return { connected: true, profile: auth.profile }
}

export function getSoundCloudToken(): string | null {
  return auth?.oauthToken ?? null
}

export function invalidateSoundCloudUrl(id: string): void {
  streamCache.delete(id)
}

function saveAuth(next: StoredSoundCloudAuth | null): void {
  auth = next
  if (next?.clientId) cachedClientId = next.clientId
  const fp = tokenFilePath()
  if (!next) {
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
  const raw = JSON.stringify(next)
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

/** Scrape a working SoundCloud API v2 client_id from SoundCloud's web bundles. */
async function discoverClientId(forceRefresh = false): Promise<string> {
  if (!forceRefresh) {
    if (auth?.clientId) return auth.clientId
    if (cachedClientId) return cachedClientId
  }
  if (clientIdRefreshInFlight) return clientIdRefreshInFlight

  clientIdRefreshInFlight = (async (): Promise<string> => {
    const htmlRes = await fetch('https://soundcloud.com', {
      headers: { 'User-Agent': SC_UA },
      signal: AbortSignal.timeout(12000)
    })
    if (!htmlRes.ok) throw new Error('Не удалось получить SoundCloud client_id')
    const html = await htmlRes.text()
    const scriptUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)]
      .map((m) => m[0])
      .reverse()
      .slice(0, 8)

    for (const scriptUrl of scriptUrls) {
      try {
        const r = await fetch(scriptUrl, {
          headers: { 'User-Agent': SC_UA },
          signal: AbortSignal.timeout(10000)
        })
        if (!r.ok) continue
        const js = await r.text()
        const m = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/) || js.match(/client_id=([a-zA-Z0-9]{20,40})/)
        if (m?.[1]) {
          cachedClientId = m[1]
          if (auth && m[1] !== auth.clientId) {
            saveAuth({ ...auth, clientId: m[1] })
          }
          return cachedClientId
        }
      } catch {
        /* try next bundle */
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
  timeoutMs = 15000
): Promise<Response> {
  const u = new URL(pathOrUrl.startsWith('http') ? pathOrUrl : SC_API + pathOrUrl)
  if (clientId && !u.searchParams.has('client_id')) {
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
  return scSession().fetch(u.toString(), {
    ...init,
    headers,
    signal: AbortSignal.timeout(timeoutMs)
  })
}

async function scFetchWithRefresh(
  pathOrUrl: string,
  oauthToken: string,
  clientId: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  let cid = clientId || cachedClientId || (await discoverClientId(false))
  let r = await scFetch(pathOrUrl, oauthToken, cid, init, timeoutMs)
  if (r.status === 401 || r.status === 403) {
    // Auto-refresh client_id once if SoundCloud rotated web client_id
    try {
      cachedClientId = ''
      cid = await discoverClientId(true)
      r = await scFetch(pathOrUrl, oauthToken, cid, init, timeoutMs)
    } catch {
      /* keep original response */
    }
  }
  return r
}

async function scJson(pathOrUrl: string, oauthToken: string, clientId: string, init: RequestInit = {}): Promise<any> {
  const r = await scFetchWithRefresh(pathOrUrl, oauthToken, clientId, init)
  if (!r.ok) throw new Error(`SoundCloud API HTTP ${r.status}`)
  return r.json()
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
  const j = await scJson('/me', oauthToken, clientId)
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

export function initSoundCloudAuth(): void {
  auth = loadAuth()
  if (auth) {
    cachedClientId = auth.clientId
    void fetchMe(auth.oauthToken, auth.clientId)
      .then(({ uid, profile }) => {
        if (auth) saveAuth({ ...auth, uid, profile })
      })
      .catch(async (err) => {
        // If we got 401/403, force-refresh client_id once
        const msg = String(err?.message || '')
        if (/HTTP (401|403)/.test(msg) && auth) {
          try {
            cachedClientId = ''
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
  streamCache.clear()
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
    providerUsername: auth.profile.name || auth.profile.username,
    expiresAt: null
  }
}

export async function restoreSoundCloudCredentials(rec: CloudIntegrationRecord): Promise<SoundCloudStatus> {
  const oauthToken = rec.accessToken?.trim()
  if (!oauthToken) return getSoundCloudStatus()
  const clientId = (rec.refreshToken || '').trim() || (await discoverClientId())
  try {
    const { uid, profile } = await fetchMe(oauthToken, clientId)
    saveAuth({ oauthToken, clientId, uid, profile })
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
        }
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
    let foundClientId = cachedClientId || ''
    let clientIdFallbackTimer: ReturnType<typeof setTimeout> | undefined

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

    void win.loadURL(SC_SIGNIN_URL, { userAgent: SC_UA })
  })

  const { uid, profile } = await fetchMe(captured.oauthToken, captured.clientId)
  saveAuth({ oauthToken: captured.oauthToken, clientId: captured.clientId, uid, profile })
  return getSoundCloudStatus()
}

export async function fetchSoundCloudLikes(syncToDb = true): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в SoundCloud')
  const tracks: Track[] = []
  let nextUrl: string | null = `${SC_API}/users/${auth.uid}/track_likes?limit=200&linked_partitioning=1`
  let pages = 0

  while (nextUrl && pages < 5) {
    pages++
    const data = await scJson(nextUrl, auth.oauthToken, auth.clientId)
    for (const entry of Array.isArray(data?.collection) ? data.collection : []) {
      const t = mapSoundCloudTrack(entry?.track ?? entry)
      if (t) tracks.push(t)
    }
    nextUrl = typeof data?.next_href === 'string' && data.next_href ? data.next_href : null
  }

  if (syncToDb && tracks.length) {
    upsertTracks(tracks)
    const mark = db().prepare('UPDATE tracks SET liked=1 WHERE id=?')
    db().transaction((list: Track[]) => {
      for (const t of list) mark.run(t.id)
    })(tracks)

    // Feed liked SoundCloud artists & genres (+5 weight) into local user_preferences for My Wave
    const seenArtists = new Set<string>()
    const seenGenres = new Set<string>()
    for (const t of tracks) {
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

  try {
    const data = await scJson(
      `/users/${auth.uid}/playlists_without_albums?limit=50&linked_partitioning=1`,
      auth.oauthToken,
      auth.clientId
    )
    for (const p of Array.isArray(data?.collection) ? data.collection : []) {
      if (!p?.id) continue
      const cover = mapCover(p.artwork_url || p.tracks?.[0]?.artwork_url)
      out.push({
        id: String(p.id),
        title: String(p.title || 'Плейлист SoundCloud'),
        cover,
        count: Number(p.track_count ?? p.tracks?.length ?? 0)
      })
    }
  } catch {
    /* ignore */
  }

  return out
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
  expectedDurationSec = 0
): Promise<Track[]> {
  const q = `${artist} ${title}`.trim()
  if (!q) return []
  const safeLimit = Math.max(1, Math.min(15, limit))
  try {
    const oauthToken = auth?.oauthToken ?? ''
    const clientId = auth?.clientId || cachedClientId || (await discoverClientId(false))
    const data = await scJson(
      `/search/tracks?q=${encodeURIComponent(q)}&limit=${Math.min(30, Math.max(20, safeLimit * 3))}`,
      oauthToken,
      clientId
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

export async function resolveSoundCloudStream(
  trackId: string,
  forceFresh = false,
  expectedDurationSec = 0
): Promise<{ url: string; protocol: 'progressive' | 'hls'; mimeType: string; durationSec: number }> {
  if (!forceFresh) {
    const hit = streamCache.get(trackId)
    if (hit && hit.exp > Date.now()) {
      return { url: hit.url, protocol: hit.protocol, mimeType: hit.mimeType, durationSec: 0 }
    }
  } else {
    streamCache.delete(trackId)
  }

  const oauthToken = auth?.oauthToken ?? ''
  const clientId = auth?.clientId || cachedClientId || (await discoverClientId(false))

  const data = await scJson(`/tracks/${encodeURIComponent(trackId)}`, oauthToken, clientId)
  if (isSoundCloudPreviewOnly(data, expectedDurationSec)) {
    throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
  }
  const transcodings: any[] = Array.isArray(data?.media?.transcodings) ? data.media.transcodings : []
  if (!transcodings.length) throw new Error('UNAVAILABLE')

  // 1. Prefer progressive MP3/AAC direct HTTP stream (supports byte-range seeking natively)
  const progressive = transcodings.find(
    (tr) => tr?.format?.protocol === 'progressive' && !tr?.snipped && typeof tr?.url === 'string'
  )
  // 2. Fallback: HLS fMP4 AAC (160k preferred, then 96k)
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
  // 3. Fallback: HLS MPEG (audio/mpeg MP3 segments)
  const hlsMp3 = transcodings.find(
    (tr) =>
      tr?.format?.protocol === 'hls' &&
      !tr?.snipped &&
      typeof tr?.url === 'string' &&
      /audio\/mpeg\b/i.test(String(tr?.format?.mime_type || ''))
  )
  // 4. Fallback: HLS Ogg Opus
  const hlsOgg = transcodings.find(
    (tr) =>
      tr?.format?.protocol === 'hls' &&
      !tr?.snipped &&
      typeof tr?.url === 'string' &&
      /audio\/ogg/i.test(String(tr?.format?.mime_type || ''))
  )
  const chosen = progressive ?? hlsAac ?? hlsMp3 ?? hlsOgg
  if (!chosen) throw new Error('SOUNDCLOUD_PREVIEW_ONLY')

  const rawMime = String(chosen?.format?.mime_type || '').toLowerCase()
  const mimeType = rawMime.includes('audio/mp4')
    ? 'audio/mp4'
    : rawMime.includes('audio/ogg')
      ? 'audio/ogg'
      : 'audio/mpeg'

  const trackAuth = typeof data?.track_authorization === 'string' ? data.track_authorization : ''
  const transUrl = new URL(chosen.url)
  if (trackAuth) transUrl.searchParams.set('track_authorization', trackAuth)
  const streamMeta = await scJson(transUrl.toString(), oauthToken, clientId)
  if (!streamMeta?.url) throw new Error('UNAVAILABLE')

  const durationSec = Math.round(Number(data?.duration ?? 0) / 1000)
  const entry = {
    url: String(streamMeta.url),
    protocol: (chosen.format.protocol === 'progressive' ? 'progressive' : 'hls') as 'progressive' | 'hls',
    mimeType,
    exp: Date.now() + 14 * 60 * 1000
  }
  streamCache.set(trackId, entry)
  return { url: entry.url, protocol: entry.protocol, mimeType: entry.mimeType, durationSec }
}

export async function fetchSoundCloudStreamResponse(
  trackId: string,
  rangeHeader: string,
  forceFresh = false,
  externalSignal?: AbortSignal,
  expectedDurationSec = 0
): Promise<Response> {
  const { url, protocol, mimeType } = await resolveSoundCloudStream(trackId, forceFresh, expectedDurationSec)
  if (!isSafeHttpUrl(url, { httpsOnly: true })) {
    throw new Error('Blocked unsafe SoundCloud stream URL')
  }

  if (protocol === 'progressive') {
    const signals: AbortSignal[] = [AbortSignal.timeout(20000)]
    if (externalSignal) signals.push(externalSignal)
    return fetch(url, {
      headers: {
        Range: rangeHeader || 'bytes=0-',
        'User-Agent': SC_UA
      },
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
    })
  }

  // HLS audio/mpeg: fetch M3U8 playlist and stream MP3 segments on-demand with clean cancellation
  const m3u8Signals: AbortSignal[] = [AbortSignal.timeout(15000)]
  if (externalSignal) m3u8Signals.push(externalSignal)
  const m3u8Res = await fetch(url, {
    headers: { 'User-Agent': SC_UA },
    signal: m3u8Signals.length > 1 ? AbortSignal.any(m3u8Signals) : m3u8Signals[0]
  })
  if (!m3u8Res.ok) throw new Error(`SoundCloud HLS HTTP ${m3u8Res.status}`)
  const m3u8 = await m3u8Res.text()
  // Reject 30-second Go+ HLS preview playlists when a full track is expected
  if (expectedDurationSec > 45) {
    let totalExtInf = 0
    for (const m of m3u8.matchAll(/#EXTINF:([0-9.]+)/g)) {
      totalExtInf += Number(m[1]) || 0
    }
    if (totalExtInf > 0 && totalExtInf <= 33) {
      streamCache.delete(trackId)
      throw new Error('SOUNDCLOUD_PREVIEW_ONLY')
    }
  }
  // Prepend fMP4 init segment (#EXT-X-MAP:URI="...") if present (required for audio/mp4 AAC HLS playback)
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

  if (!segUrls.length) throw new Error('Пустой HLS-плейлист SoundCloud')

  let segIndex = 0
  let cancelled = false
  let activeAbort: AbortController | null = null
  let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null

  const abortCurrent = (): void => {
    cancelled = true
    if (activeAbort) {
      try {
        activeAbort.abort()
      } catch {
        /* ignore */
      }
      activeAbort = null
    }
    if (activeReader) {
      const r = activeReader
      activeReader = null
      void r.cancel().catch(() => undefined)
      try {
        r.releaseLock()
      } catch {
        /* ignore */
      }
    }
  }

  const cleanupSignal = (): void => {
    if (externalSignal) {
      externalSignal.removeEventListener('abort', abortCurrent)
    }
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      abortCurrent()
    } else {
      externalSignal.addEventListener('abort', abortCurrent, { once: true })
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (cancelled) {
        cleanupSignal()
        return
      }
      try {
        while (!cancelled) {
          if (activeReader) {
            const { done, value } = await activeReader.read()
            if (cancelled) return
            if (!done) {
              if (value && value.byteLength > 0) {
                controller.enqueue(value)
                return
              }
              continue
            }
            try {
              activeReader.releaseLock()
            } catch {
              /* ignore */
            }
            activeReader = null
            activeAbort = null
          }

          if (segIndex >= segUrls.length) {
            cleanupSignal()
            controller.close()
            return
          }

          const segUrl = segUrls[segIndex++]
          const ac = new AbortController()
          activeAbort = ac
          const timeoutId = setTimeout(() => ac.abort(), 15000)
          let r: Response
          try {
            r = await fetch(segUrl, { headers: { 'User-Agent': SC_UA }, signal: ac.signal })
          } finally {
            clearTimeout(timeoutId)
          }
          if (cancelled) {
            void r.body?.cancel().catch(() => undefined)
            return
          }
          if (!r.ok || !r.body) {
            activeAbort = null
            continue
          }
          activeReader = r.body.getReader()
        }
      } catch (e) {
        cleanupSignal()
        if (cancelled) return
        controller.error(e)
      }
    },
    cancel() {
      cleanupSignal()
      abortCurrent()
    }
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': mimeType || 'audio/mpeg',
      'Access-Control-Allow-Origin': '*'
    }
  })
}

export async function downloadSoundCloudTrackToFile(
  trackRef: string,
  destDir: string,
  safeBase: string
): Promise<string | null> {
  try {
    mkdirSync(destDir, { recursive: true })
    const outPath = resolveSafeChildPath(destDir, `${sanitizeFileBase(safeBase, 'sc_track')}.mp3`)
    if (!outPath) return null
    const res = await fetchSoundCloudStreamResponse(trackRef, 'bytes=0-')
    if (!res.ok && res.status !== 206) return null
    if (!res.body) return null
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
