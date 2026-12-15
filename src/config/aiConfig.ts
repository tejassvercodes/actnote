// How NightNote reaches its AI model.
//
// 1. VITE_AI_PROXY_URL  — your own backend that holds the Groq key (see
//    server/ai-proxy-worker.js). This is the only safe way to ship AI to every
//    user of a published app.
// 2. A key the user pastes in Settings — stored only on their device.
// 3. VITE_GROQ_API_KEY  — a key compiled into the app, for development and test
//    builds only. Anything in the bundle can be extracted from the APK, so
//    `npm run android:bundle` (the Play Store build) refuses to run while a key
//    is embedded. See scripts/check-release.cjs.
// 4. No AI available — the built-in on-device planner is used instead.

// Deliberately kept in WebView storage only, not in native storage: native storage
// goes into the user's Google backup, and an API key should never leave the phone.
// Worst case Android clears it and the user pastes it again.
const USER_KEY_STORAGE = 'GROQ_API_KEY'

export type AIMode = 'proxy' | 'key' | 'local'

export function getProxyUrl(): string {
  return (import.meta.env.VITE_AI_PROXY_URL as string | undefined)?.trim() || ''
}

export function getUserKey(): string {
  try {
    return localStorage.getItem(USER_KEY_STORAGE)?.trim() || ''
  } catch {
    return ''
  }
}

export function setUserKey(key: string) {
  const trimmed = key.trim()
  if (trimmed) localStorage.setItem(USER_KEY_STORAGE, trimmed)
  else localStorage.removeItem(USER_KEY_STORAGE)
}

export function getApiKey(): string {
  const user = getUserKey()
  if (user) return user
  return (import.meta.env.VITE_GROQ_API_KEY as string | undefined)?.trim() || ''
}

export function getAIMode(): AIMode {
  if (getProxyUrl()) return 'proxy'
  if (getApiKey()) return 'key'
  return 'local'
}
