# Daymark

**A calendar that feels instant. Bring your calendars from any app; everything stays in your browser.**

*A daymark is a beacon sailors steer by in daylight. This one is for steering your days.*

> Early days: this is phase 0 of 4. The week view, themes and the engine underneath are in place. Creating and editing events comes next.

**[Try it live](https://shivamtrivedi95.github.io/daymark/)**

It opens on a sample week built around today, so you can look around straight away. There is no account, no server and no tracking.

## What works today

- **Day, 3-day and week views.** Phones show one or three days, everything wider shows the week. `D`, `X` and `W` switch views, `J`/`K` move, `T` jumps to today, the same keys as Google Calendar.
- **Overlapping events that stay readable.** Events that start together sit side by side. One that starts later is laid on top of the earlier one, slightly indented, so both titles stay visible, like the best calendars do.
- **Event details.** Click any event for its time, repeat rule, location, calendar and a "Join call" button when it has a meeting link. On phones the details rise from the bottom edge.
- **Themes generated from one colour.** Five curated themes in light and dark, plus high contrast. Every colour is generated in OKLCH and checked against WCAG while it's built, so no combination can make text unreadable.
- **Phone to 4K.** Checked at 18 screen sizes from 320 px to 3840 px. On tall screens the hours grow to fill the window, and on 4K everything scales up together.

## Underneath (built, not yet in the interface)

- **Import from any calendar app.** An `.ics` reader tested against exports shaped like Google Calendar, Outlook, Apple Calendar, Proton, Fastmail and Thunderbird, including their quirks: Windows time-zone names, Outlook's "Customized Time Zone", moved and cancelled repeats, `UNTIL` in UTC, `DURATION` instead of an end time. Each file is imported, exported and imported again in the tests, with nothing lost.
- **Repeats that survive daylight saving.** Rules are expanded on the wall clock of the event's own zone, so "every Monday 09:30 in London" stays at 09:30 in March and October.
- **Export** that opens everywhere, Outlook included, with time-zone definitions built from the browser's own zone data.

## Measured

Chrome, 1440 × 900, production build, Intel Core i7-1355U.

| Week with | Scrolling | Moving between weeks | Switching views | Long tasks over 50 ms |
|---|---|---|---|---|
| 300 events | 60 fps | 60 fps, slowest input 32 ms | 60 fps, slowest input 48 ms | 0 |
| 2,000 events | 60 fps | up to 490 ms blocked | up to 240 ms blocked | 4–7 |

A busy real week has 50 to 150 events. The 2,000-event week is a stress test, and it is over budget when a whole week of blocks is drawn at once. That's the first thing phase 1 fixes. Run it yourself with `npm run perf`.

- **JavaScript:** 170 KB gzipped on a first visit, plus 6 KB of CSS. The Temporal polyfill (18 KB) only downloads in browsers that don't have Temporal built in.
- **Accessibility:** axe finds no problems in light or dark, on desktop or phone.
- **Tests:** 67 unit tests (themes, dates, overlaps, repeats, import, export, storage) and 27 browser tests.

## Plan

| Phase | What ships |
|---|---|
| 0. Foundations ✓ | Design tokens, theme engine, date and repeat engine, `.ics` import and export, storage, sample week, frame-time harness |
| 1. The week that feels right | Drag to create, move and resize; month view; event editing; undo; import and export in the interface |
| 2. Daily driver | Editing repeats, time zones, reminders, search, quick add, agenda and year views, CSV import, install as an app |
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
