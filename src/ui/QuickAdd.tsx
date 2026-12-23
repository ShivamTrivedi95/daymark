import { useState, type KeyboardEvent } from 'react'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'
import type { DraftInit } from './EventPanel'
import { describeRule } from './format'
import { Clock, Plus, Repeat } from './icons'
import { quickWhen, readQuick, saveQuick, type QuickContext } from './quickSave'

/* Q: one line, understood as you type. Enter saves it; Shift+Enter opens it in the full editor first. */

export default function QuickAdd({ context: c, onEdit, onClose }: { context: QuickContext; onEdit: (d: DraftInit) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const e = readQuick(text, c)
  const cal = e && c.calendars.find((x) => x.id === (e.calendarId ?? c.calendarId))

  const onKeyDown = (k: KeyboardEvent) => {
    if (k.key !== 'Enter' || !e) return
    k.preventDefault()
    onClose()
    if (k.shiftKey) onEdit({ title: e.title, allDay: e.allDay, start: e.start, end: e.end, calendarId: e.calendarId ?? c.calendarId, rrule: e.rrule })
    else void saveQuick(e, c)
  }

  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(v) => !v && onClose()} className="drawer-overlay fixed inset-0 z-50 flex justify-center bg-black/30 px-3 pt-[16vh]">
      <Modal className="details shadow-pop h-fit w-full max-w-[34rem] overflow-hidden rounded-(--radius-lg) bg-raised outline-none">
        <Dialog aria-label="Quick add" className="outline-none">
          <div className="flex items-center gap-2.5 px-4">
            <Plus className="shrink-0 text-muted" />
            <input
              autoFocus
              value={text}
              onChange={(x) => setText(x.target.value)}
              onKeyDown={onKeyDown}
              aria-label="Describe the event"
              aria-describedby="quick-result"
              autoComplete="off"
              placeholder="Lunch with Sam fri 1pm 45m #personal"
              className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle"
            />
          </div>
          <div id="quick-result" aria-live="polite" className="border-t border-line px-4 py-3">
            {e ? (
              <div className="flex gap-3">
                <span aria-hidden className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ background: `var(--ev-${cal?.color ?? 'blue'}-stripe)` }} />
                <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  <p className="truncate font-semibold">{e.title}</p>
                  <p className="tnum flex items-center gap-1.5 text-muted"><Clock className="size-3.5 shrink-0" />{quickWhen(e, c)}</p>
                  {e.rrule && <p className="flex items-center gap-1.5 text-muted"><Repeat className="size-3.5 shrink-0" />{describeRule(e.rrule)}</p>}
                  {cal && <p className="flex items-center gap-1.5 text-muted"><span aria-hidden className="mx-[3px] size-2 rounded-full" style={{ background: `var(--ev-${cal.color}-solid)` }} />{cal.name}</p>}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">{text.trim() ? 'Add a name for the event.' : 'Say what, when and for how long. “Every tue” repeats it, #name picks a calendar, and “quotes” keep words as they are.'}</p>
            )}
          </div>
          <p className="hidden items-center gap-4 bg-sunken px-4 py-2 text-2xs text-muted sm:flex"><span><kbd className="font-sans font-semibold">Enter</kbd> to add</span><span><kbd className="font-sans font-semibold">Shift Enter</kbd> for more options</span></p>
          {/* A phone keyboard's Go key works too, but a button is what people look for. */}
          <div className="flex justify-end border-t border-line p-2 sm:hidden">
            <button type="button" disabled={!e} onClick={() => e && (onClose(), void saveQuick(e, c))} className="btn btn-primary disabled:opacity-45">Add event</button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}
