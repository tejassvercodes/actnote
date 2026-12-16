// How ActNote decides High / Medium / Low, for this particular person. Engine v3.
//
// Built from 32 research reports (docs/research/DIGEST.md). The AI reports facts about
// each task, judged neutrally; this file adds the person's preferences exactly once,
// packs a realistic day, picks the main task and explains each High in a few words.
//
//   score = stakes        high 5 · medium 2.5 · low 0              (consequence comes first)
//         + urgency       overdue 3.5 · plan day 3 · next day 2 · in 2 days 1.25 · in 3 days 0.75
//                         · in 4–5 days 0.4 for high stakes only (time to prepare);
//                         ×0.6 for low stakes unless someone is waiting (the "mere urgency" trap)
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
//             at most 5 with High (4 on a short day). Up to 2 quick tasks (≤ 15 min) still fit a full day.
//             High stakes due within a day is never Low. One short self-care task may stay.
//   Low       the rest: optional, preference-only, and what does not fit.
//   Fixed appointments sit in Medium, never Low, never High, and do not use flexible time.
//
// The day is packed to 80% of the flexible time, with longer tasks padded
// (planning fallacy), so the plan survives a normal day's interruptions.
//
// Main task: from High. A substantial task due on the plan day wins if it is within
// 2 points of the top; close calls (1 point) follow the person's style.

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
}

const STAKES = { high: 5, medium: 2.5, low: 0 } as const
const FOCUS_POINTS = [1.5, 0.75, 0.75]
const PREFERENCE_MAX = 2
const AREA_MIN = -0.5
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

const isFirm = (s: Signals) => s.stakes !== 'low' && s.dueIn !== null && s.dueIn <= 1

function urgencyOf(s: Signals): number {
  if (s.fixedTime) return 0
  // Someone actively waiting with no stated date: soon, though not as pressing as a real deadline.
  const d = s.dueIn ?? (s.others ? 3 : null)
  if (d === null) return 0
  let u = d < 0 ? 3.5 : d === 0 ? 3 : d === 1 ? 2 : d === 2 ? 1.25 : d === 3 ? 0.75 : d <= 5 && s.stakes === 'high' ? 0.4 : 0
  if (s.stakes === 'low' && !s.others) u *= 0.6
  return u
}

/** Minutes a task really needs when packing the day: people underestimate longer work. */
export const packedMinutes = (m: number) => (m < 20 ? m : m <= 60 ? m * 1.1 : m * 1.25)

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
    learnedPoints = learned?.(s.area) ?? 0
    areaPoints = Math.max(AREA_MIN, (rank >= 0 ? FOCUS_POINTS[rank] : 0) + learnedPoints)
  }
  let regretPoints = 0
  if (profile) profile.regrets.forEach((r, i) => regretMatch(r, s, profile) && (regretPoints = Math.max(regretPoints, i === 0 ? 0.5 : 0.25)))
  const preference = Math.min(PREFERENCE_MAX, areaPoints + regretPoints)
  return { total: Math.round((total + preference) * 100) / 100, areaPoints, regretPoints, learnedPoints }
}

/** Real substance: preference or mood alone never makes a task High. */
function eligibleForHigh(s: Signals): boolean {
  if (s.optional || s.fixedTime) return false
  if (s.pushed >= 5 && !(s.stakes === 'high' && s.dueIn !== null && s.dueIn <= 1)) return false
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
  /** Minutes of work the plan holds, and of protected work (High and appointments). */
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
  const due = (r: Row) => (r.signals.fixedTime ? 99 : (r.signals.dueIn ?? 99))
  const base = (a: Row, b: Row) => b.score.total - a.score.total || due(a) - due(b) || a.index - b.index
  rows.sort(base)

  const budget = opts.budget
  let left = budget === undefined ? Infinity : budget * PACK_TO
  const fits = (r: Row) => packedMinutes(r.task.minutes) <= left
  const take = (r: Row) => (left -= packedMinutes(r.task.minutes))

  // High: scarce on purpose. One on a short day, otherwise at most two.
  const maxHigh = budget !== undefined && budget <= SHORT_DAY ? 1 : 2
  const high: Row[] = []
  const first = rows.find((r) => eligibleForHigh(r.signals) && r.score.total >= FIRST_HIGH_MIN)
  if (first) {
    high.push(first)
    take(first)
    const second = maxHigh > 1 ? rows.find((r) => r !== first && eligibleForHigh(r.signals) && r.score.total >= SECOND_HIGH_MIN && fits(r)) : undefined
    if (second) {
      high.push(second)
      take(second)
    }
  }

  // Medium: what fits the rest of the day, most pressing first, within a small count.
  const maxPlanned = budget !== undefined && budget < 120 ? 4 : 5
  let planned = high.length
  let selfCare = 0
  let quickExtra = 0
  let demoted = 0
  // One short task from what they said matters most is kept even on a full day (their "omission shield").
  const profile = opts.profile
  const matters = (r: Row) =>
    Boolean(profile) && !r.signals.fixedTime && r.task.minutes <= PROTECTED_MAX_MINUTES &&
    ((r.signals.area !== undefined && profile!.focus[0] === r.signals.area) || (profile!.regrets[0] !== undefined && r.score.regretPoints >= 0.5))
  let protectedOne = false
  for (const r of rows) {
    const s = r.signals
    let p: Priority
    if (high.includes(r)) p = 'high'
    else if (s.fixedTime) p = 'medium'
    else if (s.optional) {
      // One short, restorative task may stay in the day.
      if (s.area === 'health' && r.task.minutes <= SELF_CARE_MAX_MINUTES && !selfCare && fits(r) && planned < maxPlanned) {
        selfCare++
        planned++
        take(r)
        p = 'medium'
      } else p = 'low'
    } else if (s.stakes === 'high' && s.dueIn !== null && s.dueIn <= 1) {
      // Never let something this costly and this close fall to Low.
      planned++
      take(r)
      p = 'medium'
    } else if (r.score.total >= MEDIUM_MIN || (s.dueIn !== null && s.dueIn <= 0)) {
      // Low stakes keep a low score, so they rank last, but what they said must happen that day stays in it.
      if (fits(r) && planned < maxPlanned) {
        planned++
        take(r)
        p = 'medium'
      } else if (!protectedOne && matters(r) && planned < maxPlanned) {
        protectedOne = true
        planned++
        p = 'medium'
      } else if (r.task.minutes <= QUICK_MINUTES && quickExtra < QUICK_EXTRA && planned < maxPlanned) {
        // A full day still has room for a quick call or a payment.
        quickExtra++
        planned++
        p = 'medium'
      } else {
        p = 'low'
        demoted++
      }
    } else if (!protectedOne && !s.optional && matters(r) && planned < maxPlanned) {
      protectedOne = true
      planned++
      if (fits(r)) take(r)
      p = 'medium'
    } else p = 'low'
    r.task.priority = p
    r.task.firm = isFirm(s) || s.stakes === 'high' ? true : undefined
  }
  // Room left over: fill it with what they care about, best first, never optional or appointments.
  for (const r of rows) {
    if (planned >= maxPlanned) break
    const s = r.signals
    if (r.task.priority !== 'low' || s.optional || s.fixedTime || !fits(r)) continue
    if (!(s.area && profile?.focus.includes(s.area))) continue
    r.task.priority = 'medium'
    take(r)
    planned++
    if (demoted) demoted--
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

  const protectedMinutes = rows.filter((r) => high.includes(r) || r.signals.fixedTime).reduce((n, r) => n + r.task.minutes, 0)
  return {
    tasks: ordered.map((r) => r.task),
    oneThingId: one?.task.id,
    scores: new Map(rows.map((r) => [r.task.id, r.score.total])),
    why,
    demoted,
    total: rows.reduce((n, r) => n + r.task.minutes, 0),
    protectedMinutes,
  }
}

/** The task that leads the day and the morning message. */
function chooseOne(rows: Row[], style: RankingProfile['dayStyle'] | undefined): Row | undefined {
  const usable = (p: Priority) => rows.filter((r) => r.task.priority === p && !r.signals.optional && !r.signals.fixedTime)
  const pool = [usable('high'), usable('medium'), usable('low')].find((xs) => xs.length) ?? []
  if (!pool.length) return undefined
  const top = Math.max(...pool.map((r) => r.score.total))
  // Due on the plan day and actually consequential: it wins if it is close enough to the top.
  const dueNow = pool.filter((r) => (r.signals.dueIn ?? 99) <= 0 && (r.signals.stakes !== 'low' || r.signals.others) && r.score.total >= top - MAIN_DUE_WINDOW)
  const options = dueNow.length ? dueNow : pool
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
  if (s.dueIn !== null && !s.fixedTime) facts.push(s.dueIn < 0 ? 'Overdue' : s.dueIn === 0 ? 'Due today' : s.dueIn === 1 ? 'Due tomorrow' : r.task.when?.startsWith('due ') ? `Due ${r.task.when.slice(4)}` : `Due in ${s.dueIn} days`)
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
  return line.length <= 48 ? line : parts[0]
}

// ─── Reading facts ───────────────────────────────────────────────────────────

const AREA_WORDS: [LifeArea, RegExp][] = [
  ['study', /\b(exams?|test|quiz|assignments?|homework|lecture|class|study|revise|revision|notes|semester|college|school|university|lab|thesis|syllabus|padhai|padhna|pariksha|internal assessment)\b/],
  ['work', /\b(boss|clients?|meeting|office|report|presentation|slides|deck|invoice|manager|colleague|standup|job|interview|resume|cv|linkedin|internship|daftar|naukri)\b/],
  ['business', /\b(startup|launch|customers?|sales|product|landing page|marketing|instagram|shop|store|orders?|pitch|investors?|tender|dukaan|dhandha)\b/],
  ['health', /\b(gym|workout|run|running|walk|yoga|doctor|dentist|medicine|meds|sleep|diet|meditat\w*|therapy|hospital|checkup|exercise|sehat|kasrat|self ?care)\b/],
  ['family', /\b(mom|mum|mother|dad|father|mummy|papa|parents|sister|brother|bhai|didi|grandma|grandpa|nani|dadi|family|kids?|son|daughter|wife|husband|relatives?)\b/],
  ['social', /\b(friends?|party|birthday|dinner with|lunch with|catch up|hang out|date|dost)\b/],
  ['money', /\b(pay|bill|bills|rent|bank|card|fees?|tax|gst|itr|loan|emi|budget|salary|refund|insurance|upi|kiraya|kisht)\b/],
  ['learning', /\b(course|tutorial|learn|practi[cs]e|duolingo|coding|leetcode|seekhna|chapter)\b/],
  ['creative', /\b(draw|drawing|paint|painting|sketch\w*|design|blog|music|guitar|song|video|edit|photos?|craft|gaana)\b/],
  ['home', /\b(clean|laundry|groceries|grocery|vegetables|cook|dishes|tidy|repair|plumber|electricity|fridge|bathroom|sweep|room|house|shopping|safai)\b/],
]

/** The area of life a task most likely belongs to, from its words (the most specific match wins). */
export function areaFromText(text: string): LifeArea | undefined {
  const t = text.toLowerCase().normalize('NFKC')
  let best: { area: LifeArea; len: number; at: number } | undefined
  for (const [area, re] of AREA_WORDS) {
    const m = re.exec(t)
    if (m && (!best || m[0].length > best.len || (m[0].length === best.len && m.index < best.at))) best = { area, len: m[0].length, at: m.index }
  }
  return best?.area
}

/** Facts guessed from the words alone, for the on-device planner and for answers missing them. */
export function signalsFromText(text: string, pushed = 0): Signals {
  const t = text.toLowerCase()
  const optional = /\b(maybe|if (?:i (?:have|get) )?time|someday|eventually|might|could try|would be nice|shayad|time mila toh)\b/.test(t)
  // Emphasis: real words, not acronyms like EMI or UPI.
  const stressed = /\b(must|urgent|asap|seriously|important|last date|don'?t forget|zaroor|pakka)\b|!!/.test(t) || /\b(?!EMI\b|UPI\b|CV\b|PM\b|AM\b)[A-Z]{3,}\b/.test(text)
  const high = /\b(exams?|test|submit|deadline|interview|rent|fees?|tax|gst|itr|tax return|last date|late fee|fine|visa|passport|application|tender|graded|licen[cs]e|expires?|or (?:i |we )?lose)\b/.test(t)
  const low = /\b(tidy|organi[sz]e|browse|scroll|sort .* by colou?r|check out)\b/.test(t)
  // Someone must actually be waiting; a name or a call alone is not enough.
  const others = /\b(waiting|waits|depends on|promised|intezaar|wait kar)\b/.test(t)
  const fixedTime = /\b(appointment|dentist|doctor|meeting|interview|class|flight|train|exam|ceremony|lunch)\b/.test(t) && /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/.test(t)
  const today = /\b(today|tonight|aaj|by \d|before \d|\d{1,2}\s*(?:am|pm) (?:deadline|tak))\b/.test(t)
  return { dueIn: today ? 0 : null, stakes: high ? 'high' : low ? 'low' : 'medium', others, stressed, fixedTime, optional, pushed, area: areaFromText(text) }
}

/** Reads the model's facts for one task, filling gaps from the words. */
export function signalsFromModel(raw: any, text: string, dueIn: number | null, pushed: number): Signals {
  const guess: Priority | undefined = ['high', 'medium', 'low'].includes(raw?.priority) ? raw.priority : undefined
  const fromText = signalsFromText(text, pushed)
  const stakes = ['high', 'medium', 'low'].includes(raw?.stakes) ? raw.stakes : fromText.stakes
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
  return {
    dueIn,
    stakes,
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
  if (s.optional) return 'low'
  if (s.fixedTime) return 'medium'
  const score = scoreOf(s, opts).total
  return eligibleForHigh(s) && score >= SECOND_HIGH_MIN ? 'high' : score >= MEDIUM_MIN ? 'medium' : 'low'
}
