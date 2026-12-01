#!/usr/bin/env node
/**
 * Automatic offline voice models downloader for Wave («Агент Волна»).
 * Pure Node.js (zero Python, zero external npm dependencies).
 *
 * Usage:
 *   npm run setup:voice
 *   npm run setup:voice -- --force
 *   npm run setup:voice -- --stt=gigaam
 */

import { spawnSync } from 'node:child_process'
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT_DIR = resolve(__dirname, '..')
const VOICE_DIR = join(ROOT_DIR, 'resources', 'voice')
const STT_DIR = join(VOICE_DIR, 'stt')
const TTS_DIR = join(VOICE_DIR, 'tts')
const TMP_DIR = join(VOICE_DIR, '.tmp-download')

const args = process.argv.slice(2)
const FORCE = args.includes('--force')
const sttArg = args.find((a) => a.startsWith('--stt='))?.split('=')[1]?.toLowerCase()
const STT_CHOICE = sttArg === 'gigaam' ? 'gigaam' : 't-one'

const MODELS = {
  vad: {
    name: 'Silero VAD',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    destFile: join(STT_DIR, 'silero_vad.onnx'),
    minBytes: 500_000
  },
  stt:
    STT_CHOICE === 'gigaam'
      ? {
          name: 'GigaAM v2 Russian (NeMo CTC int8)',
          url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-ctc-giga-am-v2-russian-2025-04-19.tar.bz2',
          archiveName: 'sherpa-onnx-nemo-ctc-giga-am-v2-russian-2025-04-19.tar.bz2',
          destDir: join(STT_DIR, 'gigaam'),
          checkFiles: ['model.int8.onnx', 'tokens.txt'],
          copyFiles: ['model.int8.onnx', 'tokens.txt']
        }
      : {
          name: 'T-One Russian (Streaming CTC)',
          url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-t-one-russian-2025-09-08.tar.bz2',
          archiveName: 'sherpa-onnx-streaming-t-one-russian-2025-09-08.tar.bz2',
          destDir: join(STT_DIR, 't-one'),
          checkFiles: ['model.onnx', 'tokens.txt'],
          copyFiles: ['model.onnx', 'tokens.txt']
        },
  tts: {
    name: 'Piper Russian TTS (vits-piper-ru_RU-irina-medium)',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-ru_RU-irina-medium.tar.bz2',
    archiveName: 'vits-piper-ru_RU-irina-medium.tar.bz2',
    destDir: TTS_DIR,
    checkFiles: ['ru_RU-irina-medium.onnx', 'tokens.txt', 'espeak-ng-data'],
    copyFiles: ['ru_RU-irina-medium.onnx', 'ru_RU-irina-medium.onnx.json', 'tokens.txt', 'espeak-ng-data']
  }
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function isNonEmptyFile(p, minBytes = 1) {
  try {
    return existsSync(p) && statSync(p).isFile() && statSync(p).size >= minBytes
  } catch {
    return false
  }
}

function isNonEmptyDir(p) {
  try {
    return existsSync(p) && statSync(p).isDirectory() && readdirSync(p).length > 0
  } catch {
    return false
  }
}

function dirSizeBytes(dir) {
  let total = 0
  if (!existsSync(dir)) return 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) total += dirSizeBytes(full)
    else if (entry.isFile()) total += statSync(full).size
  }
  return total
}

function renderProgress(label, received, total, lastPctRef) {
  const isTty = Boolean(process.stdout.isTTY)
  if (total > 0) {
    const pct = Math.min(100, Math.floor((received / total) * 100))
    if (isTty) {
      const width = 24
      const filled = Math.round((pct / 100) * width)
      const bar = '█'.repeat(filled) + '░'.repeat(width - filled)
      process.stdout.write(`\r  [${bar}] ${String(pct).padStart(3)}% · ${fmtSize(received)} / ${fmtSize(total)}  `)
    } else if (pct >= lastPctRef.val + 25 || pct === 100) {
      lastPctRef.val = pct
      console.log(`  ${label}: ${pct}% (${fmtSize(received)} / ${fmtSize(total)})`)
    }
  } else if (!isTty && received - lastPctRef.bytes >= 10 * 1024 * 1024) {
    lastPctRef.bytes = received
    console.log(`  ${label}: downloaded ${fmtSize(received)}...`)
  }
}

async function downloadFile(url, destPath, label) {
  mkdirSync(dirname(destPath), { recursive: true })
  const partPath = `${destPath}.part`
  if (existsSync(partPath)) rmSync(partPath, { force: true })

  console.log(`\n↓ Downloading ${label}`)
  console.log(`  URL: ${url}`)

  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Wave-Player-Voice-Setup/1.0' }
  })
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} downloading ${url}`)
  }

  const total = Number(res.headers.get('content-length') || 0)
  const writer = createWriteStream(partPath)
  const reader = res.body.getReader()
  let received = 0
  const lastPctRef = { val: -25, bytes: 0 }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        received += value.byteLength
        if (!writer.write(value)) {
          await new Promise((resolveDrain) => writer.once('drain', resolveDrain))
        }
        renderProgress(label, received, total, lastPctRef)
      }
    }
    await new Promise((resolveEnd, rejectEnd) => {
      writer.on('error', rejectEnd)
      writer.end(resolveEnd)
    })
  } catch (err) {
    writer.destroy()
    if (existsSync(partPath)) rmSync(partPath, { force: true })
    throw err
  }

  if (process.stdout.isTTY) process.stdout.write('\n')

  if (total > 0 && received < total) {
    if (existsSync(partPath)) rmSync(partPath, { force: true })
    throw new Error(`Incomplete download for ${label}: got ${received} of ${total} bytes`)
  }

  renameSync(partPath, destPath)
  console.log(`  ✓ Saved ${basename(destPath)} (${fmtSize(received)})`)
}

function extractTarArchive(archivePath, outDir) {
  mkdirSync(outDir, { recursive: true })
  const isBz2 = archivePath.endsWith('.tar.bz2') || archivePath.endsWith('.tbz2')
  const flag = isBz2 ? '-xjf' : '-xzf'
  console.log(`  Extracting ${basename(archivePath)}...`)
  const proc = spawnSync('tar', [flag, archivePath, '-C', outDir], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8'
  })
  if (proc.status !== 0) {
    throw new Error(`tar failed (exit ${proc.status}): ${proc.stderr || proc.stdout || 'unknown error'}`)
  }
}

function findExtractedRoot(extractDir) {
  const entries = readdirSync(extractDir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'))
  if (entries.length === 1 && entries[0].isDirectory()) {
    return join(extractDir, entries[0].name)
  }
  return extractDir
}

function allTargetsPresent(baseDir, items) {
  return items.every((item) => {
    const full = join(baseDir, item)
    if (!existsSync(full)) return false
    const st = statSync(full)
    return st.isDirectory() ? isNonEmptyDir(full) : st.size > 0
  })
}

async function setupArchiveModel(cfg) {
  if (!FORCE && allTargetsPresent(cfg.destDir, cfg.checkFiles)) {
    console.log(`\n✓ ${cfg.name} — already installed, skipping (use --force to re-download)`)
    return
  }

  mkdirSync(TMP_DIR, { recursive: true })
  const archivePath = join(TMP_DIR, cfg.archiveName)
  const extractDir = join(TMP_DIR, `extract-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)

  try {
    await downloadFile(cfg.url, archivePath, cfg.name)
    extractTarArchive(archivePath, extractDir)

    const srcRoot = findExtractedRoot(extractDir)
    mkdirSync(cfg.destDir, { recursive: true })

    for (const item of cfg.copyFiles) {
      const src = join(srcRoot, item)
      const dest = join(cfg.destDir, item)
      if (!existsSync(src)) {
        if (cfg.checkFiles.includes(item)) {
          throw new Error(`Expected "${item}" inside extracted archive ${cfg.archiveName}`)
        }
        continue
      }
      if (existsSync(dest)) rmSync(dest, { recursive: true, force: true })
      cpSync(src, dest, { recursive: true })
    }
    console.log(`  ✓ Installed into ${relative(ROOT_DIR, cfg.destDir)}`)
  } finally {
    if (existsSync(archivePath)) rmSync(archivePath, { force: true })
    if (existsSync(extractDir)) rmSync(extractDir, { recursive: true, force: true })
  }
}

async function main() {
  console.log('=== Wave Voice Models Setup (Pure Node.js, no Python) ===')
  console.log(`Target directory: ${VOICE_DIR}`)
  console.log(`STT model choice: ${MODELS.stt.name}${FORCE ? ' (--force)' : ''}`)

  mkdirSync(STT_DIR, { recursive: true })
  mkdirSync(TTS_DIR, { recursive: true })

  // 1. Silero VAD
  if (!FORCE && isNonEmptyFile(MODELS.vad.destFile, MODELS.vad.minBytes)) {
    console.log(`\n✓ ${MODELS.vad.name} — already installed, skipping (use --force to re-download)`)
  } else {
    await downloadFile(MODELS.vad.url, MODELS.vad.destFile, MODELS.vad.name)
  }

  // 2. Russian STT (T-One or GigaAM)
  await setupArchiveModel(MODELS.stt)

  // 3. Russian TTS (vits-piper-ru_RU-irina-medium for Stage 3B)
  await setupArchiveModel(MODELS.tts)

  // Cleanup temp folder
  if (existsSync(TMP_DIR)) {
    rmSync(TMP_DIR, { recursive: true, force: true })
  }

  // Final strict verification
  console.log('\n=== Verification ===')
  const checks = [
    { label: 'VAD', path: MODELS.vad.destFile, isDir: false },
    ...MODELS.stt.checkFiles.map((f) => ({
      label: 'STT',
      path: join(MODELS.stt.destDir, f),
      isDir: false
    })),
    ...MODELS.tts.checkFiles.map((f) => ({
      label: 'TTS',
      path: join(MODELS.tts.destDir, f),
      isDir: f === 'espeak-ng-data'
    }))
  ]

  let allOk = true
  for (const item of checks) {
    const ok = item.isDir ? isNonEmptyDir(item.path) : isNonEmptyFile(item.path)
    const size = ok ? (item.isDir ? dirSizeBytes(item.path) : statSync(item.path).size) : 0
    const rel = relative(ROOT_DIR, item.path)
    console.log(`  ${ok ? '✓' : '✗'} [${item.label}] ${rel} (${ok ? fmtSize(size) : 'MISSING'})`)
    if (!ok) allOk = false
  }

  const totalVoiceBytes = dirSizeBytes(VOICE_DIR)
  console.log(`\nTotal resources/voice size: ${fmtSize(totalVoiceBytes)}`)
  if (!allOk) {
    console.error('FAILED: some voice model files are missing or empty.')
    process.exit(1)
  }
  console.log('OK')
}

main().catch((err) => {
  if (existsSync(TMP_DIR)) {
    try {
      rmSync(TMP_DIR, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
  console.error('\nSetup failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
