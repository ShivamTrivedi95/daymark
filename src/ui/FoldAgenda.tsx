import { useMemo } from 'react'
import { useOccurrences } from '../data/useCalendar'
import type { CalendarRow, Occurrence } from '../engine/model'
import { dayBounds, days as daysFrom, type PlainDate } from '../engine/time'
import AgendaView from './AgendaView'

/* What fills the other half of a folding screen while no event is open: the two weeks ahead. */
export default function FoldAgenda(p: { from: PlainDate; today: PlainDate; now: number; tz: string; hour12: boolean; calendars: CalendarRow[]; onOpen: (o: Occurrence, el: HTMLElement) => void; onPickDay: (d: PlainDate) => void }) {
  const start = p.from.toString()
  // Dates are new objects on every render; the same day should be the same list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => daysFrom(p.from, 14), [start])
  const { occurrences } = useOccurrences(dayBounds(days[0], p.tz)[0], dayBounds(days[13], p.tz)[1], p.tz, p.calendars)
  return <AgendaView {...p} days={days} occurrences={occurrences} compact onMore={null} />
}
