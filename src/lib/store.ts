import { clearAllStorage, flushStorage, persist } from './storage'
import { useSyncExternalStore } from 'react'
import { addDays, logicalKey, now } from './dates'
import { computeStreak, isActiveDay } from './insights'
import { LIFE_AREAS, sanitizeProfile, type LifeArea, type PriorityProfile } from './profile'
import { areaFromText } from './priority'
import { learnedValue, moveDelta, recordMove, sanitizeLearning, type Learning } from './priorityLearning'

// ─── Types ────────────────────────────────────────────────────────────────────

export type Priority = 'high' | 'medium' | 'low'

export interface Task {
  id: string
  text: string
  priority: Priority
  minutes: number
  done: boolean
  beforeTrim?: number
  doneAt?: number
  source: 'ai' | 'manual'
  /** How many times this task has been pushed to a later day. */
  carried: number
  note?: string
  /** A time cue from the user: "9 AM", "morning", "due Fri". */
  when?: string
  focusMinutes?: number
  /** The area of life it belongs to; used to learn from the user's moves. */
  area?: LifeArea
  /** A few words on why it is High ("Due today · Studies is your #1"), or a nudge for a task moved again and again. */
  why?: string
  /** Due within a day or high stakes when planned: moving it teaches nothing about preferences. */
  critical?: boolean
  eligibleMain?: boolean
  firm?: boolean
  /** Reserved on the clock, outside the flexible time allowance. */
  fixedTime?: boolean
  /** The last deliberate move's effect on learning, so moving it straight back can undo it. */
  lastMove?: { d: number; at: number }
}

export interface DayRecord {
  date: string
  tasks: Task[]
  /** The brain dump that produced this day's mission (written the night before). */
  thought?: string
  headline?: string
  letGo?: string[]
  plannedAt?: number
  /** The single task that matters most, chosen when the mission was sealed. */
  oneThingId?: string
  /** Recorded on the day itself, so it survives the task being carried over or deleted later. */
  oneThingDone?: boolean
  /** The user's own words about that task, quoted back to them in the morning. */
  quote?: string
  /** An optional line the user leaves for their morning self. */
  noteToSelf?: string
  /** When the morning message was opened. Until then the mission stays sealed. */
  openedAt?: number
  /** The rest of the list stays hidden until the one thing is done or skipped. */
  restRevealed?: boolean
  /** Set on the day the user did their evening brain dump. */
  capturedAt?: number
  completedAt?: number
  briefSeen?: boolean
  carryResolved?: boolean
  focusMinutes: number
}

export interface Settings {
  captureOpensAt: string
  daytimeLock: boolean
  reminderOn: boolean
  reminderTime: string
  morningOn: boolean
  morningTime: string
  middayNudge: boolean
  planPanel: boolean
  inputMode: 'Voice' | 'Text'
  /** Whisper: clip sent to the AI server, for English transcription. Device uses the phone speech provider. */
  voiceEngine: 'whisper' | 'device'
  theme: 'system' | 'light' | 'dark'
  /** Off: nothing is sent to the AI; everything is planned on the phone. */
  aiEnabled: boolean
  /** What matters to this person, from the five questions. Unset until answered. */
  profile?: PriorityProfile
  /** A skipped invitation may have a scheduled follow-up. */
  profileAsked?: boolean
  quizAfter?: number
}

export interface AppState {
  version: 2
  days: Record<string, DayRecord>
  parked: string[]
  draft: string
  freezes: number
  frozenDates: string[]
  lastFreezeAwardStreak: number
  badges: Record<string, string>
  onboarded: boolean
  settings: Settings
  coach?: { text: string; week: string }
  /** Learned from the user's own moves; never sent anywhere. */
  learning?: Learning
}

export const DEFAULT_SETTINGS: Settings = {
  captureOpensAt: '18:00',
  daytimeLock: true,
  reminderOn: true,
  reminderTime: '21:30',
  morningOn: true,
  morningTime: '07:30',
  middayNudge: true,
  planPanel: true,
  inputMode: 'Voice',
  voiceEngine: 'whisper',
  theme: 'system',
  aiEnabled: true,
}

// The app was called NightNote when this key was chosen. Users never see it, and
// renaming it would mean migrating everyone's saved data, so it stays.
const STORAGE_KEY = 'nightnote.v2'

/**
 * Bump when the saved format changes, and add a step to MIGRATIONS that turns the
 * previous version into the new one. Saved data is never thrown away for being old.
 */
const SCHEMA_VERSION = 2
const MIGRATIONS: Record<number, (raw: any) => any> = {
  // 2: (raw) => ({ ...raw, version: 2 }),
}

function migrate(raw: any): any {
  let version = raw?.version ?? 1
  if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION) throw new Error('Unsupported version')
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version + 1]
    if (step) raw = step(raw)
    version += 1
  }
  return raw
}

function freshState(): AppState {
  return {
    version: SCHEMA_VERSION,
    days: {},
    parked: [],
    draft: '',
    freezes: 1,
    frozenDates: [],
    lastFreezeAwardStreak: 0,
    badges: {},
    onboarded: false,
    settings: { ...DEFAULT_SETTINGS },
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Accepts "45m", "1h", "1h 30m", "90", 30 → minutes. */
export function parseDuration(input: unknown, fallback = 30): number {
  if (typeof input === 'number' && isFinite(input)) return clampMinutes(input)
  const s = String(input ?? '').toLowerCase()
  const h = /(\d+(?:\.\d+)?)\s*h/.exec(s)
  const m = /(\d+)\s*m/.exec(s)
  let total = 0
  if (h) total += parseFloat(h[1]) * 60
  if (m) total += parseInt(m[1], 10)
  if (!h && !m) {
    const n = parseInt(s, 10)
    total = isFinite(n) ? n : fallback
  }
  return clampMinutes(total || fallback)
}

function clampMinutes(n: number): number {
  return Math.min(240, Math.max(5, Math.round(n)))
}

const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 }

export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort(
    (a, b) => Number(a.done) - Number(b.done) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
  )
}

export function emptyDay(date: string): DayRecord {
  return { date, tasks: [], focusMinutes: 0 }
}

// Only the dates an action touches need mutable task copies.
const edits = new WeakMap<AppState, Set<string>>()
function ensureDay(draft: AppState, date: string): DayRecord {
  const touched = edits.get(draft)
  if (touched && !touched.has(date)) {
    if (!touched.size) draft.days = {...draft.days}
    touched.add(date)
    const day = draft.days[date]
    if (day) draft.days[date] = {...day, tasks:day.tasks.map(t=>({...t}))}
  }
  return draft.days[date] ??= emptyDay(date)
}

const SECTION_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }

/** Moving a task to another section by hand: learn from its area, and say why it is now High. */
function learnFromMove(d: AppState, t: Task, to: Priority) {
  const area = t.area ?? areaFromText(t.text)
  const from = SECTION_RANK[t.priority]
  const dest = SECTION_RANK[to]
  if (area && !t.firm) {
    const now = Date.now()
    const direction: 1 | -1 = dest < from ? 1 : -1
    if (t.lastMove && Math.sign(t.lastMove.d) === -direction && now - t.lastMove.at < 24 * 60 * 60 * 1000) {
      // Moved straight back: a correction, not a second opinion.
      d.learning = recordMove(d.learning, area, -t.lastMove.d, now, true)
      t.lastMove = undefined
    } else {
      const before = learnedValue(d.learning, area, now)
      d.learning = recordMove(d.learning, area, moveDelta(direction, Math.abs(dest - from)), now)
      const applied = learnedValue(d.learning, area, now) - before
      t.lastMove = Math.abs(applied) > 0.001 ? { d: applied, at: now } : undefined
    }
  }
  t.why = to === 'high' ? 'You moved this to High' : undefined
}

function sanitizeTask(raw: any): Task | null {
  if (!raw || typeof raw.text !== 'string' || !raw.text.trim()) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    text: raw.text.trim().slice(0, 200),
    priority: (['high', 'medium', 'low'] as const).includes(raw.priority) ? raw.priority : 'medium',
    minutes: parseDuration(raw.minutes ?? raw.duration),
    done: Boolean(raw.done),
    beforeTrim: Number.isFinite(raw.beforeTrim) ? raw.beforeTrim : undefined,
    doneAt: typeof raw.doneAt === 'number' ? raw.doneAt : undefined,
    source: raw.source === 'ai' ? 'ai' : 'manual',
    carried: Number(raw.carried) || 0,
    note: typeof raw.note === 'string' ? raw.note : typeof raw.description === 'string' ? raw.description : undefined,
    when: typeof raw.when === 'string' && raw.when.trim() ? raw.when.trim().slice(0, 24) : undefined,
    focusMinutes: Number(raw.focusMinutes) || undefined,
    area: LIFE_AREAS.includes(raw.area) ? raw.area : undefined,
    why: typeof raw.why === 'string' && raw.why.trim() ? raw.why.trim().slice(0, 60) : undefined,
    fixedTime: raw.fixedTime === true ? true : undefined,
    critical: raw.critical === true || undefined,
    eligibleMain: typeof raw.eligibleMain === 'boolean' ? raw.eligibleMain : undefined,
    firm: raw.firm === true ? true : undefined,
    lastMove: raw.lastMove && Number.isFinite(raw.lastMove.d) && Number.isFinite(raw.lastMove.at) ? { d: raw.lastMove.d, at: raw.lastMove.at } : undefined,
  }
}

const record = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v)
export function validBackup(data: any): boolean {
  if (!record(data) || !record(data.days) || !record(data.settings) || ![1,2].includes(data.version)) return false
  for (const [k,v] of Object.entries(data.settings)) {
    if (Object.hasOwnProperty.call(DEFAULT_SETTINGS,k) && typeof v !== typeof DEFAULT_SETTINGS[k as keyof Settings]) return false
    if (['captureOpensAt','morningTime','reminderTime'].includes(k) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) return false
  }
  if (data.version === 2 && (typeof data.onboarded !== 'boolean' || typeof data.settings.aiEnabled !== 'boolean' || typeof data.draft !== 'string' || !record(data.badges))) return false
  if (data.settings.inputMode && !['Voice','Text'].includes(data.settings.inputMode)) return false
  if (data.settings.voiceEngine && !['device','whisper'].includes(data.settings.voiceEngine)) return false
  if (data.settings.theme && !['dark','light','system'].includes(data.settings.theme)) return false
  if (data.settings.profile && !sanitizeProfile(data.settings.profile)) return false
  if (data.draft !== undefined && typeof data.draft !== 'string') return false
  for (const list of [data.parked,data.frozenDates]) if (list !== undefined && (!Array.isArray(list) || list.some(x=>typeof x !== 'string'))) return false
  for (const [date,day] of Object.entries<any>(data.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || !Array.isArray(day?.tasks)) return false
    if (day.date !== undefined && day.date !== date) return false
    if (day.thought !== undefined && typeof day.thought !== 'string') return false
    if (day.letGo !== undefined && (!Array.isArray(day.letGo) || day.letGo.some((v:unknown)=>typeof v !== 'string'))) return false
    const ids = new Set<string>()
    for (const t of day.tasks) {
      if (typeof t?.id !== 'string' || !t.id || ids.has(t.id) || typeof t.text !== 'string' || !t.text.trim() ||
          !['high','medium','low'].includes(t.priority) || !Number.isFinite(t.minutes) || t.minutes < 5 || t.minutes > 240 || typeof t.done !== 'boolean') return false
      ids.add(t.id)
    }
  }
  return true
}

// Preserve the planner's choice unless the day changed underneath it.
export function reconcileDay(day: DayRecord, incoming?: string) {
  const open = day.tasks.filter(t => !t.done)
  const highs = open.filter(t => t.priority === 'high')
  const urgent = open.find(t => t.critical && t.id === incoming)
  if (urgent && !highs.includes(urgent)) {
    urgent.priority = 'high'
    urgent.why = 'High cost if missed today'
    highs.push(urgent)
  }
  highs.sort((a,b) => Number(!!b.critical) - Number(!!a.critical))
  for (const task of highs.slice(2)) {
    task.priority = 'medium'
    task.why = undefined
  }
  const current = day.tasks.find(t => t.id === day.oneThingId)
  if (current?.done && day.oneThingDone && !incoming) return
  const candidates = open.filter(t => !t.fixedTime && t.eligibleMain !== false)
  const best = candidates.find(t => t.priority === 'high' && t.critical) ??
    candidates.find(t => t.priority === 'high') ?? candidates.find(t => t.priority === 'medium') ?? candidates[0]
  if (current && candidates.includes(current) && current.priority === best?.priority && (!best.critical || current.critical)) return
  if (day.oneThingId !== best?.id) {
    day.quote = undefined
    day.oneThingId = best?.id
    day.oneThingDone = false
  }
}

function allowHigh(day: DayRecord, id?: string) {
  const others = day.tasks.filter(t => !t.done && t.id !== id && t.priority === 'high')
  if (others.length < 2) return true
  const replace = others.reverse().find(t => !t.critical)
  if (replace && window.confirm('Only two High tasks fit. Move “' + replace.text + '” to Medium?')) {
    replace.priority = 'medium'
    replace.why = undefined
    return true
  }
  toast('Two High tasks already selected. Move one to Medium first.', 'warning')
  return false
}

function sanitizeState(raw: any): AppState {
  const base = freshState()
  if (!raw || typeof raw !== 'object') return base
  const days: Record<string, DayRecord> = {}
  if (raw.days && typeof raw.days === 'object') {
    for (const [key, d] of Object.entries<any>(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !d) continue
      days[key] = {
        date: key,
        tasks: Array.isArray(d.tasks) ? (d.tasks.map(sanitizeTask).filter(Boolean) as Task[]) : [],
        thought: typeof d.thought === 'string' ? d.thought : undefined,
        headline: typeof d.headline === 'string' ? d.headline : undefined,
        letGo: Array.isArray(d.letGo) ? d.letGo.filter((x: unknown) => typeof x === 'string') : undefined,
        plannedAt: Number(d.plannedAt) || undefined,
        oneThingId: typeof d.oneThingId === 'string' ? d.oneThingId : undefined,
        oneThingDone: Boolean(d.oneThingDone),
        quote: typeof d.quote === 'string' ? d.quote : undefined,
        noteToSelf: typeof d.noteToSelf === 'string' ? d.noteToSelf : undefined,
        // Missions from before sealed messages existed count as already opened.
        openedAt: Number(d.openedAt) || (d.briefSeen ? Number(d.plannedAt) || 1 : undefined),
        restRevealed: Boolean(d.restRevealed),
        capturedAt: Number(d.capturedAt) || undefined,
        completedAt: Number(d.completedAt) || undefined,
        briefSeen: Boolean(d.briefSeen),
        carryResolved: Boolean(d.carryResolved),
        focusMinutes: Number(d.focusMinutes) || 0,
      }
      reconcileDay(days[key])
    }
  }
  return {
    ...base,
    days,
    parked: Array.isArray(raw.parked) ? raw.parked.filter((x: unknown) => typeof x === 'string') : [],
    draft: typeof raw.draft === 'string' ? raw.draft : '',
    freezes: Math.min(2, Math.max(0, Number(raw.freezes ?? 1))),
    frozenDates: Array.isArray(raw.frozenDates) ? raw.frozenDates.filter((x: unknown) => typeof x === 'string') : [],
    lastFreezeAwardStreak: Number(raw.lastFreezeAwardStreak) || 0,
    badges: raw.badges && typeof raw.badges === 'object' ? raw.badges : {},
    onboarded: Boolean(raw.onboarded),
    settings: (() => {
      const s = { ...DEFAULT_SETTINGS, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) }
      if (typeof s.planPanel !== 'boolean') s.planPanel = DEFAULT_SETTINGS.planPanel
      s.profile = sanitizeProfile(s.profile)
      if (!Number.isFinite(s.quizAfter)) delete s.quizAfter
      s.profileAsked = Boolean(s.profileAsked)
      if (s.voiceEngine !== 'whisper' && s.voiceEngine !== 'device') s.voiceEngine = DEFAULT_SETTINGS.voiceEngine
      return s
    })(),
    coach: raw.coach && typeof raw.coach.text === 'string' ? raw.coach : undefined,
    learning: sanitizeLearning(raw.learning),
  }
}

/** Bring data over from the first version of the app (flat localStorage keys). */
function migrateV1(): AppState | null {
  try {
    const oldTasks = localStorage.getItem('morningTasks')
    const oldSettings = localStorage.getItem('appSettings')
    const oldDraft = localStorage.getItem('nightEntryThought')
    if (!oldTasks && !oldSettings && !oldDraft) return null
    const state = freshState()
    if (oldTasks) {
      const parsed = JSON.parse(oldTasks)
      if (!Array.isArray(parsed)) throw new Error('Invalid legacy task list')
      if (parsed.length) {
        const tasks = parsed.map((t) => sanitizeTask({ ...t, source: 'ai' })).filter(Boolean) as Task[]
        if (tasks.length !== parsed.length) throw new Error('Invalid legacy task')
        ensureDay(state, logicalKey()).tasks = tasks
      }
    }
    if (oldSettings) {
      const s = JSON.parse(oldSettings)
      if (typeof s.reminderTime === 'string') state.settings.reminderTime = s.reminderTime
      if (s.inputMode === 'Text' || s.inputMode === 'Voice') state.settings.inputMode = s.inputMode
      if (typeof s.darkTheme === 'boolean') state.settings.theme = s.darkTheme ? 'dark' : 'light'
      if (typeof s.morningAlert === 'boolean') state.settings.morningOn = s.morningAlert
      if (typeof s.middayNudge === 'boolean') state.settings.middayNudge = s.middayNudge
    }
    if (oldDraft) state.draft = oldDraft
    state.onboarded = true
    for (const day of Object.values(state.days)) reconcileDay(day)
    persist(state)
    void flushStorage().then(ok => {
      if (ok) for (const k of ['morningTasks','appSettings','nightEntryThought','nightEntryDate','missionCompleteDate','progressStats']) localStorage.removeItem(k)
    })
    return state
  } catch {
    throw new Error('Legacy storage could not be read')
  }
}

function load(): AppState {
  if (typeof localStorage === 'undefined') return freshState()
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) return sanitizeState(migrate(JSON.parse(stored)))
  return migrateV1() ?? freshState()
}

// ─── Store ────────────────────────────────────────────────────────────────────

let state: AppState = load()
const listeners = new Set<() => void>()

let replacing = false
let generation = 0
export const dataGeneration = () => generation
function commit(next: AppState) {
  state = next
  persist(state)
  listeners.forEach((l) => l())
}

export function getState(): AppState {
  return state
}

function update(fn: (draft: AppState) => void) {
  if (replacing) return
  const draft: AppState = {...state}
  const dates = new Set<string>()
  edits.set(draft,dates)
  fn(draft)
  edits.delete(draft)
  for (const date of dates) reconcileDay(draft.days[date])
  commit(draft)
}

export function useAppState(): AppState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

// ─── Toasts ───────────────────────────────────────────────────────────────────

export type ToastType = 'info' | 'success' | 'warning' | 'error'

export function toast(message: string, type: ToastType = 'info') {
  window.dispatchEvent(new CustomEvent('nn-toast', { detail: { message, type } }))
}

// ─── Streak upkeep ────────────────────────────────────────────────────────────

/** After anything that could change streaks or badges. */
function afterActivity(draft: AppState) {
  const today = logicalKey()
  const streak = computeStreak(draft, today)
  if (streak < draft.lastFreezeAwardStreak) draft.lastFreezeAwardStreak = 0
  if (streak > 0 && streak % 7 === 0 && draft.lastFreezeAwardStreak !== streak) {
    draft.lastFreezeAwardStreak = streak
    if (draft.freezes < 2) {
      draft.freezes += 1
      setTimeout(() => toast(`🧊 ${streak}-day streak! You earned a streak freeze.`, 'success'), 900)
    }
  }
}

/**
 * Runs when the app opens or the day changes: spends streak freezes on missed
 * days so a single off day doesn't wipe out a streak.
 */
export function rollover() {
  const today = logicalKey()
  const s = state
  let lastActive: string | null = null
  for (let i = 1; i <= 60; i++) {
    const key = addDays(today, -i)
    if (isActiveDay(s.days[key])) {
      lastActive = key
      break
    }
  }
  if (!lastActive) return
  const gap: string[] = []
  for (let key = addDays(lastActive, 1); key < today; key = addDays(key, 1)) {
    if (!s.frozenDates.includes(key)) gap.push(key)
  }
  if (gap.length === 0 || gap.length > s.freezes) return
  if (computeStreak(s, lastActive) < 2) return
  update((d) => {
    d.freezes -= gap.length
    d.frozenDates = [...d.frozenDates, ...gap].slice(-60)
  })
  setTimeout(() => toast(`🧊 Streak freeze used — your streak is safe.`, 'info'), 1200)
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export const actions = {
  updateSettings(patch: Partial<Settings>) {
    update((d) => {
      d.settings = { ...d.settings, ...patch }
    })
  },

  completeOnboarding() {
    update((d) => {
      d.onboarded = true
    })
  },

  setDraft(text: string) {
    if (replacing || text === state.draft) return
    commit({...state,draft:text})
  },

  addTask(date: string, text: string, priority: Priority, minutes: number) {
    update((d) => {
      const day = ensureDay(d, date)
      if (priority === 'high' && !allowHigh(day)) priority = 'medium'
      day.tasks.push({ id: uid(), text: text.trim().slice(0, 200), priority, minutes, done: false, source: 'manual', carried: 0, area: areaFromText(text) })
      day.completedAt = undefined
    })
  },

  toggleTask(date: string, id: string) {
    update((d) => {
      const day = ensureDay(d, date)
      const t = day.tasks.find((x) => x.id === id)
      if (!t) return
      t.done = !t.done
      t.doneAt = t.done ? now().getTime() : undefined
      if (t.done && (id === day.oneThingId || !day.oneThingId)) day.restRevealed = true
      if (id === day.oneThingId) day.oneThingDone = t.done
      const allDone = day.tasks.length > 0 && day.tasks.every((x) => x.done)
      day.completedAt = allDone ? (day.completedAt ?? now().getTime()) : undefined
      afterActivity(d)
    })
  },

  updateTask(date: string, id: string, patch: Partial<Pick<Task, 'text' | 'priority' | 'minutes'>>) {
    update((d) => {
      const t = ensureDay(d, date).tasks.find((x) => x.id === id)
      if (!t) return
      if (patch.priority === 'high' && t.priority !== 'high' && !allowHigh(d.days[date],id)) patch = {...patch,priority:t.priority}
      if (patch.text && patch.text !== t.text) {
        t.critical = undefined
        t.why = undefined
        if (d.days[date].oneThingId === id) d.days[date].quote = undefined
      }
      if (patch.priority && patch.priority !== t.priority) learnFromMove(d, t, patch.priority)
      if (patch.minutes !== undefined && patch.minutes !== t.minutes) delete t.beforeTrim
      Object.assign(t, patch)
    })
  },

  deleteTask(date: string, id: string) {
    update((d) => {
      const day = ensureDay(d, date)
      day.tasks = day.tasks.filter((x) => x.id !== id)
      if (day.tasks.length === 0 || !day.tasks.every((x) => x.done)) day.completedAt = undefined
    })
  },

  moveTask(date: string, id: string, toDate: string) {
    update((d) => {
      const day = ensureDay(d, date)
      const t = day.tasks.find((x) => x.id === id)
      if (!t) return
      day.tasks = day.tasks.filter((x) => x.id !== id)
      ensureDay(d, toDate).tasks.push({ ...t, carried: t.carried + 1 })
    })
  },

  /** Save the order and section of every unfinished task after a drag between High, Medium and Low. */
  arrange(date: string, items: { id: string; priority: Priority }[]) {
    update((d) => {
      const day = ensureDay(d, date)
      const byId = new Map(day.tasks.map((t) => [t.id, t]))
      const ordered: Task[] = []
      const promoted = items.find(i => i.priority === 'high' && byId.get(i.id)?.priority !== 'high')
      if (promoted && items.filter(i => i.priority === 'high').length > 2) {
        if (!allowHigh(day,promoted.id)) return
        items = items.map(i => i.priority === 'high' && i.id !== promoted.id && byId.get(i.id)?.priority === 'medium' ? {...i,priority:'medium'} : i)
      }
      for (const item of items) {
        const t = byId.get(item.id)
        if (!t || t.done) continue
        if (item.priority !== t.priority) learnFromMove(d, t, item.priority)
        t.priority = item.priority
        ordered.push(t)
      }
      const placed = new Set(ordered.map((t) => t.id))
      day.tasks = [...ordered, ...day.tasks.filter((t) => !t.done && !placed.has(t.id)), ...day.tasks.filter((t) => t.done)]
    })
  },

  applyTrim(date:string, snapshot:string, tasks:Task[]) {
    if (replacing || JSON.stringify(state.days[date]?.tasks) !== snapshot) return false
    const byId = new Map(tasks.map(t=>[t.id,t.minutes]))
    update(d=>{
      for (const t of ensureDay(d,date).tasks) {
        const minutes = byId.get(t.id)
        if (t.done || t.fixedTime || t.firm || t.priority==='high' || !minutes || !Number.isInteger(minutes) || minutes < 5 || minutes >= t.minutes) continue
        t.beforeTrim ??= t.minutes
        t.minutes = minutes
      }
    })
    return true
  },

  undoTrim(date:string) {
    update(d=>{
      for (const t of ensureDay(d,date).tasks) {
        if (t.beforeTrim === undefined) continue
        t.minutes = t.beforeTrim
        delete t.beforeTrim
      }
    })
  },

  setMission(
    targetDate: string,
    capturedOn: string,
    payload: { tasks: Task[]; thought: string; headline?: string; letGo?: string[]; oneThingId?: string; quote?: string; later?: { date: string; task: Task }[] },
    merge: boolean,
    seal: boolean,
  ) {
    update((d) => {
      const day = ensureDay(d, targetDate)
      // Tasks already on that day (added by hand or moved there) are always kept.
      const identity = (t:Task) => JSON.stringify([t.text.toLowerCase(),t.when ?? ''])
      const existing = new Set(day.tasks.map(identity))
      const added = payload.tasks.filter(t => {
        const key = identity(t)
        if (existing.has(key)) return false
        existing.add(key)
        return true
      })
      day.tasks.push(...added)
      if (merge) {
        day.thought = [day.thought, payload.thought].filter(Boolean).join('\n')
        day.letGo = [...(day.letGo ?? []), ...(payload.letGo ?? [])].slice(0, 6)
        day.headline = day.headline || payload.headline
      } else {
        day.thought = payload.thought
        day.letGo = payload.letGo
        day.headline = payload.headline
      }
      if (!day.oneThingId || !day.tasks.some((t) => t.id === day.oneThingId && !t.done)) {
        day.oneThingId = payload.oneThingId
        day.oneThingDone = false
        day.quote = payload.quote
      }
      const urgent = existing.size > added.length ? added.find(t => t.critical) : undefined
      reconcileDay(day, urgent?.id)
      if (day.oneThingId && day.oneThingId === payload.oneThingId) day.quote = payload.quote
      // The one thing leads the queue; after that the order is the user's to change.
      const lead = day.tasks.findIndex((t) => t.id === day.oneThingId)
      if (lead > 0) day.tasks.unshift(day.tasks.splice(lead, 1)[0])
      day.plannedAt = now().getTime()
      // Only a plan made at night with the daytime lock on is sealed until morning.
      day.openedAt = seal ? undefined : day.plannedAt
      day.briefSeen = Boolean(day.openedAt)
      day.restRevealed = false
      day.completedAt = undefined
      // Tasks the user placed on a later date go quietly onto that day's list.
      for (const item of payload.later ?? []) {
        const future = ensureDay(d, item.date)
        if (!future.tasks.some(t => identity(t) === identity(item.task))) future.tasks.push(item.task)
      }
      ensureDay(d, capturedOn).capturedAt = now().getTime()
      d.draft = ''
      d.parked = []
      afterActivity(d)
    })
  },

  openSeal(date: string) {
    update((d) => {
      const day = ensureDay(d, date)
      day.openedAt = now().getTime()
      day.briefSeen = true
    })
  },

  setNoteToSelf(date: string, text: string) {
    update((d) => {
      ensureDay(d, date).noteToSelf = text.trim().slice(0, 200) || undefined
    })
  },

  /** Pull chosen unfinished tasks from an earlier day into today. */
  resolveCarry(today: string, from: string, carryIds: string[]) {
    update((d) => {
      const day = ensureDay(d, today)
      const prev = d.days[from] && ensureDay(d,from)
      if (prev) {
        const moving = prev.tasks.filter((t) => carryIds.includes(t.id))
        prev.tasks = prev.tasks.filter((t) => !carryIds.includes(t.id))
        day.tasks.push(...moving.map((t) => ({ ...t, id: uid(), carried: t.carried + 1 })))
        if (moving.length) day.completedAt = undefined
      }
      day.carryResolved = true
    })
  },

  park(text: string) {
    const clean = text.trim().slice(0, 160)
    if (!clean) return
    update((d) => {
      d.parked = [...d.parked, clean]
    })
  },

  unpark(index: number) {
    update((d) => {
      d.parked = d.parked.filter((_,i)=>i!==index)
    })
  },

  setCoach(text: string, week: string, requestedAt = generation) {
    if (requestedAt !== generation || week !== logicalKey()) return
    update((d) => {
      d.coach = { text, week }
    })
  },

  /** Forget what was learned from moves; the quiz answers stay. */
  resetLearning() {
    update((d) => {
      d.learning = {}
    })
  },

  resetProgress() {
    generation++
    update((d) => {
      d.days = {}
      d.badges = {}
      d.frozenDates = []
      d.freezes = 1
      d.lastFreezeAwardStreak = 0
      d.coach = undefined
    })
  },

  async deleteEverything() {
    if (replacing) return false
    replacing = true
    generation++
    try {
      await clearAllStorage()
      state = freshState()
      listeners.forEach(l => l())
      return true
    } catch { return false }
    finally { replacing = false }
  },

  exportData(): string {
    return JSON.stringify({ app: 'ActNote', exportedAt: new Date().toISOString(), data: state }, null, 2)
  },

  async importData(json: string) {
    if (replacing) return false
    replacing = true
    try {
      const parsed = JSON.parse(json)
      if (parsed.app && !['ActNote','NightNote'].includes(parsed.app)) return false
      const data = parsed.app ? parsed.data : parsed
      if (!validBackup(data)) return false
      const next = { ...sanitizeState(migrate(data)), onboarded: true }
      generation++
      persist(next)
      if (!await flushStorage()) {
        persist(state)
        await flushStorage()
        return false
      }
      state = next
      listeners.forEach(l => l())
      return true
    } catch {
      return false
    } finally { replacing = false }
  },
}
