import { env } from './config/env'
import { useEffect, useMemo, useState } from 'react'
import { actions, rollover, useAppState } from './lib/store'
import { computeInsights } from './lib/insights'
import { addDays, isCaptureOpen, logicalKey, now } from './lib/dates'
import { useClock } from './lib/useClock'
import { refreshPlanPanel, syncPlanPanel } from './lib/planPanel'
import { onAppResume, onBackButton, onNotificationTap, syncNotifications } from './lib/native'
import { Icon, Toasts, closeTopOverlay } from './components/ui'
import { Onboarding, SealedMessage } from './components/Overlays'
import { PriorityQuiz } from './components/PriorityQuiz'
import { profileSummary } from './lib/profile'
import NightScreen, { isNightLocked } from './screens/Night'
import TodayScreen from './screens/Today'
import ProgressScreen from './screens/Progress'
import SettingsScreen from './screens/Settings'

type Screen = 'night' | 'today' | 'progress' | 'settings'

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return dark
}

const TABS: { id: Screen; label: string; icon: string }[] = [
  { id: 'night', label: 'Night', icon: 'moon' },
  { id: 'today', label: 'Today', icon: 'sun' },
  { id: 'progress', label: 'Progress', icon: 'chart' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
]

export function quizDue(settings: {profileAsked?:boolean, quizAfter?:number}, time:number) {
  return settings.quizAfter ? time >= settings.quizAfter : !settings.profileAsked
}

export default function App() {
  const state = useAppState()
  const time = useClock()
  const today = logicalKey(time)
  const systemDark = useSystemDark()

  // Open on whatever matters right now: tonight's dump in the evening, the mission otherwise.
  const [screen, setScreen] = useState<Screen>(() => {
    const t = now()
    const key = logicalKey(t)
    const eveningDue = isCaptureOpen(state.settings.captureOpensAt, t) && !state.days[addDays(key, 1)]?.plannedAt
    return eveningDue ? 'night' : 'today'
  })
  const [addOpen, setAddOpen] = useState(false)
  // With the daytime lock off, the Today tab can also show tomorrow's list.
  const [tomorrowView, setTomorrowView] = useState(false)

  const insights = useMemo(() => computeInsights(state, today), [state.days,state.frozenDates,state.freezes,today])
  const nightLocked = isNightLocked(state, time)

  const dayTheme = state.settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : state.settings.theme
  const theme = screen === 'night' ? 'night' : dayTheme

  // ── Housekeeping ──

  useEffect(() => {
    rollover()
    setTomorrowView(false)
  }, [today])

  useEffect(() => {
    void syncNotifications(state)
  }, [state.days, state.settings, state.onboarded, today])

  useEffect(() => {
    const color = { night: '#0b1533', dark: '#0f172a', light: '#f7f4ee' }[theme]
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
    document.body.style.background = color
  }, [theme])

  useEffect(() => {
    syncPlanPanel(state)
  }, [state.days[today], state.days[addDays(today, 1)], today, state.onboarded, state.settings.planPanel])

  useEffect(() => onAppResume(refreshPlanPanel), [])

  useEffect(() => onNotificationTap(s => { setAddOpen(false); setTomorrowView(false); setScreen(s === 'night' ? 'night' : 'today') }), [])

  useEffect(
    () =>
      onBackButton(() => {
        if (closeTopOverlay()) return true
        if (screen !== 'today') {
          setScreen('today')
          return true
        }
        return false
      }),
    [screen],
  )

  // ── Sealed message from last night ──

  const todayRecord = state.days[today]
  const [readingSeal, setReadingSeal] = useState(false)
  const sealed = !!todayRecord?.plannedAt && !todayRecord.openedAt && todayRecord.tasks.some((t) => !t.done)
  const showSeal = state.onboarded && !!todayRecord && (sealed || readingSeal)

  const closeSeal = () => {
    setReadingSeal(false)
    setScreen('today')
  }

  const go = (s: Screen) => {
    setAddOpen(false)
    setScreen(s)
  }

  return (
    <div data-theme={theme} className="flex h-full w-full justify-center bg-bg transition-colors duration-300">
      <div className="ambient relative flex h-full w-full max-w-[480px] flex-col overflow-hidden" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <Toasts />

        <main className={`relative flex min-h-0 flex-1 flex-col ${showSeal ? 'invisible' : ''}`}>
          {screen === 'night' && (
            <NightScreen
              state={state}
              time={time}
              streak={insights.streak}
              onAddManual={() => {
                setScreen('today')
                setAddOpen(true)
              }}
              onOpenProgress={() => go('progress')}
              onGoToday={(tomorrow) => {
                setTomorrowView(tomorrow)
                go('today')
              }}
            />
          )}
          {screen === 'today' && <TodayScreen state={state} time={time} streak={insights.streak} addOpen={addOpen} setAddOpen={setAddOpen} tomorrow={tomorrowView} setTomorrow={setTomorrowView} onNavigate={go} />}
          {screen === 'progress' && <ProgressScreen state={state} insights={insights} today={today} />}
          {screen === 'settings' && <SettingsScreen state={state} />}
        </main>

        <nav aria-label="Main" className="glass-thick absolute inset-x-3 z-30 flex items-stretch justify-around gap-1 rounded-[30px] p-1.5" style={{ bottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))' }}>
          {TABS.map((tab) => {
            const active = screen === tab.id
            const locked = tab.id === 'night' && nightLocked
            return (
              <button key={tab.id} onClick={() => go(tab.id)} aria-current={active ? 'page' : undefined} className={`press relative flex min-h-[54px] flex-1 flex-col items-center justify-center gap-1 rounded-[24px] ${active ? 'glass-lite text-accent' : 'border border-transparent text-dim'}`}>
                <span className="relative">
                  <Icon name={tab.icon} size={23} fill={tab.id === 'night' && active} />
                  {locked && (
                    <span className="absolute -right-3 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full text-dim">
                      <Icon name="lock" size={11} />
                    </span>
                  )}
                </span>
                <span className={`text-[10.5px] tracking-wide ${active ? 'font-bold' : 'font-medium'}`}>{tab.label}</span>
              </button>
            )
          })}
        </nav>

        {showSeal && todayRecord && (
          <SealedMessage
            day={todayRecord}
            streak={insights.streak}
            onBreak={() => {
              setReadingSeal(true)
              actions.openSeal(today)
            }}
            onClose={closeSeal}
          />
        )}

        {!state.onboarded && <Onboarding state={state} />}

        {/* People who onboarded before the priority questions existed are asked once. */}
        {state.onboarded && !showSeal && !state.settings.profile && quizDue(state.settings,time.getTime()) && (
          <div data-theme="night" className="night-sky absolute inset-0 z-[80] flex flex-col px-7" style={{ paddingTop: 'calc(2.5rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
            <p className="mb-4 text-[14px] leading-relaxed text-dim">New: ActNote can rank your tasks by what matters to you. Four quick taps.</p>
            <PriorityQuiz onDone={(profile) => actions.updateSettings({ profile })} onSkip={() => actions.updateSettings({ profileAsked: true, quizAfter: Date.now() + env.quizSnoozeMs })} skipLabel="Ask in a week" />
          </div>
        )}

        {/* A fresh start each month: priorities change with exams, launches and festivals. */}
        {state.onboarded && !showSeal && state.settings.profile && Date.now() - state.settings.profile.updatedAt > env.profileReviewMs && (
          <div data-theme="night" className="night-sky absolute inset-0 z-[80] flex flex-col px-7" style={{ paddingTop: 'calc(2.5rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
            <p className="mb-4 text-[14px] leading-relaxed text-dim">A new month. Still focusing on {profileSummary(state.settings.profile)}? Change anything, or keep your answers.</p>
            <PriorityQuiz initial={state.settings.profile} onDone={(profile) => actions.updateSettings({ profile })} onSkip={() => actions.updateSettings({ profile: { ...state.settings.profile!, updatedAt: Date.now() } })} skipLabel="Keep them" />
          </div>
        )}
      </div>
    </div>
  )
}
