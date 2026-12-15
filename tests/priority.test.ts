// Astra's 48 reference scenarios (docs/actnote-prioritisation-v2.md, section H):
// 8 quiz profiles × 6 brain dumps, run through the real planDay with frozen facts.
// Each cell is High / Medium / Low / one thing, in display order.

import { describe, expect, it } from 'vitest'
import { planDay, type Signals } from '../src/lib/priority'
import type { LifeArea, PriorityProfile } from '../src/lib/profile'
import type { Task } from '../src/lib/store'

type Profile = Pick<PriorityProfile, 'focus' | 'regrets' | 'dayStyle' | 'dailyHours'>

const PEOPLE: Record<string, Profile> = {
  A: { focus: ['study', 'learning'], regrets: ['deadlines', 'goals'], dayStyle: 'hardest', dailyHours: 2 },
  B: { focus: ['work', 'family'], regrets: ['people', 'deadlines'], dayStyle: 'quick', dailyHours: 4 },
  C: { focus: ['health', 'study'], regrets: ['health', 'goals'], dayStyle: 'quick', dailyHours: 2 },
  D: { focus: ['business', 'money'], regrets: ['deadlines'], dayStyle: 'due', dailyHours: 6 },
  E: { focus: ['family', 'health'], regrets: ['people', 'health'], dayStyle: 'hardest', dailyHours: 2 },
  F: { focus: ['creative', 'work'], regrets: ['goals'], dayStyle: 'quick', dailyHours: 4 },
  G: { focus: ['money', 'home'], regrets: ['deadlines', 'people'], dayStyle: 'due', dailyHours: 2 },
  H: { focus: ['learning', 'study', 'work'], regrets: ['goals', 'deadlines'], dayStyle: 'hardest', dailyHours: 6 },
}

// id, area, minutes, stakes, deadline offset, flags: f fixed · w waiting · o optional · s stressed · p pushed 3×
type Fact = [string, LifeArea, number, Signals['stakes'], (number | null)?, string?]
const DUMPS: Fact[][] = [
  [['A', 'study', 60, 'high', 0], ['R', 'money', 10, 'high', 1], ['T', 'home', 15, 'low']],
  [['D', 'health', 30, 'medium', null, 'f'], ['M', 'family', 10, 'medium', null, 'w'], ['G', 'health', 30, 'medium'], ['B', 'creative', 15, 'low', null, 'o']],
  [],
  [['P', 'business', 90, 'high', 0], ['S', 'study', 90, 'medium'], ['W', 'work', 90, 'medium'], ['L', 'learning', 60, 'medium'], ['C', 'creative', 60, 'medium'], ['Y', 'health', 15, 'medium']],
  [['V', 'work', 10, 'medium', null, 'p'], ['F', 'family', 15, 'medium', null, 'w'], ['E', 'health', 30, 'medium', null, 's']],
  [['K', 'home', 10, 'low'], ['N', 'study', 15, 'low'], ['J', 'creative', 15, 'low', null, 'o']],
]

// Astra's expected matrix, rows A–H, columns dump 1–6.
const EXPECTED: Record<string, string[]> = {
  A: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/Y/SLWC/P', 'E/VF/-/E', '-/N/KJ/N'],
  B: ['A/R/T/A', 'M/DG/B/M', '-/-/-/-', 'P/LW/YCS/P', 'V/FE/-/V', '-/-/KNJ/K'],
  C: ['A/R/T/A', 'D/MG/B/D', '-/-/-/-', 'P/Y/LCSW/P', 'E/VF/-/E', '-/-/NKJ/N'],
  D: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/SWLY/C/P', 'E/VF/-/E', '-/-/KNJ/K'],
  E: ['A/R/T/A', 'M/DG/B/M', '-/-/-/-', 'P/Y/SWLC/P', 'F/EV/-/F', '-/-/KNJ/K'],
  F: ['A/R/T/A', '-/MDG/B/M', '-/-/-/-', 'P/CW/YLS/P', 'V/FE/-/V', '-/-/KNJ/K'],
  G: ['AR/-/T/A', '-/MDG/B/M', '-/-/-/-', 'P/Y/SWLC/P', 'E/FV/-/E', '-/-/KNJ/K'],
  H: ['A/R/T/A', '-/MDG/B/M', '-/-/-/-', 'P/LSWY/C/P', 'V/EF/-/V', '-/N/KJ/N'],
}

function run(person: Profile, facts: Fact[]): string {
  const items = facts.map(([id, area, minutes, stakes, dueIn = null, flags = '']) => {
    const task: Task = { id, text: id, priority: 'medium', minutes, done: false, source: 'ai', carried: 0 }
    const signals: Signals = {
      dueIn,
      stakes,
      area,
      fixedTime: flags.includes('f'),
      others: flags.includes('w'),
      optional: flags.includes('o'),
      stressed: flags.includes('s'),
      pushed: flags.includes('p') ? 3 : 0,
    }
    return { task, signals }
  })
  const plan = planDay(items, { profile: person, budget: person.dailyHours * 60 })
  const section = (p: Task['priority']) => plan.tasks.filter((t) => t.priority === p).map((t) => t.id).join('') || '-'
  return [section('high'), section('medium'), section('low'), plan.oneThingId ?? '-'].join('/')
}

describe("Astra's 48 reference scenarios", () => {
  for (const [who, person] of Object.entries(PEOPLE)) {
    DUMPS.forEach((dump, i) => {
      it(`persona ${who} × dump ${i + 1}`, () => {
        expect(run(person, dump)).toBe(EXPECTED[who][i])
      })
    })
  }
})

describe('hard rules', () => {
  it('never more than two automatic Highs, appointments never Low, optional always Low', () => {
    for (const person of Object.values(PEOPLE))
      for (const dump of DUMPS) {
        const facts = dump.map(([id, , , , , flags = '']) => ({ id, flags }))
        const cell = run(person, dump).split('/')
        expect(cell[0].replace('-', '').length).toBeLessThanOrEqual(2)
        for (const { id, flags } of facts) {
          if (flags.includes('f')) expect(cell[2]).not.toContain(id)
          if (flags.includes('o')) expect(cell[2]).toContain(id)
        }
      }
  })

  it('learning from moves lifts an area, within bounds', () => {
    const facts: Fact[] = [['G', 'health', 30, 'medium'], ['N', 'study', 30, 'medium']]
    const items = () => facts.map(([id, area, minutes, stakes]) => ({ task: { id, text: id, priority: 'medium' as const, minutes, done: false, source: 'ai' as const, carried: 0 }, signals: { dueIn: null, stakes, area, fixedTime: false, others: false, optional: false, stressed: false, pushed: 0 } }))
    const plain = planDay(items(), {})
    const learned = planDay(items(), { learned: (a) => (a === 'health' ? 1 : 0) })
    expect(plain.scores.get('G')).toBe(2)
    expect(learned.scores.get('G')).toBe(3)
    expect(learned.tasks[0].id).toBe('G')
  })

  it('explains each High in 48 characters or fewer', () => {
    const plan = planDay(
      [{ task: { id: 'A', text: 'Submit the assignment', priority: 'medium', minutes: 60, done: false, source: 'ai', carried: 0 }, signals: { dueIn: 0, stakes: 'high', area: 'study', fixedTime: false, others: false, optional: false, stressed: false, pushed: 0 } }],
      { profile: PEOPLE.A, budget: 120 },
    )
    expect(plan.why.get('A')).toBe('Due today · Studies is your #1')
    for (const line of plan.why.values()) expect(line.length).toBeLessThanOrEqual(48)
  })
})
