// Types shared by the app and the AI server (server/worker.ts).
// This folder must stay free of browser, React and app-state imports so the
// Cloudflare Worker can bundle it.

/** Everything the planner knows about the user besides tonight's brain dump. */
export interface PlanContext {
  /** The day being planned (YYYY-MM-DD). */
  targetDate: string
  /** True when the plan is for today rather than tomorrow. */
  isToday: boolean
  /** e.g. "Sunday 8:15 PM" */
  nowLabel: string
  /** Index 0 is the plan day; lets the model place "on Thursday" on the right date. */
  calendar: string[]
  /** Unfinished tasks already sitting on the plan day. */
  existing: string[]
  /** Unfinished tasks from the last few days that will be offered as carry-over. */
  pending: { text: string; timesPushed: number }[]
  /** What the user actually gets through in a day, from their own history. Null until there is enough of it. */
  capacity: { days: number; tasksPlanned: number; tasksDone: number; minutesDone: number; completionRate: number } | null
  /** What matters to this person, from their five answers. Null if they skipped the questions. */
  person?: PersonContext | null
}

/** The person's answers, as plain values (see src/lib/profile.ts for what each means). */
export interface PersonContext {
  role: 'student' | 'working' | 'both' | 'own' | 'other'
  /** Areas of life, most important first. */
  focus: string[]
  hurts: 'deadlines' | 'people' | 'goals' | 'health'
  dayStyle: 'hardest' | 'quick' | 'due'
  dailyHours: number
}

/** One day of history, as the coach sees it. */
export interface CoachDay {
  day: string
  planned: number
  done: number
  highPlanned: number
  highDone: number
  minutesPlanned: number
  minutesDone: number
  /** Unfinished tasks that had already been pushed from an earlier day. */
  pushed: string[]
}

/** A task as sent to Smart Trim. */
export interface TrimTask {
  id: string
  text: string
  priority: 'high' | 'medium' | 'low'
  minutes: number
  when: string
}

/** The three things the AI does, and what each needs. */
export interface AIInputs {
  plan: { thought: string; ctx: PlanContext }
  trim: { tasks: TrimTask[] }
  coach: { days: CoachDay[]; streak: number }
}
export type AITask = keyof AIInputs

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
