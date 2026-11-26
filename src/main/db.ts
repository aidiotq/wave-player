import Database from 'better-sqlite3'
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { AppSettings, LocalPlaylist, Track } from '../shared/types'

let _db: Database.Database | null = null

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tracks(
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT DEFAULT '',
  artist_id INTEGER,
  album TEXT DEFAULT '',
  album_id INTEGER,
  duration REAL DEFAULT 0,
  cover TEXT DEFAULT '',
  genre TEXT DEFAULT '',
  bpm REAL DEFAULT 0,
  source TEXT NOT NULL,
  ref TEXT NOT NULL,
  cached_path TEXT,
  liked INTEGER DEFAULT 0,
  added_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tracks_liked ON tracks(liked);
CREATE INDEX IF NOT EXISTS idx_tracks_source ON tracks(source);
CREATE TABLE IF NOT EXISTS play_history(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_id TEXT NOT NULL,
  played_at INTEGER NOT NULL,
  listened REAL DEFAULT 0,
  duration REAL DEFAULT 0,
  event TEXT
);
CREATE INDEX IF NOT EXISTS idx_history_time ON play_history(played_at);
CREATE TABLE IF NOT EXISTS user_preferences(
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  weight REAL DEFAULT 0,
  PRIMARY KEY(kind, key)
);
CREATE TABLE IF NOT EXISTS playlists(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  cover TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS playlist_tracks(
  playlist_id INTEGER NOT NULL,
  track_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY(playlist_id, track_id)
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export function db(): Database.Database {
  if (!_db) {
    _db = new Database(join(app.getPath('userData'), 'wave.db'))
    _db.pragma('journal_mode = WAL')
    _db.exec(SCHEMA)
    const cols = _db.prepare("PRAGMA table_info('tracks')").all() as { name: string }[]
    if (!cols.some((c) => c.name === 'bpm')) {
      _db.exec('ALTER TABLE tracks ADD COLUMN bpm REAL DEFAULT 0')
    }
  }
  return _db
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toTrack(r: any): Track {
  return {
    id: r.id,
    title: r.title,
    artist: r.artist,
    artistId: r.artist_id ?? undefined,
    album: r.album,
    albumId: r.album_id ?? undefined,
    duration: r.duration,
    cover: r.cover,
    genre: r.genre,
    bpm: r.bpm ? Math.round(r.bpm) : undefined,
    source: r.source,
    ref: r.ref,
    spotifyId: r.source === 'spotify' ? r.ref : undefined,
    liked: !!r.liked,
    cached: !!r.cached_path
  }
}

export function addPreferenceWeight(kind: string, key: string, delta: number): void {
  const clean = key.trim()
  if (!clean) return
  db()
    .prepare(
      `INSERT INTO user_preferences(kind,key,weight) VALUES(?,?,MAX(-20,MIN(100,?)))
       ON CONFLICT(kind,key) DO UPDATE SET weight=MAX(-20,MIN(100,weight+?))`
    )
    .run(kind, clean, delta, delta)
}

export function splitArtistNames(artist: string): string[] {
  if (!artist) return []
  const parts = artist
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'unknown artist')
  return [...new Set(parts)]
}

export function upsertTracks(tracks: Track[]): void {
  if (!tracks.length) return
  const stmt = db().prepare(`
    INSERT INTO tracks(id,title,artist,artist_id,album,album_id,duration,cover,genre,bpm,source,ref,added_at)
    VALUES(@id,@title,@artist,@artistId,@album,@albumId,@duration,@cover,@genre,@bpm,@source,@ref,@now)
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title,
      artist=excluded.artist,
      artist_id=COALESCE(excluded.artist_id, artist_id),
      album_id=COALESCE(excluded.album_id, album_id),
      duration=CASE WHEN excluded.duration>0 THEN excluded.duration ELSE duration END,
      cover=CASE WHEN excluded.cover!='' THEN excluded.cover ELSE cover END,
      genre=CASE WHEN excluded.genre!='' THEN excluded.genre ELSE genre END,
      bpm=CASE WHEN excluded.bpm>0 THEN excluded.bpm ELSE bpm END
  `)
  const now = Date.now()
  db().transaction((list: Track[]) => {
    for (const t of list) {
      stmt.run({
        id: t.id,
        title: t.title,
        artist: t.artist ?? '',
        artistId: t.artistId ?? null,
        album: t.album ?? '',
        albumId: t.albumId ?? null,
        duration: t.duration ?? 0,
        cover: t.cover ?? '',
        genre: t.genre ?? '',
        bpm: t.bpm ?? 0,
        source: t.source,
        ref: t.ref,
        now
      })
    }
  })(tracks)
}

export function hydrateTracks(tracks: Track[]): Track[] {
  if (!tracks.length) return tracks
  upsertTracks(tracks)
  const likedSet = new Set(
    (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
  )
  const cachedSet = new Set(
    (db().prepare('SELECT id FROM tracks WHERE cached_path IS NOT NULL').all() as { id: string }[]).map((r) => r.id)
  )
  return tracks.map((t) => ({
    ...t,
    liked: likedSet.has(t.id),
    cached: cachedSet.has(t.id) || t.source === 'local'
  }))
}

export function getTrack(id: string): (Track & { cachedPath?: string }) | null {
  const r = db().prepare('SELECT * FROM tracks WHERE id=?').get(id) as any
  if (!r) return null
  return { ...toTrack(r), cachedPath: r.cached_path ?? undefined }
}

export function saveLocalPlaylist(title: string, tracks: Track[], sourceUrl = ''): LocalPlaylist {
  upsertTracks(tracks)
  const cover = tracks.find((t) => t.cover)?.cover ?? ''
  const now = Date.now()
  const info = db()
    .prepare('INSERT INTO playlists(title,cover,source_url,created_at) VALUES(?,?,?,?)')
    .run(title, cover, sourceUrl, now)
  const id = Number(info.lastInsertRowid)
  const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position) VALUES(?,?,?)')
  db().transaction((list: Track[]) => {
    list.forEach((t, pos) => ins.run(id, t.id, pos))
  })(tracks)
  const count = (db().prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE playlist_id=?').get(id) as { c: number }).c
  return { id, title, cover, sourceUrl, count, createdAt: now }
}

export function listLocalPlaylists(): LocalPlaylist[] {
  return db()
    .prepare(
      `SELECT p.id, p.title, p.cover, p.source_url, p.created_at, COUNT(pt.track_id) count
       FROM playlists p LEFT JOIN playlist_tracks pt ON pt.playlist_id=p.id
       GROUP BY p.id ORDER BY p.created_at DESC`
    )
    .all()
    .map((r: any) => ({
      id: r.id,
      title: r.title,
      cover: r.cover ?? '',
      sourceUrl: r.source_url ?? '',
      count: r.count ?? 0,
      createdAt: r.created_at
    }))
}

export function getLocalPlaylistTracks(id: number): Track[] {
  return db()
    .prepare(
      `SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id
       WHERE pt.playlist_id=? ORDER BY pt.position ASC`
    )
    .all(id)
    .map(toTrack)
}

export function deleteLocalPlaylist(id: number): void {
  db().prepare('DELETE FROM playlist_tracks WHERE playlist_id=?').run(id)
  db().prepare('DELETE FROM playlists WHERE id=?').run(id)
}

export function likeTracksBatch(tracks: Track[]): string[] {
  if (tracks.length) {
    upsertTracks(tracks)
    const stmt = db().prepare('UPDATE tracks SET liked=1 WHERE id=?')
    db().transaction((list: Track[]) => {
      for (const t of list) stmt.run(t.id)
    })(tracks)
  }
  return (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
}

const DEFAULT_SETTINGS: AppSettings = {
  crossSyncLikes: false,
  yandexQuality: '320',
  superWaveMix: { yandex: 45, spotify: 35, local: 20 },
  minimizeToTray: true,
  aiDjEnabled: false,
  aiDjFrequency: 3,
  aiDjVoice: 'male',
  aiDjLlmProvider: 'auto',
  aiDjApiKey: ''
}

function djKeyFilePath(): string {
  return join(app.getPath('userData'), 'ai-dj-key.bin')
}

function loadDjApiKey(): string {
  const fp = djKeyFilePath()
  if (!existsSync(fp)) return ''
  try {
    const buf = readFileSync(fp)
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    if (tag === 'ENC1' && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(payload)
    if (tag === 'RAW1') return payload.toString('utf-8')
  } catch {
    /* ignore */
  }
  return ''
}

function saveDjApiKey(key: string): void {
  const fp = djKeyFilePath()
  const clean = key.trim()
  if (!clean) {
    if (existsSync(fp)) {
      try {
        unlinkSync(fp)
      } catch {
        /* ignore */
      }
    }
    return
  }
  try {
    if (safeStorage.isEncryptionAvailable()) {
      writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(clean)]))
    } else {
      writeFileSync(fp, Buffer.concat([Buffer.from('RAW1'), Buffer.from(clean, 'utf-8')]))
    }
  } catch {
    /* ignore */
  }
}

export function getSettings(): AppSettings {
  const row = db().prepare("SELECT value FROM settings WHERE key='app'").get() as { value: string } | undefined
  const aiDjApiKey = loadDjApiKey()
  if (!row) return { ...DEFAULT_SETTINGS, superWaveMix: { ...DEFAULT_SETTINGS.superWaveMix }, aiDjApiKey }
  try {
    const parsed = JSON.parse(row.value) as Partial<AppSettings>
    const freq = parsed.aiDjFrequency === 5 || parsed.aiDjFrequency === 8 ? parsed.aiDjFrequency : 3
    return {
      crossSyncLikes: Boolean(parsed.crossSyncLikes),
      yandexQuality: parsed.yandexQuality === '192' ? '192' : '320',
      superWaveMix: {
        yandex: Number(parsed.superWaveMix?.yandex ?? DEFAULT_SETTINGS.superWaveMix.yandex),
        spotify: Number(parsed.superWaveMix?.spotify ?? DEFAULT_SETTINGS.superWaveMix.spotify),
        local: Number(parsed.superWaveMix?.local ?? DEFAULT_SETTINGS.superWaveMix.local)
      },
      minimizeToTray: parsed.minimizeToTray ?? DEFAULT_SETTINGS.minimizeToTray,
      aiDjEnabled: Boolean(parsed.aiDjEnabled),
      aiDjFrequency: freq,
      aiDjVoice: parsed.aiDjVoice === 'female' ? 'female' : 'male',
      aiDjLlmProvider:
        parsed.aiDjLlmProvider === 'gemini' || parsed.aiDjLlmProvider === 'openai' ? parsed.aiDjLlmProvider : 'auto',
      aiDjApiKey
    }
  } catch {
    return { ...DEFAULT_SETTINGS, superWaveMix: { ...DEFAULT_SETTINGS.superWaveMix }, aiDjApiKey }
  }
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const cur = getSettings()
  if (typeof patch.aiDjApiKey === 'string') {
    saveDjApiKey(patch.aiDjApiKey)
  }
  const next: AppSettings = {
    crossSyncLikes: patch.crossSyncLikes ?? cur.crossSyncLikes,
    yandexQuality: patch.yandexQuality ?? cur.yandexQuality,
    superWaveMix: patch.superWaveMix ? { ...cur.superWaveMix, ...patch.superWaveMix } : cur.superWaveMix,
    minimizeToTray: patch.minimizeToTray ?? cur.minimizeToTray,
    aiDjEnabled: patch.aiDjEnabled ?? cur.aiDjEnabled,
    aiDjFrequency: patch.aiDjFrequency ?? cur.aiDjFrequency,
    aiDjVoice: patch.aiDjVoice ?? cur.aiDjVoice,
    aiDjLlmProvider: patch.aiDjLlmProvider ?? cur.aiDjLlmProvider,
    aiDjApiKey: typeof patch.aiDjApiKey === 'string' ? patch.aiDjApiKey.trim() : cur.aiDjApiKey
  }
  const { aiDjApiKey: _secret, ...safeToStore } = next
  db()
    .prepare("INSERT INTO settings(key,value) VALUES('app',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(safeToStore))
  return next
}
