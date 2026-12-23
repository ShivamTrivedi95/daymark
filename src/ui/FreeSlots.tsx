import { useMemo, useState } from 'react'
import { Button, Dialog, Heading, Modal, ModalOverlay, Switch } from 'react-aria-components'
import { useOccurrences } from '../data/useCalendar'
import { freeSlots } from '../engine/free'
import type { CalendarRow } from '../engine/model'
import { dayBounds, days as daysFrom, isWeekend, msToDate, startOfWeek, type PlainDate } from '../engine/time'
import { useSettings } from '../state/settings'
import { toast } from '../state/toast'
import type { DraftInit } from './EventPanel'
import { hourLabel, shortDate, timeRange, zoneCity } from './format'
import { Close, Copy, Plus } from './icons'
import { Picker } from './Picker'
import { durationLabel } from './timeInput'

/*
  "When are you free?" answered in one go: the gaps in the calendars you're showing, as text to paste into
  a message. Untick what you'd rather not offer. Nothing is sent or shared; it only fills the clipboard.
*/

type Range = 'week' | 'next' | '7' | '14'
const RANGES: { id: Range; label: string }[] = [{ id: 'week', label: 'The rest of this week' }, { id: 'next', label: 'Next week' }, { id: '7', label: 'The next 7 days' }, { id: '14', label: 'The next 14 days' }]

export default function FreeSlots({ calendars, today, now, tz, onCreate, onClose }: { calendars: CalendarRow[]; today: PlainDate; now: number; tz: string; onCreate: (d: DraftInit) => void; onClose: () => void }) {
  const s = useSettings()
  const [range, setRange] = useState<Range>('7')
  const [length, setLength] = useState(30)
  const [from, setFrom] = useState(s.workStart)
  const [to, setTo] = useState(s.workEnd)
  const [weekends, setWeekends] = useState(false)
  const [theirs, setTheirs] = useState(false)
  // Kept as what was turned off, so a longer list starts with everything on.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())

  const days = useMemo(() => {
    const week = startOfWeek(today, s.firstDay)
    const all = range === 'week' ? daysFrom(today, 7 - week.until(today).days) : range === 'next' ? daysFrom(week.add({ days: 7 }), 7) : daysFrom(today, Number(range))
    return weekends ? all : all.filter((d) => !isWeekend(d))
  }, [range, today, weekends, s.firstDay])
  const span = [dayBounds(days[0] ?? today, tz)[0], dayBounds(days[days.length - 1] ?? today, tz)[1]]
  const { occurrences, ready } = useOccurrences(span[0], span[1], tz, calendars)
  const found = useMemo(() => freeSlots(occurrences, { days, from, to, length, tz, now }), [occurrences, days, from, to, length, tz, now])

  const zone = theirs && s.secondZone ? s.secondZone : tz
  const id = (x: { start: number; end: number }) => `${x.start}-${x.end}`
  const text = useMemo(() => {
    // Written in the reader's zone, so a late slot can land on their next day.
    const lines = new Map<string, string[]>()
    for (const { slots } of found)
      for (const x of slots) {
        if (off.has(id(x))) continue
        const day = shortDate(msToDate(x.start, zone))
        lines.set(day, [...(lines.get(day) ?? []), timeRange(x.start, x.end, zone, s.hour12)])
      }
    return lines.size ? [`I’m free at these times (${zoneCity(zone)} time):`, ...[...lines].map(([d, t]) => `${d}: ${t.join(', ')}`)].join('\n') : ''
  }, [found, off, zone, s.hour12])

  const hours = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => ({ id: String(a + i), label: a + i === 24 ? 'Midnight' : hourLabel(a + i, s.hour12) }))
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast('Free times copied')
      onClose()
    } catch {
      toast('The browser didn’t allow copying')
    }
  }

  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(v) => !v && onClose()} className="drawer-overlay fixed inset-0 z-50 grid place-items-center bg-black/30 p-3">
      <Modal className="@container details shadow-pop flex max-h-[88dvh] w-full max-w-lg flex-col rounded-(--radius-lg) bg-raised outline-none">
        <Dialog aria-label="Find a free slot" className="flex min-h-0 flex-col gap-4 p-5 outline-none">
          <div className="flex items-center justify-between">
            <Heading slot="title" className="text-base font-semibold">Find a free slot</Heading>
            <Button aria-label="Close" onPress={onClose} className="grid size-8 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Close /></Button>
          </div>
          <div className="grid gap-2 @md:grid-cols-2">
            <Picker label="When" value={range} options={RANGES} onChange={(v) => setRange(v as Range)} />
            <Picker label="At least this long" value={String(length)} options={[15, 30, 45, 60, 90, 120, 180].map((m) => ({ id: String(m), label: `At least ${durationLabel(m)}` }))} onChange={(v) => setLength(Number(v))} />
            <div className="flex items-center gap-2">
              <Picker label="From" className="flex-1" value={String(from)} options={hours(0, to - 1)} onChange={(v) => setFrom(Number(v))} />
              <span aria-hidden className="text-muted">–</span>
              <Picker label="To" className="flex-1" value={String(to)} options={hours(from + 1, 24)} onChange={(v) => setTo(Number(v))} />
            </div>
            <Switch isSelected={weekends} onChange={setWeekends} className="switch flex h-8 items-center justify-between gap-2 px-1 text-sm outline-none">Weekends too<span className="switch-track"><span className="switch-thumb" /></span></Switch>
          </div>

          <div className="-mx-1 min-h-24 flex-1 overflow-y-auto px-1 scroll-quiet" aria-busy={!ready} data-testid="free-days" tabIndex={0} role="group" aria-label="Free times">
            {found.map(({ date, slots }) => (
              <section key={date.toString()} className="flex flex-col border-t border-line py-2 first:border-t-0 @md:flex-row @md:gap-3">
                <h3 className="tnum w-24 shrink-0 pt-1.5 max-@md:pb-1 text-xs font-medium text-muted">{shortDate(date)}</h3>
                {slots.length ? (
                  <ul className="flex min-w-0 flex-1 flex-col gap-1">
                    {slots.map((x) => (
                      <li key={id(x)} className="flex items-center gap-1">
                        <label className="flex min-h-7 flex-1 items-center gap-2.5 rounded-md px-1.5 text-sm hover:bg-hover">
                          <input
                            type="checkbox"
                            checked={!off.has(id(x))}
                            onChange={(e) => {
                              const next = new Set(off)
                              if (e.target.checked) next.delete(id(x))
                              else next.add(id(x))
                              setOff(next)
                            }}
                            className="size-4 accent-(--accent)"
                          />
                          <span className="tnum whitespace-nowrap">{timeRange(x.start, x.end, tz, s.hour12)}</span>
                          <span className="tnum ml-auto text-2xs text-muted">{durationLabel((x.end - x.start) / 60_000)}</span>
                        </label>
                        <Button aria-label={`New event on ${shortDate(date)} at ${timeRange(x.start, x.end, tz, s.hour12)}`} onPress={() => (onClose(), onCreate({ allDay: false, start: x.start, end: Math.min(x.end, x.start + Math.max(length, 15) * 60_000) }))} className="grid size-7 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Plus className="size-3.5" /></Button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="pt-1.5 text-xs text-subtle">Nothing free</p>}
              </section>
            ))}
            {!days.length && <p className="py-6 text-center text-sm text-muted">Only the weekend is left this week.</p>}
          </div>

          <div className="flex flex-col gap-3 border-t border-line pt-3">
            {s.secondZone && s.secondZone !== tz && (
              <Switch isSelected={theirs} onChange={setTheirs} className="switch flex items-center justify-between text-sm outline-none">Write the times in {zoneCity(s.secondZone)}<span className="switch-track"><span className="switch-thumb" /></span></Switch>
            )}
            {text && <pre data-testid="free-text" tabIndex={0} aria-label="Text to copy" className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-md bg-sunken px-3 py-2 font-sans text-xs text-muted scroll-quiet">{text}</pre>}
            <div className="flex items-center justify-between gap-3">
              <p className="text-2xs text-muted">From the calendars you’re showing. Events marked free don’t count.</p>
              <Button isDisabled={!text} onPress={() => void copy()} className="btn btn-primary shrink-0"><Copy className="size-3.5" /> Copy</Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}
