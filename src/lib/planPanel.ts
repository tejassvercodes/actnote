import { env } from '../config/env'
import { addDays, DAY_START_HOUR, fromKey, logicalKey, now } from './dates'
import { planPanelPlugin } from './native'
import { AREA_LABEL } from './profile'
import { getState, type AppState } from './store'

export interface PlanPanelPayload {
  header: string
  sub: string
  bubbles: { emoji: string; done: boolean; high: boolean }[]
  more: number
  sealed: boolean
  // The exact count cannot be inferred from the six visible tasks.
  left: number
}

export function buildPlanPanel(state: AppState, time?: Date): PlanPanelPayload | null {
  const day = state.days[logicalKey(time)]
  if (!state.onboarded || !state.settings.planPanel || !day?.tasks.length) return null

  const open = day.tasks.filter(t => !t.done)
  const left = open.length
  if (day.plannedAt && !day.openedAt && left) {
    // Redact before crossing the bridge, including categories and priority cues.
    return {
      header: '🔒 Your plan is sealed · open ActNote to see it',
      sub: '', sealed: true, left, bubbles: [], more: 0,
    }
  }

  // Today groups open rows by section and preserves insertion order for completed rows.
  const ordered = [
    ...(['high', 'medium', 'low'] as const).flatMap(p => open.filter(t => t.priority === p)),
    ...day.tasks.filter(t => t.done),
  ]
  const main = open.find(t => t.id === day.oneThingId) ?? ordered[0]
  const limit = env.planPanel.bubbleLimit
  return {
    header: left ? main.text : 'All done today ✨',
    sub: left ? `${left} of ${ordered.length} left` : '',
    sealed: false,
    left,
    bubbles: ordered.slice(0, limit).map(t => ({
      emoji: t.done ? '' : (t.area && AREA_LABEL[t.area]?.emoji) || '•',
      done: t.done,
      high: !t.done && t.priority === 'high',
    })),
    more: Math.max(0, ordered.length - limit),
  }
}

// Android can suspend the WebView overnight. Stage only the next logical
// day, using calendar dates rather than assuming every day is 24 hours.
export function nextPanel(state: AppState, time = now()) {
  const today = logicalKey(time)
  const boundary = fromKey(addDays(today, 1))
  boundary.setHours(DAY_START_HOUR, 0, 0, 0)
  const end = fromKey(addDays(today, 2))
  end.setHours(DAY_START_HOUR, 0, 0, 0)
  const payload = buildPlanPanel(state, boundary)
  const enabled = state.onboarded && state.settings.planPanel && (state.days[today]?.tasks.length || payload)
  return enabled ? { at: boundary.getTime(), until: end.getTime(), payload } : { at: 0, until: 0, payload: null }
}

// Serialise bridge calls so an earlier update can never overtake a hide.
// A resume forces the current panel back even if Android dismissed it.
export function createPanelSync(plugin: NonNullable<typeof planPanelPlugin> | null) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last: string | undefined
  let staged: string | undefined
  let forced = false
  let serial = Promise.resolve()
  let revision = 0
  return (state: AppState, force = false) => {
    if (!plugin) return
    const payload = buildPlanPanel(state)
    const key = JSON.stringify(payload)
    const next = nextPanel(state)
    const nextKey = JSON.stringify(next)
    const request = ++revision
    forced ||= force
    clearTimeout(timer)
    const send = () => {
      serial = serial.then(async () => {
        if (request !== revision) return
        const refresh = forced
        forced = false
        if (refresh || key !== last) {
          if (payload) await plugin.show(payload)
          else await plugin.hide()
          last = key
        }
        if (refresh || staged !== nextKey) {
          await plugin.stageNext(next)
          staged = nextKey
        }
      }).catch(() => {
        last = undefined
        staged = undefined
      })
    }
    if (!payload || payload.sealed) send()
    else timer = setTimeout(send, env.planPanel.debounceMs)
  }
}

export const syncPlanPanel = createPanelSync(planPanelPlugin)
export function refreshPlanPanel() {
  syncPlanPanel(getState(), true)
}
