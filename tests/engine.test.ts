import { describe, expect, it } from 'vitest'
import { layoutDay, layoutSpans, MAX_LEVEL } from '../src/engine/layout'
import { FOREVER, type EventRow } from '../src/engine/model'
import { expand, seriesRange } from '../src/engine/recurrence'
import { dayBounds, msToWall, segmentOnDay, startOfWeek, wallToMs } from '../src/engine/time'
import { Temporal } from '../src/lib/temporal'

const LON = 'Europe/London'
const NY = 'America/New_York'

function ev(p: Partial<EventRow> & Pick<EventRow, 'start' | 'end'>): EventRow {
  const base: EventRow = {
    id: p.id ?? 'e1', calendarId: 'c', uid: p.uid ?? p.id ?? 'e1', title: 'T', allDay: false, tz: LON,
    status: 'confirmed', busy: true, rangeStart: -FOREVER, rangeEnd: FOREVER, createdAt: 0, updatedAt: 0, ...p,
  }
  const [rangeStart, rangeEnd] = seriesRange(base, LON)
  return { ...base, rangeStart, rangeEnd }
}
const range = (a: string, b: string, tz = LON) => [wallToMs(a, tz), wallToMs(b, tz)] as const
const walls = (os: { start: number }[], tz = LON) => os.map((o) => msToWall(o.start, tz))

describe('weeks', () => {
  it('starts the week on the chosen day', () => {
    const wed = Temporal.PlainDate.from('2026-12-23')
    expect(startOfWeek(wed, 1).toString()).toBe('2026-12-21')
    expect(startOfWeek(wed, 7).toString()).toBe('2026-12-20')
    expect(startOfWeek(wed, 6).toString()).toBe('2026-12-19')
  })
  it('knows a DST day is 23 hours long', () => {
    const [a, b] = dayBounds(Temporal.PlainDate.from('2026-03-29'), LON)
    expect((b - a) / 3600_000).toBe(23)
  })
  it('splits an overnight event across two days', () => {
    const [s, e] = range('2026-12-21T22:00:00', '2026-12-22T02:00:00')
    expect(segmentOnDay(s, e, Temporal.PlainDate.from('2026-12-21'), LON)).toMatchObject({ top: 1320, bottom: 1440, endsAfter: true })
    expect(segmentOnDay(s, e, Temporal.PlainDate.from('2026-12-22'), LON)).toMatchObject({ top: 0, bottom: 120, startsBefore: true })
  })
})

describe('overlap layout', () => {
  const byKey = (xs: ReturnType<typeof layoutDay>) => Object.fromEntries(xs.map((p) => [p.key, p]))
  it('gives a lone event the full width', () => {
    expect(layoutDay([{ key: 'a', top: 60, bottom: 120 }])[0]).toMatchObject({ level: 0, index: 0, count: 1 })
  })
  it('puts events that start together side by side, the longer one first', () => {
    const out = byKey(layoutDay([{ key: 'short', top: 60, bottom: 90 }, { key: 'long', top: 60, bottom: 180 }, { key: 'soon', top: 75, bottom: 100 }]))
    expect(out.long).toMatchObject({ level: 0, index: 0, count: 3 })
    expect(out.short).toMatchObject({ index: 1 })
    expect(out.soon).toMatchObject({ index: 2 })
  })
  it('lays a later event on top of an earlier one, indented', () => {
    // A 2-hour meeting, an interview 30 minutes in, and a call 30 minutes after that.
    const out = byKey(layoutDay([{ key: 'roadmap', top: 840, bottom: 960 }, { key: 'interview', top: 870, bottom: 930 }, { key: 'sync', top: 900, bottom: 930 }]))
    expect(out.roadmap).toMatchObject({ level: 0, count: 1 })
    expect(out.interview).toMatchObject({ level: 1, count: 1 })
    expect(out.sync).toMatchObject({ level: 2, count: 1 })
    expect(out.sync.z).toBeGreaterThan(out.interview.z)
    expect(out.roadmap.clear).toBe(30)
    expect(out.sync.clear).toBe(Infinity)
  })
  it('comes back out to the edge once earlier events have ended', () => {
    const out = byKey(layoutDay([{ key: 'a', top: 0, bottom: 120 }, { key: 'b', top: 60, bottom: 90 }, { key: 'c', top: 100, bottom: 150 }]))
    expect(out.b.level).toBe(1)
    expect(out.c.level).toBe(1) // b has ended, a is still running
  })
  it('starts a fresh cluster once everything before has ended', () => {
    const out = byKey(layoutDay([{ key: 'a', top: 0, bottom: 60 }, { key: 'b', top: 30, bottom: 60 }, { key: 'c', top: 60, bottom: 90 }]))
    expect(out.c).toMatchObject({ level: 0, count: 1 })
  })
  it('lays short events out at their visible height', () => {
    const out = byKey(layoutDay([{ key: 'a', top: 60, bottom: 65 }, { key: 'b', top: 70, bottom: 120 }], 20))
    expect(out.b).toMatchObject({ level: 0, index: 1, count: 2 })
  })
  it('keeps a packed day inside its column, with every event showing', () => {
    let seed = 42
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32)
    const items = Array.from({ length: 300 }, (_, i) => {
      const top = Math.floor(rand() * 92) * 15
      return { key: String(i), top, bottom: Math.min(1440, top + [15, 30, 60, 120, 180][Math.floor(rand() * 5)]) }
    })
    const out = layoutDay(items, 20)
    expect(out).toHaveLength(300)
    expect(Math.max(...out.map((p) => p.level))).toBe(MAX_LEVEL)
    // Where week.css puts it, as a share of the day: 15% an indent.
    const box = (p: (typeof out)[number]) => ({ l: p.level * 0.15 + ((1 - p.level * 0.15) * p.index) / p.count, w: (1 - p.level * 0.15) / p.count })
    for (const p of out) {
      expect(box(p).l + box(p).w).toBeLessThanOrEqual(1.0001)
      expect(p.clear).toBeGreaterThan(0)
      // Whatever is laid over it starts later, so its top edge always shows.
      for (const q of out) {
        const [a, b] = [box(p), box(q)]
        if (q.z > p.z && q.top < p.bottom && b.l < a.l + a.w - 1e-9 && b.l + b.w > a.l + 1e-9) expect(q.top).toBeGreaterThan(p.top)
      }
    }
  })
  it('stacks multi-day bars without gaps', () => {
    const out = layoutSpans([{ key: 'trip', from: 1, to: 4 }, { key: 'a', from: 0, to: 1 }, { key: 'b', from: 2, to: 3 }, { key: 'c', from: 4, to: 7 }])
    const row = Object.fromEntries(out.map((o) => [o.key, o.row]))
    expect(row).toEqual({ a: 0, trip: 0, b: 1, c: 0 })
  })
})

describe('repeats', () => {
  it('keeps a weekly meeting at 09:30 across the October clock change', () => {
    const e = ev({ start: '2026-10-19T09:30:00', end: '2026-10-19T10:00:00', rrule: 'FREQ=WEEKLY;COUNT=3' })
    const out = expand([e], ...range('2026-10-01T00:00', '2026-12-01T00:00'), LON)
    expect(walls(out)).toEqual(['2026-10-19T09:30:00', '2026-10-26T09:30:00', '2026-11-02T09:30:00'])
    // Seen from New York, the gap between London's and New York's change moves it by an hour for one week.
    expect(walls(out, NY)).toEqual(['2026-10-19T04:30:00', '2026-10-26T05:30:00', '2026-11-02T04:30:00'])
  })
  it('handles "second Tuesday of the month"', () => {
    const e = ev({ start: '2026-01-13T15:00:00', end: '2026-01-13T16:00:00', rrule: 'FREQ=MONTHLY;BYDAY=2TU;COUNT=4' })
    expect(walls(expand([e], -FOREVER, FOREVER, LON)).map((w) => w.slice(0, 10))).toEqual(['2026-01-13', '2026-02-10', '2026-03-10', '2026-04-14'])
  })
  it('reads UNTIL written in UTC on the event’s own clock', () => {
    // 23:30 in New York is 04:30 UTC the next day. UNTIL at 04:30Z must include the last evening.
    const e = ev({ tz: NY, start: '2026-06-01T23:30:00', end: '2026-06-02T00:00:00', rrule: 'FREQ=DAILY;UNTIL=20260604T033000Z' })
    expect(walls(expand([e], -FOREVER, FOREVER, NY), NY)).toEqual(['2026-06-01T23:30:00', '2026-06-02T23:30:00', '2026-06-03T23:30:00'])
  })
  it('skips EXDATEs and swaps in edited repeats', () => {
    const master = ev({ id: 'm', uid: 'u', start: '2026-12-21T09:00:00', end: '2026-12-21T09:15:00', rrule: 'FREQ=DAILY;COUNT=5', exdates: ['2026-12-23T09:00:00'] })
    const moved = ev({ id: 'o', uid: 'u', start: '2026-12-24T11:00:00', end: '2026-12-24T11:30:00', recurrenceId: '2026-12-24T09:00:00' })
    const gone = ev({ id: 'x', uid: 'u', start: '2026-12-25T09:00:00', end: '2026-12-25T09:15:00', recurrenceId: '2026-12-25T09:00:00', status: 'cancelled' })
    expect(walls(expand([master, moved, gone], -FOREVER, FOREVER, LON))).toEqual(['2026-12-21T09:00:00', '2026-12-22T09:00:00', '2026-12-24T11:00:00'])
  })
  it('repeats all-day events by date, whatever the viewer’s zone', () => {
    const e = ev({ allDay: true, tz: null, start: '2026-12-25', end: '2026-12-26', rrule: 'FREQ=YEARLY;COUNT=3' })
    const out = expand([e], -FOREVER, FOREVER, 'Pacific/Auckland')
    expect(out.map((o) => o.startDate)).toEqual(['2026-12-25', '2027-12-25', '2028-12-25'])
  })
  it('only returns repeats inside the range asked for', () => {
    const e = ev({ start: '2020-01-01T08:00:00', end: '2020-01-01T09:00:00', rrule: 'FREQ=DAILY' })
    const out = expand([e], ...range('2026-12-21T00:00', '2026-12-28T00:00'), LON)
    expect(out).toHaveLength(7)
    expect(e.rangeEnd).toBe(FOREVER)
  })
  it('gives finite series a finite range', () => {
    const e = ev({ start: '2026-01-05T08:00:00', end: '2026-01-05T09:00:00', rrule: 'FREQ=WEEKLY;COUNT=2' })
    expect(msToWall(e.rangeEnd, LON)).toBe('2026-01-12T09:00:00')
  })
})
