// Runs tests/eval/scenarios.json through the real app pipeline (live AI + engine) in the
// dev server: import('/tests/eval/run.ts').then(m => m.runEval([1, 2, 3])).
import data from './scenarios.json'
import { generateMission } from '../../src/services/groqService'
import { buildPlanContext } from '../../src/services/planContext'

type Scenario = (typeof data.scenarios)[number] & { high?: string[]; notHigh?: string[]; notLow?: string[]; low?: string[]; main?: string; maxHigh?: number; absent?: string[] }

export const throttled = (reason?:string) => reason === 'AI busy' || reason === 'Network request limit'
export const retryDelay = (reason:string | undefined,retry:number) => (throttled(reason) ? 65_000 : 7500)*retry
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export async function runEval(ids?: number[], gapMs = 7000) {
  const night = new Date(2026, 11, 16)
  night.setHours(21, 30, 0, 0)
  const tomorrow = new Date(night)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const results = []
  for (const sc of data.scenarios as Scenario[]) {
    if (ids && !ids.includes(sc.id)) continue
    const raw = (data.people as Record<string, any>)[sc.who]
    const profile = raw ? { ...raw, updatedAt: Date.now() } : undefined
    const state: any = { version: 2, days: {}, parked: [], draft: '', freezes: 1, frozenDates: [], lastFreezeAwardStreak: 0, badges: {}, onboarded: true, settings: { daytimeLock: true, profile } }
    const request = () => generateMission(sc.dump, buildPlanContext(state, key(tomorrow), key(night), night), { profile })
    let m = await request()
    for (let retry=1; retry<=2 && !m.usedAI && ['Connection failed','AI timed out','AI busy','Network request limit'].includes(m.fallbackReason ?? ''); retry++) {
      console.warn('Transport retry',sc.id,retry,m.fallbackReason)
      await wait(retryDelay(m.fallbackReason,retry))
      m = await request()
    }
    const find = (k: string) => m.tasks.filter((t) => t.text.toLowerCase().includes(k))
    const sec = (k: string) => find(k).map((t) => t.priority)
    const fails: string[] = m.usedAI ? [] : ['No live AI response']
    for (const k of sc.high ?? []) if (!sec(k).includes('high')) fails.push(`${k} not High (${sec(k).join(',') || 'missing'})`)
    for (const k of sc.notHigh ?? []) if (!sec(k).length || sec(k).includes('high')) fails.push(`${k} is High`)
    for (const k of sc.notLow ?? []) if (!sec(k).length || sec(k).every((p) => p === 'low')) fails.push(`${k} Low/missing`)
    for (const k of sc.low ?? []) if (!sec(k).length || sec(k).some((p) => p !== 'low')) fails.push(`${k} not Low (${sec(k).join(',')})`)
    for (const k of sc.absent ?? []) if (find(k).length) fails.push(`${k} became a task`)
    const highs = m.tasks.filter((t) => t.priority === 'high').length
    if (highs > (sc.maxHigh ?? 2)) fails.push(`${highs} High > ${sc.maxHigh}`)
    const main = m.tasks.find((t) => t.id === m.oneThingId)
    if (sc.main && !main?.text.toLowerCase().includes(sc.main)) fails.push(`wrong main, expected ${sc.main}`)
    results.push({
      id: sc.id,
      ok: fails.length === 0,
      ai: m.usedAI,
      fallback: m.fallbackReason,
      fails,
    })
    if (gapMs) console.log(sc.id, m.usedAI ? 'AI' : 'fallback', fails.length ? 'FAIL' : 'pass')
    if (!m.usedAI && throttled(m.fallbackReason)) break
    await wait(gapMs)
  }
  return results
}
