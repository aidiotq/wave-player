import { app } from 'electron'
import { execFile } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { Track } from '../shared/types'
import {
  cacheResolverResult,
  getCachedResolverResult,
  invalidateResolverCache,
  makeTrackKey,
  matchTracks,
  normalizeTrackTitle,
  primaryArtist
} from './trackResolver'
import { db, getTrack } from './db'
import { isPathInsideDir, sanitizeFileBase } from './security'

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

export function runYtDlp(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      binPath(),
      args,
      { maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 180000 },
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
    const out = await run(['--flat-playlist', '-J', '--no-warnings', '--', `ytsearch12:${cleanQ}`])
    const json = JSON.parse(out)
    return (json.entries ?? [])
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
  } catch {
    return []
  }
}

const YT_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/

function target(t: Track): string {
  if (t.source === 'youtube' && YT_ID_RE.test(String(t.ref || '').trim())) {
    return `https://www.youtube.com/watch?v=${String(t.ref).trim()}`
  }
  const cleanArtist = String(t.artist || '').replace(/[\r\n\0]+/g, ' ').trim()
  const cleanTitle = String(t.title || '').replace(/[\r\n\0]+/g, ' ').trim()
  return `ytsearch1:${cleanArtist} - ${cleanTitle}`
}

const urlCache = new Map<string, { url: string; exp: number }>()

export function invalidateUrl(id: string): void {
  urlCache.delete(id)
}

export async function resolveStreamUrl(t: Track, opts?: { forceFresh?: boolean }): Promise<string> {
  const forceFresh = Boolean(opts?.forceFresh)
  const trackKey = makeTrackKey(t.artist, t.title, t.duration)

  if (!forceFresh) {
    const hit = urlCache.get(t.id)
    if (hit && hit.exp > Date.now()) return hit.url
  } else {
    urlCache.delete(t.id)
    invalidateResolverCache(trackKey)
  }

  const candidateTargets: string[] = []
  if (t.source === 'youtube' && YT_ID_RE.test(t.ref)) {
    candidateTargets.push(`https://www.youtube.com/watch?v=${String(t.ref).trim()}`)
  } else {
    const cachedMatch = !forceFresh ? getCachedResolverResult(trackKey) : null
    if (cachedMatch?.sourceId?.startsWith('yt:')) {
      const vid = cachedMatch.sourceId.slice(3)
      if (YT_ID_RE.test(vid)) {
        candidateTargets.push(`https://www.youtube.com/watch?v=${vid}`)
      }
    }

    if (!candidateTargets.length) {
      const query = `${primaryArtist(t.artist)} ${normalizeTrackTitle(t.title)}`.trim()
      const metadata = await run(['--flat-playlist', '-J', '--no-warnings', '--', `ytsearch10:${query}`])
      const entries = JSON.parse(metadata).entries ?? []
      const candidates = entries
        .filter((e: any) => YT_ID_RE.test(e?.id ?? ''))
        .map((e: any) => ({
          id: String(e.id),
          title: String(e.title ?? ''),
          artist: String(e.artist || e.channel || e.uploader || ''),
          duration: Number(e.duration) || 0
        })) as Array<{ id: string; title: string; artist: string; duration: number }>
      if (!candidates.length) throw new Error('resolver: empty search')
      const matches = matchTracks(candidates, t, true)
      if (!matches.length) throw new Error('resolver: no matching result')
      for (const m of matches.slice(0, 2)) {
        candidateTargets.push(`https://www.youtube.com/watch?v=${m.id}`)
      }
    }
  }

  let lastErr: unknown = null
  for (const streamTarget of candidateTargets) {
    try {
      const out = await run(['-f', 'bestaudio[ext=m4a]/bestaudio', '-g', '--no-playlist', '--no-warnings', '--', streamTarget])
      const url = out.split(/\r?\n/).find((l) => l.startsWith('https://'))
      if (!url) continue
      const vidMatch = streamTarget.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/)
      if (vidMatch?.[1]) {
        cacheResolverResult(trackKey, `yt:${vidMatch[1]}`, url)
      }
      if (urlCache.size >= 256) urlCache.delete(urlCache.keys().next().value!)
      urlCache.set(t.id, { url, exp: Date.now() + 15 * 60 * 1000 })
      return url
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('resolver: empty stream URL')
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
