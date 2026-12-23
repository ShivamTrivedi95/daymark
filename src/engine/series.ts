import ICAL from 'ical.js'
import { Temporal } from '../lib/temporal'
import type { EventRow } from './model'
import { msToWall, wallToMs } from './time'

/*
  "This and following". iCalendar has no such thing, so every app does it the same way: the series ends
  just before the chosen repeat, and a second series with its own UID starts there. The hard parts are
  the leftovers: a rule that says "10 times" has to be shared between the two halves, and skipped or
  edited repeats have to go with the half they belong to.
*/

const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const norm = (v: string) => (v.length === 16 ? v + ':00' : v)

export const ruleParts = (rule: string) => new Map(rule.split(';').filter(Boolean).map((kv) => kv.split('=') as [string, string]))
const ruleText = (p: Map<string, string>) => [...p].map(([k, v]) => `${k}=${v}`).join(';')
const compact = (v: string) => v.replace(/[-:]/g, '')

/** How many times the rule fires before `start` (a wall time in the event's zone). Skipped repeats count, as COUNT counts them. */
export function repeatsBefore(row: EventRow, start: string): number {
  if (!row.rrule) return row.start < start ? 1 : 0
  const parse = (v: string) => (row.allDay ? ICAL.Time.fromDateString(v) : ICAL.Time.fromDateTimeString(norm(v)))
  // COUNT stays: a series that already ran out can't have more repeats. UNTIL can't matter before `start`.
  const p = ruleParts(row.rrule)
  p.delete('UNTIL')
  const it = ICAL.Recur.fromString(ruleText(p)).iterator(parse(row.start))
  const limit = parse(start)
  let n = 0
  for (let t = it.next(); t && t.compare(limit) < 0 && n < 50_000; t = it.next()) n++
  return n
}

/** UNTIL is written in UTC for zoned events, as the standard asks, and as a plain date or time otherwise. */
function untilBefore(start: string, row: EventRow): string {
  if (row.allDay) return compact(Temporal.PlainDate.from(start).subtract({ days: 1 }).toString())
  if (!row.tz) return compact(Temporal.PlainDateTime.from(start).subtract({ seconds: 1 }).toString({ smallestUnit: 'second' }))
  return compact(msToWall(wallToMs(start, row.tz) - 1000, 'UTC')) + 'Z'
}

export type Split = { head: EventRow; tail: EventRow; headEdits: EventRow[]; tailEdits: EventRow[] }

/**
 * Cuts a series in two at `start`, one of its repeats. Returns null when that is the first repeat,
 * because then "this and following" is the whole series.
 */
export function splitSeries(row: EventRow, edits: EventRow[], start: string): Split | null {
  const before = repeatsBefore(row, start)
  if (before === 0 && !(row.rdates ?? []).some((d) => norm(d) < start)) return null
  const id = crypto.randomUUID()
  const uid = `${id}@daymark`
  const length = row.allDay
    ? Temporal.PlainDate.from(row.start).until(row.end, { largestUnit: 'days' })
    : Temporal.PlainDateTime.from(row.start).until(row.end, { largestUnit: 'hours' })
  const end = row.allDay
    ? Temporal.PlainDate.from(start).add(length).toString()
    : Temporal.PlainDateTime.from(start).add(length).toString({ smallestUnit: 'second' })

  let headRule: string | undefined
  let tailRule: string | undefined
  if (row.rrule) {
    const h = ruleParts(row.rrule)
    h.delete('COUNT')
    h.set('UNTIL', untilBefore(start, row))
    headRule = ruleText(h)
    const t = ruleParts(row.rrule)
    if (t.has('COUNT')) t.set('COUNT', String(Math.max(1, Number(t.get('COUNT')) - before)))
    tailRule = ruleText(t)
  }
  const part = (list: string[] | undefined, keep: (v: string) => boolean) => {
    const out = (list ?? []).filter((v) => keep(norm(v)))
    return out.length ? out : undefined
  }
  const isBefore = (v: string) => v < start
  const isAfter = (v: string) => v >= start
  return {
    head: { ...row, rrule: headRule, exdates: part(row.exdates, isBefore), rdates: part(row.rdates, isBefore) },
    tail: { ...row, id, uid, start, end, rrule: tailRule, exdates: part(row.exdates, isAfter), rdates: part(row.rdates, (v) => v > start) },
    headEdits: edits.filter((e) => isBefore(norm(e.recurrenceId!))),
    tailEdits: edits.filter((e) => isAfter(norm(e.recurrenceId!))).map((e) => ({ ...e, uid })),
  }
}

/**
 * A rule names its days, so moving a "weekly on Tuesday" series to Wednesday has to rewrite the rule too,
 * or the next repeat would jump back to Tuesday. Rules the move doesn't contradict are left alone.
 */
export function shiftRule(rule: string, from: string, to: string): string {
  const a = Temporal.PlainDate.from(from.slice(0, 10))
  const b = Temporal.PlainDate.from(to.slice(0, 10))
  const p = ruleParts(rule)
  // An end written as an exact time moves with the event, or a later start would lose the last repeat.
  const until = p.get('UNTIL')
  if (until?.includes('T') && from.includes('T') && to.includes('T')) {
    const wall = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}T${until.slice(9, 11)}:${until.slice(11, 13)}:${until.slice(13, 15)}`
    const by = Temporal.PlainDateTime.from(from).until(to, { largestUnit: 'minutes' })
    p.set('UNTIL', compact(Temporal.PlainDateTime.from(wall).add(by).toString({ smallestUnit: 'second' })) + (until.endsWith('Z') ? 'Z' : ''))
  }
  if (a.equals(b)) return ruleText(p)
  const [old, now] = [CODES[a.dayOfWeek - 1], CODES[b.dayOfWeek - 1]]
  const byday = p.get('BYDAY')?.split(',')
  if (p.get('FREQ') === 'WEEKLY' && byday?.includes(old) && !byday.includes(now)) {
    p.set('BYDAY', CODES.filter((c) => (c === now || byday.includes(c)) && c !== old).join(','))
  } else if (p.get('FREQ') === 'MONTHLY' && byday?.length === 1 && byday[0].endsWith(old)) {
    const last = byday[0].startsWith('-1') && b.day + 7 > b.daysInMonth
    p.set('BYDAY', `${last ? -1 : Math.min(4, Math.ceil(b.day / 7))}${now}`)
  } else if (p.get('BYMONTHDAY') === String(a.day)) {
    p.set('BYMONTHDAY', String(b.day))
    if (p.get('BYMONTH') === String(a.month)) p.set('BYMONTH', String(b.month))
  }
  return ruleText(p)
}
