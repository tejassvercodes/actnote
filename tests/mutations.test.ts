import {it,expect,vi,beforeEach,afterEach} from 'vitest'
import {actions,getState} from '../src/lib/store'
const a='2026-12-16', b='2026-12-17'
beforeEach(()=>{
 vi.stubGlobal('localStorage',{setItem:vi.fn()})
 actions.resetProgress()
})
afterEach(()=>vi.unstubAllGlobals())
it('shares untouched history while keeping old task snapshots immutable',()=>{
 actions.addTask(a,'First','medium',15)
 actions.addTask(b,'Second','medium',15)
 const old=getState()
 actions.toggleTask(a,old.days[a].tasks[0].id)
 expect(old.days[a].tasks[0].done).toBe(false)
 expect(getState().days[b]).toBe(old.days[b])
})
it('caps High on carry and preserves the old snapshot and all tasks',()=>{
 for(const date of [a,b]) for(const text of ['First','Second']) actions.addTask(date,text,'high',30)
 const old=getState()
 actions.resolveCarry(b,a,old.days[a].tasks.map(t=>t.id))
 expect(getState().days[b].tasks).toHaveLength(4)
 expect(getState().days[b].tasks.filter(t=>t.priority==='high')).toHaveLength(2)
 expect(old.days[a].tasks).toHaveLength(2)
})
it('protects the current plan against empty malformed backups',async()=>{
 actions.addTask(a,'First','medium',15)
 const before=getState()
 expect(await actions.importData(JSON.stringify({version:2,days:{},settings:{}}))).toBe(false)
 expect(getState()).toBe(before)
})
it('round trips a full backup and safely restores edits', async()=>{
 actions.addTask(a,'First','medium',15)
 const original=actions.exportData()
 actions.resetProgress()
 expect(await actions.importData(original)).toBe(true)
 expect(getState().days[a].tasks[0].text).toBe('First')
})
it('keeps parked items past the former silent cutoff',()=>{
 for(let i=0;i<31;i++) actions.park('Entry '+i)
 expect(getState().parked).toContain('Entry 0')
})
