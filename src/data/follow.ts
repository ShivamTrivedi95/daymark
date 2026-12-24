import { systemZone } from '../engine/time'
import { getSettings } from '../state/settings'
import { toast } from '../state/toast'
import { parseInWorker } from './restore'
import { db } from './db'
import { isDue, linkMessage, refreshCalendar } from './subscribe'

/* Keeping followed calendars up to date: every hour while Daymark is open, and when it's opened again or back online. */

const refresh = (id: string) => refreshCalendar(db, id, getSettings().proxy, (text) => parseInWorker({ kind: 'ics', text, tz: getSettings().timeZone ?? systemZone() }))

/** Checks one now, because someone asked, so it says how it went. */
export async function refreshNow(id: string) {
  const name = (await db.calendars.get(id))?.name
  const { changed, error } = await refresh(id)
  toast(error ? `Couldn’t check ${name}. ${linkMessage(error)}` : changed ? `${name}: ${changed} event${changed === 1 ? '' : 's'} updated` : `${name} is up to date`)
}

export function startFollowing() {
  // One tab at a time, and one calendar after another, so a dozen links don't all parse at once.
  const run = async () => {
    if (!navigator.onLine) return
    for (const c of await db.calendars.toArray()) if (isDue(c, Date.now())) await refresh(c.id)
  }
  const check = () => (navigator.locks ? void navigator.locks.request('daymark-follow', { ifAvailable: true }, (lock) => (lock ? run() : undefined)) : void run())
  check()
  setInterval(check, 5 * 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
  window.addEventListener('online', check)
}
