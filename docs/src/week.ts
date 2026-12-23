import type { WeekEvent } from 'daymark-week'

/** The example events sit in the current week, so the page never looks out of date. */
const monday = new Date()
monday.setHours(0, 0, 0, 0)
monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))

export function at(day: number, clock: string) {
  const [h, m] = clock.split(':').map(Number)
  const d = new Date(monday)
  d.setDate(d.getDate() + day)
  d.setHours(h, m)
  return d
}

export const team: WeekEvent[] = [
  { id: 'plan', title: 'Plan the week', start: at(0, '9:30'), end: at(0, '10:15'), color: 'blue', repeats: true },
  { id: 'focus', title: 'Focus time', start: at(0, '13:00'), end: at(0, '16:00'), color: 'graphite', free: true },
  { id: 'interviews', title: 'Interviews', start: at(1, '10:00'), end: at(1, '13:00'), color: 'violet', location: 'Room 4' },
  { id: 'panel', title: 'Panel: Priya', start: at(1, '11:00'), end: at(1, '12:00'), color: 'pink' },
  { id: 'debrief', title: 'Debrief', start: at(1, '11:30'), end: at(1, '12:15'), color: 'orange', tentative: true },
  { id: 'critique', title: 'Design critique', start: at(2, '14:00'), end: at(2, '15:30'), color: 'teal', location: 'Studio' },
  { id: 'lunch', title: 'Lunch with Sam', start: at(3, '12:30'), end: at(3, '13:30'), color: 'green' },
  { id: 'launch', title: 'Launch', start: at(4, '10:00'), end: at(4, '11:00'), color: 'red', readOnly: true },
  { id: 'offsite', title: 'Team offsite', start: at(2, '0:00'), end: at(4, '0:00'), allDay: true, color: 'amber' },
]
