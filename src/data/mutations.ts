import { useSyncExternalStore } from 'react'
import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow, EventRow, Occurrence } from '../engine/model'
import { seriesRange } from '../engine/recurrence'
import { msToWall } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { EVENT_COLORS, type EventColor } from '../theme/engine'
import { toast } from '../state/toast'
import { db, type DaymarkDB } from './db'

/*
  Every change goes through `change()`: an event moved, a calendar deleted, a file imported. It writes the
  new rows, keeps the old ones, and pushes both onto the undo stack, so one Undo puts back exactly what
  one action did, however many rows it touched. Drags, deletes and imports are all undoable the same way.
*/

type Rows<T> = { put?: T[]; del?: string[] }
export type Change = { events?: Rows<EventRow>; calendars?: Rows<CalendarRow> }
type Snapshot = { events: [string, EventRow | undefined][]; calendars: [string, CalendarRow | undefined][] }
type Entry = { label: string; before: Snapshot; after: Snapshot }

const undoStack: Entry[] = []
const redoStack: Entry[] = []
const listeners = new Set<() => void>()
let version = 0
const emit = () => (version++, listeners.forEach((l) => l()))

export function useHistory() {
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => version)
  return { canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, nextUndo: undoStack.at(-1)?.label, nextRedo: redoStack.at(-1)?.label }
}

async function restore(database: DaymarkDB, snap: Snapshot) {
  await database.transaction('rw', database.events, database.calendars, async () => {
    const evPut = snap.events.filter(([, r]) => r).map(([, r]) => r!)
    const evDel = snap.events.filter(([, r]) => !r).map(([id]) => id)
    const calPut = snap.calendars.filter(([, r]) => r).map(([, r]) => r!)
    const calDel = snap.calendars.filter(([, r]) => !r).map(([id]) => id)
    if (evDel.length) await database.events.bulkDelete(evDel)
    if (calDel.length) await database.calendars.bulkDelete(calDel)
    if (calPut.length) await database.calendars.bulkPut(calPut)
    if (evPut.length) await database.events.bulkPut(evPut)
  })
}

/**
 * Applies a change as one undoable step and shows `label` with an Undo button (unless `quiet`).
 * Returns once the rows are written.
 */
export async function change(label: string, c: Change, opts: { quiet?: boolean; database?: DaymarkDB } = {}) {
  const database = opts.database ?? db
  const evIds = [...(c.events?.put ?? []).map((r) => r.id), ...(c.events?.del ?? [])]
  const calIds = [...(c.calendars?.put ?? []).map((r) => r.id), ...(c.calendars?.del ?? [])]
  const [evBefore, calBefore] = await Promise.all([database.events.bulkGet(evIds), database.calendars.bulkGet(calIds)])
  const before: Snapshot = { events: evIds.map((id, i) => [id, evBefore[i]]), calendars: calIds.map((id, i) => [id, calBefore[i]]) }
  const delEv = new Set(c.events?.del)
  const delCal = new Set(c.calendars?.del)
  const putEv = new Map((c.events?.put ?? []).map((r) => [r.id, r]))
  const putCal = new Map((c.calendars?.put ?? []).map((r) => [r.id, r]))
  const after: Snapshot = {
    events: evIds.map((id) => [id, delEv.has(id) ? undefined : putEv.get(id)]),
    calendars: calIds.map((id) => [id, delCal.has(id) ? undefined : putCal.get(id)]),
  }
  await restore(database, after)
  undoStack.push({ label, before, after })
  if (undoStack.length > 100) undoStack.shift()
  redoStack.length = 0
  emit()
  if (!opts.quiet) toast(label, { label: 'Undo', run: undo })
}

export async function undo() {
  const e = undoStack.pop()
  if (!e) return
  await restore(db, e.before)
  redoStack.push(e)
  emit()
  toast(`Undone: ${lower(e.label)}`, { label: 'Redo', run: redo })
}

export async function redo() {
  const e = redoStack.pop()
  if (!e) return
  await restore(db, e.after)
  undoStack.push(e)
  emit()
  toast(`Redone: ${lower(e.label)}`, { label: 'Undo', run: undo })
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** For tests: forget the history between cases. */
export function resetHistory() {
  undoStack.length = 0
  redoStack.length = 0
  emit()
}

/* ---------------------------------------------------------------- events */

/** Recomputes the indexed time span after a row's times or rule change. */
export function withRange(row: EventRow, viewTz: string): EventRow {
  const [rangeStart, rangeEnd] = seriesRange(row, viewTz)
  return { ...row, rangeStart, rangeEnd, updatedAt: Date.now() }
}

export type EventFields = Pick<EventRow, 'title' | 'allDay' | 'start' | 'end' | 'calendarId'> &
  Partial<Pick<EventRow, 'tz' | 'location' | 'notes' | 'url' | 'rrule' | 'busy' | 'color' | 'status' | 'reminders'>>

export function newEvent(f: EventFields, viewTz: string): EventRow {
  const now = Date.now()
  const id = crypto.randomUUID()
  return withRange(
    {
      id,
      uid: `${id}@daymark`,
      status: 'confirmed',
      busy: true,
      tz: f.allDay ? null : viewTz,
      ...f,
      rangeStart: 0,
      rangeEnd: 0,
      createdAt: now,
      updatedAt: now,
    },
    viewTz,
  )
}

/** Wall-clock start and end of a time span, in the event's own zone (dates for all-day events). */
export function wallSpan(row: Pick<EventRow, 'allDay' | 'tz'>, start: number, end: number, viewTz: string) {
  const tz = row.tz ?? viewTz
  if (row.allDay) return { start: msToWall(start, viewTz).slice(0, 10), end: msToWall(end, viewTz).slice(0, 10) }
  return { start: msToWall(start, tz), end: msToWall(end, tz) }
}

/** The original start of one repeat, as its series stores it: what a RECURRENCE-ID points at. */
export function recurrenceIdOf(o: Occurrence, series: EventRow, viewTz: string) {
  return series.allDay ? o.startDate! : msToWall(o.start, series.tz ?? viewTz)
}

const describe = (row: Pick<EventRow, 'title'>) => (row.title.trim() ? `“${row.title.trim()}”` : 'Event')

/**
 * Moves or resizes one appearance of an event to [start, end) (epoch ms).
 * A repeat of a series becomes an edited single repeat, the way Google, Outlook and Apple all store it.
 */
export async function moveOccurrence(o: Occurrence, start: number, end: number, viewTz: string, opts: { copy?: boolean } = {}) {
  const row = await db.events.get(o.eventId)
  if (!row) return
  const span = wallSpan(row, start, end, viewTz)
  if (opts.copy) {
    const rest: Partial<EventRow> = { ...row }
    for (const k of ['id', 'uid', 'rrule', 'exdates', 'rdates', 'recurrenceId'] as const) delete rest[k]
    return change(`Duplicated ${describe(row)}`, { events: { put: [newEvent({ ...(rest as EventFields), ...span }, viewTz)] } })
  }
  if (o.recurring) {
    const now = Date.now()
    const override: EventRow = withRange(
      { ...row, id: crypto.randomUUID(), rrule: undefined, exdates: undefined, rdates: undefined, recurrenceId: recurrenceIdOf(o, row, viewTz), ...span, createdAt: now },
      viewTz,
    )
    return change(`Moved this repeat of ${describe(row)}`, { events: { put: [override] } })
  }
  const resized = end - start !== o.end - o.start
  return change(`${resized ? 'Resized' : 'Moved'} ${describe(row)}`, { events: { put: [withRange({ ...row, ...span }, viewTz)] } })
}

/** Deletes one appearance. For a repeat, `scope` decides between just this one and the whole series. */
export async function deleteOccurrence(o: Occurrence, viewTz: string, scope: 'this' | 'all' = 'this') {
  const row = await db.events.get(o.eventId)
  if (!row) return
  if (scope === 'all' && (o.recurring || row.recurrenceId)) {
    const series = await db.events.where('[calendarId+uid]').equals([row.calendarId, row.uid]).toArray()
    return change(`Deleted all of ${describe(row)}`, { events: { del: series.map((e) => e.id) } })
  }
  if (o.recurring) {
    const exdates = [...(row.exdates ?? []), recurrenceIdOf(o, row, viewTz)]
    return change(`Deleted this repeat of ${describe(row)}`, { events: { put: [{ ...row, exdates, updatedAt: Date.now() }] } })
  }
  // An edited repeat must keep hiding the repeat it replaced, so it is cancelled rather than removed.
  if (row.recurrenceId) return change(`Deleted ${describe(row)}`, { events: { put: [{ ...row, status: 'cancelled', updatedAt: Date.now() }] } })
  return change(`Deleted ${describe(row)}`, { events: { del: [row.id] } })
}

/**
 * Saves the editor's fields. For a repeat of a series, `scope` 'this' stores an edited single repeat;
 * 'all' updates the series, shifting its times (and its edited repeats) by however far this one moved.
 */
export async function saveEvent(fields: EventFields, viewTz: string, target?: { occurrence: Occurrence; scope: 'this' | 'all' }) {
  if (!target) return change(`Created ${describe(fields)}`, { events: { put: [newEvent(fields, viewTz)] } }, { quiet: true }).then(() => toast(`Created ${describe(fields)}`, { label: 'Undo', run: undo }))
  const { occurrence: o, scope } = target
  const row = await db.events.get(o.eventId)
  if (!row) return
  const tz = fields.allDay ? null : (row.tz ?? viewTz)
  if (o.recurring && scope === 'this') {
    const now = Date.now()
    const override = withRange({ ...row, ...fields, tz, id: crypto.randomUUID(), rrule: undefined, exdates: undefined, rdates: undefined, recurrenceId: recurrenceIdOf(o, row, viewTz), createdAt: now }, viewTz)
    return change(`Saved this repeat of ${describe(fields)}`, { events: { put: [override] } })
  }
  if (o.recurring && scope === 'all') {
    // Shift the series by how far this repeat moved, on the wall clock, so the rule keeps its shape.
    const shift = (v: string, by: ReturnType<typeof delta>) => (row.allDay ? Temporal.PlainDate.from(v).add({ days: by.days }).toString() : Temporal.PlainDateTime.from(v).add(by).toString({ smallestUnit: 'second' }))
    const delta = (a: string, b: string) => (row.allDay || fields.allDay ? { days: Temporal.PlainDate.from(a.slice(0, 10)).until(b.slice(0, 10)).days, minutes: 0 } : { days: 0, minutes: Math.round(Temporal.PlainDateTime.from(a).until(b, { largestUnit: 'minutes' }).minutes) })
    const originalStart = recurrenceIdOf(o, row, viewTz)
    const moved = row.allDay === fields.allDay ? delta(originalStart, fields.start) : { days: 0, minutes: 0 }
    const length = fields.allDay
      ? Temporal.PlainDate.from(fields.start).until(fields.end).days
      : Temporal.PlainDateTime.from(fields.start).until(fields.end, { largestUnit: 'minutes' }).minutes
    const start = row.allDay === fields.allDay ? shift(row.start, moved) : fields.start
    const end = fields.allDay ? Temporal.PlainDate.from(start.slice(0, 10)).add({ days: length }).toString() : Temporal.PlainDateTime.from(start).add({ minutes: length }).toString({ smallestUnit: 'second' })
    const series = withRange({ ...row, ...fields, tz, start, end, exdates: row.exdates?.map((x) => shift(x, moved)) }, viewTz)
    const edits = (await db.events.where('[calendarId+uid]').equals([row.calendarId, row.uid]).toArray()).filter((e) => e.recurrenceId)
    const shifted = edits.map((e) => ({ ...e, calendarId: fields.calendarId, recurrenceId: shift(e.recurrenceId!, moved), updatedAt: Date.now() }))
    return change(`Saved all of ${describe(fields)}`, { events: { put: [series, ...shifted] } })
  }
  return change(`Saved ${describe(fields)}`, { events: { put: [withRange({ ...row, ...fields, tz }, viewTz)] } })
}

export async function duplicateOccurrence(o: Occurrence, viewTz: string) {
  return moveOccurrence(o, o.start, o.end, viewTz, { copy: true })
}

/* ------------------------------------------------------------- calendars */

export async function addCalendar(name = 'New calendar'): Promise<string> {
  const all = await db.calendars.toArray()
  const used = new Set(all.map((c) => c.color))
  const color = EVENT_COLORS.find((c) => !used.has(c)) ?? EVENT_COLORS[all.length % EVENT_COLORS.length]
  const id = crypto.randomUUID()
  await change(`Added ${name}`, { calendars: { put: [{ id, name, color, visible: true, order: Math.max(-1, ...all.map((c) => c.order)) + 1, createdAt: Date.now() }] } }, { quiet: true })
  return id
}

export async function updateCalendar(id: string, patch: Partial<Pick<CalendarRow, 'name' | 'color' | 'visible'>>, label?: string) {
  const c = await db.calendars.get(id)
  if (!c) return
  return change(label ?? `Updated ${c.name}`, { calendars: { put: [{ ...c, ...patch }] } }, { quiet: !label })
}

/** Deletes calendars and everything in them, as one undoable step. */
export async function deleteCalendars(ids: string[], label?: string) {
  const cals = (await db.calendars.bulkGet(ids)).filter(Boolean) as CalendarRow[]
  if (!cals.length) return
  const events = await db.events.where('calendarId').anyOf(ids).primaryKeys()
  return change(label ?? `Deleted ${cals.length === 1 ? cals[0].name : `${cals.length} calendars`}`, { calendars: { del: ids }, events: { del: events as string[] } })
}

/* ---------------------------------------------------------------- import */

export type ImportTarget = { calendarId: string } | { name: string; color: EventColor }

/**
 * Works out what an import would add: a new calendar (or an existing one) and the events not already in it.
 * Same UID and same repeat counts as already there, so importing the same export twice adds nothing.
 */
export async function planImport(database: DaymarkDB, parsed: ParsedCalendar, target: ImportTarget, fileName: string) {
  const now = Date.now()
  let calendar: CalendarRow | undefined
  let calendarId: string
  if ('calendarId' in target) calendarId = target.calendarId
  else {
    calendarId = crypto.randomUUID()
    const all = await database.calendars.toArray()
    calendar = { id: calendarId, name: target.name, color: target.color, visible: true, order: Math.max(-1, ...all.map((c) => c.order)) + 1, source: { kind: 'ics', name: fileName, app: parsed.app, importedAt: now }, createdAt: now }
  }
  const existing = new Set((await database.events.where('calendarId').equals(calendarId).toArray()).map((e) => `${e.uid}|${e.recurrenceId ?? ''}`))
  const fresh = parsed.events.filter((e) => !existing.has(`${e.uid}|${e.recurrenceId ?? ''}`))
  const rows: EventRow[] = fresh.map((e) => ({ ...e, id: crypto.randomUUID(), calendarId, createdAt: now, updatedAt: now }))
  return { calendar, calendarId, rows, skipped: parsed.events.length - fresh.length }
}
