// Only index.json uses stale-while-revalidate. A logo click reloads the article, index and cached chats (sh.js refresh: a 404 evicts a chat from RES).
// Everything else is cache-first. The app shell is cached as a whole on install and only changes with CACHE (.githooks/pre-commit and tools/pkg.sh).
const CACHE = 'mdv-2612301045', RES = 'res', IMG = 'images-fifo', FONT = 'fonts', RES_MAX = 400, IMG_BYTES = 20_000_000
// Every file the app can ask for (written by the pre-commit hook). Empty in the single-file build: the shell is then the page itself.
const SHELL = ['./', 'en.tsv', 'manifest.webmanifest', 'src/chat/chat-api.js', 'src/chat/chat-cmds.js', 'src/chat/chat-run.js', 'src/chat/chat-tools.js', 'src/chat/chat-view.js', 'src/chat/chat.css', 'src/chat/chat.js', 'src/chat/mock.js', 'src/fmt/mathcopy.js', 'src/fmt/md.css', 'src/fmt/md.js', 'src/fmt/pyexpander.css', 'src/fmt/pyexpander.js', 'src/header.js', 'src/io/changes.js', 'src/io/docs.js', 'src/io/sh.js', 'src/kit.js', 'src/nav.js', 'src/settings.js', 'src/store.js', 'src/themes.css', 'src/tts-api.js', 'src/tts-text.js', 'src/tts.js', 'src/ui.css', 'src/util.js', 'vendor/fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'vendor/fonts/bitter-latin-wght-normal.woff2', 'vendor/fonts/jetbrains-mono-latin-wght-normal.woff2', 'vendor/fonts/lexend-latin-wght-normal.woff2', 'vendor/fonts/newsreader-latin-wght-normal.woff2', 'vendor/fonts/nunito-latin-wght-normal.woff2', 'vendor/fonts/opendyslexic-latin-400-normal.woff2', 'vendor/fonts/opendyslexic-latin-700-normal.woff2', 'vendor/fonts/piazzolla-latin-wght-normal.woff2', 'vendor/gpu-lexer.js', 'vendor/logo.svg', 'vendor/mithril.min.js', 'vendor/nutshell.png', 'vendor/pi.mjs', 'vendor/quikdown.esm.min.js', 'vendor/sugar-high.js']
const shell = new Set(SHELL.map(p => new URL(p, location).href)), home = new URL('./', location).href
const pageKey = url => url.split(/[?#]/)[0].replace(/\/index\.html$/, '/')
const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0$)/.test(location.hostname)
const imagePath = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i
const imgIndex = 'https://mdv-cache.invalid/image-index'
const cancel = res => { void res?.body?.cancel().catch(() => {}) }
const ok = res => res.ok && res.status !== 206

// Count decoded bytes; compressed Content-Length and opaque responses cannot describe the cached body.
const sizeOf = async res => {
  const len = Number(res.headers.get('content-length') ?? NaN)
  if (Number.isSafeInteger(len) && len >= 0 && res.type === 'basic' && !res.headers.has('content-encoding')) return len
  if (!res.body) return 0
  const reader = res.clone().body.getReader()
  for (let n = 0;;) { const { done, value } = await reader.read()
    if (done) return n
    if ((n += value.byteLength) > IMG_BYTES) { void reader.cancel().catch(() => {}); return n } }
}

// FIFO: serialize inserts, not reads. Recording bytes before the body means an interrupted write can only overcount.
let imageWrites = Promise.resolve()
const storeImage = async (cache, req, res) => {
  const size = await sizeOf(res)
  if (size > IMG_BYTES) return cancel(res)
  const write = imageWrites.then(async () => {
    const fifo = new Map(await (await cache.match(imgIndex))?.json())
    const drop = async url => { await cache.delete(url, { ignoreVary: true }); fifo.delete(url) }
    if (fifo.has(req.url)) await drop(req.url)
    let bytes = size
    for (const n of fifo.values()) bytes += n
    for (const [url, n] of fifo) { if (bytes <= IMG_BYTES) break; await drop(url); bytes -= n }
    await cache.put(imgIndex, Response.json([...fifo.set(req.url, size)]))
    await cache.put(req, res)
  })
  imageWrites = write.catch(() => {})
  return write
}

// Try a readable public image first. Without CORS the original request can still render, but cannot be sized or cached.
const loadImage = async req => {
  if (req.mode === 'no-cors' && new URL(req.url).origin !== location.origin) {
    const res = await fetch(req, { mode: 'cors', credentials: 'omit' }).catch(() => null)
    if (res && ok(res)) return res
    cancel(res)
  }
  return fetch(req).catch(() => Response.error())
}

const store = async (cache, req, res, capped) => {
  await cache.put(req, res)
  if (capped) { const keys = await cache.keys(); await Promise.all(keys.slice(0, Math.max(0, keys.length - RES_MAX)).map(k => cache.delete(k))) }
}

// The whole shell or nothing: until every file is in (addAll), straight from the server, the old worker and its cache stay.
addEventListener('install', e => e.waitUntil((async () => {
  if (!local) {
    const cache = await caches.open(CACHE), fresh = u => new Request(u, { cache: 'reload' })
    if (SHELL.length) await cache.addAll([...shell].map(fresh))
    else {   // single-file build: the open pages and those the previous version kept (a file since removed may fail, not all of them)
      const open = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).map(c => c.url)
      const kept = await Promise.all((await caches.keys()).filter(k => k.startsWith('mdv-')).map(async k => (await (await caches.open(k)).keys()).map(r => r.url)))
      const pages = new Set([...open, ...kept.flat()].map(pageKey).filter(u => u.startsWith(registration.scope) && /(\/|\.html?)$/.test(u)))
      const got = await Promise.allSettled([...pages].map(u => cache.add(fresh(u))))
      if (got.length && !got.some(r => r.status === 'fulfilled')) throw got[0].reason
    }
  }
  await skipWaiting()
})()))
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(async keys => {
    const ours = k => k.startsWith('mdv-') || local && [RES, IMG, FONT].includes(k)   // other apps share the origin
    await Promise.all(keys.filter(k => ours(k) && (local || k !== CACHE)).map(k => caches.delete(k)))
    if (local) return registration.unregister()
    if (!keys.includes(IMG)) {   // discard images in the old generic resource cache, not the documents
      const cache = await caches.open(RES)
      await Promise.all((await cache.keys()).map(async req => {
        const res = await cache.match(req)
        if (imagePath.test(new URL(req.url).pathname) || res?.headers.get('content-type')?.startsWith('image/')) await cache.delete(req, { ignoreVary: true })
        cancel(res)
      }))
      await caches.open(IMG)
    }
    return clients.claim()
  })))

const indexLoads = new Map()  // an earlier SWR fetch must not overwrite a later explicit refresh
addEventListener('fetch', e => {
  const req = e.request, { origin, pathname } = new URL(req.url)
  if (local || req.method !== 'GET' || !req.url.startsWith('http') || req.url === location.href.split('?')[0]) return
  if (req.destination === 'video' || req.headers.has('range') || req.url === imgIndex) return
  const nav = req.mode === 'navigate', own = shell.has(req.url)
  // Fonts and their CDN stylesheets (versions pinned) outlive releases, and are never evicted.
  const font = !own && (req.destination === 'font' || req.destination === 'style' && origin !== location.origin)
  const code = !font && (own || nav || /^(script|style|worker|sharedworker)$/.test(req.destination) || (origin === location.origin && /\.(m?js|css|html?)$/.test(pathname)))
  const other = !code && !font
  const image = other && (req.destination === 'image' || imagePath.test(pathname))
  const index = other && !image && /\/index\.json$/i.test(pathname)
  const article = other && !image && /\.md$/i.test(pathname)
  const refresh = (index || article) && req.cache === 'reload'
  const name = font ? FONT : code ? CACHE : image ? IMG : RES, capped = name === RES
  const at = nav && pageKey(req.url) === home ? home : req   // index.html?… is the cached ./
  const cached = caches.open(name).then(async cache => ({ cache, hit: await cache.match(at, { ignoreSearch: nav, ignoreVary: code }) }))
  const prior = index && indexLoads.get(req.url)
  const fresh = cached.then(async ({ cache, hit }) => {
    if (hit && !index && !refresh) return { res: hit }
    if (prior) await prior
    const res = await (image ? loadImage(req) : fetch(req, index && !refresh ? { cache: 'no-cache' } : undefined).catch(() => Response.error()))
    const background = index && hit && !refresh
    if (background) return { res: hit, saved: ok(res) ? store(cache, req, res, capped).catch(() => {}) : cancel(res) }
    if (!ok(res)) return { res }
    const copy = res.clone()
    const saved = (image ? storeImage(cache, req, copy) : store(cache, req, copy, capped)).catch(() => cancel(copy))
    return { res, saved }
  })
  const finished = fresh.then(({ saved }) => saved)
  if (index) {
    const load = finished.catch(() => {})
    indexLoads.set(req.url, load)
    load.then(() => { if (indexLoads.get(req.url) === load) indexLoads.delete(req.url) })
  }
  e.waitUntil(finished)
  e.respondWith(cached.then(async ({ hit }) => {
    if (hit && !refresh) return hit
    const { res, saved } = await fresh
    if (refresh) await saved   // the logo discards the response body as soon as it receives it
    return res
  }))
})
