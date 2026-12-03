// The app model + document sources: a plain object. Views read it; Mithril redraws after every event, so views just declare.
// One way: state lives here (and in chat.js's `chat`), only actions change it, views never write it while rendering.
// The documents' text and search are docs.js's `docs`; gesture state, reusable view pieces, scroll areas and the seam to the chat are in kit.js.
// Persisted fields are accessors (assign to save), so nothing has to remember to call save().
// ?lang= (default: the browser's language) picks <lang>.tsv (next to the page, or in the repo root for a gh/ mdroot), then its short form (en-US → en); Chinese is the source language.
// i18n: `"中文".T` / T`余下${n}项` look the text up there ("key⇥value" per line; {} marks a ${} slot); a missing file or key shows the literal.
import { sh, kv } from './io/sh.js'

export const
  va‍rs = 'view'
, T = (parts, ...vals) => { const key = parts.join('{}'); let i = 0; return (dict.get(key) ?? key).replace(/\{\}/g, () => vals[i++]) }

export const
  va‍‍rs = 'fn'
, overlay = async () => { if (mounted) return null
  const s = await sh.state(); pending = s === 'prompt' || s === 'denied'; if (s !== 'granted') return null
  mounted = true                                            // listing needs the folder's permission
  const out = {}, dirs = (await sh.ls(root, false)).filter(x => x.endsWith('/') && x[0] !== '.' && x.toLowerCase() !== 'tmp/')   // tmp/: the chat's scratch, not documents
  const lists = await Promise.all(dirs.map(c => sh.ls(root + c, false)))
  dirs.forEach((c, i) => { const fs = lists[i].filter(x => x.endsWith('.md')).map(x => x.slice(0, -3))
    if (fs.length || WORK.test(c.slice(0, -1))) out[c.slice(0, -1)] = fs })
  return out }
, merge = (idx, extra) => { const out = { ...idx }
  for (const [c, fs] of Object.entries(extra)) out[c] = [...(out[c] || []), ...fs.filter(f => !(out[c] || []).includes(f))]
  return out }
, reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')   // a literal as regex source
, posInt = (x, d) => Math.floor(+x) > 0 ? Math.floor(+x) : d   // a positive whole number, else the default
, cx = (...a) => a.filter(Boolean).join(' ')
, catOf = k => k.split('/')[0]
, titleOf = k => k.split(/\/(.*)/s)[1]   // key = "分类/书名"
// change state under a View Transition (CSS: view-transition-name on what should animate; see ui.css). Without the API it just runs.
, transition = fn => !document.startViewTransition || calm.matches ? fn() : document.startViewTransition(() => { fn(); m.redraw.sync() })
, hashDoc = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return '' } }   // the open doc lives in #hash
, stored = (defaults, ns = '') => Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
  let v; try { v = JSON.parse(ls[ns + k]) } catch {}
  v ??= d
  return [k, { enumerable: true, get: () => v, set: x => { v = x; ls[ns + k] = JSON.stringify(x) } }] }))
// The reader ↔ chat events (kit.js: the chat seam): DOM CustomEvents "mdv:<type>" on window.
, emit = (type, detail) => dispatchEvent(new CustomEvent('mdv:' + type, { detail }))
, on = (type, fn) => addEventListener('mdv:' + type, e => fn(e.detail))

const
  va‍‍‍rs = 'fn'
, loadLang = async () => { for (const l of langs) { const tsv = await sh.cat(base + l + '.tsv')
    if (tsv) { tsv.split('\n').map(r => r.split('\t')).forEach(([k, v]) => v && dict.set(k, v))
      document.documentElement.lang = l
      break } } }
, loadIndex = async () => { for (const r of tried) { let j
    try { j = JSON.parse(await sh.cat(r + 'index.json')) } catch {}
    if (j) { root = r; index = j; break } } }
, lastN = (o, n) => Object.fromEntries(Object.entries(o).slice(-n))   // the newest n entries of a record (insertion order)

const
  va‍‍‍‍rs = 'init'
, params = new URLSearchParams(location.search)
, want = params.get('lang') || navigator.language
, names = [...new Set([want, want.split('-')[0]])]   // zh-CN, zh
, langs = want.split('-')[0] === 'zh' ? [] : names
, dict = new Map()
// The documents live under ?mdroot= (default doc/): <root>index.json plus <root>分类/书名.md. Nothing else is assumed.
// "{}" in it stands for the language: doc-{} tries doc-en-US/, doc-en/, then falls back to doc/ (the "{}" dropped).
// gh/user/repo[@ref]/dir takes them from GitHub (raw.githubusercontent.com, ref defaults to HEAD); {} and <lang>.tsv (from gh/user/repo[@ref]/) work there too.
, kept = await kv.get('mdroot')   // chosen in the setup dialog: a doc* folder inside the opened folder
, wanted = (params.get('mdroot') || kept || 'doc/').replace(/\/?$/, '/')
, base = /^gh\/[^/]+\/[^/]+\//.exec(wanted)?.[0] ?? ''   // where <lang>.tsv lives
Object.defineProperty(String.prototype, 'T', { get() { return dict.get(String(this)) ?? String(this) } })

const
  va‍‍‍‍‍rs = 'init'
, tried = wanted.includes('{}') ? names.map(l => wanted.replace('{}', l)).concat(wanted.replace(/[-_.]?\{\}/, '')) : [wanted]

export let
  va‍‍‍‍‍‍rs = 'initial'
, root = tried.at(-1)
, index = {}   // index: the parsed <root>index.json
await Promise.all([loadLang(), loadIndex()])   // the two fetches do not wait for each other

export const
  va‍‍‍‍‍‍‍rs = 'init'
, ns = root === 'doc/' ? '' : root   // names the root for what names docs by "分类/文" (the change ledger)
, lsKey = 'mdv.'   // localStorage prefix: ns-scoped keys use `ns || lsKey` (a root ends in "/", so it never equals a global "mdv.x" key)
// The opened folder is laid over wherever the documents come from (the web, or a folder): what the chat writes lands there, the source itself is never touched
// and index.json is never edited. Documents that exist only in that folder (new categories included) simply join the drawer by being there.
, WORK = /^(?:tmp|my\.[^/\\.][^/\\]*|[a-z][\w-]*\.[^./\s]+)$/i   // the only new folders the chat may make: prefix.分类 (en.PNP, zh.PNP, short.PNP: a copy of 分类 being worked on), my.目录 (any name: the reader's own folder, finished by dropping "my.") or tmp

let
  va‍‍‍‍‍‍‍‍rs = 'initial'
, mounted = false

export let
  va‍‍‍‍‍‍‍‍‍rs = 'initial'
// pending: a folder is remembered but not readable yet (after a reload Chrome asks again). Its documents are missing from the index for now,
// so references to them (pins, history, the #hash) must be kept, not pruned as stale — see app.load and rescan.
, pending = false
index = merge(index, await overlay() ?? {})

export const
  va‍‍‍‍‍‍‍‍‍‍rs = 'init'
, LIGHT = ['rose-pine', 'rustbook', 'github']
, THEMES = ['ristretto', 'tokyo-night', 'gruvbox', 'osaka-jade', ...LIGHT]   // Omarchy dark, then light (+ classic doc sites)

const
  va‍‍‍‍‍‍‍‍‍‍‍rs = 'init'
, ls = localStorage

export const
  va‍‍‍‍‍‍‍‍‍‍‍‍rs = 'init'
, narrow = matchMedia('(max-width: 860px)')   // phones: one column, no preview pane
narrow.onchange = () => m.redraw()

export const
  va‍‍‍‍‍‍‍‍‍‍‍‍‍rs = 'init'
, coarse = matchMedia('(pointer: coarse)')   // touch: no hover, long press instead of right click

const
  va‍‍‍‍‍‍‍‍‍‍‍‍‍‍rs = 'init'
, scrolling = {}
, calm = matchMedia('(prefers-reduced-motion: reduce)')
, HOME = ['all/home', 'all/about']   // the documents a root may have for a new reader: opened first, and the recent bar's start

export const
  va‍‍‍‍‍‍‍‍‍‍‍‍‍‍‍rs = 'init'
, app = {
  idx: {},                                  // {分类: [书名…]} from <root>index.json
  left: hashDoc(), right: null,             // left = pinned doc, right = temporary preview (not in the URL)
  drawer: false, sticky: false,             // sticky: opened by click (a hover-opened drawer closes when the pointer leaves)
  barCount: 0, q: '', lastQ: '',             // q: the search box text (a #tag in a document fills it) · lastQ: the last query the box was left with (chat >>N)
  site: {},                                 // {title, logos} from index.json (TI, NAV_LOGOS)
  settings: false,                          // the settings dialog is open (settings.js; the chat opens it too, through `reader`)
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
  hover(k, after, ms) { clearTimeout(this.hovering)
    clearTimeout(this.leaving)
    this.hovering = setTimeout(() => { const r = this.right
      this.preview(k)
      if (this.right !== r) this.byHover = true;
      after?.() }, ms) },   // pills, drawer items, search hits (byHover: this preview is a hover's, so leaving it closes it; a link's preview stays)
  unhover() { clearTimeout(this.hovering) },
  keepPreview() { clearTimeout(this.leaving) },
  leave(ms) { clearTimeout(this.leaving)
    if (this.right && this.byHover) this.leaving = setTimeout(() => { if (this.byHover) { this.closePreview(); m.redraw() } }, ms) },     // the pointer left an item / the preview pane
  closePreview() { if (this.right) this.show(this.left) },
  togglePin(k) { const on = !this.pins.includes(k); this.pins = on ? [...this.pins, k] : this.pins.filter(p => p !== k)
    emit('pin', { k, on }) },                        // a pinned doc is chat context: the chat appends / drops it (kit.js: the chat seam)
  markRead(k) { if ((this.read[k] || 0) < 100) this.read = lastN({ ...this.read, [k]: 100 }, 200) },     // read without scrolling: it fits one screen and stayed open for its expected reading time
  keepScroll(k, top, frac = null, ms = 0) { clearTimeout(scrolling[k])
    scrolling[k] = setTimeout(() => {    // every doc's scroll position survives closing it and reloading (newest 60 kept)
    const { [k]: _, ...rest } = this.scroll; this.scroll = lastN({ ...rest, [k]: top }, 60)
    if (frac != null) this.read = lastN({ ...this.read, [k]: Math.round(Math.max(0, Math.min(1, frac)) * 100) }, 200)   // read: where each scrollable doc was left, in % (the tint on pills / rows; null while the layout settles = unchanged)
    m.redraw() }, ms) },

  load(idx) { // the whole index replaced (start-up, rescan, docs removed): forget stale keys — unless the folder is still pending (its documents only look stale)
    this.idx = idx; const ok = k => this.docs.includes(k), lost = !ok(this.left)
    if (lost) this.left = HOME.find(ok) || this.docs[0] || ''
    if (!pending) { if (!ls[(ns || lsKey) + 'history'] && HOME.some(ok)) this.history = HOME.filter(ok)       // a new reader's recent bar: the root's own all/home and all/about, when it has them
      this.pins = this.pins.filter(ok); this.history = this.history.filter(ok).slice(0, 5) }
    if (!(lost && pending)) this.visit(this.left)        // a stand-in doc does not enter history
    if (!pending || ok(hashDoc())) this.syncUrl(true) }, // pending: the #hash keeps the wanted doc until rescan can open it

  show(left, right = null, transition = true) { // the only place that changes what is open
    const slide = left === this.right && left !== this.left       // promoted pane slides (CSS) instead of cross-fading
    const apply = () => {
      this.left = left; this.right = right; this.byHover = false
      this.visit(left)                                  // only a pinned/replaced doc enters history, hover previews don't
      this.syncUrl(); m.redraw.sync() }
    this.vt = transition && !slide && !!document.startViewTransition
    this.vt ? document.startViewTransition(apply) : apply() },
  openMany(ks) { this.history = [...new Set([...ks, ...this.history])].slice(0, 5)
    this.promote(ks[0]) },   // the chat's viewer: several docs at once, they take the places of the recent-history entries (pins stay)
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
app.tldr = app.tldr === true   // older versions stored "1"/"0"
