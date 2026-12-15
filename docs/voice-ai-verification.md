# ActNote English voice and planning • engineering handoff

## 1. Most likely causes and evidence

The original failure did not include a status or a recording trace. This is the investigation order, not a claim that the original fault was reproduced.

| Rank | Hypothesis | How to tell |
|---|---|---|
| 1 | A transient upload, timeout or model failure followed by permanent fallback for that screen | A visible recording timer followed by UPLOAD proves capture got past start. HTTP 0 NETWORK or TIMEOUT means no usable HTTP response. Match the time with Worker logs. The previous retry treated most 4xx errors as retryable and useDevice stayed true. |
| 2 | AI silently lost a race against the client or returned incomplete JSON | Both timers used to be 30 seconds. The Worker could spend that on each model and network exceptions bypassed fallback. Look for TIMEOUT, BAD_JSON, BAD_PLAN or EMPTY_PLAN and check the plan source. A successful health request only checks configuration. |
| 3 | Rate limit, multipart or upstream rejection | HTTP 429 IP_LIMIT identifies the shared 40/min IP budget, RATE_LIMIT the 6/min voice or 10/min text budget. A 503 BUSY or RATE_LIMIT is upstream. 400 BAD_FORM means multipart parsing failed. Check the browser-generated boundary and quoted disposition names. 415 BAD_AUDIO means MIME rejection. 413 means bytes or duration exceeded. 502 UPSTREAM_AUDIO means the provider rejected the request, not proof of a missing duration element. |
| 4 | WebView permission, a busy microphone or an incomplete recording | A failure before the timer points to permission, opening or recorder startup. Confirm the native callback, Android app-ops and actual track acquisition. Compare both constraint sets after switching away from the native recogniser. EMPTY_CLIP, BAD_HEADER or STOP isolate the recorder. |
| 5 | Recognition or extraction quality | Read the editable text before Generate. If wrong there, compare the two engines. If correct there, check the source, task count, names, dates and times in the plan. Do not send screenshots of private notes or print response bodies. |

**Measured on the USB phone.** Android WebView 158.0.8127.92 reported a secure origin and supported all three queried MIME types. Both Android grants were true. App-ops allowed foreground recording. The Web Permissions query said prompt even though both getUserMedia calls succeeded and two native permission callbacks appeared in logcat. No runtime dialog was required in that already-granted state. The original constraints and audio:true both produced nonempty WebM with valid EBML signatures (5,661 and 5,100 bytes). The original 1 s timeslice delivered three chunks. A synthetic tone uploaded from the WebView returned HTTP 200 both sliced and unsliced. A separate synthetic English WAV played into a Web Audio destination, recorded as WebM and sent from the same WebView returned 200 for voice and 200 for planning, with three tasks and matching name, time and Friday deadline. Microphone samples never left the phone during the probe. No live user dictation was read. No evidence here justifies a manifest change, WAV conversion or forcing MP4.

The PowerShell HTTP client reproduced BAD_FORM with unquoted multipart field names. Browser-style quoted names passed. This does not establish an Android multipart problem. The existing MIME regex accepts audio/webm;codecs=opus and video/webm. The Worker checks declared Content-Length against 5,000,000 + 64,000 bytes and actual file size against 5,000,000 after parsing. Check BAD_FORM separately from application limits. No independent platform parser limit was measured. Compare a known-good small clip and a near-limit clip before attributing a failure to the platform. If the Worker never sees a POST, inspect OPTIONS, connection, DNS and mobile network. A real preflight returned 204 with https://localhost and both requested headers. Compare navigator.onLine to a health request on the same connection. Do not send speech just to test connectivity. The app deliberately falls back when the browser reports offline. ColorOS background capture was not tested. The app stops capture on hide.

## 2. Diagnostics and USB reproduction

Open Settings → Debug diagnostics on the debug APK. Each row is the most recent state for that operation in this process. HTTP 0 is local or no response. The release web build removes the screen. [diagnostics.ts](../src/services/diagnostics.ts) allowlists codes. [MainActivity.java](../android/app/src/main/java/com/actnote/app/MainActivity.java) checks FLAG_DEBUGGABLE and delegates to BridgeWebChromeClient. Unrecognised warnings and errors reach logcat as generic markers. Global Capacitor logging is disabled in [capacitor.config.json](../capacitor.config.json) so plugin calls containing Preferences data are not dumped. No permission bypass or release inspection.

PowerShell from the project root, using an authorised USB phone with the screen awake and unlocked. No screen taps are needed for a previously granted mic. Android can require owner interaction for first permission or install.

```powershell
$adb = "$env:USERPROFILE\AppData\Local\Android\Sdk\platform-tools\adb.exe"
& $adb devices
& $adb shell am start -n com.actnote.app/.MainActivity
& $adb shell dumpsys package com.actnote.app | Select-String 'RECORD_AUDIO|MODIFY_AUDIO_SETTINGS|DEBUGGABLE'
& $adb shell appops get com.actnote.app RECORD_AUDIO
& $adb shell dumpsys webviewupdate | Select-String 'Current WebView package'
$appPid = & $adb shell pidof com.actnote.app
& $adb forward tcp:9333 "localabstract:webview_devtools_remote_$appPid"
(Invoke-RestMethod http://127.0.0.1:9333/json/list).description
node scripts/phone-probe.mjs --mic
```

[phone-probe.mjs](../scripts/phone-probe.mjs) contains the exact JavaScript in probe(). It uses Runtime.evaluate through the page websocket. Omit --mic for synthetic-only. For interactive inspection open chrome://inspect/#devices in desktop Chrome and choose the ActNote WebView. Avoid saving network traces, request bodies or console history with private data. If hidden, bring the app to the foreground. Refresh the forwarding after a process restart.

For an end-to-end synthetic English test in the WebView, use [phone-english.mjs](../scripts/phone-english.mjs) with Windows speech synthesis. It never submits a mission into the app. Only status, counts and match flags are printed.

```powershell
$phrase='Call Priya at five PM. Submit the physics assignment by Friday. Buy milk.'
Add-Type -AssemblyName System.Speech
$synth=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$stream=[System.IO.MemoryStream]::new()
$synth.SetOutputToWaveStream($stream)
$synth.Speak($phrase)
$synth.SetOutputToNull()
$synth.Dispose()
[Convert]::ToBase64String($stream.ToArray()) | node scripts/phone-english.mjs
$stream.Dispose()
& $adb forward --remove tcp:9333
```

In separate terminals during a test, stop each with Ctrl+C. Avoid unfiltered logcat or raw Wrangler JSON captures.

```powershell
& $adb logcat -v time -s ActNote:D '*:S'
npm run server:logs | Select-String 'POST .*v1/(transcribe|plan)|"task":"(transcribe|plan)"'
```

Correlate the route and timestamp with the JSON status in the application log line. An OPTIONS event alone is not a POST. HTTP 200 EMPTY is recognised silence. A 200 response followed by BAD_PLAN or EMPTY_PLAN indicates a client validation issue. Never add audio, user words, install IDs or provider response bodies to logs.

## 3. Fixes, file by file

Links open the implemented code.

- [whisperService.ts](../src/services/whisperService.ts) • ClipRecorder.start/stop/cancel use audio:true, a single finalised clip, recorder MIME without parameters, final data before stop, header checks and track cleanup. transcribe lets fetch set the multipart boundary and includes JSON reading in the timeout.
- [Night.tsx](../src/screens/Night.tsx) • CaptureView.startClip, finishClip and toggleRecording guard startup, disable Generate while busy, handle stop errors, avoid repeating a failed upload and use device recognition for one retry tap. A failed upload cannot be replayed through Android's recogniser. Recording never secretly starts after an upload failure. Permission denial shows instructions. Both modes stop after two minutes. Sub-second Whisper clips stay local. append and NightScreen.generate keep dictated drafts out of autosave, day.thought and day.quote. Generated plan details still persist. MissionReady already had usedAI. It now distinguishes AI off from a failure, including on the no-task path.
- [voiceService.ts](../src/services/voiceService.ts) • speechLanguage keeps Indian English in India. Native startup and restart check session intent. [Settings.tsx](../src/screens/Settings.tsx), [Overlays.tsx](../src/components/Overlays.tsx), [privacy policy](../legal/privacy-policy.html) and [Data safety](../store/data-safety.md) describe optional, ephemeral voice processing. No Play Console submission or provider-account retention verification was performed.
- [transcribe.ts](../server/transcribe.ts) • checkClip enforces 1,000 ms. handleTranscribe sends English without the old word list. That list could bias English names and its echo filter discarded real phrases. cleanTranscript keeps uppercase actions. Silence filtering remains. Upstream rejection and invalid success are separate errors.
- [groqService.ts](../src/services/groqService.ts) • fetchWithTimeout, callAI and generateMission keep transport status and discard untrusted messages. Combined input over 4,000 characters goes to the local planner in full. [env.ts](../src/config/env.ts), .env and .env.example configure 45 s planning, 55 s transcription and 4 s recorder shutdown. [vite.config.ts](../vite.config.ts) selects APK debug diagnostics.
- [groq.ts](../src/ai/groq.ts) • chatJSON shares the configured 30 s budget among all models. Half the remaining time goes to each non-final attempt and the final model gets the balance. Failed models cool and are tried last. [prompts.ts](../src/ai/prompts.ts) • PLANNER_PROMPT and describeContext specify English, exact names, disfluencies and spoken corrections. Removed language inference for English input. TASK_OPTIONS keeps 4,000 tokens and uses low planning effort. validPlan rejects incomplete responses. [worker.ts](../server/worker.ts) • handleAI counts UTF-8 bytes, returns 413 rather than silently cutting the dump, distinguishes IP limits and logs early rejection status. Limits and keys remain server-side.

## 4. Tests and build

[Transcription](../tests/transcribe.test.ts), [planning and Worker](../tests/planning.test.ts), [recorder and upload](../tests/voice-client.test.ts), [priority](../tests/priority.test.ts). Run npm run typecheck and npm test. Deploy via npm run server:deploy. Build via npm run android:apk. Install in place with the command below. A signed store release is a separate operation.

```powershell
& $adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## 5. Five-step phone check

1. With AI and Whisper on, tap the mic and stop within one second. Expect a short-clip message, no upload and no added text.
2. Record “Call Priya at five PM. Submit the physics assignment by Friday. Buy milk.” Expect the timer, then “Writing it down…” and one editable transcript. Read the name, time and deadline directly in the box.
3. Before generating, switch to On-device and repeat exactly the same phrase. Expect live words. Compare the two readings from the box, without logging or saving them. Return to Whisper and dictate once more for the next step.
4. Generate once on a day without duplicate tasks. Expect the AI indicator, three tasks, Priya at 5 PM and Friday as the submission deadline. Check the debug rows for HTTP 200. A real deadline label depends on the plan day.
5. With AI disabled use a fresh test note. Expect phone recognition or a device-service availability message and local planning. Restore AI and Whisper. Check the red timer returns. For the long-clip boundary leave the recorder running until it stops itself at 2:00.

## 6. Plain-language summary

One failed upload could keep the app using the phone's recogniser, and the planner could run out of time before another model got a turn. The app now shows where it failed, retries Whisper after one phone-voice turn and checks that the AI returned a usable plan. The original intermittent failure has no recorded error code. A successful synthetic test does not establish accuracy for a person's voice.
