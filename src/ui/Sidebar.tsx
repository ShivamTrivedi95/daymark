import { Checkbox } from 'react-aria-components'
import { db } from '../data/db'
import type { CalendarRow } from '../engine/model'
import type { PlainDate } from '../engine/time'
import { Check, Lock, Logo } from './icons'
import { MiniMonth } from './MiniMonth'

type Props = { calendars: CalendarRow[]; today: PlainDate; visible: PlainDate[]; firstDay: number; onPick: (d: PlainDate) => void; narrow?: boolean }

export function Sidebar({ calendars, today, visible, firstDay, onPick, narrow }: Props) {
  return (
    <nav aria-label="Calendars" className={`flex h-full flex-col gap-5 bg-surface pb-3 pt-3 ${narrow ? 'w-56' : 'w-64'}`}>
      <div className="flex h-8 items-center gap-2 px-4">
        <Logo />
        <span className="text-sm font-semibold tracking-tight">Daymark</span>
      </div>
      <MiniMonth today={today} visible={visible} firstDay={firstDay} onPick={onPick} />
      <section className="px-3">
        <h2 className="mb-1 px-1.5 text-2xs font-medium uppercase tracking-wide text-muted">My calendars</h2>
        <ul>
          {calendars.map((c) => (
            <li key={c.id}>
              <Checkbox
                isSelected={c.visible}
                onChange={(v) => db.calendars.update(c.id, { visible: v })}
                className="group flex h-8 items-center gap-2.5 rounded-md px-1.5 text-sm outline-none transition-colors hover:bg-hover data-focus-visible:ring-2 data-focus-visible:ring-focus"
              >
                <span
                  className="grid size-4 shrink-0 place-items-center rounded-[4px] border-[1.5px] transition-colors duration-(--dur-quick)"
                  style={{
                    borderColor: `var(--ev-${c.color}-solid)`,
                    background: c.visible ? `var(--ev-${c.color}-solid)` : 'transparent',
                    color: `var(--ev-${c.color}-on-solid)`,
                  }}
                >
                  <Check className={`size-3 transition-opacity ${c.visible ? 'opacity-100' : 'opacity-0'}`} strokeWidth={2.25} />
                </span>
                <span className={`truncate ${c.visible ? '' : 'text-muted'}`}>{c.name}</span>
              </Checkbox>
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-auto flex items-center gap-1.5 px-4 text-2xs text-muted">
        <Lock className="size-3" /> Everything stays in this browser
      </p>
    </nav>
  )
}
