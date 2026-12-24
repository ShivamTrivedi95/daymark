import type { CalendarRow, EventRow } from '../engine/model'
import { toast } from '../state/toast'
import { db } from './db'

/* Getting calendars out (as .ics for any app, or a full backup), and reading files. Bringing them in is in restore.ts. */

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const slug = (s: string) => s.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'calendar'

/** One calendar, or all of them, as a .ics file that opens in Google, Outlook, Apple and the rest. */
export async function exportCalendars(ids?: string[]) {
  const calendars = (await db.calendars.orderBy('order').toArray()).filter((c) => !ids || ids.includes(c.id))
  const events = await db.events.where('calendarId').anyOf(calendars.map((c) => c.id)).toArray()
  const { exportIcs } = await import('../engine/ics')
  const name = calendars.length === 1 ? slug(calendars[0].name) : 'daymark-calendars'
  download(`${name}.ics`, exportIcs(calendars, events), 'text/calendar')
  toast(`Exported ${events.length} event${events.length === 1 ? '' : 's'} from ${calendars.length === 1 ? calendars[0].name : `${calendars.length} calendars`}`)
}

export type Backup = { app: 'daymark'; version: 1; exportedAt: string; calendars: CalendarRow[]; events: EventRow[]; settings?: unknown }

export async function downloadBackup() {
  const [calendars, events] = await Promise.all([db.calendars.toArray(), db.events.toArray()])
  const backup: Backup = { app: 'daymark', version: 1, exportedAt: new Date().toISOString(), calendars, events, settings: JSON.parse(localStorage.getItem('daymark:settings') ?? 'null') }
  download(`daymark-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json')
  toast(`Backup saved: ${calendars.length} calendars, ${events.length} events`)
}

/** A file's text. Outlook still writes CSV in the old Windows encoding, where "é" isn't valid UTF-8. */
export async function readText(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
