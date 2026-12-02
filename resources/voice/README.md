# Голосовые модели «Агента Волна» (локальный офлайн STT без Python)

## Быстрая автоматическая установка (рекомендуется)

Выполните в корне проекта одну команду (чистый Node.js, без Python):

```bash
npm run setup:voice
```

Скрипт `scripts/setup-voice-models.mjs` автоматически скачает и распакует:
- `resources/voice/stt/silero_vad.onnx` (детектор речи Silero VAD)
- `resources/voice/stt/t-one/` (`model.onnx` + `tokens.txt` — русская модель **T-One**; либо передайте `-- --stt=gigaam` для **GigaAM v2**)

Озвучка «Агента Волна» работает офлайн из встроенного аниме войс-пака в `resources/voice/pack/cute/` (0% CPU в простое, без API-ключей и робо-TTS). Для генерации пака разработчиком используйте `npm run voicepack:api` или `npm run voicepack:export-batches` + `npm run voicepack:slice`.

Для принудительной перезагрузки используйте `npm run setup:voice -- --force`.

---

«Агент Волна» распознаёт голосовые команды **полностью локально на CPU** через `sherpa-onnx` — без Python, без облачной отправки микрофона и с **0% фоновой нагрузки** (модели загружаются лениво при первом нажатии хоткея и автоматически выгружаются из RAM после 3–5 минут простоя).

> **Важно:** даже без установленных ONNX-файлов текстовый чат «Агента Волна», локальный быстрый роутер и облачный фоллбэк работают полностью исправно.

---

## Куда положить файлы

Положите файлы моделей в папку:
- В режиме разработки: `resources/voice/stt/`
- В установленной сборке Wave: `<папка Wave>/resources/voice/stt/` (папку можно открыть одной кнопкой в **Настройки → Агент Волна → Голосовое управление**).

---

## Какие файлы нужны

### 1. Детектор речи VAD (обязательно для авто-остановки по тишине)
- `silero_vad.onnx`
  - Скачать: https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx

### 2. Русская модель распознавания речи (выберите **один** вариант)

#### Вариант A (рекомендуется, быстрая и точная) — **GigaAM v2/v3 Russian (NeMo CTC int8)**
Архив: `sherpa-onnx-nemo-ctc-giga-am-v2-russian-2025-04-19.tar.bz2` (или v3) со страницы релизов [k2-fsa/sherpa-onnx asr-models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models).

Положите в `resources/voice/stt/` (либо прямо в корень `stt/`, либо в подпапку `stt/gigaam/`):
- `model.int8.onnx` *(или `model.onnx`)*
- `tokens.txt`

#### Вариант B (ультра-лёгкая потоковая русская модель) — **T-One Russian (Streaming CTC)**
Архив: `sherpa-onnx-streaming-t-one-russian-2025-09-08.tar.bz2` со страницы релизов [k2-fsa/sherpa-onnx asr-models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models).

Положите в `resources/voice/stt/t-one/` (или прямо в `resources/voice/stt/` с именем файла, содержащим `t-one` или в папке `t-one/`):
- `model.onnx` *(или `model.int8.onnx`)*
- `tokens.txt`

#### Вариант C — **GigaAM Transducer / любой sherpa-onnx Transducer**
Положите в `resources/voice/stt/`:
- `encoder.int8.onnx` *(или `encoder.onnx`)*
- `decoder.int8.onnx` *(или `decoder.onnx`)*
- `joiner.int8.onnx` *(или `joiner.onnx`)*
- `tokens.txt`

---

## Проверка

1. Положите `silero_vad.onnx` и файлы выбранной русской модели в `resources/voice/stt/`.
2. Откройте **Wave → Настройки → Агент Волна → Голосовое управление** и нажмите **«Обновить статус»**.
3. Индикатор сменится на **«Модели готовы (выгружены из RAM, 0% CPU)»**.
4. Нажмите глобальный хоткей (по умолчанию `Alt+Space`) или кнопку микрофона в панели «Агента Волна» и скажите команду (например: *«тише»*, *«включи 8D»*, *«следующий трек»*, *«таймер на 20 минут»*).
