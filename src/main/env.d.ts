interface ImportMetaEnv {
  readonly MAIN_VITE_SPOTIFY_CLIENT_ID?: string
  readonly MAIN_VITE_YANDEX_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
