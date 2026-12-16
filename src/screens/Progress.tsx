import { useEffect } from 'react'
import type { Insights } from '../lib/insights'
import { actions, dataGeneration, type AppState } from '../lib/store'
import { addDays, fromKey, weekdayShort } from '../lib/dates'
import { coachLine, type CoachDay } from '../services/groqService'
import { ReportSuggestion, Card, Header, Icon, SectionTitle } from '../components/ui'

/** The last two weeks, boiled down to what the coach needs. */
function coachDays(state: AppState, today: string): CoachDay[] {
  const out: CoachDay[] = []
  for (let n = 14; n >= 1; n--) {
    const key = addDays(today, -n)
    const tasks = state.days[key]?.tasks ?? []
    if (!tasks.length) continue
    const high = tasks.filter((t) => t.priority === 'high')
    out.push({
      day: weekdayShort(key),
      planned: tasks.length,
      done: tasks.filter((t) => t.done).length,
      highPlanned: high.length,
      highDone: high.filter((t) => t.done).length,
      minutesPlanned: tasks.reduce((a, t) => a + t.minutes, 0),
      minutesDone: tasks.filter((t) => t.done).reduce((a, t) => a + t.minutes, 0),
      pushed: tasks.filter((t) => !t.done && t.carried > 0).map((t) => t.text).slice(0, 3),
    })
  }
  return out
}

const COACH_MIN_DAYS = 3
const coachBusy = new Set<string>()

/** One AI sentence about the user's own pattern, refreshed once a day. */
function Coach({ state, streak, today }: { state: AppState; streak: number; today: string }) {
  const days = coachDays(state, today)
  const enough = days.length >= COACH_MIN_DAYS
  const generation = dataGeneration()
  const request = generation + today
  const fresh = state.coach?.week === today
  useEffect(() => {
    if (!enough || fresh || coachBusy.has(request)) return
    coachBusy.add(request)
    coachLine(days, streak)
      .then((r) => actions.setCoach(r.text, today,generation))
      .finally(() => coachBusy.delete(request))
  }, [enough, fresh, today, request])

  const text = !enough ? `Your coach needs ${COACH_MIN_DAYS} days of tasks to spot your pattern. ${days.length} so far.` : (state.coach?.text ?? 'Reading your last two weeks…')
  return (
    <div className="glass-lite mb-4 flex items-start gap-3 rounded-2xl px-4 py-3">
      <Icon name="sparkle" size={17} fill className="mt-0.5 shrink-0 text-accent" />
      <div><p className="text-[13.5px] leading-snug text-ink">{text}</p>{fresh && <ReportSuggestion/>}</div>
    </div>
  )
}

const HEAT = [
  { bg: 'var(--surface-alt)', opacity: 1 },
  { bg: 'var(--accent)', opacity: 0.4 },
  { bg: 'var(--accent)', opacity: 0.8 },
  { bg: 'var(--good)', opacity: 1 },
]

function WeekBars({ i, today }: { i: Insights; today: string }) {
  const max = Math.max(1, ...i.thisWeek.days.map((d) => d.planned))
  return (
    <div className="flex h-24 items-end gap-2">
      {i.thisWeek.days.map((d) => (
        <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
          <div className="relative flex w-full flex-1 items-end justify-center">
            <div className="absolute bottom-0 w-full max-w-[26px] rounded-lg bg-surface-alt" style={{ height: `${Math.max(6, (d.planned / max) * 100)}%` }} />
            <div className="absolute bottom-0 w-full max-w-[26px] rounded-lg transition-[height] duration-700" style={{ height: `${(d.done / max) * 100}%`, background: d.planned > 0 && d.done === d.planned ? 'var(--good)' : 'var(--accent)' }} />
          </div>
          <span className={`text-[11px] ${d.key === today ? 'font-bold text-accent' : 'text-dim'}`}>{weekdayShort(d.key).slice(0, 2)}</span>
        </div>
      ))}
    </div>
  )
}

function Heatmap({ i, today }: { i: Insights; today: string }) {
  return (
    <div>
      <div className="flex gap-[5px]">
        {i.heatmap.map((col, c) => (
          <div key={c} className="flex flex-1 flex-col gap-[5px]">
            {col.map((cell) => {
              const frozen = cell.frozen && cell.level === 0
              const tone = HEAT[cell.level]
              return (
                <div
                  key={cell.key}
                  title={fromKey(cell.key).toLocaleDateString()}
                  className={`aspect-square w-full rounded-[5px] ${cell.key === today ? 'outline outline-2 outline-offset-1 outline-accent' : ''}`}
                  style={cell.future ? { border: '1px dashed var(--line)' } : frozen ? { border: '1.5px solid #7dd3fc' } : { background: tone.bg, opacity: tone.opacity }}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dim">
        {['Nothing', 'Showed up', 'Half done', 'All done'].map((label, n) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: HEAT[n].bg, opacity: HEAT[n].opacity }} /> {label}
          </span>
        ))}
      </div>
    </div>
  )
}

export default function ProgressScreen({ state, insights: i, today }: { state: AppState; insights: Insights; today: string }) {
  const delta = i.lastWeek.planned > 0 && i.thisWeek.planned > 0 ? i.thisWeek.rate - i.lastWeek.rate : null

  return (
    <div className="scroll-area anim-screen nav-pad flex-1 px-6 pb-8 pt-7">
      <Header icon="chart" />
      <h1 className="mb-5 font-display text-[28px] font-extrabold tracking-tight text-ink">Your progress</h1>

      {/* Streak */}
      <Card className="mb-4">
        <div className="flex items-center gap-4">
          <div className="flex h-[84px] w-[84px] shrink-0 flex-col items-center justify-center rounded-3xl bg-accent-soft">
            <span className="text-[26px] leading-none" style={i.streak > 0 ? { animation: 'flame 2s ease-in-out infinite' } : { filter: 'grayscale(1)', opacity: 0.5 }}>
              🔥
            </span>
            <span className="font-display text-[26px] font-extrabold leading-tight text-ink">{i.streak}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[19px] font-bold leading-tight text-ink">{i.streak === 0 ? 'No streak yet' : `${i.streak}-day streak`}</p>
            <p className="mt-1 text-[13px] leading-snug text-dim">{i.todayActive ? 'Today is counted.' : i.streak > 0 ? 'Finish a task or do tonight’s dump to keep it.' : 'Finish one task or do a night dump to start.'}</p>
            <p className="mt-1.5 text-[12.5px] text-dim">
              Best {i.bestStreak} · {i.freezes} streak freeze{i.freezes === 1 ? '' : 's'} 🧊
            </p>
          </div>
        </div>
      </Card>

      <Coach state={state} streak={i.streak} today={today} />

      {/* This week */}
      <Card className="mb-4">
        <SectionTitle right={delta !== null ? <span className={`text-[12px] font-bold ${delta >= 0 ? 'text-good' : 'text-bad'}`}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} pts vs last week</span> : undefined}>This week</SectionTitle>
        <div className="mb-4 flex items-end justify-between">
          <p className="font-display text-[40px] font-extrabold leading-none text-ink">
            {i.thisWeek.rate}
            <span className="text-[20px]">%</span>
          </p>
          <p className="pb-1 text-right text-[13px] leading-snug text-dim">
            <b className="text-ink">{i.thisWeek.done}</b> of {i.thisWeek.planned} tasks done
          </p>
        </div>
        <WeekBars i={i} today={today} />
      </Card>

      {/* Heatmap */}
      <Card className="mb-4">
        <SectionTitle>Last 12 weeks</SectionTitle>
        <Heatmap i={i} today={today} />
      </Card>

      {/* All time */}
      <div className="grid grid-cols-3 gap-2.5">
        {[
          { v: i.totalDone, l: 'tasks done' },
          { v: i.captures, l: 'night dumps' },
          { v: i.perfectDays, l: 'perfect days' },
        ].map((s) => (
          <div key={s.l} className="glass-lite rounded-2xl py-3 text-center">
            <p className="font-display text-xl font-extrabold text-accent">{s.v}</p>
            <p className="text-[11px] text-dim">{s.l}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
