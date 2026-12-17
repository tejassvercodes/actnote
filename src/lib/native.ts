import { env } from '../config/env'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import type { AppState } from './store'
import { computeStreak } from './insights'
import { addDays, logicalKey, now, parseTime, toKey } from './dates'

export const isNative = Capacitor.isNativePlatform()

// ─── Haptics ──────────────────────────────────────────────────────────────────

export function haptic(kind: 'tap' | 'success' = 'tap') {
  if (!isNative) return
  const p = kind === 'success' ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: ImpactStyle.Light })
  p.catch(() => {})
}

// ─── Android back button ──────────────────────────────────────────────────────

export function onBackButton(handler: () => boolean): () => void {
  if (!isNative) return () => {}
  const sub = CapApp.addListener('backButton', () => {
    if (!handler()) CapApp.exitApp()
  })
  return () => {
    sub.then((s) => s.remove()).catch(() => {})
  }
}

export function onAppResume(handler: () => void): () => void {
  const onVisible = () => document.visibilityState === 'visible' && handler()
  document.addEventListener('visibilitychange', onVisible)
  return () => document.removeEventListener('visibilitychange', onVisible)
}

// ─── Notifications ────────────────────────────────────────────────────────────

const CHANNEL = 'actnote-private-v2'
// Every notification is scheduled with isExactNotification: false. The plugin's default
// (true) sends the user to Android's "Alarms & reminders" settings on each schedule call.

export async function notificationsAllowed(): Promise<boolean> {
  if (!isNative) return false
  try {
    return (await LocalNotifications.checkPermissions()).display === 'granted'
  } catch {
    return false
  }
}

export async function requestNotifications(): Promise<boolean> {
  if (!isNative) return false
  try {
    return (await LocalNotifications.requestPermissions()).display === 'granted'
  } catch {
    return false
  }
}

interface PanelPlugin {
  show(payload: import('./planPanel').PlanPanelPayload): Promise<void>
  hide(): Promise<void>
  stageNext(next: ReturnType<typeof import('./planPanel').nextPanel>): Promise<void>
  addListener(event: 'openToday', handler: () => void): Promise<PluginListenerHandle>
}

export const planPanelPlugin = !import.meta.env.DEV && Capacitor.getPlatform() === 'android'
  ? registerPlugin<PanelPlugin>('PlanPanel')
  : null

export function onNotificationTap(handler: (screen: string) => void): () => void {
  if (!isNative) return () => {}
  const panelTap = planPanelPlugin?.addListener('openToday', () => handler('today'))
  const sub = LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const screen = event.notification.extra?.screen
    if (typeof screen === 'string') handler(screen)
  })
  return () => {
    sub.then((s) => s.remove()).catch(() => {})
    panelTap?.then((s) => s.remove()).catch(() => {})
  }
}

const NIGHT_PROMPTS = [
  'Two minutes now saves twenty tomorrow morning. Empty your head.',
  'What’s still on your mind? Put it down and sleep lighter.',
  'Tomorrow goes better when it’s decided tonight.',
  'One quick brain dump and tomorrow is planned.',
  'What would make tomorrow a win? Tell ActNote.',
  'Don’t carry it to bed. Dump it here.',
  'Your future self is asking for a plan.',
]

function at(dayOffset: number, hhmm: string): Date {
  const { h, m } = parseTime(hhmm)
  const d = now()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(h, m, 0, 0)
  // Convert from the (possibly dev-shifted) app clock back to real time.
  return new Date(d.getTime() - (now().getTime() - Date.now()))
}

export function buildSchedule(state: AppState): LocalNotificationSchema[] {
  if (!state.onboarded) return []
  const s = state.settings
  const out: LocalNotificationSchema[] = []
  const today = logicalKey()
  const streak = computeStreak(state, today)
  const calToday = toKey(now())
  const push = (id: number, when: Date, title: string, body: string, screen: string) => {
    if (when.getTime() <= Date.now() + env.reminders.minimumLeadMs) return
    out.push({ id, title, body, channelId: CHANNEL, schedule: { at: when, allowWhileIdle: true }, isExactNotification: false, extra: { screen } })
  }

  for (let i = 0; i < env.reminders.days; i++) {
    const calKey = addDays(calToday, i)
    const day = state.days[calKey]
    const nextDay = state.days[addDays(calKey, 1)]

    const open = day?.tasks.filter((t) => !t.done) ?? []
    const isSealed = !!day?.plannedAt && !day.openedAt && open.length > 0
    const one = open.find((t) => t.id === day?.oneThingId)
    const saidAt = day?.plannedAt ? new Date(day.plannedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''

    // Morning: a sealed message never says what is inside. Opening the app is the only way to find out.
    if (s.morningOn && isSealed) {
      push(200 + i, at(i, s.morningTime), `You told yourself something important at ${saidAt}`, 'You’ve probably forgotten it. Tap to open the message from last night’s you.', 'today')
    } else if (s.morningOn && open.length > 0) {
      push(200 + i, at(i, s.morningTime), '☀️ Today’s list is waiting', `${open.length} thing${open.length === 1 ? '' : 's'} to do. Start with the first one.`, 'today')
    }

    // Midday: a nudge while there is still time to finish.
    if (s.middayNudge && isSealed) {
      push(300 + i, at(i, env.reminders.midday), 'Last night’s message is still sealed', `You left yourself a note at ${saidAt} and haven’t opened it yet.`, 'today')
    } else if (s.middayNudge && one) {
      push(300 + i, at(i, env.reminders.midday), 'Your one thing is still open', 'Open ActNote when you’re ready to start.', 'today')
    } else if (s.middayNudge && open.length > 0) {
      push(300 + i, at(i, env.reminders.midday), 'Halfway through the day', `${open.length} task${open.length === 1 ? '' : 's'} still open. Starting one of them counts.`, 'today')
    }

    // Night: skip tonight if tomorrow is already planned.
    if (s.reminderOn && !nextDay?.plannedAt) {
      const title = i === 0 && streak >= 2 ? `🔥 Keep your ${streak}-day streak` : '🌙 Time to empty your head'
      // If today's one thing slipped, say so: it is the best reason to plan tonight.
      const body = i === 0 && one ? 'Review your day and plan tomorrow in ActNote.' : NIGHT_PROMPTS[(new Date(calKey).getDate() + i) % NIGHT_PROMPTS.length]
      push(100 + i, at(i, s.reminderTime), title, body, 'night')
    }
  }

  // If a whole week goes by without opening the app, one last gentle call back.
  if (s.reminderOn) push(500, at(env.reminders.returnDay, s.reminderTime), '🌙 Your head’s been carrying a lot', 'It’s been a while. Two minutes tonight and tomorrow is already planned.', 'night')
  return out
}

let scheduling = Promise.resolve()
let latest = 0
export function syncNotifications(state: AppState) {
  if (!isNative) return
  const version = ++latest
  scheduling = scheduling.then(async () => {
    if (version !== latest) return
    const next = buildSchedule(state)
    const allowed = await notificationsAllowed()
    const {notifications} = await LocalNotifications.getPending()
    if (allowed && next.length) {
      await LocalNotifications.createChannel({id:CHANNEL,name:'Private reminders',description:'Night, morning and midday reminders',importance:4,visibility:0})
      // Stable IDs replace old schedules. Remove obsolete ones only after success.
      await LocalNotifications.schedule({notifications:next})
    }
    const obsolete = notifications.filter(old=>!allowed || !next.some(n=>n.id===old.id))
    if (obsolete.length) await LocalNotifications.cancel({notifications:obsolete.map(({id})=>({id}))})
  }).catch(()=>{
    window.dispatchEvent(new CustomEvent('nn-toast',{detail:{message:'Reminders could not be updated. Check notification settings.',type:'warning'}}))
  })
  return scheduling
}
