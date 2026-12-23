import { readText } from './data/backup'
import { stressCount } from './data/db'
import { startReminders, type Due } from './data/reminders'
import { msToDate, systemZone } from './engine/time'
import { getSettings, setSettings, type View } from './state/settings'
import { toast } from './state/toast'
import { timeRange } from './ui/format'

/*
  What Daymark does besides drawing a calendar: ringing reminders, working offline, and taking files
  handed over by the system. Loaded once the first screen is up, so none of it slows opening the app.
*/

export type Hooks = { onFile: (f: { name: string; text: string }) => void; onDate: (iso: string) => void; onNew: () => void }

type LaunchQueue = { setConsumer: (fn: (p: { files?: readonly { getFile: () => Promise<File> }[] }) => void) => void }
const zone = () => getSettings().timeZone ?? systemZone()
let started = false

export function startBackground(hooks: () => Hooks) {
  if (started) return
  started = true
  const file = async (f: Blob, name: string) => hooks().onFile({ name, text: await readText(f) })
  const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

  // Opened from a shortcut, a notification or a share.
  const params = new URLSearchParams(location.search)
  if (params.has('new')) hooks().onNew()
  const date = params.get('date')
  if (isDate(date)) hooks().onDate(date)
  const view = params.get('view')
  if (view === 'agenda' || view === 'month' || view === 'year') setSettings({ view: view as View })
  if (params.has('shared')) void takeShared(file)
  if (['new', 'date', 'view', 'shared'].some((k) => params.has(k))) history.replaceState(null, '', location.pathname)

  // "Open with Daymark" on a .ics file, once installed.
  ;(window as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(async ({ files }) => {
    const f = await files?.[0]?.getFile()
    if (f) await file(f, f.name)
  })

  if (stressCount) return
  void import('./data/follow').then((m) => m.startFollowing())
  startReminders(zone, (d) => void ring(d, hooks))
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => e.data?.type === 'goto' && isDate(e.data.date) && hooks().onDate(e.data.date))
    void goOffline().catch(() => {}) // Private windows can refuse storage; the app works the same without it.
  }
}

async function takeShared(file: (f: Blob, name: string) => Promise<void>) {
  const cache = await caches.open('daymark-shared')
  const res = await cache.match('./shared-file')
  if (!res) return
  await file(await res.blob(), decodeURIComponent(res.headers.get('x-name') ?? 'Shared calendar.ics'))
  await cache.delete('./shared-file')
}

/* -------------------------------------------------------------- offline */

async function goOffline() {
  const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
  const offer = (w: ServiceWorker | null) => {
    if (!w || !navigator.serviceWorker.controller) return // The first install has nothing to replace.
    toast('A new version of Daymark is ready', {
      label: 'Reload',
      run: () => {
        // Another tab has switched already, so there's no change left to wait for.
        if (w.state !== 'installed') return location.reload()
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
        w.postMessage('update')
      },
    }, 30_000)
  }
  if (reg.waiting) offer(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const w = reg.installing
    w?.addEventListener('statechange', () => w.state === 'installed' && offer(w))
  })
  // A calendar stays open for days, so look for a new version now and then.
  setInterval(() => void reg.update().catch(() => {}), 6 * 3_600_000)
}

/* ------------------------------------------------------------ reminders */

export function reminderText(d: Due, now: number, tz: string, hour12: boolean): string {
  const { o } = d
  const mins = Math.round((o.start - now) / 60_000)
  const soon = o.allDay ? '' : mins <= 0 ? 'Now' : mins < 60 ? `In ${mins} min` : mins < 1440 ? `In ${Math.round(mins / 60)} hr` : ''
  const day = msToDate(o.start, tz)
  const when = o.allDay ? 'All day' : timeRange(o.start, o.end, tz, hour12)
  const date = soon || day.equals(msToDate(now, tz)) ? '' : new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(o.start)
  return [soon, date, when, o.location].filter(Boolean).join(' · ')
}

async function ring(d: Due, hooks: () => Hooks) {
  const tz = zone()
  const title = d.o.title || '(No title)'
  const body = reminderText(d, Date.now(), tz, getSettings().hour12)
  const date = msToDate(d.o.start, tz).toString()
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted')
    return toast(`${title} · ${body}`, { label: 'Show', run: () => hooks().onDate(date) }, 60_000)
  const options: NotificationOptions = { body, tag: d.id, icon: './icons/192.png', data: { date } }
  // Phones only allow notifications through the service worker; a click there finds or opens the window.
  const reg = await navigator.serviceWorker?.getRegistration()
  if (reg?.active) return reg.showNotification(title, options)
  const n = new Notification(title, options)
  n.onclick = () => (window.focus(), hooks().onDate(date), n.close())
}
