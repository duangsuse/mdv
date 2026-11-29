// Stale-while-revalidate, nothing hard-coded: every same-or-cross-origin GET is answered from the cache at once and refreshed in the background,
// so whatever was read once (app files, index.json, documents, the icon font) keeps working offline. The first visit caches as it loads.
// Never on localhost (index.html does not register it there, and removes one registered earlier): development must see its edits.
const CACHE = 'mdv-2611291508', local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0$)/.test(location.hostname)

addEventListener('install', () => skipWaiting())
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE || local).map(k => caches.delete(k))))
    .then(() => local ? registration.unregister() : clients.claim())))

addEventListener('fetch', e => {
  const req = e.request
  if (local || req.method !== 'GET' || !req.url.startsWith('http')) return
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' })   // ?lang=… / ?mdroot=… share one shell
    const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {}); return res }, () => hit)
    e.waitUntil(fresh)
    return hit || fresh })) })
