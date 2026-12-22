import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Dialog, Modal, ModalOverlay, Radio, RadioGroup } from 'react-aria-components'
import { useCalendars, useOccurrences } from '../data/useCalendar'
import { Temporal } from '../lib/temporal'
import { dayBounds, days as daysFrom, isWeekend, msToDate, startOfWeek, systemZone, type PlainDate } from '../engine/time'
import { setSettings, useSettings, type ViewDays } from '../state/settings'
import { rangeTitle } from './format'
import { useLayout, useMedia, useNow } from './hooks'
import { ChevronLeft, ChevronRight, Menu } from './icons'
import { Sidebar } from './Sidebar'
import { ThemeMenu } from './ThemeMenu'
import { WeekGrid } from './WeekGrid'

export function App() {
  const s = useSettings()
  const tz = useMemo(() => systemZone(), [])
  const now = useNow()
  // useNow re-renders every minute, so a tab left open past midnight moves "today" along.
  const todayKey = msToDate(now, tz).toString()
  const today = useMemo(() => Temporal.PlainDate.from(todayKey), [todayKey])
  const [anchor, setAnchor] = useState<PlainDate>(today)
  const [direction, setDirection] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const layout = useLayout()
  const tiny = !useMedia('(width >= 22.5rem)')

  // Phones show at most three days (one on the smallest screens); everything wider can show a week.
  const maxDays: ViewDays = layout === 'phone' ? (tiny ? 1 : 3) : 7
  const view = Math.min(s.view, maxDays) as ViewDays
  const visible = useMemo(() => {
    if (view === 7) {
      const week = daysFrom(startOfWeek(anchor, s.firstDay), 7)
      return s.showWeekends ? week : week.filter((d) => !isWeekend(d))
    }
    return daysFrom(anchor, view)
  }, [anchor, view, s.firstDay, s.showWeekends])

  const from = dayBounds(visible[0], tz)[0]
  const to = dayBounds(visible[visible.length - 1], tz)[1]
  const calendars = useCalendars()
  const { occurrences } = useOccurrences(from, to, tz, calendars)

  const step = view === 7 ? 7 : view
  const go = useCallback((dir: number) => {
    setDirection(dir)
    setAnchor((a) => a.add({ days: dir * step }))
  }, [step])
  const goTo = useCallback((d: PlainDate) => {
    setDirection(Math.sign(d.since(visible[0]).days) || 0)
    setAnchor(d)
    setDrawer(false)
  }, [visible])
  const goToday = useCallback(() => goTo(today), [goTo, today])

  // Google Calendar's keys, so people's habits carry over: T, J/K or N/P, D, X, W.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable], [role=dialog]')) return
      const k = e.key.toLowerCase()
      if (k === 't') goToday()
      else if (k === 'j' || k === 'n') go(1)
      else if (k === 'k' || k === 'p') go(-1)
      else if (k === 'd') setSettings({ view: 1 })
      else if (k === 'x') setSettings({ view: 3 })
      else if (k === 'w') setSettings({ view: 7 })
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, goToday])

  const sidebar = calendars && <Sidebar calendars={calendars} today={today} visible={visible} firstDay={s.firstDay} onPick={goTo} narrow={layout === 'laptop'} />
  const showsToday = visible.some((d) => d.equals(today))
  const viewOptions: { v: ViewDays; label: string; short: string }[] = layout === 'phone'
    ? [{ v: 1, label: 'Day', short: '1' }, ...(tiny ? [] : [{ v: 3 as ViewDays, label: '3 days', short: '3' }])]
    : [{ v: 1, label: 'Day', short: 'D' }, { v: 3, label: '3 days', short: 'X' }, { v: 7, label: 'Week', short: 'W' }]

  const viewSwitch = (
    <RadioGroup aria-label="View" orientation="horizontal" value={String(view)} onChange={(v) => setSettings({ view: Number(v) as ViewDays })} className="flex rounded-md bg-sunken p-0.5">
      {viewOptions.map((o) => (
        <Radio key={o.v} value={String(o.v)} className="rounded-[5px] px-2.5 py-1 text-xs text-muted outline-none transition-colors duration-(--dur-quick) hover:text-fg data-selected:bg-raised data-selected:font-medium data-selected:text-fg data-selected:shadow-sm data-focus-visible:ring-2 data-focus-visible:ring-focus">
          {o.label}
        </Radio>
      ))}
    </RadioGroup>
  )

  return (
    <div className="flex h-full bg-bg">
      {(layout === 'desktop' || layout === 'laptop') && <aside className="shrink-0 border-r border-line">{sidebar}</aside>}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-line px-2 sm:gap-2 sm:px-3">
          {(layout === 'phone' || layout === 'tablet') && (
            <Button aria-label="Open calendars" onPress={() => setDrawer(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <Menu />
            </Button>
          )}
          <h1 className="min-w-0 truncate px-1 text-base font-semibold tracking-tight sm:text-lg" aria-live="polite">
            {rangeTitle(visible[0], visible[visible.length - 1], layout === 'phone')}
          </h1>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <Button onPress={goToday} className={`h-8 rounded-md border border-line px-2.5 text-xs font-medium transition-colors hover:bg-hover ${showsToday ? 'text-muted' : 'text-fg'}`}>
              Today
            </Button>
            <div className="flex">
              <Button aria-label={`Previous ${view === 1 ? 'day' : view === 3 ? 'three days' : 'week'}`} onPress={() => go(-1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronLeft />
              </Button>
              <Button aria-label={`Next ${view === 1 ? 'day' : view === 3 ? 'three days' : 'week'}`} onPress={() => go(1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronRight />
              </Button>
            </div>
            {layout !== 'phone' && viewSwitch}
            <ThemeMenu />
          </div>
        </header>

        {calendars && (
          <WeekGrid
            days={visible}
            today={today}
            tz={tz}
            hour12={s.hour12}
            occurrences={occurrences}
            calendars={calendars}
            workStart={s.workStart}
            workEnd={s.workEnd}
            direction={direction}
            compact={layout === 'phone'}
          />
        )}

        {layout === 'phone' && viewOptions.length > 1 && (
          <footer className="flex shrink-0 justify-center border-t border-line bg-surface px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">{viewSwitch}</footer>
        )}
      </main>

      {(layout === 'phone' || layout === 'tablet') && (
        <ModalOverlay isOpen={drawer} isDismissable onOpenChange={setDrawer} className="drawer-overlay fixed inset-0 z-50 bg-black/30">
          <Modal className="drawer h-full w-fit shadow-pop outline-none">
            <Dialog aria-label="Calendars" className="h-full outline-none">{sidebar}</Dialog>
          </Modal>
        </ModalOverlay>
      )}
    </div>
  )
}
