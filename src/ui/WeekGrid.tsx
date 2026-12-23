import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { layoutDay, layoutSpans, type Placed } from '../engine/layout'
import type { CalendarRow, DraftInit, Occurrence } from '../engine/model'
import { dateSpanOverlaps, dayBounds, isWeekend, segmentOnDay, wallMinutes, type DaySegment, type PlainDate } from '../engine/time'
import type { EventColor } from '../theme/engine'
import { Temporal } from '../lib/temporal'
import { fullDate, hourLabel, time, timeRange, weekday, zoneCity, zoneLabel } from './format'
import { msToDate } from '../engine/time'
import { useNow } from './hooks'
import { eraseWith, keyboardMove, useGridDrag } from './gridDrag'
import { minMinutes, useHourScale, type Room } from './hourScale'
import { Repeat } from './RepeatIcon'

/*
  The time grid. One scroll container holds the day headers (sticky), the all-day strip (sticky) and
  the hours, so columns can never drift out of line with their headers, whatever the scrollbar does.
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
  /** A sideways swipe: 1 for later, -1 for earlier. */
  onSwipe: (dir: number) => void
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
 * Blocks mounted per commit. A normal week fits in one; a packed one (the 2,000-event stress week) is drawn
 * nearest-first in chunks, one per task, so the browser can paint and answer input between them.
 */
const CHUNK = 120

export function WeekGrid(p: WeekGridProps) {
  const { days, tz } = p
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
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
  // Zoom and swipe need nothing until a finger or wheel arrives, so they load after the first screen.
  const gestures = useRef({ onSwipe: p.onSwipe, onZoom: p.onZoom, density: p.density })
  useEffect(() => void (gestures.current = { onSwipe: p.onSwipe, onZoom: p.onZoom, density: p.density }))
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
  const endExclusive = days[days.length - 1].add({ days: 1 })

  // Open on the working day, not at midnight, the first time; keep the scroll position after that.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const hourPx = el.querySelector<HTMLElement>('[data-hour]')?.offsetHeight ?? 48
    el.scrollTop = Math.max(0, (p.workStart - 0.75) * hourPx)
    setFocus(Math.round(((el.scrollTop + el.clientHeight / 2) / hourPx) * 60))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Moving in time slides the days the way you went; nothing is unmounted, so scroll stays put.
  const key = first.toString()
  const lastKey = useRef(key)
  useLayoutEffect(() => {
    if (lastKey.current === key || !columns.current) return
    lastKey.current = key
    const el = scroller.current
    const hourPx = el?.querySelector<HTMLElement>('[data-hour]')?.offsetHeight
    if (el && hourPx) setFocus(Math.round(((el.scrollTop + el.clientHeight / 2) / hourPx) * 60))
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const el of columns.current.parentElement!.querySelectorAll<HTMLElement>('[data-slide]'))
      el.animate([{ transform: `translateX(${p.direction * 18}px)`, opacity: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
  }, [key, p.direction])

  const allDay = useMemo(() => {
    const items = p.occurrences
      .filter((o) => o.allDay || o.end - o.start >= 86_400_000)
      .filter((o) => (o.allDay ? dateSpanOverlaps(o.startDate!, o.endDate!, first, endExclusive) : true))
      .map((o) => {
        const s = o.allDay ? Temporal.PlainDate.from(o.startDate!) : Temporal.Instant.fromEpochMilliseconds(o.start).toZonedDateTimeISO(tz).toPlainDate()
        const e = o.allDay ? Temporal.PlainDate.from(o.endDate!) : Temporal.Instant.fromEpochMilliseconds(o.end - 1).toZonedDateTimeISO(tz).toPlainDate().add({ days: 1 })
        const from = Math.max(0, days.findIndex((d) => Temporal.PlainDate.compare(d, s) >= 0))
        let to = days.findIndex((d) => Temporal.PlainDate.compare(d, e) >= 0)
        if (to === -1) to = days.length
        return { o, from: Temporal.PlainDate.compare(s, first) < 0 ? 0 : from, to, clippedStart: Temporal.PlainDate.compare(s, first) < 0, clippedEnd: Temporal.PlainDate.compare(e, endExclusive) > 0 }
      })
      .filter((x) => x.to > x.from)
    const placed = layoutSpans(items.map((x) => ({ key: x.o.key, from: x.from, to: x.to })))
    const byKey = new Map(items.map((x) => [x.o.key, x]))
    const rows = Math.max(0, ...placed.map((s) => s.row + 1))
    return { placed: placed.map((s) => ({ ...s, ...byKey.get(s.key)! })), rows }
  }, [p.occurrences, days, first, endExclusive, tz])

  const timed = useMemo(() => p.occurrences.filter((o) => !o.allDay && o.end - o.start < 86_400_000), [p.occurrences])

  // Lay out every column up front (cheap), but mount blocks in priority order: nearest the middle of
  // what's on screen first. Each item gets a rank; a column draws the items whose rank is under the limit.
  const columnsLaid = useMemo(() => {
    const laid = days.map((date) => {
      const bounds = dayBounds(date, tz)
      const segs = timed.flatMap((o) => {
        if (o.end < bounds[0] || o.start > bounds[1]) return []
        const s = segmentOnDay(o.start, o.end, date, tz, bounds)
        return s ? [{ o, s }] : []
      })
      const byKey = new Map(segs.map((x) => [x.o.key, x]))
      return layoutDay(segs.map((x) => ({ key: x.o.key, top: x.s.top, bottom: x.s.bottom })), least).map((pl) => ({ pl, ...byKey.get(pl.key)!, rank: 0 }))
    })
    const all = laid.flat()
    if (all.length > CHUNK) {
      const dist = (x: (typeof all)[number]) => Math.max(0, x.pl.top - focus, focus - Math.max(x.pl.bottom, x.pl.top + least))
      all.sort((a, b) => dist(a) - dist(b)).forEach((x, i) => (x.rank = i))
    }
    return { laid, total: all.length }
  }, [days, timed, tz, focus, least])

  const viewKey = `${days[0]}|${days.length}`
  const [mount, setMount] = useState({ key: viewKey, limit: CHUNK })
  if (mount.key !== viewKey) setMount({ key: viewKey, limit: CHUNK })
  const limit = mount.key === viewKey ? mount.limit : CHUNK
  useEffect(() => {
    if (limit >= columnsLaid.total) return
    const id = setTimeout(() => setMount((m) => ({ ...m, limit: m.limit + CHUNK })), 0)
    return () => clearTimeout(id)
  }, [limit, columnsLaid.total])

  const draftColor = p.draft?.color ?? colorOf.get(p.draft?.calendarId ?? '') ?? 'blue'
  const visibleRows = Math.min(allDay.rows, MAX_ALLDAY_ROWS)
  const hiddenByDay = days.map((_, i) => allDay.placed.filter((s) => s.row >= MAX_ALLDAY_ROWS && s.from <= i && s.to > i).length)
  const stripRows = (allDay.rows > MAX_ALLDAY_ROWS ? MAX_ALLDAY_ROWS + 1 : visibleRows) + (p.draft?.allDay && allDay.rows < MAX_ALLDAY_ROWS ? 1 : 0)
  const todayIndex = days.findIndex((d) => d.equals(p.today))
  const second = p.compact || p.secondZone === tz ? null : p.secondZone
  // Worked out for the first day shown, hour by hour, so half-hour zones and clock changes both come out right.
  const secondHours = useMemo(() => {
    if (!second) return null
    const midnight = dayBounds(first, tz)[0]
    return Array.from({ length: 24 }, (_, h) => time(midnight + h * 3_600_000, second, p.hour12))
  }, [second, first, tz, p.hour12])

  return (
    <div
      ref={scroller}
      className="time-grid scroll-quiet"
      data-testid="grid"
      data-compact={p.compact || undefined}
      data-second-zone={!!second || undefined}
      style={{ '--days': days.length, '--zoom': p.zoom, '--least': least / 60, ...(p.room && { '--room': `${p.room.px}px` }) } as CSSProperties}
    >
      {/* Day headers and the all-day strip stay pinned while the hours scroll under them. */}
      <div className="wk-head">
        <div className="wk-cols">
          <div className="wk-zone zone-label wk-2xs wk-num">
            {second ? (
              <>
                <span className="wk-truncate" title={second}>{zoneCity(second)}</span>
                <span className="wk-truncate" title={tz}>{zoneCity(tz)}</span>
              </>
            ) : <span title={tz}>{zoneLabel(tz)}</span>}
          </div>
          {days.map((d, i) => (
            <div key={d.toString()} data-slide className="wk-day" style={{ gridColumn: i + 2 }} data-today={i === todayIndex || undefined} data-weekend={isWeekend(d) || undefined} aria-label={fullDate(d)}>
              <span className="wk-name wk-2xs">{weekday(d, p.compact && days.length > 3 ? 'narrow' : 'short')}</span>
              <span className="wk-date wk-num" aria-current={i === todayIndex ? 'date' : undefined}>{d.day}</span>
            </div>
          ))}
        </div>

        <div className="wk-cols wk-allday">
          <div className="wk-allday-label wk-2xs">{stripRows ? 'All day' : ''}</div>
          <div className="wk-strip" style={{ '--rows': stripRows } as CSSProperties}>
            {days.map((d, i) => (
              <div
                key={d.toString()}
                className="wk-cell"
                style={{ gridColumn: i + 1 }}
                onClick={onCreate && (() => onCreate({ allDay: true, start: dayBounds(d, tz)[0], end: dayBounds(d, tz)[1] }, true))}
              />
            ))}
            <div className="wk-bars">
              {allDay.placed
                .filter((s) => s.row < MAX_ALLDAY_ROWS)
                .map((s) => (
                  <AllDayBar key={s.key} onOpen={onOpen} o={s.o} color={s.o.color ?? colorOf.get(s.o.calendarId) ?? 'blue'} style={{ gridColumn: `${s.from + 1} / ${s.to + 1}`, gridRow: s.row + 1 }} clippedStart={s.clippedStart} clippedEnd={s.clippedEnd} />
                ))}
              {p.draft?.allDay && (() => {
                const s = msToDate(p.draft.start, tz)
                const e = msToDate(p.draft.end - 1, tz)
                const from = days.findIndex((d) => Temporal.PlainDate.compare(d, s) >= 0)
                const to = days.findLastIndex((d) => Temporal.PlainDate.compare(d, e) <= 0)
                if (from === -1 || to < from) return null
                return (
                  <div ref={p.draftRef} data-draft className={`wk-bar ev-${draftColor}`} style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: Math.min(allDay.rows, MAX_ALLDAY_ROWS) + 1 }}>
                    <span className="wk-truncate">{p.draft.title || 'New event'}</span>
                  </div>
                )
              })()}
              {hiddenByDay.map((n, i) =>
                n ? <div key={i} className="wk-more wk-2xs" style={{ gridColumn: i + 1, gridRow: MAX_ALLDAY_ROWS + 1 }}>{n} more</div> : null,
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Hours */}
      <div className="wk-cols wk-hours" onPointerDown={(e) => eraseWith(e, byKey, remove) || drag.onPointerDown(e)} onKeyDown={onKeyDown} onDoubleClick={onDoubleClick}>
        <div aria-hidden>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} data-hour className="wk-hour">
              {h > 0 && secondHours && <span className="wk-second wk-2xs wk-num" data-second-zone>{secondHours[h]}</span>}
              {h > 0 && <span className="wk-2xs wk-num">{hourLabel(h, p.hour12)}</span>}
            </div>
          ))}
        </div>
        <div ref={columns} className="wk-columns">
          {days.map((d, i) => (
            <DayColumn
              key={d.toString()}
              date={d}
              tz={tz}
              hour12={p.hour12}
              placed={columnsLaid.laid[i]}
              limit={limit}
              scale={scale}
              held={held && !drag.preview && columnsLaid.laid[i].some((x) => x.o.key === held) ? held : null}
              colorOf={colorOf}
              locked={onMove ? locked : ALL}
              isToday={i === todayIndex}
              now={now}
              workStart={p.workStart}
              workEnd={p.workEnd}
              onOpen={onOpen}
            />
          ))}
        </div>
        {/* What's being dragged, and a new event while it's being edited, above everything else. */}
        <div className="wk-over wk-cols">
          {drag.preview && <Ghost start={drag.preview.start} end={drag.preview.end} days={days} tz={tz} hour12={p.hour12} title={drag.preview.o?.title ?? 'New event'} color={drag.preview.o ? (drag.preview.o.color ?? colorOf.get(drag.preview.o.calendarId) ?? 'blue') : (colorOf.values().next().value ?? 'blue')} />}
          {p.draft && !p.draft.allDay && !drag.preview && <Ghost draft start={p.draft.start} end={p.draft.end} days={days} tz={tz} hour12={p.hour12} title={p.draft.title || 'New event'} color={draftColor} anchorRef={p.draftRef} />}
        </div>
      </div>
    </div>
  )
}

type DayProps = {
  date: PlainDate
  tz: string
  hour12: boolean
  placed: { pl: Placed; o: Occurrence; s: DaySegment; rank: number }[]
  limit: number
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

const DayColumn = memo(function DayColumn({ date, tz, hour12, placed, limit, scale, held, colorOf, locked, isToday, now, workStart, workEnd, onOpen }: DayProps) {
  const grip = held ? placed.find((x) => x.o.key === held) : null
  const offHours = isWeekend(date) ? [[0, 24]] : [[0, workStart], [workEnd, 24]]
  const nowTop = isToday ? wallMinutes(now, tz) : null

  return (
    <div data-slide data-day-col className="wk-column" role="group" aria-label={fullDate(date)}>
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
            {range}
            {o.recurring && <Repeat />}
          </span>
        )}
        {showsLocation && <span className="wk-meta wk-where wk-truncate"><span className="wk-sr">, </span>{o.location}</span>}
        {extra && <span className="wk-sr">{extra}</span>}
      </span>
    </button>
  )
})

function AllDayBar({ o, color, style, clippedStart, clippedEnd, onOpen }: { onOpen: (o: Occurrence, el: HTMLElement) => void; o: Occurrence; color: EventColor; style: CSSProperties; clippedStart: boolean; clippedEnd: boolean }) {
  return (
    <button
      type="button"
      aria-label={`${o.title}, all day`}
      aria-haspopup="dialog"
      data-allday
      data-key={o.key}
      data-free={!o.busy || undefined}
      data-cut-start={clippedStart || undefined}
      data-cut-end={clippedEnd || undefined}
      onClick={(e) => onOpen(o, e.currentTarget)}
      className={`wk-bar ev-${color}`}
      style={style}
    >
      <span className="wk-truncate">{o.title}</span>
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
      <div key={d.toString()} style={{ gridColumn: i + 2 }}>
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
