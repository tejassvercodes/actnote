import {it,expect,vi} from 'vitest'
import {actions,getState,dataGeneration} from '../src/lib/store'
import {logicalKey} from '../src/lib/dates'
import {bestStreak} from '../src/lib/insights'
it('ignores delayed coaching after reset',()=>{
 vi.stubGlobal('localStorage',{setItem:vi.fn()})
 const generation=dataGeneration()
 actions.resetProgress()
 actions.setCoach('old',logicalKey(),generation)
 expect(getState().coach).toBeUndefined()
 vi.unstubAllGlobals()
})
it.each([true,false])('counts a frozen gap only when covered (%s)',frozen=>{
 const active={tasks:[],capturedAt:1}
 const days={'2026-12-15':active,'2026-12-17':active}
 expect(bestStreak({...getState(),days:days as any,frozenDates:frozen?['2026-12-16']:[]},'2026-12-17')).toBe(frozen?2:1)
})
it('does not rebuild history for a typed draft',()=>{
 vi.stubGlobal('localStorage',{setItem:vi.fn()})
 const days=getState().days
 actions.setDraft('test')
 expect(getState().days).toBe(days)
 vi.unstubAllGlobals()
})
