# NightNote 🌙

Empty your head at night. Wake up to a plan.

NightNote is a nightly brain-dump app: speak or type everything on your mind before bed, and it turns the mess into a short, realistic mission for tomorrow.

## How it works

- **Night** — a voice or text brain dump becomes 3–6 prioritised tasks. Worries you can't act on are set aside, not turned into tasks.
- **Daytime lock** — brain dumps are locked until the evening (6 PM by default), so the day is for doing. You can still add tasks by hand or park a thought for tonight. With the lock off, a brain dump works any time and goes straight into today's list.
- **Sealed message** — the plan is sealed overnight. In the morning the notification only says you told yourself something important; you open the app to find out what, quoted in your own words, with the one thing that matters most.
- **Today** — tasks grouped under High, Medium and Low; hold and drag to reorder or move a task between priorities. Carry-over of unfinished tasks and Smart Trim for overloaded days.
- **Progress** — your streak (with freezes), this week at a glance, a 12-week heatmap and all-time totals.
- **Reminders** — a night nudge, a morning notification with your first task, and a midday nudge if tasks are still open.

All data stays on the device. AI planning is optional; without it NightNote plans on-device.

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck
npm run build
```

Copy `.env.example` to `.env.local` and add a Groq key to use AI while developing.

To test time-based behaviour in the browser, shift the app's clock from the dev console (dev builds only):

```js
localStorage.setItem('nn.debugClockOffsetMs', String(5 * 3600 * 1000)) // five hours ahead
location.reload()
```

## Android

```bash
npm run android:apk      # debug APK for your own phone
npm run release          # checks everything, then builds the signed .aab for Google Play
npm run assets           # regenerate icons and splash from assets/*.svg
```

See [PLAY_STORE.md](PLAY_STORE.md) for the full publishing checklist.

## Project layout

```
src/
  App.tsx              app shell and navigation
  screens/             Night, Today, Progress, Settings
  components/          shared UI, drag-to-reorder list, sealed morning message, onboarding
  lib/store.ts         data model, persistence, streak freezes
  lib/insights.ts      streaks, badges and everything on the Progress screen
  lib/native.ts        notifications, haptics, Android back button
  lib/dates.ts         the 4 AM "logical day" and the capture window
  services/            AI planner (with on-device fallback) and speech-to-text
server/ai-proxy-worker.js   optional Cloudflare Worker that holds the AI key
```

Stack: React 19, Vite, TypeScript, Tailwind CSS v4, Capacitor 8.
