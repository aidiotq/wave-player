# Wave Electron Player — Project Rules

## Core Performance Budget (Strict)
- Idle / paused / minimized CPU usage MUST stay `< 0.5%` (target `0%` when hidden/minimized).
- NEVER leave active `requestAnimationFrame`, `setInterval`, CSS animations, or canvas loops (e.g. snowflakes) running when the window is hidden, minimized, or playback is paused. Gate all animations on `document.visibilityState === 'visible'` and window focus/show events.
- NEVER introduce heavy 3D/WebGL/Live2D engines.
- Avoid high-frequency IPC spam (throttle progress updates, never sync full playlist arrays on every tick).

## Architecture & Electron Hygiene
- Electron + React + TypeScript desktop app for Windows (`electron-builder`).
- Keep `contextIsolation: true`, `nodeIntegration: false`, clean typed preload bridges.
- Use `use context7` whenever modifying Electron APIs (`BrowserWindow`, `ipcMain`, `safeStorage`, `globalShortcut`, `Tray`) or external audio/UI libraries.
- NEVER modify or break existing Daylist logic unless explicitly requested.

## Token & Edit Discipline
- Read only the files directly related to the current task. Do not perform full-repo scans.
- Make minimal, surgical edits. Preserve existing working features and user settings.
- Always run TypeScript check (`typecheck` / `tsc --noEmit`) after changes and verify there are zero console errors.
