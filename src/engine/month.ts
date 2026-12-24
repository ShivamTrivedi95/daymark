import type { Occurrence } from './model'
import { offsetOf, type PlainDate } from './time'

/*
  Which line each event takes in the month. Days are plain numbers here, counted from 1 January 1970, and each event's days are
  worked out once and then shared by every week, so 5,000 events cost little more than the ones you see.
*/

const DAY = 86_400_000
export const dayNumber = (date: string | PlainDate) => Date.parse(date.toString()) / DAY
/** The day an instant falls on in a zone: `msToDate` as a number, for going through many events. */
export function dayOf(ms: number, tz: string): number {
  let day = Math.floor(ms / DAY)
  while (ms < day * DAY + offsetOf(day * DAY, tz)) day--
  while (ms >= (day + 1) * DAY + offsetOf((day + 1) * DAY, tz)) day++
  return day
}

export type Item = { o: Occurrence; from: number; to: number; row: number; span: boolean; clippedStart: boolean; clippedEnd: boolean }

type Entry = { o: Occurrence; from: number; to: number }
export type Sorted = { bars: Entry[]; chips: Map<number, Entry[]> }

/** Works out each event's days once, for every month drawn: bars, and timed events by the day they start on. */
export function sortByDay(occ: Occurrence[], tz: string): Sorted {
  const bars: Entry[] = []
  const chips: Sorted['chips'] = new Map()
  for (const o of occ) {
    const from = o.allDay ? dayNumber(o.startDate!) : dayOf(o.start, tz)
    if (o.allDay || o.end - o.start >= DAY) bars.push({ o, from, to: o.allDay ? dayNumber(o.endDate!) : dayOf(o.end - 1, tz) + 1 })
    else {
      const day = chips.get(from)
      if (day) day.push({ o, from, to: from + 1 })
      else chips.set(from, [{ o, from, to: from + 1 }])
    }
  }
  return { bars, chips }
}

/** Packs one week: bars first (longest first), then each day's timed events in start order into the first free line. */
export function packWeek(first: number, { bars, chips }: Sorted): { items: Item[]; perDay: number[] } {
  const items: Item[] = []
  const taken = Array.from({ length: 7 }, (): boolean[] => [])
  const spans = bars
    .filter((b) => b.to > first && b.from < first + 7)
    .map(({ o, from, to }) => ({ o, from: Math.max(0, from - first), to: Math.min(7, to - first), span: true, clippedStart: from < first, clippedEnd: to > first + 7 }))
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.o.start - b.o.start)
  for (const it of spans) {
    const over = taken.slice(it.from, it.to)
    let row = 0
    while (over.some((day) => day[row])) row++
    for (const day of over) day[row] = true
    items.push({ ...it, row })
  }
  const perDay = taken.map((day, d) => {
    const own = [...(chips.get(first + d) ?? [])].sort((a, b) => a.o.start - b.o.start || b.o.end - a.o.end)
    const under = day.filter(Boolean).length
    let row = 0
    for (const { o } of own) {
      while (day[row]) row++
      items.push({ o, from: d, to: d + 1, row: row++, span: false, clippedStart: false, clippedEnd: false })
    }
    return under + own.length
  })
  return { items, perDay }
}
