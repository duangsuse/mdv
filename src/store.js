// The app model + document sources: a plain object. Views read it; Mithril redraws after every event, so views just declare.
// Persisted fields are accessors (assign to save), so nothing has to remember to call save().
export const LIGHT = ['rose-pine', 'rustbook', 'github']
export const THEMES = ['ristretto', 'tokyo-night', 'gruvbox', 'osaka-jade', ...LIGHT]   // Omarchy dark, then light (+ classic doc sites)
export const cx = (...a) => a.filter(Boolean).join(' ')
export const catOf = k => k.split('/')[0], titleOf = k => k.split(/\/(.*)/s)[1]  // key = "分类/书名"

const ls = localStorage, P = new URLSearchParams(location.search)
const stored = defaults => Object.fromEntries(Object.entries(defaults).map(([k, d]) => {
  let v; try { v = JSON.parse(ls['mdv.' + k]) } catch {}
  v ??= d
  return [k, { enumerable: true, get: () => v, set: x => { v = x; ls['mdv.' + k] = JSON.stringify(x) } }] }))

export const app = {
  idx: {},                                  // {分类: [书名…]} from doc/index.json
  left: P.get('doc') || '', right: P.get('r') || null,   // left = pinned doc, right = temporary preview
  drawer: false, sticky: false,             // sticky: opened by click (a hover-opened drawer closes when the pointer leaves)
  barCount: 0,
  vt: false,                                // vt: a view transition is animating (leaving panes needn't wait)

  get docs() { return Object.entries(this.idx).flatMap(([c, ts]) => ts.map(t => c + '/' + t)) },
  get barDocs() { return [...this.pins, ...this.history.filter(k => !this.pins.includes(k))] },  // pins, then recents
  get hiddenCount() { return this.docs.length - this.barCount },

  // preview: temporary right pane · promote: k becomes the left pane, the old left (and the preview) close
  preview(k) { if (k !== this.left && k !== this.right) this.show(this.left, k) },
  promote(k) { if (k !== this.left || this.right) this.show(k) },
  closePreview() { if (this.right) this.show(this.left) },
  togglePin(k) { this.pins = this.pins.includes(k) ? this.pins.filter(p => p !== k) : [...this.pins, k] },

  load(idx) { // index.json arrived: forget stale keys
    this.idx = idx; const ok = k => this.docs.includes(k)
    if (!ok(this.left)) this.left = this.docs[0] || ''
    if (!ok(this.right) || this.right === this.left) this.right = null
    this.pins = this.pins.filter(ok); this.history = this.history.filter(ok).slice(0, 5); this.visit(this.left)
    this.syncUrl() },

  show(left, right = null) { // the only place that changes what is open
    const slide = left === this.right && left !== this.left       // promoted pane slides (CSS) instead of cross-fading
    const apply = () => {
      this.left = left; this.right = right
      this.visit(left)                                  // only a pinned/replaced doc enters history, hover previews don't
      this.syncUrl(); m.redraw.sync() }
    this.vt = !slide && !!document.startViewTransition
    this.vt ? document.startViewTransition(apply) : apply() },
  visit(k) { if (!this.history.includes(k)) this.history = [k, ...this.history].slice(0, 5) },   // new docs enter at the front; revisits never reorder
  openDrawer(sticky) { this.drawer = true; this.sticky = sticky },
  syncUrl() {
    this.left ? P.set('doc', this.left) : P.delete('doc'); this.right ? P.set('r', this.right) : P.delete('r')
    history.replaceState(0, '', '?' + P) },
}
Object.defineProperties(app, stored({ pins: [], history: [], rows: 4, tldr: false, theme: THEMES[0] }))
if (!THEMES.includes(app.theme)) app.theme = THEMES[0]
app.tldr = app.tldr === true                             // older versions stored "1"/"0"

// Markdown sources: fetched once, cached; `#id:N` index so `#q:N` tags can open that doc.
export const url = k => 'doc/' + k.split('/').map(encodeURIComponent).join('/') + '.md'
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
