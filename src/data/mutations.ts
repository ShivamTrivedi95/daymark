import { useSyncExternalStore } from 'react'
import type { ParsedCalendar } from '../engine/ics'
import { isOwn, type CalendarRow, type EventRow, type Occurrence } from '../engine/model'
import { seriesRange } from '../engine/recurrence'
import { shiftRule, splitSeries } from '../engine/series'
import { msToWall, wallToMs } from '../engine/time'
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

/** Events in a followed calendar belong to whoever publishes it. Says so, and returns true, if this is one. */
async function readOnly(calendarId: string) {
  const c = await db.calendars.get(calendarId)
  if (!c?.link) return false
  toast(`“${c.name}” is followed by its link, so it can’t be changed here`)
  return true
}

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
    // A copy from a followed calendar goes into one of your own.
    const all = await db.calendars.orderBy('order').toArray()
    const to = all.find((c) => c.id === row.calendarId && isOwn(c)) ?? all.find((c) => isOwn(c) && c.visible) ?? all.find(isOwn)
    if (!to) return toast('Make a calendar of your own first, then copy this into it')
    return change(to.id === row.calendarId ? `Duplicated ${describe(row)}` : `Copied ${describe(row)} to ${to.name}`, { events: { put: [newEvent({ ...(rest as EventFields), ...span, calendarId: to.id }, viewTz)] } })
  }
  if (await readOnly(row.calendarId)) return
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

/** Which repeats a change is for. */
export type Scope = 'this' | 'following' | 'all'

const seriesOf = (row: EventRow) => db.events.where('[calendarId+uid]').equals([row.calendarId, row.uid]).toArray()

/** Deletes one appearance. For a repeat, `scope` decides between this one, this and every later one, and the whole series. */
export async function deleteOccurrence(o: Occurrence, viewTz: string, scope: Scope = 'this') {
  const row = await db.events.get(o.eventId)
  if (!row || (await readOnly(row.calendarId))) return
  if (scope === 'following' && o.recurring) {
    const edits = (await seriesOf(row)).filter((e) => e.recurrenceId)
    const split = splitSeries(row, edits, recurrenceIdOf(o, row, viewTz))
    if (split) return change(`Deleted this and later repeats of ${describe(row)}`, { events: { put: [withRange(split.head, viewTz)], del: split.tailEdits.map((e) => e.id) } })
    scope = 'all'
  }
  if (scope === 'all' && (o.recurring || row.recurrenceId)) {
    return change(`Deleted all of ${describe(row)}`, { events: { del: (await seriesOf(row)).map((e) => e.id) } })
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
 * Applies the editor's fields to a whole series, given how one of its repeats was edited: its times shift by
 * however far that repeat moved, on the wall clock, and its skipped and edited repeats shift with it.
 */
function editSeries(row: EventRow, edits: EventRow[], originalStart: string, fields: EventFields, tz: string | null, viewTz: string): Rows<EventRow> {
  const sameKind = row.allDay === fields.allDay
  const by = !sameKind
    ? { days: 0, minutes: 0 }
    : row.allDay
      ? { days: Temporal.PlainDate.from(originalStart).until(fields.start, { largestUnit: 'days' }).days, minutes: 0 }
      : { days: 0, minutes: Math.round(Temporal.PlainDateTime.from(originalStart).until(fields.start, { largestUnit: 'minutes' }).minutes) }
  const shift = (v: string) =>
    row.allDay ? Temporal.PlainDate.from(v).add({ days: by.days }).toString() : Temporal.PlainDateTime.from(v).add(by).toString({ smallestUnit: 'second' })
  const start = sameKind ? shift(row.start) : fields.start
  const end = fields.allDay
    ? Temporal.PlainDate.from(start).add(Temporal.PlainDate.from(fields.start).until(fields.end, { largestUnit: 'days' })).toString()
    : Temporal.PlainDateTime.from(start).add(Temporal.PlainDateTime.from(fields.start).until(fields.end, { largestUnit: 'minutes' })).toString({ smallestUnit: 'second' })
  const rrule = fields.rrule && fields.rrule === row.rrule && sameKind ? shiftRule(fields.rrule, originalStart, fields.start) : fields.rrule
  // Turning repeats off, or swapping between timed and all-day, leaves nothing for skipped and edited repeats to point at.
  const keep = !!rrule && sameKind
  const series = withRange({ ...row, ...fields, tz, start, end, rrule, exdates: keep ? row.exdates?.map(shift) : undefined, rdates: keep ? row.rdates?.map(shift) : undefined }, viewTz)
  if (!keep) return { put: [series], del: edits.map((e) => e.id) }
  const moved = edits.map((e) => {
    const next = { ...e, calendarId: fields.calendarId, recurrenceId: shift(e.recurrenceId!), updatedAt: Date.now() }
    if (e.allDay || !tz || (e.tz ?? viewTz) === tz) return next
    // The series changed zone: its edited repeats are rewritten in the new one, at the same moment.
    const rezone = (v: string) => msToWall(wallToMs(v, e.tz ?? viewTz), tz)
    return { ...next, tz, start: rezone(e.start), end: rezone(e.end) }
  })
  return { put: [series, ...moved] }
}

/**
 * Saves the editor's fields. For a repeat of a series, `scope` 'this' stores an edited single repeat,
 * 'following' ends the series there and starts a new one, and 'all' updates the whole series.
 */
export async function saveEvent(fields: EventFields, viewTz: string, target?: { occurrence: Occurrence; scope: Scope }) {
  if (await readOnly(fields.calendarId)) return
  if (!target) {
    if (await db.calendars.get(fields.calendarId)) return change(`Created ${describe(fields)}`, { events: { put: [newEvent(fields, viewTz)] } })
    // No calendar of your own yet: the first event brings one with it, in the same step.
    const order = Math.max(-1, ...(await db.calendars.toArray()).map((c) => c.order)) + 1
    const own: CalendarRow = { id: crypto.randomUUID(), name: 'My calendar', color: 'blue', visible: true, order, createdAt: Date.now() }
    return change(`Created ${describe(fields)}`, { calendars: { put: [own] }, events: { put: [newEvent({ ...fields, calendarId: own.id }, viewTz)] } })
  }
  const { occurrence: o, scope } = target
  const row = await db.events.get(o.eventId)
  if (!row || (await readOnly(row.calendarId))) return
  const tz = fields.allDay ? null : (fields.tz ?? row.tz ?? viewTz)
  if (!o.recurring) return change(`Saved ${describe(fields)}`, { events: { put: [withRange({ ...row, ...fields, tz }, viewTz)] } })
  const at = recurrenceIdOf(o, row, viewTz)
  if (scope === 'this') {
    const override = withRange({ ...row, ...fields, tz, id: crypto.randomUUID(), rrule: undefined, exdates: undefined, rdates: undefined, recurrenceId: at, createdAt: Date.now() }, viewTz)
    return change(`Saved this repeat of ${describe(fields)}`, { events: { put: [override] } })
  }
  const edits = (await seriesOf(row)).filter((e) => e.recurrenceId)
  const split = scope === 'following' ? splitSeries(row, edits, at) : null
  if (split) {
    // The form still holds the original rule; if it wasn't touched, the new half carries on with its own share of it.
    const rrule = fields.rrule === row.rrule ? split.tail.rrule : fields.rrule
    const tail = editSeries(split.tail, split.tailEdits, at, { ...fields, rrule }, tz, viewTz)
    return change(`Saved this and later repeats of ${describe(fields)}`, { events: { put: [withRange(split.head, viewTz), ...tail.put!], del: tail.del } })
  }
  return change(`Saved all of ${describe(fields)}`, { events: editSeries(row, edits, at, fields, tz, viewTz) })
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
  return change(label ?? `${cals.every((c) => c.link) ? 'Stopped following' : 'Deleted'} ${cals.length === 1 ? cals[0].name : `${cals.length} calendars`}`, { calendars: { del: ids }, events: { del: events as string[] } })
}

/** Stops following a calendar but keeps its events, as an ordinary calendar you can change. */
export async function keepCalendar(id: string) {
  const c = await db.calendars.get(id)
  if (c?.link) return change(`${c.name} is now your own copy`, { calendars: { put: [{ ...c, link: undefined }] } })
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
    calendar = { id: calendarId, name: target.name, color: target.color, visible: true, order: Math.max(-1, ...all.map((c) => c.order)) + 1, source: { kind: parsed.kind ?? 'ics', name: fileName, app: parsed.app, importedAt: now }, createdAt: now }
  }
  const existing = new Set((await database.events.where('calendarId').equals(calendarId).toArray()).map((e) => `${e.uid}|${e.recurrenceId ?? ''}`))
  const fresh = parsed.events.filter((e) => !existing.has(`${e.uid}|${e.recurrenceId ?? ''}`))
  const rows: EventRow[] = fresh.map((e) => ({ ...e, id: crypto.randomUUID(), calendarId, createdAt: now, updatedAt: now }))
  return { calendar, calendarId, rows, skipped: parsed.events.length - fresh.length }
}
