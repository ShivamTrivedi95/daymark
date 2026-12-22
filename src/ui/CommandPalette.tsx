import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'
import type { PlainDate } from '../engine/time'
import { parseDateQuery } from './dateQuery'
import { fullDate } from './format'
import { Calendar, Search } from './icons'

/*
  ⌘K. Every action in the app, by name, plus "go to" any date you can type ("next fri", "14 mar").
  The input keeps focus while ↑/↓ move a highlight through the list (a combobox with aria-activedescendant,
  the pattern screen readers expect); Enter runs, Esc closes. Each row shows its shortcut, so it teaches them.
*/

export type Command = { id: string; label: string; section: string; keys?: string; run: () => void }

type Props = { open: boolean; commands: Command[]; today: PlainDate; onGoTo: (d: PlainDate) => void; onClose: () => void }

/** Matches every word of the query somewhere in the label, ignoring case and accents. */
function matches(label: string, query: string) {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const l = norm(label)
  return norm(query).split(/\s+/).filter(Boolean).every((w) => l.includes(w))
}

export default function CommandPalette({ open, commands, today, onGoTo, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const date = parseDateQuery(query, today)

  const rows = useMemo(() => {
    const found = commands.filter((c) => !query.trim() || matches(c.label, query) || matches(c.section, query))
    return [...(date ? [{ id: 'goto', label: `Go to ${fullDate(date)}`, section: 'Date', run: () => onGoTo(date) } as Command] : []), ...found]
  }, [commands, query, date, onGoTo])
  const current = Math.min(active, rows.length - 1)

  const close = () => (onClose(), setQuery(''), setActive(0))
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
    <ModalOverlay isOpen={open} isDismissable onOpenChange={(v) => !v && close()} className="drawer-overlay fixed inset-0 z-50 flex justify-center bg-black/30 px-3 pt-[12vh]">
      <Modal className="details shadow-pop h-fit w-full max-w-[34rem] overflow-hidden rounded-(--radius-lg) bg-raised outline-none">
        <Dialog aria-label="Commands" className="outline-none">
          <div className="flex items-center gap-2.5 border-b border-line px-4">
            <Search className="shrink-0 text-muted" />
            <input
              role="combobox"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={rows.length ? `${id}-${current}` : undefined}
              aria-autocomplete="list"
              aria-label="Search commands, or type a date"
              autoFocus
              value={query}
              onChange={(e) => (setQuery(e.target.value), setActive(0))}
              onKeyDown={onKeyDown}
              placeholder="Type a command, or a date like “next fri”…"
              className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle"
            />
            <kbd className="rounded border border-line px-1.5 text-2xs text-muted">Esc</kbd>
          </div>
          <div ref={list} id={`${id}-list`} role="listbox" aria-label="Commands" className="max-h-[min(24rem,60vh)] overflow-y-auto p-1.5 scroll-quiet">
            {rows.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No command matches “{query}”.</p>}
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
                    <span className="flex-1 truncate">{c.label}</span>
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
