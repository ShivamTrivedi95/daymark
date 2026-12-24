import { Temporal } from '../lib/temporal'

export type PlainDate = InstanceType<typeof Temporal.PlainDate>

export const systemZone = () => Temporal.Now.timeZoneId()
export const today = (tz: string) => Temporal.Now.plainDateISO(tz)

/*
  Asking the zone database about every event is what makes thousands of them slow. Days are few, so it's asked once
  for each day's midnight, and the rest is arithmetic.
*/
const DAY = 86_400_000
const offsets = new Map<string, number>()
/** How far a day's midnight in a zone is from midnight UTC, in ms. `utc` is any moment of that day, as if in UTC. */
export function offsetOf(utc: number, tz: string): number {
  const date = new Date(utc).toJSON().slice(0, 10)
  const key = date + tz
  if (!offsets.has(key)) offsets.set(key, dateToMs(date, tz) - Date.parse(date))
  return offsets.get(key)!
}

/** Epoch ms of a wall-clock time in a zone. Times skipped by a DST jump move forward, like every calendar app. */
export function wallToMs(wall: string, tz: string): number {
  // On an ordinary 24-hour day the offset can't change, so only the days the clocks change need working out in full.
  const utc = Date.parse(`${wall}Z`)
  // A date that doesn't exist, like 30 February, comes back as another one. Temporal turns those down.
  if (new Date(utc).toJSON()?.startsWith(wall)) {
    const offset = offsetOf(utc, tz)
    if (offset === offsetOf(utc + DAY, tz)) return utc + offset
  }
  return Temporal.PlainDateTime.from(wall).toZonedDateTime(tz, { disambiguation: 'compatible' }).epochMilliseconds
}

export function dateToMs(date: string | PlainDate, tz: string): number {
  return Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: tz }).epochMilliseconds
}

export function msToWall(ms: number, tz: string): string {
  return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).toPlainDateTime().toString({ smallestUnit: 'second' })
}

export function msToDate(ms: number, tz: string): PlainDate {
  return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).toPlainDate()
}

/** The first day of the week containing `date`. `firstDay` is 1 for Monday … 7 for Sunday. */
export function startOfWeek(date: PlainDate, firstDay: number): PlainDate {
  const back = (date.dayOfWeek - firstDay + 7) % 7
  return date.subtract({ days: back })
}

export function days(from: PlainDate, count: number): PlainDate[] {
  return Array.from({ length: count }, (_, i) => from.add({ days: i }))
}

/** The whole weeks a month touches. */
export function monthWeeks(month: PlainDate, firstDay: number): PlainDate[][] {
  const start = startOfWeek(month, firstDay)
  const count = Math.ceil((start.until(month).days + month.daysInMonth) / 7)
  return Array.from({ length: count }, (_, w) => days(start.add({ days: w * 7 }), 7))
}

/** [start, end) of a calendar day in a zone. A DST day is 23 or 25 hours long, and this is exact. */
export function dayBounds(date: PlainDate, tz: string): [number, number] {
  return [dateToMs(date, tz), dateToMs(date.add({ days: 1 }), tz)]
}

/** Minutes past midnight on the wall clock: what decides where a block sits in a day column. */
export function wallMinutes(ms: number, tz: string): number {
  const z = Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz)
  return z.hour * 60 + z.minute + z.second / 60
}

export type DaySegment = { top: number; bottom: number; startsBefore: boolean; endsAfter: boolean }

/**
 * The part of a timed event that falls on one day, in wall-clock minutes (0–1440).
 * An overnight flight shows as the end of one day and the start of the next.
 */
export function segmentOnDay(start: number, end: number, date: PlainDate, tz: string, bounds = dayBounds(date, tz)): DaySegment | null {
  const [d0, d1] = bounds
  // A zero-length event exactly at midnight still belongs to that day.
  if (start >= d1 || (end <= d0 && start !== d0)) return null
  const startsBefore = start < d0
  const endsAfter = end > d1
  // On an ordinary 24-hour day the offset can't change, so minutes are plain arithmetic.
  // Only the two daylight-saving days a year need the zone database.
  const minutes = d1 - d0 === DAY ? (ms: number) => (ms - d0) / 60_000 : (ms: number) => wallMinutes(ms, tz)
  const top = startsBefore ? 0 : minutes(start)
  const bottom = end >= d1 ? 1440 : Math.max(top, minutes(end))
  return { top, bottom, startsBefore, endsAfter }
}

/** Whole-day span helpers for all-day events (PlainDate strings, end exclusive). */
export function dateSpanOverlaps(startDate: string, endDate: string, from: PlainDate, toExclusive: PlainDate): boolean {
  return Temporal.PlainDate.compare(startDate, toExclusive) < 0 && Temporal.PlainDate.compare(endDate, from) > 0
}

export function isWeekend(date: PlainDate): boolean {
  return date.dayOfWeek >= 6
}
