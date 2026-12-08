/* Immer zuerst vom Server, damit Updates sofort ankommen. Der Speicher hilft nur, wenn der Pi nicht antwortet. */
const CACHE = 'regal';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !(u.pathname === '/' || u.pathname.startsWith('/static/'))) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try { const r = await fetch(e.request); if (r.ok) c.put(u.pathname, r.clone()); return r; }
    catch (err) { const old = await c.match(u.pathname); if (old) return old; throw err; }
  })());
});
