import { webFrame } from 'electron'

// Hide navigator.webdriver in both isolated preload world and page main world before anti-bot scripts execute
const patchMainWorld = `(() => {
  try {
    Object.defineProperty(Navigator.prototype, 'webdriver', {
      get: () => undefined,
      configurable: true
    });
  } catch {}
  try {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined,
      configurable: true
    });
  } catch {}
  try {
    if (!window.chrome) {
      Object.defineProperty(window, 'chrome', {
        value: { runtime: {} },
        configurable: true
      });
    }
  } catch {}
})();`

try {
  Object.defineProperty(navigator, 'webdriver', {
    get: () => undefined,
    configurable: true
  })
} catch {
  /* ignore */
}

void webFrame.executeJavaScript(patchMainWorld).catch(() => undefined)
