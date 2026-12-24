import type { CsvGuess, CsvMapping, DateOrder } from '../engine/csv'
import type { ParsedCalendar } from '../engine/ics'
import type { Backup } from './backup'
import { db } from './db'
import { change } from './mutations'

/* Bringing files in. Apart from backup.ts, because only the import and follow dialogs need it, and those load later. */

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
