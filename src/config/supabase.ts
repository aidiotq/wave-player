/**
 * Конфигурация Supabase для Wave Player.
 *
 * Укажите ваши ключи проекта Supabase либо здесь, либо в файле .env:
 *   RENDERER_VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
 *   RENDERER_VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
 *
 * Без настроенного Supabase плеер полностью продолжает работать в локальном режиме.
 */

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}

const DEFAULT_SUPABASE_URL = 'https://tbqcrrbthnggkvpbybwg.supabase.co'
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_LFfaMkUhvYgkwfBQaij3-g__RvysHD4'

function normalizeSupabaseUrl(raw: string): string {
  return raw
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '')
}

export const SUPABASE_URL: string = normalizeSupabaseUrl(
  metaEnv.RENDERER_VITE_SUPABASE_URL || metaEnv.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
)

export const SUPABASE_ANON_KEY: string =
  metaEnv.RENDERER_VITE_SUPABASE_ANON_KEY?.trim() ||
  metaEnv.VITE_SUPABASE_ANON_KEY?.trim() ||
  DEFAULT_SUPABASE_ANON_KEY

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) &&
      !SUPABASE_URL.includes('YOUR_PROJECT') &&
      !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
  )
}
