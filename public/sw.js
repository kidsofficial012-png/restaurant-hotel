// Keeps the app screen openable offline. Database requests are never cached.
const CACHE = 'app-v1'
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.add('/'))); self.skipWaiting() })
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())) })
const keep = (key, res) => { if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)) } return res }
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then(res => keep('/', res)).catch(() => caches.match('/')))
  else if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => keep(e.request, res))))
})
