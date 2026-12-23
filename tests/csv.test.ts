import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mapCsv, parseCsv, readCsv, type DateOrder } from '../src/engine/csv'

const TZ = 'Europe/London'
const load = (text: string, order?: DateOrder) => {
  const g = readCsv(text, order)
  return { g, parsed: mapCsv(g, g.mapping, TZ) }
}
const file = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8')

describe('reading CSV', () => {
  it('handles quotes, doubled quotes, line breaks and semicolons', () => {
    expect(parseCsv('a;b\r\n"x; ""y""";"two\nlines"\r\n\r\n')).toEqual([['a', 'b'], ['x; "y"', 'two\nlines']])
  })
  it('explains a file with no rows', () => {
    expect(() => readCsv('Subject,Start Date\n')).toThrow(/no rows/)
  })

  it('reads an Outlook export: day-first dates, exclusive all-day ends, reminders, free time', () => {
    const { g, parsed } = load(file('outlook.csv'), 'mdy')
    expect(g).toMatchObject({ app: 'Outlook', orderCertain: true, mapping: { order: 'dmy' } })
    expect(parsed.events).toHaveLength(3)
    expect(parsed.events[0]).toMatchObject({ title: 'Design review', start: '2026-12-21T10:00:00', end: '2026-12-21T11:00:00', tz: TZ, reminders: [15], location: 'Room 2', busy: true })
    expect(parsed.events[0].notes).toContain('\nBring the prototype')
    expect(parsed.events[2]).toMatchObject({ allDay: true, start: '2026-12-25', end: '2026-12-26', busy: false })
  })

  it('reads a Google file: month-first dates, 12-hour times, inclusive all-day ends', () => {
    const { g, parsed } = load(file('google.csv'), 'dmy')
    expect(g.mapping.order).toBe('mdy')
    expect(parsed.events[0]).toMatchObject({ start: '2026-12-22T12:30:00', end: '2026-12-22T13:30:00' })
    expect(parsed.events[2]).toMatchObject({ allDay: true, start: '2026-12-24', end: '2027-01-03' })
  })

  it('says so when the date order can’t be known, and uses the reader’s own', () => {
    const text = 'Title,Date\nA,03/04/2027\n'
    expect(readCsv(text, 'dmy')).toMatchObject({ orderCertain: false, mapping: { order: 'dmy' } })
    expect(load(text, 'dmy').parsed.events[0].start).toBe('2027-04-03')
    expect(load(text, 'mdy').parsed.events[0].start).toBe('2027-03-04')
  })

  it('reads dates and times that share a cell, and fills in a missing end', () => {
    const { parsed } = load('Name,Start,End\nA,2027-03-04 14:00,2027-03-04 15:30\nB,2027-03-05T09:00,\n')
    expect(parsed.events[0]).toMatchObject({ title: 'A', start: '2027-03-04T14:00:00', end: '2027-03-04T15:30:00' })
    expect(parsed.events[1]).toMatchObject({ start: '2027-03-05T09:00:00', end: '2027-03-05T10:00:00' })
  })

  it('gives the same event the same id, leaves out repeats of a row, and reports bad ones', () => {
    const text = 'Title,Date\nA,13/04/2027\nA,13/04/2027\nB,31/02/2027\n'
    const [one, two] = [load(text).parsed, load(text).parsed]
    expect(one.events).toHaveLength(1)
    expect(one.events[0].uid).toBe(two.events[0].uid)
    expect(one.stats.skipped).toBe(2)
    expect(one.warnings.join()).toContain('Row 4, “B”')
  })
})
