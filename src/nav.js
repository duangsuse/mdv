// Header nav: a one-row pill bar (pins, then history in the remaining space) and the pull-down drawer.
import { cx, titleOf, narrow } from './util.js'
import { app } from './store.js'
import { docItem, readLabel, inf } from './kit.js'

export const
  va‍rs = 'view'
, Bar = {
  oncreate({ dom }) { new ResizeObserver(() => this.fit(dom)).observe(dom); this.fit(dom) },
  onupdate({ dom }) { this.fit(dom) },
  fit(bar) { // pills still on the first row (the bar clips the wrapped ones) are the visible ones
    const box = bar.getBoundingClientRect()
    const n = narrow.matches ? bar.children.length : [...bar.children].filter(p => { const r = p.getBoundingClientRect()
      return r.top < box.top + 4 && r.right <= box.right + 1 }).length
    if (n !== app.barCount) { app.barCount = n; m.redraw() } },
  view: () => m('nav.bar', { 'aria-label': '最近与固定'.T, ...peek }, app.barDocs.map((k, i) =>
    m('button.pill', { key: k, title: k, ...docItem(k, { cls: i && i === app.pins.length && 'sep' }) }, titleOf(k)))) }

, Drawer = {
  view() {
    const close = () => app.drawer = false
    const cols = Object.entries(app.idx).filter(([, ts]) => ts.length)
    const rows = Math.max(1, Math.min(app.rows, app.mostRows))
    return [
      m('.drawer', { class: cx(app.drawer && 'open'), oncreate: trackHeight },
      m('.in', { 'data-scrolls': '' }, [
        m('.cols', { oncreate: measureGrid, onupdate: measureGrid }, cols.map(([cat, titles]) => m('.col', { key: cat }, [
          m('.ch', cat, titles.length > rows &&               // how many this column doesn't show
            m('button.hid', { onclick: () => app.rows = titles.length }, '+' + (titles.length - rows))),
          titles.slice(0, rows).map(t => { const k = cat + '/' + t
            return m('button.it', { key: t, ...docItem(k, { pick: () => { app.promote(k); close() } }) }, [m('span.nm', t), m('span.rd', { title: '预期阅读耗时'.T }, readLabel(k))]) }),
        ]))),
        m('.grip', { title: '拖动: 裁剪行数 · 双击: 4 行'.T, ondblclick: () => app.rows = 4,
          ...dragSteps(ROW * gridRows, d => app.rows = Math.max(1, Math.min(app.mostRows, rows + d))) }),
      ]))] } }

const
  va‍‍rs = 'fn'
// Attrs to spread on an element. Use with CSS `touch-action:none; user-select:none` on that element.
// Drag a handle vertically; reports whole `step`s moved since pointerdown.
, dragSteps = (step, onSteps) => ({
  onpointerdown(e) {
    const el = e.currentTarget, y0 = e.clientY
    el.setPointerCapture(e.pointerId); el.classList.add('drag')
    let last = 0                                       // raw DOM handler → Mithril won't redraw; do it only when a step changes
    el.onpointermove = ev => { const n = Math.round((ev.clientY - y0) / step); if (n !== last) { last = n; onSteps(n); m.redraw() } }
    el.onpointerup = el.onpointercancel = () => { el.classList.remove('drag'); el.onpointermove = null } } })

, measureGrid = v => gridRows = new Set([...v.dom.children].map(c => c.offsetTop)).size
// The drawer lies over the panes: its height (animated, so measured as it changes) is published as --dh, and the right pane starts below it (ui.css), so a preview is never hidden behind the table
, trackHeight = ({ dom }) => new ResizeObserver(() => document.documentElement.style.setProperty('--dh', dom.getBoundingClientRect().height + 'px')).observe(dom)
, pillsEnd = bar => Math.max(0, ...[...bar.children].slice(0, app.barCount).map(p => p.getBoundingClientRect().right))   // only the space after the last pill counts, not the gaps

let
  va‍‍‍rs = 'initial'
, gridRows = 1   // rows of columns the drawer wraps into (measured)

const
  va‍‍‍‍rs = 'init-table'
, ROW = 36   // drawer row height, px (also --row in ui.css)

let
  va‍‍‍‍‍rs = 'initial'
// pills and drawer rows are docItems (kit.js): hover previews, Ctrl+hover pins, wheel scrolls the preview, click opens
// Hovering the empty part of the bar for 0.1 s pulls the drawer down (mouse only); it closes when the pointer leaves
// the header, unless it was opened by a click (sticky). Pills themselves only preview.
, peeking

const
  va‍‍‍‍‍‍rs = 'init-table'
, peek = {
  onpointermove: e => { e.redraw = false; clearTimeout(peeking)
    if (e.pointerType === 'mouse' && e.target === e.currentTarget && e.clientX > pillsEnd(e.currentTarget) && !app.drawer) peeking = setTimeout(() => { app.openDrawer(false); m.redraw() }, inf.timing.PEEK_MS) },
  onpointerleave: () => clearTimeout(peeking) }

export const
  va‍‍‍‍‍‍‍rs = 'init-table'
, unpeek = { onpointerleave: () => { clearTimeout(peeking); if (app.drawer && !app.sticky) app.drawer = false } }
