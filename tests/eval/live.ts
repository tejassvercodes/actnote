import { runEval } from './run'
import { getAIMode, getProxyUrl } from '../../src/config/aiConfig'

if (getAIMode() !== 'proxy' || getProxyUrl() !== 'https://actnote-ai.actnote.workers.dev') throw new Error('Production proxy required')
const results = await runEval()
const failed = results.filter(r => !r.ok || !r.ai)
console.log('Live AI', results.filter(r => r.ai).length, 'Passed', results.length - failed.length, 'of', results.length)
for (const r of failed) console.error(r.id, r.fails, r.fallback)
if (failed.length || new Set(results.map(r => r.id)).size !== 20) process.exitCode = 1
