import type { PlainDate } from '../engine/time'
import { describeRule, time, weekday } from './format'

/*
  The small parsers and labels behind the editor's fields. Typing a time should work the way people
  write it in a message: "9", "930", "9:30", "9.30pm", "21:30", "noon".
*/

/** Minutes past midnight, or null if the text isn't a time. A bare "3" in 12-hour mode means 3 PM if `after` says so. */
export function parseTime(text: string, opts: { hour12?: boolean; after?: number } = {}): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '')
  if (!t) return null
  if (t === 'noon' || t === 'midday') return 720
  if (t === 'midnight') return 0
  const m = /^(\d{1,2})(?:[:.h]?(\d{2}))?(a|am|p|pm)?$/.exec(t)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  if (min > 59) return null
  const mer = m[3]?.[0]
  if (mer) {
    if (h < 1 || h > 12) return null
    if (mer === 'a') h = h === 12 ? 0 : h
    else h = h === 12 ? 12 : h + 12
  } else if (h > 23) return null
  let total = h * 60 + min
  // "3" right after a 2 PM start means 3 PM, not 3 AM.
  if (!mer && opts.hour12 && opts.after !== undefined && h < 12 && total < opts.after && total + 720 >= opts.after) total += 720
  return total
}

export function minutesLabel(min: number, hour12: boolean): string {
  return time(Date.UTC(2000, 0, 1, 0, min), 'UTC', hour12)
}

/** "30 min", "1 hr", "1.5 hrs", "2 hrs 15 min": the way Google writes lengths next to end times. */
export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`
  const h = min / 60
  if (min % 60 === 0) return `${h} hr${h > 1 ? 's' : ''}`
  if (min % 30 === 0) return `${h} hrs`
  return `${Math.floor(h)} hr${h >= 2 ? 's' : ''} ${min % 60} min`
}

export type RepeatOption = { id: string; rule: string | undefined; label: string }

/** The repeat choices that make sense for a start date, plus the event's own rule if it's something else. */
export function repeatOptions(start: PlainDate, current?: string): RepeatOption[] {
  const codes = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
  const code = codes[start.dayOfWeek - 1]
  const day = weekday(start, 'long')
  const nth = Math.ceil(start.day / 7)
  const last = start.day + 7 > start.daysInMonth
  const ord = ['', 'first', 'second', 'third', 'fourth', 'fifth'][nth]
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, start.month - 1, start.day)))
  const opts: RepeatOption[] = [
    { id: 'none', rule: undefined, label: 'Does not repeat' },
    { id: 'daily', rule: 'FREQ=DAILY', label: 'Every day' },
    { id: 'weekdays', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', label: 'Every weekday (Monday to Friday)' },
    { id: 'weekly', rule: `FREQ=WEEKLY;BYDAY=${code}`, label: `Weekly on ${day}` },
    { id: 'monthly-nth', rule: `FREQ=MONTHLY;BYDAY=${nth}${code}`, label: `Monthly on the ${ord} ${day}` },
    ...(last ? [{ id: 'monthly-last', rule: `FREQ=MONTHLY;BYDAY=-1${code}`, label: `Monthly on the last ${day}` }] : []),
    { id: 'monthly-day', rule: `FREQ=MONTHLY;BYMONTHDAY=${start.day}`, label: `Monthly on day ${start.day}` },
    { id: 'yearly', rule: 'FREQ=YEARLY', label: `Every year on ${month}` },
  ]
  if (nth === 5) opts.splice(opts.findIndex((o) => o.id === 'monthly-nth'), 1)
  if (current && !opts.some((o) => o.rule === current)) opts.push({ id: 'custom', rule: current, label: describeRule(current) })
  return opts
}
