import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, Modal, ModalOverlay, Radio, RadioGroup } from 'react-aria-components'
import { downloadBackup, exportCalendars } from '../data/backup'
import { addCalendar, redo, undo } from '../data/mutations'
import { useCalendars, useOccurrences } from '../data/useCalendar'
import { dayBounds, days as daysFrom, isWeekend, msToDate, startOfWeek, systemZone, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { getSettings, setSettings, useSettings, type View, type ViewDays } from '../state/settings'
import type { Command } from './CommandPalette'
import { EventPanel, type DraftInit, type PanelState } from './EventPanel'
import { monthYear, rangeTitle } from './format'
import { useLayout, useMedia, useNow } from './hooks'
import { ChevronLeft, ChevronRight, Command as CommandIcon, Menu, Plus } from './icons'
import type { ImportSource } from './ImportDialog'
import { MonthGrid } from './MonthGrid'
import { Sidebar } from './Sidebar'
import { ThemeMenu } from './ThemeMenu'
import { Toasts } from './Toasts'
import { WeekGrid } from './WeekGrid'
import type { Occurrence } from '../engine/model'

// Opened rarely, so loaded when first needed (and fetched in idle time before that).
const loadPalette = () => import('./CommandPalette')
const loadImport = () => import('./ImportDialog')
const CommandPalette = lazy(loadPalette)
const ImportDialog = lazy(loadImport)
const ShortcutsDialog = lazy(() => import('./ShortcutsDialog'))
if (typeof window !== 'undefined') (window.requestIdleCallback ?? setTimeout)(() => (void loadPalette(), void loadImport()))

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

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
  const phone = layout === 'phone'

  // Phones show at most three days (one on the smallest screens) or the month; wider screens anything.
  const maxDays: ViewDays = phone ? (tiny ? 1 : 3) : 7
  const view: View = s.view === 'month' ? 'month' : (Math.min(s.view, maxDays) as ViewDays)
  const month = anchor.with({ day: 1 })
  const weeks = useMemo(() => {
    if (view !== 'month') return []
    const start = startOfWeek(month, s.firstDay)
    const count = Math.ceil((start.until(month).days + month.daysInMonth) / 7)
    return Array.from({ length: count }, (_, w) => daysFrom(start.add({ days: w * 7 }), 7))
  }, [view, month, s.firstDay])
  const visible = useMemo(() => {
    if (view === 'month') return weeks.flat()
    if (view === 7) {
      const week = daysFrom(startOfWeek(anchor, s.firstDay), 7)
      return s.showWeekends ? week : week.filter((d) => !isWeekend(d))
    }
    return daysFrom(anchor, view)
  }, [anchor, view, weeks, s.firstDay, s.showWeekends])

  const from = dayBounds(visible[0], tz)[0]
  const to = dayBounds(visible[visible.length - 1], tz)[1]
  const calendars = useCalendars()
  const { occurrences } = useOccurrences(from, to, tz, calendars)

  const go = useCallback((dir: number) => {
    setDirection(dir)
    setAnchor((a) => (view === 'month' ? a.with({ day: 1 }).add({ months: dir }) : a.add({ days: dir * view })))
  }, [view])
  const goTo = useCallback((d: PlainDate) => {
    setDirection(Math.sign(d.since(visible[0]).days) || 0)
    setAnchor(d)
    setDrawer(false)
  }, [visible])
  const goToday = useCallback(() => goTo(today), [goTo, today])
  const openDay = useCallback((d: PlainDate) => (setSettings({ view: 1 }), goTo(d)), [goTo])

  /* ---- The event panel: details on click, the editor for edits and new events. */
  const [panel, setPanelState] = useState<PanelState | null>(null)
  const [draft, setDraft] = useState<DraftInit | null>(null)
  const panelAnchor = useRef<Element | null>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const panelOpen = useRef(false)
  const closedAt = useRef(0)
  const setPanel = useCallback((st: PanelState | null) => {
    if (!st) closedAt.current = performance.now()
    panelOpen.current = !!st
    setPanelState(st)
  }, [])
  const onOpen = useCallback((o: Occurrence, el: HTMLElement) => ((panelAnchor.current = el), setDraft(null), setPanel({ kind: 'view', occurrence: o })), [setPanel])
  const onEdit = useCallback((o: Occurrence, el: HTMLElement) => ((panelAnchor.current = el), setDraft(null), setPanel({ kind: 'edit', occurrence: o })), [setPanel])
  const onCreate = useCallback((init: DraftInit, tap?: boolean, el?: HTMLElement) => {
    // The first click outside an open panel closes it, like every popover; it doesn't also start a new event.
    if (tap && (panelOpen.current || performance.now() - closedAt.current < 350)) return setPanel(null)
    panelAnchor.current = el ?? newButton.current
    setDraft(init)
    setPanel({ kind: 'edit', init })
  }, [setPanel])
  const draftRef = useCallback((el: HTMLElement | null) => void (el && (panelAnchor.current = el)), [])
  const newEvent = useCallback(() => {
    // The next half hour today, or 9 AM on the first day shown when today isn't on screen.
    const shown = visible.some((d) => d.equals(today)) || view === 'month' ? today : visible[0]
    const start = shown.equals(today) ? Math.ceil((now + 60_000) / 1_800_000) * 1_800_000 : dayBounds(shown, tz)[0] + 9 * 3_600_000
    onCreate({ allDay: false, start, end: start + 3_600_000 })
  }, [visible, today, view, now, tz, onCreate])

  /* ---- Import: pick a file, drop one anywhere, or paste .ics text. */
  const [importing, setImporting] = useState<ImportSource | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const openFile = useCallback(() => fileInput.current?.click(), [])
  const readFile = (file: File) => void file.text().then((text) => setImporting({ name: file.name, text }))
  const [dropping, setDropping] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const enter = (e: DragEvent) => hasFiles(e) && (depth++, setDropping(true))
    const leave = (e: DragEvent) => hasFiles(e) && --depth <= 0 && ((depth = 0), setDropping(false))
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDropping(false)
      const f = e.dataTransfer!.files[0]
      if (f) readFile(f)
    }
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (!/BEGIN:VCALENDAR/i.test(text)) return
      e.preventDefault()
      setImporting({ name: 'Pasted calendar', text })
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [])

  /* ---- ⌘K and ? */
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)
  const setView = (v: View) => setSettings({ view: v })
  const cycleMode = () => setSettings({ mode: getSettings().mode === 'dark' ? 'light' : 'dark' })
  const commands: Command[] = [
    { id: 'new', label: 'New event', section: 'Events', keys: 'C', run: newEvent },
    { id: 'undo', label: 'Undo', section: 'Events', keys: 'Z', run: () => void undo() },
    { id: 'redo', label: 'Redo', section: 'Events', keys: 'Shift Z', run: () => void redo() },
    { id: 'today', label: 'Go to today', section: 'Go to', keys: 'T', run: goToday },
    { id: 'next', label: view === 'month' ? 'Next month' : view === 1 ? 'Next day' : view === 3 ? 'Next 3 days' : 'Next week', section: 'Go to', keys: 'J', run: () => go(1) },
    { id: 'prev', label: view === 'month' ? 'Previous month' : view === 1 ? 'Previous day' : view === 3 ? 'Previous 3 days' : 'Previous week', section: 'Go to', keys: 'K', run: () => go(-1) },
    { id: 'v1', label: 'Day view', section: 'View', keys: 'D', run: () => setView(1) },
    ...(!tiny ? [{ id: 'v3', label: '3-day view', section: 'View', keys: 'X', run: () => setView(3) }] : []),
    ...(!phone ? [{ id: 'v7', label: 'Week view', section: 'View', keys: 'W', run: () => setView(7) }] : []),
    { id: 'vm', label: 'Month view', section: 'View', keys: 'M', run: () => setView('month') },
    ...(!phone ? [{ id: 'weekends', label: s.showWeekends ? 'Hide weekends' : 'Show weekends', section: 'View', run: () => setSettings({ showWeekends: !s.showWeekends }) }] : []),
    { id: 'import', label: 'Import a calendar (.ics)…', section: 'Calendars', run: openFile },
    { id: 'newcal', label: 'New calendar', section: 'Calendars', run: () => void addCalendar() },
    { id: 'export', label: 'Export all calendars (.ics)', section: 'Calendars', run: () => void exportCalendars() },
    { id: 'backup', label: 'Download a backup (.json)', section: 'Calendars', run: () => void downloadBackup() },
    { id: 'restore', label: 'Restore a backup…', section: 'Calendars', run: openFile },
    { id: 'mode', label: getSettings().mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', section: 'Appearance', run: cycleMode },
    { id: 'system', label: 'Follow the system light or dark mode', section: 'Appearance', run: () => setSettings({ mode: 'system' }) },
    { id: 'contrast', label: s.highContrast ? 'Turn off high contrast' : 'Turn on high contrast', section: 'Appearance', run: () => setSettings({ highContrast: !s.highContrast }) },
    { id: 'keys', label: 'Keyboard shortcuts', section: 'Help', keys: '?', run: () => setHelp(true) },
  ]

  // Google Calendar's keys, so people's habits carry over.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      const mod = isMac ? e.metaKey : e.ctrlKey
      if (mod && k === 'k') return e.preventDefault(), setPalette((p) => !p)
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable], [role=dialog], [role=menu], [role=listbox]')) return
      if (mod && k === 'z') return e.preventDefault(), void (e.shiftKey ? redo() : undo())
      if (mod && k === 'y') return e.preventDefault(), void redo()
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (k === 't') goToday()
      else if (k === 'j' || k === 'n') go(1)
      else if (k === 'k' || k === 'p') go(-1)
      else if (k === 'd') setView(1)
      else if (k === 'x') setView(3)
      else if (k === 'w') setView(7)
      else if (k === 'm') setView('month')
      else if (k === 'c') newEvent()
      else if (k === 'z') void (e.shiftKey ? redo() : undo())
      else if (e.key === '?') setHelp(true)
      else if (k === 'g' || k === '/') setPalette(true)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, goToday, newEvent])

  const sidebar = calendars && <Sidebar calendars={calendars} today={today} visible={view === 'month' ? daysFrom(month, month.daysInMonth) : visible} firstDay={s.firstDay} onPick={goTo} onImport={openFile} narrow={layout === 'laptop'} />
  const showsToday = view === 'month' ? today.month === month.month && today.year === month.year : visible.some((d) => d.equals(today))
  const viewOptions: { v: View; label: string }[] = phone
    ? [{ v: 1, label: 'Day' }, ...(tiny ? [] : [{ v: 3 as View, label: '3 days' }]), { v: 'month', label: 'Month' }]
    : [{ v: 1, label: 'Day' }, { v: 3, label: '3 days' }, { v: 7, label: 'Week' }, { v: 'month', label: 'Month' }]
  const periodName = view === 'month' ? 'month' : view === 1 ? 'day' : view === 3 ? 'three days' : 'week'

  const viewSwitch = (
    <RadioGroup aria-label="View" orientation="horizontal" value={String(view)} onChange={(v) => setView(v === 'month' ? 'month' : (Number(v) as ViewDays))} className="flex rounded-md bg-sunken p-0.5">
      {viewOptions.map((o) => (
        <Radio key={o.v} value={String(o.v)} className="segment">{o.label}</Radio>
      ))}
    </RadioGroup>
  )

  return (
    <div className="flex h-full bg-bg">
      {(layout === 'desktop' || layout === 'laptop') && <aside className="shrink-0 border-r border-line">{sidebar}</aside>}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-line px-2 sm:gap-2 sm:px-3">
          {(phone || layout === 'tablet') && (
            <Button aria-label="Open calendars" onPress={() => setDrawer(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <Menu />
            </Button>
          )}
          <h1 className="min-w-0 truncate px-1 text-base font-semibold tracking-tight sm:text-lg" aria-live="polite">
            {view === 'month' ? monthYear(month) : rangeTitle(visible[0], visible[visible.length - 1], phone)}
          </h1>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <Button onPress={goToday} className={`h-8 rounded-md border border-line px-2.5 text-xs font-medium transition-colors hover:bg-hover ${showsToday ? 'text-muted' : 'text-fg'}`}>
              Today
            </Button>
            <div className="flex">
              <Button aria-label={`Previous ${periodName}`} aria-keyshortcuts="K" onPress={() => go(-1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronLeft />
              </Button>
              <Button aria-label={`Next ${periodName}`} aria-keyshortcuts="J" onPress={() => go(1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronRight />
              </Button>
            </div>
            {!phone && viewSwitch}
            {!phone && (
              <Button aria-label="Commands" aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'} onPress={() => setPalette(true)} className="hidden h-8 items-center gap-1 rounded-md px-2 text-xs text-muted hover:bg-hover hover:text-fg md:flex">
                <CommandIcon className="size-3.5" /> K
              </Button>
            )}
            <ThemeMenu />
            {!phone && (
              <Button ref={newButton} onPress={newEvent} aria-keyshortcuts="C" className="btn btn-primary ml-0.5 h-8 gap-1 px-2.5 text-xs">
                <Plus className="size-3.5" /> New
              </Button>
            )}
          </div>
        </header>

        {calendars && view === 'month' && (
          <MonthGrid month={month} weeks={weeks} today={today} tz={tz} hour12={s.hour12} occurrences={occurrences} calendars={calendars} compact={phone} direction={direction} onOpen={onOpen} onCreate={onCreate} onPickDay={openDay} />
        )}
        {calendars && view !== 'month' && (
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
            compact={phone}
            onOpen={onOpen}
            onEdit={onEdit}
            onCreate={onCreate}
            draft={draft}
            draftRef={draftRef}
          />
        )}

        {phone && (
          <footer className="relative flex shrink-0 justify-center border-t border-line bg-surface px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
            {viewSwitch}
            <Button ref={newButton} aria-label="New event" onPress={newEvent} className="absolute -top-16 right-4 grid size-13 place-items-center rounded-2xl bg-accent text-accent-fg shadow-pop outline-none data-focus-visible:ring-2 data-focus-visible:ring-focus data-pressed:scale-95 transition-transform">
              <Plus className="size-5" />
            </Button>
          </footer>
        )}
      </main>

      {calendars && (
        <EventPanel state={panel} anchor={panelAnchor} calendars={calendars} tz={tz} hour12={s.hour12} firstDay={s.firstDay} sheet={phone} onChange={setPanel} onDraft={setDraft} />
      )}

      {(phone || layout === 'tablet') && (
        <ModalOverlay isOpen={drawer} isDismissable onOpenChange={setDrawer} className="drawer-overlay fixed inset-0 z-50 bg-black/30">
          <Modal className="drawer h-full w-fit shadow-pop outline-none">
            <Dialog aria-label="Calendars" className="h-full outline-none">{sidebar}</Dialog>
          </Modal>
        </ModalOverlay>
      )}

      <input ref={fileInput} type="file" accept=".ics,.ical,.ifb,.icalendar,text/calendar,.json,application/json" hidden onChange={(e) => (e.target.files?.[0] && readFile(e.target.files[0]), (e.target.value = ''))} data-testid="file-input" />
      {dropping && (
        <div aria-hidden className="drop-zone pointer-events-none fixed inset-3 z-60 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/80 text-base font-semibold text-accent-text backdrop-blur-sm">
          Drop a calendar file (.ics) to import it
        </div>
      )}

      <Suspense>
        {importing && calendars && <ImportDialog source={importing} calendars={calendars} tz={tz} onClose={() => setImporting(null)} />}
        {palette && <CommandPalette open={palette} commands={commands} today={today} onGoTo={goTo} onClose={() => setPalette(false)} />}
        {help && <ShortcutsDialog open={help} onClose={() => setHelp(false)} />}
      </Suspense>
      <Toasts raised={phone} />
    </div>
  )
}
