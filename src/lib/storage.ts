// Where NightNote keeps its data.
//
// On Android the source of truth is Capacitor Preferences (the app's own
// SharedPreferences file). Android never clears it to free space, and it is the
// only thing included in the user's Google backup (see
// android/app/src/main/res/xml/data_extraction_rules.xml).
//
// The WebView's localStorage is kept as a synchronous mirror so the rest of the
// app can read without awaiting. On every start, `restoreStorage()` copies the
// native copy back into the mirror before the app renders. In the browser
// preview there is no native layer and localStorage is used on its own.

import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

const native = Capacitor.isNativePlatform()

/** Keys that live in native storage. Anything else stays in the WebView only. */
const DURABLE_KEYS = ['nightnote.v2'] as const
export type DurableKey = (typeof DURABLE_KEYS)[number]

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch (e) {
    console.error('NightNote: could not write to WebView storage', e)
  }
}

/**
 * Call once before the app renders. Native data wins; if native storage is still
 * empty (first launch after this update), the existing WebView data is copied
 * into it, so nobody loses their streak.
 */
export async function restoreStorage(): Promise<void> {
  if (!native) return
  for (const key of DURABLE_KEYS) {
    try {
      const { value } = await Preferences.get({ key })
      if (value !== null) writeLocal(key, value)
      else {
        const local = readLocal(key)
        if (local !== null) await Preferences.set({ key, value: local })
      }
    } catch (e) {
      // Fall back to whatever the WebView has; the next save retries native.
      console.error('NightNote: could not read native storage', e)
    }
  }
}

// Native writes run one at a time, and only the newest value of each key is
// written, so fast edits never land out of order.
const pending = new Map<string, string | null>()
let flushing: Promise<void> | null = null

async function flush(): Promise<void> {
  while (pending.size) {
    const [key, value] = pending.entries().next().value as [string, string | null]
    pending.delete(key)
    try {
      if (value === null) await Preferences.remove({ key })
      else await Preferences.set({ key, value })
    } catch (e) {
      console.error('NightNote: could not save to native storage', e)
    }
  }
  flushing = null
}

/** Save a durable value: instantly to the mirror, and to native storage in the background. */
export function persist(key: DurableKey, value: string | null) {
  writeLocal(key, value)
  if (!native) return
  pending.set(key, value)
  flushing ??= flush()
}

/** Resolves once every queued native write has finished (used before the app goes to the background). */
export function flushStorage(): Promise<void> {
  return flushing ?? Promise.resolve()
}

/** Wipes everything NightNote stored, native and WebView. */
export async function clearAllStorage(): Promise<void> {
  pending.clear()
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    /* storage unavailable */
  }
  if (native) {
    try {
      await Preferences.clear()
    } catch (e) {
      console.error('NightNote: could not clear native storage', e)
    }
  }
}
