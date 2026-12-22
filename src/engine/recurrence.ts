import ICAL from 'ical.js'
import { Temporal } from '../lib/temporal'
import { FOREVER, type EventRow, type Occurrence } from './model'
import { dateToMs, msToWall, wallToMs } from './time'

/*
  Expanding repeats. ical.js walks the RRULE on the wall clock (it knows every rule shape: "2nd Tuesday",
  "last weekday", BYSETPOS…), and Temporal turns each wall time into a real instant in the event's zone.
  Doing it in that order keeps "every Monday 09:30" at 09:30 on both sides of a daylight-saving change.
*/

/** Guards a broken rule from looping forever. 10 years of a daily event is 3,653. */
const MAX_STEPS = 50_000

type Parsed = { recur: InstanceType<typeof ICAL.Recur>; tz: string }

const ruleCache = new Map<string, InstanceType<typeof ICAL.Recur>>()

function parseRule(e: EventRow, tz: string): Parsed {
  const cacheKey = `${e.rrule}|${tz}|${e.allDay}`
  let recur = ruleCache.get(cacheKey)
  if (!recur) {
    recur = ICAL.Recur.fromString(e.rrule!)
    // UNTIL is often written in UTC while the start is local. Rewrite it on the wall clock of the event's
    // zone, otherwise the last repeat can be dropped or added depending on the offset.
    const until = recur.until
    if (until && until.zone === ICAL.Timezone.utcTimezone) {
      const ms = until.toUnixTime() * 1000
      recur.until = e.allDay
        ? ICAL.Time.fromDateString(msToWall(ms, tz).slice(0, 10))
        : ICAL.Time.fromDateTimeString(msToWall(ms, tz))
    }
    ruleCache.set(cacheKey, recur)
  }
  return { recur, tz }
}

const toIcalTime = (value: string, allDay: boolean) =>
  allDay ? ICAL.Time.fromDateString(value) : ICAL.Time.fromDateTimeString(value.length === 16 ? value + ':00' : value)

const fromIcalTime = (t: InstanceType<typeof ICAL.Time>, allDay: boolean) => {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const date = `${p(t.year, 4)}-${p(t.month)}-${p(t.day)}`
  return allDay ? date : `${date}T${p(t.hour)}:${p(t.minute)}:${p(t.second)}`
}

/** Normalises a stored wall time so "09:30" and "09:30:00" compare equal. */
const norm = (v: string) => (v.length === 16 ? v + ':00' : v)

function instant(value: string, allDay: boolean, tz: string) {
  return allDay ? dateToMs(value, tz) : wallToMs(value, tz)
}

/** Length of an event on the wall clock, so a repeat that crosses DST keeps its printed times. */
function wallLength(e: EventRow) {
  if (e.allDay) return Temporal.PlainDate.from(e.start).until(e.end, { largestUnit: 'days' })
  return Temporal.PlainDateTime.from(e.start).until(e.end, { largestUnit: 'hours' })
}

function addLength(start: string, e: EventRow): string {
  const len = wallLength(e)
  if (e.allDay) return Temporal.PlainDate.from(start).add(len).toString()
  return Temporal.PlainDateTime.from(start).add(len).toString({ smallestUnit: 'second' })
}

function occurrence(e: EventRow, start: string, end: string, viewTz: string, recurring: boolean): Occurrence {
  const tz = e.allDay ? viewTz : (e.tz ?? viewTz)
  return {
    key: recurring ? `${e.id}@${start}` : e.id,
    eventId: e.id,
    calendarId: e.calendarId,
    title: e.title,
    location: e.location,
    allDay: e.allDay,
    start: instant(start, e.allDay, tz),
    end: instant(end, e.allDay, tz),
    startDate: e.allDay ? start : undefined,
    endDate: e.allDay ? end : undefined,
    color: e.color,
    status: e.status,
    busy: e.busy,
    recurring,
  }
}

/**
 * Every appearance of the given events that touches [from, to), in epoch ms.
 * Pass all rows of a series together: edited single repeats replace the repeat they override,
 * and cancelled ones remove it.
 */
export function expand(events: EventRow[], from: number, to: number, viewTz: string): Occurrence[] {
  const overridden = new Map<string, Set<string>>()
  for (const e of events)
    if (e.recurrenceId) {
      const set = overridden.get(e.uid) ?? new Set()
      set.add(norm(e.recurrenceId))
      overridden.set(e.uid, set)
    }

  const out: Occurrence[] = []
  const hits = (o: Occurrence) => o.end > from && o.start < to || (o.start === o.end && o.start >= from && o.start < to)

  for (const e of events) {
    if (e.status === 'cancelled') continue
    if (e.rangeEnd <= from || e.rangeStart >= to) continue
    if (!e.rrule && !e.rdates?.length) {
      const o = occurrence(e, e.start, e.end, viewTz, false)
      if (hits(o)) out.push(o)
      continue
    }

    const tz = e.allDay ? viewTz : (e.tz ?? viewTz)
    const skip = new Set([...(e.exdates ?? []).map(norm), ...(overridden.get(e.uid) ?? [])])
    const starts = new Set<string>()
    const push = (start: string) => {
      if (skip.has(norm(start)) || starts.has(start)) return
      starts.add(start)
      const o = occurrence(e, start, addLength(start, e), viewTz, true)
      if (hits(o)) out.push(o)
    }

    if (e.rrule) {
      const { recur } = parseRule(e, tz)
      const it = recur.iterator(toIcalTime(e.start, e.allDay))
      for (let i = 0; i < MAX_STEPS; i++) {
        const t = it.next()
        if (!t) break
        const start = fromIcalTime(t, e.allDay)
        if (instant(start, e.allDay, tz) >= to) break
        push(start)
      }
    } else push(e.start)
    for (const r of e.rdates ?? []) if (instant(r, e.allDay, tz) < to) push(r)
  }
  return out.sort((a, b) => a.start - b.start || b.end - a.end)
}

/**
 * The span of time an event or series can ever touch, stored on the row so the database can skip
 * events a view doesn't need. Series without an end run until FOREVER.
 */
export function seriesRange(e: Pick<EventRow, 'start' | 'end' | 'allDay' | 'tz' | 'rrule' | 'rdates' | 'id' | 'uid'>, fallbackTz: string): [number, number] {
  const tz = e.tz ?? fallbackTz
  // All-day events are pinned to dates, not instants, so pad a day either side for every zone on Earth.
  const pad = e.allDay ? 26 * 3600_000 : 0
  const start = instant(e.start, e.allDay, tz) - pad
  let end = instant(e.end, e.allDay, tz) + pad
  if (e.rrule) {
    const recur = ICAL.Recur.fromString(e.rrule)
    if (!recur.until && !recur.count) return [start, FOREVER]
    const fake = { ...e, status: 'confirmed', busy: true, calendarId: '', title: '', rangeStart: -FOREVER, rangeEnd: FOREVER, createdAt: 0, updatedAt: 0 } as EventRow
    const all = expand([fake], -FOREVER, FOREVER, tz)
    for (const o of all) end = Math.max(end, o.end + pad)
  }
  for (const r of e.rdates ?? []) end = Math.max(end, instant(addLength(r, e as EventRow), e.allDay, tz) + pad)
  return [start, end]
}
