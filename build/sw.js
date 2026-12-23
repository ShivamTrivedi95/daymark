/*
  Daymark offline. The whole app is stored when this installs, so it opens and works with no connection.
  A new version waits until you say so (or until every tab is closed): swapping files under an open page
  would break the parts it hasn't loaded yet.
*/
const CACHE = 'daymark-__VERSION__'
const SHARED = 'daymark-shared'
const FILES = __FILES__
const scope = new URL('./', self.location)

self.addEventListener('install', (e) =>
  e.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        FILES.map(async (f) => {
          // Files under assets/ carry a hash of their contents, so one kept by an earlier version is still right.
          const old = f.startsWith('assets/') && (await caches.match(new URL(f, scope)))
          const res = old || (await fetch(new URL(f, scope), { cache: f.startsWith('assets/') ? 'default' : 'no-cache' }))
          if (!res.ok) throw new Error(`${f}: ${res.status}`)
          await cache.put(new URL(f, scope), res)
        }),
      ),
    ),
  ),
)

self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('daymark-') && k !== CACHE && k !== SHARED) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)

self.addEventListener('message', (e) => e.data === 'update' && self.skipWaiting())

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  const path = url.pathname.slice(scope.pathname.length)
  // A file shared to Daymark from another app on Android arrives as a form post.
  if (e.request.method === 'POST' && path === 'share') return e.respondWith(keepShared(e.request))
  if (e.request.method !== 'GET') return
  if (e.request.mode === 'navigate') {
    if (path === '' || path === 'index.html') e.respondWith(caches.match(new URL('./', scope)).then((r) => r || fetch(e.request)))
    return
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(async (hit) => {
      if (hit) return hit
      const res = await fetch(e.request)
      // Letters outside Latin have their own font files, kept once they've been needed.
      if (res.ok && path.startsWith('assets/')) (await caches.open(CACHE)).put(e.request, res.clone())
      return res
    }),
  )
})

async function keepShared(request) {
  const file = (await request.formData()).get('file')
  if (file && typeof file !== 'string') {
    const cache = await caches.open(SHARED)
    await cache.put(new URL('shared-file', scope), new Response(file, { headers: { 'x-name': encodeURIComponent(file.name) } }))
  }
  return Response.redirect(new URL('./?shared', scope), 303)
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const { date } = e.notification.data ?? {}
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
      const open = all.find((c) => c.url.startsWith(scope.href))
      if (!open) return self.clients.openWindow(new URL(`./?date=${date}`, scope))
      open.postMessage({ type: 'goto', date })
      return open.focus()
    }),
  )
})
