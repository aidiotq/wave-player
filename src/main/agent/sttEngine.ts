import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync } from 'fs'
import { join } from 'path'
import { Worker } from 'worker_threads'
import type { AgentSttModelKind, AgentSttSessionEvent, AgentSttStatus } from '../../shared/agent/types'

interface DetectedSttModel {
  modelKind: AgentSttModelKind
  modelLabel: string
  vadPath: string
  tokensPath: string
  modelPath?: string
  encoderPath?: string
  decoderPath?: string
  joinerPath?: string
  missingFiles: string[]
}

const DEFAULT_IDLE_UNLOAD_MINUTES = 4
const MAX_RECORDING_SECONDS = 12
const SILENCE_AUTO_STOP_SECONDS = 1.35

let worker: Worker | null = null
let workerReady = false
let workerLoadingPromise: Promise<void> | null = null
let activeSession = false
let idleUnloadTimer: ReturnType<typeof setTimeout> | undefined
let idleUnloadMinutes = DEFAULT_IDLE_UNLOAD_MINUTES
let lastError = ''
let eventEmitter: ((ev: AgentSttSessionEvent) => void) | null = null

export function setSttEventEmitter(cb: (ev: AgentSttSessionEvent) => void): void {
  eventEmitter = cb
}

function emitEvent(ev: AgentSttSessionEvent): void {
  try {
    eventEmitter?.(ev)
  } catch {
    /* ignore */
  }
}

export function getVoiceRootDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'voice')
    : join(app.getAppPath(), 'resources', 'voice')
}

export function getSttModelsDir(): string {
  return join(getVoiceRootDir(), 'stt')
}

export function getTtsModelsDir(): string {
  return join(getVoiceRootDir(), 'tts')
}

export function ensureSttModelsDir(): string {
  const dir = getSttModelsDir()
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  } catch {
    /* ignore */
  }
  return dir
}

function isSherpaPackageResolvable(): boolean {
  try {
    require.resolve('sherpa-onnx-node')
    return true
  } catch {
    return false
  }
}

function findFileRecursive(rootDir: string, matcher: (lowerName: string, fullPath: string) => boolean, depth = 0): string {
  if (depth > 2 || !existsSync(rootDir)) return ''
  try {
    const entries = readdirSync(rootDir, { withFileTypes: true })
    // Prefer direct matches in current directory first
    for (const e of entries) {
      if (e.isFile()) {
        const full = join(rootDir, e.name)
        if (matcher(e.name.toLowerCase(), full)) return full
      }
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        const found = findFileRecursive(join(rootDir, e.name), matcher, depth + 1)
        if (found) return found
      }
    }
  } catch {
    /* ignore */
  }
  return ''
}

function detectSttModels(sttDir: string): DetectedSttModel {
  const missingFiles: string[] = []
  const vadPath = findFileRecursive(sttDir, (name) => name === 'silero_vad.onnx')
  if (!vadPath) missingFiles.push('silero_vad.onnx')

  const tokensPath = findFileRecursive(sttDir, (name) => name === 'tokens.txt')

  // 1. Check Transducer (encoder + decoder + joiner)
  const encoderPath = findFileRecursive(sttDir, (n) => /^encoder.*\.onnx$/i.test(n))
  const decoderPath = findFileRecursive(sttDir, (n) => /^decoder.*\.onnx$/i.test(n))
  const joinerPath = findFileRecursive(sttDir, (n) => /^joiner.*\.onnx$/i.test(n))
  if (encoderPath && decoderPath && joinerPath && tokensPath) {
    const isGigaAm = /giga/i.test(encoderPath)
    return {
      modelKind: isGigaAm ? 'gigaam-transducer' : 'transducer',
      modelLabel: isGigaAm ? 'GigaAM Transducer (ONNX)' : 'Sherpa Transducer (ONNX)',
      vadPath,
      tokensPath,
      encoderPath,
      decoderPath,
      joinerPath,
      missingFiles
    }
  }

  // 2. Check single-file CTC model (T-One or GigaAM NeMo CTC)
  const ctcModelPath =
    findFileRecursive(sttDir, (n) => /^model\.int8\.onnx$/i.test(n)) ||
    findFileRecursive(sttDir, (n) => /^model\.onnx$/i.test(n)) ||
    findFileRecursive(sttDir, (n) => n.endsWith('.onnx') && n !== 'silero_vad.onnx')

  if (ctcModelPath && tokensPath) {
    const lowerFull = ctcModelPath.toLowerCase()
    const isTOne = /(?:t[-_]?one|tone[-_]?ctc)/i.test(lowerFull)
    const isGigaAm = /giga/i.test(lowerFull)
    return {
      modelKind: isTOne ? 'tone-ctc' : isGigaAm ? 'gigaam-ctc' : 'nemo-ctc',
      modelLabel: isTOne
        ? 'T-One Russian Streaming CTC'
        : isGigaAm
          ? 'GigaAM Russian CTC (ONNX)'
          : 'NeMo CTC Russian (ONNX)',
      vadPath,
      tokensPath,
      modelPath: ctcModelPath,
      missingFiles
    }
  }

  if (!ctcModelPath) missingFiles.push('model.int8.onnx (GigaAM / T-One)')
  if (!tokensPath) missingFiles.push('tokens.txt')

  return {
    modelKind: 'none',
    modelLabel: 'Модели не установлены',
    vadPath,
    tokensPath,
    missingFiles
  }
}

function clearIdleTimer(): void {
  if (idleUnloadTimer) {
    clearTimeout(idleUnloadTimer)
    idleUnloadTimer = undefined
  }
}

function scheduleIdleUnload(): void {
  clearIdleTimer()
  const delayMs = Math.max(60_000, Math.min(10 * 60_000, idleUnloadMinutes * 60_000))
  idleUnloadTimer = setTimeout(() => {
    idleUnloadTimer = undefined
    if (!activeSession) {
      unloadSttModels()
    }
  }, delayMs)
}

/**
 * Unloads STT/VAD ONNX models completely by terminating the worker thread.
 * Guarantees 0% background CPU and releases model RAM.
 */
export function unloadSttModels(): void {
  clearIdleTimer()
  activeSession = false
  workerReady = false
  workerLoadingPromise = null
  const w = worker
  worker = null
  if (w) {
    try {
      w.postMessage({ type: 'dispose' })
    } catch {
      /* ignore */
    }
    void w.terminate().catch(() => undefined)
    emitEvent({ type: 'status', loaded: false })
  }
}

/**
 * Pure filesystem status check — NEVER loads ONNX models or spawns worker threads!
 */
export function getSttStatus(): AgentSttStatus {
  const sttDir = getSttModelsDir()
  const detected = detectSttModels(sttDir)
  const engineAvailable = isSherpaPackageResolvable()
  const modelsReady = detected.modelKind !== 'none' && Boolean(detected.vadPath)
  return {
    engineAvailable,
    modelsReady,
    loaded: Boolean(worker && workerReady),
    modelKind: detected.modelKind,
    modelLabel: detected.modelLabel,
    vadReady: Boolean(detected.vadPath),
    sttDir,
    missingFiles: detected.missingFiles,
    activeSession,
    idleUnloadMinutes,
    ...(lastError ? { error: lastError } : {})
  }
}

export function setSttIdleUnloadMinutes(minutes: number): void {
  const clamped = Math.max(1, Math.min(10, Math.round(Number(minutes) || DEFAULT_IDLE_UNLOAD_MINUTES)))
  idleUnloadMinutes = clamped
}

async function ensureWorkerLoaded(): Promise<void> {
  if (worker && workerReady) return
  if (workerLoadingPromise) return workerLoadingPromise

  const sttDir = getSttModelsDir()
  const detected = detectSttModels(sttDir)

  if (!isSherpaPackageResolvable()) {
    throw new Error('Пакет sherpa-onnx-node не установлен — локальное распознавание речи недоступно.')
  }
  if (detected.modelKind === 'none' || !detected.vadPath) {
    throw new Error(
      `Модели распознавания не найдены в ${sttDir}. Положите туда silero_vad.onnx и модель GigaAM или T-One (см. resources/voice/README.md).`
    )
  }

  const workerPath = join(__dirname, 'sttWorker.js')
  if (!existsSync(workerPath)) {
    throw new Error('Модуль sttWorker.js не найден — пересоберите приложение.')
  }

  workerLoadingPromise = new Promise<void>((resolve, reject) => {
    lastError = ''
    const w = new Worker(workerPath, {
      workerData: {
        modelKind: detected.modelKind,
        vadPath: detected.vadPath,
        tokensPath: detected.tokensPath,
        modelPath: detected.modelPath,
        encoderPath: detected.encoderPath,
        decoderPath: detected.decoderPath,
        joinerPath: detected.joinerPath,
        numThreads: 2
      }
    })
    worker = w

    let settled = false
    const onStartupTimeout = setTimeout(() => {
      if (!settled) {
        settled = true
        unloadSttModels()
        reject(new Error('Таймаут загрузки ONNX-моделей распознавания речи'))
      }
    }, 25_000)

    w.on('message', (msg: { type?: string; text?: string; reason?: 'silence' | 'max_duration'; durationMs?: number; message?: string }) => {
      if (!msg || typeof msg !== 'object') return

      if (msg.type === 'ready') {
        clearTimeout(onStartupTimeout)
        workerReady = true
        emitEvent({ type: 'status', loaded: true })
        if (!settled) {
          settled = true
          resolve()
        }
        return
      }

      if (msg.type === 'init_error') {
        clearTimeout(onStartupTimeout)
        const errMsg = msg.message || 'Ошибка инициализации sherpa-onnx'
        lastError = errMsg
        unloadSttModels()
        if (!settled) {
          settled = true
          reject(new Error(errMsg))
        }
        return
      }

      if (msg.type === 'speech_start') {
        emitEvent({ type: 'speech_start' })
      } else if (msg.type === 'auto_stop' && msg.reason) {
        emitEvent({ type: 'auto_stop', reason: msg.reason })
      } else if (msg.type === 'final') {
        activeSession = false
        scheduleIdleUnload()
        emitEvent({ type: 'final', text: msg.text || '', durationMs: msg.durationMs })
      } else if (msg.type === 'error') {
        activeSession = false
        lastError = msg.message || 'Ошибка распознавания'
        scheduleIdleUnload()
        emitEvent({ type: 'error', message: lastError })
      }
    })

    w.on('error', (err) => {
      clearTimeout(onStartupTimeout)
      lastError = err instanceof Error ? err.message : String(err)
      unloadSttModels()
      if (!settled) {
        settled = true
        reject(err)
      } else {
        emitEvent({ type: 'error', message: lastError })
      }
    })

    w.on('exit', () => {
      clearTimeout(onStartupTimeout)
      if (worker === w) {
        worker = null
        workerReady = false
        activeSession = false
        workerLoadingPromise = null
        emitEvent({ type: 'status', loaded: false })
      }
    })
  })

  try {
    await workerLoadingPromise
  } finally {
    workerLoadingPromise = null
  }
}

export async function startSttSession(): Promise<{ ok: boolean; error?: string; status: AgentSttStatus }> {
  clearIdleTimer()
  try {
    await ensureWorkerLoaded()
    if (!worker || !workerReady) {
      throw new Error('Движок распознавания не готов')
    }
    activeSession = true
    worker.postMessage({
      type: 'start',
      maxDurationSec: MAX_RECORDING_SECONDS,
      silenceDurationSec: SILENCE_AUTO_STOP_SECONDS
    })
    return { ok: true, status: getSttStatus() }
  } catch (err) {
    activeSession = false
    const msg = err instanceof Error ? err.message : 'Не удалось запустить распознавание речи'
    lastError = msg
    return { ok: false, error: msg, status: getSttStatus() }
  }
}

export function pushSttAudioChunk(samples: Float32Array, sampleRate = 16000): void {
  if (!activeSession || !worker || !workerReady) return
  if (!(samples instanceof Float32Array) || samples.length === 0) return
  worker.postMessage({ type: 'chunk', samples, sampleRate })
}

export function stopSttSession(): void {
  if (!activeSession || !worker || !workerReady) return
  worker.postMessage({ type: 'stop' })
}

export function cancelSttSession(): void {
  activeSession = false
  if (worker && workerReady) {
    worker.postMessage({ type: 'cancel' })
    scheduleIdleUnload()
  }
}
