import { liveQuery } from 'dexie'
import type { EventRow, Occurrence } from '../engine/model'
import { expand } from '../engine/recurrence'
import { db, type DaymarkDB } from './db'

/*
  Reminders, within what a browser allows: a page can only notify while it's open, in a tab or as the
  installed app. There's no server to do it otherwise, and Settings says so.

  One tab does the work, whichever holds the lock, so three open tabs don't ring three times. It looks for
  reminders that came due since it last looked, not "right now", so one that fell while the laptop slept
  still shows on waking, as long as the event isn't over.
*/

const MIN = 60_000
const DAY = 86_400_000
export const MAX_LEAD = 28 * DAY
export type Due = { id: string; at: number; minutes: number; o: Occurrence }

/** Reminders that ring in (from, to]. Minutes are before the start; negative means after an all-day event's midnight. */
export function remindersBetween(rows: EventRow[], from: number, to: number, tz: string): Due[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return expand(rows, from - DAY, to + MAX_LEAD, tz)
    .flatMap((o) => (byId.get(o.eventId)?.reminders ?? []).map((minutes) => ({ id: `${o.key}|${minutes}`, at: o.start - minutes * MIN, minutes, o })))
    .filter((r) => r.at > from && r.at <= to)
    .sort((a, b) => a.at - b.at)
}

/** Every row with a reminder, plus the edited repeats that replace some of theirs. */
export async function rowsWithReminders(database: DaymarkDB): Promise<EventRow[]> {
  const rows = await database.events.where('reminders').between(-Infinity, Infinity).distinct().toArray()
  const uids = rows.filter((r) => r.rrule).map((r) => r.uid)
  if (!uids.length) return rows
  const have = new Set(rows.map((r) => r.id))
  return rows.concat(await database.events.where('uid').anyOf(uids).and((e) => !!e.recurrenceId && !have.has(e.id)).toArray())
}

const LAST = 'daymark:reminded-until'

export function startReminders(getZone: () => string, ring: (due: Due) => void) {
  const run = () => {
    let rows: EventRow[] = []
    let hidden = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    // Nothing older than half a day: a week away shouldn't end in forty notifications.
    let last = Math.max(Number(localStorage.getItem(LAST)) || Date.now(), Date.now() - DAY / 2)
    const tick = () => {
      clearTimeout(timer)
      const now = Date.now()
      const live = rows.filter((r) => !hidden.has(r.calendarId))
      for (const d of remindersBetween(live, last, now, getZone())) if (d.o.end > now || d.at > now - 5 * MIN) ring(d)
      last = now
      localStorage.setItem(LAST, String(now))
      const next = remindersBetween(live, now, now + 10 * MIN, getZone())[0]
      timer = setTimeout(tick, Math.min(next ? next.at - now + 50 : Infinity, 10 * MIN))
    }
    liveQuery(async () => [await rowsWithReminders(db), await db.calendars.toArray()] as const).subscribe(([r, cals]) => {
      rows = r
      hidden = new Set(cals.filter((c) => !c.visible).map((c) => c.id))
      tick()
    })
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && tick())
  }
  if (navigator.locks) void navigator.locks.request('daymark-reminders', () => (run(), new Promise(() => {})))
  else run()
}
