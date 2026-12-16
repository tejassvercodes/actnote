import { describe, expect, it } from 'vitest'
import { planDay, scoreOf, signalsFromModel, signalsFromText, typicalMinutes, type Signals } from '../src/lib/priority'
import type { AppState, Task } from '../src/lib/store'
import { buildPlanContext } from '../src/services/planContext'
import { planLocally } from '../src/services/groqService'

const facts: Signals = { stakes: 'medium', dueIn: null, others: false, stressed: false, pushed: 0, fixedTime: false, optional: false }
function row(id: string, minutes: number, overrides: Partial<Signals> = {}, when?: string) {
  const task: Task = { id, text: id, minutes, when, priority: 'medium', done: false, carried: 0, source: 'ai' }
  return { task, signals: { ...facts, ...overrides } }
}
const ctx = { targetDate: '2026-12-17', isToday: false, calendar: ['0: Thursday','1: Friday'], existing: [], pending: [], nowLabel: 'Wed 9 PM', capacity: null }

describe('consequence and preference', () => {
  it('keeps urgency monotone across the old cutoffs and between whole days', () => {
    const score = (dueIn: number) => scoreOf({ ...facts, dueIn }).total
    const values = [-1, 0, 0.5, 1, 2, 3, 4, 5, 6, 7, 10].map(score)
    expect(values.every((v, i) => !i || v < values[i - 1])).toBe(true)
    expect(score(-30)).toBe(score(-1))
    expect(scoreOf({ ...facts, stakes: 'low', dueIn: 0 }).total).toBeLessThan(scoreOf(facts).total)
  })

  it('guards against invalid and excessive learned weights', () => {
    const s: Signals = { ...facts, area: 'money', stakes: 'high' }
    for (const value of [-100, NaN, Infinity]) expect(scoreOf(s, { learned: () => value }).total).toBe(5)
    expect(scoreOf(s, { learned: () => 100 }).total).toBe(5.75)
    const score = scoreOf(s, { profile: { focus: ['money'], regrets: ['goals'], dayStyle: 'quick' }, learned: () => 0.75 })
    expect(score.areaPoints + score.regretPoints).toBe(2)
    expect(score.learnedPoints).toBe(0.5)
  })

  it('keeps an irreversible deadline ahead of a louder promise on a short day', () => {
    const p = planDay([
      row('promise', 5, { stakes: 'high', dueIn: 1, others: true, stressed: true, area: 'work' }),
      row('cutoff', 45, { stakes: 'high', dueIn: 0, pushed: 6 }),
    ], { budget: 60, profile: { dayStyle: 'quick', focus: ['work'], regrets: ['people'] } })
    expect(p.oneThingId).toBe('cutoff')
    expect(p.tasks.map(t => t.priority)).toEqual(['high', 'medium'])
  })

  it('excludes appointments and deadline corrections from preference training', () => {
    const p = planDay([row('event', 5, { fixedTime: true }), row('errand', 10, { stakes: 'low', dueIn: 1 })])
    expect(p.tasks.every(t => t.firm)).toBe(true)
  })
})

describe('packing and existing commitments', () => {
  it('reserves costly deadlines before filling the rest of a day', () => {
    const p = planDay([
      row('first', 40, { stakes: 'high', dueIn: 0 }),
      row('want', 30, { stakes: 'high', area: 'work', stressed: true, others: true }),
      row('fees', 60, { stakes: 'high', dueIn: 1 }),
    ], { budget: 120 })
    expect(p.tasks.map(t => [t.id, t.priority])).toEqual([['first','high'], ['fees','medium'], ['want','low']])
    expect(p.protectedMinutes).toBe(100)
    expect(p.demoted).toBe(1)
  })

  it('charges quick exceptions against actual room and only once', () => {
    const p = planDay([row('main',90,{ stakes:'high' }), row('a',15), row('b',15), row('c',10)], { budget:120 })
    expect(p.plannedMinutes).toBe(120)
    expect(p.demoted).toBe(1)
    expect(p.tasks.at(-1)?.priority).toBe('low')
  })

  it('never creates quick tasks out of a zero-minute budget', () => {
    const p=planDay([row('phone',5),row('walk',10,{area:'health', optional:true})],{budget:0})
    expect(p.plannedMinutes).toBe(0)
    expect(p.demoted).toBe(1)
  })

  it('does not erase an overflow count when filling spare room with a focus task', () => {
    const p=planDay([row('large',90),row('small',10,{area:'creative',stakes:'low'})],{budget:60,profile:{focus:['creative'],regrets:[],dayStyle:'quick'}})
    expect(p.demoted).toBe(1)
    expect(p.tasks[0].id).toBe('small')
  })

  it('respects earlier manual choices and minutes spent on a merged plan', () => {
    const previous: Task[] = [{...row('pinned',30).task,priority:'high'}, {...row('done',30).task,done:true}]
    const before=JSON.stringify(previous)
    const p=planDay([row('urgent',10,{stakes:'high',dueIn:0}),row('also',10,{stakes:'high',dueIn:1}),row('extra',45)],{budget:120,existing:previous})
    expect(p.available).toBe(60)
    expect(p.tasks.map(t=>t.priority)).toEqual(['high','medium','low'])
    expect(JSON.stringify(previous)).toBe(before)
  })

  it('counts overlapping appointments and transitions once, ignoring past events', () => {
    const events = [row('past',60,{fixedTime:true},'9 AM'), row('a',30,{fixedTime:true},'9 PM'), row('b',30,{fixedTime:true},'9:15 PM')]
    const p=planDay([...events,row('work',60)], {budget:180,clockMinutes:120})
    expect(p.available).toBe(60)
    expect(p.total).toBe(60)
    expect(p.tasks.filter(t=>t.fixedTime).every(t=>t.priority==='medium')).toBe(true)
    expect(p.demoted).toBe(1)
  })

  it('uses comparable days conservatively and resists one marathon', () => {
    const days=[30,30,30,400,100,100,100,100,100]
    expect(typicalMinutes(days,[30,30,30])).toBe(100)
    expect(typicalMinutes(days,[30,30,30,400])).toBe(72)
  })

  it('keeps appointment-only days out of flexible history and closes the logical day after midnight', () => {
    const days=Object.fromEntries([10,11,12,13].map(d=> {
      const date='2026-12-'+d
      return [date,{date,tasks:[{...row('event',120).task,done:true,fixedTime:true}, {...row('work',30).task,done:d!==13}]}]
    }))
    const state={days,settings:{}} as AppState
    const result=buildPlanContext(state,'2026-12-16','2026-12-16',new Date(2026,11,17,1))
    expect(result.minutesLeftToday).toBe(0)
    expect(result.capacity).toMatchObject({days:3,minutesDone:30})
  })
})

describe('evidence in a dump', () => {
  it('treats named cutoffs and refills consistently across extraction paths', () => {
    for(const text of ['Refill prescription','File GST return','Pay electricity bill due Friday']) {
      expect(signalsFromText(text).stakes).toBe('high')
      expect(signalsFromModel({stakes:'low'},text,1,0).stakes).toBe('high')
    }
    expect(signalsFromText('Read a tax article').stakes).not.toBe('high')
  })

  it('differentiates a dependency, a blocked user and negated emphasis', () => {
    expect(signalsFromText('I am waiting for the supplier').others).toBe(false)
    expect(signalsFromText('The supplier is waiting').others).toBe(true)
    expect(signalsFromText('UPI transfer is not urgent').stressed).toBe(false)
    expect(signalsFromText('Pay the electricity bill for Dad').area).toBe('money')
  })

  it('keeps prep and by-time deadlines separate from fixed events', () => {
    expect(signalsFromText('Meeting at 5 PM').fixedTime).toBe(true)
    expect(signalsFromText('Prepare for the meeting at 5 PM').fixedTime).toBe(false)
    expect(signalsFromText('Send meeting notes by 5 PM')).toMatchObject({fixedTime:false,dueIn:0})
    expect(signalsFromText('Maybe dentist at 5 PM')).toMatchObject({fixedTime:false,optional:true})
  })

  it('associates a dependency with its action and preserves numbered study ranges', () => {
    const p=planLocally('Fix the outage, the client is waiting on it. Exam on Friday, revise chapters 4 and 5',ctx)
    expect(p.tasks.map(t=>t.text)).toEqual(['Revise chapters 4 and 5','Fix the outage'])
    expect(p.tasks[0].when).toBe('due Fri')
    expect(p.later).toHaveLength(1)
  })

  it('does not inherit pushes from an unrelated task sharing a short name', () => {
    const pending = [{ text: 'Pay rent', timesPushed: 5 }]
    const unrelated = planLocally('Pay rent deposit', { ...ctx, pending: [{ text: 'Pay rent deposits', timesPushed: 5 }] })
    expect(unrelated.tasks[0].priority).toBe('high')
    const matched = planLocally('Pay rent', { ...ctx, pending })
    expect(matched.tasks[0].priority).toBe('medium')
    expect(matched.tasks[0].why).toContain('Moved 5 times')
  })

  it('counts a named commitment once and shows the remaining flexible time', () => {
    const p = planLocally('Practice piano for 60 minutes, practice piano for 60 minutes', ctx, { existing: [row('already', 90).task] })
    expect(p.tasks).toHaveLength(1)
    expect(p.tasks[0].priority).toBe('low')
    expect(p.realityCheck).toContain('30 min')
  })

  it('distinguishes the day after tomorrow from tomorrow and preserves explicit durations',()=>{
    const p=planLocally('Write essay due day after tomorrow, take a 20 minute walk',ctx)
    expect(p.later).toHaveLength(0)
    expect(p.tasks[0].when).toBe('due Fri')
    expect(p.tasks[1].minutes).toBe(20)
  })
})
