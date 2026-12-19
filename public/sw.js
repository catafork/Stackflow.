// Dedicated static cache. Never intercept navigation, API, Auth or Firestore.
const cacheName = 'medi-static-v1'
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('medi-static-') && key !== cacheName) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const req = event.request,
    url = new URL(req.url)
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.search ||
    req.headers.has('Authorization') ||
    !/^\/(medi-(192|512)\.png|assets\/[\w.-]+-[\w-]{8}\.woff2)$/.test(url.pathname)
  )
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      const cached = await cache.match(req)
      if (cached) return cached
      const response = await fetch(req)
      if (
        response.ok &&
        !response.redirected &&
        /^(image\/png|font\/woff2)/.test(response.headers.get('content-type') || '')
      )
        await cache.put(req, response.clone()).catch(() => {})
      return response
    })(),
  )
})
