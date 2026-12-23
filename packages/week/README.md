# daymark-week

The week view from [Daymark](https://shivamtrivedi95.github.io/daymark/), as a React component.

- **Drag** to move, resize or draw an event. Hold Alt to copy, Esc to cancel. It scrolls by itself near the edges.
- **Keyboard:** Alt + arrows move a focused event, Alt + Shift + arrows change its end, Delete deletes.
- **Touch and pen:** press and hold to lift an event, pull its grips to resize, swipe to change days, pinch to zoom.
- **Overlaps you can read:** later events are laid over earlier ones, so titles stay visible.
- **Time zones** done with Temporal, so events stay right when the clocks change.
- **Light and dark** with your page, and every text colour is checked for contrast.

It keeps no events of its own. You pass them in, and it tells you what someone did.

[Guide and live examples](https://shivamtrivedi95.github.io/daymark/docs/)

## Install

With shadcn, which copies the source into your project:

```
npx shadcn@latest add https://shivamtrivedi95.github.io/daymark/r/week-view.json
```

Or as a package: [download it](https://shivamtrivedi95.github.io/daymark/r/daymark-week.tgz) into your project, then install the file.

```
npm install ./daymark-week.tgz
```

## Use

```tsx
import { useState } from 'react'
import { WeekView, type WeekEvent } from 'daymark-week'
import 'daymark-week/style.css'

export function Schedule() {
  const [events, setEvents] = useState<WeekEvent[]>([
    { id: '1', title: 'Design review', start: '2027-03-02T10:00', end: '2027-03-02T11:00', color: 'violet' },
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
}
```

## Good to know

- Needs React 19. The shadcn version is plain source and works with React 18 too.
- Its parent needs a height.
- Repeating events have to be worked out first: pass each repeat as its own event.
- All-day events can be opened but not dragged yet.
- On a server it draws an empty frame, because "now" and the time zone are the reader's.

MIT
