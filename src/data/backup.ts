import type { CsvGuess, CsvMapping, DateOrder } from '../engine/csv'
import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow, EventRow } from '../engine/model'
import { toast } from '../state/toast'
import { db } from './db'
import { change } from './mutations'

/* Getting calendars out (as .ics for any app, or a full backup) and parsing files coming in. */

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

type Backup = { app: 'daymark'; version: 1; exportedAt: string; calendars: CalendarRow[]; events: EventRow[]; settings?: unknown }

export async function downloadBackup() {
  const [calendars, events] = await Promise.all([db.calendars.toArray(), db.events.toArray()])
  const backup: Backup = { app: 'daymark', version: 1, exportedAt: new Date().toISOString(), calendars, events, settings: JSON.parse(localStorage.getItem('daymark:settings') ?? 'null') }
  download(`daymark-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json')
  toast(`Backup saved: ${calendars.length} calendars, ${events.length} events`)
}

/** Replaces everything with a backup's contents, as one undoable step. */
export async function restoreBackup(text: string) {
  const b = JSON.parse(text) as Backup
  if (b.app !== 'daymark' || !Array.isArray(b.calendars) || !Array.isArray(b.events)) throw new Error('This isn’t a Daymark backup.')
  const [oldCals, oldEvents] = await Promise.all([db.calendars.toCollection().primaryKeys(), db.events.toCollection().primaryKeys()])
  const keepCal = new Set(b.calendars.map((c) => c.id))
  const keepEv = new Set(b.events.map((e) => e.id))
  await change(`Restored a backup from ${b.exportedAt.slice(0, 10)}`, {
    calendars: { put: b.calendars, del: (oldCals as string[]).filter((id) => !keepCal.has(id)) },
    events: { put: b.events, del: (oldEvents as string[]).filter((id) => !keepEv.has(id)) },
  })
}

export type ParseJob =
  | { kind: 'ics'; text: string; tz: string }
  | { kind: 'csv-read'; text: string; order: DateOrder }
  | { kind: 'csv-map'; guess: CsvGuess; mapping: CsvMapping; tz: string }

/** Parses a file in a worker, so even a ten-year export never freezes the page. */
export function parseInWorker(job: Extract<ParseJob, { kind: 'csv-read' }>): Promise<CsvGuess>
export function parseInWorker(job: Extract<ParseJob, { tz: string }>): Promise<ParsedCalendar>
export function parseInWorker(job: ParseJob): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../workers/ics.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ ok: boolean; result?: unknown; error?: string }>) => {
      w.terminate()
      if (e.data.ok) resolve(e.data.result)
      else reject(new Error(e.data.error))
    }
    w.onerror = (e) => (w.terminate(), reject(new Error(e.message || 'Could not read the file')))
    w.postMessage(job)
  })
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
