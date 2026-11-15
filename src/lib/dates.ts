// NightNote runs on a "logical day" that starts at 4 AM, so a brain dump at
// 1 AM still belongs to the night before and plans the same "tomorrow".

export const DAY_START_HOUR = 4

/** Dev-only clock offset so time-gated behaviour can be exercised in the browser. */
export function now(): Date {
  let offset = 0
  if (import.meta.env.DEV) {
    try {
      offset = Number(localStorage.getItem('nn.debugClockOffsetMs')) || 0
    } catch {
      offset = 0
    }
  }
  return new Date(Date.now() + offset)
}

export function toKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(key: string, n: number): string {
  const d = fromKey(key)
  d.setDate(d.getDate() + n)
  return toKey(d)
}

export function diffDays(a: string, b: string): number {
  return Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86400000)
}

/** The logical date for a moment in time (4 AM boundary). */
export function logicalKey(d: Date = now()): string {
  const shifted = new Date(d)
  shifted.setHours(shifted.getHours() - DAY_START_HOUR)
  return toKey(shifted)
}

export function parseTime(hhmm: string): { h: number; m: number } {
  const [h, m] = (hhmm || '0:0').split(':').map(Number)
  return { h: h || 0, m: m || 0 }
}

export function formatTime(hhmm: string): string {
  const { h, m } = parseTime(hhmm)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

export function formatHour(h: number): string {
  return formatTime(`${h}:00`)
}

/** Is the evening brain-dump window open? It runs from `opensAt` until 4 AM. */
export function isCaptureOpen(opensAt: string, d: Date = now()): boolean {
  const { h, m } = parseTime(opensAt)
  const mins = d.getHours() * 60 + d.getMinutes()
  return mins >= h * 60 + m || d.getHours() < DAY_START_HOUR
}

export function minutesUntil(hhmm: string, d: Date = now()): number {
  const { h, m } = parseTime(hhmm)
  const target = h * 60 + m
  const cur = d.getHours() * 60 + d.getMinutes()
  return target >= cur ? target - cur : target + 1440 - cur
}

export function formatMinutes(mins: number): string {
  const m = Math.max(0, Math.round(mins))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h}h ${r}m` : `${h}h`
}

export function weekdayShort(key: string): string {
  return fromKey(key).toLocaleDateString('en-US', { weekday: 'short' })
}

export function prettyDate(key: string): string {
  return fromKey(key).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

/** Monday of the week containing `key`. */
export function weekStart(key: string): string {
  const d = fromKey(key)
  const dow = (d.getDay() + 6) % 7
  return addDays(key, -dow)
}

export function partOfDay(d: Date = now()): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = d.getHours()
  if (h >= DAY_START_HOUR && h < 12) return 'morning'
  if (h >= 12 && h < 17) return 'afternoon'
  if (h >= 17 && h < 22) return 'evening'
  return 'night'
}
