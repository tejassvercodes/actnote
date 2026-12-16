import {it,expect} from 'vitest'
import {reconcileDay, type DayRecord, type Task} from '../src/lib/store'
const task=(id:string):Task=>({id,text:id,priority:'high',minutes:20,done:false,source:'manual',carried:0})
const day=():DayRecord=>({focusMinutes:0,date:'2026-12-17',tasks:['a','b','c'].map(task),oneThingId:'a',quote:'a'})
it('caps carried and scheduled High tasks without losing them',()=>{
 const d=day()
 reconcileDay(d)
 expect(d.tasks.map(t=>t.priority)).toEqual(['high','high','medium'])
})
it('protects an incoming critical deadline even with two occupied slots',()=>{
 const d=day()
 Object.assign(d.tasks[2],{critical:true,priority:'medium'})
 reconcileDay(d,'c')
 expect(d.oneThingId).toBe('c')
 expect(d.quote).toBeUndefined()
 expect(d.tasks.filter(t=>t.priority==='high')).toHaveLength(2)
})
it('repairs stale main tasks and quotes',()=>{
 const d=day()
 d.tasks.shift()
 reconcileDay(d)
 expect(d.oneThingId).toBe('b')
 expect(d.quote).toBeUndefined()
})
it('does not assign optional or fixed tasks as a replacement',()=>{
 const d=day()
 d.tasks.forEach(t=>t.eligibleMain=false)
 reconcileDay(d)
 expect(d.oneThingId).toBeUndefined()
})
it('keeps a completed main task in progress history',()=>{
 const d=day()
 d.tasks[0].done=d.oneThingDone=true
 reconcileDay(d)
 expect(d.oneThingId).toBe('a')
})
