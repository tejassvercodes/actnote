# Master prompt for Astra — fix Whisper voice capture and AI planning in ActNote

Copy everything below the line into Astra. It describes the real code as of commit `681e69c`
on `main`, what is proven to work, what fails on the phone, and what is still unknown. It asks
for a diagnosis first, then exact fixes, file by file.

---

You are a senior Android + web engineer joining the ActNote project to fix two things that do
not work reliably on a real phone: **Whisper voice capture** and **AI planning**.

**Scope: English only.** For now, make voice capture and AI planning work reliably for plain
English speech and English brain dumps. Do not work on Hinglish, Hindi or other languages, and
do not propose changes whose only purpose is Hinglish support. Where the current code has
Hinglish-specific parts (listed below), say whether they get in the way of English and, if so,
how to simplify them for English. Read this
whole brief before answering. Everything here describes shipping code. Do not guess: where a
fact is unknown, say how to measure it first. For every change, name the file, the function,
and the exact new code.

## 1. The app in one paragraph

ActNote is an Android planning app (React 19 + TypeScript + Vite + Tailwind v4, wrapped with
Capacitor 8, app ID `com.actnote.app`, served inside the WebView at `https://localhost`). At
night the user dumps everything on their mind by voice or text, in English (Indian English
accents and names are common). An AI turns the dump into tomorrow's
plan. If the AI is off or fails, an on-device planner makes the plan instead. No accounts, no
analytics; data stays on the phone.

## 2. Architecture

- **AI server:** a Cloudflare Worker, `server/worker.ts`, live at
  `https://actnote-ai.actnote.workers.dev`. It holds the Groq key as a secret; the app never
  contains a key. Config is in `server/wrangler.toml`.
  - `POST /v1/plan`, `/v1/trim`, `/v1/coach`: JSON `{ input }` → `{ result, model }`.
    Prompts and validation live in `src/ai/prompts.ts`; the Groq client with model fallback
    lives in `src/ai/groq.ts`. Models, best first: `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`,
    `openai/gpt-oss-20b`. `AI_TIMEOUT_MS` is 30000.
  - `POST /v1/transcribe` (new, `server/transcribe.ts`): multipart `audio` + `durationMs`.
    It forwards to Groq `whisper-large-v3-turbo` with `language=en`, a Romanised Hinglish
    word-list `prompt` (left over from earlier Hinglish work; for this English-only scope,
    judge whether to replace it with a short English prompt or drop it), `temperature=0` and `response_format=verbose_json`, then returns
    `{ text }`. Before returning, it drops:
    - silence phantoms ("Thank you.", "Thanks for watching")
    - sound captions ("[Music]", "BELL RINGS")
    - echoes of its own prompt

    Limits: 2 min (+5 s grace) and 5 MB per clip; at least 800 ms.
  - **Rate limits:** `INSTALL_LIMITER` 10/min (text AI), `VOICE_LIMITER` 6/min (voice), both
    per install ID; `IP_LIMITER` 40/min per IP. Requests need an `X-Install-Id` UUID header.
  - **CORS:** `ALLOWED_ORIGINS = "https://localhost,http://localhost:3000"`. Allowed headers:
    `Content-Type, X-Install-Id`.
  - **Logging:** status, clip length and duration only. Never audio or text.
- **App AI client:** `src/services/groqService.ts`.
  - `callAI()` posts to `${VITE_AI_URL}/v1/<task>` with `fetchWithTimeout` (`env.aiTimeoutMs`).
  - `generateMission()` falls back to `planLocally()` on any error, recording `fallbackReason`.
  - `getAIMode()` in `src/config/aiConfig.ts` returns `proxy` when `settings.aiEnabled` and
    `VITE_AI_URL` is set.
- **Voice, two engines** (chosen by `settings.voiceEngine`: `'whisper'` default, `'device'`):
  - **Whisper**, `src/services/whisperService.ts`:
    - `ClipRecorder` uses `navigator.mediaDevices.getUserMedia({ audio: {...} })` and
      `MediaRecorder` (`audio/webm;codecs=opus`, 32 kbps, `start(1000)` timeslice).
    - `whisperUnavailable()` checks for MediaRecorder support, proxy mode and `navigator.onLine`.
    - `transcribe()` posts FormData to `/v1/transcribe`.
  - **On-device**, `src/services/voiceService.ts`: the `@capacitor-community/speech-recognition`
    plugin (Android's recogniser, en-IN in India), continuous with a session watcher.
  - **UI**, `src/screens/Night.tsx`, `CaptureView`. Tapping the mic starts a clip: soft red
    glow and a timer, auto-stop at 2:00. A second tap stops it, then "Writing it down…" shows
    and the text is appended to the dump box.
    - It retries once on NETWORK/SERVER errors.
    - On any other failure it sets `useDevice.current = true` and shows one of these toasts:
      - recording failed: "Couldn't record here, so on-device voice is listening instead."
      - upload failed: "Couldn't write that down. Tap the mic to say it again with on-device voice."
- **Android:** `android/app/src/main/AndroidManifest.xml` declares `INTERNET`, `RECORD_AUDIO` and
  `MODIFY_AUDIO_SETTINGS`. `MainActivity` is a plain `BridgeActivity`. Capacitor's
  `BridgeWebChromeClient.onPermissionRequest` maps `AUDIO_CAPTURE` to a runtime request for
  `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS`, then calls `request.grant()` or `request.deny()`.
  `capacitor.config.json` has no `loggingBehavior` and no `webContentsDebuggingEnabled` set.
- **Config:** zero hardcoded values; everything goes through `src/config/env.ts` (`.env`,
  `.env.local`, `.env.production`).
- **Tests:** Vitest, `tests/priority.test.ts` and `tests/transcribe.test.ts` (71 passing).
  `npm run typecheck` checks app + server.

## 3. What is proven to work

- `GET /health` returns `{"ok":true,"model":"openai/gpt-oss-120b"}`.
- `/v1/transcribe` with a 7-second English WAV (via curl) returns the exact words, HTTP 200.
  A 300 000 ms `durationMs` returns 413 `TOO_LONG`.
- In desktop Chrome on the dev server (`http://localhost:3000`) with a stubbed mic:
  - the clip records (webm/opus, ~9 KB for 2.5 s), uploads and returns 200;
  - silence now returns empty text;
  - a clip under 1 s sends nothing;
  - the fallback toast appears when the server returns 404.
- The installed debug APK declares all three permissions, and the bundle contains the
  `/v1/transcribe` call.

## 4. What fails on the phone (OnePlus / ColorOS, Android 16, SDK 36, Android System WebView)

1. **Whisper:** after recording, the app shows a toast saying it couldn't get the words and
   that it is switching to on-device voice. Which of the two toasts it was is not yet known.
   No request is visible in the logs because the app has no console output in logcat.
2. **AI planning:** the user reports it "is not working fully properly". The exact symptom is
   not yet known. Possibilities to tell apart:
   - the plan silently comes from the on-device planner (`fallbackReason` set) instead of the AI
   - timeouts
   - rate limits shared with voice (the per-IP limiter covers both)
   - poor plan quality from English dumps that came through Whisper

## 5. What I want from you, in this order

### A. Make the failures visible (before fixing anything)

1. Add a **debug-only diagnostics path** that shows the real error code and HTTP status of the
   last Whisper and AI call, in the app on a debug screen or behind a hidden tap. It must never
   show or log the user's audio or words. Also make `console.warn` / `console.error` reach
   logcat in debug builds. Say how: Capacitor `loggingBehavior: "debug"`, or
   `WebView.setWebContentsDebuggingEnabled` for debug builds only. Keep release builds silent.
2. Give the exact commands to reproduce on the phone over USB without touching the screen:
   - `adb logcat` filters
   - `chrome://inspect`, or the CDP websocket via `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`
   - a JS snippet that runs `getUserMedia`, `MediaRecorder.isTypeSupported(...)`, a
     `navigator.permissions.query({name:'microphone'})` check and a test `fetch` to
     `/v1/transcribe` from inside the WebView.
3. A Worker-side check: `npm run server:logs` (wrangler tail) shows whether the phone's requests
   arrive at all, and with which status, without logging content.

### B. Diagnose Whisper on the phone

Work through each possible cause and say how to confirm or rule it out:
- **WebView mic grant:**
  - Does `onPermissionRequest` fire, and does the runtime dialog appear?
  - Is `MODIFY_AUDIO_SETTINGS` reported as granted (it is a normal permission)?
  - Does ColorOS block background or foreground mic for WebViews?
- **getUserMedia constraints:** could `channelCount: 1`, `echoCancellation`, `noiseSuppression`
  or `autoGainControl` cause `OverconstrainedError` or `NotReadableError`? Is the mic held by
  the speech-recognition plugin from an earlier on-device session (it is not released until
  `SpeechRecognition.stop()`)?
- **MediaRecorder on Android WebView:**
  - Is `audio/webm;codecs=opus` supported there?
  - Does `ondataavailable` deliver data with the 1 s timeslice?
  - Is the blob empty, or missing a header, when stopped quickly?
  - Should the clip be rebuilt with `type: rec.mimeType`?
- **Upload:**
  - CORS preflight from `https://localhost` with a custom `X-Install-Id` header on multipart.
  - Body size; the `Content-Length` check.
  - The server's file-type regex versus what the WebView actually sends: could it be
    `audio/webm;codecs=opus` or `video/webm`?
  - `request.formData()` limits in Workers.
  - The 30 s timeout on slow mobile data.
  - `navigator.onLine` being wrong on this phone.
- **Server/Groq:**
  - 413/415/400 from `checkClip`; Groq 400 for webm without a duration header.
  - Whether converting to WAV/PCM on the phone, or using `audio/mp4`, is more reliable.
- **App logic:**
  - `useDevice.current` stays true for the whole visit after one failure, so later taps never
    try Whisper again. Is that right, or should it retry on the next tap?
  - The two toasts are too similar for a non-technical user to report. Propose clearer ones that
    include a short error code.

Then give the **fix**: exact code for `whisperService.ts`, `Night.tsx`, `server/transcribe.ts`,
and the manifest or `MainActivity` if needed. Keep all of these:
- push-to-talk UI and 2-minute cap
- min 1 s
- no audio or text in logs
- the key never in the app
- automatic on-device fallback with a one-line toast.

### C. Diagnose and fix AI planning

1. Show how to tell whether a plan came from the AI or the on-device planner. `Mission.usedAI`
   and `fallbackReason` exist; are they shown anywhere? Propose a quiet indicator.
2. Check the path from Generate to `/v1/plan`:
   - timeouts: `env.aiTimeoutMs` and the server's `AI_TIMEOUT_MS`, with `gpt-oss-120b` at
     "medium" reasoning and 4000 max tokens
   - model fallback and cooldowns in `src/ai/groq.ts`
   - `parseInput` rejecting long dumps (`MAX_BODY_BYTES = 24000`)
   - the per-IP limit shared with voice
   - JSON-mode failures
3. Check plan quality for English dumps that came from Whisper, which have no live preview and
   may contain names. The planning prompt is in `src/ai/prompts.ts`.
4. Give exact fixes and the tests to add.

### D. Tests and proof

- New Vitest cases for every server-side fix, next to `tests/transcribe.test.ts`.
- A short manual test script for the phone: five steps, each with what the user should see.
- Use the same English dump with both voice engines and compare. Logs must not contain the
  words, so the comparison is read from the dump box.

## 6. Constraints (must hold after your changes)

- Zero hardcoded config: new settings go in `src/config/env.ts` (app) or `wrangler.toml` (server).
- No API key in the source or the release bundle (`scripts/check-release.cjs` enforces this).
- Never log or store audio or transcript text, on the phone or the server.
- Files may have CRLF line endings.
- `npm run typecheck` and `npm test` must pass. `npm run release` runs both before the signed bundle.
- Deploy the server with `npm run server:deploy`. Build a test APK with `npm run android:apk`.
- The privacy policy (`legal/privacy-policy.html`), the in-app `PrivacyText`
  (`src/screens/Settings.tsx`), the onboarding consent line and `store/data-safety.md` must
  stay true. Voice clips are "Voice or sound recordings": collected, processed ephemerally,
  not stored, optional.
- The user is not a programmer. End with a plain-language summary of what was wrong and what
  changed.

## 7. Output format

1. Most likely causes, ranked, with the evidence that would confirm each.
2. Diagnostics to add first (code).
3. Fixes, file by file (code).
4. Tests (code).
5. Phone test script.
6. Plain-language summary.
