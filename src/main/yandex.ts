import { BrowserWindow, session } from 'electron'
import type { ImportProgress } from '../shared/types'
import { getAppIconPath } from './icon'
import { isSafeHttpUrl } from './security'
import { getYandexToken } from './yandexAuth'

const YM_ALLOWED_HOSTS = [
  'music.yandex.ru',
  'music.yandex.by',
  'music.yandex.kz',
  'music.yandex.uz',
  'music.yandex.com'
] as const

export interface YandexRawItem {
  artist: string
  title: string
  album?: string
  addedAt?: number
}

interface YandexTarget {
  tld: string
  owner?: string
  kind?: string
  uuid?: string
  albumId?: string
  pageUrl: string
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

export function isYandexInput(input: string): boolean {
  return /music\.yandex\.(?:ru|by|kz|uz|com)/i.test(input)
}

/**
 * Extracts Yandex Music target identifiers from a plain URL or an <iframe> HTML snippet.
 */
export function parseYandexTarget(input: string): YandexTarget | null {
  const tldMatch = input.match(/music\.yandex\.(ru|by|kz|uz|com)/i)
  const tld = tldMatch?.[1]?.toLowerCase() ?? 'ru'

  // Check iframe playlist: music.yandex.ru/iframe/playlist/<owner>/<kind>
  const iframePl = input.match(/music\.yandex\.[a-z]+\/iframe\/playlist\/([^/?#"'\s]+)\/(\d+)/i)
  // Check classic playlist: music.yandex.ru/users/<owner>/playlists/<kind>
  const userPl = input.match(/music\.yandex\.[a-z]+\/users\/([^/?#"'\s]+)\/playlists\/(\d+)/i)
  // Check UUID playlist: music.yandex.ru/playlists/<uuid>
  const uuidPl = input.match(/music\.yandex\.[a-z]+\/playlists\/([A-Za-z0-9._-]+)/i)
  // Check album: music.yandex.ru/album/<id> or /iframe/album/<id>
  const albumM = input.match(/music\.yandex\.[a-z]+\/(?:iframe\/)?album\/(\d+)/i)

  const owner = iframePl?.[1] ?? userPl?.[1]
  const kind = iframePl?.[2] ?? userPl?.[2]
  const uuid = uuidPl?.[1]
  const albumId = albumM?.[1]

  if (owner && kind) {
    return {
      tld,
      owner,
      kind,
      uuid,
      pageUrl: `https://music.yandex.${tld}/iframe/playlist/${encodeURIComponent(owner)}/${kind}`
    }
  }
  if (uuid) {
    return {
      tld,
      uuid,
      pageUrl: `https://music.yandex.${tld}/playlists/${encodeURIComponent(uuid)}`
    }
  }
  if (albumId) {
    return {
      tld,
      albumId,
      pageUrl: `https://music.yandex.${tld}/iframe/album/${albumId}`
    }
  }
  const urlMatch = input.match(/https?:\/\/music\.yandex\.[a-z]+[^\s"'<>]+/i)
  if (urlMatch) {
    return { tld, pageUrl: urlMatch[0] }
  }
  return null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function extractItemsFromTrackArray(list: any[], fallbackAlbum?: string): YandexRawItem[] {
  const out: YandexRawItem[] = []
  for (const entry of list ?? []) {
    const t = entry?.track ?? entry
    if (!t?.title) continue
    const artist = (t.artists ?? [])
      .map((a: any) => a?.name)
      .filter(Boolean)
      .join(', ')
    const album = t.albums?.[0]?.title ?? fallbackAlbum
    out.push({ artist, title: String(t.title), album })
  }
  return out
}

async function fetchJsonWithSession(
  ses: Electron.Session,
  url: string,
  init: RequestInit = {}
): Promise<any | null> {
  try {
    const token = getYandexToken()
    const authHeaders: Record<string, string> = token
      ? { Authorization: `OAuth ${token}`, 'X-Yandex-Music-Client': 'YandexMusicAndroid/24023621' }
      : {}
    const r = await ses.fetch(url, {
      ...init,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
        Referer: 'https://music.yandex.ru/',
        Origin: 'https://music.yandex.ru',
        ...authHeaders,
        ...(init.headers as Record<string, string> | undefined)
      }
    })
    if (!r.ok) return null
    const txt = await r.text()
    if (!txt.trim().startsWith('{') && !txt.trim().startsWith('[')) return null
    return JSON.parse(txt)
  } catch {
    return null
  }
}

async function fetchMissingTracksByIds(
  ses: Electron.Session,
  tld: string,
  ids: string[]
): Promise<YandexRawItem[]> {
  const out: YandexRawItem[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    // 1. Official API batch POST /tracks
    const apiData = await fetchJsonWithSession(ses, `https://api.music.yandex.${tld}/tracks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `track-ids=${encodeURIComponent(chunk.join(','))}`
    })
    const apiList = Array.isArray(apiData?.result) ? apiData.result : Array.isArray(apiData) ? apiData : null
    if (apiList?.length) {
      out.push(...extractItemsFromTrackArray(apiList))
      continue
    }
    // 2. Fallback web handler track-entries.jsx
    const webData = await fetchJsonWithSession(
      ses,
      `https://music.yandex.${tld}/handlers/track-entries.jsx?entries=${encodeURIComponent(chunk.join(','))}&lang=ru`
    )
    if (Array.isArray(webData) && webData.length) {
      out.push(...extractItemsFromTrackArray(webData))
    }
  }
  return out
}

async function parsePlaylistJsonPayload(
  ses: Electron.Session,
  tld: string,
  data: any
): Promise<{ title: string; items: YandexRawItem[] } | null> {
  const pl = data?.result ?? data?.playlist ?? (data?.tracks || data?.volumes ? data : null)
  if (!pl) return null

  if (Array.isArray(pl.volumes)) {
    const title = String(pl.title || 'Альбом Яндекс Музыки')
    const items: YandexRawItem[] = []
    for (const vol of pl.volumes) items.push(...extractItemsFromTrackArray(vol, title))
    return items.length ? { title, items } : null
  }

  if (!Array.isArray(pl.tracks) && !Array.isArray(pl.trackIds)) return null

  const title = String(pl.title || 'Плейлист Яндекс Музыки')
  const rawTracks: any[] = pl.tracks ?? []
  const items: YandexRawItem[] = []
  const seenIds = new Set<string>()
  const missingIds: string[] = []

  for (const tr of rawTracks) {
    const t = tr?.track ?? tr
    const rawTs = tr?.timestamp ?? t?.timestamp
    const parsedTs =
      typeof rawTs === 'string' && rawTs.trim()
        ? Date.parse(rawTs)
        : typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0
          ? rawTs < 1e12
            ? rawTs * 1000
            : rawTs
          : NaN
    const addedAt = Number.isFinite(parsedTs) && parsedTs > 0 ? Math.round(parsedTs) : undefined
    if (t?.title) {
      if (t.id) seenIds.add(String(t.id))
      const artist = (t.artists ?? [])
        .map((a: any) => a?.name)
        .filter(Boolean)
        .join(', ')
      items.push({ artist, title: String(t.title), album: t.albums?.[0]?.title, addedAt })
    } else if (tr?.id) {
      const key = tr.albumId ? `${tr.id}:${tr.albumId}` : String(tr.id)
      if (!seenIds.has(String(tr.id))) {
        seenIds.add(String(tr.id))
        missingIds.push(key)
      }
    }
  }

  for (const entry of pl.trackIds ?? []) {
    const idStr = typeof entry === 'object' && entry?.id ? String(entry.id) : String(entry).split(':')[0]
    const fullKey =
      typeof entry === 'object' && entry?.id
        ? entry.albumId
          ? `${entry.id}:${entry.albumId}`
          : String(entry.id)
        : String(entry)
    if (idStr && !seenIds.has(idStr)) {
      seenIds.add(idStr)
      missingIds.push(fullKey)
    }
  }

  if (missingIds.length) {
    const extra = await fetchMissingTracksByIds(ses, tld, missingIds)
    items.push(...extra)
  }

  return items.length ? { title, items } : null
}

async function queryYandexApi(
  ses: Electron.Session,
  target: YandexTarget
): Promise<{ title: string; items: YandexRawItem[] } | null> {
  const { tld, owner, kind, uuid, albumId } = target

  if (albumId) {
    for (const url of [
      `https://api.music.yandex.${tld}/albums/${albumId}/with-tracks`,
      `https://music.yandex.${tld}/handlers/album.jsx?album=${albumId}`
    ]) {
      const data = await fetchJsonWithSession(ses, url)
      const parsed = await parsePlaylistJsonPayload(ses, tld, data)
      if (parsed) return parsed
    }
    return null
  }

  const candidates: string[] = []
  if (owner && kind) {
    candidates.push(
      `https://api.music.yandex.${tld}/users/${encodeURIComponent(owner)}/playlists/${kind}?rich-tracks=true`,
      `https://music.yandex.${tld}/handlers/playlist.jsx?owner=${encodeURIComponent(owner)}&kinds=${kind}&light=false`
    )
  }
  if (uuid) {
    candidates.push(`https://api.music.yandex.${tld}/playlist/${encodeURIComponent(uuid)}?rich-tracks=true`)
  }

  for (const url of candidates) {
    const data = await fetchJsonWithSession(ses, url)
    const parsed = await parsePlaylistJsonPayload(ses, tld, data)
    if (parsed) return parsed
  }

  return null
}

/**
 * Opens an Electron Chromium window (invisible unless Yandex requires CAPTCHA)
 * to obtain valid session cookies and extract playlist tracks via API or rendered DOM.
 */
async function resolveViaBrowserWindow(
  ses: Electron.Session,
  target: YandexTarget,
  onProgress: (p: ImportProgress) => void
): Promise<{ title: string; items: YandexRawItem[] }> {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 660,
      height: 640,
      show: false,
      autoHideMenuBar: true,
      icon: getAppIconPath(),
      title: 'Яндекс Музыка — загрузка плейлиста (пройдите проверку, если появится)',
      backgroundColor: '#121212',
      webPreferences: {
        partition: 'persist:ym-import',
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
      if (!isSafeHttpUrl(url, { httpsOnly: true })) {
        event.preventDefault()
      }
    })

    let settled = false
    let pollTimer: ReturnType<typeof setInterval> | undefined
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    let captchaShown = false
    const openedAt = Date.now()
    const pendingRequests = new Map<string, string>()

    const revealForUser = (): void => {
      if (captchaShown || win.isDestroyed()) return
      captchaShown = true
      onProgress({ stage: 'captcha', done: 0, total: 0, found: 0 })
      win.show()
      win.focus()
    }

    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearInterval(pollTimer)
      clearTimeout(timeoutTimer)
      try {
        if (!win.isDestroyed() && win.webContents.debugger.isAttached()) {
          win.webContents.debugger.detach()
        }
      } catch {
        /* ignore */
      }
      if (!win.isDestroyed()) win.close()
      fn()
    }

    // Passively capture official Yandex Music JSON API responses made by the widget itself
    try {
      win.webContents.debugger.attach('1.3')
      void win.webContents.debugger.sendCommand('Network.enable')
      win.webContents.debugger.on('message', (_event, method, params) => {
        if (settled) return
        if (method === 'Network.responseReceived') {
          const respUrl = String(params?.response?.url ?? '')
          const mime = String(params?.response?.mimeType ?? '')
          if (
            params?.response?.status === 200 &&
            mime.includes('json') &&
            /music\.yandex\.[a-z]+\/(?:users\/[^/]+\/playlists\/|playlist\/|albums\/|handlers\/(?:playlist|album)\.jsx)/i.test(
              respUrl
            )
          ) {
            pendingRequests.set(String(params.requestId), respUrl)
          }
        } else if (method === 'Network.loadingFinished') {
          const reqId = String(params?.requestId ?? '')
          if (!pendingRequests.has(reqId)) return
          pendingRequests.delete(reqId)
          void (async () => {
            try {
              const bodyRes = (await win.webContents.debugger.sendCommand('Network.getResponseBody', {
                requestId: reqId
              })) as { body?: string; base64Encoded?: boolean }
              if (!bodyRes?.body || settled) return
              const rawStr = bodyRes.base64Encoded
                ? Buffer.from(bodyRes.body, 'base64').toString('utf-8')
                : bodyRes.body
              const json = JSON.parse(rawStr)
              const parsed = await parsePlaylistJsonPayload(ses, target.tld, json)
              if (parsed && parsed.items.length > 0) {
                finish(() => resolve(parsed))
              }
            } catch {
              /* ignore non-playlist payload */
            }
          })()
        }
      })
    } catch {
      /* continue with polling fallback */
    }

    win.on('closed', () => {
      if (!settled) {
        finish(() => reject(new Error('Окно Яндекс Музыки было закрыто до завершения загрузки.')))
      }
    })

    // Listen for API JSON responses captured automatically by the Yandex page itself!
    const tryPoll = async (): Promise<void> => {
      if (settled || win.isDestroyed()) return
      try {
        const url = win.webContents.getURL()
        const state = (await win.webContents.executeJavaScript(`(() => {
          const text = document.body ? document.body.innerText : '';
          const html = document.documentElement ? document.documentElement.innerHTML : '';
          const isCaptcha = /showcaptcha|smart-captcha|captcha_smart|checkboxcaptcha|подтвердите, что вы не робот/i.test(location.href + ' ' + document.title + ' ' + html.slice(0, 6000));
          // Try extracting rendered tracks from iframe / web DOM as fallback
          const titleEl = document.querySelector('h1, [class*="PlaylistTitle"], [class*="playlist__title"], [class*="Title_"]');
          const title = (titleEl && titleEl.textContent || document.title || '').replace(/\\s*[—–-]\\s*Яндекс.*$/i, '').trim();
          const tracks = [];
          // Iframe & web player track rows
          const rows = document.querySelectorAll('[class*="Track_root"], [class*="d-track"], [data-track-id], li[class*="track"]');
          rows.forEach((row) => {
            const nameEl = row.querySelector('[class*="Track_title"], [class*="d-track__name"], [class*="Meta_title"], a[href*="/track/"]');
            const artistEls = row.querySelectorAll('[class*="Track_artists"] a, [class*="d-track__artists"] a, [class*="Meta_artists"] a, a[href*="/artist/"]');
            const tName = nameEl ? nameEl.textContent.trim() : '';
            const artists = Array.from(artistEls).map(a => a.textContent.trim()).filter(Boolean).join(', ');
            if (tName) tracks.push({ title: tName, artist: artists });
          });
          return { isCaptcha, title, tracks, ready: document.readyState, len: text.length };
        })()`)) as {
          isCaptcha: boolean
          title: string
          tracks: YandexRawItem[]
          ready: string
          len: number
        }

        if (state.isCaptcha || Date.now() - openedAt > 8000) {
          revealForUser()
          if (state.isCaptcha) return
        }

        // Also update target if URL redirected from /playlists/<uuid> to /users/<owner>/playlists/<kind>
        const redirected = parseYandexTarget(url)
        const effectiveTarget: YandexTarget = {
          ...target,
          owner: target.owner ?? redirected?.owner,
          kind: target.kind ?? redirected?.kind,
          uuid: target.uuid ?? redirected?.uuid,
          albumId: target.albumId ?? redirected?.albumId
        }

        // Now that page loaded (no captcha), call Yandex API with the live Chromium session cookies!
        const apiRes = await queryYandexApi(ses, effectiveTarget)
        if (apiRes && apiRes.items.length > 0) {
          finish(() => resolve(apiRes))
          return
        }

        // Fallback: if DOM already rendered tracks (e.g., inside iframe widget)
        if (state.tracks.length > 0) {
          // Wait briefly once to let full list render, or return immediately
          const unique = new Map<string, YandexRawItem>()
          for (const t of state.tracks) {
            unique.set(`${t.artist}|${t.title}`.toLowerCase(), t)
          }
          finish(() =>
            resolve({
              title: state.title || 'Плейлист Яндекс Музыки',
              items: [...unique.values()]
            })
          )
        }
      } catch {
        /* page still navigating */
      }
    }

    win.webContents.on('did-finish-load', () => void tryPoll())
    pollTimer = setInterval(() => void tryPoll(), 1200)
    // Allow up to 2 minutes if the user needs to solve a CAPTCHA
    timeoutTimer = setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            'Превышено время ожидания Яндекс Музыки. Проверьте, что плейлист публичный, или используйте импорт CSV/JSON.'
          )
        )
      )
    }, 120000)

    if (!isSafeHttpUrl(target.pageUrl, { allowedHosts: YM_ALLOWED_HOSTS, httpsOnly: true })) {
      finish(() => reject(new Error('Небезопасная ссылка Яндекс Музыки.')))
      return
    }
    void win.loadURL(target.pageUrl, { userAgent: UA })
  })
}

export async function parseYandexPlaylist(
  input: string,
  onProgress: (p: ImportProgress) => void
): Promise<{ title: string; items: YandexRawItem[]; normalizedUrl: string }> {
  const target = parseYandexTarget(input)
  if (!target) {
    throw new Error('Не удалось распознать ссылку Яндекс Музыки.')
  }

  const ses = session.fromPartition('persist:ym-import')

  // 1. Fast path: try Chromium session.fetch directly (works immediately if IP isn't captcha-gated or cookies exist)
  const fast = await queryYandexApi(ses, target)
  if (fast && fast.items.length > 0) {
    return { ...fast, normalizedUrl: target.pageUrl }
  }

  // 2. Fallback: load in Chromium BrowserWindow (auto-solves JS checks, or shows CAPTCHA window to user if required)
  const viaWin = await resolveViaBrowserWindow(ses, target, onProgress)
  return { ...viaWin, normalizedUrl: target.pageUrl }
}
