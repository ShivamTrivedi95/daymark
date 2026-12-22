import { readFileSync } from 'node:fs'
import ICAL from 'ical.js'
import { describe, expect, it } from 'vitest'
import { exportIcs, parseIcs, vtimezone, type ImportedEvent } from '../src/engine/ics'
import { FOREVER, type EventRow } from '../src/engine/model'
import { expand } from '../src/engine/recurrence'
import { msToWall, wallToMs } from '../src/engine/time'

const LON = 'Europe/London'
const load = (name: string, tz = LON) => parseIcs(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'), tz)
const rows = (events: ImportedEvent[]): EventRow[] => events.map((e, i) => ({ ...e, id: `e${i}`, calendarId: 'c', createdAt: 0, updatedAt: 0 }))
const week = [wallToMs('2026-12-21T00:00:00', LON), wallToMs('2026-12-28T00:00:00', LON)] as const
const find = (p: { events: ImportedEvent[] }, title: string) => p.events.find((e) => e.title.startsWith(title))!

describe('import: Google Calendar', () => {
  const p = load('google.ics')
  it('reads the calendar name and app', () => {
    expect(p.name).toBe('Work')
    expect(p.app).toBe('Google Calendar')
    expect(p.warnings).toEqual([])
  })
  it('applies the EXDATE, the moved repeat and the cancelled one', () => {
    const occ = expand(rows(p.events), wallToMs('2026-12-14T00:00:00', LON), week[1], LON).filter((o) => o.title.startsWith('Standup'))
    expect(occ.map((o) => msToWall(o.start, LON))).toEqual([
      '2026-12-14T09:30:00', '2026-12-16T09:30:00', // the 18th was cancelled
      '2026-12-21T09:30:00', '2026-12-23T11:00:00', // the 23rd moved to 11:00, the 25th is skipped
    ])
  })
  it('keeps UTC times in UTC and other zones in their own zone', () => {
    expect(find(p, 'Planning')).toMatchObject({ tz: 'UTC', start: '2026-12-22T15:00:00', location: 'Room 4, second floor', reminders: [10] })
    expect(find(p, 'Sync')).toMatchObject({ tz: 'America/Los_Angeles', status: 'tentative' })
  })
  it('reads all-day events and free time', () => {
    expect(find(p, 'Office closed')).toMatchObject({ allDay: true, start: '2026-12-24', end: '2026-12-27', busy: false, tz: null })
  })
  it('finds the Meet link in a folded description', () => {
    expect(find(p, 'Standup').url).toBe('https://meet.google.com/abc-defg-hij')
  })
})

describe('import: Outlook', () => {
  const p = load('outlook.ics')
  it('turns Windows zone names into IANA names', () => {
    expect(find(p, 'Monthly review')).toMatchObject({ tz: 'Europe/Berlin', start: '2026-12-21T14:00:00' })
  })
  it('uses the file’s own definition for a customised zone, and says so', () => {
    const e = find(p, 'Call with')
    expect(msToWall(wallToMs(e.start, e.tz!), 'Asia/Kolkata')).toBe('2026-12-22T18:00:00')
    expect(p.warnings.join(' ')).toContain('Customized Time Zone')
  })
  it('handles "last Monday of the month"', () => {
    const occ = expand(rows([find(p, 'Monthly review')]), -FOREVER, FOREVER, 'Europe/Berlin')
    expect(occ.slice(0, 3).map((o) => msToWall(o.start, 'Europe/Berlin').slice(0, 10))).toEqual(['2026-12-28', '2027-01-25', '2027-02-22'])
    expect(occ).toHaveLength(12)
  })
  it('reads both kinds of Outlook all-day event', () => {
    expect(find(p, 'Working from home')).toMatchObject({ allDay: true, start: '2026-12-23', end: '2026-12-24', busy: false })
    expect(find(p, 'Annual leave')).toMatchObject({ allDay: true, start: '2026-12-28', end: '2026-12-30', busy: true })
  })
  it('finds the Teams link across folded lines', () => {
    expect(find(p, 'Monthly review').url).toMatch(/^https:\/\/teams\.microsoft\.com\/l\/meetup-join\/19%3ameeting_.+thread\.v2\/0$/)
  })
})

describe('import: Apple, Proton, Fastmail, Thunderbird', () => {
  it('Apple: a yearly birthday from 1990 shows up this year', () => {
    const p = load('apple.ics')
    const occ = expand(rows(p.events), wallToMs('2027-03-01T00:00:00', LON), wallToMs('2027-04-01T00:00:00', LON), LON)
    expect(occ.find((o) => o.title.startsWith('Sam'))?.startDate).toBe('2027-03-14')
    expect(find(p, 'Trip')).toMatchObject({ start: '2026-12-30', end: '2027-01-04' })
    expect(find(p, 'Dinner').url).toBe('https://example.com/bookings/48213')
  })
  it('Proton: zone without definition, UNTIL in UTC, all-day with no end', () => {
    const p = load('proton.ics')
    const gym = expand(rows([find(p, 'Gym')]), -FOREVER, FOREVER, 'Europe/Zurich')
    expect(msToWall(gym.at(-1)!.start, 'Europe/Zurich')).toBe('2027-01-28T07:00:00')
    expect(find(p, "New Year")).toMatchObject({ allDay: true, end: '2027-01-01' })
    expect(find(p, 'Video').url).toBe('https://zoom.us/j/9876543210?pwd=abc123')
  })
  it('Fastmail: DURATION, 2nd Tuesday with COUNT, and an extra RDATE', () => {
    const p = load('fastmail.ics')
    const club = find(p, 'Book club')
    expect(club.end).toBe('2026-01-13T20:30:00')
    const occ = expand(rows([club]), -FOREVER, FOREVER, 'America/New_York')
    expect(occ).toHaveLength(13)
    expect(msToWall(occ.at(-1)!.start, 'America/New_York')).toBe('2026-12-29T19:00:00')
    expect(find(p, 'Boxing')).toMatchObject({ allDay: true, end: '2026-12-27' })
  })
  it('Thunderbird: old zone prefix, and UNTIL on a +05:30 zone', () => {
    const p = load('thunderbird.ics')
    const walk = find(p, 'Morning walk')
    expect(walk.tz).toBe('Asia/Kolkata')
    // UNTIL 00:30Z on the 27th is 06:00 in Kolkata, so the 27th is included.
    expect(expand(rows([walk]), -FOREVER, FOREVER, 'Asia/Kolkata')).toHaveLength(7)
    expect(find(p, 'Read')).toMatchObject({ tz: null, start: '2026-12-22T21:30:00' })
  })
  it('rejects a file that isn’t a calendar, with a reason', () => {
    expect(() => parseIcs('hello', LON)).toThrow(/doesn't look like a calendar/)
  })
})

describe('export', () => {
  const files = ['google.ics', 'outlook.ics', 'apple.ics', 'proton.ics', 'fastmail.ics', 'thunderbird.ics']
  for (const f of files)
    it(`round-trips ${f} without losing an event`, () => {
      const a = load(f)
      const text = exportIcs([{ id: 'c', name: a.name ?? 'Calendar', color: 'blue', visible: true, order: 0, createdAt: 0 }], rows(a.events))
      const b = parseIcs(text, LON)
      expect(b.app).toBe('Almanac')
      const from = wallToMs('2026-01-01T00:00:00', LON)
      const to = wallToMs('2028-01-01T00:00:00', LON)
      const sig = (evs: ImportedEvent[]) =>
        expand(rows(evs), from, to, LON).map((o) => `${o.title}|${o.start}|${o.end}|${o.allDay}|${o.busy}|${o.status}`)
      expect(sig(a.events).length).toBeGreaterThanOrEqual(a.events.filter((e) => e.status !== 'cancelled').length)
      expect(sig(b.events)).toEqual(sig(a.events))
      for (const k of ['url', 'location', 'notes', 'reminders'] as const)
        expect(b.events.map((e) => e[k])).toEqual(a.events.map((e) => e[k]))
    })

  it('folds long lines at 75 bytes without breaking emoji', () => {
    const e = rows(load('apple.ics').events).map((r) => ({ ...r, notes: '🎉'.repeat(60) }))
    const text = exportIcs([], e)
    for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(parseIcs(text, LON).events[0].notes).toBe('🎉'.repeat(60))
  })

  it('writes VTIMEZONEs that other apps compute the same instants from', () => {
    for (const tz of ['Europe/London', 'America/New_York', 'Australia/Sydney', 'Asia/Kolkata', 'America/Sao_Paulo']) {
      const comp = new ICAL.Component(ICAL.parse(['BEGIN:VCALENDAR', ...vtimezone(tz, 2016, 2028), 'END:VCALENDAR'].join('\r\n')))
      const zone = new ICAL.Timezone(comp.getFirstSubcomponent('vtimezone')!)
      for (const wall of ['2017-01-15T12:00:00', '2019-07-04T08:30:00', '2026-03-29T03:30:00', '2026-10-25T00:30:00', '2027-12-31T23:59:00']) {
        const t = ICAL.Time.fromDateTimeString(wall)
        t.zone = zone
        expect(t.toUnixTime() * 1000, `${tz} ${wall}`).toBe(wallToMs(wall, tz))
      }
    }
  })
})
