# ActNote AI server

A Cloudflare Worker (free plan is enough to start) that keeps the Groq key off phones.
The app sends the brain dump here; the server adds the key, the prompts and the model
list, asks Groq, and sends the plan back. It also serves the privacy policy at `/privacy`.

| Route | What it does |
|---|---|
| `POST /v1/plan` | Brain dump → plan |
| `POST /v1/trim` | Smart Trim |
| `POST /v1/coach` | One-line coach on Progress |
| `POST /v1/transcribe` | Push-to-talk clip (multipart `audio`, `durationMs`) → `{ text }` via Groq Whisper (`server/transcribe.ts`) |
| `GET /health` | `{ ok, model }` — used by Settings and the release check |
| `GET /privacy` | The privacy policy (Google Play links here) |

The prompts are `src/ai/prompts.ts`, shared with the app. Change a prompt, run
`npm run server:deploy`, and every phone gets it without a Play Store update.

## First deploy (about 10 minutes)

1. `npm run server:login` — opens Cloudflare in your browser. Sign in or create a free account and allow Wrangler.
2. `npm run server:key` — paste a **new** Groq key from console.groq.com when asked. It is stored as a Cloudflare secret, never in a file.
3. Put your contact email in `.env.production` (create the file from `.env.example`):
   ```
   VITE_CONTACT_EMAIL=you@example.com
   ```
4. `npm run server:deploy` — prints the server's address, like `https://actnote-ai.<your-name>.workers.dev`.
5. Add that address to `.env.production`:
   ```
   VITE_AI_URL=https://actnote-ai.<your-name>.workers.dev
   VITE_PRIVACY_URL=https://actnote-ai.<your-name>.workers.dev/privacy
   ```
6. Delete every old Groq key at console.groq.com that isn't the one from step 2.

## Protection

- **No key in the app.** Release builds refuse to build with one (`scripts/check-release.cjs`).
- **Rate limits** (`wrangler.toml`): 10 requests a minute per phone, 40 per network address, and 6 voice clips a minute per phone. Clips are capped at 2 minutes and 5 MB. Requests without an app install ID are refused.
- **Only four jobs.** It can't be used as a general Groq proxy: requests must match what each endpoint expects, sizes are capped, and the prompts are fixed on the server.
- **No note text or audio is logged.** Logs hold the endpoint, status, model, clip length and duration only (`npm run server:logs` to watch them).

## Costs

Groq's free tier has low limits per minute and per day. For a public launch, move the
Groq account to the paid Developer tier (pay per use; a plan is a few thousand tokens).
The per-phone rate limit above is what keeps the bill predictable.

## Local testing

Create `server/.dev.vars` (git-ignored):
```
GROQ_API_KEY=gsk_...
CONTACT_EMAIL=test@example.com
```
Then `npm run server:dev` runs it at `http://127.0.0.1:8787`. Point the dev app at it by
adding `VITE_AI_URL=http://127.0.0.1:8787` to `.env.local` and restarting `npm run dev`.
