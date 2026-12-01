# Wave Player

<p align="center">
  <img src="build/icon.png" alt="Wave Player Logo" width="128" height="128" />
</p>

<p align="center">
  <strong>Современный бесплатный десктопный музыкальный плеер в стиле Dark Glassmorphism, объединяющий Spotify, Яндекс Музыку, SoundCloud, умную «Супер-волну», AI DJ, облачный Jam с друзьями, офлайн-кэш и плавающий мини-виджет в одном приложении.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-2.0.0-1ED760?style=flat-square" alt="Version 2.0.0" />
  <img src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Supabase-Cloud_%26_Realtime-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/SQLite-better--sqlite3-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Platform-Windows_x64-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows x64" />
</p>

---

## Скачать готовую сборку

Готовый портативный `.exe` для Windows x64 (не требует установки Node.js или Python) доступен в разделе **Releases**:

👉 **[Скачать последнюю версию в GitHub Releases](https://github.com/aidiotq/wave-player/releases/latest)**

> Распакуйте архив `WavePlayer-2.0.0-win-x64.zip` и запустите `WavePlayer-2.0.0-portable.exe`. База данных, зашифрованные сессии и офлайн-кэш сохраняются автоматически в `%APPDATA%\wave-player`.

---

## Основные возможности

### Премиальный интерфейс Dark Glassmorphism и мини-виджет
- **Безрамочное окно (Frameless Window)** с кастомным заголовком, полупрозрачными стеклянными панелями (`backdrop-blur-xl`), адаптивным **Ambient Glow** под доминирующие цвета обложки трека и тактильными микроанимациями.
- **Плавающий мини-плеер (Always on Top Widget)**: отдельное компактное безрамочное прозрачное окно `328×116px`, перетаскиваемое мышкой поверх любых окон и игр, с обложкой, интерактивной полосой прогресса, кнопками управления, лайком и мгновенной синхронизацией с главным окном через IPC.
- **Умное контекстное меню на 3 точки (React Portal)**: рендерится в `document.body` с автоматическим позиционированием и переворотом по границам окна — никогда не обрезается контейнерами.

### Единая медиатека: Spotify + Яндекс Музыка + SoundCloud + Локальные файлы
- **Яндекс Музыка (Яндекс ID)**: вход во встроенном изолированном окне, шифрование токенов через `safeStorage`, «Мне нравится», все плейлисты, прямой стриминг 320 / 192 кбит/с, двусторонняя синхронизация лайков и персональный поток `/rotor/station/user:onyourwave`.
- **Spotify OAuth 2.0 (PKCE Flow)**: безопасная авторизация через браузер (`127.0.0.1:8888/callback`), автоматическое обновление токенов и поддержка актуального Spotify Web API (`/items`, `/me/library`).
- **SoundCloud**: изолированная стелс-сессия (`persist:soundcloud`) с чистыми Chrome-заголовками и скрытием `navigator.webdriver`, запасной вход по куке `oauth_token` из браузера, стриминг (Progressive MP3 + HLS), синхронизация Likes и плейлистов.
- **Нативный импорт ссылок и файлов**: поддержка ссылок Яндекс Музыки (включая `<iframe>`), Spotify, Deezer, YouTube, любых ссылок **SoundCloud** (включая `/discover/sets/personalized-tracks::...`, короткие ссылки `on.soundcloud.com`, лайки и альбомы), а также файлов `CSV / JSON`.
- **Умный Fallback (Анти-блок) и Кросс-синхронизация**: автоматический подбор доступного источника при региональной блокировке, мост синхронизации лайков и перенос плейлистов между сервисами в один клик.
- **Офлайн-режим и кэш на диск**: отдельная папка `offline_cache` и таблица `offline_tracks` в SQLite, скачивание отдельных треков и целых плейлистов вместе с обложками, мгновенное воспроизведение с диска без сетевых запросов, раздел **«Скачанное»** в медиатеке и контроль занятого места в Настройках.

### Умная «Моя волна», «Супер-волна» и AI DJ
- **Гибридная «Супер-волна»**: смешивание долей **Яндекс Музыки, Spotify, SoundCloud и локального алгоритма** ползунками микшера.
- **Волна по текстовому AI-запросу**: введите настроение (например, *«ночная поездка под дождём, спокойный синтвейв»*) — плеер подберёт жанры, BPM и поток.
- **Регулятор открытий и адаптация ко времени суток**: режимы `Любимое (80/20)`, `Баланс (50/50)`, `Открытия (15/85)`, Smooth Flow по BPM, анти-повтор 48 часов, чёрный список треков/артистов и адаптация энергии под утро/день/вечер/ночь.
- **Голосовой AI DJ**: живые русскоязычные подводки между треками (бесплатный локальный движок + опциональный Gemini / OpenAI API), кнопка **«Сменить вайб»**, озвучка через **Edge TTS** (`ru-RU-DmitryNeural` / `ru-RU-SvetlanaNeural`) и мягкий **Audio Ducking** музыки до 25%.

### Студийный аудиодвижок и поиск по текстам
- **Аудио-эффекты в реальном времени**: **Slowed + Reverb** (с кастомной стерео-импульсной реверберацией `ConvolverNode`), **Nightcore** и **8D Audio** (вращение панорамы через LFO `StereoPannerNode`).
- **10-полосный эквалайзер** (`31 Гц – 16 кГц`) с пресетами, плавный **Crossfade (`0–12 сек`)** на двухдечном движке Web Audio API, **Auto-Gain (автовыравнивание громкости) + мастеринг-лимитер** и неоновый анализатор спектра.
- **Караоке-тексты и поиск по строчке**: синхронизированные `.lrc` тексты с перемоткой по клику и поиск незнакомого трека по запомнившейся строчке через **LRCLIB + Genius**.
- **Закладки-таймкоды и A–B Loop**: отмечайте любимые моменты на шкале прогресса и зацикливайте любой отрезок трека.

### Wave Cloud, Социальные функции и Экосистема
- **Wave Cloud (Supabase)**: единый аккаунт `@username`, облачная синхронизация подключённых сервисов и закладок, Realtime-обновления.
- **Друзья, Живой статус и Cloud Jam**: поиск друзей по `@username`, отображение текущего трека онлайн, приватность Jam (`Спрашивать / Открытый / Закрытый`), совместное прослушивание с синхронизацией, эмодзи-реакции и гостевая очередь + автономные **P2P Jam-комнаты по 6-значному коду** (PeerJS).
- **Совместные кросс-платформенные плейлисты и Blend**: создавайте общие плейлисты с друзьями (каждый играет трек через свой сервис) и запускайте **Blend-волну 50/50** с расчётом процента совпадения вкусов.
- **Discord Rich Presence и Авто-обновления**: отображение текущего трека, обложки и таймера в Discord + автоматическая проверка и загрузка новых релизов с GitHub Releases.
- **Безопасность и верификация доступа**: обязательная проверка подписки на канал [@aidiotq](https://t.me/aidiotq) через бота `@wavesecur_bot` (серверная Edge Function + строгий RLS в Supabase), полная изоляция всех окон (`contextIsolation`, `sandbox`, `nodeIntegration: false`), защита от Path Traversal, XSS, SQL-инъекций и инъекции аргументов.

---

## Установка и сборка из исходников

### Требования
- **Node.js 20+** (рекомендуется 22 LTS)
- **Windows x64** (для сборки portable `.exe`)
- Бинарник [`yt-dlp.exe`](https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe)

### Шаги запуска

1. **Клонируйте репозиторий и установите зависимости:**
   ```bash
   git clone https://github.com/aidiotq/wave-player.git
   cd wave-player
   npm install
   ```

2. **Добавьте `yt-dlp.exe`:**
   Скачайте последний [`yt-dlp.exe`](https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe) и поместите в `resources/bin/yt-dlp.exe`.

3. **(Опционально) Настройте `.env`:**
   Скопируйте `.env.example` в `.env` и при необходимости задайте `MAIN_VITE_SPOTIFY_CLIENT_ID` и параметры Supabase.

4. **Разработка и сборка:**
   ```bash
   npm run dev        # запуск в режиме разработки
   npm run typecheck  # проверка типов TypeScript
   npm run dist       # сборка портативного Windows x64 .exe в release/
   ```

---

## Стек технологий

| Слой | Технологии |
| --- | --- |
| **Desktop** | Electron 33, electron-vite, electron-builder, `safeStorage`, System Tray, `electron-updater` |
| **Frontend** | React 18, TypeScript, Tailwind CSS, Zustand, Lucide Icons |
| **Аудиодвижок** | Web Audio API (двойная дека Crossfade, 10-полосный EQ, `ConvolverNode` Reverb, 8D LFO Panner, Auto-Gain + Limiter, `AnalyserNode`, `setSinkId`) |
| **Облако и P2P** | Supabase (Auth, Postgres RLS, Realtime, Deno Edge Functions), PeerJS WebRTC |
| **Хранилище** | SQLite (`better-sqlite3`, WAL-режим), локальный офлайн-кэш (`offline_cache`) |
| **Интеграции** | Яндекс Музыка API, Spotify Web API (PKCE), SoundCloud API v2, Deezer API, `yt-dlp`, LRCLIB, Genius, `msedge-tts`, Discord RPC |

---

## Поддержка проекта

- Telegram-канал автора, обновления и доступ: **[t.me/aidiotq](https://t.me/aidiotq)**
- Поддержать разработку: **[DonationAlerts](https://www.donationalerts.com/r/aidiotq)**

Лицензия: **MIT**
