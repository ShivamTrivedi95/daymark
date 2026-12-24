<a href="https://shivamtrivedi95.github.io/daymark/"><img src="docs/banner.png" alt="Daymark, a calendar that feels instant, showing a week of events" width="100%"></a>

# <img src="public/favicon.svg" alt="" width="28" height="28"> Daymark

**A calendar that feels instant. Bring your calendars from any app; everything stays in your browser.**

*A daymark is a beacon sailors steer by in daylight. This one is for steering your days.*

> All four phases are done. The latest adds following calendars by their link, and the week view as a [React component you can install](https://shivamtrivedi95.github.io/daymark/docs/).

**[Try it live](https://shivamtrivedi95.github.io/daymark/)**

It opens on a sample week built around today, so you can look around straight away. There is no account, no server and no tracking. The only other sites it ever contacts are the calendar links you choose to follow.

## What works today

- **Drag to create, move and resize.** Draw an event across empty time, drag it to another day, pull either edge to change its length. Times snap to 15 minutes, the grid scrolls when you reach its edge, `Esc` cancels mid-drag and holding `Alt` drops a copy. On touch, press and hold to pick an event up.
- **Edit in place.** Click an event for its details, press `E` to edit. Type times the way you say them (`930`, `2pm`, `noon`) and the end time follows the start. Repeats are offered to fit the date ("monthly on the last Tuesday"), and changes to a repeating event ask whether they're for this one, this and later ones, or the whole series.
- **Add an event in one line.** Press `Q` and type `lunch with Sam fri 1pm 45m #personal` or `gym every tue and thu 7am`. You see how it was understood as you type; `Enter` saves it, `⇧Enter` opens it in the editor first. It works from `⌘K` too.
- **Search.** `/` looks through titles, places and notes in every calendar, then jumps to the event and opens it.
- **Time zones.** Show a second column of hours next to your own, give any event its own zone, and see what time that is for you.
- **Reminders.** Any number per event, plus a default for new ones. A browser can only ring while Daymark is open, in a tab or as an installed app; there is no server to do it once it's closed. One that came due while your laptop slept shows when it wakes, if the event isn't over.
- **Undo for everything.** Every create, move, edit, delete, import and calendar change can be undone with `Z` or `⌘Z`, and redone with `⇧Z`. Each change shows a small bar with an Undo button.
- **Day, 3-day, week, month, agenda and year views.** The agenda lists what's coming and leaves out empty days. The year is a heat map of how booked each day is. Month view packs trips and other all-day events as bars across the days, lists timed events under them in start order, and folds the rest into "+N more" depending on how tall your screen is. Drag events between days there too.
- **⌘K for everything.** Every action by name, each showing its shortcut, plus "go to" any date you can type: `next fri`, `14 mar`, `in 2 weeks`. `?` lists every shortcut; they match Google Calendar's where one exists.
- **Bring your calendar in, take it out again.** Drop, pick or paste an `.ics` file from Google Calendar, Outlook, Apple Calendar, Proton, Fastmail or Thunderbird, or a `.csv` from Outlook, Google or a spreadsheet, with its columns and date order shown so you can correct them. You see what's inside before anything is saved, and events already there are skipped, so importing twice is safe. Export any calendar back to `.ics`, or everything to a JSON backup you can restore.
- **Follow a calendar by its link.** Paste an `https://` or `webcal://` link and its events appear beside yours, read-only, checked every hour while Daymark is open. If a check fails, the events stay and the calendar says why. **Most calendar hosts, Google and Outlook included, don't let web pages read their links.** For those there's a [tiny optional proxy](proxy) you can run yourself, or you can import a file instead. None is switched on by default, because whoever runs a proxy can read what passes through it.
- **Install it, use it offline.** The whole app is stored on the first visit, so it opens and saves with no connection. Installed, it can open `.ics` and `.csv` files from your computer, and take files shared from other Android apps. A new version waits until you say so. If an update is published while you have the page open, Daymark fetches the new version by itself, but never while you're filling something in.
- **Calendars with colours.** Add, rename, recolour, hide, "show only this" (`Alt`+click), export or delete each calendar.
- **Make your own theme.** Start from one of ten, then move the sliders or type a colour code; the calendar behind changes as you go. Every colour is generated in OKLCH and checked against WCAG on the exact values your screen gets. Pick a yellow too pale to read and it's drawn darker, and the panel says so. Light, dark and high contrast all come from the same choice.
- **Share a theme as a link.** The whole theme is in the link, so there's nothing to upload. Whoever opens it tries it on first and keeps it only if they want to. Themes save to a file too.
- **As dense as you like.** Three densities and four text sizes. Pinch, `Ctrl` + wheel or `+` `-` `0` stretch the hours, the time under your fingers stays put, and each view remembers its own zoom.
- **Find a free slot.** Press `F` for your open times, pick the ones to offer and copy them as text, in the other person's time zone if you like, or start an event in one.
- **Days without end.** Swipe or scroll sideways and the days keep coming, with their lines, dates and events already drawn, and settle on a day, a week or a month. The browser does the moving, so it follows your finger and keeps its momentum.
- **Touch, pen and folding screens.** On a phone, views sit in a tab bar under your thumb, dialogs rise as sheets, and Android's back button closes them. Hold an event for grips that change its length; pull a sheet down to close it. A pen draws events like a mouse does. On a folding screen the calendar keeps one half and your agenda or the open event takes the other, with nothing across the hinge.
- **See the speed for yourself.** Turn on the Craft meter in settings for live frame times and input delay, and a slow-motion switch for the animations.
- **Phone to 4K.** Checked at 18 screen sizes from 320 px to 3840 px. Phones get one or three days, the month or the agenda, and editing in a sheet that rises from the bottom; 4K scales everything up together.

## For other builders

The week view is a React component: drag, resize, keyboard, touch, pen, readable overlaps and time zones. You keep the events; it tells you what someone did to them.

```
npx shadcn@latest add https://shivamtrivedi95.github.io/daymark/r/week-view.json
```

Or [download the package](https://shivamtrivedi95.github.io/daymark/r/daymark-week.tgz) into your project and install the file:

```
npm install ./daymark-week.tgz
```

It's the same file Daymark draws its own week with, not a copy. It's been installed both ways into separate projects, one with no Tailwind and one with a clashing theme. **[Guide and live examples](https://shivamtrivedi95.github.io/daymark/docs/)**

## Underneath

- **Import that respects each app's quirks:** Windows time-zone names, Outlook's "Customized Time Zone", moved and cancelled repeats, `UNTIL` in UTC, `DURATION` instead of an end time. Each fixture file is imported, exported and imported again in the tests, with nothing lost. Parsing runs in a Web Worker, so a big file never freezes the page.
- **Repeats that survive daylight saving.** Rules are expanded on the wall clock of the event's own zone, so "every Monday 09:30 in London" stays at 09:30 in March and October.
- **Export** that opens everywhere, Outlook included, with time-zone definitions built from the browser's own zone data.

## Measured

Chrome, 1440 × 900, production build, Intel Core i7-1355U.

| Week with | Scrolling | Moving between weeks | Switching views | Long tasks over 50 ms |
|---|---|---|---|---|
| 300 events | 60 fps | 60 fps, slowest input 16 ms | 59–60 fps, slowest input 32–48 ms | 0 |
| 2,000 events | 60 fps | 59–60 fps, slowest input 16–32 ms | 48–60 fps, slowest input 48–168 ms | 0 |

A busy real week has 50 to 150 events. At 300, every run stays inside the budget. The 2,000-event week is a stress test. In phase 0 it froze the screen for up to 490–880 ms when changing weeks; now changing weeks drops at most a frame or two. A packed day draws its nearest events first and fills in once the sliding stops, and the calendar has a layer of its own, so moving it doesn't repaint it. Switching views at 2,000 is usually inside the 50 ms target, but a run in between can take up to 170 ms on a busy computer. Run it yourself with `npm run perf`.

- **JavaScript:** 200 KB gzipped on a first visit (budget 200 KB), plus 12 KB of CSS. The editor, menus, ⌘K, settings, themes, free slots, import and the agenda, month and year views load only when first used.
- **Accessibility:** axe finds no problems in light or dark, on desktop or phone, including the editor, ⌘K, search, quick add, settings, agenda, year, the theme editor, free slots, following a link and the component's guide.
- **Tests:** 229 unit tests (following links and keeping up with them, the proxy and what it refuses, the component's inputs, themes and their links, contrast as shown on screen, free time, dates, overlaps, repeats and splitting them, import, export, storage, undo, typed times, dates and events, reminders, search) and 130 browser tests (swiping through days and months with nothing blank, every dialog animating in and out, recovering when an update lands mid-visit, the editor opening in the middle, following a link, one the browser really refuses, the component on its own, making and sharing themes, zoom, swipes and pinches, emulated folding screens, drawing, dragging, editing, undoing, every view, ⌘K, search, quick add, time zones, importing and exporting, a reminder ringing, and opening offline, updating and receiving a shared file as an installed app).

## Plan

| Phase | What ships |
|---|---|
| 0. Foundations ✓ | Design tokens, theme engine, date and repeat engine, `.ics` import and export, storage, sample week, frame-time harness |
| 1. The week that feels right ✓ | Drag to create, move and resize; month view; event editing; undo; import and export in the interface |
| 2. Daily driver ✓ | "This and following" for repeats, time zones, reminders, search, quick add, agenda and year views, CSV import, install as an app |
| 3. Make it yours ✓ | Theme editor and theme links, density and zoom, foldable hinge layout, touch and pen polish, "find a free slot" |
| 4. For other builders ✓ | Follow calendar links, an optional proxy, the week view as an installable React component |

## Versions

| | | What changed |
|---|---|---|
| 0.4.1 | 24 Dec 2026 | A version history in the app |
| 0.4.0 | 24 Dec 2026 | Endless sideways swiping, dialogs that animate out, a phone tab bar, recovery from updates. Packed days stay in their column |
| 0.3.0 | 23 Dec 2026 | Quick add, search, time zones, reminders, agenda and year views, your own theme, free slots, offline use, and the week view as a React component |
| 0.2.0 | 22 Dec 2026 | Drag to create, move and resize. The editor, undo, month view, command menu, import and export |
| 0.1.0 | 22 Dec 2026 | Day, 3-day and week views, readable overlaps, repeats that survive the clock change, themes |

Open the menu under your calendars, or type "version" in the command menu to read the full list in the app. I numbered the first four afterwards, from the commit history.

## Built with AI

**AI writes fast. I think first, check everything, and own the result.**

I use AI extensively, and I'm responsible for everything here. I decide what to build, review the code, check the architecture and what the tests cover, then use it myself, because passing tests don't tell you how something feels.

To check it yourself: `npm test`, `npm run test:e2e` and `npm run perf`. The import files in the tests are imitations, so real exports are the next thing to verify.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build && npm run test:e2e
npm run build:week # the component, its registry item and the guide; part of build
npm run perf       # needs `npm run preview -- --port 4320` running
npm run size       # bundle budget, after a build
```

React 19, TypeScript, Vite, Tailwind v4, React Aria, Dexie (IndexedDB), ical.js and Temporal. Icons are [Phosphor](https://phosphoricons.com) (MIT). Animations are plain CSS, timed by React Aria so things leave as smoothly as they arrive.

## License

MIT
