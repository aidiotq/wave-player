#!/usr/bin/env node
/**
 * Wave («Агент Волна») — Dev Tool for Built-in ElevenLabs Anime Voice Pack
 *
 * Subcommands:
 *   npm run voicepack:api             — Generate all phrases via ElevenLabs API directly into resources/voice/pack/cute/
 *   npm run voicepack:export-batches  — Export 4 ready-to-paste ElevenLabs web UI batches to scripts/elevenlabs-batches.txt
 *   npm run voicepack:slice           — Split scripts/raw-voice/batch1..4.mp3 by silence, normalize loudness, save to resources/voice/pack/cute/
 *
 * Flags:
 *   --force                Overwrite existing .mp3 files
 *   --dry-run              Preview planned operations without calling API or writing .mp3 files
 *   --preset=<cute|...>    Preset name (default: cute)
 *   --batch=<1..4>         (slice) Process only a single batch number
 *   --noise=<-35dB>        (slice) Override ffmpeg silencedetect noise threshold
 *   --min-silence=<1.0>    (slice) Override ffmpeg silencedetect min silence duration (seconds)
 */

import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT_DIR = resolve(__dirname, '..')
const MANIFEST_PATH = join(ROOT_DIR, 'src', 'shared', 'agent', 'voicePackData.json')
const PACK_ROOT_DIR = join(ROOT_DIR, 'resources', 'voice', 'pack')
const BATCHES_TXT_PATH = join(ROOT_DIR, 'scripts', 'elevenlabs-batches.txt')
const RAW_VOICE_DIR = join(ROOT_DIR, 'scripts', 'raw-voice')

const BATCH_COUNT = 4
const BREAK_TAG = '<break time="1.8s" />'
const MIN_VALID_BYTES = 256
const API_REQUEST_DELAY_MS = 350
const ELEVENLABS_MODEL_ID = 'eleven_multilingual_v2'
const ELEVENLABS_VOICE_SETTINGS = {
  stability: 0.45,
  similarity_boost: 0.8
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function parseArgs(argv) {
  const cmd = (argv[0] || '').trim().toLowerCase()
  const flags = {
    force: false,
    dryRun: false,
    preset: 'cute',
    batch: null,
    noise: null,
    minSilence: null
  }
  for (const arg of argv.slice(1)) {
    if (arg === '--force' || arg === '-f') flags.force = true
    else if (arg === '--dry-run') flags.dryRun = true
    else if (arg.startsWith('--preset=')) flags.preset = arg.slice('--preset='.length).trim().toLowerCase() || 'cute'
    else if (arg.startsWith('--batch=')) {
      const n = Number(arg.slice('--batch='.length).trim())
      if (Number.isInteger(n) && n >= 1 && n <= BATCH_COUNT) flags.batch = n
    } else if (arg.startsWith('--noise=')) {
      flags.noise = arg.slice('--noise='.length).trim()
    } else if (arg.startsWith('--min-silence=')) {
      const v = Number(arg.slice('--min-silence='.length).trim())
      if (Number.isFinite(v) && v > 0.1 && v < 10) flags.minSilence = v
    }
  }
  return { cmd, flags }
}

function loadManifestEntries(preset = 'cute') {
  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifest not found: ${MANIFEST_PATH}`)
  }
  const data = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
  const presetMap = data[preset]
  if (!presetMap || typeof presetMap !== 'object' || Object.keys(presetMap).length === 0) {
    throw new Error(`Preset "${preset}" is empty or missing in ${MANIFEST_PATH}`)
  }

  const outDir = join(PACK_ROOT_DIR, preset)
  const entries = []
  for (const [cueKey, items] of Object.entries(presetMap)) {
    if (!Array.isArray(items)) continue
    for (let i = 0; i < items.length; i++) {
      const raw = items[i]
      const text = String(typeof raw === 'string' ? raw : raw?.text || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
      if (!text) continue
      const index = i + 1
      const filename = `${cueKey}_${index}.mp3`
      entries.push({
        preset,
        cueKey,
        index,
        filename,
        relativePath: `${preset}/${filename}`,
        outPath: join(outDir, filename),
        text
      })
    }
  }
  return { entries, outDir }
}

function buildBatches(entries, batchCount = BATCH_COUNT) {
  const batches = []
  const baseSize = Math.floor(entries.length / batchCount)
  const extra = entries.length % batchCount
  let offset = 0
  for (let b = 0; b < batchCount; b++) {
    const size = baseSize + (b < extra ? 1 : 0)
    batches.push({
      batchNumber: b + 1,
      items: entries.slice(offset, offset + size)
    })
    offset += size
  }
  return batches
}

/* ============================================================================
 * 1. API MODE: `npm run voicepack:api`
 * ========================================================================== */

async function synthesizeElevenLabs(text, apiKey, voiceId) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`
  const maxAttempts = 3
  let lastErr = null

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg'
        },
        body: JSON.stringify({
          text,
          model_id: ELEVENLABS_MODEL_ID,
          voice_settings: ELEVENLABS_VOICE_SETTINGS
        }),
        signal: AbortSignal.timeout(30_000)
      })

      if (!res.ok) {
        const errBody = (await res.text().catch(() => '')).slice(0, 260)
        const err = new Error(`ElevenLabs HTTP ${res.status}${errBody ? `: ${errBody}` : ''}`)
        if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
          const waitMs = 1500 * attempt
          console.warn(`  ! Retry ${attempt}/${maxAttempts} in ${waitMs}ms (${err.message})`)
          await sleep(waitMs)
          lastErr = err
          continue
        }
        throw err
      }

      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.byteLength < MIN_VALID_BYTES) {
        throw new Error('ElevenLabs returned empty audio buffer')
      }
      return bytes
    } catch (err) {
      lastErr = err
      if (attempt < maxAttempts && /timeout|fetch failed|econnreset/i.test(String(err?.message || err))) {
        await sleep(1200 * attempt)
        continue
      }
      throw err
    }
  }
  throw lastErr || new Error('ElevenLabs synthesis failed')
}

async function runApiMode(flags) {
  const apiKey = (process.env.ELEVEN_API_KEY || '').trim()
  const voiceId = (process.env.ELEVEN_VOICE_ID || '').trim()
  const { entries, outDir } = loadManifestEntries(flags.preset)
  const totalChars = entries.reduce((sum, e) => sum + e.text.length, 0)

  if (!flags.dryRun && (!apiKey || !voiceId)) {
    console.error('[pack-voice] Не заданы переменные окружения ELEVEN_API_KEY и/или ELEVEN_VOICE_ID.')
    console.error('')
    console.error('Пример запуска (PowerShell):')
    console.error('  $env:ELEVEN_API_KEY="sk_..."; $env:ELEVEN_VOICE_ID="ваш_voice_id"; npm run voicepack:api')
    console.error('')
    console.error('Пример запуска (bash):')
    console.error('  ELEVEN_API_KEY="sk_..." ELEVEN_VOICE_ID="ваш_voice_id" npm run voicepack:api')
    console.error('')
    console.error('Доп. флаги: --force (перезаписать существующие), --dry-run')
    process.exit(1)
  }

  console.log(
    `[pack-voice:api] Пресет: ${flags.preset} | Фраз: ${entries.length} | Символов: ${totalChars} | Модель: ${ELEVENLABS_MODEL_ID}`
  )
  console.log(`[pack-voice:api] Папка вывода: ${outDir}`)

  let generated = 0
  let skipped = 0
  let failed = 0
  let apiCalls = 0

  for (let i = 0; i < entries.length; i++) {
    const item = entries[i]
    const idxStr = `[${String(i + 1).padStart(String(entries.length).length, ' ')}/${entries.length}]`

    if (!flags.force && existsSync(item.outPath)) {
      try {
        if (statSync(item.outPath).size >= MIN_VALID_BYTES) {
          skipped++
          console.log(`${idxStr} SKIP  ${item.relativePath} (уже существует)`)
          continue
        }
      } catch {
        /* regenerate */
      }
    }

    if (flags.dryRun) {
      console.log(`${idxStr} PLAN  ${item.relativePath} <- "${item.text}"`)
      continue
    }

    mkdirSync(outDir, { recursive: true })
    if (apiCalls > 0) await sleep(API_REQUEST_DELAY_MS)
    apiCalls++

    try {
      const bytes = await synthesizeElevenLabs(item.text, apiKey, voiceId)
      const tmpPath = `${item.outPath}.part`
      writeFileSync(tmpPath, bytes)
      renameSync(tmpPath, item.outPath)
      generated++
      console.log(`${idxStr} OK    ${item.relativePath} (${fmtSize(bytes.byteLength)})`)
    } catch (err) {
      failed++
      console.error(`${idxStr} ERR   ${item.relativePath}: ${err instanceof Error ? err.message : err}`)
    }
  }

  console.log('')
  console.log(`[pack-voice:api] Готово! Сгенерировано: ${generated} | Пропущено: ${skipped} | Ошибок: ${failed}`)
  if (failed > 0) process.exitCode = 1
}

/* ============================================================================
 * 2. EXPORT BATCHES MODE: `npm run voicepack:export-batches`
 * ========================================================================== */

function runExportBatchesMode(flags) {
  const { entries } = loadManifestEntries(flags.preset)
  const batches = buildBatches(entries, BATCH_COUNT)
  const totalChars = entries.reduce((sum, e) => sum + e.text.length, 0)

  mkdirSync(RAW_VOICE_DIR, { recursive: true })

  const lines = [
    '# Wave («Агент Волна») — Пакетная озвучка в веб-интерфейсе ElevenLabs',
    `# Пресет: ${flags.preset} | Всего фраз: ${entries.length} | Чистых символов текста: ${totalChars}`,
    '#',
    '# КАК ОЗВУЧИТЬ ЗА 2 МИНУТЫ:',
    '# 1. Откройте ElevenLabs Text to Speech (модель: Eleven Multilingual v2, stability ~45%, similarity ~80%).',
    '# 2. Для каждой из 4 пачек скопируйте текст строго между строками "--- КОПИРОВАТЬ ОТСЮДА ---" и "--- КОПИРОВАТЬ ДОСЮДА ---".',
    '# 3. Скачайте сгенерированные MP3 и сохраните их в папку scripts/raw-voice/ под именами:',
    '#      scripts/raw-voice/batch1.mp3',
    '#      scripts/raw-voice/batch2.mp3',
    '#      scripts/raw-voice/batch3.mp3',
    '#      scripts/raw-voice/batch4.mp3',
    '# 4. Запустите автоматическую нарезку и нормализацию:',
    '#      npm run voicepack:slice',
    '#',
    '# ВАЖНО: не удаляйте теги <break time="1.8s" /> — они создают ровные паузы для точной нарезки!',
    ''
  ]

  for (const batch of batches) {
    const batchChars = batch.items.reduce((sum, e) => sum + e.text.length, 0)
    const fileList = batch.items.map((e, idx) => `${idx + 1}. ${e.filename}`).join(', ')
    lines.push('========================================================================')
    lines.push(
      `BATCH ${batch.batchNumber} / ${BATCH_COUNT}  (${batch.items.length} фраз · ${batchChars} симв.) -> scripts/raw-voice/batch${batch.batchNumber}.mp3`
    )
    lines.push(`Файлы: ${fileList}`)
    lines.push('========================================================================')
    lines.push('--- КОПИРОВАТЬ ОТСЮДА ---')
    lines.push(batch.items.map((e) => e.text).join(`\n${BREAK_TAG}\n`))
    lines.push('--- КОПИРОВАТЬ ДОСЮДА ---')
    lines.push('')
  }

  writeFileSync(BATCHES_TXT_PATH, lines.join('\n'), 'utf8')
  console.log(`[pack-voice:export-batches] ✓ Сохранено: ${relative(ROOT_DIR, BATCHES_TXT_PATH)}`)
  console.log(
    `[pack-voice:export-batches]   Фраз: ${entries.length} | Чистых символов: ${totalChars} | Пачек: ${batches.length} (${batches.map((b) => b.items.length).join(' + ')})`
  )
  console.log(`[pack-voice:export-batches]   Папка для скачанных пачек: ${relative(ROOT_DIR, RAW_VOICE_DIR)}`)
}

/* ============================================================================
 * 3. SLICE MODE: `npm run voicepack:slice`
 * ========================================================================== */

async function resolveFfmpegBinary() {
  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH
  }
  try {
    const mod = await import('ffmpeg-static')
    const bin = typeof mod.default === 'string' ? mod.default : null
    if (bin && existsSync(bin)) return bin
  } catch {
    /* ffmpeg-static not installed */
  }
  const probe = spawnSync('ffmpeg', ['-version'], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
  if (probe.status === 0) return 'ffmpeg'
  return null
}

function findBatchInputFile(batchNumber) {
  for (const ext of ['.mp3', '.wav', '.ogg', '.m4a', '.flac']) {
    const p = join(RAW_VOICE_DIR, `batch${batchNumber}${ext}`)
    if (existsSync(p) && statSync(p).size >= MIN_VALID_BYTES) {
      return p
    }
  }
  return null
}

function parseDurationSec(stderr) {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  if (!m) return 0
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

function detectSilencesRaw(ffmpegBin, inputPath, noise, minSilenceSec) {
  const proc = spawnSync(
    ffmpegBin,
    ['-hide_banner', '-i', inputPath, '-af', `silencedetect=noise=${noise}:d=${minSilenceSec}`, '-f', 'null', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }
  )
  const stderr = proc.stderr || ''
  if (proc.status !== 0 && !/Duration:/.test(stderr)) {
    throw new Error(`ffmpeg silencedetect failed: ${stderr.slice(0, 300)}`)
  }

  const totalDuration = parseDurationSec(stderr)
  const silences = []
  let openStart = null

  for (const line of stderr.split(/\r?\n/)) {
    const mStart = /silence_start:\s*([0-9.]+)/.exec(line)
    if (mStart) {
      openStart = Number(mStart[1])
      continue
    }
    const mEnd = /silence_end:\s*([0-9.]+)/.exec(line)
    if (mEnd) {
      const end = Number(mEnd[1])
      const start = openStart !== null ? openStart : 0
      silences.push({ start, end, dur: Math.max(0, end - start) })
      openStart = null
    }
  }
  if (openStart !== null && totalDuration > openStart) {
    silences.push({ start: openStart, end: totalDuration, dur: Math.max(0, totalDuration - openStart) })
  }

  return { silences, totalDuration }
}

function detectSpeechSegments(ffmpegBin, inputPath, noise, minSilenceSec) {
  const { silences, totalDuration } = detectSilencesRaw(ffmpegBin, inputPath, noise, minSilenceSec)
  const segments = []
  let cursor = 0
  for (const s of silences) {
    if (s.start - cursor >= 0.18) {
      segments.push({ start: cursor, end: s.start })
    }
    cursor = Math.max(cursor, s.end)
  }
  if (totalDuration - cursor >= 0.18) {
    segments.push({ start: cursor, end: totalDuration })
  }

  return { segments, totalDuration, noise, minSilenceSec }
}

function normalizeForMatch(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^а-яa-z0-9]+/g, ' ')
    .trim()
}

function textMatchScore(expectedRaw, recognizedRaw) {
  const exp = normalizeForMatch(expectedRaw)
  const rec = normalizeForMatch(recognizedRaw)
  if (!exp) return 0
  if (!rec) return -0.35

  const expCompact = exp.replace(/\s+/g, '')
  const recCompact = rec.replace(/\s+/g, '')
  if (expCompact.length < 3 || recCompact.length < 2) return 0

  // Character trigram overlap (F1-like) — resilient to minor STT spelling differences
  const toGrams = (s) => {
    const set = new Set()
    const n = s.length >= 3 ? 3 : 2
    for (let i = 0; i <= s.length - n; i++) set.add(s.slice(i, i + n))
    return set
  }
  const gExp = toGrams(expCompact)
  const gRec = toGrams(recCompact)
  let hit = 0
  for (const g of gRec) {
    if (gExp.has(g)) hit++
  }
  const precision = gRec.size ? hit / gRec.size : 0
  const recall = gExp.size ? hit / gExp.size : 0
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0

  // Bonus when first/last words align
  const expWords = exp.split(' ').filter((w) => w.length >= 3)
  const recWords = rec.split(' ').filter((w) => w.length >= 3)
  let wordHits = 0
  for (const ew of expWords) {
    const stem = ew.slice(0, Math.min(4, ew.length))
    if (recWords.some((rw) => rw.includes(stem) || ew.includes(rw.slice(0, Math.min(4, rw.length))))) {
      wordHits++
    }
  }
  const wordScore = expWords.length ? wordHits / expWords.length : f1
  return 0.65 * f1 + 0.35 * wordScore
}

let cachedToneRecognizer = undefined
async function getLocalToneRecognizer() {
  if (cachedToneRecognizer !== undefined) return cachedToneRecognizer
  const sttDir = join(ROOT_DIR, 'resources', 'voice', 'stt', 't-one')
  const modelPath = join(sttDir, 'model.onnx')
  const tokensPath = join(sttDir, 'tokens.txt')
  if (!existsSync(modelPath) || !existsSync(tokensPath)) {
    cachedToneRecognizer = null
    return null
  }
  try {
    const mod = await import('sherpa-onnx-node')
    const sherpa = mod.default || mod
    cachedToneRecognizer = new sherpa.OnlineRecognizer({
      featConfig: { sampleRate: 8000, featureDim: 80 },
      modelConfig: {
        toneCtc: { model: modelPath },
        tokens: tokensPath,
        numThreads: 4,
        provider: 'cpu',
        debug: 0
      }
    })
    return cachedToneRecognizer
  } catch {
    cachedToneRecognizer = null
    return null
  }
}

function decodeAudioTo8kFloat32(ffmpegBin, inputPath) {
  const proc = spawnSync(
    ffmpegBin,
    ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-ar', '8000', '-ac', '1', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 64 * 1024 * 1024 }
  )
  if (proc.status !== 0 || !proc.stdout || proc.stdout.byteLength < 32) return null
  const buf = proc.stdout
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4))
}

function transcribePcmWindow(recognizer, pcm8k, startSec, endSec) {
  const padSec = 0.04
  const sIdx = Math.max(0, Math.floor((startSec - padSec) * 8000))
  const eIdx = Math.min(pcm8k.length, Math.ceil((endSec + padSec) * 8000))
  if (eIdx - sIdx < 800) return ''
  const slice = pcm8k.subarray(sIdx, eIdx)
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: 8000, samples: slice })
  // Trailing silence flush for streaming CTC
  stream.acceptWaveform({ sampleRate: 8000, samples: new Float32Array(4000) })
  stream.inputFinished()
  while (recognizer.isReady(stream)) recognizer.decode(stream)
  return String(recognizer.getResult(stream)?.text || '').trim()
}

/**
 * Globally optimal DP alignment of fine-grained speech atoms (`d=0.14s`) onto the expected manifest phrases.
 * Uses local T-One Russian STT (when available) + pause length + expected duration ratio so internal commas/interjections
 * (like "Хмпф, ладно..." or "Хм, интересненько...") are never falsely split.
 */
async function alignSegmentsWithDp(ffmpegBin, inputPath, batchItems) {
  const { silences, totalDuration } = detectSilencesRaw(ffmpegBin, inputPath, '-30dB', 0.14)
  const atoms = []
  let cursor = 0
  for (const s of silences) {
    if (s.start - cursor >= 0.08) {
      atoms.push({ start: cursor, end: s.start, gapAfter: s.dur })
    }
    cursor = Math.max(cursor, s.end)
  }
  if (totalDuration - cursor >= 0.08) {
    atoms.push({ start: cursor, end: totalDuration, gapAfter: 0 })
  }

  const M = atoms.length
  const K = batchItems.length
  if (M < K) return null

  const recognizer = await getLocalToneRecognizer()
  const pcm8k = recognizer ? decodeAudioTo8kFloat32(ffmpegBin, inputPath) : null
  const sttCache = new Map()
  const getStt = (i, j) => {
    if (!recognizer || !pcm8k) return ''
    const key = `${i}:${j}`
    if (!sttCache.has(key)) {
      sttCache.set(key, transcribePcmWindow(recognizer, pcm8k, atoms[i].start, atoms[j].end))
    }
    return sttCache.get(key)
  }

  const totalChars = batchItems.reduce((sum, item) => sum + Math.max(6, item.text.length), 0)
  const totalSpeechSec = atoms.reduce((sum, a) => sum + (a.end - a.start), 0)
  const secPerChar = totalSpeechSec / Math.max(1, totalChars)

  // DP: dp[p][endAtom] = best score assigning phrases 0..p-1 to atoms 0..endAtom-1
  const NEG_INF = -1e9
  const dp = Array.from({ length: K + 1 }, () => new Float64Array(M + 1).fill(NEG_INF))
  const back = Array.from({ length: K + 1 }, () => new Int32Array(M + 1).fill(-1))
  dp[0][0] = 0

  for (let p = 0; p < K; p++) {
    const item = batchItems[p]
    const expectedDur = Math.max(0.55, item.text.length * secPerChar)
    const minEnd = p + 1
    const maxEnd = M - (K - 1 - p)

    for (let startIdx = p; startIdx < maxEnd; startIdx++) {
      if (dp[p][startIdx] <= NEG_INF / 2) continue
      const maxSpanEnd = Math.min(maxEnd, startIdx + 5)
      for (let endIdx = Math.max(minEnd, startIdx + 1); endIdx <= maxSpanEnd; endIdx++) {
        const segStart = atoms[startIdx].start
        const segEnd = atoms[endIdx - 1].end
        const segDur = segEnd - segStart
        if (segDur < 0.35 || segDur > Math.max(8.5, expectedDur * 2.8)) continue

        // Measure gaps INSIDE this merged segment vs. boundary gap AFTER it
        let maxInternalGap = 0
        let sumInternalGaps = 0
        for (let g = startIdx; g < endIdx - 1; g++) {
          const gap = atoms[g].gapAfter
          if (gap > maxInternalGap) maxInternalGap = gap
          sumInternalGaps += gap
        }

        // Reject absorbing a large inter-phrase pause (>= 0.42s) inside a single phrase
        // unless it's a tiny leading interjection (like "Хмпф," < 0.25s)
        const firstAtomDur = atoms[startIdx].end - atoms[startIdx].start
        const lastAtomDur = atoms[endIdx - 1].end - atoms[endIdx - 1].start
        const trailingTailGap = endIdx - startIdx >= 2 ? atoms[endIdx - 2].gapAfter : 0

        // Never glue an orphan word/interjection from the NEXT phrase onto the tail across a larger pause
        let orphanTailPenalty = 0
        if (
          endIdx - startIdx >= 2 &&
          ((lastAtomDur < 0.42 && trailingTailGap >= 0.20) || (lastAtomDur < 0.85 && trailingTailGap >= 0.36))
        ) {
          orphanTailPenalty = -6.0
        }
        // Mildly reward keeping a short leading interjection ("Ого", "Хмпф", "Хм", "Хи-хи") attached to its own phrase
        let leadingInterjectionBonus = 0
        if (endIdx - startIdx >= 2 && firstAtomDur < 0.40) {
          leadingInterjectionBonus = 1.2
        }

        // Duration fit penalty
        const ratio = segDur / expectedDur
        const durScore = -Math.abs(Math.log(Math.max(0.15, ratio))) * 1.4

        // Boundary pause bonus & internal pause penalty:
        // True phrase boundaries are strictly longer pauses than internal pauses!
        const boundaryGap = endIdx < M ? atoms[endIdx - 1].gapAfter : 0.45
        const gapScore = (endIdx < M ? Math.min(0.65, boundaryGap) * 4.0 : 0)
        const internalGapPenalty = -(maxInternalGap * 5.2 + sumInternalGaps * 1.2)

        // Penalize splitting right after an ultra-short interjection (< 0.55s) unless phrase is tiny
        const shortPenalty = segDur < 0.55 && item.text.length > 14 ? -2.5 : 0

        // STT semantic match score (strongest anchor when T-One STT is available)
        let sttScore = 0
        if (recognizer && pcm8k) {
          const transcript = getStt(startIdx, endIdx - 1)
          sttScore = textMatchScore(item.text, transcript) * 4.5
        }

        const totalScore =
          dp[p][startIdx] +
          durScore +
          gapScore +
          internalGapPenalty +
          orphanTailPenalty +
          leadingInterjectionBonus +
          shortPenalty +
          sttScore
        if (totalScore > dp[p + 1][endIdx]) {
          dp[p + 1][endIdx] = totalScore
          back[p + 1][endIdx] = startIdx
        }
      }
    }
  }

  if (dp[K][M] <= NEG_INF / 2) return null

  const segments = new Array(K)
  let curEnd = M
  for (let p = K - 1; p >= 0; p--) {
    const startIdx = back[p + 1][curEnd]
    if (startIdx < 0) return null
    const start = atoms[startIdx].start
    const end = atoms[curEnd - 1].end
    const transcript = recognizer && pcm8k ? getStt(startIdx, curEnd - 1) : ''
    segments[p] = { start, end, transcript }
    curEnd = startIdx
  }

  return {
    segments,
    totalDuration,
    noise: recognizer ? 'stt-dp(-30dB)' : 'dur-dp(-30dB)',
    minSilenceSec: 0.14
  }
}

async function findMatchingSegments(ffmpegBin, inputPath, batchItems, overrideNoise, overrideMinSilence) {
  const expectedCount = batchItems.length
  if (overrideNoise || overrideMinSilence) {
    const noise = overrideNoise || '-35dB'
    const minSil = overrideMinSilence ?? 0.35
    const res = detectSpeechSegments(ffmpegBin, inputPath, noise, minSil)
    return { matched: res.segments.length === expectedCount, best: res }
  }

  // 1. Prefer high-accuracy STT+pause DP alignment when local T-One STT is available
  // (prevents false splits on commas/interjections like "Хмпф, ладно..." or "Хм, интересненько...")
  const dpAligned = await alignSegmentsWithDp(ffmpegBin, inputPath, batchItems)
  if (dpAligned && dpAligned.segments.length === expectedCount) {
    const durationsOk = dpAligned.segments.every((s) => s.end - s.start >= 0.35 && s.end - s.start <= 8.2)
    if (durationsOk) {
      return { matched: true, best: dpAligned }
    }
  }

  // 2. Fallback: threshold grid across both long (<break>) and natural ElevenLabs pauses (0.24s..1.4s)
  const candidates = [
    ['-35dB', 1.05],
    ['-35dB', 0.85],
    ['-35dB', 0.55],
    ['-32dB', 0.38],
    ['-32dB', 0.34],
    ['-32dB', 0.30],
    ['-35dB', 0.32],
    ['-35dB', 0.28],
    ['-30dB', 0.30],
    ['-30dB', 0.25],
    ['-38dB', 0.35],
    ['-38dB', 1.05],
    ['-32dB', 1.05],
    ['-40dB', 0.35],
    ['-28dB', 0.24]
  ]

  let best = dpAligned
  for (const [noise, minSil] of candidates) {
    const res = detectSpeechSegments(ffmpegBin, inputPath, noise, minSil)
    if (res.segments.length === expectedCount) {
      const durationsOk = res.segments.every((s) => s.end - s.start >= 0.35 && s.end - s.start <= 8.2)
      if (durationsOk) {
        return { matched: true, best: res }
      }
    }
    if (
      !best ||
      Math.abs(res.segments.length - expectedCount) < Math.abs(best.segments.length - expectedCount)
    ) {
      best = res
    }
  }
  return { matched: false, best }
}

function sliceAndNormalizeSegment(ffmpegBin, inputPath, seg, totalDuration, outPath) {
  const padStart = Math.max(0, seg.start - 0.06)
  const padEnd = Math.min(totalDuration > 0 ? totalDuration : seg.end + 0.08, seg.end + 0.08)
  const tmpPath = `${outPath}.part.mp3`
  if (existsSync(tmpPath)) rmSync(tmpPath, { force: true })

  const filterChain = [
    'silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.02:detection=peak',
    'areverse',
    'silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.02:detection=peak',
    'areverse',
    'loudnorm=I=-16:TP=-1.5:LRA=11'
  ].join(',')

  const proc = spawnSync(
    ffmpegBin,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inputPath,
      '-ss',
      padStart.toFixed(3),
      '-to',
      padEnd.toFixed(3),
      '-af',
      filterChain,
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      tmpPath
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }
  )

  if (proc.status !== 0 || !existsSync(tmpPath) || statSync(tmpPath).size < MIN_VALID_BYTES) {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true })
    throw new Error(`ffmpeg slice failed for ${outPath}: ${proc.stderr || 'empty output'}`)
  }

  renameSync(tmpPath, outPath)
  return statSync(outPath).size
}

async function runSliceMode(flags) {
  const { entries, outDir } = loadManifestEntries(flags.preset)
  const batches = buildBatches(entries, BATCH_COUNT)
  const targetBatches = flags.batch ? batches.filter((b) => b.batchNumber === flags.batch) : batches

  mkdirSync(RAW_VOICE_DIR, { recursive: true })

  const ffmpegBin = await resolveFfmpegBinary()
  if (!ffmpegBin) {
    console.error('[pack-voice:slice] ffmpeg не найден в PATH и пакет ffmpeg-static не установлен.')
    console.error('Установите ffmpeg одним из способов:')
    console.error('  1) winget install Gyan.FFmpeg')
    console.error('  2) npm install -D ffmpeg-static')
    console.error('Либо укажите путь через переменную окружения FFMPEG_PATH.')
    process.exit(1)
  }

  console.log(`[pack-voice:slice] ffmpeg: ${ffmpegBin}`)
  console.log(`[pack-voice:slice] Входная папка: ${relative(ROOT_DIR, RAW_VOICE_DIR)}`)
  console.log(`[pack-voice:slice] Выходная папка: ${relative(ROOT_DIR, outDir)}`)

  let totalSaved = 0
  let totalSkipped = 0
  let totalErrors = 0

  for (const batch of targetBatches) {
    const inputPath = findBatchInputFile(batch.batchNumber)
    if (!inputPath) {
      console.error(
        `\n[batch${batch.batchNumber}] ✗ Файл не найден: scripts/raw-voice/batch${batch.batchNumber}.mp3`
      )
      totalErrors++
      continue
    }

    const expected = batch.items.length
    console.log(
      `\n[batch${batch.batchNumber}] Анализ ${relative(ROOT_DIR, inputPath)} (ожидается ${expected} фраз)...`
    )

    const { matched, best } = await findMatchingSegments(
      ffmpegBin,
      inputPath,
      batch.items,
      flags.noise,
      flags.minSilence
    )

    if (!matched || !best) {
      const found = best ? best.segments.length : 0
      console.error(
        `[batch${batch.batchNumber}] ✗ Несовпадение числа фраз: найдено ${found}, ожидается ${expected} (лучший порог: noise=${best?.noise}, d=${best?.minSilenceSec}s).`
      )
      if (best?.segments?.length) {
        best.segments.forEach((s, idx) => {
          console.error(
            `    #${String(idx + 1).padStart(2, ' ')}: ${s.start.toFixed(2)}s -> ${s.end.toFixed(2)}s (${(s.end - s.start).toFixed(2)}s)`
          )
        })
      }
      console.error(
        `    Подсказка: проверьте паузы <break time="1.8s" /> в batch${batch.batchNumber} или запустите с --batch=${batch.batchNumber} --noise=-38dB --min-silence=1.2`
      )
      totalErrors++
      continue
    }

    console.log(
      `[batch${batch.batchNumber}] ✓ Найдено ровно ${expected}/${expected} фраз (noise=${best.noise}, min-silence=${best.minSilenceSec}s)`
    )

    mkdirSync(outDir, { recursive: true })

    for (let i = 0; i < batch.items.length; i++) {
      const item = batch.items[i]
      const seg = best.segments[i]
      const dur = (seg.end - seg.start).toFixed(2)

      if (!flags.force && existsSync(item.outPath) && statSync(item.outPath).size >= MIN_VALID_BYTES) {
        totalSkipped++
        console.log(`  [${i + 1}/${expected}] SKIP  ${item.relativePath} (${dur}s — уже существует, --force для перезаписи)`)
        continue
      }

      if (flags.dryRun) {
        console.log(
          `  [${i + 1}/${expected}] PLAN  ${item.relativePath} [${seg.start.toFixed(2)}s..${seg.end.toFixed(2)}s, ${dur}s] <- "${item.text}"`
        )
        continue
      }

      try {
        const sizeBytes = sliceAndNormalizeSegment(ffmpegBin, inputPath, seg, best.totalDuration, item.outPath)
        totalSaved++
        const sttNote = seg.transcript ? ` | STT: "${seg.transcript}"` : ''
        console.log(`  [${i + 1}/${expected}] OK    ${item.relativePath} (${dur}s · ${fmtSize(sizeBytes)})${sttNote}`)
      } catch (err) {
        totalErrors++
        console.error(`  [${i + 1}/${expected}] ERR   ${item.relativePath}: ${err instanceof Error ? err.message : err}`)
      }
    }
  }

  console.log('')
  console.log(
    `[pack-voice:slice] Итого: сохранено ${totalSaved} | пропущено ${totalSkipped} | ошибок ${totalErrors}`
  )
  if (totalErrors > 0) process.exitCode = 1
}

/* ============================================================================
 * ENTRYPOINT
 * ========================================================================== */

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  if (cmd === 'api') {
    await runApiMode(flags)
  } else if (cmd === 'export-batches') {
    runExportBatchesMode(flags)
  } else if (cmd === 'slice') {
    await runSliceMode(flags)
  } else {
    console.log('Usage:')
    console.log('  npm run voicepack:api             — Generate all .mp3 via ElevenLabs API (ELEVEN_API_KEY + ELEVEN_VOICE_ID)')
    console.log('  npm run voicepack:export-batches  — Export 4 batches to scripts/elevenlabs-batches.txt')
    console.log('  npm run voicepack:slice           — Slice scripts/raw-voice/batch1..4.mp3 into resources/voice/pack/cute/')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('[pack-voice] Критическая ошибка:', err instanceof Error ? err.message : err)
  process.exit(1)
})
