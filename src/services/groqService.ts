import { report, safeCode } from './diagnostics'
import { getAIMode, getApiKey, getInstallId, getProxyUrl } from '../config/aiConfig'
import { env } from '../config/env'
import { parseDuration, uid, type Priority, type Task } from '../lib/store'
import { fromKey } from '../lib/dates'
import { planDay, signalsFromModel, signalsFromText, standalonePriority, type DayOptions, type DayPlan, type Signals } from '../lib/priority'
import type { PriorityProfile } from '../lib/profile'
import { learnedValue, type Learning } from '../lib/priorityLearning'
import { AIError, chatJSON } from '../ai/groq'
import { buildMessages, TASK_OPTIONS, validPlan } from '../ai/prompts'
import type { AIInputs, AITask, CoachDay, PlanContext } from '../ai/types'

export type { CoachDay }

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
//
// Release builds talk to your own AI server, which holds the key, the prompts and
// the model list. Test builds (and users who paste their own key) call Groq
// directly with the same shared prompts. See src/config/aiConfig.ts.

/** Models that just failed are tried last for a short while (direct-key mode only). */
const cooling = new Map<string, number>()
let lastModel = env.aiModels[0]

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: controller.signal })
    const body = await res.json().catch(() => null)
    if (controller.signal.aborted) throw new AIError('Timed out.', 'TIMEOUT', res.status)
    return { res, body }
  } catch (e: any) {
    if (e instanceof AIError) throw e
    throw new AIError('Connection failed.', controller.signal.aborted ? 'TIMEOUT' : 'NETWORK', 0)
  } finally {
    clearTimeout(timer)
  }
}

async function callAI<T extends AITask>(task: T, input: AIInputs[T]): Promise<any> {
  const mode = getAIMode()
  if (mode === 'local') throw new AIError('AI is off.', 'NO_AI')

  if (mode === 'proxy') {
    const { res, body } = await fetchWithTimeout(`${getProxyUrl()}/v1/${task}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Install-Id': getInstallId() },
      body: JSON.stringify({ input }),
    })
    if (!res.ok) throw new AIError('AI unavailable.', safeCode(body?.error?.code ?? `HTTP_${res.status}`), res.status)
    if (!body?.result) throw new AIError('Invalid response.', 'BAD_RESPONSE', res.status)
    if (typeof body?.model === 'string') lastModel = body.model
    return body?.result
  }

  const { data, model } = await chatJSON({
    endpoint: env.groqEndpoint,
    apiKey: getApiKey(),
    models: env.aiModels,
    messages: buildMessages(task, input),
    timeoutMs: env.aiTimeoutMs,
    validResult: task === 'plan' ? validPlan : undefined,
    cooling,
    ...TASK_OPTIONS[task],
  })
  lastModel = model
  return data
}

// ─── Coach ────────────────────────────────────────────────────────────────────

/** One sentence about the user's own pattern, or a plain summary when AI is unavailable. */
export async function coachLine(days: CoachDay[], streak: number): Promise<{ text: string; usedAI: boolean }> {
  const planned = days.reduce((a, d) => a + d.planned, 0)
  const done = days.reduce((a, d) => a + d.done, 0)
  const local = `You finish about ${Math.round((done / Math.max(1, planned)) * 100)}% of what you plan, roughly ${Math.round(done / Math.max(1, days.length))} of ${Math.round(planned / Math.max(1, days.length))} tasks a day.`
  try {
    const text = cleanText((await callAI('coach', { days, streak }))?.insight, 200)
    return text ? { text, usedAI: true } : { text: local, usedAI: false }
  } catch {
    return { text: local, usedAI: false }
  }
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
  // A label must say something: a time, a part of the day, a deadline or a weekday, not a stray "for" or "by".
  if (!/\d|morning|afternoon|evening|night|noon|subah|shaam|raat|dopahar|due|by|before|after|test|exam|mon|tue|wed|thu|fri|sat|sun|week|month/i.test(s) || /^(for|on|by|at|in|the|before|after)$/i.test(s)) return undefined
  return s.replace(/(\d)\s*(am|pm)\b/gi, (_, d, m) => `${d} ${m.toUpperCase()}`).replace(/(\d)\s*baje\b/gi, '$1 baje')
}

export async function testConnection(): Promise<{ ok: boolean; message: string }> {
  const mode = getAIMode()
  if (mode === 'local') return { ok: false, message: getApiKey() || getProxyUrl() ? 'AI is turned off · planning on this phone' : 'On-device planner (no AI set up)' }
  try {
    if (mode === 'proxy') {
      const { res, body } = await fetchWithTimeout(`${getProxyUrl()}/health`, { method: 'GET' })
      if (!res.ok || !body?.ok) throw new AIError('The AI server is not responding.', 'HEALTH')
      lastModel = body.model || lastModel
    } else {
      await callAI('coach', { days: [{ day: 'Mon', planned: 1, done: 1, highPlanned: 1, highDone: 1, minutesPlanned: 10, minutesDone: 10, pushed: [] }], streak: 1 })
    }
    return { ok: true, message: `Connected · ${lastModel.split('/').pop()}` }
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Could not reach the AI' }
  }
}

// ─── On-device planner (used when there is no AI, or it fails) ────────────────

const FILLER = /^(?:and|so|then|also|plus|oh|bro|yaar|um+|uh+|ok(?:ay)?|well|tomorrow|first|next|finally|i (?:really |also |still |just |seriously )?(?:need|have|want|ought|got)(?:ta)? to|i (?:should|must|gotta|wanna)|(?:need|have|got) to|gotta|remember to|don'?t forget to|make sure (?:to|i)|i'?ll|i will|let'?s|maybe|probably|i think i should)\b[\s,:-]*/i
const WORRY = /\b(worried|worry|anxious|stress(?:ed)?|scared|afraid|nervous|overwhelmed|can'?t stop thinking|keep thinking|what if|i feel|i'?m feeling|upset|sad|angry|annoyed|tension)\b/i
const QUICK = /\b(call|text|email|message|reply|book|pay|order|buy|remind|check|send|schedule|confirm|wish|return|renew)\b/i
const LONG = /\b(study|revise|project|write|code|build|design|prepare|report|essay|assignment|research|practice|workout|gym)\b/i
const CLOCK = /\b(?:at|by|before|after|around)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i
const PART_OF_DAY = /\b(morning|afternoon|evening|tonight|noon)\b/i
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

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
  // A deadline or a preparation target is distinct from the day work happens.
  if (/\b(?:due|deadline|last date|prepare for|study for|revise for)\b/.test(lower)) return 0
  if (/\bday after tomorrow\b/.test(lower)) return ctx.isToday ? 2 : 1
  const m = /\b(?:on|this|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(lower)
  if (!m) return 0
  const target = fromKey(ctx.targetDate).getDay()
  const offset = (WEEKDAYS.indexOf(m[1]) - target + 7) % 7
  return offset
}

/** What ranking needs from this phone: the quiz answers and what was learned. Never sent to the AI. */
export interface LocalRanking {
  profile?: PriorityProfile
  learning?: Learning
  existing?: readonly Task[]
}

const DEPENDENCY = /^(?:the |my |our )?(?:client|customer|supplier|team|manager|boss|teacher|colleague|customers|clients) (?:is |are |has been )?waiting\b/i
const FRAGMENT = /^(?:(?:her|his|their|our|the)\s+\w+\s+is\s+(?:on\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|tonight|next)\b)|^(?:(?:it|it's|its|this|that|they|they're|he|she|he's|she's|which)\s+)?(?:is\s+|are\s+|was\s+)?(?:has run out\b|due\b|expires?\b|waiting\b|in the morning\b|tonight\b|tomorrow\b|last date\b|at \d|by \d|before \d|huge\b|urgent\b|important\b)/i
const DEADLINE_TAIL = /[\s,]+(?:(?:it'?s|it is|which is|is)\s+)?(?:due|last date|deadline)\b.*$/i
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Days from the plan day to a deadline the words name, for the offline planner. */
function dueFrom(part: string, ctx?: PlanContext): number | null | undefined {
  const t = part.toLowerCase()
  // Planning at night for tomorrow: "tomorrow" is the plan day itself.
  const shift = ctx && !ctx.isToday ? 1 : 0
  if (/\b(overdue|past due|due yesterday)\b/.test(t)) return -1 - shift
  if (/\bday after tomorrow\b/.test(t)) return 2 - shift
  if (/\b(tomorrow|tmrw|tmr|tmrow)\b/.test(t)) return 1 - shift
  // "Tonight" said while planning tomorrow means as early as possible: due on the plan day, not overdue.
  if (/\b(today|tonight)\b/.test(t)) return 0
  const inDays = /\bin (\d{1,2}) days?\b/.exec(t)
  if (inDays) return Math.max(0, Number(inDays[1]) - shift)
  const day = /\b(?:due|by|on|before|last date(?: is)?)\s+(?:this\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(t)
  if (day && ctx?.targetDate) {
    const from = new Date(ctx.targetDate + 'T12:00:00').getDay()
    return (WEEKDAY_NAMES.indexOf(day[1]) - from + 7) % 7
  }
  return undefined
}

export function planLocally(thought: string, ctx?: PlanContext, local: LocalRanking = {}): Mission {
  const parts = thought
    // People dump in comma lists and "and"s: each piece is its own task.
    .split(/[\n;.!?,]+|\s+(?:and then|after that|and also|also|and(?!\s+\d+\b)|aur|phir|then)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    // "it expires tomorrow", "she is waiting", "in the morning": a detail of the task before it, not a task.
    .reduce<string[]>((acc, s) => {
      if (acc.length && (FRAGMENT.test(s) || DEPENDENCY.test(s))) acc[acc.length - 1] += ', ' + s
      else acc.push(s)
      return acc
    }, [])

  const items: { task: Task; signals: Signals }[] = []
  const later: Mission['later'] = []
  const letGo: string[] = []
  const spoken = new Map<string, string>()
  // Only what is already on the plan day is skipped; unfinished work from earlier days that the user names again is planned.
  const known = new Set((ctx?.existing ?? []).map((t) => t.toLowerCase()))
  const opts = dayOptions(ctx, local)

  for (const [index, part] of parts.entries()) {
    if (WORRY.test(part)) {
      letGo.push(part.charAt(0).toUpperCase() + part.slice(1))
      continue
    }
    let text = part.split(', ').filter((detail, i) => i === 0 || !DEPENDENCY.test(detail)).join(', ')
    for (let i = 0; i < 3; i++) text = text.replace(FILLER, '')
    // The deadline is a fact, not part of the task's name: "pay the bill last date tomorrow" → "Pay the bill".
    text = text.replace(DEADLINE_TAIL, '').replace(/,\s*(?:her|his|their|our|the)\s+\w+\s+is\b.*$/i, '').replace(/,\s*(?:(?:it|it's|its|this|they|they're|he|she|he's|she's|which)\s+)?(?:is\s+|are\s+)?(?:has run out|expires?|waiting|in the morning|tonight|huge|urgent|important)\b.*$/i, '').trim()
    if (text.length < 3 || known.has(text.toLowerCase())) continue
    known.add(text.toLowerCase())
    const stated = /\b(\d{1,3})[ -](?:min(?:ute)?s?|hours?|hrs?)\b/i.exec(text)
    const minutes = stated && !/\b(?:due|within|in)\s*$/i.test(text.slice(0, stated.index))
      ? parseDuration(Number(stated[1]) * (/h/i.test(stated[0]) ? 60 : 1))
      : QUICK.test(text) ? 15 : LONG.test(text) ? 60 : 30
    const signals = signalsFromText(part, pushedFor(text, ctx))
    const due = dueFrom(part, ctx)
    if (due !== undefined) signals.dueIn = due
    // Adjacent exam and revision clauses describe an event and its preparation.
    // Keep the event pinned and make the preparation actionable on the plan day.
    const previous = parts[index - 1]
    if (previous && !WORRY.test(previous) && /\b(?:exam|test|quiz)\b/i.test(previous) && /\b(?:study|revise|review (?:notes|formulas|chapters?)|practi[cs]e (?:problems|questions))\b/i.test(part) && !signals.fixedTime && !signals.optional) {
      signals.stakes = 'high'
      signals.area = 'study'
      signals.dueIn ??= dueFrom(previous, ctx) ?? null
    }
    const task: Task = { id: uid(), text: (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 140), priority: 'medium', minutes, done: false, source: 'ai', carried: 0, when: whenFrom(part), area: signals.area }
    const offset = dayOffsetFrom(part, ctx)
    if (!offset && !task.when && ctx && signals.dueIn !== null && signals.dueIn > 0 && signals.dueIn < ctx.calendar.length) {
      task.when = `due ${weekdayOf(ctx, signals.dueIn)}`
    }
    if (offset > 0) {
      if (signals.dueIn !== null) signals.dueIn -= offset
      task.fixedTime = signals.fixedTime || undefined
      task.priority = standalonePriority(signals, opts)
      later.push({ dayOffset: offset, task })
    } else {
      spoken.set(task.id, part)
      items.push({ task, signals })
    }
  }

  const plan = planDay(items, opts)
  return {
    tasks: withWhy(plan),
    later,
    letGo: letGo.slice(0, 3),
    usedAI: false,
    oneThingId: plan.oneThingId,
    quote: plan.oneThingId ? spoken.get(plan.oneThingId)?.slice(0, 160) : undefined,
    realityCheck: ctx ? realityCheck(plan, ctx, local.profile) : undefined,
  }
}

function rankingOptions(local: LocalRanking): Pick<DayOptions, 'profile' | 'learned'> {
  const at = Date.now()
  return { profile: local.profile, learned: (area) => learnedValue(local.learning, area, at) }
}

/** How many times a task has already been pushed, if it matches unfinished work from earlier days. */
function pushedFor(text: string, ctx?: PlanContext): number {
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const key = normalize(text)
  if (!ctx || !key) return 0
  const exact = ctx.pending.find(p => normalize(p.text) === key)
  if (exact) return exact.timesPushed
  // A shared word like “bill” cannot transfer another task's avoidance history.
  const matches = ctx.pending.filter(p => {
    const other = normalize(p.text)
    const [short, long] = key.length <= other.length ? [key, other] : [other, key]
    return short.includes(' ') && (' ' + long + ' ').includes(' ' + short + ' ')
  })
  return matches.length === 1 ? matches[0].timesPushed : 0
}

/** Minutes of work under the hours they told us they can plan; one or two hours if they skipped the quiz. */
const DEFAULT_PLAN_MINUTES = 120

function dayOptions(ctx: PlanContext | undefined, local: LocalRanking): DayOptions {
  return {
    ...rankingOptions(local),
    existing: local.existing,
    budget: ctx ? dayBudget(ctx, local.profile) : undefined,
    clockMinutes: ctx?.isToday ? ctx.minutesLeftToday : undefined,
  }
}

/** Flexible hours only. The engine reserves the actual clock separately. */
function dayBudget(ctx: PlanContext, profile?: PriorityProfile): number {
  const planned = profile ? profile.dailyHours * 60 : DEFAULT_PLAN_MINUTES
  // Their own words first; real pace takes over slowly (5% per active day, at most 70%,
  // after a week), and stays between half and 1.25× what they said.
  let usual = planned
  if (ctx.capacity && ctx.capacity.days >= 7) {
    const weight = Math.min(0.7, 0.05 * ctx.capacity.days)
    const real = Math.min(1.25 * planned, Math.max(0.5 * planned, ctx.capacity.minutesDone))
    usual = Math.round((1 - weight) * planned + weight * real)
  }
  usual = Math.max(30, Math.round(0.5 * planned), usual)
  return usual
}

/** One honest sentence when the day had to be trimmed, with the real numbers. */
function realityCheck(plan: DayPlan, ctx: PlanContext, profile?: PriorityProfile): string | undefined {
  const budget = dayBudget(ctx, profile)
  const fmt = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`)
  // Say which limit applied: the clock, their history, or what they told us.
  const available = plan.available < budget
    ? `about ${fmt(plan.available)} is free after existing commitments and time limits`
    : ctx.capacity && ctx.capacity.days >= 7
      ? `your estimated capacity is ${fmt(budget)}`
      : profile ? `you said you can plan about ${fmt(budget)}` : `a realistic day holds about ${fmt(budget)}`
  if (plan.protectedMinutes > plan.available) return `Your top tasks and urgent deadlines need ${fmt(plan.protectedMinutes)}, and ${available}. Start with the one thing.`
  if (!plan.demoted) return undefined
  return `That’s about ${fmt(plan.total)} of work, and ${available}. I’ve moved ${plan.demoted} task${plan.demoted === 1 ? '' : 's'} to Low so the important ones come first.`
}

/** The tasks with their "why" attached (only High tasks get one). */
function withWhy(plan: DayPlan): Task[] {
  for (const t of plan.tasks) t.why = plan.why.get(t.id)
  return plan.tasks
}

// ─── 1. Brain dump → mission ──────────────────────────────────────────────────

const DAY_ABBR = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** "Fri" for a day `offset` days after the plan day. */
function weekdayOf(ctx: PlanContext, offset: number): string {
  const d = fromKey(ctx.targetDate)
  d.setDate(d.getDate() + offset)
  const name = DAY_ABBR[d.getDay()]
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * Models are good at spotting "on Saturday" and bad at counting days, so the
 * weekday they name is turned into an offset here. Their own number is only
 * used to tell this week from next ("next Monday").
 */
function offsetForDay(day: unknown, given: number, ctx: PlanContext): number | undefined {
  if (typeof day !== 'string' || day.trim().length < 3) return undefined
  const index = DAY_ABBR.indexOf(day.trim().toLowerCase().slice(0, 3))
  if (index < 0) return undefined
  const offset = (index - fromKey(ctx.targetDate).getDay() + 7) % 7
  return given >= 7 && offset + 7 < ctx.calendar.length ? offset + 7 : offset
}

/**
 * If the model left an event on the plan day but its time cue names another weekday
 * ("Thu 5 PM"), move it there. Deadlines ("due Fri", "test Wed") stay where they are.
 */
function eventDayFromWhen(task: Task, ctx: PlanContext): number {
  const when = task.when?.toLowerCase() ?? ''
  if (!when || /\b(due|by|before|test|exam|deadline|till|until)\b/.test(when)) return 0
  const day = DAY_ABBR.findIndex((d) => new RegExp(`\\b${d}[a-z]*\\b`).test(when))
  if (day < 0) return 0
  const offset = (day - fromKey(ctx.targetDate).getDay() + 7) % 7
  if (offset === 0) return 0
  // The date now says which day it is, so the label only needs the time.
  task.when = task.when!.replace(new RegExp(`\\b${DAY_ABBR[day]}[a-z]*\\b[\\s,]*`, 'i'), '').trim() || undefined
  return offset
}

/**
 * Leftover tasks from earlier days are shown to the model as context. If it copies
 * one into the plan that the user never brought up tonight, drop it: the carry-over
 * card offers those separately.
 */
function mentioned(task: Task, thought: string, ctx: PlanContext): boolean {
  const said = thought.toLowerCase()
  const taskWords = keyWords(task.text)
  // The model often rewords an old task ("Fix the resume" \u2192 "Open the resume and fix just
  // the first section"), so match on its key words rather than the exact text.
  const old = ctx.pending.find((p) => {
    const words = keyWords(p.text)
    return words.length > 0 && words.every((w) => taskWords.some((t) => t.startsWith(w) || w.startsWith(t)))
  })
  if (!old) return true
  return keyWords(old.text).some((w) => new RegExp(`\\b${w}`).test(said))
}

/** The words of a task that identify it, without filler. */
function keyWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097f]+/)
    .filter((w) => w.length > 2 && !COMMON_WORDS.has(w))
    .map((w) => w.replace(/(ing|ed|es|s)$/, ''))
    .filter((w) => w.length > 2)
}

/** Words too common to show the user meant a particular old task. */
const COMMON_WORDS = new Set(['the', 'and', 'for', 'about', 'with', 'from', 'that', 'this', 'have', 'them', 'then', 'will', 'your', 'into', 'before', 'after', 'just', 'some', 'more', 'all', 'get', 'out', 'open', 'first', 'section', 'part', 'start', 'finish', 'minutes', 'karna', 'karo', 'hai', 'aur'])

/** The clause of the brain dump that names this task, copied exactly; none if no clause clearly matches. */
function quoteFor(task: Task, thought: string): string | undefined {
  const words = keyWords(task.text)
  if (!words.length) return undefined
  let best: { text: string; hits: number } | undefined
  for (const clause of thought.split(/[\n.;!?]+|,\s*|\s+(?:and then|and also|aur|phir)\s+/i)) {
    const said = clause.trim()
    if (said.length < 4 || said.length > 140) continue
    const hits = keyWords(said).filter((w) => words.some((k) => k.startsWith(w) || w.startsWith(k))).length
    if (hits && (!best || hits > best.hits)) best = { text: said, hits }
  }
  return best && best.hits >= Math.min(2, words.length) ? best.text : undefined
}

function readMission(parsed: any, thought: string, ctx: PlanContext, local: LocalRanking): Mission {
  const raw: any[] = Array.isArray(parsed?.tasks) ? parsed.tasks : []
  const known = new Set(ctx.existing.map((t) => t.toLowerCase()))
  const mapped = raw.map((r) => {
    const task = toTask(r)
    if (!task || known.has(task.text.toLowerCase()) || !mentioned(task, thought, ctx)) return null
    const offset = Math.round(Number(r?.dayOffset))
    const given = Number.isFinite(offset) && offset > 0 && offset < ctx.calendar.length ? offset : 0
    const dayOffset = offsetForDay(r?.day, given, ctx) ?? (given || eventDayFromWhen(task, ctx))
    // The deadline, counted from the plan day, decides urgency.
    // Their own words win: "due tomorrow" said on Wednesday night is the plan day, whatever the model counted.
    const said = dueFrom(quoteFor(task, thought) ?? '', ctx)
    const dueOffset = said !== undefined && said !== null ? said : offsetForDay(r?.dueDay, 0, ctx)
    // Their words set the date, so the tile's label must agree: due on the plan day needs no "due" label.
    if (said !== undefined && said !== null && task.when?.startsWith('due ')) task.when = said > 0 ? `due ${weekdayOf(ctx, said)}` : undefined
    const signals = signalsFromModel(r, task.text, dueOffset === undefined ? null : dueOffset - dayOffset, pushedFor(task.text, ctx))
    task.area = signals.area
    task.fixedTime = signals.fixedTime || undefined
    // A deadline on a later day shows on the tile even if the model forgot the label.
    if (dayOffset === 0 && dueOffset && dueOffset > 0 && !task.when) task.when = `due ${weekdayOf(ctx, dueOffset)}`
    return { task, dayOffset, signals }
  })

  const today = mapped.filter((m) => m && m.dayOffset === 0).map((m) => m!)
  const opts = dayOptions(ctx, local)
  const later = mapped.filter((m) => m && m.dayOffset > 0).map((m) => {
    m!.task.priority = standalonePriority(m!.signals, opts)
    return { dayOffset: m!.dayOffset, task: m!.task }
  })

  const plan = planDay(today, opts)
  const tasks = withWhy(plan)
  const top = tasks.find((t) => t.id === plan.oneThingId)
  const guard = realityCheck(plan, ctx, local.profile)

  // The morning quote must be the user's own words about the chosen task: the model's
  // quote if its pick is the same task, otherwise the clause of the dump that names it.
  const modelPick = mapped[Number(parsed?.oneThing)]?.task.id
  const modelQuote = typeof parsed?.quote === 'string' ? parsed.quote.trim().replace(/^["“]|["”]$/g, '') : ''
  const verbatim = modelQuote.length > 3 && thought.toLowerCase().includes(modelQuote.toLowerCase())
  const quote = top ? (modelPick === top.id && verbatim ? modelQuote : quoteFor(top, thought)) : undefined

  // A headline that names something not on the plan (an old task the model was shown) is dropped.
  const headline = cleanText(parsed?.headline, 60)
  const planWords = new Set(tasks.flatMap((t) => keyWords(t.text)))
  const strays = ctx.pending.flatMap((p) => keyWords(p.text)).filter((w) => !planWords.has(w))
  const headlineOk = headline && !keyWords(headline).some((w) => strays.includes(w))

  return {
    tasks,
    later,
    oneThingId: top?.id,
    quote: quote?.slice(0, 160),
    headline: headlineOk ? headline : undefined,
    letGo: Array.isArray(parsed?.letGo) ? (parsed.letGo.map((x: unknown) => cleanText(x, 200)).filter(Boolean) as string[]).slice(0, 3) : [],
    realityCheck: guard,
    usedAI: true,
  }
}

export async function generateMission(thought: string, ctx: PlanContext, local: LocalRanking = {}): Promise<Mission> {
  if (getAIMode() === 'local') {
    report('plan', 'NO_AI')
    return planLocally(thought, ctx, local)
  }
  report('plan', 'START')
  try {
    if (thought.length > 4000) throw new AIError('Too long.', 'TOO_LARGE', 0)
    const requestContext = { ...ctx, existing: ctx.existing.slice(0, 20), minutesLeftToday: undefined }
    const data = await callAI('plan', { thought, ctx: requestContext })
    if (!validPlan(data)) throw new AIError('Incomplete plan.', 'BAD_PLAN', 200)
    const mission = readMission(data, thought, ctx, local)
    if (!mission.tasks.length && !mission.later.length && !mission.letGo.length) {
      const offline = planLocally(thought, ctx, local)
      if (offline.tasks.length || offline.later.length) {
        report('plan', 'EMPTY_PLAN', 200)
        return { ...offline, fallbackReason: 'AI returned no tasks' }
      }
    }
    report('plan', 'OK', 200)
    return mission
  } catch (e) {
    const code = e instanceof AIError ? safeCode(e.code) : 'UNKNOWN'
    report('plan', code, e instanceof AIError ? e.status : 0)
    const reason: Record<string,string> = {
      NETWORK: 'Connection failed', TIMEOUT: 'AI timed out', RATE_LIMIT: 'AI busy',
      IP_LIMIT: 'Network request limit', TOO_LARGE: 'Dump too long for AI',
      BAD_PLAN: 'Incomplete AI response', BAD_JSON: 'Unreadable AI response',
    }
    return { ...planLocally(thought, ctx, local), fallbackReason: reason[code] ?? `AI unavailable (${code})` }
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

  try {
    const parsed = await callAI('trim', { tasks: open.map((t) => ({ id: t.id, text: t.text, priority: t.priority, minutes: t.minutes, when: t.when ?? '' })) })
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
    console.warn('AI trim unavailable')
    return { tasks: trimLocally(open), usedAI: false }
  }
}
