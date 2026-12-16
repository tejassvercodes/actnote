import { useEffect, useRef, useState } from 'react'
import { actions, getState, toast, type AppState, type DayRecord, type Priority, type Task } from '../lib/store'
import { ReorderList, type HandleProps } from '../components/Reorder'
import { addDays, formatMinutes, isCaptureOpen, logicalKey, partOfDay, prettyDate } from '../lib/dates'
import { smartTrim } from '../services/groqService'
import { haptic } from '../lib/native'
import { ReportSuggestion, Btn, Confetti, Dialog, DurationPicker, Header, Icon, PRIORITY_META, PriorityPicker, Ring, Segmented, Sheet, StreakChip } from '../components/ui'

// ─── Task row ─────────────────────────────────────────────────────────────────

function TaskRow({ task, onToggle, onOpen, handle, landing }: { task: Task; onToggle: () => void; onOpen: () => void; handle?: HandleProps; /** While dragging: the section it would drop into. */ landing?: Priority }) {
  const m = PRIORITY_META[landing ?? task.priority]
  return (
    <div className={`glass-lite flex items-stretch overflow-hidden rounded-2xl transition-opacity ${task.done ? 'opacity-60' : ''}`}>
      {/* A thin strip of the section's colour is the only priority cue on the tile. */}
      <span className={`shrink-0 transition-[width] duration-150 ${landing ? 'w-1.5' : 'w-1'} ${m.dot} ${task.done ? 'opacity-40' : ''}`} />
      <button onClick={onToggle} role="checkbox" aria-checked={task.done} aria-label={task.done ? `Mark “${task.text}” not done` : `Complete “${task.text}”`} className="press flex w-[52px] shrink-0 items-center justify-center">
        <span className={`flex h-6 w-6 items-center justify-center rounded-lg border-2 transition-colors ${task.done ? 'border-good bg-good' : m.border}`}>
          {task.done && (
            <svg viewBox="0 0 12 12" width={14} height={14} fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <polyline points="2,6 5,9 10,3" style={{ strokeDasharray: 20, animation: 'checkDraw 0.3s ease forwards' }} />
            </svg>
          )}
        </span>
      </button>
      <button onClick={onOpen} className="min-w-0 flex-1 py-3.5 pr-3 text-left">
        <p className={`text-[15px] font-medium leading-snug text-ink ${task.done ? 'line-through decoration-dim' : ''}`}>{task.text}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-dim">
          <span>{formatMinutes(task.minutes)}</span>
          {task.when && <span className="font-semibold text-ink">{task.when}</span>}
          {task.carried > 0 && <span className="rounded-md bg-bad-soft px-1.5 py-0.5 font-semibold text-bad">pushed {task.carried}×</span>}
        </p>
        {/* Why it is High, in a few words. Shown only while it sits in High and isn't done. */}
        {task.why && !task.done && !landing && <p className={`mt-1 break-words text-[12px] font-medium ${task.priority === 'high' ? 'text-p-high/90' : 'text-dim'}`}>{task.why}</p>}
      </button>
      {handle && (
        <button {...handle} className={`${handle.className} flex w-10 shrink-0 items-center justify-center text-dim`}>
          <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
            <path d="M5 9h14M5 15h14" />
          </svg>
        </button>
      )}
    </div>
  )
}

// ─── Sheets ───────────────────────────────────────────────────────────────────

function TaskForm({ initial, submitLabel, onSubmit }: { initial?: Task; submitLabel: string; onSubmit: (v: { text: string; priority: Priority; minutes: number }) => void }) {
  const [text, setText] = useState(initial?.text ?? '')
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'medium')
  const [minutes, setMinutes] = useState(initial?.minutes ?? 30)
  const submit = () => text.trim() && onSubmit({ text: text.trim(), priority, minutes })
  return (
    <div className="flex flex-col gap-4">
      <input autoFocus={!initial} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} maxLength={140} placeholder="What needs doing?" aria-label="Task" className="w-full rounded-2xl border border-line bg-surface-alt px-4 py-3.5 text-[15px] text-ink outline-none focus:border-accent" />
      <div>
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-dim">Priority</p>
        <PriorityPicker value={priority} onChange={setPriority} />
      </div>
      <div>
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-dim">How long?</p>
        <DurationPicker value={minutes} onChange={setMinutes} />
      </div>
      <Btn full size="lg" disabled={!text.trim()} onClick={submit}>
        {submitLabel}
      </Btn>
    </div>
  )
}

function TaskSheet({ task, date, onClose }: { task: Task; date: string; onClose: () => void }) {
  const peers = getState().days[date].tasks.filter(t=>!t.done && t.priority===task.priority)
  const index = peers.findIndex(t=>t.id===task.id)
  const move = (by:number) => {
    const all=getState().days[date].tasks.filter(t=>!t.done)
    const a=all.findIndex(t=>t.id===task.id)
    const b=all.findIndex(t=>t.id===peers[index+by]?.id)
    if (a<0 || b<0) return
    ;[all[a],all[b]]=[all[b],all[a]]
    actions.arrange(date,all)
    onClose()
  }
  return (
    <Sheet onClose={onClose} title="Edit task">
      {index>=0 && peers.length>1 && <div className="mb-3 flex flex-wrap gap-2">
        <Btn size="sm" variant="outline" disabled={index===0} onClick={()=>move(-1)}>Move up</Btn>
        <Btn size="sm" variant="outline" disabled={index===peers.length-1} onClick={()=>move(1)}>Move down</Btn>
      </div>}
      <TaskForm
        initial={task}
        submitLabel="Save"
        onSubmit={(v) => {
          actions.updateTask(date, task.id, v)
          onClose()
        }}
      />
      {task.source==='ai' && <ReportSuggestion/>}
      {task.note && <p className="mt-4 rounded-2xl bg-accent-soft px-4 py-3 text-[13px] leading-relaxed text-ink">💡 {task.note}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        {!task.done && (
          <Btn
            variant="ghost"
            size="sm"
            onClick={() => {
              actions.moveTask(date, task.id, addDays(date, 1))
              toast('Moved to tomorrow')
              onClose()
            }}
          >
            <Icon name="arrow" size={16} /> Tomorrow
          </Btn>
        )}
        <Btn
          variant="ghost"
          size="sm"
          className="text-bad"
          onClick={() => {
            actions.deleteTask(date, task.id)
            onClose()
          }}
        >
          <Icon name="trash" size={16} /> Delete
        </Btn>
      </div>
    </Sheet>
  )
}

function TrimSheet({ day, onClose }: { day: DayRecord; onClose: () => void }) {
  const open = day.tasks.filter((t) => !t.done)
  const [result, setResult] = useState<{ tasks: Task[]; usedAI: boolean } | null>(null)
  const snapshot = useRef(JSON.stringify(day.tasks))
  const request = useRef<ReturnType<typeof smartTrim> | null>(null)

  useEffect(() => {
    let alive = true
    request.current ??= smartTrim(open)
    request.current.then((r) => alive && setResult(r))
    return () => {
      alive = false
    }
    // Runs once, for the task list the sheet was opened with.
  }, [])

  const before = open.reduce((a, t) => a + t.minutes, 0)
  const after = result?.tasks.reduce((a, t) => a + t.minutes, 0) ?? 0

  return (
    <Sheet onClose={onClose} title="Smart Trim">
      {!result ? (
        <div className="flex flex-col items-center py-10">
          <span className="mb-4 h-8 w-8 rounded-full border-[3px] border-accent border-t-transparent" style={{ animation: 'spin 0.8s linear infinite' }} />
          <p className="text-[14px] text-dim">Lightening your day…</p>
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-around rounded-2xl bg-surface-alt py-4 text-center">
            <div>
              <p className="font-display text-xl font-extrabold text-dim line-through">{formatMinutes(before)}</p>
              <p className="text-[11px] text-dim">{open.length} tasks</p>
            </div>
            <Icon name="arrow" className="text-accent" />
            <div>
              <p className="font-display text-xl font-extrabold text-good">{formatMinutes(after)}</p>
              <p className="text-[11px] text-dim">{result.tasks.length} tasks</p>
            </div>
          </div>
          {result.usedAI && <ReportSuggestion/>}
          <ul className="mb-4 flex flex-col gap-2">
            {result.tasks.map((t) => (
              <li key={t.id} className="rounded-2xl border border-line px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[14px] font-medium leading-snug text-ink">{t.text}</p>
                  <span className="shrink-0 text-[12px] text-dim">{formatMinutes(t.minutes)}</span>
                </div>
                <p className="mt-1 text-[12px] text-dim">
                  <span className={`font-semibold ${PRIORITY_META[t.priority].text}`}>{PRIORITY_META[t.priority].label}</span>
                  {t.note ? ` · ${t.note}` : ''}
                </p>
              </li>
            ))}
          </ul>
          <p className="mb-4 text-[12px] leading-relaxed text-dim">Only session lengths change. All tasks stay on your list. {result.usedAI ? '' : 'Trimmed on your device.'}</p>
          <Btn
            full
            size="lg"
            onClick={() => {
              if (!actions.applyTrim(day.date, snapshot.current, result.tasks)) {
                onClose()
                return toast('Your list changed. Open Smart Trim again.', 'warning')
              }
              toast('Shorter sessions applied. Undo is available on Today.', 'success')
              onClose()
            }}
          >
            {after < before ? 'Apply shorter sessions' : 'Keep current estimates'}
          </Btn>
          <Btn full variant="outline" className="mt-2" onClick={onClose}>
            Keep my list
          </Btn>
        </>
      )}
    </Sheet>
  )
}

// ─── Carry-over ───────────────────────────────────────────────────────────────

function CarryCard({ today, from, tasks }: { today: string; from: string; tasks: Task[] }) {
  const [picked, setPicked] = useState<string[]>(tasks.map((t) => t.id))
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  return (
    <div className="mb-4 rounded-3xl glass-lite p-4">
      <p className="font-display text-[15px] font-bold text-ink">
        {tasks.length} unfinished from {from === addDays(today, -1) ? 'yesterday' : 'earlier'}
      </p>
      <p className="mb-3 text-[12.5px] text-dim">Bring them into today, or let them go.</p>
      <ul className="mb-3 flex flex-col gap-1.5">
        {tasks.map((t) => (
          <li key={t.id}>
            <button onClick={() => toggle(t.id)} role="checkbox" aria-checked={picked.includes(t.id)} className="press flex w-full items-center gap-3 rounded-xl bg-surface-alt px-3 py-2.5 text-left">
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${picked.includes(t.id) ? 'border-accent bg-accent text-on-accent' : 'border-line'}`}>{picked.includes(t.id) && <Icon name="check" size={13} />}</span>
              <span className="min-w-0 flex-1 text-[13.5px] text-ink">{t.text}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Btn size="sm" className="flex-1" disabled={!picked.length} onClick={() => actions.resolveCarry(today, from, picked)}>
          Carry {picked.length || ''} over
        </Btn>
        <Btn size="sm" variant="outline" className="flex-1" onClick={() => actions.resolveCarry(today, from, [])}>
          Let them go
        </Btn>
      </div>
    </div>
  )
}

// ─── Screen ───────────────────────────────────────────────────────────────────

const SECTIONS: Priority[] = ['high', 'medium', 'low']

const GREETING = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Still up?' }

export default function TodayScreen({ state, time, streak, addOpen, setAddOpen, tomorrow, setTomorrow, onNavigate }: { state: AppState; time: Date; streak: number; addOpen: boolean; setAddOpen: (v: boolean) => void; tomorrow: boolean; setTomorrow: (v: boolean) => void; onNavigate: (s: 'night' | 'progress') => void }) {
  const today = logicalKey(time)
  // With the daytime lock off nothing is sealed, so tomorrow's list can be opened now.
  const canPeek = !state.settings.daytimeLock
  const ahead = canPeek && tomorrow
  const date = ahead ? addDays(today, 1) : today
  const day: DayRecord = state.days[date] ?? { date, tasks: [], focusMinutes: 0 }
  // Tasks stay in the order the user has put them in.
  const tasks = day.tasks
  const open = tasks.filter((t) => !t.done)
  const done = tasks.filter((t) => t.done)
  const minutesLeft = open.reduce((a, t) => a + t.minutes, 0)
  // One flat list with the three section headings mixed in, so a task can be dragged
  // within a section or across a heading into another one.
  type Row = { id: string; section?: Priority; task?: Task }
  const rows: Row[] = SECTIONS.flatMap((p) => [{ id: `§${p}`, section: p }, ...open.filter((t) => t.priority === p).map((t) => ({ id: t.id, task: t }))])
  /** The section a row sits in for a given order: the last heading above it. */
  const sectionAt = (ids: string[], id: string): Priority => {
    let section: Priority = 'high'
    for (const x of ids) {
      if (x === id) break
      if (x.startsWith('§')) section = x.slice(1) as Priority
    }
    return section
  }
  const arrange = (ids: string[]) => {
    let section: Priority = 'high'
    const placed: { id: string; priority: Priority }[] = []
    for (const id of ids) {
      if (id.startsWith('§')) section = id.slice(1) as Priority
      else placed.push({ id, priority: section })
    }
    actions.arrange(date, placed)
  }

  const [editing, setEditing] = useState<string | null>(null)
  const [trimming, setTrimming] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  const editingTask = day.tasks.find((t) => t.id === editing)

  // Celebrate the moment the last task gets ticked.
  const seen = useRef({ date, complete: Boolean(day.completedAt) })
  useEffect(() => {
    if (seen.current.date === date && day.completedAt && !seen.current.complete) {
      setCelebrate(true)
      haptic('success')
    }
    seen.current = { date, complete: Boolean(day.completedAt) }
  }, [date, day.completedAt])

  // Unfinished work from the last couple of days.
  let carryFrom: string | null = null
  let carryTasks: Task[] = []
  if (!ahead && !day.carryResolved) {
    for (let i = 1; i <= 3 && !carryFrom; i++) {
      const key = addDays(today, -i)
      const left = state.days[key]?.tasks.filter((t) => !t.done) ?? []
      if (left.length) {
        carryFrom = key
        carryTasks = left
      }
    }
  }

  const captureOpen = isCaptureOpen(state.settings.captureOpensAt, time)
  const tomorrowPlanned = Boolean(state.days[addDays(today, 1)]?.plannedAt)
  const planTonight = state.settings.daytimeLock && captureOpen && !tomorrowPlanned
  const toggle = (id: string) => {
    haptic()
    actions.toggleTask(date, id)
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="scroll-area anim-screen nav-pad min-h-0 flex-1 px-6 pb-8 pt-7">
        <Header icon="sun">
          <StreakChip streak={streak} onClick={() => onNavigate('progress')} />
        </Header>

        {canPeek && (
          <div className="mb-4">
            <Segmented options={[{ value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }]} value={ahead ? 'tomorrow' : 'today'} onChange={(v) => setTomorrow(v === 'tomorrow')} />
          </div>
        )}
        <p className="text-[13px] text-dim">{prettyDate(date)}</p>
        <h1 className="mb-5 font-display text-[28px] font-extrabold leading-tight tracking-tight text-ink">{day.headline || (ahead ? 'Tomorrow' : GREETING[partOfDay(time)])}</h1>

        {tasks.length > 0 && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl glass-lite px-3.5 py-2.5">
            <Ring value={done.length / tasks.length} size={44} stroke={5} color={open.length ? 'var(--accent)' : 'var(--good)'}>
              <span className="font-display text-[12px] font-extrabold text-ink">
                {done.length}/{tasks.length}
              </span>
            </Ring>
            <div className="min-w-0">
              <p className="font-display text-[14.5px] font-bold leading-tight text-ink">{open.length ? `${open.length} to go` : 'Mission complete 🎉'}</p>
              <p className="text-[12px] leading-snug text-dim">{open.length ? `About ${formatMinutes(minutesLeft)} of work left` : 'Everything on this list is done.'}</p>
            </div>
          </div>
        )}

        {carryFrom && <CarryCard today={today} from={carryFrom} tasks={carryTasks} />}

        {tasks.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center">
            <svg viewBox="0 0 120 100" width={132} height={110} className="mb-5" aria-hidden="true">
              <path d="M20 75 Q60 20 100 75" fill="none" stroke="var(--accent)" strokeOpacity="0.18" strokeWidth="3" />
              <path d="M32 75 Q60 34 88 75" fill="none" stroke="var(--accent)" strokeOpacity="0.32" strokeWidth="2.5" />
              <circle cx="60" cy="58" r="14" fill="var(--accent)" />
              <rect x="14" y="75" width="92" height="3" rx="1.5" fill="var(--line)" />
            </svg>
            <h2 className="font-display text-[19px] font-bold text-ink">{ahead ? 'Nothing planned for tomorrow yet' : 'No mission for today'}</h2>
            <p className="mt-2 max-w-[270px] text-[14px] leading-relaxed text-dim">{canPeek ? 'Speak or type a brain dump on the Night tab and the tasks appear here, or add one by hand.' : captureOpen ? 'Add a task by hand, or do tonight’s brain dump and wake up to a plan.' : 'Add what you need to do by hand. Tonight, dump your thoughts and tomorrow plans itself.'}</p>
            <Btn className="mt-5" onClick={() => setAddOpen(true)}>
              <Icon name="plus" size={18} /> Add a task
            </Btn>
          </div>
        ) : (
          <>
            {open.length > 0 && (
              <>
                <p className="mb-1 text-right text-[11.5px] text-dim">Hold and drag to reorder or change priority</p>
                <ReorderList
                  items={rows}
                  isFixed={(r) => Boolean(r.section)}
                  onReorder={arrange}
                  renderItem={(r, handle, dragging, dropOrder) => {
                    if (r.task) return <TaskRow task={r.task} onToggle={() => toggle(r.task!.id)} onOpen={() => setEditing(r.task!.id)} handle={handle} landing={dragging && dropOrder ? sectionAt(dropOrder, r.id) : undefined} />
                    const m = PRIORITY_META[r.section!]
                    const count = open.filter((t) => t.priority === r.section).length
                    return (
                      <div className="flex items-center gap-2 px-1 pt-3">
                        <span className={`h-2.5 w-2.5 rounded-full ${m.dot}`} />
                        <h2 className={`font-display text-[13px] font-extrabold uppercase tracking-[0.12em] ${m.text}`}>{m.label}</h2>
                        <span className="text-[12px] text-dim">{count || 'empty — drag a task here'}</span>
                      </div>
                    )
                  }}
                />
              </>
            )}

            <button onClick={() => setAddOpen(true)} className="press mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line py-3.5 text-[14px] font-semibold text-dim">
              <Icon name="plus" size={17} /> Add a task
            </button>

            {day.tasks.some(t=>t.beforeTrim !== undefined) && (
              <Btn full variant="outline" className="mt-3" onClick={()=>actions.undoTrim(date)}>Undo Smart Trim</Btn>
            )}
            {open.length >= 4 && (
              <div className="mt-4 flex items-center gap-3 rounded-3xl border border-line bg-accent-soft p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-display text-[15px] font-bold text-ink">Feeling overwhelmed?</p>
                  <p className="text-[12.5px] leading-snug text-dim">Lighten today while protecting what matters.</p>
                </div>
                <Btn size="sm" onClick={() => setTrimming(true)}>
                  Smart Trim
                </Btn>
              </div>
            )}

            {done.length > 0 && (
              <div className="mt-5">
                <button onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="press mb-2 flex w-full items-center justify-between font-display text-[12px] font-bold uppercase tracking-[0.1em] text-dim">
                  <span>Done · {done.length}</span>
                  <span>{showDone ? 'Hide' : 'Show'}</span>
                </button>
                {showDone && (
                  <ul className="flex flex-col gap-2.5">
                    {done.map((t) => (
                      <li key={t.id}>
                        <TaskRow task={t} onToggle={() => toggle(t.id)} onOpen={() => setEditing(t.id)} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}

        {planTonight && (
          <button onClick={() => onNavigate('night')} className="press mt-5 flex w-full items-center gap-3 rounded-3xl glass-lite p-4 text-left">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <Icon name="moon" fill />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[15px] font-bold text-ink">Tomorrow isn’t planned yet</span>
              <span className="block text-[12.5px] text-dim">{streak >= 2 ? `Two minutes keeps your ${streak}-day streak alive.` : 'Two minutes tonight, and tomorrow is decided.'}</span>
            </span>
            <Icon name="arrow" className="text-accent" />
          </button>
        )}
      </div>

      {addOpen && (
        <Sheet onClose={() => setAddOpen(false)} title="Add a task">
          <TaskForm
            submitLabel={ahead ? 'Add to tomorrow' : 'Add to today'}
            onSubmit={(v) => {
              actions.addTask(date, v.text, v.priority, v.minutes)
              setAddOpen(false)
              haptic()
            }}
          />
        </Sheet>
      )}

      {editingTask && (
        <TaskSheet
          task={editingTask}
          date={date}
          onClose={() => setEditing(null)}
        />
      )}

      {trimming && <TrimSheet day={day} onClose={() => setTrimming(false)} />}

      {celebrate && (
        <>
          <Confetti />
          <Dialog onClose={() => setCelebrate(false)} label="Mission complete">
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-accent-soft text-4xl">🏆</div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink">Mission complete</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-dim">You did everything you set out to do today.</p>
              <div className="my-5 grid grid-cols-3 gap-2">
                {[
                  { v: String(done.length), l: 'tasks done' },
                  { v: `${streak}`, l: 'day streak' },
                  { v: formatMinutes(done.reduce((a, t) => a + t.minutes, 0)), l: 'of work' },
                ].map((s) => (
                  <div key={s.l} className="rounded-2xl bg-surface-alt px-2 py-3">
                    <p className="font-display text-lg font-extrabold text-accent">{s.v}</p>
                    <p className="text-[11px] text-dim">{s.l}</p>
                  </div>
                ))}
              </div>
              <Btn
                full
                size="lg"
                onClick={() => {
                  setCelebrate(false)
                  onNavigate(planTonight ? 'night' : 'progress')
                }}
              >
                {planTonight ? 'Plan tomorrow' : 'See my progress'}
              </Btn>
              <button onClick={() => setCelebrate(false)} className="press mt-3 w-full py-2 text-[13.5px] font-semibold text-dim">
                Close
              </button>
            </div>
          </Dialog>
        </>
      )}
    </div>
  )
}
