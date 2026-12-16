// What ActNote learns from the person correcting it, kept on the phone.
//
// Research (docs/research/DIGEST.md, topic C) says a single drag is noisy: it can
// mean "I care less", "I'm tired" or "not this week". So learning is deliberately slow:
//   - a move up adds 0.15 (0.30 for Low → High); a move down takes 0.10 (0.20 for High → Low)
//   - the first move for an area counts half, until a move on another day confirms it
//   - one area changes by at most 0.30 a day
//   - moves of urgent tasks (due within a day, or high stakes) teach nothing: urgency is not preference
//   - moving the same task back within 24 hours cancels the first move
//   - the total stays between −0.5 and +0.75 and fades by half every 28 days
// Completing, skipping or deleting tasks teaches nothing. Nothing here is sent to the AI.

import { LIFE_AREAS, type LifeArea } from './profile'

export interface AreaLearning {
  /** Learned weight when last changed. */
  v: number
  /** When it was last changed. */
  at: number
  /** Distinct days with a move, up to 9. */
  days?: number
  /** The day of the last move (YYYY-MM-DD) and how much that day moved it. */
  day?: string
  dayTotal?: number
}
export type Learning = Partial<Record<LifeArea, AreaLearning>>

export const LEARN_MIN = -0.5
export const LEARN_MAX = 0.75
const UP = 0.15
const DOWN = 0.1
const DAILY_CAP = 0.3
const HALF_LIFE_MS = 28 * 24 * 60 * 60 * 1000
const clamp = (n: number) => Math.max(LEARN_MIN, Math.min(LEARN_MAX, n))
const dayKey = (now: number) => {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** The learned weight for an area right now, after fading. */
export function learnedValue(learning: Learning | undefined, area: LifeArea, now = Date.now()): number {
  const l = learning?.[area]
  if (!l) return 0
  return clamp(l.v * Math.pow(2, -Math.max(0, now - l.at) / HALF_LIFE_MS))
}

/** How much one deliberate move is worth: +up / −down, by how many sections it jumped. */
export function moveDelta(direction: 1 | -1, levels = 1): number {
  const step = direction > 0 ? UP : -DOWN
  return step * Math.min(2, Math.max(1, levels))
}

/**
 * Records a move worth `delta` (from moveDelta, or the negative of an earlier move to undo it).
 * `undo` skips the half-weight and daily rules, so a cancelled move leaves no trace.
 */
export function recordMove(learning: Learning | undefined, area: LifeArea, delta: number, now = Date.now(), undo = false): Learning {
  const next = { ...(learning ?? {}) }
  const prev = learning?.[area]
  const today = dayKey(now)
  let step = delta
  let days = prev?.days ?? 0
  let dayTotal = prev?.day === today ? (prev.dayTotal ?? 0) : 0
  if (!undo) {
    if (prev?.day !== today) days = Math.min(9, days + 1)
    // Unconfirmed: only one day of evidence so far.
    if (days < 2) step /= 2
    const room = delta > 0 ? DAILY_CAP - dayTotal : DAILY_CAP + dayTotal
    step = delta > 0 ? Math.min(step, Math.max(0, room)) : Math.max(step, -Math.max(0, room))
  }
  dayTotal += step
  const v = clamp(learnedValue(learning, area, now) + step)
  if (Math.abs(v) < 0.01 && undo) delete next[area]
  else next[area] = { v, at: now, days, day: today, dayTotal }
  return next
}

export function sanitizeLearning(raw: unknown): Learning {
  const out: Learning = {}
  if (!raw || typeof raw !== 'object') return out
  for (const area of LIFE_AREAS) {
    const l = (raw as any)[area]
    if (l && Number.isFinite(l.v) && Number.isFinite(l.at))
      out[area] = {
        v: clamp(l.v),
        at: l.at,
        days: Number.isFinite(l.days) ? Math.max(0, Math.min(9, l.days)) : 2,
        day: typeof l.day === 'string' ? l.day : undefined,
        dayTotal: Number.isFinite(l.dayTotal) ? l.dayTotal : undefined,
      }
  }
  return out
}
