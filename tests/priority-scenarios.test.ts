import { expect, it } from 'vitest'
import data from './eval/scenarios.json'
import { planLocally } from '../src/services/groqService'
import type { PriorityProfile } from '../src/lib/profile'

// Same acceptance criteria as the live evaluation, fixed to a Wednesday night.
const ctx = {
  targetDate: '2026-12-17', isToday: false, nowLabel: 'Wednesday 9:30 PM',
  calendar: ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'].map((d, i) => `${i}: ${d}`),
  existing: [], pending: [], capacity: null,
}

for (const sc of data.scenarios) {
  it(`offline scenario ${sc.id} (${sc.who})`, () => {
    const person = data.people[sc.who as keyof typeof data.people]
    const profile = person ? { ...person, updatedAt: 0 } as PriorityProfile : undefined
    const { tasks, oneThingId } = planLocally(sc.dump, ctx, { profile })
    const main = tasks.find(t => t.id === oneThingId)
    const matches = (word: string) => tasks.filter(t => t.text.toLowerCase().includes(word))
    const failed: string[] = []
    for (const key of sc.high ?? []) if (!matches(key).some(t => t.priority === 'high')) failed.push('High ' + key)
    for (const key of sc.notLow ?? []) if (!matches(key).some(t => t.priority !== 'low')) failed.push('Not Low ' + key)
    for (const key of sc.low ?? []) if (!matches(key).length || !matches(key).every(t => t.priority === 'low')) failed.push('Low ' + key)
    for (const key of sc.notHigh ?? []) if (matches(key).some(t => t.priority === 'high')) failed.push('Not High ' + key)
    for (const key of sc.absent ?? []) if (matches(key).length) failed.push('Absent ' + key)
    if (sc.main && !main?.text.toLowerCase().includes(sc.main)) failed.push('Main ' + sc.main)
    expect(tasks.filter(t => t.priority === 'high').length).toBeLessThanOrEqual(sc.maxHigh ?? 2)
    expect(failed, tasks.map(t => t.priority + ' ' + t.text).join(' | ')).toEqual([])
  })
}
