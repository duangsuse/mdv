// The app model + document sources: a plain object. Views read it; Mithril redraws after every event, so views just declare.
// Persisted fields are accessors (assign to save), so nothing has to remember to call save().
// ?lang= (default: the browser's language) picks <lang>.tsv, then its short form (en-US → en); Chinese is the source language.
// i18n: `"中文".T` / T`余下${n}项` look the text up there ("key⇥value" per line; {} marks a ${} slot); a missing file or key shows the literal.
const params = new URLSearchParams(location.search)
const want = params.get('lang') || navigator.language, names = [...new Set([want, want.split('-')[0]])]   // zh-CN, zh
const langs = want.split('-')[0] === 'zh' ? [] : names
const grab = (url, as = 'text') => fetch(url).then(r => r.ok ? r[as]() : null, () => null)
const dict = new Map()
for (const l of langs) { const tsv = await grab(l + '.tsv'); if (tsv) { tsv.split('\n').map(r => r.split('\t')).forEach(([k, v]) => v && dict.set(k, v)); document.documentElement.lang = l; break } }
Object.defineProperty(String.prototype, 'T', { get() { return dict.get(String(this)) ?? String(this) } })
export const T = (parts, ...vals) => { const key = parts.join('{}'); let i = 0; return (dict.get(key) ?? key).replace(/\{\}/g, () => vals[i++]) }

// The documents live under ?mdroot= (default doc/): <root>index.json plus <root>分类/书名.md. Nothing else is assumed.
// A "{}" in it stands for the language: doc-{} (the language name) tries doc-en-US/, doc-en/, then falls back to doc/ (the "{}" dropped).
const wanted = (params.get('mdroot') || 'doc/').replace(/\/?$/, '/')
const tried = wanted.includes('{}') ? names.map(l => wanted.replace('{}', l)).concat(wanted.replace(/[-_.]?\{\}/, '')) : [wanted]
export let root = tried.at(-1), index = {}                  // index: the parsed <root>index.json
for (const r of tried) { const j = await grab(r + 'index.json', 'json'); if (j) { root = r; index = j; break } }

export const LIGHT = ['rose-pine', 'rustbook', 'github']
export const THEMES = ['ristretto', 'tokyo-night', 'gruvbox', 'osaka-jade', ...LIGHT]   // Omarchy dark, then light (+ classic doc sites)
export const cx = (...a) => a.filter(Boolean).join(' ')
export const catOf = k => k.split('/')[0], titleOf = k => k.split(/\/(.*)/s)[1]  // key = "分类/书名"

const ls = localStorage
export const narrow = matchMedia('(max-width: 860px)')      // phones: one column, no preview pane
narrow.onchange = () => m.redraw()
const hashDoc = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return '' } }   // the open doc lives in #hash
const stored = (defaults, ns = '') => Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
  let v; try { v = JSON.parse(ls['mdv.' + ns + k]) } catch {}
  v ??= d
  return [k, { enumerable: true, get: () => v, set: x => { v = x; ls['mdv.' + ns + k] = JSON.stringify(x) } }] }))

export const app = {
  idx: {},                                  // {分类: [书名…]} from <root>index.json
  left: hashDoc(), right: null,             // left = pinned doc, right = temporary preview (not in the URL)
  drawer: false, sticky: false,             // sticky: opened by click (a hover-opened drawer closes when the pointer leaves)
  barCount: 0, q: '',                        // q: the search box text (a #tag in a document fills it)
  site: {},                                 // {title, logos} from index.json (TI, NAV_LOGOS)
  vt: false,                                // vt: a view transition is animating (leaving panes needn't wait)

  get docs() { return Object.entries(this.idx).flatMap(([c, ts]) => ts.map(t => c + '/' + t)) },
  get barDocs() { return [...this.pins, ...this.history.filter(k => !this.pins.includes(k))] },  // pins, then recents
  get mostRows() { return Math.max(1, ...Object.values(this.idx).map(ts => ts.length)) },   // rows that show every item of every column
  get hiddenCount() { return this.docs.length - this.barCount },

  // preview: temporary right pane · promote: k becomes the left pane, the old left (and the preview) close
  preview(k) { if (k !== this.left && k !== this.right) this.show(this.left, k, false) },     // no view transition: hover must stay light
  follow(k) { narrow.matches ? this.promote(k) : this.preview(k) },                           // a link inside a doc
  promote(k) { if (k !== this.left || this.right) this.show(k) },
  hover(k, after) { clearTimeout(this.hovering); this.hovering = setTimeout(() => { this.preview(k); after?.() }, 100) },   // pills, drawer items, search hits
  unhover() { clearTimeout(this.hovering) },
  closePreview() { if (this.right) this.show(this.left) },
  togglePin(k) { this.pins = this.pins.includes(k) ? this.pins.filter(p => p !== k) : [...this.pins, k] },

  load(idx) { // index.json arrived: forget stale keys
    this.idx = idx; const ok = k => this.docs.includes(k)
    if (!ok(this.left)) this.left = this.docs[0] || ''
    this.pins = this.pins.filter(ok); this.history = this.history.filter(ok).slice(0, 5); this.visit(this.left)
    this.syncUrl(true) },

  show(left, right = null, transition = true) { // the only place that changes what is open
    const slide = left === this.right && left !== this.left       // promoted pane slides (CSS) instead of cross-fading
    const apply = () => {
      this.left = left; this.right = right
      this.visit(left)                                  // only a pinned/replaced doc enters history, hover previews don't
      this.syncUrl(); m.redraw.sync() }
    this.vt = transition && !slide && !!document.startViewTransition
    this.vt ? document.startViewTransition(apply) : apply() },
  visit(k) { if (!this.history.includes(k)) this.history = [k, ...this.history].slice(0, 5) },   // new docs enter at the front; revisits never reorder
  openDrawer(sticky) { this.drawer = true; this.sticky = sticky },
  expandAll() { this.rows = this.mostRows; this.openDrawer(true) },            // 余下N项: show everything
  syncUrl(replace) {                          // the open doc is the #hash; a new doc is a history entry (back button works)
    if (!replace && hashDoc() === this.left) return
    history[replace ? 'replaceState' : 'pushState'](0, '', location.pathname + location.search + (this.left ? '#' + encodeURIComponent(this.left) : '')) },
}
Object.defineProperties(app, stored({ rows: 4, tldr: false, theme: THEMES[0], split: .5, scroll: {} }))
Object.defineProperties(app, stored({ pins: [], history: [] }, root === 'doc/' ? '' : root))   // pins/history belong to one doc root
if (!THEMES.includes(app.theme)) app.theme = THEMES[0]
app.tldr = app.tldr === true                             // older versions stored "1"/"0"

// Markdown sources: fetched once, cached; `#id:N` index so `#q:N` tags can open that doc.
export const url = k => root + k.split('/').map(encodeURIComponent).join('/') + '.md'
const cache = new Map(), pull = k => fetch(url(k)).then(r => r.text(), () => '')
export const text = k => {                    // string once loaded, null while loading
  if (!cache.has(k)) { cache.set(k, null); pull(k).then(t => { cache.set(k, t); m.redraw() }) }
  return cache.get(k) }
export const ids = {}
export async function scan(keys) {            // 6 workers; each doc's leading "#id:N" → ids[N] = key
  let i = 0
  await Promise.all(Array.from({ length: 6 }, async () => { for (let k; (k = keys[i++]);) {
    const t = cache.get(k) ?? await pull(k); cache.set(k, t)
    const id = /^#id:(\d+)/.exec(t)?.[1]; if (id) ids[id] = k } }))
  m.redraw() }

// Full-text search needs no backend: every source is already in `cache` (scan above), so just filter it.
// Lower-cased copies are built lazily, on the first query (and rebuilt if a source changes).
const lower = new Map()
const lo = k => { const s = text(k); if (!s) return ''
  let e = lower.get(k); if (e?.src !== s) lower.set(k, e = { src: s, low: s.toLowerCase() }); return e.low }
export const search = q => {                  // all terms must appear (title or body); title matches first
  const cat = /^##(\S*)\s*/.exec(q), titleOnly = !cat && /^#(\s|$)/.test(q)    // "##分类 词…" = text inside that category · "# 词" (with a space) = titles only · "#词" is plain text
  const pool = cat ? app.docs.filter(k => catOf(k).toLowerCase().includes(cat[1].toLowerCase())) : app.docs
  const terms = q.slice(cat ? cat[0].length : titleOnly ? 1 : 0).toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return cat || titleOnly ? pool.map(k => ({ k, title: true, snip: '' })) : []
  return pool.flatMap(k => {
    const t = titleOf(k).toLowerCase(), b = titleOnly ? '' : lo(k)
    if (!terms.every(w => t.includes(w) || b.includes(w))) return []
    const w = terms.find(w => b.includes(w)), i = w ? b.indexOf(w) : -1
    return [{ k, w, title: terms.every(w => t.includes(w)),
      snip: i < 0 ? '' : text(k).slice(Math.max(0, i - 20), i + 70).replace(/\s+/g, ' ') }] })
    .sort((a, b) => b.title - a.title) }
