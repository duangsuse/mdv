// sh: one tiny file API over two backends — the folder the user opened (File System Access, read+write) and plain HTTP
// (read-only, relative to the page). Paths are relative to the project root: "doc/分类/文.md", "chat/分类/文.md".
// Any depth works here; only the app's UI (and the chat tools) stick to <mdRoot>/分类/文.
//   sh.cat(path)        → text | null — the folder wins over the web (the folder is laid over the web)
//   sh.read(path)       → {text, from: 'folder' | 'web' | null}
//   sh.set(path, text)  → creates folders and the file when missing; throws when no folder is available
//   sh.site(path)       → text | null — what the site serves at that path, whatever the folder holds
//   sh.ls(path)         → [name…] — a trailing "/" marks a folder
//   sh.find(path)       → every file under the folder, at any depth, as paths relative to it (folder only)
//   sh.mkdir / sh.mv(folder, to) / sh.rm(path, recursive) — folder only
//   sh.state()          → 'none' (no folder remembered) | 'prompt' | 'granted' | 'denied'
// `kv` (IndexedDB) keeps what must survive reloads: the folder handle, the token, the chosen mdRoot.
// No IndexedDB (private mode, blocked by policy, a value it cannot clone): `kv` falls back to memory, so the reader still starts — only persistence is lost.
export const
  va‍rs = 'fn'
, readBlob = async path => { const parts = split(path), name = parts.pop()
  try { return await safe(async () => { const d = await walk(parts, false); return d && (await d.getFileHandle(name)).getFile() }) }
  catch (e) { throw new Error('无法读取整篇朗读文件', { cause: e }) } }

// Ask only in the settings gesture; use the same directory even if another folder is opened during rendering.
, prepareBlobWrite = async path => {
  const parts = split(path), name = parts.pop()
  if (await sh.state() === 'none') {
    if (typeof showDirectoryPicker !== 'function') throw new Error('此浏览器不能打开文件夹')
    try { await sh.pick() } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('无法打开文件夹', { cause: e }) }
  } else await sh.ensure()
  const folder = await handle()
  if (!folder) throw new Error('没有文件夹写入权限')
  return async (blob, signal) => {
    signal?.throwIfAborted()
    let d, w, created = false
    try {
      d = await within(folder, parts, true)
      let file
      try { file = await d.getFileHandle(name) } catch (e) {
        if (e.name !== 'NotFoundError') throw e
        signal?.throwIfAborted()
        file = await d.getFileHandle(name, { create: true }); created = true
      }
      signal?.throwIfAborted()
      w = await file.createWritable({ mode: 'exclusive' })
      await blob.stream().pipeTo(w, { signal, preventClose: true })
      signal?.throwIfAborted()
      await w.close()   // the browser's atomic replacement is the commit point
    } catch (e) {
      await w?.abort().catch(() => {})
      if (created) await d.removeEntry(name).catch(() => {})
      if (e.name === 'NotAllowedError' && folder === dir) perm = ''
      if (signal?.aborted || e.name === 'AbortError') throw signal?.reason ?? e
      throw new Error('无法写入整篇朗读文件', { cause: e })
    }
  }
}

const
  va‍‍rs = 'fn'
, folderPath = p => p.replace(/^\/~gh\//, 'gh/').replace(/\/?$/, '/')   // keep one internal spelling for GitHub paths and their local overlays
, githubRoot = p => /^gh\/[^/]+\/[^/]+\//.exec(p)?.[0] ?? ''

, chatSources = root => {
  const params = new URLSearchParams(location.search), wanted = params.get('mdChat') || params.get('mdchat')
  const dir = wanted ? folderPath(wanted) : ''
  if (dir === defaultChat || dir === '/' + defaultChat) return { site: dir, alternate: '' }
  const base = root === githubRoot(root) ? root : root.replace(/[^/]+\/$/, ''), site = base + defaultChat
  return { site, alternate: dir } }   // may equal site: then its folder overlay is still read

, memSet = (k, v) => { v == null ? mem.delete(k) : mem.set(k, v) }

, split = path => { const p = path.split('/').filter(Boolean)
  if (p.some(x => x === '..' || x === '.')) throw new Error('bad path: ' + path)
  return p }

, remembered = async () => dir === undefined ? (dir = await kv.get('dir') ?? null) : dir

, permission = async () => { const h = await remembered(); if (!h) return 'none'
  if (perm !== 'granted') try { perm = await h.queryPermission({ mode: 'readwrite' }) } catch { perm = 'none' }
  return perm }

, handle = async () => await permission() === 'granted' ? dir : null

, within = async (d, parts, create) => {
  if (!d) return null
  for (const p of parts) d = await d.getDirectoryHandle(p, { create })
  return d }

, walk = async (parts, create) => within(await handle(), parts, create)

, safe = async f => { try { return await f() } catch (e) {
  if (e.name === 'NotAllowedError') perm = ''                // revoked meanwhile: ask again next time
  if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null; throw e } }

, url = p => { const s = p.split('/').map(encodeURIComponent)    // gh/user/repo[@ref]/path → raw.githubusercontent.com; anything else is relative to the page
  if (s[0] !== 'gh') return s.join('/')
  const [repo, ref = 'HEAD'] = s[2].split('%40'); return ['https://raw.githubusercontent.com', s[1], repo, ref, ...s.slice(3)].join('/') }
export { folderPath, githubRoot, chatSources }

const
  va‍‍‍rs = 'init'
, db = new Promise(ok => { try { const r = indexedDB.open('mdv-chat', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) } catch { ok(null) } })

, mem = new Map()

export const
  va‍‍‍‍rs = 'init-table'
, defaultChat = 'chat/'

, kv = {
  get: k => db.then(d => d && !mem.has(k) ? new Promise(ok => { try { const q = d.transaction('kv').objectStore('kv').get(k)
    q.onsuccess = () => ok(q.result); q.onerror = () => ok() } catch { ok() } }) : mem.get(k)),
  set: (k, v) => db.then(d => new Promise(ok => { if (!d) return (memSet(k, v), ok(false))           // → true when it reached IndexedDB, false when it only lives in memory (quota, no IndexedDB…)
    try { const t = d.transaction('kv', 'readwrite'); v == null ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k)
      t.oncomplete = () => (mem.delete(k), ok(true)); t.onerror = t.onabort = () => (memSet(k, v), ok(false)) }
    catch { memSet(k, v); ok(false) } })) }

, sh = {
  async read(path, webToo = true) { const p = split(path), name = p.pop()
    const text = await safe(async () => { const d = await walk(p, false); return d && (await (await d.getFileHandle(name)).getFile()).text() })
    if (text != null) return { text, from: 'folder' }
    const w = path.startsWith('chat/') || !webToo ? null : await web.cat(path)           // saved topics only live in the folder
    return { text: w, from: w == null ? null : 'web' } },
  cat: path => sh.read(path).then(r => r.text),
  async set(path, text) { const p = split(path), name = p.pop(), d = await walk(p, true)
    if (!d) throw new Error('no folder opened (try >>set / TLDR menu)')
    const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close() },
  async ls(path, webToo = true) { const p = split(path)
    const names = await safe(async () => { const d = await walk(p, false); if (!d) return null; const out = []
      for await (const [name, h] of d.entries()) out.push(name + (h.kind === 'directory' ? '/' : '')); return out.sort() })
    return names ?? (webToo ? web.ls(path) : []) },
  async find(path) { const out = []
    for (const n of await sh.ls(path, false)) n.endsWith('/') ? out.push(...(await sh.find(path.replace(/\/?$/, '/') + n)).map(x => n + x)) : out.push(n);
    return out },
  async rm(path, recursive = false) { const p = split(path), name = p.pop()
    await safe(async () => (await walk(p, false))?.removeEntry(name, { recursive })) },   // a folder that still has files only goes with recursive
  async mkdir(path) { if (!await walk(split(path), true)) throw new Error('no folder opened (try >>set / TLDR menu)') },
  async mv(from, to) { const p = split(from), name = p.pop(), src = await walk(p, false), dir = src && await src.getDirectoryHandle(name)   // a folder's whole tree into `to` (merging), then the original goes
    if (!dir) throw new Error('not found: ' + from)
    const copy = async (a, b) => { for await (const [n, h] of a.entries()) {
      if (h.kind === 'directory') await copy(h, await b.getDirectoryHandle(n, { create: true }))
      else { const w = await (await b.getFileHandle(n, { create: true })).createWritable(); await w.write(await h.getFile()); await w.close() } } }
    await copy(dir, await walk(split(to), true)); await src.removeEntry(name, { recursive: true }) },
  site: (path, options) => web.cat(path, options),            // → text | null: the web copy only (sh.read keeps saved topics, chat/…, to the folder)
  async refresh(root, doc) {
    if (!navigator.serviceWorker?.controller) return false
    const signal = AbortSignal.timeout(15000), paths = [root + 'index.json']
    if (doc) paths.push(root + doc + '.md')
    for (const p of paths) fetch(url(p), { cache: 'reload', signal }).then(r => r.body?.cancel()).catch(() => {})
    if (!doc) return false
    const { site, alternate } = chatSources(root), stem = dir => new URL(url(dir + doc), document.baseURI).href
    const stems = alternate ? [stem(site), stem(alternate)] : [stem(site)]
    try {   // reload the cached chats through sw.js, which replaces an entry only on success: offline keeps them; a deleted file evicts its own
      const cache = await caches.open('res')   // the shared resource cache in sw.js
      const keys = (await cache.keys()).filter(key => stems.some(s => key.url.startsWith(s) && /^(?:-[1-9]\d*)?\.md$/.test(key.url.slice(s.length))))
      await Promise.all(keys.map(key => fetch(key.url, { cache: 'reload', signal }).then(r => { r.body?.cancel()
        if (r.status === 404 || r.status === 410) return cache.delete(key, { ignoreVary: true }) }, () => {})))
      return true
    } catch { return false } },
  get folder() { return handle() },
  state: () => permission(),                                // none | prompt | granted | denied
  async pick() { const h = await showDirectoryPicker({ id: 'mdv-chat', mode: 'readwrite' }); await kv.set('dir', h); dir = h; perm = 'granted'; return h.name },
  async ensure() { if (await permission() === 'prompt') perm = await dir.requestPermission({ mode: 'readwrite' }).catch(() => perm) },   // needs a user gesture
}

let
  va‍‍‍‍‍rs = 'initial'
// the folder handle, only while it is readable+writable right now (after a reload Chrome may ask again: see sh.ensure).
// Kept in memory: read from IndexedDB once, its permission asked until granted, then trusted until an operation is refused.
, dir
, perm = ''   // dir: undefined = not read yet · perm: last queryPermission answer

const
  va‍‍‍‍‍‍rs = 'init-table'
, web = {
  cat: (p, options) => fetch(url(p), options).then(r => r.ok ? r.text() : null, () => null),
  async ls(p) {                                   // a static site cannot list: answer from index.json (the root's own, or the one above)
    const s = split(p), idx = async d => { try { return JSON.parse(await web.cat(d.concat('index.json').join('/'))) } catch { return null } }
    if (!s.length) return []
    const j = await idx(s); if (j) return Object.entries(j).filter(([, v]) => Array.isArray(v)).map(([k]) => k + '/')
    const c = s.pop(), k = await idx(s); return k ? (k[c] || []).map(x => x + '.md') : [] } }
