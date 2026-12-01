import { globalShortcut } from 'electron'
import type { AgentHotkeyStatus } from '../../shared/agent/types'
import { DEFAULT_AGENT_HOTKEY } from '../../shared/agent/types'

let registeredAccelerator: string | null = null
let lastStatus: AgentHotkeyStatus = {
  accelerator: DEFAULT_AGENT_HOTKEY,
  registered: false
}
let triggerCallback: (() => void) | null = null
let lastTriggerAt = 0
const HOTKEY_DEBOUNCE_MS = 280

const ALLOWED_MODIFIERS = new Set([
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'CommandOrControl',
  'CmdOrCtrl',
  'Alt',
  'Option',
  'AltGr',
  'Shift',
  'Super',
  'Meta'
])

/**
 * Validates and normalizes an Electron accelerator string (e.g. "Alt+Space", "Ctrl+Shift+Space").
 * Requires at least one modifier + one key to avoid hijacking plain typing keys globally.
 */
export function sanitizeHotkeyAccelerator(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_AGENT_HOTKEY
  const parts = raw
    .trim()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length < 2 || parts.length > 4) return ''

  const modifiers: string[] = []
  let key = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (i < parts.length - 1) {
      const canonical =
        part.toLowerCase() === 'ctrl' || part.toLowerCase() === 'control'
          ? 'CommandOrControl'
          : part.toLowerCase() === 'cmdorctrl' || part.toLowerCase() === 'commandorcontrol'
            ? 'CommandOrControl'
            : part.toLowerCase() === 'alt'
              ? 'Alt'
              : part.toLowerCase() === 'shift'
                ? 'Shift'
                : ALLOWED_MODIFIERS.has(part)
                  ? part
                  : ''
      if (!canonical) return ''
      if (!modifiers.includes(canonical)) modifiers.push(canonical)
    } else {
      if (!/^[A-Za-z0-9]$|^(?:Space|Tab|Enter|Escape|Backquote|Minus|Equal|F[1-9]|F1[0-2]|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete)$/i.test(part)) {
        return ''
      }
      key = part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)
    }
  }
  if (!modifiers.length || !key) return ''
  return [...modifiers, key].join('+')
}

export function unregisterAgentHotkey(): void {
  if (registeredAccelerator) {
    try {
      globalShortcut.unregister(registeredAccelerator)
    } catch {
      /* ignore */
    }
    registeredAccelerator = null
  }
}

export function registerAgentHotkey(accelerator: string, onTrigger?: () => void): AgentHotkeyStatus {
  if (onTrigger) {
    triggerCallback = onTrigger
  }
  const clean = sanitizeHotkeyAccelerator(accelerator)
  if (!clean) {
    unregisterAgentHotkey()
    lastStatus = {
      accelerator: accelerator || DEFAULT_AGENT_HOTKEY,
      registered: false,
      conflict: false,
      error: 'Укажите комбинацию с модификатором (например Alt+Space или Ctrl+Shift+Space)'
    }
    return { ...lastStatus }
  }

  // Unregister previous agent hotkey without disturbing system media keys
  unregisterAgentHotkey()

  if (!triggerCallback) {
    lastStatus = {
      accelerator: clean,
      registered: false,
      conflict: false,
      error: 'Обработчик хоткея не инициализирован'
    }
    return { ...lastStatus }
  }

  try {
    const ok = globalShortcut.register(clean, () => {
      const now = Date.now()
      if (now - lastTriggerAt < HOTKEY_DEBOUNCE_MS) return
      lastTriggerAt = now
      try {
        triggerCallback?.()
      } catch {
        /* never crash main process on shortcut callback */
      }
    })
    if (!ok || !globalShortcut.isRegistered(clean)) {
      lastStatus = {
        accelerator: clean,
        registered: false,
        conflict: true,
        error: `Сочетание «${clean}» занято другим приложением — выберите другое в настройках`
      }
      return { ...lastStatus }
    }
    registeredAccelerator = clean
    lastStatus = {
      accelerator: clean,
      registered: true,
      conflict: false
    }
    return { ...lastStatus }
  } catch (err) {
    lastStatus = {
      accelerator: clean,
      registered: false,
      conflict: true,
      error: err instanceof Error ? err.message : `Не удалось зарегистрировать «${clean}»`
    }
    return { ...lastStatus }
  }
}

export function getAgentHotkeyStatus(): AgentHotkeyStatus {
  return { ...lastStatus }
}
