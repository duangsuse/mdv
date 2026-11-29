// Stale-while-revalidate: every GET is answered from the cache at once and refreshed in the background,
// so whatever was read once (app files, index.json, documents, the icon font) keeps working offline.
const CACHE = 'mdv-v3'
const SHELL = ['./', 'index.html', 'en.tsv', 'vendor/mithril.js', 'vendor/minigfm.mjs',
  'src/store.js', 'src/md.js', 'src/nav.js', 'src/panes.js', 'src/tools.js', 'src/chat.js', 'src/chat-api.js', 'src/sh.js', 'src/chat.css', 'src/themes.css', 'src/md.css', 'src/ui.css']

addEventListener('install', e => { skipWaiting()
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u))))) })
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())))

addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET' || !req.url.startsWith('http')) return
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' })   // ?lang=… / ?mdroot=… share one shell
    const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {}); return res }, () => hit)
    e.waitUntil(fresh)
    return hit || fresh })) })
