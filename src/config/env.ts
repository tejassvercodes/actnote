// Every build-time setting ActNote uses, read and checked in one place.
// No other file reads import.meta.env, except literal import.meta.env.DEV checks:
// those must stay literal so the bundler removes dev-only code from release builds.
//
// Values come from the .env files (see .env.example for what each one does):
//   .env                  public defaults, committed
//   .env.local            your machine only: public test overrides (git-ignored)
//   .env.production       release values: AI server URL, contact email (git-ignored)
// `npm run release` refuses to build a Play Store bundle while a required value
// is missing or a dev-only value is present (scripts/check-release.cjs).

declare const __APP_VERSION__: string

const raw = import.meta.env

function text(name: string): string {
  const value = raw[name]
  return typeof value === 'string' ? value.trim() : ''
}

function number(name: string, min: number, max: number): number {
  const value = Number(text(name))
  if (!Number.isFinite(value)) throw new Error(`ActNote config: ${name} must be a number (see .env.example).`)
  return Math.min(max, Math.max(min, value))
}

export const env = {
  /** From package.json; the Android versionName is the same value. */
  appVersion: __APP_VERSION__,
  reportEmail: 'actnote.ai@gmail.com',
  providerPolicy: 'https://console.groq.com/docs/your-data',
  voice: { maxMs:120_000, warnMs:105_000, minMs:1_000, bitsPerSecond:32_000, retryMs:1200 },
  planPanel: { bubbleLimit: 6, debounceMs: 250 },
  reminders: { midday:'13:30', days:7, returnDay:10, minimumLeadMs:30_000 },
  profileReviewMs:30 * 86_400_000,
  quizSnoozeMs:7 * 86_400_000,
  storageRetryMs:5000,
  startupTimeoutMs:15_000,

  /** Your own AI server (Cloudflare Worker). Release builds must set it. */
  aiUrl: text('VITE_AI_URL'),
  /** How long one AI request may take before the on-device planner takes over. */
  aiTimeoutMs: number('VITE_AI_TIMEOUT_MS', 5_000, 120_000),

  voiceTimeoutMs: number('VITE_VOICE_TIMEOUT_MS', 5_000, 120_000),
  recorderStopMs: number('VITE_RECORDER_STOP_MS', 1_000, 10_000),

  /** Shown in the privacy policy. Release builds must set it. */
  contactEmail: text('VITE_CONTACT_EMAIL'),
  /** The public privacy-policy page. Release builds must set it. */
  privacyUrl: text('VITE_PRIVACY_URL'),
} as const
