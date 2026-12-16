import { expect, it } from 'vitest'
import { planLocally } from '../src/services/groqService'

const ctx = { targetDate: '2026-12-17', calendar: ['0: Thursday'], existing: [], pending: [], capacity: null, isToday: false, nowLabel: 'Wed 9:30 PM' } as any

it('offline planner reads deadlines and keeps them out of the task names', () => {
  const m = planLocally('finish the chem assignment its due friday, pay the electricity bill last date tomorrow, file GST return due in 3 days, i want to go to gym tomorrow', ctx)
  const by = Object.fromEntries(m.tasks.map((t) => [t.text, t.priority]))
  expect(Object.keys(by)).toEqual(expect.arrayContaining(['Finish the chem assignment', 'Pay the electricity bill', 'File GST return']))
  expect(by['Pay the electricity bill']).not.toBe('low')
  expect(by['File GST return']).not.toBe('low')
})
