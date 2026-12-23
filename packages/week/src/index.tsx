import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { DraftInit, Occurrence } from '../../../src/engine/model'
import { days as daysFrom, msToDate, startOfWeek, systemZone } from '../../../src/engine/time'
import type { EventColor } from '../../../src/theme/engine'
import type { Room } from '../../../src/ui/hourScale'
import { useNow } from '../../../src/ui/hooks'
import { WeekGrid } from '../../../src/ui/WeekGrid'
import { toMs, toOccurrences, type WeekEvent, type When } from './events'

export { createTheme, type WeekTheme } from './theme'
export type { EventColor, WeekEvent, When }

export type WeekRange = { start: Date; end: Date; allDay: boolean }

export type WeekViewProps<E extends WeekEvent = WeekEvent> = {
  /** The events to draw. Repeating events need to be worked out first: pass each repeat as its own event. */
  events: readonly E[]
  /** Any moment in the week to show. Pass it with `onDateChange` to steer the week from your own buttons. */
  date?: When
  /** Where to start if you don't pass `date`. Today, unless you say. */
  defaultDate?: When
  /** A sideways swipe moved to other days. */
  onDateChange?: (date: Date) => void
  /** How many days to show. Seven start at `firstDay`; any other number starts at `date`. */
  days?: number
  /** 1 for Monday to 7 for Sunday. */
  firstDay?: number
  weekends?: boolean
  /** An IANA name, like "Europe/London". The reader's own unless you say. */
  timeZone?: string
  /** A second column of hours, on weeks wide enough for it. */
  secondTimeZone?: string
  /** 1 PM or 13:00. The reader's own habit unless you say. */
  hour12?: boolean
  /** Drawn lighter, and what the week opens on. */
  workHours?: [start: number, end: number]
  /** How tall an hour is: 1 is 48 px, from 0.5 to 4. Pass it with `onZoomChange`, or leave it to pinch and Ctrl + wheel. */
  zoom?: number
  onZoomChange?: (zoom: number) => void
  /** A click, tap or Enter on an event. `element` is the block, to hang a popover on. */
  onEventClick?: (event: E, element: HTMLElement) => void
  /** A double click, or E on a focused event. */
  onEventEdit?: (event: E, element: HTMLElement) => void
  /** Dragged, resized or moved with the keyboard. `copy` is true when Alt was held. Without this, events stay put. */
  onEventChange?: (event: E, to: WeekRange & { copy: boolean }) => unknown
  /** Delete on a focused event, or the eraser end of a pen. */
  onEventDelete?: (event: E) => unknown
  /** Empty time was dragged across or clicked. Without this, empty time does nothing. */
  onSelect?: (range: WeekRange, how: 'drag' | 'click') => void
  /** Minutes that a click on empty time selects. */
  slotLength?: number
  /** An event being made, drawn with a dashed edge until it's saved. */
  draft?: { start: When; end: When; allDay?: boolean; title?: string; color?: EventColor } | null
  /** The draft's block, to hang a popover on. */
  draftRef?: (element: HTMLElement | null) => void
  /** Names the week for screen readers. */
  label?: string
  className?: string
  /** Colours from `createTheme` go here too. */
  style?: CSSProperties
}

const nothing = () => () => {}
const localeHour12 = () => /^h1[12]$/.test(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? '')

/**
 * Daymark's week view. It fills its parent, so give that a height.
 * It keeps no events of its own: it draws the ones you pass and tells you what someone did to them.
 */
export function WeekView<E extends WeekEvent = WeekEvent>(props: WeekViewProps<E>) {
  // "Now", the time zone and the clock habit are the reader's, and a server can't know them. It draws an empty frame.
  const ready = useSyncExternalStore(nothing, () => true, () => false)
  return (
    <section aria-label={props.label ?? 'Week'} className={`daymark-week${props.className ? ` ${props.className}` : ''}`} style={props.style}>
      {ready && <Week {...props} />}
    </section>
  )
}

function Week<E extends WeekEvent>(p: WeekViewProps<E>) {
  const { events, onDateChange, onZoomChange, onEventClick, onEventEdit, onEventChange, onEventDelete, onSelect } = p
  const tz = p.timeZone ?? systemZone()
  const today = msToDate(useNow(), tz).toString()
  const [hour12] = useState(localeHour12)
  const count = Math.min(14, Math.max(1, Math.round(p.days ?? 7)))
  const firstDay = p.firstDay ?? 1
  const weekends = p.weekends ?? true

  const [ownDate, setOwnDate] = useState(() => (p.defaultDate === undefined ? Date.now() : toMs(p.defaultDate, tz)))
  const shown = p.date === undefined ? ownDate : toMs(p.date, tz)
  const anchor = msToDate(Number.isFinite(shown) ? shown : ownDate, tz).toString()
  const days = useMemo(() => {
    const from = msToDate(toMs(anchor, tz), tz)
    if (count === 7) return daysFrom(startOfWeek(from, firstDay), 7).filter((d) => weekends || d.dayOfWeek < 6)
    if (weekends) return daysFrom(from, count)
    return daysFrom(from, count * 2 + 2).filter((d) => d.dayOfWeek < 6).slice(0, count)
  }, [anchor, tz, count, firstDay, weekends])

  // Which way the days went, so they slide in from that side.
  const first = days[0].toString()
  const [went, setWent] = useState({ first, direction: 1 })
  if (went.first !== first) setWent({ first, direction: first > went.first ? 1 : -1 })

  const go = (dir: number) => {
    const to = toMs((count === 7 ? days[0].add({ days: 7 * dir }) : dir > 0 ? days[days.length - 1].add({ days: 1 }) : days[0].subtract({ days: count })).toString(), tz)
    if (p.date === undefined) setOwnDate(to)
    onDateChange?.(new Date(to))
  }

  const [ownZoom, setOwnZoom] = useState(1)
  const zoom = Math.min(4, Math.max(0.5, p.zoom ?? ownZoom))
  const onZoom = (z: number) => {
    if (p.zoom === undefined) setOwnZoom(z)
    onZoomChange?.(z)
  }

  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ room: Room; compact: boolean } | null>(null)
  useLayoutEffect(() => {
    const el = frame.current!
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const head = el.querySelector<HTMLElement>('.wk-head')?.offsetHeight ?? 4.5 * rem
      const room = { px: Math.max(0, Math.floor(el.clientHeight - head)), rem }
      const compact = el.clientWidth < 37.5 * rem
      setSize((s) => (s && s.room.px === room.px && s.room.rem === rem && s.compact === compact ? s : { room, compact }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const occurrences = useMemo(() => toOccurrences(events, tz), [events, tz])
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events])
  const locked = useCallback((o: Occurrence) => !!byId.get(o.eventId)?.readOnly, [byId])
  const tell = (then?: (e: E, el: HTMLElement) => void) => (o: Occurrence, el: HTMLElement) => {
    const e = byId.get(o.eventId)
    if (e) then?.(e, el)
  }
  const range = (start: number, end: number, allDay: boolean) => ({ start: new Date(start), end: new Date(end), allDay })
  const draft = useMemo((): DraftInit | null => {
    if (!p.draft) return null
    const start = toMs(p.draft.start, tz)
    const end = toMs(p.draft.end, tz)
    return Number.isFinite(start) && end > start ? { start, end, allDay: !!p.draft.allDay, title: p.draft.title, color: p.draft.color } : null
  }, [p.draft, tz])
  const [workStart, workEnd] = p.workHours ?? [9, 17]

  return (
    <div ref={frame} className="wk-frame">
      {size && (
        <WeekGrid
          days={days}
          today={msToDate(toMs(today, tz), tz)}
          tz={tz}
          hour12={p.hour12 ?? hour12}
          occurrences={occurrences}
          calendars={NO_CALENDARS}
          workStart={workStart}
          workEnd={workEnd}
          secondZone={p.secondTimeZone ?? null}
          defaultLength={p.slotLength ?? 60}
          direction={went.direction}
          compact={size.compact}
          density={1}
          textSize={1}
          room={size.room}
          zoom={zoom}
          onZoom={onZoom}
          onSwipe={go}
          onOpen={tell(onEventClick)}
          onEdit={tell(onEventEdit)}
          onMove={onEventChange && ((o, start, end, copy) => {
            const e = byId.get(o.eventId)
            return e && onEventChange(e, { ...range(start, end, false), copy })
          })}
          onDelete={onEventDelete && ((o) => {
            const e = byId.get(o.eventId)
            return e && onEventDelete(e)
          })}
          locked={locked}
          onCreate={onSelect && ((d, tap) => onSelect(range(d.start, d.end, d.allDay), tap ? 'click' : 'drag'))}
          draft={draft}
          draftRef={p.draftRef}
        />
      )}
    </div>
  )
}

const NO_CALENDARS: never[] = []
