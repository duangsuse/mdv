// Two columns: left = pinned doc, right = temporary preview. A pane is keyed by its doc, so promoting the right
// one just changes its slot: the CSS transition slides it over while the old left leaves.
import { app, T, root, cx, titleOf, text, narrow } from './store.js'
import { MdView } from './md.js'


// scroll memory: every doc's scroll position survives closing the pane and reloading the page (newest 60 kept)
const saving = {}
const save = (doc, top) => { clearTimeout(saving[doc]); saving[doc] = setTimeout(() => {
  const { [doc]: _, ...rest } = app.scroll; app.scroll = Object.fromEntries(Object.entries({ ...rest, [doc]: top }).slice(-60)) }, 250) }

// Overscroll after TDesktop (ElasticScroll): scrolling itself stays native; only a push past an edge (wheel / touch)
// is ours. It accumulates, maps to an offset that is soft for the first 4rem (÷2.5) and ×20 stiffer after, and on release
// springs back as (x0 + v0·amplitude·t)·e^(−stiffness/period·t), at most 1 s (v0 zeroed after 100 ms of stillness).
// The document slides (never stretches) and the edge glows in the accent colour.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const BAND = 20, SOFT = 2.5, AMPLITUDE = .31, PERIOD = 1.6, RETURN_MS = 1000, ZERO_V_MS = 100, MAX_V = 6000
const clamp = (x, m) => Math.max(-m, Math.min(m, x))
const accOf = (o, d) => o <= d ? o * SOFT : d * SOFT + (o - d) * BAND                // overscroll → accumulated push
const overOf = (a, d) => a <= d * SOFT ? a / SOFT : d + (a - d * SOFT) / BAND        // accumulated push → overscroll
const bounce = pane => {
  const doc = pane.firstChild, rem = () => 4 * parseFloat(getComputedStyle(document.documentElement).fontSize)   // 4rem
  let acc = 0, y = 0, v = 0, at = 0, side = 0, spring = 0, idle   // y: offset px (+ past the top, − past the bottom)
  const draw = () => {
    doc.style.transform = y ? `translateY(${y}px)` : ''
    const glow = Math.min(1, Math.abs(y) / rem()) ** .7                    // quick to show, saturating at 4rem
    pane.style.setProperty('--gy', Math.abs(y) + 'px')
    pane.style.setProperty('--gt', side > 0 ? glow : 0); pane.style.setProperty('--gb', side < 0 ? glow : 0) }
  const bounceBack = (x0, v0) => { const t0 = performance.now(); acc = 0; cancelAnimationFrame(spring)
    spring = requestAnimationFrame(function step(now) {
      const t = (now - t0) / 1000
      y = t * 1000 >= RETURN_MS ? 0 : (x0 + v0 * AMPLITUDE * t) * Math.exp(-BAND / PERIOD * t)
      if (Math.abs(y) < .3) y = 0
      draw(); spring = y ? requestAnimationFrame(step) : 0 }) }
  const release = () => bounceBack(y, performance.now() - at > ZERO_V_MS ? 0 : v)
  const push = dy => {                                      // dy > 0 scrolls down. true = used (the pane itself must not scroll)
    const top = pane.scrollTop <= 0, end = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1
    if (!y && !((top && dy < 0) || (end && dy > 0))) return false
    if (spring) { cancelAnimationFrame(spring); spring = 0; acc = Math.sign(y) * accOf(Math.abs(y), rem()) }   // caught mid-spring
    side = side && y ? side : dy < 0 ? 1 : -1
    acc = Math.max(0, side * acc - dy * side) * side         // pushing back in shrinks it, never past 0
    const prev = y, now = performance.now()
    y = side * overOf(Math.abs(acc), rem())
    v = clamp((y - prev) / Math.max(.001, (now - at) / 1000), MAX_V); at = now
    draw(); return true }
  if (reduced.matches) return
  pane.addEventListener('wheel', e => { if (!push(e.deltaY * (e.deltaMode === 1 ? 16 : 1))) return
    e.preventDefault(); clearTimeout(idle); idle = setTimeout(() => y && release(), 90) }, { passive: false })
  let last = 0
  pane.addEventListener('touchstart', e => last = e.touches[0].clientY, { passive: true })
  pane.addEventListener('touchmove', e => { const now = e.touches[0].clientY, d = last - now; last = now; if (push(d)) e.preventDefault() }, { passive: false })
  const lift = () => y && release()
  pane.addEventListener('touchend', lift); pane.addEventListener('touchcancel', lift) }

const restore = ({ dom, state, attrs: { doc } }) => {            // once the text is there (or the pane is new): back to where this doc was left
  if (state.restored || typeof text(doc) != 'string') return
  state.restored = true; const top = app.scroll[doc] || 0
  dom.scrollTop = top; requestAnimationFrame(() => dom.scrollTop = top) }

const Pane = {
  onbeforeremove: ({ dom }) => {                           // wait for the exit animation unless a view transition does it
    if (app.vt) return
    dom.classList.add('out'); return new Promise(done => setTimeout(done, 280)) },
  oncreate: v => { const { dom, attrs: { doc } } = v; restore(v); bounce(dom); dom.onscroll = () => save(doc, dom.scrollTop); new ResizeObserver(() => {       // CSS `resize` set an inline width: keep it as the split ratio instead
    if (!dom.style.width) return
    const box = dom.parentNode; box.classList.add('sizing'); clearTimeout(box.sizing); box.sizing = setTimeout(() => box.classList.remove('sizing'), 200)
    app.split = Math.min(.85, Math.max(.15, dom.offsetWidth / box.clientWidth)); dom.style.width = ''; m.redraw() }).observe(dom) },
  onupdate: restore,
  view: ({ attrs: { doc, slot } }) => {
    const src = text(doc)
    return m('.pane', { class: slot ? 'r' : 'l', 'data-doc': doc, style: { '--slot': slot } },
      m('.doc', [m('h1.title', titleOf(doc)), typeof src == 'string' ? m(MdView, { src, tldr: app.tldr }) : m('p.empty', '…')])) } }

export const Panes = {
  view() {
    if (!app.left) return m('main.panes', m('p.empty', T`${root} 里没有文档`))
    const panes = narrow.matches ? [[app.right || app.left, 0]] : [[app.left, 0], app.right && [app.right, 1]].filter(Boolean)
    return m('main.panes', { style: { '--split': app.split * 100 + 'cqw' }, class: cx(!narrow.matches && !app.right && "solo"), 'data-hint': '悬停标签 → 在此预览 · 单击 → 替换左栏'.T },
      panes.map(([doc, slot]) => m(Pane, { key: doc, doc, slot }))) } }

// wheel over a pill / the search box scrolls the preview (or the only pane) instead
export const scrollPreview = e => { e.preventDefault(); e.redraw = false
  ;(document.querySelector('.pane.r') || document.querySelector('.pane'))?.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1)) }

// search preview: scroll the first occurrence of `term` to the middle of its pane and select that line
export const locate = (doc, term) => {
  const pane = [...document.querySelectorAll('.pane')].find(p => p.dataset.doc === doc); if (!pane) return
  const words = document.createTreeWalker(pane.querySelector('.doc'), NodeFilter.SHOW_TEXT)
  for (let n; (n = words.nextNode());) {
    const i = n.data.toLowerCase().indexOf(term.toLowerCase()); if (i < 0) continue
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length)
    const at = r.getBoundingClientRect(), box = pane.getBoundingClientRect()
    pane.scrollTo({ top: pane.scrollTop + at.top - box.top - (box.height - at.height) / 2, behavior: 'smooth' })
    const s = getSelection(); s.removeAllRanges(); s.addRange(r)
    s.modify?.('move', 'backward', 'lineboundary'); s.modify?.('extend', 'forward', 'lineboundary')   // widen to the whole line
    return } }
