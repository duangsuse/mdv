// Reusable view pieces. Data flows one way: views read `app` (store.js) / `chat`, events call their actions, Mithril redraws.
// Nothing here keeps app state; the only state is per-gesture (pinAt) or per-popup (the selected row).
//   docItem — one document in any of its three lists (bar pill, drawer row, search hit): the same gestures, the same state classes
//   menu    — the completion popup under the search box (the chat input keeps a native <datalist>: Android keyboards show it as suggestions)
//   paneOf / scrollToRange / locate / scrollPreview / flash — small DOM helpers
import { app, cx } from './store.js'

export const paneOf = doc => [...document.querySelectorAll('.pane')].find(p => p.dataset.doc === doc)
// put a range at `frac` of its pane's height (the top, when it is taller than that)
export const scrollToRange = (pane, r, frac = .5) => { const at = r.getBoundingClientRect(), box = pane.getBoundingClientRect()
  pane.scrollTo({ top: pane.scrollTop + at.top - box.top - Math.max(0, box.height * frac - at.height / 2), behavior: 'smooth' }) }
// search preview: the first occurrence of `term` in the middle of its pane, its whole line selected
export const locate = (doc, term) => {
  const pane = paneOf(doc); if (!pane) return
  const words = document.createTreeWalker(pane.querySelector('.doc'), NodeFilter.SHOW_TEXT)
  for (let n; (n = words.nextNode());) {
    const i = n.data.toLowerCase().indexOf(term.toLowerCase()); if (i < 0) continue
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length); scrollToRange(pane, r)
    const s = getSelection(); s.removeAllRanges(); s.addRange(r)
    s.modify?.('move', 'backward', 'lineboundary'); s.modify?.('extend', 'forward', 'lineboundary')
    return } }
// wheel over a pill / the search box / a list that does not scroll itself: scrolls the preview (or the only pane) instead
export const scrollPreview = e => { e.preventDefault(); e.redraw = false
  ;(document.querySelector('.pane.r') || document.querySelector('.pane'))?.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1)) }
// replay a one-shot CSS animation class (bulb flicker, copied…)
export const flash = (el, cls, ms = 1000) => { if (!el) return
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); clearTimeout(el['_' + cls]); el['_' + cls] = setTimeout(() => el.classList.remove(cls), ms) }

// ---- a document in a list ----
//   hover (mouse, 0.1 s) → preview it, then `found` (e.g. scroll to the hit) · Ctrl/⌘ + hover → pin / unpin instead, no preview
//   wheel → scrolls the preview, unless the list ([data-scrolls]) can scroll itself · click → `pick` (default: it becomes the left pane)
// `cls` / `enter` / `pick` let a container add its own class and hooks (the menu's selected row).
let pinAt                                                // where the last Ctrl+hover toggled: the bar reorders under a still pointer, which is no new hover
const pinHover = (e, k) => { if (!(e.ctrlKey || e.metaKey)) return false
  app.unhover(); const at = pinAt; pinAt = [e.clientX, e.clientY]
  if (!at || Math.abs(e.clientX - at[0]) > 2 || Math.abs(e.clientY - at[1]) > 2) app.togglePin(k)
  return true }
export const docItem = (k, { cls, enter, pick, found } = {}) => ({
  'aria-current': k === app.left ? 'page' : null,
  style: app.read[k] > 1 ? { '--p': app.read[k] + '%' } : null,       // reading progress: ui.css paints it behind the label
  class: cx(cls, k === app.left && 'on', k === app.right && 'pv', app.pins.includes(k) && 'pin'),
  onpointerenter: e => { enter?.(); if (e.pointerType === 'mouse' && !pinHover(e, k)) app.hover(k, found) },
  onpointerleave: () => app.unhover(),
  onwheel: e => { const box = e.currentTarget.closest('[data-scrolls]')
    if (box && box.scrollHeight > box.clientHeight) e.redraw = false; else scrollPreview(e) },
  onclick: () => { app.unhover(); pick ? pick() : app.promote(k) } })

// ---- completion popup, owned by an input ----
// ↑↓ move the selection, Enter picks it, hovering a row selects it, a click picks it. Pressing on the list never takes the focus
// from the input, so it stays open (its scrollbar included). `first`: the selection after every change of the input
// (0: Enter takes the top row · −1: nothing selected, Enter belongs to the input until ↑↓).
export const menu = (first = 0) => { const s = { sel: first, dom: null,
  reset() { s.sel = first },
  key(e, items, pick) {                                  // true = handled
    const n = items.length; if (!n) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1
      s.sel = s.sel < 0 ? (d > 0 ? 0 : n - 1) : (s.sel + d + n) % n
      setTimeout(() => s.dom?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })); return true }
    if (e.key === 'Enter' && items[s.sel]) { e.preventDefault(); pick(items[s.sel]); return true }
    return false },
  // row(item, attrs, i): attrs = {class, onpointerenter, onclick} to spread on the row (or hand to docItem as cls / enter / pick)
  view: ({ items, pick, row, empty, ...attrs }) => m('.menu', { 'data-scrolls': '', ...attrs,
    onmousedown: e => { e.preventDefault(); e.redraw = false }, oncreate: v => s.dom = v.dom, onremove: () => s.dom = null },
  items.length ? items.map((x, i) => row(x, { class: cx(i === s.sel && 'sel'), onpointerenter: () => s.sel = i, onclick: () => pick(x) }, i)) : empty) }
  return s }
