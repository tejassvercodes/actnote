import { useState } from 'react'
import { actions, type AppState, type DayRecord } from '../lib/store'
import { formatTime } from '../lib/dates'
import { haptic, isNative, requestNotifications } from '../lib/native'
import { Btn, Icon, useBackClose } from './ui'
import { env } from '../config/env'
import { PriorityQuiz } from './PriorityQuiz'

// ─── Sealed message ───────────────────────────────────────────────────────────

export function sealTime(day: DayRecord): string {
  return new Date(day.plannedAt ?? Date.now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/**
 * The morning hook. Last night's plan arrives sealed: the user has to open it
 * to find out what they told themselves, and sees the one thing that matters most.
 */
export function SealedMessage({ day, streak, onBreak, onClose }: { day: DayRecord; streak: number; onBreak: () => void; onClose: () => void }) {
  const [opened, setOpened] = useState(false)
  useBackClose(() => opened && onClose())

  const open = day.tasks.filter((t) => !t.done)
  const one = open.find((t) => t.id === day.oneThingId) ?? open.find((t) => t.priority === 'high') ?? open[0]
  const others = open.length - 1
  const fallback = day.thought ? (day.thought.length > 140 ? day.thought.slice(0, 140).trimEnd() + '…' : day.thought) : null
  const words = day.quote || fallback
  const time = sealTime(day)

  const breakSeal = () => {
    haptic('success')
    setOpened(true)
    onBreak()
  }

  return (
    <div data-theme="night" className="night-sky scroll-area absolute inset-0 z-40 px-7" style={{ paddingTop: 'calc(2.25rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))' }}>
      {!opened ? (
        <div className="flex min-h-full flex-col items-center text-center">
          <div className="flex w-full justify-end">{streak > 0 && <span className="rounded-full glass-lite px-3 py-1.5 font-display text-sm font-bold text-ink">🔥 {streak}</span>}</div>

          <div className="flex flex-1 flex-col items-center justify-center py-6">
            <button onClick={breakSeal} aria-label="Open last night’s message" className="press relative mb-9" style={{ animation: 'floatMoon 5s ease-in-out infinite' }}>
              <svg viewBox="0 0 220 160" width={220} height={160} aria-hidden="true">
                <rect x="6" y="14" width="208" height="136" rx="16" fill="#1c2a63" stroke="rgba(245,200,66,0.45)" strokeWidth="2" />
                <path d="M10 22 L110 96 L210 22" fill="none" stroke="rgba(245,200,66,0.45)" strokeWidth="2" strokeLinejoin="round" />
                <path d="M10 144 L78 84 M210 144 L142 84" fill="none" stroke="rgba(245,200,66,0.2)" strokeWidth="2" />
                <circle cx="110" cy="96" r="27" fill="#f5c842" />
                <circle cx="110" cy="96" r="27" fill="none" stroke="#fff3c4" strokeOpacity="0.5" strokeWidth="2" />
                <path d="M118 82 A16 16 0 1 0 124 106 A12.5 12.5 0 0 1 118 82Z" fill="#0d1b3e" />
              </svg>
              <span className="absolute left-1/2 top-[60%] h-[54px] w-[54px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ animation: 'softPulse 2.4s ease-in-out infinite' }} />
            </button>

            <p className="font-display text-[12px] font-bold uppercase tracking-[0.14em] text-accent">From you · sealed at {time}</p>
            <h1 className="mt-3 max-w-[320px] font-display text-[30px] font-extrabold leading-[1.12] tracking-tight text-ink">You told yourself something important.</h1>
            <p className="mt-3 max-w-[290px] text-[15px] leading-relaxed text-dim">You’ve probably forgotten it by now. That’s exactly why it’s here.</p>
          </div>

          <Btn full size="lg" onClick={breakSeal}>
            Break the seal
          </Btn>
        </div>
      ) : (
        <div className="anim-screen flex min-h-full flex-col">
          <p className="font-display text-[12px] font-bold uppercase tracking-[0.14em] text-accent">Last night · {time}</p>

          {words && (
            <blockquote className="mt-4 border-l-[3px] border-accent pl-4">
              <p className="whitespace-pre-line font-display text-[24px] font-semibold italic leading-snug text-ink">“{words}”</p>
              <footer className="mt-2 text-[13px] text-dim">— you</footer>
            </blockquote>
          )}

          {day.noteToSelf && (
            <div className="mt-5 rounded-3xl glass-lite p-4">
              <p className="mb-1 font-display text-[11px] font-bold uppercase tracking-[0.12em] text-dim">P.S. you added</p>
              <p className="text-[15px] leading-relaxed text-ink">{day.noteToSelf}</p>
            </div>
          )}

          {one && (
            <div className="mt-6 gloss rounded-3xl bg-accent p-5 text-on-accent">
              <p className="font-display text-[11px] font-bold uppercase tracking-[0.12em] opacity-75">So today, one thing</p>
              <p className="mt-1 font-display text-[22px] font-bold leading-snug">{one.text}</p>
              {one.note && <p className="mt-1.5 text-[13.5px] leading-snug opacity-80">{one.note}</p>}
            </div>
          )}

          {others > 0 && (
            <p className="mt-3 text-center text-[13px] text-dim">
              Plus {others} more on today’s list.
            </p>
          )}

          <div className="mt-auto pt-8">
            <Btn full size="lg" onClick={onClose}>
              Got it — show my day
            </Btn>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Onboarding ───────────────────────────────────────────────────────────────

export function Onboarding({ state }: { state: AppState }) {
  const [step, setStep] = useState(0)
  const s = state.settings
  const slides = [
    { icon: 'moon', title: 'Empty your head at night', body: 'Before bed, say or type everything on your mind. ActNote turns the mess into a short, realistic plan for tomorrow — and sets your worries aside.' },
    { icon: 'sun', title: 'Wake up to a message from yourself', body: 'By morning you’ll have forgotten what felt so important. ActNote seals it overnight and hands you one thing to do, in your own words.' },
    { icon: 'lock', title: 'Days are for doing', body: `Brain dumps stay locked until ${formatTime(s.captureOpensAt)} so you don’t spend the morning re-planning. You can always add a task by hand or park a thought for tonight.` },
  ]
  // Steps: the intro slides, then the five priority questions, then reminders.
  const quizStep = slides.length
  const last = step === slides.length + 1

  const finish = async (withReminders: boolean) => {
    if (!withReminders) actions.updateSettings({reminderOn:false,morningOn:false,middayNudge:false})
    if (withReminders && isNative) {
      const ok = await requestNotifications()
      if (!ok) actions.updateSettings({ reminderOn: false, morningOn: false, middayNudge: false })
    }
    actions.completeOnboarding()
  }

  return (
    <div data-theme="night" className="night-sky scroll-area absolute inset-0 z-[80] flex flex-col px-5" style={{ paddingTop: 'calc(3rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))' }}>
      {step !== quizStep && (
        <div className="flex gap-1.5">
          {[0, 1, 2, 3, 4].map((n) => (
            <span key={n} className={`h-1 flex-1 rounded-full transition-colors ${n <= step ? 'bg-accent' : 'bg-white/15'}`} />
          ))}
        </div>
      )}

      {step === quizStep ? (
        <PriorityQuiz
          initial={s.profile}
          onDone={(profile) => {
            actions.updateSettings({ profile })
            setStep(step + 1)
          }}
          onSkip={() => {
            actions.updateSettings({ profileAsked: true })
            setStep(step + 1)
          }}
        />
      ) : !last ? (
        <div key={step} className="anim-screen flex flex-1 flex-col justify-center">
          <span className="mb-8 flex h-24 w-24 items-center justify-center rounded-full glass-lite text-accent" style={{ animation: 'softPulse 3s ease-in-out infinite' }}>
            <Icon name={slides[step].icon} size={42} fill={slides[step].icon === 'moon'} />
          </span>
          <h1 className="font-display text-[34px] font-extrabold leading-[1.08] tracking-tight text-ink">{slides[step].title}</h1>
          <p className="mt-4 text-[16px] leading-relaxed text-dim">{slides[step].body}</p>
        </div>
      ) : (
        <div className="anim-screen flex flex-1 flex-col justify-center">
          <h1 className="font-display text-[34px] font-extrabold leading-[1.08] tracking-tight text-ink">Make it a ritual</h1>
          <p className="mb-7 mt-4 text-[16px] leading-relaxed text-dim">Two small nudges a day is all it takes. Pick times that fit your life.</p>
          {[
            { label: 'Night reminder', sub: 'Time to empty your head', value: s.reminderTime, key: 'reminderTime' as const },
            { label: 'Morning mission', sub: 'Your plan, delivered', value: s.morningTime, key: 'morningTime' as const },
          ].map((r) => (
            <label key={r.key} className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-3xl glass-lite px-5 py-4">
              <span>
                <span className="block font-display text-[16px] font-bold text-ink">{r.label}</span>
                <span className="block text-[13px] text-dim">{r.sub}</span>
              </span>
              <input type="time" value={r.value} onChange={(e) => e.target.value && actions.updateSettings({ [r.key]: e.target.value })} className="rounded-xl border border-line bg-surface-alt px-3 py-2 text-[15px] text-ink outline-none focus:border-accent" />
            </label>
          ))}
        </div>
      )}

      {step === quizStep ? null : !last ? (
        <div className="flex items-center gap-3">
          <button onClick={() => setStep(quizStep)} className="press px-3 py-3 text-[14px] font-semibold text-dim">
            Skip
          </button>
          <Btn size="lg" className="flex-1" onClick={() => setStep(step + 1)}>
            Next <Icon name="arrow" size={18} />
          </Btn>
        </div>
      ) : (
        <div>
          <div className="mb-4 text-center text-[12.5px] leading-relaxed text-dim">
            <label className="mb-3 flex items-center gap-3 text-base text-ink"><input type="checkbox" checked={s.aiEnabled} onChange={e=>actions.updateSettings({aiEnabled:e.target.checked})}/> Use AI planning and Whisper</label>
            With AI on, Whisper sends each optional voice clip to Groq when recording stops. Generate sends your dump and plan context. Progress can request coaching using recent task names and counts. We save plans on this phone. Recordings awaiting retry and raw voice drafts stay in memory while you edit. You can turn AI off in Settings.{' '}
            {env.privacyUrl && (
              <a href={env.privacyUrl} target="_blank" rel="noreferrer" className="text-accent underline">
                Privacy policy
              </a>
            )}
          </div>
          <Btn full size="lg" onClick={() => finish(true)}>
            {isNative ? 'Turn on reminders & start' : 'Start'}
          </Btn>
          {isNative && (
            <button onClick={() => finish(false)} className="press mt-2 w-full py-3 text-[14px] font-semibold text-dim">
              Not now
            </button>
          )}
        </div>
      )}
    </div>
  )
}
