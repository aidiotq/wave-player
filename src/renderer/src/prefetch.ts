import type { Track } from '../../shared/types'
import { streamUrl } from './audio'

export interface PrefetchInfo {
  depth: 1 | 2 | 3
  speedMbps: number
  source: 'connection' | 'measured' | 'default'
  bufferedIds: string[]
  loadingIds: string[]
}

interface NetworkInformationLike {
  downlink?: number
  addEventListener?: (type: string, listener: () => void) => void
}

const MAX_TRACK_BYTES = 25 * 1024 * 1024 // 25 MB cap per buffered track
const MIN_FULL_TRACK_BYTES = 250 * 1024 // 250 KB minimum for full tracks (>45s)
const MAX_CONCURRENT = 1 // Low-priority background prefetch never steals bandwidth from active track

class AdaptivePrefetchManager {
  private ready = new Map<string, { blobUrl: string; bytes: number }>()
  private inFlight = new Map<string, AbortController>()
  private pendingOrder: Track[] = []
  private lastQueue: Track[] = []
  private lastIndex = -1
  private priorityNextTrack: Track | null = null
  private pinnedIds = new Set<string>()
  private measuredMbps: number | null = null
  private listener: ((info: PrefetchInfo) => void) | null = null
  private generation = 0
  private warmedUrlIds = new Set<string>()

  constructor() {
    const conn = this.getConn()
    conn?.addEventListener?.('change', () => {
      this.sync(this.lastQueue, this.lastIndex, this.pinnedIds)
      this.emit()
    })
  }

  private getConn(): NetworkInformationLike | undefined {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (navigator as any).connection as NetworkInformationLike | undefined
  }

  public getSpeed(): { mbps: number; source: 'connection' | 'measured' | 'default' } {
    const downlink = this.getConn()?.downlink
    if (typeof downlink === 'number' && isFinite(downlink) && downlink > 0) {
      // Blend with real measured throughput if available and significantly slower
      if (this.measuredMbps !== null && this.measuredMbps < downlink * 0.6) {
        return { mbps: Number(this.measuredMbps.toFixed(1)), source: 'measured' }
      }
      return { mbps: Number(downlink.toFixed(1)), source: 'connection' }
    }
    if (this.measuredMbps !== null && this.measuredMbps > 0) {
      return { mbps: Number(this.measuredMbps.toFixed(1)), source: 'measured' }
    }
    return { mbps: 5, source: 'default' }
  }

  public getDepth(): 1 | 2 | 3 {
    const { mbps } = this.getSpeed()
    if (mbps > 5) return 3
    if (mbps >= 1.5) return 2
    return 1
  }

  public getInfo(): PrefetchInfo {
    const { mbps, source } = this.getSpeed()
    return {
      depth: this.getDepth(),
      speedMbps: mbps,
      source,
      bufferedIds: [...this.ready.keys()],
      loadingIds: [...this.inFlight.keys()]
    }
  }

  public onChange(cb: (info: PrefetchInfo) => void): void {
    this.listener = cb
    this.emit()
  }

  private emit(): void {
    this.listener?.(this.getInfo())
  }

  /** Returns an in-memory Blob URL if buffered, otherwise the standard wave:// stream URL. */
  public getPlayableUrl(track: Track, forceFresh = false): string {
    if (forceFresh) {
      this.invalidateTrack(track.id)
      return streamUrl(track, true)
    }
    return this.ready.get(track.id)?.blobUrl ?? streamUrl(track)
  }

  public isBuffered(id: string): boolean {
    return this.ready.has(id)
  }

  /** Evicts any cached Blob/in-flight download for a track (e.g. before forceFresh retry). */
  public invalidateTrack(id: string): void {
    const ctrl = this.inFlight.get(id)
    if (ctrl) {
      ctrl.abort()
      this.inFlight.delete(id)
    }
    const entry = this.ready.get(id)
    if (entry) {
      URL.revokeObjectURL(entry.blobUrl)
      this.ready.delete(id)
    }
    this.warmedUrlIds.delete(id)
    this.pendingOrder = this.pendingOrder.filter((t) => t.id !== id)
    this.emit()
  }

  /** Cancels any stale in-flight prefetch operations when queue changes or user skips manually. */
  public cancelStale(): void {
    this.generation++
    for (const ctrl of this.inFlight.values()) ctrl.abort()
    this.inFlight.clear()
    this.pendingOrder = []
    this.emit()
  }

  /** Guarantees a specific upcoming track starts preloading immediately (~15s before current ends). */
  public ensureTrackReady(track: Track | undefined): void {
    if (!track || track.source === 'local') return
    if (this.ready.has(track.id) || this.inFlight.has(track.id)) return
    if (!this.pendingOrder.some((t) => t.id === track.id)) {
      this.pendingOrder.unshift(track)
    }
    this.pump()
  }

  /** Updates the active prefetch window (shuffle-aware via `priorityNext`) and immediately frees RAM for dropped tracks. */
  public sync(queue: Track[], currentIndex: number, pinned: Iterable<string>, priorityNext?: Track | null): void {
    const prevNextId = this.priorityNextTrack?.id ?? this.lastQueue[this.lastIndex + 1]?.id
    const nextNextId = priorityNext?.id ?? queue[currentIndex + 1]?.id
    if (prevNextId !== nextNextId) {
      this.generation++
    }
    this.lastQueue = queue
    this.lastIndex = currentIndex
    this.priorityNextTrack = priorityNext ?? null
    this.pinnedIds = new Set(pinned)

    const depth = this.getDepth()
    const upcoming: Track[] = []
    const seen = new Set<string>()
    if (priorityNext && !seen.has(priorityNext.id)) {
      upcoming.push(priorityNext)
      seen.add(priorityNext.id)
    }
    if (currentIndex >= 0 && queue.length > 0) {
      for (let offset = 1; offset <= depth; offset++) {
        const next = queue[currentIndex + offset]
        if (next && !seen.has(next.id)) {
          upcoming.push(next)
          seen.add(next.id)
        }
      }
    }

    const keep = new Set<string>(this.pinnedIds)
    for (const t of upcoming) keep.add(t.id)

    // Abort in-flight downloads no longer in the window
    for (const [id, ctrl] of this.inFlight) {
      if (!keep.has(id)) {
        ctrl.abort()
        this.inFlight.delete(id)
      }
    }

    // Revoke Blob URLs for played / removed tracks to keep RAM footprint minimal
    for (const [id, entry] of this.ready) {
      if (!keep.has(id)) {
        URL.revokeObjectURL(entry.blobUrl)
        this.ready.delete(id)
      }
    }
    for (const id of [...this.warmedUrlIds]) {
      if (!keep.has(id)) this.warmedUrlIds.delete(id)
    }

    this.pendingOrder = upcoming.filter((t) => !this.ready.has(t.id) && !this.inFlight.has(t.id))
    this.pump()
    this.emit()
  }

  /** Unpins a finished track (e.g., after crossfade ends) and releases its memory buffer. */
  public releaseTrack(id: string): void {
    this.pinnedIds.delete(id)
    const inUpcoming =
      this.priorityNextTrack?.id === id ||
      this.lastQueue
        .slice(Math.max(0, this.lastIndex + 1), Math.max(0, this.lastIndex + 1 + this.getDepth()))
        .some((t) => t.id === id)
    if (!inUpcoming) {
      const entry = this.ready.get(id)
      if (entry) {
        URL.revokeObjectURL(entry.blobUrl)
        this.ready.delete(id)
        this.emit()
      }
    }
  }

  private pump(): void {
    while (this.inFlight.size < MAX_CONCURRENT && this.pendingOrder.length > 0) {
      const next = this.pendingOrder.shift()!
      if (this.ready.has(next.id) || this.inFlight.has(next.id)) continue
      void this.prefetchTrack(next)
    }
  }

  private recordThroughput(bytes: number, ms: number): void {
    if (bytes < 4096 || ms <= 0) return
    const mbps = (bytes * 8) / (ms / 1000) / 1_000_000
    if (!isFinite(mbps) || mbps <= 0) return
    this.measuredMbps = this.measuredMbps === null ? mbps : this.measuredMbps * 0.6 + mbps * 0.4
  }

  private async prefetchTrack(track: Track): Promise<void> {
    const genAtStart = this.generation
    const ctrl = new AbortController()
    this.inFlight.set(track.id, ctrl)
    this.emit()

    const isStale = (): boolean => ctrl.signal.aborted || genAtStart !== this.generation

    try {
      // Stage 1: warm up & cache direct stream URL in main process (Yandex / SoundCloud / yt-dlp)
      const ok = await window.api.prefetch(track)
      if (!ok || isStale()) return
      this.warmedUrlIds.add(track.id)

      // Local & offline-cached files play directly from disk at 0ms — no RAM Blob duplication or network calls needed
      if (track.source === 'local' || track.cached) return

      // Stage 2: buffer audio stream into Blob RAM cache (tagged prefetch=1 so it never cancels foreground playback)
      const startedAt = performance.now()
      const res = await fetch(streamUrl(track, false, false, true), { signal: ctrl.signal })
      if (!res.ok || !res.body || isStale()) return

      const contentType = res.headers.get('content-type') || 'audio/mpeg'
      const expectedLenHeader = Number(res.headers.get('content-length') || 0)
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let totalBytes = 0
      let firstChunkMeasured = false

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (isStale()) {
          await reader.cancel().catch(() => undefined)
          return
        }
        if (value && value.byteLength > 0) {
          totalBytes += value.byteLength
          chunks.push(value)
          if (!firstChunkMeasured && totalBytes >= 64 * 1024) {
            firstChunkMeasured = true
            this.recordThroughput(totalBytes, performance.now() - startedAt)
          }
          if (totalBytes > MAX_TRACK_BYTES) {
            await reader.cancel().catch(() => undefined)
            return
          }
        }
      }

      if (!firstChunkMeasured && totalBytes > 0) {
        this.recordThroughput(totalBytes, performance.now() - startedAt)
      }

      if (isStale() || totalBytes === 0) return
      // Reject truncated or undersized downloads so broken streams are NEVER cached in RAM Blob cache
      if (expectedLenHeader > 0 && totalBytes < expectedLenHeader) {
        console.warn(
          `[Prefetch] Discarding truncated stream for ${track.id}: received ${totalBytes}/${expectedLenHeader} bytes`
        )
        return
      }
      if (track.duration > 45 && totalBytes < MIN_FULL_TRACK_BYTES) {
        console.warn(
          `[Prefetch] Discarding undersized stream for ${track.id}: ${totalBytes} bytes for ${track.duration}s track`
        )
        return
      }
      const blob = new Blob(chunks as BlobPart[], { type: contentType })
      const blobUrl = URL.createObjectURL(blob)

      // Double-check the track is still needed before committing to RAM cache
      const stillNeeded =
        !isStale() &&
        (this.pinnedIds.has(track.id) ||
          this.priorityNextTrack?.id === track.id ||
          this.lastQueue
            .slice(Math.max(0, this.lastIndex + 1), Math.max(0, this.lastIndex + 1 + this.getDepth()))
            .some((t) => t.id === track.id))

      if (!stillNeeded) {
        URL.revokeObjectURL(blobUrl)
        return
      }

      this.ready.set(track.id, { blobUrl, bytes: totalBytes })
    } catch {
      /* aborted or transient network error */
    } finally {
      this.inFlight.delete(track.id)
      this.emit()
      this.pump()
    }
  }
}

export const prefetchManager = new AdaptivePrefetchManager()
