import { app, safeStorage, shell } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import http from 'http'
import { join } from 'path'
import type {
  SpotifyPlaylistItem,
  SpotifyProfile,
  SpotifyStatus,
  Track,
  TransferProgress,
  TransferResult
} from '../shared/types'
import { hydrateTracks } from './db'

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

function callbackHtml(ok: boolean, message: string): string {
  const accent = ok ? '#1ed760' : '#f43f5e'
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>Wave Player — Spotify</title>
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
    <p>${message}</p>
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

      if (err) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(callbackHtml(false, `Spotify отклонил запрос (${err}). Закройте вкладку и попробуйте снова.`))
        done(() => reject(new Error(`Авторизация Spotify отменена: ${err}`)))
        return
      }
      if (!gotCode || gotState !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(callbackHtml(false, 'Неверный state или отсутствует code. Попробуйте войти ещё раз.'))
        done(() => reject(new Error('Некорректный ответ OAuth callback (state/code)')))
        return
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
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
      void shell.openExternal(authUrl.toString())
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

export async function listUserSpotifyPlaylists(): Promise<SpotifyPlaylistItem[]> {
  const token = await getSpotifyAccessToken()
  if (!token) throw new Error('Сначала войдите в аккаунт Spotify')

  const headers = { Authorization: `Bearer ${token}` }
  const out: SpotifyPlaylistItem[] = []

  // Prepend "Liked Songs" virtual playlist with real count
  try {
    const likedRes = await fetch('https://api.spotify.com/v1/me/tracks?limit=1', {
      headers,
      signal: AbortSignal.timeout(10000)
    })
    if (likedRes.ok) {
      const likedJson = (await likedRes.json()) as any
      out.push({
        id: 'liked',
        title: 'Любимые треки Spotify',
        cover: '',
        count: Number(likedJson.total ?? 0),
        isLiked: true
      })
    }
  } catch {
    /* ignore */
  }

  let nextUrl: string | null = 'https://api.spotify.com/v1/me/playlists?limit=50'
  while (nextUrl) {
    const r = await fetch(nextUrl, { headers, signal: AbortSignal.timeout(15000) })
    if (!r.ok) break
    const j = (await r.json()) as any
    for (const p of j.items ?? []) {
      if (!p?.id) continue
      out.push({
        id: String(p.id),
        title: String(p.name || 'Плейлист Spotify'),
        cover: p.images?.[0]?.url ?? '',
        count: Number(p.tracks?.total ?? 0)
      })
    }
    nextUrl = typeof j.next === 'string' && j.next ? j.next : null
  }
  return out
}

export async function fetchAllSpotifyLikedTracks(): Promise<{ artist: string; title: string; album?: string }[]> {
  const token = await getSpotifyAccessToken()
  if (!token) throw new Error('Сначала войдите в аккаунт Spotify')

  const headers = { Authorization: `Bearer ${token}` }
  const items: { artist: string; title: string; album?: string }[] = []
  let nextUrl: string | null = 'https://api.spotify.com/v1/me/tracks?limit=50'
  while (nextUrl) {
    const r = await fetch(nextUrl, { headers, signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(`Spotify API HTTP ${r.status}`)
    const j = (await r.json()) as any
    for (const entry of j.items ?? []) {
      const t = entry?.track
      if (!t?.name) continue
      const artist = (t.artists ?? [])
        .map((a: any) => a?.name)
        .filter(Boolean)
        .join(', ')
      items.push({ artist, title: String(t.name), album: t.album?.name })
    }
    nextUrl = typeof j.next === 'string' && j.next ? j.next : null
  }
  return items
}

function mapSpotifyTrack(t: any): Track | null {
  if (!t?.id || !t?.name) return null
  const artists = (t.artists ?? [])
    .map((a: any) => a?.name)
    .filter(Boolean)
    .join(', ')
  return {
    id: `sp:${t.id}`,
    title: String(t.name),
    artist: artists || 'Unknown Artist',
    album: t.album?.name ? String(t.album.name) : '',
    duration: Math.round(Number(t.duration_ms ?? 0) / 1000),
    cover: t.album?.images?.[0]?.url ?? '',
    genre: '',
    source: 'spotify',
    ref: String(t.id)
  }
}

export async function searchSpotifyTrackId(artist: string, title: string): Promise<string | null> {
  const token = await getSpotifyAccessToken()
  if (!token) return null
  const q = `${artist} ${title}`.trim()
  if (!q) return null
  try {
    const r = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=3`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    })
    if (!r.ok) return null
    const j = (await r.json()) as any
    const first = j?.tracks?.items?.[0]
    return first?.id ? String(first.id) : null
  } catch {
    return null
  }
}

export async function syncSpotifyLike(track: Track, liked: boolean): Promise<void> {
  const token = await getSpotifyAccessToken()
  if (!token) return
  const spId = track.source === 'spotify' ? track.ref : await searchSpotifyTrackId(track.artist, track.title)
  if (!spId) return
  await fetch(`https://api.spotify.com/v1/me/tracks?ids=${encodeURIComponent(spId)}`, {
    method: liked ? 'PUT' : 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000)
  }).catch(() => undefined)
}

export async function createSpotifyPlaylistWithTracks(
  title: string,
  tracks: Track[],
  onProgress: (p: TransferProgress) => void
): Promise<TransferResult> {
  const token = await getSpotifyAccessToken()
  if (!token) throw new Error('Сначала войдите в аккаунт Spotify')
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  const meRes = await fetch('https://api.spotify.com/v1/me', { headers, signal: AbortSignal.timeout(10000) })
  if (!meRes.ok) throw new Error(`Spotify /me HTTP ${meRes.status}`)
  const me = (await meRes.json()) as any
  if (!me?.id) throw new Error('Не удалось получить ID профиля Spotify')

  const total = tracks.length
  const uris: string[] = []
  let done = 0
  onProgress({ target: 'spotify', title, done: 0, total, matched: 0 })

  let cursor = 0
  const workers = Array.from({ length: Math.min(4, total) }, async () => {
    while (cursor < total) {
      const t = tracks[cursor++]
      try {
        const spId = t.source === 'spotify' ? t.ref : await searchSpotifyTrackId(t.artist, t.title)
        if (spId) uris.push(`spotify:track:${spId}`)
      } catch {
        /* skip */
      }
      done++
      onProgress({ target: 'spotify', title, done, total, matched: uris.length })
    }
  })
  await Promise.all(workers)

  const createRes = await fetch(`https://api.spotify.com/v1/users/${encodeURIComponent(me.id)}/playlists`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: title, description: 'Перенесено из Wave Player', public: false }),
    signal: AbortSignal.timeout(12000)
  })
  if (!createRes.ok) throw new Error(`Не удалось создать плейлист в Spotify (HTTP ${createRes.status})`)
  const created = (await createRes.json()) as any
  const plId = String(created.id)

  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100)
    await fetch(`https://api.spotify.com/v1/playlists/${encodeURIComponent(plId)}/tracks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ uris: chunk }),
      signal: AbortSignal.timeout(12000)
    })
  }

  onProgress({ target: 'spotify', title, done: total, total, matched: uris.length, finished: true })
  return { target: 'spotify', title, total, transferred: uris.length }
}

export async function fetchSpotifyWaveTracks(count: number, excludeIds: string[]): Promise<Track[]> {
  const token = await getSpotifyAccessToken()
  if (!token || count <= 0) return []
  const headers = { Authorization: `Bearer ${token}` }
  const skip = new Set(excludeIds)
  const pool: Track[] = []

  const add = (list: any[]): void => {
    for (const raw of list ?? []) {
      const t = mapSpotifyTrack(raw?.track ?? raw)
      if (t && !skip.has(t.id)) {
        skip.add(t.id)
        pool.push(t)
      }
    }
  }

  // 1. Try top artists -> recommendations (with graceful fallback to top tracks + artist top tracks)
  try {
    const [topArtistsRes, topTracksRes] = await Promise.all([
      fetch('https://api.spotify.com/v1/me/top/artists?limit=10', { headers, signal: AbortSignal.timeout(10000) }),
      fetch('https://api.spotify.com/v1/me/top/tracks?limit=20', { headers, signal: AbortSignal.timeout(10000) })
    ])
    const topArtists = topArtistsRes.ok ? ((await topArtistsRes.json()) as any)?.items ?? [] : []
    const topTracks = topTracksRes.ok ? ((await topTracksRes.json()) as any)?.items ?? [] : []

    if (topArtists.length) {
      const seeds = topArtists
        .slice(0, 5)
        .map((a: any) => a.id)
        .filter(Boolean)
        .join(',')
      const recRes = await fetch(
        `https://api.spotify.com/v1/recommendations?limit=${Math.max(12, count * 2)}&seed_artists=${encodeURIComponent(seeds)}`,
        { headers, signal: AbortSignal.timeout(10000) }
      )
      if (recRes.ok) add(((await recRes.json()) as any)?.tracks ?? [])

      // Supplement with random top artists' top-tracks
      if (pool.length < count) {
        const picked = topArtists.sort(() => Math.random() - 0.5).slice(0, 3)
        for (const a of picked) {
          const atRes = await fetch(`https://api.spotify.com/v1/artists/${a.id}/top-tracks`, {
            headers,
            signal: AbortSignal.timeout(10000)
          })
          if (atRes.ok) add(((await atRes.json()) as any)?.tracks ?? [])
        }
      }
    }
    if (pool.length < count && topTracks.length) add(topTracks)
  } catch {
    /* ignore */
  }

  // 2. Fallback to user's saved library
  if (pool.length < count) {
    try {
      const r = await fetch('https://api.spotify.com/v1/me/tracks?limit=30', {
        headers,
        signal: AbortSignal.timeout(10000)
      })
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
