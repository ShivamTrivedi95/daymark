# Daymark

**A calendar that feels instant. Bring your calendars from any app; everything stays in your browser.**

*A daymark is a beacon sailors steer by in daylight. This one is for steering your days.*

> Phase 1 of 4 is done: you can create, drag, edit and delete events, import your real calendar and export it again. Daily-driver features (reminders, search, time zones) come next.

**[Try it live](https://shivamtrivedi95.github.io/daymark/)**

It opens on a sample week built around today, so you can look around straight away. There is no account, no server and no tracking.

## What works today

- **Drag to create, move and resize.** Draw an event across empty time, drag it to another day, pull either edge to change its length. Times snap to 15 minutes, the grid scrolls when you reach its edge, `Esc` cancels mid-drag and holding `Alt` drops a copy. On touch, press and hold to pick an event up.
- **Edit in place.** Click an event for its details, press `E` to edit. Type times the way you say them (`930`, `2pm`, `noon`) and the end time follows the start. Repeats are offered to fit the date ("monthly on the last Tuesday"), and changes to a repeating event ask whether they're for this one or the whole series.
- **Undo for everything.** Every create, move, edit, delete, import and calendar change can be undone with `Z` or `⌘Z`, and redone with `⇧Z`. Each change shows a small bar with an Undo button.
- **Day, 3-day, week and month views.** Month view packs trips and other all-day events as bars across the days, lists timed events under them in start order, and folds the rest into "+N more" depending on how tall your screen is. Drag events between days there too.
- **⌘K for everything.** Every action by name, each showing its shortcut, plus "go to" any date you can type: `next fri`, `14 mar`, `in 2 weeks`. `?` lists every shortcut; they match Google Calendar's where one exists.
- **Bring your calendar in, take it out again.** Drop, pick or paste an `.ics` file from Google Calendar, Outlook, Apple Calendar, Proton, Fastmail or Thunderbird. You see what's inside before anything is saved, and events already there are skipped, so importing twice is safe. Export any calendar back to `.ics`, or everything to a JSON backup you can restore.
- **Calendars with colours.** Add, rename, recolour, hide, "show only this" (`Alt`+click), export or delete each calendar.
- **Themes generated from one colour.** Five curated themes in light and dark, plus high contrast. Every colour is generated in OKLCH and checked against WCAG while it's built, so no combination can make text unreadable.
- **Phone to 4K.** Checked at 18 screen sizes from 320 px to 3840 px. Phones get one or three days or the month, a bottom bar and editing in a sheet that rises from the bottom; 4K scales everything up together.

## Underneath

- **Import that respects each app's quirks:** Windows time-zone names, Outlook's "Customized Time Zone", moved and cancelled repeats, `UNTIL` in UTC, `DURATION` instead of an end time. Each fixture file is imported, exported and imported again in the tests, with nothing lost. Parsing runs in a Web Worker, so a big file never freezes the page.
- **Repeats that survive daylight saving.** Rules are expanded on the wall clock of the event's own zone, so "every Monday 09:30 in London" stays at 09:30 in March and October.
- **Export** that opens everywhere, Outlook included, with time-zone definitions built from the browser's own zone data.

## Measured

Chrome, 1440 × 900, production build, Intel Core i7-1355U.

| Week with | Scrolling | Moving between weeks | Switching views | Long tasks over 50 ms |
|---|---|---|---|---|
| 300 events | 60 fps | 60 fps, slowest input 32 ms | 60 fps, slowest input 48 ms | 0 |
| 2,000 events | 58 fps | worst task 68–88 ms | worst task 63–143 ms | 2–3 |

A busy real week has 50 to 150 events, and that stays inside budget. The 2,000-event week is a stress test. In phase 0 it froze the screen for up to 490–880 ms when changing weeks. Blocks are now drawn in small batches, nearest to what you're looking at first, so the worst stall is under 90 ms when changing weeks. Switching views still occasionally takes over 100 ms, mostly spent removing 1,400 blocks at once, so it's still over the 50 ms target. With the CPU slowed 4×, even the 300-event week goes over budget. Run it yourself with `npm run perf`.

- **JavaScript:** 199 KB gzipped on a first visit (budget 200 KB), plus 10 KB of CSS. The editor, menus, ⌘K, import and the `.ics` reader load only when first used.
- **Accessibility:** axe finds no problems in light or dark, on desktop or phone, including the editor and ⌘K.
- **Tests:** 123 unit tests (themes, dates, overlaps, repeats, import, export, storage, undo, moving and deleting repeats, typed times and dates) and 36 browser tests (drawing, dragging, editing, deleting and undoing, month view, ⌘K, importing and exporting).

## Plan

| Phase | What ships |
|---|---|
| 0. Foundations ✓ | Design tokens, theme engine, date and repeat engine, `.ics` import and export, storage, sample week, frame-time harness |
| 1. The week that feels right ✓ | Drag to create, move and resize; month view; event editing; undo; import and export in the interface |
| 2. Daily driver | "This and following" for repeats, time zones, reminders, search, quick add, agenda and year views, CSV import, install as an app |
| 3. Make it yours | Theme editor, foldable hinge layout, touch and pen polish, "find a free slot" |
| 4. For other builders | Subscribe to calendar links, the week view as an installable React component |

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build && npm run test:e2e
npm run perf       # needs `npm run preview -- --port 4320` running
npm run size       # bundle budget, after a build
```

React 19, TypeScript, Vite, Tailwind v4, React Aria, Dexie (IndexedDB), ical.js and Temporal.

## License

MIT
