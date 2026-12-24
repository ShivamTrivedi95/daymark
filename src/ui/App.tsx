import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useDeferredValue, startTransition } from 'react'
import { part } from '../lib/part'
import { Button, Dialog, Modal, ModalOverlay, Radio, RadioGroup } from 'react-aria-components'
import { downloadBackup, exportCalendars, readText } from '../data/backup'
import { db } from '../data/db'
import { addCalendar, deleteOccurrence, moveOccurrence, redo, undo } from '../data/mutations'
import { useCalendars, useOccurrences } from '../data/useCalendar'
import { dayBounds, days as daysFrom, isWeekend, msToDate, monthWeeks, startOfWeek, systemZone, type PlainDate } from '../engine/time'
import { Temporal } from '../lib/temporal'
import { getSettings, setSettings, useSettings, type View, type ViewDays } from '../state/settings'
import type { Command } from './CommandPalette'
import { EventPanel, type DraftInit, type PanelState } from './EventPanel'
import { monthYear, rangeTitle } from './format'
import { useLayout, useMedia, useNow } from './hooks'
import { AgendaTab, ChevronLeft, ChevronRight, Command as CommandIcon, DaysTab, DayTab, Menu, MonthTab, Plus, Search } from './icons'
import { Stay, useBack } from './Popup'
import { useInstall } from '../state/install'
import type { ImportSource } from './ImportDialog'
import { MenuButton, Menus } from './MenuButton'
import type { QuickContext } from './quickSave'
import { Sidebar } from './Sidebar'
import { ThemeMenu } from './ThemeMenu'
import { toast } from '../state/toast'
import { Toasts } from './Toasts'
import { WeekGrid } from './WeekGrid'
import { isOwn, type Occurrence } from '../engine/model'
import { DENSITY } from '../theme/apply'
import type { ThemeValues } from '../theme/share'
import type { Help } from './HelpDialog'

// Opened rarely, so loaded when first needed (and fetched in idle time before that).
const loadPalette = () => import('./CommandPalette')
const loadImport = () => import('./ImportDialog')
const CommandPalette = part(loadPalette)
const ImportDialog = part(loadImport)
const SubscribeDialog = part(() => import('./SubscribeDialog'))
const HelpDialog = part(() => import('./HelpDialog'))
const SettingsDialog = part(() => import('./SettingsDialog'))
const FreeSlots = part(() => import('./FreeSlots'))
const CraftMeter = part(() => import('./CraftMeter'))
const ThemeOffer = part(() => import('./ThemeOffer'))
const FoldAgenda = part(() => import('./FoldAgenda'))
const loadQuick = () => import('./QuickAdd')
const QuickAdd = part(loadQuick)
// Only the week is on the first screen; the other views follow while the browser is idle.
const loadMonth = () => import('./MonthGrid')
const loadAgenda = () => import('./AgendaView')
const loadYear = () => import('./YearView')
const MonthGrid = part(() => loadMonth().then((m) => ({ default: m.MonthGrid })))
const AgendaView = part(loadAgenda)
const YearView = part(loadYear)
if (typeof window !== 'undefined') (window.requestIdleCallback ?? setTimeout)(() => [loadPalette, loadImport, loadMonth, loadAgenda, loadYear, loadQuick].forEach((load) => void load()))

const AGENDA_STEP = 42
const VIEW_NAME: Record<string, string> = { 1: 'Day', 3: '3 days', 7: 'Week', month: 'Month', agenda: 'Agenda', year: 'Year' }
const TAB: Record<string, typeof DayTab> = { 1: DayTab, 3: DaysTab, month: MonthTab, agenda: AgendaTab }
const PERIOD: Record<string, string> = { 1: 'day', 3: '3 days', 7: 'week', month: 'month', agenda: 'week', year: 'year' }

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export function App() {
  const s = useSettings()
  const tz = s.timeZone ?? systemZone()
  const install = useInstall()
  const now = useNow()
  // useNow re-renders every minute, so a tab left open past midnight moves "today" along.
  const todayKey = msToDate(now, tz).toString()
  const today = useMemo(() => Temporal.PlainDate.from(todayKey), [todayKey])
  const [anchor, setAnchor] = useState<PlainDate>(today)
  const [direction, setDirection] = useState(0)
  const [drawer, setDrawer] = useState(false)
  // A folding screen: "book" has the hinge down the middle, "flip" across it.
  const book = useMedia('(horizontal-viewport-segments: 2)')
  const fold = useMedia('(vertical-viewport-segments: 2)') || book
  const wide = useLayout()
  const layout = book ? (wide === 'desktop' ? 'tablet' : 'phone') : wide
  const tiny = !useMedia('(width >= 22.5rem)')
  const phone = layout === 'phone'
  // Half a folded screen and the smallest phones have no room for the year beside the buttons.
  const short = phone && (book || tiny) ? 'month' : phone

  // Phones show at most three days (one on the smallest screens) or the month; wider screens anything.
  const maxDays: ViewDays = phone ? (tiny ? 1 : 3) : 7
  const chosen: View = typeof s.view === 'string' ? s.view : (Math.min(s.view, maxDays) as ViewDays)
  // The switch answers at once; the calendar, which can be thousands of events, follows from the background.
  const view = useDeferredValue(chosen)
  // The agenda grows as it's scrolled, and starts short again from a new date.
  const [reach, setReach] = useState({ from: '', days: AGENDA_STEP })
  const anchorKey = anchor.toString()
  const agendaDays = reach.from === anchorKey ? reach.days : AGENDA_STEP
  const moreAgenda = useCallback(() => setReach((r) => ({ from: anchorKey, days: (r.from === anchorKey ? r.days : AGENDA_STEP) + AGENDA_STEP })), [anchorKey])
  const month = anchor.with({ day: 1 })
  const weeks = useMemo(() => {
    if (view !== 'month') return []
    return monthWeeks(month, s.firstDay)
  }, [view, month, s.firstDay])
  const visible = useMemo(() => {
    if (view === 'month') return weeks.flat()
    if (view === 'agenda') return daysFrom(anchor, agendaDays)
    if (view === 'year') return daysFrom(anchor.with({ month: 1, day: 1 }), anchor.daysInYear)
    if (view === 7) {
      const week = daysFrom(startOfWeek(anchor, s.firstDay), 7)
      return s.showWeekends ? week : week.filter((d) => !isWeekend(d))
    }
    return daysFrom(anchor, view)
  }, [anchor, view, weeks, agendaDays, s.firstDay, s.showWeekends])

  // What's either side is loaded too, so it's already there when a swipe brings it in. Days load by the week,
  // so scrolling through one doesn't ask again at every step.
  const [loadFrom, loadTo] = useMemo(() => {
    if (view === 'month') return [startOfWeek(month.subtract({ months: 1 }), s.firstDay), month.add({ months: 2, days: 7 })]
    if (typeof view === 'string') return [visible[0], visible[visible.length - 1].add({ days: 1 })]
    const week = startOfWeek(visible[0], s.firstDay)
    return [week.subtract({ days: 7 }), week.add({ days: 21 })]
  }, [view, month, visible, s.firstDay])
  // Behind the move itself: the days either side are loaded already.
  const from = useDeferredValue(dayBounds(loadFrom, tz)[0])
  const to = useDeferredValue(dayBounds(loadTo, tz)[0])
  const calendars = useCalendars()
  const { occurrences } = useOccurrences(from, to, tz, calendars)

  const go = useCallback((dir: number) => {
    startTransition(() => setDirection(dir))
    // In the background, so a held-down key never queues up behind the drawing.
    startTransition(() => setAnchor((a) => (view === 'month' ? a.with({ day: 1 }).add({ months: dir }) : view === 'year' ? a.add({ years: dir }) : a.add({ days: dir * (view === 'agenda' ? 7 : view) }))))
  }, [view])
  /**
   * The calendar was scrolled sideways: keep the date in step, on the same weekday when it's a week. Worked out from
   * where it is now, not from what's drawn: a quick swipe reports the next day before the last one is on screen.
   */
  const scrolledTo = useCallback((first: PlainDate) => setAnchor((a) => (view === 7 ? startOfWeek(first, s.firstDay).add({ days: startOfWeek(a, s.firstDay).until(a).days }) : first)), [view, s.firstDay])
  const goTo = useCallback((d: PlainDate) => {
    setDirection(Math.sign(d.since(visible[0]).days) || 0)
    setAnchor(d)
    setDrawer(false)
  }, [visible])
  const goToday = useCallback(() => goTo(today), [goTo, today])
  const openDay = useCallback((d: PlainDate) => (setSettings({ view: 1 }), goTo(d)), [goTo])
  const openMonth = useCallback((d: PlainDate) => (setSettings({ view: 'month' }), goTo(d)), [goTo])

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
  const opened = useRef<{ o: Occurrence; el: HTMLElement; at: number } | null>(null)
  const onOpen = useCallback((o: Occurrence, el: HTMLElement) => {
    panelAnchor.current = el
    opened.current = { o, el, at: performance.now() }
    setDraft(null)
    setPanel({ kind: 'view', occurrence: o })
  }, [setPanel])
  const locked = useMemo(() => new Set(calendars?.filter((c) => c.link).map((c) => c.id)), [calendars])
  const isLocked = useCallback((o: Occurrence) => locked.has(o.calendarId), [locked])
  const onEdit = useCallback((o: Occurrence, el: HTMLElement) => ((panelAnchor.current = el), setDraft(null), setPanel({ kind: locked.has(o.calendarId) ? 'view' : 'edit', occurrence: o })), [setPanel, locked])
  // A double click edits. Its first click has already opened the details, which cover the page, so the second
  // never reaches the event; it's caught here instead, in every view.
  useEffect(() => {
    const twice = (e: MouseEvent) => {
      const was = opened.current
      if (!was || performance.now() - was.at > 700) return
      const r = was.el.getBoundingClientRect()
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) onEdit(was.o, was.el)
    }
    window.addEventListener('dblclick', twice)
    return () => window.removeEventListener('dblclick', twice)
  }, [onEdit])
  const onCreate = useCallback((init: DraftInit, tap?: boolean, el?: HTMLElement) => {
    // The first click outside an open panel closes it, like every popover; it doesn't also start a new event.
    if (tap && (panelOpen.current || performance.now() - closedAt.current < 350)) return setPanel(null)
    panelAnchor.current = el ?? newButton.current
    setDraft(init)
    setPanel({ kind: 'edit', init })
  }, [setPanel])
  const newEvent = useCallback(() => {
    // The next half hour today, or 9 AM on the first day shown when today isn't on screen.
    const shown = visible.some((d) => d.equals(today)) || view === 'month' || view === 'year' ? today : visible[0]
    const start = shown.equals(today) ? Math.ceil((now + 60_000) / 1_800_000) * 1_800_000 : dayBounds(shown, tz)[0] + 9 * 3_600_000
    onCreate({ allDay: false, start, end: start + s.defaultLength * 60_000 })
  }, [visible, today, view, now, tz, onCreate, s.defaultLength])

  /* ---- Going to one event: from search, or a reminder. Shows its calendar if it was hidden, then opens it. */
  const reveal = useCallback(async (o: Occurrence) => {
    const cal = calendars?.find((c) => c.id === o.calendarId)
    if (cal && !cal.visible) await db.calendars.update(cal.id, { visible: true })
    if (getSettings().view === 'year') setSettings({ view: 1 })
    goTo(o.allDay ? Temporal.PlainDate.from(o.startDate!) : msToDate(o.start, tz))
    const until = performance.now() + 1500
    const look = () => {
      const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(o.key)}"]`)
      if (el) return el.scrollIntoView({ block: 'center' }), onOpen(o, el)
      // Folded into "+3 more", or a hidden weekend: open it from the New button instead.
      if (performance.now() > until) return newButton.current && onOpen(o, newButton.current)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, [calendars, goTo, tz, onOpen])

  const setZoom = useCallback((z: number) => typeof view === 'number' && setSettings({ zoom: { ...getSettings().zoom, [view]: z } }), [view])
  const nudge = useCallback((factor: number) => typeof view === 'number' && void import('./zoom').then((m) => m.nudgeZoom(view, factor)), [view])

  /* ---- Import: pick a file, drop one anywhere, or paste .ics text. */
  const [importing, setImporting] = useState<ImportSource | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const openFile = useCallback(() => fileInput.current?.click(), [])
  const [following, setFollowing] = useState<string | null>(null)
  const follow = useCallback(() => (setDrawer(false), setFollowing('')), [])
  // A theme, from a link (after the #) or a file.
  const [offer, setOffer] = useState<ThemeValues | null>(null)
  const openText = useCallback(async (f: ImportSource) => {
    const theme = f.text.includes('daymark-theme') && (await import('../theme/share')).parseThemeFile(f.text)
    if (theme) setOffer(theme)
    else setImporting(f)
  }, [])
  const readFile = useCallback((file: File) => void readText(file).then((text) => openText({ name: file.name, text })), [openText])
  useEffect(() => {
    const look = async () => {
      const { hash } = location
      // A webcal:// link, or an “add to Daymark” button on a page. After the #, so the address never reaches a server.
      if (hash.startsWith('#follow=')) {
        history.replaceState(null, '', location.pathname + location.search)
        try {
          setFollowing(decodeURIComponent(hash.slice(8)))
        } catch {
          setFollowing('')
        }
        return
      }
      if (!hash.startsWith('#theme=')) return
      history.replaceState(null, '', location.pathname + location.search)
      const theme = (await import('../theme/share')).parseThemeHash(hash)
      if (theme) setOffer(theme)
      else toast('That theme link is incomplete')
    }
    void look()
    window.addEventListener('hashchange', look)
    return () => window.removeEventListener('hashchange', look)
  }, [])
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
      if (/^(webcals?:\/\/\S+|https?:\/\/\S+\.ics(\?\S*)?)$/i.test(text.trim())) return e.preventDefault(), setFollowing(text.trim())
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
  }, [readFile])

  /* ---- Reminders, offline and files from the system start after the first screen is up. */
  const latest = { onFile: openText, onDate: (iso: string) => goTo(Temporal.PlainDate.from(iso)), onNew: newEvent }
  const hooks = useRef(latest)
  useEffect(() => void (hooks.current = latest))
  useEffect(() => {
    const id = setTimeout(() => void import('../background').then((m) => m.startBackground(() => hooks.current)), 300)
    return () => clearTimeout(id)
  }, [])

  /* ---- ⌘K, /, Q and ? */
  const [palette, setPalette] = useState<'all' | 'search' | null>(null)
  const [quick, setQuick] = useState(false)
  const [free, setFree] = useState(false)
  const [settings, setSettingsOpen] = useState(false)
  const [help, setHelp] = useState<Help | null>(null)
  const context = useMemo((): QuickContext => ({
    calendars: calendars?.filter(isOwn) ?? [], today, now, tz, hour12: s.hour12, length: s.defaultLength, reminder: s.defaultReminder,
    calendarId: ((own) => own.find((c) => c.id === s.defaultCalendar) ?? own.find((c) => c.visible) ?? own[0])(calendars?.filter(isOwn) ?? [])?.id ?? '',
  }), [calendars, today, now, tz, s.hour12, s.defaultLength, s.defaultReminder, s.defaultCalendar])
  const setView = (v: View) => setSettings({ view: v })
  const cycleMode = () => setSettings({ mode: getSettings().mode === 'dark' ? 'light' : 'dark' })
  const commands: Command[] = [
    { id: 'new', label: 'New event', section: 'Events', keys: 'C', run: newEvent },
    { id: 'quick', label: 'Quick add, in words', section: 'Events', keys: 'Q', run: () => setQuick(true) },
    { id: 'search', label: 'Search events', section: 'Events', keys: '/', run: () => setPalette('search') },
    { id: 'free', label: 'Find a free slot', section: 'Events', keys: 'F', run: () => setFree(true) },
    { id: 'undo', label: 'Undo', section: 'Events', keys: 'Z', run: () => void undo() },
    { id: 'redo', label: 'Redo', section: 'Events', keys: 'Shift Z', run: () => void redo() },
    { id: 'today', label: 'Go to today', section: 'Go to', keys: 'T', run: goToday },
    { id: 'next', label: `Next ${PERIOD[view]}`, section: 'Go to', keys: 'J', run: () => go(1) },
    { id: 'prev', label: `Previous ${PERIOD[view]}`, section: 'Go to', keys: 'K', run: () => go(-1) },
    { id: 'v1', label: 'Day view', section: 'View', keys: 'D', run: () => setView(1) },
    ...(!tiny ? [{ id: 'v3', label: '3-day view', section: 'View', keys: 'X', run: () => setView(3) }] : []),
    ...(!phone ? [{ id: 'v7', label: 'Week view', section: 'View', keys: 'W', run: () => setView(7) }] : []),
    { id: 'vm', label: 'Month view', section: 'View', keys: 'M', run: () => setView('month') },
    { id: 'va', label: 'Agenda view', section: 'View', keys: 'A', run: () => setView('agenda') },
    { id: 'vy', label: 'Year view', section: 'View', keys: 'Y', run: () => setView('year') },
    ...(!phone ? [{ id: 'weekends', label: s.showWeekends ? 'Hide weekends' : 'Show weekends', section: 'View', run: () => setSettings({ showWeekends: !s.showWeekends }) }] : []),
    ...(typeof view === 'number' ? [
      { id: 'zin', label: 'Taller hours', section: 'View', keys: '+', run: () => nudge(1.25) },
      { id: 'zout', label: 'Shorter hours', section: 'View', keys: '-', run: () => nudge(0.8) },
      { id: 'z0', label: 'Normal hours', section: 'View', keys: '0', run: () => nudge(0) },
    ] : []),
    { id: 'import', label: 'Import a calendar (.ics, .csv)…', section: 'Calendars', run: openFile },
    { id: 'follow', label: 'Follow a calendar link…', section: 'Calendars', run: follow },
    { id: 'newcal', label: 'New calendar', section: 'Calendars', run: () => void addCalendar() },
    { id: 'export', label: 'Export all calendars (.ics)', section: 'Calendars', run: () => void exportCalendars() },
    { id: 'backup', label: 'Download a backup (.json)', section: 'Calendars', run: () => void downloadBackup() },
    { id: 'restore', label: 'Restore a backup…', section: 'Calendars', run: openFile },
    { id: 'mode', label: getSettings().mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', section: 'Appearance', run: cycleMode },
    { id: 'system', label: 'Follow the system light or dark mode', section: 'Appearance', run: () => setSettings({ mode: 'system' }) },
    { id: 'contrast', label: s.highContrast ? 'Turn off high contrast' : 'Turn on high contrast', section: 'Appearance', run: () => setSettings({ highContrast: !s.highContrast }) },
    ...(['compact', 'comfortable', 'roomy'] as const).filter((d) => d !== s.density).map((density) => ({ id: `d-${density}`, label: `Density: ${density}`, section: 'Appearance', run: () => setSettings({ density }) })),
    { id: 'craft', label: s.craft ? 'Hide the craft meter' : 'Show the craft meter', section: 'Help', run: () => setSettings({ craft: !s.craft }) },
    { id: 'settings', label: 'Settings', section: 'Help', keys: ',', run: () => setSettingsOpen(true) },
    ...(install ? [{ id: 'install', label: 'Install Daymark as an app', section: 'Help', run: install }] : []),
    { id: 'keys', label: 'Keyboard shortcuts', section: 'Help', keys: '?', run: () => setHelp('keys') },
    { id: 'versions', label: 'Version history', section: 'Help', run: () => setHelp('versions') },
  ]

  // Google Calendar's keys, so people's habits carry over.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      const mod = isMac ? e.metaKey : e.ctrlKey
      if (mod && k === 'k') return e.preventDefault(), setPalette((p) => (p ? null : 'all'))
      const t = e.target as HTMLElement
      // A dialog that's fading out is already closed, so a quick Z after saving still undoes.
      if (t.closest('input, textarea, [contenteditable], [role=dialog], [role=menu], [role=listbox]') && !t.closest('[data-exiting]')) return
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
      else if (k === 'a') setView('agenda')
      else if (k === 'y') setView('year')
      else if (k === 'c') newEvent()
      else if (k === 'q') setQuick(true)
      else if (k === 'f') setFree(true)
      else if (k === '+' || k === '=') nudge(1.25)
      else if (k === '-') nudge(0.8)
      else if (k === '0') nudge(0)
      else if (k === ',') setSettingsOpen(true)
      else if (k === 'z') void (e.shiftKey ? redo() : undo())
      else if (e.key === '?') setHelp('keys')
      else if (k === '/') setPalette('search')
      else if (k === 'g') setPalette('all')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, goToday, newEvent, nudge])

  useBack(drawer, () => setDrawer(false))
  const sidebar = calendars && <Sidebar calendars={calendars} today={today} visible={view === 'month' ? daysFrom(month, month.daysInMonth) : view === 'agenda' || view === 'year' ? [anchor] : visible} firstDay={s.firstDay} onPick={goTo} onImport={openFile} onFollow={follow} onSettings={() => (setDrawer(false), setSettingsOpen(true))} onVersions={() => (setDrawer(false), setHelp('versions'))} narrow={layout === 'laptop'} />
  const showsToday = view === 'month' ? today.month === month.month && today.year === month.year : visible.some((d) => d.equals(today))
  const views: View[] = phone ? [1, ...(tiny ? [] : [3 as const]), 'month', 'agenda'] : [1, 3, 7, 'month', 'agenda', 'year']
  const pickView = (v: string) => setView(/^\d$/.test(v) ? (Number(v) as ViewDays) : (v as View))

  // Six views fit side by side on a wide screen; on a tablet they'd squeeze out the date, so they fold into a menu.
  const viewSwitch = phone ? (
    // A tab bar along the bottom, where thumbs are.
    <RadioGroup aria-label="View" orientation="horizontal" value={String(chosen)} onChange={pickView} className="flex w-full">
      {views.map((v) => {
        const Icon = TAB[v]
        return <Radio key={v} value={String(v)} className="tab"><Icon className="size-5.5" />{VIEW_NAME[v]}</Radio>
      })}
    </RadioGroup>
  ) : layout === 'desktop' ? (
    <RadioGroup aria-label="View" orientation="horizontal" value={String(chosen)} onChange={pickView} className="flex rounded-md bg-sunken p-0.5">
      {views.map((v) => (
        <Radio key={v} value={String(v)} className="segment">{VIEW_NAME[v]}</Radio>
      ))}
    </RadioGroup>
  ) : (
    <MenuButton label={`View: ${VIEW_NAME[view]}`} className="flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-xs font-medium outline-none transition-colors hover:bg-hover data-focus-visible:ring-2 data-focus-visible:ring-focus" menu={(close) => (
      <Menus kind="list" label="View" close={close} onAction={pickView} items={views.map((v) => ({ id: String(v), label: VIEW_NAME[v], hint: { 1: 'D', 3: 'X', 7: 'W', month: 'M', agenda: 'A', year: 'Y' }[v] }))} />
    )}>
      {VIEW_NAME[view]} <ChevronRight className="size-3 rotate-90 text-muted" />
    </MenuButton>
  )

  return (
    <div className="flex h-full bg-bg">
      {(layout === 'desktop' || layout === 'laptop') && <aside className="shrink-0 border-r border-line">{sidebar}</aside>}

      <main className={`flex min-w-0 flex-1 flex-col ${fold ? 'fold-main' : ''}`}>
        <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-line px-2 sm:gap-2 sm:px-3">
          {(phone || layout === 'tablet') && (
            <Button aria-label="Open calendars" onPress={() => setDrawer(true)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <Menu />
            </Button>
          )}
          <h1 className="min-w-0 truncate px-1 text-base font-semibold tracking-tight sm:text-lg" aria-live="polite">
            {view === 'year' ? anchor.year : view === 'month' ? monthYear(month) : view === 'agenda' ? rangeTitle(anchor, anchor, short) : rangeTitle(visible[0], visible[visible.length - 1], short)}
          </h1>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <Button onPress={goToday} className={`h-8 rounded-md border border-line px-2.5 text-xs font-medium transition-colors hover:bg-hover ${showsToday ? 'text-muted' : 'text-fg'}`}>
              Today
            </Button>
            <div className="flex">
              <Button aria-label={`Previous ${PERIOD[view]}`} aria-keyshortcuts="K" onPress={() => go(-1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronLeft />
              </Button>
              <Button aria-label={`Next ${PERIOD[view]}`} aria-keyshortcuts="J" onPress={() => go(1)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
                <ChevronRight />
              </Button>
            </div>
            {!phone && viewSwitch}
            <Button aria-label="Search events" aria-keyshortcuts="/" onPress={() => setPalette('search')} className="grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg">
              <Search />
            </Button>
            {!phone && (
              <Button aria-label="Commands" aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'} onPress={() => setPalette('all')} className="hidden h-8 items-center gap-1 rounded-md px-2 text-xs text-muted hover:bg-hover hover:text-fg md:flex">
                <CommandIcon className="size-3.5" /> K
              </Button>
            )}
            {!tiny && <ThemeMenu />}
            {!phone && (
              <Button ref={newButton} onPress={newEvent} aria-keyshortcuts="C" className="btn btn-primary ml-0.5 h-8 gap-1 px-2.5 text-xs">
                <Plus className="size-3.5" /> New
              </Button>
            )}
          </div>
        </header>

        {calendars && typeof view === 'string' && (
          <Suspense fallback={<div className="flex-1" />}>
            {view === 'month' && <MonthGrid month={month} firstDay={s.firstDay} today={today} tz={tz} hour12={s.hour12} occurrences={occurrences} calendars={calendars} compact={phone} direction={direction} density={DENSITY[s.density]} textSize={s.textSize} onScrollTo={scrolledTo} onOpen={onOpen} onCreate={onCreate} onPickDay={openDay} />}
            {view === 'agenda' && <AgendaView days={visible} today={today} now={now} tz={tz} hour12={s.hour12} occurrences={occurrences} calendars={calendars} compact={phone} onMore={agendaDays < 730 ? moreAgenda : null} onOpen={onOpen} onPickDay={openDay} />}
            {view === 'year' && <YearView year={anchor.year} today={today} tz={tz} firstDay={s.firstDay} occurrences={occurrences} onPickDay={openDay} onPickMonth={openMonth} />}
          </Suspense>
        )}
        {calendars && typeof view === 'number' && (
          <WeekGrid
            days={visible}
            today={today}
            tz={tz}
            hour12={s.hour12}
            occurrences={occurrences}
            calendars={calendars}
            workStart={s.workStart}
            workEnd={s.workEnd}
            secondZone={s.secondZone}
            defaultLength={s.defaultLength}
            direction={direction}
            compact={phone}
            density={DENSITY[s.density]}
            textSize={s.textSize}
            zoom={s.zoom[view] ?? 1}
            onZoom={setZoom}
            weekends={view !== 7 || s.showWeekends}
            byWeek={view === 7}
            onScrollTo={scrolledTo}
            onMove={(o, start, end, copy) => moveOccurrence(o, start, end, tz, { copy })}
            onDelete={(o) => deleteOccurrence(o, tz)}
            locked={isLocked}
            onOpen={onOpen}
            onEdit={onEdit}
            onCreate={onCreate}
            draft={draft}
          />
        )}

        {phone && (
          <footer className="relative flex shrink-0 justify-center border-t border-line bg-surface px-2 pb-[env(safe-area-inset-bottom)]">
            {viewSwitch}
            <Button ref={newButton} aria-label="New event" onPress={newEvent} className="absolute -top-16 right-4 grid size-13 place-items-center rounded-2xl bg-accent text-accent-fg shadow-pop outline-none data-focus-visible:ring-2 data-focus-visible:ring-focus data-pressed:scale-95 transition-transform">
              <Plus className="size-5" />
            </Button>
          </footer>
        )}
      </main>

      {fold && calendars && !panel && (
        <section aria-label="The next two weeks" className="fold-pane flex flex-col">
          <Suspense><FoldAgenda from={showsToday ? today : visible[0]} today={today} now={now} tz={tz} hour12={s.hour12} calendars={calendars} onOpen={onOpen} onPickDay={openDay} /></Suspense>
        </section>
      )}
      {calendars && (
        <EventPanel state={panel} anchor={panelAnchor} calendars={calendars} tz={tz} hour12={s.hour12} firstDay={s.firstDay} sheet={phone} dock={fold} onChange={setPanel} onDraft={setDraft} />
      )}

      {(phone || layout === 'tablet') && (
        <ModalOverlay isOpen={drawer} isDismissable onOpenChange={setDrawer} className="scrim drawer-overlay">
          <Modal className="drawer h-full w-fit shadow-pop outline-none">
            <Dialog aria-label="Calendars" className="h-full outline-none">{sidebar}</Dialog>
          </Modal>
        </ModalOverlay>
      )}

      <input ref={fileInput} type="file" accept=".ics,.ical,.ifb,.icalendar,text/calendar,.csv,.tsv,text/csv,.json,application/json" hidden onChange={(e) => (e.target.files?.[0] && readFile(e.target.files[0]), (e.target.value = ''))} data-testid="file-input" />
      {dropping && (
        <div aria-hidden className="drop-zone pointer-events-none fixed inset-3 z-60 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/80 text-base font-semibold text-accent-text backdrop-blur-sm">
          Drop a calendar file (.ics or .csv) to import it
        </div>
      )}

      {/* Each on its own: a dialog that is already open would blink out while another loads. */}
      <Suspense><Stay value={calendars && importing}>{(source, open) => <ImportDialog open={open} source={source} calendars={calendars!.filter(isOwn)} tz={tz} onClose={() => setImporting(null)} />}</Stay></Suspense>
      <Suspense><Stay value={calendars && following}>{(link, open) => <SubscribeDialog key={link} open={open} link={link} calendars={calendars!} tz={tz} onImport={openFile} onClose={() => setFollowing(null)} />}</Stay></Suspense>
      <Suspense><Stay value={palette}>{(mode, open) => <CommandPalette open={open} mode={mode} commands={commands} context={context} onGoTo={goTo} onReveal={(o) => void reveal(o)} onClose={() => setPalette(null)} />}</Stay></Suspense>
      <Suspense><Stay value={calendars && quick}>{(_, open) => <QuickAdd open={open} context={context} onEdit={onCreate} onClose={() => setQuick(false)} />}</Stay></Suspense>
      <Suspense><Stay value={calendars && settings}>{(_, open) => <SettingsDialog open={open} calendars={calendars!} themes={tiny} onClose={() => setSettingsOpen(false)} />}</Stay></Suspense>
      <Suspense><Stay value={calendars && free}>{(_, open) => <FreeSlots open={open} calendars={calendars!} today={today} now={now} tz={tz} onCreate={onCreate} onClose={() => setFree(false)} />}</Stay></Suspense>
      <Suspense><Stay value={help}>{(show, open) => <HelpDialog show={show} open={open} onClose={() => setHelp(null)} />}</Stay></Suspense>
      <Suspense><Stay value={offer}>{(theme, open) => <ThemeOffer open={open} theme={theme} onDone={() => setOffer(null)} />}</Stay></Suspense>
      <Suspense><Stay value={s.craft}>{(_, open) => <CraftMeter open={open} raised={phone} />}</Stay></Suspense>
      <Toasts raised={phone} />
    </div>
  )
}
