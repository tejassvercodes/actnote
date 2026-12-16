import { env } from '../config/env'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Priority, ToastType } from '../lib/store'

// ─── Android back-button stack ────────────────────────────────────────────────

const backStack: (() => void)[] = []

/** Registers a close handler while mounted so the hardware back button closes the top-most overlay. */
export function useBackClose(onClose: () => void) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    const fn = () => ref.current()
    backStack.push(fn)
    return () => {
      const i = backStack.lastIndexOf(fn)
      if (i !== -1) backStack.splice(i, 1)
    }
  }, [])
}

export function closeTopOverlay(): boolean {
  const top = backStack[backStack.length - 1]
  if (!top) return false
  top()
  return true
}

// ─── Icons ────────────────────────────────────────────────────────────────────

const ICONS: Record<string, ReactNode> = {
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
  mic: (
    <>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  sparkle: <path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9z" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.3 20a2 2 0 0 0 3.4 0" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  upload: <path d="M12 15V3M7 8l5-5 5 5M4 21h16" />,
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  refresh: <path d="M3 4v6h6M21 20v-6h-6M20 9A8 8 0 0 0 6 6L3 10M4 15a8 8 0 0 0 14 3l3-4" />,
  palette: (
    <>
      <path d="M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2s-.5-1.5-.5-2.5S14.5 15 16 15h2a3 3 0 0 0 3-3c0-5-4-9-9-9z" />
      <circle cx="7.5" cy="11" r="1" />
      <circle cx="11" cy="7" r="1" />
      <circle cx="16" cy="8.5" r="1" />
    </>
  ),
}

export function Icon({ name, size = 20, className = '', fill = false }: { name: keyof typeof ICONS | string; size?: number; className?: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

// ─── Buttons & inputs ─────────────────────────────────────────────────────────

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' | 'danger'; size?: 'md' | 'sm' | 'lg'; full?: boolean }

export function Btn({ variant = 'primary', size = 'md', full, className = '', children, ...rest }: BtnProps) {
  const variants = {
    primary: 'gloss bg-accent text-on-accent font-bold disabled:opacity-40',
    outline: 'glass-lite text-ink font-semibold disabled:opacity-40',
    ghost: 'bg-surface-alt text-ink font-semibold disabled:opacity-40',
    danger: 'bg-bad text-white font-bold disabled:opacity-40',
  }
  const sizes = { sm: 'px-3.5 py-2 text-[13px] rounded-xl', md: 'px-5 py-3 text-[15px] rounded-2xl', lg: 'px-6 py-4 text-base rounded-2xl' }
  return (
    <button {...rest} className={`press inline-flex items-center justify-center gap-2 font-display ${variants[variant]} ${sizes[size]} ${full ? 'w-full' : ''} ${className}`}>
      {children}
    </button>
  )
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} className="glass-switch">
      <span />
    </button>
  )
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl bg-surface-alt p-1">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value} className={`press flex-1 rounded-lg px-3 py-1.5 text-[13px] font-semibold ${value === o.value ? 'bg-accent text-on-accent' : 'text-dim'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-3xl glass-lite p-5 ${className}`}>{children}</div>
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="font-display text-[12px] font-bold uppercase tracking-[0.1em] text-accent">{children}</h3>
      {right}
    </div>
  )
}

export const PRIORITY_META: Record<Priority, { label: string; text: string; bg: string; border: string; dot: string }> = {
  high: { label: 'High', text: 'text-p-high', bg: 'bg-p-high-soft', border: 'border-p-high', dot: 'bg-p-high' },
  medium: { label: 'Medium', text: 'text-p-medium', bg: 'bg-p-medium-soft', border: 'border-p-medium', dot: 'bg-p-medium' },
  low: { label: 'Low', text: 'text-p-low', bg: 'bg-p-low-soft', border: 'border-p-low', dot: 'bg-p-low' },
}

export function PriorityPicker({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
  return (
    <div className="flex gap-2">
      {(['high', 'medium', 'low'] as Priority[]).map((p) => {
        const m = PRIORITY_META[p]
        const on = value === p
        return (
          <button key={p} onClick={() => onChange(p)} aria-pressed={on} className={`press flex-1 rounded-xl border px-2 py-2 text-[13px] font-semibold ${on ? `${m.bg} ${m.border} ${m.text}` : 'border-line text-dim'}`}>
            {m.label}
          </button>
        )
      })}
    </div>
  )
}

const DURATIONS = [10, 15, 30, 45, 60, 90]

export function DurationPicker({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {DURATIONS.map((m) => (
        <button key={m} onClick={() => onChange(m)} aria-pressed={value === m} className={`press rounded-xl border px-3 py-1.5 text-[13px] font-semibold ${value === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-dim'}`}>
          {m < 60 ? `${m}m` : m === 60 ? '1h' : '1h 30m'}
        </button>
      ))}
    </div>
  )
}

// ─── Overlays ─────────────────────────────────────────────────────────────────

export function ReportSuggestion() {
  return <a className="mt-2 inline-block py-2 text-xs text-accent underline" href={`mailto:${env.reportEmail}`}>Report a problem with this suggestion</a>
}

function useDialogFocus() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const panel=ref.current
    if (!panel) return
    const previous=document.activeElement
    panel.focus()
    const trap = (event:KeyboardEvent)=>{
      if (event.key !== 'Tab' || !panel.contains(document.activeElement)) return
      const controls=Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea, a[href], [tabindex="0"]')).filter(n=>n.getClientRects().length)
      const first=controls[0], last=controls[controls.length-1]
      if (!first) { event.preventDefault(); return }
      if (event.shiftKey && (document.activeElement===first || document.activeElement===panel)) {event.preventDefault();last.focus()}
      if (!event.shiftKey && document.activeElement===last) {event.preventDefault();first.focus()}
    }
    panel.addEventListener('keydown',trap)
    return ()=>{panel.removeEventListener('keydown',trap); if(previous instanceof HTMLElement) previous.focus()}
  },[])
  return ref
}

export function Sheet({ onClose, children, title }: { onClose: () => void; children: ReactNode; title?: string }) {
  useBackClose(onClose)
  const focus = useDialogFocus()
  return (
    <div className="scrim anim-fade absolute inset-0 z-50 flex items-end" onClick={onClose}>
      <div ref={focus} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="glass-thick glass-panel anim-sheet scroll-area max-h-[88%] w-full rounded-t-[30px] px-5 pt-3" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-dim/40" />
        {title && <h2 className="mb-4 font-display text-xl font-extrabold tracking-tight text-ink">{title}</h2>}
        {children}
      </div>
    </div>
  )
}

export function Dialog({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  useBackClose(onClose)
  const focus = useDialogFocus()
  return (
    <div className="scrim anim-fade absolute inset-0 z-50 flex items-center justify-center p-6">
      <div ref={focus} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="glass-thick glass-panel anim-pop scroll-area relative max-h-full w-full rounded-[30px] p-7">
        {children}
      </div>
    </div>
  )
}

const CONFETTI_COLORS = ['#f5c842', '#3bb06d', '#5b6af7', '#e8903a', '#f472b6', '#34d399']

export function Confetti() {
  return (
    <div className="pointer-events-none absolute inset-0 z-[60] overflow-hidden" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className="absolute -top-3"
          style={{
            left: `${(i * 37) % 100}%`,
            width: 6 + (i % 4) * 2,
            height: i % 3 === 2 ? 14 : 6 + (i % 4) * 2,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            borderRadius: i % 3 === 0 ? '50%' : 2,
            animation: `confettiFall ${2.2 + (i % 5) * 0.3}s ${(i % 9) * 0.12}s ease-in forwards`,
          }}
        />
      ))}
    </div>
  )
}

// ─── Progress ring ────────────────────────────────────────────────────────────

export function Ring({ value, size = 76, stroke = 8, children, color = 'var(--accent)' }: { value: number; size?: number; stroke?: number; children?: ReactNode; color?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.min(1, Math.max(0, value))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-alt)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.4,0,0.2,1)' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

// ─── Toasts ───────────────────────────────────────────────────────────────────

export function Toasts() {
  const [toast, setToast] = useState<{ message: string; type: ToastType; id: number } | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (!detail?.message) return
      clearTimeout(timer)
      setToast({ ...detail, id: Date.now() })
      timer = setTimeout(() => setToast(null), 3800)
    }
    window.addEventListener('nn-toast', onToast)
    return () => {
      window.removeEventListener('nn-toast', onToast)
      clearTimeout(timer)
    }
  }, [])

  if (!toast) return null
  const tone = { info: 'bg-[#1e293b] text-white', success: 'bg-[#1f7a4c] text-white', warning: 'bg-[#a45a10] text-white', error: 'bg-[#b23a2b] text-white' }[toast.type]
  return (
    <div key={toast.id} role="status" className={`anim-pop absolute left-1/2 z-[70] w-max max-w-[90%] -translate-x-1/2 rounded-2xl px-4 py-2.5 text-center text-[13px] font-semibold shadow-lg ${tone}`} style={{ top: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }} onClick={() => setToast(null)}>
      {toast.message}
    </div>
  )
}

export function Header({ icon, children }: { icon: 'moon' | 'sun' | 'chart' | 'gear'; children?: ReactNode }) {
  return (
    <div className="mb-6 flex items-center justify-between">
      <div className="flex items-center gap-2 text-accent">
        <Icon name={icon} size={22} fill={icon === 'moon'} />
        <span className="font-display text-[20px] font-bold tracking-tight text-ink">ActNote</span>
      </div>
      {children}
    </div>
  )
}

export function StreakChip({ streak, onClick }: { streak: number; onClick?: () => void }) {
  return (
    <button onClick={onClick} aria-label={`${streak} day streak`} className="glass press flex items-center gap-1.5 rounded-full px-3 py-1.5">
      <span className={streak > 0 ? '' : 'opacity-40 grayscale'} style={streak > 0 ? { animation: 'flame 2s ease-in-out infinite', display: 'inline-block' } : undefined}>🔥</span>
      <span className="font-display text-sm font-bold text-ink">{streak}</span>
    </button>
  )
}
