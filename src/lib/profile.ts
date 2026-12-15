// What matters to this person: four tap-to-answer questions asked at the start,
// and the profile they produce. Ranking uses it on the phone (src/lib/priority.ts);
// the AI only sees the chosen areas, unordered, to understand vocabulary, so a
// preference is never counted twice (once by the model, once by the code).

export type LifeArea = 'study' | 'work' | 'business' | 'health' | 'family' | 'social' | 'money' | 'learning' | 'creative' | 'home'
export type Regret = 'deadlines' | 'people' | 'goals' | 'health'
export type DayStyle = 'hardest' | 'quick' | 'due'
export type PlanHours = 1 | 2 | 4 | 6

export interface PriorityProfile {
  /** 1–3 areas, most important first. */
  focus: LifeArea[]
  /** 1–2 things they would most regret missing, biggest first. */
  regrets: Regret[]
  /** How to break a close call between two tasks. */
  dayStyle: DayStyle
  /** Hours they can usually plan in a day, appointments included. */
  dailyHours: PlanHours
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

export interface Question<T extends string | number> {
  title: string
  hint: string
  choices: Choice<T>[]
  /** Pick up to this many, ranked by tap order. Absent for single-choice questions. */
  pickUpTo?: number
}

export const QUESTIONS = {
  focus: {
    title: 'What matters most to you this month?',
    hint: 'Pick up to 3, most important first. Tasks in these areas move up your list.',
    pickUpTo: 3,
    choices: LIFE_AREAS.map((a) => ({ value: a, ...AREA_LABEL[a] })),
  } as Question<LifeArea>,
  regrets: {
    title: 'What would you most regret missing?',
    hint: 'Pick 1 or 2, biggest first. ActNote protects these when your day is too full.',
    pickUpTo: 2,
    choices: [
      { value: 'deadlines', emoji: '⏰', label: 'A deadline' },
      { value: 'people', emoji: '🤝', label: 'A promise to someone' },
      { value: 'goals', emoji: '🎯', label: 'Progress on a goal' },
      { value: 'health', emoji: '🌿', label: 'Self-care' },
    ],
  } as Question<Regret>,
  dayStyle: {
    title: 'When two tasks matter about as much, which do you do first?',
    hint: 'Sets the order inside each section, and which task leads your day.',
    choices: [
      { value: 'hardest', emoji: '🐸', label: 'The one with bigger impact' },
      { value: 'quick', emoji: '⚡', label: 'The shorter one' },
      { value: 'due', emoji: '📅', label: 'The one due sooner' },
    ],
  } as Question<DayStyle>,
  dailyHours: {
    title: 'How much time can you usually plan in a day, appointments included?',
    hint: 'ActNote keeps your plan to what fits, and learns your real pace as you go.',
    choices: [
      { value: 1, emoji: '🌙', label: 'About 1 hour' },
      { value: 2, emoji: '🌤️', label: 'About 2 hours' },
      { value: 4, emoji: '☀️', label: 'About 4 hours' },
      { value: 6, emoji: '🔥', label: '6 hours or more' },
    ],
  } as Question<PlanHours>,
}

export const QUESTION_ORDER = ['focus', 'regrets', 'dayStyle', 'dailyHours'] as const
export type QuestionKey = (typeof QUESTION_ORDER)[number]

const REGRETS: Regret[] = ['deadlines', 'people', 'goals', 'health']
const oneOf = <T,>(v: unknown, allowed: readonly T[]): T | undefined => (allowed.includes(v as T) ? (v as T) : undefined)
const uniqueOf = <T,>(v: unknown, allowed: readonly T[], max: number): T[] => (Array.isArray(v) ? [...new Set(v.filter((x) => allowed.includes(x as T)) as T[])].slice(0, max) : [])

/**
 * A saved profile, checked field by field; undefined if it isn't usable.
 * Profiles from the first version (one "hurts" answer, a "role", focused hours 2/4/6)
 * are read as one regret, no role, and the same number of plannable hours.
 */
export function sanitizeProfile(raw: any): PriorityProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const focus = uniqueOf<LifeArea>(raw.focus, LIFE_AREAS, 3)
  const regrets = Array.isArray(raw.regrets) ? uniqueOf<Regret>(raw.regrets, REGRETS, 2) : uniqueOf<Regret>([raw.hurts], REGRETS, 1)
  const dayStyle = oneOf(raw.dayStyle, ['hardest', 'quick', 'due'] as const)
  const dailyHours = oneOf(Number(raw.dailyHours), [1, 2, 4, 6] as const)
  if (!focus.length || !regrets.length || !dayStyle || !dailyHours) return undefined
  return { focus, regrets, dayStyle, dailyHours, updatedAt: Number(raw.updatedAt) || Date.now() }
}

/** One line for Settings: "Studies · Health · Family". */
export function profileSummary(p: PriorityProfile): string {
  return p.focus.map((a) => AREA_LABEL[a].label).join(' · ')
}
