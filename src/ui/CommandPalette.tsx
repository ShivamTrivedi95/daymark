import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'
import { db } from '../data/db'
import { buildIndex, search, type Hit } from '../data/search'
import type { Occurrence } from '../engine/model'
import { msToDate, type PlainDate } from '../engine/time'
import { parseDateQuery } from './dateQuery'
import { fullDate, timeRange } from './format'
import { Calendar, Plus, Search } from './icons'
import { quickWhen, readQuick, saveQuick, type QuickContext } from './quickSave'

/*
  ⌘K. Every action in the app, by name, plus "go to" any date you can type ("next fri", "14 mar").
  The input keeps focus while ↑/↓ move a highlight through the list (a combobox with aria-activedescendant,
  the pattern screen readers expect); Enter runs, Esc closes. Each row shows its shortcut, so it teaches them.
  It also searches every event, and offers to create one when what you typed reads like it. "/" opens it
  with events only.
*/

export type Command = { id: string; label: string; section: string; keys?: string; run: () => void; /** For events: when it is, and its colour. */ sub?: string; dot?: string }

type Props = { commands: Command[]; mode: 'all' | 'search'; context: QuickContext; onGoTo: (d: PlainDate) => void; onReveal: (o: Occurrence) => void; onClose: () => void }

/** Matches every word of the query somewhere in the label, ignoring case and accents. */
function matches(label: string, query: string) {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const l = norm(label)
  return norm(query).split(/\s+/).filter(Boolean).every((w) => l.includes(w))
}

export default function CommandPalette({ commands, mode, context, onGoTo, onReveal, onClose }: Props) {
  const { today, tz, hour12, calendars, now } = context
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const date = parseDateQuery(query, today)

  // The event index is built once per opening, in the background, and each keystroke searches it.
  const index = useRef<ReturnType<typeof buildIndex> | null>(null)
  useEffect(() => void (index.current ??= buildIndex(db)), [])
  const [found, setFound] = useState<{ query: string; hits: Hit[] }>({ query: '', hits: [] })
  const wanted = query.trim().length > 1 ? query.trim() : ''
  useEffect(() => {
    if (!wanted) return
    let live = true
    void (index.current ??= buildIndex(db)).then((i) => search(db, i, wanted, now, tz, mode === 'search' ? 20 : 6)).then((hits) => live && setFound({ query: wanted, hits }))
    return () => void (live = false)
  }, [wanted, now, tz, mode])

  const rows = useMemo(() => {
    const cmds = mode === 'search' ? [] : commands.filter((c) => !query.trim() || matches(c.label, query) || matches(c.section, query))
    // The last results stay up while the next ones are found, so the list doesn't blink as you type.
    const events = (wanted ? found.hits : []).map(({ occurrence: o, snippet }): Command => {
      const cal = calendars.find((c) => c.id === o.calendarId)
      const day = fullDate(msToDate(o.start, tz))
      return { id: `ev-${o.key}`, label: o.title || '(No title)', section: 'Events', dot: o.color ?? cal?.color, sub: `${day}${o.allDay ? '' : ` · ${timeRange(o.start, o.end, tz, hour12)}`}${snippet ? ` · ${snippet}` : ''}`, run: () => onReveal(o) }
    })
    const quick = mode === 'all' && !date ? readQuick(query, context) : null
    return [
      ...(date ? [{ id: 'goto', label: `Go to ${fullDate(date)}`, section: 'Date', run: () => onGoTo(date) } as Command] : []),
      ...cmds,
      ...(quick?.matched && !cmds.length ? [{ id: 'quick', label: `Create “${quick.title}”`, sub: quickWhen(quick, context), section: 'New event', run: () => void saveQuick(quick, context) } as Command] : []),
      ...events,
    ]
  }, [commands, query, date, onGoTo, onReveal, found, wanted, mode, calendars, tz, hour12, context])
  const current = Math.min(active, rows.length - 1)
  const settled = !wanted || found.query === wanted

  const close = () => onClose()
  const run = (c: Command | undefined) => {
    if (!c) return
    close()
    c.run()
  }
  const move = (n: number) => {
    const next = (n + rows.length) % rows.length
    setActive(next)
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') move(current + 1)
    else if (e.key === 'ArrowUp') move(current - 1)
    else if (e.key === 'Home' && e.ctrlKey) move(0)
    else if (e.key === 'End' && e.ctrlKey) move(rows.length - 1)
    else if (e.key === 'Enter') run(rows[current])
    else return
    e.preventDefault()
  }

  let lastSection = ''
  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(v) => !v && close()} className="drawer-overlay fixed inset-0 z-50 flex justify-center bg-black/30 px-3 pt-[12vh]">
      <Modal className="details shadow-pop h-fit w-full max-w-[34rem] overflow-hidden rounded-(--radius-lg) bg-raised outline-none">
        <Dialog aria-label={mode === 'search' ? 'Search' : 'Commands'} className="outline-none">
          <div className="flex items-center gap-2.5 border-b border-line px-4">
            <Search className="shrink-0 text-muted" />
            <input
              role="combobox"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={rows.length ? `${id}-${current}` : undefined}
              aria-autocomplete="list"
              aria-label={mode === 'search' ? 'Search events' : 'Search commands and events, or type a date'}
              autoFocus
              value={query}
              onChange={(e) => (setQuery(e.target.value), setActive(0))}
              onKeyDown={onKeyDown}
              placeholder={mode === 'search' ? 'Search titles, places, notes and guests…' : 'A command, an event, or a date like “next fri”…'}
              className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle"
            />
            <kbd className="rounded border border-line px-1.5 text-2xs text-muted">Esc</kbd>
          </div>
          <div ref={list} id={`${id}-list`} role="listbox" aria-label="Commands" className="max-h-[min(24rem,60vh)] overflow-y-auto p-1.5 scroll-quiet">
            {rows.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">{!query.trim() ? 'Every event in every calendar, past and future.' : !settled ? 'Searching…' : `Nothing matches “${query}”.`}</p>}
            {rows.map((c, i) => {
              const header = c.section !== lastSection && c.section !== 'Date'
              lastSection = c.section
              return (
                <div key={c.id} className="contents">
                  {header && <div role="presentation" className={`px-2 pb-1 text-2xs font-medium uppercase tracking-wide text-muted ${i ? 'pt-3' : 'pt-1.5'}`}>{c.section}</div>}
                  <div
                    id={`${id}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={i === current}
                    onPointerMove={() => i !== current && setActive(i)}
                    onClick={() => run(c)}
                    className={`menu-item ${i === current ? 'bg-hover' : ''}`}
                  >
                    {c.id === 'goto' && <Calendar className="shrink-0 text-muted" />}
                    {c.id === 'quick' && <Plus className="shrink-0 text-muted" />}
                    {c.dot && <span aria-hidden className="mx-1 size-2 shrink-0 rounded-full" style={{ background: `var(--ev-${c.dot}-solid)` }} />}
                    {c.sub ? (
                      <span className="flex min-w-0 flex-1 flex-col py-0.5">
                        <span className="truncate font-medium">{c.label}<span className="sr-only">, </span></span>
                        <span className="tnum truncate text-2xs text-muted">{c.sub}</span>
                      </span>
                    ) : <span className="flex-1 truncate">{c.label}</span>}
                    {c.keys && <Keys keys={c.keys} />}
                    {c.id === 'goto' && <kbd className="text-2xs text-muted">↵</kbd>}
                  </div>
                </div>
              )
            })}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

export function Keys({ keys }: { keys: string }) {
  return (
    <span className="flex shrink-0 gap-0.5" aria-label={`Shortcut: ${keys}`}>
      {keys.split(' ').map((k) => (
        <kbd key={k} className="min-w-5 rounded border border-line bg-surface px-1 text-center font-sans text-2xs text-muted">{k}</kbd>
      ))}
    </span>
  )
}
