import { app } from 'electron'
import { execFile, execFileSync, type ChildProcess } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { Track } from '../shared/types'
import {
  cacheResolverResult,
  detectJunkVersionTags,
  getCachedResolverResult,
  invalidateResolverCache,
  isCensoredVariant,
  makeTrackKey,
  matchTracks,
  rankGlobalSearchTracks,
  stripCensoredTagsForSearch
} from './trackResolver'
import { db, getTrack } from './db'
import { isPathInsideDir, isSafeHttpUrl, sanitizeFileBase } from './security'
import { ensureTempYtDlpCookiesFile } from './youtubeMusicAuth'
import { extractInnerTubeAudioUrl, searchInnerTubeSongCandidates } from './fastInnerTube'
import { hydrateDeezerTrackMetadata, isDeezerMetadataTrack, isDeezerOrPreviewUrl } from './deezer'
import { buildCleanSearchQuery, rankTrackCandidates } from './trackMatcher'

const activeYtDlpProcesses = new Set<ChildProcess>()
const exitedProcesses = new WeakSet<ChildProcess>()

function killChildSafe(child: ChildProcess, syncOnWindows = false): void {
  if (exitedProcesses.has(child)) return
  try {
    const pid = child.pid
    if (!child.killed) {
      child.kill('SIGTERM')
    }
    if (process.platform === 'win32' && pid) {
      if (syncOnWindows) {
        try {
          execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 1000 })
        } catch {
          /* already exited */
        }
      } else {
        const timer = setTimeout(() => {
          if (exitedProcesses.has(child)) return
          try {
            execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined)
          } catch {
            /* ignore */
          }
        }, 150)
        child.once('exit', () => clearTimeout(timer))
      }
    }
  } catch {
    /* ignore */
  }
}

/** Immediately terminates all in-flight yt-dlp.exe child processes (called on app quit). */
export function killAllYtDlpProcesses(): void {
  for (const child of [...activeYtDlpProcesses]) {
    killChildSafe(child, true)
  }
  activeYtDlpProcesses.clear()
}

export function binPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'bin', 'yt-dlp.exe')
    : join(app.getAppPath(), 'resources', 'bin', 'yt-dlp.exe')
}

export function cacheDir(): string {
  const d = join(app.getPath('userData'), 'offline_cache')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

export function runYtDlp(args: string[], timeoutMs = 180000, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' }))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const child = execFile(
      binPath(),
      args,
      { maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: timeoutMs },
      (err, stdout, stderr) => {
        activeYtDlpProcesses.delete(child)
        signal?.removeEventListener('abort', onAbort)
        if (settled) return
        settled = true
        if (signal?.aborted) {
          reject(Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' }))
          return
        }
        if (err) reject(new Error(stderr || err.message))
        else resolve(stdout)
      }
    )
    activeYtDlpProcesses.add(child)
    child.once('exit', () => {
      exitedProcesses.add(child)
      activeYtDlpProcesses.delete(child)
    })

    const onAbort = (): void => {
      killChildSafe(child)
      if (!settled) {
        settled = true
        reject(Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' }))
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Executes `yt-dlp`, automatically attaching `--cookies <tempFile>` when the user is signed in
 * to YouTube Music (prevents `Sign in to confirm you're not a bot` / `LOGIN_REQUIRED` under VPN).
 * If the cookie-authenticated attempt fails (e.g. expired cookies), safely retries once without `--cookies`.
 * Never retries if aborted via `signal`.
 */
async function run(args: string[], timeoutMs = 180000, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) {
    throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
  }
  const cookiesPath = ensureTempYtDlpCookiesFile()
  if (!cookiesPath) {
    return runYtDlp(args, timeoutMs, signal)
  }
  try {
    return await runYtDlp(['--cookies', cookiesPath, ...args], timeoutMs, signal)
  } catch (err) {
    if (signal?.aborted) throw err
    // Expired or rejected cookies must never break unauthenticated playback — retry cleanly without --cookies
    return runYtDlp(args, timeoutMs, signal)
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function searchYoutube(q: string, signal?: AbortSignal): Promise<Track[]> {
  if (signal?.aborted) return []
  try {
    const cleanQ = String(q || '').replace(/[\r\n\0]+/g, ' ').trim()
    if (!cleanQ) return []
    const out = await run(['--flat-playlist', '-J', '--no-warnings', '--', `ytsearch12:${cleanQ}`], 20000, signal)
    const json = JSON.parse(out)
    const rawTracks = (json.entries ?? [])
      .filter((e: any) => e && e.id)
      .map(
        (e: any): Track => ({
          id: `yt:${e.id}`,
          title: e.title ?? '',
          artist: String(e.channel || e.uploader || '').replace(/ - Topic$/, ''),
          album: '',
          duration: e.duration ?? 0,
          cover: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`,
          genre: '',
          source: 'youtube',
          ref: e.id
        })
      )
    return rankGlobalSearchTracks(rawTracks, cleanQ)
  } catch {
    return []
  }
}

const YT_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/

interface YtCandidate {
  id: string
  title: string
  artist: string
  duration: number
  description: string
}

function cleanQueryPart(raw: string): string {
  return String(raw || '').replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function target(t: Track): string {
  if (t.source === 'youtube' && !isDeezerOrPreviewUrl(t.ref) && YT_ID_RE.test(String(t.ref || '').trim())) {
    return `https://www.youtube.com/watch?v=${String(t.ref).trim()}`
  }
  const { query } = buildCleanSearchQuery(t.artist, t.title, { stripCensored: true })
  return `ytsearch1:${query || cleanQueryPart(`${t.artist} ${t.title}`)}`
}

const urlCache = new Map<string, { url: string; exp: number }>()
const trackKeyById = new Map<string, string>()

export function invalidateUrl(id: string): void {
  urlCache.delete(id)
  urlCache.delete(`${id}:orig`)
  const tk = trackKeyById.get(id)
  if (tk) {
    invalidateResolverCache(tk)
    invalidateResolverCache(`${tk}::orig`)
    trackKeyById.delete(id)
  }
}

async function fetchYtSearchCandidates(searchExpr: string, signal?: AbortSignal): Promise<YtCandidate[]> {
  if (signal?.aborted) return []
  try {
    const metadata = await run(
      ['--flat-playlist', '-J', '--no-warnings', '--socket-timeout', '5', '--extractor-retries', '1', '--', searchExpr],
      14000,
      signal
    )
    const entries = JSON.parse(metadata).entries ?? []
    return entries
      .filter((e: any) => YT_ID_RE.test(e?.id ?? ''))
      .map((e: any) => ({
        id: String(e.id),
        title: String(e.title ?? ''),
        artist: String(e.artist || e.channel || e.uploader || ''),
        duration: Number(e.duration) || 0,
        description: String(e.description || '')
      }))
  } catch {
    return []
  }
}

async function findYoutubeCandidateUrls(
  t: Track,
  preferOriginal: boolean,
  signal?: AbortSignal,
  skipInnerTube = false
): Promise<string[]> {
  if (signal?.aborted) return []
  const { cleanArtist, cleanTitle, query } = buildCleanSearchQuery(t.artist, t.title, {
    stripCensored: preferOriginal || !isCensoredVariant(t.title)
  })
  if (!query) return []

  // Stage 0 (FAST HTTP ~180ms, zero yt-dlp.exe): YouTube Music / YouTube WEB InnerTube 2-pass search
  if (!skipInnerTube) {
    const innerTubeHits = await searchInnerTubeSongCandidates(cleanArtist || t.artist, cleanTitle, signal, {
      durationSec: t.duration,
      preferUncensored: preferOriginal || true
    }).catch(() => [])
    if (signal?.aborted) return []
    if (innerTubeHits.length > 0) {
      const validIds = innerTubeHits
        .map((hit) => String(hit.videoId || '').trim())
        .filter((vid) => YT_ID_RE.test(vid))
        .slice(0, 3)
      if (validIds.length > 0) {
        return validIds.map((vid) => `https://www.youtube.com/watch?v=${vid}`)
      }
    }
  }

  // Stage 1: fast `ytsearch3:<cleanQuery>` via yt-dlp (only when InnerTube returned nothing or skipped)
  const firstBatch = await fetchYtSearchCandidates(`ytsearch3:${query}`, signal)
  if (signal?.aborted) return []
  const byId = new Map<string, YtCandidate>()
  for (const c of firstBatch) byId.set(c.id, c)

  const ranked = rankTrackCandidates(
    [...byId.values()].map((c, idx) => ({
      ...c,
      durationSec: c.duration,
      index: idx
    })),
    {
      artist: cleanArtist || t.artist,
      title: cleanTitle || t.title,
      durationSec: t.duration
    },
    {
      embeddedArtistInTitle: true,
      preferUncensored: true,
      topN: 3
    }
  )

  let matches: YtCandidate[] = ranked.map((r) => r.item)
  if (!matches.length && byId.size > 0) {
    matches = matchTracks([...byId.values()], { title: cleanTitle, artist: cleanArtist || t.artist, duration: t.duration }, true, {
      preferUncensored: true
    })
  }

  // Safe non-junk, non-preview fallback if strict matching still yielded nothing (e.g. stylized titles)
  if (!matches.length && byId.size > 0) {
    const expectedJunk = detectJunkVersionTags(`${cleanTitle} ${cleanArtist}`)
    const safeFallback = [...byId.values()].filter((c) => {
      if (t.duration > 60 && c.duration > 0 && (c.duration < 45 || c.duration > t.duration * 2.2)) return false
      if (t.duration > 45 && c.duration > 0 && c.duration <= 32) return false
      const tags = detectJunkVersionTags(`${c.title} ${c.artist}`)
      for (const tag of tags) {
        if (!expectedJunk.has(tag)) return false
      }
      return true
    })
    matches = safeFallback.length
      ? safeFallback
      : [...byId.values()].filter((c) => !(t.duration > 45 && c.duration > 0 && c.duration < 25))
  }

  return matches
    .filter((m) => !(t.duration > 45 && m.duration > 0 && m.duration < 25))
    .slice(0, 3)
    .map((m) => `https://www.youtube.com/watch?v=${m.id}`)
}

async function extractDirectAudioUrl(
  streamTarget: string,
  signal?: AbortSignal,
  skipInnerTube = false
): Promise<string | null> {
  if (signal?.aborted) return null
  // Fast native HTTP InnerTube /player attempt (~200ms, zero yt-dlp.exe) unless caller already tried fastInnerTube
  if (!skipInnerTube) {
    const vidMatch = streamTarget.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/)
    if (vidMatch?.[1]) {
      const native = await extractInnerTubeAudioUrl(vidMatch[1], signal).catch(() => null)
      if (native?.url && isSafeHttpUrl(native.url, { httpsOnly: true })) {
        return native.url
      }
      if (signal?.aborted) return null
    }
  }

  const out = await run(
    [
      '-f',
      'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
      '-g',
      '--no-playlist',
      '--no-warnings',
      '--socket-timeout',
      '5',
      '--extractor-retries',
      '1',
      '--retries',
      '1',
      '--',
      streamTarget
    ],
    18000,
    signal
  )
  const url = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('https://'))
  if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) return null
  return url
}

export async function resolveStreamUrl(
  rawTrack: Track,
  opts?: {
    forceFresh?: boolean
    preferOriginal?: boolean
    signal?: AbortSignal
    hintVideoIds?: string[]
    skipInnerTube?: boolean
    onResolvedVideoId?: (videoId: string) => void
  }
): Promise<string> {
  const forceFresh = Boolean(opts?.forceFresh)
  const preferOriginal = Boolean(opts?.preferOriginal)
  const skipInnerTube = Boolean(opts?.skipInnerTube)
  const signal = opts?.signal
  if (signal?.aborted) {
    throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
  }
  const t = isDeezerMetadataTrack(rawTrack) ? await hydrateDeezerTrackMetadata(rawTrack, signal) : rawTrack
  if (signal?.aborted) {
    throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
  }
  const cacheId = preferOriginal ? `${t.id}:orig` : t.id
  const baseTrackKey = makeTrackKey(t.artist, preferOriginal ? stripCensoredTagsForSearch(t.title) || t.title : t.title, t.duration)
  const trackKey = preferOriginal ? `${baseTrackKey}::orig` : baseTrackKey
  trackKeyById.set(t.id, baseTrackKey)

  if (!forceFresh) {
    const hit = urlCache.get(cacheId)
    if (hit && hit.exp > Date.now()) return hit.url
  } else {
    urlCache.delete(cacheId)
    invalidateResolverCache(trackKey)
  }

  const triedTargets = new Set<string>()
  const tryTargets = async (targets: string[]): Promise<string | null> => {
    for (const streamTarget of targets) {
      if (signal?.aborted) return null
      if (triedTargets.has(streamTarget)) continue
      triedTargets.add(streamTarget)
      try {
        const url = await extractDirectAudioUrl(streamTarget, signal, skipInnerTube)
        if (!url || isDeezerOrPreviewUrl(url)) continue
        const vidMatch = streamTarget.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/)
        if (vidMatch?.[1]) {
          cacheResolverResult(trackKey, `yt:${vidMatch[1]}`, url)
          opts?.onResolvedVideoId?.(vidMatch[1])
        }
        if (urlCache.size >= 384) urlCache.delete(urlCache.keys().next().value!)
        urlCache.set(cacheId, { url, exp: Date.now() + 20 * 60 * 1000 })
        return url
      } catch (err) {
        if (signal?.aborted) return null
        // Fast handoff to SoundCloud / next provider if YouTube gates this IP for sign-in
        const msg = err instanceof Error ? err.message : String(err || '')
        if (/sign in to confirm|not a bot/i.test(msg)) {
          break
        }
        /* try next candidate */
      }
    }
    return null
  }

  // 0. Caller-supplied videoId hints (already found via fast InnerTube search)
  if (opts?.hintVideoIds?.length) {
    const hintUrls = opts.hintVideoIds
      .filter((vid) => YT_ID_RE.test(vid))
      .map((vid) => `https://www.youtube.com/watch?v=${vid}`)
    if (hintUrls.length) {
      const hintUrl = await tryTargets(hintUrls)
      if (hintUrl) return hintUrl
      if (signal?.aborted) throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
    }
  }

  // 1. Direct YouTube track ID (unless user explicitly requested re-resolving original)
  if (t.source === 'youtube' && !preferOriginal && YT_ID_RE.test(t.ref)) {
    const directUrl = await tryTargets([`https://www.youtube.com/watch?v=${String(t.ref).trim()}`])
    if (directUrl) return directUrl
    if (signal?.aborted) throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
  }

  // 2. Cached YouTube video ID from TrackResolverCache (fast path; automatically falls through to fresh search if stale/blocked)
  if (!forceFresh) {
    const cachedMatch = getCachedResolverResult(trackKey)
    if (cachedMatch?.sourceId?.startsWith('yt:')) {
      const vid = cachedMatch.sourceId.slice(3)
      if (YT_ID_RE.test(vid)) {
        const cachedUrl = await tryTargets([`https://www.youtube.com/watch?v=${vid}`])
        if (cachedUrl) return cachedUrl
        if (signal?.aborted) throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
        invalidateResolverCache(trackKey)
      }
    }
  }

  // 3. Fast InnerTube -> yt-dlp search fallback (never negatively caches failures)
  const searchTargets = await findYoutubeCandidateUrls(t, preferOriginal, signal, skipInnerTube)
  if (signal?.aborted) throw Object.assign(new Error('yt-dlp aborted'), { name: 'AbortError' })
  if (!searchTargets.length) throw new Error('resolver: empty search')

  const resolved = await tryTargets(searchTargets)
  if (resolved) return resolved

  throw new Error('resolver: empty stream URL')
}

export async function downloadToDirectory(t: Track, dir: string, safeBase?: string): Promise<string | null> {
  if (t.source === 'local') return t.ref
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const safe = sanitizeFileBase(safeBase || t.id, 'track')
  const outTemplate = join(dir, `${safe}.%(ext)s`)
  if (!isPathInsideDir(outTemplate, dir)) return null
  const out = await run([
    '-f',
    'bestaudio[ext=m4a]/bestaudio',
    '--no-playlist',
    '--no-simulate',
    '--no-warnings',
    '-o',
    outTemplate,
    '--print',
    'after_move:filepath',
    '--',
    target(t)
  ])
  const file = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .pop()
  if (!file || !isPathInsideDir(file, dir) || !existsSync(file)) return null
  return file
}

export async function downloadToCache(t: Track): Promise<boolean> {
  if (t.source === 'local') return true
  const file = await downloadToDirectory(t, cacheDir())
  if (!file) return false
  db().prepare('UPDATE tracks SET cached_path=? WHERE id=?').run(file, t.id)
  return !!getTrack(t.id)
}
