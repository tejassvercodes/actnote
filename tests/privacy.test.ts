import {it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
import {env} from '../src/config/env'
it('links provider retention terms and declares installation identifiers',()=>{
 expect(readFileSync('legal/privacy-policy.html','utf8')).toContain(env.providerPolicy)
 expect(readFileSync('store/data-safety.md','utf8')).toContain('| Device or other IDs | Yes |')
})
