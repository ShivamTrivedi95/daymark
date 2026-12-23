import { Temporal } from '../lib/temporal'
import { meetingLink, type ImportedEvent, type ParsedCalendar } from './ics'
import { seriesRange } from './recurrence'

/*
  Calendars exported as spreadsheets. Outlook writes one, Google reads one, and people keep them by hand.
  A CSV has no standard columns, no time zones and, worst, no way to tell 3/4 March from 4 March. So the
  columns are matched by name first, the date order is worked out from the whole file, and both are shown
  for the person to correct before anything is saved.
*/

export const CSV_FIELDS = ['title', 'startDate', 'startTime', 'endDate', 'endTime', 'allDay', 'location', 'notes', 'url'] as const
export type CsvField = (typeof CSV_FIELDS)[number]
export type DateOrder = 'dmy' | 'mdy' | 'ymd'
export type CsvMapping = { columns: Partial<Record<CsvField, number>>; order: DateOrder }
export type CsvTable = { headers: string[]; rows: string[][] }
export type CsvGuess = { table: CsvTable; mapping: CsvMapping; orderCertain: boolean; app: string }

/** RFC 4180, plus what real files do: semicolons or tabs, a byte-order mark, quotes over several lines. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.slice(0, src.search(/\r?\n|$/))
  const count = (d: string) => firstLine.split(d).length
  const delimiter = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (src[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) rows.push([...row, cell])
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const NAMES: Record<CsvField, RegExp> = {
  title: /^(subject|title|summary|event( name)?|name)$/i,
  startDate: /^(start ?date|start|date|begin( date)?|from|start date ?time)$/i,
  startTime: /^(start ?time|time|from time)$/i,
  endDate: /^(end ?date|end|to|until|end date ?time)$/i,
  endTime: /^(end ?time|to time)$/i,
  allDay: /^all[- ]?day( event)?$/i,
  location: /^(location|where|place|venue)$/i,
  notes: /^(description|notes?|details|body|comments?)$/i,
  url: /^(url|link|website)$/i,
}

const DATE = /^\s*(\d{1,4})[/.\-\s](\d{1,2})[/.\-\s](\d{1,4})(?:[T,\s]+(.*))?$/

export function readCsv(text: string, localeOrder: DateOrder = 'dmy'): CsvGuess {
  const [headers = [], ...rows] = parseCsv(text)
  if (!headers.length || !rows.length) throw new Error('The file has no rows of events under its header row.')
  const columns: CsvMapping['columns'] = {}
  for (const f of CSV_FIELDS) {
    const i = headers.findIndex((h, at) => NAMES[f].test(h.trim()) && !Object.values(columns).includes(at))
    if (i !== -1) columns[f] = i
  }
  // The first number past 12 can only be a day, and settles it for the whole file.
  const dates = rows.flatMap((r) => [columns.startDate, columns.endDate].flatMap((c) => (c === undefined ? [] : [DATE.exec(r[c] ?? '')])))
  const known = dates.filter((m) => !!m)
  let order: DateOrder | undefined
  if (known.some((m) => m[1].length === 4)) order = 'ymd'
  else if (known.some((m) => +m[1] > 12)) order = 'dmy'
  else if (known.some((m) => +m[2] > 12)) order = 'mdy'
  const app = headers.some((h) => /meeting organizer|show time as/i.test(h)) ? 'Outlook' : /^subject$/i.test(headers[0]?.trim()) ? 'Google Calendar' : 'Unknown app'
  return { table: { headers: headers.map((h) => h.trim()), rows }, mapping: { columns, order: order ?? localeOrder }, orderCertain: !!order, app }
}

const pad = (n: number | string, w = 2) => String(n).padStart(w, '0')

function readDate(text: string, order: DateOrder): { date: string; time?: string } | null {
  const m = DATE.exec(text)
  if (!m) return null
  const [a, b, c] = [+m[1], +m[2], +m[3]]
  let [y, mo, d] = m[1].length === 4 ? [a, b, c] : order === 'dmy' ? [c, b, a] : order === 'mdy' ? [c, a, b] : [a, b, c]
  if (y < 100) y += y < 70 ? 2000 : 1900
  try {
    return { date: Temporal.PlainDate.from({ year: y, month: mo, day: d }, { overflow: 'reject' }).toString(), time: m[4] }
  } catch {
    return null
  }
}

/** "12:30 PM", "10:00:00", "2pm" as "HH:MM:SS". */
function readTime(text: string | undefined): string | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?(?:[:.](\d{2}))?(?:\.\d+)?\s*([ap])?\.?m?\.?\s*$/i.exec(text ?? '')
  if (!m) return null
  let h = +m[1]
  if (m[4]) h = (h % 12) + (m[4].toLowerCase() === 'p' ? 12 : 0)
  if (h > 23 || +(m[2] ?? 0) > 59) return null
  return `${pad(h)}:${m[2] ?? '00'}:${m[3] ?? '00'}`
}

/** A stable id from what an event says, so importing the same file again finds it already there. */
function hash(text: string): string {
  let a = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(text)) a = BigInt.asUintN(64, (a ^ BigInt(b)) * 0x100000001b3n)
  return a.toString(16).padStart(16, '0')
}

export function mapCsv({ table, app }: Pick<CsvGuess, 'table' | 'app'>, { columns, order }: CsvMapping, tz: string): ParsedCalendar {
  const events: ImportedEvent[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  const at = (re: RegExp) => table.headers.findIndex((h) => re.test(h))
  const [remOn, remDate, remTime, showAs] = [at(/^reminder on/i), at(/^reminder date/i), at(/^reminder time/i), at(/^show time as/i)]
  let skipped = 0
  let unread = 0

  table.rows.forEach((r, i) => {
    const get = (f: CsvField) => (columns[f] === undefined ? undefined : r[columns[f]]?.trim() || undefined)
    const title = get('title') ?? '(No title)'
    const start = readDate(get('startDate') ?? '', order)
    if (!start) {
      skipped++
      if (unread++ < 5) warnings.push(`Row ${i + 2}, “${title}”: no start date that reads as ${order === 'dmy' ? 'day/month/year' : order === 'mdy' ? 'month/day/year' : 'year-month-day'}.`)
      return
    }
    const startTime = readTime(get('startTime') ?? start.time)
    const endCell = readDate(get('endDate') ?? '', order)
    const endTime = readTime(get('endTime') ?? endCell?.time)
    const allDay = /^(true|yes|y|1|x)$/i.test(get('allDay') ?? '') || !startTime
    let from: string
    let to: string
    if (allDay) {
      from = start.date
      const last = endCell?.date ?? start.date
      // Outlook writes the midnight after the last day; Google and people write the last day itself.
      const exclusive = endTime === '00:00:00' && last > from
      to = exclusive ? last : Temporal.PlainDate.from(last < from ? from : last).add({ days: 1 }).toString()
    } else {
      from = `${start.date}T${startTime}`
      to = endTime ? `${endCell?.date ?? start.date}T${endTime}` : Temporal.PlainDateTime.from(from).add({ hours: 1 }).toString({ smallestUnit: 'second' })
      if (to < from) to = endCell ? from : Temporal.PlainDateTime.from(to).add({ days: 1 }).toString({ smallestUnit: 'second' })
    }
    const uid = `csv-${hash([title, from, to, get('location') ?? ''].join('\n'))}@daymark`
    if (seen.has(uid)) return void skipped++
    seen.add(uid)

    let reminders: number[] | undefined
    const rem = /^true$/i.test(r[remOn] ?? '') && !allDay ? readDate(r[remDate] ?? '', order) : null
    const remAt = rem && readTime(r[remTime])
    if (rem && remAt) {
      const m = Math.round(Temporal.PlainDateTime.from(`${rem.date}T${remAt}`).until(from, { largestUnit: 'minutes' }).minutes)
      if (m >= 0) reminders = [m]
    }
    const show = r[showAs]?.trim()
    const row: ImportedEvent = {
      uid, title, location: get('location'), notes: get('notes'), url: get('url') ?? meetingLink(get('notes')) ?? meetingLink(get('location')),
      allDay, start: from, end: to, tz: allDay ? null : tz, reminders,
      // Outlook's codes: 1 tentative, 2 busy, 3 free, 4 out of office.
      status: show === '1' ? 'tentative' : 'confirmed',
      busy: show !== '3',
      rangeStart: 0, rangeEnd: 0,
    }
    ;[row.rangeStart, row.rangeEnd] = seriesRange({ ...row, id: '' }, tz)
    events.push(row)
  })
  if (unread > 5) warnings.push(`${unread - 5} more rows had no date that could be read.`)
  if (skipped > unread) warnings.push(`${skipped - unread} duplicate rows were left out.`)
  return {
    kind: 'csv', app, events, warnings,
    stats: { events: events.length, recurring: 0, edits: 0, allDay: events.filter((e) => e.allDay).length, zones: [], skipped },
  }
}
