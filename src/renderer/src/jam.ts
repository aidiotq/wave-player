import Peer, { type DataConnection } from 'peerjs'
import type { JamTrackMeta, Track } from '../../shared/types'

const ROOM_PREFIX = 'wave-player-jam-'
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface JamPeerInfo {
  id: string
  name: string
}

export interface JamSyncPayload {
  type: 'sync'
  track: JamTrackMeta | null
  positionSec: number
  playing: boolean
  sentAt: number
}

interface JamHelloPayload {
  type: 'hello'
  hostName: string
  peers: JamPeerInfo[]
}

interface JamGuestMeta {
  name?: string
}

type JamPacket = JamSyncPayload | JamHelloPayload

export interface JamState {
  role: 'off' | 'host' | 'guest'
  status: 'idle' | 'connecting' | 'connected' | 'error'
  code: string
  nickname: string
  hostName: string
  peers: JamPeerInfo[]
  lastSyncLabel: string
  error: string
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return out
}

export function trackToJamMeta(t: Track | null): JamTrackMeta | null {
  if (!t) return null
  return {
    title: t.title,
    artist: t.artist,
    album: t.album || undefined,
    duration: t.duration || undefined,
    cover: t.cover || undefined,
    source: t.source,
    ref: t.ref,
    spotifyId: t.spotifyId || (t.source === 'spotify' ? t.ref : undefined)
  }
}

export function jamTrackKey(t: { artist?: string; title?: string } | null | undefined): string {
  if (!t) return ''
  return `${(t.artist || '').trim().toLowerCase()}::${(t.title || '').trim().toLowerCase()}`
}

const PEER_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ]
}

class JamManager {
  private peer: Peer | null = null
  private hostConns = new Map<string, { conn: DataConnection; name: string }>()
  private guestConn: DataConnection | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined
  private stateListener: ((s: JamState) => void) | null = null
  private remoteSyncListener: ((msg: JamSyncPayload) => void) | null = null
  private hostSnapshotProvider: (() => Omit<JamSyncPayload, 'type' | 'sentAt'>) | null = null
  private notifyListener: ((msg: string) => void) | null = null

  private state: JamState = {
    role: 'off',
    status: 'idle',
    code: '',
    nickname: 'Слушатель',
    hostName: '',
    peers: [],
    lastSyncLabel: '',
    error: ''
  }

  getState(): JamState {
    return this.state
  }

  onStateChange(cb: (s: JamState) => void): void {
    this.stateListener = cb
  }

  onRemoteSync(cb: (msg: JamSyncPayload) => void): void {
    this.remoteSyncListener = cb
  }

  onNotify(cb: (msg: string) => void): void {
    this.notifyListener = cb
  }

  setHostSnapshotProvider(fn: () => Omit<JamSyncPayload, 'type' | 'sentAt'>): void {
    this.hostSnapshotProvider = fn
  }

  private emit(patch: Partial<JamState>): void {
    this.state = { ...this.state, ...patch }
    this.stateListener?.(this.state)
  }

  private updateHostPeers(): void {
    const peers: JamPeerInfo[] = Array.from(this.hostConns.entries()).map(([id, info]) => ({
      id,
      name: info.name
    }))
    this.emit({ peers })
    const hello: JamHelloPayload = { type: 'hello', hostName: this.state.nickname, peers }
    for (const { conn } of this.hostConns.values()) {
      if (conn.open) {
        try {
          conn.send(hello)
        } catch {
          /* ignore */
        }
      }
    }
  }

  createRoom(nickname: string): void {
    this.leave(true)
    const nick = nickname.trim() || 'Хост'
    const code = generateRoomCode()
    this.emit({
      role: 'host',
      status: 'connecting',
      code,
      nickname: nick,
      hostName: nick,
      peers: [],
      lastSyncLabel: '',
      error: ''
    })

    const peer = new Peer(`${ROOM_PREFIX}${code}`, {
      debug: 0,
      config: PEER_CONFIG
    })
    this.peer = peer

    peer.on('open', () => {
      if (this.peer !== peer) return
      this.emit({ status: 'connected', error: '' })
      this.notifyListener?.(`Jam-комната ${code} открыта`)
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = setInterval(() => {
        if (this.state.role === 'host' && this.hostConns.size > 0 && this.hostSnapshotProvider) {
          const snap = this.hostSnapshotProvider()
          if (snap.track && snap.playing) {
            this.broadcastSync(snap)
          }
        }
      }, 4000)
    })

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return
      const meta = (conn.metadata as JamGuestMeta | undefined) ?? {}
      const guestName = meta.name?.trim() || `Гость ${this.hostConns.size + 1}`

      conn.on('open', () => {
        this.hostConns.set(conn.peer, { conn, name: guestName })
        this.updateHostPeers()
        this.notifyListener?.(`${guestName} подключился к Jam`)
        if (this.hostSnapshotProvider) {
          const snap = this.hostSnapshotProvider()
          const packet: JamSyncPayload = { ...snap, type: 'sync', sentAt: Date.now() }
          try {
            conn.send(packet)
          } catch {
            /* ignore */
          }
        }
      })

      conn.on('close', () => {
        const prev = this.hostConns.get(conn.peer)
        this.hostConns.delete(conn.peer)
        this.updateHostPeers()
        if (prev) this.notifyListener?.(`${prev.name} покинул Jam`)
      })

      conn.on('error', () => {
        this.hostConns.delete(conn.peer)
        this.updateHostPeers()
      })
    })

    peer.on('error', (err) => {
      if (this.peer !== peer) return
      const msg =
        err.type === 'unavailable-id'
          ? 'Код комнаты занят — попробуйте создать снова'
          : err.type === 'network' || err.type === 'server-error'
            ? 'Нет связи с сигнальным сервером PeerJS'
            : `Ошибка P2P: ${err.message || err.type}`
      this.emit({ status: 'error', error: msg })
    })
  }

  joinRoom(rawCode: string, nickname: string): void {
    const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    if (code.length !== 6) {
      this.emit({ error: 'Введите 6-значный код комнаты' })
      return
    }
    this.leave(true)
    const nick = nickname.trim() || 'Гость'
    this.emit({
      role: 'guest',
      status: 'connecting',
      code,
      nickname: nick,
      hostName: '',
      peers: [],
      lastSyncLabel: '',
      error: ''
    })

    const peer = new Peer({
      debug: 0,
      config: PEER_CONFIG
    })
    this.peer = peer

    peer.on('open', () => {
      if (this.peer !== peer) return
      const conn = peer.connect(`${ROOM_PREFIX}${code}`, {
        reliable: true,
        metadata: { name: nick }
      })
      this.guestConn = conn

      const connectTimeout = setTimeout(() => {
        if (this.guestConn === conn && !conn.open) {
          this.emit({ status: 'error', error: `Комната ${code} не отвечает. Проверьте код у хоста.` })
        }
      }, 12_000)

      conn.on('open', () => {
        clearTimeout(connectTimeout)
        if (this.guestConn !== conn) return
        this.emit({ status: 'connected', error: '' })
        this.notifyListener?.(`Вы подключились к Jam-комнате ${code}`)
      })

      conn.on('data', (raw) => {
        if (this.guestConn !== conn || !raw || typeof raw !== 'object') return
        const packet = raw as JamPacket
        if (packet.type === 'hello') {
          this.emit({ hostName: packet.hostName, peers: packet.peers })
        } else if (packet.type === 'sync') {
          const label = packet.track
            ? `${packet.track.artist} — ${packet.track.title}`
            : 'Ожидание трека от хоста'
          this.emit({ lastSyncLabel: label })
          this.remoteSyncListener?.(packet)
        }
      })

      conn.on('close', () => {
        clearTimeout(connectTimeout)
        if (this.guestConn !== conn) return
        this.notifyListener?.('Хост закрыл Jam-комнату')
        this.leave(true)
      })

      conn.on('error', () => {
        clearTimeout(connectTimeout)
        if (this.guestConn !== conn) return
        this.emit({ status: 'error', error: 'Потеряно P2P-соединение с хостом' })
      })
    })

    peer.on('error', (err) => {
      if (this.peer !== peer) return
      const msg =
        err.type === 'peer-unavailable'
          ? `Комната ${code} не найдена`
          : err.type === 'network' || err.type === 'server-error'
            ? 'Нет связи с сигнальным сервером PeerJS'
            : `Ошибка подключения: ${err.message || err.type}`
      this.emit({ status: 'error', error: msg })
    })
  }

  broadcastSync(snap: Omit<JamSyncPayload, 'type' | 'sentAt'>): void {
    if (this.state.role !== 'host' || this.hostConns.size === 0) return
    const packet: JamSyncPayload = { ...snap, type: 'sync', sentAt: Date.now() }
    for (const { conn } of this.hostConns.values()) {
      if (conn.open) {
        try {
          conn.send(packet)
        } catch {
          /* ignore dropped peer */
        }
      }
    }
  }

  leave(silent = false): void {
    clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = undefined
    const wasActive = this.state.role !== 'off'
    for (const { conn } of this.hostConns.values()) {
      try {
        conn.close()
      } catch {
        /* ignore */
      }
    }
    this.hostConns.clear()
    if (this.guestConn) {
      try {
        this.guestConn.close()
      } catch {
        /* ignore */
      }
      this.guestConn = null
    }
    if (this.peer) {
      try {
        this.peer.destroy()
      } catch {
        /* ignore */
      }
      this.peer = null
    }
    this.emit({
      role: 'off',
      status: 'idle',
      code: '',
      hostName: '',
      peers: [],
      lastSyncLabel: '',
      error: ''
    })
    if (wasActive && !silent) {
      this.notifyListener?.('Вы вышли из Jam-комнаты')
    }
  }
}

export const jamManager = new JamManager()
