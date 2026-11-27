import type { ArtistSummary, Track, TrackRadioStation } from '../shared/types'
import {
  getWaveBlacklistSets,
  hydrateTracks,
  listWaveBlacklist,
  normalizeDjPrimaryArtist,
  normalizeDjTrackKey,
  saveRecentRadio,
  splitArtistNames
} from './db'
import * as dz from './deezer'
import { fetchSpotifyTrackRadio, getSpotifyStatus } from './spotifyAuth'
import { fetchYandexTrackRadio, getYandexToken } from './yandexAuth'

interface ScoredCandidate {
  track: Track
  tierScore: number
  isRelated: boolean
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function makeStationId(seed: Track): string {
  const key = normalizeDjTrackKey(seed.artist, seed.title)
  return key && key !== '::' ? `radio:${key}` : `radio:${seed.id}`
}

function primaryArtistKey(artist: string): string {
  return normalizeDjPrimaryArtist(artist) || (splitArtistNames(artist)[0] || artist || '').trim().toLowerCase()
}

function buildBlacklistGate(): {
  blockedIds: Set<string>
  blockedKeys: Set<string>
  blockedArtists: Set<string>
} {
  const { tracks, artists } = getWaveBlacklistSets()
  const blockedIds = new Set<string>(tracks)
  const blockedKeys = new Set<string>()
  const blockedArtists = new Set<string>()

  for (const a of artists) {
    const norm = primaryArtistKey(a)
    if (norm) blockedArtists.add(norm)
    blockedArtists.add(a.trim().toLowerCase())
  }

  for (const entry of listWaveBlacklist()) {
    if (entry.entityType === 'artist') {
      const k1 = primaryArtistKey(entry.displayName || entry.entityKey)
      const k2 = primaryArtistKey(entry.entityKey)
      if (k1) blockedArtists.add(k1)
      if (k2) blockedArtists.add(k2)
    } else {
      blockedIds.add(entry.entityKey.toLowerCase())
      if (entry.displayName) {
        const parts = entry.displayName.split(/\s*[—–-]\s*/)
        if (parts.length >= 2) {
          const normKey = normalizeDjTrackKey(parts[0], parts.slice(1).join(' - '))
          if (normKey) blockedKeys.add(normKey)
        }
      }
    }
  }

  return { blockedIds, blockedKeys, blockedArtists }
}

function isTrackBlacklisted(
  t: Track,
  gate: { blockedIds: Set<string>; blockedKeys: Set<string>; blockedArtists: Set<string> }
): boolean {
  if (!t?.id) return true
  if (gate.blockedIds.has(t.id.toLowerCase())) return true
  const rawComposite = `${(t.artist || '').trim().toLowerCase()}::${(t.title || '').trim().toLowerCase()}`
  if (gate.blockedIds.has(rawComposite)) return true
  const normKey = normalizeDjTrackKey(t.artist, t.title)
  if (normKey && gate.blockedKeys.has(normKey)) return true
  const pArtist = primaryArtistKey(t.artist)
  if (pArtist && gate.blockedArtists.has(pArtist)) return true
  for (const part of splitArtistNames(t.artist)) {
    const low = part.trim().toLowerCase()
    if (low && gate.blockedArtists.has(low)) return true
  }
  return false
}

export async function generateTrackRadio(
  rawSeed: Track,
  opts: { refresh?: boolean } = {}
): Promise<TrackRadioStation> {
  const refresh = Boolean(opts.refresh)
  const seedTrack: Track = { ...rawSeed }
  const seedPrimaryArtist = splitArtistNames(seedTrack.artist)[0] || seedTrack.artist || ''
  const seedArtistKey = primaryArtistKey(seedTrack.artist)
  const seedNormKey = normalizeDjTrackKey(seedTrack.artist, seedTrack.title)

  // Step 1: Resolve Deezer artist.id via /search (and enrich seed cover/genre if missing)
  let dzArtistId: number | null = seedTrack.source === 'deezer' && seedTrack.artistId ? seedTrack.artistId : null
  let seedGenre = seedTrack.genre || ''

  try {
    const searchQuery = `${seedPrimaryArtist} ${seedTrack.title}`.trim()
    const hits = searchQuery ? await dz.search(searchQuery) : []
    const exactHit =
      hits.find((h) => normalizeDjTrackKey(h.artist, h.title) === seedNormKey) ??
      hits.find((h) => primaryArtistKey(h.artist) === seedArtistKey) ??
      hits[0]

    if (exactHit) {
      if (!dzArtistId && exactHit.artistId) dzArtistId = exactHit.artistId
      if (!seedTrack.cover && exactHit.cover) seedTrack.cover = exactHit.cover
      if (!seedTrack.album && exactHit.album) seedTrack.album = exactHit.album
      if (!seedTrack.duration && exactHit.duration) seedTrack.duration = exactHit.duration
      if (!seedGenre && exactHit.albumId) {
        seedGenre = await dz.albumGenre(exactHit.albumId).catch(() => '')
        if (seedGenre) seedTrack.genre = seedGenre
      }
    }
  } catch {
    /* fallback below */
  }

  if (!dzArtistId && seedPrimaryArtist) {
    dzArtistId = await dz.artistIdByName(seedPrimaryArtist).catch(() => null)
  }

  // Step 2: Gather rich similar-track pool in parallel (Deezer /related + /radio + /top + optional Yandex/Spotify)
  const scoredPool: ScoredCandidate[] = []
  let relatedArtists: { id: number; name: string; picture?: string }[] = []

  if (dzArtistId) {
    const [artistRadioTracks, relList, seedArtistTop] = await Promise.all([
      dz.artistRadio(dzArtistId).catch(() => [] as Track[]),
      dz.related(dzArtistId).catch(() => [] as { id: number; name: string; picture?: string }[]),
      dz.artistTop(dzArtistId).catch(() => [] as Track[])
    ])

    relatedArtists = relList
    for (const t of artistRadioTracks) {
      scoredPool.push({ track: t, tierScore: 3.0 + Math.random() * 0.7, isRelated: true })
    }
    for (const t of seedArtistTop.slice(0, 8)) {
      scoredPool.push({ track: t, tierScore: 1.5 + Math.random() * 0.4, isRelated: false })
    }

    // Fetch /top (and /radio for top few) of related artists in parallel
    const relOrdered = refresh ? shuffle(relatedArtists) : [...relatedArtists]
    const sampledRelated = relOrdered.slice(0, 12)

    const [relTopLists, relRadioLists] = await Promise.all([
      Promise.all(sampledRelated.map((a) => dz.artistTop(a.id).catch(() => [] as Track[]))),
      Promise.all(sampledRelated.slice(0, 4).map((a) => dz.artistRadio(a.id).catch(() => [] as Track[])))
    ])

    relTopLists.forEach((tracks, idx) => {
      const rankBonus = Math.max(0, 1.0 - idx * 0.06)
      const picked = refresh ? shuffle(tracks).slice(0, 6) : tracks.slice(0, 6)
      for (const t of picked) {
        scoredPool.push({ track: t, tierScore: 2.3 + rankBonus + Math.random() * 0.65, isRelated: true })
      }
    })
    for (const tracks of relRadioLists) {
      for (const t of shuffle(tracks).slice(0, 6)) {
        scoredPool.push({ track: t, tierScore: 2.0 + Math.random() * 0.65, isRelated: true })
      }
    }
  }

  // Optional mix-in from connected Yandex Music & Spotify (non-blocking parallel fan-out)
  const relatedNames = relatedArtists.map((a) => a.name).filter(Boolean)
  const [yandexSimilar, spotifySimilar] = await Promise.all([
    getYandexToken() ? fetchYandexTrackRadio(seedTrack, 14).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
    getSpotifyStatus().connected
      ? fetchSpotifyTrackRadio(seedTrack, refresh ? shuffle(relatedNames) : relatedNames, 12).catch(() => [] as Track[])
      : Promise.resolve([] as Track[])
  ])

  for (const t of yandexSimilar) {
    scoredPool.push({ track: t, tierScore: 2.75 + Math.random() * 0.6, isRelated: true })
  }
  for (const t of spotifySimilar) {
    scoredPool.push({ track: t, tierScore: 2.55 + Math.random() * 0.6, isRelated: true })
  }

  // Fallback search if seed artist wasn't indexed on Deezer or returned too few candidates
  if (scoredPool.length < 32) {
    const fallbackQueries = [seedGenre, seedPrimaryArtist, seedTrack.title].filter(Boolean)
    const extraLists = await Promise.all(
      fallbackQueries.slice(0, 2).map((q) => dz.search(q).catch(() => [] as Track[]))
    )
    for (const list of extraLists) {
      for (const t of list) {
        scoredPool.push({ track: t, tierScore: 1.4 + Math.random() * 0.5, isRelated: false })
      }
    }
  }

  // Step 3: Strict deduplication + wave_blacklist filtering
  const blacklistGate = buildBlacklistGate()
  const seenIds = new Set<string>([seedTrack.id.toLowerCase()])
  const seenNormKeys = new Set<string>()
  if (seedNormKey) seenNormKeys.add(seedNormKey)

  const uniqueCandidates: ScoredCandidate[] = []
  // Sort highest-affinity first so preferred source / highest tier wins deduplication
  scoredPool.sort((a, b) => b.tierScore - a.tierScore)

  for (const item of scoredPool) {
    const t = item.track
    if (!t?.id || !t.title || !t.artist) continue
    if (isTrackBlacklisted(t, blacklistGate)) continue

    const lowId = t.id.toLowerCase()
    const normKey = normalizeDjTrackKey(t.artist, t.title)
    if (seenIds.has(lowId)) continue
    if (normKey && seenNormKeys.has(normKey)) continue

    seenIds.add(lowId)
    if (normKey) seenNormKeys.add(normKey)
    uniqueCandidates.push(item)
  }

  // Step 4: Sequence 39 similar tracks after seedTrack (total ~40 tracks) with ZERO consecutive identical artists
  const TARGET_SIMILAR = 39
  const selectedSimilar: Track[] = []
  const artistCounts = new Map<string, number>()
  if (seedArtistKey) artistCounts.set(seedArtistKey, 1)

  const remaining = [...uniqueCandidates]
  let lastArtist = seedArtistKey
  const recentWindow: string[] = seedArtistKey ? [seedArtistKey] : []

  while (selectedSimilar.length < TARGET_SIMILAR && remaining.length > 0) {
    let pickIdx = -1
    let bestScore = -Infinity

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]
      const aKey = primaryArtistKey(cand.track.artist)
      // Hard rule: NEVER place the same artist consecutively
      if (aKey && aKey === lastArtist) continue

      const count = aKey ? artistCounts.get(aKey) ?? 0 : 0
      const maxForArtist = aKey === seedArtistKey ? 3 : 3
      if (count >= maxForArtist) continue

      // Keep seed artist off positions #2 and #3 so similar artists shine immediately
      if (aKey === seedArtistKey && selectedSimilar.length < 3) continue

      const inRecent3 = aKey ? recentWindow.slice(-3).includes(aKey) : false
      const score = cand.tierScore - count * 0.9 - (inRecent3 ? 3.5 : 0)
      if (score > bestScore) {
        bestScore = score
        pickIdx = i
      }
    }

    // Relax per-artist cap slightly if pool is small, still keeping hard no-consecutive-artist rule
    if (pickIdx < 0) {
      pickIdx = remaining.findIndex((cand) => {
        const aKey = primaryArtistKey(cand.track.artist)
        return !aKey || aKey !== lastArtist
      })
    }
    if (pickIdx < 0) break

    const picked = remaining.splice(pickIdx, 1)[0].track
    const pKey = primaryArtistKey(picked.artist)
    selectedSimilar.push(picked)
    if (pKey) {
      artistCounts.set(pKey, (artistCounts.get(pKey) ?? 0) + 1)
      lastArtist = pKey
      recentWindow.push(pKey)
      if (recentWindow.length > 6) recentWindow.shift()
    } else {
      lastArtist = ''
    }
  }

  // Hydrate all tracks so liked/cached state matches SQLite
  const rawFinalTracks = [seedTrack, ...selectedSimilar]
  const hydratedAll = hydrateTracks(rawFinalTracks)
  const finalSeed = hydratedAll[0] ?? seedTrack
  const finalTracks = hydratedAll.length ? hydratedAll : rawFinalTracks

  // Step 5: Compute top 3 featured similar artists (excluding seed artist)
  const relatedMap = new Map<string, { name: string; picture?: string; bonus: number }>()
  relatedArtists.forEach((a, idx) => {
    const k = primaryArtistKey(a.name)
    if (k && k !== seedArtistKey && !relatedMap.has(k)) {
      relatedMap.set(k, { name: a.name, picture: a.picture, bonus: Math.max(0.5, 4 - idx * 0.25) })
    }
  })

  const artistAppearances = new Map<string, { name: string; score: number; cover: string }>()
  for (const t of finalTracks.slice(1)) {
    const displayName = splitArtistNames(t.artist)[0] || t.artist
    const k = primaryArtistKey(displayName)
    if (!k || k === seedArtistKey) continue
    const rel = relatedMap.get(k)
    const cur = artistAppearances.get(k)
    if (cur) {
      cur.score += 1.2
      if (!cur.cover && t.cover) cur.cover = t.cover
    } else {
      artistAppearances.set(k, {
        name: rel?.name || displayName,
        score: 1.5 + (rel?.bonus ?? 0),
        cover: rel?.picture || t.cover || ''
      })
    }
  }

  const rankedFeatured = [...artistAppearances.values()].sort((a, b) => b.score - a.score)
  const featuredArtists = rankedFeatured.slice(0, 3).map((x) => x.name)

  // Step 6: Pick 2 distinct side covers for the 3-circle radio collage
  const sideCovers: string[] = []
  const usedCovers = new Set<string>()
  if (finalSeed.cover) usedCovers.add(finalSeed.cover)

  const addCover = (url?: string): void => {
    const clean = (url || '').trim()
    if (!clean || usedCovers.has(clean) || sideCovers.length >= 2) return
    usedCovers.add(clean)
    sideCovers.push(clean)
  }

  for (const feat of rankedFeatured) addCover(feat.cover)
  for (const rel of relatedArtists) addCover(rel.picture)
  for (const t of finalTracks.slice(1)) addCover(t.cover)

  const totalDurationSec = finalTracks.reduce((sum, t) => sum + Math.max(0, Number(t.duration) || 0), 0)

  const station: TrackRadioStation = {
    id: makeStationId(finalSeed),
    seedTrack: finalSeed,
    tracks: finalTracks,
    featuredArtists,
    sideCovers,
    totalDurationSec,
    updatedAt: Date.now()
  }

  saveRecentRadio(station, 6)
  return station
}

export async function generateArtistRadio(artist: ArtistSummary): Promise<TrackRadioStation> {
  const topRaw = artist.id ? await dz.artistTop(artist.id, 15).catch(() => [] as Track[]) : []
  const topClean = dz.filterArtistTopTracks(topRaw)
  let seed = topClean[0]
  if (!seed) {
    const searchHits = await dz.search(artist.name).catch(() => [] as Track[])
    seed = searchHits[0]
  }
  if (!seed) {
    throw new Error(`Не удалось найти треки для радио исполнителя «${artist.name}»`)
  }
  const baseStation = await generateTrackRadio(seed, { refresh: false })
  const artistStation: TrackRadioStation = {
    ...baseStation,
    id: `radio:artist:${artist.id || seed.id}`,
    customTitle: `${artist.name} Radio`,
    seedTrack: {
      ...baseStation.seedTrack,
      cover: artist.picture || baseStation.seedTrack.cover
    },
    updatedAt: Date.now()
  }
  saveRecentRadio(artistStation, 6)
  return artistStation
}
