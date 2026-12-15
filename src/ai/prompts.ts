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

const ROLE_NAMES: Record<PersonContext['role'], string> = { student: 'a student', working: 'working a job', both: 'studying and working', own: 'running their own thing', other: 'not a student or employee' }
const HURTS_NAMES: Record<PersonContext['hurts'], string> = { deadlines: 'missing a deadline', people: 'letting someone down', goals: 'falling behind on their goals', health: 'skipping self-care' }

function describePerson(p: PersonContext | null | undefined): string {
  if (!p) return 'ABOUT THIS PERSON: not told; judge stakes the usual way'
  const focus = p.focus.map((a, i) => `${i + 1}. ${AREA_NAMES[a] ?? a}`).join(', ')
  return `ABOUT THIS PERSON: ${ROLE_NAMES[p.role]}. What matters most to them right now, in order: ${focus}. What would bother them most to drop: ${HURTS_NAMES[p.hurts]}. Usual focused time: about ${p.dailyHours} hours a day.`
}

/** Output size and thinking effort for each kind of request. */
export const TASK_OPTIONS: Record<AITask, { maxTokens: number; reasoning?: 'low' | 'medium' | 'high' }> = {
  plan: { maxTokens: 4000, reasoning: 'medium' },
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
- Keep the user's own names and nouns.

TASK FIELDS
- text: an instruction that starts with a verb and can be finished in one sitting ("Submit the internship form", not "internship form submit karna hai" and not "I have to submit…").
  Keep simple tasks in the user's own words: "clean my room" is "Clean my room", "do laundry" is "Do the laundry". Do not break chores or errands into steps.
  Only something genuinely big or vague, more than about two hours of work ("work on the project", "finish the 20 page report", "study for the exam"), becomes its first concrete session ("Outline the three sections of the report"), with the bigger goal in "note".
  Split things joined by "and" when they are separate actions. Merge duplicates.
  Leave times out of the text; they belong in "when".
- FACTS FOR PRIORITY. The app ranks tasks from these facts, so report them carefully rather than deciding importance yourself:
  - area: which part of their life it belongs to, one of "study", "work", "business", "health", "family", "social", "money", "learning", "creative", "home".
  - stakes: what skipping it would cost THIS person. Read ABOUT THIS PERSON: something in an area they rank first, or of the kind they hate to drop, costs them more than it would cost someone else. A test is high stakes for a student; a family errand matters more to someone who puts family first.
    "high"   a real consequence: money, a grade or exam, a job or opportunity, health, something legal or official, or letting down someone who depends on it.
    "medium" a personal goal or a small cost: the gym, calling family, an errand that only gets harder if it waits.
    "low"    nothing much happens if it waits a few days.
  - dueDay: the English weekday name from CALENDAR of the deadline, or of the day it must happen ("Friday" for "due Friday", the plan day's own name for "by 5 PM", "tomorrow" said at night, or "aaj/kal"). "" if there is no deadline at all. Never guess one.
  - others: true if someone is waiting on it or it affects other people (a reply, a form a teacher needs, a payment someone expects).
  - stressed: true only if the user emphasised it: must, urgent, seriously, important, last date, zaroor, capitals, "!!".
  - fixedTime: true for an appointment or commitment at a set clock time (dentist at 11, class at 9).
  - optional: true for ideas and "maybe", "if I have time", "should probably start someday".
  - priority: your own overall guess, "high" | "medium" | "low". The app uses it only if the facts above are missing.
- minutes: a realistic single-sitting estimate, one of 5, 10, 15, 20, 30, 45, 60, 90, 120. Calls, messages and payments are 5–15. Errands 30–60. Study or deep work 45–90.
- when: only a time cue the user actually gave, as a short label: a clock time ("5 PM"), a part of the day ("morning"), or a deadline ("due Fri"). Never "today", "tomorrow" or the plan day's name. If they gave none, "".
- note: one practical tip that makes starting easier, specific to this task, 12 words at most. It must add something: never restate the task or its goal, and never invent times, links, apps, places or other facts. If you have nothing specific, "".
- RELATIVE DAY WORDS are counted from NOW, not from the plan day. When planning tomorrow at night, "tomorrow", "kal" and "in the morning" all mean the PLAN DAY (index 0), and "day after tomorrow" or "parso" means index 1. When planning today, "today" and "aaj" mean index 0 and "tomorrow" or "kal" mean index 1.
- day and dayOffset: where the task goes. For the plan day, "day" is "" and "dayOffset" is 0.
  If the user places something on another day ("on Thursday", "thursday ko", "next Monday", "day after tomorrow"), set "day" to that weekday's English name ("Thursday") and "dayOffset" to its index in CALENDAR. An event on another day is never a day-0 task. Example: "dentist appointment thursday ko 5 baje" becomes {"text": "Dentist appointment pe jao", "when": "5 PM", "day": "Thursday", "dayOffset": 3}. A deadline on a later day does not move the work: put the work (or its first step) on day 0 and write the deadline in "when" ("due Fri"). A test or exam on a later day means a study session on day 0 with "when" set to the test day. Examples: "finish the physics assignment its due friday" becomes {"text": "Finish the physics assignment", "when": "due Fri", "day": "", "dayOffset": 0}; "study for the chem test on wednesday" becomes {"text": "Study for the chem test", "when": "test Wed", "day": "", "dayOffset": 0}. A birthday or occasion on a later day is a deadline for its preparation ("Buy Priya's gift", "when": "by Sat"), not the day to do it. In the same way, doing something FOR a later day happens before it: "book train tickets for saturday" becomes {"text": "Book the train tickets for Saturday", "when": "", "dueDay": "Friday", "day": "", "dayOffset": 0}. Only something that itself takes place on that day (an appointment, a class, a trip) goes on that day.
- STILL PENDING tasks are unfinished work from earlier days. The app offers them to the user separately, so they are context, not part of the brain dump: one the user does not mention tonight is left out completely. One the user does mention again goes into "tasks" for the plan day, and if its timesPushed is 2 or more, write it as a 10-minute first step ("Open the resume and fix just the first section").

CAPACITY
- CAPACITY, when present, is what this person really finishes per day. Use it to keep "minutes" honest; the app itself decides what moves down when a day is too full. Never drop a task because of it.

LET GO
- One sentence per distinct worry, 3 at most. Do not just repeat the worry back. Give the user a real reason they can put it down tonight: that the plan already covers the part they control, that nothing can be done about it at this hour, or a truer way to see it. Short, warm, spoken to them as "you", no platitudes.
  Bad: "You're scared you might never get a job."
  Good: "Whether you get a job isn't decided tonight. The form you submit tomorrow is the part you control."

ALSO
- "headline": 3 to 6 words that name this particular day from its day-0 tasks only ("Form first, then gym"), never a generic title and never something scheduled for another day.
- "oneThing": the index in "tasks" of the single day-0 task the user would most regret skipping: usually the one with the highest stakes and the nearest deadline, not the quickest or the most pleasant.
- "quote": the user's exact words about that task, copied from the brain dump without correcting them (max 140 characters).

LANGUAGE
- Write "text", "note", "headline" and "letGo" in the language named under WRITE IN. That is the language of the brain dump, and nothing else decides it.
- For Hinglish (Hindi in Roman letters mixed with English) that means "Internship form submit karo", "Mummy ko call karo", notes like "Portal khol ke pehle details bhar do", not an English translation.
- For English it means plain English with no Hindi words at all.
- JSON keys, "kind", weekday names and the values of stakes and priority stay in English.

STEP 3 — CHECK before you answer
- Every inventory item is in "tasks" or "letGo", or is "known". Count them.
- No task text contains a time, a weekday or "tomorrow"; those live in "when", "day" and "dueDay".
- Every "day" and "dueDay" is a weekday name that appears in CALENDAR.
- Nothing appears that the user did not say: no extra steps, apps, places or times.
- The language matches WRITE IN.

Respond with JSON only:
{"inventory": [{"said": string, "kind": "task"|"event"|"idea"|"worry"|"known"}], "headline": string, "tasks": [{"text": string, "area": string, "stakes": "high"|"medium"|"low", "dueDay": string, "others": boolean, "stressed": boolean, "fixedTime": boolean, "optional": boolean, "priority": "high"|"medium"|"low", "minutes": number, "when": string, "note": string, "day": string, "dayOffset": number}], "oneThing": number, "quote": string, "letGo": [string]}`

const HINGLISH = /\b(hai|hain|hoon|hu|tha|thi|karna|karni|karo|karke|kar|raha|rahi|rahe|mujhe|mera|meri|nahi|nhi|kal|aaj|aur|bhi|ko|ka|ki|ke|se|pe|jana|lena|dena|kya|kyu|abhi|subah|shaam|baje|bhai|yaar|wala|hoga|chahiye)\b/gi

/** Which language the plan should be written in, decided here rather than left to the model. */
export function languageOf(thought: string): string {
  if (/[^\u0000-\u024F\u2000-\u206F]/.test(thought.replace(/\p{Extended_Pictographic}/gu, ''))) return 'the same language and script as the brain dump'
  const words = thought.trim().split(/\s+/).length
  const hits = thought.match(HINGLISH)?.length ?? 0
  if (hits >= 2 && hits / words > 0.08) return 'Hinglish (Hindi in Roman letters mixed with English), exactly as the user writes'
  return 'English, or if the brain dump is in another language, that language'
}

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
    `WRITE IN: ${languageOf(thought)}`,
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
  const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined => (allowed.includes(v as T) ? (v as T) : undefined)
  const role = pick(p.role, ['student', 'working', 'both', 'own', 'other'] as const)
  const hurts = pick(p.hurts, ['deadlines', 'people', 'goals', 'health'] as const)
  const dayStyle = pick(p.dayStyle, ['hardest', 'quick', 'due'] as const)
  const focus = strings(p.focus, 3, 12).filter((a) => a in AREA_NAMES)
  if (!role || !hurts || !dayStyle || !focus.length) return null
  return { role, focus, hurts, dayStyle, dailyHours: int(p.dailyHours, 1, 12) }
}

/** Returns a cleaned copy of the input with every field bounded, or null if it isn't usable. */
export function parseInput<T extends AITask>(task: T, raw: any): AIInputs[T] | null {
  if (!raw || typeof raw !== 'object') return null
  if (task === 'plan') {
    const thought = str(raw.thought, 4000).trim()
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
