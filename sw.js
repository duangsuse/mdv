// Stale-while-revalidate, nothing hard-coded: every same-or-cross-origin GET is answered from the cache at once and refreshed in the background,
// so whatever was read once (app files, index.json, documents, the icon font) keeps working offline. The first visit caches as it loads.
// Two caches: the app's own code (pages, scripts, styles) lives in CACHE, whose name changes with every release (see .githooks/pre-commit) and whose
// predecessors are deleted on activate; everything it reads (documents, index.json, translations, fonts) lives in RES, which has no version and survives upgrades.
// The single-file build (tools/pkg.sh, chat/mdv.htm) carries this file and can write it beside itself (settings, File System Access); its CACHE name becomes the build's hash.
// Never on localhost (index.html does not register it there, and removes one registered earlier): development must see its edits.
const CACHE = 'mdv-2612242221', RES = 'res', RES_MAX = 400, local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0$)/.test(location.hostname)
const code = req => req.mode === 'navigate' || (new URL(req.url).origin === location.origin && /\.(m?js|css|html)$/.test(new URL(req.url).pathname))   // .mjs: vendor modules ship with the code

addEventListener('install', () => skipWaiting())
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => local || (k !== CACHE && k !== RES)).map(k => caches.delete(k))))
    .then(() => local ? registration.unregister() : clients.claim())))

addEventListener('fetch', e => {
  const req = e.request
  if (req.destination === 'video') return   // let the browser fetch and seek with byte ranges, without the app cache
  if (local || req.method !== 'GET' || !req.url.startsWith('http') || req.url === location.href.split('?')[0]) return   // sw.js itself: always the server's (the settings compare it with the page's own copy)
  e.respondWith(caches.open(code(req) ? CACHE : RES).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' })   // ?lang=… / ?mdroot=… share one shell
    // opaque (no-cors cross-origin) answers are not kept: a failure cannot be told from a success, and it would replace a good copy. RES is trimmed to its RES_MAX newest (a re-put moves an entry to the end).
    const fresh = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()).then(() => code(req) || cache.keys().then(ks => ks.slice(0, Math.max(0, ks.length - RES_MAX)).forEach(k => cache.delete(k)))).catch(() => {}); return res }, () => hit ?? Response.error())
    e.waitUntil(fresh)
    return hit || fresh })) })
