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

/**
 * Lightweight coordinator for main-process 512 KB HTTP-only byte prefetching.
 * Never downloads multi-megabyte Blobs into renderer RAM — actual prefix bytes (0..512 KB)
 * live in main-process `audioByteCache` and are streamed at 0 ms by the local 127.0.0.1 206 proxy.
 */
class AdaptivePrefetchManager {
  private warmedIds = new Set<string>()
  private inFlightIds = new Set<string>()
  private pendingOrder: Track[] = []
  private lastQueue: Track[] = []
  private lastIndex = -1
  private priorityNextTrack: Track | null = null
  private pinnedIds = new Set<string>()
  private listener: ((info: PrefetchInfo) => void) | null = null
  private generation = 0

  constructor() {
    const conn = this.getConn()
    conn?.addEventListener?.('change', () => {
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
      return { mbps: Number(downlink.toFixed(1)), source: 'connection' }
    }
    return { mbps: 5, source: 'default' }
  }

  public getDepth(): 1 | 2 | 3 {
    // Main-process byte prefetch focuses strictly on the next upcoming track (1 track = 512 KB)
    return 1
  }

  public getInfo(): PrefetchInfo {
    const { mbps, source } = this.getSpeed()
    return {
      depth: this.getDepth(),
      speedMbps: mbps,
      source,
      bufferedIds: [...this.warmedIds],
      loadingIds: [...this.inFlightIds]
    }
  }

  public onChange(cb: (info: PrefetchInfo) => void): void {
    this.listener = cb
    this.emit()
  }

  private emit(): void {
    this.listener?.(this.getInfo())
  }

  /** Returns the local 127.0.0.1 streaming proxy URL (0 ms prefix/disk cache hit when warmed). */
  public getPlayableUrl(track: Track, forceFresh = false, playSeq = 0): string {
    if (forceFresh) {
      this.invalidateTrack(track.id)
      return streamUrl(track, true, false, false, playSeq)
    }
    return streamUrl(track, false, false, false, playSeq)
  }

  public isBuffered(id: string): boolean {
    return this.warmedIds.has(id)
  }

  public invalidateTrack(id: string): void {
    this.warmedIds.delete(id)
    this.inFlightIds.delete(id)
    this.pendingOrder = this.pendingOrder.filter((t) => t.id !== id)
    this.emit()
  }

  /** Immediately aborts any active main-process 512 KB prefetch when user skips or queue changes. */
  public cancelStale(): void {
    this.generation++
    this.inFlightIds.clear()
    this.pendingOrder = []
    if (typeof window !== 'undefined' && window.api?.cancelPrefetch) {
      void window.api.cancelPrefetch().catch(() => undefined)
    }
    this.emit()
  }

  /** Ensures a specific upcoming track has its 512 KB prefix prefetched (~15s before track end). */
  public ensureTrackReady(track: Track | undefined): void {
    if (!track || track.source === 'local') return
    if (this.warmedIds.has(track.id) || this.inFlightIds.has(track.id)) return
    if (!this.pendingOrder.some((t) => t.id === track.id)) {
      this.pendingOrder.unshift(track)
    }
    this.pump()
  }

  /** Updates the upcoming prefetch target (shuffle-aware via `priorityNext`). */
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

    const upcoming: Track[] = []
    if (priorityNext) {
      upcoming.push(priorityNext)
    } else if (currentIndex >= 0 && queue[currentIndex + 1]) {
      upcoming.push(queue[currentIndex + 1])
    }

    const keep = new Set<string>(this.pinnedIds)
    for (const t of upcoming) keep.add(t.id)

    for (const id of [...this.warmedIds]) {
      if (!keep.has(id)) this.warmedIds.delete(id)
    }

    this.pendingOrder = upcoming.filter(
      (t) => t.source !== 'local' && !this.warmedIds.has(t.id) && !this.inFlightIds.has(t.id)
    )
    this.pump()
    this.emit()
  }

  public releaseTrack(id: string): void {
    this.pinnedIds.delete(id)
    if (this.priorityNextTrack?.id !== id && this.lastQueue[this.lastIndex + 1]?.id !== id) {
      this.warmedIds.delete(id)
      this.emit()
    }
  }

  private pump(): void {
    if (this.inFlightIds.size > 0 || this.pendingOrder.length === 0) return
    const next = this.pendingOrder.shift()!
    if (next.source === 'local' || this.warmedIds.has(next.id) || this.inFlightIds.has(next.id)) return
    void this.prefetchTrack(next)
  }

  private async prefetchTrack(track: Track): Promise<void> {
    const genAtStart = this.generation
    this.inFlightIds.add(track.id)
    this.emit()
    try {
      const ok = await window.api.prefetch(track)
      if (ok && genAtStart === this.generation) {
        this.warmedIds.add(track.id)
      }
    } catch {
      /* aborted or transient network error */
    } finally {
      this.inFlightIds.delete(track.id)
      this.emit()
      if (genAtStart === this.generation) {
        this.pump()
      }
    }
  }
}

export const prefetchManager = new AdaptivePrefetchManager()
