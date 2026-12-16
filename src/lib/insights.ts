import type { AppState, DayRecord, Priority, Task } from './store'
import { addDays, formatHour, weekStart } from './dates'

// ─── Streaks ──────────────────────────────────────────────────────────────────

/** A day counts when the user finished at least one task or did their night dump. */
export function isActiveDay(day?: DayRecord): boolean {
  return !!day && (Boolean(day.capturedAt) || day.tasks.some((t) => t.done))
}

export function isPerfectDay(day?: DayRecord): boolean {
  return !!day && day.tasks.length > 0 && day.tasks.every((t) => t.done)
}

export function computeStreak(state: AppState, today: string): number {
  let count = 0
  let key = today
  if (!isActiveDay(state.days[key])) key = addDays(key, -1)
  for (let i = 0; i < 3650; i++) {
    if (isActiveDay(state.days[key])) count++
    else if (!state.frozenDates.includes(key)) break
    key = addDays(key, -1)
  }
  return count
}

export function bestStreak(state: AppState, today: string): number {
  const keys = Object.keys(state.days).sort()
  if (!keys.length) return 0
  let best = 0
  let run = 0
  let last: string | undefined
  for (const key of [...new Set([...keys,...state.frozenDates])].sort()) {
    if (key > today) break
    if (last && addDays(last,1) !== key) run = 0
    if (isActiveDay(state.days[key])) run++
    else if (!state.frozenDates.includes(key)) run = 0
    best = Math.max(best,run)
    last = key
  }
  return best
}

// ─── Badges ───────────────────────────────────────────────────────────────────

export const BADGES = [
  { id: 'first-dump', icon: '🌙', name: 'First Night', desc: 'Empty your head for the first time' },
  { id: 'first-task', icon: '✅', name: 'Off the Mark', desc: 'Complete your first task' },
  { id: 'perfect-day', icon: '🏆', name: 'Clean Sweep', desc: 'Finish every task in a day' },
  { id: 'streak-3', icon: '🔥', name: 'Warming Up', desc: 'Reach a 3-day streak' },
  { id: 'streak-7', icon: '⚡', name: 'Full Week', desc: 'Reach a 7-day streak' },
  { id: 'streak-30', icon: '👑', name: 'Unbreakable', desc: 'Reach a 30-day streak' },
  { id: 'early-bird', icon: '🐦', name: 'Early Bird', desc: 'Finish a task before 8 AM' },
  { id: 'hat-trick', icon: '🎩', name: 'Hat Trick', desc: 'Three clean sweeps in a row' },
  { id: 'night-owl', icon: '🦉', name: 'Night Ritual', desc: 'Do 7 night dumps' },
  { id: 'tasks-25', icon: '🚀', name: 'Momentum', desc: 'Complete 25 tasks' },
  { id: 'tasks-100', icon: '💯', name: 'Centurion', desc: 'Complete 100 tasks' },
] as const

export function evaluateBadges(state: AppState, today: string): string[] {
  const days = Object.values(state.days)
  const allTasks = days.flatMap((d) => d.tasks)
  const done = allTasks.filter((t) => t.done)
  const captures = days.filter((d) => d.capturedAt).length
  const best = bestStreak(state, today)
  const earned: string[] = []
  if (captures >= 1) earned.push('first-dump')
  if (done.length >= 1) earned.push('first-task')
  if (days.some(isPerfectDay)) earned.push('perfect-day')
  if (best >= 3) earned.push('streak-3')
  if (best >= 7) earned.push('streak-7')
  if (best >= 30) earned.push('streak-30')
  if (done.some((t) => t.doneAt && new Date(t.doneAt).getHours() >= 4 && new Date(t.doneAt).getHours() < 8)) earned.push('early-bird')
  if (captures >= 7) earned.push('night-owl')
  if (done.length >= 25) earned.push('tasks-25')
  if (done.length >= 100) earned.push('tasks-100')
  const perfectKeys = new Set(days.filter(isPerfectDay).map((d) => d.date))
  for (const k of perfectKeys) {
    if (perfectKeys.has(addDays(k, 1)) && perfectKeys.has(addDays(k, 2))) {
      earned.push('hat-trick')
      break
    }
  }
  return earned
}

// ─── Levels ───────────────────────────────────────────────────────────────────

const LEVELS = [
  { xp: 0, title: 'Stargazer' },
  { xp: 100, title: 'Night Planner' },
  { xp: 250, title: 'Dawn Chaser' },
  { xp: 500, title: 'Early Riser' },
  { xp: 900, title: 'Daybreaker' },
  { xp: 1500, title: 'Momentum Maker' },
  { xp: 2400, title: 'Steady Hand' },
  { xp: 3600, title: 'Sun Commander' },
  { xp: 5200, title: 'Master of Mornings' },
]

// ─── Insights ─────────────────────────────────────────────────────────────────

export interface WeekSummary {
  start: string
  planned: number
  done: number
  rate: number
  activeDays: number
  focusMinutes: number
  minutesDone: number
  days: { key: string; planned: number; done: number; future: boolean }[]
}

export interface Tip {
  icon: string
  title: string
  body: string
}

export interface Insights {
  hasData: boolean
  streak: number
  bestStreak: number
  freezes: number
  todayActive: boolean
  totalDone: number
  captures: number
  perfectDays: number
  level: { n: number; title: string; xp: number; floor: number; next: number | null; pct: number }
  thisWeek: WeekSummary
  lastWeek: WeekSummary
  heatmap: { key: string; level: 0 | 1 | 2 | 3; frozen: boolean; future: boolean }[][]
  nightPlan: { planned: number | null; unplanned: number | null; plannedDays: number; unplannedDays: number }
  hours: { label: string; count: number }[]
  peakHour: number | null
  load: { label: string; rate: number | null; days: number }[]
  priority: { priority: Priority; rate: number | null; total: number }[]
  stuck: { task: Task; date: string }[]
  /** How often the single most important task of the day actually got done. */
  oneThing: { days: number; done: number; recent: { key: string; state: 'done' | 'missed' | 'none' }[] }
  bestWeekday: string | null
  tips: Tip[]
}

function rate(done: number, planned: number): number | null {
  return planned > 0 ? Math.round((done / planned) * 100) : null
}

function summarizeWeek(state: AppState, start: string, today: string): WeekSummary {
  const s: WeekSummary = { start, planned: 0, done: 0, rate: 0, activeDays: 0, focusMinutes: 0, minutesDone: 0, days: [] }
  for (let i = 0; i < 7; i++) {
    const key = addDays(start, i)
    const day = state.days[key]
    const planned = day?.tasks.length ?? 0
    const done = day?.tasks.filter((t) => t.done).length ?? 0
    s.days.push({ key, planned, done, future: key > today })
    if (key > today) continue
    s.planned += planned
    s.done += done
    s.focusMinutes += day?.focusMinutes ?? 0
    s.minutesDone += day?.tasks.filter((t) => t.done).reduce((a, t) => a + t.minutes, 0) ?? 0
    if (isActiveDay(day)) s.activeDays++
  }
  s.rate = rate(s.done, s.planned) ?? 0
  return s
}

export function computeInsights(state: AppState, today: string): Insights {
  const dayAt = (key: string): DayRecord | undefined => state.days[key]
  const days = Object.values(state.days)
  const past = days.filter((d) => d.date < today && d.tasks.length > 0)
  const upToToday = days.filter((d) => d.date <= today)
  const doneTasks = upToToday.flatMap((d) => d.tasks.filter((t) => t.done))
  const captures = days.filter((d) => d.capturedAt).length
  const perfectDays = upToToday.filter(isPerfectDay).length

  // Level
  const xp = doneTasks.length * 10 + captures * 15 + perfectDays * 25
  let n = 0
  while (n + 1 < LEVELS.length && xp >= LEVELS[n + 1].xp) n++
  const next = n + 1 < LEVELS.length ? LEVELS[n + 1].xp : null
  const level = {
    n: n + 1,
    title: LEVELS[n].title,
    xp,
    floor: LEVELS[n].xp,
    next,
    pct: next ? Math.round(((xp - LEVELS[n].xp) / (next - LEVELS[n].xp)) * 100) : 100,
  }

  // Weeks
  const ws = weekStart(today)
  const thisWeek = summarizeWeek(state, ws, today)
  const lastWeek = summarizeWeek(state, addDays(ws, -7), today)

  // Heatmap: 12 weeks, columns are weeks, rows Mon–Sun
  const heatmap: Insights['heatmap'] = []
  for (let w = 11; w >= 0; w--) {
    const col: Insights['heatmap'][number] = []
    for (let i = 0; i < 7; i++) {
      const key = addDays(ws, -7 * w + i)
      const day = state.days[key]
      let lvl: 0 | 1 | 2 | 3 = 0
      if (isPerfectDay(day)) lvl = 3
      else if (day && day.tasks.length && day.tasks.filter((t) => t.done).length / day.tasks.length >= 0.5) lvl = 2
      else if (isActiveDay(day)) lvl = 1
      col.push({ key, level: lvl, frozen: state.frozenDates.includes(key), future: key > today })
    }
    heatmap.push(col)
  }

  // Night-planned vs unplanned days
  const sum = (list: DayRecord[]) =>
    rate(
      list.reduce((a, d) => a + d.tasks.filter((t) => t.done).length, 0),
      list.reduce((a, d) => a + d.tasks.length, 0),
    )
  const plannedDays = past.filter((d) => d.plannedAt)
  const unplannedDays = past.filter((d) => !d.plannedAt)
  const nightPlan = {
    planned: sum(plannedDays),
    unplanned: sum(unplannedDays),
    plannedDays: plannedDays.length,
    unplannedDays: unplannedDays.length,
  }

  // When tasks get done
  const buckets = [
    { label: 'Morning', from: 4, to: 12, count: 0 },
    { label: 'Afternoon', from: 12, to: 17, count: 0 },
    { label: 'Evening', from: 17, to: 22, count: 0 },
    { label: 'Late', from: 22, to: 28, count: 0 },
  ]
  const hourCounts = new Array(24).fill(0)
  doneTasks.forEach((t) => {
    if (!t.doneAt) return
    const h = new Date(t.doneAt).getHours()
    hourCounts[h]++
    const hh = h < 4 ? h + 24 : h
    const b = buckets.find((x) => hh >= x.from && hh < x.to)
    if (b) b.count++
  })
  const maxHour = Math.max(...hourCounts)
  const peakHour = doneTasks.length >= 5 && maxHour > 0 ? hourCounts.indexOf(maxHour) : null

  // Workload sweet spot
  const loadDefs = [
    { label: '1–3 tasks', test: (c: number) => c <= 3 },
    { label: '4–5 tasks', test: (c: number) => c >= 4 && c <= 5 },
    { label: '6+ tasks', test: (c: number) => c >= 6 },
  ]
  const load = loadDefs.map((def) => {
    const list = past.filter((d) => def.test(d.tasks.length))
    return { label: def.label, rate: sum(list), days: list.length }
  })

  // Priority follow-through (last 30 days)
  const recent = upToToday.filter((d) => d.date >= addDays(today, -30) && d.date < today)
  const priority = (['high', 'medium', 'low'] as Priority[]).map((p) => {
    const ts = recent.flatMap((d) => d.tasks.filter((t) => t.priority === p))
    return { priority: p, rate: rate(ts.filter((t) => t.done).length, ts.length), total: ts.length }
  })

  // Tasks that keep getting pushed
  const stuck = [today, addDays(today, 1)].flatMap((key) =>
    (state.days[key]?.tasks ?? []).filter((t) => !t.done && t.carried >= 2).map((task) => ({ task, date: key })),
  )

  // The one thing: did the task that mattered most get done?
  const oneThingState = (d?: DayRecord): 'done' | 'missed' | 'none' => {
    if (!d?.oneThingId) return 'none'
    return d.oneThingDone ? 'done' : 'missed'
  }
  const judged = upToToday.filter((d) => oneThingState(d) === 'done' || (d.date < today && oneThingState(d) === 'missed'))
  const oneThing = {
    days: judged.length,
    done: judged.filter((d) => oneThingState(d) === 'done').length,
    recent: Array.from({ length: 7 }, (_, n) => {
      const key = addDays(today, n - 6)
      const state = oneThingState(dayAt(key))
      // Today only counts as missed once it is over.
      return { key, state: key === today && state === 'missed' ? ('none' as const) : state }
    }),
  }

  // Best weekday
  const byDow = new Map<string, { done: number; planned: number; n: number }>()
  past.forEach((d) => {
    const name = new Date(d.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'long' })
    const cur = byDow.get(name) ?? { done: 0, planned: 0, n: 0 }
    cur.done += d.tasks.filter((t) => t.done).length
    cur.planned += d.tasks.length
    cur.n++
    byDow.set(name, cur)
  })
  let bestWeekday: string | null = null
  let bestRate = -1
  byDow.forEach((v, name) => {
    const r = v.done / v.planned
    if (v.n >= 2 && r > bestRate) {
      bestRate = r
      bestWeekday = name
    }
  })

  // Plain-language takeaways
  const tips: Tip[] = []
  if (nightPlan.planned !== null && nightPlan.unplanned !== null && nightPlan.plannedDays >= 2 && nightPlan.unplannedDays >= 2) {
    const diff = nightPlan.planned - nightPlan.unplanned
    tips.push(
      diff > 0
        ? { icon: '🌙', title: 'Night planning pays off', body: `You finish ${nightPlan.planned}% of tasks on days you planned the night before, versus ${nightPlan.unplanned}% when you didn't.` }
        : { icon: '🌙', title: 'Night plans need trimming', body: `Planned days finish at ${nightPlan.planned}%, unplanned at ${nightPlan.unplanned}%. Your night plans may be too ambitious — try fewer tasks.` },
    )
  }
  const ranked = load.filter((l) => l.rate !== null && l.days >= 2).sort((a, b) => b.rate! - a.rate!)
  if (ranked.length >= 2) {
    tips.push({ icon: '⚖️', title: `Your sweet spot: ${ranked[0].label}`, body: `Days with ${ranked[0].label} finish at ${ranked[0].rate}%. With ${ranked[ranked.length - 1].label} it drops to ${ranked[ranked.length - 1].rate}%.` })
  }
  if (peakHour !== null) {
    tips.push({ icon: '⏰', title: `You peak around ${formatHour(peakHour)}`, body: 'Put your hardest task there and protect that hour from distractions.' })
  }
  const hi = priority.find((p) => p.priority === 'high')
  const lo = priority.find((p) => p.priority === 'low')
  if (hi?.rate != null && lo?.rate != null && hi.total >= 3 && lo.total >= 3 && lo.rate > hi.rate + 10) {
    tips.push({ icon: '🎯', title: 'Easy tasks are winning', body: `You complete ${lo.rate}% of low-priority tasks but only ${hi.rate}% of high-priority ones. Start the day with your One Thing.` })
  }
  if (stuck.length) {
    tips.push({ icon: '🪨', title: `${stuck.length} task${stuck.length > 1 ? 's keep' : ' keeps'} slipping`, body: `“${stuck[0].task.text}” has been pushed ${stuck[0].task.carried} times. Shrink it to a 10-minute first step or drop it.` })
  }
  if (bestWeekday) {
    tips.push({ icon: '📅', title: `${bestWeekday}s are your strongest day`, body: 'Schedule the work that matters most for then.' })
  }
  return {
    hasData: doneTasks.length > 0 || captures > 0 || days.some((d) => d.tasks.length > 0),
    streak: computeStreak(state, today),
    bestStreak: bestStreak(state, today),
    freezes: state.freezes,
    todayActive: isActiveDay(state.days[today]),
    totalDone: doneTasks.length,
    captures,
    perfectDays,
    level,
    thisWeek,
    lastWeek,
    heatmap,
    nightPlan,
    hours: buckets.map((b) => ({ label: b.label, count: b.count })),
    peakHour,
    load,
    priority,
    stuck,
    oneThing,
    bestWeekday,
    tips,
  }
}
