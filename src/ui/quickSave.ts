import { saveEvent } from '../data/mutations'
import type { CalendarRow } from '../engine/model'
import { msToDate, msToWall, type PlainDate } from '../engine/time'
import { fullDate, timeRange } from './format'
import { parseQuickAdd, type QuickEvent } from './quickParse'

/* What quick add and ⌘K share: reading a line in the current context, saying what it means, and saving it. */

export type QuickContext = { calendars: CalendarRow[]; calendarId: string; today: PlainDate; now: number; tz: string; hour12: boolean; length: number; reminder: number | null }

export const readQuick = (text: string, c: QuickContext) =>
  parseQuickAdd(text, { today: c.today, now: c.now, tz: c.tz, hour12: c.hour12, calendars: c.calendars, length: c.length })

export function saveQuick(e: QuickEvent, c: QuickContext) {
  const wall = (ms: number) => (e.allDay ? msToWall(ms, c.tz).slice(0, 10) : msToWall(ms, c.tz))
  return saveEvent(
    { title: e.title, allDay: e.allDay, calendarId: e.calendarId ?? c.calendarId, start: wall(e.start), end: wall(e.end), tz: e.allDay ? null : c.tz, rrule: e.rrule, reminders: !e.allDay && c.reminder !== null ? [c.reminder] : undefined },
    c.tz,
  )
}

export function quickWhen(e: QuickEvent, c: QuickContext) {
  const day = fullDate(msToDate(e.start, c.tz))
  return e.allDay ? `${day} · All day` : `${day} · ${timeRange(e.start, e.end, c.tz, c.hour12)}`
}
