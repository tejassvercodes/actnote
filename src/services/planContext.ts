import type { AppState } from '../lib/store'
import { addDays, fromKey } from '../lib/dates'

/** Everything the planner knows about the user besides tonight's brain dump. */
export interface PlanContext {
  /** The day being planned (YYYY-MM-DD). */
  targetDate: string
  /** True when the plan is for today rather than tomorrow. */
  isToday: boolean
  /** e.g. "Sunday 8:15 PM" */
  nowLabel: string
  /** Index 0 is the plan day; lets the model place "on Thursday" on the right date. */
  calendar: string[]
  /** Unfinished tasks already sitting on the plan day. */
  existing: string[]
  /** Unfinished tasks from the last few days that will be offered as carry-over. */
  pending: { text: string; timesPushed: number }[]
  /** What the user actually gets through in a day, from their own history. Null until there is enough of it. */
  capacity: { days: number; tasksPlanned: number; tasksDone: number; minutesDone: number; completionRate: number } | null
}

const CALENDAR_DAYS = 14

export function buildPlanContext(state: AppState, targetDate: string, capturedOn: string, time: Date): PlanContext {
  const label = (key: string) => fromKey(key).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' })

  const existing = (state.days[targetDate]?.tasks ?? []).filter((t) => !t.done).map((t) => t.text)

  // Work left over from before the plan day.
  const pending: PlanContext['pending'] = []
  for (let i = 0; i <= 3; i++) {
    const key = addDays(capturedOn, -i)
    if (key === targetDate) continue
    for (const t of state.days[key]?.tasks ?? []) {
      if (!t.done && !pending.some((p) => p.text === t.text)) pending.push({ text: t.text, timesPushed: t.carried })
    }
  }

  // Real throughput over the last two weeks of finished days.
  const history = Object.values(state.days).filter((d) => d.date < capturedOn && d.date >= addDays(capturedOn, -14) && d.tasks.length > 0)
  let capacity: PlanContext['capacity'] = null
  if (history.length >= 3) {
    const planned = history.reduce((a, d) => a + d.tasks.length, 0)
    const done = history.reduce((a, d) => a + d.tasks.filter((t) => t.done).length, 0)
    const minutes = history.reduce((a, d) => a + d.tasks.filter((t) => t.done).reduce((m, t) => m + t.minutes, 0), 0)
    capacity = {
      days: history.length,
      tasksPlanned: Math.round((planned / history.length) * 10) / 10,
      tasksDone: Math.round((done / history.length) * 10) / 10,
      minutesDone: Math.round(minutes / history.length),
      completionRate: Math.round((done / planned) * 100),
    }
  }

  return {
    targetDate,
    isToday: targetDate === capturedOn,
    nowLabel: time.toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }),
    calendar: Array.from({ length: CALENDAR_DAYS }, (_, i) => `${i}: ${label(addDays(targetDate, i))}`),
    existing,
    pending: pending.slice(0, 10),
    capacity,
  }
}
