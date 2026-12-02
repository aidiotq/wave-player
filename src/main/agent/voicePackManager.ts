import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import type {
  AgentTtsStatus,
  AgentTtsSynthesizeRequest,
  AgentTtsSynthesizeResult,
  VoiceCueKey,
  VoicePackPreset
} from '../../shared/agent/types'
import {
  emotionToChatVoiceCue,
  getTotalExpectedVoicePackFiles,
  isVoiceCueKey,
  personaToVoicePackPreset
} from '../../shared/agent/voicePackManifest'
import { ensureVoicePackDir, getVoicePackDir } from './voicePaths'

const MIN_PACK_AUDIO_BYTES = 64

/** Tracks the last played variation per `<preset>:<cueKey>` so the same file never repeats twice in a row. */
const lastPickedPackFile = new Map<string, string>()

export { ensureVoicePackDir, getVoicePackDir }

function isPackAudioFilename(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.mp3') || lower.endsWith('.ogg')
}

function countPackAudioInDir(dir: string): number {
  if (!existsSync(dir)) return 0
  let count = 0
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !isPackAudioFilename(entry.name)) continue
      try {
        if (statSync(join(dir, entry.name)).size >= MIN_PACK_AUDIO_BYTES) {
          count++
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  return count
}

function listCueFilesInPresetDir(presetDir: string, cueKey: VoiceCueKey): string[] {
  if (!existsSync(presetDir)) return []
  const prefix = `${cueKey}_`
  const exactMp3 = `${cueKey}.mp3`
  const exactOgg = `${cueKey}.ogg`
  const matches: string[] = []
  try {
    for (const entry of readdirSync(presetDir, { withFileTypes: true })) {
      if (!entry.isFile() || !isPackAudioFilename(entry.name)) continue
      const lower = entry.name.toLowerCase()
      const isCueFile =
        lower === exactMp3 ||
        lower === exactOgg ||
        (lower.startsWith(prefix) && /^\d+\.(?:mp3|ogg)$/.test(lower.slice(prefix.length)))
      if (!isCueFile) continue
      const fullPath = join(presetDir, entry.name)
      try {
        if (statSync(fullPath).size >= MIN_PACK_AUDIO_BYTES) {
          matches.push(fullPath)
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  matches.sort()
  return matches
}

/**
 * Pure filesystem status check for the built-in offline anime voice pack.
 * Zero workers, zero ONNX, zero network, 0% CPU in idle.
 */
export function getVoicePackStatus(): AgentTtsStatus {
  const voicePackDir = getVoicePackDir()
  const cuteCount = countPackAudioInDir(join(voicePackDir, 'cute'))
  const tsundereCount = countPackAudioInDir(join(voicePackDir, 'tsundere'))
  const voicePackFoundCount = cuteCount + tsundereCount
  const voicePackTotalExpected = getTotalExpectedVoicePackFiles('cute')

  return {
    engineAvailable: voicePackFoundCount > 0,
    voicePackDir,
    voicePackFoundCount,
    voicePackTotalExpected,
    voicePackPresets: {
      cute: cuteCount,
      tsundere: tsundereCount
    }
  }
}

/**
 * Loads an offline anime voice-pack `.mp3`/`.ogg` directly from `resources/voice/pack/`
 * (or `process.resourcesPath/voice/pack` when packaged) and returns an `ArrayBuffer` over IPC.
 */
export function loadVoicePackCue(req: AgentTtsSynthesizeRequest): AgentTtsSynthesizeResult {
  const startedAt = Date.now()
  const cueKey: VoiceCueKey = isVoiceCueKey(req?.voiceCueKey)
    ? req.voiceCueKey
    : emotionToChatVoiceCue(req?.emotion)

  const packRoot = getVoicePackDir()
  const preferredPreset = personaToVoicePackPreset(req?.persona)
  const presetsToTry: VoicePackPreset[] =
    preferredPreset === 'cute' ? ['cute'] : [preferredPreset, 'cute']

  for (const preset of presetsToTry) {
    const presetDir = join(packRoot, preset)
    const candidates = listCueFilesInPresetDir(presetDir, cueKey)
    if (candidates.length === 0) continue

    const historyKey = `${preset}:${cueKey}`
    const prevPath = lastPickedPackFile.get(historyKey)
    const pool =
      candidates.length > 1 && prevPath ? candidates.filter((p) => p !== prevPath) : candidates
    const chosen = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0]
    lastPickedPackFile.set(historyKey, chosen)

    try {
      const buf = readFileSync(chosen)
      if (buf.byteLength < MIN_PACK_AUDIO_BYTES) continue
      const arrayBuffer = new ArrayBuffer(buf.byteLength)
      new Uint8Array(arrayBuffer).set(buf)
      const ext = extname(chosen).toLowerCase()
      return {
        ok: true,
        audioBuffer: arrayBuffer,
        mimeType: ext === '.ogg' ? 'audio/ogg' : 'audio/mpeg',
        cueKey,
        preset,
        filename: basename(chosen),
        durationMs: Date.now() - startedAt
      }
    } catch {
      continue
    }
  }

  return {
    ok: false,
    skippedSilently: true,
    cueKey,
    error: `Файл озвучки для «${cueKey}» не найден в встроенном войс-паке`
  }
}
