import type { AppState } from '../lib/store'
import { addDays, fromKey } from '../lib/dates'
import type { PlanContext } from '../ai/types'

export type { PlanContext }

const CALENDAR_DAYS = 14
/** Flexible work is planned up to this hour when planning the same day. */
const DAY_ENDS_AT_HOUR = 22

/** Minutes from now until the end of the planning day (10 PM), never below zero. */
function minutesLeft(time: Date): number {
  const end = new Date(time)
  end.setHours(DAY_ENDS_AT_HOUR, 0, 0, 0)
  return Math.max(0, Math.round((end.getTime() - time.getTime()) / 60000))
}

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
    // Only the chosen areas, sorted so their rank never leaves the phone.
    person: state.settings.profile ? { focus: [...state.settings.profile.focus].sort() } : null,
    minutesLeftToday: targetDate === capturedOn ? minutesLeft(time) : undefined,
  }
}
