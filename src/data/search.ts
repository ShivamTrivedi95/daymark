import type { EventRow, Occurrence } from '../engine/model'
import { expand } from '../engine/recurrence'
import type { DaymarkDB } from './db'

/*
  Searching every event by title, place, notes and guests. The text is read into memory once, when search
  opens, in pages with a pause between them, so ten years of history never freezes the page; after that
  each keystroke is a plain string scan. Results lead with title matches, then whatever is nearest to now.
*/

type Entry = { id: string; uid: string; title: string; all: string; start: number; end: number; series: boolean }
export type Hit = { occurrence: Occurrence; /** Where it matched, when that isn't the title. */ snippet?: string }

const PAGE = 1000
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export async function buildIndex(db: DaymarkDB): Promise<Entry[]> {
  const out: Entry[] = []
  let after = ''
  for (;;) {
    const rows = await db.events.where('id').above(after).limit(PAGE).toArray()
    for (const e of rows) {
      if (e.status === 'cancelled') continue
      out.push({ id: e.id, uid: e.uid, title: fold(e.title), all: fold([e.title, e.location, e.notes, ...(e.attendees ?? [])].filter(Boolean).join('\n')), start: e.rangeStart, end: e.rangeEnd, series: !!e.rrule || !!e.rdates?.length })
    }
    if (rows.length < PAGE) return out
    after = rows[rows.length - 1].id
    await new Promise((r) => setTimeout(r))
  }
}

export function rank(index: Entry[], query: string, now: number, limit: number): Entry[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const scored: { e: Entry; score: number; far: number }[] = []
  for (const e of index) {
    if (!words.every((w) => e.all.includes(w))) continue
    const inTitle = words.every((w) => e.title.includes(w))
    const score = e.title.startsWith(words[0]) && inTitle ? 0 : inTitle ? 1 : 2
    // Coming up beats already gone; a running series counts as now.
    const far = e.start <= now && e.end > now ? 0 : e.start > now ? e.start - now : (now - e.end) * 3
    scored.push({ e, score, far })
  }
  return scored.sort((a, b) => a.score - b.score || a.far - b.far).slice(0, limit).map((x) => x.e)
}

const YEAR = 366 * 86_400_000

/** The one appearance worth jumping to: the next, or the latest if they've all been. */
export function bestOccurrence(row: EventRow, edits: EventRow[], now: number, tz: string): Occurrence | undefined {
  const all = [row, ...edits.filter((e) => e.id !== row.id)]
  const mine = (from: number, to: number) => expand(all, from, to, tz).filter((o) => o.eventId === row.id)
  if (row.rangeStart > now || (!row.rrule && !row.rdates?.length)) return mine(row.rangeStart, Math.min(row.rangeEnd, row.rangeStart + 5 * YEAR) + 1)[0]
  return mine(now, now + 2 * YEAR)[0] ?? mine(Math.min(now, row.rangeEnd) - 5 * YEAR, Math.min(now, row.rangeEnd) + 1).at(-1)
}

export async function search(db: DaymarkDB, index: Entry[], query: string, now: number, tz: string, limit = 8): Promise<Hit[]> {
  const top = rank(index, query, now, limit)
  const rows = await db.events.bulkGet(top.map((t) => t.id))
  const uids = top.filter((t) => t.series).map((t) => t.uid)
  const edits = uids.length ? await db.events.where('uid').anyOf(uids).and((e) => !!e.recurrenceId).toArray() : []
  const words = fold(query).split(/\s+/).filter(Boolean)
  return rows.flatMap((row): Hit[] => {
    if (!row) return []
    const occurrence = bestOccurrence(row, row.rrule ? edits.filter((e) => e.uid === row.uid && e.calendarId === row.calendarId) : [], now, tz)
    if (!occurrence) return []
    const line = [row.location, ...(row.notes?.split('\n') ?? []), ...(row.attendees ?? [])].find((l) => l && words.some((w) => fold(l).includes(w)))
    return [{ occurrence, snippet: words.every((w) => fold(row.title).includes(w)) ? undefined : line?.trim().slice(0, 80) }]
  })
}
