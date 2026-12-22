import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DaymarkDB, importCalendar, rowsInRange } from '../src/data/db'
import { sampleData } from '../src/data/sample'
import { parseIcs } from '../src/engine/ics'
import { expand } from '../src/engine/recurrence'
import { wallToMs } from '../src/engine/time'
import { Temporal } from '../src/lib/temporal'

const LON = 'Europe/London'

describe('storage', () => {
  it('imports a file once, however many times it is dropped in', async () => {
    const db = new DaymarkDB('t1')
    const parsed = parseIcs(readFileSync('tests/fixtures/google.ics', 'utf8'), LON)
    const first = await importCalendar(db, parsed, { name: 'Work', color: 'blue' }, 'google.ics')
    expect(first.added).toBe(parsed.events.length)
    const again = await importCalendar(db, parsed, { calendarId: first.calendarId }, 'google.ics')
    expect(again).toMatchObject({ added: 0, skipped: parsed.events.length })
    expect((await db.calendars.get(first.calendarId))?.source?.app).toBe('Google Calendar')
  })

  it('reads only what a week needs, but keeps edits that moved out of it', async () => {
    const db = new DaymarkDB('t2')
    const parsed = parseIcs(readFileSync('tests/fixtures/google.ics', 'utf8'), LON)
    await importCalendar(db, parsed, { name: 'Work', color: 'blue' }, 'google.ics')
    // The week of 14 Dec: the cancelled repeat on the 18th must still hide that day's standup.
    const from = wallToMs('2026-12-14T00:00:00', LON)
    const to = wallToMs('2026-12-21T00:00:00', LON)
    const rows = await rowsInRange(db, from, to)
    expect(rows.some((r) => r.title === 'Office closed')).toBe(false)
    const standups = expand(rows, from, to, LON).filter((o) => o.title === 'Standup')
    expect(standups).toHaveLength(2)
  })

  it('builds a sample week around any date', () => {
    const { events, calendars } = sampleData(Temporal.PlainDate.from('2027-02-17'), LON)
    expect(calendars).toHaveLength(5)
    const from = wallToMs('2027-02-15T00:00:00', LON)
    const occ = expand(events, from, wallToMs('2027-02-22T00:00:00', LON), LON)
    expect(occ.length).toBeGreaterThan(30)
    expect(occ.every((o) => o.end >= o.start)).toBe(true)
  })
})
