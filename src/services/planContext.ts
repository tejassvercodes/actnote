import { DAY_ENDS_AT_HOUR, typicalMinutes } from '../lib/priority'
import type { AppState } from '../lib/store'
import { addDays, fromKey } from '../lib/dates'
import type { PlanContext } from '../ai/types'

export type { PlanContext }

const CALENDAR_DAYS = 14
/** Use the logical target date so 1 AM cannot reopen yesterday's budget. */
function minutesLeft(time: Date, targetDate: string): number {
  const end = fromKey(targetDate)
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

  // Real throughput over the last four weeks, counting only days the app was really used
  // (a skipped day says nothing about capacity).
  const cutoff = addDays(capturedOn, -28)
  const history = Object.values(state.days)
    .filter(d => d.date < capturedOn && d.date >= cutoff)
    .map(d => ({ date: d.date, tasks: d.tasks.filter(t => !t.fixedTime) }))
    .filter(d => d.tasks.some(t => t.done))
  let capacity: PlanContext['capacity'] = null
  if (history.length >= 3) {
    const planned = history.reduce((a, d) => a + d.tasks.length, 0)
    const done = history.reduce((a, d) => a + d.tasks.filter((t) => t.done).length, 0)
    const weekend = (date: string) => [0, 6].includes(fromKey(date).getDay())
    const isWeekend = weekend(targetDate)
    const minutes = history.map(d => d.tasks.reduce((sum, t) => sum + (t.done ? t.minutes : 0), 0))
    const comparable = minutes.filter((_, i) => weekend(history[i].date) === isWeekend)
    capacity = {
      days: history.length,
      tasksPlanned: Math.round((planned / history.length) * 10) / 10,
      tasksDone: Math.round((done / history.length) * 10) / 10,
      minutesDone: typicalMinutes(minutes, comparable),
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
    minutesLeftToday: targetDate === capturedOn ? minutesLeft(time, targetDate) : undefined,
  }
}
