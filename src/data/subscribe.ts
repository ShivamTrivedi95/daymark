import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow, EventRow, LinkError } from '../engine/model'
import type { EventColor } from '../theme/engine'
import type { DaymarkDB } from './db'

/*
  Following a calendar by its link. The events belong to whoever publishes them, so here they're read-only,
  and each check makes this copy match the published one.

  Browsers only let a page read another site when that site allows it, and most calendar hosts don't. So
  Daymark asks directly first, and if that's refused it can go through a small proxy (see /proxy). There is
  no proxy set up by default: whoever runs one can read the calendars that pass through it, so it should be yours.
*/

export type { LinkError }

export class LinkProblem extends Error {
  kind: LinkError
  constructor(kind: LinkError) {
    super(kind)
    this.kind = kind
  }
}

const MAX = 20_000_000

/** Accepts what people paste: webcal://, http://, or an address without its https://. Null if it can't be a link. */
export function cleanLink(input: string): string | null {
  const text = input.trim().replace(/^<|>$/g, '')
  if (!text || /\s/.test(text)) return null
  const full = /^webcals?:\/\//i.test(text) ? text.replace(/^webcals?/i, 'https') : /^[a-z][\w+.-]*:\/\//i.test(text) ? text.replace(/^http:/i, 'https:') : `https://${text}`
  try {
    const url = new URL(full)
    // A page on this computer may be read over plain http, for trying things out.
    if (/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(text)) url.protocol = 'http:'
    if (!/^https?:$/.test(url.protocol) || !(url.hostname.includes('.') || url.hostname === 'localhost') || url.username) return null
    return url.href
  } catch {
    return null
  }
}

async function read(res: Response, proxied: boolean): Promise<string> {
  if (res.status === 404 || res.status === 410) throw new LinkProblem('missing')
  if (res.status === 401 || res.status === 403) throw new LinkProblem(proxied && res.headers.has('x-daymark-proxy') ? 'proxy' : 'private')
  if (res.status === 413 || Number(res.headers.get('content-length')) > MAX) throw new LinkProblem('big')
  if (!res.ok) throw new LinkProblem('server')
  const text = await res.text()
  if (text.length > MAX) throw new LinkProblem('big')
  // Links that need a sign-in answer with a web page instead of a calendar.
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) throw new LinkProblem('format')
  return text
}

/** The calendar's text, and whether it had to come through the proxy. */
export async function fetchLink(url: string, proxy: string | null, viaProxy = false): Promise<{ text: string; proxied: boolean }> {
  const options: RequestInit = { credentials: 'omit', cache: 'no-cache', referrerPolicy: 'no-referrer' }
  if (!viaProxy || !proxy) {
    let res: Response | null = null
    try {
      res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) })
    } catch {
      // The browser doesn't say why it failed: refused by the site, a wrong address, and no connection look the same.
      if (navigator.onLine === false) throw new LinkProblem('offline')
      if (!proxy) throw new LinkProblem('blocked')
    }
    if (res) return { text: await read(res, false), proxied: false }
  }
  let res: Response
  try {
    // Sent in the body, because addresses in a URL end up in server logs, and a private calendar's address is its password.
    res = await fetch(proxy!, { ...options, method: 'POST', body: url, signal: AbortSignal.timeout(30_000) })
  } catch {
    throw new LinkProblem(navigator.onLine === false ? 'offline' : 'proxy')
  }
  return { text: await read(res, true), proxied: true }
}

export function linkMessage(kind: LinkError | undefined): string {
  switch (kind) {
    case 'blocked': return 'This site doesn’t let other web pages read its calendars.'
    case 'proxy': return 'Your proxy didn’t answer, or doesn’t allow this page.'
    case 'missing': return 'There’s no calendar at this address any more.'
    case 'private': return 'This calendar is private. Use its secret address instead.'
    case 'offline': return 'You’re offline.'
    case 'format': return 'This address opens a web page, not a calendar.'
    case 'big': return 'This calendar is too big to follow.'
    default: return 'The site had a problem. Try again later.'
  }
}

/* ------------------------------------------------------------- keeping up */

const keyOf = (e: Pick<EventRow, 'uid' | 'recurrenceId'>) => `${e.uid}|${e.recurrenceId ?? ''}`
const IGNORED = new Set(['id', 'calendarId', 'createdAt', 'updatedAt'])
const same = (a: object, b: object) => {
  const flat = (o: object) => JSON.stringify(Object.entries(o).filter(([k, v]) => !IGNORED.has(k) && v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)))
  return flat(a) === flat(b)
}

/** What has to change here to match the published calendar. Events that didn't change keep their row, so an open one stays open. */
export function diffEvents(have: EventRow[], published: ParsedCalendar['events'], calendarId: string, now: number) {
  const old = new Map(have.map((e) => [keyOf(e), e]))
  const put: EventRow[] = []
  for (const e of published) {
    const was = old.get(keyOf(e))
    old.delete(keyOf(e))
    if (!was) put.push({ ...e, id: crypto.randomUUID(), calendarId, createdAt: now, updatedAt: now })
    else if (!same(was, e)) put.push({ ...e, id: was.id, calendarId, createdAt: was.createdAt, updatedAt: now })
  }
  return { put, del: [...old.values()].map((e) => e.id) }
}

/** A new followed calendar and its events, ready to save. */
export function planFollow(parsed: ParsedCalendar, url: string, proxied: boolean, name: string, color: EventColor, order: number) {
  const now = Date.now()
  const calendar: CalendarRow = { id: crypto.randomUUID(), name, color, visible: true, order, source: { kind: 'link', name: new URL(url).hostname, app: parsed.app, importedAt: now }, link: { url, proxied, checkedAt: now, updatedAt: now }, createdAt: now }
  return { calendar, events: diffEvents([], parsed.events, calendar.id, now).put }
}

type Parse = (text: string) => Promise<ParsedCalendar>

/**
 * Checks one followed calendar and makes its events match. Not an undoable step: nobody here made the change.
 * A failed check keeps the events already here and notes what went wrong.
 */
export async function refreshCalendar(database: DaymarkDB, id: string, proxy: string | null, parse: Parse): Promise<{ changed: number; error?: LinkError }> {
  const link = (await database.calendars.get(id))?.link
  if (!link) return { changed: 0 }
  // Only the link's own fields are written, and only if it's still the same link: the calendar may have been renamed or removed meanwhile.
  const note = (patch: Partial<typeof link>) =>
    database.calendars.where('id').equals(id).modify((c) => void (c.link?.url === link.url && (c.link = { ...c.link, ...patch })))
  try {
    const { text, proxied } = await fetchLink(link.url, proxy, link.proxied)
    const parsed = await parse(text)
    return await database.transaction('rw', database.calendars, database.events, async () => {
      const now = Date.now()
      if ((await database.calendars.get(id))?.link?.url !== link.url) return { changed: 0 }
      const { put, del } = diffEvents(await database.events.where('calendarId').equals(id).toArray(), parsed.events, id, now)
      if (del.length) await database.events.bulkDelete(del)
      if (put.length) await database.events.bulkPut(put)
      await note({ proxied, checkedAt: now, error: undefined, ...((put.length || del.length) && { updatedAt: now }) })
      return { changed: put.length + del.length }
    })
  } catch (e) {
    const error = e instanceof LinkProblem ? e.kind : 'format'
    await note({ checkedAt: Date.now(), error })
    return { changed: 0, error }
  }
}

/** How often followed calendars are checked. Google itself only updates its published copies every few hours. */
export const EVERY = 60 * 60_000
const RETRY = 10 * 60_000

export const isDue = (c: CalendarRow, now: number) => !!c.link && now - c.link.checkedAt >= (c.link.error ? RETRY : EVERY)
