import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import type { CalendarRow, EventRow, Occurrence } from '../engine/model'
import { expand } from '../engine/recurrence'
import { db, rowsInRange } from './db'

export function useCalendars(): CalendarRow[] | undefined {
  return useLiveQuery(() => db.calendars.orderBy('order').toArray(), [])
}

/**
 * Everything visible in [from, to). While the next week loads, the last result stays on screen,
 * so moving between weeks never flashes an empty grid.
 */
export function useOccurrences(from: number, to: number, tz: string, calendars: CalendarRow[] | undefined) {
  const rows = useLiveQuery(() => rowsInRange(db, from, to).then((r) => ({ from, to, r })), [from, to])
  const [last, setLast] = useState<{ from: number; to: number; r: EventRow[] } | undefined>(undefined)
  if (rows && rows !== last) setLast(rows)
  const data = rows ?? last

  return useMemo(() => {
    if (!data || !calendars) return { occurrences: [] as Occurrence[], ready: false }
    const visible = new Set(calendars.filter((c) => c.visible).map((c) => c.id))
    const occ = expand(data.r.filter((e) => visible.has(e.calendarId)), from, to, tz)
    return { occurrences: occ, ready: data.from === from && data.to === to }
  }, [data, calendars, from, to, tz])
}
