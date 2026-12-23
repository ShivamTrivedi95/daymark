import ICAL from 'ical.js'
import { Temporal } from '../lib/temporal'
import { FOREVER, type CalendarRow, type EventRow, type EventStatus } from './model'
import { seriesRange } from './recurrence'
import { msToWall, wallToMs } from './time'
import { isZone, resolveZone } from './zones'

/*
  Reading and writing iCalendar (.ics), the one format every calendar app can export and import.
  The reader is forgiving: each app bends the standard its own way, and a calendar someone brings in
  should arrive whole or explain exactly what it couldn't read. The writer is strict, so files open
  everywhere, Outlook included.
*/

type ITime = InstanceType<typeof ICAL.Time>
type IComponent = InstanceType<typeof ICAL.Component>
type IProperty = InstanceType<typeof ICAL.Property>

export type ImportedEvent = Omit<EventRow, 'id' | 'calendarId' | 'createdAt' | 'updatedAt'>
export type ParsedCalendar = {
  kind?: 'ics' | 'csv'
  name?: string
  app: string
  events: ImportedEvent[]
  warnings: string[]
  stats: { events: number; recurring: number; edits: number; allDay: number; zones: string[]; skipped: number }
}

const APPS: [RegExp, string][] = [
  [/google/i, 'Google Calendar'],
  [/microsoft|outlook|exchange/i, 'Outlook'],
  [/notion|cron/i, 'Notion Calendar'],
  [/apple|icloud|mac os x|ios/i, 'Apple Calendar'],
  [/proton/i, 'Proton Calendar'],
  [/fastmail|cyrus/i, 'Fastmail'],
  [/mozilla|thunderbird/i, 'Thunderbird'],
  [/daymark/i, 'Daymark'],
]

export function detectApp(prodId: string | undefined): string {
  if (!prodId) return 'Unknown app'
  return APPS.find(([re]) => re.test(prodId))?.[1] ?? 'Unknown app'
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const timeToDate = (t: ITime) => `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)}`
const timeToWall = (t: ITime) => `${timeToDate(t)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`

export function parseIcs(text: string, fallbackTz: string): ParsedCalendar {
  const warnings: string[] = []
  let root: IComponent
  try {
    // Some exports start with a byte-order mark or blank lines, which the parser rejects.
    root = new ICAL.Component(ICAL.parse(text.replace(/^\uFEFF/, '').trimStart()))
  } catch (err) {
    throw new Error(`This doesn't look like a calendar file. ${(err as Error).message}`, { cause: err })
  }
  const cal = root.name === 'vcalendar' ? root : root.getFirstSubcomponent('vcalendar')
  if (!cal) throw new Error('No calendar found in this file.')

  // Register the file's own zone definitions, so even an unrecognised zone ("Customized Time Zone")
  // can still be turned into real instants.
  for (const vtz of cal.getAllSubcomponents('vtimezone')) {
    try {
      const zone = new ICAL.Timezone(vtz)
      if (zone.tzid && !ICAL.TimezoneService.has(zone.tzid)) ICAL.TimezoneService.register(zone, zone.tzid)
    } catch {
      /* a broken definition only matters if an event uses it, and that event reports it */
    }
  }

  const app = detectApp(cal.getFirstPropertyValue('prodid') as string | undefined)
  const calTz = resolveZone(cal.getFirstPropertyValue('x-wr-timezone') as string | undefined)
  const name = (cal.getFirstPropertyValue('x-wr-calname') as string | undefined) ?? undefined
  const zones = new Set<string>()
  const unknownZones = new Set<string>()
  const seen = new Set<string>()
  const events: ImportedEvent[] = []
  let skipped = 0

  /** The zone a time belongs to, as an IANA name, plus the instant it names. */
  function read(prop: IProperty | null, value?: ITime): { allDay: boolean; tz: string | null; ms: number | null; t: ITime } | null {
    const t = value ?? (prop?.getFirstValue() as ITime | undefined)
    if (!t || typeof t !== 'object' || !('year' in t)) return null
    if (t.isDate) return { allDay: true, tz: null, ms: null, t }
    if (t.zone === ICAL.Timezone.utcTimezone) return { allDay: false, tz: 'UTC', ms: t.toUnixTime() * 1000, t }
    const tzid = prop?.getParameter('tzid') as string | undefined
    if (!tzid) {
      // Floating: Google writes X-WR-TIMEZONE for these; otherwise it follows the viewer.
      return { allDay: false, tz: calTz, ms: calTz ? wallToMs(timeToWall(t), calTz) : null, t }
    }
    const iana = resolveZone(tzid)
    if (iana) return { allDay: false, tz: iana, ms: wallToMs(timeToWall(t), iana), t }
    unknownZones.add(tzid)
    // Fall back to the file's own definition, shown in the viewer's zone.
    const ms = t.zone ? t.toUnixTime() * 1000 : wallToMs(timeToWall(t), fallbackTz)
    return { allDay: false, tz: fallbackTz, ms, t }
  }

  /** A time from EXDATE, RDATE or RECURRENCE-ID, written as a wall time in the event's own zone. */
  function inEventZone(prop: IProperty, value: ITime, eventTz: string | null, allDay: boolean): string | null {
    if (allDay || value.isDate) return timeToDate(value)
    const r = read(prop, value)
    if (!r) return null
    if (r.ms === null || !eventTz) return timeToWall(value)
    return msToWall(r.ms, eventTz)
  }

  for (const ve of cal.getAllSubcomponents('vevent')) {
    try {
      const dtstart = ve.getFirstProperty('dtstart')
      const start = read(dtstart)
      if (!start) {
        skipped++
        continue
      }
      let allDay = start.allDay
      let tz = start.tz
      let startStr = allDay ? timeToDate(start.t) : tz && start.ms !== null ? msToWall(start.ms, tz) : timeToWall(start.t)

      let endStr: string
      const dtend = ve.getFirstProperty('dtend')
      const end = read(dtend)
      const duration = ve.getFirstPropertyValue('duration') as InstanceType<typeof ICAL.Duration> | null
      if (end && end.allDay === allDay) {
        endStr = allDay ? timeToDate(end.t) : tz && end.ms !== null ? msToWall(end.ms, tz) : timeToWall(end.t)
      } else if (duration) {
        const secs = duration.toSeconds()
        endStr = allDay
          ? Temporal.PlainDate.from(startStr).add({ days: Math.max(1, Math.round(secs / 86400)) }).toString()
          : Temporal.PlainDateTime.from(startStr).add({ seconds: secs }).toString({ smallestUnit: 'second' })
      } else {
        // RFC 5545: no end means one day for dates and zero length for times.
        endStr = allDay ? Temporal.PlainDate.from(startStr).add({ days: 1 }).toString() : startStr
      }

      // Outlook marks all-day events with a flag and midnight-to-midnight times instead of dates.
      const msAllDay = String(ve.getFirstPropertyValue('x-microsoft-cdo-alldayevent') ?? '').toUpperCase() === 'TRUE'
      if (msAllDay && !allDay && startStr.endsWith('T00:00:00') && endStr.endsWith('T00:00:00')) {
        allDay = true
        tz = null
        startStr = startStr.slice(0, 10)
        endStr = endStr.slice(0, 10)
      }
      if (allDay && Temporal.PlainDate.compare(endStr, startStr) <= 0) endStr = Temporal.PlainDate.from(startStr).add({ days: 1 }).toString()
      if (!allDay && Temporal.PlainDateTime.compare(endStr, startStr) < 0) endStr = startStr

      const uid = String(ve.getFirstPropertyValue('uid') ?? `daymark-${startStr}-${endStr}-${ve.getFirstPropertyValue('summary') ?? ''}`)
      const ridProp = ve.getFirstProperty('recurrence-id')
      const recurrenceId = ridProp ? (inEventZone(ridProp, ridProp.getFirstValue() as ITime, tz, allDay) ?? undefined) : undefined
      const dedupe = `${uid}|${recurrenceId ?? ''}`
      if (seen.has(dedupe)) {
        skipped++
        continue
      }
      seen.add(dedupe)

      const rruleValue = ve.getFirstPropertyValue('rrule') as InstanceType<typeof ICAL.Recur> | null
      const rrule = rruleValue ? rruleValue.toString() : undefined
      const collect = (name: string) =>
        ve.getAllProperties(name).flatMap((p) =>
          (p.getValues() as ITime[])
            .filter((v) => v && typeof v === 'object' && 'year' in v)
            .map((v) => inEventZone(p, v, tz, allDay))
            .filter((v): v is string => !!v),
        )
      const exdates = collect('exdate')
      const rdates = collect('rdate')

      const rawStatus = String(ve.getFirstPropertyValue('status') ?? 'CONFIRMED').toLowerCase()
      const status: EventStatus = rawStatus === 'cancelled' ? 'cancelled' : rawStatus === 'tentative' ? 'tentative' : 'confirmed'
      const transp = String(ve.getFirstPropertyValue('transp') ?? '').toUpperCase()
      const msBusy = String(ve.getFirstPropertyValue('x-microsoft-cdo-busystatus') ?? '').toUpperCase()
      const busy = transp !== 'TRANSPARENT' && msBusy !== 'FREE'

      const reminders = ve
        .getAllSubcomponents('valarm')
        .map((a) => a.getFirstPropertyValue('trigger'))
        .filter((t): t is InstanceType<typeof ICAL.Duration> => !!t && typeof t === 'object' && 'toSeconds' in t)
        .map((d) => Math.round(-d.toSeconds() / 60))
        // Apps put all-day reminders at, say, 9 AM on the day, which is after the event's midnight start.
        .filter((m) => m >= (allDay ? -1440 : 0))
      const attendees = ve
        .getAllProperties('attendee')
        .map((p) => (p.getParameter('cn') as string | undefined) ?? String(p.getFirstValue()).replace(/^mailto:/i, ''))
        .filter(Boolean)

      const text = (k: string) => {
        const v = ve.getFirstPropertyValue(k)
        return v == null || v === '' ? undefined : String(v)
      }
      const description = text('description')
      // Files and feeds come from anyone, so only web addresses are kept: a link here is something people click.
      const url = webLink(text('url')) ?? meetingLink(description) ?? meetingLink(text('location'))

      const row: ImportedEvent = {
        uid,
        title: text('summary') ?? '(No title)',
        location: text('location'),
        notes: description,
        url,
        allDay,
        start: startStr,
        end: endStr,
        tz: allDay ? null : tz,
        rrule,
        exdates: exdates.length ? exdates : undefined,
        rdates: rdates.length ? rdates : undefined,
        recurrenceId,
        status,
        busy,
        reminders: reminders.length ? [...new Set(reminders)].sort((a, b) => a - b) : undefined,
        attendees: attendees.length ? attendees : undefined,
        rangeStart: -FOREVER,
        rangeEnd: FOREVER,
      }
      const [rs, re] = seriesRange({ ...row, id: '' }, fallbackTz)
      row.rangeStart = rs
      row.rangeEnd = re
      if (row.tz && row.tz !== 'UTC') zones.add(row.tz)
      events.push(row)
    } catch (err) {
      skipped++
      const title = ve.getFirstPropertyValue('summary')
      warnings.push(`Skipped “${title ?? 'an event'}”: ${(err as Error).message}`)
    }
  }

  for (const z of unknownZones) warnings.push(`Time zone “${z}” isn't a standard name. Its events use the file's own definition and are shown in your zone.`)
  if (skipped && !warnings.length) warnings.push(`${skipped} duplicate or empty ${skipped === 1 ? 'entry was' : 'entries were'} skipped.`)

  return {
    name,
    app,
    events,
    warnings,
    stats: {
      events: events.filter((e) => !e.recurrenceId).length,
      recurring: events.filter((e) => e.rrule).length,
      edits: events.filter((e) => e.recurrenceId).length,
      allDay: events.filter((e) => e.allDay).length,
      zones: [...zones].sort(),
      skipped,
    },
  }
}

const webLink = (v: string | undefined) => (v && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim() : undefined)

/** Finds a video-call link in free text, so it can become a "Join" button. */
export function meetingLink(text: string | undefined): string | undefined {
  if (!text) return undefined
  const m = /https:\/\/(?:[\w-]+\.)?(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|whereby\.com|meet\.jit\.si|webex\.com)\/[^\s<>"')]+/i.exec(text)
  return m?.[0]
}

/* ---------- Writing ---------- */

const CRLF = '\r\n'

function escapeText(v: string) {
  return v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,')
}

/** Lines longer than 75 bytes are folded, without splitting a multi-byte character. */
function fold(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const parts: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const b = enc.encode(ch).length
    const limit = parts.length ? 74 : 75
    if (bytes + b > limit) {
      parts.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += b
  }
  parts.push(cur)
  return parts.join(CRLF + ' ')
}

const compact = (wall: string) => wall.replace(/[-:]/g, '')

function timeProp(name: string, value: string, allDay: boolean, tz: string | null): string {
  if (allDay) return `${name};VALUE=DATE:${compact(value)}`
  if (tz === 'UTC') return `${name}:${compact(value)}Z`
  if (!tz) return `${name}:${compact(value)}`
  return `${name};TZID=${tz}:${compact(value)}`
}

function offsetString(ns: number) {
  const mins = Math.round(ns / 6e10)
  const sign = mins < 0 ? '-' : '+'
  const a = Math.abs(mins)
  return `${sign}${pad(Math.floor(a / 60))}${pad(a % 60)}`
}

/**
 * A VTIMEZONE built from the browser's own zone database, listing each real transition in the years
 * the calendar uses. Outlook needs these; Google and Apple are happy either way.
 */
export function vtimezone(tz: string, fromYear: number, toYear: number): string[] {
  const lines = ['BEGIN:VTIMEZONE', `TZID:${tz}`]
  let cursor = Temporal.ZonedDateTime.from({ timeZone: tz, year: fromYear, month: 1, day: 1 })
  const end = Temporal.ZonedDateTime.from({ timeZone: tz, year: toYear + 1, month: 1, day: 1 })
  const jan = cursor.offsetNanoseconds
  const jul = cursor.with({ month: 7 }).offsetNanoseconds
  const standardOffset = Math.min(jan, jul)
  let any = false
  for (;;) {
    const next = cursor.getTimeZoneTransition('next')
    if (!next || Temporal.ZonedDateTime.compare(next, end) >= 0) break
    const before = next.subtract({ nanoseconds: 1 })
    const from = before.offsetNanoseconds
    const to = next.offsetNanoseconds
    // DTSTART is the local time just before the change, on the old offset (RFC 5545 3.6.5).
    const local = next.toInstant().toZonedDateTimeISO(`${offsetString(from).slice(0, 3)}:${offsetString(from).slice(3)}`).toPlainDateTime()
    const kind = to > standardOffset ? 'DAYLIGHT' : 'STANDARD'
    lines.push(`BEGIN:${kind}`, `DTSTART:${compact(local.toString({ smallestUnit: 'second' }))}`, `TZOFFSETFROM:${offsetString(from)}`, `TZOFFSETTO:${offsetString(to)}`, `END:${kind}`)
    any = true
    cursor = next
  }
  if (!any) {
    const off = offsetString(cursor.offsetNanoseconds)
    lines.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${off}`, `TZOFFSETTO:${off}`, 'END:STANDARD')
  }
  lines.push('END:VTIMEZONE')
  return lines
}

export function exportIcs(calendars: CalendarRow[], events: EventRow[], now = Date.now()): string {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daymark//Daymark Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  if (calendars.length === 1) out.push(`X-WR-CALNAME:${escapeText(calendars[0].name)}`)

  const years = new Map<string, [number, number]>()
  const thisYear = new Date(now).getUTCFullYear()
  for (const e of events) {
    if (!e.tz || e.tz === 'UTC' || e.allDay || !isZone(e.tz)) continue
    const y = Number(e.start.slice(0, 4))
    const last = e.rrule ? (e.rangeEnd >= FOREVER ? thisYear + 10 : Number(msToWall(e.rangeEnd, e.tz).slice(0, 4))) : Number(e.end.slice(0, 4))
    const [a, b] = years.get(e.tz) ?? [y, last]
    years.set(e.tz, [Math.min(a, y), Math.max(b, last)])
  }
  for (const [tz, [a, b]] of [...years].sort()) out.push(...vtimezone(tz, a, b))

  const stamp = compact(new Date(now).toISOString().slice(0, 19)) + 'Z'
  for (const e of events) {
    const v = ['BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`]
    if (e.recurrenceId) v.push(timeProp('RECURRENCE-ID', e.recurrenceId, e.allDay, e.tz))
    v.push(timeProp('DTSTART', e.start, e.allDay, e.tz), timeProp('DTEND', e.end, e.allDay, e.tz))
    if (e.rrule) v.push(`RRULE:${e.rrule}`)
    if (e.exdates?.length) v.push(timeProp('EXDATE', e.exdates.map(compact).join(','), e.allDay, e.tz))
    if (e.rdates?.length) v.push(timeProp('RDATE', e.rdates.map(compact).join(','), e.allDay, e.tz))
    v.push(`SUMMARY:${escapeText(e.title)}`)
    if (e.location) v.push(`LOCATION:${escapeText(e.location)}`)
    if (e.notes) v.push(`DESCRIPTION:${escapeText(e.notes)}`)
    if (e.url) v.push(`URL:${e.url}`)
    v.push(`STATUS:${e.status.toUpperCase()}`, `TRANSP:${e.busy ? 'OPAQUE' : 'TRANSPARENT'}`)
    // Names without an address stay local: an ATTENDEE must carry one.
    for (const a of e.attendees ?? []) if (a.includes('@')) v.push(`ATTENDEE:mailto:${a}`)
    for (const m of e.reminders ?? []) v.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${m < 0 ? '' : '-'}PT${Math.abs(m)}M`, 'END:VALARM')
    v.push('END:VEVENT')
    out.push(...v)
  }
  out.push('END:VCALENDAR')
  return out.map(fold).join(CRLF) + CRLF
}
