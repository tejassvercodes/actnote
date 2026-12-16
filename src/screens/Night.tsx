import { env } from '../config/env'
import { report } from '../services/diagnostics'
import { useEffect, useRef, useState } from 'react'
import { actions, dataGeneration, getState, toast, type AppState, type DayRecord } from '../lib/store'
import { DAY_START_HOUR, addDays, formatMinutes, formatTime, isCaptureOpen, logicalKey, minutesUntil, weekdayShort } from '../lib/dates'
import { generateMission, type Mission } from '../services/groqService'
import { buildPlanContext } from '../services/planContext'
import { VoiceSession } from '../services/voiceService'
import { type Clip, ClipRecorder, MAX_CLIP_MS, WARN_CLIP_MS, WhisperError, canRecord, transcribe, whisperUnavailable } from '../services/whisperService'
import { haptic } from '../lib/native'
import { ReportSuggestion, Btn, Dialog, Header, Icon, PRIORITY_META, StreakChip } from '../components/ui'
import { sealTime } from '../components/Overlays'

const PROMPTS = [
  'What’s still on your mind?',
  'What would make tomorrow a win?',
  'What have you been putting off?',
  'What can’t wait another day?',
  'Who do you need to get back to?',
  'What’s been nagging at you today?',
  'What would you regret not doing tomorrow?',
]

/** Where a brain dump made right now lands. */
export function captureTarget(state: AppState, time: Date) {
  const capturedOn = logicalKey(time)
  // An evening dump plans tomorrow, a daytime one plans today. With the daytime lock on,
  // tomorrow's plan is sealed until morning; with it off the tiles are visible straight away.
  const evening = time.getHours() < DAY_START_HOUR || isCaptureOpen(state.settings.captureOpensAt, time)
  return { capturedOn, target: evening ? addDays(capturedOn, 1) : capturedOn, evening, sealed: evening && state.settings.daytimeLock }
}

export function isNightLocked(state: AppState, time: Date): boolean {
  return state.settings.daytimeLock && !isCaptureOpen(state.settings.captureOpensAt, time)
}

// ─── Locked (daytime) ─────────────────────────────────────────────────────────

function LockedView({ state, time, onAddManual }: { state: AppState; time: Date; onAddManual: () => void }) {
  const [text, setText] = useState('')
  const mins = minutesUntil(state.settings.captureOpensAt, time)

  const park = () => {
    if (!text.trim()) return
    actions.park(text)
    setText('')
    haptic()
    toast('Parked for tonight', 'success')
  }

  return (
    <div className="flex min-h-full flex-col px-6 pb-1 pt-7">
      <Header icon="moon" />
      <div className="flex flex-1 flex-col items-center justify-center pb-4 text-center">
        <div className="relative mb-4 flex h-20 w-20 items-center justify-center rounded-full glass-lite text-accent" style={{ animation: 'softPulse 3.5s ease-in-out infinite' }}>
          <Icon name="lock" size={38} />
        </div>
        <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-ink">
          Brain dump opens at <span className="text-accent">{formatTime(state.settings.captureOpensAt)}</span>
        </h1>
        <p className="mt-2 font-display text-sm font-semibold text-accent">in {formatMinutes(mins)}</p>
        <p className="mt-3 max-w-[290px] text-[13.5px] leading-snug text-dim">{state.days[logicalKey(time)]?.tasks.some((t) => !t.done) ? 'Daytime is for doing, not re-planning. Your mission is already set — go work on it.' : 'Daytime is for doing, not re-planning. Add what you need by hand, and plan properly tonight.'}</p>
        <Btn className="mt-4" onClick={onAddManual}>
          <Icon name="plus" size={18} /> Add a task to today
        </Btn>
      </div>

      <div className="rounded-3xl glass-lite p-4">
        <p className="mb-1 font-display text-[15px] font-bold text-ink">Park a thought for tonight</p>
        <p className="mb-3 text-[12.5px] leading-relaxed text-dim">Something popped into your head? Leave it here — it’ll be waiting when your brain dump opens.</p>
        <div className="flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && park()} maxLength={160} placeholder="e.g. ask Priya about the slides" aria-label="Thought to park" className="min-w-0 flex-1 rounded-xl border border-line bg-surface-alt px-3.5 py-2.5 text-[14px] text-ink outline-none focus:border-accent" />
          <Btn size="sm" onClick={park} disabled={!text.trim()}>
            Park
          </Btn>
        </div>
        {state.parked.length > 0 && <ParkedList parked={state.parked} />}
      </div>
    </div>
  )
}

function ParkedList({ parked }: { parked: string[] }) {
  return (
    <ul className="mt-3 flex flex-col gap-1.5">
      {parked.map((p, i) => (
        <li key={`${i}-${p}`} className="flex items-center gap-2 rounded-xl bg-surface-alt px-3 py-2 text-[13px] text-ink">
          <span className="min-w-0 flex-1 break-words">{p}</span>
          <button onClick={() => actions.unpark(i)} aria-label={`Remove “${p}”`} className="press -mr-1 p-1 text-dim">
            <Icon name="x" size={15} />
          </button>
        </li>
      ))}
    </ul>
  )
}

// ─── Capture ──────────────────────────────────────────────────────────────────

function CaptureView({ state, time, merge, onCancelMerge, onGenerate }: { state: AppState; time: Date; merge: boolean; onCancelMerge: () => void; onGenerate: (thought: string, dictated: boolean) => void }) {
  const thought = state.draft
  const [voiceDraft,setVoiceDraft] = useState('')
  const [retryClip,setRetryClip] = useState<Clip | null>(null)
  /** The on-device recognizer is listening. */
  const [recording, setRecording] = useState(false)
  const [interim, setInterim] = useState('')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const voice = useRef<VoiceSession | null>(null)
  // Push-to-talk with Whisper: recording a clip, then writing it down.
  const [clipPhase, setClipPhase] = useState<'idle' | 'opening' | 'recording' | 'writing'>('idle')
  const [clipMs, setClipMs] = useState(0)
  const clip = useRef<ClipRecorder | null>(null)
  const clipTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  /** After Whisper fails, the next tap uses the on-device recognizer. */
  const useDevice = useRef(false)
  const mounted = useRef(true)
  const { evening, sealed } = captureTarget(state, time)
  const canSpeak = VoiceSession.isSupported() || canRecord()
  const voiceFirst = state.settings.inputMode === 'Voice' && canSpeak

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void voice.current?.stop()
      if (clipTimer.current) clearInterval(clipTimer.current)
      clip.current?.cancel()
      clip.current = null
    }
  }, [])

  useEffect(() => {
    if (!recording) return
    const timer = setTimeout(() => void voice.current?.stop(), MAX_CLIP_MS)
    return () => clearTimeout(timer)
  }, [recording])

  // Leaving the app mid-recording keeps what was said so far.
  useEffect(() => {
    const onHide = () => {
      if (!document.hidden) return
      if (recording) void voice.current?.stop()
      if (!clip.current) return
      if (clip.current.recording) void finishClip()
      else {
        clip.current.cancel()
        clip.current = null
        setClipPhase('idle')
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  })

  const append = (text: string) => {
    setVoiceDraft((prev) => (prev && !/\s$/.test(prev) ? `${prev} ${text}` : prev + text))
  }

  const startDevice = () => {
    if (!VoiceSession.isSupported()) {
      setVoiceError('Voice capture needs an internet connection here. Type your thoughts instead.')
      return
    }
    if (!voice.current) voice.current = new VoiceSession()
    haptic()
    setClipPhase('opening')
    void voice.current.start({
      onStart: () => {
        if (!mounted.current || document.hidden) { void voice.current?.stop(); return }
        setClipPhase('idle')
        setRecording(true)
      },
      onResult: (text, isFinal) => {
        if (isFinal) {
          if (text) append(text)
          setInterim('')
        } else setInterim(text)
      },
      onError: (msg) => setVoiceError(msg),
      onEnd: () => {
        setClipPhase('idle')
        setRecording(false)
        setInterim('')
      },
    })
  }

  const startClip = async () => {
    if (clip.current) return
    setClipPhase('opening')
    const rec = new ClipRecorder()
    clip.current = rec
    try {
      await voice.current?.stop()
      if (!mounted.current || clip.current !== rec) return
      await rec.start()
    } catch (e) {
      if (!mounted.current || clip.current !== rec) return
      clip.current = null
      setClipPhase('idle')
      if (e instanceof WhisperError && e.code === 'PERMISSION') {
        setVoiceError(e.message)
        return
      }
      toast(`Mic could not start (${e instanceof WhisperError ? e.code : 'START'}). Trying phone voice.`, 'warning')
      startDevice()
      return
    }
    if (!mounted.current || clip.current !== rec) {
      rec.cancel()
      return
    }
    haptic()
    setClipMs(0)
    setClipPhase('recording')
    clipTimer.current = setInterval(() => {
      const ms = rec.elapsedMs()
      setClipMs(ms)
      if (!rec.recording || ms >= MAX_CLIP_MS) void finishClip()
    }, 250)
  }

  const retryRecording = async () => {
    if (!retryClip || clipPhase !== 'idle') return
    setClipPhase('writing')
    try {
      const text = await transcribe(retryClip)
      if (!mounted.current) return
      if (text) { append(text); setRetryClip(null); useDevice.current=false }
      else toast('No speech detected. Try recording again.')
    } catch { toast('Could not transcribe. Check your connection and retry.', 'warning') }
    finally { if (mounted.current) setClipPhase('idle') }
  }

  const finishClip = async () => {
    const rec = clip.current
    if (!rec) return
    clip.current = null
    if (clipTimer.current) clearInterval(clipTimer.current)
    clipTimer.current = null
    haptic()
    setClipPhase('writing')
    try {
      const c = await rec.stop()
      if (!mounted.current) return
      if (!c) {
        toast('Speak for at least one second before stopping.')
        return
      }
      setRetryClip(c)
      let text: string
      try {
        text = await transcribe(c)
      } catch (e) {
        // A hiccup on the voice service: try the same recording once more, so nothing has to be said twice.
        if (!(e instanceof WhisperError) || !RETRY_CODES.has(e.code)) throw e
        await new Promise((r) => setTimeout(r, env.voice.retryMs))
        if (!mounted.current) return
        text = await transcribe(c)
      }
      if (!mounted.current) return
      setRetryClip(null)
      if (text) append(text)
      else toast('No speech detected. Try again closer to the mic.')
    } catch (e) {
      if (!mounted.current) return
      const code = e instanceof WhisperError ? e.code : 'STOP'
      const stage = ['STOP','EMPTY_CLIP','BAD_HEADER'].includes(code) ? 'Recording failed' : 'Transcription failed'
      useDevice.current = true
      toast(stage === 'Recording failed' ? 'Recording failed. Try phone speech recognition.' : 'Transcription failed. Retry this clip or use phone speech recognition.', 'warning')
    } finally {
      if (mounted.current) setClipPhase('idle')
    }
  }

  const toggleRecording = () => {
    if (clipPhase === 'writing' || clipPhase === 'opening') return
    if (clipPhase === 'recording') {
      void finishClip()
      return
    }
    if (recording) {
      voice.current?.stop()
      return
    }
    setVoiceError(null)
    if (state.settings.voiceEngine === 'whisper' && !useDevice.current) {
      const why = whisperUnavailable()
      if (!why) {
        void startClip()
        return
      }
      report('voice', why.code)
      // Only worth a word when the person can't see why: AI off and offline are their own doing.
      if (VoiceSession.isSupported()) toast(why.code === 'OFFLINE' ? 'You’re offline, so phone speech recognition is listening.' : why.code === 'NO_AI' ? 'AI is off, so phone speech recognition is listening.' : 'Phone speech recognition is listening.')
    }
    useDevice.current = false
    startDevice()
  }

  const clipClock = `${Math.floor(clipMs / 60000)}:${String(Math.floor((clipMs % 60000) / 1000)).padStart(2, '0')}`
  const clipNearEnd = clipPhase === 'recording' && clipMs >= WARN_CLIP_MS
  const busy = recording || clipPhase !== 'idle'
  const status = clipPhase === 'opening' ? 'Opening microphone…' : clipPhase === 'recording' ? `${clipClock} · tap to finish` : clipPhase === 'writing' ? 'Writing it down…' : recording ? 'Listening… tap to finish' : 'Tap to speak'

  const full = [...state.parked, thought.trim(), voiceDraft.trim()].filter(Boolean).join('\n')
  const canGenerate = full.trim().length >= 3
  const prompt = PROMPTS[time.getDate() % PROMPTS.length]

  const mic = (big: boolean) => {
    const red = clipPhase === 'recording'
    const writing = clipPhase === 'writing' || clipPhase === 'opening'
    return (
      <button onClick={toggleRecording} disabled={writing} aria-label={writing ? 'Writing it down' : busy ? 'Stop recording' : 'Start voice capture'} aria-pressed={busy} className={`press relative flex items-center justify-center rounded-full transition-colors ${red ? 'text-white' : recording ? 'gloss bg-accent text-on-accent' : 'lens text-accent'} ${writing ? 'opacity-70' : ''}`} style={{ width: big ? 112 : 52, height: big ? 112 : 52, background: red ? 'rgb(240,106,106)' : undefined, animation: red ? 'recGlow 1.8s ease-in-out infinite' : recording || writing ? undefined : big ? 'softPulse 3s ease-in-out infinite' : undefined, boxShadow: recording ? '0 0 44px rgba(245,200,66,0.55)' : undefined }}>
        {(recording || red) && <span className="absolute inset-0 rounded-full" style={{ background: red ? 'rgba(240,106,106,0.6)' : 'var(--accent)', animation: 'ripple 1.6s ease-out infinite' }} />}
        {writing ? <span className="relative block rounded-full border-2 border-current border-t-transparent" style={{ width: big ? 34 : 20, height: big ? 34 : 20, animation: 'spin 0.9s linear infinite' }} /> : <Icon name="mic" size={big ? 40 : 22} className="relative" />}
      </button>
    )
  }

  return (
    <div className="flex min-h-full flex-col px-6 pb-1 pt-7">
      <Header icon="moon">{merge ? <Btn size="sm" variant="outline" onClick={onCancelMerge}>Back</Btn> : null}</Header>

      <h1 className="font-display text-[30px] font-extrabold leading-[1.1] tracking-tight text-ink">
        {merge ? 'Anything' : 'Dump your'}
        <br />
        <span className="text-accent">{merge ? 'else?' : 'thoughts.'}</span>
      </h1>
      <p className="mt-2 text-[14px] text-dim">{merge ? 'New thoughts get added to the mission you already have.' : sealed ? prompt : evening ? 'Your tasks go straight into tomorrow’s list.' : 'Your tasks go straight into today’s list.'}</p>

      {voiceFirst && (
        <div className="mt-5 flex flex-col items-center">
          {mic(true)}
          <p aria-live="polite" className={`mt-2.5 text-[13px] tabular-nums ${clipPhase === 'recording' ? 'font-semibold' : recording ? 'font-semibold text-accent' : 'text-dim'}`} style={clipPhase === 'recording' ? { color: 'rgb(240,106,106)' } : undefined}>
            {status}
          </p>
          {clipNearEnd && <p className="mt-1 text-[12px] text-dim">Stops on its own at 2:00</p>}
        </div>
      )}

      {!voiceFirst && clipPhase !== 'idle' && (
        <p aria-live="polite" className="mt-3 rounded-xl border border-line bg-surface-alt px-3 py-2 text-center text-[13px] tabular-nums text-ink">
          {clipPhase === 'recording' ? <span style={{ color: 'rgb(240,106,106)' }}>● </span> : null}
          {status}
          {clipNearEnd ? ' · stops at 2:00' : ''}
        </p>
      )}

      {recording && interim && <p className="mt-3 rounded-xl border border-line bg-accent-soft px-3 py-2 text-center text-[13px] italic text-accent">“{interim}…”</p>}
      {voiceError && (
        <p role="alert" className="mt-3 rounded-xl border border-bad/40 bg-bad-soft px-3 py-2 text-center text-[12.5px] text-bad">
          {voiceError}
        </p>
      )}

      {voiceFirst && (
        <div className="my-3.5 flex items-center gap-3 text-[12px] text-dim">
          <span className="h-px flex-1 bg-line" /> or type <span className="h-px flex-1 bg-line" />
        </div>
      )}

      <div className={`relative flex min-h-[104px] flex-1 flex-col ${voiceFirst ? '' : 'mt-5'}`}>
        <textarea value={thought} onChange={(e) => actions.setDraft(e.target.value)} maxLength={4000} aria-label="Your thoughts" placeholder="Everything in your head — tasks, worries, half-ideas. Messy is fine." className={`min-h-0 w-full flex-1 resize-none rounded-2xl border-[1.5px] bg-surface p-4 text-[15px] leading-relaxed text-ink outline-none transition-colors focus:border-accent ${thought ? 'border-accent/60' : 'border-line'} ${voiceFirst ? '' : 'pb-16'}`} />
        {!voiceFirst && canSpeak && <div className="absolute bottom-4 right-3">{mic(false)}</div>}
      </div>

      {state.parked.length > 0 && (
        <div className="mt-3 rounded-2xl glass-lite p-3.5">
          <p className="font-display text-[13px] font-bold text-ink">Parked during the day · included automatically</p>
          <ParkedList parked={state.parked} />
        </div>
      )}

      {retryClip && clipPhase === 'idle' && <div className="flex gap-2 py-2">
        <Btn size="sm" onClick={retryRecording} disabled={busy}>Retry recording</Btn>
        <Btn size="sm" variant="outline" onClick={()=>setRetryClip(null)}>Discard clip</Btn>
      </div>}
      {voiceDraft && <textarea aria-label="Voice draft" value={voiceDraft} rows={3} onChange={e=>setVoiceDraft(e.target.value)} className="mt-2 w-full rounded-xl bg-surface p-3 text-ink" />}
      {voiceDraft && <p className="mt-2 text-xs text-dim">Check names and times before generating. Voice drafts disappear when you leave.</p>}
      <Btn size="lg" full className="mt-3 shrink-0" disabled={!canGenerate || busy} onClick={() => onGenerate(full, Boolean(voiceDraft.trim()))}>
        <Icon name="sparkle" size={18} fill /> {merge ? 'Add to mission' : evening ? 'Generate tomorrow’s mission' : 'Generate today’s mission'}
      </Btn>
    </div>
  )
}

// ─── Already planned ──────────────────────────────────────────────────────────

function PlannedView({ state, day, isTomorrow, streak, onAddMore, onOpenProgress }: { state: AppState; day: DayRecord; isTomorrow: boolean; streak: number; onAddMore: () => void; onOpenProgress: () => void }) {
  const open = day.tasks.filter((t) => !t.done)
  const total = open.reduce((a, t) => a + t.minutes, 0)
  return (
    <div className="flex min-h-full flex-col px-6 pb-8 pt-7">
      <Header icon="moon">
        <StreakChip streak={streak} onClick={onOpenProgress} />
      </Header>

      <div className="mb-5 flex items-center gap-4">
        <svg viewBox="0 0 60 60" width={58} height={58} style={{ animation: 'floatMoon 5s ease-in-out infinite' }} aria-hidden="true">
          <path d="M38 10 A22 22 0 1 1 14 42 A16 16 0 0 0 38 10Z" fill="#f5c842" />
        </svg>
        <div>
          <p className="font-display text-[12px] font-bold uppercase tracking-[0.1em] text-accent">{isTomorrow ? `${weekdayShort(day.date)} is planned` : 'Today is planned'}</p>
          <h1 className="font-display text-[24px] font-extrabold leading-tight tracking-tight text-ink">{day.headline || (isTomorrow ? 'Tomorrow’s mission is set' : 'Your mission is set')}</h1>
        </div>
      </div>

      <div className="rounded-3xl glass-lite p-4">
        <div className="mb-3 flex items-center justify-between text-[12.5px] text-dim">
          <span>
            {open.length} task{open.length === 1 ? '' : 's'} · about {formatMinutes(total)}
          </span>
        </div>
        <ul className="flex flex-col gap-2">
          {open.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-surface-alt px-3.5 py-3">
              <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_META[t.priority].dot}`} />
              <span className="min-w-0 flex-1 text-[14px] leading-snug text-ink">{t.text}</span>
              <span className="shrink-0 text-[12px] text-dim">{formatMinutes(t.minutes)}</span>
              <button onClick={() => actions.deleteTask(day.date, t.id)} aria-label={`Remove “${t.text}”`} className="press -mr-1 p-1 text-dim">
                <Icon name="x" size={15} />
              </button>
            </li>
          ))}
          {open.length === 0 && <li className="py-3 text-center text-[13px] text-dim">No tasks left on this mission.</li>}
        </ul>
      </div>

      {day.letGo && day.letGo.length > 0 && (
        <div className="mt-3 rounded-3xl glass-lite p-4">
          <p className="mb-2 font-display text-[13px] font-bold text-ink">Set down for tonight</p>
          <ul className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-dim">
            {day.letGo.map((l, i) => (
              <li key={i}>☁️ {l}</li>
            ))}
          </ul>
        </div>
      )}

      <Btn variant="outline" full className="mt-4" onClick={onAddMore}>
        <Icon name="plus" size={17} /> Remembered something else?
      </Btn>
      <p className="mt-5 text-center text-[13px] leading-relaxed text-dim">
        {isTomorrow ? `🔒 Sealed at ${sealTime(day)}. You’ll forget this by morning — ActNote won’t.${state.settings.morningOn ? ` It opens at ${formatTime(state.settings.morningTime)}.` : ''}` : 'You’re set. Head to Today and start with the first one.'}
      </p>
    </div>
  )
}

// ─── Overlays ─────────────────────────────────────────────────────────────────

const AI_MESSAGES = ['Reading your thoughts…', 'Separating tasks from worries…', 'Choosing what matters most…', 'Shaping tomorrow…']

function AILoading() {
  const [i, setI] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setI((n) => (n + 1) % AI_MESSAGES.length), 1300)
    return () => clearInterval(id)
  }, [])
  return (
    <div role="status" className="anim-fade absolute inset-0 z-50 flex flex-col items-center justify-center bg-[rgba(7,14,36,0.94)] backdrop-blur-md">
      <div className="relative mb-8 h-20 w-20">
        <div className="absolute inset-0 rounded-full border-2 border-accent/15" />
        {[0, 1, 2, 3].map((n) => (
          <span key={n} className="absolute left-1/2 top-1/2 -ml-[5px] -mt-[5px] h-2.5 w-2.5 rounded-full" style={{ background: ['#f5c842', '#3bb06d', '#5b6af7', '#e8903a'][n], animation: `orbit ${1.4 + n * 0.15}s ${n * 0.22}s linear infinite` }} />
        ))}
        <Icon name="moon" size={28} fill className="absolute inset-0 m-auto text-accent" />
      </div>
      <p key={i} className="anim-fade font-display text-base font-semibold text-ink">
        {AI_MESSAGES[i]}
      </p>
    </div>
  )
}

function MissionReady({ mission, day, isTomorrow, tomorrow, morningTime, onClose, onAddMore }: { mission: Mission; day: DayRecord; /** Sealed until morning. */ isTomorrow: boolean; /** Planned for tomorrow, sealed or not. */ tomorrow: boolean; morningTime: string | null; onClose: () => void; onAddMore: () => void }) {
  const first = day.tasks.find((t) => !t.done && t.id === day.oneThingId) ?? day.tasks.find((t) => !t.done && t.priority === 'high') ?? day.tasks.find((t) => !t.done)
  const [note, setNote] = useState(day.noteToSelf ?? '')
  const close = () => {
    if (isTomorrow) actions.setNoteToSelf(day.date, note)
    onClose()
  }
  return (
    <Dialog onClose={close} label="Mission ready">
      <div className="text-center">
        <svg viewBox="0 0 60 60" width={64} height={64} className="mx-auto mb-4" style={{ animation: 'floatMoon 4s ease-in-out infinite' }} aria-hidden="true">
          <path d="M38 10 A22 22 0 1 1 14 42 A16 16 0 0 0 38 10Z" fill="#f5c842" />
        </svg>
        <h2 className="font-display text-[22px] font-extrabold tracking-tight text-ink">{isTomorrow ? 'Sealed for morning-you' : tomorrow ? 'Tomorrow is planned' : 'Your mission is ready'}</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-dim">
          {day.tasks.filter((t) => !t.done).length} tasks, about {formatMinutes(day.tasks.filter((t) => !t.done).reduce((a, t) => a + t.minutes, 0))}.{first ? (isTomorrow ? ' The one that matters:' : ' You’ll start with:') : ''}
        </p>
        {first && <p className="mt-2 rounded-2xl bg-accent-soft px-4 py-3 font-display text-[15px] font-semibold text-accent">{first.text}</p>}
        {mission.realityCheck && (
          <div className="mt-4 rounded-2xl border border-p-medium/40 bg-p-medium-soft px-4 py-3 text-left">
            <p className="mb-1 font-display text-[12px] font-bold uppercase tracking-wider text-p-medium">Reality check</p>
            <p className="text-[13px] leading-relaxed text-ink">{mission.realityCheck}</p>
          </div>
        )}
        {mission.later.length > 0 && (
          <div className="mt-4 rounded-2xl bg-surface-alt px-4 py-3 text-left">
            <p className="mb-1 font-display text-[12px] font-bold uppercase tracking-wider text-dim">Scheduled for later</p>
            {mission.later.map((l) => (
              <p key={l.task.id} className="text-[13px] leading-relaxed text-ink">
                📅 <b>{weekdayShort(addDays(day.date, l.dayOffset))}</b> · {l.task.text}
              </p>
            ))}
          </div>
        )}
        {mission.letGo.length > 0 && (
          <div className="mt-4 rounded-2xl bg-surface-alt px-4 py-3 text-left">
            <p className="mb-1 font-display text-[12px] font-bold uppercase tracking-wider text-dim">You can put these down</p>
            {mission.letGo.map((l, i) => (
              <p key={i} className="text-[13px] leading-relaxed text-ink">
                ☁️ {l}
              </p>
            ))}
          </div>
        )}
        {isTomorrow && (
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Optional morning note" aria-label="A line for your morning self" className="mt-4 w-full rounded-2xl border border-line bg-surface-alt px-4 py-3 text-[14px] text-ink outline-none focus:border-accent" />
        )}
        <p className="mt-3 text-[11.5px] text-dim">{mission.usedAI ? '✨ Planned by AI' : mission.fallbackReason ? `On device · ${mission.fallbackReason}` : 'On device · AI off'}</p>
        {mission.usedAI && <ReportSuggestion/>}
        <Btn full size="lg" className="mt-5" onClick={close}>
          {isTomorrow ? 'Seal it. Good night ✨' : tomorrow ? 'See tomorrow’s tasks' : 'Let’s go'}
        </Btn>
        <button onClick={onAddMore} className="press mt-3 w-full py-2 text-[13.5px] font-semibold text-dim">
          I forgot something
        </button>
        {isTomorrow && <p className="mt-2 text-[12px] leading-relaxed text-dim">You’ll have forgotten this by morning. {morningTime ? `It comes back to you at ${formatTime(morningTime)}.` : 'It will be waiting when you open the app.'}</p>}
      </div>
    </Dialog>
  )
}

// ─── Screen ───────────────────────────────────────────────────────────────────

/** Voice-service errors worth one automatic retry with the same recording. */
const RETRY_CODES = new Set(['UPSTREAM', 'BUSY', 'NETWORK', 'TIMEOUT', 'UPSTREAM_TIMEOUT', 'SERVER', 'BAD_RESPONSE', 'HTTP_502', 'HTTP_503', 'HTTP_504'])

export default function NightScreen({ state, time, streak, onAddManual, onOpenProgress, onGoToday }: { state: AppState; time: Date; streak: number; onAddManual: () => void; onOpenProgress: () => void; onGoToday: (tomorrow: boolean) => void }) {
  const [loading, setLoading] = useState(false)
  const [adding, setAdding] = useState(false)
  const [ready, setReady] = useState<Mission | null>(null)
  const [nothing, setNothing] = useState<Mission | null>(null)

  const { target, capturedOn, evening, sealed } = captureTarget(state, time)
  const lockOn = state.settings.daytimeLock
  const day = state.days[target]
  const planned = Boolean(day?.plannedAt) && (day?.tasks.length ?? 0) > 0
  /** Which list to show once the dialog closes. */
  const showTomorrow = useRef(false)
  const locked = isNightLocked(state, time)

  const generate = async (thought: string, dictated: boolean) => {
    const generation = dataGeneration()
    setLoading(true)
    // With the lock off the mic is always there, so every new dump adds to what exists.
    const merge = planned && (adding || !lockOn)
    let result: Mission
    try {
      result = await generateMission(thought, buildPlanContext(state, target, capturedOn, time), { profile: state.settings.profile, learning: state.learning, existing: day?.tasks })
    } catch {
      toast('Could not plan. Your draft is still here. Try again.', 'error')
      return
    } finally { setLoading(false) }
    if (generation !== dataGeneration()) return
    if (getState().draft !== state.draft || JSON.stringify(getState().parked) !== JSON.stringify(state.parked)) {
      toast('Draft changed. Generate again to include your latest edits.', 'warning')
      return
    }
    if (result.fallbackReason) toast(`Planned on device · ${result.fallbackReason}`, 'warning')
    // Only worries, nothing to do: say so instead of saving an empty plan.
    if (!result.tasks.length && !result.later.length) {
      setNothing(result)
      return
    }
    const later = result.later.map((l) => ({ date: addDays(target, l.dayOffset), task: l.task }))
    actions.setMission(target, capturedOn, { tasks: result.tasks, thought: dictated ? [...state.parked,state.draft].filter(Boolean).join('\n') : thought, headline: result.headline, letGo: result.letGo, oneThingId: result.oneThingId, quote: dictated ? undefined : result.quote, later }, merge, sealed)
    showTomorrow.current = evening || (!result.tasks.length && result.later.some((l) => l.dayOffset === 1))
    setAdding(false)
    setReady(result)
    haptic('success')
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="scroll-area anim-screen nav-pad min-h-0 flex-1">
        {locked ? (
          <LockedView state={state} time={time} onAddManual={onAddManual} />
        ) : lockOn && planned && !adding && day ? (
          // The planned summary replaces the mic only while the lock is on.
          <PlannedView state={state} day={day} isTomorrow={evening} streak={streak} onAddMore={() => setAdding(true)} onOpenProgress={onOpenProgress} />
        ) : (
          <CaptureView key={String(day?.plannedAt ?? 'new') + (adding ? 'merge' : '')} state={state} time={time} merge={adding && planned} onCancelMerge={() => setAdding(false)} onGenerate={generate} />
        )}
      </div>

      {loading && <AILoading />}
      {nothing && (
        <Dialog onClose={() => setNothing(null)} label="Nothing to plan">
          <div className="text-center">
            <h2 className="font-display text-[22px] font-extrabold tracking-tight text-ink">Nothing to do there</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-dim">That was thoughts, not tasks. That counts too.</p>
            <p className="mt-2 text-xs text-dim">{nothing.usedAI ? 'Planned by AI' : `On device · ${nothing.fallbackReason ?? 'AI off'}`}</p>
            {nothing.letGo.length > 0 && (
              <div className="mt-4 rounded-2xl bg-surface-alt px-4 py-3 text-left">
                {nothing.letGo.map((l, i) => (
                  <p key={i} className="text-[13px] leading-relaxed text-ink">
                    ☁️ {l}
                  </p>
                ))}
              </div>
            )}
            {nothing.usedAI && <ReportSuggestion/>}
          <Btn full size="lg" className="mt-5" onClick={() => setNothing(null)}>
              Okay
            </Btn>
          </div>
        </Dialog>
      )}
      {ready && day && (
        <MissionReady
          mission={ready}
          day={day}
          isTomorrow={sealed}
          tomorrow={evening}
          morningTime={state.settings.morningOn ? state.settings.morningTime : null}
          onClose={() => {
            setReady(null)
            if (!sealed) onGoToday(showTomorrow.current)
          }}
          onAddMore={() => {
            setReady(null)
            setAdding(true)
          }}
        />
      )}
    </div>
  )
}
