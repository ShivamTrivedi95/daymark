import { useLiveQuery } from 'dexie-react-hooks'
import type { RefObject } from 'react'
import { Button, Dialog, Heading, Modal, ModalOverlay, Popover } from 'react-aria-components'
import { db } from '../data/db'
import type { CalendarRow, EventRow, Occurrence } from '../engine/model'
import { msToDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { describeRule, fullDate, timeRange } from './format'
import { Pin, Repeat, Video } from './icons'

/*
  Read-only details for the event you clicked. Editing comes in phase 1; this is the panel it will grow from.
  On larger screens it opens beside the event; on phones it rises from the bottom edge.
*/

type Props = {
  occurrence: Occurrence | null
  trigger: RefObject<HTMLElement | null>
  calendars: CalendarRow[]
  tz: string
  hour12: boolean
  sheet: boolean
  onClose: () => void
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

function Body({ o, row, calendar, tz, hour12, close }: { o: Occurrence; row: EventRow | undefined; calendar?: CalendarRow; tz: string; hour12: boolean; close: () => void }) {
  const color = o.color ?? calendar?.color ?? 'blue'
  const otherZone = row?.tz && row.tz !== tz && !o.allDay ? row.tz : null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-[4px]" style={{ background: `var(--ev-${color}-solid)` }} />
        <div className="min-w-0 flex-1">
          <Heading slot="title" className="text-lg font-semibold leading-snug text-balance">
            {o.title}
          </Heading>
          <p className="tnum mt-0.5 text-sm text-muted">{whenText(o, tz, hour12)}</p>
          {otherZone && (
            <p className="tnum text-xs text-muted">
              {timeRange(o.start, o.end, otherZone, hour12)} in {otherZone.split('/').pop()!.replace(/_/g, ' ')}
            </p>
          )}
        </div>
        <Button aria-label="Close" onPress={close} className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>
        </Button>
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
              {o.status === 'tentative' && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium text-muted">Tentative</span>}
              {!o.busy && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium text-muted">Free</span>}
            </dd>
          </div>
        )}
        {row?.reminders?.length ? (
          <div className="flex items-center gap-2 text-muted"><dt className="sr-only">Reminders</dt><span aria-hidden className="w-4 text-center">⏰</span><dd>{row.reminders.map((m) => (m === 0 ? 'At start' : m < 60 ? `${m} min before` : `${m / 60} h before`)).join(', ')}</dd></div>
        ) : null}
      </dl>

      {row?.notes && <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words rounded-md bg-sunken px-3 py-2 text-sm text-muted scroll-quiet">{row.notes}</p>}

      {row?.url && (
        <a href={row.url} target="_blank" rel="noreferrer noopener" className="ml-6 inline-flex h-8 w-fit items-center gap-2 rounded-md bg-accent px-3 text-sm font-medium text-accent-fg transition-[filter] hover:brightness-110">
          <Video /> {/meet\.google|zoom\.us|teams\.|whereby|jit\.si|webex/.test(row.url) ? 'Join call' : 'Open link'}
        </a>
      )}
    </div>
  )
}

export function EventDetails({ occurrence: o, trigger, calendars, tz, hour12, sheet, onClose }: Props) {
  const row = useLiveQuery(() => (o ? db.events.get(o.eventId) : undefined), [o?.eventId])
  const calendar = calendars.find((c) => c.id === o?.calendarId)
  const open = !!o
  const onOpenChange = (v: boolean) => !v && onClose()
  const body = o && <Body o={o} row={row} calendar={calendar} tz={tz} hour12={hour12} close={onClose} />

  if (sheet)
    return (
      <ModalOverlay isOpen={open} isDismissable onOpenChange={onOpenChange} className="drawer-overlay fixed inset-0 z-50 flex items-end bg-black/30">
        <Modal className="sheet w-full rounded-t-2xl bg-raised px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-pop outline-none">
          <div aria-hidden className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" />
          <Dialog aria-label={o?.title ?? 'Event'} className="outline-none">{body}</Dialog>
        </Modal>
      </ModalOverlay>
    )

  return (
    <Popover triggerRef={trigger} isOpen={open} onOpenChange={onOpenChange} placement="end top" offset={8} className="details shadow-pop w-[22rem] max-w-[calc(100vw-1.5rem)] rounded-(--radius-lg) bg-raised p-4 outline-none">
      <Dialog aria-label={o?.title ?? 'Event'} className="outline-none">{body}</Dialog>
    </Popover>
  )
}
