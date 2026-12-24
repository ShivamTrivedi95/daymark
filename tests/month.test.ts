import { describe, expect, it } from 'vitest'
import type { Occurrence } from '../src/engine/model'
import { dateToMs, msToDate, wallToMs } from '../src/engine/time'
import { dayNumber, dayOf, packWeek, sortByDay } from '../src/engine/month'
import { Temporal } from '../src/lib/temporal'

/* The quick date arithmetic has to agree with the zone database, most of all on the days the clocks change. */
describe('days as numbers', () => {
  for (const tz of ['UTC', 'Europe/London', 'America/New_York', 'Asia/Kolkata', 'Australia/Lord_Howe', 'America/Sao_Paulo', 'Pacific/Apia'])
    it(`agrees with Temporal all year in ${tz}`, () => {
      for (const year of [2011, 2018, 2026]) {
        const first = Temporal.PlainDateTime.from(`${year}-01-01T00:00`)
        for (let h = 0; h < 366 * 24; h += 1.75) {
          const wall = first.add({ minutes: h * 60 }).toString({ smallestUnit: 'second' })
          const ms = Temporal.PlainDateTime.from(wall).toZonedDateTime(tz, { disambiguation: 'compatible' }).epochMilliseconds
          if (wallToMs(wall, tz) !== ms) expect.fail(`${wall} ${tz}`)
          if (dayOf(ms, tz) !== dayNumber(msToDate(ms, tz))) expect.fail(`day of ${wall} ${tz}`)
        }
      }
    }, 30_000)
  it('still turns down dates that do not exist', () => {
    for (const wall of ['2026-02-30T09:00', '2026-13-01T09:00:00', '2026-01-01T25:00']) expect(() => wallToMs(wall, 'UTC')).toThrow()
  })
})

describe('packing a month', () => {
  const tz = 'Europe/London'
  const make = (key: string, start: string, end: string): Occurrence => {
    const allDay = start.length === 10
    return { key, eventId: key, calendarId: 'c', title: key, allDay, start: allDay ? dateToMs(start, tz) : wallToMs(start, tz), end: allDay ? dateToMs(end, tz) : wallToMs(end, tz), ...(allDay && { startDate: start, endDate: end }), status: 'confirmed', busy: true, recurring: false }
  }
  const week = (monday: string, ...o: Occurrence[]) => packWeek(dayNumber(monday), sortByDay(o, tz))

  it('runs bars across the days and fits timed events around them', () => {
    const { items, perDay } = week('2026-12-21', make('trip', '2026-12-19', '2026-12-23'), make('visit', '2026-12-22', '2026-12-24'), make('late', '2026-12-23T11:00', '2026-12-23T12:00'), make('early', '2026-12-23T09:00', '2026-12-23T10:00'))
    expect(items.map((i) => [i.o.key, i.from, i.to, i.row, i.clippedStart])).toEqual([['trip', 0, 2, 0, true], ['visit', 1, 3, 1, false], ['early', 2, 3, 0, false], ['late', 2, 3, 2, false]])
    expect(perDay).toEqual([1, 2, 3, 0, 0, 0, 0])
  })
  it('shows an event past midnight on the day it starts, and one of a day or more as a bar', () => {
    const night = make('night', '2026-12-27T23:00', '2026-12-28T01:30')
    const long = make('long', '2026-12-26T12:00', '2026-12-28T12:00')
    expect(week('2026-12-21', night, long).items.map((i) => [i.o.key, i.from, i.to, i.clippedEnd])).toEqual([['long', 5, 7, true], ['night', 6, 7, false]])
    expect(week('2026-12-28', night, long).items.map((i) => [i.o.key, i.from, i.to, i.clippedStart])).toEqual([['long', 0, 1, true]])
  })
})
