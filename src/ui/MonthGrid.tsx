import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components'
import { moveOccurrence } from '../data/mutations'
import type { CalendarRow, Occurrence } from '../engine/model'
import { dateToMs, dayBounds, isWeekend, monthWeeks, msToDate, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import type { EventColor } from '../theme/engine'
import type { DraftInit } from './EventPanel'
import { fullDate, time, weekday } from './format'
import { usePager } from './pager'

/*
  The month. Each week is one row: all-day and multi-day events run as bars across the days they cover,
  timed events sit under them as one-line chips in start order. How many lines a day shows depends on how
  tall the cells are, so a 4K screen shows more and a phone fewer; the rest fold into "+N more".
  Drag an event to another day to move it (Alt keeps a copy). Months sit side by side and scroll like days do.
*/

type Props = {
  month: PlainDate
  firstDay: number
  today: PlainDate
  tz: string
  hour12: boolean
  occurrences: Occurrence[]
  calendars: CalendarRow[]
  compact: boolean
  direction: number
  density: number
  textSize: number
  /** Scrolled sideways to another month. */
  onScrollTo: (month: PlainDate) => void
  onOpen: (o: Occurrence, el: HTMLElement) => void
  onCreate: (init: DraftInit, tap?: boolean, el?: HTMLElement) => void
  onPickDay: (d: PlainDate) => void
}

type Item = { o: Occurrence; from: number; to: number; row: number; span: boolean; clippedStart: boolean; clippedEnd: boolean }

/** Packs one week: bars first (longest first), then each day's timed events in start order into the first free line. */
function packWeek(week: PlainDate[], occ: Occurrence[], tz: string): { items: Item[]; perDay: number[] } {
  const first = week[0]
  const endEx = week[6].add({ days: 1 })
  const spans: Omit<Item, 'row'>[] = []
  const chips: Omit<Item, 'row'>[] = []
  for (const o of occ) {
    const s = o.allDay ? Temporal.PlainDate.from(o.startDate!) : msToDate(o.start, tz)
    const eEx = o.allDay ? Temporal.PlainDate.from(o.endDate!) : msToDate(Math.max(o.start, o.end - 1), tz).add({ days: 1 })
    if (Temporal.PlainDate.compare(eEx, first) <= 0 || Temporal.PlainDate.compare(s, endEx) >= 0) continue
    const from = Math.max(0, s.since(first).days)
    const to = Math.min(7, eEx.since(first).days)
    const span = o.allDay || o.end - o.start >= 86_400_000
    if (!span && Temporal.PlainDate.compare(s, first) < 0) continue // a timed event shows on its start day only
    ;(span ? spans : chips).push({ o, from, to: span ? to : from + 1, span, clippedStart: Temporal.PlainDate.compare(s, first) < 0, clippedEnd: Temporal.PlainDate.compare(eEx, endEx) > 0 })
  }
  spans.sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.o.start - b.o.start)
  chips.sort((a, b) => a.o.start - b.o.start || b.o.end - a.o.end)
  const taken: boolean[][] = []
  const free = (row: number, from: number, to: number) => { for (let d = from; d < to; d++) if (taken[row]?.[d]) return false; return true }
  const items: Item[] = []
  for (const it of [...spans, ...chips]) {
    let row = 0
    while (!free(row, it.from, it.to)) row++
    taken[row] ??= []
    for (let d = it.from; d < it.to; d++) taken[row][d] = true
    items.push({ ...it, row })
  }
  const perDay = week.map((_, d) => items.filter((i) => i.from <= d && i.to > d).length)
  return { items, perDay }
}

const cellOf = (m: PlainDate) => m.year * 12 + m.month - 1
const monthOf = (cell: number) => Temporal.PlainDate.from({ year: Math.floor(cell / 12), month: (cell % 12) + 1, day: 1 })

export function MonthGrid(p: Props) {
  const { tz, firstDay, density } = p
  const colorOf = useMemo(() => new Map(p.calendars.map((c) => [c.id, c.color])), [p.calendars])
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ height: 0, line: 22 })
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => setRoom({ height: el.clientHeight, line: 1.375 * density * parseFloat(getComputedStyle(document.documentElement).fontSize) })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [density, p.textSize])

  const index = cellOf(p.month)
  const direction = useRef(p.direction)
  useLayoutEffect(() => void (direction.current = p.direction))
  const pager = usePager({
    scroller: box,
    index,
    per: 1,
    step: 1,
    spare: 1,
    onIndex: (i) => p.onScrollTo(monthOf(i)),
    onJump: () => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      box.current?.firstElementChild?.animate([{ transform: `translateX(${direction.current * 24}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    },
  })

  const byKey = useMemo(() => new Map(p.occurrences.map((o) => [o.key, o])), [p.occurrences])
  const drag = useMonthDrag(tz, p.onOpen, byKey, p.calendars)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden select-none" data-testid="month">
      <div className="grid shrink-0 grid-cols-7 border-b border-line" aria-hidden>
        {monthWeeks(p.month, firstDay)[0].map((d) => (
          <div key={d.dayOfWeek} className={`py-1.5 text-2xs font-medium uppercase tracking-wide text-muted ${p.compact ? 'text-center' : 'px-2'}`}>{weekday(d, p.compact ? 'narrow' : 'short')}</div>
        ))}
      </div>
      <div ref={box} className="pages min-h-0 flex-1" onPointerDown={drag.onPointerDown}>
        <div className="pages-track" style={pager.track}>
          {pager.cells.map((cell) => (
            <Month
              key={cell}
              cell={cell}
              at={pager.at(cell)}
              shown={cell === index}
              room={room}
              firstDay={firstDay}
              occurrences={p.occurrences}
              today={p.today}
              tz={tz}
              hour12={p.hour12}
              colorOf={colorOf}
              compact={p.compact}
              target={drag.target}
              onOpen={drag.open}
              onCreate={p.onCreate}
              onPickDay={p.onPickDay}
            />
          ))}
        </div>
      </div>
      {drag.ghost}
    </div>
  )
}

type MonthProps = Omit<WeekProps, 'week' | 'packed' | 'fit' | 'month'> & { cell: number; at: number; shown: boolean; room: { height: number; line: number }; firstDay: number; occurrences: Occurrence[] }

const Month = memo(function Month({ cell, at, shown, room, firstDay, occurrences, ...rest }: MonthProps) {
  const month = useMemo(() => monthOf(cell), [cell])
  const weeks = useMemo(() => monthWeeks(month, firstDay), [month, firstDay])
  const packed = useMemo(() => weeks.map((w) => packWeek(w, occurrences, rest.tz)), [weeks, occurrences, rest.tz])
  // Lines that fit in a cell, from its real height.
  const fit = room.height ? Math.max(1, Math.floor((room.height / weeks.length - room.line * 1.35 - 4) / room.line)) : 4
  return (
    <div inert={!shown} aria-hidden={!shown || undefined} className="page grid [--month-line:calc(1.375rem*var(--density,1))]" style={{ '--i': at, gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` } as CSSProperties}>
      {weeks.map((w, wi) => <Week key={w[0].toString()} week={w} packed={packed[wi]} fit={fit} month={month} {...rest} />)}
    </div>
  )
})

type WeekProps = {
  week: PlainDate[]
  packed: ReturnType<typeof packWeek>
  fit: number
  month: PlainDate
  today: PlainDate
  tz: string
  hour12: boolean
  colorOf: Map<string, EventColor>
  compact: boolean
  target: string | null
  onOpen: (o: Occurrence, el: HTMLElement) => void
  onCreate: (init: DraftInit, tap?: boolean, el?: HTMLElement) => void
  onPickDay: (d: PlainDate) => void
}

const Week = memo(function Week({ week, packed, fit, month, today, tz, hour12, colorOf, compact, target, onOpen, onCreate, onPickDay }: WeekProps) {
  const overflow = packed.perDay.some((n) => n > fit)
  const lines = overflow ? fit - 1 : fit
  return (
    <div className="relative grid grid-cols-7 border-b border-line last:border-b-0">
      {week.map((d, i) => {
        const isToday = d.equals(today)
        const other = d.month !== month.month
        const hidden = packed.items.filter((it) => it.row >= lines && it.from <= i && it.to > i)
        return (
          <div
            key={d.toString()}
            data-date={d.toString()}
            onClick={(e) => e.target === e.currentTarget && onCreate({ allDay: true, start: dayBounds(d, tz)[0], end: dayBounds(d, tz)[1] }, true, e.currentTarget)}
            className={`relative min-w-0 border-l border-line first:border-l-0 transition-colors duration-(--dur-quick) ${other || isWeekend(d) ? 'bg-sunken/60' : ''} ${target === d.toString() ? '!bg-accent-soft' : ''}`}
          >
            <button
              type="button"
              aria-label={`${fullDate(d)}${packed.perDay[i] ? `, ${packed.perDay[i]} event${packed.perDay[i] > 1 ? 's' : ''}` : ''}. Open this day`}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => onPickDay(d)}
              className={`tnum m-1 grid h-[calc(var(--month-line)*1.1)] min-w-[calc(var(--month-line)*1.1)] place-items-center rounded-full px-1 text-xs outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus ${isToday ? 'bg-accent font-semibold text-accent-fg hover:bg-accent' : other ? 'text-subtle' : 'font-medium text-fg'}`}
            >
              {d.day === 1 ? `${new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, d.month - 1, 1)))} ${d.day}` : d.day}
            </button>
            {hidden.length > 0 && (
              <MoreButton date={d} count={hidden.length} items={packed.items.filter((it) => it.from <= i && it.to > i)} tz={tz} hour12={hour12} colorOf={colorOf} onOpen={onOpen} line={lines} compact={compact} />
            )}
          </div>
        )
      })}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[calc(var(--month-line)*1.35)] grid grid-cols-7 content-start gap-y-px" style={{ gridAutoRows: 'calc(var(--month-line) - 1px)' }}>
        {packed.items.filter((it) => it.row < lines).map((it) => (
          <MonthItem key={it.o.key} it={it} color={it.o.color ?? colorOf.get(it.o.calendarId) ?? 'blue'} tz={tz} hour12={hour12} compact={compact} onOpen={onOpen} />
        ))}
      </div>
    </div>
  )
})

function MonthItem({ it, color, tz, hour12, compact, onOpen }: { it: Item; color: EventColor; tz: string; hour12: boolean; compact: boolean; onOpen: (o: Occurrence, el: HTMLElement) => void }) {
  const { o } = it
  const v = (k: string) => `var(--ev-${color}-${k})`
  const label = `${o.title || '(No title)'}, ${o.allDay ? 'all day' : time(o.start, tz, hour12)}`
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      data-month-item
      data-key={o.key}
      onClick={(e) => onOpen(o, e.currentTarget)}
      className={`pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-[4px] text-left text-2xs outline-none hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-focus ${compact ? 'mx-px px-1' : 'mx-[3px] px-1.5'}`}
      style={{
        gridColumn: `${it.from + 1} / ${it.to + 1}`,
        gridRow: it.row + 1,
        // On a phone a cell is ~50 px wide: drop the dot and tint the chip instead, so the colour still reads.
        ...(it.span || compact ? { background: v('fill'), color: v('text'), fontWeight: it.span ? 600 : 500 } : {}),
        borderRadius: it.span ? `${it.clippedStart ? 0 : 4}px ${it.clippedEnd ? 0 : 4}px ${it.clippedEnd ? 0 : 4}px ${it.clippedStart ? 0 : 4}px` : undefined,
        opacity: o.busy ? undefined : 0.75,
      }}
    >
      {!it.span && !compact && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: v('solid') }} />}
      {!it.span && !compact && <span aria-hidden className="tnum shrink-0 text-muted">{time(o.start, tz, hour12)}</span>}
      <span aria-hidden className={`truncate ${it.span ? '' : 'font-medium'}`}>{o.title || '(No title)'}</span>
    </button>
  )
}

function MoreButton({ date, count, items, tz, hour12, colorOf, onOpen, line, compact }: { date: PlainDate; count: number; items: Item[]; tz: string; hour12: boolean; colorOf: Map<string, EventColor>; onOpen: (o: Occurrence, el: HTMLElement) => void; line: number; compact: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button
        ref={ref}
        aria-label={`${count} more on ${fullDate(date)}`}
        className="absolute inset-x-[3px] truncate rounded-[4px] px-1 text-left text-2xs font-semibold text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"
        style={{ top: `calc(var(--month-line) * ${1.35 + line})`, height: 'calc(var(--month-line) - 1px)' }}
      >
        {compact ? `+${count}` : `${count} more`}
      </Button>
      <Popover placement="bottom start" offset={4} className="menu shadow-pop w-64 rounded-lg bg-raised p-2 outline-none">
        <Dialog aria-label={fullDate(date)} className="outline-none">
          <p className="px-1.5 pb-1.5 text-xs font-semibold">{fullDate(date)}</p>
          <ul className="flex max-h-72 flex-col gap-px overflow-y-auto scroll-quiet">
            {[...items].sort((a, b) => Number(b.span) - Number(a.span) || a.o.start - b.o.start).map((it) => {
              const color = it.o.color ?? colorOf.get(it.o.calendarId) ?? 'blue'
              return (
                <li key={it.o.key}>
                  <button type="button" data-month-item onClick={() => (setOpen(false), onOpen(it.o, ref.current!))} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus">
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--ev-${color}-solid)` }} />
                    <span className="tnum w-14 shrink-0 text-muted">{it.o.allDay ? 'All day' : time(it.o.start, tz, hour12)}</span>
                    <span className="truncate font-medium">{it.o.title || '(No title)'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

/** Dragging an event to another day in the month. Mouse after 4 px, touch after a 400 ms press. */
function useMonthDrag(tz: string, onOpen: (o: Occurrence, el: HTMLElement) => void, byKey: Map<string, Occurrence>, calendars: CalendarRow[]) {
  const [target, setTarget] = useState<string | null>(null)
  const [ghost, setGhost] = useState<{ title: string; color: string; x: number; y: number } | null>(null)
  const suppress = useRef(false)
  const byKeyRef = useRef(byKey)
  useEffect(() => void (byKeyRef.current = byKey))

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    const item = (e.target as HTMLElement).closest<HTMLElement>('[data-month-item][data-key]')
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-date]') ?? document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-date]')
    if (!item || !cell) return
    const o = byKeyRef.current.get(item.dataset.key!)
    if (!o || calendars.find((c) => c.id === o.calendarId)?.link) return
    const touch = e.pointerType === 'touch'
    const fromDate = cell.dataset.date!
    const color = getComputedStyle(item).backgroundColor
    let active = false
    let over = fromDate
    let timer = 0
    const activate = () => {
      active = true
      document.documentElement.dataset.dragging = 'move'
      if (touch) navigator.vibrate?.(8)
    }
    if (touch) timer = window.setTimeout(activate, 400)
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!active) {
        const d = Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY)
        if (touch && d > 8) return end(false)
        if (!touch && d > 4) activate()
        if (!active) return
      }
      const c = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-date]')
      if (c && c.dataset.date !== over) {
        over = c.dataset.date!
        setTarget(over)
      }
      setGhost({ title: o.title || '(No title)', color, x: ev.clientX, y: ev.clientY })
    }
    const stopScroll = (ev: TouchEvent) => active && ev.preventDefault()
    const key = (ev: KeyboardEvent) => ev.key === 'Escape' && active && end(false)
    const end = (commit: boolean, ev?: PointerEvent) => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('touchmove', stopScroll)
      window.removeEventListener('keydown', key)
      delete document.documentElement.dataset.dragging
      setTarget(null)
      setGhost(null)
      if (!active) return
      suppress.current = true
      setTimeout(() => (suppress.current = false), 0)
      const days = Temporal.PlainDate.from(fromDate).until(over).days
      if (commit && days) {
        const shift = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).add({ days }).epochMilliseconds
        const start = o.allDay ? dateToMs(Temporal.PlainDate.from(o.startDate!).add({ days }), tz) : shift(o.start)
        const end2 = o.allDay ? dateToMs(Temporal.PlainDate.from(o.endDate!).add({ days }), tz) : shift(o.end)
        void moveOccurrence(o, start, end2, tz, { copy: !!ev?.altKey })
      }
    }
    const up = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(true, ev)
    const cancel = (ev: PointerEvent) => ev.pointerId === e.pointerId && end(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('touchmove', stopScroll, { passive: false })
    window.addEventListener('keydown', key)
  }

  const open = (o: Occurrence, el: HTMLElement) => {
    if (!suppress.current) onOpen(o, el)
  }

  const ghostEl = ghost && (
    <div aria-hidden className="ev-ghost pointer-events-none fixed z-50 max-w-48 truncate rounded-[4px] px-2 py-0.5 text-2xs font-semibold" style={{ left: ghost.x + 8, top: ghost.y - 10, background: ghost.color, color: 'var(--fg)', transition: 'none' }}>
      {ghost.title}
    </div>
  )


  return { onPointerDown, target, ghost: ghostEl, open }
}

