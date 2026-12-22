import { describe, expect, it } from 'vitest'
import { Temporal } from '../src/lib/temporal'
import { parseDateQuery } from '../src/ui/dateQuery'
import { durationLabel, parseTime, repeatOptions } from '../src/ui/timeInput'

describe('typed times', () => {
  it.each([
    ['9', 540], ['09', 540], ['930', 570], ['9:30', 570], ['9.30', 570], ['21:30', 1290], ['9pm', 1260], ['9:30 pm', 1290],
    ['12am', 0], ['12pm', 720], ['noon', 720], ['midnight', 0], ['0', 0], ['2359', 1439],
  ])('%s → %i', (text, min) => expect(parseTime(text)).toBe(min))

  it.each(['', 'abc', '25', '9:75', '13pm', '0am'])('rejects %j', (text) => expect(parseTime(text)).toBeNull())

  it('reads a bare hour after an afternoon start as the afternoon', () => {
    expect(parseTime('3', { hour12: true, after: 14 * 60 })).toBe(15 * 60)
    expect(parseTime('3', { hour12: false, after: 14 * 60 })).toBe(3 * 60)
  })

  it('writes lengths the way people say them', () => {
    expect([15, 60, 90, 120, 135, 75].map(durationLabel)).toEqual(['15 min', '1 hr', '1.5 hrs', '2 hrs', '2 hrs 15 min', '1 hr 15 min'])
  })
})

describe('repeat choices', () => {
  it('fit the start date', () => {
    const labels = repeatOptions(Temporal.PlainDate.from('2027-03-30')).map((o) => o.label)
    expect(labels).toContain('Weekly on Tuesday')
    expect(labels).toContain('Monthly on the last Tuesday')
  })
  it('keep a rule that is none of them', () => {
    const opts = repeatOptions(Temporal.PlainDate.from('2027-03-02'), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU')
    expect(opts.at(-1)).toMatchObject({ id: 'custom', label: 'Every 2 weeks on Tuesday' })
  })
})

describe('typed dates', () => {
  const today = Temporal.PlainDate.from('2027-03-17') // a Wednesday
  it.each([
    ['today', '2027-03-17'], ['tomorrow', '2027-03-18'], ['yesterday', '2027-03-16'],
    ['fri', '2027-03-19'], ['friday', '2027-03-19'], ['wed', '2027-03-17'], ['next wed', '2027-03-24'], ['mon', '2027-03-22'],
    ['in 3 days', '2027-03-20'], ['in 2 weeks', '2027-03-31'], ['in 1 month', '2027-04-17'],
    ['14 mar', '2028-03-14'], ['20 march', '2027-03-20'], ['march 20', '2027-03-20'], ['4th july', '2027-07-04'], ['jan 5 2029', '2029-01-05'],
    ['2027-12-25', '2027-12-25'], ['december', '2027-12-01'], ['feb', '2028-02-01'],
  ])('%s', (q, d) => expect(parseDateQuery(q, today)?.toString()).toBe(d))

  it.each(['', 'meeting', '31 feb', '2027-13-01', 'mo', 'next month'])('ignores %j', (q) => expect(parseDateQuery(q, today)).toBeNull())
})
