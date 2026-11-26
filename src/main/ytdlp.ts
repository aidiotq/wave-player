import { app } from 'electron'
import { execFile } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { Track } from '../shared/types'
import { db, getTrack } from './db'

export function binPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'bin', 'yt-dlp.exe')
    : join(app.getAppPath(), 'resources', 'bin', 'yt-dlp.exe')
}

export function cacheDir(): string {
  const d = join(app.getPath('userData'), 'cache')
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
    const out = await run(['--flat-playlist', '-J', '--no-warnings', `ytsearch12:${q}`])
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

function target(t: Track): string {
  return t.source === 'youtube'
    ? `https://www.youtube.com/watch?v=${t.ref}`
    : `ytsearch1:${t.artist} - ${t.title}`
}

const urlCache = new Map<string, { url: string; exp: number }>()

export function invalidateUrl(id: string): void {
  urlCache.delete(id)
}

export async function resolveStreamUrl(t: Track): Promise<string> {
  const hit = urlCache.get(t.id)
  if (hit && hit.exp > Date.now()) return hit.url
  const out = await run([
    '-f',
    'bestaudio[ext=m4a]/bestaudio',
    '-g',
    '--no-playlist',
    '--no-warnings',
    target(t)
  ])
  const url = out.split(/\r?\n/).find((l) => l.startsWith('http'))
  if (!url) throw new Error('No stream URL')
  urlCache.set(t.id, { url, exp: Date.now() + 90 * 60 * 1000 })
  return url
}

export async function downloadToCache(t: Track): Promise<boolean> {
  if (t.source === 'local') return true
  const safe = t.id.replace(/[^\w-]/g, '_')
  const out = await run([
    '-f',
    'bestaudio[ext=m4a]/bestaudio',
    '--no-playlist',
    '--no-simulate',
    '--no-warnings',
    '-o',
    join(cacheDir(), `${safe}.%(ext)s`),
    '--print',
    'after_move:filepath',
    target(t)
  ])
  const file = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .pop()
  if (!file || !existsSync(file)) return false
  db().prepare('UPDATE tracks SET cached_path=? WHERE id=?').run(file, t.id)
  return !!getTrack(t.id)
}
