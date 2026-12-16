import {it,expect,vi} from 'vitest'
import {actions,getState} from '../src/lib/store'
it('persists typed edits immediately, separately from voice',()=>{
 const setItem=vi.fn()
 vi.stubGlobal('localStorage',{setItem})
 actions.setDraft('Typed')
 expect(JSON.parse(setItem.mock.calls[0][1]).draft).toBe('Typed')
 expect(getState().draft).toBe('Typed')
 vi.unstubAllGlobals()
})
