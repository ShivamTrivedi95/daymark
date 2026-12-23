import { describe, expect, it } from 'vitest'
import { msToWall, wallToMs } from '../src/engine/time'
import { Temporal } from '../src/lib/temporal'
import { parseQuickAdd } from '../src/ui/quickParse'

const TZ = 'Europe/London'
// A Wednesday, just after 10 in the morning.
const today = Temporal.PlainDate.from('2027-03-17')
const now = wallToMs('2027-03-17T10:05:00', TZ)
const calendars = [{ id: 'w', name: 'Work' }, { id: 'p', name: 'Personal' }, { id: 'f', name: 'Family trips' }]
const add = (text: string, hour12 = true) => {
  const r = parseQuickAdd(text, { today, now, tz: TZ, hour12, calendars })
  return r && { title: r.title, from: msToWall(r.start, TZ).slice(0, 16), to: msToWall(r.end, TZ).slice(0, 16), allDay: r.allDay, cal: r.calendarId, rrule: r.rrule }
}

describe('quick add', () => {
  const cases: [string, string, string, string][] = [
    ['lunch with Sam fri 1pm 45m', 'lunch with Sam', '2027-03-19T13:00', '2027-03-19T13:45'],
    ['Call the bank tomorrow at 9:30 for 15 min', 'Call the bank', '2027-03-18T09:30', '2027-03-18T09:45'],
    ['Standup 9-9:15am', 'Standup', '2027-03-18T09:00', '2027-03-18T09:15'],
    ['Workshop from 1 to 4 next tue', 'Workshop', '2027-03-23T13:00', '2027-03-23T16:00'],
    ['Shift 9-5pm 22 mar', 'Shift', '2027-03-22T09:00', '2027-03-22T17:00'],
    ['Lunch 11-1pm', 'Lunch', '2027-03-17T11:00', '2027-03-17T13:00'],
    ['Party sat 10pm-2am', 'Party', '2027-03-20T22:00', '2027-03-21T02:00'],
    ['Review 14:00-15:30', 'Review', '2027-03-17T14:00', '2027-03-17T15:30'],
    ['Coffee at 3', 'Coffee', '2027-03-17T15:00', '2027-03-17T16:00'],
    ['Film tonight', 'Film', '2027-03-17T19:00', '2027-03-17T20:00'],
    ['Lunch noon mar 25', 'Lunch', '2027-03-25T12:00', '2027-03-25T13:00'],
    ['Focus 2h at 2pm', 'Focus', '2027-03-17T14:00', '2027-03-17T16:00'],
    ['Focus 1h30 at 2pm', 'Focus', '2027-03-17T14:00', '2027-03-17T15:30'],
  ]
  it.each(cases)('%s', (text, title, from, to) => {
    expect(add(text)).toMatchObject({ title, from, to, allDay: false })
  })

  it('makes an all-day event when no time is given', () => {
    expect(add('Mum’s birthday 4 april')).toMatchObject({ title: 'Mum’s birthday', from: '2027-04-04T00:00', to: '2027-04-05T00:00', allDay: true })
  })
  it('moves a time that has gone by to the next one', () => {
    expect(add('Gym 7am')?.from).toBe('2027-03-18T07:00')
    expect(add('Gym wed 7am')?.from).toBe('2027-03-24T07:00')
    expect(add('Gym wed 7pm')?.from).toBe('2027-03-17T19:00')
  })
  it('finds the calendar, and leaves an unknown tag in the title', () => {
    expect(add('Retro thu 4pm #work')).toMatchObject({ title: 'Retro', cal: 'w' })
    expect(add('Pack 20 mar #familytrips')).toMatchObject({ title: 'Pack', cal: 'f' })
    expect(add('Fix #412 tomorrow')).toMatchObject({ title: 'Fix #412', cal: undefined })
  })
  it('reads repeats', () => {
    expect(add('Standup every weekday 9:30am 15m')).toMatchObject({ title: 'Standup', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', from: '2027-03-18T09:30' })
    expect(add('Gym every mon, wed and fri 7am')).toMatchObject({ title: 'Gym', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', from: '2027-03-19T07:00' })
    expect(add('1:1 with Alex every 2 weeks thu 10am')).toMatchObject({ title: '1:1 with Alex', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH' })
    expect(add('Rent every month 1 apr')).toMatchObject({ title: 'Rent', rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', allDay: true })
    expect(add('Stretch 8am daily')).toMatchObject({ title: 'Stretch', rrule: 'FREQ=DAILY' })
  })
  it('leaves words alone that only look like dates', () => {
    expect(add('Lunch with Tom 1pm')?.title).toBe('Lunch with Tom')
    expect(add('Daily standup 11am')).toMatchObject({ title: 'Daily standup', rrule: undefined })
    expect(add('Sprint 14-16 planning tomorrow 2pm')?.title).toBe('Sprint 14-16 planning')
    expect(add('Watch "Friday Night 7pm" sat 8pm')).toMatchObject({ title: 'Watch Friday Night 7pm', from: '2027-03-20T20:00' })
    expect(add('May I leave early')).toMatchObject({ title: 'May I leave early', allDay: true })
  })
  it('needs a title', () => {
    expect(add('fri 1pm')).toBeNull()
    expect(add('   ')).toBeNull()
  })
})
