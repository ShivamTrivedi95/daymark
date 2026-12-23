/*
  Daymark's optional proxy. It fetches one published calendar and hands it to the page that asked, because
  most calendar hosts don't let web pages read them directly.

  It's small on purpose, so you can read all of it before trusting it with your calendars:
  - Only the pages listed in ALLOWED_ORIGINS may use it.
  - It only returns calendars. Anything else is refused, so it's no use as a general relay.
  - It only fetches https addresses on the public internet, and checks again after every redirect.
  - It stores nothing and logs nothing. The address arrives in the request body, not the URL, because URLs
    end up in logs and a private calendar's address is its password.
*/

const DEFAULT_ORIGINS = 'https://shivamtrivedi95.github.io'
const MAX_BYTES = 10_000_000
const MAX_REDIRECTS = 5
const TIMEOUT = 20_000

/** An https address with an ordinary public name. IP addresses and internal names are refused outright. */
export function publicUrl(text) {
  let url
  try {
    url = new URL(String(text).trim())
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null
  // The URL parser has already turned forms like 0x7f.1 into a plain IPv4 address. IPv6 comes in brackets.
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return null
  if (/\.(local|localhost|internal|intranet|lan|home|corp|private|arpa|test|invalid|onion)$/.test(host)) return null
  return url
}

async function readCalendar(res) {
  if (Number(res.headers.get('content-length')) > MAX_BYTES) return { status: 413 }
  const reader = res.body?.getReader()
  if (!reader) return { status: 415 }
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    text += decoder.decode(value, { stream: true })
    const wrong = size > 200 && !/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)
    if (size > MAX_BYTES || wrong) {
      await reader.cancel()
      return { status: wrong ? 415 : 413 }
    }
  }
  text += decoder.decode()
  return /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text) ? { status: 200, text } : { status: 415 }
}

export async function handle(request, env = {}, get = fetch) {
  const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((o) => o.trim())
  const origin = request.headers.get('origin') ?? ''
  const ok = allowed.includes(origin)
  const reply = (status, body = '') =>
    new Response(body, {
      status,
      headers: {
        'content-type': status === 200 ? 'text/calendar; charset=utf-8' : 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        vary: 'origin',
        ...(ok && { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-expose-headers': 'x-daymark-proxy' }),
        // Tells Daymark a refusal came from the proxy itself, not from the calendar's site.
        ...(status === 403 && { 'x-daymark-proxy': 'refused' }),
      },
    })

  if (!ok) return reply(403, 'This proxy only answers the pages in its ALLOWED_ORIGINS.')
  if (request.method === 'OPTIONS') return reply(204, null)
  if (request.method !== 'POST') return reply(405, 'POST a calendar address.')
  const asked = await request.text()
  let url = asked.length < 4000 ? publicUrl(asked) : null
  if (!url) return reply(400, 'Send one https calendar address.')

  const signal = AbortSignal.timeout(TIMEOUT)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await get(url.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar, */*;q=0.5', 'user-agent': 'daymark-proxy' } })
      if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
        await res.body?.cancel()
        url = publicUrl(new URL(res.headers.get('location'), url).href)
        if (!url) return reply(502, 'It redirects somewhere this proxy won’t go.')
        continue
      }
      if (!res.ok) {
        await res.body?.cancel()
        return reply([404, 410].includes(res.status) ? 404 : [401, 403].includes(res.status) ? 401 : 502, 'The calendar’s site refused.')
      }
      const { status, text } = await readCalendar(res)
      // 200 with no calendar in it: Daymark reads that as “a web page, not a calendar”.
      return status === 415 ? reply(200, 'Not a calendar.') : reply(status, text)
    }
    return reply(502, 'Too many redirects.')
  } catch {
    return reply(504, 'The calendar’s site didn’t answer.')
  }
}

export default { fetch: (request, env) => handle(request, env) }
