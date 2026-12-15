// What ActNote learns from the person correcting it, kept on the phone.
//
// When they drag a task into a higher section, its area of life gains a little
// weight; into a lower one, it loses a little. Each move is worth 0.25, the total
// stays between −1 and 1, and it fades by half every 28 days, so a busy week
// cannot overturn months of habit and an old habit does not last forever.
// Moving a task down and back up again cancels out. Reset in Settings › Your priorities.
//
// Only deliberate moves count: automatic packing, Smart Trim, completing or
// deleting tasks teach nothing. Nothing here is ever sent to the AI.

import { LIFE_AREAS, type LifeArea } from './profile'

export interface AreaLearning {
  /** Learned weight when last changed, −1…1. */
  v: number
  /** When it was last changed. */
  at: number
}
export type Learning = Partial<Record<LifeArea, AreaLearning>>

const STEP = 0.25
const HALF_LIFE_MS = 28 * 24 * 60 * 60 * 1000
const clamp = (n: number) => Math.max(-1, Math.min(1, n))

/** The learned weight for an area right now, after fading. */
export function learnedValue(learning: Learning | undefined, area: LifeArea, now = Date.now()): number {
  const l = learning?.[area]
  if (!l) return 0
  return clamp(l.v * Math.pow(2, -Math.max(0, now - l.at) / HALF_LIFE_MS))
}

/** A deliberate move of a task in this area: up (+1) or down (−1). */
export function recordMove(learning: Learning | undefined, area: LifeArea, direction: 1 | -1, now = Date.now()): Learning {
  const next = { ...(learning ?? {}) }
  const v = clamp(learnedValue(learning, area, now) + STEP * direction)
  if (Math.abs(v) < 0.01) delete next[area]
  else next[area] = { v, at: now }
  return next
}

export function sanitizeLearning(raw: unknown): Learning {
  const out: Learning = {}
  if (!raw || typeof raw !== 'object') return out
  for (const area of LIFE_AREAS) {
    const l = (raw as any)[area]
    if (l && Number.isFinite(l.v) && Number.isFinite(l.at)) out[area] = { v: clamp(l.v), at: l.at }
  }
  return out
}
