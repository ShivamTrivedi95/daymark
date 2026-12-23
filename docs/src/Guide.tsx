import { createTheme, WeekView, type EventColor, type WeekEvent } from 'daymark-week'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { at, team } from './week'

const SITE = 'https://shivamtrivedi95.github.io/daymark'
const REPO = 'https://github.com/ShivamTrivedi95/daymark'
const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

function Code({ children, label }: { children: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const text = children.trim()
  const copy = () => void navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)), () => {})
  return (
    <div className="code">
      <pre tabIndex={0} aria-label={label ?? 'Code'}><code>{text}</code></pre>
      <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  )
}

const edit = (all: WeekEvent[], id: string, patch: Partial<WeekEvent>) => all.map((e) => (e.id === id ? { ...e, ...patch } : e))

/** The whole thing: drag, copy, draw, delete, and a small panel for a new event. */
function Full() {
  const [events, setEvents] = useState(team)
  const [said, setSaid] = useState('Drag something. Hold Alt while you drop to copy it.')
  const next = useRef(1)
  return (
    <figure>
      <div className="frame tall">
        <WeekView
          label="Example week"
          events={events}
          onEventClick={(e) => setSaid(`${e.title}${e.readOnly ? ' is read-only, so it stays where it is.' : ''}`)}
          onEventChange={(e, { start, end, copy }) => {
            setSaid(`${copy ? 'Copied' : 'Moved'} ${e.title} to ${fmt.format(start)}`)
            setEvents((all) => (copy ? [...all, { ...e, id: `copy-${next.current++}`, start, end }] : edit(all, e.id, { start, end })))
          }}
          onEventDelete={(e) => (setSaid(`Deleted ${e.title}`), setEvents((all) => all.filter((x) => x.id !== e.id)))}
          onSelect={({ start, end, allDay }) => {
            setSaid(`New event, ${fmt.format(start)}`)
            setEvents((all) => [...all, { id: `new-${next.current++}`, title: 'New event', start, end, allDay, color: 'cyan' }])
          }}
        />
      </div>
      <figcaption aria-live="polite">{said}</figcaption>
    </figure>
  )
}

function Steered() {
  const [date, setDate] = useState(() => new Date())
  const [days, setDays] = useState(3)
  const move = (n: number) => setDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n * days))
  return (
    <figure>
      <div className="bar">
        <button type="button" onClick={() => move(-1)}>Earlier</button>
        <button type="button" onClick={() => setDate(new Date())}>Today</button>
        <button type="button" onClick={() => move(1)}>Later</button>
        <label>Days <select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 3, 5, 7].map((n) => <option key={n}>{n}</option>)}</select></label>
      </div>
      <div className="frame"><WeekView label="Week with buttons" events={team} date={date} onDateChange={setDate} days={days} /></div>
    </figure>
  )
}

function Themed() {
  const [accent, setAccent] = useState('#0f766e')
  const [mode, setMode] = useState('')
  const style = useMemo(() => createTheme({ accent, neutral: accent }), [accent])
  return (
    <figure>
      <div className="bar">
        <label>Accent <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /></label>
        <label>Mode <select value={mode} onChange={(e) => setMode(e.target.value)}><option value="">Like the page</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      </div>
      <div className="frame"><WeekView label="Week in your colours" events={team} style={style} className={mode} days={5} weekends={false} /></div>
    </figure>
  )
}

const COLORS: EventColor[] = ['blue', 'indigo', 'violet', 'pink', 'red', 'orange', 'amber', 'lime', 'green', 'teal', 'cyan', 'graphite']
function Booking() {
  const [draft, setDraft] = useState<{ start: Date; end: Date } | null>(null)
  const [booked, setBooked] = useState<WeekEvent[]>([{ id: 'taken', title: 'Taken', start: at(2, '10:00'), end: at(2, '12:00'), color: 'graphite', readOnly: true }])
  return (
    <figure>
      <div className="frame">
        <WeekView label="Pick a time" events={booked} days={5} weekends={false} slotLength={30} draft={draft && { ...draft, title: 'Your booking', color: 'green' }} onSelect={(r) => !r.allDay && setDraft(r)} />
      </div>
      <div className="bar">
        <span aria-live="polite">{draft ? `${fmt.format(draft.start)} to ${fmt.format(draft.end)}` : 'Click or drag across a time.'}</span>
        <button type="button" disabled={!draft} onClick={() => (setBooked((all) => [...all, { id: `b${all.length}`, title: 'Your booking', color: 'green', readOnly: true, ...draft! }]), setDraft(null))}>Book it</button>
      </div>
    </figure>
  )
}

const EVENT: [string, string, ReactNode][] = [
  ['id', 'string', 'Unique. Give each repeat of a repeating event its own.'],
  ['title', 'string', 'What it says.'],
  ['start, end', 'Date | number | string', <>A string without an offset, like <code>2027-03-02T09:00</code>, is that time on the clock in the week’s zone. No <code>end</code> means one hour, or one day if it’s all-day. An all-day <code>end</code> is the day after the last one.</>],
  ['allDay', 'boolean', 'Goes in the strip at the top.'],
  ['color', 'EventColor', <>One of {COLORS.join(', ')}.</>],
  ['location', 'string', 'Shown when there’s room.'],
  ['tentative, free', 'boolean', 'Striped, or lighter because it doesn’t block the time.'],
  ['repeats', 'boolean', 'Shows the repeat mark.'],
  ['readOnly', 'boolean', 'Opens, but can’t be moved, resized or deleted.'],
]
const PROPS: [string, string, ReactNode][] = [
  ['events', 'WeekEvent[]', 'The events to draw. Your own extra fields come back to you in every callback.'],
  ['date, defaultDate', 'Date | number | string', <>What to show. Pass <code>date</code> with <code>onDateChange</code> to steer it yourself.</>],
  ['days', 'number', <>1 to 14, normally 7. Seven start at <code>firstDay</code>; other numbers start at <code>date</code>.</>],
  ['firstDay', '1–7', 'Monday is 1.'],
  ['weekends', 'boolean', 'Set to false to leave them out.'],
  ['timeZone, secondTimeZone', 'string', 'Like Europe/London. The second one adds another column of hours.'],
  ['hour12', 'boolean', '1 PM or 13:00. The reader’s own habit unless you say.'],
  ['workHours', '[number, number]', 'The lighter part of the day, and where the week opens. Normally 9 to 17.'],
  ['zoom, onZoomChange', 'number', 'How tall an hour is, from 0.5 to 4. Pinch and Ctrl + wheel work without it.'],
  ['onEventClick, onEventEdit', '(event, element)', 'A click or Enter, and a double click or E. Hang your popover on the element.'],
  ['onEventChange', '(event, { start, end, copy })', 'Moved or resized. Without it, events stay put.'],
  ['onEventDelete', '(event)', 'Delete on a focused event, or a pen’s eraser.'],
  ['onSelect', '({ start, end, allDay }, how)', <>Empty time was dragged across or clicked. <code>how</code> is “drag” or “click”.</>],
  ['slotLength', 'number', 'Minutes a click selects. Normally 60.'],
  ['draft, draftRef', '{ start, end, title… }', 'An event being made, drawn with a dashed edge, and its element.'],
  ['label, className, style', '', <>Colours from <code>createTheme</code> go in <code>style</code>.</>],
]
const KEYS: [string, string][] = [
  ['Tab', 'Move between events'],
  ['Enter', 'Open the event'],
  ['E', 'Edit it'],
  ['Alt + ↑ or ↓', 'Move it 15 minutes'],
  ['Alt + ← or →', 'Move it a day'],
  ['Alt + Shift + ↑ or ↓', 'Change its end'],
  ['Delete', 'Delete it'],
  ['Esc', 'Cancel a drag'],
]

const Table = ({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) => (
  <div className="table" tabIndex={0} role="region" aria-label={label}>
    <table><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row"><code>{c}</code></th>))}</tr>)}</tbody></table>
  </div>
)

export function Guide() {
  // The page is drawn by script, so a link to a section has to be followed once it's there.
  useEffect(() => void document.getElementById(location.hash.slice(1))?.scrollIntoView(), [])
  return (
    <>
      <header>
        <a className="home" href="../">Daymark</a>
        <nav aria-label="Guide"><a href="#install">Install</a><a href="#examples">Examples</a><a href="#props">Props</a><a href="#links">Add to Daymark</a><a href={REPO}>GitHub</a></nav>
      </header>
      <main>
        <section className="lead">
          <h1>A week view for React</h1>
          <p>The calendar grid from Daymark, as one component. Drag, resize, draw, type, swipe or use a pen. You keep the events; it tells you what someone did to them.</p>
        </section>
        <Full />

        <section id="install">
          <h2>Install</h2>
          <p>With shadcn, which copies the source into your project so you can change it:</p>
          <Code label="Install with shadcn">{`npx shadcn@latest add ${SITE}/r/week-view.json`}</Code>
          <p>Or as a package, with its own stylesheet and no Tailwind. <a href={`${SITE}/r/daymark-week.tgz`} download>Download it</a> into your project, then install the file:</p>
          <Code label="Install as a package">npm install ./daymark-week.tgz</Code>
          <p>Then give it a parent with a height:</p>
          <Code label="First use">{`
import { useState } from 'react'
import { WeekView, type WeekEvent } from 'daymark-week' // or '@/components/week-view'
import 'daymark-week/style.css' // not needed with shadcn

export function Schedule() {
  const [events, setEvents] = useState<WeekEvent[]>([
    { id: '1', title: 'Design review', start: '2027-03-02T10:00', end: '2027-03-02T11:00' },
  ])
  return (
    <div style={{ height: 640 }}>
      <WeekView
        events={events}
        onEventChange={(event, { start, end }) =>
          setEvents((all) => all.map((e) => (e.id === event.id ? { ...e, start, end } : e)))
        }
      />
    </div>
  )
}`}</Code>
        </section>

        <section id="examples">
          <h2>Examples</h2>
          <h3>Your own buttons</h3>
          <p>It has no toolbar, so it fits in yours. Swiping calls <code>onDateChange</code> too.</p>
          <Steered />
          <Code label="Your own buttons">{`<WeekView events={events} date={date} onDateChange={setDate} days={3} />`}</Code>
          <h3>Pick a time</h3>
          <p>With only <code>onSelect</code>, it’s a booking page. The <code>draft</code> shows the choice before it’s saved.</p>
          <Booking />
          <Code label="Pick a time">{`<WeekView events={taken} draft={draft} slotLength={30} onSelect={(range) => setDraft(range)} />`}</Code>
          <h3>Your colours</h3>
          <p>Give <code>createTheme</code> a colour and it works out the rest, light and dark. Text that would be hard to read is adjusted. It follows your page’s <code>color-scheme</code> or a <code>.dark</code> parent.</p>
          <Themed />
          <Code label="Your colours">{`const theme = createTheme({ accent: '#0f766e' }) // once, outside the component

<WeekView events={events} style={theme} />`}</Code>
        </section>

        <section id="props">
          <h2>Props</h2>
          <Table label="WeekView props" head={['Prop', 'Type', 'What it does']} rows={PROPS} />
          <h3>An event</h3>
          <Table label="Event fields" head={['Field', 'Type', 'What it means']} rows={EVENT} />
          <h3>Keyboard</h3>
          <Table label="Keyboard" head={['Key', 'What it does']} rows={KEYS} />
          <h3>Good to know</h3>
          <ul>
            <li>The package needs React 19. The shadcn version is plain source.</li>
            <li>It doesn’t work out repeating events. Pass each repeat as its own event.</li>
            <li>All-day events open, but can’t be dragged yet.</li>
            <li>On a server it draws an empty frame, because “now” and the time zone belong to the reader.</li>
            <li>It’s built with Temporal, which adds about 20 KB for browsers that don’t have it yet.</li>
          </ul>
        </section>

        <section id="links">
          <h2>Add to Daymark</h2>
          <p>Publish a calendar? This link opens Daymark ready to follow it. The address comes after the #, so it never reaches a server.</p>
          <Code label="Add to Daymark link">{`<a href="${SITE}/#follow=https%3A%2F%2Fexample.com%2Fcalendar.ics">Add to Daymark</a>`}</Code>
          <p>Browsers can only read your calendar if its server sends this header:</p>
          <Code label="Header">Access-Control-Allow-Origin: *</Code>
          <p>For calendars you don’t control, Daymark can go through <a href={`${REPO}/tree/main/proxy`}>a small proxy you run yourself</a>.</p>
        </section>
      </main>
      <footer>MIT licensed. <a href={REPO}>Source on GitHub</a></footer>
    </>
  )
}
