// The app model + document sources: a plain object. (The helpers that need nothing — reEsc, cx, catOf, titleOf, emit / on, narrow, transition — are util.js.) Views read it; Mithril redraws after every event, so views just declare.
// One way: state lives here (and in chat.js's `chat`), only actions change it, views never write it while rendering.
// The documents' text and search are docs.js's `docs`; gesture state, reusable view pieces, scroll areas and the seam to the chat are in kit.js.
// Persisted fields are accessors (assign to save), so nothing has to remember to call save().
// ?lang= (default: the browser's language) picks <lang>.tsv (next to the page, or in the repo root for a gh/ mdroot), then its short form (en-US → en); Chinese is the source language.
// i18n: T`余下${n}项` looks the text up there ({} marks a ${} slot); a missing file, key or empty translation shows the literal.
// A line is key⇥disp⇥lit under that header: the lookup is by lit (the source text), key is a hash of it (tools/lib/tsv.cjs) that only lines the languages up; \\ \n \t escape. `fira-js tsv` lists and checks the literals.
// T runs when a view draws, never while modules load (the dictionary arrives later): a label held in a top-level table is a function, () => T`…`.
import { sh, kv, folderPath, githubRoot } from './io/sh.js'
import { WORK, narrow, emit, embedded } from './util.js'

export const
  va‍rs = 'view'
, T = (parts, ...vals) => { const key = parts.join('{}'); let i = 0; return (dict.get(key) ?? key).replace(/\{\}/g, () => vals[i++]) }

export const
  va‍‍rs = 'fn'
// The opened folder is laid over wherever the documents come from (the web, or a folder): what the chat writes lands there, the source itself is never touched
// and index.json is never edited. Documents that exist only in that folder (new categories included) simply join the drawer by being there.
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

, hashDoc = () => { try { return decodeURIComponent(location.hash.slice(1).split(/#|:?~:/, 1)[0]) } catch { return '' } }   // #doc, #doc#heading, or #doc~:text=… (old links: :~:)

, stored = (defaults, ns = '') => Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
  let v; try { v = JSON.parse(ls[ns + k]) } catch {}
  v ??= d
  return [k, { enumerable: true, get: () => v, set: x => { v = x; ls[ns + k] = JSON.stringify(x) } }] }))

const
  va‍‍‍rs = 'fn'
, loadLang = async () => { for (const l of langs) { const tsv = await sh.cat(base + l + '.tsv') ?? (base ? null : embedded(l + '.tsv'))   // the single-file build carries them
    if (tsv) { tsv.split('\n').slice(1).map(r => r.split('\t').map(c => c.replace(/^"(.*)"$/s, (_, q) => q.replaceAll('""', '"')).replace(/\\([\\nt])/g, (_, x) => x === 'n' ? '\n' : x === 't' ? '\t' : '\\'))).forEach(([, disp, lit]) => disp && lit && dict.set(lit, disp))   // a "quoted ""cell""" as spreadsheets write it
      document.documentElement.lang = l
      break } } }

, loadIndex = async () => { for (const r of tried) { let j
    try { j = JSON.parse(await sh.cat(r + 'index.json')) } catch {}
    if (j) { root = r; index = j; break } } }

, lastN = (o, n) => Object.fromEntries(Object.entries(o).slice(-n))   // the newest n entries of a record (insertion order)

const
  va‍‍‍‍rs = 'init-table'
, scrolling = {}
, HOME = ['all/home', 'all/about']   // the documents a root may have for a new reader: opened first, and the recent bar's start

const
  va‍‍‍‍‍rs = 'init'
, params = new URLSearchParams(location.search)
, want = params.get('lang') || navigator.language
, names = Array.from(new Set([want, want.split('-')[0]]))   // zh-CN, zh
, langs = want.split('-')[0] === 'zh' ? [] : names
, dict = new Map()
// The documents live under ?mdRoot= (default doc/): <root>index.json plus <root>分类/书名.md. Nothing else is assumed.
// "{}" in it stands for the language: doc-{} tries doc-en-US/, doc-en/, then falls back to doc/ (the "{}" dropped).
// /~gh/user/repo[@ref]/dir (also gh/…) reads from GitHub; <lang>.tsv lives at the repo root, with the same ref.
, kept = await kv.get('mdroot')   // chosen in the setup dialog: a doc* folder inside the opened folder
, wanted = folderPath(params.get('mdRoot') || params.get('mdroot') || kept || 'doc/')
, base = githubRoot(wanted)
, tried = wanted.includes('{}') ? names.map(l => wanted.replace('{}', l)).concat(wanted.replace(/[-_.]?\{\}/, '')) : [wanted]
, ls = localStorage

export let
  va‍‍‍‍‍‍rs = 'initial'
, root = tried.at(-1)
, index = {}   // index: the parsed <root>index.json
// pending: a folder is remembered but not readable yet (after a reload Chrome asks again). Its documents are missing from the index for now,
// so references to them (pins, history, the #hash) must be kept, not pruned as stale — see app.load and rescan.
, pending = false
await Promise.all([loadLang(), loadIndex()])   // the two fetches do not wait for each other

export const
  va‍‍‍‍‍‍‍rs = 'init-table'
, lsKey = 'mdv.'   // localStorage prefix: ns-scoped keys use `ns || lsKey` (a root ends in "/", so it never equals a global "mdv.x" key)

, lightThemes = {
  宣纸: () => T`宣纸` + ' 🌅',
  亮白: () => T`亮白` + ' 📔',
  紫晶: () => T`紫晶` + ' 🫟',
  云白: () => T`云白` + ' 📘' }

, themeLabels = {
  锈桥: () => T`锈桥` + ' 🌉',
  浮世: () => T`浮世` + ' 🌊',
  群青: () => T`群青` + ' 🏙',
  翡翠: () => T`翡翠` + ' 🏞',
  宣墨: () => T`宣墨` + ' 🌆',
  ...lightThemes }

, app = {
  idx: {},                                  // {分类: [书名…]} from <root>index.json
  left: hashDoc(), right: null,             // left = current document, right = temporary preview (not in the URL)
  leftChat: false,                         // two chats: the current document is the right chat's context, not a visible pane
  get dual() { return this.leftChat && !narrow.matches },
  drawer: false, sticky: false,             // sticky: opened by click (a hover-opened drawer closes when the pointer leaves)
  barCount: 0, q: '', lastQ: '',             // q: the search box text (a #tag in a document fills it) · lastQ: the last query the box was left with (chat >>N)
  site: {},                                 // {title, logos} from index.json (TI, NAV_LOGOS)
  settings: false,                          // the settings dialog is open (settings.js; the chat opens it too, through `reader`)
  vt: false,                                // vt: a view transition is animating (leaving panes needn't wait)

  get docs() { return Object.entries(this.idx).flatMap(([c, ts]) => ts.map(t => c + '/' + t)) },
  get barDocs() { const d = new Set(this.docs)                // keep recent articles in place when pinned; prepend only pins not already in the bar
    return [...this.pins.filter(k => !this.history.includes(k)), ...this.history].filter(k => d.has(k)) },
  get mostRows() { return Math.max(1, ...Object.values(this.idx).map(ts => ts.length)) },   // rows that show every item of every column
  get hiddenCount() { return this.docs.length - this.barCount },

  // Hover previews on the right. Selecting a document closes the preview and updates the main chat context.
  preview(k) { if (k !== this.right && (this.dual || k !== this.left)) this.show(this.left, k, false) },     // no view transition: hover must stay light
  follow(k) { narrow.matches || this.dual ? this.promote(k) : this.preview(k) },                           // a link inside a doc
  promote(k) { if (k !== this.left || this.right) this.show(k, null, !this.dual) },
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
  closePreview() { if (this.right) this.show(this.left, null, false) },     // no view transition either (it would cross-fade the whole page): the pane leaves by CSS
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
    if (hashDoc() === this.left && (!replace || /#|~:/.test(location.hash.slice(1)))) return
    history[replace ? 'replaceState' : 'pushState'](0, '', location.pathname + location.search + (this.left ? '#' + encodeURIComponent(this.left) : '')) },
}

export const
  va‍‍‍‍‍‍‍‍rs = 'init'
, LIGHT = Object.keys(lightThemes)
, THEMES = Object.keys(themeLabels)
, ns = root === 'doc/' ? '' : root   // names the root for what names docs by "分类/文" (the change ledger)

let
  va‍‍‍‍‍‍‍‍‍rs = 'initial'
, mounted = false

index = merge(index, await overlay() ?? {})

Object.defineProperties(app, stored({ rows: 4, tldr: false, theme: THEMES[0], split: .5 }, lsKey))
Object.defineProperties(app, stored({ lastLogo: null, pins: [], history: [], searched: [], scroll: {}, read: {} }, ns || lsKey))   // site links and document keys belong to one doc root
if (!THEMES.includes(app.theme)) app.theme = THEMES[0]
app.tldr = app.tldr === true   // older versions stored "1"/"0"
