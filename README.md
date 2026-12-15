# ActNote 🌙

**Talk for a minute at night. Wake up to a plan that's actually doable.**

ActNote is a voice-first Android planner. Before bed you speak everything on your mind, messy and unordered. ActNote turns it into tomorrow's plan: **High / Medium / Low** tasks, **one main thing** to do first, and a short reason for each priority, ranked for *you* rather than for everyone.

<p>
  <img src="store/screenshots/03-night-dump.png" width="160" alt="Night brain dump">
  <img src="store/screenshots/04-plan-ready.png" width="160" alt="Plan ready">
  <img src="store/screenshots/05-today.png" width="160" alt="Today plan">
  <img src="store/screenshots/02-opened-message.png" width="160" alt="Morning message">
  <img src="store/screenshots/06-progress.png" width="160" alt="Progress">
</p>

## The problem

Students, office workers and small business owners end the day with a head full of tasks, worries and promises. Writing a to-do list at night feels like work, so it gets skipped. The morning then goes to whatever *looks* urgent, important work slips day after day, and plans are often too big to finish, which feels like failure.

## What ActNote does

| | |
|---|---|
| 🎙️ **Speak, don't type** | Push-to-talk voice capture: tap, talk, tap. The mic glows red while recording. |
| 🧠 **Messy → structured** | AI pulls out tasks, deadlines, appointments and who is waiting. Worries are kept apart from tasks. |
| 🎯 **Personal priorities** | A 4-tap quiz (what matters this month, what you'd regret missing, how you break ties, hours you can plan) shapes the ranking. |
| 💡 **Explains itself** | Every High task shows why, e.g. *"Due today · Studies is your #1"* or *"Someone is waiting"*. |
| 📈 **Learns from you** | Drag a task between sections and ActNote learns that area matters more or less to you. The learning fades over time and can be reset. |
| ⏱️ **Realistic days** | Plans fit your hours, blended with what you actually finish. On busy days, extra tasks go to Low instead of forming an impossible list. |
| 🔒 **Daytime lock** | Brain dumps are for the evening, so the day is for doing, not re-planning. |
| ✉️ **Sealed morning message** | The morning starts with your own words about the one thing that matters most. |

## Why it's a phone app

The phone is central, not a wrapper around a website:

- **Voice:** recorded on the phone and transcribed by Whisper, with **on-device speech recognition** as an offline fallback.
- **Notifications:** local reminders for the night dump, the morning plan and a midday check-in.
- **Haptics:** feedback on record, drag and complete.
- **On-device data:** plans, quiz answers and learned preferences are stored privately on the phone.
- **Works offline:** a built-in on-device planner takes over when there's no internet.

## How the prioritisation works

The AI only reports **facts** about each task: deadline, cost of skipping, someone waiting, fixed time, optional. **Deterministic code on the phone** then scores and plans the day. This makes rankings consistent, explainable and testable, and the user's personal preferences never leave the device.

- **Score:** stakes, plus urgency, plus someone waiting or stressed, plus repeatedly pushed, plus your life-area and regret bonuses, plus what it learned from your drags.
- **High:** at most 2 tasks, and only for real substance. A favourite chore never jumps above a real deadline.
- **Main thing:** a task due today wins; close calls are broken by your chosen style (hardest first, quick win, or nearest deadline).
- **Capacity:** your stated hours, blended with your real pace and capped by the time left in the day.

**92 automated tests** cover it, including 48 reference scenarios (8 user profiles × 6 brain dumps).

## Privacy and security

- No accounts. All plans live on the phone.
- The AI key lives only on a **Cloudflare Worker** proxy and is never in the app. The proxy is rate-limited and stores or logs nothing.
- Voice clips are transcribed and discarded. Debug builds log only fixed status codes, never words.
- AI can be turned off completely; ActNote then plans fully on-device.

## Status

- ✅ Working Android app, tested on a real phone
- ✅ Live AI server, signed release bundle, Play Store listing and privacy policy ready
- 🔜 Play Store closed testing

## Tech

React 19 · TypeScript · Vite · Tailwind CSS v4 · Capacitor 8 (Android) · Cloudflare Workers · Groq (LLM planning + Whisper speech-to-text) · Vitest

```
src/
  screens/        Night, Today, Progress, Settings
  lib/priority.ts       scoring, High/Medium/Low, main thing, "why" lines
  lib/priorityLearning.ts   learning from drags (decaying, capped)
  lib/profile.ts        the 4-question priorities quiz
  services/       AI planner + on-device fallback, voice (Whisper + on-device)
  ai/             shared prompts and model fallback
server/           Cloudflare Worker: /v1/plan, /v1/transcribe, rate limits
tests/            prioritisation scenarios, planning, voice
```

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 92 tests
npm run android:apk  # debug APK for an Android phone
```

Copy `.env.example` to `.env.local` and set `VITE_AI_URL` to your AI server to use AI planning while developing. See [PLAY_STORE.md](PLAY_STORE.md) for the release checklist.
