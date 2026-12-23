import type { Occurrence } from '../../../src/engine/model'
import { dateToMs, msToDate, wallToMs } from '../../../src/engine/time'
import type { EventColor } from '../../../src/theme/engine'

/**
 * A moment: a Date, milliseconds, or text. Text with an offset ("2027-03-02T09:00Z") is that exact moment; without
 * one ("2027-03-02T09:00") it's that time on the clock in the week's time zone; a bare date is midnight there.
 */
export type When = Date | number | string

export type WeekEvent = {
  /** Unique among the events you pass. Give each repeat of a repeating event its own. */
  id: string
  title: string
  start: When
  /** Left out: an hour after the start, or one day for all-day events. For all-day events it's the day after the last one. */
  end?: When
  allDay?: boolean
  color?: EventColor
  location?: string
  /** Drawn with stripes. */
  tentative?: boolean
  /** Drawn lighter: it doesn't block the time. */
  free?: boolean
  /** Shows the repeat mark. */
  repeats?: boolean
  /** Can be opened, but not moved, resized or deleted. */
  readOnly?: boolean
}

export function toMs(when: When, tz: string): number {
  if (typeof when === 'number') return when
  if (when instanceof Date) return when.getTime()
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return dateToMs(when, tz)
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(when.slice(10))) return Date.parse(when)
  return wallToMs(when, tz)
}

const HOUR = 3_600_000
const reported = new Set<string>()

/** Your events in the grid's own form. One with a time that can't be read is left out and named in the console, not thrown. */
export function toOccurrences(events: readonly WeekEvent[], tz: string): Occurrence[] {
  return events.flatMap((e) => {
    try {
      let start = toMs(e.start, tz)
      let end = e.end === undefined ? start + HOUR : Math.max(start, toMs(e.end, tz))
      if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('not a time')
      let startDate: string | undefined
      let endDate: string | undefined
      if (e.allDay) {
        const first = msToDate(start, tz)
        const after = e.end === undefined ? first.add({ days: 1 }) : msToDate(end, tz)
        startDate = first.toString()
        endDate = (after.since(first).sign > 0 ? after : first.add({ days: 1 })).toString()
        start = dateToMs(startDate, tz)
        end = dateToMs(endDate, tz)
      }
      return [{ key: e.id, eventId: e.id, calendarId: '', title: e.title, location: e.location, allDay: !!e.allDay, start, end, startDate, endDate, color: e.color, status: e.tentative ? ('tentative' as const) : ('confirmed' as const), busy: !e.free, recurring: !!e.repeats }]
    } catch {
      if (!reported.has(e.id)) {
        reported.add(e.id)
        console.error(`WeekView: left out event "${e.id}", because its start or end isn't a time it can read.`)
      }
      return []
    }
  })
}
