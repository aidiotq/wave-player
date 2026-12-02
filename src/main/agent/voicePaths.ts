import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync } from 'fs'
import { join } from 'path'

export function getVoiceRootDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'voice')
    : join(app.getAppPath(), 'resources', 'voice')
}

export function getSttModelsDir(): string {
  return join(getVoiceRootDir(), 'stt')
}

/** Kept for sttEngine.ts compatibility */
export function getTtsModelsDir(): string {
  return join(getVoiceRootDir(), 'tts')
}

export function getVoicePackDir(): string {
  return join(getVoiceRootDir(), 'pack')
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

export function ensureVoicePackDir(): string {
  const dir = getVoicePackDir()
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const cuteDir = join(dir, 'cute')
    const tsundereDir = join(dir, 'tsundere')
    if (!existsSync(cuteDir)) mkdirSync(cuteDir, { recursive: true })
    if (!existsSync(tsundereDir)) mkdirSync(tsundereDir, { recursive: true })
  } catch {
    /* ignore */
  }
  return dir
}

export function isSherpaPackageResolvable(): boolean {
  try {
    require.resolve('sherpa-onnx-node')
    return true
  } catch {
    return false
  }
}

export function findFileRecursive(
  rootDir: string,
  matcher: (lowerName: string, fullPath: string) => boolean,
  depth = 0
): string {
  if (depth > 2 || !existsSync(rootDir)) return ''
  try {
    const entries = readdirSync(rootDir, { withFileTypes: true })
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
