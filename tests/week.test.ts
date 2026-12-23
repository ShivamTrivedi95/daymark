import { describe, expect, it, vi } from 'vitest'
import { toMs, toOccurrences } from '../packages/week/src/events'
import { createTheme } from '../packages/week/src/theme'

const NY = 'America/New_York'
describe('the week view’s inputs', () => {
  it('reads times with an offset exactly, and without one on the week’s own clock', () => {
    expect(toMs('2027-03-02T09:00Z', NY)).toBe(Date.UTC(2027, 2, 2, 9))
    expect(toMs('2027-03-02T09:00+01:00', NY)).toBe(Date.UTC(2027, 2, 2, 8))
    expect(toMs('2027-03-02T09:00', NY)).toBe(Date.UTC(2027, 2, 2, 14))
    expect(toMs('2027-03-02', NY)).toBe(Date.UTC(2027, 2, 2, 5))
    expect(toMs(new Date(5), NY)).toBe(5)
  })
  it('fills in a missing end, and never lets one come before the start', () => {
    const [a, b, c] = toOccurrences([{ id: 'a', title: '', start: 0 }, { id: 'b', title: '', start: '2027-03-02', allDay: true }, { id: 'c', title: '', start: 10, end: 5 }], NY)
    expect(a.end).toBe(3_600_000)
    expect([b.startDate, b.endDate]).toEqual(['2027-03-02', '2027-03-03'])
    expect(c.end).toBe(10)
  })
  it('leaves out what it can’t read, and says so once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let i = 0; i < 2; i++) expect(toOccurrences([{ id: 'x', title: '', start: 'soon' }, { id: 'n', title: '', start: NaN }, { id: 'ok', title: '', start: 0 }], NY).map((o) => o.key)).toEqual(['ok'])
    expect(error).toHaveBeenCalledTimes(2)
    error.mockRestore()
  })
  it('makes both modes from one colour, and refuses what isn’t one', () => {
    expect((createTheme({ accent: '#0f766e' }) as Record<string, string>)['--accent']).toMatch(/^light-dark\(oklch.*oklch/)
    expect(() => createTheme({ accent: 'teal-ish' })).toThrow(/hex/)
  })
})
