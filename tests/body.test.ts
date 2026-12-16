import {it,expect} from 'vitest'
import {boundedBody} from '../server/body'
it.each([0,1,3])('bounds UTF-8 bytes without relying on headers (%i)',async limit=>{
 const request = new Request('https://example.test',{method:'POST',body:'😀'})
 expect(await boundedBody(request,limit)).toBeNull()
})
it('accepts a body exactly at the limit',async()=>{
 const body=await boundedBody(new Request('https://example.test',{method:'POST',body:'test'}),4)
 expect(await body?.text()).toBe('test')
})
