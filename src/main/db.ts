import Database from 'better-sqlite3'
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import type {
  AppSettings,
  BlacklistEntityType,
  CloudBookmarkInput,
  LocalPlaylist,
  Track,
  TrackBookmark,
  UserTasteSummary,
  WaveBlacklistEntry
} from '../shared/types'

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
  last_updated INTEGER DEFAULT 0,
  genre TEXT DEFAULT '',
  PRIMARY KEY(kind, key)
);
CREATE TABLE IF NOT EXISTS wave_blacklist(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('track', 'artist')),
  entity_key TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE(entity_type, entity_key)
);
CREATE INDEX IF NOT EXISTS idx_wave_blacklist_type ON wave_blacklist(entity_type, entity_key);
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
CREATE TABLE IF NOT EXISTS track_bookmarks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_key TEXT NOT NULL,
  timestamp_sec REAL NOT NULL,
  label TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_track_bookmarks_key ON track_bookmarks(track_key, timestamp_sec);
CREATE TABLE IF NOT EXISTS offline_tracks(
  track_key TEXT PRIMARY KEY,
  track_id TEXT DEFAULT '',
  file_path TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT DEFAULT '',
  album TEXT DEFAULT '',
  duration REAL DEFAULT 0,
  source TEXT DEFAULT '',
  ref TEXT DEFAULT '',
  cover_path TEXT DEFAULT '',
  size_bytes INTEGER DEFAULT 0,
  downloaded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offline_tracks_downloaded ON offline_tracks(downloaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_offline_tracks_id ON offline_tracks(track_id);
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
    const prefCols = _db.prepare("PRAGMA table_info('user_preferences')").all() as { name: string }[]
    if (!prefCols.some((c) => c.name === 'last_updated')) {
      _db.exec('ALTER TABLE user_preferences ADD COLUMN last_updated INTEGER DEFAULT 0')
    }
    if (!prefCols.some((c) => c.name === 'genre')) {
      _db.exec("ALTER TABLE user_preferences ADD COLUMN genre TEXT DEFAULT ''")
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

export function addPreferenceWeight(kind: string, key: string, delta: number, genre = ''): void {
  const clean = key.trim()
  if (!clean) return
  const now = Date.now()
  const cleanGenre = (genre || '').trim()
  db()
    .prepare(
      `INSERT INTO user_preferences(kind,key,weight,last_updated,genre) VALUES(?,?,MAX(-60,MIN(120,?)),?,?)
       ON CONFLICT(kind,key) DO UPDATE SET
         weight=MAX(-60,MIN(120,weight+?)),
         last_updated=excluded.last_updated,
         genre=CASE WHEN excluded.genre!='' THEN excluded.genre ELSE genre END`
    )
    .run(kind, clean, delta, now, cleanGenre, delta)
}

export function normalizeBlacklistKey(entityType: BlacklistEntityType, raw: string): string {
  const clean = raw.trim()
  return entityType === 'artist' ? clean.toLowerCase() : clean
}

export function listWaveBlacklist(): WaveBlacklistEntry[] {
  return (
    db()
      .prepare('SELECT id, entity_type, entity_key, display_name, created_at FROM wave_blacklist ORDER BY created_at DESC, id DESC')
      .all() as {
      id: number
      entity_type: BlacklistEntityType
      entity_key: string
      display_name: string
      created_at: number
    }[]
  ).map((r) => ({
    id: r.id,
    entityType: r.entity_type,
    entityKey: r.entity_key,
    displayName: r.display_name || r.entity_key,
    createdAt: r.created_at
  }))
}

export function addWaveBlacklist(
  entityType: BlacklistEntityType,
  entityKey: string,
  displayName: string
): WaveBlacklistEntry {
  const key = normalizeBlacklistKey(entityType, entityKey)
  const label = (displayName || entityKey).trim()
  const now = Date.now()
  db()
    .prepare(
      `INSERT INTO wave_blacklist(entity_type, entity_key, display_name, created_at)
       VALUES(?,?,?,?)
       ON CONFLICT(entity_type, entity_key) DO UPDATE SET display_name=excluded.display_name, created_at=excluded.created_at`
    )
    .run(entityType, key, label, now)
  const row = db()
    .prepare('SELECT id, entity_type, entity_key, display_name, created_at FROM wave_blacklist WHERE entity_type=? AND entity_key=?')
    .get(entityType, key) as {
    id: number
    entity_type: BlacklistEntityType
    entity_key: string
    display_name: string
    created_at: number
  }
  return {
    id: row.id,
    entityType: row.entity_type,
    entityKey: row.entity_key,
    displayName: row.display_name,
    createdAt: row.created_at
  }
}

export function removeWaveBlacklist(id: number): void {
  db().prepare('DELETE FROM wave_blacklist WHERE id=?').run(id)
}

export function getWaveBlacklistSets(): { tracks: Set<string>; artists: Set<string> } {
  const rows = db().prepare('SELECT entity_type, entity_key FROM wave_blacklist').all() as {
    entity_type: BlacklistEntityType
    entity_key: string
  }[]
  const tracks = new Set<string>()
  const artists = new Set<string>()
  for (const r of rows) {
    if (r.entity_type === 'track') tracks.add(r.entity_key.toLowerCase())
    else if (r.entity_type === 'artist') artists.add(r.entity_key.toLowerCase())
  }
  return { tracks, artists }
}

/** Computes top-30 artists & top-10 genres for cloud taste compatibility & Friend Blend without exposing full DB. */
export function getLocalTasteSummary(): UserTasteSummary {
  const artistMap = new Map<string, { name: string; weight: number }>()
  const genreMap = new Map<string, { name: string; weight: number }>()

  const prefArtists = db()
    .prepare("SELECT key, weight FROM user_preferences WHERE kind='artist' AND weight > 0 ORDER BY weight DESC LIMIT 40")
    .all() as { key: string; weight: number }[]
  for (const r of prefArtists) {
    const k = r.key.trim().toLowerCase()
    if (k) artistMap.set(k, { name: r.key.trim(), weight: Number(r.weight) || 1 })
  }

  const prefGenres = db()
    .prepare("SELECT key, weight FROM user_preferences WHERE kind='genre' AND weight > 0 ORDER BY weight DESC LIMIT 20")
    .all() as { key: string; weight: number }[]
  for (const r of prefGenres) {
    const k = r.key.trim().toLowerCase()
    if (k) genreMap.set(k, { name: r.key.trim(), weight: Number(r.weight) || 1 })
  }

  // Enrich from liked tracks so newly imported Spotify/Yandex/SoundCloud likes are always reflected
  const likedRows = db()
    .prepare("SELECT artist, genre FROM tracks WHERE liked=1 AND artist!='' LIMIT 250")
    .all() as { artist: string; genre: string }[]
  for (const row of likedRows) {
    for (const a of splitArtistNames(row.artist)) {
      const k = a.toLowerCase()
      const cur = artistMap.get(k)
      if (cur) cur.weight += 2
      else artistMap.set(k, { name: a, weight: 5 })
    }
    if (row.genre?.trim()) {
      const g = row.genre.trim()
      const k = g.toLowerCase()
      const cur = genreMap.get(k)
      if (cur) cur.weight += 1
      else genreMap.set(k, { name: g, weight: 2 })
    }
  }

  const topArtists = [...artistMap.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 30)
    .map((x) => ({ name: x.name, weight: Math.round(x.weight * 10) / 10 }))

  const topGenres = [...genreMap.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 10)
    .map((x) => ({ name: x.name, weight: Math.round(x.weight * 10) / 10 }))

  return { topArtists, topGenres, updatedAt: new Date().toISOString() }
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

export function makeOfflineTrackKey(t: { id?: string; artist?: string; title?: string }): string {
  const artist = (t.artist || '').trim().toLowerCase()
  const title = (t.title || '').trim().toLowerCase()
  return artist && title ? `${artist}::${title}` : (t.id || '').trim()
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
  const offlineRows = db().prepare('SELECT track_key, track_id, file_path FROM offline_tracks').all() as {
    track_key: string
    track_id: string
    file_path: string
  }[]
  const offlineKeySet = new Set<string>()
  for (const r of offlineRows) {
    if (r.file_path && existsSync(r.file_path)) {
      offlineKeySet.add(r.track_key)
      if (r.track_id) cachedSet.add(r.track_id)
    }
  }
  return tracks.map((t) => ({
    ...t,
    liked: likedSet.has(t.id),
    cached: cachedSet.has(t.id) || offlineKeySet.has(makeOfflineTrackKey(t)) || t.source === 'local'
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

export function listTrackBookmarks(trackKey: string): TrackBookmark[] {
  const cleanKey = trackKey.trim()
  if (!cleanKey) return []
  return (
    db()
      .prepare(
        'SELECT id, track_key, timestamp_sec, label, created_at FROM track_bookmarks WHERE track_key=? ORDER BY timestamp_sec ASC, id ASC'
      )
      .all(cleanKey) as {
      id: number
      track_key: string
      timestamp_sec: number
      label: string
      created_at: number
    }[]
  ).map((r) => ({
    id: r.id,
    trackKey: r.track_key,
    timestampSec: Number(r.timestamp_sec) || 0,
    label: r.label ?? '',
    createdAt: r.created_at
  }))
}

export function addTrackBookmark(trackKey: string, timestampSec: number, label: string): TrackBookmark {
  const cleanKey = trackKey.trim()
  const sec = Math.max(0, Math.round(timestampSec * 10) / 10)
  const cleanLabel = label.trim().slice(0, 80)
  const now = Date.now()
  const info = db()
    .prepare('INSERT INTO track_bookmarks(track_key, timestamp_sec, label, created_at) VALUES(?,?,?,?)')
    .run(cleanKey, sec, cleanLabel, now)
  return {
    id: Number(info.lastInsertRowid),
    trackKey: cleanKey,
    timestampSec: sec,
    label: cleanLabel,
    createdAt: now
  }
}

export function deleteTrackBookmark(id: number): void {
  db().prepare('DELETE FROM track_bookmarks WHERE id=?').run(id)
}

export function listAllTrackBookmarks(): TrackBookmark[] {
  return (
    db()
      .prepare('SELECT id, track_key, timestamp_sec, label, created_at FROM track_bookmarks ORDER BY track_key, timestamp_sec ASC')
      .all() as {
      id: number
      track_key: string
      timestamp_sec: number
      label: string
      created_at: number
    }[]
  ).map((r) => ({
    id: r.id,
    trackKey: r.track_key,
    timestampSec: Number(r.timestamp_sec) || 0,
    label: r.label ?? '',
    createdAt: r.created_at
  }))
}

export function mergeCloudBookmarks(items: CloudBookmarkInput[]): void {
  if (!items.length) return
  const check = db().prepare(
    'SELECT id FROM track_bookmarks WHERE track_key=? AND ABS(timestamp_sec - ?) < 0.2 AND label=? LIMIT 1'
  )
  const ins = db().prepare(
    'INSERT INTO track_bookmarks(track_key, timestamp_sec, label, created_at) VALUES(?,?,?,?)'
  )
  db().transaction((list: CloudBookmarkInput[]) => {
    for (const item of list) {
      const cleanKey = (item.trackKey || '').trim()
      if (!cleanKey) continue
      const sec = Math.max(0, Math.round(Number(item.timestampSec || 0) * 10) / 10)
      const label = (item.label || '').trim().slice(0, 80)
      if (!check.get(cleanKey, sec, label)) {
        ins.run(cleanKey, sec, label, Number(item.createdAt || Date.now()))
      }
    }
  })(items)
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
  superWaveMix: { yandex: 35, spotify: 30, soundcloud: 20, local: 15 },
  minimizeToTray: true,
  aiDjEnabled: false,
  aiDjFrequency: 3,
  aiDjVoice: 'male',
  aiDjLlmProvider: 'auto',
  aiDjApiKey: '',
  discordRpcEnabled: true,
  autoGainEnabled: true,
  autoGainLevel: 'standard',
  discoveryMode: 'balanced',
  waveTimeAdapt: true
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
        soundcloud: Number(parsed.superWaveMix?.soundcloud ?? DEFAULT_SETTINGS.superWaveMix.soundcloud),
        local: Number(parsed.superWaveMix?.local ?? DEFAULT_SETTINGS.superWaveMix.local)
      },
      minimizeToTray: parsed.minimizeToTray ?? DEFAULT_SETTINGS.minimizeToTray,
      aiDjEnabled: Boolean(parsed.aiDjEnabled),
      aiDjFrequency: freq,
      aiDjVoice: parsed.aiDjVoice === 'female' ? 'female' : 'male',
      aiDjLlmProvider:
        parsed.aiDjLlmProvider === 'gemini' || parsed.aiDjLlmProvider === 'openai' ? parsed.aiDjLlmProvider : 'auto',
      aiDjApiKey,
      discordRpcEnabled: parsed.discordRpcEnabled ?? DEFAULT_SETTINGS.discordRpcEnabled,
      autoGainEnabled: parsed.autoGainEnabled ?? DEFAULT_SETTINGS.autoGainEnabled,
      autoGainLevel:
        parsed.autoGainLevel === 'quiet' || parsed.autoGainLevel === 'loud' ? parsed.autoGainLevel : 'standard',
      discoveryMode:
        parsed.discoveryMode === 'familiar' || parsed.discoveryMode === 'discovery' ? parsed.discoveryMode : 'balanced',
      waveTimeAdapt: parsed.waveTimeAdapt ?? DEFAULT_SETTINGS.waveTimeAdapt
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
    aiDjApiKey: typeof patch.aiDjApiKey === 'string' ? patch.aiDjApiKey.trim() : cur.aiDjApiKey,
    discordRpcEnabled: patch.discordRpcEnabled ?? cur.discordRpcEnabled,
    autoGainEnabled: patch.autoGainEnabled ?? cur.autoGainEnabled,
    autoGainLevel: patch.autoGainLevel ?? cur.autoGainLevel,
    discoveryMode: patch.discoveryMode ?? cur.discoveryMode,
    waveTimeAdapt: patch.waveTimeAdapt ?? cur.waveTimeAdapt
  }
  const { aiDjApiKey: _secret, ...safeToStore } = next
  db()
    .prepare("INSERT INTO settings(key,value) VALUES('app',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(safeToStore))
  return next
}
