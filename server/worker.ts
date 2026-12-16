import { boundedBody } from './body'
// ActNote's AI server: a Cloudflare Worker that keeps the Groq key off phones.
//
//   POST /v1/plan    brain dump → plan        body: { input: { thought, ctx } }
//   POST /v1/trim    lighten a task list      body: { input: { tasks } }
//   POST /v1/coach   one-line pattern insight body: { input: { days, streak } }
//   POST /v1/transcribe  push-to-talk clip → text  multipart: audio, durationMs (see transcribe.ts)
//   GET  /health     is the server up, which model leads
//   GET  /privacy    the privacy policy page (Google Play links here)
//
// The prompts and the Groq client are the same files the app uses (src/ai/), so
// improving a prompt is a redeploy of this server, not a Play Store update.
//
// Privacy: request bodies are never logged. Only the task, status, model and
// duration are, which is what Cloudflare's dashboard shows.
//
// Deploy and local testing: see server/README.md.

import { AIError, chatJSON } from '../src/ai/groq'
import { buildMessages, parseInput, TASK_OPTIONS, validPlan } from '../src/ai/prompts'
import type { AITask } from '../src/ai/types'
import policyTemplate from '../legal/privacy-policy.html'
import { handleTranscribe, type RateLimit, type TranscribeEnv } from './transcribe'

interface Env extends TranscribeEnv {
  GROQ_API_KEY: string
  GROQ_ENDPOINT: string
  AI_MODELS: string
  AI_TIMEOUT_MS: string
  ALLOWED_ORIGINS: string
  CONTACT_EMAIL: string
  MAX_BODY_BYTES: string
  INSTALL_LIMITER?: RateLimit
  IP_LIMITER?: RateLimit
}

const TASKS: AITask[] = ['plan', 'trim', 'coach']
const INSTALL_ID = /^[0-9a-f-]{36}$/i

/** Models that just failed are tried last for a while. Lives as long as this Worker instance. */
const cooling = new Map<string, number>()

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? ''
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim())
  return allowed.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Install-Id', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
    : { Vary: 'Origin' }
}

function json(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } })
}

const fail = (status: number, code: string, message: string, cors: Record<string, string>) => json(status, { error: { code, message } }, cors)

function models(env: Env): string[] {
  return env.AI_MODELS.split(',').map((s) => s.trim()).filter(Boolean)
}

async function handleAI(task: AITask, request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const started = Date.now()
  const log = (status: number, model = '') => console.log(JSON.stringify({ task, status, model, ms: Date.now() - started }))

  const reject = (status: number, code: string, message: string) => {
    log(status)
    return fail(status, code, message, cors)
  }

  // One phone, and one network address, can only ask so often.
  const installId = request.headers.get('X-Install-Id') ?? ''
  if (!INSTALL_ID.test(installId)) return reject(400, 'NO_INSTALL_ID', 'Missing app install ID.')
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const [byInstall, byIp] = await Promise.all([env.INSTALL_LIMITER?.limit({ key: installId }), env.IP_LIMITER?.limit({ key: ip })])
  if (byInstall?.success === false || byIp?.success === false) {
    return reject(429, byIp?.success === false ? 'IP_LIMIT' : 'RATE_LIMIT', 'Too many requests. Try again in a minute.')
  }

  const bounded = await boundedBody(request, Number(env.MAX_BODY_BYTES))
  if (!bounded) return reject(413, 'TOO_LARGE', 'Request too large.')
  const raw = await bounded.text()
  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return reject(400, 'BAD_JSON', 'Body must be JSON.')
  }
  if (task === 'plan' && typeof body?.input?.thought === 'string' && body.input.thought.length > 4000)
    return reject(413, 'TOO_LARGE', 'Please shorten the dump.')
  const input = parseInput(task, body?.input)
  if (!input) return reject(400, 'BAD_INPUT', 'Request is missing what this endpoint needs.')

  if (!env.GROQ_API_KEY) {
    return reject(500, 'NOT_CONFIGURED', 'The AI server has no Groq key yet.')
  }
  try {
    const { data, model } = await chatJSON({
      endpoint: env.GROQ_ENDPOINT,
      apiKey: env.GROQ_API_KEY,
      models: models(env),
      messages: buildMessages(task, input),
      timeoutMs: Number(env.AI_TIMEOUT_MS) || 30_000,
      validResult: task === 'plan' ? validPlan : undefined,
      cooling,
      ...TASK_OPTIONS[task],
    })
    log(200, model)
    return json(200, { result: data, model }, cors)
  } catch (e) {
    const err = e instanceof AIError ? e : new AIError('The AI failed.', 'UNKNOWN')
    return reject(err.status, err.code, err.message)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const cors = corsHeaders(request, env)

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    if (request.method === 'GET' && url.pathname === '/health') {
      return json(200, { ok: Boolean(env.GROQ_API_KEY), model: models(env)[0] ?? '' }, cors)
    }

    if (request.method === 'GET' && (url.pathname === '/privacy' || url.pathname === '/privacy-policy')) {
      const email = env.CONTACT_EMAIL?.trim()
      const contact = email ? `<a href="mailto:${email}"><strong>${email}</strong></a>` : 'the email address on the ActNote Google Play page'
      return new Response(policyTemplate.split('{{CONTACT}}').join(contact), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
    }

    if (request.method === 'POST' && url.pathname === '/v1/transcribe') {
      return handleTranscribe(request, env, (status, body) => json(status, body, cors))
    }

    const match = /^\/v1\/([a-z]+)$/.exec(url.pathname)
    if (request.method === 'POST' && match && (TASKS as string[]).includes(match[1])) {
      return handleAI(match[1] as AITask, request, env, cors)
    }

    return fail(404, 'NOT_FOUND', 'Not found.', cors)
  },
}
