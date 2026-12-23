import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { Occurrence } from '../engine/model'
import { wallToMs, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'

/*
  Dragging in the time grid: draw a new event across empty time, move an event (to another day too),
  or pull its top or bottom edge. Alt while dropping makes a copy; Escape cancels.

  - Mouse and pen start after 4 px of movement, so a click still opens the event.
  - Touch starts after a 400 ms press, so a swipe still scrolls; once it starts, the page stops scrolling.
  - Times snap to 15 minutes on the wall clock. React only re-renders when the snapped time changes,
    so the copy under the pointer moves at the screen's own rate however packed the week is.
  - By touch, letting go of a lifted event where it was shows grips on it (`held`), and those resize it.
  - Near the top or bottom edge the grid scrolls by itself, faster the closer you get.
*/

export const SNAP = 15
const LONG_PRESS = 400
const EDGE = 48

export type DragMode = 'move' | 'resize-top' | 'resize-bottom' | 'create'
export type DragPreview = { mode: DragMode; o?: Occurrence; start: number; end: number; copy: boolean }

type Options = {
  scroller: RefObject<HTMLElement | null>
  days: PlainDate[]
  tz: string
  byKey: Map<string, Occurrence>
  onMove: (o: Occurrence, start: number, end: number, copy: boolean) => void
  /** Can be opened but not dragged. */
  fixed: (o: Occurrence) => boolean
  onCreate?: (start: number, end: number) => void
  onTapEmpty?: (start: number) => void
  /** The event showing grips, and how to change which one. */
  held: string | null
  onHold: (key: string | null) => void
}

const at = (date: PlainDate, minutes: number, tz: string) =>
  wallToMs(date.toPlainDateTime({ hour: 0 }).add({ minutes: Math.round(minutes) }).toString({ smallestUnit: 'second' }), tz)

/** When a pen last touched, so the hand resting beside it isn't taken for a finger. */
let penAt = -Infinity

/** The other end of a pen deletes the event it touches (undoable, like every delete). True if it did. */
export function eraseWith(e: ReactPointerEvent, byKey: Map<string, Occurrence>, erase: (o: Occurrence) => void): boolean {
  if (e.pointerType !== 'pen' || e.button !== 5) return false
  const o = byKey.get((e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key ?? '')
  if (o) erase(o)
  return true
}

export function useGridDrag(opts: Options) {
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const optsRef = useRef(opts)
  useEffect(() => void (optsRef.current = opts))
  const suppress = useRef(false)
  const cleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || !e.isPrimary) return
    if (e.pointerType === 'pen') penAt = e.timeStamp
    if (e.pointerType === 'touch' && e.timeStamp - penAt < 500) return
    const target = e.target as HTMLElement
    const colEl = target.closest<HTMLElement>('[data-day-col]')
    if (!colEl) return
    const { days, tz, byKey, held, onHold, fixed, onCreate } = optsRef.current
    const grip = target.closest<HTMLElement>('[data-handle]')
    const block = grip ? colEl.querySelector<HTMLElement>(`.ev[data-key="${CSS.escape(grip.dataset.of!)}"]`) : target.closest<HTMLElement>('.ev[data-key]')
    const o = block ? byKey.get(block.dataset.key!) : undefined
    // Touching anywhere else puts the grips away, and that's all a tap on empty time does then.
    if (held && !grip) onHold(null)
    const dismissing = !!held && !block
    if (block ? !o || fixed(o) : !onCreate) return
    const touch = e.pointerType === 'touch'

    let mode: DragMode = 'create'
    if (grip) mode = grip.dataset.handle === 'top' ? 'resize-top' : 'resize-bottom'
    else if (block) {
      const r = block.getBoundingClientRect()
      // Edge zones shrink on short blocks, so a 15-minute event can still be grabbed in the middle (or clicked).
      // A pen is less exact than a mouse, so its zones are wider.
      const zone = Math.min(e.pointerType === 'pen' ? 12 : 6, r.height / 4)
      mode = !touch && e.clientY - r.top <= zone && !block.dataset.cutTop ? 'resize-top' : !touch && r.bottom - e.clientY <= zone && !block.dataset.cutBottom ? 'resize-bottom' : 'move'
    }

    const cols = [...colEl.parentElement!.querySelectorAll<HTMLElement>('[data-day-col]')]
    const xs = cols.map((c) => c.getBoundingClientRect())
    const hourPx = xs[0].height / 24
    const point = (x: number, y: number) => {
      let col = xs.findIndex((r) => x < r.right)
      if (col === -1) col = xs.length - 1
      const top = cols[0].getBoundingClientRect().top
      return { col: Math.max(0, col), min: Math.min(1440, Math.max(0, ((y - top) / hourPx) * 60)) }
    }
    const startPt = point(e.clientX, e.clientY)
    // Where in the event it was grabbed, so it doesn't jump to put its top under the pointer.
    const grabMin = o ? (at(days[startPt.col], startPt.min, tz) - o.start) / 60_000 : 0
    // A grip is wide, so the edge starts out some way from the finger; keep that distance.
    const gripMin = grip && o ? ((mode === 'resize-top' ? o.start : o.end) - at(days[startPt.col], startPt.min, tz)) / 60_000 : 0
    const snap = (m: number) => Math.round(m / SNAP) * SNAP

    let active = false
    let last = { x: e.clientX, y: e.clientY, alt: e.altKey }
    let current: DragPreview | null = null
    let scrollRaf = 0

    const compute = (): DragPreview => {
      const p = point(last.x, last.y)
      const day = days[p.col]
      if (mode === 'create') {
        const a = snap(startPt.min - SNAP / 2) // the slot you pressed in
        const b = snap(p.min)
        const [s, en] = p.col === startPt.col ? [Math.min(a, b), Math.max(a, b, Math.min(a, b) + SNAP)] : [a, a + SNAP]
        return { mode, start: at(days[startPt.col], s, tz), end: at(days[startPt.col], en === s ? s + SNAP : en, tz), copy: false }
      }
      const ev = o!
      if (mode === 'move') {
        const start = at(day, snap(p.min - grabMin), tz)
        return { mode, o: ev, start, end: start + (ev.end - ev.start), copy: last.alt }
      }
      const t = at(day, snap(p.min + gripMin), tz)
      if (mode === 'resize-bottom') return { mode, o: ev, start: ev.start, end: Math.max(ev.start + SNAP * 60_000, t), copy: false }
      return { mode, o: ev, start: Math.min(ev.end - SNAP * 60_000, t), end: ev.end, copy: false }
    }

    const update = () => {
      const next = compute()
      if (!current || next.start !== current.start || next.end !== current.end || next.copy !== current.copy) {
        current = next
        setPreview(next)
        if (block) block.toggleAttribute('data-lifted', !next.copy)
      }
    }

    const autoScroll = () => {
      const el = optsRef.current.scroller.current
      if (!el || !active) return
      const r = el.getBoundingClientRect()
      const header = el.querySelector<HTMLElement>('.wk-head')?.offsetHeight ?? 0
      const up = r.top + header + EDGE - last.y
      const down = last.y - (r.bottom - EDGE)
      const v = up > 0 ? -Math.min(up, EDGE) / 3 : down > 0 ? Math.min(down, EDGE) / 3 : 0
      if (v) {
        el.scrollTop += v
        update()
      }
      scrollRaf = requestAnimationFrame(autoScroll)
    }

    const activate = () => {
      active = true
      document.documentElement.dataset.dragging = mode
      if (touch) navigator.vibrate?.(8)
      update()
      scrollRaf = requestAnimationFrame(autoScroll)
    }

    // Held still for long enough, and seen to be: a busy phone can freeze for longer than a long press while a swipe
    // waits to be heard, so frames that really ran are counted as well as time.
    let seen = 0
    const wait = () => {
      if (++seen > 15 && performance.now() - e.timeStamp > LONG_PRESS) activate()
      else scrollRaf = requestAnimationFrame(wait)
    }

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      last = { x: ev.clientX, y: ev.clientY, alt: ev.altKey }
      if (!active) {
        const dist = Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY)
        if (touch) {
          if (dist > 8) end(false) // a swipe: let it scroll
        } else if (dist > (mode.startsWith('resize') ? 2 : 4)) activate()
        return
      }
      update()
    }
    const key = (ev: KeyboardEvent) => {
      if (!active) return
      if (ev.key === 'Escape') {
        ev.preventDefault()
        end(false)
      } else if (ev.key === 'Alt') {
        last = { ...last, alt: ev.type === 'keydown' }
        update()
      }
    }
    const stopScroll = (ev: TouchEvent) => active && ev.preventDefault()
    const stopMenu = (ev: Event) => (active || (touch && block)) && ev.preventDefault()

    const end = (commit: boolean, ev?: PointerEvent) => {
      cancelAnimationFrame(scrollRaf)
      remove()
      delete document.documentElement.dataset.dragging
      block?.removeAttribute('data-lifted')
      const o2 = optsRef.current
      if (active) {
        // The click that ends a drag shouldn't also open the event underneath.
        suppress.current = true
        setTimeout(() => (suppress.current = false), 0)
        setPreview(null)
        if (commit && current) {
          if (current.mode === 'create') o2.onCreate?.(current.start, current.end)
          else if (current.start !== o!.start || current.end !== o!.end || current.copy) o2.onMove(o!, current.start, current.end, current.copy)
          else if (touch) o2.onHold(o!.key)
        }
      } else if (commit && !block && !dismissing && ev && ev.type === 'pointerup') {
        // A click (or tap) on empty time starts a new event in that half-hour.
        o2.onTapEmpty?.(at(days[startPt.col], Math.floor(startPt.min / 30) * 30, tz))
      }
    }
    const up = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(true, ev)
    const cancel = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(false)
    // A second finger means a pinch, not a drag.
    const second = (ev: PointerEvent) => ev.pointerId !== e.pointerId && ev.pointerType === 'touch' && end(false)

    const remove = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('pointerdown', second)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('touchmove', stopScroll)
      window.removeEventListener('contextmenu', stopMenu)
      cleanup.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('pointerdown', second)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('touchmove', stopScroll, { passive: false })
    window.addEventListener('contextmenu', stopMenu)
    cleanup.current = remove
    if (grip) activate()
    else if (touch) wait()
  }

  const suppressClick = useCallback(() => suppress.current, [])
  return { preview, onPointerDown, suppressClick }
}

/** Keyboard moves for a focused event: Alt+↑/↓ 15 minutes, Alt+←/→ a day, Alt+Shift+↑/↓ change the end. */
export function keyboardMove(e: { key: string; altKey: boolean; shiftKey: boolean }, o: Occurrence, tz: string): { start: number; end: number } | null {
  if (!e.altKey || o.allDay) return null
  const step = SNAP * 60_000
  // A day on the wall clock, so moving across a daylight-saving change keeps the printed time.
  const byDay = (ms: number, n: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).add({ days: n }).epochMilliseconds
  if (e.shiftKey) {
    if (e.key === 'ArrowDown') return { start: o.start, end: o.end + step }
    if (e.key === 'ArrowUp') return o.end - step > o.start ? { start: o.start, end: o.end - step } : null
    return null
  }
  if (e.key === 'ArrowDown') return { start: o.start + step, end: o.end + step }
  if (e.key === 'ArrowUp') return { start: o.start - step, end: o.end - step }
  if (e.key === 'ArrowRight') return { start: byDay(o.start, 1), end: byDay(o.end, 1) }
  if (e.key === 'ArrowLeft') return { start: byDay(o.start, -1), end: byDay(o.end, -1) }
  return null
}
