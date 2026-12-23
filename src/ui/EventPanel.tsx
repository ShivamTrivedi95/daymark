import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Button, Dialog, Heading, Modal, ModalOverlay, Popover } from 'react-aria-components'
import { MenuButton, Menus } from './MenuButton'
import { db } from '../data/db'
import { deleteOccurrence, duplicateOccurrence, type Scope } from '../data/mutations'
import { isOwn, type CalendarRow, type DraftInit, type EventRow, type Occurrence } from '../engine/model'
import { msToDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { describeRule, fullDate, reminderLabel, timeRange, zoneCity } from './format'
import { Bell, Close, Copy, Pencil, Pin, Repeat, Trash, Video } from './icons'

/*
  One panel for an event: what it is (click), and how to change it (Edit, double-click, or a new event).
  On larger screens it opens beside the event; on phones it rises from the bottom edge.
  The editor itself is loaded on first use, and fetched while the browser is idle before that.
*/

const loadEditor = () => import('./EventEditor')
const EventEditor = lazy(loadEditor)
if (typeof window !== 'undefined') (window.requestIdleCallback ?? setTimeout)(() => void loadEditor())

export type { DraftInit }
export type PanelState = { kind: 'view'; occurrence: Occurrence } | { kind: 'edit'; occurrence?: Occurrence; init?: DraftInit }

type Props = {
  state: PanelState | null
  anchor: RefObject<Element | null>
  calendars: CalendarRow[]
  tz: string
  hour12: boolean
  firstDay: number
  sheet: boolean
  /** On a folding screen: details stay open on the second half, beside a calendar you can still use. */
  dock: boolean
  onChange: (s: PanelState | null) => void
  /** Live position of a new event while its times are being edited, so the grid can draw it. */
  onDraft: (d: DraftInit | null) => void
}

function whenText(o: Occurrence, tz: string, hour12: boolean) {
  if (o.allDay) {
    const s = Temporal.PlainDate.from(o.startDate!)
    const e = Temporal.PlainDate.from(o.endDate!).subtract({ days: 1 })
    return s.equals(e) ? `${fullDate(s)} · All day` : `${fullDate(s)} – ${fullDate(e)}`
  }
  const s = msToDate(o.start, tz)
  const e = msToDate(o.end - 1, tz)
  return s.equals(e) ? `${fullDate(s)} · ${timeRange(o.start, o.end, tz, hour12)}` : `${fullDate(s)} – ${fullDate(e)} · ${timeRange(o.start, o.end, tz, hour12)}`
}

const toolButton = 'grid size-8 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus'

function Tool({ label, keys, onPress, children }: { label: string; keys?: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Button aria-label={label} aria-keyshortcuts={keys} data-tip={keys ? `${label}  ${keys}` : label} onPress={onPress} className={toolButton}>{children}</Button>
  )
}

function View({ o, row, calendar, tz, hour12, onEdit, onClose }: { o: Occurrence; row: EventRow | undefined; calendar?: CalendarRow; tz: string; hour12: boolean; onEdit: () => void; onClose: () => void }) {
  const color = o.color ?? calendar?.color ?? 'blue'
  const otherZone = row?.tz && row.tz !== tz && !o.allDay ? row.tz : null
  const locked = !!calendar?.link
  const partOfSeries = o.recurring || !!row?.recurrenceId
  const remove = (scope: Scope) => (onClose(), void deleteOccurrence(o, tz, scope))

  // Listen on the whole panel: when it opens, focus sits on the dialog itself, outside this element.
  const ref = useRef<HTMLDivElement>(null)
  const keys = useRef({ onEdit, remove, partOfSeries, locked })
  useLayoutEffect(() => void (keys.current = { onEdit, remove, partOfSeries, locked }))
  useEffect(() => {
    const dialog = ref.current?.closest<HTMLElement>('[role=dialog]')
    if (!dialog) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, [role=menu]')) return
      const k = keys.current
      if (k.locked) return
      if (e.key === 'e') k.onEdit()
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !k.partOfSeries) k.remove('this')
      else return
      e.preventDefault()
    }
    dialog.addEventListener('keydown', onKeyDown)
    return () => dialog.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="-mr-1.5 -mt-1.5 flex items-center justify-end gap-0.5">
        {!locked && <Tool label="Edit" keys="E" onPress={onEdit}><Pencil /></Tool>}
        <Tool label={locked ? 'Copy to my calendar' : 'Duplicate'} onPress={() => (onClose(), void duplicateOccurrence(o, tz))}><Copy /></Tool>
        {locked ? null : partOfSeries ? (
          <MenuButton label="Delete" className={toolButton} menu={(close) => (
            <Menus kind="list" label="Delete" close={close} onAction={(k) => remove(k as Scope)} items={[{ id: 'this', label: 'Delete this event' }, ...(o.recurring ? [{ id: 'following', label: 'Delete this and later events' }] : []), { id: 'all', label: 'Delete all events in the series', danger: true }]} />
          )}>
            <Trash />
          </MenuButton>
        ) : (
          <Tool label="Delete" keys="Del" onPress={() => remove('this')}><Trash /></Tool>
        )}
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <Tool label="Close" keys="Esc" onPress={onClose}><Close /></Tool>
      </div>

      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-[4px]" style={{ background: `var(--ev-${color}-solid)` }} />
        <div className="min-w-0 flex-1">
          <Heading slot="title" className="text-lg font-semibold leading-snug text-balance break-words">
            {o.title || <span className="text-muted">(No title)</span>}
          </Heading>
          <p className="tnum mt-0.5 text-sm text-muted">{whenText(o, tz, hour12)}</p>
          {otherZone && (
            <p className="tnum text-xs text-muted">
              {timeRange(o.start, o.end, otherZone, hour12)} in {zoneCity(otherZone)}
            </p>
          )}
        </div>
      </div>

      <dl className="flex flex-col gap-2 pl-6 text-sm">
        {row?.rrule && (
          <div className="flex items-center gap-2"><dt className="sr-only">Repeats</dt><Repeat className="shrink-0 text-muted" /><dd>{describeRule(row.rrule)}</dd></div>
        )}
        {o.location && (
          <div className="flex items-start gap-2"><dt className="sr-only">Location</dt><Pin className="mt-0.5 shrink-0 text-muted" /><dd className="min-w-0 break-words">{o.location}</dd></div>
        )}
        {calendar && (
          <div className="flex items-center gap-2">
            <dt className="sr-only">Calendar</dt>
            <span aria-hidden className="grid size-4 shrink-0 place-items-center"><span className="size-2 rounded-full" style={{ background: `var(--ev-${calendar.color}-solid)` }} /></span>
            <dd>
              {calendar.name}
              {locked && <span className="ml-2 whitespace-nowrap rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium text-muted">Followed, read-only</span>}
              {o.status === 'tentative' && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium text-muted">Tentative</span>}
              {!o.busy && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium text-muted">Free</span>}
            </dd>
          </div>
        )}
        {row?.reminders?.length ? (
          <div className="flex items-center gap-2 text-muted"><dt className="sr-only">Reminders</dt><Bell className="shrink-0" /><dd className="tnum">{row.reminders.map((m) => reminderLabel(m, o.allDay, hour12)).join(', ')}</dd></div>
        ) : null}
      </dl>

      {row?.notes && <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words rounded-md bg-sunken px-3 py-2 text-sm text-muted scroll-quiet">{row.notes}</p>}

      {row?.url && /^https?:/i.test(row.url) && (
        <a href={row.url} target="_blank" rel="noreferrer noopener" className="ml-6 inline-flex h-8 w-fit items-center gap-2 rounded-md bg-accent px-3 text-sm font-medium text-accent-fg transition-[filter] hover:brightness-110">
          <Video /> {/meet\.google|zoom\.us|teams\.|whereby|jit\.si|webex/.test(row.url) ? 'Join call' : 'Open link'}
        </a>
      )}
    </div>
  )
}

/** Pulling the sheet down by its handle closes it; letting go early drops it back. */
function pullDown(e: React.PointerEvent<HTMLElement>, close: () => void) {
  const grab = e.currentTarget
  const sheet = grab.closest<HTMLElement>('.sheet')!
  const from = e.clientY
  let dy = 0
  grab.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => (sheet.style.translate = `0 ${(dy = Math.max(0, ev.clientY - from))}px`)
  const up = (ev: PointerEvent) => {
    grab.removeEventListener('pointermove', move)
    if (ev.type === 'pointerup' && dy > 90) return close()
    sheet.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    sheet.style.translate = ''
  }
  grab.addEventListener('pointermove', move)
  grab.addEventListener('pointerup', up, { once: true })
  grab.addEventListener('pointercancel', up, { once: true })
}

export function EventPanel({ state, anchor, calendars, tz, hour12, firstDay, sheet, dock, onChange, onDraft }: Props) {
  // What was open stays drawn while it animates out, so it doesn't empty on the way. Each opening starts a fresh form.
  const [last, setLast] = useState({ state, id: 0 })
  if (state && state !== last.state) setLast({ state, id: last.id + 1 })
  const shown = state ?? last.state
  const o = shown?.occurrence
  const row = useLiveQuery(() => (o ? db.events.get(o.eventId) : undefined), [o?.eventId])
  const calendar = calendars.find((c) => c.id === o?.calendarId)
  const close = () => (onChange(null), onDraft(null))
  const onOpenChange = (v: boolean) => !v && close()
  const editing = shown?.kind === 'edit'
  // Editing usually starts from the details, which are gone by the time it ends, so focus goes back to the event itself.
  useEffect(() => {
    if (state) return
    const id = setTimeout(() => document.activeElement === document.body && (anchor.current as HTMLElement | null)?.focus({ preventScroll: true }), 300)
    return () => clearTimeout(id)
  }, [state, anchor])
  const label = editing ? (o ? `Edit ${o.title || 'event'}` : 'New event') : (o?.title ?? 'Event')

  const body = !shown ? null : shown.kind === 'view' ? (
    <View o={shown.occurrence} row={row} calendar={calendar} tz={tz} hour12={hour12} onEdit={() => onChange({ kind: 'edit', occurrence: shown.occurrence })} onClose={close} />
  ) : (
    <Suspense fallback={<div className="h-[28rem]" />}>
      <EventEditor key={last.id} occurrence={shown.occurrence} init={shown.init} calendars={calendars.filter(isOwn)} tz={tz} hour12={hour12} firstDay={firstDay} onDone={close} onDraft={onDraft} />
    </Suspense>
  )

  if (dock)
    return state && (
      <div className="fold-pane" onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && (close(), (anchor.current as HTMLElement | null)?.focus?.())}>
        <Dialog key={`${o?.key}${editing}`} aria-label={label} className="p-4 outline-none">{body}</Dialog>
      </div>
    )

  if (sheet)
    return (
      <ModalOverlay isOpen={!!state} isDismissable onOpenChange={onOpenChange} className="drawer-overlay fixed inset-0 z-50 flex items-end bg-black/30">
        <Modal className="sheet max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-raised px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-pop outline-none scroll-quiet">
          <div aria-hidden onPointerDown={(e) => pullDown(e, close)} className="-mx-4 -mt-2 grid h-7 touch-none place-items-center"><span className="h-1 w-9 rounded-full bg-line-strong" /></div>
          <Dialog aria-label={label} className="outline-none">{body}</Dialog>
        </Modal>
      </ModalOverlay>
    )

  // Editing and new events open in the middle: the form is tall, and beside an event low in the day it ran off the screen.
  if (editing)
    return (
      <ModalOverlay isOpen={!!state} isDismissable onOpenChange={onOpenChange} className="drawer-overlay fixed inset-0 z-50 grid place-items-center bg-black/30 p-3">
        <Modal className="details shadow-pop max-h-[calc(100dvh-1.5rem)] w-full max-w-[27rem] overflow-y-auto rounded-(--radius-lg) bg-raised p-5 outline-none scroll-quiet">
          <Dialog aria-label={label} className="outline-none">{body}</Dialog>
        </Modal>
      </ModalOverlay>
    )

  return (
    <Popover
      triggerRef={anchor}
      isOpen={!!state}
      onOpenChange={onOpenChange}
      placement="end top"
      offset={8}
      // Clicking another event while one is open should open that one, not just close this one.
      shouldCloseOnInteractOutside={(el) => !el.closest('.ev, [data-allday], [data-month-item], [data-agenda-item]')}
      className="details shadow-pop w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-(--radius-lg) bg-raised p-4 outline-none scroll-quiet"
    >
      <Dialog aria-label={label} className="outline-none">{body}</Dialog>
    </Popover>
  )
}
