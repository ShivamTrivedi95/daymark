import { describe, expect, it } from 'vitest'
import { freeSlots } from '../src/engine/free'
import type { Occurrence } from '../src/engine/model'
import { days, wallToMs } from '../src/engine/time'
import { Temporal } from '../src/lib/temporal'
import { PRESETS } from '../src/theme/presets'
import { parseThemeFile, parseThemeHash, sameTheme, themeFile, themeHash } from '../src/theme/share'

describe('theme links', () => {
  it('carries every curated theme there and back', () => {
    for (const { id: _, ...p } of PRESETS) expect(parseThemeHash(themeHash(p))).toEqual(p)
  })
  it('keeps names with dashes, accents and emoji', () => {
    for (const name of ['Late-night - 2', 'Été bleu', 'Sea 🌊', '100% #1'])
      expect(parseThemeHash(themeHash({ ...PRESETS[0], name }))?.name).toBe(name)
  })
  it('clamps numbers that are out of range', () => {
    const t = parseThemeHash('#theme=1-999-999-400-999-Loud')!
    expect(t.accent).toEqual({ h: 279, c: 0.25 })
    expect(t.neutral).toEqual({ h: 40, c: 0.03 })
  })
  it('refuses anything else, and survives a broken name', () => {
    for (const h of ['', '#theme=', '#theme=1-a-b-c-d-x', '#theme=2-1-1-1-1-x', '#other']) expect(parseThemeHash(h)).toBeNull()
    expect(parseThemeHash('#theme=1-10-100-20-5-%E0%A4')?.name).toBe('Shared theme')
    expect([...parseThemeHash(`#theme=1-1-1-1-1-${'a'.repeat(500)}`)!.name]).toHaveLength(24)
  })
  it('reads its own files and no others', () => {
    const { id: _, ...p } = PRESETS[3]
    expect(parseThemeFile(themeFile(p))).toEqual(p)
    expect(parseThemeFile('{"app":"daymark"}')).toBeNull()
    expect(parseThemeFile('{"app":"daymark-theme","accent":{"h":"red"}}')).toBeNull()
    expect(parseThemeFile('BEGIN:VCALENDAR')).toBeNull()
  })
  it('knows the same colours under another name', () => {
    expect(sameTheme(PRESETS[0], { ...PRESETS[0], name: 'Mine' })).toBe(true)
    expect(sameTheme(PRESETS[0], PRESETS[1])).toBe(false)
  })
})

describe('free slots', () => {
  const tz = 'Europe/London'
  const ms = (t: string) => wallToMs(`2026-03-${t}`, tz)
  const ev = (start: string, end: string, more: Partial<Occurrence> = {}) => ({ key: start, start: ms(start), end: ms(end), busy: true, allDay: false, ...more }) as Occurrence
  const find = (occ: Occurrence[], more = {}) => freeSlots(occ, { days: days(Temporal.PlainDate.from('2026-03-10'), 1), from: 9, to: 17, length: 30, tz, now: 0, ...more })[0].slots.map((s) => [s.start, s.end])

  it('gives the whole day when nothing is on', () => {
    expect(find([])).toEqual([[ms('10T09:00'), ms('10T17:00')]])
  })
  it('finds the gaps between overlapping and nested events', () => {
    expect(find([ev('10T10:00', '10T12:00'), ev('10T10:30', '10T11:00'), ev('10T11:30', '10T13:00'), ev('10T16:45', '10T18:00')])).toEqual([[ms('10T09:00'), ms('10T10:00')], [ms('10T13:00'), ms('10T16:45')]])
  })
  it('leaves out gaps that are too short, and events marked free', () => {
    expect(find([ev('10T09:20', '10T12:00'), ev('10T12:00', '10T16:00', { busy: false })])).toEqual([[ms('10T12:00'), ms('10T17:00')]])
  })
  it('counts an event from the night before, and a busy all-day one', () => {
    expect(find([ev('09T22:00', '10T09:30')])).toEqual([[ms('10T09:30'), ms('10T17:00')]])
    expect(find([ev('10T00:00', '11T00:00', { allDay: true })])).toEqual([])
  })
  it('starts from now, on a quarter hour', () => {
    expect(find([], { now: ms('10T14:07') })).toEqual([[ms('10T14:15'), ms('10T17:00')]])
    expect(find([], { now: ms('10T20:00') })).toEqual([])
  })
  it('reaches midnight, on the short day of a clock change too', () => {
    const day = days(Temporal.PlainDate.from('2026-03-29'), 1)
    const [s] = freeSlots([], { days: day, from: 0, to: 24, length: 30, tz, now: 0 })[0].slots
    expect((s.end - s.start) / 3_600_000).toBe(23)
  })
})
