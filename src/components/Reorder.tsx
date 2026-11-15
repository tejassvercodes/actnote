import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { haptic } from '../lib/native'

export interface HandleProps {
  onPointerDown: (e: ReactPointerEvent) => void
  className: string
  'aria-label': string
}

interface DragState {
  id: string
  from: number
  to: number
  dy: number
  /** Released, and gliding into its slot. */
  settling: boolean
}

const HOLD_MS = 320
const SLOP_PX = 8

/**
 * A vertical list you can rearrange the way you reorder a music queue: press
 * and hold a row (or grab its handle) and drag it; the other rows slide out of
 * the way.
 *
 * Items for which `isFixed` returns true (section headings, say) cannot be
 * picked up, but they move aside like any other row, so a dragged item can be
 * dropped on either side of them. A fixed first item always stays first.
 */
export function ReorderList<T extends { id: string }>({ items, gap = 10, isFixed, renderItem, onReorder }: { items: T[]; gap?: number; isFixed?: (item: T) => boolean; renderItem: (item: T, handle: HandleProps, dragging: boolean) => ReactNode; onReorder: (ids: string[]) => void }) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const els = useRef(new Map<string, HTMLLIElement>())
  const geo = useRef<{ tops: number[]; heights: number[]; startY: number; minTo: number }>({ tops: [], heights: [], startY: 0, minTo: 0 })
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  const latest = useRef({ items, onReorder, isFixed })
  latest.current = { items, onReorder, isFixed }

  const update = (next: DragState | null) => {
    dragRef.current = next
    setDrag(next)
  }

  // Once a drag is live, stop the page from scrolling under the finger.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const block = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])

  useEffect(() => () => cancelHold(), [])

  function cancelHold() {
    if (hold.current) clearTimeout(hold.current.timer)
    hold.current = null
  }

  /** How far the dragged row must travel to sit exactly in slot `to`. */
  function offsetFor(from: number, to: number): number {
    const { heights } = geo.current
    let d = 0
    if (to > from) for (let i = from + 1; i <= to; i++) d += heights[i] + gap
    else for (let i = to; i < from; i++) d -= heights[i] + gap
    return d
  }

  function begin(id: string, clientY: number) {
    const { items: list, isFixed: fixed } = latest.current
    const from = list.findIndex((x) => x.id === id)
    if (from < 0 || dragRef.current || fixed?.(list[from])) return
    const rects = list.map((x) => els.current.get(x.id)?.getBoundingClientRect())
    if (rects.some((r) => !r)) return
    geo.current = { tops: rects.map((r) => r!.top), heights: rects.map((r) => r!.height), startY: clientY, minTo: fixed?.(list[0]) ? 1 : 0 }
    update({ id, from, to: from, dy: 0, settling: false })
    haptic()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  function onMove(e: PointerEvent) {
    const d = dragRef.current
    if (!d || d.settling) return
    const { tops, heights, startY, minTo } = geo.current
    const n = tops.length
    const min = tops[minTo] - tops[d.from]
    const max = tops[n - 1] + heights[n - 1] - (tops[d.from] + heights[d.from])
    const dy = Math.min(max, Math.max(min, e.clientY - startY))
    const center = tops[d.from] + heights[d.from] / 2 + dy

    let to = 0
    for (let i = 0; i < n; i++) if (i !== d.from && tops[i] + heights[i] / 2 < center) to++
    to = Math.max(minTo, to)

    if (to !== d.to) haptic()
    update({ ...d, dy, to })
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    const d = dragRef.current
    if (!d) return

    // The finger lifting would otherwise also count as a tap on the row.
    const swallow = (ev: Event) => {
      ev.stopPropagation()
      ev.preventDefault()
    }
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 80)

    update({ ...d, dy: offsetFor(d.from, d.to), settling: true })
    setTimeout(() => {
      if (d.to !== d.from) {
        const ids = latest.current.items.map((x) => x.id)
        ids.splice(d.to, 0, ids.splice(d.from, 1)[0])
        latest.current.onReorder(ids)
      }
      update(null)
    }, 200)
  }

  const startHold = (id: string) => (e: ReactPointerEvent) => {
    if (dragRef.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    cancelHold()
    const y = e.clientY
    hold.current = { x: e.clientX, y, timer: setTimeout(() => (cancelHold(), begin(id, y)), HOLD_MS) }
  }

  const watchHold = (e: ReactPointerEvent) => {
    const h = hold.current
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP_PX) cancelHold()
  }

  return (
    <ul ref={listRef} className="flex flex-col" style={{ gap }} onContextMenu={(e) => drag && e.preventDefault()}>
      {items.map((item, i) => {
        const fixed = Boolean(isFixed?.(item))
        const isDragged = drag?.id === item.id
        let shift = 0
        if (drag && !isDragged) {
          const h = geo.current.heights[drag.from] + gap
          if (drag.from < drag.to && i > drag.from && i <= drag.to) shift = -h
          if (drag.to < drag.from && i >= drag.to && i < drag.from) shift = h
        }
        const handle: HandleProps = {
          className: 'reorder-handle',
          'aria-label': 'Drag to reorder',
          onPointerDown: (e) => {
            e.stopPropagation()
            cancelHold()
            begin(item.id, e.clientY)
          },
        }
        return (
          <li
            key={item.id}
            ref={(el) => {
              if (el) els.current.set(item.id, el)
              else els.current.delete(item.id)
            }}
            className={`${fixed ? '' : 'reorder-item'} ${isDragged ? (drag!.settling ? 'is-settling' : 'is-dragging') : drag ? 'is-shifting' : ''}`}
            style={{ transform: isDragged ? `translateY(${drag!.dy}px)` : shift ? `translateY(${shift}px)` : undefined, zIndex: isDragged ? 20 : undefined, position: isDragged ? 'relative' : undefined }}
            onPointerDown={fixed ? undefined : startHold(item.id)}
            onPointerMove={fixed ? undefined : watchHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onPointerLeave={cancelHold}
          >
            {renderItem(item, handle, isDragged && !drag!.settling)}
          </li>
        )
      })}
    </ul>
  )
}
