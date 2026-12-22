import { useState } from 'react'
import { Button } from 'react-aria-components'
import { days, startOfWeek, type PlainDate } from '../engine/time'
import { monthYear, weekday, fullDate } from './format'
import { ChevronLeft, ChevronRight } from './icons'

/*
  The small month in the sidebar. The visible days are shown as one soft band, so you can see
  where you are in the month at a glance. Clicking a day jumps there.
*/
export function MiniMonth({ today, visible, firstDay, onPick }: { today: PlainDate; visible: PlainDate[]; firstDay: number; onPick: (d: PlainDate) => void }) {
  const [shown, setShown] = useState(() => visible[0].with({ day: 1 }))
  const [lastFirst, setLastFirst] = useState(visible[0].toString())
  // Follow the main view when it moves into another month.
  if (lastFirst !== visible[0].toString()) {
    setLastFirst(visible[0].toString())
    const m = visible[Math.floor(visible.length / 2)].with({ day: 1 })
    if (!m.equals(shown)) setShown(m)
  }
  const grid = days(startOfWeek(shown, firstDay), 42)
  const first = visible[0]
  const last = visible[visible.length - 1]
  const inView = (d: PlainDate) => d.since(first).days >= 0 && last.since(d).days >= 0

  return (
    <div className="select-none px-3">
      <div className="mb-1 flex items-center justify-between pl-1.5">
        <span className="text-sm font-semibold">{monthYear(shown)}</span>
        <div className="flex">
          <Button aria-label="Previous month" onPress={() => setShown(shown.subtract({ months: 1 }))} className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
            <ChevronLeft />
          </Button>
          <Button aria-label="Next month" onPress={() => setShown(shown.add({ months: 1 }))} className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center" role="group" aria-label={monthYear(shown)}>
        {grid.slice(0, 7).map((d) => (
          <span key={d.dayOfWeek} className="pb-1 text-2xs font-medium text-subtle" aria-hidden>
            {weekday(d, 'narrow')}
          </span>
        ))}
        {grid.map((d, i) => {
          const isToday = d.equals(today)
          const other = d.month !== shown.month
          const band = inView(d)
          const bandStart = band && (d.equals(first) || i % 7 === 0)
          const bandEnd = band && (d.equals(last) || i % 7 === 6)
          return (
            <div key={d.toString()} className={`py-[1px] ${band ? 'bg-accent-soft' : ''} ${bandStart ? 'rounded-l-md' : ''} ${bandEnd ? 'rounded-r-md' : ''}`}>
              <button
                type="button"
                aria-label={fullDate(d)}
                aria-current={isToday ? 'date' : undefined}
                onClick={() => onPick(d)}
                className={`tnum mx-auto grid size-7 place-items-center rounded-md text-xs transition-colors duration-(--dur-quick) ${
                  isToday ? 'bg-accent font-semibold text-accent-fg' : other ? 'text-subtle hover:bg-hover' : 'text-fg hover:bg-hover'
                }`}
              >
                {d.day}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
