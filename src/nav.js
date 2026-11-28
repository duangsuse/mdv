// Header nav: a one-row pill bar (pins, then history in the remaining space) and the pull-down drawer.
import { app, cx, titleOf, catOf } from './store.js'

// Attrs to spread on an element. Use with CSS `touch-action:none; user-select:none` on that element.
// Fling up: quick upward swipe. Listens on window, no pointer capture (capture would retarget the click).
const flingUp = (onFling, { dist = 60, speed = .4 } = {}) => ({
  onpointerdown(e) {
    if (e.button || e.target.closest('[data-nofling]')) return
    const y0 = e.clientY, t0 = e.timeStamp
    addEventListener('pointerup', ev => {
      const dy = y0 - ev.clientY
      if (dy > dist && dy / (ev.timeStamp - t0 || 1) > speed) onFling() }, { once: true }) } })

// Drag a handle vertically; reports whole `step`s moved since pointerdown.
const dragSteps = (step, onSteps) => ({
  onpointerdown(e) {
    const el = e.currentTarget, y0 = e.clientY
    el.setPointerCapture(e.pointerId); el.classList.add('drag')
    let last = 0                                       // raw DOM handler → Mithril won't redraw; do it only when a step changes
    el.onpointermove = ev => { const n = Math.round((ev.clientY - y0) / step); if (n !== last) { last = n; onSteps(n); m.redraw() } }
    el.onpointerup = el.onpointercancel = () => { el.classList.remove('drag'); el.onpointermove = null } } })

let gridRows = 1                                         // rows of columns the drawer wraps into (measured)
const measureGrid = v => gridRows = new Set([...v.dom.children].map(c => c.offsetTop)).size
const ROW = 36                                           // drawer row height, px (also --row in ui.css)

// hover (mouse, 0.1 s) → preview in the right pane · click → replace the left pane · Ctrl/⌘-click → toggle pin
let hovering
const gestures = (k, { then } = {}) => ({
  onpointerenter: e => { if (e.pointerType === 'mouse') hovering = setTimeout(() => app.preview(k), 100) },
  onpointerleave: () => clearTimeout(hovering),
  onclick: e => { clearTimeout(hovering); if (e.ctrlKey || e.metaKey) app.togglePin(k); else { app.promote(k); then?.() } } })
const status = k => cx(k === app.left && 'on', k === app.right && 'pv', app.pins.includes(k) && 'pin')

// Hovering the empty part of the bar for 0.1 s pulls the drawer down (mouse only); it closes when the pointer leaves
// the header, unless it was opened by a click (sticky). Pills themselves only preview.
let peeking
const peek = {
  onpointermove: e => { e.redraw = false; clearTimeout(peeking)
    if (e.pointerType === 'mouse' && e.target === e.currentTarget && !app.drawer) peeking = setTimeout(() => { app.openDrawer(false); m.redraw() }, 100) },
  onpointerleave: () => clearTimeout(peeking) }
export const unpeek = { onpointerleave: () => { clearTimeout(peeking); if (app.drawer && !app.sticky) app.drawer = false } }

export const Bar = {
  oncreate({ dom }) { new ResizeObserver(() => this.fit(dom)).observe(dom); this.fit(dom) },
  onupdate({ dom }) { this.fit(dom) },
  fit(bar) { // pills still on the first row (the bar clips the wrapped ones) are the visible ones
    const n = [...bar.children].filter(p => p.offsetTop < 4 && p.offsetLeft + p.offsetWidth <= bar.clientWidth + 1).length
    if (n !== app.barCount) { app.barCount = n; m.redraw() } },
  view: () => m('.bar', peek, app.barDocs.map((k, i) =>
    m('button.pill', { key: k, title: k, class: cx(status(k), i && i === app.pins.length && 'sep'), ...gestures(k) }, titleOf(k)))) }

export const Drawer = {
  view() {
    const close = () => app.drawer = false
    const cols = Object.entries(app.idx).filter(([, ts]) => ts.length)
    const most = Math.max(1, ...cols.map(([, ts]) => ts.length))
    const cap = Math.max(1, Math.floor(innerHeight * .7 / gridRows / ROW) - 2)       // rows that fit under the header
    const rows = Math.max(1, Math.min(app.rows, most, cap))
    return [
      m('.drawer', { class: cx(app.drawer && 'open'), ...flingUp(close) }, m('.in', [
        m('.cols', { oncreate: measureGrid, onupdate: measureGrid }, cols.map(([cat, titles]) => m('.col', { key: cat }, [
          m('.ch', cat, titles.length > rows &&               // how many this column doesn't show
            m('button.hid', { 'data-nofling': 1, title: '本栏未显示的项数 · 点击全部显示', onclick: () => app.rows = titles.length }, '+' + (titles.length - rows))),
          titles.slice(0, rows).map(t => m('button.it', { key: t, class: status(cat + '/' + t), ...gestures(cat + '/' + t, { then: close }) }, t)),
        ]))),
        m('.grip', { 'data-nofling': 1, title: '拖动: 每栏行数 · 双击: 4 行', ondblclick: () => app.rows = 4,
          ...dragSteps(ROW * gridRows, d => app.rows = Math.max(1, Math.min(most, cap, rows + d))) }),
      ]))] } }
