import type { CalendarRow, EventRow } from '../engine/model'
import { seriesRange } from '../engine/recurrence'
import { startOfWeek, type PlainDate } from '../engine/time'
import { EVENT_COLORS } from '../theme/engine'

/*
  A deliberately absurd week for the frame-time harness: open /?stress=2000 to get 2,000 events in
  the visible week, in a separate database so the real calendar is never touched.
  The numbers are seeded, so every run measures the same week.
*/
export function stressData(today: PlainDate, tz: string, count: number): { calendars: CalendarRow[]; events: EventRow[] } {
  let seed = 42
  const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32)
  const now = Date.now()
  const calendars: CalendarRow[] = EVENT_COLORS.slice(0, 8).map((color, i) => ({ id: `stress-${i}`, name: `Stress ${i + 1}`, color, visible: true, order: i, createdAt: now }))
  const monday = startOfWeek(today, 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  const events = Array.from({ length: count }, (_, i): EventRow => {
    const date = monday.add({ days: Math.floor(rand() * 7) })
    const startMin = Math.floor(rand() * 92) * 15
    const len = [15, 30, 30, 45, 60, 60, 90, 120, 180][Math.floor(rand() * 9)]
    const endMin = Math.min(startMin + len, 24 * 60 - 1)
    const wall = (m: number) => `${date}T${pad(Math.floor(m / 60))}:${pad(m % 60)}:00`
    const row: EventRow = {
      id: `stress-${i}`, uid: `stress-${i}@daymark`, calendarId: calendars[i % calendars.length].id, title: `Event ${i + 1}`,
      allDay: false, start: wall(startMin), end: wall(endMin), tz, status: 'confirmed', busy: rand() > 0.15,
      rangeStart: 0, rangeEnd: 0, createdAt: now, updatedAt: now,
    }
    ;[row.rangeStart, row.rangeEnd] = seriesRange(row, tz)
    return row
  })
  return { calendars, events }
}
