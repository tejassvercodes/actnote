// How ActNote decides High / Medium / Low, for this particular person.
//
// The AI reports facts about each task (what skipping it costs, when it is due,
// whether someone is waiting, which area of life it belongs to). This file turns
// those facts into a score and the score into a section, the same way every time,
// weighted by what the person told us matters to them (src/lib/profile.ts).
//
//   score = stakes (high 4, medium 2, low 0)
//         + urgency (due on the plan day 3, next day 2, within 3 days 1)
//         + someone waiting 1 + the user stressed it 2 + pushed twice already 1
//         + their #1 area 2, their #2 or #3 area 1
//         + what they said hurts most to drop:
//             deadlines  +1 when due today or tomorrow
//             people     +1 more when someone is waiting
//             goals      +1 more in their chosen areas
//             self-care  +1 for health
//
//   High    the top task if it matters (score ≥ 4), plus a second one only if it is also pressing (score ≥ 7)
//   Medium  score ≥ 2, and every fixed-time appointment
//   Low     the rest, and anything optional ("maybe", "if I have time")
//
// Inside each section the order follows how they like to start the day: most
// important first, quick wins first, or soonest deadline first.

import type { Priority, Task } from './store'
import { LIFE_AREAS, type LifeArea, type PriorityProfile } from './profile'

export interface Signals {
  /** Days from the plan day to the deadline; 0 = must happen on the plan day; null = no deadline. */
  dueIn: number | null
  /** What skipping it costs. */
  stakes: 'high' | 'medium' | 'low'
  /** Someone is waiting on it, or it affects other people. */
  others: boolean
  /** The user emphasised it (must, urgent, seriously, capitals). */
  stressed: boolean
  /** An appointment at a set time: it happens anyway, so it is never pushed down for being too much. */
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
export type RankingProfile = Pick<PriorityProfile, 'focus' | 'hurts' | 'dayStyle'>

const STAKES = { high: 4, medium: 2, low: 0 } as const
/** The top task is High only if it actually matters; a day of small things has no High. */
const ONE_HIGH_MIN = 4
const SECOND_HIGH_MIN = 7
const MEDIUM_MIN = 2

export function scoreOf(s: Signals, profile?: RankingProfile): number {
  if (s.optional) return s.stressed ? 1 : 0
  let score = STAKES[s.stakes]
  const dated = s.dueIn !== null && !s.fixedTime
  // A fixed-time appointment isn't more urgent for being today: it happens at its time anyway.
  if (dated) score += s.dueIn! <= 0 ? 3 : s.dueIn === 1 ? 2 : s.dueIn! <= 3 ? 1 : 0
  if (s.others) score += 1
  if (s.stressed) score += 2
  if (s.pushed >= 2) score += 1

  if (profile) {
    const rank = s.area ? profile.focus.indexOf(s.area) : -1
    if (rank === 0) score += 2
    else if (rank > 0) score += 1
    if (profile.hurts === 'deadlines' && dated && s.dueIn! <= 1) score += 1
    if (profile.hurts === 'people' && s.others) score += 1
    if (profile.hurts === 'goals' && rank >= 0) score += 1
    if (profile.hurts === 'health' && s.area === 'health') score += 1
  }
  return score
}

export interface Ranked {
  task: Task
  signals: Signals
  score: number
}

/**
 * Sets each task's priority and returns the tasks in the order they should appear:
 * High first, then Medium, then Low, ordered within each the way the person likes.
 * `preferredOne` (the model's "one thing") wins the top spot only if it ties for the
 * highest score; otherwise the highest score does.
 */
export function prioritise(items: { task: Task; signals: Signals }[], preferredOne?: string, profile?: RankingProfile): { tasks: Task[]; oneThingId?: string; scores: Map<string, number> } {
  const ranked: Ranked[] = items.map(({ task, signals }) => ({ task, signals, score: scoreOf(signals, profile) }))
  // Equal scores: the sooner deadline first, then the order the user said them in.
  const due = (r: Ranked) => r.signals.dueIn ?? 99
  const byScore = ranked.map((r, i) => ({ r, i })).sort((a, b) => b.r.score - a.r.score || due(a.r) - due(b.r) || a.i - b.i).map((x) => x.r)
  const candidates = byScore.filter((r) => !r.signals.optional)

  let one = candidates[0]
  const preferred = candidates.slice(0, 2).find((r) => r.task.id === preferredOne)
  // The model's pick only breaks a tie: what the person told us outranks its general judgement.
  if (preferred && preferred.score >= (candidates[0]?.score ?? 0)) one = preferred

  let highs = 0
  for (const r of [...(one ? [one] : []), ...byScore.filter((x) => x !== one)]) {
    let p: Priority
    if (r.signals.optional) p = 'low'
    else if (r === one && r.score >= ONE_HIGH_MIN) p = 'high'
    else if (highs < 2 && r.score >= SECOND_HIGH_MIN && !r.signals.fixedTime) p = 'high'
    else if (r.score >= MEDIUM_MIN || r.signals.fixedTime) p = 'medium'
    else p = 'low'
    if (p === 'high') highs++
    r.task.priority = p
  }

  const ordered = orderWithinSections(byScore, one, profile?.dayStyle)
  return { tasks: ordered.map((r) => r.task), oneThingId: one?.task.id, scores: new Map(ranked.map((r) => [r.task.id, r.score])) }
}

/** High, Medium, Low; inside each, the person's preferred order. The one thing always leads its section. */
function orderWithinSections(list: Ranked[], one: Ranked | undefined, style: RankingProfile['dayStyle'] | undefined): Ranked[] {
  const rank = { high: 0, medium: 1, low: 2 } as const
  const within = (a: Ranked, b: Ranked) => {
    if (style === 'quick') return a.task.minutes - b.task.minutes || b.score - a.score
    if (style === 'due') return (a.signals.dueIn ?? 99) - (b.signals.dueIn ?? 99) || b.score - a.score
    return b.score - a.score
  }
  return list.slice().sort((a, b) => rank[a.task.priority] - rank[b.task.priority] || (a === one ? -1 : b === one ? 1 : within(a, b)))
}

const AREA_WORDS: [LifeArea, RegExp][] = [
  ['study', /\b(exam|test|quiz|assignment|homework|lecture|class|study|revise|revision|notes|semester|college|school|university|lab|thesis|syllabus|padhai)\b/],
  ['work', /\b(boss|client|meeting|office|report|presentation|slides|deck|invoice|deadline|manager|colleague|standup|email|emails|job|interview|resume|cv|linkedin|internship)\b/],
  ['business', /\b(startup|launch|customers?|sales|product|landing page|marketing|instagram|shop|store|orders?|pitch|investor)\b/],
  ['health', /\b(gym|workout|run|running|walk|yoga|doctor|dentist|medicine|meds|sleep|diet|meditat|therapy|hospital|checkup|exercise)\b/],
  ['family', /\b(mom|mum|mother|dad|father|mummy|papa|parents|sister|brother|grandma|grandpa|nani|dadi|family|kids?|son|daughter|wife|husband)\b/],
  ['social', /\b(friend|friends|party|birthday|dinner with|lunch with|catch up|hang out|date)\b/],
  ['money', /\b(pay|bill|bills|rent|bank|card|fees?|tax|loan|emi|budget|salary|refund|insurance|upi)\b/],
  ['learning', /\b(course|tutorial|learn|practice|duolingo|coding|leetcode|book|read|reading)\b/],
  ['creative', /\b(draw|paint|design|write|writing|blog|music|guitar|song|video|edit|photo|photos|craft)\b/],
  ['home', /\b(clean|laundry|groceries|grocery|cook|dishes|tidy|repair|fix the|plumber|electricity|room|house|shopping)\b/],
]

/** The area of life a task most likely belongs to, from its words. */
export function areaFromText(text: string): LifeArea | undefined {
  const t = text.toLowerCase()
  return AREA_WORDS.find(([, re]) => re.test(t))?.[0]
}

/** Facts guessed from the words alone, for the on-device planner and for answers missing them. */
export function signalsFromText(text: string, pushed = 0): Signals {
  const t = text.toLowerCase()
  const optional = /\b(maybe|if (?:i (?:have|get) )?time|someday|eventually|might|could try|would be nice)\b/.test(t)
  const stressed = /\b(must|urgent|asap|seriously|important|last date|deadline|don'?t forget|zaroor|pakka)\b|!!/.test(t) || /\b[A-Z]{3,}\b/.test(text)
  const high = /\b(exam|test|submit|deadline|interview|pay|bill|rent|fee|fees|tax|doctor|hospital|medicine|boss|client|visa|passport|form|application)\b/.test(t)
  const low = /\b(tidy|clean|organi[sz]e|browse|watch|scroll|read a bit|check out)\b/.test(t)
  const others = /\b(reply|send|email|call|text|message|meeting|team|boss|client|mom|mum|dad|mummy|papa|friend)\b/.test(t)
  const fixedTime = /\b(appointment|dentist|doctor|meeting|interview|class|flight|train)\b/.test(t) && /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/.test(t)
  const today = /\b(today|tonight|tomorrow|kal|aaj|by \d|before \d|\d{1,2}\s*(?:am|pm))\b/.test(t)
  return { dueIn: today ? 0 : null, stakes: high ? 'high' : low ? 'low' : 'medium', others, stressed, fixedTime, optional, pushed, area: areaFromText(text) }
}

/** Reads the model's facts for one task, filling gaps from the text. */
export function signalsFromModel(raw: any, text: string, dueIn: number | null, pushed: number): Signals {
  const guess: Priority | undefined = ['high', 'medium', 'low'].includes(raw?.priority) ? raw.priority : undefined
  const fromText = signalsFromText(text, pushed)
  const stakes = ['high', 'medium', 'low'].includes(raw?.stakes) ? raw.stakes : guess === 'high' ? 'high' : guess === 'low' ? 'low' : fromText.stakes
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
  return {
    dueIn,
    stakes,
    others: bool(raw?.others, fromText.others),
    stressed: bool(raw?.stressed, false),
    fixedTime: bool(raw?.fixedTime, fromText.fixedTime),
    optional: bool(raw?.optional, guess === 'low' && fromText.optional),
    pushed,
    area: LIFE_AREAS.includes(raw?.area) ? raw.area : fromText.area,
    guess,
  }
}
