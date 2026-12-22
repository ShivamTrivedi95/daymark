import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { layoutDay, layoutSpans, type Placed } from '../engine/layout'
import type { CalendarRow, Occurrence } from '../engine/model'
import { dateSpanOverlaps, dayBounds, isWeekend, segmentOnDay, wallMinutes, type DaySegment, type PlainDate } from '../engine/time'
import type { EventColor } from '../theme/engine'
import { Temporal } from '../lib/temporal'
import { fullDate, hourLabel, time, timeRange, weekday, zoneLabel } from './format'
import { msToDate } from '../engine/time'
import { useNow } from './hooks'
import type { DraftInit } from './EventPanel'
import { keyboardMove, useGridDrag } from './gridDrag'
import { deleteOccurrence, moveOccurrence } from '../data/mutations'
import { Repeat } from './icons'

/*
  The time grid. One scroll container holds the day headers (sticky), the all-day strip (sticky) and
  the hours, so columns can never drift out of line with their headers, whatever the scrollbar does.
  Blocks are absolutely positioned in rem against --hour, so density and 4K scaling are one variable.
*/

type Props = {
  days: PlainDate[]
  today: PlainDate
  tz: string
  hour12: boolean
  occurrences: Occurrence[]
  calendars: CalendarRow[]
  workStart: number
  workEnd: number
  /** Which way the last navigation went, for the slide. */
  direction: number
  compact: boolean
  onOpen: (o: Occurrence, el: HTMLElement) => void
  onEdit: (o: Occurrence, el: HTMLElement) => void
  /** A new event: drawn by dragging, or a click on empty time (`tap`). */
  onCreate: (init: DraftInit, tap?: boolean, el?: HTMLElement) => void
  /** The new event being edited, drawn where it will land. */
  draft: DraftInit | null
  draftRef: (el: HTMLElement | null) => void
}

/** Shortest drawn block, in minutes of grid. Layout uses the same number so short events never hide others. */
const MIN_MINUTES = 20
const MAX_ALLDAY_ROWS = 3
/**
 * Blocks mounted per commit. A normal week fits in one; a packed one (the 2,000-event stress week) is drawn
 * nearest-first in chunks, one per task, so the browser can paint and answer input between them.
 */
const CHUNK = 120

export function WeekGrid(p: Props) {
  const { days, tz } = p
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
  const now = useNow()
  const byKey = useMemo(() => new Map(p.occurrences.map((o) => [o.key, o])), [p.occurrences])
  const { onCreate, onOpen: open, onEdit } = p
  const drag = useGridDrag({
    scroller,
    days,
    tz,
    byKey,
    onMove: (o, start, end, copy) => void moveOccurrence(o, start, end, tz, { copy }),
    onCreate: (start, end) => onCreate({ allDay: false, start, end }),
    onTapEmpty: (start) => onCreate({ allDay: false, start, end: start + 3_600_000 }, true),
  })
  const { suppressClick } = drag
  const onOpen = useCallback((o: Occurrence, el: HTMLElement) => !suppressClick() && open(o, el), [open, suppressClick])

  const onDoubleClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    const o = el && byKey.get(el.dataset.key!)
    if (o && el) onEdit(o, el)
  }

  // Keyboard parity with the mouse: Alt+arrows move, Alt+Shift+arrows change the end, Delete deletes, E edits.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    const o = el && byKey.get(el.dataset.key!)
    if (!o || !el) return
    if (e.key === 'Delete' || e.key === 'Backspace') void deleteOccurrence(o, tz)
    else if (e.key === 'e' && !e.altKey && !e.metaKey && !e.ctrlKey) onEdit(o, el)
    else {
      const m = keyboardMove(e, o, tz)
      if (!m) return
      void moveOccurrence(o, m.start, m.end, tz).then(() => refocus(o.key))
    }
    e.preventDefault()
  }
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
      return layoutDay(segs.map((x) => ({ key: x.o.key, top: x.s.top, bottom: x.s.bottom })), MIN_MINUTES).map((pl) => ({ pl, ...byKey.get(pl.key)!, rank: 0 }))
    })
    const all = laid.flat()
    if (all.length > CHUNK) {
      const dist = (x: (typeof all)[number]) => Math.max(0, x.pl.top - focus, focus - Math.max(x.pl.bottom, x.pl.top + MIN_MINUTES))
      all.sort((a, b) => dist(a) - dist(b)).forEach((x, i) => (x.rank = i))
    }
    return { laid, total: all.length }
  }, [days, timed, tz, focus])

  const viewKey = `${days[0]}|${days.length}`
  const [mount, setMount] = useState({ key: viewKey, limit: CHUNK })
  if (mount.key !== viewKey) setMount({ key: viewKey, limit: CHUNK })
  const limit = mount.key === viewKey ? mount.limit : CHUNK
  useEffect(() => {
    if (limit >= columnsLaid.total) return
    const id = setTimeout(() => setMount((m) => ({ ...m, limit: m.limit + CHUNK })), 0)
    return () => clearTimeout(id)
  }, [limit, columnsLaid.total])

  const visibleRows = Math.min(allDay.rows, MAX_ALLDAY_ROWS)
  const hiddenByDay = days.map((_, i) => allDay.placed.filter((s) => s.row >= MAX_ALLDAY_ROWS && s.from <= i && s.to > i).length)
  const stripRows = (allDay.rows > MAX_ALLDAY_ROWS ? MAX_ALLDAY_ROWS + 1 : visibleRows) + (p.draft?.allDay && allDay.rows < MAX_ALLDAY_ROWS ? 1 : 0)
  const cols = `var(--gutter) repeat(${days.length}, minmax(0, 1fr))`
  const todayIndex = days.findIndex((d) => d.equals(p.today))

  return (
    <div ref={scroller} className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-testid="grid">
      {/* Day headers and the all-day strip stay pinned while the hours scroll under them. */}
      <div className="sticky top-0 z-30 bg-bg">
        <div className="grid" style={{ gridTemplateColumns: cols }}>
          <div className="hidden items-end justify-end whitespace-nowrap pb-1.5 pr-2 text-2xs text-subtle tnum sm:flex" title={tz}>
            {zoneLabel(tz)}
          </div>
          {days.map((d, i) => {
            const isToday = i === todayIndex
            return (
              <div key={d.toString()} data-slide className={`flex items-baseline gap-1.5 px-2 pb-1.5 pt-2.5 ${p.compact ? 'flex-col items-center gap-0.5' : ''}`} aria-label={fullDate(d)}>
                <span className={`text-2xs font-medium uppercase tracking-wide ${isToday ? 'text-accent-text' : 'text-muted'}`}>{weekday(d, p.compact && days.length > 3 ? 'narrow' : 'short')}</span>
                <span
                  className={`tnum grid min-w-7 place-items-center rounded-full px-1 text-lg font-semibold leading-7 ${isToday ? 'bg-accent text-accent-fg' : isWeekend(d) ? 'text-muted' : 'text-fg'}`}
                  aria-current={isToday ? 'date' : undefined}
                >
                  {d.day}
                </span>
              </div>
            )
          })}
        </div>

        <div className="grid border-b border-line-strong" style={{ gridTemplateColumns: cols }}>
          <div className="flex items-start justify-end pr-2 pt-1 text-2xs text-subtle">{stripRows ? 'All day' : ''}</div>
          <div className="relative col-span-full col-start-2 grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, minHeight: `calc(${stripRows} * (var(--allday-row) + 2px) + 6px)` }}>
            {days.map((d, i) => (
              <div
                key={d.toString()}
                className="border-l border-line"
                style={{ gridColumn: i + 1, gridRow: '1 / -1' }}
                onClick={() => onCreate({ allDay: true, start: dayBounds(d, tz)[0], end: dayBounds(d, tz)[1] }, true)}
              />
            ))}
            <div className="pointer-events-none absolute inset-x-0 top-[3px] grid gap-y-[2px]" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, gridAutoRows: 'var(--allday-row)' }}>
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
                const c = p.draft.calendarId ? colorOf.get(p.draft.calendarId) : undefined
                return (
                  <div ref={p.draftRef} className={`ev-${c ?? 'blue'} mx-[3px] flex items-center rounded-[5px] px-2 text-2xs font-semibold outline-dashed outline-[1.5px] -outline-offset-[1.5px]`} style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: Math.min(allDay.rows, MAX_ALLDAY_ROWS) + 1, background: `var(--ev-${c ?? 'blue'}-fill)`, color: `var(--ev-${c ?? 'blue'}-text)`, outlineColor: `var(--ev-${c ?? 'blue'}-stripe)` }}>
                    <span className="truncate">{p.draft.title || 'New event'}</span>
                  </div>
                )
              })()}
              {hiddenByDay.map((n, i) =>
                n ? (
                  <div key={i} className="px-1.5 text-2xs font-medium text-muted" style={{ gridColumn: i + 1, gridRow: MAX_ALLDAY_ROWS + 1 }}>
                    {n} more
                  </div>
                ) : null,
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Hours */}
      <div className="relative grid select-none [-webkit-touch-callout:none]" style={{ gridTemplateColumns: cols }} onPointerDown={drag.onPointerDown} onKeyDown={onKeyDown} onDoubleClick={onDoubleClick}>
        <div aria-hidden className="relative">
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} data-hour className="relative h-(--hour)">
              {h > 0 && <span className="tnum absolute -top-2 right-1.5 whitespace-nowrap text-2xs text-subtle sm:right-2">{hourLabel(h, p.hour12)}</span>}
            </div>
          ))}
        </div>
        <div ref={columns} className="contents">
          {days.map((d, i) => (
            <DayColumn
              key={d.toString()}
              date={d}
              tz={tz}
              hour12={p.hour12}
              placed={columnsLaid.laid[i]}
              limit={limit}
              colorOf={colorOf}
              isToday={i === todayIndex}
              now={now}
              workStart={p.workStart}
              workEnd={p.workEnd}
              onOpen={onOpen}
            />
          ))}
        </div>
        {/* What's being dragged, and a new event while it's being edited, above everything else. */}
        <div className="pointer-events-none absolute inset-0 z-20 grid" style={{ gridTemplateColumns: cols }}>
          {drag.preview && <Ghost start={drag.preview.start} end={drag.preview.end} days={days} tz={tz} hour12={p.hour12} title={drag.preview.o?.title ?? 'New event'} color={drag.preview.o ? (drag.preview.o.color ?? colorOf.get(drag.preview.o.calendarId) ?? 'blue') : (colorOf.values().next().value ?? 'blue')} />}
          {p.draft && !p.draft.allDay && !drag.preview && <Ghost draft start={p.draft.start} end={p.draft.end} days={days} tz={tz} hour12={p.hour12} title={p.draft.title || 'New event'} color={(p.draft.calendarId && colorOf.get(p.draft.calendarId)) || 'blue'} anchorRef={p.draftRef} />}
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
  colorOf: Map<string, EventColor>
  isToday: boolean
  now: number
  workStart: number
  workEnd: number
  onOpen: (o: Occurrence, el: HTMLElement) => void
}

const DayColumn = memo(function DayColumn({ date, tz, hour12, placed, limit, colorOf, isToday, now, workStart, workEnd, onOpen }: DayProps) {
  const offHours = isWeekend(date) ? [[0, 24]] : [[0, workStart], [workEnd, 24]]
  const nowTop = isToday ? wallMinutes(now, tz) : null

  return (
    <div data-slide data-day-col className="relative isolate border-l border-line" role="group" aria-label={fullDate(date)}>
      {offHours.map(([a, b]) => (
        <div key={a} aria-hidden className="absolute inset-x-0 bg-sunken" style={{ top: `calc(var(--hour) * ${a})`, height: `calc(var(--hour) * ${b - a})` }} />
      ))}
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} aria-hidden className="relative h-(--hour) border-t border-line first:border-t-0" />
      ))}
      <div className="absolute inset-0 mr-1.5">
        {placed.map(({ pl, o, s, rank }) => rank < limit && (
          <EventBlock key={o.key} o={o} color={o.color ?? colorOf.get(o.calendarId) ?? 'blue'} top={pl.top} bottom={s.bottom} level={pl.level} index={pl.index} count={pl.count} z={pl.z} clear={pl.clear} tz={tz} hour12={hour12} cutTop={s.startsBefore} cutBottom={s.endsAfter} onOpen={onOpen} />
        ))}
      </div>
      {nowTop !== null && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10" style={{ top: `calc(var(--hour) * ${nowTop / 60})` }}>
          <div className="absolute -left-[5px] -top-[4.5px] size-[9px] rounded-full bg-now" />
          <div className="h-[2px] -translate-y-1/2 bg-now" />
        </div>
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
  onOpen: (o: Occurrence, el: HTMLElement) => void
}

const EventBlock = memo(function EventBlock({ o, color, top, bottom, level, index, count, z, clear, tz, hour12, cutTop, cutBottom, onOpen }: BlockProps) {
  const minutes = Math.max(bottom - top, MIN_MINUTES)
  // A block that another event will cover after 30 minutes only has 30 minutes of room for its title.
  const room = Math.min(minutes, clear)
  const short = room < 40
  const free = !o.busy
  const tentative = o.status === 'tentative'
  const range = timeRange(o.start, o.end, tz, hour12)
  const showsLocation = !short && minutes >= 60 && !!o.location
  // Named by its visible text (so voice control can say what it sees), plus hidden words for what is only shown by colour or pattern.
  const extra = `${o.location && !showsLocation ? `, ${o.location}` : ''}${tentative ? ', tentative' : ''}${free ? ', free' : ''}`

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-key={o.key}
      onClick={(e) => onOpen(o, e.currentTarget)}
      // Colour, free and tentative styling live in shared CSS (.ev in index.css); each block only carries where it sits.
      className={`ev ev-${color} group`}
      data-free={free || undefined}
      data-tentative={tentative || undefined}
      data-cut-top={cutTop || undefined}
      data-cut-bottom={cutBottom || undefined}
      style={{ '--top': top / 60, '--len': minutes / 60, '--level': level, '--at': index / count, '--count': count, zIndex: z + 1 } as React.CSSProperties}
    >
      <span className={`min-w-0 flex-1 px-1.5 ${short ? 'flex h-[calc(var(--hour)*20/60)] flex-wrap content-start items-baseline gap-x-1.5 overflow-hidden py-0 leading-[calc(var(--hour)*20/60)]' : 'py-1'}`}>
        <span className={`block font-semibold ${short ? 'max-w-full truncate text-2xs' : `${room < 70 ? 'line-clamp-1' : room < 100 ? 'line-clamp-2' : 'line-clamp-3'} text-xs leading-[1.2]`}`}>
          {o.title}
        </span>
        {short ? (
          <>
            <span className="sr-only">, {range}</span>
            <span aria-hidden className="tnum shrink-0 text-2xs opacity-85">{time(o.start, tz, hour12)}</span>
          </>
        ) : (
          <span className="tnum mt-0.5 flex items-center gap-1 truncate text-2xs opacity-85">
            <span className="sr-only">, </span>
            {range}
            {o.recurring && <Repeat className="size-2.5 shrink-0" />}
          </span>
        )}
        {showsLocation && <span className="mt-0.5 block truncate text-2xs opacity-85"><span className="sr-only">, </span>{o.location}</span>}
        {extra && <span className="sr-only">{extra}</span>}
      </span>
    </button>
  )
})

function AllDayBar({ o, color, style, clippedStart, clippedEnd, onOpen }: { onOpen: (o: Occurrence, el: HTMLElement) => void; o: Occurrence; color: EventColor; style: React.CSSProperties; clippedStart: boolean; clippedEnd: boolean }) {
  const v = (k: string) => `var(--ev-${color}-${k})`
  const free = !o.busy
  return (
    <button
      type="button"
      aria-label={`${o.title}, all day`}
      aria-haspopup="dialog"
      data-allday
      data-key={o.key}
      onClick={(e) => onOpen(o, e.currentTarget)}
      className="pointer-events-auto mx-[3px] flex min-w-0 items-center gap-1.5 px-2 text-left text-2xs font-semibold"
      style={{
        ...style,
        color: v('text'),
        background: free ? `color-mix(in oklch, ${v('fill')} 55%, var(--bg))` : v('fill'),
        boxShadow: free ? `inset 0 0 0 1px color-mix(in oklch, ${v('stripe')} 45%, transparent)` : undefined,
        borderRadius: `${clippedStart ? 0 : 5}px ${clippedEnd ? 0 : 5}px ${clippedEnd ? 0 : 5}px ${clippedStart ? 0 : 5}px`,
      }}
    >
      {!clippedStart && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: v('stripe') }} />}
      <span className="truncate">{o.title}</span>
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
      <div key={d.toString()} className="relative" style={{ gridColumn: i + 2, gridRow: 1 }}>
        <div className="absolute inset-0 mr-1.5">
          <div
            ref={isFirst ? anchorRef : undefined}
            className={`ev ev-${color} ${draft ? 'ev-draft' : 'ev-ghost'}`}
            data-cut-top={s.startsBefore || undefined}
            data-cut-bottom={s.endsAfter || undefined}
            style={{ '--top': s.top / 60, '--len': Math.max(s.bottom - s.top, 15) / 60, '--level': 0, '--at': 0, '--count': 1 } as React.CSSProperties}
          >
            {isFirst && (
              <span className="min-w-0 flex-1 px-1.5 py-1">
                <span className="block truncate text-xs font-semibold leading-[1.2]">{title}</span>
                <span className="tnum mt-0.5 block truncate text-2xs opacity-85">{timeRange(start, end, tz, hour12)}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    )
  })
}

/** Puts focus back on an event after a keyboard move redraws it, possibly in another column. */
function refocus(key: string, tries = 12) {
  const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
  if (el && document.activeElement !== el) el.focus()
  else if (!el && tries > 0) requestAnimationFrame(() => refocus(key, tries - 1))
}
