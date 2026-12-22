import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/data/db'
import { change, deleteCalendars, deleteOccurrence, moveOccurrence, newEvent, planImport, redo, resetHistory, saveEvent, undo } from '../src/data/mutations'
import { parseIcs } from '../src/engine/ics'
import type { EventRow } from '../src/engine/model'
import { expand } from '../src/engine/recurrence'
import { wallToMs } from '../src/engine/time'

const LON = 'Europe/London'
const ms = (w: string) => wallToMs(w, LON)
const week = (from: string) => [ms(`${from}T00:00:00`), ms(`${from}T00:00:00`) + 7 * 86_400_000] as const
const occurrences = async (from: string) => expand(await db.events.toArray(), ...week(from), LON)

beforeEach(async () => {
  await db.events.clear()
  await db.calendars.clear()
  resetHistory()
  await db.calendars.add({ id: 'cal', name: 'Work', color: 'blue', visible: true, order: 0, createdAt: 0 })
})

const standup = (): EventRow => newEvent({ title: 'Standup', allDay: false, start: '2027-03-22T09:30:00', end: '2027-03-22T09:45:00', calendarId: 'cal', tz: LON, rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }, LON)

describe('changes and undo', () => {
  it('undoes and redoes exactly what one change did', async () => {
    const a = newEvent({ title: 'A', allDay: false, start: '2027-03-22T10:00:00', end: '2027-03-22T11:00:00', calendarId: 'cal' }, LON)
    await change('Created A', { events: { put: [a] } })
    await change('Renamed A', { events: { put: [{ ...a, title: 'B' }] } })
    expect((await db.events.get(a.id))?.title).toBe('B')
    await undo()
    expect((await db.events.get(a.id))?.title).toBe('A')
    await undo()
    expect(await db.events.get(a.id)).toBeUndefined()
    await redo()
    await redo()
    expect((await db.events.get(a.id))?.title).toBe('B')
  })

  it('deletes a calendar with everything in it, and brings it all back', async () => {
    await change('seed', { events: { put: [standup()] } }, { quiet: true })
    await deleteCalendars(['cal'])
    expect(await db.events.count()).toBe(0)
    expect(await db.calendars.count()).toBe(0)
    await undo()
    expect(await db.events.count()).toBe(1)
    expect((await db.calendars.get('cal'))?.name).toBe('Work')
  })
})

describe('moving and deleting', () => {
  it('moves a one-off event, keeping its own time zone', async () => {
    const e = newEvent({ title: 'Call', allDay: false, start: '2027-03-22T15:00:00', end: '2027-03-22T16:00:00', calendarId: 'cal', tz: 'America/New_York' }, LON)
    await change('seed', { events: { put: [e] } }, { quiet: true })
    const [o] = await occurrences('2027-03-22')
    await moveOccurrence(o, o.start + 3_600_000, o.end + 3_600_000, LON)
    const row = await db.events.get(e.id)
    expect(row).toMatchObject({ start: '2027-03-22T16:00:00', end: '2027-03-22T17:00:00', tz: 'America/New_York' })
  })

  it('moves one repeat of a series as an edited repeat, leaving the rest', async () => {
    await change('seed', { events: { put: [standup()] } }, { quiet: true })
    const tuesday = (await occurrences('2027-03-22')).find((o) => o.start === ms('2027-03-23T09:30:00'))!
    await moveOccurrence(tuesday, ms('2027-03-23T11:00:00'), ms('2027-03-23T11:15:00'), LON)
    const after = await occurrences('2027-03-22')
    expect(after.filter((o) => o.title === 'Standup')).toHaveLength(5)
    expect(after.some((o) => o.start === ms('2027-03-23T09:30:00'))).toBe(false)
    expect(after.some((o) => o.start === ms('2027-03-23T11:00:00') && !o.recurring)).toBe(true)
    const edit = (await db.events.toArray()).find((r) => r.recurrenceId)
    expect(edit?.recurrenceId).toBe('2027-03-23T09:30:00')
  })

  it('deletes one repeat, or the whole series with its edits', async () => {
    await change('seed', { events: { put: [standup()] } }, { quiet: true })
    let occ = await occurrences('2027-03-22')
    await deleteOccurrence(occ[2], LON, 'this')
    occ = await occurrences('2027-03-22')
    expect(occ).toHaveLength(4)
    await moveOccurrence(occ[0], occ[0].start + 3_600_000, occ[0].end + 3_600_000, LON)
    occ = await occurrences('2027-03-22')
    await deleteOccurrence(occ[0], LON, 'all')
    expect(await db.events.count()).toBe(0)
  })

  it('saving "all events" moves the series and its edited repeats together', async () => {
    const s = standup()
    await change('seed', { events: { put: [s] } }, { quiet: true })
    const occ = await occurrences('2027-03-22')
    await moveOccurrence(occ[1], occ[1].start + 2 * 3_600_000, occ[1].end + 2 * 3_600_000, LON) // Tuesday's moved to 11:30
    const monday = (await occurrences('2027-03-22'))[0]
    await saveEvent({ title: 'Standup', allDay: false, start: '2027-03-22T10:00:00', end: '2027-03-22T10:15:00', calendarId: 'cal', tz: LON, rrule: s.rrule }, LON, { occurrence: monday, scope: 'all' })
    const series = await db.events.get(s.id)
    expect(series?.start).toBe('2027-03-22T10:00:00')
    const edit = (await db.events.toArray()).find((r) => r.recurrenceId)
    expect(edit?.recurrenceId).toBe('2027-03-23T10:00:00')
    const after = await occurrences('2027-03-22')
    expect(after.map((o) => new Date(o.start).toISOString().slice(11, 16))).toEqual(['10:00', '11:30', '10:00', '10:00', '10:00'])
  })
})

describe('import planning', () => {
  it('skips what is already there', async () => {
    const parsed = parseIcs(readFileSync('tests/fixtures/outlook.ics', 'utf8'), LON)
    const first = await planImport(db, parsed, { name: 'Outlook', color: 'teal' }, 'outlook.ics')
    await change('Imported', { calendars: { put: [first.calendar!] }, events: { put: first.rows } }, { quiet: true })
    const again = await planImport(db, parsed, { calendarId: first.calendarId }, 'outlook.ics')
    expect(again.rows).toHaveLength(0)
    expect(again.skipped).toBe(parsed.events.length)
  })
})
