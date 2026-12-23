import { useEffect, useMemo, useRef } from 'react'
import type { CalendarRow, Occurrence } from '../engine/model'
import { dayBounds, msToDate, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { fullDate, monthYear, timeRange, time, weekday } from './format'
import { Pin, Repeat } from './icons'

/*
  The agenda: what's coming, as a list. Days with nothing in them are left out (except today), and more
  days load as you near the end. Each day is its own section, so off-screen ones cost nothing to draw.
*/

type Props = {
  days: PlainDate[]
  today: PlainDate
  now: number
  tz: string
  hour12: boolean
  occurrences: Occurrence[]
  calendars: CalendarRow[]
  compact: boolean
  /** Null once there's no further to go. */
  onMore: (() => void) | null
  onOpen: (o: Occurrence, el: HTMLElement) => void
  onPickDay: (d: PlainDate) => void
}

type Line = { o: Occurrence; day: number; of: number }

export default function AgendaView({ days, today, now, tz, hour12, occurrences, calendars, compact, onMore, onOpen, onPickDay }: Props) {
  const colorOf = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars])
  const first = days[0]
  const last = days[days.length - 1]

  const sections = useMemo(() => {
    const byDay = new Map<string, Line[]>()
    for (const o of occurrences) {
      const s = o.allDay ? Temporal.PlainDate.from(o.startDate!) : msToDate(o.start, tz)
      const e = o.allDay ? Temporal.PlainDate.from(o.endDate!).subtract({ days: 1 }) : msToDate(Math.max(o.start, o.end - 1), tz)
      // A party that ends at 2 AM belongs to the night it started, not to two days.
      const of = o.allDay || o.end - o.start >= 86_400_000 ? s.until(e).days + 1 : 1
      const from = Math.max(0, first.since(s).days)
      for (let i = from; i < of; i++) {
        const d = s.add({ days: i })
        if (Temporal.PlainDate.compare(d, last) > 0) break
        const key = d.toString()
        if (!byDay.has(key)) byDay.set(key, [])
        byDay.get(key)!.push({ o, day: i + 1, of })
      }
    }
    return days
      .filter((d) => byDay.has(d.toString()) || d.equals(today))
      .map((d) => ({ d, lines: (byDay.get(d.toString()) ?? []).sort((a, b) => Number(b.o.allDay || b.of > 1) - Number(a.o.allDay || a.of > 1) || a.o.start - b.o.start) }))
  }, [occurrences, days, today, tz, first, last])

  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!onMore || !end.current) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && onMore(), { rootMargin: '600px' })
    io.observe(end.current)
    return () => io.disconnect()
  }, [onMore, sections.length])

  // Start at the top again when the list starts somewhere else.
  const box = useRef<HTMLDivElement>(null)
  const start = first.toString()
  useEffect(() => void box.current?.scrollTo(0, 0), [start])

  const nothing = sections.every((s) => !s.lines.length)
  return (
    <div ref={box} className="scroll-quiet min-h-0 flex-1 overflow-y-auto" data-testid="agenda" tabIndex={-1}>
      <div className={`mx-auto max-w-3xl pb-24 ${compact ? 'px-3' : 'px-6'}`}>
        {nothing && (
          <div className="py-16 text-center text-sm text-muted">
            <p className="text-base font-semibold text-fg">Nothing planned</p>
            <p className="mt-1">No events between {fullDate(first)} and {fullDate(last)}.</p>
          </div>
        )}
        {!nothing && sections.map(({ d, lines }, i) => {
          const isToday = d.equals(today)
          const m = monthYear(d)
          const heading = !i || monthYear(sections[i - 1].d) !== m
          return (
            <div key={d.toString()}>
              {heading && <h2 className="pb-1 pt-6 text-sm font-semibold">{m}</h2>}
              <section aria-label={fullDate(d)} className="flex gap-3 border-t border-line py-2 [contain-intrinsic-size:auto_4rem] [content-visibility:auto] sm:gap-5">
                <button type="button" onClick={() => onPickDay(d)} aria-current={isToday ? 'date' : undefined} className="flex h-9 w-[4.25rem] shrink-0 items-center gap-2 rounded-md px-1 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus sm:w-20">
                  <span className={`tnum grid min-w-7 place-items-center rounded-full px-1 text-lg font-semibold leading-7 ${isToday ? 'bg-accent text-accent-fg' : ''}`}>{d.day}</span>{' '}
                  <span className={`text-2xs font-medium uppercase tracking-wide ${isToday ? 'text-accent-text' : 'text-muted'}`}>{weekday(d)}</span>
                  <span className="sr-only"> {m}. Open this day</span>
                </button>
                <ul className="flex min-w-0 flex-1 flex-col gap-px">
                  {!lines.length && <li className="flex h-9 items-center px-2 text-sm text-muted">Nothing today</li>}
                  {lines.map(({ o, day, of }) => {
                    const cal = colorOf.get(o.calendarId)
                    const past = o.end <= now
                    const when = o.allDay || of > 1
                      ? of > 1 ? (!o.allDay && day === 1 ? `From ${time(o.start, tz, hour12)}` : !o.allDay && day === of ? `Until ${time(o.end, tz, hour12)}` : 'All day') : 'All day'
                      : timeRange(o.start, o.end, tz, hour12)
                    return (
                      <li key={o.key}>
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          data-agenda-item
                          data-key={o.key}
                          onClick={(e) => onOpen(o, e.currentTarget)}
                          className={`flex min-h-9 w-full items-center rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus ${compact ? 'gap-2.5' : 'gap-3'}`}
                        >
                          <span aria-hidden className={`w-1 shrink-0 self-stretch rounded-full ${past ? 'opacity-40' : ''}`} style={{ background: `var(--ev-${o.color ?? cal?.color ?? 'blue'}-stripe)` }} />
                          <span className={`flex min-w-0 flex-1 ${compact ? 'flex-col' : 'items-center gap-3'}`}>
                            <span className={`tnum shrink-0 text-muted ${compact ? 'text-2xs' : 'w-36 text-xs'}`}>{when}<span className="sr-only">, </span></span>
                            <span className="flex min-w-0 flex-1 items-center gap-2">
                              <span className={`truncate ${past ? 'text-muted' : 'font-medium'}`}>{o.title || '(No title)'}</span>
                              {of > 1 && <span className="tnum shrink-0 text-2xs text-muted">Day {day} of {of}</span>}
                              {o.recurring && <Repeat className="size-3 shrink-0 text-subtle" />}
                              {o.status === 'tentative' && <span className="shrink-0 rounded bg-sunken px-1.5 text-2xs text-muted">Tentative</span>}
                              {o.location && !compact && <span className="ml-auto flex min-w-0 max-w-[40%] items-center gap-1 text-xs text-muted"><Pin className="size-3 shrink-0" /><span className="truncate">{o.location}</span></span>}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </div>
          )
        })}
        <div ref={end} className="py-6 text-center text-2xs text-subtle">{onMore ? '' : `That’s everything to ${fullDate(msToDate(dayBounds(last, tz)[0], tz))}`}</div>
      </div>
    </div>
  )
}
