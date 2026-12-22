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
     deepest earlier group still running when it starts.
  4. A group shares the width left after its indent; its members split it equally.

  Short events are laid out at their visible height (`minMinutes`), so a 5-minute reminder drawn
  20 minutes tall can't hide the event that starts right after it.
*/

export const STACK_MINUTES = 30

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
  let clusterEnd = -Infinity
  let z = 0

  const flush = () => {
    groups.forEach((g, gi) =>
      g.members.forEach((m, index) => {
        // Minutes before something is laid on top of this event: how much room its title really has.
        let clear = Infinity
        for (const h of groups.slice(gi + 1)) if (h.level > g.level && h.top < m.vBottom) clear = Math.min(clear, h.top - m.top)
        out.push({ key: m.key, top: m.top, bottom: m.bottom, level: g.level, index, count: g.members.length, z: z++, clear })
      }),
    )
    groups = []
  }

  for (const it of sorted) {
    if (it.top >= clusterEnd) {
      flush()
      clusterEnd = -Infinity
    }
    const last = groups[groups.length - 1]
    if (last && it.top - last.top < STACK_MINUTES && it.top < last.end) {
      last.members.push(it)
      last.end = Math.max(last.end, it.vBottom)
    } else {
      const running = groups.filter((g) => g.end > it.top)
      const level = running.length ? Math.max(...running.map((g) => g.level)) + 1 : 0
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
