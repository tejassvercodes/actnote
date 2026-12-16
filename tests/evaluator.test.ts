import { expect, it, vi } from 'vitest'
import { runEval, retryDelay } from './eval/run'
import { generateMission } from '../src/services/groqService'
vi.mock('../src/services/groqService', () => ({generateMission: vi.fn()}))
it('rejects offline responses and missing Low tasks on the fixed Thursday', async () => {
  vi.mocked(generateMission).mockResolvedValue({tasks:[], later:[], letGo:[], usedAI:false})
  const [result] = await runEval([4], 0)
  expect(result.fails).toContain('No live AI response')
  expect(result.fails.join()).toContain('photos not Low')
  expect(vi.mocked(generateMission).mock.calls[0][1].calendar[0]).toContain('Thursday')
})

it('waits beyond a full one-minute limit window before retrying',()=>{
 expect(retryDelay('AI busy',1)).toBeGreaterThan(60000)
 expect(retryDelay('Network request limit',2)).toBeGreaterThan(120000)
})
