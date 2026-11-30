// The app model + document sources: a plain object. Views read it; Mithril redraws after every event, so views just declare.
// One way: state lives here (and in chat.js's `chat`), only actions change it, views never write it while rendering.
// Gesture state, reusable view pieces, scroll areas and the seam to the chat are in kit.js.
// Persisted fields are accessors (assign to save), so nothing has to remember to call save().
// ?lang= (default: the browser's language) picks <lang>.tsv (next to the page, or in the repo root for a gh/ mdroot), then its short form (en-US → en); Chinese is the source language.
// i18n: `"中文".T` / T`余下${n}项` look the text up there ("key⇥value" per line; {} marks a ${} slot); a missing file or key shows the literal.
import { sh, kv } from './sh.js'
const params = new URLSearchParams(location.search)
const want = params.get('lang') || navigator.language, names = [...new Set([want, want.split('-')[0]])]   // zh-CN, zh
const langs = want.split('-')[0] === 'zh' ? [] : names
const dict = new Map()
// The documents live under ?mdroot= (default doc/): <root>index.json plus <root>分类/书名.md. Nothing else is assumed.
// "{}" in it stands for the language: doc-{} tries doc-en-US/, doc-en/, then falls back to doc/ (the "{}" dropped).
// gh/user/repo[@ref]/dir takes them from GitHub (raw.githubusercontent.com, ref defaults to HEAD); {} and <lang>.tsv (from gh/user/repo[@ref]/) work there too.
const kept = await kv.get('mdroot')                         // chosen in the setup dialog: a doc* folder inside the opened folder
const wanted = (params.get('mdroot') || kept || 'doc/').replace(/\/?$/, '/')
const base = /^gh\/[^/]+\/[^/]+\//.exec(wanted)?.[0] ?? ''  // where <lang>.tsv lives
const loadLang = async () => { for (const l of langs) { const tsv = await sh.cat(base + l + '.tsv'); if (tsv) { tsv.split('\n').map(r => r.split('\t')).forEach(([k, v]) => v && dict.set(k, v)); document.documentElement.lang = l; break } } }
Object.defineProperty(String.prototype, 'T', { get() { return dict.get(String(this)) ?? String(this) } })
export const T = (parts, ...vals) => { const key = parts.join('{}'); let i = 0; return (dict.get(key) ?? key).replace(/\{\}/g, () => vals[i++]) }

const tried = wanted.includes('{}') ? names.map(l => wanted.replace('{}', l)).concat(wanted.replace(/[-_.]?\{\}/, '')) : [wanted]
export let root = tried.at(-1), index = {}                  // index: the parsed <root>index.json
const loadIndex = async () => { for (const r of tried) { let j; try { j = JSON.parse(await sh.cat(r + 'index.json')) } catch {} if (j) { root = r; index = j; break } } }
await Promise.all([loadLang(), loadIndex()])      // the two fetches do not wait for each other
export const ns = root === 'doc/' ? '' : root               // names the root for what names docs by "分类/文" (the change ledger)
export const lsKey = 'mdv.'                                // localStorage prefix: ns-scoped keys use `ns || lsKey` (a root ends in "/", so it never equals a global "mdv.x" key)

// The opened folder is laid over wherever the documents come from (the web, or a folder): what the chat writes lands there, the source itself is never touched
// and index.json is never edited. Documents that exist only in that folder (new categories included) simply join the drawer by being there.
export const WORK = /^(?:tmp|my\.[^/\\.][^/\\]*|[a-z][\w-]*\.[^./\s]+)$/i       // the only new folders the chat may make: prefix.分类 (en.PNP, zh.PNP, short.PNP: a copy of 分类 being worked on), my.目录 (any name: the reader's own folder, finished by dropping "my.") or tmp
let mounted = false
// pending: a folder is remembered but not readable yet (after a reload Chrome asks again). Its documents are missing from the index for now,
// so references to them (pins, history, the #hash) must be kept, not pruned as stale — see app.load and rescan.
export let pending = false
const overlay = async () => { if (mounted) return null
  const s = await sh.state(); pending = s === 'prompt' || s === 'denied'; if (s !== 'granted') return null
  mounted = true                                            // listing needs the folder's permission
  const out = {}, dirs = (await sh.ls(root, false)).filter(x => x.endsWith('/') && x[0] !== '.')
  const lists = await Promise.all(dirs.map(c => sh.ls(root + c, false)))
  dirs.forEach((c, i) => { const fs = lists[i].filter(x => x.endsWith('.md')).map(x => x.slice(0, -3)); if (fs.length || WORK.test(c.slice(0, -1))) out[c.slice(0, -1)] = fs })
  return out }
const merge = (idx, extra) => { const out = { ...idx }
  for (const [c, fs] of Object.entries(extra)) out[c] = [...(out[c] || []), ...fs.filter(f => !(out[c] || []).includes(f))]
  return out }
index = merge(index, await overlay() ?? {})

export const LIGHT = ['rose-pine', 'rustbook', 'github']
export const THEMES = ['ristretto', 'tokyo-night', 'gruvbox', 'osaka-jade', ...LIGHT]   // Omarchy dark, then light (+ classic doc sites)
export const cx = (...a) => a.filter(Boolean).join(' ')
export const catOf = k => k.split('/')[0], titleOf = k => k.split(/\/(.*)/s)[1]  // key = "分类/书名"

const ls = localStorage
export const narrow = matchMedia('(max-width: 860px)')      // phones: one column, no preview pane
narrow.onchange = () => m.redraw()
export const coarse = matchMedia('(pointer: coarse)')       // touch: no hover, long press instead of right click
const scrolling = {}
const calm = matchMedia('(prefers-reduced-motion: reduce)')
// change state under a View Transition (CSS: view-transition-name on what should animate; see ui.css). Without the API it just runs.
export const transition = fn => !document.startViewTransition || calm.matches ? fn() : document.startViewTransition(() => { fn(); m.redraw.sync() })
export const hashDoc = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return '' } }   // the open doc lives in #hash
export const stored = (defaults, ns = '') => Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
  let v; try { v = JSON.parse(ls[ns + k]) } catch {}
  v ??= d
  return [k, { enumerable: true, get: () => v, set: x => { v = x; ls[ns + k] = JSON.stringify(x) } }] }))

// The reader ↔ chat events (kit.js: the chat seam): DOM CustomEvents "mdv:<type>" on window.
export const emit = (type, detail) => dispatchEvent(new CustomEvent('mdv:' + type, { detail }))
export const on = (type, fn) => addEventListener('mdv:' + type, e => fn(e.detail))

export const app = {
  idx: {},                                  // {分类: [书名…]} from <root>index.json
  left: hashDoc(), right: null,             // left = pinned doc, right = temporary preview (not in the URL)
  drawer: false, sticky: false,             // sticky: opened by click (a hover-opened drawer closes when the pointer leaves)
  barCount: 0, q: '', lastQ: '',             // q: the search box text (a #tag in a document fills it) · lastQ: the last query the box was left with (chat >>N)
  site: {},                                 // {title, logos} from index.json (TI, NAV_LOGOS)
  vt: false,                                // vt: a view transition is animating (leaving panes needn't wait)

  get docs() { return Object.entries(this.idx).flatMap(([c, ts]) => ts.map(t => c + '/' + t)) },
  get barDocs() { const d = new Set(this.docs)                // pins, then recents (only those present: some may wait for the folder, see `pending`)
    return [...this.pins, ...this.history.filter(k => !this.pins.includes(k))].filter(k => d.has(k)) },
  get mostRows() { return Math.max(1, ...Object.values(this.idx).map(ts => ts.length)) },   // rows that show every item of every column
  get hiddenCount() { return this.docs.length - this.barCount },

  // preview: temporary right pane · promote: k becomes the left pane, the old left (and the preview) close
  preview(k) { if (k !== this.left && k !== this.right) this.show(this.left, k, false) },     // no view transition: hover must stay light
  follow(k) { narrow.matches ? this.promote(k) : this.preview(k) },                           // a link inside a doc
  promote(k) { if (k !== this.left || this.right) this.show(k) },
  hover(k, after, ms) { clearTimeout(this.hovering); this.hovering = setTimeout(() => { this.preview(k); after?.() }, ms) },   // pills, drawer items, search hits
  unhover() { clearTimeout(this.hovering) },
  closePreview() { if (this.right) this.show(this.left) },
  togglePin(k) { const on = !this.pins.includes(k); this.pins = on ? [...this.pins, k] : this.pins.filter(p => p !== k)
    emit('pin', { k, on }) },                        // the chat stages pinned docs as context (kit.js: the chat seam)
  markRead(k) { if ((this.read[k] || 0) < 100) this.read = Object.fromEntries(Object.entries({ ...this.read, [k]: 100 }).slice(-200)) },     // read without scrolling: it fits one screen and stayed open for its expected reading time
  keepScroll(k, top, frac = null) { clearTimeout(scrolling[k]); scrolling[k] = setTimeout(() => {    // every doc's scroll position survives closing it and reloading (newest 60 kept)
    const { [k]: _, ...rest } = this.scroll; this.scroll = Object.fromEntries(Object.entries({ ...rest, [k]: top }).slice(-60))
    if (frac != null) this.read = Object.fromEntries(Object.entries({ ...this.read, [k]: Math.round(Math.max(0, Math.min(1, frac)) * 100) }).slice(-200))   // read: where each scrollable doc was left, in % (the tint on pills / rows; null while the layout settles = unchanged)
    m.redraw() }, 250) },

  load(idx) { // the whole index replaced (start-up, rescan, docs removed): forget stale keys — unless the folder is still pending (its documents only look stale)
    this.idx = idx; const ok = k => this.docs.includes(k), lost = !ok(this.left)
    if (lost) this.left = this.docs[0] || ''
    if (!pending) { this.pins = this.pins.filter(ok); this.history = this.history.filter(ok).slice(0, 5) }
    if (!(lost && pending)) this.visit(this.left)        // a stand-in doc does not enter history
    if (!pending || ok(hashDoc())) this.syncUrl(true) }, // pending: the #hash keeps the wanted doc until rescan can open it

  show(left, right = null, transition = true) { // the only place that changes what is open
    const slide = left === this.right && left !== this.left       // promoted pane slides (CSS) instead of cross-fading
    const apply = () => {
      this.left = left; this.right = right
      this.visit(left)                                  // only a pinned/replaced doc enters history, hover previews don't
      this.syncUrl(); m.redraw.sync() }
    this.vt = transition && !slide && !!document.startViewTransition
    this.vt ? document.startViewTransition(apply) : apply() },
  openMany(ks) { this.history = [...new Set([...ks, ...this.history])].slice(0, 5); this.promote(ks[0]) },   // the chat's viewer: several docs at once, they take the places of the recent-history entries (pins stay)
  visit(k) { if (!this.history.includes(k)) this.history = [k, ...this.history].slice(0, 5) },   // new docs enter at the front; revisits never reorder
  openDrawer(sticky) { this.drawer = true; this.sticky = sticky },
  expandAll() { this.rows = this.mostRows; this.openDrawer(true) },            // 余下N项: show everything
  syncUrl(replace) {                          // the open doc is the #hash; a new doc is a history entry (back button works)
    if (!replace && hashDoc() === this.left) return
    history[replace ? 'replaceState' : 'pushState'](0, '', location.pathname + location.search + (this.left ? '#' + encodeURIComponent(this.left) : '')) },
}
Object.defineProperties(app, stored({ rows: 4, tldr: false, theme: THEMES[0], split: .5 }, lsKey))
Object.defineProperties(app, stored({ pins: [], history: [], searched: [], scroll: {}, read: {} }, ns || lsKey))   // these name docs by "分类/文": they belong to one doc root
if (!THEMES.includes(app.theme)) app.theme = THEMES[0]
app.tldr = app.tldr === true                             // older versions stored "1"/"0"

// Markdown sources: fetched once, cached; `#id:N` index so `#q:N` tags can open that doc.
export const pathOf = k => root + k + '.md'
const cache = new Map(), pull = k => sh.cat(pathOf(k)).then(t => t ?? '', () => '')
export const ids = {}
const idOf = (k, t) => { for (const [n, v] of Object.entries(ids)) if (v === k) delete ids[n]       // each doc's leading "#id:N" → ids[N] = key
  const id = /^#id:(\d+)/.exec(t ?? '')?.[1]; if (id) ids[id] = k }
export const put = (k, t) => { cache.set(k, t); idOf(k, t); refs = null; m.redraw() }          // a document's text changed (written by the chat's tools, or reverted)

// The document set changes only here (and in app.load for a whole new index): the drawer, the text cache and `ids` stay in step.
export const addCat = c => { if (!(c in app.idx)) { app.idx = { ...app.idx, [c]: [] }; m.redraw() } }
export const addDoc = (k, t) => { const c = catOf(k), list = app.idx[c] || []; put(k, t)
  if (!list.includes(titleOf(k))) app.idx = { ...app.idx, [c]: [...list, titleOf(k)] } }
const forgetText = k => { cache.delete(k); lower.delete(k); idOf(k, null); refs = null }
export const removeDoc = k => { const c = catOf(k), list = (app.idx[c] || []).filter(t => t !== titleOf(k)), idx = { ...app.idx, [c]: list }
  if (!list.length && !WORK.test(c)) delete idx[c]               // a category left empty goes (a work folder made by mkdir stays, empty)
  forgetText(k); app.load(idx) }
export const dropCats = cs => { const idx = { ...app.idx }
  for (const c of cs) { for (const t of idx[c] || []) forgetText(c + '/' + t); delete idx[c] }
  app.load(idx) }
export const rescan = async () => { const extra = await overlay(); if (!extra) return       // the folder became readable later (permission granted after a reload)
  const want = hashDoc()                                    // read before load() rewrites the #hash
  app.load(merge(app.idx, extra))
  if (want && want !== app.left && app.docs.includes(want)) app.show(want)   // the doc the URL asked for was in the folder: open it now
  const keys = Object.entries(extra).flatMap(([c, fs]) => fs.map(f => c + '/' + f)); let i = 0
  for (let w = 0; w < 6; w++) (async () => { for (let k; (k = keys[i++]);) put(k, await pull(k)) })() }      // 6 at a time, as scan does
export const peek = k => cache.get(k)         // what is loaded, without asking for more
const loading = new Map()                     // one fetch per document, however many ask; a text put meanwhile (the chat wrote it) wins over the fetched one
const load = k => loading.get(k) ?? (loading.set(k, pull(k).then(t => { loading.delete(k)
  if (cache.get(k) == null) { cache.set(k, t); idOf(k, t); refs = null } return cache.get(k) })), loading.get(k))
export const text = k => {                    // string once loaded, null while loading
  if (!cache.has(k)) { cache.set(k, null); load(k).then(() => m.redraw()) }
  return cache.get(k) }
export async function scan(keys) {            // 6 workers: load every source, filling `ids`
  let i = 0
  await Promise.all(Array.from({ length: 6 }, async () => { for (let k; (k = keys[i++]);) cache.get(k) ?? await load(k) }))
  refs = null; m.redraw() }

// Full-text search needs no backend: every source is already in `cache` (scan above), so just filter it.
// Lower-cased copies are built lazily, on the first query (and rebuilt if a source changes).
const lower = new Map()
const lo = k => { const s = text(k); if (!s) return ''
  let e = lower.get(k); if (e?.src !== s) lower.set(k, e = { src: s, low: s.toLowerCase() }); return e.low }
const PIN = 'pin', XREF = 'xref'               // the query language's two pseudo-categories (private: callers get them as lookup's `what`) — ##pin: the pinned docs · ##xref: the docs other docs quote (#q:ID), with who quotes them
let refs = null                                // Map<quoted key, Set<quoting keys>>, rebuilt lazily after any source changed (put / scan / removal)
const xrefs = () => { if (refs) return refs; refs = new Map()
  for (const [from, t] of cache) for (const [, id] of (t || '').matchAll(/#q:(\d+)/g)) { const to = ids[id]; if (to && to !== from) (refs.get(to) ?? refs.set(to, new Set()).get(to)).add(from) }
  return refs }
export const quotedBy = k => [...xrefs().get(k) ?? []]
// What Ctrl K shows for a query, for the search box and the chat's grep alike: "##" + a partial name lists categories {cat, n (how many docs), what ('pinned' | 'quoted' for the two pseudo ones)}, ##pin first, then ##xref; anything else is hits (capped; `more` = how many were cut)
export const lookup = q => { const typing = /^##(\S*)$/.exec(q)
  if (typing) return { cats: [...app.pins.length ? [PIN] : [], XREF, ...Object.keys(app.idx)].filter(c => c.toLowerCase().includes(typing[1].toLowerCase()))
    .map(cat => cat === PIN ? { cat, n: app.pins.length, what: 'pinned' } : cat === XREF ? { cat, what: 'quoted' } : { cat, n: app.idx[cat].length }) }
  const all = search(q), cap = q.startsWith('#') ? 40 : 12; return { hits: all.slice(0, cap), more: Math.max(0, all.length - cap) } }
export const search = q => {                  // all terms must appear (title or body); title matches first
  const cat = /^##(\S*)\s*/.exec(q), xref = cat?.[1].toLowerCase() === XREF, titleOnly = !cat && /^#(\s|$)/.test(q)    // "##分类 词…" = text inside that category · "##pin 词…" = inside the pinned docs · "# 词" (with a space) = titles only · "#词" is plain text
  const pool = !cat ? app.docs : cat[1].toLowerCase() === PIN ? app.pins.filter(k => app.docs.includes(k))   // pins that exist, in pin order
    : xref ? app.docs.filter(k => quotedBy(k).length).sort((a, b) => quotedBy(b).length - quotedBy(a).length)   // most quoted first
    : app.docs.filter(k => catOf(k).toLowerCase().includes(cat[1].toLowerCase()))
  const terms = q.slice(cat ? cat[0].length : titleOnly ? 1 : 0).toLowerCase().split(/\s+/).filter(Boolean)
  const who = k => { const by = quotedBy(k); return '← ' + by.length + ' · ' + by.map(titleOf).join(' · ') }      // ##xref: how many quote it, and who
  if (!terms.length) return cat || titleOnly ? pool.map(k => ({ k, title: true, snip: xref ? who(k) : '' })) : []
  const hits = pool.flatMap(k => {
    const t = titleOf(k).toLowerCase(), b = titleOnly ? '' : lo(k), by = xref ? quotedBy(k).map(x => titleOf(x).toLowerCase()).join('\n') : ''   // reverse lookup: a term can also name a quoting doc
    if (!terms.every(w => t.includes(w) || b.includes(w) || by.includes(w))) return []
    const w = terms.find(w => b.includes(w)), i = w ? b.indexOf(w) : -1
    return [{ k, w, title: terms.every(w => t.includes(w)),
      snip: xref && i < 0 ? who(k) : i < 0 ? '' : text(k).slice(Math.max(0, i - 20), i + 70).replace(/\s+/g, ' ') }] })
  return xref ? hits : hits.sort((a, b) => b.title - a.title) }
