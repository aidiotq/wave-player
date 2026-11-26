export interface SupportLink {
  id: string
  label: string
  subtitle: string
  url: string
  accent: string
}

export interface CryptoWallet {
  id: string
  label: string
  network: string
  address: string
}

/**
 * Конфигурация окна «Поддержать проект».
 * При желании можно добавить Boosty, Ko-fi или криптокошельки в массивы ниже.
 */
export const SUPPORT_CONFIG = {
  title: 'Поддержать Wave Player',
  message:
    'Wave Player — полностью бесплатный плеер без рекламы и скрытых подписок. Если плеер делает ваши дни приятнее, вы можете угостить автора кофе и поддержать развитие проекта!',
  authorHandle: 't.me/aidiotq',
  authorUrl: 'https://t.me/aidiotq',
  links: [
    {
      id: 'donationalerts',
      label: 'DonationAlerts',
      subtitle: 'Поддержать автора · donationalerts.com/r/aidiotq',
      url: 'https://www.donationalerts.com/r/aidiotq',
      accent: 'from-amber-500/30 to-orange-600/15 border-amber-400/45 text-amber-300'
    },
    {
      id: 'telegram',
      label: 'Telegram-канал автора',
      subtitle: 't.me/aidiotq · обновления и обратная связь',
      url: 'https://t.me/aidiotq',
      accent: 'from-emerald-500/25 to-teal-600/10 border-emerald-400/35 text-emerald-300'
    }
  ] satisfies SupportLink[],
  wallets: [] as CryptoWallet[]
}
