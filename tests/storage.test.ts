import {afterEach, expect, it, vi} from 'vitest'
import { Preferences } from '@capacitor/preferences'
import { restoreStorage, persist, flushStorage, clearAllStorage } from '../src/lib/storage'
import { actions, validBackup } from '../src/lib/store'
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>true}}))
vi.mock('@capacitor/preferences',()=>({Preferences:{get:vi.fn(),set:vi.fn(),clear:vi.fn()}}))
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks()})
const base = JSON.parse(actions.exportData()).data
it.each([0,-1,3,1.5,'2',null])('rejects version %s', version=>expect(validBackup({...base,version})).toBe(false))
it.each([[],null,{bad:{}},{'2026-02-31':{tasks:[]}},{'2026-12-16':{tasks:[{}]}}])('rejects invalid days', days=>expect(validBackup({...base,days})).toBe(false))
it('accepts exported data',()=>expect(validBackup(base)).toBe(true))
it('preserves newer local data and retries native failure',async()=>{
  vi.useFakeTimers()
  const value=JSON.stringify({...base,revision:8})
  vi.stubGlobal('localStorage',{getItem:()=>value,setItem:vi.fn(),removeItem:vi.fn()})
  vi.mocked(Preferences.get).mockResolvedValue({value:JSON.stringify(base)})
  vi.mocked(Preferences.set).mockRejectedValueOnce(new Error()).mockResolvedValue(undefined)
  await restoreStorage()
  expect(await flushStorage()).toBe(true)
  expect(Preferences.set).toHaveBeenLastCalledWith({key:'nightnote.v2',value})
  persist(base)
  await flushStorage()
  expect(JSON.parse(vi.mocked(Preferences.set).mock.calls.at(-1)![0].value).revision).toBe(9)
})
it('does not confirm unsuccessful deletion',async()=>{
  vi.mocked(Preferences.clear).mockRejectedValueOnce(new Error())
  await expect(clearAllStorage()).rejects.toThrow()
})

it('still attempts Android persistence when browser quota is exhausted',async()=>{
 vi.useFakeTimers()
 vi.stubGlobal('localStorage',{setItem:()=>{throw new Error('Quota')}})
 vi.mocked(Preferences.set).mockResolvedValue(undefined)
 persist(base)
 expect(await flushStorage()).toBe(false)
 expect(Preferences.set).toHaveBeenCalled()
 vi.stubGlobal('localStorage',{setItem:vi.fn()})
 expect(await flushStorage()).toBe(true)
})
