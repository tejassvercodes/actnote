import { expect, it, vi } from 'vitest'
import { runEval } from './eval/run'
import { generateMission } from '../src/services/groqService'
vi.mock('../src/services/groqService', () => ({generateMission: vi.fn()}))
it('rejects offline responses and missing Low tasks on the fixed Thursday', async () => {
  vi.mocked(generateMission).mockResolvedValue({tasks:[], later:[], letGo:[], usedAI:false})
  const [result] = await runEval([4], 0)
  expect(result.fails).toContain('No live AI response')
  expect(result.fails.join()).toContain('photos not Low')
  expect(vi.mocked(generateMission).mock.calls[0][1].calendar[0]).toContain('Thursday')
})
