import { startTransition, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

/*
  Endless sideways scrolling. Days (or months) sit side by side on one very wide track inside an ordinary
  scroll container, so the browser does the swiping: it follows the finger exactly, keeps its momentum, and
  settles on a day with CSS scroll snap. Only the cells in view and their neighbours are ever drawn, so there
  is always something real on either side and nothing to run out of.

  A cell is a plain number that grows with time. `index` is the first one in view.
*/

/** How many cells the track reaches either way. It's moved along when a scroll ends, long before this runs out. */
const REACH = 420

/*
  Work that can wait until nothing is sliding, then goes one piece per frame, so it never costs a scroll a frame.
*/
const waiting = new Set<() => void>()
let slidingUntil = 0
let frame = 0
const slide = () => void (slidingUntil = performance.now() + 140)
function pump() {
  frame = 0
  const [job] = waiting
  if (!job) return
  if (performance.now() > slidingUntil) {
    waiting.delete(job)
    job()
  }
  if (waiting.size) frame = requestAnimationFrame(pump)
}
export function whenStill(job: () => void) {
  waiting.add(job)
  frame ||= requestAnimationFrame(pump)
  return () => void waiting.delete(job)
}

type Options = {
  scroller: RefObject<HTMLElement | null>
  index: number
  /** Cells side by side in view, and how many a swipe settles on: one day, or a whole week. */
  per: number
  step: number
  /** Cells kept drawn on each side. */
  spare: number
  /** Scrolling reached another first cell. */
  onIndex: (index: number) => void
  /** The view went somewhere too far to scroll to. */
  onJump?: () => void
}

export type Pager = {
  /** The cells to draw, in order. */
  cells: number[]
  /** Where a cell sits on the track, in cells from its start. */
  at: (cell: number) => number
  /** Where a swipe can come to rest. */
  stops: number[]
  track: CSSProperties
}

export function usePager({ scroller, index, per, step, spare, onIndex, onJump }: Options): Pager {
  const [origin, setOrigin] = useState(index)
  const [live, setLive] = useState(index)
  // The neighbours wait until the first screen of a view is up.
  const [ready, setReady] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => startTransition(() => setReady(per)), 60)
    return () => clearTimeout(id)
  }, [per])
  // Further than the track reaches: start a new one there.
  if (Math.abs(index - origin) > REACH - 60) setOrigin(index)

  const state = useRef({ index, given: index, going: null as number | null, left: -1, placed: '', told: [] as number[] })
  const options = useRef({ origin, per, step, onIndex, onJump })
  useLayoutEffect(() => void (options.current = { origin, per, step, onIndex, onJump }))

  const near = Math.abs(index - live) <= per * 2
  // The next neighbours are drawn in the background: where a move goes to is there already, so it can start at once.
  const around = useDeferredValue(index)
  const beside = ready === per && Math.abs(index - around) <= per * 2
  // While it's moving, some to spare around where it is too: the scroll is always a little ahead of what React knows,
  // and can run on before it turns back.
  const inView = index !== live && Math.abs(index - live) <= per * 3 + step ? [index, live - spare, live + spare] : [index]
  const from = Math.min(...inView, ...(beside ? [around - spare] : []))
  const to = Math.max(...inView, ...(beside ? [around + spare] : [])) + per
  const cells = Array.from({ length: to - from }, (_, i) => from + i)
  const stops = cells.filter((c) => (c - index) % step === 0 && c + per <= to)

  useLayoutEffect(() => {
    const el = scroller.current
    const s = state.current
    if (!el) return
    const { origin, per } = options.current
    const left = (i: number) => (i - origin + REACH) * cell(el, per)
    const placed = `${origin}/${per}`
    // Only a date that has changed is an instruction. A swipe can be days ahead of the one drawn.
    const moved = s.index !== index && s.given !== index
    s.given = index
    // Something this scroll reported, only now drawn. The finger may be further on already: don't pull it back.
    const heard = s.told.indexOf(index)
    s.told.splice(0, heard + 1)
    if (s.placed === placed && (!moved || heard >= 0)) return
    s.told = []
    const jump = moved && !near
    const first = !s.placed
    if (moved) s.index = index
    if (s.placed === placed && moved && near && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      s.going = index
      slide()
      el.scrollTo({ left: left(index), behavior: 'smooth' })
      return
    }
    s.placed = placed
    s.going = null
    el.scrollTo({ left: left(s.index), behavior: 'instant' })
    s.left = el.scrollLeft
    setLive(s.index)
    if (jump && !first) options.current.onJump?.()
  }, [scroller, index, origin, per, near])

  useEffect(() => {
    const el = scroller.current!
    const off = new AbortController()
    const s = state.current
    let idle = 0
    const left = (i: number) => (i - options.current.origin + REACH) * cell(el, options.current.per)
    const settled = (e?: Event) => {
      if (s.going !== null && Math.abs(el.scrollLeft - left(s.going)) >= 1.5) {
        // The end of an earlier scroll that this one took over from. If it's quiet and still not there, finish the job.
        if (e) return
        el.scrollTo({ left: left(s.going), behavior: 'instant' })
      }
      clearTimeout(idle)
      s.going = null
      read()
      if (Math.abs(s.index - options.current.origin) > REACH / 2) setOrigin(s.index)
    }
    const read = () => {
      const { origin, per, step, onIndex } = options.current
      const pos = el.scrollLeft / cell(el, per) - REACH + origin
      const at = s.index + Math.round((pos - s.index) / step) * step
      setLive(at)
      if (s.going !== null || at === s.index) return
      s.index = at
      s.told.push(at)
      startTransition(() => onIndex(at))
    }
    const onScroll = () => {
      if (el.scrollLeft === s.left) return // Up and down.
      s.left = el.scrollLeft
      slide()
      if (s.going !== null && Math.abs(s.left - left(s.going)) < 1.5) s.going = null
      read()
      clearTimeout(idle)
      idle = window.setTimeout(settled, 180) // For browsers that don't say when scrolling ends.
    }
    // A finger or a wheel takes over from a scroll that a button started.
    const take = () => void (s.going = null)
    el.addEventListener('scroll', onScroll, { passive: true, signal: off.signal })
    el.addEventListener('scrollend', settled, { signal: off.signal })
    el.addEventListener('touchstart', take, { passive: true, signal: off.signal })
    el.addEventListener('wheel', (e) => e.deltaX && take(), { passive: true, signal: off.signal })
    // Turning the phone or resizing the window changes how wide a day is, not which one you're on.
    const track = el.firstElementChild!
    let width = track.clientWidth
    const watch = new ResizeObserver(() => {
      if (track.clientWidth === width) return
      width = track.clientWidth
      s.going = null
      el.scrollLeft = left(s.index)
      s.left = el.scrollLeft
    })
    watch.observe(track)
    return () => (off.abort(), watch.disconnect(), clearTimeout(idle))
  }, [scroller])

  return { cells, stops, at: (c) => c - origin + REACH, track: { '--cells': REACH * 2 + per } as CSSProperties }
}

/**
 * The width of one cell, measured from the track as it's drawn. Working it out again from the scroller could differ by
 * a few pixels, which is days off this far along the track: every scroll would then report a new date, and set off another.
 */
function cell(el: HTMLElement, per: number): number {
  const pinned = el.querySelector<HTMLElement>('[data-pinned]')?.getBoundingClientRect().width ?? 0
  return (el.firstElementChild!.getBoundingClientRect().width - pinned) / (REACH * 2 + per)
}
