import {it,expect,vi} from 'vitest'
import {trimLocally,trimSuggestions} from '../src/services/groqService'
import {actions,getState,type Task} from '../src/lib/store'
const tasks:Task[]=Array.from({length:8},(_,i)=>({text:'Long task '.repeat(17)+i,id:String(i),priority:'low',minutes:30,carried:0,done:false,source:'manual'}))
it('never merges or truncates Low tasks',()=>expect(trimLocally(tasks).map(t=>t.text)).toEqual(tasks.map(t=>t.text)))
it.each([{priority:'high'},{done:true},{fixedTime:true},{firm:true}])('protects %o',patch=>{
 const original={...tasks[0],...patch} as Task
 expect(trimSuggestions([original],[{id:'0',minutes:5,text:'changed'}])).toEqual([original])
})
it('ignores omissions, new IDs, duplicate IDs and invalid durations',()=>{
 expect(trimSuggestions(tasks,[{id:'0',minutes:5},{id:'0',minutes:10},{id:'new',minutes:5},{id:'1',minutes:-2}])).toEqual(tasks)
})
it('rejects stale previews and restores the original minutes',()=>{
 vi.stubGlobal('localStorage',{setItem:vi.fn()})
 const date='2026-12-17'
 actions.addTask(date,'Test','low',40)
 const list=()=>getState().days[date].tasks
 const before=JSON.stringify(list())
 expect(actions.applyTrim(date,'old',trimLocally(list()))).toBe(false)
 expect(actions.applyTrim(date,before,trimLocally(list()))).toBe(true)
 expect(list()[0].minutes).toBeLessThan(40)
 actions.undoTrim(date)
 expect(list()[0].minutes).toBe(40)
 vi.unstubAllGlobals()
})
