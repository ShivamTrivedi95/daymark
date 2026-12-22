import { useEffect, useState } from 'react'
import { Button, Dialog, Heading, Input, ListBox, ListBoxItem, Modal, ModalOverlay, Popover, Radio, RadioGroup, Select, SelectValue, TextField } from 'react-aria-components'
import { parseInWorker, restoreBackup } from '../data/backup'
import { db } from '../data/db'
import { change, planImport, undo } from '../data/mutations'
import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow } from '../engine/model'
import { toast } from '../state/toast'
import { EVENT_COLORS, type EventColor } from '../theme/engine'
import { ChevronRight } from './icons'

/*
  Importing a file: read it in a worker, show what's in it before anything is saved, then add it to a new
  calendar or an existing one. Events already there are skipped, so importing the same export twice is safe.
  A Daymark backup (.json) is offered as a restore instead.
*/

export type ImportSource = { name: string; text: string }

type Props = { source: ImportSource | null; calendars: CalendarRow[]; tz: string; onClose: () => void }

type State =
  | { step: 'reading' }
  | { step: 'error'; message: string }
  | { step: 'preview'; parsed: ParsedCalendar }
  | { step: 'backup' }

export default function ImportDialog({ source, calendars, tz, onClose }: Props) {
  return (
    <ModalOverlay isOpen={!!source} isDismissable onOpenChange={(v) => !v && onClose()} className="drawer-overlay fixed inset-0 z-50 grid place-items-center bg-black/30 p-3">
      <Modal className="details shadow-pop w-full max-w-md rounded-(--radius-lg) bg-raised p-5 outline-none">
        <Dialog aria-label="Import a calendar" className="outline-none">
          {source && <Body key={source.name + source.text.length} source={source} calendars={calendars} tz={tz} onClose={onClose} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

function Body({ source, calendars, tz, onClose }: { source: ImportSource; calendars: CalendarRow[]; tz: string; onClose: () => void }) {
  const isBackup = source.name.toLowerCase().endsWith('.json') || source.text.trimStart().startsWith('{')
  const [state, setState] = useState<State>(isBackup ? { step: 'backup' } : { step: 'reading' })
  const [target, setTarget] = useState<'new' | 'existing'>('new')
  const [name, setName] = useState('')
  const [color, setColor] = useState<EventColor>(() => EVENT_COLORS.find((c) => !calendars.some((x) => x.color === c)) ?? 'blue')
  const [existing, setExisting] = useState(calendars[0]?.id ?? '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (isBackup) return
    let live = true
    parseInWorker(source.text, tz).then(
      (parsed) => live && (setState({ step: 'preview', parsed }), setName(parsed.name || source.name.replace(/\.(ics|ical|ifb|icalendar)$/i, ''))),
      (e: Error) => live && setState({ step: 'error', message: e.message }),
    )
    return () => void (live = false)
  }, [source, tz, isBackup])

  if (state.step === 'reading')
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted">
        <span className="size-5 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden />
        Reading {source.name}…
      </div>
    )

  if (state.step === 'error')
    return (
      <div className="flex flex-col gap-3">
        <Heading slot="title" className="text-base font-semibold">Couldn’t read {source.name}</Heading>
        <p className="text-sm text-muted">It doesn’t look like a calendar file. Export an <b>.ics</b> file from your calendar app and try again.</p>
        <p className="rounded-md bg-sunken px-3 py-2 font-mono text-2xs text-muted">{state.message}</p>
        <div className="flex justify-end"><Button onPress={onClose} className="btn btn-primary">Close</Button></div>
      </div>
    )

  if (state.step === 'backup')
    return (
      <div className="flex flex-col gap-3">
        <Heading slot="title" className="text-base font-semibold">Restore this backup?</Heading>
        <p className="text-sm text-muted">Everything in Daymark will be replaced with the calendars and events in <b>{source.name}</b>. You can undo it straight after.</p>
        <div className="flex justify-end gap-2">
          <Button onPress={onClose} className="btn btn-ghost">Cancel</Button>
          <Button
            isDisabled={busy}
            onPress={async () => {
              setBusy(true)
              try {
                await restoreBackup(source.text)
                onClose()
              } catch (e) {
                setState({ step: 'error', message: (e as Error).message })
              }
            }}
            className="btn btn-primary"
          >
            Replace everything
          </Button>
        </div>
      </div>
    )

  const { parsed } = state
  const s = parsed.stats
  const facts = [
    `${s.events.toLocaleString()} event${s.events === 1 ? '' : 's'}`,
    s.recurring && `${s.recurring.toLocaleString()} repeating`,
    s.edits && `${s.edits.toLocaleString()} edited repeats`,
    s.allDay && `${s.allDay.toLocaleString()} all-day`,
    s.zones.length && `${s.zones.length} time zone${s.zones.length === 1 ? '' : 's'}`,
  ].filter(Boolean) as string[]

  const run = async () => {
    setBusy(true)
    const plan = await planImport(db, parsed, target === 'new' ? { name: name.trim() || 'Imported', color } : { calendarId: existing }, source.name)
    const calName = plan.calendar?.name ?? calendars.find((c) => c.id === existing)?.name ?? 'calendar'
    onClose()
    if (!plan.rows.length && !plan.calendar) return toast(`Nothing new: all ${plan.skipped} events were already in “${calName}”`)
    await change(`Imported ${plan.rows.length.toLocaleString()} events into “${calName}”`, { calendars: plan.calendar ? { put: [plan.calendar] } : undefined, events: { put: plan.rows } }, { quiet: true })
    toast(`Imported ${plan.rows.length.toLocaleString()} events into “${calName}”${plan.skipped ? `, ${plan.skipped} already there` : ''}`, { label: 'Undo', run: undo })
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Heading slot="title" className="text-base font-semibold">Import {parsed.name ? `“${parsed.name}”` : source.name}</Heading>
        <p className="mt-0.5 text-sm text-muted">From {parsed.app === 'Unknown app' ? 'a calendar file' : parsed.app}</p>
      </div>

      <ul className="flex flex-wrap gap-1.5" aria-label="What’s in the file">
        {facts.map((f) => <li key={f} className="tnum rounded-md bg-sunken px-2 py-1 text-xs font-medium">{f}</li>)}
      </ul>

      {parsed.warnings.length > 0 && (
        <details className="rounded-md bg-sunken px-3 py-2 text-xs text-muted">
          <summary className="cursor-default font-medium">{parsed.warnings.length} note{parsed.warnings.length === 1 ? '' : 's'} about this file</summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">{parsed.warnings.slice(0, 8).map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <RadioGroup aria-label="Import into" value={target} onChange={(v) => setTarget(v as 'new' | 'existing')} className="flex flex-col gap-2">
        <Radio value="new" className="radio-card">
          <span className="radio-dot" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-sm font-medium">A new calendar</span>
            {target === 'new' && (
              <span className="flex items-center gap-2">
                <TextField aria-label="Calendar name" value={name} onChange={setName} className="min-w-0 flex-1"><Input className="field w-full" /></TextField>
                <span className="flex gap-0.5" role="radiogroup" aria-label="Colour">
                  {EVENT_COLORS.slice(0, 6).map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={`grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus ${color === c ? 'bg-hover' : ''}`}>
                      <span className="size-3.5 rounded-full" style={{ background: `var(--ev-${c}-solid)`, boxShadow: color === c ? '0 0 0 2px var(--raised), 0 0 0 3.5px var(--fg)' : undefined }} />
                    </button>
                  ))}
                </span>
              </span>
            )}
          </span>
        </Radio>
        {calendars.length > 0 && (
          <Radio value="existing" className="radio-card">
            <span className="radio-dot" />
            <span className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="text-sm font-medium">An existing calendar</span>
              {target === 'existing' && (
                <Select aria-label="Calendar" selectedKey={existing} onSelectionChange={(k) => setExisting(String(k))}>
                  <Button className="field flex w-full items-center justify-between gap-2 text-left">
                    <SelectValue className="flex min-w-0 items-center gap-2 truncate" />
                    <ChevronRight className="size-3.5 rotate-90 text-muted" />
                  </Button>
                  <Popover className="menu shadow-pop min-w-(--trigger-width) rounded-lg bg-raised p-1 outline-none">
                    <ListBox items={calendars} className="outline-none">
                      {(c) => (
                        <ListBoxItem id={c.id} textValue={c.name} className="menu-item">
                          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--ev-${c.color}-solid)` }} />
                          {c.name}
                        </ListBoxItem>
                      )}
                    </ListBox>
                  </Popover>
                </Select>
              )}
            </span>
          </Radio>
        )}
      </RadioGroup>

      <p className="text-xs text-muted">Events already in the calendar are skipped, so importing the same file again is safe.</p>

      <div className="flex justify-end gap-2">
        <Button onPress={onClose} className="btn btn-ghost">Cancel</Button>
        <Button onPress={run} isDisabled={busy || !s.events} autoFocus className="btn btn-primary">
          Import {s.events.toLocaleString()} event{s.events === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  )
}
