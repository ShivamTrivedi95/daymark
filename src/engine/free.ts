import type { Occurrence } from './model'
import { wallToMs, type PlainDate } from './time'

/*
  Gaps in the calendar that are long enough for something. Only events marked busy count: an all-day
  birthday marked free doesn't take the day, an all-day trip marked busy does.
*/

export type FreeDay = { date: PlainDate; slots: { start: number; end: number }[] }
export type FreeOptions = { days: PlainDate[]; /** Hours on the wall clock. */ from: number; to: number; /** Minutes. */ length: number; tz: string; now: number }

const STEP = 15 * 60_000

export function freeSlots(occurrences: Occurrence[], { days, from, to, length, tz, now }: FreeOptions): FreeDay[] {
  const busy = occurrences.filter((o) => o.busy && o.end > o.start).sort((a, b) => a.start - b.start)
  // Nothing in the past, and nothing starting in the next few minutes at an odd time like 10:07.
  const soonest = Math.ceil(now / STEP) * STEP
  const at = (d: PlainDate, hour: number) => wallToMs(`${hour === 24 ? d.add({ days: 1 }) : d}T${String(hour % 24).padStart(2, '0')}:00`, tz)
  return days.map((date) => {
    const close = at(date, to)
    let free = Math.max(at(date, from), soonest)
    const slots: FreeDay['slots'] = []
    const gap = (end: number) => end - free >= length * 60_000 && slots.push({ start: free, end })
    for (const o of busy) {
      if (o.end <= free) continue
      if (o.start >= close) break
      gap(Math.min(o.start, close))
      free = Math.max(free, o.end)
    }
    gap(close)
    return { date, slots }
  })
}
