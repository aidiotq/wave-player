import { app, safeStorage } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import http from 'http'
import { join } from 'path'
import type {
  CloudIntegrationRecord,
  SpotifyPlaylistItem,
  SpotifyProfile,
  SpotifyStatus,
  Track,
  TransferProgress,
  TransferResult
} from '../shared/types'
import { addPreferenceWeight, db, hydrateTracks, splitArtistNames, upsertTracks } from './db'
import { escapeHtml, openSafeExternalUrl } from './security'

export const SPOTIFY_CLIENT_ID =
  (import.meta.env.MAIN_VITE_SPOTIFY_CLIENT_ID as string | undefined) ||
  process.env.MAIN_VITE_SPOTIFY_CLIENT_ID ||
  process.env.SPOTIFY_CLIENT_ID ||
  ''
export const SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:8888/callback'
const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-read-playback-state',
  'user-modify-playback-state'
].join(' ')

const REFRESH_BUFFER_MS = 5 * 60 * 1000 // Refresh 5 minutes before expiration

interface StoredTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
  scope: string
  profile?: SpotifyProfile
}

let tokens: StoredTokens | null = null
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let refreshInFlight: Promise<string | null> | null = null
let activeServer: http.Server | null = null
let statusListener: ((s: SpotifyStatus) => void) | null = null

function tokenFilePath(): string {
  return join(app.getPath('userData'), 'spotify-auth.bin')
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function saveTokens(next: StoredTokens | null): void {
  tokens = next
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
    } else {
      writeFileSync(fp, Buffer.concat([Buffer.from('RAW1'), Buffer.from(raw, 'utf-8')]))
    }
  } catch {
    /* ignore write error */
  }
  emitStatus()
}

function loadTokens(): StoredTokens | null {
  const fp = tokenFilePath()
  if (!existsSync(fp)) return null
  try {
    const buf = readFileSync(fp)
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    let jsonStr: string
    if (tag === 'ENC1') {
      if (!safeStorage.isEncryptionAvailable()) return null
      jsonStr = safeStorage.decryptString(payload)
    } else if (tag === 'RAW1') {
      jsonStr = payload.toString('utf-8')
    } else {
      return null
    }
    const parsed = JSON.parse(jsonStr) as StoredTokens
    if (parsed?.accessToken && parsed?.refreshToken) return parsed
  } catch {
    /* corrupted or key changed */
  }
  return null
}

function emitStatus(): void {
  statusListener?.(getSpotifyStatus())
}

export function onSpotifyStatusChange(cb: (s: SpotifyStatus) => void): void {
  statusListener = cb
}

export function getSpotifyStatus(): SpotifyStatus {
  if (!tokens) return { connected: false }
  return {
    connected: true,
    expiresAt: tokens.expiresAt,
    profile: tokens.profile
  }
}

function scheduleRefresh(): void {
  clearTimeout(refreshTimer)
  if (!tokens?.refreshToken) return
  const delay = Math.max(5000, tokens.expiresAt - Date.now() - REFRESH_BUFFER_MS)
  refreshTimer = setTimeout(() => {
    void refreshAccessToken()
  }, delay)
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function fetchProfile(accessToken: string): Promise<SpotifyProfile | undefined> {
  try {
    const r = await fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000)
    })
    if (!r.ok) return undefined
    const j = (await r.json()) as any
    return {
      id: String(j.id ?? ''),
      name: String(j.display_name || j.id || 'Spotify User'),
      email: typeof j.email === 'string' ? j.email : undefined,
      avatar: j.images?.[0]?.url ?? undefined,
      product: typeof j.product === 'string' ? j.product : undefined
    }
  } catch {
    return undefined
  }
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!tokens?.refreshToken) return null
  if (refreshInFlight) return refreshInFlight

  refreshInFlight = (async () => {
    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: tokens!.refreshToken,
        client_id: SPOTIFY_CLIENT_ID
      })
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15000)
      })
      if (!r.ok) {
        if (r.status === 400 || r.status === 401) {
          // Refresh token revoked or invalid
          saveTokens(null)
        }
        return null
      }
      const data = (await r.json()) as any
      const next: StoredTokens = {
        accessToken: String(data.access_token),
        refreshToken: String(data.refresh_token || tokens!.refreshToken),
        expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
        scope: String(data.scope || tokens!.scope || SPOTIFY_SCOPES),
        profile: tokens!.profile ?? (await fetchProfile(String(data.access_token)))
      }
      saveTokens(next)
      scheduleRefresh()
      return next.accessToken
    } catch {
      // Retry in 60s on transient network error
      clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => void refreshAccessToken(), 60_000)
      return null
    } finally {
      refreshInFlight = null
    }
  })()

  return refreshInFlight
}

export async function getSpotifyAccessToken(): Promise<string | null> {
  if (!tokens) return null
  if (Date.now() >= tokens.expiresAt - REFRESH_BUFFER_MS) {
    return refreshAccessToken()
  }
  return tokens.accessToken
}

export function initSpotifyAuth(): void {
  tokens = loadTokens()
  if (!tokens) return
  if (Date.now() >= tokens.expiresAt - REFRESH_BUFFER_MS) {
    void refreshAccessToken()
  } else {
    scheduleRefresh()
    if (!tokens.profile) {
      void fetchProfile(tokens.accessToken).then((profile) => {
        if (profile && tokens) saveTokens({ ...tokens, profile })
      })
    }
  }
}

export function stopSpotifyServer(): void {
  if (!activeServer) return
  try {
    activeServer.closeAllConnections?.()
    activeServer.close()
  } catch {
    /* ignore */
  }
  activeServer = null
}

export function logoutSpotify(): void {
  clearTimeout(refreshTimer)
  stopSpotifyServer()
  saveTokens(null)
}

export function getStoredSpotifyCredentials(): CloudIntegrationRecord | null {
  if (!tokens) return null
  return {
    provider: 'spotify',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken || null,
    providerUserId: tokens.profile?.id ?? null,
    providerUsername: tokens.profile?.name ?? null,
    expiresAt: tokens.expiresAt
  }
}

export async function restoreSpotifyCredentials(rec: CloudIntegrationRecord): Promise<SpotifyStatus> {
  const accessToken = rec.accessToken?.trim()
  const refreshToken = (rec.refreshToken || '').trim()
  if (!accessToken && !refreshToken) return getSpotifyStatus()
  const expiresAt = Number(rec.expiresAt || 0) || Date.now() + 30 * 60 * 1000
  saveTokens({
    accessToken: accessToken || '',
    refreshToken,
    expiresAt,
    scope: SPOTIFY_SCOPES,
    profile: rec.providerUsername
      ? { id: rec.providerUserId || '', name: rec.providerUsername }
      : undefined
  })
  if (refreshToken && Date.now() >= expiresAt - REFRESH_BUFFER_MS) {
    await refreshAccessToken()
  } else if (tokens?.accessToken) {
    scheduleRefresh()
    const profile = await fetchProfile(tokens.accessToken)
    if (profile && tokens) saveTokens({ ...tokens, profile })
  }
  return getSpotifyStatus()
}

function callbackHtml(ok: boolean, message: string): string {
  const accent = ok ? '#1ed760' : '#f43f5e'
  const safeMessage = escapeHtml(message)
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>Wave — Spotify</title>
  <style>
    body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#fff;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
    .card{background:#181818;border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:32px 36px;max-width:420px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.6)}
    .dot{width:48px;height:48px;border-radius:999px;background:${accent};color:#000;display:inline-flex;align-items:center;justify-content:center;font-size:24px;font-weight:800;margin-bottom:16px}
    h1{margin:0 0 8px;font-size:20px}
    p{margin:0;color:#b3b3b3;font-size:14px;line-height:1.5}
  </style>
</head>
<body>
  <div class="card">
    <div class="dot">${ok ? '✓' : '!'}</div>
    <h1>${ok ? 'Spotify подключён' : 'Ошибка авторизации'}</h1>
    <p>${safeMessage}</p>
  </div>
</body>
</html>`
}

export async function loginSpotify(): Promise<SpotifyStatus> {
  if (!SPOTIFY_CLIENT_ID) {
    throw new Error('Не задан Spotify Client ID. Укажите MAIN_VITE_SPOTIFY_CLIENT_ID в файле .env (см. .env.example).')
  }
  stopSpotifyServer()

  const verifier = base64Url(randomBytes(64))
  const challenge = base64Url(createHash('sha256').update(verifier).digest())
  const state = base64Url(randomBytes(16))

  const authUrl = new URL('https://accounts.spotify.com/authorize')
  authUrl.searchParams.set('client_id', SPOTIFY_CLIENT_ID)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('redirect_uri', SPOTIFY_REDIRECT_URI)
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('scope', SPOTIFY_SCOPES)
  authUrl.searchParams.set('code_challenge_method', 'S256')
  authUrl.searchParams.set('code_challenge', challenge)

  const code = await new Promise<string>((resolve, reject) => {
    let settled = false
    let timeout: ReturnType<typeof setTimeout> | undefined

    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      stopSpotifyServer()
      fn()
    }

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1:8888')
      if (reqUrl.pathname !== '/callback') {
        res.writeHead(404)
        res.end('Not Found')
        return
      }
      const err = reqUrl.searchParams.get('error')
      const gotState = reqUrl.searchParams.get('state')
      const gotCode = reqUrl.searchParams.get('code')

      const htmlHeaders = {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        'X-Content-Type-Options': 'nosniff'
      }

      if (err) {
        res.writeHead(400, htmlHeaders)
        res.end(callbackHtml(false, `Spotify отклонил запрос (${err}). Закройте вкладку и попробуйте снова.`))
        done(() => reject(new Error(`Авторизация Spotify отменена: ${err}`)))
        return
      }
      if (!gotCode || gotState !== state) {
        res.writeHead(400, htmlHeaders)
        res.end(callbackHtml(false, 'Неверный state или отсутствует code. Попробуйте войти ещё раз.'))
        done(() => reject(new Error('Некорректный ответ OAuth callback (state/code)')))
        return
      }

      res.writeHead(200, htmlHeaders)
      res.end(callbackHtml(true, 'Авторизация успешно завершена. Можете закрыть эту вкладку и вернуться в Wave Player.'))
      done(() => resolve(gotCode))
    })

    activeServer = server

    server.on('error', (e: NodeJS.ErrnoException) => {
      const msg =
        e.code === 'EADDRINUSE'
          ? 'Порт 8888 занят другим приложением. Закройте его и повторите вход.'
          : `Не удалось запустить локальный callback-сервер: ${e.message}`
      done(() => reject(new Error(msg)))
    })

    server.listen(8888, '127.0.0.1', () => {
      timeout = setTimeout(() => {
        done(() => reject(new Error('Время ожидания входа в Spotify истекло (3 мин).')))
      }, 180_000)
      void openSafeExternalUrl(authUrl.toString(), { allowedHosts: ['accounts.spotify.com'], httpsOnly: true })
    })
  })

  // Exchange authorization code for access_token & refresh_token (PKCE)
  const tokenBody = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: SPOTIFY_REDIRECT_URI,
    code_verifier: verifier
  })

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
    signal: AbortSignal.timeout(15000)
  })
  if (!tokenRes.ok) {
    const errTxt = await tokenRes.text()
    throw new Error(`Ошибка обмена токена Spotify (HTTP ${tokenRes.status}): ${errTxt}`)
  }

  const data = (await tokenRes.json()) as any
  const accessToken = String(data.access_token)
  const refreshToken = String(data.refresh_token || '')
  const expiresAt = Date.now() + Number(data.expires_in || 3600) * 1000
  const profile = await fetchProfile(accessToken)

  saveTokens({
    accessToken,
    refreshToken,
    expiresAt,
    scope: String(data.scope || SPOTIFY_SCOPES),
    profile
  })
  scheduleRefresh()

  return getSpotifyStatus()
}

export async function spotifyFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const token = await getSpotifyAccessToken()
  if (!token) throw new Error('Сначала войдите в аккаунт Spotify')

  const buildHeaders = (accessToken: string): Headers => {
    const h = new Headers(init.headers)
    h.set('Authorization', `Bearer ${accessToken}`)
    return h
  }

  let res = await fetch(url, {
    ...init,
    headers: buildHeaders(token),
    signal: AbortSignal.timeout(timeoutMs)
  })

  if (res.status === 401) {
    const freshToken = await refreshAccessToken()
    if (freshToken) {
      res = await fetch(url, {
        ...init,
        headers: buildHeaders(freshToken),
        signal: AbortSignal.timeout(timeoutMs)
      })
    } else {
      console.error('[Spotify] Token refresh failed after HTTP 401')
    }
  }

  return res
}

export async function listUserSpotifyPlaylists(): Promise<SpotifyPlaylistItem[]> {
  const out: SpotifyPlaylistItem[] = []

  // Prepend "Liked Songs" virtual playlist with real count
  try {
    const likedRes = await spotifyFetch('https://api.spotify.com/v1/me/tracks?limit=1', {}, 10000)
    if (likedRes.ok) {
      const likedJson = (await likedRes.json()) as any
      out.push({
        id: 'liked',
        title: 'Любимые треки Spotify',
        cover: '',
        count: Number(likedJson.total ?? 0),
        isLiked: true
      })
    } else {
      console.warn('[Spotify] /v1/me/tracks?limit=1 failed: HTTP', likedRes.status)
    }
  } catch {
    /* ignore transient count error */
  }

  let nextUrl: string | null = 'https://api.spotify.com/v1/me/playlists?limit=50'
  while (nextUrl) {
    const r = await spotifyFetch(nextUrl, {}, 15000)
    if (!r.ok) {
      console.error('[Spotify] /v1/me/playlists failed: HTTP', r.status)
      break
    }
    const j = (await r.json()) as any
    for (const p of j.items ?? []) {
      if (!p?.id) continue
      out.push({
        id: String(p.id),
        title: String(p.name || 'Плейлист Spotify'),
        cover: p.images?.[0]?.url ?? '',
        count: Number(p.items?.total ?? p.tracks?.total ?? 0)
      })
    }
    nextUrl = typeof j.next === 'string' && j.next ? j.next : null
  }
  return out
}

function mapSpotifyTrack(t: any): Track | null {
  if (!t || typeof t !== 'object' || t.is_local === true) return null
  if (t.type && t.type !== 'track') return null
  if (!t.id || !t.name) return null
  const artists = (t.artists ?? [])
    .map((a: any) => a?.name)
    .filter(Boolean)
    .join(', ')
  const spId = String(t.id)
  return {
    id: `sp:${spId}`,
    title: String(t.name),
    artist: artists || 'Unknown Artist',
    album: t.album?.name ? String(t.album.name) : '',
    duration: Math.round(Number(t.duration_ms ?? 0) / 1000),
    cover: t.album?.images?.[0]?.url ?? '',
    genre: '',
    source: 'spotify',
    ref: spId,
    spotifyId: spId
  }
}

async function fetchSpotifyEmbedPlaylistTracks(playlistId: string): Promise<Track[]> {
  try {
    const r = await fetch(`https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(15000)
    })
    if (!r.ok) return []
    const html = await r.text()
    const nextMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
    if (!nextMatch) return []
    const parsed = JSON.parse(nextMatch[1]) as any
    const entity = parsed?.props?.pageProps?.state?.data?.entity
    const cover = entity?.coverArt?.sources?.[0]?.url ?? entity?.visualIdentity?.image?.[0]?.url ?? ''
    const list = entity?.trackList ?? []
    const tracks: Track[] = []
    for (const item of list) {
      if (!item?.title) continue
      const uriStr = String(item.uri || '')
      const spId = uriStr.includes(':') ? uriStr.split(':').pop() || '' : ''
      if (!spId) continue
      tracks.push({
        id: `sp:${spId}`,
        title: String(item.title),
        artist: String(item.subtitle || 'Unknown Artist'),
        album: '',
        duration: Math.round(Number(item.duration ?? 0) / 1000),
        cover,
        genre: '',
        source: 'spotify',
        ref: spId,
        spotifyId: spId
      })
    }
    return tracks
  } catch (e) {
    console.warn(`[Spotify] Embed fallback failed for playlist ${playlistId}:`, e)
    return []
  }
}

function parseIsoTimestampMs(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  const ms = Date.parse(raw)
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : undefined
}

function applySpotifyLikesToDb(tracks: Track[]): Track[] {
  if (!tracks.length) return []

  const alreadyLiked = new Set(
    (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
  )
  const seededRow = db().prepare("SELECT value FROM settings WHERE key='spotify_prefs_seeded'").get() as
    | { value: string }
    | undefined
  const alreadySeeded = seededRow?.value === '1'

  const baseNow = Date.now()
  const stamped = tracks.map((t, idx) => ({
    ...t,
    addedAt: t.addedAt && t.addedAt > 0 ? t.addedAt : baseNow - idx * 1000
  }))

  upsertTracks(stamped, { updateAddedAt: true })
  const markLiked = db().prepare('UPDATE tracks SET liked=1, added_at=? WHERE id=?')
  db().transaction((list: Track[]) => {
    for (let idx = 0; idx < list.length; idx++) {
      const t = list[idx]
      markLiked.run(t.addedAt ?? baseNow - idx * 1000, t.id)
      // Boost user_preferences (+5 per artist) for newly liked Spotify tracks (or on initial seed)
      if (!alreadyLiked.has(t.id) || !alreadySeeded) {
        const names = splitArtistNames(t.artist)
        for (const name of names) {
          addPreferenceWeight('artist', name, 5)
        }
      }
    }
    if (!alreadySeeded) {
      db()
        .prepare(
          "INSERT INTO settings(key,value) VALUES('spotify_prefs_seeded','1') ON CONFLICT(key) DO UPDATE SET value='1'"
        )
        .run()
    }
  })(stamped)

  return hydrateTracks(stamped)
}

export async function fetchSpotifyLikedTracks(syncToDb = true): Promise<Track[]> {
  const tracks: Track[] = []
  let nextUrl: string | null = 'https://api.spotify.com/v1/me/tracks?limit=50'
  let firstPageRaw: unknown = null
  const baseNow = Date.now()

  while (nextUrl) {
    const r = await spotifyFetch(nextUrl, {}, 15000)
    if (!r.ok) {
      console.error(`[Spotify] Liked tracks request failed (HTTP ${r.status})`)
      throw new Error(`Spotify API HTTP ${r.status}`)
    }
    const data = (await r.json()) as any
    if (firstPageRaw === null) firstPageRaw = data
    for (const item of data?.items ?? []) {
      if (!item || item.is_local === true) continue
      const rawTrack = item.track ?? item.item
      if (!rawTrack || rawTrack.is_local === true) continue
      const mapped = mapSpotifyTrack(rawTrack)
      if (mapped) {
        mapped.addedAt = parseIsoTimestampMs(item.added_at) ?? baseNow - tracks.length * 1000
        tracks.push(mapped)
      }
    }
    nextUrl = typeof data?.next === 'string' && data.next ? data.next : null
  }

  return syncToDb ? applySpotifyLikesToDb(tracks) : hydrateTracks(tracks)
}

export async function fetchAllSpotifyLikedTracks(): Promise<{ artist: string; title: string; album?: string }[]> {
  const tracks = await fetchSpotifyLikedTracks(true)
  return tracks.map((t) => ({ artist: t.artist, title: t.title, album: t.album || undefined }))
}

export async function fetchSpotifyPlaylistTracks(playlistId: string): Promise<Track[]> {
  if (playlistId === 'liked') {
    return fetchSpotifyLikedTracks(true)
  }

  const fetchPaginated = async (
    initialUrl: string
  ): Promise<{ ok: boolean; status: number; errBody: string; tracks: Track[]; firstRaw: unknown }> => {
    const tracks: Track[] = []
    let nextUrl: string | null = initialUrl
    let firstRaw: unknown = null
    const baseNow = Date.now()
    while (nextUrl) {
      const r = await spotifyFetch(nextUrl, {}, 15000)
      if (!r.ok) {
        const errBody = await r.text().catch(() => '')
        return { ok: false, status: r.status, errBody, tracks, firstRaw }
      }
      const data = (await r.json()) as any
      if (firstRaw === null) firstRaw = data
      for (const entry of data?.items ?? []) {
        if (!entry || entry.is_local === true) continue
        // Feb 2026 Spotify Web API renamed entry.track -> entry.item on /items endpoint
        const rawTrack = entry.item ?? entry.track
        if (!rawTrack || rawTrack.is_local === true) continue
        const mapped = mapSpotifyTrack(rawTrack)
        if (mapped) {
          mapped.addedAt = parseIsoTimestampMs(entry.added_at) ?? baseNow - tracks.length * 1000
          tracks.push(mapped)
        }
      }
      nextUrl = typeof data?.next === 'string' && data.next ? data.next : null
    }
    return { ok: true, status: 200, errBody: '', tracks, firstRaw }
  }

  // 1. Feb 2026 Spotify Web API primary endpoint: /v1/playlists/{id}/items?limit=100
  const encId = encodeURIComponent(playlistId)
  let res = await fetchPaginated(`https://api.spotify.com/v1/playlists/${encId}/items?limit=100`)

  // 2. Fallback to legacy /tracks endpoint only if /items returned 404 (older Extended Quota behavior)
  if (!res.ok && res.status === 404) {
    res = await fetchPaginated(`https://api.spotify.com/v1/playlists/${encId}/tracks?limit=100`)
  }

  // 3. Fallback for 403 on third-party/followed public playlists restricted in Development Mode
  if (!res.ok && res.status === 403) {
    const embedTracks = await fetchSpotifyEmbedPlaylistTracks(playlistId)
    if (embedTracks.length) return hydrateTracks(embedTracks)
    console.error(`[Spotify] Playlist ${playlistId} failed (HTTP 403)`)
    throw new Error(
      'Spotify API вернул 403 (в Development Mode доступны только ваши плейлисты или публичные плейлисты). Попробуйте перелогиниться в Spotify.'
    )
  }

  if (!res.ok) {
    console.error(`[Spotify] Playlist ${playlistId} failed (HTTP ${res.status})`)
    throw new Error(`Ошибка Spotify API (HTTP ${res.status})`)
  }

  return hydrateTracks(res.tracks)
}

export async function searchSpotifyTrackId(artist: string, title: string): Promise<string | null> {
  if (!getSpotifyStatus().connected) return null
  const cleanTitle = title.replace(/["']/g, ' ').replace(/\s+/g, ' ').trim()
  const cleanArtist = artist.replace(/["']/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleanTitle && !cleanArtist) return null

  const queryAndPick = async (q: string): Promise<string | null> => {
    try {
      const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=1`
      const r = await spotifyFetch(url, {}, 10000)
      if (!r.ok) {
        return null
      }
      const j = (await r.json()) as any
      const first = j?.tracks?.items?.[0]
      return first?.id ? String(first.id) : null
    } catch {
      return null
    }
  }

  // Primary query: explicit track + artist fields as required by Spotify Web API
  if (cleanTitle && cleanArtist) {
    const primaryArtist = splitArtistNames(cleanArtist)[0] || cleanArtist
    const exactId = await queryAndPick(`track:${cleanTitle} artist:${primaryArtist}`)
    if (exactId) return exactId
  }

  // Fallback query when title contains featuring / edition suffixes
  const fallbackQ = `${cleanTitle} ${cleanArtist}`.trim()
  return queryAndPick(fallbackQ)
}

/** Searches Spotify and returns top N tracks with real provider metadata (title, artist, cover, duration). */
export async function searchSpotifyTracks(artist: string, title: string, limit = 5): Promise<Track[]> {
  if (!getSpotifyStatus().connected) return []
  const cleanTitle = title.replace(/["']/g, ' ').replace(/\s+/g, ' ').trim()
  const cleanArtist = artist.replace(/["']/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleanTitle && !cleanArtist) return []
  const safeLimit = Math.max(1, Math.min(10, limit))

  const queryList = async (q: string): Promise<Track[]> => {
    try {
      const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=${safeLimit}`
      const r = await spotifyFetch(url, {}, 10000)
      if (!r.ok) return []
      const j = (await r.json()) as any
      const items: any[] = j?.tracks?.items ?? []
      return items
        .filter((it) => it && it.is_local !== true)
        .map((it) => mapSpotifyTrack(it))
        .filter((t): t is Track => Boolean(t))
    } catch {
      return []
    }
  }

  if (cleanTitle && cleanArtist) {
    const primaryArtist = splitArtistNames(cleanArtist)[0] || cleanArtist
    const exact = await queryList(`track:${cleanTitle} artist:${primaryArtist}`)
    if (exact.length) return exact
  }
  return queryList(`${cleanTitle} ${cleanArtist}`.trim())
}

async function mutateSpotifyLibraryIds(ids: string[], save: boolean): Promise<boolean> {
  if (!ids.length) return true
  const method = save ? 'PUT' : 'DELETE'
  let allOk = true

  // Process in chunks of 40 (Feb 2026 /v1/me/library URI limit)
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40)
    const uris = chunk.map((id) => `spotify:track:${id}`).join(',')
    try {
      // 1. Feb 2026 Spotify Web API unified endpoint: PUT/DELETE /v1/me/library?uris=...
      let res = await spotifyFetch(
        `https://api.spotify.com/v1/me/library?uris=${encodeURIComponent(uris)}`,
        { method },
        10000
      )
      // 2. Fallback to legacy /v1/me/tracks with JSON body if /me/library is unavailable
      if (!res.ok && (res.status === 404 || res.status === 405)) {
        res = await spotifyFetch(
          'https://api.spotify.com/v1/me/tracks',
          {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: chunk })
          },
          10000
        )
      }
      if (!res.ok) {
        allOk = false
        console.error(`[Spotify] ${method} library failed (HTTP ${res.status})`)
      }
      // Do NOT call res.json() — Spotify returns empty body with HTTP 200
    } catch {
      allOk = false
    }
  }
  return allOk
}

export async function syncSpotifyLike(track: Track, liked: boolean): Promise<boolean> {
  if (!getSpotifyStatus().connected) return false
  const spId =
    track.spotifyId ||
    (track.source === 'spotify' ? track.ref : null) ||
    (await searchSpotifyTrackId(track.artist, track.title))
  if (!spId) {
    console.warn(`[Spotify] Could not find track in Spotify for like sync: "${track.artist} - ${track.title}"`)
    return false
  }
  return mutateSpotifyLibraryIds([spId], liked)
}

export async function syncSpotifyLikeBatch(tracks: Track[]): Promise<void> {
  if (!getSpotifyStatus().connected || !tracks.length) return
  const ids: string[] = []
  for (const t of tracks) {
    const spId = t.spotifyId || (t.source === 'spotify' ? t.ref : null)
    if (spId && !ids.includes(spId)) ids.push(spId)
  }
  await mutateSpotifyLibraryIds(ids, true)
}

export async function createSpotifyPlaylistWithTracks(
  title: string,
  tracks: Track[],
  onProgress: (p: TransferProgress) => void
): Promise<TransferResult> {
  const total = tracks.length
  const uris: string[] = []
  let done = 0
  onProgress({ target: 'spotify', title, done: 0, total, matched: 0 })

  let cursor = 0
  const workers = Array.from({ length: Math.min(4, total) }, async () => {
    while (cursor < total) {
      const t = tracks[cursor++]
      try {
        const spId =
          t.spotifyId || (t.source === 'spotify' ? t.ref : await searchSpotifyTrackId(t.artist, t.title))
        if (spId) uris.push(`spotify:track:${spId}`)
      } catch {
        /* skip */
      }
      done++
      onProgress({ target: 'spotify', title, done, total, matched: uris.length })
    }
  })
  await Promise.all(workers)

  // Feb 2026 Spotify Web API: POST /v1/me/playlists replaces /v1/users/{id}/playlists
  const createRes = await spotifyFetch(
    'https://api.spotify.com/v1/me/playlists',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: title, description: 'Перенесено из Wave Player', public: false })
    },
    12000
  )
  if (!createRes.ok) {
    console.error(`[Spotify] POST /v1/me/playlists failed (HTTP ${createRes.status})`)
    throw new Error(`Не удалось создать плейлист в Spotify (HTTP ${createRes.status})`)
  }
  const created = (await createRes.json()) as any
  const plId = String(created.id)

  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100)
    // Feb 2026 Spotify Web API: POST /v1/playlists/{id}/items replaces /tracks
    let addRes = await spotifyFetch(
      `https://api.spotify.com/v1/playlists/${encodeURIComponent(plId)}/items`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris: chunk })
      },
      12000
    )
    if (!addRes.ok && addRes.status === 404) {
      addRes = await spotifyFetch(
        `https://api.spotify.com/v1/playlists/${encodeURIComponent(plId)}/tracks`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uris: chunk })
        },
        12000
      )
    }
    if (!addRes.ok) {
      console.error(`[Spotify] Add playlist items failed (HTTP ${addRes.status})`)
    }
  }

  onProgress({ target: 'spotify', title, done: total, total, matched: uris.length, finished: true })
  return { target: 'spotify', title, total, transferred: uris.length }
}

export async function fetchSpotifyWaveTracks(count: number, excludeIds: string[]): Promise<Track[]> {
  if (!getSpotifyStatus().connected || count <= 0) return []
  const skip = new Set(excludeIds)
  const pool: Track[] = []

  const add = (list: any[]): void => {
    for (const raw of list ?? []) {
      if (!raw || raw.is_local === true) continue
      const candidate = raw?.item ?? raw?.track ?? raw
      const t = mapSpotifyTrack(candidate)
      if (t && !skip.has(t.id)) {
        skip.add(t.id)
        pool.push(t)
      }
    }
  }

  // 1. Read top weighted artists from local SQLite user_preferences (includes +5 weights from Spotify likes!)
  const prefArtists = db()
    .prepare("SELECT key, weight FROM user_preferences WHERE kind='artist' AND weight>0 ORDER BY weight DESC LIMIT 20")
    .all() as { key: string; weight: number }[]

  const seedNames: string[] = []
  if (prefArtists.length) {
    const weightedPool = [...prefArtists]
    while (seedNames.length < 4 && weightedPool.length) {
      const totalW = weightedPool.reduce((s, a) => s + a.weight, 0)
      let r = Math.random() * totalW
      let pickIdx = 0
      for (let i = 0; i < weightedPool.length; i++) {
        r -= weightedPool[i].weight
        if (r <= 0) {
          pickIdx = i
          break
        }
      }
      seedNames.push(weightedPool[pickIdx].key)
      weightedPool.splice(pickIdx, 1)
    }
  }

  // 2. Search tracks by weighted artists (Feb 2026 API: /artists/{id}/top-tracks removed, /search max limit=10)
  for (const name of seedNames) {
    try {
      const trRes = await spotifyFetch(
        `https://api.spotify.com/v1/search?q=${encodeURIComponent(`artist:${name}`)}&type=track&limit=10`,
        {},
        10000
      )
      if (trRes.ok) add(((await trRes.json()) as any)?.tracks?.items ?? [])
    } catch {
      /* continue with remaining seeds */
    }
  }

  // 3. Supplement with user's saved library (/v1/me/tracks)
  if (pool.length < count) {
    try {
      const r = await spotifyFetch('https://api.spotify.com/v1/me/tracks?limit=50', {}, 10000)
      if (r.ok) add(((await r.json()) as any)?.items ?? [])
    } catch {
      /* ignore */
    }
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return hydrateTracks(pool.slice(0, count))
}

/** Fetches Spotify track recommendations matching similar artists for Track Radio when Spotify is connected. */
export async function fetchSpotifyTrackRadio(
  seedTrack: Track,
  relatedArtistNames: string[],
  limit = 12
): Promise<Track[]> {
  if (!getSpotifyStatus().connected || limit <= 0) return []
  const pool: Track[] = []
  const seen = new Set<string>([seedTrack.id])
  const targets = relatedArtistNames.filter(Boolean).slice(0, 4)
  if (!targets.length && seedTrack.artist) targets.push(seedTrack.artist)

  await Promise.all(
    targets.map(async (name) => {
      try {
        const res = await spotifyFetch(
          `https://api.spotify.com/v1/search?q=${encodeURIComponent(`artist:${name}`)}&type=track&limit=10`,
          {},
          9000
        )
        if (!res.ok) return
        const items: any[] = ((await res.json()) as any)?.tracks?.items ?? []
        for (const raw of items) {
          if (!raw || raw.is_local === true) continue
          const t = mapSpotifyTrack(raw)
          if (t && !seen.has(t.id)) {
            seen.add(t.id)
            pool.push(t)
          }
        }
      } catch {
        /* ignore single artist failure */
      }
    })
  )

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.length ? hydrateTracks(pool.slice(0, limit)) : []
}
