import { useState } from 'react'
import { QUESTION_ORDER, QUESTIONS, type PriorityProfile, type Question, type QuestionKey } from '../lib/profile'
import { haptic } from '../lib/native'
import { Btn, Icon } from './ui'

type Answers = Partial<Omit<PriorityProfile, 'updatedAt'>>

/**
 * The four "what matters to you" questions, one per screen, tap to answer.
 * Single-choice questions move on by themselves; "pick up to N" questions rank
 * answers in the order they are tapped, and move on when the last slot is filled.
 */
export function PriorityQuiz({ initial, onDone, onSkip, skipLabel = 'Skip for now' }: { initial?: PriorityProfile; onDone: (p: PriorityProfile) => void; onSkip?: () => void; skipLabel?: string }) {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Answers>(() => (initial ? { ...initial } : {}))
  const key: QuestionKey = QUESTION_ORDER[step]
  const q = QUESTIONS[key] as Question<string | number>
  const last = step === QUESTION_ORDER.length - 1
  const multi = q.pickUpTo ?? 0
  const picked = (multi ? ((answers[key] as unknown[]) ?? []) : []) as (string | number)[]

  const next = (a: Answers) => {
    if (last) onDone({ ...(a as Required<Answers>), updatedAt: Date.now() })
    else setStep((s) => s + 1)
  }

  const pick = (value: string | number) => {
    haptic()
    const updated = { ...answers, [key]: value } as Answers
    setAnswers(updated)
    // Give the tap a beat to show before moving on.
    setTimeout(() => next(updated), 180)
  }

  const toggle = (value: string | number) => {
    haptic()
    const list = picked.includes(value) ? picked.filter((x) => x !== value) : picked.length < multi ? [...picked, value] : picked
    const updated = { ...answers, [key]: list } as Answers
    setAnswers(updated)
    if (list.length === multi && !picked.includes(value)) setTimeout(() => next(updated), 260)
  }

  const rankOf = (value: string | number) => (multi ? picked.indexOf(value) : answers[key] === value ? 0 : -1)
  const grid = q.choices.length > 6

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
        <h2 className="mt-1.5 font-display text-[25px] font-extrabold leading-[1.15] tracking-tight text-ink">{q.title}</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-dim">{q.hint}</p>

        <div className={`scroll-area mt-5 min-h-0 flex-1 ${grid ? 'grid grid-cols-2 content-start gap-2.5' : 'flex flex-col gap-2.5'}`}>
          {q.choices.map((c) => {
            const rank = rankOf(c.value)
            const on = rank >= 0
            return (
              <button
                key={String(c.value)}
                onClick={() => (multi ? toggle(c.value) : pick(c.value))}
                aria-pressed={on}
                className={`press relative flex items-center gap-3 rounded-2xl border px-4 text-left transition-colors ${grid ? 'min-h-[60px] py-3' : 'min-h-[58px] py-3.5'} ${on ? 'border-accent bg-accent-soft' : 'glass-lite border-transparent'}`}
              >
                <span className="text-[22px] leading-none" aria-hidden="true">
                  {c.emoji}
                </span>
                <span className={`min-w-0 flex-1 leading-snug ${grid ? 'text-[14px]' : 'text-[15px]'} text-ink ${on ? 'font-semibold' : ''}`}>{c.label}</span>
                {multi > 0 && on && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-display text-[12px] font-extrabold text-on-accent">{rank + 1}</span>}
              </button>
            )
          })}
        </div>

        {multi > 0 && (
          <Btn size="lg" full className="mt-4 shrink-0" disabled={!picked.length} onClick={() => next(answers)}>
            {picked.length ? 'Continue' : 'Pick at least one'} <Icon name="arrow" size={18} />
          </Btn>
        )}
      </div>
    </div>
  )
}
