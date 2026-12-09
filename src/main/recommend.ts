import type {
  DiscoveryMode,
  MoodKind,
  PlayEvent,
  SuperWaveMix,
  Track,
  WaveEnergy,
  WaveOptions,
  WavePromptProfile,
  WaveSource
} from '../shared/types'
import {
  addPreferenceWeight,
  db,
  getSettings,
  getWaveBlacklistSets,
  getWaveRecentWindow,
  getWaveTasteMaps,
  hydrateTracks,
  normalizeDjPrimaryArtist,
  normalizeDjTrackKey,
  splitArtistNames,
  toTrack,
  updateWaveTasteScore,
  upsertTracks,
  type WaveBehaviorAction,
  type WaveTasteMaps
} from './db'
import * as dz from './deezer'
import { fetchSoundCloudWaveTracks, getSoundCloudToken } from './soundcloudAuth'
import { fetchSpotifyWaveTracks, getSpotifyStatus } from './spotifyAuth'
import { fetchYandexWaveTracks, getYandexToken } from './yandexAuth'
import { fetchUpNextRadio, fetchYouTubeMusicWaveTracks } from './youtubeMusicApi'
import { isYouTubeMusicConnected } from './youtubeMusicAuth'
import { getTracksInCooldown, getArtistAffinityByTod } from './listeningProfile'

const ANTI_REPEAT_WINDOW = 45
const MAX_CONSECUTIVE_ARTIST = 2

type FeedbackEv = Exclude<PlayEvent, 'partial'> | 'like'

// Behavioral weights:
// finish (>=75-80%) -> +2, replay -> +3, like -> +5, skip (<=15s) -> -3, dislike/ban -> -10
const ARTIST_DELTA: Record<FeedbackEv, number> = {
  finish: 2,
  like: 5,
  replay: 3,
  skip: -3,
  skip_fast: -3,
  skip_mid: -1,
  dislike: -10
}

const GENRE_DELTA: Record<FeedbackEv, number> = {
  finish: 1,
  like: 3,
  replay: 1.5,
  skip: -1.5,
  skip_fast: -1.5,
  skip_mid: 0,
  dislike: -5
}

const TAG_PATTERNS: ReadonlyArray<{ tag: string; re: RegExp }> = [
  { tag: 'synthwave', re: /\b(?:synthwave|retrowave|outrun)\b/i },
  { tag: 'lofi', re: /\b(?:lo-?fi|chillhop)\b/i },
  { tag: 'ambient', re: /\b(?:ambient|downtempo|meditation)\b/i },
  { tag: 'phonk', re: /\b(?:phonk|drift)\b/i },
  { tag: 'indie', re: /\b(?:indie|dream\s*pop|shoegaze)\b/i },
  { tag: 'rock', re: /\b(?:rock|post-?punk|grunge|punk|alternative)\b/i },
  { tag: 'metal', re: /\b(?:metal|hardcore|industrial)\b/i },
  { tag: 'hiphop', re: /\b(?:hip-?hop|rap|trap|drill)\b/i },
  { tag: 'electronic', re: /\b(?:electronic|electro|edm|house|deep\s*house|techno|trance|dnb|drum\s*and\s*bass|dubstep)\b/i },
  { tag: 'rnb', re: /\b(?:r&b|rnb|soul|neo\s*soul|funk)\b/i },
  { tag: 'jazz', re: /\b(?:jazz|blues)\b/i },
  { tag: 'pop', re: /\b(?:pop|nu\s*disco|dance)\b/i },
  { tag: 'acoustic', re: /\b(?:acoustic|folk|piano|classical)\b/i },
  { tag: 'chill', re: /\b(?:chill|night|mellow|slow)\b/i }
]

function extractTrackTags(track: Pick<Track, 'genre' | 'title' | 'album'>): string[] {
  const hay = `${track.genre || ''} ${track.title || ''} ${track.album || ''}`
  const out = new Set<string>()
  if (track.genre?.trim()) {
    for (const part of track.genre.split(/[,/|;]+/)) {
      const clean = part.trim().toLowerCase()
      if (clean && clean.length >= 2) out.add(clean)
    }
  }
  for (const p of TAG_PATTERNS) {
    if (p.re.test(hay)) out.add(p.tag)
  }
  return [...out]
}

function mapEventToAction(ev: FeedbackEv): WaveBehaviorAction | undefined {
  if (ev === 'finish') return 'finish'
  if (ev === 'replay') return 'replay'
  if (ev === 'like') return 'like'
  if (ev === 'skip' || ev === 'skip_fast' || ev === 'skip_mid') return 'skip'
  if (ev === 'dislike') return 'dislike'
  return undefined
}

export function addWeight(kind: string, key: string, delta: number, genre = ''): void {
  if (!delta) return
  addPreferenceWeight(kind, key, delta, genre)
}

/** Applies -10 behavioral penalty when user bans a track or artist in wave_blacklist. */
export function applyBlacklistPenalty(entityType: 'track' | 'artist', entityKey: string, displayName: string): void {
  const cleanKey = entityKey.trim()
  if (!cleanKey) return
  if (entityType === 'artist') {
    addWeight('artist', displayName || cleanKey, -10)
    updateWaveTasteScore('artist', cleanKey, displayName || cleanKey, -10, 'dislike')
    return
  }
  updateWaveTasteScore('track', cleanKey, displayName || cleanKey, -10, 'dislike')
  const parts = displayName.split(/\s*[—–-]\s*/)
  if (parts.length >= 2 && parts[0].trim()) {
    const artistName = parts[0].trim()
    addWeight('artist', artistName, -10)
    updateWaveTasteScore('artist', normalizeDjPrimaryArtist(artistName) || artistName, artistName, -10, 'dislike')
  }
}

/** Event-driven behavioral feedback: updates artist, genre/tags, track & similar-artist weights with zero background timers. */
export async function applyEvent(track: Track, ev: FeedbackEv): Promise<void> {
  const artistDelta = ARTIST_DELTA[ev] ?? 0
  const genreDelta = GENRE_DELTA[ev] ?? 0
  const action = mapEventToAction(ev)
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

  // 1. Track-level behavioral score
  const normTrackKey = normalizeDjTrackKey(track.artist, track.title) || track.id.toLowerCase()
  if (artistDelta !== 0) {
    updateWaveTasteScore('track', normTrackKey, `${track.artist} — ${track.title}`, artistDelta, action)
  }

  // 2. Genre & tag scores
  if (track.genre && genreDelta !== 0) {
    addWeight('genre', track.genre, genreDelta, track.genre)
    updateWaveTasteScore('genre', track.genre, track.genre, genreDelta, action)
  }
  if (genreDelta !== 0) {
    const tagDelta = genreDelta * 0.75
    for (const tag of extractTrackTags(track)) {
      updateWaveTasteScore('tag', tag, tag, tagDelta, action)
    }
  }

  // 3. Artist scores
  const artistNames = splitArtistNames(track.artist)
  const targetArtists = artistNames.length ? artistNames : track.artist ? [track.artist] : []
  for (const name of targetArtists) {
    addWeight('artist', name, artistDelta, track.genre || '')
    updateWaveTasteScore('artist', normalizeDjPrimaryArtist(name) || name, name, artistDelta, action)
  }

  // 4. Lightweight event-driven related-artist boost on positive signals (bounded to top 3)
  if (artistDelta > 0 && targetArtists.length) {
    try {
      const id = track.artistId ?? (await dz.artistIdByName(targetArtists[0]))
      if (id) {
        const relBonus = ev === 'like' ? 2 : ev === 'replay' ? 1.5 : 0.75
        for (const a of (await dz.related(id)).slice(0, 3)) {
          addWeight('artist', a.name, relBonus, track.genre || '')
          updateWaveTasteScore('artist', normalizeDjPrimaryArtist(a.name) || a.name, a.name, relBonus)
        }
      }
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
  const total = items.reduce((s, i) => s + Math.max(0.1, i.weight), 0)
  let r = Math.random() * total
  for (const i of items) {
    r -= Math.max(0.1, i.weight)
    if (r <= 0) return i
  }
  return items[items.length - 1]
}

const rand = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

const positive = (kind: string): W[] =>
  db()
    .prepare('SELECT key,weight FROM user_preferences WHERE kind=? AND weight>0 ORDER BY weight DESC LIMIT 25')
    .all(kind) as W[]

const VIBE_QUERIES: Record<string, string[]> = {
  'Ночной синт и чилл': ['synthwave night chill', 'retrowave chill', 'lo-fi night beats'],
  'Драйв и тяжёлый бас': ['phonk bass drive', 'hard trap bass energy', 'electronic workout bass'],
  'Инди и мелодичный рок': ['indie rock melodic', 'alternative rock hits', 'dream pop indie'],
  'Электроника и грув': ['deep house groove', 'electronic dance groove', 'nu disco electronic'],
  'Уютный R&B и соул': ['chill rnb soul', 'neo soul mellow', 'acoustic rnb'],
  'Свежие открытия': ['new music hits', 'trending indie electronic', 'fresh pop alternative']
}

// ---------------------------------------------------------------------------
// Energy / BPM Estimation & Smooth Flow Ordering
// ---------------------------------------------------------------------------

interface FlowProfile {
  bpm: number
  energy: number // 0.0 (ambient) -> 1.0 (heavy metal / phonk)
}

function estimateTrackFlow(t: Track): FlowProfile {
  const text = `${t.genre || ''} ${t.title || ''} ${t.album || ''}`.toLowerCase()
  let bpm = t.bpm && t.bpm > 45 && t.bpm < 230 ? t.bpm : 0
  let energy = 0.55

  if (/(ambient|lo-?fi|sleep|piano|classical|acoustic|meditation|chillhop|downtempo)/i.test(text)) {
    energy = 0.22
    if (!bpm) bpm = 80
  } else if (/(chill|soul|jazz|r&b|rnb|blues|folk|dream pop|shoegaze|slowed)/i.test(text)) {
    energy = 0.38
    if (!bpm) bpm = 94
  } else if (/(indie|synthwave|retrowave|post-?punk|alternative|pop|funk|nu disco)/i.test(text)) {
    energy = 0.58
    if (!bpm) bpm = 114
  } else if (/(hip-?hop|rap|trap|house|deep house|electronic|dance|electro)/i.test(text)) {
    energy = 0.72
    if (!bpm) bpm = 124
  } else if (/(rock|punk|grunge|techno|trance|edm|club|rave)/i.test(text)) {
    energy = 0.84
    if (!bpm) bpm = 134
  } else if (/(phonk|metal|hardcore|dubstep|drum and bass|dnb|nightcore|industrial|hardstyle)/i.test(text)) {
    energy = 0.94
    if (!bpm) bpm = 148
  } else {
    if (!bpm) bpm = 112
  }

  // Refine energy subtly from explicit BPM when available
  if (t.bpm && t.bpm > 45) {
    const bpmEnergy = Math.max(0.1, Math.min(1, (t.bpm - 65) / 95))
    energy = energy * 0.55 + bpmEnergy * 0.45
  }

  return { bpm, energy }
}

function primaryArtistKey(artist: string): string {
  const norm = normalizeDjPrimaryArtist(artist)
  if (norm) return norm
  const first = splitArtistNames(artist)[0] || artist || ''
  return first.trim().toLowerCase()
}

function trackCompositeKey(t: Track): string {
  return normalizeDjTrackKey(t.artist, t.title) || `${(t.artist || '').trim().toLowerCase()}::${(t.title || '').trim().toLowerCase()}`
}

/** Returns true if adding `artistKey` would create > MAX_CONSECUTIVE_ARTIST (2) consecutive tracks by the same artist. */
function exceedsConsecutiveArtistCap(artistKey: string, recentWindow: string[]): boolean {
  if (!artistKey || recentWindow.length < MAX_CONSECUTIVE_ARTIST) return false
  for (let i = 1; i <= MAX_CONSECUTIVE_ARTIST; i++) {
    if (recentWindow[recentWindow.length - i] !== artistKey) return false
  }
  return true
}

/**
 * Smooth Flow Chaining: orders a batch of tracks so consecutive transitions
 * minimize BPM & Energy jumps while strictly enforcing max 2 consecutive tracks per artist
 * and preferring wider artist spacing.
 */
function orderBySmoothFlow(tracks: Track[], anchor?: Track | null, recentArtists: string[] = []): Track[] {
  if (tracks.length <= 1) return tracks
  const remaining = tracks.map((t) => ({ track: t, flow: estimateTrackFlow(t) }))
  const ordered: Track[] = []
  const artistWindow = recentArtists.slice(-5).map((a) => primaryArtistKey(a)).filter(Boolean)

  let curFlow: FlowProfile
  if (anchor) {
    curFlow = estimateTrackFlow(anchor)
  } else {
    // Start near median energy of batch so flow unfolds naturally
    const sortedByEnergy = [...remaining].sort((a, b) => a.flow.energy - b.flow.energy)
    const startItem = sortedByEnergy[Math.floor(sortedByEnergy.length / 2)]
    curFlow = startItem.flow
  }

  while (remaining.length > 0) {
    let bestIdx = 0
    let bestCost = Infinity

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]
      const aKey = primaryArtistKey(cand.track.artist)
      const consecutiveCapHit = exceedsConsecutiveArtistCap(aKey, artistWindow)
      const immediateRepeat = Boolean(aKey && artistWindow[artistWindow.length - 1] === aKey)
      const cooldownHit = Boolean(aKey && artistWindow.slice(-5).includes(aKey))
      const energyDiff = Math.abs(cand.flow.energy - curFlow.energy)
      const bpmDiff = Math.abs(cand.flow.bpm - curFlow.bpm) / 90
      const cost =
        energyDiff * 1.45 +
        bpmDiff +
        (consecutiveCapHit ? 1000 : 0) +
        (immediateRepeat ? 18 : cooldownHit ? 8 : 0)
      if (cost < bestCost) {
        bestCost = cost
        bestIdx = i
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0]
    ordered.push(picked.track)
    curFlow = picked.flow
    const pk = primaryArtistKey(picked.track.artist)
    if (pk) artistWindow.push(pk)
  }

  return ordered
}

// ---------------------------------------------------------------------------
// Time-of-Day Adaptation & Prompt Scoring
// ---------------------------------------------------------------------------

type TimeOfDay = 'morning' | 'day' | 'evening' | 'night'

function getLocalTimeOfDay(): TimeOfDay {
  const h = new Date().getHours()
  if (h >= 6 && h < 12) return 'morning'
  if (h >= 12 && h < 18) return 'day'
  if (h >= 18 && h < 23) return 'evening'
  return 'night'
}

function scoreTimeOfDay(t: Track, tod: TimeOfDay): number {
  const flow = estimateTrackFlow(t)
  const g = `${t.genre || ''} ${t.title || ''}`.toLowerCase()

  // Get artist affinity from live listening profile for this TOD
  let artistBonus = 0
  try {
    const todAffinity = getArtistAffinityByTod(tod)
    const trackArtists = splitArtistNames(t.artist)
    for (const artist of trackArtists) {
      const hit = todAffinity.find(
        (a) => a.artist.toLowerCase() === artist.toLowerCase() || a.artist.toLowerCase().includes(artist.toLowerCase())
      )
      if (hit && hit.weight > 0) {
        artistBonus = Math.max(artistBonus, hit.weight * 0.03)
      }
    }
  } catch { /* ignore if DB not ready */ }

  if (tod === 'morning') {
    let s = 1 - Math.abs(flow.energy - 0.68)
    if (/(pop|indie|funk|dance|electronic|nu disco|synthwave)/i.test(g)) s += 0.35
    if (/(ambient|sleep|dark|doomer|metal)/i.test(g)) s -= 0.35
    return s + artistBonus
  }
  if (tod === 'evening') {
    let s = 1 - Math.abs(flow.energy - 0.55)
    if (/(synthwave|indie|r&b|soul|electronic|deep house|alternative|chill)/i.test(g)) s += 0.35
    return s + artistBonus
  }
  if (tod === 'night') {
    let s = 1 - Math.abs(flow.energy - 0.3)
    if (/(ambient|lo-?fi|chill|synthwave|soul|r&b|jazz|acoustic|downtempo|night)/i.test(g)) s += 0.45
    if (/(metal|phonk|hardcore|dubstep|punk|hardstyle|thrash)/i.test(g)) s -= 0.75
    return s + artistBonus
  }
  // Day (12:00–17:59): neutral balanced universal mix
  return 0.5 + artistBonus
}

function scorePromptMatch(t: Track, profile: WavePromptProfile): number {
  const flow = estimateTrackFlow(t)
  const [minBpm, maxBpm] = profile.target_bpm_range
  const targetMidBpm = (minBpm + maxBpm) / 2
  const targetEnergy = profile.energy === 'low' ? 0.28 : profile.energy === 'high' ? 0.85 : 0.56

  let score = 1.5 - Math.abs(flow.energy - targetEnergy) * 1.3 - Math.abs(flow.bpm - targetMidBpm) / 100
  if (flow.bpm >= minBpm - 8 && flow.bpm <= maxBpm + 8) score += 0.5

  const hay = `${t.genre || ''} ${t.title || ''} ${t.artist || ''} ${t.album || ''}`.toLowerCase()
  for (const g of profile.genres) {
    if (g && hay.includes(g.toLowerCase())) score += 0.45
  }
  for (const a of profile.seed_artists) {
    if (a && t.artist.toLowerCase().includes(a.toLowerCase())) score += 0.65
  }
  if (profile.instrumental_only) {
    if (/(instrumental|lofi|lo-fi|ambient|piano|classical|beats|soundtrack|ost)/i.test(hay)) score += 0.9
    if (/(feat\.|ft\.|vocal|karaoke|lyrics|rap|hip-hop)/i.test(hay)) score -= 0.85
  }
  return score
}

// ---------------------------------------------------------------------------
// Strict Anti-Repeat (45-track rolling window), Artist Cap (max 2 in a row) & Blacklist Gate
// ---------------------------------------------------------------------------

interface AntiRepeatContext {
  blacklistTracks: Set<string>
  blacklistArtists: Set<string>
  recentWindowIds: Set<string> // rolling last 45 played track IDs
  recentWindowKeys: Set<string> // rolling last 45 normalized artist::title keys
  cooldown48h: Set<string>
  profileCooldown: Set<string>
  playedEver: Set<string>
  likedIds: Set<string>
  smallLibrary: boolean
  recentArtistWindow: string[] // rolling recent primary artists (used for max-2 consecutive + spacing)
  excludedIds: Set<string>
  excludedKeys: Set<string>
}

function buildAntiRepeatContext(exclude: string[], recentArtists: string[] = []): AntiRepeatContext {
  const { tracks: blacklistTracks, artists: blacklistArtists } = getWaveBlacklistSets()

  const totalKnown = (db().prepare('SELECT COUNT(*) c FROM tracks').get() as { c: number }).c
  const smallLibrary = totalKnown < 45

  // Rolling 45-track anti-repeat window (IDs + normalized artist::title keys)
  const recentWin = getWaveRecentWindow(ANTI_REPEAT_WINDOW)
  const recentWindowIds = recentWin.ids
  const recentWindowKeys = recentWin.keys

  // 48-hour cooldown for tracks that finished playing (>=75% or event='finish')
  const cutoff48h = Date.now() - 48 * 60 * 60 * 1000
  const finished48h = db()
    .prepare(
      `SELECT DISTINCT track_id FROM play_history
       WHERE played_at >= ? AND (event = 'finish' OR (duration > 0 AND listened / duration >= 0.75))`
    )
    .all(cutoff48h) as { track_id: string }[]
  const cooldown48h = new Set<string>(finished48h.map((r) => r.track_id))

  let profileCooldown = new Set<string>()
  try {
    profileCooldown = getTracksInCooldown(3.5)
  } catch {
    /* ignore if DB not ready */
  }

  // All tracks ever played & liked (used by Discovery / 25% fresh similar quota)
  const allPlayedRows = db()
    .prepare('SELECT DISTINCT track_id FROM play_history ORDER BY played_at DESC LIMIT 800')
    .all() as { track_id: string }[]
  const playedEver = new Set<string>(allPlayedRows.map((r) => r.track_id))

  const likedRows = db().prepare('SELECT id FROM tracks WHERE liked=1').all() as { id: string }[]
  const likedIds = new Set<string>(likedRows.map((r) => r.id))

  const excludedIds = new Set<string>(exclude)
  const excludedKeys = new Set<string>()
  if (exclude.length) {
    const sampleExclude = exclude.slice(0, 200)
    const placeholders = sampleExclude.map(() => '?').join(',')
    const exRows = db()
      .prepare(`SELECT artist, title FROM tracks WHERE id IN (${placeholders})`)
      .all(...sampleExclude) as { artist: string; title: string }[]
    for (const r of exRows) {
      const k = normalizeDjTrackKey(r.artist, r.title)
      if (k) excludedKeys.add(k)
    }
  }

  const baseRecentArtists = recentArtists.length
    ? recentArtists.slice(-6).map((a) => primaryArtistKey(a)).filter(Boolean)
    : recentWin.recentArtists.slice(-6)

  return {
    blacklistTracks,
    blacklistArtists,
    recentWindowIds,
    recentWindowKeys,
    cooldown48h,
    profileCooldown,
    playedEver,
    likedIds,
    smallLibrary,
    recentArtistWindow: baseRecentArtists,
    excludedIds,
    excludedKeys
  }
}

function isBlacklisted(t: Track, ctx: AntiRepeatContext): boolean {
  if (ctx.blacklistTracks.has(t.id.toLowerCase())) return true
  if (ctx.blacklistTracks.has(trackCompositeKey(t))) return true
  if (ctx.blacklistTracks.has(`${(t.artist || '').trim().toLowerCase()}::${(t.title || '').trim().toLowerCase()}`)) {
    return true
  }
  for (const name of splitArtistNames(t.artist)) {
    if (ctx.blacklistArtists.has(name.toLowerCase())) return true
  }
  if (ctx.blacklistArtists.has((t.artist || '').trim().toLowerCase())) return true
  return false
}

function canAcceptCandidate(
  t: Track,
  ctx: AntiRepeatContext,
  opts: {
    relaxCooldown48h?: boolean
    relaxRecentWindow?: boolean
    relaxArtistSpacing?: boolean
    allowOverConsecutiveCap?: boolean
    requireUnheard?: boolean
  } = {}
): boolean {
  if (!t?.id || ctx.excludedIds.has(t.id)) return false
  const cKey = trackCompositeKey(t)
  if (cKey && ctx.excludedKeys.has(cKey)) return false
  if (isBlacklisted(t, ctx)) return false

  // Rolling 45-track anti-repeat window (strictly blocks recently played tracks by ID and normalized artist::title)
  if (!opts.relaxRecentWindow) {
    if (ctx.recentWindowIds.has(t.id) || (cKey && ctx.recentWindowKeys.has(cKey))) {
      return false
    }
  }

  if (!opts.relaxCooldown48h && !ctx.smallLibrary && ctx.cooldown48h.has(t.id)) return false
  if (!opts.relaxCooldown48h && !ctx.smallLibrary && ctx.profileCooldown.has(t.id)) return false

  if (opts.requireUnheard && (ctx.playedEver.has(t.id) || ctx.likedIds.has(t.id))) return false

  const aKey = primaryArtistKey(t.artist)
  // Strict cap: max 2 consecutive tracks of the same artist
  if (!opts.allowOverConsecutiveCap && exceedsConsecutiveArtistCap(aKey, ctx.recentArtistWindow)) {
    return false
  }
  // Soft diversity preference: space out same artist by 4-5 tracks when pool allows
  if (!opts.relaxArtistSpacing && aKey && ctx.recentArtistWindow.slice(-4).includes(aKey)) {
    return false
  }
  return true
}

function markAccepted(t: Track, ctx: AntiRepeatContext): void {
  ctx.excludedIds.add(t.id)
  const cKey = trackCompositeKey(t)
  if (cKey) ctx.excludedKeys.add(cKey)
  const aKey = primaryArtistKey(t.artist)
  if (aKey) {
    ctx.recentArtistWindow.push(aKey)
    if (ctx.recentArtistWindow.length > 12) ctx.recentArtistWindow.shift()
  }
}

/** Scores a candidate track using the local SQLite behavioral profile (artists, genres, tags, tracks, likes). */
function scoreTrackByBehavior(t: Track, taste: WaveTasteMaps, likedIds: Set<string>): number {
  let score = 0
  const artists = splitArtistNames(t.artist)
  let bestArtistScore = 0
  let worstArtistScore = 0
  for (const name of artists.length ? artists : [t.artist]) {
    const k = primaryArtistKey(name)
    const hit = taste.artists.get(k) ?? taste.artists.get(name.trim().toLowerCase())
    if (hit) {
      if (hit.score > bestArtistScore) bestArtistScore = hit.score
      if (hit.score < worstArtistScore) worstArtistScore = hit.score
    }
  }
  // If user actively dislikes/skips this artist, let negative weight dominate
  const artistSignal = worstArtistScore <= -5 ? worstArtistScore : bestArtistScore
  score += Math.max(-10, Math.min(12, artistSignal * 0.25))

  if (t.genre) {
    const gHit = taste.genres.get(t.genre.trim().toLowerCase())
    if (gHit) score += Math.max(-4, Math.min(5, gHit.score * 0.2))
  }

  let tagSum = 0
  let tagCount = 0
  for (const tag of extractTrackTags(t)) {
    const th = taste.tags.get(tag)
    if (th) {
      tagSum += th.score
      tagCount++
    }
  }
  if (tagCount > 0) {
    score += Math.max(-3, Math.min(4, (tagSum / tagCount) * 0.18))
  }

  const tScore = taste.tracks.get(trackCompositeKey(t)) ?? taste.tracks.get(t.id.toLowerCase()) ?? 0
  score += Math.max(-10, Math.min(8, tScore * 0.35))

  if (t.liked || likedIds.has(t.id)) {
    score += 2.2
  }
  return score
}

function getFamiliarLocalPool(taste: WaveTasteMaps, likedIds: Set<string>): Track[] {
  // Liked tracks + tracks by high-behavioral-score artists + finished/replayed tracks
  const liked = db()
    .prepare('SELECT * FROM tracks WHERE liked=1 ORDER BY RANDOM() LIMIT 150')
    .all()
    .map(toTrack) as Track[]

  const topHist = db()
    .prepare(
      `SELECT t.*, COUNT(h.id) plays FROM tracks t
       JOIN play_history h ON h.track_id = t.id
       WHERE h.event IN ('finish', 'replay')
       GROUP BY t.id ORDER BY plays DESC LIMIT 80`
    )
    .all()
    .map(toTrack) as Track[]

  const localOther = db()
    .prepare("SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL ORDER BY RANDOM() LIMIT 80")
    .all()
    .map(toTrack) as Track[]

  const byId = new Map<string, Track>()
  for (const t of [...liked, ...topHist, ...localOther]) byId.set(t.id, t)
  return [...byId.values()]
    .map((t) => ({ t, s: scoreTrackByBehavior(t, taste, likedIds) + Math.random() * 1.4 }))
    .filter((x) => x.s > -2.5)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t)
}

/**
 * Wave Engine v2:
 * - Implicit feedback weights + strict wave_blacklist
 * - Discovery Ratio: familiar (80/20), balanced (50/50), discovery (15/85)
 * - AI Prompt Wave (LLM JSON or offline RU/EN keyword parser)
 * - Strict Anti-Repeat (48h track cooldown + 1-in-5 artist cooldown + blacklist)
 * - Time-of-Day adaptation (auto-bypassed for explicit AI prompt / vibe)
 * - Smooth Flow BPM/Energy chaining starting from anchorTrack
 */
export async function waveNext(
  count: number,
  exclude: string[],
  source: WaveSource = 'auto',
  mixOverride?: SuperWaveMix,
  opts?: WaveOptions
): Promise<Track[]> {
  const settings = getSettings()
  const discoveryMode: DiscoveryMode = opts?.discoveryMode ?? settings.discoveryMode ?? 'balanced'
  const promptProfile = opts?.promptProfile ?? null
  const blendFriend = opts?.blendFriend ?? null
  const useTimeAdapt = Boolean(
    (opts?.timeAdapt ?? settings.waveTimeAdapt) && !promptProfile && !blendFriend && !opts?.vibe && !opts?.seedTrack
  )
  const tod = getLocalTimeOfDay()

  const ctx = buildAntiRepeatContext(exclude, opts?.recentArtists ?? [])
  const taste = getWaveTasteMaps()
  const out: Track[] = []

  const pushFiltered = (
    candidates: Track[],
    limit: number,
    options: {
      requireUnheard?: boolean
      scorer?: (t: Track) => number
      relax48h?: boolean
      relaxRecentWindow?: boolean
      relaxArtistSpacing?: boolean
    } = {}
  ): number => {
    const filterOpts = {
      requireUnheard: options.requireUnheard,
      relaxCooldown48h: options.relax48h,
      relaxRecentWindow: options.relaxRecentWindow,
      relaxArtistSpacing: options.relaxArtistSpacing
    }
    let list = candidates.filter((t) => canAcceptCandidate(t, ctx, filterOpts))
    if (options.scorer) {
      list = list
        .map((t) => ({ t, s: options.scorer!(t) + Math.random() * 0.25 }))
        .sort((a, b) => b.s - a.s)
        .map((x) => x.t)
    } else {
      list = list
        .map((t) => ({
          t,
          s:
            scoreTrackByBehavior(t, taste, ctx.likedIds) +
            (useTimeAdapt ? scoreTimeOfDay(t, tod) : 0) +
            Math.random() * 0.9
        }))
        .sort((a, b) => b.s - a.s)
        .map((x) => x.t)
    }
    let added = 0
    for (const t of list) {
      if (added >= limit || out.length >= count) break
      if (!canAcceptCandidate(t, ctx, filterOpts)) {
        continue
      }
      markAccepted(t, ctx)
      out.push(t)
      added++
    }
    return added
  }

  const finalize = (tracks: Track[]): Track[] => {
    const smooth = orderBySmoothFlow(tracks, opts?.anchorTrack, opts?.recentArtists ?? [])
    return hydrateTracks(smooth)
  }

  // -------------------------------------------------------------------------
  // Mode -1: Friend Blend (50/50 top artists of Me & Friend, prioritizing shared overlap!)
  // -------------------------------------------------------------------------
  if (blendFriend) {
    const myArtists = positive('artist').map((a) => a.key)
    const friendArtists = (blendFriend.topArtists ?? []).map((a) => a.name).filter(Boolean)
    const mySet = new Set(myArtists.map((a) => a.toLowerCase()))
    const friendSet = new Set(friendArtists.map((a) => a.toLowerCase()))

    const sharedArtists = myArtists.filter((a) => friendSet.has(a.toLowerCase()))
    const myOnly = myArtists.filter((a) => !friendSet.has(a.toLowerCase()))
    const friendOnly = friendArtists.filter((a) => !mySet.has(a.toLowerCase()))

    const pickSample = (arr: string[], n: number): string[] => shuffleInPlace([...arr]).slice(0, n)

    const fetchArtistPool = async (names: string[]): Promise<Track[]> => {
      const lists = await Promise.all(
        names.map(async (name) => {
          try {
            const aid = await dz.artistIdByName(name)
            if (aid) {
              const radio = await dz.artistRadio(aid)
              if (radio.length) return radio.slice(0, 8)
            }
            return (await dz.search(name)).slice(0, 6)
          } catch {
            return [] as Track[]
          }
        })
      )
      return shuffleInPlace(lists.flat())
    }

    const [sharedPool, myPool, friendPool] = await Promise.all([
      fetchArtistPool(pickSample(sharedArtists, 4)),
      fetchArtistPool(pickSample(myOnly.length ? myOnly : myArtists, 4)),
      fetchArtistPool(pickSample(friendOnly.length ? friendOnly : friendArtists, 4))
    ])

    // Prioritize shared overlap first (~30-40%), then strictly alternate 50/50 between My pool & Friend pool
    const sharedQuota = sharedPool.length ? Math.min(Math.ceil(count * 0.35), sharedPool.length) : 0
    if (sharedQuota > 0) {
      pushFiltered(sharedPool, sharedQuota)
    }

    const remaining = count - out.length
    const interleaved5050: Track[] = []
    const maxLen = Math.max(myPool.length, friendPool.length)
    for (let i = 0; i < maxLen; i++) {
      if (i < friendPool.length) interleaved5050.push(friendPool[i])
      if (i < myPool.length) interleaved5050.push(myPool[i])
    }
    if (remaining > 0) {
      pushFiltered(interleaved5050, remaining)
    }
    if (out.length < count) {
      pushFiltered([...sharedPool, ...interleaved5050], count - out.length, { relax48h: true })
    }
    if (out.length) return finalize(out)
  }

  // -------------------------------------------------------------------------
  // Mode 0: AI Prompt Wave ("Волна по текстовому запросу")
  // -------------------------------------------------------------------------
  if (promptProfile) {
    const queries: string[] = []
    const suffix = promptProfile.instrumental_only ? ' instrumental' : ''
    for (const g of promptProfile.genres.slice(0, 3)) {
      queries.push(`${g}${suffix}`.trim())
    }
    for (const a of promptProfile.seed_artists.slice(0, 3)) {
      queries.push(`${a}${suffix}`.trim())
    }
    if (!queries.length && promptProfile.rawPrompt) queries.push(promptProfile.rawPrompt)

    const pools = await Promise.all([
      ...queries.map((q) => dz.search(q).catch(() => [] as Track[])),
      // Also resolve artist radio for top 2 seed artists for richer variety
      ...promptProfile.seed_artists.slice(0, 2).map(async (a) => {
        try {
          const aid = await dz.artistIdByName(a)
          return aid ? await dz.artistRadio(aid) : []
        } catch {
          return [] as Track[]
        }
      })
    ])

    // Include matching local / liked tracks as well
    const localPool = db()
      .prepare('SELECT * FROM tracks ORDER BY RANDOM() LIMIT 150')
      .all()
      .map(toTrack) as Track[]
    const combined = shuffleInPlace([...pools.flat(), ...localPool])

    pushFiltered(combined, count, {
      scorer: (t) => scorePromptMatch(t, promptProfile)
    })
    if (out.length < count) {
      pushFiltered(combined, count - out.length, {
        scorer: (t) => scorePromptMatch(t, promptProfile),
        relax48h: true
      })
    }
    if (out.length) return finalize(out)
  }

  // -------------------------------------------------------------------------
  // Mode A: Explicit vibe shift ("Сменить вайб")
  // -------------------------------------------------------------------------
  if (opts?.vibe && VIBE_QUERIES[opts.vibe]) {
    const qs = VIBE_QUERIES[opts.vibe]
    const pools = await Promise.all(qs.map((q) => dz.search(q).catch(() => [] as Track[])))
    const combined = shuffleInPlace(pools.flat())
    pushFiltered(combined, count)
    if (out.length) return finalize(out)
  }

  // -------------------------------------------------------------------------
  // Mode B: Tune wave specifically around a chosen seed track
  // -------------------------------------------------------------------------
  if (opts?.seedTrack) {
    const seed = opts.seedTrack
    if (seed.artist) addWeight('artist', seed.artist, 3, seed.genre || '')
    if (seed.genre) addWeight('genre', seed.genre, 3, seed.genre)

    const seedPool: Track[] = []
    if (isYouTubeMusicConnected() && (seed.source === 'youtube' || seed.youtubeId)) {
      const ytVid = seed.youtubeId || seed.ref
      if (ytVid) {
        const ytRadio = await fetchUpNextRadio(ytVid, 12).catch(() => [] as Track[])
        seedPool.push(...ytRadio)
      }
    }
    try {
      const artistId = seed.artistId ?? (await dz.artistIdByName(seed.artist))
      if (artistId) {
        const [radio, related] = await Promise.all([
          dz.artistRadio(artistId).catch(() => [] as Track[]),
          dz.related(artistId).catch(() => [] as { id: number; name: string }[])
        ])
        seedPool.push(...radio)
        const relSample = shuffleInPlace([...related]).slice(0, 3)
        const relTracks = await Promise.all(relSample.map((a) => dz.artistRadio(a.id).catch(() => [] as Track[])))
        for (const list of relTracks) seedPool.push(...list.slice(0, 6))
      } else if (seed.genre || seed.artist) {
        seedPool.push(...(await dz.search(`${seed.artist} ${seed.genre}`.trim()).catch(() => [] as Track[])))
      }
    } catch {
      /* continue */
    }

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

    shuffleInPlace(seedPool)
    pushFiltered(seedPool, count)
    if (out.length >= count) return finalize(out)
  }

  // -------------------------------------------------------------------------
  // Discovery Balance: Default Balanced ~75% proven user vibe / ~25% fresh similar artists & tracks
  // (Familiar 85/15 | Balanced 75/25 | Discovery 25/75)
  // -------------------------------------------------------------------------
  const provenRatio = discoveryMode === 'familiar' ? 0.85 : discoveryMode === 'discovery' ? 0.25 : 0.75
  const provenTarget = Math.max(0, Math.round(count * provenRatio))
  const discoveryTarget = Math.max(0, count - provenTarget)

  // Local proven-vibe portion (cap at provenTarget so ~25% discovery slots stay reserved for fresh similar tracks!)
  let provenAdded = 0
  if (provenTarget > 0) {
    const famPool = getFamiliarLocalPool(taste, ctx.likedIds)
    const localCap = Math.min(provenTarget, Math.max(1, Math.ceil(provenTarget * 0.65)))
    provenAdded += pushFiltered(famPool, localCap)
    if (discoveryMode === 'familiar' && provenAdded < Math.min(provenTarget, famPool.length)) {
      provenAdded += pushFiltered(famPool, provenTarget - provenAdded, { relax48h: true })
    }
  }

  if (out.length >= count) return finalize(out)

  // Fill remaining proven-vibe + discovery slots across connected services & Deezer
  const remainingNeeded = count - out.length
  const requireUnheard = discoveryMode === 'discovery'
  const hasYandex = Boolean(getYandexToken())
  const hasSpotify = getSpotifyStatus().connected
  const hasSoundCloud = Boolean(getSoundCloudToken())
  const hasYouTube = isYouTubeMusicConnected()
  const connectedCount = Number(hasYandex) + Number(hasSpotify) + Number(hasSoundCloud) + Number(hasYouTube)

  // Reserve discoveryTarget slots for fresh similar artists/tracks when filling from external services
  const serviceQuota = Math.max(0, remainingNeeded - discoveryTarget)

  // Hybrid "Super-Wave" across connected services
  if (serviceQuota > 0 && (source === 'hybrid' || (source === 'auto' && connectedCount >= 2))) {
    const mix = mixOverride ?? settings.superWaveMix
    const wY = hasYandex ? Math.max(0, mix.yandex) : 0
    const wS = hasSpotify ? Math.max(0, mix.spotify) : 0
    const wSC = hasSoundCloud ? Math.max(0, mix.soundcloud) : 0
    const wYT = hasYouTube ? Math.max(20, Math.round((wY + wS + wSC) / Math.max(1, connectedCount - 1) || 35)) : 0
    const wL = Math.max(0, mix.local)
    const sum = wY + wS + wSC + wYT + wL || 1
    const yNeed = Math.round((serviceQuota * wY) / sum)
    const sNeed = Math.round((serviceQuota * wS) / sum)
    const scNeed = Math.round((serviceQuota * wSC) / sum)
    const ytNeed = hasYouTube ? Math.max(2, Math.round((serviceQuota * wYT) / sum)) : 0

    const [yTracks, sTracks, scTracks, ytTracks] = await Promise.all([
      yNeed > 0 ? fetchYandexWaveTracks([...ctx.excludedIds]).catch(() => [] as Track[]) : Promise.resolve([]),
      sNeed > 0 ? fetchSpotifyWaveTracks(sNeed + 4, [...ctx.excludedIds]).catch(() => [] as Track[]) : Promise.resolve([]),
      scNeed > 0
        ? fetchSoundCloudWaveTracks(scNeed + 4, [...ctx.excludedIds]).catch(() => [] as Track[])
        : Promise.resolve([]),
      ytNeed > 0
        ? fetchYouTubeMusicWaveTracks(ytNeed + 4, [...ctx.excludedIds]).catch(() => [] as Track[])
        : Promise.resolve([])
    ])

    const interleaved: Track[] = []
    const buckets = [yTracks, sTracks, scTracks, ytTracks]
    let more = true
    while (more) {
      more = false
      for (const b of buckets) {
        const item = b.shift()
        if (item) {
          interleaved.push(item)
          more = true
        }
      }
    }
    const externalQuota = Math.max(0, serviceQuota - Math.round((serviceQuota * wL) / sum))
    provenAdded += pushFiltered(interleaved, externalQuota, { requireUnheard })
  } else if (serviceQuota > 0 && (source === 'yandex' || source === 'auto') && hasYandex) {
    try {
      const ymTracks = await fetchYandexWaveTracks([...ctx.excludedIds])
      provenAdded += pushFiltered(ymTracks, serviceQuota, { requireUnheard })
    } catch {
      /* fallback below */
    }
  } else if (serviceQuota > 0 && (source === 'soundcloud' || (source === 'auto' && !hasYandex && !hasSpotify && !hasYouTube)) && hasSoundCloud) {
    try {
      const scNeed = source === 'soundcloud' ? serviceQuota : Math.max(2, Math.round(serviceQuota * 0.65))
      const scTracks = await fetchSoundCloudWaveTracks(scNeed + 4, [...ctx.excludedIds])
      provenAdded += pushFiltered(scTracks, scNeed, { requireUnheard })
    } catch {
      /* fallback below */
    }
  } else if (serviceQuota > 0 && source === 'auto' && hasYouTube && !hasYandex && !hasSpotify && !hasSoundCloud) {
    try {
      const ytNeed = Math.max(2, Math.round(serviceQuota * 0.6))
      const ytTracks = await fetchYouTubeMusicWaveTracks(ytNeed + 4, [...ctx.excludedIds])
      provenAdded += pushFiltered(ytTracks, ytNeed, { requireUnheard })
    } catch {
      /* fallback below */
    }
  } else if (serviceQuota > 0 && source === 'auto' && hasSpotify && !hasYandex && !hasSoundCloud && !hasYouTube) {
    try {
      const spNeed = Math.max(2, Math.round(serviceQuota * 0.6))
      const spTracks = await fetchSpotifyWaveTracks(spNeed + 4, [...ctx.excludedIds])
      provenAdded += pushFiltered(spTracks, spNeed, { requireUnheard })
    } catch {
      /* fallback below */
    }
  }

  if (out.length >= count) return finalize(out)

  // Autonomous Deezer Recommendation Engine (driven by behavioral wave_taste_profile + 75/25 balance)
  const existingPosArtists = positive('artist')
  if (!existingPosArtists.length) {
    const likedRows = db()
      .prepare("SELECT artist FROM tracks WHERE liked=1 AND artist != '' LIMIT 100")
      .all() as { artist: string }[]
    for (const row of likedRows) {
      for (const name of splitArtistNames(row.artist)) addWeight('artist', name, 5)
    }
  }

  const dislikedArtists = new Set<string>()
  for (const [k, v] of taste.artists.entries()) {
    if (v.score <= -4) dislikedArtists.add(k)
  }
  const dislikedGenres = new Set<string>()
  for (const [k, v] of taste.genres.entries()) {
    if (v.score <= -5) dislikedGenres.add(k)
  }

  const artists: W[] = [...taste.artists.entries()]
    .filter(([k, v]) => v.score > 0 && !ctx.blacklistArtists.has(k) && !dislikedArtists.has(k))
    .map(([, v]) => ({ key: v.name, weight: v.score }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 30)

  const genres: W[] = [...taste.genres.entries()]
    .filter(([k, v]) => v.score > 0 && !dislikedGenres.has(k))
    .map(([, v]) => ({ key: v.name, weight: v.score }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 20)

  const coldStart = !artists.length && !genres.length

  const radioCache = new Map<number, Track[]>()
  const relatedCache = new Map<number, { id: number; name: string }[]>()
  let chartPool: Track[] | null = null

  const getChart = async (): Promise<Track[]> => {
    if (!chartPool) chartPool = await dz.chart().catch(() => [])
    return chartPool
  }

  const getArtistRadio = async (id: number): Promise<Track[]> => {
    if (!radioCache.has(id)) {
      const radio = await dz.artistRadio(id).catch(() => [])
      radioCache.set(id, radio.length ? radio : await dz.artistTop(id).catch(() => []))
    }
    return radioCache.get(id) ?? []
  }

  const getRelated = async (id: number): Promise<{ id: number; name: string }[]> => {
    if (!relatedCache.has(id)) relatedCache.set(id, await dz.related(id).catch(() => []))
    return relatedCache.get(id) ?? []
  }

  const pickBucket = async (bucket: 'pref' | 'similar' | 'discovery'): Promise<Track[]> => {
    if (coldStart) {
      if (useTimeAdapt && tod === 'night') {
        const calm = await dz.search('night chill ambient lofi').catch(() => [])
        if (calm.length) return calm
      }
      return getChart()
    }

    if (bucket === 'discovery') {
      const known = new Set(genres.map((g) => g.key.toLowerCase()))
      const options = (await dz.genres().catch(() => [])).filter(
        (g) => !known.has(g.name.toLowerCase()) && !dislikedGenres.has(g.name.toLowerCase())
      )
      if (options.length) {
        const gArtists = await dz.genreArtists(rand(options).id).catch(() => [])
        if (gArtists.length) return getArtistRadio(rand(gArtists).id)
      }
      return getChart()
    }

    if (bucket === 'similar' && artists.length) {
      const seed = pickWeighted(artists)
      const seedId = await dz.artistIdByName(seed.key).catch(() => null)
      if (seedId) {
        const rel = (await getRelated(seedId)).filter(
          (a) =>
            !dislikedArtists.has(primaryArtistKey(a.name)) &&
            !ctx.blacklistArtists.has(primaryArtistKey(a.name)) &&
            !ctx.blacklistArtists.has(a.name.toLowerCase())
        )
        if (rel.length) return getArtistRadio(rand(rel).id)
      }
    }

    if (genres.length && (!artists.length || Math.random() < 0.28)) {
      const g = pickWeighted(genres)
      const gid = (await dz.genres().catch(() => [])).find((x) => x.name.toLowerCase() === g.key.toLowerCase())?.id
      if (gid) {
        const gArtists = (await dz.genreArtists(gid).catch(() => [])).filter(
          (a) =>
            !dislikedArtists.has(primaryArtistKey(a.name)) &&
            !ctx.blacklistArtists.has(primaryArtistKey(a.name)) &&
            !ctx.blacklistArtists.has(a.name.toLowerCase())
        )
        if (gArtists.length) return getArtistRadio(rand(gArtists).id)
      }
    }

    if (artists.length) {
      const a = pickWeighted(artists)
      const id = await dz.artistIdByName(a.key).catch(() => null)
      if (id) return getArtistRadio(id)
    }

    return getChart()
  }

  // Schedule exact remaining proven-vibe (~75% total) vs fresh similar (~25% total) slots
  const slotsLeft = count - out.length
  const provenSlotsRemaining = Math.max(0, Math.min(slotsLeft, provenTarget - provenAdded))
  const freshSlotsRemaining = Math.max(0, slotsLeft - provenSlotsRemaining)
  const schedule: ('pref' | 'similar' | 'discovery')[] = []
  for (let i = 0; i < provenSlotsRemaining; i++) {
    schedule.push('pref')
  }
  for (let i = 0; i < freshSlotsRemaining; i++) {
    schedule.push(i < Math.ceil(freshSlotsRemaining * 0.75) ? 'similar' : 'discovery')
  }
  shuffleInPlace(schedule)

  const maxAttempts = Math.max(24, (discoveryTarget + slotsLeft) * 3)
  for (let attempt = 0; attempt < maxAttempts && out.length < count; attempt++) {
    const bucket = schedule[Math.min(attempt, schedule.length - 1)] ?? 'similar'
    const preferFreshUnheard = bucket === 'similar' || bucket === 'discovery'
    try {
      const rawPool = (await pickBucket(bucket)).filter((t) => !dislikedArtists.has(primaryArtistKey(t.artist)))
      const added = pushFiltered(rawPool, 1, { requireUnheard: requireUnheard || preferFreshUnheard })
      if (!added && preferFreshUnheard && !requireUnheard) {
        // If all similar tracks were already heard long ago (still outside 45-track window!), accept best match
        pushFiltered(rawPool, 1, { requireUnheard: false })
      }
    } catch {
      /* retry next bucket */
    }
  }

  // Graceful fallback if strict unheard / 48h cooldown left slots unfilled (e.g. small offline library)
  if (out.length < count) {
    const localFallback = (
      db()
        .prepare(
          "SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL OR liked=1 ORDER BY liked DESC, RANDOM() LIMIT 120"
        )
        .all()
        .map(toTrack) as Track[]
    ).filter((t) => !dislikedArtists.has(primaryArtistKey(t.artist)))

    // Step 1: relax 48h cooldown while still keeping 45-track rolling window and max-2 consecutive artist cap
    pushFiltered(localFallback, count - out.length, { relax48h: true, relaxArtistSpacing: true })

    // Step 2: if library itself has < 45 tracks, relax rolling window while STILL enforcing max-2 consecutive & blacklist
    if (out.length < count) {
      pushFiltered(localFallback, count - out.length, {
        relax48h: true,
        relaxRecentWindow: true,
        relaxArtistSpacing: true
      })
    }

    // Step 3: last resort if only 1 artist exists in entire local library (NEVER relax wave_blacklist!)
    if (out.length < count) {
      for (const t of localFallback) {
        if (out.length >= count) break
        if (
          canAcceptCandidate(t, ctx, {
            relaxCooldown48h: true,
            relaxRecentWindow: true,
            relaxArtistSpacing: true,
            allowOverConsecutiveCap: true
          })
        ) {
          markAccepted(t, ctx)
          out.push(t)
        }
      }
    }
  }

  return finalize(out)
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

export async function moodMix(mood: MoodKind, count = 20): Promise<Track[]> {
  const cfg = MOOD_CFG[mood]
  const ctx = buildAntiRepeatContext([])
  const pool: Track[] = []

  const local = db()
    .prepare("SELECT * FROM tracks WHERE source='local' OR cached_path IS NOT NULL OR liked=1")
    .all()
    .map(toTrack) as Track[]
  for (const t of local) {
    if (isBlacklisted(t, ctx)) continue
    const bpmHit = t.bpm ? t.bpm >= cfg.minBpm && t.bpm <= cfg.maxBpm : false
    const genreHit = t.genre ? cfg.genres.some((g) => t.genre.toLowerCase().includes(g)) : false
    if (bpmHit || genreHit) pool.push(t)
  }

  const online = await Promise.all(cfg.queries.map((q) => dz.search(q).catch(() => [] as Track[])))
  for (const list of online) {
    for (const t of list) {
      if (!isBlacklisted(t, ctx)) pool.push(t)
    }
  }

  shuffleInPlace(pool)
  const out: Track[] = []
  for (const t of pool) {
    if (out.length >= count) break
    if (canAcceptCandidate(t, ctx, { relaxCooldown48h: true })) {
      markAccepted(t, ctx)
      out.push(t)
    }
  }
  return hydrateTracks(orderBySmoothFlow(out))
}
