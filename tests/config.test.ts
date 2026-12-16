import {expect,it} from 'vitest'
import {env} from '../src/config/env'
import {quizDue} from '../src/App'
it('warns before recording ends',()=>expect(env.voice.warnMs).toBeLessThan(env.voice.maxMs))
it('keeps return reminders outside the weekly schedule',()=>expect(env.reminders.returnDay).toBeGreaterThan(env.reminders.days))
it('offers a snoozed quiz again at the chosen time',()=>{
 expect(quizDue({profileAsked:true,quizAfter:100},99)).toBe(false)
 expect(quizDue({profileAsked:true,quizAfter:100},100)).toBe(true)
 expect(quizDue({profileAsked:true},100)).toBe(false)
})
