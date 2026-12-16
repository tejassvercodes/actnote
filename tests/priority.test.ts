// Prioritisation engine v3: the rules from 32 research reports (docs/research/DIGEST.md),
// tested on the real planDay with frozen facts. A cell is High / Medium / Low / main task.

import { describe, expect, it } from 'vitest'
import { planDay, scoreOf, type Signals } from '../src/lib/priority'
import { learnedValue, moveDelta, recordMove, type Learning } from '../src/lib/priorityLearning'
import type { LifeArea, PriorityProfile } from '../src/lib/profile'
import type { Task } from '../src/lib/store'

type Profile = Pick<PriorityProfile, 'focus' | 'regrets' | 'dayStyle' | 'dailyHours'>

const PEOPLE: Record<string, Profile> = {
  A: { focus: ['study', 'learning'], regrets: ['deadlines', 'goals'], dayStyle: 'hardest', dailyHours: 2 },
  B: { focus: ['work', 'family'], regrets: ['people', 'deadlines'], dayStyle: 'quick', dailyHours: 3 },
  C: { focus: ['health', 'study'], regrets: ['health', 'goals'], dayStyle: 'quick', dailyHours: 2 },
  D: { focus: ['business', 'money'], regrets: ['deadlines'], dayStyle: 'due', dailyHours: 5 },
  E: { focus: ['family', 'health'], regrets: ['people', 'health'], dayStyle: 'hardest', dailyHours: 2 },
  F: { focus: ['creative', 'work'], regrets: ['goals'], dayStyle: 'quick', dailyHours: 3 },
  G: { focus: ['money', 'home'], regrets: ['deadlines', 'people'], dayStyle: 'due', dailyHours: 2 },
  H: { focus: ['learning', 'study', 'work'], regrets: ['goals', 'deadlines'], dayStyle: 'hardest', dailyHours: 5 },
}

// id, area, minutes, stakes, deadline offset, flags: f fixed · w waiting · o optional · s stressed · p pushed 3× · P pushed 5×
type Fact = [string, LifeArea, number, Signals['stakes'], (number | null)?, string?]
const DUMPS: Fact[][] = [
  [['A', 'study', 60, 'high', 0], ['R', 'money', 10, 'high', 1], ['T', 'home', 15, 'low']],
  [['D', 'health', 30, 'medium', null, 'f'], ['M', 'family', 10, 'medium', null, 'w'], ['G', 'health', 30, 'medium'], ['B', 'creative', 15, 'low', null, 'o']],
  [],
  [['P', 'business', 90, 'high', 0], ['S', 'study', 90, 'medium'], ['W', 'work', 90, 'medium'], ['L', 'learning', 60, 'medium'], ['C', 'creative', 60, 'medium'], ['Y', 'health', 15, 'medium']],
  [['V', 'work', 10, 'medium', null, 'p'], ['F', 'family', 15, 'medium', null, 'w'], ['E', 'health', 30, 'medium', null, 's']],
  [['K', 'home', 10, 'low'], ['N', 'study', 15, 'low'], ['J', 'creative', 15, 'low', null, 'o']],
]

const task = (id: string, minutes: number): Task => ({ id, text: id, priority: 'medium', minutes, done: false, source: 'ai', carried: 0 })
const signals = (f: Fact): Signals => {
  const [, area, , stakes, dueIn = null, flags = ''] = f
  return { dueIn, stakes, area, fixedTime: flags.includes('f'), others: flags.includes('w'), optional: flags.includes('o'), stressed: flags.includes('s'), pushed: flags.includes('P') ? 5 : flags.includes('p') ? 3 : 0 }
}
function plan(facts: Fact[], opts: Parameters<typeof planDay>[1] = {}) {
  return planDay(facts.map((f) => ({ task: task(f[0], f[2]), signals: signals(f) })), opts)
}
function cell(p: ReturnType<typeof planDay>): string {
  const section = (s: Task['priority']) => p.tasks.filter((t) => t.priority === s).map((t) => t.id).join('') || '-'
  return [section('high'), section('medium'), section('low'), p.oneThingId ?? '-'].join('/')
}
const run = (person: Profile, facts: Fact[]) => cell(plan(facts, { profile: person, budget: person.dailyHours * 60 }))

// Reviewed by hand against the research rules; a change here is a change in behaviour.
const EXPECTED: Record<string, string[]> = {
  A: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/Y/SLWC/P', '-/FEV/-/F', '-/N/KJ/N'],
  B: ['AR/-/T/A', 'M/DG/B/M', '-/-/-/-', 'P/Y/LCWS/P', 'F/VE/-/F', '-/-/KNJ/K'],
  C: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/Y/LCSW/P', 'E/VF/-/E', '-/N/KJ/N'],
  D: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/SY/WLC/P', '-/FEV/-/F', '-/-/KNJ/K'],
  E: ['AR/-/T/A', 'M/DG/B/M', '-/-/-/-', 'P/Y/SWLC/P', 'F/EV/-/F', '-/-/NKJ/N'],
  F: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/Y/CLWS/P', '-/VFE/-/V', '-/-/KNJ/K'],
  G: ['AR/T/-/A', 'M/DG/B/M', '-/-/-/-', 'P/Y/SWLC/P', 'F/EV/-/F', '-/K/NJ/K'],
  H: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/LCY/SW/P', '-/FVE/-/F', '-/N/KJ/N'],
}

describe('48 reference scenarios (8 people × 6 brain dumps)', () => {
  for (const [who, person] of Object.entries(PEOPLE))
    DUMPS.forEach((dump, i) => it(`person ${who} × dump ${i + 1}`, () => expect(run(person, dump)).toBe(EXPECTED[who][i])))
})

describe('research rules', () => {
  it('consequence beats mere urgency: a costly task due in 3 days outranks a trivial one due today', () => {
    const p = plan([['chore', 'home', 15, 'low', 0], ['exam', 'study', 60, 'high', 3]], { budget: 180 })
    expect(p.scores.get('exam')!).toBeGreaterThan(p.scores.get('chore')!)
    expect(p.oneThingId).toBe('exam')
    expect(cell(p)).toBe('exam/chore/-/exam')
  })

  it('stress or preference alone never makes a task High', () => {
    const profile = { focus: ['home'] as LifeArea[], regrets: ['goals' as const], dayStyle: 'hardest' as const }
    const p = plan([['tidy', 'home', 20, 'low', 0, 's']], { profile, learned: () => 0.75, budget: 120 })
    expect(p.tasks[0].priority).not.toBe('high')
  })

  it('a low-stakes task with no deadline never becomes High, even in the #1 area', () => {
    const profile = { focus: ['creative'] as LifeArea[], regrets: ['deadlines' as const], dayStyle: 'hardest' as const }
    expect(cell(plan([['sketch', 'creative', 30, 'low']], { profile, budget: 120 }))).toBe('-/sketch/-/sketch')
  })

  it('preferences add at most 2 points', () => {
    const profile = { focus: ['study'] as LifeArea[], regrets: ['goals' as const, 'deadlines' as const], dayStyle: 'hardest' as const }
    const s: Signals = { dueIn: null, stakes: 'medium', area: 'study', fixedTime: false, others: false, optional: false, stressed: false, pushed: 0 }
    expect(scoreOf(s, { profile, learned: () => 0.75 }).total).toBe(4.5)
  })

  it('being pushed adds nothing, and earns a kinder nudge instead', () => {
    const p = plan([['a', 'work', 30, 'medium', null], ['b', 'work', 30, 'medium', null, 'p'], ['c', 'work', 30, 'medium', null, 'P']], { budget: 300 })
    expect(p.scores.get('a')).toBe(p.scores.get('b'))
    expect(p.why.get('b')).toBe('Moved 3 times · make it smaller?')
    expect(p.why.get('c')).toBe('Moved 5 times · shrink it or let it go?')
  })

  it('a task moved 5+ times stays out of High unless it is costly and due now', () => {
    expect(cell(plan([['x', 'work', 30, 'high', 3, 'P']], { budget: 300 }))).toBe('-/x/-/x')
    expect(cell(plan([['x', 'work', 30, 'high', 1, 'P']], { budget: 300 }))).toBe('x/-/-/x')
  })

  it('a short day holds one High', () => {
    const p = plan([['a', 'study', 20, 'high', 0], ['b', 'work', 20, 'high', 0]], { budget: 60 })
    expect(p.tasks.filter((t) => t.priority === 'high')).toHaveLength(1)
  })

  it('high stakes due tomorrow is never Low, even on a full day', () => {
    const p = plan([['big', 'work', 120, 'high', 0], ['rent', 'money', 10, 'high', 1], ['fees', 'study', 10, 'high', 1]], { budget: 60 })
    expect(cell(p)).toBe('big/rentfees/-/big')
  })

  it('appointments are Medium, never High, and use no flexible time', () => {
    const p = plan([['dentist', 'health', 60, 'high', 0, 'f'], ['report', 'work', 60, 'medium', 2]], { budget: 90 })
    expect(cell(p)).toBe('-/reportdentist/-/report')
  })

  it('the main task: something substantial due today wins when it is close to the top', () => {
    const p = plan([['proposal', 'work', 90, 'high', 4], ['form', 'study', 15, 'medium', 0]], { budget: 300 })
    expect(p.oneThingId).toBe('form')
    const q = plan([['proposal', 'work', 90, 'high', 4], ['ping', 'work', 5, 'low', 0]], { budget: 300 })
    expect(q.oneThingId).toBe('proposal')
  })

  it('close calls follow the person: biggest first, or a quick win', () => {
    const facts: Fact[] = [['essay', 'study', 90, 'high', 1], ['form', 'study', 15, 'high', 1]]
    const base = { focus: [] as LifeArea[], regrets: ['deadlines' as const] }
    expect(plan(facts, { profile: { ...base, dayStyle: 'hardest' }, budget: 300 }).oneThingId).toBe('essay')
    expect(plan(facts, { profile: { ...base, dayStyle: 'quick' }, budget: 300 }).oneThingId).toBe('form')
  })

  it('keeps one short self-care task even when it is optional', () => {
    expect(cell(plan([['walk', 'health', 20, 'low', null, 'o'], ['nap', 'health', 20, 'low', null, 'o']], { budget: 120 }))).toBe('-/walk/nap/-')
  })

  it('plans at most 5 tasks in High and Medium (4 on a day under 2 hours)', () => {
    const many: Fact[] = Array.from({ length: 8 }, (_, i) => [`t${i}`, 'work', 5, 'medium', null] as Fact)
    expect(plan(many, { budget: 300 }).tasks.filter((t) => t.priority !== 'low')).toHaveLength(5)
    expect(plan(many, { budget: 90 }).tasks.filter((t) => t.priority !== 'low')).toHaveLength(4)
  })

  it('packs to 80% of the time and pads longer tasks', () => {
    // 2 h → 102 usable minutes; a 60-minute task counts as 66, a 90-minute one as 112.
    expect(cell(plan([['a', 'work', 60, 'medium', null], ['b', 'work', 30, 'medium', null]], { budget: 120 }))).toBe('-/ab/-/a')
    expect(cell(plan([['a', 'work', 90, 'medium', null], ['b', 'work', 30, 'medium', null]], { budget: 120 }))).toBe('-/b/a/b')
  })

  it('marks urgent or costly tasks as firm, so moving them teaches nothing', () => {
    const p = plan([['a', 'work', 30, 'medium', 1], ['b', 'work', 30, 'medium', null], ['c', 'work', 30, 'high', null]], { budget: 300 })
    const firm = Object.fromEntries(p.tasks.map((t) => [t.id, Boolean(t.firm)]))
    expect(firm).toEqual({ a: true, b: false, c: true })
  })

  it('your dump: exam prep leads, the quick call still fits, gym waits on a 2-hour day', () => {
    const p = plan([['gym', 'health', 60, 'low', 0], ['swathi', 'social', 10, 'low', 0], ['exam', 'study', 90, 'high', 0]], { budget: 120 })
    expect(cell(p)).toBe('exam/swathi/gym/exam')
  })

  it('a health-first person keeps a short walk even when a big task fills the day', () => {
    const profile = { focus: ['health', 'family'] as LifeArea[], regrets: ['health' as const], dayStyle: 'quick' as const }
    const p = plan([['ppt', 'work', 120, 'high', 0], ['walk', 'health', 30, 'low']], { profile, budget: 120 })
    expect(p.tasks.find((t) => t.id === 'walk')!.priority).toBe('medium')
  })

  it('explains each High in 48 characters or fewer', () => {
    const profile = { focus: ['study'] as LifeArea[], regrets: ['deadlines' as const], dayStyle: 'hardest' as const }
    const p = plan([['A', 'study', 60, 'high', 0]], { profile, budget: 120 })
    expect(p.why.get('A')).toBe('Due today · Studies is your #1')
    for (const line of p.why.values()) expect(line.length).toBeLessThanOrEqual(48)
  })
})

describe('learning from moves', () => {
  const now = new Date(2026, 11, 16, 21).getTime()
  const day = 24 * 60 * 60 * 1000

  it('moves slowly: the first move counts half until another day confirms it', () => {
    let l: Learning = recordMove(undefined, 'health', moveDelta(1), now)
    expect(learnedValue(l, 'health', now)).toBeCloseTo(0.075)
    l = recordMove(l, 'health', moveDelta(1), now + day)
    expect(learnedValue(l, 'health', now + day)).toBeCloseTo(0.225, 2)
  })

  it('a jump of two sections counts double; down moves are smaller', () => {
    expect(moveDelta(1, 2)).toBeCloseTo(0.3)
    expect(moveDelta(-1)).toBeCloseTo(-0.1)
  })

  it('one area changes by at most 0.3 a day', () => {
    let l: Learning = { study: { v: 0, at: now - day, days: 3, day: 'old' } }
    for (let i = 0; i < 5; i++) l = recordMove(l, 'study', moveDelta(1, 2), now)
    expect(learnedValue(l, 'study', now)).toBeCloseTo(0.3)
  })

  it('stays within −0.5 and +0.75 and fades by half in 28 days', () => {
    let l: Learning = {}
    for (let i = 0; i < 20; i++) l = recordMove(l, 'work', moveDelta(1, 2), now + i * day)
    const top = now + 19 * day
    expect(learnedValue(l, 'work', top)).toBeCloseTo(0.75)
    expect(learnedValue(l, 'work', top + 28 * day)).toBeCloseTo(0.375)
    for (let i = 0; i < 40; i++) l = recordMove(l, 'work', moveDelta(-1, 2), top + i * day)
    expect(learnedValue(l, 'work', top + 39 * day)).toBeCloseTo(-0.5)
  })

  it('moving a task straight back undoes the first move', () => {
    const l1 = recordMove(undefined, 'family', moveDelta(1), now)
    const applied = learnedValue(l1, 'family', now)
    const l2 = recordMove(l1, 'family', -applied, now + 60_000, true)
    expect(learnedValue(l2, 'family', now + 60_000)).toBeCloseTo(0)
  })

  it('what is learned lifts an area, but cannot beat consequence', () => {
    const facts: Fact[] = [['gym', 'health', 30, 'medium'], ['notes', 'study', 30, 'medium']]
    expect(plan(facts, { learned: (a) => (a === 'health' ? 0.75 : 0) }).tasks[0].id).toBe('gym')
    const costly: Fact[] = [['gym', 'health', 30, 'low'], ['exam', 'study', 60, 'high', 2]]
    expect(plan(costly, { learned: (a) => (a === 'health' ? 0.75 : 0) }).tasks[0].id).toBe('exam')
  })
})
