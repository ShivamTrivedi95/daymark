import type { PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'

/* Dates and times in the reader's own conventions, with the small habits good calendars share. */

const cache = new Map<string, Intl.DateTimeFormat>()
function fmt(opts: Intl.DateTimeFormatOptions, tz?: string) {
  const key = JSON.stringify(opts) + tz
  let f = cache.get(key)
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz })))
  return f
}

/** "9 AM", "9:30 AM", or "09:30" in 24-hour locales. The minutes are dropped on the hour in 12-hour time. */
export function time(ms: number, tz: string, hour12: boolean): string {
  const d = new Date(ms)
  const parts = fmt({ hour: 'numeric', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23' }, tz).formatToParts(d)
  if (hour12 && parts.find((p) => p.type === 'minute')?.value === '00')
    return parts.filter((p) => p.type !== 'minute' && !(p.type === 'literal' && p.value === ':')).map((p) => p.value).join('')
  return parts.map((p) => p.value).join('')
}

/** "9:30 – 10 AM": the AM/PM is said once when both ends share it. */
export function timeRange(start: number, end: number, tz: string, hour12: boolean): string {
  const a = time(start, tz, hour12)
  const b = time(end, tz, hour12)
  if (hour12) {
    const pa = a.slice(-2)
    if (pa === b.slice(-2)) return `${a.slice(0, -3)} – ${b}`
  }
  return `${a} – ${b}`
}

/** Hour labels down the side of the grid. */
export function hourLabel(hour: number, hour12: boolean): string {
  if (!hour12) return `${String(hour).padStart(2, '0')}:00`
  const h = hour % 12 || 12
  return `${h} ${hour < 12 ? 'AM' : 'PM'}`
}

const toDate = (d: PlainDate) => new Date(Date.UTC(d.year, d.month - 1, d.day, 12))

export const weekday = (d: PlainDate, style: 'short' | 'narrow' | 'long' = 'short') => fmt({ weekday: style }, 'UTC').format(toDate(d))
export const monthYear = (d: PlainDate) => fmt({ month: 'long', year: 'numeric' }, 'UTC').format(toDate(d))
export const monthShort = (d: PlainDate) => fmt({ month: 'short' }, 'UTC').format(toDate(d))
export const fullDate = (d: PlainDate) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, 'UTC').format(toDate(d))

/** "Tue, Mar 10", in the reader's own order. */
export const shortDate = (d: PlainDate) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }, 'UTC').format(toDate(d))

/** "December 2026", or "Dec 2026 – Jan 2027" when the visible days cross a month. */
export function rangeTitle(first: PlainDate, last: PlainDate, short: boolean | 'month' = false): string {
  if (first.month === last.month && first.year === last.year) return short === 'month' ? monthShort(first) : short ? `${monthShort(first)} ${first.year}` : monthYear(first)
  if (first.year === last.year) return `${monthShort(first)} – ${monthShort(last)} ${last.year}`
  return `${monthShort(first)} ${first.year} – ${monthShort(last)} ${last.year}`
}

/** Short zone label for the gutter: "GMT", "GMT+1", "PST". */
export function zoneLabel(tz: string): string {
  return fmt({ timeZoneName: 'short' }, tz).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? tz
}

const DAYS: Record<string, string> = { MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday', SU: 'Sunday' }

/** "Every weekday", "Weekly on Tuesday", "Monthly on the 2nd Tuesday", "Every year". */
export function describeRule(rrule: string): string {
  const p = Object.fromEntries(rrule.split(';').map((kv) => kv.split('=')))
  const n = Number(p.INTERVAL ?? 1)
  const every = (unit: string) => (n > 1 ? `Every ${n} ${unit}s` : unit === 'day' ? 'Every day' : unit === 'year' ? 'Every year' : `${unit[0].toUpperCase()}${unit.slice(1)}ly`)
  let text: string
  if (p.FREQ === 'DAILY') text = every('day')
  else if (p.FREQ === 'WEEKLY') {
    const days: string[] = p.BYDAY ? p.BYDAY.split(',') : []
    if (days.length === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((d) => days.includes(d))) text = n > 1 ? `Every ${n} weeks on weekdays` : 'Every weekday'
    else text = days.length ? `${every('week')} on ${days.map((d) => DAYS[d] ?? d).join(', ')}` : every('week')
  } else if (p.FREQ === 'MONTHLY') {
    const m = /^(-?\d)?([A-Z]{2})$/.exec(p.BYDAY ?? '')
    const ord = (k: string) => ({ '1': '1st', '2': '2nd', '3': '3rd', '4': '4th', '-1': 'last' })[k] ?? `${k}th`
    text = m ? `${every('month')} on the ${ord(m[1] ?? '1')} ${DAYS[m[2]]}` : every('month')
  } else if (p.FREQ === 'YEARLY') text = every('year')
  else text = 'Repeats'
  if (p.COUNT) text += `, ${p.COUNT} times`
  else if (p.UNTIL) text += `, until ${fullDate(Temporal.PlainDate.from(`${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}`))}`
  return text
}

/** Newer spellings of cities whose zone names the browser still lists under the old one. */
const CITY: Record<string, string> = { Calcutta: 'Kolkata', Saigon: 'Ho Chi Minh City', Katmandu: 'Kathmandu', Rangoon: 'Yangon', Kiev: 'Kyiv', Godthab: 'Nuuk', Faeroe: 'Faroe', UTC: 'UTC' }
/** "Kolkata" for Asia/Calcutta. */
export function zoneCity(tz: string): string {
  const last = tz.split('/').pop()!.replace(/_/g, ' ')
  return CITY[last] ?? last
}

const relative = (min: number) => {
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} before`
  if (min === 0) return 'At the start'
  if (min % 10080 === 0) return say(min / 10080, 'week')
  if (min % 1440 === 0) return say(min / 1440, 'day')
  if (min % 60 === 0) return say(min / 60, 'hour')
  return `${min} min before`
}

/** "10 min before", or for all-day events "The day before at 9 AM". */
export function reminderLabel(min: number, allDay: boolean, hour12: boolean): string {
  if (!allDay) return relative(min)
  const back = Math.ceil(min / 1440)
  const day = back <= 0 ? 'On the day' : back === 1 ? 'The day before' : back === 7 ? 'A week before' : `${back} days before`
  return `${day} at ${time(Date.UTC(2000, 0, 1, 0, back * 1440 - min), 'UTC', hour12)}`
}
