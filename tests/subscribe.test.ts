import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handle, publicUrl } from '../proxy/worker.js'
import { db } from '../src/data/db'
import { deleteOccurrence, keepCalendar, moveOccurrence, resetHistory, saveEvent, undo } from '../src/data/mutations'
import { cleanLink, EVERY, fetchLink, isDue, planFollow, refreshCalendar } from '../src/data/subscribe'
import { parseIcs } from '../src/engine/ics'
import { expand } from '../src/engine/recurrence'

const LON = 'Europe/London'
const event = (uid: string, title: string, extra = '') => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20270301T000000Z\r\nDTSTART:20270302T090000Z\r\nDTEND:20270302T100000Z\r\nSUMMARY:${title}\r\n${extra}END:VEVENT\r\n`
const ics = (...events: string[]) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\n${events.join('')}END:VCALENDAR\r\n`
const parse = async (t: string) => parseIcs(t, LON)
const LINK = 'https://calendar.example.com/team.ics'
const answer = (body: string, init?: ResponseInit) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, init)))

describe('links people paste', () => {
  it('accepts webcal, http and bare addresses', () => {
    expect(cleanLink('webcal://p1.icloud.com/x')).toBe('https://p1.icloud.com/x')
    expect(cleanLink(' http://a.com/b.ics ')).toBe('https://a.com/b.ics')
    expect(cleanLink('a.com/b.ics')).toBe('https://a.com/b.ics')
    expect(cleanLink('http://localhost:99/b.ics')).toBe('http://localhost:99/b.ics')
  })
  it('refuses everything else', () => {
    for (const bad of ['', 'hello there', 'javascript:alert(1)', 'file:///c:/x', 'https://user:pw@a.com/x', 'intranet']) expect(cleanLink(bad), bad).toBeNull()
  })
  it('keeps only web addresses as an event’s link', () => {
    const [a, b] = parseIcs(ics(event('a', 'A', 'URL:javascript:alert(1)\r\n'), event('b', 'B', 'URL:https://x.com/1\r\n')), LON).events
    expect(a.url).toBeUndefined()
    expect(b.url).toBe('https://x.com/1')
  })
})

describe('reading a link', () => {
  it('asks directly first, then through the proxy with the address in the body', async () => {
    const calls: [string, RequestInit][] = []
    vi.stubGlobal('fetch', async (u: string, o: RequestInit) => {
      calls.push([u, o])
      if (u === LINK) throw new TypeError('Failed to fetch')
      return new Response(ics(event('a', 'A')))
    })
    await expect(fetchLink(LINK, null)).rejects.toMatchObject({ kind: 'blocked' })
    expect((await fetchLink(LINK, 'https://proxy.example')).proxied).toBe(true)
    expect(calls.at(-1)).toMatchObject(['https://proxy.example', { method: 'POST', body: LINK }])
    expect(calls.every(([, o]) => o.credentials === 'omit' && o.referrerPolicy === 'no-referrer')).toBe(true)
  })
  it('says what went wrong', async () => {
    answer('<!doctype html>Sign in')
    await expect(fetchLink(LINK, null)).rejects.toMatchObject({ kind: 'format' })
    for (const [status, kind] of [[404, 'missing'], [403, 'private'], [500, 'server']] as const) {
      answer('', { status })
      await expect(fetchLink(LINK, null)).rejects.toMatchObject({ kind })
    }
  })
})

describe('a followed calendar', () => {
  let id: string
  const events = () => db.events.where('calendarId').equals(id).toArray()
  beforeEach(async () => {
    await db.events.clear()
    await db.calendars.clear()
    resetHistory()
    const plan = planFollow(await parse(ics(event('a', 'Standup'), event('b', 'Retro'))), LINK, false, 'Team', 'teal', 0)
    id = plan.calendar.id
    await db.calendars.add(plan.calendar)
    await db.events.bulkAdd(plan.events)
  })

  it('matches what is published, keeping rows that did not change', async () => {
    const before = await events()
    answer(ics(event('a', 'Standup'), event('b', 'Retro, moved'), event('c', 'New')))
    expect(await refreshCalendar(db, id, null, parse)).toEqual({ changed: 2 })
    const after = await events()
    expect(after.map((e) => e.title).sort()).toEqual(['New', 'Retro, moved', 'Standup'])
    for (const uid of ['a', 'b']) expect(after.find((e) => e.uid === uid)!.id).toBe(before.find((e) => e.uid === uid)!.id)
    answer(ics(event('c', 'New')))
    await refreshCalendar(db, id, null, parse)
    expect((await events()).map((e) => e.title)).toEqual(['New'])
    expect((await refreshCalendar(db, id, null, parse)).changed).toBe(0)
  })
  it('keeps its events when a check fails, and tries again sooner', async () => {
    answer('<html>Sign in</html>')
    expect(await refreshCalendar(db, id, null, parse)).toEqual({ changed: 0, error: 'format' })
    expect(await events()).toHaveLength(2)
    const c = (await db.calendars.get(id))!
    expect(c.link!.error).toBe('format')
    expect(isDue(c, Date.now() + EVERY / 2)).toBe(true)
    answer(ics(event('a', 'Standup'), event('b', 'Retro')))
    await refreshCalendar(db, id, null, parse)
    expect((await db.calendars.get(id))!.link!.error).toBeUndefined()
    expect(isDue((await db.calendars.get(id))!, Date.now() + EVERY / 2)).toBe(false)
  })
  it('does nothing if it was removed while checking', async () => {
    vi.stubGlobal('fetch', async () => (await db.calendars.delete(id), await db.events.clear(), new Response(ics(event('z', 'Ghost')))))
    await refreshCalendar(db, id, null, parse)
    expect(await db.events.count()).toBe(0)
  })
  it('can’t be edited, but its events can be copied out', async () => {
    const [o] = expand(await events(), 0, 4e12, LON)
    await moveOccurrence(o, o.start + 3_600_000, o.end + 3_600_000, LON)
    await deleteOccurrence(o, LON)
    await saveEvent({ title: 'x', allDay: false, calendarId: id, start: '2027-03-02T09:00:00', end: '2027-03-02T10:00:00' }, LON)
    expect((await events()).map((e) => e.start)).toEqual(['2027-03-02T09:00:00', '2027-03-02T09:00:00'])
    await db.calendars.add({ id: 'own', name: 'Mine', color: 'blue', visible: true, order: 1, createdAt: 0 })
    await moveOccurrence(o, o.start, o.end, LON, { copy: true })
    expect(await db.events.where('calendarId').equals('own').count()).toBe(1)
  })
  it('can become your own copy, and undo follows it again', async () => {
    await keepCalendar(id)
    expect((await db.calendars.get(id))!.link).toBeUndefined()
    await undo()
    expect((await db.calendars.get(id))!.link!.url).toBe(LINK)
  })
  it('a first event of your own brings a calendar with it', async () => {
    await saveEvent({ title: 'Mine', allDay: false, calendarId: '', start: '2027-03-02T09:00:00', end: '2027-03-02T10:00:00' }, LON)
    const own = (await db.calendars.toArray()).find((c) => !c.link)!
    expect((await db.events.where('calendarId').equals(own.id).first())!.title).toBe('Mine')
    await undo()
    expect(await db.calendars.count()).toBe(1)
  })
})

describe('the proxy', () => {
  const page = 'https://shivamtrivedi95.github.io'
  const ask = (body: string, get: typeof fetch, origin = page, method = 'POST') => handle(new Request('https://proxy.example/', { method, headers: { origin }, ...(method === 'POST' && { body }) }), {}, get)
  const never = (async () => { throw new Error('should not be fetched') }) as typeof fetch

  it('passes a calendar on to an allowed page', async () => {
    const res = await ask(LINK, (async () => new Response(ics(event('a', 'A')))) as typeof fetch)
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe(page)
    expect(await res.text()).toContain('SUMMARY:A')
  })
  it('refuses other pages and other methods', async () => {
    expect((await ask(LINK, never, 'https://evil.example')).status).toBe(403)
    expect((await ask('', never, page, 'GET')).status).toBe(405)
  })
  it('refuses private and odd addresses', () => {
    for (const bad of ['http://a.com/x', 'https://127.0.0.1/', 'https://0x7f.1/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/', 'https://localhost./', 'https://router.local/', 'https://metadata.google.internal/', 'https://metadata.google.internal./', 'https://a.com:8443/', 'https://u:p@a.com/', 'ftp://a.com/', 'nonsense'])
      expect(publicUrl(bad), bad).toBeNull()
    expect(publicUrl(LINK)?.href).toBe(LINK)
  })
  it('checks every redirect', async () => {
    const to = (location: string) => (async (u: string) => (u === LINK ? new Response(null, { status: 302, headers: { location } }) : new Response(ics()))) as unknown as typeof fetch
    expect((await ask(LINK, to('https://169.254.169.254/latest'))).status).toBe(502)
    expect((await ask(LINK, to('/other.ics'))).status).toBe(200)
    expect((await ask(LINK, to(LINK))).status).toBe(502)
  })
  it('never passes on anything but a calendar', async () => {
    const res = await ask(LINK, (async () => new Response('<html>' + 'secret '.repeat(500))) as typeof fetch)
    expect(await res.text()).toBe('Not a calendar.')
  })
})
