import { registerPlugin } from '@capacitor/core'
import { phoneDebug, lastCall } from '../services/diagnostics'
import { useEffect, useState, type ReactNode } from 'react'
import { actions, toast, type AppState, type Settings } from '../lib/store'
import { getAIMode } from '../config/aiConfig'
import { env } from '../config/env'
import { testConnection } from '../services/groqService'
import { refreshPlanPanel } from '../lib/planPanel'
import { isNative, notificationsAllowed, requestNotifications } from '../lib/native'
import { formatTime } from '../lib/dates'
import { Btn, Header, Icon, Segmented, Sheet, Toggle } from '../components/ui'
import { PriorityQuiz } from '../components/PriorityQuiz'
import { AREA_LABEL, LIFE_AREAS, profileSummary } from '../lib/profile'
import { learnedValue } from '../lib/priorityLearning'


function Row({ icon, label, sub, below, children }: { icon: string; label: string; sub?: string; /** Extra control on its own line under the label, so it can never collide with the switch. */ below?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-alt text-accent">
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium leading-snug text-ink">{label}</p>
        {sub && <p className="mt-0.5 text-[12px] leading-snug text-dim">{sub}</p>}
        {below && <div className="mt-2">{below}</div>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-1.5 pl-1 font-display text-[11px] font-bold uppercase tracking-[0.1em] text-accent">{title}</h2>
      <div className="divide-y divide-line rounded-3xl glass-lite px-4">{children}</div>
    </section>
  )
}

function TimeInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input type="time" aria-label={label} value={value} onChange={(e) => e.target.value && onChange(e.target.value)} className="rounded-xl border border-line bg-surface-alt px-2.5 py-1.5 text-[14px] text-ink outline-none focus:border-accent" />
}

const documents = registerPlugin<{save(options:{json:string}):Promise<{saved:boolean}>}>('BackupDocument')

export function PrivacyText() {
  return (
    <div className="flex flex-col gap-3 text-[13.5px] leading-relaxed text-dim">
      <p>
        <b className="text-ink">Local storage.</b> Your notes, tasks, history and settings are saved on your phone. Android may back up or transfer app data. Keep exported files private.
      </p>
      <p>
        <b className="text-ink">Optional AI.</b> Generate sends your notes, focus areas, dates, unfinished tasks and planning totals through our server to Groq. Smart Trim sends open tasks. Progress can send postponed task names, estimates, counts and streaks for daily coaching. A random installation ID and network address limit requests. Failed requests may already have reached Groq.
      </p>
      <p>
        <b className="text-ink">Voice.</b> Whisper sends a clip to Groq through our server after you stop recording. Raw voice drafts and retry clips stay in memory. Saved tasks may include your words. Phone speech recognition may use the internet under your provider’s own terms.
      </p>
      <p>Our server never stores or logs your notes or audio. Read <a className="underline" href={env.providerPolicy} target="_blank" rel="noreferrer">Groq’s data handling and retention policy</a>.</p>
      <p>
        <b className="text-ink">Notifications.</b> Reminders are scheduled on your device. Nothing is sent to a server.
      </p>
      <p>
        <b className="text-ink">Your control.</b> Export a copy or delete everything at any time from Settings › Your data. Manage external backups and exported files separately.
      </p>
      {(env.contactEmail || env.privacyUrl) && (
        <p>
          <b className="text-ink">Questions.</b>{' '}
          {env.contactEmail && (
            <>
              Write to <a className="text-accent underline" href={`mailto:${env.contactEmail}`}>{env.contactEmail}</a>.{' '}
            </>
          )}
          {env.privacyUrl && (
            <a className="text-accent underline" href={env.privacyUrl} target="_blank" rel="noreferrer">
              Read the full privacy policy
            </a>
          )}
        </p>
      )}
    </div>
  )
}

export default function SettingsScreen({ state }: { state: AppState }) {
  const s = state.settings
  // Areas the app has learned to push up or down from this person's own moves.
  const learnedAreas = LIFE_AREAS.map((area) => ({ area, v: learnedValue(state.learning, area) }))
    .filter((x) => Math.abs(x.v) >= 0.2)
    .sort((x, y) => Math.abs(y.v) - Math.abs(x.v))
    .map((x) => `${AREA_LABEL[x.area].label} ${x.v > 0 ? '↑' : '↓'}`)
  const set = (patch: Partial<Settings>) => actions.updateSettings(patch)

  const [sheet, setSheet] = useState<null | 'privacy' | 'import' | 'reset' | 'delete' | 'priorities'>(null)
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [importText, setImportText] = useState('')
  const [notifOk, setNotifOk] = useState<boolean | null>(null)

  const runTest = async () => {
    setTesting(true)
    setAiStatus(await testConnection())
    setTesting(false)
  }

  useEffect(() => {
    runTest()
    notificationsAllowed().then(setNotifOk)
  }, [])

  /** Turning a reminder on asks Android for permission the first time. */
  const setReminder = async (patch: Partial<Settings>, turningOn: boolean) => {
    set(patch)
    if (turningOn && isNative && !(await notificationsAllowed())) {
      const ok = await requestNotifications()
      setNotifOk(ok)
      if (ok) refreshPlanPanel()
      if (!ok) toast('Notifications are blocked. Enable them in Android settings to get reminders.', 'warning')
    }
  }

  const exportData = async () => {
    const json = actions.exportData()
    try {
      if (isNative) {
        const result = await documents.save({json})
        if (result.saved) toast('Backup saved', 'success')
        return
      }
      const url = URL.createObjectURL(new Blob([json], {type:'application/json'}))
      const a = document.createElement('a')
      a.href = url
      a.download = 'actnote-backup-' + new Date().toISOString().slice(0,10) + '.json'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch { toast('Could not save the backup. Choose a writable location.', 'error') }
  }

  const doImport = async () => {
    if (await actions.importData(importText)) {
      toast('Backup restored', 'success')
      setImportText('')
      setSheet(null)
    } else toast('Restore failed. Check the backup and free space.', 'error')
  }

  const mode = getAIMode()

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="scroll-area anim-screen nav-pad min-h-0 flex-1 px-6 pb-10 pt-7">
        <Header icon="gear" />
        <h1 className="font-display text-[28px] font-extrabold tracking-tight text-ink">Settings</h1>
        {phoneDebug && <details className="mt-3 text-xs text-dim"><summary>Debug diagnostics</summary><p>{lastCall.voice}</p><p>{lastCall.plan}</p></details>}
        <p className="mb-6 text-[13px] text-dim">Tune ActNote to your rhythm</p>

        <Group title="Your priorities">
          <button className="block w-full text-left" onClick={() => setSheet('priorities')}>
            <Row icon="target" label={s.profile ? profileSummary(s.profile) : 'Tell ActNote what matters to you'} sub={s.profile ? 'Tasks in these areas move up your list. Tap to change.' : 'Four quick taps, and your tasks are ranked for you, not for everyone.'}>
              <Icon name="arrow" size={18} className="text-dim" />
            </Row>
          </button>
          {learnedAreas.length > 0 && (
            <Row icon="refresh" label="Learned from your moves" sub={`${learnedAreas.join(' · ')}. ActNote adjusts as you move tasks between sections.`}>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => {
                  actions.resetLearning()
                  toast('Forgot what was learned. Your answers stay.', 'success')
                }}
              >
                Reset
              </Btn>
            </Row>
          )}
        </Group>

        <Group title="Your rhythm">
          <Row icon="moon" label="Brain dump opens" sub="Start of your evening window" below={<TimeInput label="Brain dump opens at" value={s.captureOpensAt} onChange={(v) => set({ captureOpensAt: v })} />} />
          <Row icon="lock" label="Daytime lock" sub={s.daytimeLock ? `No brain dumps before ${formatTime(s.captureOpensAt)} — you can still add tasks by hand` : 'Off: the mic works any time, and tasks show up straight away — tomorrow’s too'}>
            <Toggle label="Daytime lock" value={s.daytimeLock} onChange={(v) => set({ daytimeLock: v })} />
          </Row>
          <Row icon="mic" label="Capture with">
            <div className="w-[116px]">
              <Segmented options={[{ value: 'Voice', label: 'Voice' }, { value: 'Text', label: 'Text' }]} value={s.inputMode} onChange={(v) => set({ inputMode: v })} />
            </div>
          </Row>
          <Row
            icon="sparkle"
            label="Voice recognition"
            sub={s.voiceEngine === 'whisper' ? 'Whisper: English dictation. Tap to record, tap to stop; your clip is sent to Groq to be written down, with an option to retry failed uploads. Needs internet.' : 'Phone speech: your phone’s own speech service, words appear as you talk. Offline support depends on your phone.'}
            below={<Segmented options={[{ value: 'whisper', label: 'Whisper' }, { value: 'device', label: 'Phone speech' }]} value={s.voiceEngine} onChange={(v) => set({ voiceEngine: v })} />}
          />
        </Group>

        <Group title="Reminders">
          <Row icon="bell" label="Night reminder" sub={s.reminderOn ? undefined : 'Off'} below={s.reminderOn ? <TimeInput label="Night reminder time" value={s.reminderTime} onChange={(v) => set({ reminderTime: v })} /> : undefined}>
            <Toggle label="Night reminder" value={s.reminderOn} onChange={(v) => setReminder({ reminderOn: v }, v)} />
          </Row>
          <Row icon="sun" label="Morning mission" sub={s.morningOn ? undefined : 'Off'} below={s.morningOn ? <TimeInput label="Morning mission time" value={s.morningTime} onChange={(v) => set({ morningTime: v })} /> : undefined}>
            <Toggle label="Morning mission" value={s.morningOn} onChange={(v) => setReminder({ morningOn: v }, v)} />
          </Row>
          <Row icon="clock" label="Midday nudge" sub="1:30 PM, only if tasks are still open">
            <Toggle label="Midday nudge" value={s.middayNudge} onChange={(v) => setReminder({ middayNudge: v }, v)} />
          </Row>
          {isNative && (
            <Row icon="bell" label="Keep today's plan in the notification panel" sub="Read only. Tap to open Today. Sealed plans stay private.">
              <Toggle label="Keep today's plan in the notification panel" value={s.planPanel} onChange={(planPanel) => set({ planPanel })} />
            </Row>
          )}
          {!isNative && <p className="py-3 text-[12px] leading-relaxed text-dim">Reminders are delivered by the Android app. They aren’t available in the browser preview.</p>}
          {isNative && notifOk === false && (
            <div className="flex items-center justify-between gap-3 py-3">
              <p className="text-[12px] leading-snug text-bad">Notifications are off for ActNote, so reminders can’t be shown.</p>
              <Btn size="sm" onClick={async () => {
                const allowed = await requestNotifications()
                setNotifOk(allowed)
                if (allowed) refreshPlanPanel()
              }}>
                Allow
              </Btn>
            </div>
          )}
        </Group>

        <Group title="Appearance">
          <Row icon="palette" label="Day theme" below={<Segmented options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} value={s.theme} onChange={(v) => set({ theme: v })} />} />
        </Group>

        <Group title="Intelligence">
          <Row icon="sparkle" label="AI planning" sub={s.aiEnabled ? 'Generate sends your dump and planning context to Groq. Whisper also sends clips when you stop recording.' : 'Off: planning happens on this phone. Your phone’s voice service may still use the internet.'}>
            <Toggle
              label="AI planning"
              value={s.aiEnabled}
              onChange={(v) => {
                set({ aiEnabled: v })
                setTimeout(runTest, 0)
              }}
            />
          </Row>
          <Row icon="bolt" label="AI planner" sub={testing ? 'Checking…' : aiStatus?.message}>
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${testing ? 'bg-dim' : aiStatus?.ok ? 'bg-good' : mode === 'local' ? 'bg-p-medium' : 'bg-bad'}`} />
            </div>
          </Row>
        </Group>

        <Group title="Your data">
          <button className="block w-full text-left" onClick={exportData}>
            <Row icon="download" label="Export backup" sub="Everything, as a file you own" />
          </button>
          <button className="block w-full text-left" onClick={() => setSheet('import')}>
            <Row icon="upload" label="Restore from backup" />
          </button>
          <button className="block w-full text-left" onClick={() => setSheet('reset')}>
            <Row icon="refresh" label="Delete tasks and progress" sub="Clears history, streak and badges" />
          </button>
          <button className="block w-full text-left" onClick={() => setSheet('delete')}>
            <Row icon="trash" label="Delete all data" sub="Wipes everything from this device" />
          </button>
        </Group>

        <Group title="About">
          <button className="block w-full text-left" onClick={() => setSheet('privacy')}>
            <Row icon="shield" label="Privacy" sub="What stays on your phone, and what doesn’t" />
          </button>
        </Group>

        <p className="mt-6 text-center text-[12px] text-dim">ActNote v{env.appVersion}</p>
      </div>

      {sheet === 'priorities' && (
        <div data-theme="night" className="night-sky anim-fade absolute inset-0 z-50 flex flex-col px-7" style={{ paddingTop: 'calc(2rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
          <PriorityQuiz
            initial={s.profile}
            skipLabel="Cancel"
            onSkip={() => setSheet(null)}
            onDone={(profile) => {
              set({ profile })
              setSheet(null)
              toast('Your priorities are saved. New plans use them.', 'success')
            }}
          />
        </div>
      )}

      {sheet === 'privacy' && (
        <Sheet onClose={() => setSheet(null)} title="Privacy">
          <PrivacyText />
        </Sheet>
      )}

      {sheet === 'import' && (
        <Sheet onClose={() => setSheet(null)} title="Restore from backup">
          <p className="mb-3 text-[13.5px] leading-relaxed text-dim">Choose a backup file or paste its contents. This replaces everything currently in the app.</p>
          <input type="file" accept="application/json,.json,text/plain" aria-label="Backup file" onChange={async (e) => {
            setImportText('')
            try { setImportText((await e.target.files?.[0]?.text()) ?? '') }
            catch { toast('Could not read this backup file.', 'error') }
          }} className="mb-3 block w-full text-[13px] text-dim file:mr-3 file:rounded-xl file:border-0 file:bg-surface-alt file:px-3.5 file:py-2 file:font-semibold file:text-ink" />
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={4} placeholder="…or paste backup text here" aria-label="Backup text" className="mb-4 w-full resize-none rounded-2xl border border-line bg-surface-alt p-3.5 text-[13px] text-ink outline-none focus:border-accent" />
          <Btn full size="lg" disabled={!importText.trim()} onClick={doImport}>
            Restore
          </Btn>
        </Sheet>
      )}

      {sheet === 'reset' && (
        <Sheet onClose={() => setSheet(null)} title="Delete tasks and progress?">
          <p className="mb-5 text-[14px] leading-relaxed text-dim">This clears every task, your history, streak and badges. Your settings stay. It can’t be undone.</p>
          <Btn
            full
            size="lg"
            variant="danger"
            onClick={() => {
              actions.resetProgress()
              setSheet(null)
              toast('Progress reset')
            }}
          >
            Delete tasks and progress
          </Btn>
          <Btn full variant="outline" className="mt-2" onClick={() => setSheet(null)}>
            Cancel
          </Btn>
        </Sheet>
      )}

      {sheet === 'delete' && (
        <Sheet onClose={() => setSheet(null)} title="Delete all data?">
          <p className="mb-5 text-[14px] leading-relaxed text-dim">Everything is erased from this device — notes, tasks, progress, and settings. It can’t be undone.</p>
          <Btn
            full
            size="lg"
            variant="danger"
            onClick={async () => {
              if (!await actions.deleteEverything()) return toast('Deletion failed. Please retry.', 'error')
              setSheet(null)
            }}
          >
            Delete everything
          </Btn>
          <Btn full variant="outline" className="mt-2" onClick={() => setSheet(null)}>
            Cancel
          </Btn>
        </Sheet>
      )}
    </div>
  )
}
