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
  /** How far the row has moved, in content pixels (scrolling included). */
  dy: number
  /** Released, and gliding into its slot. */
  settling: boolean
}

const HOLD_MS = 320
const SLOP_PX = 8
/** Distance from the scroll area's top or bottom edge at which dragging starts to scroll. */
const EDGE_PX = 90
/** The floating nav bar covers the bottom of the screen, so the bottom zone starts higher. */
const BOTTOM_EDGE_PX = 170
const MAX_SCROLL_PX_PER_FRAME = 14

/**
 * A vertical list you can rearrange the way you reorder a music queue: press
 * and hold a row (or grab its handle) and drag it; the other rows slide out of
 * the way. Holding near the top or bottom of the screen scrolls the list.
 *
 * Items for which `isFixed` returns true (section headings, say) cannot be
 * picked up, but they move aside like any other row, so a dragged item can be
 * dropped on either side of them, including below the last one or straight
 * after the first. A fixed first item always stays first.
 *
 * `renderItem` receives the order the list would have if the item were dropped
 * now, so a row can show where it is about to land.
 */
export function ReorderList<T extends { id: string }>({
  items,
  gap = 10,
  isFixed,
  renderItem,
  onReorder,
}: {
  items: T[]
  gap?: number
  isFixed?: (item: T) => boolean
  renderItem: (item: T, handle: HandleProps, dragging: boolean, dropOrder: string[] | null) => ReactNode
  onReorder: (ids: string[]) => void
}) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const els = useRef(new Map<string, HTMLLIElement>())
  // Positions are kept in content coordinates (viewport + scroll) so auto-scroll doesn't break them.
  const geo = useRef({ tops: [] as number[], heights: [] as number[], startY: 0, startScroll: 0, minTo: 0 })
  const scroller = useRef<HTMLElement | null>(null)
  const pointerY = useRef(0)
  const frame = useRef(0)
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

  useEffect(
    () => () => {
      cancelHold()
      cancelAnimationFrame(frame.current)
    },
    [],
  )

  function cancelHold() {
    if (hold.current) clearTimeout(hold.current.timer)
    hold.current = null
  }

  const scrollTop = () => scroller.current?.scrollTop ?? 0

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
    scroller.current = (listRef.current?.closest('.scroll-area') as HTMLElement | null) ?? null
    const top = scrollTop()
    const rects = list.map((x) => els.current.get(x.id)?.getBoundingClientRect())
    if (rects.some((r) => !r)) return
    geo.current = { tops: rects.map((r) => r!.top + top), heights: rects.map((r) => r!.height), startY: clientY, startScroll: top, minTo: fixed?.(list[0]) ? 1 : 0 }
    pointerY.current = clientY
    update({ id, from, to: from, dy: 0, settling: false })
    haptic()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    frame.current = requestAnimationFrame(autoScroll)
  }

  /** Re-place the dragged row for the current finger position and scroll offset. */
  function place() {
    const d = dragRef.current
    if (!d || d.settling) return
    const { tops, heights, startY, startScroll, minTo } = geo.current
    const n = tops.length
    const startCenter = tops[d.from] + heights[d.from] / 2
    // The row's centre may travel from the top of the first droppable slot to the
    // bottom of the last row, so it can always pass a short heading at either end.
    const minCenter = tops[minTo] + 1
    const maxCenter = tops[n - 1] + heights[n - 1] - 1
    const raw = pointerY.current + scrollTop() - (startY + startScroll)
    const dy = Math.min(maxCenter - startCenter, Math.max(minCenter - startCenter, raw))
    const center = startCenter + dy

    let to = 0
    for (let i = 0; i < n; i++) if (i !== d.from && tops[i] + heights[i] / 2 < center) to++
    to = Math.max(minTo, to)

    if (to !== d.to) haptic()
    update({ ...d, dy, to })
  }

  function onMove(e: PointerEvent) {
    pointerY.current = e.clientY
    place()
  }

  /** Scrolls the list while the finger rests near its top or bottom edge. */
  function autoScroll() {
    const d = dragRef.current
    const el = scroller.current
    if (!d || d.settling) return
    if (el) {
      const r = el.getBoundingClientRect()
      const y = pointerY.current
      let speed = 0
      if (y < r.top + EDGE_PX) speed = -((r.top + EDGE_PX - y) / EDGE_PX)
      else if (y > r.bottom - BOTTOM_EDGE_PX) speed = (y - (r.bottom - BOTTOM_EDGE_PX)) / BOTTOM_EDGE_PX
      if (speed) {
        const before = el.scrollTop
        el.scrollTop = before + Math.max(-1, Math.min(1, speed)) * MAX_SCROLL_PX_PER_FRAME
        if (el.scrollTop !== before) place()
      }
    }
    frame.current = requestAnimationFrame(autoScroll)
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    cancelAnimationFrame(frame.current)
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
      if (d.to !== d.from) latest.current.onReorder(moved(latest.current.items, d.from, d.to))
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

  const dropOrder = drag ? moved(items, drag.from, drag.to) : null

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
            className={`${fixed ? 'reorder-fixed' : 'reorder-item'} ${isDragged ? (drag!.settling ? 'is-settling' : 'is-dragging') : drag ? 'is-shifting' : ''}`}
            style={{ transform: isDragged ? `translateY(${drag!.dy}px)` : shift ? `translateY(${shift}px)` : undefined, zIndex: isDragged ? 20 : undefined, position: isDragged ? 'relative' : undefined }}
            onPointerDown={fixed ? undefined : startHold(item.id)}
            onPointerMove={fixed ? undefined : watchHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onPointerLeave={cancelHold}
          >
            {renderItem(item, handle, isDragged && !drag!.settling, dropOrder)}
          </li>
        )
      })}
    </ul>
  )
}

function moved<T extends { id: string }>(items: T[], from: number, to: number): string[] {
  const ids = items.map((x) => x.id)
  ids.splice(to, 0, ids.splice(from, 1)[0])
  return ids
}
