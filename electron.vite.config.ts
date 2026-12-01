import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from 'tailwindcss'
import autoprefixer from 'autoprefixer'

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          scStealth: resolve('src/preload/scStealth.ts')
        }
      }
    }
  },
  renderer: {
    plugins: [react()],
    css: {
      postcss: {
        plugins: [tailwind({ config: resolve('tailwind.config.cjs') }), autoprefixer()]
      }
    },
    server: {
      host: '127.0.0.1'
    }
  }
})
