import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import type {
  AddMomentResult,
  AppSettings,
  ArtistSummary,
  BlacklistEntityType,
  CloudBookmarkInput,
  CloudMomentInput,
  CloudPlaylistPayload,
  CloudTasteEntry,
  CloudTasteProfilePayload,
  DjLlmProvider,
  DjPersona,
  DjVoice,
  FollowedArtist,
  HistoryGetOptions,
  ListeningHistoryEntry,
  ListeningStatsSummary,
  LocalPlaylist,
  SourceStatItem,
  Track,
  TrackBookmark,
  TrackMoment,
  TrackRadioStation,
  TrackStatItem,
  ArtistStatItem,
  UserTasteSummary,
  WaveBlacklistEntry
} from '../shared/types'
import { sanitizeCustomCharacter, sanitizeUserName } from '../shared/agent/personas'
import {
  DEFAULT_AGENT_HOTKEY,
  normalizeAgentAvatarAccessory,
  normalizeAgentAvatarEyes,
  normalizeAgentAvatarHair,
  normalizeAgentPersona,
  normalizeAgentTalkativeness
} from '../shared/agent/types'
import { sanitizeHotkeyAccelerator } from './agent/hotkeyManager'

let _db: Database.Database | null = null
let _dbClosed = false
let _cachedDjKey: string | null = null
let _cachedSettings: AppSettings | null = null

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
CREATE INDEX IF NOT EXISTS idx_tracks_added_at ON tracks(added_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_artist_title ON tracks(artist, title);
CREATE TABLE IF NOT EXISTS play_history(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_id TEXT NOT NULL,
  played_at INTEGER NOT NULL,
  listened REAL DEFAULT 0,
  duration REAL DEFAULT 0,
  event TEXT
);
CREATE INDEX IF NOT EXISTS idx_history_time ON play_history(played_at);
CREATE INDEX IF NOT EXISTS idx_history_track_time ON play_history(track_id, played_at DESC);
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
  description TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS playlist_tracks(
  playlist_id INTEGER NOT NULL,
  track_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  added_at INTEGER DEFAULT 0,
  PRIMARY KEY(playlist_id, track_id)
);
CREATE INDEX IF NOT EXISTS idx_playlists_created_at ON playlists(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist_pos ON playlist_tracks(playlist_id, position ASC);
CREATE INDEX IF NOT EXISTS idx_playlist_tracks_track_id ON playlist_tracks(track_id);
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
CREATE TABLE IF NOT EXISTS track_moments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_key TEXT NOT NULL,
  start_sec REAL NOT NULL,
  end_sec REAL NOT NULL,
  label TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_track_moments_key ON track_moments(track_key, start_sec);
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
CREATE TABLE IF NOT EXISTS dj_played_history(
  track_key TEXT PRIMARY KEY,
  artist TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  played_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dj_played_history_time ON dj_played_history(played_at DESC);
CREATE TABLE IF NOT EXISTS recent_radios(
  id TEXT PRIMARY KEY,
  seed_track_json TEXT NOT NULL,
  tracks_json TEXT NOT NULL,
  featured_artists_json TEXT NOT NULL,
  side_covers_json TEXT NOT NULL,
  total_duration_sec INTEGER DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recent_radios_time ON recent_radios(updated_at DESC);
CREATE TABLE IF NOT EXISTS followed_artists(
  id TEXT PRIMARY KEY,
  deezer_id INTEGER DEFAULT 0,
  name TEXT NOT NULL,
  picture TEXT DEFAULT '',
  fans INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_listening_profile(
   artist TEXT NOT NULL,
   tod TEXT NOT NULL CHECK(tod IN ('morning', 'day', 'evening', 'night')),
   event_count INTEGER DEFAULT 0,
   weight_delta REAL DEFAULT 0,
   last_updated INTEGER NOT NULL,
   PRIMARY KEY(artist, tod)
);
CREATE INDEX IF NOT EXISTS idx_listening_profile_weight ON user_listening_profile(tod, weight_delta DESC);
CREATE TABLE IF NOT EXISTS time_of_day_sessions(
   tod TEXT PRIMARY KEY CHECK(tod IN ('morning', 'day', 'evening', 'night')),
   session_count INTEGER DEFAULT 0,
   last_session_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS track_cooldown(
   track_id TEXT PRIMARY KEY,
   played_at INTEGER NOT NULL,
   tod TEXT NOT NULL CHECK(tod IN ('morning', 'day', 'evening', 'night'))
);
CREATE INDEX IF NOT EXISTS idx_track_cooldown_time ON track_cooldown(played_at DESC);
CREATE TABLE IF NOT EXISTS wave_taste_profile(
   entity_type TEXT NOT NULL CHECK(entity_type IN ('artist', 'genre', 'tag', 'track')),
   entity_key TEXT NOT NULL,
   display_name TEXT NOT NULL DEFAULT '',
   score REAL NOT NULL DEFAULT 0,
   finish_count INTEGER NOT NULL DEFAULT 0,
   replay_count INTEGER NOT NULL DEFAULT 0,
   like_count INTEGER NOT NULL DEFAULT 0,
   skip_count INTEGER NOT NULL DEFAULT 0,
   dislike_count INTEGER NOT NULL DEFAULT 0,
   updated_at INTEGER NOT NULL DEFAULT 0,
   PRIMARY KEY(entity_type, entity_key)
);
CREATE INDEX IF NOT EXISTS idx_wave_taste_type_score ON wave_taste_profile(entity_type, score DESC);
CREATE TABLE IF NOT EXISTS wave_recent_window(
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   track_id TEXT NOT NULL,
   track_key TEXT NOT NULL DEFAULT '',
   artist_key TEXT NOT NULL DEFAULT '',
   played_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wave_recent_window_id ON wave_recent_window(id DESC);
CREATE TABLE IF NOT EXISTS listening_history(
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   track_id TEXT NOT NULL,
   title TEXT NOT NULL,
   artist TEXT NOT NULL,
   album TEXT DEFAULT '',
   duration INTEGER DEFAULT 0,
   cover TEXT DEFAULT '',
   source TEXT DEFAULT '',
   track_json TEXT NOT NULL,
   played_at INTEGER NOT NULL,
   listened_sec INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_listening_history_played_at ON listening_history(played_at DESC);

`

function migrateFollowedArtistsSchema(database: Database.Database): void {
  const cols = database.prepare("PRAGMA table_info('followed_artists')").all() as {
    name: string
    type: string
  }[]
  const colNames = new Set(cols.map((c) => c.name))
  const idCol = cols.find((c) => c.name === 'id')
  const isLegacySchema =
    !colNames.has('created_at') ||
    colNames.has('picture_url') ||
    (idCol && /int/i.test(idCol.type || ''))

  if (isLegacySchema) {
    database.transaction(() => {
      database.exec('ALTER TABLE followed_artists RENAME TO followed_artists_legacy')
      database.exec(`
        CREATE TABLE followed_artists(
          id TEXT PRIMARY KEY,
          deezer_id INTEGER DEFAULT 0,
          name TEXT NOT NULL,
          picture TEXT DEFAULT '',
          fans INTEGER DEFAULT 0,
          created_at INTEGER NOT NULL
        )
      `)
      const picExpr = colNames.has('picture')
        ? "COALESCE(picture, '')"
        : colNames.has('picture_url')
          ? "COALESCE(picture_url, '')"
          : "''"
      const timeExpr = colNames.has('created_at')
        ? 'COALESCE(created_at, ?)'
        : colNames.has('added_at')
          ? 'COALESCE(added_at, ?)'
          : '?'
      const dzExpr = colNames.has('deezer_id') ? 'COALESCE(deezer_id, 0)' : '0'
      const fansExpr = colNames.has('fans') ? 'COALESCE(fans, 0)' : '0'
      const idExpr = colNames.has('deezer_id')
        ? "CASE WHEN COALESCE(deezer_id, 0) > 0 THEN CAST(deezer_id AS TEXT) ELSE 'name:' || LOWER(TRIM(name)) END"
        : "CASE WHEN TRIM(CAST(id AS TEXT)) != '' THEN TRIM(CAST(id AS TEXT)) ELSE 'name:' || LOWER(TRIM(name)) END"
      database
        .prepare(
          `INSERT OR IGNORE INTO followed_artists(id, deezer_id, name, picture, fans, created_at)
           SELECT ${idExpr}, ${dzExpr}, name, ${picExpr}, ${fansExpr}, ${timeExpr}
           FROM followed_artists_legacy
           WHERE TRIM(COALESCE(name, '')) != ''`
        )
        .run(Date.now())
      database.exec('DROP TABLE followed_artists_legacy')
    })()
  } else {
    if (!colNames.has('deezer_id')) {
      database.exec('ALTER TABLE followed_artists ADD COLUMN deezer_id INTEGER DEFAULT 0')
    }
    if (!colNames.has('picture')) {
      database.exec("ALTER TABLE followed_artists ADD COLUMN picture TEXT DEFAULT ''")
    }
    if (!colNames.has('fans')) {
      database.exec('ALTER TABLE followed_artists ADD COLUMN fans INTEGER DEFAULT 0')
    }
  }
  database.exec('CREATE INDEX IF NOT EXISTS idx_followed_artists_time ON followed_artists(created_at DESC)')
}

export function db(): Database.Database {
  if (!_db) {
    if (_dbClosed) {
      throw new Error('SQLite database is closed during shutdown')
    }
    _db = new Database(join(app.getPath('userData'), 'wave.db'))
    _db.pragma('busy_timeout = 5000')
    _db.pragma('journal_mode = WAL')
    _db.pragma('synchronous = NORMAL')
    _db.pragma('temp_store = MEMORY')
    _db.exec(SCHEMA)
    migrateFollowedArtistsSchema(_db)
    const cols = _db.prepare("PRAGMA table_info('tracks')").all() as { name: string }[]
    if (!cols.some((c) => c.name === 'bpm')) {
      _db.exec('ALTER TABLE tracks ADD COLUMN bpm REAL DEFAULT 0')
    }
    if (!cols.some((c) => c.name === 'added_at')) {
      _db.exec('ALTER TABLE tracks ADD COLUMN added_at INTEGER DEFAULT 0')
    }
    const ptCols = _db.prepare("PRAGMA table_info('playlist_tracks')").all() as { name: string }[]
    if (!ptCols.some((c) => c.name === 'added_at')) {
      _db.transaction(() => {
        _db!.exec('ALTER TABLE playlist_tracks ADD COLUMN added_at INTEGER DEFAULT 0')
        const fallbackNow = Date.now()
        _db!
          .prepare(
            `UPDATE playlist_tracks
             SET added_at = COALESCE(
               (SELECT created_at FROM playlists WHERE playlists.id = playlist_tracks.playlist_id),
               ?
             ) - (position * 1000)
             WHERE COALESCE(added_at, 0) = 0`
          )
          .run(fallbackNow)
      })()
    }
    _db.exec('CREATE INDEX IF NOT EXISTS idx_playlist_tracks_added_at ON playlist_tracks(playlist_id, added_at DESC)')
    const prefCols = _db.prepare("PRAGMA table_info('user_preferences')").all() as { name: string }[]
    if (!prefCols.some((c) => c.name === 'last_updated')) {
      _db.exec('ALTER TABLE user_preferences ADD COLUMN last_updated INTEGER DEFAULT 0')
    }
    if (!prefCols.some((c) => c.name === 'genre')) {
      _db.exec("ALTER TABLE user_preferences ADD COLUMN genre TEXT DEFAULT ''")
    }
    const radioCols = _db.prepare("PRAGMA table_info('recent_radios')").all() as { name: string }[]
    if (!radioCols.some((c) => c.name === 'custom_title')) {
      _db.exec("ALTER TABLE recent_radios ADD COLUMN custom_title TEXT DEFAULT ''")
    }
    const playlistCols = _db.prepare("PRAGMA table_info('playlists')").all() as { name: string }[]
    if (!playlistCols.some((c) => c.name === 'description')) {
      _db.exec("ALTER TABLE playlists ADD COLUMN description TEXT DEFAULT ''")
    }
    if (!playlistCols.some((c) => c.name === 'cloud_key')) {
      _db.exec("ALTER TABLE playlists ADD COLUMN cloud_key TEXT DEFAULT ''")
    }
    _db
      .prepare(
        "UPDATE playlists SET cloud_key = 'pl_' || COALESCE(created_at, 0) || '_' || id WHERE COALESCE(cloud_key, '') = '' AND COALESCE(source_url, '') NOT LIKE 'daylist:%'"
      )
      .run()
    _db.exec('CREATE INDEX IF NOT EXISTS idx_playlists_cloud_key ON playlists(cloud_key)')
    const existingDevice = _db.prepare("SELECT value FROM settings WHERE key='device_id'").get() as
      | { value: string }
      | undefined
    if (!existingDevice?.value || !/^[0-9a-f-]{36}$/i.test(existingDevice.value.trim())) {
      _db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('device_id', ?)").run(randomUUID())
    }
  }
  return _db
}

export function checkpointDb(): void {
  if (!_db) return
  try {
    _db.pragma('wal_checkpoint(PASSIVE)')
  } catch {
    /* ignore checkpoint error */
  }
}

export function closeDb(): void {
  _dbClosed = true
  _cachedSettings = null
  _cachedDjKey = null
  if (!_db) return
  try {
    _db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    /* ignore checkpoint error on shutdown */
  }
  try {
    _db.close()
  } catch {
    /* ignore */
  }
  _db = null
}

export function getOrCreateDeviceId(): string {
  const row = db().prepare("SELECT value FROM settings WHERE key='device_id'").get() as { value: string } | undefined
  const existing = row?.value?.trim() ?? ''
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
    return existing
  }
  const fresh = randomUUID()
  db().prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('device_id', ?)").run(fresh)
  return fresh
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toTrack(r: any): Track {
  const plAdded = Number(r.playlist_added_at)
  const trAdded = Number(r.added_at)
  const addedAt =
    Number.isFinite(plAdded) && plAdded > 0
      ? plAdded
      : Number.isFinite(trAdded) && trAdded > 0
        ? trAdded
        : undefined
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
    cached: !!r.cached_path,
    addedAt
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

export type WaveTasteEntityType = 'artist' | 'genre' | 'tag' | 'track'
export type WaveBehaviorAction = 'finish' | 'replay' | 'like' | 'skip' | 'dislike'

export function updateWaveTasteScore(
  entityType: WaveTasteEntityType,
  rawKey: string,
  displayName: string,
  delta: number,
  action?: WaveBehaviorAction
): void {
  const key = rawKey.trim().toLowerCase()
  if (!key || !delta) return
  const now = Date.now()
  const label = (displayName || rawKey).trim().slice(0, 160)
  const fInc = action === 'finish' ? 1 : 0
  const rInc = action === 'replay' ? 1 : 0
  const lInc = action === 'like' ? 1 : 0
  const sInc = action === 'skip' ? 1 : 0
  const dInc = action === 'dislike' ? 1 : 0
  db()
    .prepare(
      `INSERT INTO wave_taste_profile(
         entity_type, entity_key, display_name, score,
         finish_count, replay_count, like_count, skip_count, dislike_count, updated_at
       )
       VALUES(?, ?, ?, MAX(-80, MIN(200, ?)), ?, ?, ?, ?, ?, ?)
       ON CONFLICT(entity_type, entity_key) DO UPDATE SET
         display_name = CASE WHEN excluded.display_name != '' THEN excluded.display_name ELSE display_name END,
         score = MAX(-80, MIN(200, score + ?)),
         finish_count = finish_count + ?,
         replay_count = replay_count + ?,
         like_count = like_count + ?,
         skip_count = skip_count + ?,
         dislike_count = dislike_count + ?,
         updated_at = excluded.updated_at`
    )
    .run(entityType, key, label, delta, fInc, rInc, lInc, sInc, dInc, now, delta, fInc, rInc, lInc, sInc, dInc)
}

export interface WaveTasteMaps {
  artists: Map<string, { name: string; score: number }>
  genres: Map<string, { name: string; score: number }>
  tags: Map<string, { name: string; score: number }>
  tracks: Map<string, number>
}

export function getWaveTasteMaps(): WaveTasteMaps {
  const artists = new Map<string, { name: string; score: number }>()
  const genres = new Map<string, { name: string; score: number }>()
  const tags = new Map<string, { name: string; score: number }>()
  const tracks = new Map<string, number>()

  // Seed with user_preferences first so existing likes/imports are immediately reflected
  const prefRows = db()
    .prepare("SELECT kind, key, weight FROM user_preferences WHERE kind IN ('artist', 'genre') ORDER BY weight DESC LIMIT 300")
    .all() as { kind: string; key: string; weight: number }[]
  for (const r of prefRows) {
    const k = r.key.trim().toLowerCase()
    if (!k) continue
    const w = Number(r.weight) || 0
    if (r.kind === 'artist') artists.set(k, { name: r.key.trim(), score: w })
    else if (r.kind === 'genre') genres.set(k, { name: r.key.trim(), score: w })
  }

  // Merge rich behavioral wave_taste_profile entries (taking stronger behavioral signal)
  const rows = db()
    .prepare('SELECT entity_type, entity_key, display_name, score FROM wave_taste_profile ORDER BY updated_at DESC LIMIT 600')
    .all() as { entity_type: WaveTasteEntityType; entity_key: string; display_name: string; score: number }[]

  for (const r of rows) {
    const k = r.entity_key.trim().toLowerCase()
    if (!k) continue
    const sc = Number(r.score) || 0
    if (r.entity_type === 'artist') {
      const prev = artists.get(k)
      const merged = prev ? prev.score * 0.4 + sc : sc
      artists.set(k, { name: r.display_name || prev?.name || r.entity_key, score: merged })
    } else if (r.entity_type === 'genre') {
      const prev = genres.get(k)
      const merged = prev ? prev.score * 0.4 + sc : sc
      genres.set(k, { name: r.display_name || prev?.name || r.entity_key, score: merged })
    } else if (r.entity_type === 'tag') {
      tags.set(k, { name: r.display_name || r.entity_key, score: sc })
    } else if (r.entity_type === 'track') {
      tracks.set(k, sc)
    }
  }

  return { artists, genres, tags, tracks }
}

export function recordWaveRecentTrack(trackId: string, artist: string, title: string): void {
  const cleanId = (trackId || '').trim()
  if (!cleanId) return
  const trackKey = normalizeDjTrackKey(artist, title)
  const artistKey = normalizeDjPrimaryArtist(artist)
  const now = Date.now()
  db().transaction(() => {
    db()
      .prepare('INSERT INTO wave_recent_window(track_id, track_key, artist_key, played_at) VALUES(?, ?, ?, ?)')
      .run(cleanId, trackKey, artistKey, now)
    // Keep rolling window compact (last 100 plays; anti-repeat reads the last 45)
    db()
      .prepare('DELETE FROM wave_recent_window WHERE id NOT IN (SELECT id FROM wave_recent_window ORDER BY id DESC LIMIT 100)')
      .run()
  })()
}

export function getWaveRecentWindow(limit = 45): {
  ids: Set<string>
  keys: Set<string>
  recentArtists: string[]
} {
  const safeLimit = Math.max(10, Math.min(100, Math.round(limit)))
  const ids = new Set<string>()
  const keys = new Set<string>()
  const orderedArtists: string[] = []

  const recentRows = db()
    .prepare('SELECT track_id, track_key, artist_key FROM wave_recent_window ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as { track_id: string; track_key: string; artist_key: string }[]

  for (const r of recentRows) {
    if (r.track_id) ids.add(r.track_id)
    if (r.track_key) keys.add(r.track_key)
    if (r.artist_key) orderedArtists.push(r.artist_key)
  }

  // Backfill from play_history if wave_recent_window has fewer than `safeLimit` entries (e.g. right after migration)
  if (ids.size < safeLimit) {
    const histRows = db()
      .prepare(
        `SELECT h.track_id, t.artist, t.title
         FROM play_history h
         LEFT JOIN tracks t ON t.id = h.track_id
         ORDER BY h.played_at DESC, h.id DESC
         LIMIT ?`
      )
      .all(safeLimit * 2) as { track_id: string; artist?: string; title?: string }[]
    for (const h of histRows) {
      if (ids.size >= safeLimit) break
      if (h.track_id && !ids.has(h.track_id)) {
        ids.add(h.track_id)
        if (h.artist || h.title) {
          const tk = normalizeDjTrackKey(h.artist || '', h.title || '')
          if (tk) keys.add(tk)
        }
      }
    }
  }

  // Reverse so recentArtists ends with the most recently played artist
  return { ids, keys, recentArtists: orderedArtists.slice(0, 10).reverse() }
}

export function clearWaveTasteProfile(): void {
  db().transaction(() => {
    db().prepare('DELETE FROM user_preferences').run()
    db().prepare('DELETE FROM wave_taste_profile').run()
    db().prepare('DELETE FROM wave_recent_window').run()
  })()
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

export function upsertTracks(tracks: Track[], opts?: { updateAddedAt?: boolean }): void {
  if (!tracks.length) return
  const updateAddedAt = Boolean(opts?.updateAddedAt)
  const stmt = db().prepare(`
    INSERT INTO tracks(id,title,artist,artist_id,album,album_id,duration,cover,genre,bpm,source,ref,added_at)
    VALUES(@id,@title,@artist,@artistId,@album,@albumId,@duration,@cover,@genre,@bpm,@source,@ref,@addedAt)
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title,
      artist=excluded.artist,
      artist_id=COALESCE(excluded.artist_id, artist_id),
      album_id=COALESCE(excluded.album_id, album_id),
      duration=CASE WHEN excluded.duration>0 THEN excluded.duration ELSE duration END,
      cover=CASE WHEN excluded.cover!='' THEN excluded.cover ELSE cover END,
      genre=CASE WHEN excluded.genre!='' THEN excluded.genre ELSE genre END,
      bpm=CASE WHEN excluded.bpm>0 THEN excluded.bpm ELSE bpm END,
      added_at=CASE
        WHEN @updateAddedAt = 1 AND excluded.added_at > 0 THEN excluded.added_at
        WHEN COALESCE(added_at, 0) = 0 AND excluded.added_at > 0 THEN excluded.added_at
        ELSE added_at
      END
  `)
  const baseNow = Date.now()
  db().transaction((list: Track[]) => {
    for (let idx = 0; idx < list.length; idx++) {
      const t = list[idx]
      const rawAdded = Number(t.addedAt)
      const resolvedAddedAt =
        Number.isFinite(rawAdded) && rawAdded > 0 ? Math.round(rawAdded) : baseNow - idx * 1000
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
        addedAt: resolvedAddedAt,
        updateAddedAt: updateAddedAt ? 1 : 0
      })
    }
  })(tracks)
}

export function makeOfflineTrackKey(t: { id?: string; artist?: string; title?: string }): string {
  const artist = (t.artist || '').trim().toLowerCase()
  const title = (t.title || '').trim().toLowerCase()
  return artist && title ? `${artist}::${title}` : (t.id || '').trim()
}

export function normalizeDjPrimaryArtist(artist: string): string {
  return (artist || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, ' ')
    .replace(/\[(?:feat\.?|ft\.?|featuring)[^\]]*\]/gi, ' ')
    .split(/\s*(?:\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|,|&|×|\bx\b|;)\s*/i)[0]
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalizes artist + title so the same song across platforms or with suffixes like
 * "(Official Audio)", "[Lyric Video]", "feat. ...", "- Remastered 2021" maps to the exact same key.
 */
export function normalizeDjTrackKey(artist: string, title: string): string {
  const cleanArtist = normalizeDjPrimaryArtist(artist)
  const cleanTitle = (title || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s*[\(\[](?:[^)\]]*(?:feat\.?|ft\.?|featuring|official|audio|video|lyric|remaster|radio edit|explicit|clean|version|live|hd|hq|4k|prod\.?|bonus|deluxe)[^)\]]*)[\)\]]/gi, ' ')
    .replace(/\s*[\(\[][^)\]]*[\)\]]\s*$/g, ' ')
    .replace(/\s*(?:\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)\s+.+$/i, ' ')
    .replace(/\s*[-–—]\s*(?:remaster(?:ed)?|radio edit|single version|album version|original mix|official.*|live.*|acoustic.*|instrumental.*|extended.*)$/i, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleanArtist && !cleanTitle) return ''
  return `${cleanArtist}::${cleanTitle}`
}

export function recordDjPlayedTrack(artist: string, title: string): void {
  const key = normalizeDjTrackKey(artist, title)
  if (!key || key === '::') return
  const now = Date.now()
  db()
    .prepare(
      `INSERT INTO dj_played_history(track_key, artist, title, played_at) VALUES(?,?,?,?)
       ON CONFLICT(track_key) DO UPDATE SET
         artist=CASE WHEN excluded.artist!='' THEN excluded.artist ELSE artist END,
         title=CASE WHEN excluded.title!='' THEN excluded.title ELSE title END,
         played_at=excluded.played_at`
    )
    .run(key, (artist || '').trim(), (title || '').trim(), now)
}

export function recordDjPlayedBatch(items: { artist: string; title: string }[]): void {
  if (!items.length) return
  const now = Date.now()
  const stmt = db().prepare(
    `INSERT INTO dj_played_history(track_key, artist, title, played_at) VALUES(?,?,?,?)
     ON CONFLICT(track_key) DO UPDATE SET
       artist=CASE WHEN excluded.artist!='' THEN excluded.artist ELSE artist END,
       title=CASE WHEN excluded.title!='' THEN excluded.title ELSE title END,
       played_at=excluded.played_at`
  )
  db().transaction((rows: { artist: string; title: string }[]) => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const key = normalizeDjTrackKey(r.artist, r.title)
      if (!key || key === '::') continue
      stmt.run(key, (r.artist || '').trim(), (r.title || '').trim(), now + i)
    }
    // Keep table compact (most recent 600 unique tracks)
    db()
      .prepare(
        `DELETE FROM dj_played_history
         WHERE track_key NOT IN (SELECT track_key FROM dj_played_history ORDER BY played_at DESC LIMIT 600)`
      )
      .run()
  })(items)
}

export function listDjPlayedHistory(limit = 200): {
  trackKey: string
  artist: string
  title: string
  playedAt: number
}[] {
  const safeLimit = Math.max(1, Math.min(500, Math.round(limit)))
  return (
    db()
      .prepare('SELECT track_key, artist, title, played_at FROM dj_played_history ORDER BY played_at DESC LIMIT ?')
      .all(safeLimit) as { track_key: string; artist: string; title: string; played_at: number }[]
  ).map((r) => ({
    trackKey: r.track_key,
    artist: r.artist,
    title: r.title,
    playedAt: r.played_at
  }))
}

export function hydrateTracks(tracks: Track[]): Track[] {
  if (!tracks.length) return tracks
  upsertTracks(tracks)
  const uniqueIds = [...new Set(tracks.map((t) => t.id).filter(Boolean))]
  const likedSet = new Set<string>()
  const cachedSet = new Set<string>()
  const addedMap = new Map<string, number>()

  // Query ONLY the requested track IDs in chunks instead of full-table scans
  const CHUNK = 400
  for (let i = 0; i < uniqueIds.length; i += CHUNK) {
    const slice = uniqueIds.slice(i, i + CHUNK)
    const placeholders = slice.map(() => '?').join(',')
    const rows = db()
      .prepare(`SELECT id, liked, cached_path, added_at FROM tracks WHERE id IN (${placeholders})`)
      .all(...slice) as { id: string; liked: number; cached_path: string | null; added_at: number | null }[]
    for (const r of rows) {
      if (r.liked) likedSet.add(r.id)
      if (r.cached_path) cachedSet.add(r.id)
      if (r.added_at && r.added_at > 0) addedMap.set(r.id, r.added_at)
    }
  }

  // Query ONLY matching offline_tracks keys/IDs (eliminates O(N_offline) existsSync storms on main thread!)
  const offlineKeySet = new Set<string>()
  const trackKeys = [...new Set(tracks.map((t) => makeOfflineTrackKey(t)).filter(Boolean))]
  for (let i = 0; i < trackKeys.length; i += CHUNK) {
    const slice = trackKeys.slice(i, i + CHUNK)
    const placeholders = slice.map(() => '?').join(',')
    const rows = db()
      .prepare(`SELECT track_key, track_id FROM offline_tracks WHERE track_key IN (${placeholders})`)
      .all(...slice) as { track_key: string; track_id: string }[]
    for (const r of rows) {
      offlineKeySet.add(r.track_key)
      if (r.track_id) cachedSet.add(r.track_id)
    }
  }
  for (let i = 0; i < uniqueIds.length; i += CHUNK) {
    const slice = uniqueIds.slice(i, i + CHUNK)
    const placeholders = slice.map(() => '?').join(',')
    const rows = db()
      .prepare(`SELECT track_key, track_id FROM offline_tracks WHERE track_id IN (${placeholders})`)
      .all(...slice) as { track_key: string; track_id: string }[]
    for (const r of rows) {
      offlineKeySet.add(r.track_key)
      if (r.track_id) cachedSet.add(r.track_id)
    }
  }

  return tracks.map((t) => ({
    ...t,
    liked: likedSet.has(t.id),
    cached: cachedSet.has(t.id) || offlineKeySet.has(makeOfflineTrackKey(t)) || t.source === 'local',
    addedAt: t.addedAt && t.addedAt > 0 ? t.addedAt : addedMap.get(t.id)
  }))
}

export function getTrack(id: string): (Track & { cachedPath?: string }) | null {
  const r = db().prepare('SELECT * FROM tracks WHERE id=?').get(id) as any
  if (!r) return null
  return { ...toTrack(r), cachedPath: r.cached_path ?? undefined }
}

export function saveLocalPlaylist(title: string, tracks: Track[], sourceUrl = '', description = ''): LocalPlaylist {
  const now = Date.now()
  const stampedTracks = tracks.map((t, pos) => ({
    ...t,
    addedAt:
      t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0
        ? Math.round(Number(t.addedAt))
        : now - pos * 1000
  }))
  upsertTracks(stampedTracks, { updateAddedAt: true })
  const cover = stampedTracks.find((t) => t.cover)?.cover ?? ''
  const cleanTitle = title.trim().slice(0, 80) || 'Мой плейлист'
  const cleanDesc = description.trim().slice(0, 250)
  const cloudKey = sourceUrl.startsWith('daylist:') ? '' : `pl_${now}_${randomUUID().slice(0, 8)}`
  const info = db()
    .prepare('INSERT INTO playlists(title,description,cover,source_url,created_at,cloud_key) VALUES(?,?,?,?,?,?)')
    .run(cleanTitle, cleanDesc, cover, sourceUrl, now, cloudKey)
  const id = Number(info.lastInsertRowid)
  const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position,added_at) VALUES(?,?,?,?)')
  db().transaction((list: Track[]) => {
    list.forEach((t, pos) => {
      const ts = t.addedAt && Number.isFinite(t.addedAt) && t.addedAt > 0 ? Math.round(t.addedAt) : now - pos * 1000
      ins.run(id, t.id, pos, ts)
    })
  })(stampedTracks)
  const count = (db().prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE playlist_id=?').get(id) as { c: number }).c
  return { id, title: cleanTitle, description: cleanDesc, cover, sourceUrl, count, createdAt: now, cloudKey }
}

/**
 * Reuses an existing imported playlist when `sourceUrl` already exists (prevents duplicate rows on re-import
 * while preserving the playlist `id` and `cloud_key` for Wave Sync v2).
 */
export function saveOrUpdateImportedPlaylist(
  title: string,
  tracks: Track[],
  sourceUrl = '',
  description = ''
): LocalPlaylist {
  const cleanSource = (sourceUrl || '').trim()
  if (
    !cleanSource ||
    cleanSource.startsWith('daylist:') ||
    cleanSource === 'radio' ||
    cleanSource === 'ai_dj'
  ) {
    return saveLocalPlaylist(title, tracks, sourceUrl, description)
  }

  const existing = db()
    .prepare('SELECT id, title, description, cover, created_at, cloud_key FROM playlists WHERE source_url=? LIMIT 1')
    .get(cleanSource) as
    | { id: number; title: string; description: string | null; cover: string | null; created_at: number; cloud_key: string | null }
    | undefined

  if (!existing) {
    return saveLocalPlaylist(title, tracks, cleanSource, description)
  }

  const now = Date.now()
  const stampedTracks = tracks.map((t, pos) => ({
    ...t,
    addedAt:
      t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0
        ? Math.round(Number(t.addedAt))
        : now - pos * 1000
  }))
  upsertTracks(stampedTracks, { updateAddedAt: true })

  const cleanTitle = title.trim().slice(0, 80) || existing.title || 'Мой плейлист'
  const cleanDesc = (description.trim() || existing.description || '').slice(0, 250)
  const cover = stampedTracks.find((t) => t.cover)?.cover || existing.cover || ''
  const cloudKey = existing.cloud_key || `pl_${now}_${randomUUID().slice(0, 8)}`

  const del = db().prepare('DELETE FROM playlist_tracks WHERE playlist_id=?')
  const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position,added_at) VALUES(?,?,?,?)')
  const upd = db().prepare('UPDATE playlists SET title=?, description=?, cover=?, cloud_key=? WHERE id=?')
  db().transaction((list: Track[]) => {
    upd.run(cleanTitle, cleanDesc, cover, cloudKey, existing.id)
    del.run(existing.id)
    list.forEach((t, pos) => {
      const ts = t.addedAt && Number.isFinite(t.addedAt) && t.addedAt > 0 ? Math.round(t.addedAt) : now - pos * 1000
      ins.run(existing.id, t.id, pos, ts)
    })
  })(stampedTracks)

  const count = (
    db().prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE playlist_id=?').get(existing.id) as { c: number }
  ).c
  return {
    id: existing.id,
    title: cleanTitle,
    description: cleanDesc,
    cover,
    sourceUrl: cleanSource,
    count,
    createdAt: existing.created_at,
    cloudKey
  }
}

export function upsertDaylistPlaylist(title: string, tracks: Track[], description = '', daylistMeta?: { timeOfDay: string; lastUpdated: number; nextUpdateAt: number }): LocalPlaylist {
  upsertTracks(tracks)
  const cover = tracks.find((t) => t.cover)?.cover ?? ''
  const now = Date.now()
  const cleanTitle = title.trim().slice(0, 80) || 'Daylist'
  const cleanDesc = description.trim().slice(0, 250)
  
  // Store daylist metadata in source_url as JSON: "daylist:{...}"
  const sourceUrl = daylistMeta ? `daylist:${JSON.stringify(daylistMeta)}` : 'daylist:'
  
  // Find and delete existing daylist
  const existing = db()
    .prepare("SELECT id FROM playlists WHERE source_url LIKE 'daylist:%'")
    .get() as { id: number } | undefined
  
  if (existing) {
    deleteLocalPlaylist(existing.id)
  }
  
  // Create new daylist
  const info = db()
    .prepare('INSERT INTO playlists(title,description,cover,source_url,created_at) VALUES(?,?,?,?,?)')
    .run(cleanTitle, cleanDesc, cover, sourceUrl, now)
  const id = Number(info.lastInsertRowid)
  const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position) VALUES(?,?,?)')
  db().transaction((list: Track[]) => {
    list.forEach((t, pos) => ins.run(id, t.id, pos))
  })(tracks)
  const count = (db().prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE playlist_id=?').get(id) as { c: number }).c
  
  const result: LocalPlaylist = { id, title: cleanTitle, description: cleanDesc, cover, sourceUrl, count, createdAt: now }
  if (daylistMeta) {
    result.isDaylist = true
    result.daylistMeta = {
      timeOfDay: daylistMeta.timeOfDay as 'morning' | 'afternoon' | 'evening' | 'night',
      lastUpdated: daylistMeta.lastUpdated,
      nextUpdateAt: daylistMeta.nextUpdateAt
    }
  }
  return result
}


function parseDaylistMeta(sourceUrl: string): { isDaylist: boolean; daylistMeta?: { timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night'; lastUpdated: number; nextUpdateAt: number } } {
  if (!sourceUrl?.startsWith('daylist:')) {
    return { isDaylist: false }
  }
  const metaStr = sourceUrl.slice(8)
  if (!metaStr) {
    return { isDaylist: true }
  }
  try {
    const meta = JSON.parse(metaStr)
    return {
      isDaylist: true,
      daylistMeta: {
        timeOfDay: meta.timeOfDay as 'morning' | 'afternoon' | 'evening' | 'night',
        lastUpdated: meta.lastUpdated,
        nextUpdateAt: meta.nextUpdateAt
      }
    }
  } catch {
    return { isDaylist: true }
  }
}

export function getLocalPlaylistById(id: number): LocalPlaylist | null {
  const cleanId = Math.round(Number(id) || 0)
  if (cleanId <= 0) return null
  const r = db()
    .prepare(
      `SELECT p.id, p.title, p.description, p.cover, p.source_url, p.created_at, p.cloud_key, COUNT(pt.track_id) count
       FROM playlists p LEFT JOIN playlist_tracks pt ON pt.playlist_id=p.id
       WHERE p.id=?
       GROUP BY p.id`
    )
    .get(cleanId) as any
  if (!r) return null
  const { isDaylist, daylistMeta } = parseDaylistMeta(r.source_url ?? '')
  const result: LocalPlaylist = {
    id: r.id,
    title: r.title,
    description: r.description ?? '',
    cover: r.cover ?? '',
    sourceUrl: r.source_url ?? '',
    count: r.count ?? 0,
    createdAt: r.created_at,
    cloudKey: r.cloud_key ? String(r.cloud_key) : undefined
  }
  if (isDaylist) {
    result.isDaylist = true
    if (daylistMeta) result.daylistMeta = daylistMeta
  }
  return result
}

export function listLocalPlaylists(): LocalPlaylist[] {
  return db()
    .prepare(
      `SELECT p.id, p.title, p.description, p.cover, p.source_url, p.created_at, p.cloud_key, COUNT(pt.track_id) count
       FROM playlists p LEFT JOIN playlist_tracks pt ON pt.playlist_id=p.id
       GROUP BY p.id ORDER BY p.created_at DESC`
    )
    .all()
    .map((r: any) => {
      const { isDaylist, daylistMeta } = parseDaylistMeta(r.source_url ?? '')
      const result: LocalPlaylist = {
        id: r.id,
        title: r.title,
        description: r.description ?? '',
        cover: r.cover ?? '',
        sourceUrl: r.source_url ?? '',
        count: r.count ?? 0,
        createdAt: r.created_at,
        cloudKey: r.cloud_key ? String(r.cloud_key) : undefined
      }
      if (isDaylist) {
        result.isDaylist = true
        if (daylistMeta) result.daylistMeta = daylistMeta
      }
      return result
    })
}

export function getLocalPlaylistTracks(id: number): Track[] {
  return db()
    .prepare(
      `SELECT t.*, pt.added_at AS playlist_added_at FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id
       WHERE pt.playlist_id=? ORDER BY pt.position ASC`
    )
    .all(id)
    .map(toTrack)
}

export function updateLocalPlaylist(
  id: number,
  patch: { title: string; description: string; cover?: string }
): LocalPlaylist | null {
  const cleanId = Math.round(Number(id) || 0)
  if (cleanId <= 0) return null
  const existing = getLocalPlaylistById(cleanId)
  if (!existing) return null
  const nextTitle = patch.title.trim().slice(0, 80)
  if (!nextTitle) return null
  const nextDesc = patch.description.trim().slice(0, 250)
  const nextCover = patch.cover !== undefined ? patch.cover : existing.cover
  db()
    .prepare('UPDATE playlists SET title=?, description=?, cover=? WHERE id=?')
    .run(nextTitle, nextDesc, nextCover, cleanId)
  return getLocalPlaylistById(cleanId)
}

export function deleteLocalPlaylist(id: number): void {
  const cleanId = Math.round(Number(id) || 0)
  if (cleanId <= 0) return
  db().transaction((playlistId: number) => {
    db().prepare('DELETE FROM playlist_tracks WHERE playlist_id=?').run(playlistId)
    db().prepare('DELETE FROM playlists WHERE id=?').run(playlistId)
  })(cleanId)
}

export function addTrackToLocalPlaylist(playlistId: number, track: Track) {
  return db().transaction(() => {
    const playlist = getLocalPlaylistById(playlistId)
    if (!playlist) throw new Error('Плейлист не найден')
    const exists = db().prepare('SELECT 1 FROM playlist_tracks WHERE playlist_id=? AND track_id=?').get(playlistId, track.id)
    if (!exists) {
      const addedAt =
        track.addedAt && Number.isFinite(Number(track.addedAt)) && Number(track.addedAt) > 0
          ? Math.round(Number(track.addedAt))
          : Date.now()
      upsertTracks([{ ...track, addedAt }])
      db().prepare(`INSERT INTO playlist_tracks(playlist_id, track_id, position, added_at)
        SELECT ?, ?, COALESCE(MAX(position), -1) + 1, ? FROM playlist_tracks WHERE playlist_id=?`)
        .run(playlistId, track.id, addedAt, playlistId)
      if (!playlist.cover && track.cover) {
        db().prepare('UPDATE playlists SET cover=? WHERE id=?').run(track.cover, playlistId)
      }
    }
    return { added: !exists, tracks: getLocalPlaylistTracks(playlistId), playlist: getLocalPlaylistById(playlistId) }
  })()
}

export function removeTrackFromLocalPlaylist(
  playlistId: number,
  trackId: string
): { tracks: Track[]; playlist: LocalPlaylist | null } {
  const cleanId = Math.round(Number(playlistId) || 0)
  const cleanTrackId = String(trackId || '').trim()
  if (cleanId <= 0 || !cleanTrackId) {
    return { tracks: cleanId > 0 ? getLocalPlaylistTracks(cleanId) : [], playlist: getLocalPlaylistById(cleanId) }
  }
  db().transaction((pid: number, tid: string) => {
    db().prepare('DELETE FROM playlist_tracks WHERE playlist_id=? AND track_id=?').run(pid, tid)
  })(cleanId, cleanTrackId)
  const tracks = getLocalPlaylistTracks(cleanId)
  const cur = getLocalPlaylistById(cleanId)
  // If cover was NOT a custom user cover and is now empty or broken, refresh fallback cover from remaining tracks
  if (cur && !cur.cover.startsWith('wave://playlist-cover/') && !/^https:\/\/www\.deezer\.com\/playlist\/\d+$/.test(cur.sourceUrl)) {
    const firstCover = tracks.find((t) => t.cover)?.cover ?? ''
    if (!cur.cover || (tracks.length > 0 && !tracks.some((t) => t.cover === cur.cover))) {
      db().prepare('UPDATE playlists SET cover=? WHERE id=?').run(firstCover, cleanId)
    }
  }
  return { tracks, playlist: getLocalPlaylistById(cleanId) }
}

export function saveRecentRadio(station: TrackRadioStation, maxKeep = 6): TrackRadioStation[] {
  const safeId = String(station.id || station.seedTrack?.id || '').trim()
  if (!safeId || !station.seedTrack) return listRecentRadios(maxKeep)
  const now = station.updatedAt || Date.now()
  db()
    .prepare(
      `INSERT INTO recent_radios(
         id, custom_title, seed_track_json, tracks_json, featured_artists_json, side_covers_json, total_duration_sec, updated_at
       ) VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         custom_title=excluded.custom_title,
         seed_track_json=excluded.seed_track_json,
         tracks_json=excluded.tracks_json,
         featured_artists_json=excluded.featured_artists_json,
         side_covers_json=excluded.side_covers_json,
         total_duration_sec=excluded.total_duration_sec,
         updated_at=excluded.updated_at`
    )
    .run(
      safeId,
      String(station.customTitle || '').trim(),
      JSON.stringify(station.seedTrack),
      JSON.stringify(station.tracks ?? []),
      JSON.stringify(station.featuredArtists ?? []),
      JSON.stringify(station.sideCovers ?? []),
      Math.max(0, Math.round(station.totalDurationSec || 0)),
      now
    )

  // Keep only the most recent `maxKeep` (default 6) radio stations
  db()
    .prepare(
      `DELETE FROM recent_radios
       WHERE id NOT IN (SELECT id FROM recent_radios ORDER BY updated_at DESC LIMIT ?)`
    )
    .run(Math.max(1, Math.min(20, maxKeep)))

  return listRecentRadios(maxKeep)
}

export function listRecentRadios(limit = 6): TrackRadioStation[] {
  const safeLimit = Math.max(1, Math.min(20, Math.round(limit)))
  const rows = db()
    .prepare(
      `SELECT id, custom_title, seed_track_json, tracks_json, featured_artists_json, side_covers_json, total_duration_sec, updated_at
       FROM recent_radios
       ORDER BY updated_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as {
    id: string
    custom_title?: string
    seed_track_json: string
    tracks_json: string
    featured_artists_json: string
    side_covers_json: string
    total_duration_sec: number
    updated_at: number
  }[]

  const out: TrackRadioStation[] = []
  for (const r of rows) {
    try {
      const rawSeed = JSON.parse(r.seed_track_json) as Track
      const rawTracks = JSON.parse(r.tracks_json) as Track[]
      const featuredArtists = JSON.parse(r.featured_artists_json) as string[]
      const sideCovers = JSON.parse(r.side_covers_json) as string[]
      if (!rawSeed?.id || !Array.isArray(rawTracks)) continue
      const hydratedSeed = hydrateTracks([rawSeed])[0] ?? rawSeed
      const hydratedTracks = rawTracks.length ? hydrateTracks(rawTracks) : [hydratedSeed]
      out.push({
        id: r.id,
        customTitle: r.custom_title ? String(r.custom_title) : undefined,
        seedTrack: hydratedSeed,
        tracks: hydratedTracks,
        featuredArtists: Array.isArray(featuredArtists) ? featuredArtists : [],
        sideCovers: Array.isArray(sideCovers) ? sideCovers : [],
        totalDurationSec:
          Number(r.total_duration_sec) || hydratedTracks.reduce((sum, t) => sum + Math.max(0, Number(t.duration) || 0), 0),
        updatedAt: Number(r.updated_at) || Date.now()
      })
    } catch {
      /* skip corrupt row */
    }
  }
  return out
}

function resolveFollowedArtistKey(artist: {
  id?: string | number
  deezerId?: number
  name?: string
}): { id: string; deezerId: number; nameKey: string } {
  const cleanName = String(artist?.name || '').trim()
  const nameKey = cleanName ? `name:${cleanName.toLowerCase()}` : ''
  const rawDz = Number(artist?.deezerId ?? artist?.id)
  if (Number.isFinite(rawDz) && rawDz > 0) {
    const dzId = Math.round(rawDz)
    return { id: String(dzId), deezerId: dzId, nameKey }
  }
  const rawStrId = typeof artist?.id === 'string' ? artist.id.trim() : ''
  if (rawStrId && rawStrId !== '0') {
    const parsedNum = /^\d+$/.test(rawStrId) ? Number(rawStrId) : 0
    return {
      id: rawStrId,
      deezerId: Number.isFinite(parsedNum) && parsedNum > 0 ? Math.round(parsedNum) : 0,
      nameKey
    }
  }
  return { id: nameKey, deezerId: 0, nameKey }
}

export function listFollowedArtists(): FollowedArtist[] {
  const rows = db()
    .prepare(
      `SELECT id, deezer_id, name, picture, fans, created_at
       FROM followed_artists
       ORDER BY created_at DESC, name COLLATE NOCASE ASC`
    )
    .all() as {
    id: string
    deezer_id: number
    name: string
    picture: string
    fans: number
    created_at: number
  }[]
  return rows.map((r) => {
    const id = String(r.id || '')
    const parsedDz = Number(r.deezer_id) || (/^\d+$/.test(id) ? Number(id) : 0)
    const pic = String(r.picture || '')
    const ts = Number(r.created_at) || 0
    return {
      id,
      deezerId: parsedDz,
      name: String(r.name || ''),
      picture: pic,
      pictureUrl: pic,
      fans: Number(r.fans) || 0,
      createdAt: ts,
      addedAt: ts
    }
  })
}

export function followArtist(
  artist: ArtistSummary | { id?: string | number; deezerId?: number; name: string; picture?: string; pictureUrl?: string; fans?: number }
): FollowedArtist[] {
  const name = String(artist?.name || '').trim().slice(0, 160)
  if (!name) return listFollowedArtists()
  const key = resolveFollowedArtistKey(artist)
  if (!key.id) return listFollowedArtists()
  const picture = String(('picture' in artist ? artist.picture : '') || ('pictureUrl' in artist ? artist.pictureUrl : '') || '').trim()
  const fans = Math.max(0, Math.round(Number(artist?.fans) || 0))
  const now = Date.now()

  db().transaction(() => {
    // If artist was previously stored under fallback name: key and now has a Deezer ID, deduplicate cleanly
    if (key.deezerId > 0 && key.nameKey && key.nameKey !== key.id) {
      db().prepare('DELETE FROM followed_artists WHERE id=?').run(key.nameKey)
    }
    db()
      .prepare(
        `INSERT INTO followed_artists(id, deezer_id, name, picture, fans, created_at)
         VALUES(?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           deezer_id=CASE WHEN excluded.deezer_id>0 THEN excluded.deezer_id ELSE deezer_id END,
           name=excluded.name,
           picture=CASE WHEN excluded.picture!='' THEN excluded.picture ELSE picture END,
           fans=CASE WHEN excluded.fans>0 THEN excluded.fans ELSE fans END,
           created_at=excluded.created_at`
      )
      .run(key.id, key.deezerId, name, picture, fans, now)
  })()

  try {
    db().pragma('wal_checkpoint(PASSIVE)')
  } catch {
    /* ignore */
  }
  return listFollowedArtists()
}

export function unfollowArtist(artistId: string | number): FollowedArtist[] {
  const rawStr = String(artistId ?? '').trim()
  if (!rawStr) return listFollowedArtists()
  const numId = /^\d+$/.test(rawStr) ? Math.round(Number(rawStr)) : 0
  if (numId > 0) {
    db().prepare('DELETE FROM followed_artists WHERE id=? OR deezer_id=?').run(rawStr, numId)
  } else {
    db().prepare('DELETE FROM followed_artists WHERE id=? OR LOWER(name)=LOWER(?)').run(rawStr, rawStr.replace(/^name:/i, ''))
  }
  try {
    db().pragma('wal_checkpoint(PASSIVE)')
  } catch {
    /* ignore */
  }
  return listFollowedArtists()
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

export function listTrackMoments(trackKey: string): TrackMoment[] {
  const cleanKey = trackKey.trim()
  if (!cleanKey) return []
  return (
    db()
      .prepare(
        'SELECT id, track_key, start_sec, end_sec, label, created_at FROM track_moments WHERE track_key=? ORDER BY start_sec ASC, id ASC'
      )
      .all(cleanKey) as {
      id: number
      track_key: string
      start_sec: number
      end_sec: number
      label: string
      created_at: number
    }[]
  ).map((r) => ({
    id: r.id,
    trackKey: r.track_key,
    startSec: Number(r.start_sec) || 0,
    endSec: Number(r.end_sec) || 0,
    label: r.label ? r.label : undefined,
    createdAt: r.created_at
  }))
}

export function addTrackMoment(
  trackKey: string,
  startSec: number,
  endSec: number,
  label?: string,
  maxDuration?: number
): AddMomentResult {
  const cleanKey = trackKey.trim()
  if (!cleanKey) {
    return { ok: false, moments: [], error: 'Некорректный ключ трека' }
  }
  const start = Math.round(Number(startSec) * 10) / 10
  const end = Math.round(Number(endSec) * 10) / 10
  const existing = listTrackMoments(cleanKey)

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) {
    return { ok: false, moments: existing, error: 'Начало отрезка должно быть ≥ 0' }
  }
  if (end <= start + 1) {
    return { ok: false, moments: existing, error: 'Длительность отрезка должна быть больше 1 секунды' }
  }
  if (typeof maxDuration === 'number' && Number.isFinite(maxDuration) && maxDuration > 0 && end > maxDuration + 0.5) {
    return { ok: false, moments: existing, error: 'Конец отрезка выходит за длительность трека' }
  }
  const clampedEnd =
    typeof maxDuration === 'number' && Number.isFinite(maxDuration) && maxDuration > 0
      ? Math.min(end, Math.round(maxDuration * 10) / 10)
      : end
  if (clampedEnd <= start + 1) {
    return { ok: false, moments: existing, error: 'Длительность отрезка должна быть больше 1 секунды' }
  }

  const overlaps = existing.some((m) => start < m.endSec && clampedEnd > m.startSec)
  if (overlaps) {
    return { ok: false, moments: existing, error: 'Отрезок пересекается с уже сохранённым моментом' }
  }

  const cleanLabel = (label ?? '').trim().slice(0, 80)
  const now = Date.now()
  const insertTx = db().transaction(() => {
    const info = db()
      .prepare('INSERT INTO track_moments(track_key, start_sec, end_sec, label, created_at) VALUES(?,?,?,?,?)')
      .run(cleanKey, start, clampedEnd, cleanLabel, now)
    return Number(info.lastInsertRowid)
  })
  const id = insertTx()
  const moment: TrackMoment = {
    id,
    trackKey: cleanKey,
    startSec: start,
    endSec: clampedEnd,
    label: cleanLabel || undefined,
    createdAt: now
  }
  return {
    ok: true,
    moment,
    moments: listTrackMoments(cleanKey)
  }
}

export function deleteTrackMoment(id: number): void {
  db().prepare('DELETE FROM track_moments WHERE id=?').run(id)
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
    const now = Date.now()
    const stamped = tracks.map((t, idx) => ({
      ...t,
      addedAt: t.addedAt && t.addedAt > 0 ? Math.round(t.addedAt) : now - idx * 1000
    }))
    upsertTracks(stamped, { updateAddedAt: true })
    const stmt = db().prepare('UPDATE tracks SET liked=1, added_at=COALESCE(NULLIF(added_at, 0), ?) WHERE id=?')
    db().transaction((list: Track[]) => {
      list.forEach((t, idx) => stmt.run(t.addedAt ?? now - idx * 1000, t.id))
    })(stamped)
  }
  return (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
}

export function getDefaultDjModel(provider: DjLlmProvider): string {
  if (provider === 'wave_builtin') return 'wave-ai'
  if (provider === 'openai') return 'gpt-4o-mini'
  if (provider === 'groq') return 'llama-3.3-70b-versatile'
  if (provider === 'openrouter') return 'openrouter/auto'
  return 'gemini-3.8-flash'
}

export function sanitizeDjModelName(provider: DjLlmProvider, raw: unknown): string {
  if (provider === 'wave_builtin') return 'wave-ai'
  const s = typeof raw === 'string' ? raw.trim().slice(0, 120) : ''
  if (!s) return getDefaultDjModel(provider)
  if (provider === 'gemini') {
    const clean = s
      .replace(/^\/+/, '')
      .replace(/^(?:models\/)+/i, '')
      .replace(/\s+/g, '')
      .trim()
    return clean || getDefaultDjModel('gemini')
  }
  return s
}

function normalizeDjProvider(raw: unknown): DjLlmProvider {
  if (
    raw === 'wave_builtin' ||
    raw === 'openai' ||
    raw === 'groq' ||
    raw === 'openrouter' ||
    raw === 'gemini'
  ) {
    return raw
  }
  return 'wave_builtin'
}

function normalizeDjPersona(raw: unknown): DjPersona {
  if (raw === 'sassy_critic' || raw === 'music_geek' || raw === 'night_host') return raw
  return 'night_host'
}

function normalizeDjVoice(raw: unknown, voiceEnabled?: unknown): DjVoice {
  if (voiceEnabled === false && raw !== 'dmitry' && raw !== 'svetlana') return 'off'
  if (raw === 'off') return 'off'
  if (raw === 'svetlana' || raw === 'female') return 'svetlana'
  if (raw === 'dmitry' || raw === 'male') return 'dmitry'
  return voiceEnabled === false ? 'off' : 'dmitry'
}

function maskApiKey(key: string): string {
  const clean = key.trim()
  if (!clean) return ''
  if (clean.length <= 8) return '••••••••'
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`
}

const DEFAULT_SETTINGS: AppSettings = {
  crossSyncLikes: false,
  preferGlobalUncensored: true,
  yandexQuality: '320',
  superWaveMix: { yandex: 35, spotify: 30, soundcloud: 20, local: 15 },
  minimizeToTray: true,
  aiDjEnabled: false,
  aiDjVoiceEnabled: true,
  aiDjPersona: 'night_host',
  aiDjFrequency: 3,
  aiDjVoice: 'dmitry',
  aiDjProvider: 'wave_builtin',
  aiDjModel: getDefaultDjModel('wave_builtin'),
  aiDjHasKey: false,
  aiDjKeyMasked: '',
  agentPersona: 'cute_anime',
  agentUserName: '',
  agentTalkativeness: 'rare',
  agentCustomPrompt: '',
  agentHotkey: DEFAULT_AGENT_HOTKEY,
  agentSttIdleUnloadMin: 4,
  agentVoiceEnabled: true,
  agentVoiceVolume: 0.9,
  agentAvatarHair: 'neon_cyan',
  agentAvatarEyes: 'cyan',
  agentAvatarAccessory: 'headphones',
  discordRpcEnabled: true,
  autoGainEnabled: true,
  autoGainLevel: 'standard',
  audioOutputDeviceId: 'default',
  customBgEnabled: false,
  customBgFile: '',
  customBgVersion: 0,
  customBgBlur: 16,
  customBgDim: 55,
  customBgGlassOpacity: 55,
  customBgPauseOnHide: true,
  newYearThemeEnabled: false,
  snowEnabled: false,
  snowIntensity: 65,
  snowSpeed: 1.0,
  snowScale: 1.0,
  discoveryMode: 'balanced',
  waveTimeAdapt: true,
  gameModeEnabled: false,
  suspendGraphicsInBackground: true
}

function djKeyFilePath(): string {
  return join(app.getPath('userData'), 'ai-dj-key.bin')
}

/** Main-process-only helper to decrypt the BYOK API key from safeStorage. Never pass this to renderer! */
export function getDjApiKey(): string {
  if (_cachedDjKey !== null) return _cachedDjKey
  const fp = djKeyFilePath()
  if (!existsSync(fp)) {
    _cachedDjKey = ''
    return ''
  }
  try {
    const buf = readFileSync(fp)
    const tag = buf.subarray(0, 4).toString('ascii')
    const payload = buf.subarray(4)
    if (tag === 'ENC1' && safeStorage.isEncryptionAvailable()) {
      _cachedDjKey = safeStorage.decryptString(payload).trim()
      return _cachedDjKey
    }
    if (tag === 'RAW1') {
      _cachedDjKey = payload.toString('utf-8').trim()
      return _cachedDjKey
    }
  } catch {
    /* ignore */
  }
  _cachedDjKey = ''
  return ''
}

function saveDjApiKey(key: string): void {
  const fp = djKeyFilePath()
  const clean = key.trim()
  _cachedDjKey = clean
  _cachedSettings = null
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
      writeFileSync(fp, Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(clean)]), { mode: 0o600 })
    } else {
      writeFileSync(fp, Buffer.concat([Buffer.from('RAW1'), Buffer.from(clean, 'utf-8')]), { mode: 0o600 })
    }
  } catch {
    /* ignore */
  }
}

export function setDjApiKey(rawKey: string): AppSettings {
  const clean = (rawKey || '').trim()
  saveDjApiKey(clean)
  if (!clean && getSettings().aiDjProvider !== 'wave_builtin') {
    return updateSettings({ aiDjEnabled: false })
  }
  return getSettings()
}

export function getSettings(): AppSettings {
  if (_cachedSettings) {
    return { ..._cachedSettings, superWaveMix: { ..._cachedSettings.superWaveMix } }
  }
  const row = db().prepare("SELECT value FROM settings WHERE key='app'").get() as { value: string } | undefined
  const rawKey = getDjApiKey()
  const aiDjHasKey = Boolean(rawKey)
  const aiDjKeyMasked = maskApiKey(rawKey)
  if (!row) {
    const def: AppSettings = {
      ...DEFAULT_SETTINGS,
      superWaveMix: { ...DEFAULT_SETTINGS.superWaveMix },
      aiDjHasKey,
      aiDjKeyMasked
    }
    _cachedSettings = def
    return { ...def, superWaveMix: { ...def.superWaveMix } }
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<AppSettings> & { aiDjLlmProvider?: string }
    const freq = parsed.aiDjFrequency === 5 || parsed.aiDjFrequency === 8 ? parsed.aiDjFrequency : 3
    const provider = normalizeDjProvider(parsed.aiDjProvider ?? parsed.aiDjLlmProvider)
    const model = sanitizeDjModelName(provider, parsed.aiDjModel)
    const djReady = provider === 'wave_builtin' || aiDjHasKey
    const aiDjVoice = normalizeDjVoice(parsed.aiDjVoice, parsed.aiDjVoiceEnabled)
    const aiDjVoiceEnabled = aiDjVoice !== 'off'
    const resolved: AppSettings = {
      crossSyncLikes: Boolean(parsed.crossSyncLikes),
      preferGlobalUncensored: parsed.preferGlobalUncensored ?? DEFAULT_SETTINGS.preferGlobalUncensored,
      yandexQuality: parsed.yandexQuality === '192' ? '192' : '320',
      superWaveMix: {
        yandex: Number(parsed.superWaveMix?.yandex ?? DEFAULT_SETTINGS.superWaveMix.yandex),
        spotify: Number(parsed.superWaveMix?.spotify ?? DEFAULT_SETTINGS.superWaveMix.spotify),
        soundcloud: Number(parsed.superWaveMix?.soundcloud ?? DEFAULT_SETTINGS.superWaveMix.soundcloud),
        local: Number(parsed.superWaveMix?.local ?? DEFAULT_SETTINGS.superWaveMix.local)
      },
      minimizeToTray: parsed.minimizeToTray ?? DEFAULT_SETTINGS.minimizeToTray,
      aiDjEnabled: djReady ? Boolean(parsed.aiDjEnabled) : false,
      aiDjVoiceEnabled,
      aiDjPersona: normalizeDjPersona(parsed.aiDjPersona),
      aiDjFrequency: freq,
      aiDjVoice,
      aiDjProvider: provider,
      aiDjModel: model,
      aiDjHasKey,
      aiDjKeyMasked,
      agentPersona:
        parsed.agentPersona !== undefined
          ? normalizeAgentPersona(parsed.agentPersona)
          : DEFAULT_SETTINGS.agentPersona,
      agentUserName: sanitizeUserName(parsed.agentUserName),
      agentTalkativeness: normalizeAgentTalkativeness(parsed.agentTalkativeness),
      agentCustomPrompt: sanitizeCustomCharacter(parsed.agentCustomPrompt),
      agentHotkey: sanitizeHotkeyAccelerator(parsed.agentHotkey) || DEFAULT_AGENT_HOTKEY,
      agentSttIdleUnloadMin: Math.max(
        1,
        Math.min(10, Math.round(Number(parsed.agentSttIdleUnloadMin ?? DEFAULT_SETTINGS.agentSttIdleUnloadMin)))
      ),
      agentVoiceEnabled: parsed.agentVoiceEnabled ?? DEFAULT_SETTINGS.agentVoiceEnabled,
      agentVoiceVolume: Math.max(
        0.05,
        Math.min(1, Math.round(Number(parsed.agentVoiceVolume ?? DEFAULT_SETTINGS.agentVoiceVolume) * 100) / 100)
      ),
      agentAvatarHair: normalizeAgentAvatarHair(parsed.agentAvatarHair),
      agentAvatarEyes: normalizeAgentAvatarEyes(parsed.agentAvatarEyes),
      agentAvatarAccessory: normalizeAgentAvatarAccessory(parsed.agentAvatarAccessory),
      discordRpcEnabled: parsed.discordRpcEnabled ?? DEFAULT_SETTINGS.discordRpcEnabled,
      autoGainEnabled: parsed.autoGainEnabled ?? DEFAULT_SETTINGS.autoGainEnabled,
      autoGainLevel:
        parsed.autoGainLevel === 'quiet' || parsed.autoGainLevel === 'loud' ? parsed.autoGainLevel : 'standard',
      audioOutputDeviceId:
        typeof parsed.audioOutputDeviceId === 'string' && parsed.audioOutputDeviceId.trim()
          ? parsed.audioOutputDeviceId.trim()
          : 'default',
      customBgEnabled: Boolean(parsed.customBgEnabled),
      customBgFile:
        typeof parsed.customBgFile === 'string' && /^background\.(?:gif|webp|png|jpe?g)$/i.test(parsed.customBgFile.trim())
          ? parsed.customBgFile.trim()
          : '',
      customBgVersion: Number.isFinite(Number(parsed.customBgVersion)) ? Number(parsed.customBgVersion) : 0,
      customBgBlur: Math.max(0, Math.min(40, Math.round(Number(parsed.customBgBlur ?? DEFAULT_SETTINGS.customBgBlur)))),
      customBgDim: Math.max(10, Math.min(85, Math.round(Number(parsed.customBgDim ?? DEFAULT_SETTINGS.customBgDim)))),
      customBgGlassOpacity: Math.max(
        20,
        Math.min(90, Math.round(Number(parsed.customBgGlassOpacity ?? DEFAULT_SETTINGS.customBgGlassOpacity)))
      ),
      customBgPauseOnHide: parsed.customBgPauseOnHide ?? DEFAULT_SETTINGS.customBgPauseOnHide,
      newYearThemeEnabled: Boolean(parsed.newYearThemeEnabled),
      snowEnabled: Boolean(parsed.snowEnabled),
      snowIntensity: Math.max(20, Math.min(150, Math.round(Number(parsed.snowIntensity ?? DEFAULT_SETTINGS.snowIntensity)))),
      snowSpeed: Math.max(
        0.5,
        Math.min(2.5, Math.round(Number(parsed.snowSpeed ?? DEFAULT_SETTINGS.snowSpeed) * 100) / 100)
      ),
      snowScale: Math.max(
        0.5,
        Math.min(1.5, Math.round(Number(parsed.snowScale ?? DEFAULT_SETTINGS.snowScale) * 100) / 100)
      ),
      discoveryMode:
        parsed.discoveryMode === 'familiar' || parsed.discoveryMode === 'discovery' ? parsed.discoveryMode : 'balanced',
      waveTimeAdapt: parsed.waveTimeAdapt ?? DEFAULT_SETTINGS.waveTimeAdapt,
      gameModeEnabled: Boolean(parsed.gameModeEnabled),
      suspendGraphicsInBackground: parsed.suspendGraphicsInBackground ?? DEFAULT_SETTINGS.suspendGraphicsInBackground
    }
    _cachedSettings = resolved
    return { ...resolved, superWaveMix: { ...resolved.superWaveMix } }
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      superWaveMix: { ...DEFAULT_SETTINGS.superWaveMix },
      aiDjHasKey,
      aiDjKeyMasked
    }
  }
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const cur = getSettings()
  const rawKey = getDjApiKey()
  const aiDjHasKey = Boolean(rawKey)
  const aiDjKeyMasked = maskApiKey(rawKey)
  const nextProvider = patch.aiDjProvider !== undefined ? normalizeDjProvider(patch.aiDjProvider) : cur.aiDjProvider
  const nextModel =
    typeof patch.aiDjModel === 'string' && patch.aiDjModel.trim()
      ? sanitizeDjModelName(nextProvider, patch.aiDjModel)
      : patch.aiDjProvider !== undefined && patch.aiDjProvider !== cur.aiDjProvider
        ? getDefaultDjModel(nextProvider)
        : sanitizeDjModelName(nextProvider, cur.aiDjModel)
  let nextVoice: DjVoice = cur.aiDjVoice
  let nextVoiceEnabled: boolean = cur.aiDjVoiceEnabled
  if (patch.aiDjVoice !== undefined) {
    nextVoice = normalizeDjVoice(patch.aiDjVoice)
    nextVoiceEnabled = nextVoice !== 'off'
  } else if (patch.aiDjVoiceEnabled !== undefined) {
    nextVoiceEnabled = Boolean(patch.aiDjVoiceEnabled)
    nextVoice = nextVoiceEnabled ? (cur.aiDjVoice === 'off' ? 'dmitry' : cur.aiDjVoice) : 'off'
  }
  const next: AppSettings = {
    crossSyncLikes: patch.crossSyncLikes ?? cur.crossSyncLikes,
    preferGlobalUncensored: patch.preferGlobalUncensored ?? cur.preferGlobalUncensored,
    yandexQuality: patch.yandexQuality ?? cur.yandexQuality,
    superWaveMix: patch.superWaveMix ? { ...cur.superWaveMix, ...patch.superWaveMix } : cur.superWaveMix,
    minimizeToTray: patch.minimizeToTray ?? cur.minimizeToTray,
    aiDjEnabled: nextProvider === 'wave_builtin' || aiDjHasKey ? (patch.aiDjEnabled ?? cur.aiDjEnabled) : false,
    aiDjVoiceEnabled: nextVoiceEnabled,
    aiDjPersona: patch.aiDjPersona !== undefined ? normalizeDjPersona(patch.aiDjPersona) : cur.aiDjPersona,
    aiDjFrequency: patch.aiDjFrequency ?? cur.aiDjFrequency,
    aiDjVoice: nextVoice,
    aiDjProvider: nextProvider,
    aiDjModel: nextModel,
    aiDjHasKey,
    aiDjKeyMasked,
    agentPersona:
      patch.agentPersona !== undefined ? normalizeAgentPersona(patch.agentPersona) : cur.agentPersona,
    agentUserName:
      patch.agentUserName !== undefined ? sanitizeUserName(patch.agentUserName) : cur.agentUserName,
    agentTalkativeness:
      patch.agentTalkativeness !== undefined
        ? normalizeAgentTalkativeness(patch.agentTalkativeness)
        : cur.agentTalkativeness,
    agentCustomPrompt:
      patch.agentCustomPrompt !== undefined
        ? sanitizeCustomCharacter(patch.agentCustomPrompt)
        : cur.agentCustomPrompt,
    agentHotkey:
      patch.agentHotkey !== undefined
        ? sanitizeHotkeyAccelerator(patch.agentHotkey) || cur.agentHotkey
        : cur.agentHotkey,
    agentSttIdleUnloadMin:
      typeof patch.agentSttIdleUnloadMin === 'number' && Number.isFinite(patch.agentSttIdleUnloadMin)
        ? Math.max(1, Math.min(10, Math.round(patch.agentSttIdleUnloadMin)))
        : cur.agentSttIdleUnloadMin,
    agentVoiceEnabled: patch.agentVoiceEnabled ?? cur.agentVoiceEnabled,
    agentVoiceVolume:
      typeof patch.agentVoiceVolume === 'number' && Number.isFinite(patch.agentVoiceVolume)
        ? Math.max(0.05, Math.min(1, Math.round(patch.agentVoiceVolume * 100) / 100))
        : cur.agentVoiceVolume,
    agentAvatarHair:
      patch.agentAvatarHair !== undefined ? normalizeAgentAvatarHair(patch.agentAvatarHair) : cur.agentAvatarHair,
    agentAvatarEyes:
      patch.agentAvatarEyes !== undefined ? normalizeAgentAvatarEyes(patch.agentAvatarEyes) : cur.agentAvatarEyes,
    agentAvatarAccessory:
      patch.agentAvatarAccessory !== undefined
        ? normalizeAgentAvatarAccessory(patch.agentAvatarAccessory)
        : cur.agentAvatarAccessory,
    discordRpcEnabled: patch.discordRpcEnabled ?? cur.discordRpcEnabled,
    autoGainEnabled: patch.autoGainEnabled ?? cur.autoGainEnabled,
    autoGainLevel: patch.autoGainLevel ?? cur.autoGainLevel,
    audioOutputDeviceId:
      typeof patch.audioOutputDeviceId === 'string' && patch.audioOutputDeviceId.trim()
        ? patch.audioOutputDeviceId.trim()
        : cur.audioOutputDeviceId,
    customBgEnabled: patch.customBgEnabled ?? cur.customBgEnabled,
    customBgFile:
      typeof patch.customBgFile === 'string'
        ? /^background\.(?:gif|webp|png|jpe?g)$/i.test(patch.customBgFile.trim())
          ? patch.customBgFile.trim()
          : ''
        : cur.customBgFile,
    customBgVersion:
      typeof patch.customBgVersion === 'number' && Number.isFinite(patch.customBgVersion)
        ? patch.customBgVersion
        : cur.customBgVersion,
    customBgBlur:
      typeof patch.customBgBlur === 'number' && Number.isFinite(patch.customBgBlur)
        ? Math.max(0, Math.min(40, Math.round(patch.customBgBlur)))
        : cur.customBgBlur,
    customBgDim:
      typeof patch.customBgDim === 'number' && Number.isFinite(patch.customBgDim)
        ? Math.max(10, Math.min(85, Math.round(patch.customBgDim)))
        : cur.customBgDim,
    customBgGlassOpacity:
      typeof patch.customBgGlassOpacity === 'number' && Number.isFinite(patch.customBgGlassOpacity)
        ? Math.max(20, Math.min(90, Math.round(patch.customBgGlassOpacity)))
        : cur.customBgGlassOpacity,
    customBgPauseOnHide: patch.customBgPauseOnHide ?? cur.customBgPauseOnHide,
    newYearThemeEnabled: patch.newYearThemeEnabled ?? cur.newYearThemeEnabled,
    snowEnabled: patch.snowEnabled ?? cur.snowEnabled,
    snowIntensity:
      typeof patch.snowIntensity === 'number' && Number.isFinite(patch.snowIntensity)
        ? Math.max(20, Math.min(150, Math.round(patch.snowIntensity)))
        : cur.snowIntensity,
    snowSpeed:
      typeof patch.snowSpeed === 'number' && Number.isFinite(patch.snowSpeed)
        ? Math.max(0.5, Math.min(2.5, Math.round(patch.snowSpeed * 100) / 100))
        : cur.snowSpeed,
    snowScale:
      typeof patch.snowScale === 'number' && Number.isFinite(patch.snowScale)
        ? Math.max(0.5, Math.min(1.5, Math.round(patch.snowScale * 100) / 100))
        : cur.snowScale,
    discoveryMode: patch.discoveryMode ?? cur.discoveryMode,
    waveTimeAdapt: patch.waveTimeAdapt ?? cur.waveTimeAdapt,
    gameModeEnabled: patch.gameModeEnabled ?? cur.gameModeEnabled,
    suspendGraphicsInBackground: patch.suspendGraphicsInBackground ?? cur.suspendGraphicsInBackground
  }
  const {
    aiDjHasKey: _has,
    aiDjKeyMasked: _mask,
    ...safeToStore
  } = next
  _cachedSettings = { ...next, superWaveMix: { ...next.superWaveMix } }
  db()
    .prepare("INSERT INTO settings(key,value) VALUES('app',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(safeToStore))
  return next
}

// ---------------------------------------------------------------------------
// Cloud Sync Helpers (Likes, Playlists, Moments, Taste Profile)
// ---------------------------------------------------------------------------

function isRemoteHttpUrl(raw: string): boolean {
  const s = (raw || '').trim()
  return /^https?:\/\//i.test(s)
}

function isLocalTrackForCloud(t: Track | null | undefined): boolean {
  if (!t) return true
  if (t.source === 'local') return true
  const refLower = String(t.ref || '').trim().toLowerCase()
  const idLower = String(t.id || '').trim().toLowerCase()
  return (
    refLower.startsWith('file://') ||
    refLower.startsWith('content://') ||
    /^[a-z]:[\\/]/i.test(refLower) ||
    refLower.startsWith('\\\\') ||
    idLower.startsWith('local:') ||
    idLower.startsWith('local_') ||
    idLower.startsWith('file://') ||
    idLower.startsWith('content://')
  )
}

function sanitizeTrackForCloud(t: Track): Track {
  return {
    id: String(t.id || '').trim(),
    title: String(t.title || '').trim().slice(0, 240),
    artist: String(t.artist || '').trim().slice(0, 240),
    ...(t.artistId ? { artistId: Number(t.artistId) } : {}),
    album: String(t.album || '').trim().slice(0, 240),
    ...(t.albumId ? { albumId: Number(t.albumId) } : {}),
    duration: Number.isFinite(Number(t.duration)) ? Math.max(0, Number(t.duration)) : 0,
    cover: isRemoteHttpUrl(t.cover) ? t.cover.trim() : '',
    genre: String(t.genre || '').trim().slice(0, 80),
    ...(t.bpm ? { bpm: Math.round(Number(t.bpm)) } : {}),
    source: t.source,
    ref: isLocalTrackForCloud(t) ? '' : String(t.ref || '').trim().slice(0, 300),
    ...(t.spotifyId ? { spotifyId: String(t.spotifyId).trim().slice(0, 120) } : {}),
    ...(t.youtubeId ? { youtubeId: String(t.youtubeId).trim().slice(0, 120) } : {}),
    liked: true,
    ...(t.addedAt && Number.isFinite(Number(t.addedAt)) ? { addedAt: Math.round(Number(t.addedAt)) } : {})
  }
}

export function listLikedTracks(): Track[] {
  return db()
    .prepare('SELECT * FROM tracks WHERE liked=1 ORDER BY added_at DESC, title ASC')
    .all()
    .map(toTrack)
    .map(sanitizeTrackForCloud)
}

export function unlikeTracksByIds(ids: string[]): string[] {
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || '').trim()).filter(Boolean))]
  if (cleanIds.length) {
    const stmt = db().prepare('UPDATE tracks SET liked=0 WHERE id=?')
    db().transaction((list: string[]) => {
      for (const id of list) stmt.run(id)
    })(cleanIds)
  }
  return (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
}

export function mergeCloudLikes(tracks: Track[]): string[] {
  if (tracks.length) {
    const valid = tracks.filter(
      (t) =>
        t &&
        typeof t.id === 'string' &&
        t.id.trim().length > 0 &&
        typeof t.title === 'string' &&
        t.title.trim().length > 0 &&
        !isLocalTrackForCloud(t)
    )
    if (valid.length) {
      upsertTracks(valid)
      const stmt = db().prepare(
        'UPDATE tracks SET liked=1, added_at=CASE WHEN COALESCE(added_at, 0)=0 AND ?>0 THEN ? ELSE COALESCE(NULLIF(added_at, 0), ?) END WHERE id=?'
      )
      const now = Date.now()
      db().transaction((list: Track[]) => {
        for (const t of list) {
          const ts = t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0 ? Math.round(Number(t.addedAt)) : now
          stmt.run(ts, ts, now, t.id)
        }
      })(valid)
    }
  }
  return (db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]).map((r) => r.id)
}

export function exportLocalPlaylistsForCloud(): CloudPlaylistPayload[] {
  const all = listLocalPlaylists().filter((pl) => !pl.isDaylist && !pl.sourceUrl.startsWith('daylist:'))
  return all.map((pl) => {
    const clientKey = pl.cloudKey && pl.cloudKey.trim() ? pl.cloudKey.trim() : `pl_${pl.createdAt}_${pl.id}`
    const tracks = getLocalPlaylistTracks(pl.id)
      .filter((t) => !isLocalTrackForCloud(t))
      .map((t) => ({ ...sanitizeTrackForCloud(t), liked: Boolean(t.liked) }))
    let latestMs = Number.isFinite(Number(pl.createdAt)) && pl.createdAt > 0 ? pl.createdAt : Date.now()
    for (const tr of tracks) {
      if (tr.addedAt && Number.isFinite(tr.addedAt) && tr.addedAt > latestMs) {
        latestMs = tr.addedAt
      }
    }
    return {
      clientKey,
      title: pl.title,
      description: pl.description ?? '',
      coverUrl: isRemoteHttpUrl(pl.cover) ? pl.cover.trim() : '',
      sourceUrl: pl.sourceUrl && !pl.sourceUrl.startsWith('daylist:') ? pl.sourceUrl : '',
      tracks,
      createdAt: pl.createdAt,
      updatedAt: new Date(latestMs).toISOString()
    }
  })
}

export function deleteLocalPlaylistsByCloudKeys(keys: string[]): LocalPlaylist[] {
  const cleanKeys = [...new Set((Array.isArray(keys) ? keys : []).map((k) => String(k || '').trim()).filter(Boolean))]
  if (cleanKeys.length) {
    const all = listLocalPlaylists().filter((pl) => !pl.isDaylist && !pl.sourceUrl.startsWith('daylist:'))
    const keySet = new Set(cleanKeys)
    const idsToDelete: number[] = []
    for (const pl of all) {
      const effectiveKey = pl.cloudKey && pl.cloudKey.trim() ? pl.cloudKey.trim() : `pl_${pl.createdAt}_${pl.id}`
      if (keySet.has(effectiveKey)) {
        idsToDelete.push(pl.id)
      }
    }
    if (idsToDelete.length) {
      db().transaction((ids: number[]) => {
        const delTracks = db().prepare('DELETE FROM playlist_tracks WHERE playlist_id=?')
        const delPl = db().prepare('DELETE FROM playlists WHERE id=?')
        for (const id of ids) {
          delTracks.run(id)
          delPl.run(id)
        }
      })(idsToDelete)
    }
  }
  return listLocalPlaylists()
}

export function mergeCloudFollowedArtists(items: FollowedArtist[]): FollowedArtist[] {
  if (Array.isArray(items) && items.length > 0) {
    db().transaction(() => {
      for (const item of items) {
        const name = String(item?.name || '').trim().slice(0, 160)
        if (!name) continue
        const key = resolveFollowedArtistKey({
          id: item.id,
          deezerId: item.deezerId,
          name
        })
        if (!key.id) continue
        const picture = isRemoteHttpUrl(item.picture || item.pictureUrl || '')
          ? String(item.picture || item.pictureUrl || '').trim()
          : ''
        const fans = Math.max(0, Math.round(Number(item.fans) || 0))
        const ts = Math.max(0, Math.round(Number(item.createdAt || item.addedAt) || Date.now()))
        if (key.deezerId > 0 && key.nameKey && key.nameKey !== key.id) {
          db().prepare('DELETE FROM followed_artists WHERE id=?').run(key.nameKey)
        }
        db()
          .prepare(
            `INSERT INTO followed_artists(id, deezer_id, name, picture, fans, created_at)
             VALUES(?,?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET
               deezer_id=CASE WHEN excluded.deezer_id>0 THEN excluded.deezer_id ELSE deezer_id END,
               name=CASE WHEN excluded.name!='' THEN excluded.name ELSE name END,
               picture=CASE WHEN picture='' AND excluded.picture!='' THEN excluded.picture ELSE picture END,
               fans=CASE WHEN excluded.fans>fans THEN excluded.fans ELSE fans END,
               created_at=CASE WHEN excluded.created_at>created_at THEN excluded.created_at ELSE created_at END`
          )
          .run(key.id, key.deezerId, name, picture, fans, ts)
      }
    })()
  }
  return listFollowedArtists()
}

export function mergeCloudPlaylists(items: CloudPlaylistPayload[]): LocalPlaylist[] {
  if (!items.length) return listLocalPlaylists()
  db().transaction(() => {
    for (const item of items) {
      const key = String(item?.clientKey || '').trim().slice(0, 120)
      const title = String(item?.title || '').trim().slice(0, 80)
      if (!key || !title || item.sourceUrl?.startsWith('daylist:')) continue

      const desc = String(item.description || '').trim().slice(0, 250)
      const cover = isRemoteHttpUrl(item.coverUrl) ? item.coverUrl.trim() : ''
      const srcUrl = String(item.sourceUrl || '').trim().slice(0, 300)
      const createdAt = Number.isFinite(Number(item.createdAt)) && Number(item.createdAt) > 0 ? Math.round(Number(item.createdAt)) : Date.now()
      const validTracks = (Array.isArray(item.tracks) ? item.tracks : []).filter(
        (t) => t && typeof t.id === 'string' && t.id.trim() && typeof t.title === 'string' && t.title.trim() && !isLocalTrackForCloud(t)
      )

      let existing = db()
        .prepare('SELECT id, cover FROM playlists WHERE cloud_key=? LIMIT 1')
        .get(key) as { id: number; cover: string } | undefined

      if (!existing) {
        existing = db()
          .prepare("SELECT id, cover FROM playlists WHERE title=? AND ABS(created_at - ?) < 3000 AND COALESCE(source_url, '') NOT LIKE 'daylist:%' LIMIT 1")
          .get(title, createdAt) as { id: number; cover: string } | undefined
        if (existing) {
          db().prepare('UPDATE playlists SET cloud_key=? WHERE id=?').run(key, existing.id)
        }
      }

      if (validTracks.length) {
        upsertTracks(validTracks)
      }

      if (!existing) {
        const effectiveCover = cover || validTracks.find((t) => isRemoteHttpUrl(t.cover))?.cover || ''
        const info = db()
          .prepare('INSERT INTO playlists(title, description, cover, source_url, created_at, cloud_key) VALUES(?,?,?,?,?,?)')
          .run(title, desc, effectiveCover, srcUrl, createdAt, key)
        const pid = Number(info.lastInsertRowid)
        const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id, track_id, position, added_at) VALUES(?,?,?,?)')
        validTracks.forEach((t, pos) => {
          const ts = t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0 ? Math.round(Number(t.addedAt)) : createdAt
          ins.run(pid, t.id, pos, ts)
        })
      } else {
        const localCount = (db().prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE playlist_id=?').get(existing.id) as { c: number }).c
        if (validTracks.length > 0 && localCount === 0) {
          const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id, track_id, position, added_at) VALUES(?,?,?,?)')
          validTracks.forEach((t, pos) => {
            const ts = t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0 ? Math.round(Number(t.addedAt)) : createdAt
            ins.run(existing!.id, t.id, pos, ts)
          })
        } else if (validTracks.length > 0) {
          // Union-add any missing tracks from cloud without erasing local tracks
          let nextPos = (db().prepare('SELECT COALESCE(MAX(position), -1) m FROM playlist_tracks WHERE playlist_id=?').get(existing.id) as { m: number }).m + 1
          const existsStmt = db().prepare('SELECT 1 FROM playlist_tracks WHERE playlist_id=? AND track_id=?')
          const ins = db().prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id, track_id, position, added_at) VALUES(?,?,?,?)')
          for (const t of validTracks) {
            if (!existsStmt.get(existing.id, t.id)) {
              const ts = t.addedAt && Number.isFinite(Number(t.addedAt)) && Number(t.addedAt) > 0 ? Math.round(Number(t.addedAt)) : createdAt
              ins.run(existing.id, t.id, nextPos++, ts)
            }
          }
        }
        if (!existing.cover && cover) {
          db().prepare('UPDATE playlists SET cover=? WHERE id=?').run(cover, existing.id)
        }
      }
    }
  })()
  return listLocalPlaylists()
}

export function listAllTrackMoments(): TrackMoment[] {
  return (
    db()
      .prepare('SELECT id, track_key, start_sec, end_sec, label, created_at FROM track_moments ORDER BY track_key, start_sec ASC, id ASC')
      .all() as {
      id: number
      track_key: string
      start_sec: number
      end_sec: number
      label: string
      created_at: number
    }[]
  ).map((r) => ({
    id: r.id,
    trackKey: r.track_key,
    startSec: Number(r.start_sec) || 0,
    endSec: Number(r.end_sec) || 0,
    label: r.label ? r.label : undefined,
    createdAt: r.created_at
  }))
}

export function mergeCloudMoments(items: CloudMomentInput[]): void {
  if (!items.length) return
  const ins = db().prepare('INSERT INTO track_moments(track_key, start_sec, end_sec, label, created_at) VALUES(?,?,?,?,?)')
  db().transaction((list: CloudMomentInput[]) => {
    for (const item of list) {
      const cleanKey = String(item?.trackId || '').trim().slice(0, 240)
      if (!cleanKey) continue
      const start = Math.max(0, Math.round(Number(item.startSec) * 10) / 10)
      const end = Math.round(Number(item.endSec) * 10) / 10
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start + 1) continue
      const existing = listTrackMoments(cleanKey)
      const overlaps = existing.some((m) => start < m.endSec && end > m.startSec)
      if (overlaps) continue
      const label = String(item.label || '').trim().slice(0, 80)
      const ts = item.updatedAt ? Date.parse(item.updatedAt) || Date.now() : Date.now()
      ins.run(cleanKey, start, end, label, ts)
    }
  })(items)
}

export function exportWaveTasteProfile(): CloudTasteProfilePayload {
  const maps = getWaveTasteMaps()
  const toSorted = (m: Map<string, { name: string; score: number }>, limit: number): CloudTasteEntry[] =>
    [...m.entries()]
      .map(([key, v]) => ({ key, name: v.name, score: Math.round(v.score * 10) / 10 }))
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
      .slice(0, limit)

  const blacklist = listWaveBlacklist().map((b) => ({
    entityType: b.entityType,
    entityKey: b.entityKey,
    displayName: b.displayName,
    createdAt: b.createdAt
  }))

  const listeningTod: Record<string, { artist: string; weight: number; eventCount: number }[]> = {}
  const todRows = db()
    .prepare(
      `SELECT tod, artist, weight_delta, event_count
       FROM user_listening_profile
       WHERE weight_delta <> 0
       ORDER BY tod, ABS(weight_delta) DESC`
    )
    .all() as { tod: string; artist: string; weight_delta: number; event_count: number }[]
  for (const r of todRows) {
    const bucket = (listeningTod[r.tod] ??= [])
    if (bucket.length < 30) {
      bucket.push({
        artist: r.artist,
        weight: Math.round(Number(r.weight_delta) * 10) / 10,
        eventCount: Math.max(1, Math.round(Number(r.event_count) || 1))
      })
    }
  }

  return {
    artists: toSorted(maps.artists, 120),
    genres: toSorted(maps.genres, 40),
    tags: toSorted(maps.tags, 40),
    blacklist,
    listeningTod
  }
}

export function mergeCloudTasteProfile(profile: CloudTasteProfilePayload): void {
  if (!profile) return
  const now = Date.now()
  db().transaction(() => {
    const upsertTaste = db().prepare(
      `INSERT INTO wave_taste_profile(entity_type, entity_key, display_name, score, updated_at)
       VALUES(?, ?, ?, MAX(-80, MIN(200, ?)), ?)
       ON CONFLICT(entity_type, entity_key) DO UPDATE SET
         display_name = CASE WHEN excluded.display_name != '' THEN excluded.display_name ELSE display_name END,
         score = CASE WHEN ABS(excluded.score) > ABS(score) THEN excluded.score ELSE score END,
         updated_at = MAX(updated_at, excluded.updated_at)`
    )
    const upsertPref = db().prepare(
      `INSERT INTO user_preferences(kind, key, weight, last_updated, genre)
       VALUES(?, ?, MAX(-60, MIN(120, ?)), ?, '')
       ON CONFLICT(kind, key) DO UPDATE SET
         weight = CASE WHEN ABS(excluded.weight) > ABS(weight) THEN excluded.weight ELSE weight END,
         last_updated = MAX(last_updated, excluded.last_updated)`
    )

    for (const a of (profile.artists ?? []).slice(0, 150)) {
      const k = String(a?.key || a?.name || '').trim().toLowerCase()
      const name = String(a?.name || a?.key || '').trim().slice(0, 160)
      const score = Number(a?.score) || 0
      if (!k || !score) continue
      upsertTaste.run('artist', k, name, score, now)
      if (score > 0) upsertPref.run('artist', name, score, now)
    }
    for (const g of (profile.genres ?? []).slice(0, 50)) {
      const k = String(g?.key || g?.name || '').trim().toLowerCase()
      const name = String(g?.name || g?.key || '').trim().slice(0, 160)
      const score = Number(g?.score) || 0
      if (!k || !score) continue
      upsertTaste.run('genre', k, name, score, now)
      if (score > 0) upsertPref.run('genre', name, score, now)
    }
    for (const tg of (profile.tags ?? []).slice(0, 50)) {
      const k = String(tg?.key || tg?.name || '').trim().toLowerCase()
      const name = String(tg?.name || tg?.key || '').trim().slice(0, 160)
      const score = Number(tg?.score) || 0
      if (!k || !score) continue
      upsertTaste.run('tag', k, name, score, now)
    }

    const insBl = db().prepare(
      `INSERT OR IGNORE INTO wave_blacklist(entity_type, entity_key, display_name, created_at) VALUES(?,?,?,?)`
    )
    for (const b of (profile.blacklist ?? []).slice(0, 200)) {
      const et: BlacklistEntityType = b?.entityType === 'artist' ? 'artist' : 'track'
      const ek = normalizeBlacklistKey(et, String(b?.entityKey || ''))
      if (!ek) continue
      insBl.run(et, ek, String(b?.displayName || ek).slice(0, 200), Number(b?.createdAt) || now)
    }

    const insTod = db().prepare(
      `INSERT INTO user_listening_profile(artist, tod, event_count, weight_delta, last_updated)
       VALUES(?, ?, ?, ?, ?)
       ON CONFLICT(artist, tod) DO UPDATE SET
         weight_delta = CASE WHEN ABS(excluded.weight_delta) > ABS(weight_delta) THEN excluded.weight_delta ELSE weight_delta END,
         event_count = MAX(event_count, excluded.event_count),
         last_updated = MAX(last_updated, excluded.last_updated)`
    )
    const validTods = new Set(['morning', 'day', 'evening', 'night'])
    if (profile.listeningTod && typeof profile.listeningTod === 'object') {
      for (const [tod, rows] of Object.entries(profile.listeningTod)) {
        if (!validTods.has(tod) || !Array.isArray(rows)) continue
        for (const r of rows.slice(0, 40)) {
          const artist = String(r?.artist || '').trim().slice(0, 160)
          const weight = Number(r?.weight) || 0
          if (!artist || !weight) continue
          insTod.run(artist, tod, Math.max(1, Math.round(Number(r?.eventCount) || 1)), weight, now)
        }
      }
    }
  })()
}

// ============================================================================
// Persistent Listening History & Taste Statistics (`listening_history` table)
// Never cleared by init, settings changes, network errors, or cloudSync!
// Cleared ONLY via explicit user confirmation calling `clearListeningHistory()`.
// ============================================================================

const MAX_LISTENING_HISTORY_ROWS = 2000
const HISTORY_ARTIST_SPLIT_RE = /\s*(?:,|;|×|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*|\s+(?:&|x|\+)\s+/i
const VALID_TRACK_SOURCES = new Set<Track['source']>(['local', 'deezer', 'youtube', 'yandex', 'spotify', 'soundcloud'])

function sanitizeHistorySource(raw: unknown): Track['source'] {
  const s = String(raw || '').trim().toLowerCase() as Track['source']
  return VALID_TRACK_SOURCES.has(s) ? s : 'deezer'
}

function normalizeHistoryStatKey(raw: string): string {
  return String(raw || '')
    .replace(/ё/gi, 'е')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function parseHistoryTrackJson(row: {
  track_id: string
  title: string
  artist: string
  album: string | null
  duration: number | null
  cover: string | null
  source: string | null
  track_json: string | null
}): Track {
  const fallbackSource = sanitizeHistorySource(row.source)
  if (row.track_json) {
    try {
      const parsed = JSON.parse(row.track_json) as Partial<Track> | null
      if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string' && parsed.id.trim()) {
        return {
          id: parsed.id,
          title: String(parsed.title || row.title || 'Без названия'),
          artist: String(parsed.artist ?? row.artist ?? ''),
          artistId: typeof parsed.artistId === 'number' ? parsed.artistId : undefined,
          album: String(parsed.album ?? row.album ?? ''),
          albumId: typeof parsed.albumId === 'number' ? parsed.albumId : undefined,
          duration: Math.max(0, Math.round(Number(parsed.duration ?? row.duration) || 0)),
          cover: String(parsed.cover ?? row.cover ?? ''),
          genre: String(parsed.genre ?? ''),
          bpm: typeof parsed.bpm === 'number' ? parsed.bpm : undefined,
          source: sanitizeHistorySource(parsed.source ?? fallbackSource),
          ref: String(parsed.ref ?? row.track_id),
          spotifyId: typeof parsed.spotifyId === 'string' ? parsed.spotifyId : undefined,
          youtubeId: typeof parsed.youtubeId === 'string' ? parsed.youtubeId : undefined,
          explicit: typeof parsed.explicit === 'boolean' ? parsed.explicit : undefined
        }
      }
    } catch {
      /* fall through to column reconstruction */
    }
  }
  return {
    id: row.track_id,
    title: row.title || 'Без названия',
    artist: row.artist || '',
    album: row.album || '',
    duration: Math.max(0, Math.round(Number(row.duration) || 0)),
    cover: row.cover || '',
    genre: '',
    source: fallbackSource,
    ref: row.track_id
  }
}

export function recordListeningHistory(
  track: Track,
  listenedSec: number,
  playedAt?: number,
  updateRowId?: number
): { id: number } | null {
  if (!track || typeof track.id !== 'string' || !track.id.trim()) return null
  const safeListenedSec = Math.max(1, Math.min(86400, Math.round(Number(listenedSec) || 0)))
  const safeTrackId = track.id.trim().slice(0, 240)
  const database = db()

  if (updateRowId && Number.isSafeInteger(updateRowId) && updateRowId > 0) {
    const res = database
      .prepare('UPDATE listening_history SET listened_sec = MAX(listened_sec, ?) WHERE id = ? AND track_id = ?')
      .run(safeListenedSec, updateRowId, safeTrackId)
    if (res.changes > 0) {
      return { id: updateRowId }
    }
  }

  const safeTitle = String(track.title || 'Без названия').trim().slice(0, 300)
  const safeArtist = String(track.artist || '').trim().slice(0, 300)
  const safeAlbum = String(track.album || '').trim().slice(0, 300)
  const safeDuration = Math.max(0, Math.round(Number(track.duration) || 0))
  const safeCover = String(track.cover || '').trim().slice(0, 1000)
  const safeSource = sanitizeHistorySource(track.source)
  const safePlayedAt =
    typeof playedAt === 'number' && Number.isFinite(playedAt) && playedAt > 0 ? Math.round(playedAt) : Date.now()

  const serializableTrack: Track = {
    id: safeTrackId,
    title: safeTitle,
    artist: safeArtist,
    ...(typeof track.artistId === 'number' ? { artistId: track.artistId } : {}),
    album: safeAlbum,
    ...(typeof track.albumId === 'number' ? { albumId: track.albumId } : {}),
    duration: safeDuration,
    cover: safeCover,
    genre: String(track.genre || '').slice(0, 120),
    ...(typeof track.bpm === 'number' && track.bpm > 0 ? { bpm: track.bpm } : {}),
    source: safeSource,
    ref: String(track.ref || safeTrackId).slice(0, 500),
    ...(track.spotifyId ? { spotifyId: String(track.spotifyId).slice(0, 120) } : {}),
    ...(track.youtubeId ? { youtubeId: String(track.youtubeId).slice(0, 64) } : {}),
    ...(typeof track.explicit === 'boolean' ? { explicit: track.explicit } : {})
  }

  let insertedId = 0
  database.transaction(() => {
    const info = database
      .prepare(
        `INSERT INTO listening_history(track_id, title, artist, album, duration, cover, source, track_json, played_at, listened_sec)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        safeTrackId,
        safeTitle,
        safeArtist,
        safeAlbum,
        safeDuration,
        safeCover,
        safeSource,
        JSON.stringify(serializableTrack),
        safePlayedAt,
        safeListenedSec
      )
    insertedId = Number(info.lastInsertRowid) || 0

    // Keep strictly the latest MAX_LISTENING_HISTORY_ROWS (2000) records
    const countRow = database.prepare('SELECT COUNT(*) AS c FROM listening_history').get() as { c: number }
    if ((countRow?.c ?? 0) > MAX_LISTENING_HISTORY_ROWS) {
      database
        .prepare(
          `DELETE FROM listening_history
           WHERE id NOT IN (
             SELECT id FROM listening_history ORDER BY played_at DESC, id DESC LIMIT ?
           )`
        )
        .run(MAX_LISTENING_HISTORY_ROWS)
    }
  })()

  return insertedId > 0 ? { id: insertedId } : null
}

interface RawListeningHistoryRow {
  id: number
  track_id: string
  title: string
  artist: string
  album: string | null
  duration: number | null
  cover: string | null
  source: string | null
  track_json: string | null
  played_at: number
  listened_sec: number
}

export function getListeningHistory(opts?: HistoryGetOptions): ListeningHistoryEntry[] {
  const safeLimit = Math.max(1, Math.min(MAX_LISTENING_HISTORY_ROWS, Math.round(Number(opts?.limit) || 500)))
  const rawSearch = typeof opts?.search === 'string' ? opts.search.trim() : ''
  const normSearch = rawSearch ? normalizeHistoryStatKey(rawSearch) : ''

  const rows = (
    normSearch
      ? db()
          .prepare('SELECT * FROM listening_history ORDER BY played_at DESC, id DESC LIMIT ?')
          .all(MAX_LISTENING_HISTORY_ROWS)
      : db()
          .prepare('SELECT * FROM listening_history ORDER BY played_at DESC, id DESC LIMIT ?')
          .all(safeLimit)
  ) as RawListeningHistoryRow[]

  const out: ListeningHistoryEntry[] = []
  for (const row of rows) {
    if (normSearch) {
      const hay = normalizeHistoryStatKey(`${row.title} ${row.artist} ${row.album || ''}`)
      if (!hay.includes(normSearch)) continue
    }
    const track = parseHistoryTrackJson(row)
    out.push({
      id: row.id,
      trackId: row.track_id,
      title: row.title,
      artist: row.artist,
      album: row.album || '',
      duration: Math.max(0, Math.round(Number(row.duration) || track.duration || 0)),
      cover: row.cover || track.cover || '',
      source: sanitizeHistorySource(row.source || track.source),
      track,
      playedAt: Number(row.played_at) || 0,
      listenedSec: Math.max(0, Math.round(Number(row.listened_sec) || 0))
    })
    if (out.length >= safeLimit) break
  }
  return out
}

export function getListeningHistoryStats(nowMs = Date.now()): ListeningStatsSummary {
  const entries = getListeningHistory({ limit: MAX_LISTENING_HISTORY_ROWS })

  const nowDate = new Date(nowMs)
  const startOfTodayMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()
  const startOfWeekMs = nowMs - 7 * 24 * 60 * 60 * 1000

  let totalSecToday = 0
  let totalSecWeek = 0
  let totalSecAllTime = 0

  const artistMap = new Map<string, { displayName: string; plays: number; sec: number; cover: string }>()
  const trackMap = new Map<string, { track: Track; plays: number; sec: number }>()
  const sourceCounts = new Map<Track['source'], number>()
  const hourBuckets = [0, 0, 0, 0] // 0=morning(6-11), 1=day(12-17), 2=evening(18-22), 3=night(23-5)

  for (const entry of entries) {
    const dur = Math.max(1, entry.listenedSec || 0)
    totalSecAllTime += dur
    if (entry.playedAt >= startOfTodayMs) totalSecToday += dur
    if (entry.playedAt >= startOfWeekMs) totalSecWeek += dur

    sourceCounts.set(entry.source, (sourceCounts.get(entry.source) ?? 0) + 1)

    const hour = new Date(entry.playedAt).getHours()
    if (hour >= 6 && hour <= 11) hourBuckets[0]++
    else if (hour >= 12 && hour <= 17) hourBuckets[1]++
    else if (hour >= 18 && hour <= 22) hourBuckets[2]++
    else hourBuckets[3]++

    const primaryArtistDisplay =
      entry.artist.split(HISTORY_ARTIST_SPLIT_RE)[0]?.trim() || entry.artist.trim()
    const artistKey = normalizeHistoryStatKey(primaryArtistDisplay)
    if (artistKey) {
      const existing = artistMap.get(artistKey)
      if (!existing) {
        artistMap.set(artistKey, {
          displayName: primaryArtistDisplay,
          plays: 1,
          sec: dur,
          cover: entry.cover
        })
      } else {
        existing.plays++
        existing.sec += dur
        if (!existing.cover && entry.cover) existing.cover = entry.cover
      }
    }

    const canonicalTrackKey = `${artistKey}::${normalizeHistoryStatKey(entry.title)}` || entry.trackId
    const tExisting = trackMap.get(canonicalTrackKey)
    if (!tExisting) {
      trackMap.set(canonicalTrackKey, { track: entry.track, plays: 1, sec: dur })
    } else {
      tExisting.plays++
      tExisting.sec += dur
      if (!tExisting.track.cover && entry.track.cover) tExisting.track = entry.track
    }
  }

  const topArtists: ArtistStatItem[] = [...artistMap.values()]
    .sort((a, b) => b.plays - a.plays || b.sec - a.sec)
    .slice(0, 5)
    .map((a) => ({
      artist: a.displayName,
      playCount: a.plays,
      totalSec: a.sec,
      coverUrl: a.cover
    }))

  const topTracks: TrackStatItem[] = [...trackMap.values()]
    .sort((a, b) => b.plays - a.plays || b.sec - a.sec)
    .slice(0, 5)
    .map((t) => ({
      track: t.track,
      playCount: t.plays,
      totalSec: t.sec
    }))

  const totalPlays = entries.length
  const sourceDistribution: SourceStatItem[] =
    totalPlays > 0
      ? [...sourceCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([source, playCount]) => ({
            source,
            playCount,
            fraction: Math.max(0, Math.min(1, playCount / totalPlays))
          }))
      : []

  // Peak time-of-day label
  let maxBucketIdx = 0
  for (let i = 1; i < hourBuckets.length; i++) {
    if (hourBuckets[i] > hourBuckets[maxBucketIdx]) maxBucketIdx = i
  }
  const peakLabels = ['Утро (06:00–12:00)', 'День (12:00–18:00)', 'Вечер (18:00–23:00)', 'Ночь (23:00–06:00)']
  const vibeByBucket = ['Утренний драйв', 'Дневной фокус', 'Вечерний чилл', 'Ночной вайб']
  const peakTimeLabel = totalPlays > 0 ? peakLabels[maxBucketIdx] : 'Пока нет данных'

  // Main vibe: top genre from taste profile if available, otherwise peak listening time vibe
  let mainVibeLabel = totalPlays > 0 ? vibeByBucket[maxBucketIdx] : 'Первые шаги'
  try {
    const genreRow = db()
      .prepare(
        "SELECT display_name FROM wave_taste_profile WHERE entity_type='genre' AND score > 0 ORDER BY score DESC LIMIT 1"
      )
      .get() as { display_name?: string } | undefined
    const topGenre = genreRow?.display_name?.trim() || ''
    if (topGenre) {
      mainVibeLabel = topGenre.charAt(0).toUpperCase() + topGenre.slice(1)
    }
  } catch {
    /* keep time-based vibe */
  }

  return {
    totalSecToday,
    totalSecWeek,
    totalSecAllTime,
    totalPlays,
    topArtists,
    topTracks,
    sourceDistribution,
    mainVibeLabel,
    peakTimeLabel
  }
}

export function clearListeningHistory(): { ok: boolean } {
  db().prepare('DELETE FROM listening_history').run()
  checkpointDb()
  return { ok: true }
}
