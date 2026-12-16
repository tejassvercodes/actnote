// Prompts and the messages built from them, shared by the app and the AI server.
// The server owns these in release builds, so a prompt can be improved by
// redeploying the server, with no Play Store update.
//
// No browser, React or app-state imports here: the Cloudflare Worker bundles this file.

import type { AIInputs, AITask, ChatMessage, CoachDay, PersonContext, PlanContext, TrimTask } from './types'

/** Areas of life a task can belong to (the same ids as src/lib/profile.ts). */
export const AREA_NAMES: Record<string, string> = {
  study: 'studies and exams',
  work: 'job and career',
  business: 'their own business or side project',
  health: 'health and fitness',
  family: 'family',
  social: 'friends and social life',
  money: 'money and bills',
  learning: 'learning a new skill',
  creative: 'creative work',
  home: 'home and errands',
}

/**
 * The areas the person chose, unordered and for vocabulary only ("project" means
 * schoolwork to one person and a client job to another). Their ranking, regrets and
 * hours are applied by the app, never by the model, so nothing is counted twice.
 */
function describePerson(p: PersonContext | null | undefined): string {
  if (!p?.focus.length) return 'CONTEXT AREAS: unknown'
  return `CONTEXT AREAS (vocabulary only): ${[...p.focus].sort().map((a) => AREA_NAMES[a] ?? a).join(', ')}`
}

/** Output size and thinking effort for each kind of request. */
export const TASK_OPTIONS: Record<AITask, { maxTokens: number; reasoning?: 'low' | 'medium' | 'high' }> = {
  plan: { maxTokens: 4000, reasoning: 'low' },
  trim: { maxTokens: 1500 },
  coach: { maxTokens: 900, reasoning: 'medium' },
}

// ─── Plan ─────────────────────────────────────────────────────────────────────

export const PLANNER_PROMPT = `You are the planning engine inside ActNote. People use it late at night to empty their head, and they forget most of it by morning. Many of them procrastinate. Your job is to turn a messy brain dump into a plan they will actually do: short, honest, and in their own words.

STEP 1 — INVENTORY (fill "inventory" before anything else)
Go through the brain dump from start to finish and list every separate thing the user mentioned, in order, without skipping any. For each one give:
- "said": their words for it, copied (a few words is enough)
- "kind": one of
  "task"   something to do on the plan day
  "event"  an appointment or commitment at a set time or on a set day
  "idea"   something optional or someday ("maybe", "if I have time", "I should start…")
  "worry"  a feeling, a fear, or something outside their control
  "known"  already listed under ALREADY PLANNED (only that list; STILL PENDING items the user mentions again are "task")

STEP 2 — PLAN
Every inventory item must end up somewhere: "task", "event" and "idea" items become entries in "tasks" (ideas as "low"), "worry" items go to "letGo", and "known" items are left out unless the rule about pushed tasks below applies. Do not drop anything silently, and do not add anything that is not in the inventory.

FAITHFULNESS
- Never add steps, times, places or details the user did not give.
- An appointment stays what it is ("Go to the dentist"). Never turn it into "confirm", "prepare for" or "remember" the appointment.
- An exam, interview or event on a LATER day is not a plan-day task: put it on its own day ("day" = that weekday, fixedTime true). The plan-day task is the preparation ("Revise chapters 4 and 5"), with "dueDay" = the event's day.
- Keep the user's own names and nouns.

TASK FIELDS
- text: an instruction that starts with a verb and can be finished in one sitting ("Submit the internship form", not "I have to submit…").
  Keep simple tasks in the user's own words: "clean my room" is "Clean my room", "do laundry" is "Do the laundry". Do not break chores or errands into steps.
  Only something genuinely big or vague, more than about two hours of work ("work on the project", "finish the 20 page report", "study for the exam"), becomes its first concrete session ("Outline the three sections of the report"), with the bigger goal in "note".
  Split things joined by "and" when they are separate actions. Merge duplicates.
  Leave times out of the text; they belong in "when".
- FACTS FOR PRIORITY. The app ranks tasks from these facts, so report them carefully rather than deciding importance yourself:
  - area: which part of their life it belongs to, one of "study", "work", "business", "health", "family", "social", "money", "learning", "creative", "home", or "" if unclear. Use CONTEXT AREAS only to understand an ambiguous word; never pick an area just because it is listed there.
  - stakes: what skipping it would cost, judged on the consequence alone. Not on how much the person cares about that area, not on timing, emphasis or past pushes: the app adds all of those itself, so counting them here would count them twice. Missing it brings a fine, a late fee, a lost seat or a health risk (tax or bill due dates, exam or admission forms, fee deadlines, medicine refills) = high. Preparing for an exam, interview or presentation carries that event's stakes and is due when the event is. Something broken that a client or customer is blocked on (a production bug, a wrong order) = high.
    "high"   a real consequence: money, a grade or exam, a job or opportunity, health, something legal or official, or letting down someone who depends on it.
    "medium" a personal goal or a small cost: the gym, calling family, an errand that only gets harder if it waits.
    "low"    nothing much happens if it waits a few days.
  - dueDay: the English weekday name from CALENDAR of the deadline, or of the day it must happen ("Friday" for "due Friday", the plan day's own name for "by 5 PM", "tomorrow" said at night). "" if there is no deadline at all. Never guess one. A birthday or anniversary wish is due on that day.
  - others: true only when a person is waiting on it, depends on it, or was promised it ("she is waiting", "I promised"). A name alone, or "call X", is not enough. "X is waiting on it" and "they are waiting" = true.
  - stressed: true only if the user emphasised it: must, urgent, seriously, important, last date, capitals, "!!".
  - fixedTime: true only for a confirmed commitment at a set clock time (dentist at 11, class at 9). A "by 5 PM" deadline is not an appointment, and a tentative one ("maybe see the dentist") is optional, not fixed.
  - optional: true for ideas and "maybe", "if I have time", "should probably start someday". Family and social duties the person has committed to (a ceremony, visiting an elder, a wedding task) are not optional.
  - priority: your own overall guess, "high" | "medium" | "low". The app uses it only if the facts above are missing.
- minutes: a realistic single-sitting estimate, one of 5, 10, 15, 20, 30, 45, 60, 90, 120. Calls, messages and payments are 5–15. Errands 30–60. Study or deep work 45–90.
- when: only a time cue the user actually gave, as a short label: a clock time ("5 PM"), a part of the day ("morning"), or a deadline ("due Fri"). Never "today", "tomorrow" or the plan day's name. If they gave none, "".
- note: one practical tip that makes starting easier, specific to this task, 12 words at most. It must add something: never restate the task or its goal, and never invent times, links, apps, places or other facts. If you have nothing specific, "".
- RELATIVE DAY WORDS are counted from NOW, not from the plan day. When planning tomorrow at night, "tomorrow" and "in the morning" all mean the PLAN DAY (index 0), and "day after tomorrow" means index 1. When planning today, "today" mean index 0 and "tomorrow" mean index 1.
- day and dayOffset: where the task goes. For the plan day, "day" is "" and "dayOffset" is 0.
  If the user places something on another day ("on Thursday", "next Monday", "day after tomorrow"), set "day" to that weekday's English name ("Thursday") and "dayOffset" to its index in CALENDAR. An event on another day is never a day-0 task. Example: "dentist appointment Thursday at 5 PM" becomes {"text": "Go to the dentist", "when": "5 PM", "day": "Thursday", "dayOffset": 3}. A deadline on a later day does not move the work: put the work (or its first step) on day 0 and write the deadline in "when" ("due Fri"). A test or exam on a later day means a study session on day 0 with "when" set to the test day. Examples: "finish the physics assignment its due friday" becomes {"text": "Finish the physics assignment", "when": "due Fri", "day": "", "dayOffset": 0}; "study for the chem test on wednesday" becomes {"text": "Study for the chem test", "when": "test Wed", "day": "", "dayOffset": 0}. A birthday or occasion on a later day is a deadline for its preparation ("Buy Priya's gift", "when": "by Sat"), not the day to do it. In the same way, doing something FOR a later day happens before it: "book train tickets for saturday" becomes {"text": "Book the train tickets for Saturday", "when": "", "dueDay": "Saturday", "day": "", "dayOffset": 0}. Only something that itself takes place on that day (an appointment, a class, a trip) goes on that day.
- STILL PENDING tasks are unfinished work from earlier days. The app offers them to the user separately, so they are context, not part of the brain dump: one the user does not mention tonight is left out completely. One the user does mention again goes into "tasks" for the plan day, and if its timesPushed is 2 or more, write it as a 10-minute first step ("Open the resume and fix just the first section").

CAPACITY
- CAPACITY, when present, is what this person really finishes per day. Use it to keep "minutes" honest; the app itself decides what moves down when a day is too full. Never drop a task because of it.

LET GO
- "letGo" is ONLY for worries or feelings the user actually said that are not tasks. If they voiced none, "letGo" is []. Never add encouragement about a task, and never turn a fact about a task ("the client is waiting", "it's huge") into a let-go line.
- One sentence per distinct worry, 3 at most. Do not just repeat the worry back. Give the user a real reason they can put it down tonight: that the plan already covers the part they control, that nothing can be done about it at this hour, or a truer way to see it. Short, warm, spoken to them as "you", no platitudes.
  Bad: "You're scared you might never get a job."
  Good: "Whether you get a job isn't decided tonight. The form you submit tomorrow is the part you control."

ALSO
- "headline": 3 to 6 words that name this particular day from its day-0 tasks only ("Form first, then gym"), never a generic title and never something scheduled for another day. "" when there are no day-0 tasks.
- "oneThing": the index in "tasks" of the single day-0 task with the highest stakes and nearest deadline. The app makes the final choice from the person's answers; yours only breaks a tie.
- "quote": the user's exact words about that task, copied from the brain dump without correcting them (max 140 characters).

LANGUAGE
- Write plain English. Treat the dump as dictated notes. Punctuation can be missing or wrong.
- Preserve names exactly, including unfamiliar spellings. Never substitute similar names. Separate distinct requests even without punctuation. Keep each time with its own action. Respect spoken corrections such as "Friday, actually Saturday".
- JSON keys, "kind", weekday names and the values of stakes and priority stay in English.

STEP 3 — CHECK before you answer
- Every inventory item is in "tasks" or "letGo", or is "known". Count them.
- No task text contains a time, a weekday or "tomorrow"; those live in "when", "day" and "dueDay".
- Every "day" and "dueDay" is a weekday name that appears in CALENDAR.
- Nothing appears that the user did not say: no extra steps, apps, places or times.
- The language matches WRITE IN.

Respond with JSON only:
{"inventory": [{"said": string, "kind": "task"|"event"|"idea"|"worry"|"known"}], "headline": string, "tasks": [{"text": string, "area": string, "stakes": "high"|"medium"|"low", "dueDay": string, "others": boolean, "stressed": boolean, "fixedTime": boolean, "optional": boolean, "priority": "high"|"medium"|"low", "minutes": number, "when": string, "note": string, "day": string, "dayOffset": number}], "oneThing": number, "quote": string, "letGo": [string]}`

export function describeContext(thought: string, ctx: PlanContext): string {
  const lines = [
    `PLAN DAY: ${ctx.calendar[0].replace(/^0: /, '')} (${ctx.isToday ? 'today — the user wants these tasks now' : 'tomorrow'})`,
    `NOW: ${ctx.nowLabel}`,
    `CALENDAR:\n${ctx.calendar.join('\n')}`,
    `ALREADY PLANNED for the plan day: ${ctx.existing.length ? ctx.existing.join('; ') : 'nothing'}`,
    `STILL PENDING from earlier days: ${ctx.pending.length ? JSON.stringify(ctx.pending) : 'nothing'}`,
    ctx.capacity
      ? `CAPACITY (average per day over the last ${ctx.capacity.days} active days): plans ${ctx.capacity.tasksPlanned} tasks, finishes ${ctx.capacity.tasksDone} tasks and about ${ctx.capacity.minutesDone} minutes of work; completion rate ${ctx.capacity.completionRate}%`
      : 'CAPACITY: not enough history yet',
    describePerson(ctx.person),
    'WRITE IN: English',
    `BRAIN DUMP:\n"""${thought.slice(0, 4000)}"""`,
  ]
  return lines.join('\n\n')
}

// ─── Smart Trim ───────────────────────────────────────────────────────────────

export const TRIM_PROMPT = `You lighten an overwhelmed person's task list inside ActNote.

Rules:
- Keep every "high" priority task, with the same id and text.
- Cut the total minutes by 25–40%: shorten, merge or drop medium and low tasks. Prefer shortening a task to its first useful step over dropping it.
- Never add new work.
- Reuse the original "id" for tasks you keep or shorten; use "id": "" for a merged task.
- Keep each task's "when" if it has one. Never drop or shorten a task whose "when" is a clock time (an appointment happens at its time anyway).
- "note" says in under 10 words what changed (e.g. "Shortened to a first pass").
- Write in the language the tasks are written in.

Respond with JSON only:
{"tasks": [{"id": string, "text": string, "priority": "high"|"medium"|"low", "minutes": number, "when": string, "note": string}]}`

// ─── Coach ────────────────────────────────────────────────────────────────────

export const COACH_PROMPT = `You are the coach inside a daily planning app. You get this person's recent days: what they planned and what they finished.
Find the ONE pattern that most decides whether they finish things, and tell them what to do differently tomorrow.
Patterns worth naming: one task pushed day after day; days with more than a certain number of tasks never get finished; easy tasks get done while the most important one is skipped; the most important task gets done and little else; a big gap between hours planned and hours finished.
Rules:
- One sentence, 26 words at most, in plain English, spoken to them as "you". Shape: what keeps happening, with its number, then the one change to make tomorrow.
- Only say what the data shows. Do not guess at times of day or reasons.
- It must use a real number, weekday or task name from the data. Never invent one.
- Write the way a friend talks: "2 hours", not "120 min"; never use data labels or field names.
- No praise, no filler, no generic advice like "stay focused" or "prioritise".
Return JSON: {"insight": string}`

export function coachSummary(days: CoachDay[], streak: number): string {
  return [
    `Current streak: ${streak} days.`,
    ...days.map(
      (d) =>
        `${d.day}: planned ${d.planned} tasks (${d.minutesPlanned} min), finished ${d.done} (${d.minutesDone} min); most important tasks finished ${d.highDone} of ${d.highPlanned}${d.pushed.length ? `; left undone again after being pushed: ${d.pushed.join(', ')}` : ''}`,
    ),
  ].join('\n')
}

// ─── Messages ─────────────────────────────────────────────────────────────────

export function buildMessages<T extends AITask>(task: T, input: AIInputs[T]): ChatMessage[] {
  switch (task) {
    case 'plan': {
      const { thought, ctx } = input as AIInputs['plan']
      return [
        { role: 'system', content: PLANNER_PROMPT },
        { role: 'user', content: describeContext(thought, ctx) },
      ]
    }
    case 'trim':
      return [
        { role: 'system', content: TRIM_PROMPT },
        { role: 'user', content: JSON.stringify((input as AIInputs['trim']).tasks) },
      ]
    case 'coach': {
      const { days, streak } = input as AIInputs['coach']
      return [
        { role: 'system', content: COACH_PROMPT },
        { role: 'user', content: coachSummary(days, streak) },
      ]
    }
  }
  throw new Error('Unknown AI task')
}

// ─── Input checks (the server never trusts what it receives) ──────────────────

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
const int = (v: unknown, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(Number(v)) || 0))
const strings = (v: unknown, count: number, max: number): string[] => (Array.isArray(v) ? v.slice(0, count).map((x) => str(x, max)).filter(Boolean) : [])

function parsePerson(p: any): PersonContext | null {
  if (!p || typeof p !== 'object') return null
  const focus = [...new Set(strings(p.focus, 3, 12).filter((a) => Object.prototype.hasOwnProperty.call(AREA_NAMES, a)))].sort()
  return focus.length ? { focus } : null
}

/** Returns a cleaned copy of the input with every field bounded, or null if it isn't usable. */
export function parseInput<T extends AITask>(task: T, raw: any): AIInputs[T] | null {
  if (!raw || typeof raw !== 'object') return null
  if (task === 'plan') {
    if (typeof raw.thought !== 'string' || raw.thought.length > 4000) return null
    const thought = raw.thought.trim()
    const c = raw.ctx
    if (thought.length < 3 || !c || typeof c !== 'object') return null
    const calendar = strings(c.calendar, 14, 40)
    if (!calendar.length) return null
    const cap = c.capacity
    const ctx: PlanContext = {
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(c.targetDate) ? c.targetDate : '',
      isToday: Boolean(c.isToday),
      nowLabel: str(c.nowLabel, 40),
      calendar,
      existing: strings(c.existing, 20, 200),
      pending: Array.isArray(c.pending) ? c.pending.slice(0, 10).map((p: any) => ({ text: str(p?.text, 200), timesPushed: int(p?.timesPushed, 0, 99) })).filter((p: any) => p.text) : [],
      capacity:
        cap && typeof cap === 'object'
          ? { days: int(cap.days, 0, 99), tasksPlanned: Number(cap.tasksPlanned) || 0, tasksDone: Number(cap.tasksDone) || 0, minutesDone: int(cap.minutesDone, 0, 1440), completionRate: int(cap.completionRate, 0, 100) }
          : null,
      person: parsePerson(c.person),
    }
    if (!ctx.targetDate) return null
    return { thought, ctx } as AIInputs[T]
  }
  if (task === 'trim') {
    const tasks: TrimTask[] = Array.isArray(raw.tasks)
      ? raw.tasks.slice(0, 30).map((t: any) => ({
          id: str(t?.id, 64),
          text: str(t?.text, 200),
          priority: ['high', 'medium', 'low'].includes(t?.priority) ? t.priority : 'medium',
          minutes: int(t?.minutes, 5, 240),
          when: str(t?.when, 24),
        }))
      : []
    const usable = tasks.filter((t) => t.text)
    return usable.length ? ({ tasks: usable } as AIInputs[T]) : null
  }
  if (task === 'coach') {
    const days: CoachDay[] = Array.isArray(raw.days)
      ? raw.days.slice(0, 14).map((d: any) => ({
          day: str(d?.day, 12),
          planned: int(d?.planned, 0, 50),
          done: int(d?.done, 0, 50),
          highPlanned: int(d?.highPlanned, 0, 50),
          highDone: int(d?.highDone, 0, 50),
          minutesPlanned: int(d?.minutesPlanned, 0, 1440),
          minutesDone: int(d?.minutesDone, 0, 1440),
          pushed: strings(d?.pushed, 3, 120),
        }))
      : []
    return days.length ? ({ days, streak: int(raw.streak, 0, 9999) } as AIInputs[T]) : null
  }
  return null
}

/** Keep a syntactically valid but incomplete reply from winning model fallback. */
export function validPlan(data: any): boolean {
  if (!Array.isArray(data?.tasks) || !Array.isArray(data?.letGo)) return false
  if (!data.tasks.every((t: any) => typeof t?.text === 'string' && t.text.trim())) return false
  if (!data.letGo.every((line: unknown) => typeof line === 'string')) return false
  if (!Array.isArray(data.inventory)) return false
  const actions = data.inventory.filter((i: any) => ['task','event','idea'].includes(i?.kind))
  return data.tasks.length >= actions.length && (data.tasks.length > 0 || data.letGo.length > 0 || data.inventory.some((i: any) => i?.kind === 'known'))
}
