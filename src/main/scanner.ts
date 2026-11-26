import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, promises as fs, writeFileSync } from 'fs'
import { extname, join, basename } from 'path'
import { parseFile } from 'music-metadata'
import type { Track } from '../shared/types'
import { upsertTracks } from './db'

const EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.opus', '.wma'])

export function coversDir(): string {
  const d = join(app.getPath('userData'), 'covers')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

async function* walk(dir: string): AsyncGenerator<string> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else if (EXT.has(extname(e.name).toLowerCase())) yield p
  }
}

export async function scanFolder(dir: string, onProgress: (n: number) => void): Promise<number> {
  let n = 0
  let batch: Track[] = []
  for await (const file of walk(dir)) {
    try {
      const md = await parseFile(file, { duration: true, skipPostHeaders: true })
      const hash = createHash('md5').update(file).digest('hex')
      let cover = ''
      const pic = md.common.picture?.[0]
      if (pic) {
        const ext = pic.format.includes('png') ? 'png' : 'jpg'
        const name = `${hash}.${ext}`
        const full = join(coversDir(), name)
        if (!existsSync(full)) writeFileSync(full, pic.data)
        cover = `wave://cover/${name}`
      }
      batch.push({
        id: `local:${hash}`,
        title: md.common.title || basename(file, extname(file)),
        artist: md.common.artist || 'Неизвестный исполнитель',
        album: md.common.album || '',
        duration: md.format.duration ?? 0,
        cover,
        genre: md.common.genre?.[0] ?? '',
        bpm: md.common.bpm ? Math.round(md.common.bpm) : undefined,
        source: 'local',
        ref: file
      })
      n++
      if (batch.length >= 50) {
        upsertTracks(batch)
        batch = []
        onProgress(n)
      }
    } catch {
      /* skip unreadable file */
    }
  }
  if (batch.length) upsertTracks(batch)
  onProgress(n)
  return n
}
