import { app } from 'electron'
import { execFile } from 'child_process'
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

export function runYtDlp(args: string[], timeoutMs = 180000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      binPath(),
      args,
      { maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: timeoutMs },
      (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))
    )
  })
}

const run = runYtDlp

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function searchYoutube(q: string): Promise<Track[]> {
  try {
    const cleanQ = String(q || '').replace(/[\r\n\0]+/g, ' ').trim()
    if (!cleanQ) return []
    const out = await run(['--flat-playlist', '-J', '--no-warnings', '--', `ytsearch12:${cleanQ}`], 20000)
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
  if (t.source === 'youtube' && YT_ID_RE.test(String(t.ref || '').trim())) {
    return `https://www.youtube.com/watch?v=${String(t.ref).trim()}`
  }
  const cleanArtist = cleanQueryPart(t.artist)
  const cleanTitle = cleanQueryPart(stripCensoredTagsForSearch(t.title) || t.title)
  return `ytsearch1:${cleanArtist} - ${cleanTitle}`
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

async function fetchYtSearchCandidates(searchExpr: string): Promise<YtCandidate[]> {
  try {
    const metadata = await run(['--flat-playlist', '-J', '--no-warnings', '--', searchExpr], 22000)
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

async function findYoutubeCandidateUrls(t: Track, preferOriginal: boolean): Promise<string[]> {
  const cleanArtist = cleanQueryPart(
    String(t.artist || '')
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|×|;)\s*/i)[0] || t.artist
  )
  const rawTitle = cleanQueryPart(t.title)
  const cleanTitle =
    preferOriginal || !isCensoredVariant(rawTitle) ? stripCensoredTagsForSearch(rawTitle) || rawTitle : rawTitle
  const matchExpected = {
    title: cleanTitle,
    artist: cleanArtist || t.artist,
    duration: t.duration
  }

  // Stage 1: direct "Artist - Title" search (surfaces YouTube Music Topic + Official Audio + Official Video)
  const primaryQuery = cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle
  const byId = new Map<string, YtCandidate>()
  const firstBatch = await fetchYtSearchCandidates(`ytsearch8:${primaryQuery}`)
  for (const c of firstBatch) byId.set(c.id, c)

  let matches = matchTracks([...byId.values()], matchExpected, true, { preferUncensored: true })

  // Check if we already have a strong Topic / ±12s studio match
  const topMatch = matches[0]
  const hasStrongStudioMatch =
    Boolean(topMatch) &&
    ((t.duration > 0 && topMatch.duration > 0 && Math.abs(topMatch.duration - t.duration) <= 12) ||
      /\s+-\s+Topic$/i.test(topMatch.artist))

  // Stage 2: targeted studio/official audio search if Stage 1 had no strong ±12s/Topic match
  if (!hasStrongStudioMatch) {
    const secondBatch = await fetchYtSearchCandidates(`ytsearch5:${primaryQuery} official audio`)
    for (const c of secondBatch) {
      if (!byId.has(c.id)) byId.set(c.id, c)
    }
    matches = matchTracks([...byId.values()], matchExpected, true, { preferUncensored: true })
  }

  // Stage 3: safe non-junk, non-preview fallback if strict matching still yielded nothing (e.g. stylized titles)
  if (!matches.length && byId.size > 0) {
    const expectedJunk = detectJunkVersionTags(`${cleanTitle} ${cleanArtist}`)
    const safeFallback = [...byId.values()].filter((c) => {
      if (t.duration > 45 && c.duration > 0 && c.duration <= 32) return false
      if (t.duration > 45 && c.duration > 0 && Math.abs(c.duration - t.duration) > 90) return false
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
    .slice(0, 4)
    .map((m) => `https://www.youtube.com/watch?v=${m.id}`)
}

async function extractDirectAudioUrl(streamTarget: string): Promise<string | null> {
  const out = await run(
    ['-f', 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio', '-g', '--no-playlist', '--no-warnings', '--', streamTarget],
    25000
  )
  const url = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('https://'))
  if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) return null
  return url
}

export async function resolveStreamUrl(
  t: Track,
  opts?: { forceFresh?: boolean; preferOriginal?: boolean }
): Promise<string> {
  const forceFresh = Boolean(opts?.forceFresh)
  const preferOriginal = Boolean(opts?.preferOriginal)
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
      if (triedTargets.has(streamTarget)) continue
      triedTargets.add(streamTarget)
      try {
        const url = await extractDirectAudioUrl(streamTarget)
        if (!url) continue
        const vidMatch = streamTarget.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/)
        if (vidMatch?.[1]) {
          cacheResolverResult(trackKey, `yt:${vidMatch[1]}`, url)
        }
        if (urlCache.size >= 256) urlCache.delete(urlCache.keys().next().value!)
        urlCache.set(cacheId, { url, exp: Date.now() + 15 * 60 * 1000 })
        return url
      } catch (err) {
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

  // 1. Direct YouTube track ID (unless user explicitly requested re-resolving original)
  if (t.source === 'youtube' && !preferOriginal && YT_ID_RE.test(t.ref)) {
    const directUrl = await tryTargets([`https://www.youtube.com/watch?v=${String(t.ref).trim()}`])
    if (directUrl) return directUrl
  }

  // 2. Cached YouTube video ID from TrackResolverCache (fast path; automatically falls through to fresh search if stale/blocked)
  if (!forceFresh) {
    const cachedMatch = getCachedResolverResult(trackKey)
    if (cachedMatch?.sourceId?.startsWith('yt:')) {
      const vid = cachedMatch.sourceId.slice(3)
      if (YT_ID_RE.test(vid)) {
        const cachedUrl = await tryTargets([`https://www.youtube.com/watch?v=${vid}`])
        if (cachedUrl) return cachedUrl
        invalidateResolverCache(trackKey)
      }
    }
  }

  // 3. Fresh multi-stage YouTube Music / Topic search (never negatively caches failures)
  const searchTargets = await findYoutubeCandidateUrls(t, preferOriginal)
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
