import RPC from 'discord-rpc'
import type { DiscordPresencePayload, DiscordRpcStatus } from '../shared/types'
import { getSettings } from './db'

const GITHUB_URL = 'https://github.com/aidiotq/wave-player'
export const WAVE_LOGO_ASSET_KEY = 'wave_logo_v2'
export const WAVE_LOGO_FALLBACK_URL = 'https://raw.githubusercontent.com/aidiotq/wave-player/main/build/icon.png'
const DEFAULT_DISCORD_CLIENT_ID = '1575584653207674991'
const DISCORD_CLIENT_ID =
  (import.meta.env.MAIN_VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() ||
  process.env.MAIN_VITE_DISCORD_CLIENT_ID?.trim() ||
  process.env.DISCORD_CLIENT_ID?.trim() ||
  DEFAULT_DISCORD_CLIENT_ID

export interface DiscordActivitySnapshot {
  type: number
  details: string
  state: string
  assets: {
    large_image: string
    large_text?: string
    small_image: string
    small_text: string
  }
  timestamps?: {
    start: number
    end: number
  }
  buttons: Array<{ label: string; url: string }>
  instance: boolean
}

let client: RPC.Client | null = null
let ready = false
let connecting = false
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let lastPayload: DiscordPresencePayload | null = null
let lastActivity: DiscordActivitySnapshot | null = null
let statusListener: ((s: DiscordRpcStatus) => void) | null = null

function clampText(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim()
  if (!clean) return fallback
  const padded = clean.length < 2 ? `${clean} ` : clean
  return padded.length > 128 ? `${padded.slice(0, 125)}...` : padded
}

function emitStatus(): void {
  statusListener?.(getDiscordRpcStatus())
}

export function onDiscordRpcStatusChange(cb: (s: DiscordRpcStatus) => void): void {
  statusListener = cb
}

export function getDiscordRpcStatus(): DiscordRpcStatus {
  const s = getSettings()
  return {
    enabled: Boolean(s.discordRpcEnabled),
    connected: ready && Boolean(s.discordRpcEnabled)
  }
}

function scheduleReconnect(): void {
  clearTimeout(reconnectTimer)
  if (!getSettings().discordRpcEnabled) return
  reconnectTimer = setTimeout(() => {
    void connectSilently()
  }, 20_000)
}

async function teardownClient(): Promise<void> {
  clearTimeout(reconnectTimer)
  const prev = client
  client = null
  ready = false
  connecting = false
  if (prev) {
    try {
      await prev.clearActivity().catch(() => undefined)
      await prev.destroy().catch(() => undefined)
    } catch {
      /* silent */
    }
  }
  emitStatus()
}

export function buildDiscordActivityPayload(
  payload: DiscordPresencePayload,
  nowMs = Date.now()
): DiscordActivitySnapshot {
  const coverClean = (payload.cover || '').trim()
  const hasHttpCover = Boolean(coverClean && /^https?:\/\//i.test(coverClean))
  // Discord IPC SET_ACTIVITY expects Unix timestamps in SECONDS (10 digits), not milliseconds!
  const nowSec = Math.floor(nowMs / 1000)
  let timestamps: { start: number; end: number } | undefined
  const rawDuration = Number(payload.duration)
  if (payload.playing && Number.isFinite(rawDuration) && rawDuration > 0) {
    const safeDuration = Math.floor(rawDuration)
    const rawProgress = Number(payload.progress)
    const prog = Math.max(0, Math.min(Number.isFinite(rawProgress) ? rawProgress : 0, safeDuration))
    const start = Math.floor(nowSec - prog)
    const end = Math.floor(start + safeDuration)
    if (end > start) {
      timestamps = { start, end }
    }
  }

  const albumClean = (payload.album || '').trim()
  const titleClean = (payload.title || '').trim()
  const assets: DiscordActivitySnapshot['assets'] = {
    large_image: hasHttpCover ? coverClean : WAVE_LOGO_FALLBACK_URL,
    small_image: WAVE_LOGO_ASSET_KEY,
    small_text: payload.playing ? 'Wave' : 'На паузе'
  }
  // In Discord Listening cards, large_text renders as line 3 — only include when distinct from title
  if (albumClean && albumClean.toLowerCase() !== titleClean.toLowerCase()) {
    assets.large_text = clampText(albumClean, 'Wave')
  }

  const activity: DiscordActivitySnapshot = {
    type: 2, // ActivityType.Listening -> renders "Слушает Wave" + Spotify-style live progress bar!
    details: clampText(payload.title, 'Wave'),
    state: clampText(payload.artist ? `${payload.artist}` : 'Слушает музыку', 'Wave'),
    assets,
    buttons: [{ label: 'Wave на GitHub', url: GITHUB_URL }],
    instance: false
  }
  if (timestamps) {
    activity.timestamps = timestamps
  }
  return activity
}

export function getLastDiscordActivity(): DiscordActivitySnapshot | null {
  return lastActivity
}

async function pushActivity(payload: DiscordPresencePayload | null): Promise<void> {
  if (!payload || !payload.title) {
    lastActivity = null
    if (!client || !ready) return
    try {
      await client.clearActivity()
    } catch {
      /* silent */
    }
    return
  }

  const activity = buildDiscordActivityPayload(payload)
  lastActivity = activity

  if (!client || !ready) return

  try {
    await client.request('SET_ACTIVITY', {
      pid: process.pid,
      activity
    })
  } catch {
    /* Discord closed or rejected silently — destroy stale socket & reconnect later */
    const prev = client
    client = null
    ready = false
    if (prev) {
      try {
        void prev.destroy().catch(() => undefined)
      } catch {
        /* ignore */
      }
    }
    emitStatus()
    scheduleReconnect()
  }
}

async function connectSilently(): Promise<void> {
  if (!getSettings().discordRpcEnabled) {
    await teardownClient()
    return
  }
  if (connecting || (client && ready)) return

  connecting = true
  let rpc: RPC.Client | null = null
  try {
    rpc = new RPC.Client({ transport: 'ipc' })
    client = rpc
    const currentRpc = rpc

    rpc.on('ready', () => {
      if (client !== currentRpc) return
      ready = true
      connecting = false
      emitStatus()
      void pushActivity(lastPayload)
    })

    rpc.on('disconnected', () => {
      if (client !== currentRpc) return
      ready = false
      connecting = false
      client = null
      emitStatus()
      scheduleReconnect()
    })

    rpc.on('error', () => {
      /* Never crash or surface errors if Discord is not running */
    })

    await rpc.login({ clientId: DISCORD_CLIENT_ID })
  } catch {
    // Discord is not running or IPC pipe is unavailable — only touch global state if this rpc is still active!
    if (rpc && client !== rpc) {
      try {
        await rpc.destroy().catch(() => undefined)
      } catch {
        /* ignore */
      }
      return
    }
    if (client) {
      try {
        await client.destroy().catch(() => undefined)
      } catch {
        /* ignore */
      }
      client = null
    }
    ready = false
    connecting = false
    emitStatus()
    scheduleReconnect()
  }
}

export function initDiscordRpc(): void {
  void connectSilently()
}

export async function refreshDiscordRpcSettings(): Promise<DiscordRpcStatus> {
  if (!getSettings().discordRpcEnabled) {
    await teardownClient()
  } else if (!ready) {
    void connectSilently()
  } else {
    void pushActivity(lastPayload)
  }
  return getDiscordRpcStatus()
}

export async function updateDiscordPresence(payload: DiscordPresencePayload | null): Promise<void> {
  lastPayload = payload
  lastActivity = payload && payload.title ? buildDiscordActivityPayload(payload) : null
  const settings = getSettings()
  if (!settings.discordRpcEnabled) {
    if (ready) await teardownClient()
    return
  }
  if (!ready) {
    if (!connecting) void connectSilently()
    return
  }
  await pushActivity(payload)
}

export async function destroyDiscordRpc(): Promise<void> {
  lastPayload = null
  lastActivity = null
  await teardownClient()
}
