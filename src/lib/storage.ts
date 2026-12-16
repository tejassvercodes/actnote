import { env } from '../config/env'
import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

const native = Capacitor.isNativePlatform()
const key = 'nightnote.v2'
let revision = 0
let pending: string | undefined
let writing: Promise<boolean> | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let mirrorFailed = false

function warn() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nn-toast', {detail: {
    message: 'Save incomplete. Keep ActNote open and check available storage.', type:'error'
  }}))
}

export function savedRevision(value: string | null) {
  if (value === null) return -1
  try {
    const data = JSON.parse(value)
    if (!data?.days || typeof data.days !== 'object' || Array.isArray(data.days)) return -2
    return Number.isSafeInteger(data.revision) && data.revision >= 0 ? data.revision : 0
  } catch { return -2 }
}

// Do not start a fresh store over unreadable data.
export async function restoreStorage() {
  const local = localStorage.getItem(key)
  const remote = native ? (await Preferences.get({key})).value : null
  const a = savedRevision(local), b = savedRevision(remote)
  if (Math.max(a,b) < 0 && (local !== null || remote !== null)) throw new Error('Unreadable storage')
  revision = Math.max(0,a,b)
  if (remote !== null && b >= a && b >= 0 && remote !== local) localStorage.setItem(key,remote)
  if (native && a > b && local !== null) {
    pending = local
    await flushStorage()
  }
  localStorage.removeItem('GROQ_API_KEY')
}

async function drain(): Promise<boolean> {
  while (pending !== undefined) {
    const value = pending
    let failed = false
    if (mirrorFailed) {
      try { localStorage.setItem(key,value); mirrorFailed = false }
      catch { failed = true }
    }
    // A full WebView quota must never block the independent Android write.
    if (native) {
      try { await Preferences.set({key,value}) }
      catch { failed = true }
    }
    if (pending !== value) continue
    if (!failed) pending = undefined
    else {
      warn()
      clearTimeout(retry)
      retry = setTimeout(() => void flushStorage(), env.storageRetryMs)
      return false
    }
  }
  return true
}

export async function flushStorage(): Promise<boolean> {
  while (pending !== undefined) {
    writing ??= drain().finally(() => { writing = undefined })
    if (!await writing) return false
  }
  return true
}

export function persist(data: object) {
  const value = JSON.stringify({...data,revision:++revision})
  try { localStorage.setItem(key,value); mirrorFailed = false }
  catch { mirrorFailed = true; warn() }
  pending = value
  void flushStorage()
}

export async function clearAllStorage() {
  if (writing) await writing
  clearTimeout(retry)
  pending = undefined
  if (native) {
    await Preferences.clear()
    if ((await Preferences.get({key})).value !== null) throw new Error('Delete incomplete')
  }
  localStorage.clear()
  sessionStorage.clear()
  if (localStorage.getItem(key) !== null) throw new Error('Delete incomplete')
}
