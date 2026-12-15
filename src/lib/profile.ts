// What matters to this person: five tap-to-answer questions asked at the start,
// and the profile they produce. The planner uses it to rank tasks for this
// person instead of for everyone (src/lib/priority.ts), and the AI is told about
// it so it can judge stakes the way they would (src/ai/prompts.ts).

export type Role = 'student' | 'working' | 'both' | 'own' | 'other'
export type LifeArea = 'study' | 'work' | 'business' | 'health' | 'family' | 'social' | 'money' | 'learning' | 'creative' | 'home'
export type Hurts = 'deadlines' | 'people' | 'goals' | 'health'
export type DayStyle = 'hardest' | 'quick' | 'due'

export interface PriorityProfile {
  role: Role
  /** 1–3 areas, most important first. */
  focus: LifeArea[]
  hurts: Hurts
  dayStyle: DayStyle
  /** Hours of focused work on a usual day. */
  dailyHours: 2 | 4 | 6
  updatedAt: number
}

export const LIFE_AREAS: LifeArea[] = ['study', 'work', 'business', 'health', 'family', 'social', 'money', 'learning', 'creative', 'home']

export const AREA_LABEL: Record<LifeArea, { emoji: string; label: string }> = {
  study: { emoji: '📚', label: 'Studies' },
  work: { emoji: '💼', label: 'Career' },
  business: { emoji: '🚀', label: 'Business' },
  health: { emoji: '💪', label: 'Health' },
  family: { emoji: '👨‍👩‍👧', label: 'Family' },
  social: { emoji: '🤝', label: 'Friends' },
  money: { emoji: '💰', label: 'Money' },
  learning: { emoji: '🧠', label: 'Learning' },
  creative: { emoji: '🎨', label: 'Creative' },
  home: { emoji: '🏠', label: 'Home' },
}

export interface Choice<T extends string | number> {
  value: T
  emoji: string
  label: string
}

export const QUESTIONS = {
  role: {
    title: 'What fills most of your days?',
    hint: 'So the plan speaks your language.',
    choices: [
      { value: 'student', emoji: '🎓', label: 'Studying' },
      { value: 'working', emoji: '💼', label: 'Working a job' },
      { value: 'both', emoji: '⚖️', label: 'Studying and working' },
      { value: 'own', emoji: '🚀', label: 'Running my own thing' },
      { value: 'other', emoji: '🌱', label: 'Something else' },
    ] as Choice<Role>[],
  },
  focus: {
    title: 'What matters most to you right now?',
    hint: 'Pick up to 3, most important first. Tasks in these areas move up your list.',
    choices: LIFE_AREAS.map((a) => ({ value: a, ...AREA_LABEL[a] })) as Choice<LifeArea>[],
  },
  hurts: {
    title: 'What would bother you most to drop?',
    hint: 'This decides what ActNote protects when your day is too full.',
    choices: [
      { value: 'deadlines', emoji: '⏰', label: 'Missing a deadline' },
      { value: 'people', emoji: '🙋', label: 'Letting someone down' },
      { value: 'goals', emoji: '🎯', label: 'Falling behind on my goals' },
      { value: 'health', emoji: '🌿', label: 'Skipping self-care' },
    ] as Choice<Hurts>[],
  },
  dayStyle: {
    title: 'How do you like to start your day?',
    hint: 'Sets the order of tasks inside each section.',
    choices: [
      { value: 'hardest', emoji: '🐸', label: 'Hardest, most important thing first' },
      { value: 'quick', emoji: '⚡', label: 'A few quick wins first' },
      { value: 'due', emoji: '📅', label: 'Whatever is due soonest' },
    ] as Choice<DayStyle>[],
  },
  dailyHours: {
    title: 'How much focused time do you usually have in a day?',
    hint: 'ActNote keeps your plan to what fits. It learns your real pace as you go.',
    choices: [
      { value: 2, emoji: '🌤️', label: 'About 2 hours' },
      { value: 4, emoji: '☀️', label: 'About 4 hours' },
      { value: 6, emoji: '🔥', label: '6 hours or more' },
    ] as Choice<2 | 4 | 6>[],
  },
} as const

export const QUESTION_ORDER = ['role', 'focus', 'hurts', 'dayStyle', 'dailyHours'] as const
export type QuestionKey = (typeof QUESTION_ORDER)[number]

const oneOf = <T,>(v: unknown, allowed: readonly T[]): T | undefined => (allowed.includes(v as T) ? (v as T) : undefined)

/** A saved profile, checked field by field; undefined if it isn't usable. */
export function sanitizeProfile(raw: any): PriorityProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const role = oneOf(raw.role, ['student', 'working', 'both', 'own', 'other'] as const)
  const focus = Array.isArray(raw.focus) ? (raw.focus.filter((a: unknown) => LIFE_AREAS.includes(a as LifeArea)) as LifeArea[]).slice(0, 3) : []
  const hurts = oneOf(raw.hurts, ['deadlines', 'people', 'goals', 'health'] as const)
  const dayStyle = oneOf(raw.dayStyle, ['hardest', 'quick', 'due'] as const)
  const dailyHours = oneOf(Number(raw.dailyHours), [2, 4, 6] as const)
  if (!role || !focus.length || !hurts || !dayStyle || !dailyHours) return undefined
  return { role, focus, hurts, dayStyle, dailyHours, updatedAt: Number(raw.updatedAt) || Date.now() }
}

/** One line for Settings: "Studies · Health · Family". */
export function profileSummary(p: PriorityProfile): string {
  return p.focus.map((a) => AREA_LABEL[a].label).join(' · ')
}
