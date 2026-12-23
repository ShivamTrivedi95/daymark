import type { EventColor } from '../theme/engine'

/*
  Times are stored the way people think about them and the way iCalendar files carry them:
  a wall-clock time plus the time zone it belongs to. "Standup at 09:30 in Europe/London" stays at 09:30
  across daylight-saving changes, and repeats are expanded in that zone, not in UTC.

  - Timed events: `start` and `end` are PlainDateTime strings ("2026-03-02T09:30:00"), with `tz` set.
    A null `tz` means a floating time that follows whoever is looking (some apps export these).
  - All-day events: `start` and `end` are PlainDate strings, `end` exclusive, as in iCalendar.
*/

export type CalendarRow = {
  id: string
  name: string
  color: EventColor
  visible: boolean
  order: number
  /** Where the calendar came from, so a later import of the same file can update it in place. */
  source?: { kind: 'ics' | 'csv' | 'sample' | 'link'; name: string; app?: string; importedAt: number }
  /** Set on a calendar followed by its link: read-only here, and kept matching what's published. */
  link?: CalendarLink
  createdAt: number
}

export type LinkError = 'blocked' | 'proxy' | 'missing' | 'private' | 'server' | 'offline' | 'format' | 'big'
export type CalendarLink = {
  url: string
  /** It could only be read through the proxy. */
  proxied: boolean
  checkedAt: number
  /** When something in it last changed. */
  updatedAt: number
  error?: LinkError
}

/** Calendars whose events can be changed here. */
export const isOwn = (c: CalendarRow) => !c.link

export type EventStatus = 'confirmed' | 'tentative' | 'cancelled'

export type EventRow = {
  id: string
  calendarId: string
  /** The iCalendar UID. Overrides of a repeating event share their series' UID. */
  uid: string
  title: string
  location?: string
  notes?: string
  url?: string
  allDay: boolean
  start: string
  end: string
  tz: string | null
  rrule?: string
  /** Skipped repeats, as wall-clock starts in the event's zone (or dates, for all-day). */
  exdates?: string[]
  /** Extra one-off repeats, same format. */
  rdates?: string[]
  /** Set on an edited single repeat: the original start it replaces. */
  recurrenceId?: string
  status: EventStatus
  busy: boolean
  color?: EventColor
  /** Minutes before the start. */
  reminders?: number[]
  attendees?: string[]
  /** The span of time this event or series can touch, in epoch ms, so a view can query only what it needs. */
  rangeStart: number
  rangeEnd: number
  createdAt: number
  updatedAt: number
}

/** One appearance of an event on the calendar, after repeats are expanded. */
export type Occurrence = {
  key: string
  eventId: string
  calendarId: string
  title: string
  location?: string
  allDay: boolean
  /** Epoch ms. For all-day events, midnight in the viewer's zone. */
  start: number
  end: number
  /** All-day only: PlainDate strings, end exclusive. */
  startDate?: string
  endDate?: string
  color?: EventColor
  status: EventStatus
  busy: boolean
  recurring: boolean
}

/** No real series runs past this; keeps rangeEnd an indexable number. */
export const FOREVER = 8.64e15

/** An event being made: just drawn on the grid, or typed into quick add, and not saved yet. */
export type DraftInit = { start: number; end: number; allDay: boolean; calendarId?: string; color?: EventColor; title?: string; rrule?: string }
