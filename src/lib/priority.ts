// How ActNote decides High / Medium / Low, for this particular person. Engine v4.
//
// Built from 32 research reports (docs/research/DIGEST.md). The AI reports facts about
// each task, judged neutrally; this file adds the person's preferences exactly once,
// packs a realistic day, picks the main task and explains each High in a few words.
//
//   score = stakes        high 5 · medium 2.5 · low 0              (consequence comes first)
//         + urgency       overdue 3.5 · otherwise 3 × (2/3)^days, damped for trivial work
//         + waiting       1.5, or 0.75 when the stakes are low
//         + stressed      1, or 0.5 when the stakes are low (a late-night mood is a hint, not a fact)
//         + preference    quiz area #1 1.5 · #2/#3 0.75, plus what they taught the app (−0.5…0.75),
//                         plus a small "regret shield" (0.5 / 0.25) for things that matter to them
//                         but have no deadline to protect them; together at most +2
//   Pushing a task again and again adds nothing: it signals friction, so it gets a nudge instead.
//
//   High      at most 2 (1 on a day with 75 minutes or less). Needs real substance: stakes ≥ medium,
//             or someone waiting and due within a day. First ≥ 5, second ≥ 6.5 and it must fit.
//             A task moved 5+ times stays out of High unless it is high stakes and due within a day.
//   Medium    score ≥ 2.5, or anything they said must happen on the plan day, if it fits the day;
//             at most 5 with High (4 on a short day). Quick tasks can use limited buffer time.
//             High stakes due within a day is never Low. One short self-care task may stay.
//   Low       the rest: optional, preference-only, and what does not fit.
//   Fixed appointments sit in Medium, never Low, never High, and do not use flexible time.
//
// The day is packed to 85% of the flexible time, with longer tasks padded
// (planning fallacy), so the plan survives a normal day's interruptions.
//
// Main task: from High. A substantial task due on the plan day wins if it is within
// 2 points of the top; close calls (1 point) follow the person's style.

import { LEARN_MIN, LEARN_MAX } from './priorityLearning'
import type { Priority, Task } from './store'
import { AREA_LABEL, LIFE_AREAS, type LifeArea, type PriorityProfile, type Regret } from './profile'

export interface Signals {
  /** Days from the plan day to the deadline; 0 = must happen on the plan day; negative = overdue; null = none. */
  dueIn: number | null
  /** What skipping it costs, judged without anyone's preferences. */
  stakes: 'high' | 'medium' | 'low'
  /** Someone is waiting on it, depends on it, or was promised it. */
  others: boolean
  /** The user emphasised it (must, urgent, !!). */
  stressed: boolean
  /** An appointment at a set time: it happens anyway, so it is never pushed out of the day. */
  fixedTime: boolean
  /** An idea or a "maybe". */
  optional: boolean
  /** How many times it has already been pushed to another day. */
  pushed: number
  /** The area of life the task belongs to. */
  area?: LifeArea
  /** The model's own guess, used only when the facts above are missing. */
  guess?: Priority
}

/** The parts of the profile that change ranking. */
export type RankingProfile = Pick<PriorityProfile, 'focus' | 'regrets' | 'dayStyle'>

export interface DayOptions {
  profile?: RankingProfile
  /** What the person has taught the app about each area by moving tasks. */
  learned?: (area: LifeArea) => number
  /** Flexible minutes the day can hold (appointments excluded). Undefined means no packing. */
  budget?: number
  /** Earlier commitments on this date. Count them without changing the user's choices. */
  existing?: readonly Task[]
  /** Actual clock time left today, before open appointments. */
  clockMinutes?: number
}

const STAKES = { high: 5, medium: 2.5, low: 0 } as const
const FOCUS_POINTS = [1.5, 0.75, 0.75]
const PREFERENCE_MAX = 2
const FIRST_HIGH_MIN = 5
const SECOND_HIGH_MIN = 6.5
const MEDIUM_MIN = 2.5
const MAIN_DUE_WINDOW = 2
const CLOSE_CALL = 1
const PACK_TO = 0.85
const SHORT_DAY = 75
const SELF_CARE_MAX_MINUTES = 30
const QUICK_MINUTES = 15
const QUICK_EXTRA = 2
const PROTECTED_MAX_MINUTES = 30
const QUICK_WIN_WINDOW = 2
const TRANSITION_MINUTES = 15
export const DAY_ENDS_AT_HOUR = 23

/** Estimate a comparable day only after enough observations. Use a gradual
 * blend so a single unusual weekend cannot set the next weekend's budget. */
export function typicalMinutes(all: number[], comparable: number[]): number {
  const median = (xs: number[]) => {
    const sorted = xs.slice().sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  }
  if (!all.length) return 0
  const baseline = median(all)
  if (all.length < 7 || comparable.length < 4) return Math.round(baseline)
  const weight = Math.min(0.75, comparable.length / 10)
  return Math.round(baseline + weight * (median(comparable) - baseline))
}

/** Count overlapping commitments once. Unknown times reserve their full estimate.
 * The quiz already excludes appointments, so this only limits the remaining clock. */
function freeClock(events: Task[], remaining: number | undefined): number {
  if (remaining === undefined) return Infinity
  const end = DAY_ENDS_AT_HOUR * 60
  const now = end - remaining
  const intervals: [number, number][] = []
  let reserved = 0
  for (const t of events) {
    const m = /^(?:at )?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)$/i.exec(t.when?.trim() ?? '')
    if (!m) {
      reserved += t.minutes + TRANSITION_MINUTES
      continue
    }
    const hour = Number(m[1]) % 12 + (m[3].toLowerCase() === 'pm' ? 12 : 0)
    const start = hour * 60 + Number(m[2] ?? 0)
    intervals.push([start, Math.min(end, start + t.minutes + TRANSITION_MINUTES)])
  }
  let through = now
  for (const [start, finish] of intervals.sort((a, b) => a[0] - b[0])) {
    reserved += Math.max(0, finish - Math.max(start, through))
    through = Math.max(through, finish)
  }
  return Math.max(0, remaining - reserved)
}

const imminent = (s: Signals) => s.dueIn !== null && s.dueIn <= 1
const mandatory = (s: Signals) => !s.optional && !s.fixedTime && s.stakes === 'high' && imminent(s)
const critical = (s: Signals) => mandatory(s) && s.dueIn !== null && s.dueIn <= 0

function urgencyOf(s: Signals): number {
  if (s.fixedTime) return 0
  // Undated promises get a small prompt, never an invented deadline.
  if (s.dueIn === null) return s.others ? 0.75 : 0
  const pressure = s.dueIn < 0 ? 3.5 : 3 * (2 / 3) ** s.dueIn
  return pressure * (s.stakes === 'low' && !s.others ? 0.6 : 1)
}

/** Minutes a task really needs when packing the day: people underestimate longer work. */
export const packedMinutes = (m: number) => (m < 20 ? m : m <= 60 ? (m * 11) / 10 : (m * 5) / 4)

/** Which of the person's regrets this task touches, only where nothing else protects it. */
function regretMatch(r: Regret, s: Signals, profile: RankingProfile): boolean {
  if (r === 'deadlines') return s.stakes !== 'low' && s.dueIn !== null && s.dueIn >= 2 && s.dueIn <= 5
  if (r === 'people') return s.others && (s.dueIn === null || s.dueIn >= 2)
  if (r === 'goals') return s.dueIn === null && Boolean(s.area && profile.focus.includes(s.area))
  return s.area === 'health' && (s.dueIn === null || s.dueIn >= 2)
}

export interface Score {
  total: number
  areaPoints: number
  regretPoints: number
  learnedPoints: number
}

export function scoreOf(s: Signals, opts: Pick<DayOptions, 'profile' | 'learned'> = {}): Score {
  const none = { areaPoints: 0, regretPoints: 0, learnedPoints: 0 }
  if (s.optional) return { total: s.stressed ? 1 : 0, ...none }
  const low = s.stakes === 'low'
  let total = STAKES[s.stakes] + urgencyOf(s)
  if (s.others) total += low ? 0.75 : 1.5
  if (s.stressed) total += low ? 0.5 : 1

  const { profile, learned } = opts
  let areaPoints = 0
  let learnedPoints = 0
  if (s.area) {
    const rank = profile ? profile.focus.indexOf(s.area) : -1
    const focus = FOCUS_POINTS[rank] ?? 0
    const adjustment = learned?.(s.area) ?? 0
    // A negative correction can soften a preference, never erase a real consequence.
    const delta = Number.isFinite(adjustment) ? Math.min(LEARN_MAX, Math.max(LEARN_MIN, adjustment)) : 0
    areaPoints = Math.min(PREFERENCE_MAX, Math.max(0, focus + delta))
    learnedPoints = areaPoints - focus
  }
  let regretPoints = 0
  if (profile) profile.regrets.forEach((r, i) => regretMatch(r, s, profile) && (regretPoints = Math.max(regretPoints, i === 0 ? 0.5 : 0.25)))
  regretPoints = Math.min(regretPoints, PREFERENCE_MAX - areaPoints)
  const preference = areaPoints + regretPoints
  return { total: Math.round((total + preference) * 100) / 100, areaPoints, regretPoints, learnedPoints }
}

/** Real substance: preference or mood alone never makes a task High. */
function eligibleForHigh(s: Signals): boolean {
  if (s.optional || s.fixedTime) return false
  if (s.pushed >= 5 && !mandatory(s)) return false
  return s.stakes !== 'low' || (s.others && s.dueIn !== null && s.dueIn <= 1)
}

interface Row {
  task: Task
  signals: Signals
  score: Score
  index: number
}

export interface DayPlan {
  /** In display order: High, Medium, Low. */
  tasks: Task[]
  oneThingId?: string
  scores: Map<string, number>
  /** A short reason for each High, and a nudge for tasks moved again and again. */
  why: Map<string, string>
  /** Tasks that would have been Medium but did not fit the day. */
  demoted: number
  /** Flexible minutes requested and protected. Fixed events are outside the quiz budget. */
  available: number
  plannedMinutes: number
  total: number
  protectedMinutes: number
}

/**
 * Sets each task's priority, packs the day, picks the main task and orders the list.
 * The same function runs for AI plans and for the offline planner, so equal facts
 * always give equal sections.
 */
export function planDay(items: { task: Task; signals: Signals }[], opts: DayOptions = {}): DayPlan {
  const rows: Row[] = items.map(({ task, signals }, index) => ({ task, signals, score: scoreOf(signals, opts), index }))
  const due = (r: Row) => r.signals.fixedTime ? Infinity : (r.signals.dueIn ?? Infinity)
  // A real loss today must survive even on a one-High day.
  const base = (a: Row, b: Row) => Number(critical(b.signals)) - Number(critical(a.signals)) ||
    b.score.total - a.score.total || due(a) - due(b) || a.index - b.index
  rows.sort(base)

  const existing = opts.existing ?? []
  const open = existing.filter(t => !t.done && !t.fixedTime && t.priority !== 'low')
  const completed = existing.reduce((n, t) => n + (t.done && !t.fixedTime ? t.minutes : 0), 0)
  // Fixed events are already excluded from flexible hours. Only the physical clock
  // needs an additional reservation for the event itself and a transition.
  const events = [...existing.filter(t => !t.done && t.fixedTime), ...rows.filter(r => r.signals.fixedTime).map(r => r.task)]
  const clock = freeClock(events, opts.clockMinutes)
  const budget = Math.max(0, Math.min((opts.budget ?? Infinity) - completed, clock))
  const available = Math.max(0, budget - open.reduce((n, t) => n + t.minutes, 0))
  let left = budget * PACK_TO - open.reduce((n, t) => n + packedMinutes(t.minutes), 0)
  let plannedMinutes = 0
  let planned = open.length
  const maxPlanned = budget < 120 ? 4 : 5
  const fits = (r: Row) => packedMinutes(r.task.minutes) <= left
  const take = (r: Row) => {
    left -= packedMinutes(r.task.minutes)
    plannedMinutes += r.task.minutes
    planned++
  }

  const existingHighs = existing.filter(t => !t.done && t.priority === 'high').length
  const highSlots = Math.max(0, (budget <= SHORT_DAY ? 1 : 2) - existingHighs)
  const high = new Set<Row>()
  const protectedRows = new Set(rows.filter(r => mandatory(r.signals)))
  // Charge every hard deadline before admitting discretionary work. An overloaded
  // deadline stays visible in Medium even if this exceeds the normal count cap.
  for (const r of protectedRows) take(r)
  const profile = opts.profile
  if (highSlots) {
    // Apply the main-task deadline window before the second-slot threshold can
    // exclude a close, due-now candidate. Never let a trivial errand jump the queue.
    const candidates = rows.filter(r => eligibleForHigh(r.signals) && r.score.total >= FIRST_HIGH_MIN)
    const urgent = candidates.find(r => due(r) <= 0 && r.signals.stakes !== 'low' &&
      r.score.total >= candidates[0].score.total - MAIN_DUE_WINDOW && (protectedRows.has(r) || fits(r)))
    const orderedCandidates = urgent && !critical(candidates[0].signals) ? [urgent, ...candidates.filter(r => r !== urgent)] : candidates
    for (const r of orderedCandidates) {
      if (high.size === highSlots) break
      const first = !high.size && !existingHighs
      if (!first && r.score.total < SECOND_HIGH_MIN) continue
      if (!protectedRows.has(r)) {
        if (!available || planned >= maxPlanned || (!fits(r) && (!first || planned > 0))) continue
        take(r)
        protectedRows.add(r)
      } else if (!first && left < 0) continue
      high.add(r)
    }
  }

  let quickExtra = 0
  let shieldUsed = false
  let selfCare = false
  let demoted = 0
  for (const r of rows) {
    const { task, signals: s } = r
    task.fixedTime = s.fixedTime || undefined
    task.critical = critical(s) || undefined
    task.eligibleMain = !s.optional && !s.fixedTime
    task.firm = s.fixedTime || imminent(s) || s.stakes === 'high' || undefined
    if (high.has(r)) task.priority = 'high'
    else if (protectedRows.has(r) || s.fixedTime) task.priority = 'medium'
    else task.priority = 'low'
  }

  // Fill in passes. A bonus task must never crowd out a scored commitment.
  for (const r of rows) {
    const { task, signals: s } = r
    if (task.priority !== 'low' || s.optional) continue
    const shield = !shieldUsed && !s.fixedTime && task.minutes <= PROTECTED_MAX_MINUTES &&
      Boolean((s.area && s.area === profile?.focus[0]) || r.score.regretPoints >= 0.5)
    // What they said matters most needs no deadline to earn its place: that is the point of the shield.
    const qualified = r.score.total >= MEDIUM_MIN || due(r) <= 0 || shield
    if (!qualified) continue
    const quick = task.minutes <= QUICK_MINUTES && quickExtra < QUICK_EXTRA
    // Small exceptions spend the interruption buffer, never the same minute twice.
    // Quick extras must fit the buffer; the one shielded task may stretch a full day, as promised.
    if (planned >= maxPlanned || (!fits(r) && !shield && (!quick || plannedMinutes + task.minutes > available))) {
      demoted++
      continue
    }
    if (!fits(r)) {
      if (shield) shieldUsed = true
      else quickExtra++
    }
    take(r)
    task.priority = 'medium'
  }
  for (const r of rows) {
    if (planned >= maxPlanned) break
    const { task, signals: s } = r
    if (task.priority !== 'low' || !fits(r)) continue
    if (s.optional) {
      if (selfCare || s.area !== 'health' || task.minutes > SELF_CARE_MAX_MINUTES) continue
      selfCare = true
    } else if (!(s.area && profile?.focus.includes(s.area))) continue
    task.priority = 'medium'
    take(r)
  }

  const style = opts.profile?.dayStyle
  const one = chooseOne(rows, style)
  const within = (a: Row, b: Row) => (style === 'quick' ? a.task.minutes - b.task.minutes : style === 'due' ? due(a) - due(b) : 0) || base(a, b)
  const rank = { high: 0, medium: 1, low: 2 } as const
  const ordered = rows.slice().sort((a, b) => rank[a.task.priority] - rank[b.task.priority] || (a === one ? -1 : b === one ? 1 : within(a, b)))

  const why = new Map<string, string>()
  for (const r of rows) {
    const line = r.task.priority === 'high' ? whyLine(r, opts.profile) : nudgeFor(r.signals)
    if (line) why.set(r.task.id, line)
  }

  const protectedMinutes = rows.filter((r) => protectedRows.has(r)).reduce((n, r) => n + r.task.minutes, 0)
  return {
    tasks: ordered.map((r) => r.task),
    oneThingId: one?.task.id,
    scores: new Map(rows.map((r) => [r.task.id, r.score.total])),
    why,
    demoted,
    available,
    plannedMinutes,
    total: rows.reduce((n, r) => n + (r.signals.fixedTime || r.signals.optional && r.task.priority === 'low' ? 0 : r.task.minutes), 0),
    protectedMinutes,
  }
}

/** The task that leads the day and the morning message. */
function chooseOne(rows: Row[], style: RankingProfile['dayStyle'] | undefined): Row | undefined {
  const usable = (p: Priority) => rows.filter((r) => r.task.priority === p && !r.signals.optional && !r.signals.fixedTime)
  const pool = [usable('high'), usable('medium'), usable('low')].find((xs) => xs.length) ?? []
  if (!pool.length) return undefined
  const urgent = pool.filter(r => critical(r.signals))
  const top = Math.max(...pool.map((r) => r.score.total))
  // Due on the plan day and actually consequential: it wins if it is close enough to the top.
  const dueNow = pool.filter((r) => (r.signals.dueIn ?? 99) <= 0 && (r.signals.stakes !== 'low' || r.signals.others) && r.score.total >= top - MAIN_DUE_WINDOW)
  const options = urgent.length ? urgent : dueNow.length ? dueNow : pool
  const best = Math.max(...options.map((r) => r.score.total))
  const close = options.filter((r) => r.score.total >= best - (style === 'quick' && r.task.minutes <= 20 ? QUICK_WIN_WINDOW : CLOSE_CALL))
  // Biggest thing first by default; a quick win or the nearest deadline if that is their style.
  const key = (r: Row) => (style === 'quick' ? r.task.minutes : style === 'due' ? (r.signals.dueIn ?? 99) : -r.task.minutes)
  return close.sort((a, b) => key(a) - key(b) || b.score.total - a.score.total || a.index - b.index)[0]
}

/** For a task moved again and again: a kinder next step instead of a higher score. */
function nudgeFor(s: Signals): string | undefined {
  if (s.fixedTime || s.optional || s.pushed < 2) return undefined
  if (s.pushed === 2) return 'Moved twice · pick a 10-min first step'
  if (s.pushed <= 4) return `Moved ${s.pushed} times · make it smaller?`
  return `Moved ${s.pushed} times · shrink it or let it go?`
}

/** Up to two short reasons, at most 48 characters: a fact first, then what is personal. */
function whyLine(r: Row, profile: RankingProfile | undefined): string {
  const s = r.signals
  const facts: string[] = []
  if (s.dueIn !== null && !s.fixedTime && s.dueIn <= 5) facts.push(s.dueIn < 0 ? 'Overdue' : s.dueIn === 0 ? 'Due today' : s.dueIn === 1 ? 'Due tomorrow' : r.task.when?.startsWith('due ') ? `Due ${r.task.when.slice(4)}` : `Due in ${s.dueIn} days`)
  if (s.others) facts.push('Someone is waiting')
  if (s.stakes === 'high') facts.push('Big cost if skipped')
  if (s.stressed) facts.push('You stressed it')

  const personal: string[] = []
  if (s.area && profile) {
    const rank = profile.focus.indexOf(s.area)
    if (rank >= 0) personal.push(`${AREA_LABEL[s.area].label} is your #${rank + 1}`)
  }
  if (s.area && r.score.learnedPoints >= 0.3) personal.push(`You often move ${AREA_LABEL[s.area].label} up`)
  if (profile && r.score.regretPoints > 0) {
    const r0 = profile.regrets.find((x) => regretMatch(x, s, profile))
    if (r0 === 'people' && !facts.includes('Someone is waiting')) personal.push('Promises matter to you')
    if (r0 === 'health') personal.push('Self-care matters to you')
    if (r0 === 'goals') personal.push('Long-term goals matter to you')
    if (r0 === 'deadlines') personal.push('Starting early protects it')
  }

  const parts = [facts[0], personal[0] ?? facts[1]].filter(Boolean) as string[]
  if (!parts.length) parts.push('Top priority today')
  const line = parts.join(' · ')
  return line.length <= 48 ? line : parts[0].slice(0, 48)
}

// ─── Reading facts ───────────────────────────────────────────────────────────

const AREA_WORDS: [LifeArea, RegExp][] = [
  ['study', /\b(exams?|test|quiz|assignments?|essay|scholarship|homework|lecture|class|study|revise|revision|notes|semester|college|school|university|lab|thesis|syllabus|padhai|padhna|pariksha|internal assessment)\b/],
  ['work', /\b(production bug|outage|ppt|boss|clients?|meeting|office|report|presentation|slides|deck|invoice|manager|colleague|standup|job|interview|resume|cv|linkedin|internship|daftar|naukri)\b/],
  ['business', /\b(startup|launch|customers?|sales|product|landing page|marketing|instagram|shop|store|orders?|pitch|investors?|tender|dukaan|dhandha)\b/],
  ['health', /\b(gym|workout|run|running|walk|yoga|doctor|dentist|medicines?|prescription|meds|sleep|diet|meditat\w*|therapy|hospital|checkup|exercise|sehat|kasrat|self ?care)\b/],
  ['family', /\b(mom|mum|mother|amma|dad|father|mummy|papa|parents|sister|brother|bhai|didi|grandma|grandpa|nani|dadi|family|kids?|son|daughter|wife|husband|relatives?)\b/],
  ['social', /\b(friends?|party|birthday|dinner with|lunch with|catch up|hang out|date|dost)\b/],
  ['money', /\b(pay|bill|bills|rent|bank|card|fees?|tax|gst|itr|loan|emi|budget|salary|refund|insurance|upi|kiraya|kisht)\b/],
  ['learning', /\b(course|tutorial|learn|practi[cs]e|duolingo|coding|leetcode|seekhna|chapter)\b/],
  ['creative', /\b(draw|drawing|paint|painting|sketch\w*|design|blog|music|guitar|song|video|edit|photos?|craft|gaana)\b/],
  ['home', /\b(clean|laundry|groceries|grocery|vegetables|cook|dishes|tidy|repair|plumber|electricity|fridge|bathroom|sweep|room|house|shopping|safai)\b/],
]

/** The area of life a task most likely belongs to, from its words (the most specific match wins). */
export function areaFromText(text: string): LifeArea | undefined {
  const t = text.toLowerCase().normalize('NFKC')
  if (/\b(?:pay|settle)\b.{0,32}\b(?:bill|rent|fees?|emi|invoice)\b/.test(t)) return 'money'
  if (/\b(?:exam|tuition|college) (?:form|fees?)\b/.test(t)) return 'study'
  let best: { area: LifeArea; len: number; at: number } | undefined
  for (const [area, re] of AREA_WORDS) {
    const m = re.exec(t)
    if (m && (!best || m[0].length > best.len || (m[0].length === best.len && m.index < best.at))) best = { area, len: m[0].length, at: m.index }
  }
  return best?.area
}

/** Narrow consequence cues shared by offline extraction and model corrections.
 * A family name, an acronym or a generic reminder is insufficient evidence. */
function hardConsequence(t: string): boolean {
  return /\b(?:refill|renew|collect|pick up|buy|get)\b.{0,32}\b(?:medicines?|meds|prescription|insulin)\b/.test(t) ||
    /\b(?:medicines?|meds|insulin|prescription)\b.{0,36}\b(?:refill|runs? out|ran out|running out)\b/.test(t) ||
    /\bbill\b.{0,28}\b(?:due|cutoff|cut[ -]off|last date|disconnection)\b/.test(t) ||
    /\b(?:file|submit|pay)\b.{0,28}\b(?:gst|itr|tax|income tax|exam fees?|tuition fees?)\b/.test(t) ||
    /\b(?:assignment|thesis|essay|lab record|scholarship form)\b.{0,32}\b(?:due|deadline|submit)\b/.test(t)
}

/** Facts guessed from the words alone, for the on-device planner and for answers missing them. */
export function signalsFromText(text: string, pushed = 0): Signals {
  const t = text.normalize('NFKC').toLowerCase().replace(/’/g, "'")
  const optional = /\b(maybe|if (?:i (?:have|get) )?time|someday|eventually|might|could try|would be nice|shayad|time mila toh)\b/.test(t)
  // Emphasis: real words, not acronyms like EMI or UPI.
  const emphasis = t.replace(/\b(?:not|isn't|is not|no longer)\s+(?:urgent|important|a priority)\b/g, '')
  const stressed = /\b(must|urgent|asap|seriously|important|last date|don'?t forget|zaroor|pakka)\b|!!/.test(emphasis)
  const high = hardConsequence(t) || /\b(exams?|submit|interview|rent|fees?|tax (?:return|filing)|gst (?:return|filing)|file itr|last date|late fee|pay a fine|visa|passport|application|tender|graded|licen[cs]e|expires?|or (?:i |we )?lose)\b/.test(t) ||
    /\b(?:study|revise|prepare)\b.{0,30}\b(?:test|quiz)\b/.test(t)
  const low = /\b(tidy|organi[sz]e|browse|scroll|sort .* by colou?r|check out|reply to (?:the )?(?:whatsapp|society|group) (?:chat|group))\b/.test(t)
  // Someone must actually be waiting; a name or a call alone is not enough.
  const reliance = t.replace(/\b(?:i(?:'m| am| was)?|we(?:'re| are| were)?|not|nobody(?: is)?|no one(?: is)?)\s+waiting\b/g, '')
  const others = /\b(waiting|waits|depends on|promised|intezaar|wait kar)\b/.test(reliance)
  const preparation = /\b(?:prepare|study|revise|book|schedule|arrange|reschedule|confirm|cancel)\b/.test(t)
  const fixedTime = !optional && !preparation && !/\b(by|before|due)\s+\d/.test(t) && /\b(appointment|dentist|doctor|meeting|interview|class|flight|train|exam|ceremony|lunch|wedding|puja)\b/.test(t) && /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/.test(t)
  const today = /\b(today|tonight|aaj|(?:by|before|due) \d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm) (?:deadline|tak))\b/.test(t)
  const overdue = /\b(overdue|past due|due yesterday)\b/.test(t)
  return { dueIn: overdue ? -1 : today ? 0 : null, stakes: high ? 'high' : low ? 'low' : 'medium', others, stressed, fixedTime, optional, pushed, area: areaFromText(text) }
}

/** Reads the model's facts for one task, filling gaps from the words. */
export function signalsFromModel(raw: any, text: string, dueIn: number | null, pushed: number): Signals {
  const guess: Priority | undefined = ['high', 'medium', 'low'].includes(raw?.priority) ? raw.priority : undefined
  const fromText = signalsFromText(text, pushed)
  const stakes = ['high', 'medium', 'low'].includes(raw?.stakes) ? raw.stakes : fromText.stakes
  const datedCost = dueIn !== null && /\b(?:bill|assignment|thesis|essay|lab record|scholarship form)\b/i.test(text)
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
  return {
    dueIn: dueIn ?? fromText.dueIn,
    stakes: datedCost || hardConsequence(text.toLowerCase()) ? 'high' : stakes,
    others: bool(raw?.others, fromText.others),
    stressed: bool(raw?.stressed, fromText.stressed),
    fixedTime: bool(raw?.fixedTime, fromText.fixedTime),
    optional: bool(raw?.optional, fromText.optional),
    pushed,
    area: LIFE_AREAS.includes(raw?.area) ? raw.area : fromText.area,
    guess,
  }
}

/** Priority for a task that sits alone on a later day (an appointment or a later commitment). */
export function standalonePriority(s: Signals, opts: Pick<DayOptions, 'profile' | 'learned'> = {}): Priority {
  if (s.fixedTime) return 'medium'
  if (s.optional) return 'low'
  const score = scoreOf(s, opts).total
  return eligibleForHigh(s) && score >= SECOND_HIGH_MIN ? 'high' : score >= MEDIUM_MIN ? 'medium' : 'low'
}
