import Dexie, { type EntityTable } from 'dexie'
import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow, EventRow } from '../engine/model'
import type { EventColor } from '../theme/engine'

/*
  Everything lives in IndexedDB in this browser. No account, no server.
  Events are indexed by the span of time they can touch (rangeStart, rangeEnd), so drawing a week
  reads only the rows that week needs, even with ten years of history.
*/

export type SettingRow = { key: string; value: unknown }

export class DaymarkDB extends Dexie {
  calendars!: EntityTable<CalendarRow, 'id'>
  events!: EntityTable<EventRow, 'id'>
  settings!: EntityTable<SettingRow, 'key'>

  constructor(name = 'daymark') {
    super(name)
    this.version(1).stores({
      calendars: 'id, order',
      events: 'id, calendarId, uid, rangeStart, rangeEnd, [calendarId+uid]',
      settings: 'key',
    })
    // Phase 2: reminders are found through their own index instead of reading every event.
    this.version(2).stores({ events: 'id, calendarId, uid, rangeStart, rangeEnd, [calendarId+uid], *reminders' })
  }
}

/** /?stress=N opens a separate, throwaway database for performance runs. */
export const stressCount = typeof location === 'undefined' ? 0 : Number(new URLSearchParams(location.search).get('stress') ?? 0)
export const db = new DaymarkDB(stressCount ? 'daymark-stress' : 'daymark')

/**
 * Rows that can appear in [from, to), plus every edited repeat of the series among them, because an
 * edit moved out of the range still has to hide the repeat it replaced.
 */
export async function rowsInRange(database: DaymarkDB, from: number, to: number): Promise<EventRow[]> {
  const hits = await database.events.where('rangeStart').below(to).and((e) => e.rangeEnd > from).toArray()
  const seriesUids = [...new Set(hits.filter((e) => e.rrule).map((e) => e.uid))]
  if (!seriesUids.length) return hits
  const have = new Set(hits.map((e) => e.id))
  const edits = await database.events.where('uid').anyOf(seriesUids).and((e) => !!e.recurrenceId && !have.has(e.id)).toArray()
  return hits.concat(edits)
}

export type ImportResult = { calendarId: string; added: number; skipped: number }

/**
 * Saves a parsed file into a calendar. Events already there (same UID and repeat) are skipped,
 * so importing the same export twice changes nothing.
 */
export async function importCalendar(
  database: DaymarkDB,
  parsed: ParsedCalendar,
  target: { calendarId: string } | { name: string; color: EventColor },
  fileName: string,
): Promise<ImportResult> {
  return database.transaction('rw', database.calendars, database.events, async () => {
    const now = Date.now()
    let calendarId: string
    if ('calendarId' in target) calendarId = target.calendarId
    else {
      calendarId = crypto.randomUUID()
      const order = (await database.calendars.count()) || 0
      await database.calendars.add({
        id: calendarId,
        name: target.name,
        color: target.color,
        visible: true,
        order,
        source: { kind: 'ics', name: fileName, app: parsed.app, importedAt: now },
        createdAt: now,
      })
    }
    const existing = new Set(
      (await database.events.where('calendarId').equals(calendarId).toArray()).map((e) => `${e.uid}|${e.recurrenceId ?? ''}`),
    )
    const fresh = parsed.events.filter((e) => !existing.has(`${e.uid}|${e.recurrenceId ?? ''}`))
    await database.events.bulkAdd(fresh.map((e) => ({ ...e, id: crypto.randomUUID(), calendarId, createdAt: now, updatedAt: now })))
    return { calendarId, added: fresh.length, skipped: parsed.events.length - fresh.length }
  })
}
