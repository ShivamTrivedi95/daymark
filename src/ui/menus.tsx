import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { CalendarRow } from '../engine/model'
import { linkMessage } from '../data/subscribe'
import { EVENT_COLORS, type EventColor } from '../theme/engine'

/*
  The "⋯" menus. A small menu of our own rather than React Aria's: theirs is excellent but shares a module
  with every popover, so using it would put its whole selection engine on the first load (about 15 KB).
  This one does what a menu must: role="menu", arrow keys, Home and End, type-to-jump, Enter or Space to
  choose, and focus starts on the first item. Esc and focus return come from the popover around it.
*/

export type MenuItemSpec = { id: string; label: string; hint?: string; danger?: boolean; separatorBefore?: boolean }

/** How a followed calendar is doing, in a few words. */
function linkStatus(c: CalendarRow) {
  const { checkedAt, error } = c.link!
  if (error) return linkMessage(error)
  const min = Math.round((Date.now() - checkedAt) / 60_000)
  return `Up to date, checked ${min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} hr ago` : `${Math.round(min / 1440)} days ago`}`
}

export type MenusProps =
  | { kind: 'list'; label: string; items: MenuItemSpec[]; onAction: (id: string) => void; close: () => void }
  | { kind: 'calendar'; calendar: CalendarRow; onAction: (id: string) => void; onColor: (c: EventColor) => void; close: () => void }

function MenuList({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.querySelector<HTMLElement>('[role^=menuitem]')?.focus(), [])
  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...ref.current!.querySelectorAll<HTMLElement>('[role^=menuitem]')]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => (e.preventDefault(), items[(n + items.length) % items.length]?.focus())
    if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && items[i]?.role === 'menuitemradio')) go(i + 1)
    else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && items[i]?.role === 'menuitemradio')) go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(items.length - 1)
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase()
      const next = [...items.slice(i + 1), ...items.slice(0, i + 1)].find((el) => el.textContent?.trim().toLowerCase().startsWith(k))
      if (!next) return
      e.preventDefault()
      next.focus()
    } else if (e.key === 'Tab') e.preventDefault()
  }
  return (
    <div ref={ref} role="menu" aria-label={label} onKeyDown={onKeyDown} className="flex flex-col outline-none">
      {children}
    </div>
  )
}

const Item = ({ label, hint, danger, onPress, children }: { label: string; hint?: string; danger?: boolean; onPress: () => void; children?: ReactNode }) => (
  <button type="button" role="menuitem" tabIndex={-1} onClick={onPress} className={`menu-item w-full text-left focus:bg-hover hover:bg-hover ${danger ? 'text-danger' : ''}`}>
    <span className="flex-1">{label}</span>
    {children}
    {hint && <kbd className="font-sans text-2xs text-muted">{hint}</kbd>}
  </button>
)

const Rule = () => <div role="separator" className="my-1 h-px bg-line" />

export default function Menus(p: MenusProps) {
  const act = (id: string) => (p.close(), p.onAction(id))
  if (p.kind === 'list')
    return (
      <MenuList label={p.label}>
        {p.items.map((it) => (
          <div key={it.id} className="contents">
            {it.separatorBefore && <Rule />}
            <Item label={it.label} hint={it.hint} danger={it.danger} onPress={() => act(it.id)} />
          </div>
        ))}
      </MenuList>
    )

  const c = p.calendar
  return (
    <MenuList label={`${c.name} options`}>
      {c.link && <p className="max-w-56 px-2 pb-1.5 pt-1 text-xs text-muted">{linkStatus(c)}</p>}
      {c.link && <Item label="Check for changes" onPress={() => act('refresh')} />}
      <Item label="Show only this" hint="Alt click" onPress={() => act('solo')} />
      <Item label="Rename" onPress={() => act('rename')} />
      <Item label="Export as .ics" onPress={() => act('export')} />
      <Rule />
      <div role="group" aria-label="Colour" className="grid grid-cols-6 gap-1 px-1 py-1">
        {EVENT_COLORS.map((col) => (
          <button
            key={col}
            type="button"
            role="menuitemradio"
            aria-checked={col === c.color}
            aria-label={col}
            tabIndex={-1}
            onClick={() => (p.close(), p.onColor(col))}
            className="swatch hover:bg-hover focus:bg-hover"
          >
            <span className="size-4 rounded-full" style={{ background: `var(--ev-${col}-solid)`, boxShadow: col === c.color ? '0 0 0 2px var(--raised), 0 0 0 3.5px var(--fg)' : undefined }} />
          </button>
        ))}
      </div>
      <Rule />
      {c.link && <Item label="Copy the link" onPress={() => act('copy')} />}
      {c.link && <Item label="Keep as my own copy" onPress={() => act('keep')} />}
      <Item label={c.link ? 'Stop following' : 'Delete calendar'} danger onPress={() => act('delete')} />
    </MenuList>
  )
}
