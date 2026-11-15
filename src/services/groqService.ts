import { getAIMode, getApiKey, getProxyUrl } from '../config/aiConfig'
import { parseDuration, uid, type Priority, type Task } from '../lib/store'
import { fromKey } from '../lib/dates'
import type { PlanContext } from './planContext'

export interface Mission {
  /** Tasks for the plan day. */
  tasks: Task[]
  /** Tasks the user placed on a later day ("dentist on Thursday"). */
  later: { dayOffset: number; task: Task }[]
  /** The task that matters most, and the user's own words about it. */
  oneThingId?: string
  quote?: string
  headline?: string
  letGo: string[]
  /** One honest sentence when the plan is more than the user usually gets through. */
  realityCheck?: string
  usedAI: boolean
  fallbackReason?: string
}

// ─── Transport ────────────────────────────────────────────────────────────────

// Best first. A model that is unavailable, rate-limited or returns nothing is skipped.
const CANDIDATE_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b']

let activeModel = (() => {
  try {
    const stored = localStorage.getItem('GROQ_ACTIVE_MODEL')
    return stored && CANDIDATE_MODELS.includes(stored) ? stored : CANDIDATE_MODELS[0]
  } catch {
    return CANDIDATE_MODELS[0]
  }
})()

type Message = { role: 'system' | 'user' | 'assistant'; content: string }

class AIError extends Error {
  code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
  }
}

async function postJSON(url: string, body: unknown, headers: Record<string, string>): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (e: any) {
    throw new AIError(e?.name === 'AbortError' ? 'The AI took too long to respond.' : 'No internet connection.', 'NETWORK')
  } finally {
    clearTimeout(timer)
  }
}

async function callAI(messages: Message[], opts: { maxTokens?: number; temperature?: number; reasoning?: 'low' | 'medium' | 'high' } = {}): Promise<any> {
  const mode = getAIMode()
  if (mode === 'local') throw new AIError('AI is not set up.', 'NO_AI')

  const url = mode === 'proxy' ? getProxyUrl() : 'https://api.groq.com/openai/v1/chat/completions'
  const headers: Record<string, string> = mode === 'proxy' ? {} : { Authorization: `Bearer ${getApiKey()}` }
  const models = [activeModel, ...CANDIDATE_MODELS.filter((m) => m !== activeModel)]
  let lastError: Error = new AIError('The AI did not respond.', 'UNKNOWN')

  for (const model of models) {
    const reasoning = opts.reasoning && model.startsWith('openai/gpt-oss') ? { reasoning_effort: opts.reasoning } : {}
    const res = await postJSON(url, { model, messages, temperature: opts.temperature ?? 0.25, max_tokens: opts.maxTokens ?? 1500, response_format: { type: 'json_object' }, ...reasoning }, headers)
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      const msg: string = body?.error?.message || `AI service returned ${res.status}`
      if (res.status === 401) throw new AIError('That API key was rejected.', 'INVALID_KEY')
      lastError = res.status === 429 ? new AIError('AI is busy right now (rate limit).', 'RATE_LIMIT') : new AIError(msg, `HTTP_${res.status}`)
      // Rate limits are per model, and a model can be retired or reject JSON mode: try the next one.
      continue
    }
    const data = await res.json().catch(() => null)
    const content = data?.choices?.[0]?.message?.content
    let parsed: any
    try {
      parsed = parseJSON(content ?? '')
    } catch {
      lastError = new AIError('The AI returned an answer that could not be read.', 'BAD_JSON')
      continue
    }
    if (model !== activeModel) {
      activeModel = model
      try {
        localStorage.setItem('GROQ_ACTIVE_MODEL', model)
      } catch {
        /* ignore */
      }
    }
    return parsed
  }
  throw lastError
}

function parseJSON(raw: string): any {
  let cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first === -1 || last <= first) throw new Error('no JSON object')
  cleaned = cleaned.slice(first, last + 1)
  return JSON.parse(cleaned)
}

function cleanText(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined
}

function toTask(raw: any, source: Task['source'] = 'ai'): Task | null {
  const text = cleanText(raw?.text, 140)
  if (!text) return null
  const priority: Priority = ['high', 'medium', 'low'].includes(raw?.priority) ? raw.priority : 'medium'
  return {
    id: uid(),
    text,
    priority,
    minutes: parseDuration(raw?.minutes ?? raw?.duration),
    done: false,
    source,
    carried: 0,
    note: cleanText(raw?.note, 140),
    when: tidyWhen(raw?.when),
  }
}

/** "4pm" → "4 PM"; drops cues that only restate the plan day. */
function tidyWhen(value: unknown): string | undefined {
  const s = cleanText(value, 24)
  if (!s || /^(today|tomorrow|tonight|kal|aaj|anytime|none|n\/a)$/i.test(s)) return undefined
  return s.replace(/(\d)\s*(am|pm)\b/gi, (_, d, m) => `${d} ${m.toUpperCase()}`)
}

export async function testConnection(): Promise<{ ok: boolean; message: string }> {
  const mode = getAIMode()
  if (mode === 'local') return { ok: false, message: 'On-device planner (no AI key)' }
  try {
    await callAI([{ role: 'user', content: 'Reply with the JSON object {"status":"ok"}' }], { maxTokens: 400 })
    return { ok: true, message: `Connected · ${activeModel.split('/').pop()}` }
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Could not reach the AI' }
  }
}

// ─── On-device planner (used when there is no AI, or it fails) ────────────────

const FILLER = /^(?:and|so|then|also|plus|oh|bro|yaar|um+|uh+|ok(?:ay)?|well|tomorrow|first|next|finally|i (?:really |also |still |just |seriously )?(?:need|have|want|ought|got)(?:ta)? to|i (?:should|must|gotta|wanna)|(?:need|have|got) to|gotta|remember to|don'?t forget to|make sure (?:to|i)|i'?ll|i will|let'?s|maybe|probably|i think i should)\b[\s,:-]*/i
const WORRY = /\b(worried|worry|anxious|stress(?:ed)?|scared|afraid|nervous|overwhelmed|can'?t stop thinking|keep thinking|what if|i feel|i'?m feeling|upset|sad|angry|annoyed|tension)\b/i
const HIGH = /\b(urgent|asap|must|important|seriously|exam|test|deadline|last date|due|submit|interview|meeting|presentation|pay|bill|rent|doctor|appointment|boss|client)\b/i
const LOW = /\b(maybe|if (?:i have )?time|someday|eventually|later|tidy|clean|organi[sz]e|browse|watch|scroll)\b/i
const QUICK = /\b(call|text|email|message|reply|book|pay|order|buy|remind|check|send|schedule|confirm)\b/i
const LONG = /\b(study|revise|project|write|code|build|design|prepare|report|essay|assignment|research|practice|workout|gym)\b/i
const CLOCK = /\b(?:at|by|before|after|around)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i
const PART_OF_DAY = /\b(morning|afternoon|evening|tonight|noon)\b/i
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** A time cue the user gave, as a short label. */
function whenFrom(text: string): string | undefined {
  const clock = CLOCK.exec(text)
  if (clock) return clock[0].replace(/\s+/g, ' ').replace(/^at\s+/i, '').replace(/\b(am|pm)\b/i, (m) => m.toUpperCase())
  const part = PART_OF_DAY.exec(text)
  return part ? part[1].toLowerCase() : undefined
}

/** "on thursday" / "day after tomorrow" → how many days after the plan day. Deadlines ("due friday") stay on the plan day. */
function dayOffsetFrom(text: string, ctx?: PlanContext): number {
  if (!ctx) return 0
  const lower = text.toLowerCase()
  if (/\bday after tomorrow\b/.test(lower)) return ctx.isToday ? 2 : 1
  const m = /\b(?:on|this|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(lower)
  if (!m) return 0
  const target = fromKey(ctx.targetDate).getDay()
  const offset = (WEEKDAYS.indexOf(m[1]) - target + 7) % 7
  return offset
}

export function planLocally(thought: string, ctx?: PlanContext): Mission {
  const parts = thought
    .split(/[\n;.!?]+|\s+(?:and then|after that|and also|also)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)

  const tasks: Task[] = []
  const later: Mission['later'] = []
  const letGo: string[] = []
  const spoken = new Map<string, string>()
  const known = new Set([...(ctx?.existing ?? []), ...(ctx?.pending.map((p) => p.text) ?? [])].map((t) => t.toLowerCase()))

  for (const part of parts) {
    if (WORRY.test(part)) {
      letGo.push(part.charAt(0).toUpperCase() + part.slice(1))
      continue
    }
    let text = part
    for (let i = 0; i < 3; i++) text = text.replace(FILLER, '')
    text = text.trim()
    if (text.length < 3 || known.has(text.toLowerCase())) continue
    const priority: Priority = HIGH.test(part) ? 'high' : LOW.test(part) ? 'low' : 'medium'
    const minutes = QUICK.test(text) ? 15 : LONG.test(text) ? 60 : 30
    const task: Task = { id: uid(), text: (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 140), priority, minutes, done: false, source: 'ai', carried: 0, when: whenFrom(part) }
    const offset = dayOffsetFrom(part, ctx)
    if (offset > 0) later.push({ dayOffset: offset, task })
    else {
      spoken.set(task.id, part)
      tasks.push(task)
    }
  }

  const day = tasks.slice(0, 7)
  enforcePriorities(day, day.find((t) => t.priority === 'high')?.id ?? day[0]?.id)
  const top = day.find((t) => t.priority === 'high') ?? day[0]
  return { tasks: day, later, letGo: letGo.slice(0, 3), usedAI: false, oneThingId: top?.id, quote: top ? spoken.get(top.id)?.slice(0, 160) : undefined }
}

/** The one thing is always High, and a day never has more than two Highs. */
function enforcePriorities(tasks: Task[], oneThingId?: string) {
  const one = tasks.find((t) => t.id === oneThingId)
  if (one) one.priority = 'high'
  let highs = 0
  for (const t of [...(one ? [one] : []), ...tasks.filter((x) => x !== one)]) {
    if (t.priority !== 'high') continue
    highs++
    if (highs > 2) t.priority = 'medium'
  }
}

/**
 * Holds the plan to what this person really gets through. Tasks are never
 * removed: once the day's budget is used up, remaining Medium tasks drop to Low
 * so the list still reads honestly. Returns a sentence explaining it, if anything changed.
 */
function fitToCapacity(tasks: Task[], ctx: PlanContext): string | undefined {
  if (!ctx.capacity) return undefined
  const budget = Math.max(60, Math.round(ctx.capacity.minutesDone * 1.4))
  const total = tasks.reduce((a, t) => a + t.minutes, 0)
  if (total <= budget) return undefined
  let used = 0
  let demoted = 0
  for (const t of [...tasks.filter((x) => x.priority === 'high'), ...tasks.filter((x) => x.priority === 'medium')]) {
    used += t.minutes
    if (t.priority === 'medium' && used > budget) {
      t.priority = 'low'
      demoted++
    }
  }
  if (!demoted) return undefined
  const fmt = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`)
  return `That’s about ${fmt(total)} of work, and you usually get through about ${fmt(ctx.capacity.minutesDone)} a day. I’ve moved ${demoted} task${demoted === 1 ? '' : 's'} to Low so the important ones come first.`
}

// ─── 1. Brain dump → mission ──────────────────────────────────────────────────

const PLANNER_PROMPT = `You are the planning engine inside NightNote. People use it late at night to empty their head, and they forget most of it by morning. Many of them procrastinate. Your job is to turn a messy brain dump into a plan they will actually do: short, honest, and in their own words.

STEP 1 — INVENTORY (fill "inventory" before anything else)
Go through the brain dump from start to finish and list every separate thing the user mentioned, in order, without skipping any. For each one give:
- "said": their words for it, copied (a few words is enough)
- "kind": one of
  "task"   something to do on the plan day
  "event"  an appointment or commitment at a set time or on a set day
  "idea"   something optional or someday ("maybe", "if I have time", "I should start…")
  "worry"  a feeling, a fear, or something outside their control
  "known"  already listed under ALREADY PLANNED or STILL PENDING

STEP 2 — PLAN
Every inventory item must end up somewhere: "task", "event" and "idea" items become entries in "tasks" (ideas as "low"), "worry" items go to "letGo", and "known" items are left out unless the rule about pushed tasks below applies. Do not drop anything silently, and do not add anything that is not in the inventory.

FAITHFULNESS
- Never add steps, times, places or details the user did not give.
- An appointment stays what it is ("Go to the dentist"), not "Prepare for the dentist".
- Keep the user's own names and nouns.

TASK FIELDS
- text: an instruction that starts with a verb and can be finished in one sitting ("Submit the internship form", not "internship form submit karna hai" and not "I have to submit…").
  If something is big or vague ("work on the project", "study for the exam"), write the first concrete session ("Outline the three sections of the project report") and name the bigger goal in "note".
  Split things joined by "and" when they are separate actions. Merge duplicates.
- priority:
  "high" only when it is due on the plan day, someone is waiting on it, or the user stressed it (urgent, must, seriously, last date). Most days have exactly one high; never more than two. A routine like the gym is not high unless the user says so.
  "low" for ideas and optional things.
  "medium" for everything else.
- minutes: a realistic single-sitting estimate, one of 5, 10, 15, 20, 30, 45, 60, 90, 120. Calls, messages and payments are 5–15. Errands 30–60. Study or deep work 45–90.
- when: only a time cue the user actually gave, as a short label: a clock time ("5 PM"), a part of the day ("morning"), or a deadline ("due Fri"). Never "today", "tomorrow" or the plan day's name. If they gave none, "".
- note: one practical tip that makes starting easier, specific to this task, 12 words at most. No invented times or facts. If you have nothing specific, "".
- dayOffset: 0 means the plan day. If the user places something on another day ("on Thursday", "thursday ko", "next Monday", "day after tomorrow"), use that day's index from CALENDAR; this is the usual case for events. A deadline on a later day does not move the work: put the work (or its first step) on day 0 and write the deadline in "when" ("due Fri"). A test or exam on a later day means a study session on day 0 with "when" set to the test day ("test Wed").
- A STILL PENDING task with timesPushed of 2 or more that the user brings up again: add it as a 10-minute first step ("Open the resume and fix just the first section").

CAPACITY
- CAPACITY, when present, is what this person really finishes per day. If day 0 goes well past it, keep every task but make the least important ones "low", and say so in "realityCheck": one friendly, honest sentence that uses the real numbers. Otherwise "realityCheck" is "".

LET GO
- One sentence per distinct worry, 3 at most. Do not just repeat the worry back. Give the user a real reason they can put it down tonight: that the plan already covers the part they control, that nothing can be done about it at this hour, or a truer way to see it. Short, warm, spoken to them as "you", no platitudes.
  Bad: "You're scared you might never get a job."
  Good: "Whether you get a job isn't decided tonight. The form you submit tomorrow is the part you control."

ALSO
- "headline": 3 to 6 words that name this particular day from its content ("Form first, then gym"), never a generic title.
- "oneThing": the index in "tasks" of the single day-0 task the user would most regret skipping.
- "quote": the user's exact words about that task, copied from the brain dump without correcting them (max 140 characters).

LANGUAGE
- Write "text", "note", "headline", "letGo" and "realityCheck" in the same language and script the user wrote in. If they wrote Hinglish (Hindi in Roman letters mixed with English), answer in Hinglish: "Internship form submit karo", "Mummy ko call karo", notes like "Portal khol ke pehle details bhar do". Do not translate into English. The same goes for any other language or mix.
- JSON keys, "kind" and priority values stay in English.

Respond with JSON only:
{"inventory": [{"said": string, "kind": "task"|"event"|"idea"|"worry"|"known"}], "headline": string, "tasks": [{"text": string, "priority": "high"|"medium"|"low", "minutes": number, "when": string, "note": string, "dayOffset": number}], "oneThing": number, "quote": string, "letGo": [string], "realityCheck": string}`

function describeContext(thought: string, ctx: PlanContext): string {
  const lines = [
    `PLAN DAY: ${ctx.calendar[0].replace(/^0: /, '')} (${ctx.isToday ? 'today — the user wants these tasks now' : 'tomorrow'})`,
    `NOW: ${ctx.nowLabel}`,
    `CALENDAR:\n${ctx.calendar.join('\n')}`,
    `ALREADY PLANNED for the plan day: ${ctx.existing.length ? ctx.existing.join('; ') : 'nothing'}`,
    `STILL PENDING from earlier days: ${ctx.pending.length ? JSON.stringify(ctx.pending) : 'nothing'}`,
    ctx.capacity
      ? `CAPACITY (average per day over the last ${ctx.capacity.days} active days): plans ${ctx.capacity.tasksPlanned} tasks, finishes ${ctx.capacity.tasksDone} tasks and about ${ctx.capacity.minutesDone} minutes of work; completion rate ${ctx.capacity.completionRate}%`
      : 'CAPACITY: not enough history yet',
    `BRAIN DUMP:\n"""${thought.slice(0, 4000)}"""`,
  ]
  return lines.join('\n\n')
}

function readMission(parsed: any, thought: string, ctx: PlanContext): Mission {
  const raw: any[] = Array.isArray(parsed?.tasks) ? parsed.tasks : []
  const known = new Set([...ctx.existing, ...ctx.pending.filter((p) => p.timesPushed < 2).map((p) => p.text)].map((t) => t.toLowerCase()))
  const mapped = raw.map((r) => {
    const task = toTask(r)
    if (!task || known.has(task.text.toLowerCase())) return null
    const offset = Math.round(Number(r?.dayOffset))
    return { task, dayOffset: Number.isFinite(offset) && offset > 0 && offset < ctx.calendar.length ? offset : 0 }
  })

  const tasks = mapped.filter((m) => m && m.dayOffset === 0).map((m) => m!.task).slice(0, 10)
  const later = mapped.filter((m) => m && m.dayOffset > 0).map((m) => m!) as Mission['later']

  const picked = mapped[Number(parsed?.oneThing)]?.task
  const top = (picked && tasks.includes(picked) ? picked : null) ?? tasks.find((t) => t.priority === 'high') ?? tasks[0]
  enforcePriorities(tasks, top?.id)
  const guard = fitToCapacity(tasks, ctx)

  // Only quote the user if the words really are theirs.
  const quote = typeof parsed?.quote === 'string' ? parsed.quote.trim().replace(/^["“]|["”]$/g, '') : ''
  const isVerbatim = quote.length > 3 && thought.toLowerCase().includes(quote.toLowerCase())

  return {
    tasks,
    later,
    oneThingId: top?.id,
    quote: isVerbatim ? quote.slice(0, 160) : undefined,
    headline: cleanText(parsed?.headline, 60),
    letGo: Array.isArray(parsed?.letGo) ? (parsed.letGo.map((x: unknown) => cleanText(x, 200)).filter(Boolean) as string[]).slice(0, 3) : [],
    realityCheck: guard ?? cleanText(parsed?.realityCheck, 220),
    usedAI: true,
  }
}

export async function generateMission(thought: string, ctx: PlanContext): Promise<Mission> {
  if (getAIMode() === 'local') return planLocally(thought, ctx)

  const messages: Message[] = [
    { role: 'system', content: PLANNER_PROMPT },
    { role: 'user', content: describeContext(thought, ctx) },
  ]
  try {
    const mission = readMission(await callAI(messages, { maxTokens: 4000, reasoning: 'high' }), thought, ctx)
    // An answer with nothing in it at all is a failed generation, not a real "nothing to do".
    if (!mission.tasks.length && !mission.later.length && !mission.letGo.length) {
      const local = planLocally(thought, ctx)
      return local.tasks.length || local.later.length ? { ...local, fallbackReason: 'The AI found nothing to plan' } : mission
    }
    return mission
  } catch (e: any) {
    console.warn('AI mission failed, using on-device planner', e)
    return { ...planLocally(thought, ctx), fallbackReason: e?.message || 'AI unavailable' }
  }
}

// ─── 2. Smart Trim ────────────────────────────────────────────────────────────

/** Lighten the remaining workload. Finished tasks are never touched. */
export function trimLocally(open: Task[]): Task[] {
  const keep = open.filter((t) => t.priority !== 'low')
  const low = open.filter((t) => t.priority === 'low')
  const shorten = (t: Task): Task => (t.priority === 'high' ? t : { ...t, minutes: Math.max(10, Math.round((t.minutes * 0.6) / 5) * 5) })
  if (low.length >= 2) {
    return [
      ...keep.map(shorten),
      { id: uid(), text: `Quick sweep: ${low.map((t) => t.text).join(', ')}`.slice(0, 140), priority: 'low', minutes: 15, done: false, source: 'ai', carried: 0, note: 'Do what fits in 15 minutes, drop the rest' },
    ]
  }
  if (low.length === 1 && keep.length >= 3) return keep.map(shorten)
  return open.map(shorten)
}

export async function smartTrim(open: Task[]): Promise<{ tasks: Task[]; usedAI: boolean }> {
  if (!open.length) return { tasks: [], usedAI: false }
  if (getAIMode() === 'local') return { tasks: trimLocally(open), usedAI: false }

  const system = `You lighten an overwhelmed person's task list inside NightNote.

Rules:
- Keep every "high" priority task, with the same id and text.
- Cut the total minutes by 25–40%: shorten, merge or drop medium and low tasks. Prefer shortening a task to its first useful step over dropping it.
- Never add new work.
- Reuse the original "id" for tasks you keep or shorten; use "id": "" for a merged task.
- Keep each task's "when" if it has one.
- "note" says in under 10 words what changed (e.g. "Shortened to a first pass").
- Write in the language the tasks are written in.

Respond with JSON only:
{"tasks": [{"id": string, "text": string, "priority": "high"|"medium"|"low", "minutes": number, "when": string, "note": string}]}`

  try {
    const parsed = await callAI([
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(open.map((t) => ({ id: t.id, text: t.text, priority: t.priority, minutes: t.minutes, when: t.when ?? '' }))) },
    ])
    const byId = new Map(open.map((t) => [t.id, t]))
    const out: Task[] = []
    for (const raw of Array.isArray(parsed?.tasks) ? parsed.tasks : []) {
      const t = toTask(raw)
      if (!t) continue
      const original = byId.get(String(raw.id))
      out.push(original ? { ...original, text: t.text, priority: t.priority, minutes: t.minutes, note: t.note, when: t.when ?? original.when } : t)
    }
    // Guarantee no high-priority task was lost.
    open.filter((t) => t.priority === 'high' && !out.some((o) => o.id === t.id)).forEach((t) => out.unshift(t))
    if (!out.length) return { tasks: trimLocally(open), usedAI: false }
    return { tasks: out, usedAI: true }
  } catch (e) {
    console.warn('AI trim failed, trimming on device', e)
    return { tasks: trimLocally(open), usedAI: false }
  }
}
