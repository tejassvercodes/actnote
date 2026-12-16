import { setDefaultResultOrder } from 'node:dns'
import { runEval } from './run'
import { getAIMode, getProxyUrl } from '../../src/config/aiConfig'

if (getAIMode() !== 'proxy' || getProxyUrl() !== 'https://actnote-ai.actnote.workers.dev') throw new Error('Production proxy required')
// Restrict diagnostics to timing/status for this synthetic test harness.
setDefaultResultOrder('ipv4first')
const send = globalThis.fetch
globalThis.fetch = async (...args) => {
  const start = Date.now()
  try {
    const response = await send(...args)
    if (!response.ok) console.warn('Worker HTTP',response.status,Date.now()-start)
    return response
  } catch (error:any) {
    const code=error?.cause?.code
    console.warn('Transport', ['ECONNRESET','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(code) ? code : 'unavailable',Date.now()-start)
    throw error
  }
}
const results = await runEval().finally(()=>{globalThis.fetch=send})
const failed = results.filter(r => !r.ok || !r.ai)
console.log('Live AI', results.filter(r => r.ai).length, 'Passed', results.length - failed.length, 'of 20, attempted', results.length)
for (const r of failed) console.error(r.id, r.fails, r.fallback)
if (failed.length || new Set(results.map(r => r.id)).size !== 20) process.exitCode = 1
