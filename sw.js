// Only index.json uses stale-while-revalidate. A logo click reloads the article and index without replacing the open page.
// Shell and resources are otherwise cache-first. CACHE changes on releases (.githooks/pre-commit and tools/pkg.sh).
const CACHE = 'mdv-2612270133', RES = 'res', IMG = 'images-fifo', RES_MAX = 400, IMG_BYTES = 20_000_000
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

let updatingCode
const updateCode = () => updatingCode ??= (async () => {
  const cache = await caches.open(CACHE), keys = await cache.keys()
  let i = 0
  await Promise.all(Array.from({ length: Math.min(6, keys.length) }, async () => {
    for (let req; (req = keys[i++]);) {
      // Fetch cannot override options on a navigation Request; keep its cache key and fetch the URL as a subresource.
      const res = await fetch(req.mode === 'navigate' ? req.url : req, { cache: 'reload' }).catch(() => null)
      if (res && ok(res)) await cache.put(req, res).catch(() => {}); else cancel(res)
    }
  }))
})().finally(() => { updatingCode = null })

const store = async (cache, req, res, code) => {
  await cache.put(req, res)
  if (!code) { const keys = await cache.keys(); await Promise.all(keys.slice(0, Math.max(0, keys.length - RES_MAX)).map(k => cache.delete(k))) }
}

addEventListener('install', () => skipWaiting())
addEventListener('activate', e => e.waitUntil(
  caches.keys().then(async keys => {
    await Promise.all(keys.filter(k => local || ![CACHE, RES, IMG].includes(k)).map(k => caches.delete(k)))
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
  const nav = req.mode === 'navigate'
  const code = nav || /^(script|style|worker|sharedworker)$/.test(req.destination) || (origin === location.origin && /\.(m?js|css|html?)$/.test(pathname))
  const image = !code && (req.destination === 'image' || imagePath.test(pathname))
  const index = !code && !image && /\/index\.json$/i.test(pathname)
  const article = !code && !image && /\.md$/i.test(pathname)
  const refresh = (index || article) && req.cache === 'reload'
  const cached = caches.open(code ? CACHE : image ? IMG : RES).then(async cache => ({ cache, hit: await cache.match(req, { ignoreSearch: nav }) }))
  const prior = index && indexLoads.get(req.url)
  const fresh = cached.then(async ({ cache, hit }) => {
    if (hit && !index && !refresh) return { res: hit }
    if (prior) await prior
    const res = await (image ? loadImage(req) : fetch(req, index && !refresh ? { cache: 'no-cache' } : undefined).catch(() => Response.error()))
    const background = index && hit && !refresh
    if (background) return { res: hit, saved: ok(res) ? store(cache, req, res, code).catch(() => {}) : cancel(res) }
    if (!ok(res)) return { res }
    const previous = article && refresh && hit
    if (previous && await previous.text() === await res.clone().text()) return { res }
    const copy = res.clone()
    const saved = (image ? storeImage(cache, req, copy) : store(cache, req, copy, code).then(() => previous && updateCode())).catch(() => cancel(copy))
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
