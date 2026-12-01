import React from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const isMini = new URLSearchParams(window.location.search).get('mini') === '1'
const rootEl = document.getElementById('root')!

if (isMini) {
  document.documentElement.classList.add('mini-mode')
  document.body.classList.remove('bg-[#09090b]')
  document.body.classList.add('bg-transparent')
  void Promise.all([
    import('./MiniWidget'),
    window.api.miniGetState().catch(() => null)
  ]).then(([{ default: MiniWidget }, initialState]) => {
    createRoot(rootEl).render(
      <React.StrictMode>
        <MiniWidget initialState={initialState} />
      </React.StrictMode>
    )
  })
} else {
  void import('./App').then(({ default: App }) => {
    createRoot(rootEl).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    )
  })
}
