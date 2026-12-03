<p align="center">
  <img src="build/icon.png" alt="Wave" width="120" height="120" />
</p>

<h1 align="center">Wave</h1>

<p align="center">
  Бесплатный десктопный музыкальный плеер для Windows.<br />
  Spotify, Яндекс Музыка, SoundCloud и локальные треки в одном окне — с «Супер-волной», офлайн-кэшем, аудиоэффектами, голосовым помощником и совместным прослушиванием.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Platform-Windows_x64-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows x64" />
</p>

---

## Скачать

Готовые сборки для Windows x64 лежат в разделе **Releases** — Node.js и Python для запуска не нужны:

**[Скачать последнюю версию (GitHub Releases)](https://github.com/aidiotq/wave-player/releases/latest)**

> База данных, зашифрованные сессии и офлайн-кэш хранятся в `%APPDATA%\wave-player` и сохраняются при обновлениях.

---

## Что умеет Wave

### Интерфейс и мини-плеер
- **Тёмный стеклянный интерфейс** с адаптивной подсветкой под цвета обложки трека и безрамочным окном.
- **Плавающий мини-виджет** поверх окон и игр (`Always on Top`): обложка, прогресс-бар, управление треком, лайк и моментальная синхронизация с основным окном.

### Единая медиатека
- **Яндекс Музыка** — вход через Яндекс ID, «Мне нравится», плейлисты, прямой стриминг, синхронизация лайков и личный поток.
- **Spotify** — авторизация через OAuth 2.0 (PKCE), библиотека и плейлисты.
- **SoundCloud** — стриминг (Progressive MP3 и HLS), синхронизация лайков и плейлистов, вход через встроенную сессию или `oauth_token`.
- **Локальные файлы и импорт** — импорт ссылок (Яндекс Музыка, Spotify, SoundCloud, Deezer, YouTube) и списков `CSV / JSON`.
- **Авто-подбор источника и перенос** — если трек недоступен в одном сервисе, плеер найдёт замену в другом; лайки и плейлисты можно переносить между сервисами.
- **Офлайн-кэш** — скачивание отдельных треков и целых плейлистов с обложками на диск, воспроизведение без интернета и контроль занятого места в настройках.

### Рекомендации, AI DJ и «Агент Волна»
- **«Супер-волна»** — микшер рекомендаций из Яндекс Музыки, Spotify, SoundCloud и локального алгоритма с настройкой баланса между любимым и открытиями, плавным подбором по BPM и адаптацией под время суток.
- **Волна по текстовому запросу** — можно просто описать настроение (например, *«ночная поездка под дождём, спокойный синтвейв»*), и плеер соберёт поток.
- **Голосовой AI DJ** — короткие русскоязычные подводки между треками с плавным приглушением музыки.
- **«Агент Волна»** — встроенный голосовой помощник (офлайн-распознавание речи на CPU через `sherpa-onnx` + текстовый чат): управляет воспроизведением, громкостью, эффектами, таймером сна и мини-плеером по хоткею.

### Звук и тексты
- **Эффекты в реальном времени**: `Slowed + Reverb`, `Nightcore` и `8D Audio`.
- **10-полосный эквалайзер** с пресетами, плавный **Crossfade (`0–12 сек`)**, автовыравнивание громкости с лимитером и визуализатор спектра.
- **Тексты песен** — синхронизированные `.lrc` с перемоткой по строчке и поиск трека по фрагменту текста через LRCLIB и Genius.
- **Моменты и A–B Loop** — закладки-таймкоды на полосе прогресса и зацикливание выбранного отрезка.

### Облако и друзья
- **Wave Cloud** — синхронизация аккаунта, подключённых сервисов и закладок через Supabase.
- **Друзья и Jam** — живой статус прослушивания, совместные комнаты с синхронизацией и реакциями, P2P-комнаты по 6-значному коду, общие плейлисты и **Blend 50/50**.
- **Discord Rich Presence** и встроенная проверка обновлений с GitHub Releases.

---

## Сборка из исходников

### Понадобится
- **Node.js 20+** (лучше 22 LTS)
- **Windows x64**
- [`yt-dlp.exe`](https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe) — положить в `resources/bin/yt-dlp.exe`

### Запуск

```bash
git clone https://github.com/aidiotq/wave-player.git
cd wave-player
npm install
```

Если нужен локальный голосовой ввод для «Агента Волны», скачайте ONNX-модели одной командой:

```bash
npm run setup:voice
```

При необходимости скопируйте `.env.example` в `.env` и заполните свои ключи (Spotify Client ID / Supabase).

Команды для разработки и сборки:

```bash
npm run dev            # запуск в режиме разработки
npm run typecheck      # проверка типов TypeScript
npm run dist           # сборка установщика Windows x64 в release/
npm run dist:portable  # сборка портативного .exe в release/
```

---

## Стек

| Слой | Технологии |
| --- | --- |
| **Desktop** | Electron 33, electron-vite, electron-builder, `safeStorage`, `electron-updater` |
| **UI** | React 18, TypeScript, Tailwind CSS, Zustand, Lucide |
| **Звук и голос** | Web Audio API, `sherpa-onnx-node`, `onnxruntime-node` |
| **Хранилище и сеть** | SQLite (`better-sqlite3`), Supabase (Auth, Postgres RLS, Realtime), PeerJS |
| **Интеграции** | Яндекс Музыка, Spotify Web API (PKCE), SoundCloud, Deezer, `yt-dlp`, LRCLIB, Genius, Discord RPC |

---

## Ссылки

- Канал проекта и обновления: **[t.me/aidiotq](https://t.me/aidiotq)**
- Поддержать разработку: **[DonationAlerts](https://www.donationalerts.com/r/aidiotq)**

Лицензия: **MIT**
