import { useState } from 'react'
import { QUESTION_ORDER, QUESTIONS, type Choice, type PriorityProfile, type QuestionKey } from '../lib/profile'
import { haptic } from '../lib/native'
import { Btn, Icon } from './ui'

type Answers = Partial<Omit<PriorityProfile, 'updatedAt'>>

/**
 * The five "what matters to you" questions, one per screen, tap to answer.
 * Single-choice questions move on by themselves; the "pick up to 3" question
 * ranks areas in the order they are tapped.
 */
export function PriorityQuiz({ initial, onDone, onSkip, skipLabel = 'Skip for now' }: { initial?: PriorityProfile; onDone: (p: PriorityProfile) => void; onSkip?: () => void; skipLabel?: string }) {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Answers>(() => (initial ? { ...initial } : {}))
  const key: QuestionKey = QUESTION_ORDER[step]
  const q = QUESTIONS[key]
  const last = step === QUESTION_ORDER.length - 1

  const finish = (a: Answers) => onDone({ ...(a as Required<Answers>), updatedAt: Date.now() })

  const pick = (value: string | number) => {
    haptic()
    const next = { ...answers, [key]: value } as Answers
    setAnswers(next)
    // Give the tap a beat to show before moving on.
    setTimeout(() => (last ? finish(next) : setStep((s) => s + 1)), 180)
  }

  const toggleArea = (value: string) => {
    haptic()
    const current = answers.focus ?? []
    const focus = current.includes(value as never) ? current.filter((x) => x !== value) : current.length < 3 ? [...current, value as never] : current
    setAnswers({ ...answers, focus })
  }

  const isFocus = key === 'focus'
  const chosen = (value: string | number) => (isFocus ? (answers.focus ?? []).indexOf(value as never) : answers[key] === value ? 0 : -1)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-5 flex items-center gap-3">
        {step > 0 ? (
          <button onClick={() => setStep(step - 1)} aria-label="Previous question" className="press -ml-2 p-2 text-dim">
            <Icon name="arrow" size={20} className="rotate-180" />
          </button>
        ) : (
          <span className="w-2" />
        )}
        <div className="flex flex-1 gap-1.5" aria-label={`Question ${step + 1} of ${QUESTION_ORDER.length}`}>
          {QUESTION_ORDER.map((k, i) => (
            <span key={k} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? 'bg-accent' : 'bg-white/15'}`} />
          ))}
        </div>
        {onSkip && (
          <button onClick={onSkip} className="press -mr-1 px-1 py-2 text-[13px] font-semibold text-dim">
            {skipLabel}
          </button>
        )}
      </div>

      <div key={key} className="anim-screen flex min-h-0 flex-1 flex-col">
        <p className="font-display text-[12px] font-bold uppercase tracking-[0.12em] text-accent">
          {step + 1} of {QUESTION_ORDER.length}
        </p>
        <h2 className="mt-1.5 font-display text-[26px] font-extrabold leading-[1.12] tracking-tight text-ink">{q.title}</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-dim">{q.hint}</p>

        <div className={`scroll-area mt-5 min-h-0 flex-1 ${isFocus ? 'grid grid-cols-2 content-start gap-2.5' : 'flex flex-col gap-2.5'}`}>
          {(q.choices as readonly Choice<string | number>[]).map((c) => {
            const rank = chosen(c.value)
            const on = rank >= 0
            return (
              <button
                key={String(c.value)}
                onClick={() => (isFocus ? toggleArea(String(c.value)) : pick(c.value))}
                aria-pressed={on}
                className={`press relative flex items-center gap-3 rounded-2xl border px-4 text-left transition-colors ${isFocus ? 'min-h-[64px] py-3' : 'min-h-[60px] py-3.5'} ${on ? 'border-accent bg-accent-soft' : 'glass-lite border-transparent'}`}
              >
                <span className="text-[22px] leading-none" aria-hidden="true">
                  {c.emoji}
                </span>
                <span className={`min-w-0 flex-1 leading-snug ${isFocus ? 'text-[13.5px]' : 'text-[15px]'} ${on ? 'font-semibold text-ink' : 'text-ink'}`}>{c.label}</span>
                {isFocus && on && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-display text-[12px] font-extrabold text-on-accent">{rank + 1}</span>}
              </button>
            )
          })}
        </div>

        {isFocus && (
          <Btn size="lg" full className="mt-4 shrink-0" disabled={!(answers.focus ?? []).length} onClick={() => setStep(step + 1)}>
            {(answers.focus ?? []).length ? 'Next' : 'Pick at least one'} <Icon name="arrow" size={18} />
          </Btn>
        )}
      </div>
    </div>
  )
}
