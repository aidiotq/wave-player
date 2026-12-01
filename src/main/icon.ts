import { app, nativeImage } from 'electron'
import { existsSync, statSync } from 'fs'
import { join, resolve } from 'path'

export const APP_USER_MODEL_ID = 'com.wave.player'

function isReadableFile(filePath: string): boolean {
  try {
    if (!existsSync(filePath)) return false
    const st = statSync(filePath)
    return st.isFile() && st.size > 0
  } catch {
    return false
  }
}

function getCandidateBases(): string[] {
  const bases: string[] = []
  if (app.isPackaged) {
    bases.push(process.resourcesPath)
  }
  try {
    bases.push(app.getAppPath())
  } catch {
    /* app may not be ready yet */
  }
  bases.push(resolve(__dirname, '../..'))
  bases.push(process.cwd())
  return [...new Set(bases)]
}

/**
 * Resolves the canonical Wave application icon path in both development and packaged builds.
 * On Windows, prioritizes the multi-resolution `.ico` (16/32/48/64/128/256) for crisp DPI scaling.
 */
export function getAppIconPath(format?: 'ico' | 'png'): string | undefined {
  const bases = getCandidateBases()
  const tryIco = format === 'ico' || (format === undefined && process.platform === 'win32')
  const tryPng = format === 'png' || format === undefined

  if (tryIco) {
    for (const base of bases) {
      const candidates = app.isPackaged
        ? [join(base, 'icon.ico'), join(base, 'build', 'icon.ico')]
        : [join(base, 'build', 'icon.ico'), join(base, 'icon.ico')]
      for (const p of candidates) {
        if (isReadableFile(p)) return p
      }
    }
  }

  if (tryPng) {
    for (const base of bases) {
      const candidates = app.isPackaged
        ? [join(base, 'icon.png'), join(base, 'resources', 'icon.png'), join(base, 'build', 'icon.png')]
        : [join(base, 'resources', 'icon.png'), join(base, 'build', 'icon.png'), join(base, 'icon.png')]
      for (const p of candidates) {
        if (isReadableFile(p)) return p
      }
    }
  }

  return undefined
}

/**
 * Loads the Wave icon as a validated Electron NativeImage.
 */
export function getAppIconImage(format?: 'ico' | 'png'): Electron.NativeImage {
  const preferred = getAppIconPath(format)
  if (preferred) {
    const img = nativeImage.createFromPath(preferred)
    if (!img.isEmpty()) return img
  }
  if (format !== 'png') {
    const fallbackPng = getAppIconPath('png')
    if (fallbackPng) {
      const img = nativeImage.createFromPath(fallbackPng)
      if (!img.isEmpty()) return img
    }
  }
  return nativeImage.createEmpty()
}

/**
 * Returns a DPI-crisp NativeImage for the system Tray.
 * On Windows, passing the native multi-size `.ico` directly avoids blurry 16x16 forced downscaling at 125%/150% DPI.
 */
export function getTrayIconImage(): Electron.NativeImage {
  if (process.platform === 'win32') {
    const ico = getAppIconImage('ico')
    if (!ico.isEmpty()) return ico
  }
  const img = getAppIconImage('png')
  if (img.isEmpty()) return img
  return img.resize({ width: 16, height: 16, quality: 'best' })
}
