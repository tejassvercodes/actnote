import {it,expect} from 'vitest'
import {validPlan,PLANNER_PROMPT} from '../src/ai/prompts'
import {planLocally} from '../src/services/groqService'
const input={tasks:[{text:'Wash car'},{text:' wash   CAR '}],inventory:[{kind:'task'},{kind:'task'}],letGo:[]}
it('rejects duplicates standing in for a second action',()=>expect(validPlan(input)).toBe(false))
it('rejects unknown inventory categories',()=>expect(validPlan({...input,tasks:[],inventory:[{kind:'unknown'}],letGo:['OK']})).toBe(false))
it('leaves ranking to code',()=>expect(PLANNER_PROMPT).not.toMatch(/"oneThing"|"priority"/))
it('handles a corrected day offline',()=>{
 const m=planLocally('Call Alex on Friday, actually Saturday')
 expect(m.tasks).toHaveLength(1)
 expect(m.tasks[0].text).not.toContain('Friday')
})
