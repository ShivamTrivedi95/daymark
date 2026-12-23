import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/data/db'
import { change, deleteOccurrence, moveOccurrence, newEvent, resetHistory, saveEvent, undo } from '../src/data/mutations'
import { remindersBetween, rowsWithReminders } from '../src/data/reminders'
import { buildIndex, search } from '../src/data/search'
import { exportIcs, parseIcs } from '../src/engine/ics'
import type { EventRow } from '../src/engine/model'
import { expand } from '../src/engine/recurrence'
import { repeatsBefore, shiftRule } from '../src/engine/series'
import { msToWall, wallToMs } from '../src/engine/time'

const LON = 'Europe/London'
const ms = (w: string, tz = LON) => wallToMs(w, tz)
const starts = async (from: string, to: string, tz = LON) =>
  expand(await db.events.toArray(), ms(`${from}T00:00:00`), ms(`${to}T00:00:00`), LON).map((o) => (o.allDay ? o.startDate! : msToWall(o.start, tz).slice(0, 16)))
const at = async (start: string) => expand(await db.events.toArray(), ms(start), ms(start) + 1000, LON).find((o) => o.start === ms(start))!
const seed = (over: Partial<EventRow>) => newEvent({ title: 'Gym', allDay: false, start: '2027-03-02T07:00:00', end: '2027-03-02T08:00:00', calendarId: 'cal', tz: LON, rrule: 'FREQ=WEEKLY;BYDAY=TU', ...over }, LON)
const put = (...rows: EventRow[]) => change('seed', { events: { put: rows } }, { quiet: true })

beforeEach(async () => {
  await db.events.clear()
  await db.calendars.clear()
  resetHistory()
  await db.calendars.add({ id: 'cal', name: 'Work', color: 'blue', visible: true, order: 0, createdAt: 0 })
})

describe('this and following', () => {
  const fields = (row: EventRow, start: string, end: string) => ({ title: row.title, allDay: row.allDay, calendarId: 'cal', tz: row.tz, rrule: row.rrule, start, end })

  it('splits the series, across a daylight-saving change, and undoes in one step', async () => {
    const row = seed({})
    await put(row)
    await saveEvent({ ...fields(row, '2027-03-30T18:00:00', '2027-03-30T19:30:00'), title: 'Gym, evening' }, LON, { occurrence: await at('2027-03-30T07:00:00'), scope: 'following' })
    expect(await starts('2027-03-01', '2027-04-12')).toEqual(['2027-03-02T07:00', '2027-03-09T07:00', '2027-03-16T07:00', '2027-03-23T07:00', '2027-03-30T18:00', '2027-04-06T18:00'])
    const rows = await db.events.toArray()
    expect(new Set(rows.map((r) => r.uid)).size).toBe(2)
    expect(rows.map((r) => r.title).sort()).toEqual(['Gym', 'Gym, evening'])
    await undo()
    expect(await db.events.count()).toBe(1)
    expect((await starts('2027-03-01', '2027-04-12'))[4]).toBe('2027-03-30T07:00')
  })

  it('shares a COUNT between the halves, counting skipped repeats', async () => {
    const row = seed({ rrule: 'FREQ=WEEKLY;BYDAY=TU;COUNT=6', exdates: ['2027-03-09T07:00:00', '2027-04-06T07:00:00'] })
    await put(row)
    const before = await starts('2027-01-01', '2028-01-01')
    await saveEvent({ ...fields(row, '2027-03-23T07:00:00', '2027-03-23T08:00:00'), title: 'New' }, LON, { occurrence: await at('2027-03-23T07:00:00'), scope: 'following' })
    expect(await starts('2027-01-01', '2028-01-01')).toEqual(before)
    expect((await db.events.toArray()).find((r) => r.title === 'New')?.rrule).toBe('FREQ=WEEKLY;BYDAY=TU;COUNT=3')
  })

  it('moves the weekday in the rule too, and carries later edits along', async () => {
    const row = seed({})
    await put(row)
    const later = await at('2027-03-30T07:00:00')
    await moveOccurrence(later, ms('2027-03-30T12:00:00'), ms('2027-03-30T13:00:00'), LON)
    await saveEvent(fields(row, '2027-03-17T07:00:00', '2027-03-17T08:00:00'), LON, { occurrence: await at('2027-03-16T07:00:00'), scope: 'following' })
    expect(await starts('2027-03-01', '2027-04-12')).toEqual(['2027-03-02T07:00', '2027-03-09T07:00', '2027-03-17T07:00', '2027-03-24T07:00', '2027-03-30T12:00', '2027-04-07T07:00'])
  })

  it('is the whole series when it starts at the first repeat', async () => {
    const row = seed({})
    await put(row)
    await saveEvent({ ...fields(row, '2027-03-02T07:00:00', '2027-03-02T08:00:00'), title: 'Swim' }, LON, { occurrence: await at('2027-03-02T07:00:00'), scope: 'following' })
    const rows = await db.events.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: row.id, title: 'Swim', rrule: 'FREQ=WEEKLY;BYDAY=TU' })
  })

  it('deletes this and later repeats, all-day series too', async () => {
    const row = seed({ allDay: true, tz: null, start: '2027-03-01', end: '2027-03-02', rrule: 'FREQ=DAILY' })
    await put(row)
    const o = expand([row], ms('2027-03-04T00:00:00'), ms('2027-03-05T00:00:00'), LON)[0]
    await deleteOccurrence(o, LON, 'following')
    expect(await starts('2027-02-01', '2027-06-01')).toEqual(['2027-03-01', '2027-03-02', '2027-03-03'])
  })

  it('comes back the same through .ics', async () => {
    const row = seed({ tz: 'America/New_York' })
    await put(row)
    await saveEvent(fields(row, '2027-03-16T09:00:00', '2027-03-16T10:00:00'), LON, { occurrence: await at('2027-03-16T11:00:00'), scope: 'following' })
    const rows = await db.events.toArray()
    const again = parseIcs(exportIcs(await db.calendars.toArray(), rows), LON).events.map((e, i) => ({ ...e, id: String(i), calendarId: 'cal', createdAt: 0, updatedAt: 0 }))
    const span = [ms('2027-03-01T00:00:00'), ms('2027-05-01T00:00:00')] as const
    expect(expand(again, ...span, LON).map((o) => o.start)).toEqual(expand(rows, ...span, LON).map((o) => o.start))
  })
})

describe('series details', () => {
  it('counts repeats before a date', () => {
    expect(repeatsBefore(seed({}), '2027-03-23T07:00:00')).toBe(3)
    expect(repeatsBefore(seed({}), '2027-03-02T07:00:00')).toBe(0)
  })
  it('rewrites rules only where a move contradicts them', () => {
    expect(shiftRule('FREQ=WEEKLY;BYDAY=TU', '2027-03-02', '2027-03-03')).toBe('FREQ=WEEKLY;BYDAY=WE')
    expect(shiftRule('FREQ=WEEKLY;BYDAY=MO,TU', '2027-03-02', '2027-03-01')).toBe('FREQ=WEEKLY;BYDAY=MO,TU')
    expect(shiftRule('FREQ=MONTHLY;BYDAY=1TU', '2027-03-02', '2027-03-10')).toBe('FREQ=MONTHLY;BYDAY=2WE')
    expect(shiftRule('FREQ=MONTHLY;BYDAY=-1TU', '2027-03-30', '2027-03-31')).toBe('FREQ=MONTHLY;BYDAY=-1WE')
    expect(shiftRule('FREQ=MONTHLY;BYMONTHDAY=2', '2027-03-02', '2027-03-05')).toBe('FREQ=MONTHLY;BYMONTHDAY=5')
    expect(shiftRule('FREQ=DAILY;UNTIL=20270310T070000Z', '2027-03-02T07:00:00', '2027-03-02T09:00:00')).toBe('FREQ=DAILY;UNTIL=20270310T090000Z')
  })
  it('keeps edited repeats at the same moment when a series changes zone', async () => {
    const row = seed({})
    await put(row)
    await moveOccurrence(await at('2027-03-09T07:00:00'), ms('2027-03-09T12:00:00'), ms('2027-03-09T13:00:00'), LON)
    await saveEvent({ title: 'Gym', allDay: false, calendarId: 'cal', rrule: row.rrule, tz: 'America/New_York', start: '2027-03-02T07:00:00', end: '2027-03-02T08:00:00' }, LON, { occurrence: await at('2027-03-02T07:00:00'), scope: 'all' })
    expect(await starts('2027-03-01', '2027-03-12')).toEqual(['2027-03-02T12:00', '2027-03-09T12:00'])
  })
})

describe('reminders', () => {
  it('finds the ones that came due, for repeats and all-day events', async () => {
    await put(seed({ reminders: [10, 1440] }), newEvent({ title: 'Bin day', allDay: true, start: '2027-03-09', end: '2027-03-10', calendarId: 'cal', tz: null, reminders: [-540] }, LON), seed({ title: 'Quiet', rrule: undefined }))
    const rows = await rowsWithReminders(db)
    expect(rows).toHaveLength(2)
    const due = (a: string, b: string) => remindersBetween(rows, ms(a), ms(b), LON).map((d) => `${d.o.title} ${d.minutes}`)
    expect(due('2027-03-09T06:49:00', '2027-03-09T06:50:00')).toEqual(['Gym 10'])
    expect(due('2027-03-09T06:50:00', '2027-03-09T06:55:00')).toEqual([])
    expect(due('2027-03-08T06:00:00', '2027-03-09T10:00:00')).toEqual(['Gym 1440', 'Gym 10', 'Bin day -540'])
  })
  it('stays quiet for a repeat that was moved, and rings for its new time', async () => {
    await put(seed({ reminders: [10] }))
    await moveOccurrence(await at('2027-03-09T07:00:00'), ms('2027-03-09T12:00:00'), ms('2027-03-09T13:00:00'), LON)
    const rows = await rowsWithReminders(db)
    expect(remindersBetween(rows, ms('2027-03-09T00:00:00'), ms('2027-03-10T00:00:00'), LON).map((d) => msToWall(d.at, LON))).toEqual(['2027-03-09T11:50:00'])
  })
  it('survives export, including the 9 AM kind on all-day events', () => {
    const row = newEvent({ title: 'Bin day', allDay: true, start: '2027-03-09', end: '2027-03-10', calendarId: 'cal', tz: null, reminders: [-540, 900] }, LON)
    expect(parseIcs(exportIcs([], [row]), LON).events[0].reminders).toEqual([-540, 900])
  })
})

describe('search', () => {
  it('leads with titles, ignores accents, and lands on the next repeat', async () => {
    await put(seed({}), seed({ title: 'Café with Zoë', rrule: undefined, start: '2027-03-20T10:00:00', end: '2027-03-20T11:00:00' }), seed({ title: 'Trip', rrule: undefined, notes: 'Pack gym shoes\nand a hat' }))
    const index = await buildIndex(db)
    const find = (q: string) => search(db, index, q, ms('2027-03-10T12:00:00'), LON)
    const gym = await find('gym')
    expect(gym.map((h) => h.occurrence.title)).toEqual(['Gym', 'Trip'])
    expect(msToWall(gym[0].occurrence.start, LON)).toBe('2027-03-16T07:00:00')
    expect(gym[1].snippet).toBe('Pack gym shoes')
    expect((await find('cafe zoe'))[0].occurrence.title).toBe('Café with Zoë')
    expect(await find('nothing here')).toEqual([])
  })
  it('finds the last repeat of a series that has ended', async () => {
    await put(seed({ rrule: 'FREQ=WEEKLY;BYDAY=TU;COUNT=3' }))
    const [hit] = await search(db, await buildIndex(db), 'gym', ms('2027-06-01T00:00:00'), LON)
    expect(msToWall(hit.occurrence.start, LON)).toBe('2027-03-16T07:00:00')
  })
})
