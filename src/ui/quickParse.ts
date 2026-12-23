import type { PlainDate } from '../engine/time'
import { wallToMs } from '../engine/time'
import { parseDateQuery } from './dateQuery'

/*
  Quick add: "lunch with Sam fri 1pm 45m #work". Each part that is understood (repeat, length, time, date,
  calendar) is taken out of the sentence, and whatever is left is the title. The dialog shows the result as
  you type, so a wrong guess is seen before it's saved. Text in quotes is never read as a date or time.
  English words only for now, like the date box.
*/

export type QuickEvent = { title: string; allDay: boolean; start: number; end: number; calendarId?: string; rrule?: string; /** Something other than a title was understood. */ matched: boolean }

type Options = { today: PlainDate; now: number; tz: string; hour12: boolean; calendars: { id: string; name: string }[]; length?: number }

const DAY = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)'
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?\\s?(am|pm)?'

const code = (w: string) => CODES.find((c) => w.toUpperCase().startsWith(c))!

/** Minutes past midnight. With no am or pm, 1 to 6 means the afternoon, which is when people meet. */
function clock(h: string, m: string | undefined, mer: string | undefined, hour12: boolean): number | null {
  const n = +h
  const min = +(m ?? 0)
  if (min > 59) return null
  if (mer) return n < 1 || n > 12 ? null : (n % 12) * 60 + min + (mer === 'pm' ? 720 : 0)
  if (n > 23) return null
  const afternoon = n >= 1 && n <= 6 && !h.startsWith('0') && (m === undefined || hour12)
  return n * 60 + min + (afternoon ? 720 : 0)
}

export function parseQuickAdd(input: string, o: Options): QuickEvent | null {
  const quotes: string[] = []
  let s = ` ${input.replace(/["“”]([^"“”]+)["“”]/g, (_, q: string) => `\uE000${quotes.push(q) - 1}\uE000`).replace(/\s+/g, ' ')} `
  let matched = false
  const take = (re: string, ok: (m: RegExpExecArray) => boolean = () => true): RegExpExecArray | null => {
    const m = new RegExp(`(?<=\\s)${re}(?=[\\s,.;!?])`, 'i').exec(s)
    if (!m || !ok(m)) return null
    s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ')
    matched = true
    return m
  }

  let calendarId: string | undefined
  const flat = (v: string) => v.toLowerCase().replace(/[\s_-]+/g, '')
  take('#([^\\s#]+)', (m) => !!(calendarId = o.calendars.find((c) => flat(c.name).startsWith(flat(m[1])))?.id))

  // Repeats: "every weekday", "every tue and thu", "every 2 weeks".
  let rrule: string | undefined
  let days: string[] = []
  let monthly = false
  const setUnit = (unit: string, n: number) => {
    const every = n > 1 ? `;INTERVAL=${n}` : ''
    rrule = { day: `FREQ=DAILY${every}`, week: `FREQ=WEEKLY${every}`, month: `FREQ=MONTHLY${every}`, year: `FREQ=YEARLY${every}` }[unit]
    monthly = unit === 'month'
  }
  const list = take(`(?:every|each) (${DAY}s?(?:(?:, ?and |, ?| and | ?& ?)${DAY}s?)*)`)
  if (list) {
    days = CODES.filter((c) => list[1].split(/[\s,&]+/).some((w) => w && w !== 'and' && code(w) === c))
    rrule = `FREQ=WEEKLY;BYDAY=${days.join(',')}`
  } else if (take('(?:every|each) (?:weekday|workday)')) {
    days = CODES.slice(0, 5)
    rrule = `FREQ=WEEKLY;BYDAY=${days.join(',')}`
  } else {
    const every = take('(?:every|each) (?:(other|\\d{1,2}) )?(day|week|month|year)s?')
    if (every) setUnit(every[2].toLowerCase(), every[1] ? (every[1].toLowerCase() === 'other' ? 2 : +every[1]) : 1)
  }

  // Lengths come before times, so "2h" is never read as two o'clock.
  let length: number | undefined
  const hours = take('(?:for )?(\\d{1,2}(?:\\.\\d+)?)\\s?(?:h|hrs?|hours?)(?:\\s?(\\d{1,2})\\s?(?:m|mins?|minutes?)?)?')
  if (hours) length = Math.round(+hours[1] * 60) + +(hours[2] ?? 0)
  else {
    const mins = take('(?:for )?(\\d{1,3})\\s?(?:m|mins?|minutes?)')
    if (mins) length = +mins[1]
    else if (take('for half an hour')) length = 30
    else if (take('for an hour')) length = 60
  }
  if (length === 0) length = undefined

  let start: number | null = null
  let end: number | null = null
  // A range needs a sign that it's about time: am or pm, a colon, or "from". "Sprint 14-16" isn't one.
  const range = take(`(from |at )?${CLOCK}\\s?(?:-|–|—|to|until|till)\\s?${CLOCK}`, (m) => !!(m[1] || m[3] || m[4] || m[6] || m[7]) && clock(m[2], m[3], m[4]?.toLowerCase(), true) !== null && clock(m[5], m[6], m[7]?.toLowerCase(), true) !== null)
  if (range) {
    const [mer1, mer2] = [range[4]?.toLowerCase(), range[7]?.toLowerCase()]
    end = clock(range[5], range[6], mer2, o.hour12)!
    start = clock(range[2], range[3], mer1, o.hour12)!
    // "9-5pm" starts in the morning, "1-2pm" in the afternoon: the reading that ends after it starts, closest to the end.
    if (!mer1 && mer2 && +range[2] <= 12) {
      const am = (+range[2] % 12) * 60 + +(range[3] ?? 0)
      start = am + 720 < end ? am + 720 : am
    }
    if (!mer2 && end <= start && +range[5] <= 12) end += 720
    if (end <= start) end += 1440
  } else {
    const word = take('(?:at )?(noon|midday|midnight)')
    if (word) start = word[1].toLowerCase() === 'midnight' ? 1440 : 720
    else {
      const t =
        take('(?:at |from |@ ?)?(\\d{1,2})(?:[:.](\\d{2}))?\\s?(am|pm)', (m) => clock(m[1], m[2], m[3].toLowerCase(), o.hour12) !== null) ??
        take('(?:at |from |@ ?)?(\\d{1,2}):(\\d{2})', (m) => clock(m[1], m[2], undefined, o.hour12) !== null) ??
        take('(?:at |from |@ ?)(\\d{1,2})', (m) => clock(m[1], undefined, undefined, o.hour12) !== null)
      if (t) start = clock(t[1], t[2], t[3]?.toLowerCase(), o.hour12)
    }
  }

  let date: PlainDate | null = null
  let weekdayOnly = false
  const asDate = (m: RegExpExecArray) => !!(date = parseDateQuery(m[1], o.today))
  if (take('(?:on )?(\\d{4}-\\d{1,2}-\\d{1,2})', asDate) || take(`(?:on )?(\\d{1,2}(?:st|nd|rd|th)? ${MONTH}(?: \\d{4})?)`, asDate) || take(`(?:on )?(${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)`, asDate) || take('(in \\d{1,3} (?:days?|weeks?|months?|years?))', asDate)) void 0
  else if (take('(today|tomorrow|tmrw|tmr)', asDate)) void 0
  else if (take('tonight')) {
    date = o.today
    start ??= 19 * 60
  } else if (take(`(?:on )?((?:next |this )?${DAY})`, asDate)) weekdayOnly = true

  // "…daily" at the very end is a repeat; "Daily standup" is a name.
  if (!rrule) {
    const m = /\s(daily|weekly|monthly|yearly|annually)\s*$/i.exec(s)
    if (m) {
      s = s.slice(0, m.index)
      matched = true
      setUnit({ daily: 'day', weekly: 'week', monthly: 'month' }[m[1].toLowerCase()] ?? 'year', 1)
    }
  }
  const allDayWord = take('all[- ]day')

  const title = s
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/^[\s,;-]+|[\s,;-]+$/g, '')
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => quotes[+i])
    .trim()
  if (!title) return null

  const at = (d: PlainDate, min: number) => wallToMs(d.toPlainDateTime({ hour: 0 }).add({ minutes: min }).toString({ smallestUnit: 'second' }), o.tz)
  const allDay = !!allDayWord || start === null
  let day: PlainDate = date ?? o.today
  if (!date && days.length) while (!days.includes(CODES[day.dayOfWeek - 1])) day = day.add({ days: 1 })
  // A time that has already gone by means the next one: tomorrow, or the same weekday next week.
  if (start !== null && !allDay && at(day, start) <= o.now) {
    if (!date) do day = day.add({ days: 1 })
    while (days.length && !days.includes(CODES[day.dayOfWeek - 1]))
    else if (weekdayOnly && day.equals(o.today)) day = day.add({ days: 7 })
  }
  if (rrule?.startsWith('FREQ=WEEKLY') && !days.length) rrule += `;BYDAY=${CODES[day.dayOfWeek - 1]}`
  if (monthly) rrule += `;BYMONTHDAY=${day.day}`

  if (allDay) return { title, allDay, start: at(day, 0), end: at(day.add({ days: 1 }), 0), calendarId, rrule, matched }
  const from = at(day, start!)
  return { title, allDay, start: from, end: end !== null ? at(day, end) : from + (length ?? o.length ?? 60) * 60_000, calendarId, rrule, matched }
}
