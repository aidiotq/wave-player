/**
 * Mandatory Audio Stream Probe (`probeAudioStream`)
 *
 * Performs a fast 2.5s `GET` probe with `Range: bytes=0-1023` and exact provider headers
 * BEFORE committing HTTP 200/206 headers to `<audio>` or writing bytes into `audioByteCache`.
 *
 * A stream is considered LIVE & VALID strictly when:
 * - HTTP status is 200 or 206
 * - Content-Type is audio/media/octet-stream (NEVER text/html, application/json, text/plain)
 * - Real payload bytes (> 0) arrive and do not start with an HTML/JSON error body
 * - Not a blocked Deezer/dzcdn metadata/preview URL
 * - Not an undersized 30s preview (< 250 KB) when expectedDurationSec > 45
 */

import { net } from 'electron'
import { isCacheableAudioContentType, looksLikeErrorPayload } from './audioByteCache'
import { isDeezerOrPreviewUrl } from './deezer'
import { isSafeHttpUrl } from './security'

export const PROBE_TIMEOUT_MS = 2500
const MIN_FULL_TRACK_BYTES = 250 * 1024

export interface ProbeAudioStreamOptions {
  timeoutMs?: number
  expectedDurationSec?: number
  label?: string
}

export interface ProbeAudioStreamResult {
  ok: boolean
  status: number
  contentType: string
  totalBytes: number
  probedBytes: number
  reason?: string
}

function getFetcher(): typeof fetch {
  if (net && typeof net.fetch === 'function') {
    return net.fetch.bind(net) as typeof fetch
  }
  return globalThis.fetch.bind(globalThis)
}

export function parseTotalBytesFromHeaders(status: number, headers: Headers): number {
  const cr = headers.get('content-range')
  if (cr) {
    const m = /\/(\d+)\s*$/.exec(cr)
    if (m?.[1]) return Number(m[1]) || 0
  }
  if (status === 200) {
    const cl = headers.get('content-length')
    if (cl) return Number(cl) || 0
  }
  return 0
}

/**
 * Probes an upstream audio URL with `GET Range: bytes=0-1023` (2.5s timeout by default).
 * Never throws; returns `{ ok: true, ... }` only when real audio bytes were confirmed.
 */
export async function probeAudioStream(
  url: string,
  headers?: Record<string, string>,
  signal?: AbortSignal,
  opts?: ProbeAudioStreamOptions
): Promise<ProbeAudioStreamResult> {
  const label = opts?.label || 'upstream'
  if (signal?.aborted) {
    return { ok: false, status: 0, contentType: '', totalBytes: 0, probedBytes: 0, reason: 'aborted' }
  }
  if (!url || !isSafeHttpUrl(url, { httpsOnly: true })) {
    return { ok: false, status: 0, contentType: '', totalBytes: 0, probedBytes: 0, reason: 'unsafe_url' }
  }
  if (isDeezerOrPreviewUrl(url)) {
    return { ok: false, status: 0, contentType: '', totalBytes: 0, probedBytes: 0, reason: 'blocked_deezer_preview_url' }
  }

  const timeoutMs = opts?.timeoutMs ?? PROBE_TIMEOUT_MS
  const expectedDurationSec = opts?.expectedDurationSec ?? 0
  const reqHeaders: Record<string, string> = {
    ...(headers ?? {}),
    Range: 'bytes=0-1023'
  }

  const timerSignal = AbortSignal.timeout(timeoutMs)
  const combinedSignal = signal ? AbortSignal.any([timerSignal, signal]) : timerSignal

  try {
    const fetcher = getFetcher()
    const res = await fetcher(url, {
      method: 'GET',
      headers: reqHeaders,
      signal: combinedSignal
    })

    const status = res.status
    const contentType = (res.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase() || ''
    const totalBytes = parseTotalBytesFromHeaders(status, res.headers)

    if (status !== 200 && status !== 206) {
      void res.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: 0,
        reason: `http_${status}`
      }
    }

    if (!isCacheableAudioContentType(contentType)) {
      void res.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: 0,
        reason: `non_audio_ct:${contentType || 'empty'}`
      }
    }

    if (expectedDurationSec > 45 && totalBytes > 0 && totalBytes < MIN_FULL_TRACK_BYTES) {
      void res.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: 0,
        reason: `undersized:${totalBytes}B`
      }
    }

    if (!res.body) {
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: 0,
        reason: 'empty_body'
      }
    }

    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let received = 0
    try {
      while (received < 1024) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength > 0) {
          chunks.push(value)
          received += value.byteLength
          if (received >= 128) break
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined)
      try {
        reader.releaseLock()
      } catch {
        /* ignore */
      }
    }

    if (received <= 0) {
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: 0,
        reason: 'zero_bytes'
      }
    }

    const sample = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)
    if (looksLikeErrorPayload(sample)) {
      return {
        ok: false,
        status,
        contentType,
        totalBytes,
        probedBytes: received,
        reason: 'error_payload_bytes'
      }
    }

    // YouTube googlevideo poToken guard: clients like IOS/ANDROID_VR without poToken serve bytes 0..768KB
    // with 206 and then reject the rest of the track with 403! Verify the tail range is also playable.
    if (totalBytes > 1024 * 1024 && /(?:^|\.)googlevideo\.com$/i.test(new URL(url).hostname)) {
      try {
        const tailStart = Math.max(0, totalBytes - 1024)
        const tailRes = await fetcher(url, {
          method: 'GET',
          headers: {
            ...(headers ?? {}),
            Range: `bytes=${tailStart}-${totalBytes - 1}`
          },
          signal: combinedSignal
        })
        const tailStatus = tailRes.status
        void tailRes.body?.cancel().catch(() => undefined)
        if (tailStatus !== 200 && tailStatus !== 206) {
          return {
            ok: false,
            status: tailStatus,
            contentType,
            totalBytes,
            probedBytes: received,
            reason: `googlevideo_tail_http_${tailStatus}`
          }
        }
      } catch (tailErr) {
        const tailMsg = tailErr instanceof Error ? tailErr.message : String(tailErr)
        return {
          ok: false,
          status: 0,
          contentType,
          totalBytes,
          probedBytes: received,
          reason: `googlevideo_tail_err:${tailMsg}`
        }
      }
    }

    return {
      ok: true,
      status,
      contentType: contentType || 'audio/mpeg',
      totalBytes,
      probedBytes: received
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const reason = signal?.aborted ? 'aborted' : timerSignal.aborted ? `timeout_${timeoutMs}ms` : `net_err:${msg}`
    if (!signal?.aborted) {
      console.warn(`[streamProbe] ${label} probe failed: ${reason}`)
    }
    return {
      ok: false,
      status: 0,
      contentType: '',
      totalBytes: 0,
      probedBytes: 0,
      reason
    }
  }
}
