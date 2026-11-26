# Wave Player

<p align="center">
  <img src="build/icon.png" alt="Wave Player Logo" width="128" height="128" />
</p>

<p align="center">
  <strong>Современный десктопный аудиоплеер в стиле Dark Glassmorphism, объединяющий Spotify, Яндекс Музыку, автономную «Мою волну», AI DJ и локальную медиатеку в одном приложении.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/SQLite-better--sqlite3-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Platform-Windows_x64-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows x64" />
</p>

---

## Скачать готовую сборку

Готовый портативный `.exe` для Windows (не требует установки Node.js или Python) доступен в разделе **Releases**:

👉 **[Скачать последнюю версию в GitHub Releases](https://github.com/aidiotq/wave-player/releases/latest)**

> Распакуйте архив `WavePlayer-x.x.x-win-x64.zip` и запустите `WavePlayer-x.x.x-portable.exe`. База данных, настройки и офлайн-кеш сохраняются автоматически в `%APPDATA%\wave-player`.

---

## Основные возможности

### Премиальный интерфейс Dark Glassmorphism
- **Безрамочное окно (Frameless Window)** с кастомной верхней панелью и минималистичными кнопками управления.
- **Стеклянная эстетика**: глубокий тёмный фон (`#09090b`), полупрозрачные панели (`backdrop-blur-xl`), тонкие скруглённые скроллбары `6px`, типографика **Plus Jakarta Sans / Inter** и тактильный отклик кнопок.
- **Парящий Floating Dock + Ambient Glow**: нижняя панель плеера парит над фоном, а мягкое размытое свечение за обложкой и в верхней части экрана плавно подстраивается под доминирующие цвета текущей обложки.
- **Живые индикаторы**: 3 прыгающих полоски эквалайзера рядом с активным треком, всплывающая кнопка Play на карточках плейлистов и мини-плеер **Compact Mode (`300×110px`, `alwaysOnTop`)**.

### Единая медиатека: Spotify + Яндекс Музыка + Автономный режим
- **Яндекс Музыка (Яндекс ID)**: вход во встроенном окне Electron, шифрованное хранение токена (`safeStorage`), коллекция «Мне нравится», все плейлисты пользователя, прямой стриминг 320 / 192 кбит/с, двусторонняя синхронизация лайков и персональный поток `/rotor/station/user:onyourwave`.
- **Spotify OAuth 2.0 (PKCE Flow)**: безопасная авторизация через браузер (`127.0.0.1:8888/callback`), хранение токенов в `safeStorage` и автообновление `access_token` за 5 минут до истечения.
- **Умный Fallback (Анти-блок)**: если трек недоступен по региону в одном сервисе, плеер автоматически находит его во втором подключённом сервисе или через `yt-dlp` и отмечает компактной иконкой замены.
- **Кросс-синхронизация (Мост)**: синхронизация лайков между Spotify и Яндекс Музыкой + перенос любого плейлиста между сервисами в один клик.
- **Универсальный импорт без лимитов**: перенос всех треков плейлистов по ссылке или `<iframe>` (Яндекс Музыка, Spotify, Deezer, SoundCloud, YouTube) и из файлов `CSV / JSON` (Exportify).
- **Локальная медиатека и офлайн-режим**: сканер папок (`MP3`, `FLAC`, `WAV`, `M4A`, `OGG`, `OPUS`, `AAC`, `WMA`) с чтением ID3-тегов, BPM и обложек + офлайн-скачивание целых плейлистов и «Мне нравится» на диск вместе с обложками.

### Бесконечная «Моя волна», «Супер-волна» и AI DJ
- **Автономная «Моя волна» (без аккаунтов)**: работает на открытом Deezer Public API (`/artist/{id}/radio`, `/related`, `/chart`) и локальной весовой модели в SQLite с балансом **70% вкусы / 20% похожие артисты / 10% новые открытия**, исключением последних 100 прослушиваний и мгновенной перегенерацией хвоста очереди при скипе до 15-й секунды.
- **Гибридная «Супер-волна»**: при подключении обоих сервисов доступен микшер с ползунками смешивания долей **Яндекс / Spotify / Локальный алгоритм**.
- **Скользящая очередь с историей и ручное управление**: в ленте видны прошлые проигранные треки, активный и предстоящие; через правый клик или `...` на любом треке можно выбрать **«Добавить в поток «Моей волны»»** или **«Настроить волну по этому треку»**.
- **Режим AI DJ**: живые русскоязычные подводки между треками (бесплатный локальный движок шаблонов + опциональный API-ключ Gemini / OpenAI в настройках), кнопка **«Сменить вайб»**, озвучка через **Edge TTS** (`ru-RU-DmitryNeural` / `ru-RU-SvetlanaNeural`, с резервом на `window.speechSynthesis` офлайн) и плавный **Audio Ducking** громкости музыки до 25% через Web Audio API `GainNode`.

### Студийный звук и комфорт на каждый день
- **10-полосный эквалайзер** (`31 Гц – 16 кГц`) с пресетами + контрастный **неоновый анализатор спектра** в реальном времени.
- **Плавный Crossfade (`0–12 сек`)** на двухдечном аудиодвижке Web Audio API.
- **Адаптивный Prefetch Manager**: замеряет скорость интернета (`navigator.connection.downlink` + реальный аудио-чанк) и предзагружает **1–3 трека** в буфер ОЗУ для мгновенного переключения и кроссфейда с автоосвобождением памяти.
- **Караоке-тексты (Lyrics)**: синхронизированные `.lrc` тексты через [LRCLIB](https://lrclib.net) с автоскроллом и перемоткой по клику на строчку.
- **Комфорт**: системный трей Windows (сворачивание при закрытии), таймер сна (`15 / 30 / 60 мин` или конец трека с 10-сек затуханием), выбор аудиоустройства вывода (`setSinkId`) и глобальные медиа-клавиши Windows.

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
   Скачайте последний [`yt-dlp.exe`](https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe) и поместите его в:
   ```text
   resources/bin/yt-dlp.exe
   ```

3. **(Опционально) Настройте Spotify OAuth 2.0:**
   Скопируйте `.env.example` в `.env` и укажите свой `Client ID` из [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) (в настройках приложения добавьте Redirect URI `http://127.0.0.1:8888/callback`):
   ```bash
   cp .env.example .env
   ```
   ```env
   MAIN_VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id_here
   ```
   > Без `.env` все остальные функции (автономная «Моя волна», Яндекс Музыка, поиск, импорт, локальная медиатека, AI DJ) работают полностью из коробки.

4. **Запуск в режиме разработки:**
   ```bash
   npm run dev
   ```

5. **Проверка типов и сборка портативного `.exe`:**
   ```bash
   npm run typecheck
   npm run dist
   ```
   Готовый портативный файл появится в папке `release/`.

---

## Стек технологий

| Слой | Технологии |
| --- | --- |
| **Desktop** | Electron 33, electron-vite, electron-builder, `safeStorage`, System Tray |
| **Frontend** | React 18, TypeScript, Tailwind CSS, Zustand, Lucide Icons |
| **Аудиодвижок** | Web Audio API (двойная дека Crossfade, 10-полосный `BiquadFilterNode`, `AnalyserNode`, `GainNode` Audio Ducking, `setSinkId`) |
| **Хранилище** | SQLite (`better-sqlite3`, WAL-режим) |
| **Источники и API** | Яндекс Музыка API, Spotify Web API (PKCE), Deezer Public API, `yt-dlp`, LRCLIB, `msedge-tts`, `music-metadata` |

---

## Поддержка проекта

- Telegram-канал автора и обратная связь: **[t.me/aidiotq](https://t.me/aidiotq)**
- Поддержать разработку: **[DonationAlerts](https://www.donationalerts.com/r/aidiotq)**

Лицензия: **MIT**
