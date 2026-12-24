/* What changed in each version, newest first. The first one is the version you're using. A test keeps package.json and the README in step. */

export type Change = { kind: 'New' | 'Better' | 'Fixed' | 'Removed'; what: string }
export type Version = { number: string; date: string; name: string; changes: Change[] }

export const VERSIONS: Version[] = [
  { number: '0.4.1', date: '2026-12-24', name: 'See what changed', changes: [
    { kind: 'New', what: 'This version history. It’s in the menu under your calendars, and in the command menu.' },
  ] },
  { number: '0.4.0', date: '2026-12-24', name: 'Days without end', changes: [
    { kind: 'New', what: 'Swipe or scroll sideways and the days keep coming, with their events already drawn.' },
    { kind: 'New', what: 'On a phone, views sit in a bar under your thumb, and Android’s back button closes what’s open.' },
    { kind: 'New', what: 'If an update is published while you’re here, Daymark fetches it by itself. Never while you’re filling something in.' },
    { kind: 'Better', what: 'Dialogs and menus leave as smoothly as they arrive.' },
    { kind: 'Better', what: 'A month with 5,000 events opens without a freeze.' },
    { kind: 'Fixed', what: 'Events on very packed days spilled into the next day.' },
    { kind: 'Fixed', what: 'The date could run ahead by itself when the scrollbar took up room.' },
  ] },
  { number: '0.3.0', date: '2026-12-23', name: 'Every day, made yours', changes: [
    { kind: 'New', what: 'Add an event in one line, search every calendar, see a second time zone and get reminders.' },
    { kind: 'New', what: 'Agenda and year views, and “this and later” for repeating events.' },
    { kind: 'New', what: 'Make your own theme and share it as a link.' },
    { kind: 'New', what: 'Find a free slot, stretch the hours, and choose how dense the week is.' },
    { kind: 'New', what: 'Follow a calendar by its link, install Daymark as an app and use it offline.' },
    { kind: 'New', what: 'The week view as a React component other projects can use.' },
    { kind: 'Better', what: 'The event editor opens in the middle of the screen. It used to run off the bottom.' },
  ] },
  { number: '0.2.0', date: '2026-12-22', name: 'The week that feels right', changes: [
    { kind: 'New', what: 'Draw, move and resize events by dragging, and undo every change.' },
    { kind: 'New', what: 'An editor that understands times the way you type them.' },
    { kind: 'New', what: 'The month view, and a command menu that can go to any date.' },
    { kind: 'New', what: 'Bring in an .ics calendar, take it out again, and keep a backup.' },
    { kind: 'Better', what: 'In a test week with 2,000 events, the longest freeze when changing weeks went from 880 ms to under 150.' },
  ] },
  { number: '0.1.0', date: '2026-12-22', name: 'A first week', changes: [
    { kind: 'New', what: 'Day, 3-day and week views, with overlapping events you can still read.' },
    { kind: 'New', what: 'Repeating events that keep their time when the clocks change.' },
    { kind: 'New', what: 'Five themes in light and dark, each checked for contrast.' },
  ] },
]
