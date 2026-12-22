import type { CalendarRow, EventRow } from '../engine/model'
import { seriesRange } from '../engine/recurrence'
import { msToWall, startOfWeek, wallToMs, type PlainDate } from '../engine/time'

/*
  A believable first week, built around today so the calendar never opens empty or out of date.
  It's chosen to show the hard cases at a glance: a busy overlapping afternoon, a short reminder,
  an overnight flight, a multi-day trip, free-time events and a repeating standup.
  One click clears it (phase 1).
*/

type Draft = Partial<EventRow> & { title: string; calendarId: string; day: number; from?: string; to?: string; days?: number }

export function sampleData(today: PlainDate, tz: string): { calendars: CalendarRow[]; events: EventRow[] } {
  const now = Date.now()
  const cal = (id: string, name: string, color: CalendarRow['color'], order: number): CalendarRow => ({
    id, name, color, visible: true, order, source: { kind: 'sample', name: 'Sample week', importedAt: now }, createdAt: now,
  })
  const calendars = [
    cal('sample-work', 'Work', 'blue', 0),
    cal('sample-personal', 'Personal', 'green', 1),
    cal('sample-fitness', 'Fitness', 'orange', 2),
    cal('sample-family', 'Family', 'pink', 3),
    cal('sample-travel', 'Travel', 'cyan', 4),
  ]

  // Built on a Monday-to-Sunday week whatever the locale, so work stays on weekdays.
  const monday = startOfWeek(today, 1)
  const W = 'sample-work'
  const drafts: Draft[] = [
    { calendarId: W, title: 'Standup', day: 0, from: '09:30', to: '09:45', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', url: 'https://meet.google.com/abc-defg-hij' },
    { calendarId: W, title: 'Design review: onboarding', day: 0, from: '11:00', to: '12:00', location: 'Room 2' },
    { calendarId: W, title: 'Focus: calendar drag physics', day: 0, from: '13:30', to: '16:00', busy: false },
    { calendarId: W, title: '1:1 with Alex', day: 1, from: '10:00', to: '10:30', rrule: 'FREQ=WEEKLY;BYDAY=TU' },
    { calendarId: W, title: 'Roadmap planning', day: 1, from: '14:00', to: '16:00', location: 'Big room' },
    { calendarId: W, title: 'Interview: frontend engineer', day: 1, from: '14:30', to: '15:30', url: 'https://zoom.us/j/1234567890' },
    { calendarId: W, title: 'Sync with SF team', day: 1, from: '15:00', to: '15:30', tz: 'America/Los_Angeles', status: 'tentative' },
    { calendarId: W, title: 'Ship release notes', day: 1, from: '16:00', to: '16:05' },
    { calendarId: W, title: 'Customer call', day: 2, from: '09:00', to: '09:50' },
    { calendarId: W, title: 'Lunch & learn: motion design', day: 2, from: '12:30', to: '13:30' },
    { calendarId: W, title: 'Pairing', day: 2, from: '15:00', to: '17:30' },
    { calendarId: W, title: 'Retro', day: 3, from: '16:00', to: '17:00' },
    { calendarId: W, title: 'Demo day', day: 4, from: '11:00', to: '12:30', location: 'Main hall' },
    { calendarId: W, title: 'No-meeting afternoon', day: 4, from: '13:00', to: '17:00', busy: false },
    { calendarId: 'sample-fitness', title: 'Gym', day: 0, from: '07:00', to: '08:00', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' },
    { calendarId: 'sample-fitness', title: 'Park run', day: 5, from: '09:00', to: '10:00' },
    { calendarId: 'sample-personal', title: 'Dentist', day: 2, from: '08:15', to: '08:45', location: 'High Street Dental' },
    { calendarId: 'sample-personal', title: 'Pick up dry cleaning', day: 3, from: '18:00', to: '18:15' },
    { calendarId: 'sample-personal', title: 'Read', day: 0, from: '21:30', to: '22:00', rrule: 'FREQ=DAILY' },
    { calendarId: 'sample-family', title: 'Dinner with Priya & Tom', day: 3, from: '19:00', to: '21:00', location: 'Dishoom' },
    { calendarId: 'sample-family', title: 'Call Mum', day: 6, from: '17:00', to: '17:45' },
    { calendarId: 'sample-family', title: 'Sam’s birthday 🎂', day: 4, allDay: true, rrule: 'FREQ=YEARLY' },
    { calendarId: 'sample-travel', title: 'Flight to Lisbon', day: 5, from: '22:40', days: 1, to: '01:15' },
    { calendarId: 'sample-travel', title: 'Lisbon trip', day: 5, allDay: true, days: 3, busy: false },
    { calendarId: W, title: 'Quarter planning week', day: 0, allDay: true, days: 3, busy: false },
  ]

  const events = drafts.map((d, i): EventRow => {
    const date = monday.add({ days: d.day })
    const endDate = date.add({ days: d.days ?? (d.allDay ? 1 : 0) })
    const allDay = d.allDay ?? false
    const row: EventRow = {
      id: `sample-${i}`,
      uid: `sample-${i}@almanac`,
      calendarId: d.calendarId,
      title: d.title,
      location: d.location,
      url: d.url,
      allDay,
      start: allDay ? date.toString() : `${date}T${d.from}:00`,
      end: allDay ? endDate.toString() : `${endDate}T${d.to}:00`,
      tz: allDay ? null : (d.tz ?? tz),
      rrule: d.rrule,
      status: d.status ?? 'confirmed',
      busy: d.busy ?? !allDay,
      rangeStart: 0,
      rangeEnd: 0,
      createdAt: now,
      updatedAt: now,
    }
    // The SF sync is stored in Los Angeles time but chosen to land at 15:00 for whoever is looking.
    if (d.tz && d.tz !== tz) {
      const at = wallToMs(`${date}T15:00:00`, tz)
      row.start = msToWall(at, d.tz)
      row.end = msToWall(at + 30 * 60_000, d.tz)
    }
    ;[row.rangeStart, row.rangeEnd] = seriesRange(row, tz)
    return row
  })
  return { calendars, events }
}
