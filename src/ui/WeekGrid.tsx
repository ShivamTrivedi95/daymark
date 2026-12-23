import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type FocusEvent } from 'react'
import { layoutDay, layoutSpans, type Placed } from '../engine/layout'
import type { CalendarRow, DraftInit, Occurrence } from '../engine/model'
import { dayBounds, isWeekend, segmentOnDay, wallMinutes, type DaySegment, type PlainDate } from '../engine/time'
import type { EventColor } from '../theme/engine'
import { Temporal } from '../lib/temporal'
import { fullDate, hourLabel, time, timeRange, weekday, zoneCity, zoneLabel } from './format'
import { msToDate } from '../engine/time'
import { useNow } from './hooks'
import { eraseWith, keyboardMove, useGridDrag } from './gridDrag'
import { usePager, whenStill } from './pager'
import { minMinutes, useHourScale, type Room } from './hourScale'
import { Repeat } from './RepeatIcon'

/*
  The time grid. One scroll container holds the day headers (sticky), the all-day strip (sticky) and
  the hours, so columns can never drift out of line with their headers, whatever the scrollbar does.
  Sideways it's one endless row of days (pager.ts): swiping scrolls it, with the days either side already drawn.
  Blocks are absolutely positioned in rem against --hour, so density and 4K scaling are one variable.

  It knows nothing about where events are kept: it's given them, and says what someone did. That's what lets
  the same file be Daymark's own week and the week view other projects install (packages/week).
*/

export type WeekGridProps = {
  days: PlainDate[]
  today: PlainDate
  tz: string
  hour12: boolean
  occurrences: Occurrence[]
  calendars: Pick<CalendarRow, 'id' | 'color'>[]
  workStart: number
  workEnd: number
  /** Another zone's hours, shown beside this one's. */
  secondZone: string | null
  defaultLength: number
  /** Which way the last navigation went, for the slide. */
  direction: number
  compact: boolean
  density: number
  textSize: number
  zoom: number
  onZoom: (zoom: number) => void
  /** Saturdays and Sundays are part of the row. */
  weekends?: boolean
  /** Swiping settles on whole weeks, or on any day. */
  byWeek?: boolean
  /** Scrolled sideways, so that this is now the first day. */
  onScrollTo: (first: PlainDate) => void
  /** Dropped somewhere else, or an edge was pulled. Left out, nothing can be dragged. */
  onMove?: (o: Occurrence, start: number, end: number, copy: boolean) => unknown
  onDelete?: (o: Occurrence) => unknown
  /** Events that can be opened but not changed. */
  locked?: (o: Occurrence) => boolean
  /** The height the hours can fill, when that isn't the window's, and the page's own text size. */
  room?: Room
  onOpen: (o: Occurrence, el: HTMLElement) => void
  onEdit: (o: Occurrence, el: HTMLElement) => void
  /** A new event: drawn by dragging, or a click on empty time (`tap`). */
  onCreate?: (init: DraftInit, tap?: boolean) => void
  /** The new event being edited, drawn where it will land. */
  draft: DraftInit | null
  draftRef?: (el: HTMLElement | null) => void
}

const MAX_ALLDAY_ROWS = 3
const ALL = () => true
/**
 * Blocks a day mounts per commit. A normal day fits in one; a packed one (the 2,000-event stress week) is drawn
 * nearest-first in chunks, so the browser can paint and answer input between them.
 */
const CHUNK = 18
/** And how many more at a time once it's in view, one day per frame. */
const MORE = 30

/** Days as numbers, so the row can go on for ever. Without weekends, Friday is next to Monday. */
const MONDAY = Temporal.PlainDate.from('1970-01-05')
const cellOf = (d: PlainDate, weekends: boolean) => {
  const n = MONDAY.until(d).days
  const w = Math.floor(n / 7)
  return weekends ? n : w * 5 + Math.min(n - w * 7, 5)
}
const dateOf = (cell: number, weekends: boolean) => {
  const w = Math.floor(cell / 5)
  return MONDAY.add({ days: weekends ? cell : w * 7 + cell - w * 5 })
}

type Block = { pl: Placed; o: Occurrence; s: DaySegment; rank: number }

/** Lays out one day at a time and remembers it, so scrolling along only works out the days that are new. */
function dayLayouts(timed: Occurrence[], tz: string, least: number, focus: number) {
  const done = new Map<string, Block[]>()
  return (date: PlainDate): Block[] => {
    const key = date.toString()
    const had = done.get(key)
    if (had) return had
    const bounds = dayBounds(date, tz)
    const segs = timed.flatMap((o) => {
      if (o.end < bounds[0] || o.start > bounds[1]) return []
      const s = segmentOnDay(o.start, o.end, date, tz, bounds)
      return s ? [{ o, s }] : []
    })
    const byKey = new Map(segs.map((x) => [x.o.key, x]))
    const laid = layoutDay(segs.map((x) => ({ key: x.o.key, top: x.s.top, bottom: x.s.bottom })), least).map((pl) => ({ pl, ...byKey.get(pl.key)!, rank: 0 }))
    // Blocks mount nearest the middle of the screen first: a day draws those whose rank is under its limit.
    if (laid.length > CHUNK) {
      const dist = (x: Block) => Math.max(0, x.pl.top - focus, focus - Math.max(x.pl.bottom, x.pl.top + least))
      ;[...laid].sort((a, b) => dist(a) - dist(b)).forEach((x, i) => (x.rank = i))
    }
    done.set(key, laid)
    return laid
  }
}

export function WeekGrid(p: WeekGridProps) {
  const { days, tz } = p
  const scroller = useRef<HTMLDivElement>(null)
  const now = useNow()
  const scale = useHourScale(p.density, p.zoom, p.textSize, p.room)
  // Layout uses the drawn height too, so short events never hide others.
  const least = minMinutes(scale)
  // Picked up with a press and hold, and put down where it was: shows grips to change its times by touch.
  const [held, setHeld] = useState<string | null>(null)
  const byKey = useMemo(() => new Map(p.occurrences.map((o) => [o.key, o])), [p.occurrences])
  const { onCreate, onOpen: open, onEdit, onMove, onDelete, locked } = p
  const fixed = (o: Occurrence) => !onMove || !!locked?.(o)
  const remove = (o: Occurrence) => void (onDelete && !locked?.(o) && onDelete(o))
  const drag = useGridDrag({
    scroller,
    days,
    tz,
    byKey,
    fixed,
    onMove: (o, start, end, copy) => void onMove?.(o, start, end, copy),
    held,
    onHold: setHeld,
    onCreate: onCreate && ((start, end) => onCreate({ allDay: false, start, end })),
    onTapEmpty: onCreate && ((start) => onCreate({ allDay: false, start, end: start + p.defaultLength * 60_000 }, true)),
  })
  const { suppressClick } = drag
  const onOpen = useCallback((o: Occurrence, el: HTMLElement) => !suppressClick() && open(o, el), [open, suppressClick])

  const onDoubleClick = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    const o = el && byKey.get(el.dataset.key!)
    if (o && el) onEdit(o, el)
  }

  // Keyboard parity with the mouse: Alt+arrows move, Alt+Shift+arrows change the end, Delete deletes, E edits.
  const onKeyDown = (e: KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    const o = el && byKey.get(el.dataset.key!)
    if (!o || !el) return
    if (e.key === 'Delete' || e.key === 'Backspace') remove(o)
    else if (e.key === 'e' && !e.altKey && !e.metaKey && !e.ctrlKey) onEdit(o, el)
    else {
      const m = keyboardMove(e, o, tz)
      if (!m || fixed(o)) return
      void Promise.resolve(onMove!(o, m.start, m.end, false)).then(() => scroller.current && refocus(scroller.current, o.key))
    }
    e.preventDefault()
  }
  // Zoom needs nothing until two fingers or a wheel arrive, so it loads after the first screen.
  const gestures = useRef({ onZoom: p.onZoom, density: p.density })
  useEffect(() => void (gestures.current = { onZoom: p.onZoom, density: p.density }))
  useEffect(() => {
    let detach: (() => void) | undefined
    let live = true
    void import('./gestures').then((m) => live && scroller.current && (detach = m.attachGestures(scroller.current, () => gestures.current)))
    return () => ((live = false), detach?.())
  }, [])

  // A new hour height from the keyboard or settings keeps the middle of the screen where it was.
  // Pinching does its own scrolling, around the fingers, and reports the height it left.
  const hourPx = useRef(0)
  useLayoutEffect(() => {
    const el = scroller.current
    const measure = () => el?.querySelector('[data-hour]')?.getBoundingClientRect().height ?? 0
    const now = measure()
    if (el && hourPx.current && Math.abs(now - hourPx.current) > 0.1) {
      const middle = (el.clientHeight - el.querySelector<HTMLElement>('.wk-head')!.offsetHeight) / 2
      el.scrollTop = (el.scrollTop + middle) * (now / hourPx.current) - middle
    }
    hourPx.current = now
    const zoomed = () => (hourPx.current = measure())
    el?.addEventListener('zoomed', zoomed)
    return () => el?.removeEventListener('zoomed', zoomed)
  }, [p.zoom, p.density, p.textSize, p.room?.px])

  const [focus, setFocus] = useState(p.workStart * 60 + 240)
  const colorOf = useMemo(() => new Map(p.calendars.map((c) => [c.id, c.color])), [p.calendars])
  const first = days[0]

  // Open on the working day, not at midnight, the first time; keep the scroll position after that.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const hourPx = el.querySelector<HTMLElement>('[data-hour]')?.offsetHeight ?? 48
    el.scrollTop = Math.max(0, (p.workStart - 0.75) * hourPx)
    setFocus(Math.round(((el.scrollTop + el.clientHeight / 2) / hourPx) * 60))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Going somewhere too far to scroll to: the days arrive from the way you went. Nothing is unmounted, so the hour stays put.
  const direction = useRef(p.direction)
  useLayoutEffect(() => void (direction.current = p.direction))
  const weekends = p.weekends ?? true
  const start = cellOf(first, weekends)
  const pager = usePager({
    scroller,
    index: start,
    per: days.length,
    step: p.byWeek ? days.length : 1,
    spare: Math.max(days.length, 2),
    onIndex: (i) => p.onScrollTo(dateOf(i, weekends)),
    onJump: () => {
      const el = scroller.current
      const hourPx = el?.querySelector<HTMLElement>('[data-hour]')?.offsetHeight
      if (el && hourPx) setFocus(Math.round(((el.scrollTop + el.clientHeight / 2) / hourPx) * 60))
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      for (const lane of el?.querySelectorAll<HTMLElement>('[data-slide]') ?? [])
        lane.animate([{ transform: `translateX(${direction.current * 24}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    },
  })
  const { cells } = pager
  const range = `${cells[0]}/${cells.length}`
  const drawn = useMemo(() => {
    const [from, count] = range.split('/').map(Number)
    return Array.from({ length: count }, (_, i) => ({ cell: from + i, date: dateOf(from + i, weekends) }))
  }, [range, weekends])
  const shown = (cell: number) => cell >= start && cell < start + days.length

  const allDay = useMemo(() => {
    const begin = drawn[0].cell
    const stop = begin + drawn.length
    const until = start + days.length
    const day = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).toPlainDate()
    const items = p.occurrences
      .filter((o) => o.allDay || o.end - o.start >= 86_400_000)
      .map((o) => ({
        key: o.key,
        o,
        from: cellOf(o.allDay ? Temporal.PlainDate.from(o.startDate!) : day(o.start), weekends),
        to: cellOf(o.allDay ? Temporal.PlainDate.from(o.endDate!) : day(o.end - 1).add({ days: 1 }), weekends),
      }))
      .filter((x) => x.to > x.from && x.to > begin && x.from < stop)
    // The days in view get their lines first, so what's off screen never leaves a gap. The rest fit in around them.
    const inView = items.filter((x) => x.to > start && x.from < until)
    const row = new Map(layoutSpans(inView.map((x) => ({ key: x.key, from: Math.max(x.from, start), to: Math.min(x.to, until) }))).map((x) => [x.key, x.row]))
    const taken: [number, number][][] = []
    const take = (r: number, x: (typeof items)[number]) => ((taken[r] ??= []).push([x.from, x.to]), r)
    for (const x of inView) take(row.get(x.key)!, x)
    for (const x of items.filter((x) => !row.has(x.key)).sort((a, b) => a.from - b.from || b.to - a.to || (a.key < b.key ? -1 : 1))) {
      let r = 0
      while (taken[r]?.some(([a, b]) => a < x.to && b > x.from)) r++
      row.set(x.key, take(r, x))
    }
    const rows = Math.max(0, ...inView.map((x) => row.get(x.key)! + 1))
    // One bar can cross what's in view and what's beside it. The part in view is the button; the rest is scenery.
    const placed = items.flatMap((x) =>
      [[begin, start], [start, until], [until, stop]].flatMap(([a, b]) => {
        const from = Math.max(x.from, a)
        const to = Math.min(x.to, b)
        return to > from ? [{ ...x, row: row.get(x.key)!, from, to, clippedStart: x.from < from, clippedEnd: x.to > to, live: a === start }] : []
      }),
    )
    return { placed, rows }
  }, [p.occurrences, drawn, start, days.length, weekends, tz])

  const timed = useMemo(() => p.occurrences.filter((o) => !o.allDay && o.end - o.start < 86_400_000), [p.occurrences])
  const layoutOf = useMemo(() => dayLayouts(timed, tz, least, focus), [timed, tz, least, focus])

  const draftColor = p.draft?.color ?? colorOf.get(p.draft?.calendarId ?? '') ?? 'blue'
  const visibleRows = Math.min(allDay.rows, MAX_ALLDAY_ROWS)
  const hiddenByDay = days.map((_, i) => allDay.placed.filter((s) => s.live && s.row >= MAX_ALLDAY_ROWS && s.from <= start + i && s.to > start + i).length)
  const stripRows = (allDay.rows > MAX_ALLDAY_ROWS ? MAX_ALLDAY_ROWS + 1 : visibleRows) + (p.draft?.allDay && allDay.rows < MAX_ALLDAY_ROWS ? 1 : 0)
  const place = (cell: number, count = 1) => ({ '--i': pager.at(cell), '--n': count }) as CSSProperties
  const second = p.compact || p.secondZone === tz ? null : p.secondZone
  // Worked out for the first day shown, hour by hour, so half-hour zones and clock changes both come out right.
  const secondHours = useMemo(() => {
    if (!second) return null
    const midnight = dayBounds(first, tz)[0]
    return Array.from({ length: 24 }, (_, h) => time(midnight + h * 3_600_000, second, p.hour12))
  }, [second, first, tz, p.hour12])

  // With no event to land on, the calendar itself takes focus, so the arrow keys can still scroll it.
  const empty = !allDay.rows && drawn.every(({ cell, date }) => !shown(cell) || !layoutOf(date).length)

  return (
    <div
      ref={scroller}
      {...(empty && { tabIndex: 0, role: 'group', 'aria-label': 'Hours' })}
      className="time-grid scroll-quiet"
      data-testid="grid"
      onFocus={clearOfHeader}
      data-compact={p.compact || undefined}
      data-second-zone={!!second || undefined}
      style={{ '--days': days.length, '--zoom': p.zoom, '--least': least / 60, ...(p.room && { '--room': `${p.room.px}px` }) } as CSSProperties}
    >
      <div className="wk-track" style={pager.track}>
        {/* Day headers and the all-day strip stay pinned while the hours scroll under them. */}
        <div className="wk-head">
          <div className="wk-row wk-names">
            <div className="wk-pin wk-zone zone-label wk-2xs wk-num" data-pinned>
              {second ? (
                <>
                  <span className="wk-truncate" title={second}>{zoneCity(second)}</span>
                  <span className="wk-truncate" title={tz}>{zoneCity(tz)}</span>
                </>
              ) : <span title={tz}>{zoneLabel(tz)}</span>}
            </div>
            <div className="wk-lane" data-slide>
              {pager.stops.map((c) => <i key={c} className="wk-stop" data-whole={days.length === 1 || p.byWeek || undefined} style={place(c)} />)}
              {drawn.map(({ cell, date: d }) => {
                const isToday = d.equals(p.today)
                return (
                  <div key={cell} className="wk-cell wk-day" inert={!shown(cell)} aria-hidden={!shown(cell) || undefined} style={place(cell)} data-today={isToday || undefined} data-weekend={isWeekend(d) || undefined} aria-label={fullDate(d)}>
                    <span className="wk-name wk-2xs">{weekday(d, p.compact && days.length > 3 ? 'narrow' : 'short')}</span>
                    <span className="wk-date wk-num" aria-current={isToday ? 'date' : undefined}>{d.day}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="wk-row wk-allday" style={{ '--rows': stripRows } as CSSProperties}>
            <div className="wk-pin wk-allday-label wk-2xs">{stripRows ? 'All day' : ''}</div>
            <div className="wk-lane" data-slide>
              {drawn.map(({ cell, date: d }) => (
                <div
                  key={cell}
                  className="wk-cell wk-allday-cell"
                  style={place(cell)}
                  onClick={onCreate && shown(cell) ? () => onCreate({ allDay: true, start: dayBounds(d, tz)[0], end: dayBounds(d, tz)[1] }, true) : undefined}
                />
              ))}
              {allDay.placed
                .filter((s) => s.row < MAX_ALLDAY_ROWS)
                .map((s) => (
                  <AllDayBar key={`${s.key}${s.live ? '' : s.from < start ? '<' : '>'}`} onOpen={onOpen} o={s.o} live={s.live} titled={s.live || !s.clippedStart} color={s.o.color ?? colorOf.get(s.o.calendarId) ?? 'blue'} style={{ ...place(s.from, s.to - s.from), '--row': s.row } as CSSProperties} clippedStart={s.clippedStart} clippedEnd={s.clippedEnd} />
                ))}
              {p.draft?.allDay && (() => {
                const from = Math.max(start, cellOf(msToDate(p.draft.start, tz), weekends))
                const to = Math.min(start + days.length, cellOf(msToDate(p.draft.end - 1, tz).add({ days: 1 }), weekends))
                if (to <= from) return null
                return (
                  <div ref={p.draftRef} data-draft className={`wk-cell wk-bar ev-${draftColor}`} style={{ ...place(from, to - from), '--row': Math.min(allDay.rows, MAX_ALLDAY_ROWS) } as CSSProperties}>
                    <span className="wk-truncate">{p.draft.title || 'New event'}</span>
                  </div>
                )
              })()}
              {hiddenByDay.map((n, i) =>
                n ? <div key={i} className="wk-cell wk-more wk-2xs" style={{ ...place(start + i), '--row': MAX_ALLDAY_ROWS } as CSSProperties}>{n} more</div> : null,
              )}
            </div>
          </div>
        </div>

        {/* Hours */}
        <div className="wk-row wk-hours" onPointerDown={(e) => eraseWith(e, byKey, remove) || drag.onPointerDown(e)} onKeyDown={onKeyDown} onDoubleClick={onDoubleClick}>
          <div aria-hidden className="wk-pin">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} data-hour className="wk-hour">
                {h > 0 && secondHours && <span className="wk-second wk-2xs wk-num" data-second-zone>{secondHours[h]}</span>}
                {h > 0 && <span className="wk-2xs wk-num">{hourLabel(h, p.hour12)}</span>}
              </div>
            ))}
          </div>
          <div className="wk-lane" data-slide>
            {drawn.map(({ cell, date }) => {
              const laid = layoutOf(date)
              return (
                <DayColumn
                  key={cell}
                  at={pager.at(cell)}
                  per={days.length}
                  shown={shown(cell)}
                  date={date}
                  tz={tz}
                  hour12={p.hour12}
                  placed={laid}
                  scale={scale}
                  held={held && !drag.preview && laid.some((x) => x.o.key === held) ? held : null}
                  colorOf={colorOf}
                  locked={onMove ? locked : ALL}
                  isToday={date.equals(p.today)}
                  now={now}
                  workStart={p.workStart}
                  workEnd={p.workEnd}
                  onOpen={onOpen}
                />
              )
            })}
            {/* What's being dragged, and a new event while it's being edited, above everything else. */}
            <div className="wk-over" style={place(start, days.length)}>
              {drag.preview && <Ghost start={drag.preview.start} end={drag.preview.end} days={days} tz={tz} hour12={p.hour12} title={drag.preview.o?.title ?? 'New event'} color={drag.preview.o ? (drag.preview.o.color ?? colorOf.get(drag.preview.o.calendarId) ?? 'blue') : (colorOf.values().next().value ?? 'blue')} />}
              {p.draft && !p.draft.allDay && !drag.preview && <Ghost draft start={p.draft.start} end={p.draft.end} days={days} tz={tz} hour12={p.hour12} title={p.draft.title || 'New event'} color={draftColor} anchorRef={p.draftRef} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type DayProps = {
  at: number
  /** Days side by side in view. */
  per: number
  /** In view, rather than waiting beside it. */
  shown: boolean
  date: PlainDate
  tz: string
  hour12: boolean
  placed: Block[]
  scale: number
  held: string | null
  colorOf: Map<string, EventColor>
  locked?: (o: Occurrence) => boolean
  isToday: boolean
  now: number
  workStart: number
  workEnd: number
  onOpen: (o: Occurrence, el: HTMLElement) => void
}

const DayColumn = memo(function DayColumn({ at, per, shown, date, tz, hour12, placed, scale, held, colorOf, locked, isToday, now, workStart, workEnd, onOpen }: DayProps) {
  const grip = held ? placed.find((x) => x.o.key === held) : null
  const offHours = isWeekend(date) ? [[0, 24]] : [[0, workStart], [workEnd, 24]]
  const nowTop = isToday ? wallMinutes(now, tz) : null
  // A packed day fills in once it's in view. Beside it, or when the days change width, it goes back to its nearest
  // few: making hundreds of blocks inert or resizing them all at once would hold up the scroll. Leaving days are
  // tidied after the scroll, one per frame.
  const [drawn, setDrawn] = useState({ per, limit: CHUNK })
  if (drawn.per !== per) setDrawn({ per, limit: CHUNK })
  const { limit } = drawn
  const away = !shown && limit <= CHUNK
  useEffect(() => {
    if (shown ? limit >= placed.length : limit <= CHUNK) return
    return whenStill(() => setDrawn({ per, limit: shown ? limit + MORE : CHUNK }))
  }, [limit, placed.length, shown, per])

  return (
    <div data-day-col={shown || undefined} inert={away} aria-hidden={away || undefined} className="wk-cell wk-column" style={{ '--i': at, '--n': 1 } as CSSProperties} role="group" aria-label={fullDate(date)}>
      {offHours.map(([a, b]) => (
        <div key={a} aria-hidden className="wk-off" style={{ top: `calc(var(--hour) * ${a})`, height: `calc(var(--hour) * ${b - a})` }} />
      ))}
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} aria-hidden className="wk-line" />
      ))}
      <div className="wk-events">
        {placed.map(({ pl, o, s, rank }) => rank < limit && (
          <EventBlock key={o.key} o={o} color={o.color ?? colorOf.get(o.calendarId) ?? 'blue'} top={pl.top} bottom={s.bottom} level={pl.level} index={pl.index} count={pl.count} z={pl.z} clear={pl.clear} tz={tz} hour12={hour12} cutTop={s.startsBefore} cutBottom={s.endsAfter} scale={scale} locked={!!locked?.(o)} onOpen={onOpen} />
        ))}
        {grip && (
          <div aria-hidden className="ev-handles" style={{ '--top': grip.pl.top / 60, '--len': Math.max(grip.s.bottom - grip.pl.top, minMinutes(scale)) / 60, '--level': grip.pl.level, '--at': grip.pl.index / grip.pl.count, '--count': grip.pl.count, zIndex: 999 } as CSSProperties}>
            {!grip.s.startsBefore && <span data-handle="top" data-of={grip.o.key} />}
            {!grip.s.endsAfter && <span data-handle="bottom" data-of={grip.o.key} />}
          </div>
        )}
      </div>
      {nowTop !== null && (
        <div aria-hidden className="wk-now" style={{ top: `calc(var(--hour) * ${nowTop / 60})` }} />
      )}
    </div>
  )
})

type BlockProps = {
  o: Occurrence
  color: EventColor
  top: number
  bottom: number
  level: number
  index: number
  count: number
  z: number
  clear: number
  tz: string
  hour12: boolean
  cutTop: boolean
  cutBottom: boolean
  scale: number
  locked: boolean
  onOpen: (o: Occurrence, el: HTMLElement) => void
}

const EventBlock = memo(function EventBlock({ o, color, top, bottom, level, index, count, z, clear, tz, hour12, cutTop, cutBottom, scale, locked, onOpen }: BlockProps) {
  const minutes = Math.max(bottom - top, minMinutes(scale))
  // A block that another event will cover after 30 minutes only has 30 minutes of room for its title.
  // Counted in minutes at the normal hour height, so a taller or shorter hour fits more or fewer lines.
  const room = Math.min(minutes, clear) * scale
  const short = room < 40
  const free = !o.busy
  const tentative = o.status === 'tentative'
  const range = timeRange(o.start, o.end, tz, hour12)
  const showsLocation = !short && room >= 90 && !!o.location
  // Named by its visible text (so voice control can say what it sees), plus hidden words for what is only shown by colour or pattern.
  const extra = `${o.location && !showsLocation ? `, ${o.location}` : ''}${tentative ? ', tentative' : ''}${free ? ', free' : ''}`

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-key={o.key}
      onClick={(e) => onOpen(o, e.currentTarget)}
      // Colour, free and tentative styling live in shared CSS (.ev in week.css); each block only carries where it sits.
      className={`ev ev-${color}`}
      data-locked={locked || undefined}
      data-free={free || undefined}
      data-tentative={tentative || undefined}
      data-cut-top={cutTop || undefined}
      data-cut-bottom={cutBottom || undefined}
      style={{ '--top': top / 60, '--len': minutes / 60, '--level': level, '--at': index / count, '--count': count, zIndex: z + 1 } as CSSProperties}
    >
      <span className="wk-text" data-short={short || undefined} style={short ? undefined : { paddingBlock: room < 50 ? '0.125rem' : '0.25rem' }}>
        <span className={short ? 'wk-title wk-truncate' : 'wk-title'} style={short ? undefined : ({ '--lines': room < 70 ? 1 : room < 110 ? 2 : 3 } as CSSProperties)}>
          {o.title}
        </span>
        {short ? (
          <>
            <span className="wk-sr">, {range}</span>
            <span aria-hidden className="wk-meta wk-num">{time(o.start, tz, hour12)}</span>
          </>
        ) : (
          <span className="wk-meta wk-when wk-num wk-truncate">
            <span className="wk-sr">, </span>
            <span className="wk-truncate">{range}</span>
            {o.recurring && <Repeat />}
          </span>
        )}
        {showsLocation && <span className="wk-meta wk-where wk-truncate"><span className="wk-sr">, </span>{o.location}</span>}
        {extra && <span className="wk-sr">{extra}</span>}
      </span>
    </button>
  )
})

function AllDayBar({ o, live, titled, color, style, clippedStart, clippedEnd, onOpen }: { live: boolean; titled: boolean; onOpen: (o: Occurrence, el: HTMLElement) => void; o: Occurrence; color: EventColor; style: CSSProperties; clippedStart: boolean; clippedEnd: boolean }) {
  return (
    <button
      type="button"
      aria-label={`${o.title}, all day`}
      aria-haspopup="dialog"
      inert={!live}
      aria-hidden={!live || undefined}
      data-allday
      data-key={live ? o.key : undefined}
      data-free={!o.busy || undefined}
      data-cut-start={clippedStart || undefined}
      data-cut-end={clippedEnd || undefined}
      onClick={(e) => onOpen(o, e.currentTarget)}
      className={`wk-cell wk-bar ev-${color}`}
      style={style}
    >
      {titled && <span className="wk-truncate">{o.title}</span>}
    </button>
  )
}

/** The copy under the pointer while dragging, or a new event being edited, clipped to each day it crosses. */
function Ghost({ start, end, days, tz, hour12, title, color, draft, anchorRef }: { start: number; end: number; days: PlainDate[]; tz: string; hour12: boolean; title: string; color: EventColor; draft?: boolean; anchorRef?: (el: HTMLElement | null) => void }) {
  let first = true
  return days.map((d, i) => {
    const s = segmentOnDay(start, end, d, tz)
    if (!s) return null
    const isFirst = first
    first = false
    return (
      <div key={d.toString()} style={{ gridColumn: i + 1 }}>
        <div className="wk-events">
          <div
            ref={isFirst ? anchorRef : undefined}
            className={`ev ev-${color} ${draft ? 'ev-draft' : 'ev-ghost'}`}
            data-cut-top={s.startsBefore || undefined}
            data-cut-bottom={s.endsAfter || undefined}
            style={{ '--top': s.top / 60, '--len': Math.max(s.bottom - s.top, 15) / 60, '--level': 0, '--at': 0, '--count': 1 } as CSSProperties}
          >
            {isFirst && (
              <span className="wk-text" style={{ paddingBlock: '0.25rem' }}>
                <span className="wk-title wk-truncate">{title}</span>
                <span className="wk-meta wk-where wk-num wk-truncate">{timeRange(start, end, tz, hour12)}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    )
  })
}

/** Puts focus back on an event after a keyboard move redraws it, possibly in another column. */
function refocus(grid: HTMLElement, key: string, tries = 12) {
  const el = grid.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
  if (el && document.activeElement !== el) el.focus()
  else if (!el && tries > 0) requestAnimationFrame(() => refocus(grid, key, tries - 1))
}

/** An event reached by keyboard can be behind the pinned header, which the browser counts as in view. Brings it out. */
function clearOfHeader(e: FocusEvent<HTMLElement>) {
  const el = e.target
  const head = e.currentTarget.querySelector('.wk-head')!
  if (head.contains(el) || !el.matches(':focus-visible')) return
  const hidden = head.getBoundingClientRect().bottom - el.getBoundingClientRect().top
  if (hidden > 0) e.currentTarget.scrollTop -= hidden + 8
}
