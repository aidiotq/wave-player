import type { MoodKind, SuperWaveMix, Track, WaveOptions, WaveSource } from '../shared/types'
import { addPreferenceWeight, db, getSettings, hydrateTracks, splitArtistNames, toTrack, upsertTracks } from './db'
import * as dz from './deezer'
import { fetchSpotifyWaveTracks, getSpotifyStatus } from './spotifyAuth'
import { fetchYandexWaveTracks, getYandexToken } from './yandexAuth'

type Ev = 'finish' | 'skip' | 'like'
const DELTA: Record<Ev, number> = { finish: 2, like: 5, skip: -3 }

export function addWeight(kind: string, key: string, delta: number): void {
  addPreferenceWeight(kind, key, delta)
}

/** Reinforcement: update genre/artist weights (and similar artists on positive events). */
export async function applyEvent(track: Track, ev: Ev): Promise<void> {
  const delta = DELTA[ev]
  try {
    if (!track.genre && track.albumId) {
      const g = await dz.albumGenre(track.albumId)
      if (g) {
        track.genre = g
        upsertTracks([track])
      }
    }
  } catch {
    /* ignore */
  }
  addWeight('genre', track.genre, delta)
  const artistNames = splitArtistNames(track.artist)
  if (artistNames.length) {
    for (const name of artistNames) addWeight('artist', name, delta)
  } else {
    addWeight('artist', track.artist, delta)
  }
  if (delta > 0) {
    try {
      const id = track.artistId ?? (await dz.artistIdByName(artistNames[0] || track.artist))
      if (id) for (const a of (await dz.related(id)).slice(0, 3)) addWeight('artist', a.name, ev === 'like' ? 2 : 1)
    } catch {
      /* ignore */
    }
  }
}

interface W {
  key: string
  weight: number
}

function pickWeighted(items: W[]): W {
  const total = items.reduce((s, i) => s + i.weight, 0)
  let r = Math.random() * total
  for (const i of items) {
    r -= i.weight
    if (r <= 0) return i
  }
  return items[items.length - 1]
}

const rand = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]

const positive = (kind: string): W[] =>
  db()
    .prepare('SELECT key,weight FROM user_preferences WHERE kind=? AND weight>0 ORDER BY weight DESC LIMIT 20')
    .all(kind) as W[]

/**
 * Generates an autonomous recommendation batch using Deezer Public API (no keys):
 * - Cold start (no preferences): /chart/0/tracks
 * - Balance: 70% user preference weights (/artist/{id}/radio & genres),
 *            20% similar artists (/artist/{id}/related -> /radio),
 *            10% fresh discovery (unheard genres / chart).
 * - Excludes tracks from `exclude` and the last 100 entries in `play_history`.
 */
const VIBE_QUERIES: Record<string, string[]> = {
  'Ночной синт и чилл': ['synthwave night chill', 'retrowave chill', 'lo-fi night beats'],
  'Драйв и тяжёлый бас': ['phonk bass drive', 'hard trap bass energy', 'electronic workout bass'],
  'Инди и мелодичный рок': ['indie rock melodic', 'alternative rock hits', 'dream pop indie'],
  'Электроника и грув': ['deep house groove', 'electronic dance groove', 'nu disco electronic'],
  'Уютный R&B и соул': ['chill rnb soul', 'neo soul mellow', 'acoustic rnb'],
  'Свежие открытия': ['new music hits', 'trending indie electronic', 'fresh pop alternative']
}

export async function waveNext(
  count: number,
  exclude: string[],
  source: WaveSource = 'auto',
  mixOverride?: SuperWaveMix,
  opts?: WaveOptions
): Promise<Track[]> {
  const out: Track[] = []
  const skip = new Set<string>(exclude)

  // Last 100 played tracks are excluded from repeat
  const recent = db()
    .prepare('SELECT DISTINCT track_id FROM (SELECT track_id FROM play_history ORDER BY played_at DESC LIMIT 100)')
    .all() as { track_id: string }[]
  for (const r of recent) skip.add(r.track_id)

  // Mode A: Explicit vibe shift ("Сменить вайб")
  if (opts?.vibe && VIBE_QUERIES[opts.vibe]) {
    const qs = VIBE_QUERIES[opts.vibe]
    const pools = await Promise.all(qs.map((q) => dz.search(q).catch(() => [] as Track[])))
    const combined: Track[] = []
    for (const p of pools) {
      for (const t of p) {
        if (!skip.has(t.id)) {
          skip.add(t.id)
          combined.push(t)
        }
      }
    }
    for (let i = combined.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[combined[i], combined[j]] = [combined[j], combined[i]]
    }
    if (combined.length) return hydrateTracks(combined.slice(0, count))
  }

  // Mode B: Tune wave specifically around a chosen seed track ("Настроить волну по этому треку")
  if (opts?.seedTrack) {
    const seed = opts.seedTrack
    // Temporarily boost weights for this track's artist & genre so subsequent refills also follow the vibe
    if (seed.artist) addWeight('artist', seed.artist, 3)
    if (seed.genre) addWeight('genre', seed.genre, 3)

    const seedPool: Track[] = []
    try {
      const artistId = seed.artistId ?? (await dz.artistIdByName(seed.artist))
      if (artistId) {
        const [radio, related] = await Promise.all([
          dz.artistRadio(artistId).catch(() => [] as Track[]),
          dz.related(artistId).catch(() => [] as { id: number; name: string }[])
        ])
        seedPool.push(...radio)
        const relSample = related.sort(() => Math.random() - 0.5).slice(0, 3)
        const relTracks = await Promise.all(relSample.map((a) => dz.artistRadio(a.id).catch(() => [] as Track[])))
        for (const list of relTracks) seedPool.push(...list.slice(0, 6))
      } else if (seed.genre || seed.artist) {
        seedPool.push(...(await dz.search(`${seed.artist} ${seed.genre}`.trim()).catch(() => [] as Track[])))
      }
    } catch {
      /* continue with local BPM match + fallback */
    }

    // If seed has BPM or genre, include matching local/cached tracks too
    if (seed.bpm || seed.genre) {
      const local = db()
        .prepare("SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL ORDER BY RANDOM() LIMIT 150")
        .all()
        .map(toTrack) as Track[]
      for (const t of local) {
        const bpmClose = seed.bpm && t.bpm ? Math.abs(t.bpm - seed.bpm) <= 14 : false
        const genreClose = seed.genre && t.genre ? t.genre.toLowerCase().includes(seed.genre.toLowerCase()) : false
        if (bpmClose || genreClose) seedPool.push(t)
      }
    }

    for (let i = seedPool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[seedPool[i], seedPool[j]] = [seedPool[j], seedPool[i]]
    }
    const artistCap = new Map<string, number>()
    for (const t of seedPool) {
      if (out.length >= count) break
      const ak = (t.artist || '').toLowerCase()
      if (skip.has(t.id) || (artistCap.get(ak) ?? 0) >= 2) continue
      skip.add(t.id)
      artistCap.set(ak, (artistCap.get(ak) ?? 0) + 1)
      out.push(t)
    }
    if (out.length >= count) return hydrateTracks(out)
  }

  const hasYandex = Boolean(getYandexToken())
  const hasSpotify = getSpotifyStatus().connected

  // Hybrid "Super-Wave": mix Yandex + Spotify + Local algorithm proportionally to user sliders
  if (source === 'hybrid' || (source === 'auto' && hasYandex && hasSpotify)) {
    const mix = mixOverride ?? getSettings().superWaveMix
    const wY = hasYandex ? Math.max(0, mix.yandex) : 0
    const wS = hasSpotify ? Math.max(0, mix.spotify) : 0
    const wL = Math.max(0, mix.local)
    const sum = wY + wS + wL || 1
    const yNeed = Math.round((count * wY) / sum)
    const sNeed = Math.round((count * wS) / sum)
    const lNeed = Math.max(0, count - yNeed - sNeed)

    const [yTracks, sTracks, lTracks] = await Promise.all([
      yNeed > 0 ? fetchYandexWaveTracks([...skip]).catch(() => [] as Track[]) : Promise.resolve([]),
      sNeed > 0 ? fetchSpotifyWaveTracks(sNeed + 2, [...skip]).catch(() => [] as Track[]) : Promise.resolve([]),
      lNeed > 0 ? waveNext(lNeed, [...skip], 'autonomous').catch(() => [] as Track[]) : Promise.resolve([])
    ])

    const buckets = [yTracks.slice(0, yNeed), sTracks.slice(0, sNeed), lTracks.slice(0, lNeed)]
    // Interleave sources smoothly
    let added = true
    while (out.length < count && added) {
      added = false
      for (const b of buckets) {
        const t = b.shift()
        if (t && !skip.has(t.id)) {
          skip.add(t.id)
          out.push(t)
          added = true
          if (out.length >= count) break
        }
      }
    }
    if (out.length >= count) return hydrateTracks(out)
  }

  // Use Yandex personal rotor when requested (or in auto mode if only Yandex is signed in)
  if ((source === 'yandex' || source === 'auto') && hasYandex) {
    try {
      const ymTracks = await fetchYandexWaveTracks([...skip])
      for (const t of ymTracks) {
        if (out.length >= count) break
        if (!skip.has(t.id)) {
          skip.add(t.id)
          out.push(t)
        }
      }
      if (out.length >= count) return out
    } catch {
      /* fallback to autonomous Deezer wave */
    }
  }

  // When only Spotify is connected in auto mode, blend Spotify recommendations + autonomous Deezer wave (both driven by user_preferences!)
  if (source === 'auto' && hasSpotify && !hasYandex) {
    const spNeed = Math.max(2, Math.round(count * 0.5))
    const dzNeed = Math.max(0, count - spNeed)
    const [sTracks, lTracks] = await Promise.all([
      fetchSpotifyWaveTracks(spNeed + 2, [...skip]).catch(() => [] as Track[]),
      dzNeed > 0 ? waveNext(dzNeed, [...skip], 'autonomous').catch(() => [] as Track[]) : Promise.resolve([])
    ])
    const buckets = [sTracks.slice(0, spNeed), lTracks.slice(0, dzNeed)]
    let added = true
    while (out.length < count && added) {
      added = false
      for (const b of buckets) {
        const t = b.shift()
        if (t && !skip.has(t.id)) {
          skip.add(t.id)
          out.push(t)
          added = true
          if (out.length >= count) break
        }
      }
    }
    if (out.length >= count) return hydrateTracks(out)
  }

  // Ensure liked tracks in SQLite (including Spotify likes) always contribute +5 artist weights if user_preferences is empty
  const existingPosArtists = positive('artist')
  if (!existingPosArtists.length) {
    const likedRows = db()
      .prepare('SELECT artist FROM tracks WHERE liked=1 AND artist!="" LIMIT 100')
      .all() as { artist: string }[]
    for (const row of likedRows) {
      for (const name of splitArtistNames(row.artist)) {
        addWeight('artist', name, 5)
      }
    }
  }

  const dislikedArtists = new Set(
    (
      db()
        .prepare("SELECT key FROM user_preferences WHERE kind='artist' AND weight <= -3")
        .all() as { key: string }[]
    ).map((r) => r.key.toLowerCase())
  )
  const dislikedGenres = new Set(
    (
      db()
        .prepare("SELECT key FROM user_preferences WHERE kind='genre' AND weight <= -6")
        .all() as { key: string }[]
    ).map((r) => r.key.toLowerCase())
  )

  const artists = positive('artist')
  const genres = positive('genre')
  const coldStart = !artists.length && !genres.length

  // Per-call caches to keep 8-10 track batch generation fast and rate-limit friendly
  const radioCache = new Map<number, Track[]>()
  const relatedCache = new Map<number, { id: number; name: string }[]>()
  let chartPool: Track[] | null = null

  const getChart = async (): Promise<Track[]> => {
    if (!chartPool) chartPool = await dz.chart()
    return chartPool
  }

  const getArtistRadio = async (id: number): Promise<Track[]> => {
    if (!radioCache.has(id)) {
      const radio = await dz.artistRadio(id)
      radioCache.set(id, radio.length ? radio : await dz.artistTop(id))
    }
    return radioCache.get(id) ?? []
  }

  const getRelated = async (id: number): Promise<{ id: number; name: string }[]> => {
    if (!relatedCache.has(id)) relatedCache.set(id, await dz.related(id))
    return relatedCache.get(id) ?? []
  }

  const pickBucket = async (bucket: 'pref' | 'similar' | 'discovery'): Promise<Track[]> => {
    if (coldStart) return getChart()

    if (bucket === 'discovery') {
      const known = new Set(genres.map((g) => g.key.toLowerCase()))
      const options = (await dz.genres()).filter(
        (g) => !known.has(g.name.toLowerCase()) && !dislikedGenres.has(g.name.toLowerCase())
      )
      if (options.length) {
        const gArtists = await dz.genreArtists(rand(options).id)
        if (gArtists.length) return getArtistRadio(rand(gArtists).id)
      }
      return getChart()
    }

    if (bucket === 'similar' && artists.length) {
      const seed = pickWeighted(artists)
      const seedId = await dz.artistIdByName(seed.key)
      if (seedId) {
        const rel = (await getRelated(seedId)).filter((a) => !dislikedArtists.has(a.name.toLowerCase()))
        if (rel.length) return getArtistRadio(rand(rel).id)
      }
    }

    // Primary preference bucket (70%): weighted artists via /artist/{id}/radio or weighted genres
    if (genres.length && (!artists.length || Math.random() < 0.28)) {
      const g = pickWeighted(genres)
      const gid = (await dz.genres()).find((x) => x.name.toLowerCase() === g.key.toLowerCase())?.id
      if (gid) {
        const gArtists = (await dz.genreArtists(gid)).filter((a) => !dislikedArtists.has(a.name.toLowerCase()))
        if (gArtists.length) return getArtistRadio(rand(gArtists).id)
      }
    }

    if (artists.length) {
      const a = pickWeighted(artists)
      const id = await dz.artistIdByName(a.key)
      if (id) return getArtistRadio(id)
    }

    return getChart()
  }

  // Build exact 70% / 20% / 10% target bucket schedule for the requested count
  const prefCount = Math.round(count * 0.7)
  const simCount = Math.round(count * 0.2)
  const schedule: ('pref' | 'similar' | 'discovery')[] = []
  for (let i = 0; i < count; i++) {
    if (i < prefCount) schedule.push('pref')
    else if (i < prefCount + simCount) schedule.push('similar')
    else schedule.push('discovery')
  }
  // Shuffle schedule so discoveries and similar tracks are mixed naturally
  for (let i = schedule.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[schedule[i], schedule[j]] = [schedule[j], schedule[i]]
  }

  const artistCap = new Map<string, number>()
  const maxAttempts = Math.max(24, count * 3)

  for (let attempt = 0; attempt < maxAttempts && out.length < count; attempt++) {
    const bucket = schedule[out.length] ?? 'pref'
    try {
      const pool = (await pickBucket(bucket)).filter((t) => {
        const aKey = (t.artist || '').toLowerCase()
        if (skip.has(t.id) || dislikedArtists.has(aKey)) return false
        if ((artistCap.get(aKey) ?? 0) >= 2) return false
        return true
      })
      if (!pool.length) continue
      const t = rand(pool)
      skip.add(t.id)
      const aKey = (t.artist || '').toLowerCase()
      artistCap.set(aKey, (artistCap.get(aKey) ?? 0) + 1)
      out.push(t)
    } catch {
      /* retry with next attempt */
    }
  }

  // Offline / local fallback if network could not fill all slots
  if (out.length < count) {
    const localFallback = (
      db()
        .prepare(
          "SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL OR liked=1 ORDER BY liked DESC, RANDOM() LIMIT 60"
        )
        .all()
        .map(toTrack) as Track[]
    ).filter((t) => !skip.has(t.id) && !dislikedArtists.has((t.artist || '').toLowerCase()))
    for (const t of localFallback) {
      if (out.length >= count) break
      skip.add(t.id)
      out.push(t)
    }
  }

  return hydrateTracks(out)
}

const MOOD_CFG: Record<MoodKind, { queries: string[]; genres: string[]; minBpm: number; maxBpm: number }> = {
  focus: {
    queries: ['lofi beats coding', 'ambient instrumental focus', 'synthwave chill instrumental'],
    genres: ['ambient', 'lo-fi', 'lofi', 'instrumental', 'electronic', 'classical', 'jazz', 'chill'],
    minBpm: 65,
    maxBpm: 112
  },
  gym: {
    queries: ['phonk workout bass', 'heavy bass gym trap', 'hard rock workout energy'],
    genres: ['phonk', 'rock', 'metal', 'rap', 'hip-hop', 'hip hop', 'dance', 'drum', 'dubstep', 'electronic'],
    minBpm: 120,
    maxBpm: 220
  },
  chill: {
    queries: ['night chill rnb soul', 'late night indie chill', 'chillhop mellow vibes'],
    genres: ['chill', 'r&b', 'soul', 'indie', 'acoustic', 'lofi', 'lo-fi', 'pop', 'jazz'],
    minBpm: 60,
    maxBpm: 108
  }
}

export async function moodMix(mood: MoodKind): Promise<Track[]> {
  const cfg = MOOD_CFG[mood]
  const out: Track[] = []
  const seen = new Set<string>()

  const local = db()
    .prepare("SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL OR liked=1 ORDER BY RANDOM() LIMIT 200")
    .all()
    .map(toTrack) as Track[]
  for (const t of local) {
    const g = (t.genre || '').toLowerCase()
    const genreMatch = cfg.genres.some((k) => g.includes(k))
    const bpmMatch = typeof t.bpm === 'number' && t.bpm >= cfg.minBpm && t.bpm <= cfg.maxBpm
    if ((genreMatch || bpmMatch) && !seen.has(t.id)) {
      seen.add(t.id)
      out.push(t)
      if (out.length >= 10) break
    }
  }

  const pools = await Promise.all(cfg.queries.map((q) => dz.search(q).catch(() => [] as Track[])))
  for (const pool of pools) {
    for (const t of pool.slice(0, 10)) {
      if (!seen.has(t.id)) {
        seen.add(t.id)
        out.push(t)
      }
    }
  }

  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return hydrateTracks(out.slice(0, 30))
}
