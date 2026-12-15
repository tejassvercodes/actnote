// How ActNote decides High / Medium / Low, for this particular person.
//
// The AI reports facts about each task, judged neutrally: what skipping it costs,
// when it is due, whether someone is waiting, which area of life it belongs to.
// This file adds the person's own preferences exactly once (from the quiz and from
// how they correct the app), then turns the result into sections, packs the day to
// the time they have, picks the one thing and explains each High in a few words.
//
//   score = stakes      high 4 · medium 2 · low 0
//         + urgency     due on the plan day 3 · next day 2 · within 3 days 1   (not for appointments)
//         + someone waiting 1 · the user stressed it 2 · pushed twice already 1
//         + area        quiz #1 area 2 · #2 or #3 area 1, plus what they learned (±1), kept within −1…3
//         + regret      their biggest regret matching this task 1, their second 0.5
//
//   eligible for High   not optional, and stakes ≥ medium, or due within a day, or stressed, or someone waiting
//   High                the first eligible task scoring ≥ 4; a second only if eligible, not an appointment, and ≥ 7
//   Medium              appointments, and the rest scoring ≥ 2 or due today, if they fit the day
//   Low                 the rest, everything optional, and what does not fit
//
// The one thing comes from the strongest section; a task due today wins it, and
// among close calls (within 1 point) the person's day style decides.

import type { Priority, Task } from './store'
import { AREA_LABEL, LIFE_AREAS, type LifeArea, type PriorityProfile, type Regret } from './profile'

export interface Signals {
  /** Days from the plan day to the deadline; 0 = must happen on the plan day; negative = overdue; null = none. */
  dueIn: number | null
  /** What skipping it costs, judged without anyone's preferences. */
  stakes: 'high' | 'medium' | 'low'
  /** Someone is waiting on it, depends on it, or was promised it. */
  others: boolean
  /** The user emphasised it (must, urgent, zaroor, !!). */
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
  /** What the person has taught the app about each area by moving tasks (−1…1). */
  learned?: (area: LifeArea) => number
  /** Minutes the day can hold. Undefined means no packing. */
  budget?: number
}

const STAKES = { high: 4, medium: 2, low: 0 } as const
const FOCUS_POINTS = [2, 1, 1]
const ONE_HIGH_MIN = 4
const SECOND_HIGH_MIN = 7
const MEDIUM_MIN = 2

const urgencyOf = (s: Signals) => (s.fixedTime || s.dueIn === null ? 0 : s.dueIn <= 0 ? 3 : s.dueIn === 1 ? 2 : s.dueIn <= 3 ? 1 : 0)

/** Which of the person's regrets this task touches (1 = yes). */
function regretMatch(r: Regret, s: Signals, profile: RankingProfile): boolean {
  if (r === 'deadlines') return urgencyOf(s) >= 2
  if (r === 'people') return s.others
  if (r === 'goals') return Boolean(s.area && profile.focus.includes(s.area))
  return s.area === 'health'
}

export interface Score {
  total: number
  areaPoints: number
  regretPoints: number
  learnedPoints: number
}

export function scoreOf(s: Signals, opts: Pick<DayOptions, 'profile' | 'learned'> = {}): Score {
  if (s.optional) return { total: s.stressed ? 1 : 0, areaPoints: 0, regretPoints: 0, learnedPoints: 0 }
  let total = STAKES[s.stakes] + urgencyOf(s)
  if (s.others) total += 1
  if (s.stressed) total += 2
  if (s.pushed >= 2) total += 1

  const { profile, learned } = opts
  let areaPoints = 0
  let learnedPoints = 0
  if (s.area) {
    const rank = profile ? profile.focus.indexOf(s.area) : -1
    const base = rank >= 0 ? FOCUS_POINTS[rank] : 0
    learnedPoints = learned?.(s.area) ?? 0
    areaPoints = Math.min(3, Math.max(-1, base + learnedPoints))
  }
  let regretPoints = 0
  if (profile) profile.regrets.forEach((r, i) => regretMatch(r, s, profile) && (regretPoints = Math.max(regretPoints, i === 0 ? 1 : 0.5)))
  return { total: total + areaPoints + regretPoints, areaPoints, regretPoints, learnedPoints }
}

const eligibleForHigh = (s: Signals) => !s.optional && (STAKES[s.stakes] >= 2 || urgencyOf(s) >= 2 || s.stressed || s.others)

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
  /** A short reason for each High ("Due today · Studies is your #1"). */
  why: Map<string, string>
  /** Medium tasks moved to Low because the day was full. */
  demoted: number
  /** Minutes of work the plan holds, and of protected work (High and appointments). */
  total: number
  protectedMinutes: number
}

/**
 * Sets each task's priority, packs the day, picks the one thing and orders the list.
 * The same function runs for AI plans and for the offline planner, so equal facts
 * always give equal sections.
 */
export function planDay(items: { task: Task; signals: Signals }[], opts: DayOptions = {}): DayPlan {
  const rows: Row[] = items.map(({ task, signals }, index) => ({ task, signals, score: scoreOf(signals, opts), index }))
  const due = (r: Row) => (r.signals.fixedTime ? 99 : (r.signals.dueIn ?? 99))
  const base = (a: Row, b: Row) => b.score.total - a.score.total || due(a) - due(b) || a.index - b.index
  rows.sort(base)

  // High: the strongest eligible task if it matters, and at most one more that is just as pressing.
  const high: Row[] = []
  const first = rows.find((r) => eligibleForHigh(r.signals) && r.score.total >= ONE_HIGH_MIN)
  if (first) high.push(first)
  const second = rows.find((r) => r !== first && eligibleForHigh(r.signals) && !r.signals.fixedTime && r.score.total >= SECOND_HIGH_MIN)
  if (first && second) high.push(second)

  // Pack the day: High tasks and appointments always stay; Medium tasks fill what is left,
  // most pressing first, and a big one that does not fit never drags the small ones down.
  const protectedMinutes = rows.filter((r) => high.includes(r) || r.signals.fixedTime).reduce((n, r) => n + r.task.minutes, 0)
  let left = opts.budget === undefined ? Infinity : opts.budget - protectedMinutes
  let demoted = 0
  for (const r of rows) {
    let p: Priority
    if (high.includes(r)) p = 'high'
    else if (r.signals.optional) p = 'low'
    else if (r.signals.fixedTime) p = 'medium'
    else if (r.score.total >= MEDIUM_MIN || urgencyOf(r.signals) === 3) {
      if (r.task.minutes <= left) {
        left -= r.task.minutes
        p = 'medium'
      } else {
        p = 'low'
        demoted++
      }
    } else p = 'low'
    r.task.priority = p
  }

  const one = chooseOne(rows, opts.profile?.dayStyle)
  const style = opts.profile?.dayStyle
  const within = (a: Row, b: Row) => (style === 'quick' ? a.task.minutes - b.task.minutes : style === 'due' ? due(a) - due(b) : 0) || base(a, b)
  const rank = { high: 0, medium: 1, low: 2 } as const
  const ordered = rows.slice().sort((a, b) => rank[a.task.priority] - rank[b.task.priority] || (a === one ? -1 : b === one ? 1 : within(a, b)))

  const why = new Map<string, string>()
  for (const r of rows) if (r.task.priority === 'high') why.set(r.task.id, whyLine(r, opts.profile))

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
  const pool = (['high', 'medium', 'low'] as const).map((p) => rows.filter((r) => r.task.priority === p && !r.signals.optional)).find((xs) => xs.length) ?? []
  if (!pool.length) return undefined
  const urgent = pool.filter((r) => !r.signals.fixedTime && (r.signals.dueIn ?? 99) <= 0)
  const options = urgent.length ? urgent : pool
  const best = Math.max(...options.map((r) => r.score.total))
  const close = options.filter((r) => r.score.total >= best - 1)
  const key = (r: Row) => (style === 'quick' ? r.task.minutes : style === 'due' ? (r.signals.fixedTime ? 99 : (r.signals.dueIn ?? 99)) : 0)
  return close.sort((a, b) => key(a) - key(b) || b.score.total - a.score.total || a.index - b.index)[0]
}

/** Up to two short reasons, at most 48 characters: a fact first, then what is personal. */
function whyLine(r: Row, profile: RankingProfile | undefined): string {
  const s = r.signals
  const facts: string[] = []
  if (s.dueIn !== null && !s.fixedTime) facts.push(s.dueIn < 0 ? 'Overdue' : s.dueIn === 0 ? 'Due today' : s.dueIn === 1 ? 'Due tomorrow' : r.task.when?.startsWith('due ') ? `Due ${r.task.when.slice(4)}` : `Due in ${s.dueIn} days`)
  if (s.fixedTime) facts.push(r.task.when ? `At ${r.task.when}` : 'Set time')
  if (s.others) facts.push('Someone is waiting')
  if (s.stressed) facts.push('You stressed it')
  if (s.pushed >= 2) facts.push(`Moved ${s.pushed} times`)
  if (s.stakes === 'high') facts.push('Big cost if skipped')

  const personal: string[] = []
  if (s.area && profile) {
    const rank = profile.focus.indexOf(s.area)
    if (rank >= 0) personal.push(`${AREA_LABEL[s.area].label} is your #${rank + 1}`)
  }
  if (s.area && r.score.learnedPoints >= 0.5) personal.push(`You often move ${AREA_LABEL[s.area].label} up`)
  if (profile && r.score.regretPoints > 0) {
    const r0 = profile.regrets.find((x) => regretMatch(x, s, profile))
    if (r0 === 'people' && !facts.includes('Someone is waiting')) personal.push('Promises matter to you')
    if (r0 === 'health') personal.push('Self-care matters to you')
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
  ['money', /\b(pay|bill|bills|rent|bank|card|fees?|tax|loan|emi|budget|salary|refund|insurance|upi|kiraya|kisht)\b/],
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
  const high = /\b(exams?|test|submit|deadline|interview|rent|fees?|tax|visa|passport|application|tender|graded|or (?:i |we )?lose)\b/.test(t)
  const low = /\b(tidy|organi[sz]e|browse|scroll|sort .* by colou?r|check out)\b/.test(t)
  // Someone must actually be waiting; a name or a call alone is not enough.
  const others = /\b(waiting|waits|depends on|promised|intezaar|wait kar)\b/.test(t)
  const fixedTime = /\b(appointment|dentist|doctor|meeting|interview|class|flight|train)\b/.test(t) && /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/.test(t)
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

