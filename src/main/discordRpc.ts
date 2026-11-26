import RPC from 'discord-rpc'
import type { DiscordPresencePayload, DiscordRpcStatus } from '../shared/types'
import { getSettings } from './db'

const GITHUB_URL = 'https://github.com/aidiotq/wave-player'
const FALLBACK_ASSET_KEY = 'wave_logo'
const DEFAULT_DISCORD_CLIENT_ID = '1575584653207674991'
const DISCORD_CLIENT_ID =
  (import.meta.env.MAIN_VITE_DISCORD_CLIENT_ID as string | undefined)?.trim() ||
  process.env.MAIN_VITE_DISCORD_CLIENT_ID?.trim() ||
  process.env.DISCORD_CLIENT_ID?.trim() ||
  DEFAULT_DISCORD_CLIENT_ID

let client: RPC.Client | null = null
let ready = false
let connecting = false
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let lastPayload: DiscordPresencePayload | null = null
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

async function pushActivity(payload: DiscordPresencePayload | null): Promise<void> {
  if (!client || !ready) return
  if (!payload || !payload.title) {
    try {
      await client.clearActivity()
    } catch {
      /* silent */
    }
    return
  }

  const hasHttpCover = Boolean(payload.cover && /^https?:\/\//i.test(payload.cover))
  // Discord IPC SET_ACTIVITY expects Unix timestamps in SECONDS (10 digits), not milliseconds!
  const nowSec = Math.floor(Date.now() / 1000)
  let timestamps: { start: number; end: number } | undefined
  if (payload.playing && payload.duration > 0) {
    const prog = Math.max(0, Math.min(payload.progress, payload.duration))
    const start = Math.floor(nowSec - prog)
    const end = Math.floor(start + payload.duration)
    if (end > start) {
      timestamps = { start, end }
    }
  }

  const albumClean = (payload.album || '').trim()
  const titleClean = (payload.title || '').trim()
  const assets: Record<string, string> = {
    large_image: hasHttpCover ? payload.cover! : FALLBACK_ASSET_KEY
  }
  // In Discord Listening cards, large_text renders as line 3 — only include when distinct from title
  if (albumClean && albumClean.toLowerCase() !== titleClean.toLowerCase()) {
    assets.large_text = clampText(albumClean, 'Wave Player')
  }
  if (!payload.playing) {
    assets.small_image = FALLBACK_ASSET_KEY
    assets.small_text = 'На паузе'
  }

  const activity: Record<string, unknown> = {
    type: 2, // ActivityType.Listening -> renders "Слушает Wave Player" + Spotify-style live progress bar!
    details: clampText(payload.title, 'Wave Player'),
    state: clampText(payload.artist ? `${payload.artist}` : 'Слушает музыку', 'Wave Player'),
    assets,
    buttons: [{ label: 'Wave Player на GitHub', url: GITHUB_URL }],
    instance: false
  }
  if (timestamps) {
    activity.timestamps = timestamps
  }

  try {
    await client.request('SET_ACTIVITY', {
      pid: process.pid,
      activity
    })
  } catch {
    /* Discord closed or rejected silently — reconnect later */
    ready = false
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
  try {
    const rpc = new RPC.Client({ transport: 'ipc' })
    client = rpc

    rpc.on('ready', () => {
      if (client !== rpc) return
      ready = true
      connecting = false
      emitStatus()
      void pushActivity(lastPayload)
    })

    rpc.on('disconnected', () => {
      if (client !== rpc) return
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
    // Discord is not running or IPC pipe is unavailable — silently retry later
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
  await teardownClient()
}
