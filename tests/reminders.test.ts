import {expect,it,vi,afterEach} from 'vitest'
import {buildSchedule} from '../src/lib/native'
import {getState} from '../src/lib/store'
afterEach(()=>vi.useRealTimers())
it.each([true,false])('omits task text from all reminders, sealed=%s',sealed=>{
 vi.useFakeTimers()
 vi.setSystemTime(new Date(2026,11,17,6))
 const date='2026-12-17'
 const day={date,plannedAt:Date.now(),openedAt:sealed?undefined:Date.now(),oneThingId:'1',tasks:[{id:'1',text:'private marker',done:false}]}
 const schedule=buildSchedule({...getState(),onboarded:true,days:{[date]:day as any}})
 expect(schedule.some(n=>n.id===300)).toBe(true)
 expect(schedule.some(n=>n.id===100)).toBe(true)
 expect(JSON.stringify(schedule)).not.toContain('private marker')
 expect(schedule.every(n=>n.channelId==='actnote-private-v2')).toBe(true)
})
it('clears schedules on deletion',()=>expect(buildSchedule({...getState(),onboarded:false})).toEqual([]))
