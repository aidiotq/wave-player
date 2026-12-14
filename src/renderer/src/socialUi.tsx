import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Headphones,
  ListPlus,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import type { JamPrivacy, Track } from '../../shared/types'
import { fmt } from './audio'
import { Cover, PlayingBars, SourceBadge } from './components'
import { getOfflineTrackKey, useStore } from './store'
import {
  computeTasteCompatibility,
  socialManager,
  type SharedPlaylist,
  type SharedPlaylistTrack,
  type WaveProfile
} from './supabaseSocial'

export const JAM_REACTION_EMOJIS = ['🔥', '❤️', '⚡', '😭', '🤯'] as const

export function UserAvatar({
  username,
  avatarUrl,
  size = 'md'
}: {
  username: string
  avatarUrl?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
}) {
  const dim =
    size === 'xs'
      ? 'w-5 h-5 text-[9px]'
      : size === 'sm'
        ? 'w-7 h-7 text-xs'
        : size === 'lg'
          ? 'w-11 h-11 text-base'
          : 'w-9 h-9 text-sm'
  const letter = (username || 'W').replace(/^@/, '').charAt(0).toUpperCase() || 'W'
  if (avatarUrl) {
    return <img src={avatarUrl} className={`${dim} rounded-full object-cover border border-white/15 shrink-0`} loading="lazy" decoding="async" />
  }
  return (
    <span
      className={`${dim} rounded-full bg-gradient-to-br from-[#1DB954] via-[#00F5D4] to-indigo-500 text-black font-black flex items-center justify-center shrink-0 shadow`}
    >
      {letter}
    </span>
  )
}

export function WaveAuthModal() {
  const { authModalOpen, setAuthModalOpen, social, waveSignIn, waveSignUp, waveVerifyOtp, waveResendOtp } = useStore(
    useShallow((s) => ({
      authModalOpen: s.authModalOpen,
      setAuthModalOpen: s.setAuthModalOpen,
      social: s.social,
      waveSignIn: s.waveSignIn,
      waveSignUp: s.waveSignUp,
      waveVerifyOtp: s.waveVerifyOtp,
      waveResendOtp: s.waveResendOtp
    }))
  )
  const [tab, setTab] = useState<'login' | 'register'>('login')
  const [step, setStep] = useState<'form' | 'otp'>('form')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [pendingEmail, setPendingEmail] = useState('')
  const [pendingUsername, setPendingUsername] = useState('')
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', ''])
  const [resendCooldown, setResendCooldown] = useState(0)
  const [infoMsg, setInfoMsg] = useState('')
  const [err, setErr] = useState('')
  const otpRefs = useRef<(HTMLInputElement | null)[]>([])

  // 1s resend countdown runs ONLY while modal is open on the OTP step with cooldown > 0 (0% CPU in idle)
  useEffect(() => {
    if (!authModalOpen || step !== 'otp' || resendCooldown <= 0) return
    const id = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => clearTimeout(id)
  }, [authModalOpen, step, resendCooldown])

  useEffect(() => {
    if (!authModalOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAuthModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [authModalOpen, setAuthModalOpen])

  useEffect(() => {
    if (authModalOpen && step === 'otp') {
      const id = setTimeout(() => otpRefs.current[0]?.focus(), 40)
      return () => clearTimeout(id)
    }
    return undefined
  }, [authModalOpen, step])

  const closeModal = (): void => {
    setAuthModalOpen(false)
    setStep('form')
    setErr('')
    setInfoMsg('')
    setOtpDigits(['', '', '', '', '', ''])
    setResendCooldown(0)
  }

  if (!authModalOpen) return null

  const submitForm = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setErr('')
    setInfoMsg('')
    try {
      if (tab === 'login') {
        const res = await waveSignIn(email, password)
        if (res.needsEmailConfirmation) {
          setPendingEmail(res.email)
          setPendingUsername('')
          setOtpDigits(['', '', '', '', '', ''])
          setStep('otp')
          setResendCooldown(0)
          setInfoMsg('Почта ещё не подтверждена. Введите 6-значный код из письма или запросите новый.')
          return
        }
      } else {
        const res = await waveSignUp(email, password, username)
        if (res.needsEmailConfirmation) {
          setPendingEmail(res.email)
          setPendingUsername(res.username ?? username)
          setOtpDigits(['', '', '', '', '', ''])
          setStep('otp')
          setResendCooldown(60)
          setInfoMsg('Мы отправили 6-значный код подтверждения на вашу почту.')
          return
        }
      }
      setEmail('')
      setPassword('')
      setUsername('')
      setStep('form')
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    }
  }

  const verifyCode = async (codeOverride?: string): Promise<void> => {
    const code = (codeOverride ?? otpDigits.join('')).replace(/\D/g, '').slice(0, 6)
    if (code.length !== 6) {
      setErr('Введите все 6 цифр кода из письма')
      return
    }
    setErr('')
    try {
      await waveVerifyOtp(pendingEmail, code, pendingUsername || undefined)
      setEmail('')
      setPassword('')
      setUsername('')
      setPendingEmail('')
      setPendingUsername('')
      setOtpDigits(['', '', '', '', '', ''])
      setStep('form')
      setResendCooldown(0)
      setInfoMsg('')
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    }
  }

  const handleOtpChange = (idx: number, raw: string): void => {
    setErr('')
    const digits = raw.replace(/\D/g, '')
    if (!digits) {
      setOtpDigits((prev) => {
        const next = [...prev]
        next[idx] = ''
        return next
      })
      return
    }
    if (digits.length > 1) {
      // Handle full-code paste or autofill into any cell
      const next = ['', '', '', '', '', '']
      const slice = digits.slice(0, 6)
      for (let i = 0; i < slice.length; i++) next[i] = slice[i]
      setOtpDigits(next)
      const focusIdx = Math.min(5, slice.length)
      otpRefs.current[focusIdx]?.focus()
      if (slice.length === 6) {
        void verifyCode(slice)
      }
      return
    }
    setOtpDigits((prev) => {
      const next = [...prev]
      next[idx] = digits[0]
      return next
    })
    if (idx < 5) {
      otpRefs.current[idx + 1]?.focus()
    }
  }

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      e.preventDefault()
      setOtpDigits((prev) => {
        const next = [...prev]
        next[idx - 1] = ''
        return next
      })
      otpRefs.current[idx - 1]?.focus()
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault()
      otpRefs.current[idx - 1]?.focus()
    } else if (e.key === 'ArrowRight' && idx < 5) {
      e.preventDefault()
      otpRefs.current[idx + 1]?.focus()
    }
  }

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>): void => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (!pasted) return
    e.preventDefault()
    setErr('')
    const next = ['', '', '', '', '', '']
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i]
    setOtpDigits(next)
    otpRefs.current[Math.min(5, pasted.length)]?.focus()
    if (pasted.length === 6) {
      void verifyCode(pasted)
    }
  }

  const handleResend = async (): Promise<void> => {
    if (resendCooldown > 0 || social.busy) return
    setErr('')
    setInfoMsg('')
    try {
      await waveResendOtp(pendingEmail)
      setResendCooldown(60)
      setInfoMsg('Новый 6-значный код отправлен на вашу почту.')
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
    }
  }

  return createPortal(
    <div
      onClick={closeModal}
      className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-md rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 shadow-2xl p-6 flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-white">
              {step === 'otp' ? 'Подтверждение почты' : 'Аккаунт Wave Player'}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {step === 'otp'
                ? `Введите 6-значный код, отправленный на ${pendingEmail}`
                : 'Облачная синхронизация лайков, плейлистов, моментов, сервисов и Jam. Вход добровольный.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white active:scale-95 transition-all"
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        {!social.configured && (
          <div className="rounded-xl bg-amber-400/10 border border-amber-400/30 p-3.5 text-xs text-amber-200 leading-relaxed">
            <div className="font-bold text-amber-300 mb-1">Требуется конфигурация Supabase</div>
            Укажите <code className="text-white">SUPABASE_URL</code> и{' '}
            <code className="text-white">SUPABASE_ANON_KEY</code> в{' '}
            <code className="text-white">src/config/supabase.ts</code> (или в <code className="text-white">.env</code>
            ) и выполните миграцию Supabase.
          </div>
        )}

        {step === 'otp' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void verifyCode()
            }}
            className="flex flex-col gap-3.5"
          >
            {infoMsg && (
              <div className="rounded-xl bg-[#00F5D4]/10 border border-[#00F5D4]/30 px-3.5 py-2.5 text-xs text-[#9efcf0]">
                {infoMsg}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-2">
                6-значный код из письма (можно вставить целиком)
              </label>
              <div className="grid grid-cols-6 gap-2" data-testid="otp-inputs">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    value={digit}
                    aria-label={`Цифра ${idx + 1}`}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    onPaste={handleOtpPaste}
                    className="h-12 w-full text-center text-lg font-extrabold tracking-widest bg-black/50 border border-white/15 focus:border-[#00F5D4] rounded-xl text-white outline-none transition-colors"
                  />
                ))}
              </div>
            </div>

            {err && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                {err}
              </div>
            )}

            <button
              type="submit"
              disabled={social.busy || otpDigits.join('').length !== 6}
              className="mt-1 w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-sm hover:brightness-110 disabled:opacity-45 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg"
            >
              {social.busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              Подтвердить код
            </button>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep('form')
                  setErr('')
                  setInfoMsg('')
                }}
                className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 transition-colors"
              >
                <ArrowLeft size={13} /> Изменить email
              </button>
              <button
                type="button"
                disabled={resendCooldown > 0 || social.busy}
                onClick={() => void handleResend()}
                className="text-xs font-semibold text-[#00F5D4] hover:brightness-110 disabled:text-zinc-500 disabled:cursor-not-allowed transition-colors"
              >
                {resendCooldown > 0
                  ? `Отправить повторно (${resendCooldown} с)`
                  : 'Отправить код повторно'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex p-1 rounded-xl bg-black/45 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setTab('login')
                  setErr('')
                }}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
                  tab === 'login' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Вход
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register')
                  setErr('')
                }}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
                  tab === 'register' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Регистрация
              </button>
            </div>

            <form onSubmit={(e) => void submitForm(e)} className="flex flex-col gap-3">
              {tab === 'register' && (
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                    Уникальный @username (латиница, цифры, _)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-xs font-bold text-[#00F5D4]">@</span>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24))}
                      placeholder="wave_lover"
                      className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl pl-7 pr-3.5 py-2 text-sm text-white placeholder:text-zinc-500 outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Email</label>
                <div className="relative">
                  <Mail size={14} className="absolute left-3.5 top-3 text-zinc-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl pl-9 pr-3.5 py-2 text-sm text-white placeholder:text-zinc-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Пароль</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Минимум 6 символов"
                  className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 outline-none"
                />
              </div>

              {err && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                  {err}
                </div>
              )}

              <button
                type="submit"
                disabled={social.busy || !social.configured}
                className="mt-1 w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-sm hover:brightness-110 disabled:opacity-45 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg"
              >
                {social.busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
                {tab === 'login' ? 'Войти в аккаунт' : 'Создать аккаунт'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}

export function ServiceUnlockModal() {
  const { unlockModalOpen, setUnlockModalOpen, setAuthModalOpen, social, refreshWaveProfile, notify } = useStore(
    useShallow((s) => ({
      unlockModalOpen: s.unlockModalOpen,
      setUnlockModalOpen: s.setUnlockModalOpen,
      setAuthModalOpen: s.setAuthModalOpen,
      social: s.social,
      refreshWaveProfile: s.refreshWaveProfile,
      notify: s.notify
    }))
  )
  const [checking, setChecking] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')

  useEffect(() => {
    if (!unlockModalOpen) {
      setStatusMsg('')
      return
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !useStore.getState().authModalOpen) setUnlockModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [unlockModalOpen, setUnlockModalOpen])

  if (!unlockModalOpen) return null

  const hasAccount = Boolean(social.userId && social.profile)
  const isSubscribed = Boolean(social.profile?.tgSubscribed)
  const botStartUrl = social.userId
    ? `https://t.me/wavesecur_bot?start=${encodeURIComponent(social.userId)}`
    : 'https://t.me/wavesecur_bot'

  const handleManualCheck = async (): Promise<void> => {
    if (checking) return
    if (!hasAccount) {
      setStatusMsg('Сначала войдите в аккаунт Wave Player на Шаге 1.')
      return
    }
    setChecking(true)
    setStatusMsg('')
    try {
      const ok = await refreshWaveProfile()
      if (ok) {
        setUnlockModalOpen(false)
      } else {
        setStatusMsg('Подписка пока не подтверждена. Подпишитесь на @aidiotq и нажмите Start в боте @wavesecur_bot.')
        notify('Подписка на @aidiotq пока не подтверждена')
      }
    } catch {
      setStatusMsg('Не удалось проверить статус — проверьте подключение к интернету.')
    } finally {
      setChecking(false)
    }
  }

  return createPortal(
    <div
      onClick={() => setUnlockModalOpen(false)}
      className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wave-glass-modal w-full max-w-lg rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.75)] p-6 flex flex-col gap-5 relative overflow-hidden"
      >
        <div className="pointer-events-none absolute -top-24 -right-24 w-60 h-60 rounded-full bg-[#00F5D4]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 w-56 h-56 rounded-full bg-[#1DB954]/15 blur-3xl" />

        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                hasAccount && isSubscribed
                  ? 'bg-accent/20 text-accent border-accent/40'
                  : 'bg-[#00F5D4]/15 text-[#00F5D4] border-[#00F5D4]/35'
              }`}
            >
              {hasAccount && isSubscribed ? <ShieldCheck size={22} /> : <Lock size={20} />}
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-white leading-tight">Разблокировать доступ к сервисам</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Подключение Spotify, Яндекс Музыки и SoundCloud доступно подписчикам канала{' '}
                <span className="text-[#00F5D4] font-semibold">@aidiotq</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setUnlockModalOpen(false)}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white active:scale-95 transition-all shrink-0"
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        {/* Step 1: Wave Player Account */}
        <div
          className={`relative z-10 rounded-2xl p-4 border flex flex-col gap-3 transition-colors ${
            hasAccount
              ? 'bg-accent/10 border-accent/35'
              : 'bg-black/45 border-white/10'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {hasAccount ? (
                <CheckCircle2 size={20} className="text-accent shrink-0" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-white/10 border border-white/15 text-xs font-black text-white flex items-center justify-center shrink-0">
                  1
                </span>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">Шаг 1 — Аккаунт Wave Player</div>
                <div className="text-xs text-zinc-400 truncate">
                  {hasAccount
                    ? `Вы вошли как @${social.profile?.username}`
                    : 'Войдите или создайте аккаунт Wave Cloud для привязки подписки'}
                </div>
              </div>
            </div>
            {hasAccount ? (
              <span className="px-2.5 py-1 rounded-full bg-accent/20 text-accent border border-accent/30 text-[11px] font-bold shrink-0">
                Готово
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5 shrink-0 shadow"
              >
                <LogIn size={14} /> Войти / Зарегистрироваться
              </button>
            )}
          </div>
        </div>

        {/* Step 2: Telegram Channel @aidiotq Subscription */}
        <div
          className={`relative z-10 rounded-2xl p-4 border flex flex-col gap-3 transition-colors ${
            isSubscribed
              ? 'bg-accent/10 border-accent/35'
              : hasAccount
                ? 'bg-black/45 border-[#00F5D4]/30'
                : 'bg-black/30 border-white/10 opacity-70'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {isSubscribed ? (
                <CheckCircle2 size={20} className="text-accent shrink-0" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#00F5D4]/20 border border-[#00F5D4]/40 text-xs font-black text-[#00F5D4] flex items-center justify-center shrink-0">
                  2
                </span>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">Шаг 2 — Подписка на ТГК @aidiotq</div>
                <div className="text-xs text-zinc-400">
                  {isSubscribed
                    ? 'Подписка подтверждена — все музыкальные сервисы разблокированы!'
                    : 'Подпишитесь на канал и нажмите «Запустить» (Start) в боте @wavesecur_bot'}
                </div>
              </div>
            </div>
            {isSubscribed && (
              <span className="px-2.5 py-1 rounded-full bg-accent/20 text-accent border border-accent/30 text-[11px] font-bold shrink-0">
                Подтверждено
              </span>
            )}
          </div>

          {!isSubscribed && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void window.api.openExternal('https://t.me/aidiotq')}
                className="py-2.5 px-3.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition-all"
              >
                <Send size={14} /> 1. Подписаться на канал <ExternalLink size={12} className="opacity-75" />
              </button>
              <button
                type="button"
                disabled={!hasAccount}
                onClick={() => void window.api.openExternal(botStartUrl)}
                className="py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] hover:brightness-110 disabled:opacity-40 text-black font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md"
                title={hasAccount ? 'Открыть @wavesecur_bot с вашим Wave Player ID' : 'Сначала выполните Шаг 1'}
              >
                <ShieldCheck size={14} /> 2. Подтвердить через бота <ExternalLink size={12} />
              </button>
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="relative z-10 rounded-xl bg-amber-400/10 border border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
            {statusMsg}
          </div>
        )}

        <div className="relative z-10 flex items-center justify-between gap-3 pt-1 flex-wrap">
          <span className="text-[11px] text-zinc-400">
            После подтверждения в боте доступ откроется автоматически (Realtime).
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {hasAccount && isSubscribed ? (
              <button
                type="button"
                onClick={() => setUnlockModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-accent text-black font-bold text-xs active:scale-95 transition-all"
              >
                Готово
              </button>
            ) : (
              <button
                type="button"
                disabled={checking || !hasAccount}
                onClick={() => void handleManualCheck()}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 border border-white/15 text-white font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition-all"
              >
                {checking ? <Loader2 size={13} className="animate-spin text-[#00F5D4]" /> : <RefreshCw size={13} />}
                Проверить статус
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export function FriendsDrawer() {
  const {
    friendsOpen,
    toggleFriendsDrawer,
    setAuthModalOpen,
    social,
    waveSignOut,
    updateWaveProfile,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    requestJoinFriendJam,
    kickCloudJamGuest,
    closeCloudJam,
    leaveCloudJam,
    setJamAllowGuestQueue,
    suggestTrackToJamQueue,
    sendJamReaction,
    startFriendBlend,
    notify
  } = useStore(
    useShallow((s) => ({
      friendsOpen: s.friendsOpen,
      toggleFriendsDrawer: s.toggleFriendsDrawer,
      setAuthModalOpen: s.setAuthModalOpen,
      social: s.social,
      waveSignOut: s.waveSignOut,
      updateWaveProfile: s.updateWaveProfile,
      sendFriendRequest: s.sendFriendRequest,
      acceptFriendRequest: s.acceptFriendRequest,
      removeFriendship: s.removeFriendship,
      requestJoinFriendJam: s.requestJoinFriendJam,
      kickCloudJamGuest: s.kickCloudJamGuest,
      closeCloudJam: s.closeCloudJam,
      leaveCloudJam: s.leaveCloudJam,
      setJamAllowGuestQueue: s.setJamAllowGuestQueue,
      suggestTrackToJamQueue: s.suggestTrackToJamQueue,
      sendJamReaction: s.sendJamReaction,
      startFriendBlend: s.startFriendBlend,
      notify: s.notify
    }))
  )

  useEffect(() => {
    if (!friendsOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !useStore.getState().authModalOpen && !useStore.getState().unlockModalOpen) {
        toggleFriendsDrawer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [friendsOpen, toggleFriendsDrawer])

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<WaveProfile[]>([])
  const [searching, setSearching] = useState(false)
  const [queueSearchOpen, setQueueSearchOpen] = useState(false)
  const [queueQuery, setQueueQuery] = useState('')
  const [queueResults, setQueueResults] = useState<Track[]>([])
  const [queueSearching, setQueueSearching] = useState(false)

  useEffect(() => {
    if (!queueSearchOpen || queueQuery.trim().length < 2) {
      setQueueResults([])
      setQueueSearching(false)
      return
    }
    let alive = true
    setQueueSearching(true)
    const id = setTimeout(() => {
      void window.api
        .search(queueQuery.trim())
        .then((r) => {
          if (alive) setQueueResults([...r.deezer.slice(0, 5), ...r.youtube.slice(0, 3)])
        })
        .catch(() => {
          if (alive) setQueueResults([])
        })
        .finally(() => {
          if (alive) setQueueSearching(false)
        })
    }, 420)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [queueQuery, queueSearchOpen])

  useEffect(() => {
    if (!friendsOpen || !social.userId) return
    const q = searchQuery.trim().replace(/^@+/, '')
    if (q.length < 2) {
      setSearchResults([])
      setSearching(false)
      return
    }
    let alive = true
    setSearching(true)
    const id = setTimeout(() => {
      void socialManager
        .searchUsers(q)
        .then((list) => {
          if (alive) setSearchResults(list)
        })
        .catch(() => {
          if (alive) setSearchResults([])
        })
        .finally(() => {
          if (alive) setSearching(false)
        })
    }, 350)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [searchQuery, friendsOpen, social.userId])

  if (!friendsOpen) return null

  const friendIds = new Set(social.friends.map((f) => f.profile.id))
  const outgoingIds = new Set(social.outgoingRequests.map((f) => f.profile.id))
  const incomingIds = new Set(social.incomingRequests.map((f) => f.profile.id))

  const sortedFriends = [...social.friends].sort((a, b) => {
    const aOn = social.onlineMap[a.profile.id] ? 1 : 0
    const bOn = social.onlineMap[b.profile.id] ? 1 : 0
    if (aOn !== bOn) return bOn - aOn
    return a.profile.username.localeCompare(b.profile.username)
  })

  const privacyOptions: { id: JamPrivacy; label: string; icon: typeof ShieldCheck }[] = [
    { id: 'ask', label: 'По запросу', icon: ShieldCheck },
    { id: 'open', label: 'Открыт', icon: Unlock },
    { id: 'closed', label: 'Закрыт', icon: Lock }
  ]

  const changePrivacy = async (jamPrivacy: JamPrivacy): Promise<void> => {
    try {
      await updateWaveProfile({ jamPrivacy })
      notify(
        jamPrivacy === 'ask'
          ? 'Джем: подключение только с вашего одобрения'
          : jamPrivacy === 'open'
            ? 'Джем: друзья могут подключаться сразу'
            : 'Джем закрыт для подключений'
      )
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Не удалось обновить приватность')
    }
  }

  return (
    <aside className="wave-glass-modal fixed top-14 bottom-[96px] right-3 z-40 w-[370px] max-w-[92vw] rounded-2xl bg-zinc-950/92 backdrop-blur-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden">
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 flex items-center justify-center shrink-0">
            <Users size={16} />
          </span>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white">Друзья и живой статус</div>
            <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
              {social.profile ? (
                <>
                  <span>@{social.profile.username}</span>
                  {social.emailConfirmed && (
                    <span
                      className="inline-flex items-center gap-0.5 text-emerald-400 font-semibold"
                      title="Email подтверждён"
                    >
                      <CheckCircle2 size={11} />
                    </span>
                  )}
                  <span>· Realtime Presence</span>
                </>
              ) : (
                'Облачный профиль Wave Player'
              )}
            </div>
          </div>
        </div>
        <button
          onClick={toggleFriendsDrawer}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
          title="Закрыть панель друзей"
        >
          <X size={16} />
        </button>
      </div>

      {!social.profile ? (
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center gap-3.5">
          <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#1DB954]/20 to-[#00F5D4]/20 border border-[#00F5D4]/30 flex items-center justify-center text-[#00F5D4]">
            <Users size={28} />
          </span>
          <div>
            <div className="font-bold text-base text-white">Добавляйте друзей и слушайте вместе</div>
            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
              Войдите в аккаунт Wave Player, чтобы видеть, какую музыку слушают друзья в реальном времени, подключаться к их джемам и синхронизировать сервисы и закладки между устройствами.
            </p>
          </div>
          <button
            onClick={() => setAuthModalOpen(true)}
            className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all shadow-lg flex items-center gap-2"
          >
            <LogIn size={14} /> Войти / Регистрация
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          {/* Jam Privacy control */}
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Доступ к моему джему
              </span>
              <button
                onClick={() => void waveSignOut()}
                className="text-[11px] text-zinc-400 hover:text-rose-300 flex items-center gap-1"
                title="Выйти из аккаунта Wave Player"
              >
                <LogOut size={11} /> Выйти
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1 bg-black/45 border border-white/10 rounded-xl p-1">
              {privacyOptions.map(({ id, label, icon: Icon }) => {
                const active = social.profile?.jamPrivacy === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void changePrivacy(id)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95 transition-all ${
                      active
                        ? id === 'closed'
                          ? 'bg-rose-500/80 text-white'
                          : 'bg-[#00F5D4] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon size={11} /> {label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Active Cloud Jam Banner (Host or Guest) */}
          {social.cloudJam.role === 'host' && (
            <div className="rounded-xl bg-gradient-to-br from-[#1DB954]/15 to-[#00F5D4]/10 border border-[#00F5D4]/35 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#00F5D4]">
                  <Radio size={14} className="animate-pulse" />
                  Ваш джем активен ({social.cloudJam.guests.length})
                </div>
                <button
                  onClick={() => void closeCloudJam()}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold active:scale-95 transition-all"
                >
                  Закрыть джем
                </button>
              </div>
              {social.cloudJam.guests.length === 0 ? (
                <div className="text-[11px] text-zinc-400">Все гости отключились.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {social.cloudJam.guests.map((g) => (
                    <div
                      key={g.userId}
                      className="flex items-center justify-between gap-2 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UserAvatar username={g.username} avatarUrl={g.avatarUrl} size="sm" />
                        <span className="text-xs font-semibold text-white truncate">@{g.username}</span>
                      </div>
                      <button
                        onClick={() => void kickCloudJamGuest(g.userId)}
                        className="px-2 py-1 rounded-md bg-white/10 hover:bg-rose-500/25 text-zinc-300 hover:text-rose-200 text-[10px] font-bold flex items-center gap-1 active:scale-95 transition-all shrink-0"
                        title="Отключить гостя от джема"
                      >
                        <UserMinus size={11} /> Отключить
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10 cursor-pointer">
                <span className="text-[11px] text-zinc-300 font-medium">Разрешить гостям добавлять треки</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={social.cloudJam.allowGuestQueue}
                  onClick={() => setJamAllowGuestQueue(!social.cloudJam.allowGuestQueue)}
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                    social.cloudJam.allowGuestQueue ? 'bg-accent' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      social.cloudJam.allowGuestQueue ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
              <div className="flex items-center justify-between gap-1 pt-1">
                {JAM_REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => sendJamReaction(em)}
                    className="flex-1 py-1 rounded-lg bg-black/35 hover:bg-white/15 border border-white/10 text-base active:scale-90 transition-all"
                    title={`Отправить реакцию ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {social.cloudJam.role === 'guest' && (
            <div className="rounded-xl bg-gradient-to-br from-[#00F5D4]/15 to-indigo-500/15 border border-[#00F5D4]/35 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#00F5D4]">
                  <Headphones size={14} /> В джеме у @{social.cloudJam.hostUsername}
                </div>
                <button
                  onClick={() => void leaveCloudJam()}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold active:scale-95 transition-all"
                >
                  Выйти
                </button>
              </div>
              {social.cloudJam.lastSyncLabel && (
                <div className="text-[11px] text-zinc-300 truncate">
                  Синхронизация: <span className="text-white font-semibold">{social.cloudJam.lastSyncLabel}</span>
                </div>
              )}

              {/* Quick Emoji Reactions */}
              <div className="flex items-center justify-between gap-1">
                {JAM_REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => sendJamReaction(em)}
                    className="flex-1 py-1 rounded-lg bg-black/35 hover:bg-white/15 border border-white/10 text-base active:scale-90 transition-all"
                    title={`Отправить реакцию ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>

              {/* Suggest Track to Host Queue */}
              {social.cloudJam.allowGuestQueue ? (
                <div className="flex flex-col gap-2 pt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setQueueSearchOpen((v) => !v)}
                    className="w-full py-1.5 px-3 rounded-xl bg-white/10 hover:bg-[#00F5D4] hover:text-black text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  >
                    <ListPlus size={14} /> Предложить трек в очередь
                  </button>
                  {queueSearchOpen && (
                    <div className="flex flex-col gap-1.5">
                      <input
                        autoFocus
                        type="text"
                        value={queueQuery}
                        onChange={(e) => setQueueQuery(e.target.value)}
                        placeholder="Название трека или артист…"
                        className="w-full bg-black/50 border border-white/15 focus:border-[#00F5D4]/60 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none"
                      />
                      {queueSearching && (
                        <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 px-1">
                          <Loader2 size={11} className="animate-spin text-[#00F5D4]" /> Ищу треки…
                        </div>
                      )}
                      {queueResults.length > 0 && (
                        <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
                          {queueResults.map((tr) => (
                            <button
                              key={tr.id}
                              type="button"
                              onClick={() => {
                                void suggestTrackToJamQueue(tr)
                                setQueueQuery('')
                                setQueueResults([])
                                setQueueSearchOpen(false)
                              }}
                              className="w-full text-left rounded-lg bg-black/40 hover:bg-white/10 p-1.5 flex items-center gap-2 transition-colors"
                            >
                              <Cover src={tr.cover} className="w-7 h-7 rounded shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-white truncate">{tr.title}</div>
                                <div className="text-[10px] text-zinc-400 truncate">{tr.artist}</div>
                              </div>
                              <Plus size={13} className="text-[#00F5D4] shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[10.5px] text-zinc-400">Хост отключил добавление треков гостями</div>
              )}
            </div>
          )}

          {/* Find Friends by @username */}
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск пользователей по @username…"
                className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl pl-8 pr-8 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2 text-zinc-400 hover:text-white"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {searching && (
              <div className="text-xs text-zinc-400 flex items-center gap-1.5 px-1">
                <Loader2 size={12} className="animate-spin text-[#00F5D4]" /> Ищу пользователей…
              </div>
            )}

            {!searching && searchQuery.trim().replace(/^@+/, '').length >= 2 && (
              <div className="flex flex-col gap-1.5">
                {searchResults.length === 0 ? (
                  <div className="text-xs text-zinc-500 px-1">Пользователи не найдены</div>
                ) : (
                  searchResults.map((u) => {
                    const isFriend = friendIds.has(u.id)
                    const isOut = outgoingIds.has(u.id)
                    const isIn = incomingIds.has(u.id)
                    return (
                      <div
                        key={u.id}
                        className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar username={u.username} avatarUrl={u.avatarUrl} size="sm" />
                          <span className="text-xs font-semibold text-white truncate">@{u.username}</span>
                        </div>
                        {isFriend ? (
                          <span className="text-[11px] text-accent font-semibold flex items-center gap-1">
                            <UserCheck size={12} /> Друг
                          </span>
                        ) : isOut ? (
                          <span className="text-[11px] text-zinc-400">Заявка отправлена</span>
                        ) : (
                          <button
                            onClick={() =>
                              void sendFriendRequest(u.id).catch((e) =>
                                notify(e instanceof Error ? e.message : 'Ошибка отправки заявки')
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#00F5D4]/15 hover:bg-[#00F5D4] text-[#00F5D4] hover:text-black border border-[#00F5D4]/30 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shrink-0"
                          >
                            <UserPlus size={12} /> {isIn ? 'Принять' : 'Добавить'}
                          </button>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </div>

          {/* Incoming Friend Requests */}
          {social.incomingRequests.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Входящие заявки ({social.incomingRequests.length})
              </div>
              {social.incomingRequests.map((req) => (
                <div
                  key={req.friendshipId}
                  className="rounded-xl bg-amber-400/10 border border-amber-400/25 p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar username={req.profile.username} avatarUrl={req.profile.avatarUrl} size="sm" />
                    <span className="text-xs font-bold text-white truncate">@{req.profile.username}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void acceptFriendRequest(req.friendshipId)}
                      className="px-2.5 py-1 rounded-lg bg-accent text-black text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all"
                    >
                      <Check size={12} /> Принять
                    </button>
                    <button
                      onClick={() => void removeFriendship(req.friendshipId)}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/25 text-zinc-300 hover:text-rose-200 active:scale-95 transition-all"
                      title="Отклонить"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Friends List + Realtime Presence */}
          <div className="flex flex-col gap-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Друзья ({sortedFriends.length})
            </div>
            {sortedFriends.length === 0 ? (
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 text-xs text-zinc-400 text-center">
                Список друзей пока пуст — найдите друзей по <span className="text-white font-semibold">@username</span>{' '}
                выше.
              </div>
            ) : (
              sortedFriends.map((f) => {
                const live = social.onlineMap[f.profile.id]
                const isOnline = Boolean(live)
                const liveTrack = live?.track ?? null
                const isListening = Boolean(live && liveTrack && live.playing)
                const privacy = live?.jamPrivacy ?? f.profile.jamPrivacy
                const isPendingThis = social.cloudJam.pendingHostId === f.profile.id
                const isInThisJam = social.cloudJam.role === 'guest' && social.cloudJam.hostId === f.profile.id
                const compat = computeTasteCompatibility(social.myTaste, social.friendTasteMap[f.profile.id])

                return (
                  <div
                    key={f.friendshipId}
                    className="group rounded-xl bg-white/[0.04] hover:bg-white/[0.06] border border-white/10 p-3 flex flex-col gap-2.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <UserAvatar username={f.profile.username} avatarUrl={f.profile.avatarUrl} size="md" />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-zinc-950 ${
                              isOnline ? 'bg-[#1ED760] shadow-[0_0_8px_#1ED760]' : 'bg-zinc-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-bold text-white truncate">@{f.profile.username}</span>
                            {compat && (
                              <span
                                title={
                                  compat.sharedArtists.length
                                    ? `Общие артисты: ${compat.sharedArtists.join(', ')}`
                                    : 'Совпадение по артистам и жанрам'
                                }
                                className="px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#1DB954]/20 to-[#00F5D4]/20 text-[#00F5D4] border border-[#00F5D4]/30 text-[10px] font-bold shrink-0"
                              >
                                Совпадение: {compat.percent}%
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {isListening ? 'Слушает музыку' : isOnline ? 'В сети' : 'Не в сети'}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => void removeFriendship(f.friendshipId)}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-all"
                        title="Удалить из друзей"
                      >
                        <UserMinus size={13} />
                      </button>
                    </div>

                    {liveTrack && isOnline && (
                      <div className="rounded-xl bg-black/40 border border-white/10 p-2 flex items-center gap-2.5">
                        <Cover src={liveTrack.cover} className="w-10 h-10 rounded-lg shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{liveTrack.title}</div>
                          <div className="text-[11px] text-zinc-400 truncate">{liveTrack.artist}</div>
                        </div>
                        <PlayingBars playing={Boolean(live?.playing)} />
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void startFriendBlend(f.profile)}
                        className="flex-1 py-1.5 px-2.5 rounded-xl bg-white/10 hover:bg-gradient-to-r hover:from-indigo-500/35 hover:to-[#00F5D4]/30 text-white border border-white/10 hover:border-[#00F5D4]/40 text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                        title="Запустить «Мою волну» в режиме Blend 50/50 с приоритетом общих артистов"
                      >
                        <Sparkles size={12} className="text-[#00F5D4]" /> Общий микс (Blend)
                      </button>

                      {isOnline && liveTrack && privacy !== 'closed' && (
                        <button
                          type="button"
                          disabled={isPendingThis || isInThisJam}
                          onClick={() => void requestJoinFriendJam(f.profile)}
                          className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                            isInThisJam
                              ? 'bg-accent/20 text-accent border border-accent/30'
                              : 'bg-gradient-to-r from-[#1DB954]/20 to-[#00F5D4]/20 hover:from-[#1DB954]/35 hover:to-[#00F5D4]/35 text-[#00F5D4] border border-[#00F5D4]/35'
                          }`}
                        >
                          {isPendingThis ? (
                            <>
                              <Loader2 size={12} className="animate-spin" /> Ожидание…
                            </>
                          ) : isInThisJam ? (
                            <>
                              <Check size={12} /> В джеме
                            </>
                          ) : (
                            <>
                              <Headphones size={12} /> В джем
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </aside>
  )
}

export function JamRequestsToast() {
  const { social, approveJamRequest, declineJamRequest } = useStore(
    useShallow((s) => ({
      social: s.social,
      approveJamRequest: s.approveJamRequest,
      declineJamRequest: s.declineJamRequest
    }))
  )
  if (!social.incomingJamRequests.length) return null

  return (
    <div className="fixed top-12 right-4 z-50 flex flex-col gap-2.5 w-[350px] max-w-[92vw]">
      {social.incomingJamRequests.map((req) => (
        <div
          key={req.requestId}
          className="wave-glass-modal rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-[#00F5D4]/45 shadow-[0_12px_40px_rgba(0,0,0,0.6)] p-4 flex flex-col gap-3"
        >
          <div className="flex items-center gap-3">
            <UserAvatar username={req.guestUsername} avatarUrl={req.guestAvatar} size="md" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5D4]">Запрос в джем</div>
              <div className="text-xs font-bold text-white leading-snug">
                @{req.guestUsername} хочет подключиться к твоему джему
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void approveJamRequest(req)}
              className="flex-1 py-2 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-1.5"
            >
              <Check size={14} /> Принять
            </button>
            <button
              onClick={() => void declineJamRequest(req)}
              className="flex-1 py-2 rounded-xl bg-white/10 hover:bg-rose-500/25 text-zinc-200 hover:text-rose-200 font-bold text-xs active:scale-95 transition-all flex items-center justify-center gap-1.5"
            >
              <X size={14} /> Отклонить
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

export function SharedPlaylistsSection() {
  const {
    social,
    current,
    offlineKeys,
    downloadProgress,
    setAuthModalOpen,
    createSharedPlaylist,
    deleteSharedPlaylist,
    addTrackToSharedPlaylist,
    removeTrackFromSharedPlaylist,
    playSharedPlaylist,
    downloadSharedPlaylistOffline,
    cancelDownloadPlaylist,
    download,
    notify
  } = useStore(
    useShallow((s) => ({
      social: s.social,
      current: s.current,
      offlineKeys: s.offlineKeys,
      downloadProgress: s.downloadProgress,
      setAuthModalOpen: s.setAuthModalOpen,
      createSharedPlaylist: s.createSharedPlaylist,
      deleteSharedPlaylist: s.deleteSharedPlaylist,
      addTrackToSharedPlaylist: s.addTrackToSharedPlaylist,
      removeTrackFromSharedPlaylist: s.removeTrackFromSharedPlaylist,
      playSharedPlaylist: s.playSharedPlaylist,
      downloadSharedPlaylistOffline: s.downloadSharedPlaylistOffline,
      cancelDownloadPlaylist: s.cancelDownloadPlaylist,
      download: s.download,
      notify: s.notify
    }))
  )
  const [downloadingRowId, setDownloadingRowId] = useState<string | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [selectedFriends, setSelectedFriends] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState(false)

  const [openPl, setOpenPl] = useState<SharedPlaylist | null>(null)
  const [tracks, setTracks] = useState<SharedPlaylistTrack[]>([])
  const [loadingTracks, setLoadingTracks] = useState(false)

  const [addSearch, setAddSearch] = useState('')
  const [addResults, setAddResults] = useState<Track[]>([])
  const [addSearching, setAddSearching] = useState(false)

  useEffect(() => {
    if (!openPl) return
    let alive = true
    setLoadingTracks(true)
    void socialManager
      .fetchSharedPlaylistTracks(openPl.id)
      .then((list) => {
        if (alive) setTracks(list)
      })
      .finally(() => {
        if (alive) setLoadingTracks(false)
      })
    const unsub = socialManager.subscribeSharedPlaylistTracks(openPl.id, (list) => {
      if (alive) setTracks(list)
    })
    return () => {
      alive = false
      unsub()
    }
  }, [openPl?.id])

  useEffect(() => {
    if (!openPl || addSearch.trim().length < 2) {
      setAddResults([])
      setAddSearching(false)
      return
    }
    let alive = true
    setAddSearching(true)
    const id = setTimeout(() => {
      void window.api
        .search(addSearch.trim())
        .then((r) => {
          if (alive) setAddResults([...r.deezer.slice(0, 6), ...r.youtube.slice(0, 4)])
        })
        .catch(() => {
          if (alive) setAddResults([])
        })
        .finally(() => {
          if (alive) setAddSearching(false)
        })
    }, 420)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [addSearch, openPl?.id])

  useEffect(() => {
    if (!createOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCreateOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [createOpen])

  if (!social.profile) {
    return (
      <div className="rounded-2xl bg-zinc-900/50 backdrop-blur-xl border border-white/10 p-6 flex flex-col items-start gap-3">
        <div className="font-bold text-base text-white">Кросс-платформенные совместные плейлисты</div>
        <p className="text-xs text-zinc-400 max-w-xl leading-relaxed">
          Войдите в аккаунт Wave Player, чтобы создавать общие плейлисты с друзьями. Каждый может добавлять треки из
          Spotify, Яндекс Музыки, SoundCloud или поиска — у всех участников треки появляются в реальном времени и
          воспроизводятся через их доступный аудиодвижок.
        </p>
        <button
          onClick={() => setAuthModalOpen(true)}
          className="px-4 py-2 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs active:scale-95 transition-all flex items-center gap-1.5"
        >
          <LogIn size={14} /> Войти в Wave аккаунт
        </button>
      </div>
    )
  }

  const toggleFriend = (id: string): void => {
    setSelectedFriends((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const submitCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newTitle.trim() || creating) return
    setCreating(true)
    try {
      const created = await createSharedPlaylist(newTitle.trim(), [...selectedFriends])
      setNewTitle('')
      setSelectedFriends(new Set())
      setCreateOpen(false)
      if (created) setOpenPl(created)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка создания плейлиста')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-xs text-zinc-400">
          Новые треки появляются у всех участников мгновенно (Supabase Realtime) и воспроизводятся через ваш аудиодвижок.
        </div>
        <button
          onClick={() => setCreateOpen(true)}
          className="px-4 py-2 rounded-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5 shadow-md shrink-0"
        >
          <Plus size={14} strokeWidth={2.5} /> Создать общий плейлист
        </button>
      </div>

      {social.sharedPlaylists.length === 0 ? (
        <div className="rounded-2xl bg-zinc-900/45 border border-white/10 p-6 text-sm text-zinc-400">
          Совместных плейлистов пока нет. Нажмите «Создать общий плейлист» и выберите друзей!
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4">
          {social.sharedPlaylists.map((pl) => {
            const active = openPl?.id === pl.id
            return (
              <div
                key={pl.id}
                onClick={() => setOpenPl(pl)}
                className={`group cursor-pointer rounded-2xl bg-zinc-900/55 hover:bg-zinc-800/65 backdrop-blur-xl border p-3.5 transition-all flex flex-col gap-2.5 shadow-lg ${
                  active ? 'border-[#00F5D4]/60 shadow-[0_0_20px_rgba(0,245,212,0.18)]' : 'border-white/10'
                }`}
              >
                <div className="relative">
                  {pl.coverUrl ? (
                    <Cover src={pl.coverUrl} className="w-full aspect-square rounded-xl shadow-md" />
                  ) : (
                    <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-indigo-500/40 via-zinc-900 to-[#00F5D4]/30 border border-white/10 flex items-center justify-center">
                      <Users size={38} className="text-[#00F5D4]" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm text-white truncate">{pl.title}</div>
                  <div className="text-xs text-zinc-400 mt-0.5">{pl.trackCount} треков</div>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <div className="flex items-center -space-x-1.5">
                    {pl.members.slice(0, 5).map((m) => (
                      <div key={m.userId} title={`@${m.username}`}>
                        <UserAvatar username={m.username} avatarUrl={m.avatarUrl} size="xs" />
                      </div>
                    ))}
                  </div>
                  <span className="text-[10px] text-[#00F5D4] font-semibold">Общий · {pl.members.length}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {openPl && (
        <div className="rounded-2xl bg-zinc-900/55 backdrop-blur-xl border border-white/15 p-5 flex flex-col gap-4 shadow-xl">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-2xl font-bold text-white">{openPl.title}</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#00F5D4]/15 text-[#00F5D4] border border-[#00F5D4]/30 text-[11px] font-bold">
                  Совместный · Live
                </span>
              </div>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {openPl.members.map((m) => (
                  <span
                    key={m.userId}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-zinc-200"
                  >
                    <UserAvatar username={m.username} avatarUrl={m.avatarUrl} size="xs" />@{m.username}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {tracks.length > 0 && (
                <>
                  <button
                    onClick={() => void playSharedPlaylist(tracks, 0)}
                    className="bg-accent text-black font-bold text-xs rounded-full px-4 py-2 flex items-center gap-1.5 hover:scale-105 active:scale-95 transition-all"
                  >
                    <Play size={13} className="fill-black" /> Играть все
                  </button>
                  <button
                    disabled={Boolean(downloadProgress && !downloadProgress.finished)}
                    onClick={() => void downloadSharedPlaylistOffline(openPl.title, tracks)}
                    className="bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/10 text-white font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                    title="Скачать все треки общего плейлиста в offline_cache"
                  >
                    {downloadProgress && !downloadProgress.finished && downloadProgress.title === openPl.title ? (
                      <Loader2 size={13} className="animate-spin text-[#00F5D4]" />
                    ) : tracks.every((st) => offlineKeys.has(getOfflineTrackKey({ id: st.id, artist: st.artist, title: st.title }))) ? (
                      <CheckCircle2 size={13} className="text-accent" />
                    ) : (
                      <Download size={13} className="text-[#00F5D4]" />
                    )}
                    Скачать плейлист для офлайна
                  </button>
                </>
              )}
              {current && (
                <button
                  onClick={() =>
                    void addTrackToSharedPlaylist(openPl.id, current).catch((e) =>
                      notify(e instanceof Error ? e.message : 'Ошибка добавления')
                    )
                  }
                  className="bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                  title="Добавить сейчас играющий трек в этот общий плейлист"
                >
                  <Plus size={13} /> Текущий трек
                </button>
              )}
              {openPl.ownerId === social.userId && (
                <button
                  onClick={() => {
                    void deleteSharedPlaylist(openPl.id)
                    setOpenPl(null)
                  }}
                  className="bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/25 text-rose-300 font-semibold text-xs rounded-full px-3.5 py-2 flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  <Trash2 size={13} /> Удалить
                </button>
              )}
            </div>
          </div>

          {/* Download progress bar for shared playlist */}
          {downloadProgress && (!downloadProgress.finished || downloadProgress.title === openPl.title) && (
            <div className="bg-black/45 backdrop-blur-xl border border-white/10 rounded-2xl p-3">
              <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                <span className="truncate text-white font-medium">
                  {downloadProgress.finished
                    ? `Офлайн-загрузка завершена: ${downloadProgress.done - downloadProgress.failed} из ${downloadProgress.total}`
                    : `Скачиваю: ${downloadProgress.currentTrack ?? openPl.title}`}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[#00F5D4] font-semibold tabular-nums">
                    {downloadProgress.done} / {downloadProgress.total}
                  </span>
                  {!downloadProgress.finished && (
                    <button
                      onClick={() => void cancelDownloadPlaylist()}
                      className="text-zinc-400 hover:text-rose-400"
                      title="Отменить"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#1DB954] to-[#00F5D4] transition-all duration-200"
                  style={{
                    width: `${downloadProgress.total ? Math.round((downloadProgress.done / downloadProgress.total) * 100) : 0}%`
                  }}
                />
              </div>
            </div>
          )}

          {/* Inline quick search to add tracks from any source */}
          <div className="flex flex-col gap-2">
            <div className="relative max-w-xl">
              <Search size={14} className="absolute left-3.5 top-2.5 text-zinc-400" />
              <input
                type="text"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder="Найти и добавить трек в общий плейлист (любой источник)…"
                className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder:text-zinc-500 outline-none"
              />
              {addSearch && (
                <button
                  onClick={() => {
                    setAddSearch('')
                    setAddResults([])
                  }}
                  className="absolute right-2.5 top-2 text-zinc-400 hover:text-white"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            {addSearching && (
              <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                <Loader2 size={12} className="animate-spin text-[#00F5D4]" /> Поиск треков…
              </div>
            )}
            {addResults.length > 0 && (
              <div className="rounded-xl bg-black/45 border border-white/10 p-2 flex flex-col gap-1 max-h-52 overflow-y-auto">
                {addResults.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Cover src={tr.cover} className="w-8 h-8 rounded shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{tr.title}</div>
                        <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
                          {tr.artist} <SourceBadge source={tr.source} compact />
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        void addTrackToSharedPlaylist(openPl.id, tr)
                        setAddSearch('')
                        setAddResults([])
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#00F5D4]/15 hover:bg-[#00F5D4] text-[#00F5D4] hover:text-black text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shrink-0"
                    >
                      <Plus size={12} /> Добавить
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {loadingTracks ? (
            <div className="text-xs text-zinc-400 flex items-center gap-2 py-4">
              <Loader2 size={14} className="animate-spin text-accent" /> Загружаю треки…
            </div>
          ) : tracks.length === 0 ? (
            <div className="text-xs text-zinc-400 py-4">
              Плейлист пока пуст — добавьте треки через поиск выше или через правый клик по любому треку в плеере.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {tracks.map((tr, idx) => {
                const canDelete = tr.addedBy === social.userId || openPl.ownerId === social.userId
                return (
                  <div
                    key={tr.id}
                    onClick={() => void playSharedPlaylist(tracks, idx)}
                    className="group cursor-pointer flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-white/5 border border-transparent hover:border-white/10 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-xs text-zinc-500 text-center tabular-nums group-hover:hidden">
                        {idx + 1}
                      </span>
                      <span className="w-6 hidden group-hover:flex items-center justify-center text-accent">
                        <Play size={14} className="fill-accent" />
                      </span>
                      <Cover src={tr.coverUrl} className="w-10 h-10 rounded-lg shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{tr.title}</div>
                        <div className="text-xs text-zinc-400 truncate">{tr.artist}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {/* Mini-avatar of the friend who added this track */}
                      <div
                        className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/5 border border-white/10"
                        title={`Добавил @${tr.addedByUsername}`}
                      >
                        <UserAvatar username={tr.addedByUsername} avatarUrl={tr.addedByAvatar} size="xs" />
                        <span className="text-[10.5px] text-zinc-300 hidden sm:inline">@{tr.addedByUsername}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          const k = getOfflineTrackKey({ id: tr.id, artist: tr.artist, title: tr.title })
                          if (offlineKeys.has(k) || downloadingRowId === tr.id) return
                          setDownloadingRowId(tr.id)
                          void window.api
                            .resolveJamTrack({
                              title: tr.title,
                              artist: tr.artist,
                              duration: tr.duration,
                              cover: tr.coverUrl || undefined,
                              spotifyId: tr.sourceIds?.spotifyId || undefined,
                              source: (tr.sourceIds?.source as Track['source']) || undefined,
                              ref: tr.sourceIds?.ref || undefined
                            })
                            .then((resolved) => (resolved ? download(resolved) : notify('Не удалось найти трек для скачивания')))
                            .finally(() => setDownloadingRowId((cur) => (cur === tr.id ? null : cur)))
                        }}
                        className="p-1 rounded-lg hover:bg-white/10 active:scale-95 transition-all"
                        title={
                          offlineKeys.has(getOfflineTrackKey({ id: tr.id, artist: tr.artist, title: tr.title }))
                            ? 'Сохранено для офлайна'
                            : 'Скачать трек для офлайна'
                        }
                      >
                        {downloadingRowId === tr.id ? (
                          <Loader2 size={15} className="animate-spin text-[#00F5D4]" />
                        ) : offlineKeys.has(getOfflineTrackKey({ id: tr.id, artist: tr.artist, title: tr.title })) ? (
                          <CheckCircle2 size={15} className="text-accent" />
                        ) : (
                          <Download size={15} className="text-zinc-400 hover:text-[#00F5D4]" />
                        )}
                      </button>
                      <span className="text-xs text-zinc-400 tabular-nums w-10 text-right">{fmt(tr.duration)}</span>
                      {canDelete && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            void removeTrackFromSharedPlaylist(tr.id)
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all"
                          title="Удалить трек из общего плейлиста"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {createOpen &&
        createPortal(
          <div
            onClick={() => setCreateOpen(false)}
            className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="wave-glass-modal w-full max-w-md rounded-2xl bg-zinc-900/95 backdrop-blur-2xl border border-white/15 p-5 shadow-2xl flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Создать общий плейлист</h3>
                <button onClick={() => setCreateOpen(false)} className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400">
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={(e) => void submitCreate(e)} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Название плейлиста</label>
                  <input
                    autoFocus
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Например: Ночной драйв с друзьями"
                    maxLength={60}
                    className="w-full bg-black/45 border border-white/10 focus:border-[#00F5D4]/60 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-zinc-400 mb-1.5">
                    Выберите друзей ({selectedFriends.size} выбрано)
                  </label>
                  {social.friends.length === 0 ? (
                    <div className="text-xs text-zinc-500 rounded-xl bg-black/30 p-3 border border-white/5">
                      Сначала добавьте друзей в панели «Друзья» — плейлист можно создать и сейчас, а друзей пригласить позже.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                      {social.friends.map((f) => {
                        const picked = selectedFriends.has(f.profile.id)
                        return (
                          <button
                            key={f.friendshipId}
                            type="button"
                            onClick={() => toggleFriend(f.profile.id)}
                            className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 transition-all ${
                              picked
                                ? 'bg-[#00F5D4]/15 border-[#00F5D4]/45 text-white'
                                : 'bg-black/35 border-white/10 text-zinc-300 hover:bg-white/5'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar username={f.profile.username} avatarUrl={f.profile.avatarUrl} size="sm" />
                              <span className="text-xs font-semibold truncate">@{f.profile.username}</span>
                            </div>
                            {picked && <Check size={14} className="text-[#00F5D4] shrink-0" />}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1DB954] to-[#00F5D4] text-black font-bold text-sm hover:brightness-110 disabled:opacity-45 active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {creating ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                  Создать плейлист
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
