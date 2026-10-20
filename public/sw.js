// TUR Pitlane service worker: offline app shell + push notifications.
const CACHE = 'pitlane-v2'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (self.location.hostname === 'localhost') return // no caching while developing
  if (url.pathname.startsWith('/__/')) return // Firebase auth helper pages

  // Pages: network first so updates show up straight away, cached copy when offline.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        const cache = await caches.open(CACHE)
        cache.put('/', res.clone())
        return res
      } catch {
        return (await caches.match('/')) || Response.error()
      }
    })())
    return
  }

  // Built files and icons: cache first (file names change when content changes).
  event.respondWith((async () => {
    const cached = await caches.match(req)
    if (cached) return cached
    const res = await fetch(req)
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone())
    return res
  })())
})

// Push messages are sent by the Cloudflare Worker through Firebase Cloud Messaging.
self.addEventListener('push', (event) => {
  let payload = {}
  try { payload = event.data ? event.data.json() : {} } catch { /* not JSON */ }
  const data = payload.data || payload.notification || payload
  const title = data.title || 'TUR Pitlane'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || 'workshop',
    renotify: true,
    data: { url: data.url || '/' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((w) => new URL(w.url).origin === self.location.origin)
    if (existing) {
      // Open the page the notification is about (e.g. Task Manager) in the already-open app.
      if (url.includes('#') && existing.navigate) await existing.navigate(url).catch(() => {})
      return existing.focus()
    }
    return self.clients.openWindow(url)
  })())
})
