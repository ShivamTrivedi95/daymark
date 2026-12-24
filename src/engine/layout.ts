/*
  Where overlapping events go inside one day column.

  Splitting a column into equal slivers is correct but unreadable: three overlapping meetings in a week
  view become three 30-pixel strips. Good calendars do something more human:

  - Events that start together (within STACK_MINUTES of each other) sit side by side.
  - An event that starts later is laid on top of the earlier one, indented a little, so the earlier
    event's title (which is at its top) stays readable and the later one gets nearly the full width.

  1. Sort by start, longest first on ties, so the long meeting is the base layer.
  2. Split the day into clusters: runs of events that overlap, directly or through a chain.
  3. In each cluster, group events that start together. A group's level is one deeper than the
     deepest earlier group still running when it starts. Past MAX_LEVEL there's no width left to indent into,
     so it starts again from the edge, over the events covered longest ago. Those started earlier, so their tops
     still show above it.
  4. A group shares the width left after its indent; its members split it equally.

  Short events are laid out at their visible height (`minMinutes`), so a 5-minute reminder drawn
  20 minutes tall can't hide the event that starts right after it.
*/

export const STACK_MINUTES = 30
/** Indents are at most 15% of the day (week.css), so the deepest event still has 40% of it. */
export const MAX_LEVEL = 4

export type LayoutInput = { key: string; top: number; bottom: number }
/** `level` is the indent depth; `index` of `count` is the position within events that start together. */
export type Placed = { key: string; top: number; bottom: number; level: number; index: number; count: number; z: number; clear: number }

type Item = LayoutInput & { vBottom: number }
type Group = { top: number; level: number; members: Item[]; end: number }

export function layoutDay(items: LayoutInput[], minMinutes = 0): Placed[] {
  const sorted: Item[] = items
    .map((it) => ({ ...it, vBottom: Math.max(it.bottom, it.top + minMinutes) }))
    .sort((a, b) => a.top - b.top || b.vBottom - a.vBottom || (a.key < b.key ? -1 : 1))

  const out: Placed[] = []
  let groups: Group[] = []
  let clusterEnd = 0

  const flush = () => {
    groups.forEach((g, gi) =>
      g.members.forEach((m, index) => {
        // Minutes before something is laid on top of this event: how much room its title really has.
        const next = groups[gi + 1]?.top
        const clear = next < m.vBottom ? next - m.top : Infinity
        out.push({ ...m, level: g.level, index, count: g.members.length, z: out.length, clear })
      }),
    )
    groups = []
  }

  for (const it of sorted) {
    if (it.top >= clusterEnd) flush()
    const last = groups.at(-1)
    if (last && it.top < Math.min(last.end, last.top + STACK_MINUTES)) {
      last.members.push(it)
      last.end = Math.max(last.end, it.vBottom)
    } else {
      let level = Math.max(0, ...groups.map((g) => (g.end > it.top ? g.level + 1 : 0)))
      if (level > MAX_LEVEL) level = (last!.level + 1) % (MAX_LEVEL + 1)
      groups.push({ top: it.top, level, members: [it], end: it.vBottom })
    }
    clusterEnd = Math.max(clusterEnd, it.vBottom)
  }
  flush()
  return out
}

/*
  All-day and multi-day events in the strip above the grid: each gets the first row that is free on
  every day it covers, so a three-day trip is one continuous bar.
*/
export type SpanInput = { key: string; from: number; to: number } // day indexes, `to` exclusive
export type SpanPlaced = SpanInput & { row: number }

export function layoutSpans(items: SpanInput[]): SpanPlaced[] {
  const sorted = [...items].sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || (a.key < b.key ? -1 : 1))
  const rows: number[][] = []
  return sorted.map((it) => {
    let row = rows.findIndex((taken) => taken.every((d) => d < it.from || d >= it.to))
    if (row === -1) row = rows.push([]) - 1
    for (let d = it.from; d < it.to; d++) rows[row].push(d)
    return { ...it, row }
  })
}
