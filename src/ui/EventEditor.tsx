import { parseDate, type CalendarDate } from '@internationalized/date'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  Button, Calendar, CalendarCell, CalendarGrid, ComboBox, DateInput, DatePicker, DateSegment, Dialog, Group, Heading, Input, Label,
  ListBox, ListBoxItem, Popover, Radio, RadioGroup, Select, SelectValue, Switch, TextArea, TextField,
} from 'react-aria-components'
import { db } from '../data/db'
import { saveEvent, deleteOccurrence, type EventFields } from '../data/mutations'
import type { CalendarRow, EventRow, Occurrence } from '../engine/model'
import { msToWall, wallToMs } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { EVENT_COLORS, type EventColor } from '../theme/engine'
import type { DraftInit } from './EventPanel'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, Link, Notes, Pin, Repeat } from './icons'
import { durationLabel, minutesLabel, parseTime, repeatOptions } from './timeInput'

/*
  The editor. Every field is reachable by keyboard and reads well to a screen reader; ⌘↵ saves, Esc cancels.
  Times are typed or picked from a 15-minute list ("930", "9.30pm", "noon" all work); the end list shows
  how long the event would be. Changing the start moves the end with it, keeping the length, like Google.
*/

type Form = {
  title: string
  allDay: boolean
  startDate: string
  startMin: number
  /** Inclusive for all-day events (what people read), exclusive once saved. */
  endDate: string
  endMin: number
  calendarId: string
  location: string
  url: string
  notes: string
  busy: boolean
  color?: EventColor
  rrule?: string
  scope: 'this' | 'all'
}

type Props = {
  occurrence?: Occurrence
  init?: DraftInit
  calendars: CalendarRow[]
  tz: string
  hour12: boolean
  firstDay: number
  onDone: () => void
  onDraft: (d: DraftInit | null) => void
}

const split = (ms: number, tz: string) => {
  const w = msToWall(ms, tz)
  return { date: w.slice(0, 10), min: Number(w.slice(11, 13)) * 60 + Number(w.slice(14, 16)) }
}
const wall = (date: string, min: number) =>
  Temporal.PlainDate.from(date).toPlainDateTime({ hour: 0 }).add({ minutes: min }).toString({ smallestUnit: 'second' })
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export default function EventEditor({ occurrence: o, init, calendars, tz, hour12, firstDay, onDone, onDraft }: Props) {
  const row = useLiveQuery(() => (o ? db.events.get(o.eventId) : undefined), [o?.eventId])
  const writable = calendars
  const fallbackCal = init?.calendarId ?? calendars.find((c) => c.visible)?.id ?? calendars[0]?.id ?? ''

  const [form, setForm] = useState<Form | null>(() => (o ? null : fromInit(init!, fallbackCal, tz)))
  // An existing event's form fills in once its row has loaded.
  if (!form && o && row) setForm(fromOccurrence(o, row, tz))

  const f = form
  const startMs = f && !f.allDay ? wallToMs(wall(f.startDate, f.startMin), tz) : 0
  const endMs = f && !f.allDay ? wallToMs(wall(f.endDate, f.endMin), tz) : 0
  const invalid = !f ? true : f.allDay ? f.endDate < f.startDate : endMs <= startMs

  // Draw a new event where it will land while its times are being chosen.
  const last = useRef('')
  useEffect(() => {
    if (o || !f || invalid) return
    const d: DraftInit = f.allDay
      ? { allDay: true, start: wallToMs(`${f.startDate}T00:00:00`, tz), end: wallToMs(`${Temporal.PlainDate.from(f.endDate).add({ days: 1 })}T00:00:00`, tz), calendarId: f.calendarId, title: f.title }
      : { allDay: false, start: startMs, end: endMs, calendarId: f.calendarId, title: f.title }
    const k = JSON.stringify(d)
    if (k === last.current) return
    last.current = k
    onDraft(d)
  }, [o, f, invalid, startMs, endMs, tz, onDraft])

  if (!f) return <div className="h-80" />
  const set = (patch: Partial<Form>) => setForm({ ...f, ...patch })
  const partOfSeries = !!o && (o.recurring || !!row?.recurrenceId)
  const instanceOfSeries = !!o?.recurring

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (invalid) return
    const fields: EventFields = {
      title: f.title.trim(),
      allDay: f.allDay,
      calendarId: f.calendarId,
      location: f.location.trim() || undefined,
      url: f.url.trim() || undefined,
      notes: f.notes.trim() || undefined,
      busy: f.busy,
      color: f.color,
      rrule: instanceOfSeries && f.scope === 'this' ? undefined : f.rrule,
      ...(f.allDay
        ? { start: f.startDate, end: Temporal.PlainDate.from(f.endDate).add({ days: 1 }).toString(), tz: null }
        : { start: msToWall(startMs, row?.tz ?? tz), end: msToWall(endMs, row?.tz ?? tz), tz: row?.tz ?? tz }),
    }
    onDone()
    await saveEvent(fields, tz, o ? { occurrence: o, scope: instanceOfSeries ? f.scope : 'all' } : undefined)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    void submit()
  }

  // Moving the start keeps the length, so dragging 9:00–10:00 to 14:00 gives 14:00–15:00.
  const lengthMin = f.allDay ? 0 : Math.round((endMs - startMs) / 60_000)
  const setStart = (date: string, min: number) => {
    if (f.allDay) {
      const days = Temporal.PlainDate.from(f.startDate).until(f.endDate).days
      return set({ startDate: date, endDate: Temporal.PlainDate.from(date).add({ days: Math.max(0, days) }).toString() })
    }
    const end = split(wallToMs(wall(date, min), tz) + Math.max(15, lengthMin) * 60_000, tz)
    set({ startDate: date, startMin: min, endDate: end.date, endMin: end.min })
  }
  const options = repeatOptions(Temporal.PlainDate.from(f.startDate), f.rrule)
  const color = f.color ?? calendars.find((c) => c.id === f.calendarId)?.color ?? 'blue'
  const multiDay = f.endDate !== f.startDate

  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} className="flex flex-col gap-3" aria-label={o ? 'Edit event' : 'New event'}>
      <TextField aria-label="Title" value={f.title} onChange={(title) => set({ title })} autoFocus className="flex items-start gap-3">
        <ColorPicker value={f.color} calendarColor={calendars.find((c) => c.id === f.calendarId)?.color ?? 'blue'} onChange={(c) => set({ color: c })} shown={color} />
        <Input placeholder="Add title" className="min-w-0 flex-1 border-0 border-b border-transparent bg-transparent pb-1 text-lg font-semibold outline-none placeholder:text-subtle focus:border-accent" />
      </TextField>

      {/* When */}
      <div className="flex gap-3">
        <Clock className="mt-2 shrink-0 text-muted" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <DateField label="Start date" value={f.startDate} firstDay={firstDay} onChange={(d) => setStart(d, f.startMin)} />
            {!f.allDay && <TimeField label="Start time" value={f.startMin} hour12={hour12} onChange={(m) => setStart(f.startDate, m)} />}
            <span aria-hidden className="text-muted">–</span>
            {!f.allDay && (
              <TimeField
                label="End time"
                value={f.endMin}
                hour12={hour12}
                // The end list starts at the start time and shows each choice's length, on the same day.
                from={multiDay ? 0 : f.startMin}
                lengthFrom={multiDay ? undefined : f.startMin}
                onChange={(m) => set({ endMin: m, endDate: !multiDay && m <= f.startMin ? Temporal.PlainDate.from(f.startDate).add({ days: 1 }).toString() : f.endDate })}
              />
            )}
            {(f.allDay || multiDay) && <DateField label="End date" value={f.endDate} firstDay={firstDay} onChange={(d) => set({ endDate: d })} />}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Switch
              isSelected={f.allDay}
              onChange={(allDay) => set(allDay ? { allDay, endDate: f.endMin === 0 && multiDay ? Temporal.PlainDate.from(f.endDate).subtract({ days: 1 }).toString() : f.endDate } : { allDay, startMin: 9 * 60, endMin: 10 * 60, endDate: f.startDate })}
              className="switch group flex items-center gap-2 text-sm"
            >
              <span className="switch-track"><span className="switch-thumb" /></span> All day
            </Switch>
            {!f.allDay && lengthMin > 0 && <span className="tnum text-xs text-muted">{durationLabel(lengthMin)}</span>}
          </div>
          {invalid && <p role="alert" className="text-xs font-medium text-danger">The event ends before it starts.</p>}
        </div>
      </div>

      {/* Repeat */}
      {!(instanceOfSeries && f.scope === 'this') && !row?.recurrenceId && (
        <div className="flex items-center gap-3">
          <Repeat className="shrink-0 text-muted" />
          <Select aria-label="Repeat" selectedKey={options.find((x) => x.rule === f.rrule)?.id ?? 'none'} onSelectionChange={(k) => set({ rrule: options.find((x) => x.id === k)?.rule })} className="min-w-0 flex-1">
            <Button className="field flex w-full items-center justify-between gap-2 text-left">
              <SelectValue className="truncate" />
              <ChevronRight className="size-3.5 rotate-90 text-muted" />
            </Button>
            <Popover className="menu shadow-pop min-w-(--trigger-width) rounded-lg bg-raised p-1 outline-none">
              <ListBox items={options} className="outline-none">
                {(x) => <ListBoxItem id={x.id} className="menu-item">{x.label}</ListBoxItem>}
              </ListBox>
            </Popover>
          </Select>
        </div>
      )}

      {/* Calendar */}
      <div className="flex items-center gap-3">
        <CalendarIcon className="shrink-0 text-muted" />
        <Select aria-label="Calendar" selectedKey={f.calendarId} onSelectionChange={(k) => set({ calendarId: String(k) })} className="min-w-0 flex-1">
          <Button className="field flex w-full items-center justify-between gap-2 text-left">
            <SelectValue className="flex min-w-0 items-center gap-2 truncate" />
            <ChevronRight className="size-3.5 rotate-90 text-muted" />
          </Button>
          <Popover className="menu shadow-pop min-w-(--trigger-width) rounded-lg bg-raised p-1 outline-none">
            <ListBox items={writable} className="outline-none">
              {(c) => (
                <ListBoxItem id={c.id} textValue={c.name} className="menu-item">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--ev-${c.color}-solid)` }} />
                  <span className="truncate">{c.name}</span>
                </ListBoxItem>
              )}
            </ListBox>
          </Popover>
        </Select>
      </div>

      <TextField aria-label="Location" value={f.location} onChange={(location) => set({ location })} className="flex items-center gap-3">
        <Pin className="shrink-0 text-muted" />
        <Input placeholder="Add location" className="field min-w-0 flex-1" />
      </TextField>
      <TextField aria-label="Link" type="url" value={f.url} onChange={(url) => set({ url })} className="flex items-center gap-3">
        <Link className="shrink-0 text-muted" />
        <Input placeholder="Add a video call or link" className="field min-w-0 flex-1" />
      </TextField>
      <TextField aria-label="Notes" value={f.notes} onChange={(notes) => set({ notes })} className="flex items-start gap-3">
        <Notes className="mt-2 shrink-0 text-muted" />
        <TextArea placeholder="Add notes" rows={f.notes ? 4 : 2} className="field min-w-0 flex-1 resize-y py-1.5" />
      </TextField>

      <div className="flex items-center gap-3 pl-7">
        <RadioGroup aria-label="Show as" orientation="horizontal" value={f.busy ? 'busy' : 'free'} onChange={(v) => set({ busy: v === 'busy' })} className="flex rounded-md bg-sunken p-0.5">
          {['busy', 'free'].map((v) => (
            <Radio key={v} value={v} className="segment">{v === 'busy' ? 'Busy' : 'Free'}</Radio>
          ))}
        </RadioGroup>
      </div>

      {instanceOfSeries && (
        <RadioGroup aria-label="Save changes to" value={f.scope} onChange={(v) => set({ scope: v as Form['scope'] })} className="flex flex-col gap-1 rounded-md bg-sunken p-2 text-sm">
          <Label className="px-1 text-2xs font-medium uppercase tracking-wide text-muted">This event repeats. Save changes to</Label>
          <div className="flex rounded-md p-0.5">
            <Radio value="this" className="segment flex-1 text-center">This event</Radio>
            <Radio value="all" className="segment flex-1 text-center">All events</Radio>
          </div>
        </RadioGroup>
      )}

      <div className="mt-1 flex items-center gap-2 border-t border-line pt-3">
        {o && !partOfSeries && (
          <Button onPress={() => (onDone(), void deleteOccurrence(o, tz))} className="btn btn-ghost text-danger">Delete</Button>
        )}
        <span className="ml-auto hidden text-2xs text-muted sm:inline"><kbd className="font-sans">⌘↵</kbd> to save</span>
        <Button onPress={onDone} className="btn btn-ghost">Cancel</Button>
        <Button type="submit" isDisabled={invalid} className="btn btn-primary">Save</Button>
      </div>
    </form>
  )
}

function fromInit(init: DraftInit, calendarId: string, tz: string): Form {
  const s = split(init.start, tz)
  const e = split(init.end, tz)
  const allDayEnd = init.allDay ? Temporal.PlainDate.from(e.date).subtract({ days: 1 }).toString() : e.date
  return { title: init.title ?? '', allDay: init.allDay, startDate: s.date, startMin: s.min, endDate: init.allDay ? (allDayEnd < s.date ? s.date : allDayEnd) : e.date, endMin: e.min, calendarId: init.calendarId ?? calendarId, location: '', url: '', notes: '', busy: true, scope: 'this' }
}

function fromOccurrence(o: Occurrence, row: EventRow, tz: string): Form {
  const s = split(o.start, tz)
  const e = split(o.end, tz)
  return {
    title: row.title,
    allDay: row.allDay,
    startDate: row.allDay ? o.startDate! : s.date,
    startMin: row.allDay ? 9 * 60 : s.min,
    endDate: row.allDay ? Temporal.PlainDate.from(o.endDate!).subtract({ days: 1 }).toString() : e.date,
    endMin: row.allDay ? 10 * 60 : e.min,
    calendarId: row.calendarId,
    location: row.location ?? '',
    url: row.url ?? '',
    notes: row.notes ?? '',
    busy: row.busy,
    color: row.color,
    rrule: row.rrule,
    scope: 'this',
  }
}

/* -------------------------------------------------------------- fields */

function DateField({ label, value, firstDay, onChange }: { label: string; value: string; firstDay: number; onChange: (d: string) => void }) {
  return (
    <DatePicker aria-label={label} value={parseDate(value)} onChange={(v: CalendarDate | null) => v && onChange(v.toString())} className="group">
      <Group className="field flex items-center gap-1 pr-1">
        <DateInput className="tnum flex">{(seg) => <DateSegment segment={seg} className="rounded-sm px-[1px] outline-none data-focused:bg-accent data-focused:text-accent-fg data-placeholder:text-subtle" />}</DateInput>
        <Button aria-label={`Pick ${label.toLowerCase()}`} className="grid size-6 place-items-center rounded text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus">
          <CalendarIcon className="size-3.5" />
        </Button>
      </Group>
      <Popover className="menu shadow-pop rounded-lg bg-raised p-3 outline-none">
        <Dialog className="outline-none">
          <Calendar firstDayOfWeek={DAY_KEYS[firstDay - 1]} className="w-64">
            <header className="mb-2 flex items-center justify-between">
              <Heading className="text-sm font-semibold" />
              <div className="flex">
                <Button slot="previous" className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg"><ChevronLeft /></Button>
                <Button slot="next" className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg"><ChevronRight /></Button>
              </div>
            </header>
            <CalendarGrid className="w-full text-center text-xs">
              {(date) => <CalendarCell date={date} className="tnum mx-auto grid size-8 place-items-center rounded-md outline-none hover:bg-hover data-outside-month:text-subtle data-selected:bg-accent data-selected:font-semibold data-selected:text-accent-fg data-focus-visible:ring-2 data-focus-visible:ring-focus data-today:font-semibold data-today:text-accent-text data-selected:data-today:text-accent-fg" />}
            </CalendarGrid>
          </Calendar>
        </Dialog>
      </Popover>
    </DatePicker>
  )
}

function TimeField({ label, value, hour12, from = 0, lengthFrom, onChange }: { label: string; value: number; hour12: boolean; from?: number; lengthFrom?: number; onChange: (m: number) => void }) {
  const items = useMemo(() => {
    const out: { id: number; label: string; hint?: string }[] = []
    for (let m = from; m < from + 24 * 60; m += 15) {
      const mm = m % 1440
      if (lengthFrom !== undefined && m === from) continue
      out.push({ id: mm, label: minutesLabel(mm, hour12), hint: lengthFrom !== undefined ? durationLabel(m - lengthFrom) : undefined })
      if (lengthFrom !== undefined && m - lengthFrom >= 24 * 60 - 15) break
    }
    return out
  }, [from, lengthFrom, hour12])
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    const m = parseTime(text, { hour12, after: lengthFrom })
    if (m !== null) onChange(m)
    setText(null)
  }
  return (
    <ComboBox
      aria-label={label}
      allowsCustomValue
      menuTrigger="focus"
      items={items}
      inputValue={text ?? minutesLabel(value, hour12)}
      onInputChange={setText}
      selectedKey={null}
      onSelectionChange={(k) => k !== null && (onChange(Number(k)), setText(null))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && text !== null && (e.preventDefault(), commit())}
      // Typing shows every time; the list scrolls to what you've typed instead of hiding the rest.
      defaultFilter={() => true}
      className="w-[5.75rem]"
    >
      <Input className="field tnum w-full" />
      <Popover className="menu shadow-pop max-h-60 w-44 overflow-y-auto rounded-lg bg-raised p-1 outline-none scroll-quiet">
        <ListBox className="outline-none" autoFocus={false}>
          {(it: (typeof items)[number]) => (
            <ListBoxItem id={it.id} textValue={it.label} className="menu-item tnum justify-between">
              <span>{it.label}</span>
              {it.hint && <span className="text-2xs text-muted">{it.hint}</span>}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  )
}

function ColorPicker({ value, calendarColor, shown, onChange }: { value?: EventColor; calendarColor: EventColor; shown: EventColor; onChange: (c: EventColor | undefined) => void }) {
  return (
    <Select aria-label="Colour" selectedKey={value ?? 'calendar'} onSelectionChange={(k) => onChange(k === 'calendar' ? undefined : (k as EventColor))}>
      <Button className="mt-1.5 grid size-5 shrink-0 place-items-center rounded-md outline-none hover:bg-hover data-focus-visible:ring-2 data-focus-visible:ring-focus">
        <span className="size-3 rounded-[4px]" style={{ background: `var(--ev-${shown}-solid)` }} />
      </Button>
      <Popover className="menu shadow-pop rounded-lg bg-raised p-2 outline-none">
        <ListBox aria-label="Colour" layout="grid" className="grid grid-cols-6 gap-1 outline-none">
          <ListBoxItem id="calendar" textValue="Calendar colour" className="swatch col-span-6 !w-auto justify-start gap-2 px-1.5 text-xs">
            <span className="size-3 rounded-full" style={{ background: `var(--ev-${calendarColor}-solid)` }} /> Calendar colour
          </ListBoxItem>
          {EVENT_COLORS.map((c) => (
            <ListBoxItem key={c} id={c} textValue={c} className="swatch">
              <span className="size-4 rounded-full" style={{ background: `var(--ev-${c}-solid)` }} />
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  )
}
