import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Occurrence } from '../engine/model'
import { days as daysFrom, msToDate, startOfWeek, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { fullDate, weekday } from './format'

/*
  The year as a heat map: the more hours booked in a day, the stronger its colour. Free and all-day events
  don't count as busy, but the day's label still says how many events there are.
  One Tab stop for the whole year; the arrow keys walk through its days.
*/

type Props = { year: number; today: PlainDate; tz: string; firstDay: number; occurrences: Occurrence[]; onPickDay: (d: PlainDate) => void; onPickMonth: (d: PlainDate) => void }

/** Hours booked that start each step of colour. Four steps are as many as the eye tells apart at this size. */
const STEPS = [0.01, 2, 4, 6]
const MIX = [0, 14, 24, 34, 46]

export default function YearView({ year, today, tz, firstDay, occurrences, onPickDay, onPickMonth }: Props) {
  const months = useMemo(() => Array.from({ length: 12 }, (_, m) => Temporal.PlainDate.from({ year, month: m + 1, day: 1 })), [year])

  const load = useMemo(() => {
    // Overlapping meetings only fill the time once, so spans are merged per day before adding up.
    const spans = new Map<string, [number, number][]>()
    const count = new Map<string, number>()
    for (const o of occurrences) {
      const first = o.allDay ? Temporal.PlainDate.from(o.startDate!) : msToDate(o.start, tz)
      const n = o.allDay ? first.until(o.endDate!).days : first.until(msToDate(Math.max(o.start, o.end - 1), tz)).days + 1
      for (let i = 0; i < n; i++) {
        const d = i ? first.add({ days: i }) : first
        if (d.year !== year) continue
        const key = d.toString()
        count.set(key, (count.get(key) ?? 0) + 1)
        if (o.allDay || !o.busy) continue
        if (!spans.has(key)) spans.set(key, [])
        const day = d.toZonedDateTime({ timeZone: tz }).epochMilliseconds
        spans.get(key)!.push([Math.max(o.start, day), Math.min(o.end, day + 86_400_000)])
      }
    }
    const hours = new Map<string, number>()
    for (const [key, list] of spans) {
      let total = 0
      let until = -Infinity
      for (const [a, b] of list.sort((x, y) => x[0] - y[0])) {
        total += Math.max(0, b - Math.max(a, until))
        until = Math.max(until, b)
      }
      hours.set(key, total / 3_600_000)
    }
    return { hours, count }
  }, [occurrences, tz, year])

  // On a phone the year is twelve screens tall, so open at this month. Where it already shows, nothing moves.
  const box = useRef<HTMLDivElement>(null)
  const thisMonth = today.year === year ? today.month : 1
  useEffect(() => {
    const month = box.current?.querySelectorAll('section')[thisMonth - 1]
    if (!month) return
    const [m, b] = [month.getBoundingClientRect(), box.current!.getBoundingClientRect()]
    if (m.top < b.top || m.bottom > b.bottom) month.scrollIntoView({ block: 'center' })
  }, [year, thisMonth])

  const [focus, setFocus] = useState(() => (today.year === year ? today : months[0]).toString())
  const current = focus.startsWith(String(year)) ? focus : months[0].toString()
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    const from = (e.target as HTMLElement).dataset.day
    if (!step || !from || e.altKey || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    const next = Temporal.PlainDate.from(from).add({ days: step })
    if (next.year !== year) return
    setFocus(next.toString())
    document.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus()
  }

  return (
    <div ref={box} className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" data-testid="year" onKeyDown={onKeyDown}>
      <div className="mx-auto grid max-w-[90rem] grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-x-8 gap-y-6">
        {months.map((m) => {
          const name = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, m.month - 1, 1))
          const lead = startOfWeek(m, firstDay).until(m).days
          return (
            <section key={m.month} aria-label={`${name} ${year}`}>
              <button type="button" onClick={() => onPickMonth(m)} aria-label={`Open ${name}`} className="mb-1 rounded-md px-1.5 py-0.5 text-sm font-semibold outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus">{name}</button>
              <div className="grid grid-cols-7 gap-[2px] text-center">
                {daysFrom(startOfWeek(m, firstDay), 7).map((d) => <span key={d.dayOfWeek} aria-hidden className="pb-0.5 text-2xs text-subtle">{weekday(d, 'narrow')}</span>)}
                {daysFrom(m, m.daysInMonth).map((d) => {
                  const key = d.toString()
                  const h = load.hours.get(key) ?? 0
                  const n = load.count.get(key) ?? 0
                  const level = STEPS.filter((s) => h >= s).length
                  const isToday = d.equals(today)
                  const says = `${n ? `${n} event${n === 1 ? '' : 's'}` : 'nothing planned'}${h ? `, ${Math.round(h * 10) / 10} hours busy` : ''}`
                  return (
                    <button
                      key={key}
                      type="button"
                      data-day={key}
                      data-level={level}
                      tabIndex={key === current ? 0 : -1}
                      title={says}
                      aria-label={`${fullDate(d)}, ${says}`}
                      aria-current={isToday ? 'date' : undefined}
                      onClick={() => onPickDay(d)}
                      onFocus={() => setFocus(key)}
                      className={`tnum grid aspect-square place-items-center rounded-[5px] text-2xs outline-none hover:ring-1 hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-focus ${isToday ? 'font-bold ring-2 ring-accent' : ''}`}
                      style={{ gridColumnStart: d.day === 1 ? lead + 1 : undefined, background: level ? `color-mix(in oklab, var(--accent) ${MIX[level]}%, var(--bg))` : undefined }}
                    >
                      {d.day}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
      <div className="mx-auto mt-6 flex max-w-[90rem] items-center justify-end gap-1.5 text-2xs text-muted" aria-hidden>
        Free
        {MIX.map((p) => <span key={p} className="size-3 rounded-[3px] ring-1 ring-line" style={{ background: `color-mix(in oklab, var(--accent) ${p}%, var(--bg))` }} />)}
        6+ hours busy
      </div>
    </div>
  )
}
