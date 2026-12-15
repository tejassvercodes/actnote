// Talks to Groq's chat API. Used by the AI server, and by the app itself when it
// has a key (test builds, or a key the user pasted in Settings).

import type { ChatMessage } from './types'

export class AIError extends Error {
  code: string
  status: number
  constructor(message: string, code: string, status = 502) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface ChatOptions {
  endpoint: string
  apiKey: string
  /** Best first. */
  models: string[]
  messages: ChatMessage[]
  maxTokens: number
  temperature?: number
  reasoning?: 'low' | 'medium' | 'high'
  timeoutMs: number
  validResult?: (data: any) => boolean
  /** Shared between calls: models that just failed are tried last until this time. */
  cooling: Map<string, number>
}

/** Models that are not cooling down first, the rest after, each group in the configured order. */
export function modelOrder(models: string[], cooling: Map<string, number>): string[] {
  const now = Date.now()
  const ready = models.filter((m) => (cooling.get(m) ?? 0) <= now)
  return [...ready, ...models.filter((m) => !ready.includes(m))]
}

async function post(url: string, body: unknown, apiKey: string, timeoutMs: number): Promise<{status:number; ok:boolean; payload:any}> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const payload = await response.json().catch(() => null)
    if (controller.signal.aborted) throw new AIError('AI timed out.', 'TIMEOUT', 504)
    return { status: response.status, ok: response.ok, payload }
  } catch (e: any) {
    throw new AIError('AI unavailable.', controller.signal.aborted || e?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', 504)
  } finally {
    clearTimeout(timer)
  }
}

/** Asks for a JSON answer, trying each model in turn. Returns the parsed object and the model that answered. */
export async function chatJSON(opts: ChatOptions): Promise<{ data: any; model: string }> {
  let lastError = new AIError('The AI did not respond.', 'UNKNOWN')
  const deadline = Date.now() + opts.timeoutMs
  const ordered = modelOrder(opts.models, opts.cooling)
  for (const [index, model] of ordered.entries()) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new AIError('AI timed out.', 'TIMEOUT', 504)
    // gpt-oss models think before answering; the effort setting keeps that quick.
    const reasoning = opts.reasoning && model.includes('gpt-oss') ? { reasoning_effort: opts.reasoning } : {}
    let res
    try {
      res = await post(
        opts.endpoint,
        { model, messages: opts.messages, temperature: opts.temperature ?? 0.15, max_tokens: opts.maxTokens, response_format: { type: 'json_object' }, ...reasoning },
        opts.apiKey,
        index === ordered.length - 1 ? remaining : Math.ceil(remaining / 2),
      )
    } catch (error) {
      if (!(error instanceof AIError)) throw error
      lastError = error
      opts.cooling.set(model, Date.now() + 60_000)
      continue
    }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new AIError('The AI key was rejected.', 'INVALID_KEY', 502)
      lastError = res.status === 429 ? new AIError('AI is busy right now (rate limit).', 'RATE_LIMIT', 503) : new AIError(`AI service returned ${res.status}`, `HTTP_${res.status}`)
      // Rate limits are per model, and a model can be retired or reject JSON mode: try the next one.
      opts.cooling.set(model, Date.now() + (res.status === 429 ? 60_000 : 10 * 60_000))
      continue
    }
    const payload = res.payload
    try {
      const choice = payload?.choices?.[0]
      const data = parseJSON(choice?.message?.content ?? '')
      if (choice?.finish_reason === 'length' || (opts.validResult && !opts.validResult(data))) {
        lastError = new AIError('Incomplete AI response.', 'BAD_PLAN')
        opts.cooling.set(model, Date.now() + 60_000)
        continue
      }
      opts.cooling.delete(model)
      return { data, model }
    } catch {
      opts.cooling.set(model, Date.now() + 60_000)
      lastError = new AIError('The AI returned an answer that could not be read.', 'BAD_JSON')
    }
  }
  throw lastError
}

export function parseJSON(raw: string): any {
  let cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first === -1 || last <= first) throw new Error('no JSON object')
  cleaned = cleaned.slice(first, last + 1)
  return JSON.parse(cleaned)
}
