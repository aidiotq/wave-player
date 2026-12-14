import { app, BrowserWindow, safeStorage, session } from 'electron'
import { createHash } from 'crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type {
  AudioQuality,
  CloudIntegrationRecord,
  OfflineDownloadProgress,
  Track,
  TransferProgress,
  TransferResult,
  YandexPlaylistItem,
  YandexProfile,
  YandexStatus
} from '../shared/types'
import { db, getTrack, hydrateTracks, upsertTracks } from './db'
import { getAppIconPath } from './icon'
import { coversDir } from './scanner'
import { hasValidImageMagicBytes, isSafeHttpUrl, resolveSafeChildPath, sanitizeFileBase } from './security'

const YM_CLIENT_ID =
  (import.meta.env.MAIN_VITE_YANDEX_CLIENT_ID as string | undefined) ||
  process.env.MAIN_VITE_YANDEX_CLIENT_ID ||
  '23cabbbdc6cd418abb4b39c32c41195d'
const YM_OAUTH_URL = `https://oauth.yandex.ru/authorize?response_type=token&client_id=${YM_CLIENT_ID}`
const YM_API = 'https://api.music.yandex.net'
const YM_SALT = 'XGRlBW9FXlekgbPrRHuSiA'
const YM_PARTITION = 'persist:ym-oauth'
const YM_UA = 'Yandex-Music-API'
const YM_CLIENT_HDR = 'YandexMusicAndroid/24023621'

interface StoredYandexAuth {
  accessToken: string
  uid: number
  profile: YandexProfile
  updatedAt?: number
}

let auth: StoredYandexAuth | null = null
let statusListener: ((s: YandexStatus) => void) | null = null
let loginWin: BrowserWindow | null = null
let lastRotorTrackId: string | undefined

const streamCache = new Map<string, { url: string; exp: number }>()

function tokenFilePath(): string {
  return join(app.getPath('userData'), 'yandex-auth.bin')
}

function ymSession(): Electron.Session {
  return session.fromPartition(YM_PARTITION)
}

function emitStatus(): void {
  statusListener?.(getYandexStatus())
}

export function onYandexStatusChange(cb: (s: YandexStatus) => void): void {
  statusListener = cb
}

export function getYandexStatus(): YandexStatus {
  if (!auth) return { connected: false }
  return { connected: true, profile: auth.profile }
}

export function getYandexToken(): string | null {
  return auth?.accessToken ?? null
}

export function invalidateYandexUrl(id: string): void {
  const cleanRef = String(id || '').replace(/^ym:/i, '')
  for (const key of streamCache.keys()) {
    if (key.startsWith(`ym:${cleanRef}:`) || key.startsWith(`ym:${id}:`)) {
      streamCache.delete(key)
    }
  }
}

function saveAuth(next: StoredYandexAuth | null): void {
  const stamped = next ? { ...next, updatedAt: next.updatedAt && next.updatedAt > 0 ? next.updatedAt : Date.now() } : null
  auth = stamped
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
    } else {
      writeFileSync(fp, Buffer.concat([Buffer.from('RAW1'), Buffer.from(raw, 'utf-8')]))
    }
  } catch {
    /* ignore */
  }
  emitStatus()
}

function loadAuth(): StoredYandexAuth | null {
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
    const parsed = JSON.parse(jsonStr) as StoredYandexAuth
    if (parsed?.accessToken && parsed?.uid) return parsed
  } catch {
    /* ignore */
  }
  return null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function ymFetch(
  pathOrUrl: string,
  token: string,
  init: RequestInit = {},
  timeoutMs = 15000,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) throw Object.assign(new Error('Yandex request aborted'), { name: 'AbortError' })
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : YM_API + pathOrUrl
  const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)]
  if (externalSignal) signals.push(externalSignal)
  if (init.signal) signals.push(init.signal)
  return ymSession().fetch(url, {
    ...init,
    headers: {
      Authorization: `OAuth ${token}`,
      'User-Agent': YM_UA,
      'X-Yandex-Music-Client': YM_CLIENT_HDR,
      'Accept-Language': 'ru',
      ...(init.headers as Record<string, string> | undefined)
    },
    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
  })
}

async function ymJson(
  pathOrUrl: string,
  token: string,
  init: RequestInit = {},
  timeoutMs = 15000,
  externalSignal?: AbortSignal
): Promise<any> {
  const r = await ymFetch(pathOrUrl, token, init, timeoutMs, externalSignal)
  if (!r.ok) throw new Error(`Yandex Music API HTTP ${r.status}`)
  const data = (await r.json()) as any
  return data?.result ?? data
}

function mapCover(uri?: string): string {
  if (!uri) return ''
  const clean = uri.replace(/^https?:\/\//, '')
  return `https://${clean.replace('%%', '400x400')}`
}

export function mapYandexTrack(raw: any): Track | null {
  const t = raw?.track ?? raw
  if (!t?.id || !t?.title) return null
  const album = t.albums?.[0]
  const artists = (t.artists ?? [])
    .map((a: any) => a?.name)
    .filter(Boolean)
    .join(', ')
  return {
    id: `ym:${t.id}`,
    title: String(t.title),
    artist: artists || 'Неизвестный исполнитель',
    album: album?.title ? String(album.title) : '',
    albumId: album?.id ? Number(album.id) : undefined,
    duration: Math.round(Number(t.durationMs ?? 0) / 1000),
    cover: mapCover(t.coverUri || t.ogImage || album?.coverUri),
    genre: album?.genre ? String(album.genre) : '',
    source: 'yandex',
    ref: String(t.id)
  }
}

async function fetchAccount(token: string): Promise<{ uid: number; profile: YandexProfile }> {
  const res = await ymJson('/account/status', token)
  const acc = res?.account
  if (!acc?.uid) throw new Error('Не удалось получить профиль Яндекс ID')
  const uid = Number(acc.uid)
  const name = String(acc.displayName || acc.fullName || acc.login || `User ${uid}`)
  const avatar = `https://avatars.yandex.net/get-yapic/${uid}/islands-middle`
  return {
    uid,
    profile: {
      uid,
      login: String(acc.login ?? ''),
      name,
      avatar,
      plus: Boolean(res?.plus?.hasPlus)
    }
  }
}

export function initYandexAuth(): void {
  auth = loadAuth()
  if (auth) {
    // Refresh profile silently in background
    void fetchAccount(auth.accessToken)
      .then(({ uid, profile }) => {
        if (auth) saveAuth({ ...auth, uid, profile })
      })
      .catch(() => undefined)
  }
}

export function logoutYandex(): void {
  lastRotorTrackId = undefined
  streamCache.clear()
  if (loginWin && !loginWin.isDestroyed()) loginWin.close()
  loginWin = null
  saveAuth(null)
  void ymSession().clearStorageData({ storages: ['cookies'] }).catch(() => undefined)
}

export function getStoredYandexCredentials(): CloudIntegrationRecord | null {
  if (!auth) return null
  return {
    provider: 'yandex',
    accessToken: auth.accessToken,
    refreshToken: null,
    providerUserId: String(auth.uid),
    providerUsername: auth.profile.name || auth.profile.login,
    expiresAt: null,
    updatedAt: auth.updatedAt ?? null
  }
}

export async function restoreYandexCredentials(rec: CloudIntegrationRecord): Promise<YandexStatus> {
  const token = rec.accessToken?.trim()
  if (!token) return getYandexStatus()
  const restoredUpdatedAt = rec.updatedAt && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0 ? Math.round(rec.updatedAt) : Date.now()
  try {
    const { uid, profile } = await fetchAccount(token)
    saveAuth({ accessToken: token, uid, profile, updatedAt: restoredUpdatedAt })
  } catch {
    const uid = Number(rec.providerUserId || 0)
    if (uid > 0) {
      saveAuth({
        accessToken: token,
        uid,
        profile: {
          uid,
          login: rec.providerUsername || '',
          name: rec.providerUsername || `User ${uid}`
        },
        updatedAt: restoredUpdatedAt
      })
    }
  }
  return getYandexStatus()
}

function extractTokenFromUrl(urlStr: string): string | null {
  const m = urlStr.match(/(?:[#?&])access_token=([^&]+)/i)
  if (!m?.[1]) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

export async function loginYandex(parent: BrowserWindow | null): Promise<YandexStatus> {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.focus()
    throw new Error('Окно входа в Яндекс Музыку уже открыто')
  }

  const token = await new Promise<string>((resolve, reject) => {
    let settled = false
    const win = new BrowserWindow({
      width: 520,
      height: 700,
      parent: parent ?? undefined,
      modal: false,
      autoHideMenuBar: true,
      backgroundColor: '#121212',
      icon: getAppIconPath(),
      title: 'Вход через Яндекс ID — Wave',
      webPreferences: {
        partition: YM_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        devTools: false
      }
    })
    win.setMenuBarVisibility(false)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:') event.preventDefault()
      } catch {
        event.preventDefault()
      }
    })
    loginWin = win

    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      loginWin = null
      if (!win.isDestroyed()) win.close()
      fn()
    }

    const inspectUrl = (url: string): void => {
      const tok = extractTokenFromUrl(url)
      if (tok) {
        done(() => resolve(tok))
        return
      }
      if (/[#?&]error=/.test(url)) {
        const em = url.match(/[#?&]error=([^&]+)/)
        done(() => reject(new Error(`Авторизация Яндекс отменена: ${em?.[1] ?? 'error'}`)))
      }
    }

    win.webContents.on('will-redirect', (_e, url) => inspectUrl(url))
    win.webContents.on('did-redirect-navigation', (_e, url) => inspectUrl(url))
    win.webContents.on('did-navigate', (_e, url) => inspectUrl(url))
    win.webContents.on('did-navigate-in-page', (_e, url) => inspectUrl(url))
    win.on('closed', () => {
      if (!settled) done(() => reject(new Error('Окно входа Яндекс ID закрыто')))
    })

    win.loadURL(YM_OAUTH_URL).catch((err) => {
      if (!settled) {
        done(() => reject(new Error(`Не удалось открыть страницу входа Яндекс ID: ${err instanceof Error ? err.message : String(err)}`)))
      }
    })
  })

  const { uid, profile } = await fetchAccount(token)
  saveAuth({ accessToken: token, uid, profile })
  return getYandexStatus()
}

async function fetchTracksByIds(ids: string[], token: string): Promise<Track[]> {
  const out: Track[] = []
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150)
    const list = await ymJson('/tracks', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `track-ids=${encodeURIComponent(chunk.join(','))}`
    })
    for (const raw of Array.isArray(list) ? list : []) {
      const t = mapYandexTrack(raw)
      if (t) out.push(t)
    }
  }
  return out
}

function parseYandexTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw)
  }
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw)
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms)
  }
  return undefined
}

export async function fetchYandexLikes(syncToDb = true): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в Яндекс Музыку')
  const res = await ymJson(`/users/${auth.uid}/likes/tracks`, auth.accessToken)
  const entries: any[] = res?.library?.tracks ?? []
  const baseNow = Date.now()
  const tsByTrackId = new Map<string, number>()
  const ids: string[] = []
  entries.forEach((e, idx) => {
    if (!e?.id) return
    const key = e.albumId ? `${e.id}:${e.albumId}` : String(e.id)
    ids.push(key)
    const ts = parseYandexTimestampMs(e.timestamp) ?? baseNow - idx * 1000
    tsByTrackId.set(String(e.id), ts)
  })
  if (!ids.length) return []

  const rawTracks = await fetchTracksByIds(ids, auth.accessToken)
  const tracks = rawTracks.map((t, idx) => ({
    ...t,
    addedAt: tsByTrackId.get(String(t.ref)) ?? baseNow - idx * 1000
  }))
  if (syncToDb && tracks.length) {
    upsertTracks(tracks, { updateAddedAt: true })
    const mark = db().prepare('UPDATE tracks SET liked=1, added_at=? WHERE id=?')
    db().transaction((list: Track[]) => {
      list.forEach((t, idx) => mark.run(t.addedAt ?? baseNow - idx * 1000, t.id))
    })(tracks)
  }
  return hydrateTracks(tracks)
}

export async function listYandexPlaylists(): Promise<YandexPlaylistItem[]> {
  if (!auth) return []
  const list = await ymJson(`/users/${auth.uid}/playlists/list`, auth.accessToken)
  const out: YandexPlaylistItem[] = []

  // Also include "Мне нравится" count
  try {
    const likesRes = await ymJson(`/users/${auth.uid}/likes/tracks`, auth.accessToken)
    const count = Array.isArray(likesRes?.library?.tracks) ? likesRes.library.tracks.length : 0
    out.push({
      kind: 'likes',
      uid: auth.uid,
      title: 'Мне нравится (Яндекс)',
      cover: '',
      count,
      isLikes: true
    })
  } catch {
    /* ignore */
  }

  for (const p of Array.isArray(list) ? list : []) {
    if (p?.kind == null) continue
    const coverUri = p.ogImage || p.cover?.uri || p.cover?.itemsUri?.[0] || ''
    out.push({
      kind: Number(p.kind),
      uid: Number(p.uid ?? auth.uid),
      title: String(p.title || 'Плейлист Яндекс'),
      cover: mapCover(coverUri),
      count: Number(p.trackCount ?? 0)
    })
  }
  return out
}

export async function fetchYandexPlaylistTracks(uid: number, kind: number | 'likes'): Promise<Track[]> {
  if (!auth) throw new Error('Сначала войдите в Яндекс Музыку')
  if (kind === 'likes') return fetchYandexLikes(true)

  const res = await ymJson(`/users/${uid}/playlists/${kind}?rich-tracks=true`, auth.accessToken)
  const rawTracks: any[] = res?.tracks ?? []
  const out: Track[] = []
  const missingIds: string[] = []
  const tsByTrackId = new Map<string, number>()
  const baseNow = Date.now()
  rawTracks.forEach((entry, idx) => {
    const ts = parseYandexTimestampMs(entry?.timestamp) ?? baseNow - idx * 1000
    const mapped = mapYandexTrack(entry)
    if (mapped) {
      mapped.addedAt = ts
      out.push(mapped)
    } else if (entry?.id) {
      tsByTrackId.set(String(entry.id), ts)
      missingIds.push(entry.albumId ? `${entry.id}:${entry.albumId}` : String(entry.id))
    }
  })
  if (missingIds.length) {
    const extra = await fetchTracksByIds(missingIds, auth.accessToken)
    extra.forEach((t, idx) => {
      out.push({
        ...t,
        addedAt: tsByTrackId.get(String(t.ref)) ?? baseNow - (out.length + idx) * 1000
      })
    })
  }
  return hydrateTracks(out)
}

export async function syncYandexLike(trackId: string, liked: boolean): Promise<void> {
  if (!auth) return
  const path = liked
    ? `/users/${auth.uid}/likes/tracks/add-multiple`
    : `/users/${auth.uid}/likes/tracks/remove`
  await ymFetch(path, auth.accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `track-ids=${encodeURIComponent(trackId)}`
  }).catch(() => undefined)
}

export async function syncYandexLikeBatch(trackIds: string[]): Promise<void> {
  if (!auth || !trackIds.length) return
  for (let i = 0; i < trackIds.length; i += 100) {
    const chunk = trackIds.slice(i, i + 100)
    await ymFetch(`/users/${auth.uid}/likes/tracks/add-multiple`, auth.accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `track-ids=${encodeURIComponent(chunk.join(','))}`
    }).catch(() => undefined)
  }
}

export async function fetchYandexWaveTracks(excludeIds: string[]): Promise<Track[]> {
  if (!auth) return []
  const qs = lastRotorTrackId ? `?queue=${encodeURIComponent(lastRotorTrackId)}` : ''
  const res = await ymJson(`/rotor/station/user:onyourwave/tracks${qs}`, auth.accessToken)
  const skip = new Set(excludeIds)
  const out: Track[] = []
  for (const item of res?.sequence ?? []) {
    const t = mapYandexTrack(item?.track ?? item)
    if (t && !skip.has(t.id)) {
      skip.add(t.id)
      out.push(t)
      lastRotorTrackId = t.ref
    }
  }
  return hydrateTracks(out)
}

/** Fetches Yandex Music similar tracks / track-seeded rotor station when user is signed into Yandex Music. */
export async function fetchYandexTrackRadio(seedTrack: Track, limit = 14): Promise<Track[]> {
  if (!auth) return []
  let ymTrackId = seedTrack.source === 'yandex' ? seedTrack.ref : ''
  if (!ymTrackId) {
    const found = await searchYandexTrack(seedTrack.artist, seedTrack.title).catch(() => null)
    ymTrackId = found?.id ?? ''
  }
  if (!ymTrackId) return []

  const out: Track[] = []
  const seen = new Set<string>([`ym:${ymTrackId}`])

  const pushRaw = (raw: any): void => {
    const t = mapYandexTrack(raw)
    if (t && !seen.has(t.id)) {
      seen.add(t.id)
      out.push(t)
    }
  }

  // 1. Direct Yandex Music /tracks/{id}/similar endpoint
  try {
    const sim = await ymJson(`/tracks/${encodeURIComponent(ymTrackId)}/similar`, auth.accessToken)
    for (const item of sim?.similarTracks ?? []) {
      pushRaw(item)
      if (out.length >= limit) break
    }
  } catch {
    /* fall through to track rotor */
  }

  // 2. Track-seeded Rotor station (/rotor/station/track:{id}/tracks)
  if (out.length < limit) {
    try {
      const rotor = await ymJson(`/rotor/station/track:${encodeURIComponent(ymTrackId)}/tracks`, auth.accessToken)
      for (const item of rotor?.sequence ?? []) {
        pushRaw(item?.track ?? item)
        if (out.length >= limit) break
      }
    } catch {
      /* ignore */
    }
  }

  return out.length ? hydrateTracks(out.slice(0, limit)) : []
}

export async function resolveYandexStreamUrl(
  trackId: string,
  quality: AudioQuality = '320',
  forceFresh = false,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) throw Object.assign(new Error('Yandex resolve aborted'), { name: 'AbortError' })
  const cacheKey = `ym:${trackId}:${quality}`
  if (!forceFresh) {
    const hit = streamCache.get(cacheKey)
    if (hit && hit.exp > Date.now()) return hit.url
  } else {
    streamCache.delete(cacheKey)
  }
  if (!auth) throw new Error('Войдите в Яндекс Музыку для воспроизведения этого трека')

  const infos = (await ymJson(
    `/tracks/${encodeURIComponent(trackId)}/download-info`,
    auth.accessToken,
    {},
    8000,
    signal
  )) as any[]
  if (!Array.isArray(infos) || !infos.length) throw new Error('UNAVAILABLE')

  // Reject preview-only tracks as unavailable so Anti-block fallback kicks in
  const full = infos.filter((i) => !i.preview)
  if (!full.length) throw new Error('UNAVAILABLE')

  const mp3s = full.filter((i) => i.codec === 'mp3')
  const chosenPool = mp3s.length ? mp3s : full
  let best: any
  if (quality === '192') {
    const mid = chosenPool
      .filter((i) => Number(i.bitrateInKbps ?? 0) <= 192)
      .sort((a, b) => Number(b.bitrateInKbps ?? 0) - Number(a.bitrateInKbps ?? 0))
    best = mid[0] ?? chosenPool.sort((a, b) => Number(a.bitrateInKbps ?? 0) - Number(b.bitrateInKbps ?? 0))[0]
  } else {
    chosenPool.sort((a, b) => Number(b.bitrateInKbps ?? 0) - Number(a.bitrateInKbps ?? 0))
    best = chosenPool[0]
  }
  if (!best?.downloadInfoUrl) throw new Error('UNAVAILABLE')

  const xmlRes = await ymFetch(String(best.downloadInfoUrl), auth.accessToken, {}, 8000, signal)
  if (!xmlRes.ok) throw new Error(`XML download-info HTTP ${xmlRes.status}`)
  const xml = await xmlRes.text()

  const tag = (name: string): string => xml.match(new RegExp(`<${name}>([^<]+)</${name}>`))?.[1]?.trim() ?? ''
  const host = tag('host')
  const path = tag('path')
  const ts = tag('ts')
  const s = tag('s')
  if (!host || !path || !ts || !s) throw new Error('Некорректный XML download-info Яндекс Музыки')

  const sign = createHash('md5')
    .update(YM_SALT + path.slice(1) + s)
    .digest('hex')
  const codec = best.codec === 'aac' ? 'aac' : 'mp3'
  const directUrl = `https://${host}/get-${codec}/${sign}/${ts}${path}`
  streamCache.set(cacheKey, { url: directUrl, exp: Date.now() + 45 * 60 * 1000 })
  return directUrl
}

async function cacheTrackCover(t: Track): Promise<string> {
  if (!t.cover || t.cover.startsWith('wave://')) return t.cover
  if (!isSafeHttpUrl(t.cover)) return t.cover
  try {
    const safe = sanitizeFileBase(t.id, 'cover')
    const name = `${safe}.jpg`
    const dest = resolveSafeChildPath(coversDir(), name)
    if (!dest) return t.cover
    if (!existsSync(dest)) {
      const r = await ymSession().fetch(t.cover, { signal: AbortSignal.timeout(15_000) })
      if (r.ok && r.body) {
        const tmpDest = `${dest}.${Date.now()}.tmp`
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await pipeline(Readable.fromWeb(r.body as any), createWriteStream(tmpDest))
          if (!hasValidImageMagicBytes(tmpDest, false)) {
            if (existsSync(tmpDest)) unlinkSync(tmpDest)
            return t.cover
          }
          renameSync(tmpDest, dest)
        } catch {
          try {
            if (existsSync(tmpDest)) unlinkSync(tmpDest)
          } catch {
            /* ignore */
          }
          return t.cover
        }
      }
    }
    if (existsSync(dest)) return `wave://cover/${name}`
  } catch {
    /* keep original cover url */
  }
  return t.cover
}

export async function downloadYandexTrackToFile(
  trackRef: string,
  quality: AudioQuality,
  destDir: string,
  safeBase: string
): Promise<string | null> {
  if (!auth) return null
  const url = await resolveYandexStreamUrl(trackRef, quality)
  if (!isSafeHttpUrl(url, { httpsOnly: true })) return null
  if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true })
  const ext = url.includes('/get-aac/') ? 'm4a' : 'mp3'
  const dest = resolveSafeChildPath(destDir, `${sanitizeFileBase(safeBase, 'ym_track')}.${ext}`)
  if (!dest) return null
  const r = await ymSession().fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!r.ok || !r.body) return null
  const tmpDest = `${dest}.${Date.now()}.tmp`
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await pipeline(Readable.fromWeb(r.body as any), createWriteStream(tmpDest))
    renameSync(tmpDest, dest)
  } catch (err) {
    try {
      if (existsSync(tmpDest)) unlinkSync(tmpDest)
    } catch {
      /* ignore */
    }
    throw err
  }
  return existsSync(dest) ? dest : null
}

export async function downloadYandexToCache(t: Track, quality: AudioQuality = '320'): Promise<boolean> {
  upsertTracks([t])
  const dir = join(app.getPath('userData'), 'offline_cache')
  const safe = t.id.replace(/[^\w-]/g, '_')
  const dest = await downloadYandexTrackToFile(t.ref, quality, dir, safe)
  if (!dest) return false
  const localCover = await cacheTrackCover(t)
  db().prepare('UPDATE tracks SET cached_path=?, cover=? WHERE id=?').run(dest, localCover, t.id)
  return true
}

export async function fetchYandexStreamResponse(
  trackId: string,
  rangeHeader: string,
  quality: AudioQuality = '320',
  forceFresh = false,
  signal?: AbortSignal
): Promise<Response> {
  const url = await resolveYandexStreamUrl(trackId, quality, forceFresh, signal)
  if (!isSafeHttpUrl(url, { httpsOnly: true })) {
    throw new Error('Blocked unsafe Yandex stream URL')
  }
  const signals: AbortSignal[] = [AbortSignal.timeout(20000)]
  if (signal) signals.push(signal)
  return ymSession().fetch(url, {
    headers: { Range: rangeHeader },
    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
  })
}

export async function searchYandexTrack(
  artist: string,
  title: string
): Promise<{ id: string; albumId?: number } | null> {
  if (!auth) return null
  const q = `${artist} ${title}`.trim()
  if (!q) return null
  try {
    const res = await ymJson(
      `/search?text=${encodeURIComponent(q)}&type=track&page=0&nocorrect=false`,
      auth.accessToken
    )
    const list: any[] = res?.tracks?.results ?? []
    const avail = list.find((t) => t?.id && t.available !== false)
    if (!avail) return null
    return {
      id: String(avail.id),
      albumId: avail.albums?.[0]?.id ? Number(avail.albums[0].id) : undefined
    }
  } catch {
    return null
  }
}

/** Searches Yandex Music and returns top N available tracks with real provider metadata (title, artist, cover, duration). */
export async function searchYandexTracks(
  artist: string,
  title: string,
  limit = 5,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!auth || signal?.aborted) return []
  const q = `${artist} ${title}`.trim()
  if (!q) return []
  try {
    const res = await ymJson(
      `/search?text=${encodeURIComponent(q)}&type=track&page=0&nocorrect=false`,
      auth.accessToken,
      {},
      6000,
      signal
    )
    const list: any[] = res?.tracks?.results ?? []
    const out: Track[] = []
    for (const raw of list) {
      if (!raw?.id || raw.available === false) continue
      const mapped = mapYandexTrack(raw)
      if (mapped) out.push(mapped)
      if (out.length >= limit) break
    }
    return out
  } catch {
    return []
  }
}

export async function createYandexPlaylistWithTracks(
  title: string,
  tracks: Track[],
  onProgress: (p: TransferProgress) => void
): Promise<TransferResult> {
  if (!auth) throw new Error('Сначала войдите в Яндекс Музыку')
  const total = tracks.length
  const orderedFound: ({ id: string; albumId?: number } | null)[] = new Array(total).fill(null)
  let done = 0
  let matchedCount = 0
  onProgress({ target: 'yandex', title, done: 0, total, matched: 0 })

  let cursor = 0
  const workers = Array.from({ length: Math.min(4, total) }, async () => {
    while (cursor < total) {
      const idx = cursor++
      const t = tracks[idx]
      try {
        if (t.source === 'yandex') {
          orderedFound[idx] = { id: t.ref, albumId: t.albumId }
          matchedCount++
        } else {
          const hit = await searchYandexTrack(t.artist, t.title)
          if (hit) {
            orderedFound[idx] = hit
            matchedCount++
          }
        }
      } catch {
        /* skip */
      }
      done++
      onProgress({ target: 'yandex', title, done, total, matched: matchedCount })
    }
  })
  await Promise.all(workers)

  const found: { id: string; albumId?: number }[] = []
  const seenFound = new Set<string>()
  for (const item of orderedFound) {
    if (item && !seenFound.has(item.id)) {
      seenFound.add(item.id)
      found.push(item)
    }
  }

  const created = await ymJson(`/users/${auth.uid}/playlists/create`, auth.accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title, visibility: 'private' }).toString()
  })
  const kind = created?.kind
  let revision = Number(created?.revision ?? 1)
  if (kind == null) throw new Error('Не удалось создать плейлист в Яндекс Музыке')

  for (let i = 0; i < found.length; i += 50) {
    const chunk = found.slice(i, i + 50).map((f) => (f.albumId ? { id: f.id, albumId: f.albumId } : { id: f.id }))
    const diff = JSON.stringify([{ op: 'insert', at: i, tracks: chunk }])
    const chRes = await ymJson(`/users/${auth.uid}/playlists/${kind}/change`, auth.accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ kind: String(kind), revision: String(revision), diff }).toString()
    })
    if (chRes?.revision != null) revision = Number(chRes.revision)
  }

  onProgress({ target: 'yandex', title, done: total, total, matched: found.length, finished: true })
  return { target: 'yandex', title, total, transferred: found.length }
}

let cancelBatch = false

export function cancelOfflineBatch(): void {
  cancelBatch = true
}

export async function downloadTracksOfflineBatch(
  tracks: Track[],
  title: string,
  quality: AudioQuality,
  fallbackDownloader: (t: Track) => Promise<boolean>,
  onProgress: (p: OfflineDownloadProgress) => void
): Promise<OfflineDownloadProgress> {
  cancelBatch = false
  upsertTracks(tracks)
  const total = tracks.length
  let done = 0
  let failed = 0
  onProgress({ title, done: 0, total, failed: 0 })

  for (const t of tracks) {
    if (cancelBatch) {
      const state: OfflineDownloadProgress = { title, done, total, failed, finished: true, cancelled: true }
      onProgress(state)
      return state
    }
    onProgress({ title, done, total, failed, currentTrack: `${t.artist} — ${t.title}` })
    const saved = getTrack(t.id)
    if (t.source === 'local' || (saved?.cachedPath && existsSync(saved.cachedPath))) {
      done++
      onProgress({ title, done, total, failed, currentTrack: `${t.artist} — ${t.title}` })
      continue
    }
    let ok = false
    if (t.source === 'yandex' && auth) {
      try {
        ok = await downloadYandexToCache(t, quality)
      } catch {
        ok = false
      }
    }
    if (!ok) {
      try {
        ok = await fallbackDownloader(t)
        if (ok) {
          const localCover = await cacheTrackCover(t)
          db().prepare('UPDATE tracks SET cover=? WHERE id=?').run(localCover, t.id)
        }
      } catch {
        ok = false
      }
    }
    if (!ok) failed++
    done++
    onProgress({ title, done, total, failed, currentTrack: `${t.artist} — ${t.title}` })
  }

  const finalState: OfflineDownloadProgress = { title, done, total, failed, finished: true }
  onProgress(finalState)
  return finalState
}
