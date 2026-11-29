// Elastic overscroll (+ scroll memory: scrollArea below), shared by the document panes (panes.js) and the chat log (chat.js): any scroller whose first child is its content.
// Overscroll after TDesktop (ElasticScroll): scrolling itself stays native; only a push past an edge (wheel / touch)
// is ours. It accumulates, maps to an offset that is soft for the first 4rem (÷2.5) and ×20 stiffer after, and on release
// springs back as (x0 + v0·amplitude·t)·e^(−stiffness/period·t), at most 1 s (v0 zeroed after 100 ms of stillness).
// The document slides (never stretches) and the edge glows in the accent colour.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const BAND = 20, SOFT = 2.5, AMPLITUDE = .31, PERIOD = 1.6, RETURN_MS = 1000, ZERO_V_MS = 100, MAX_V = 6000
const clamp = (x, m) => Math.max(-m, Math.min(m, x))
const accOf = (o, d) => o <= d ? o * SOFT : d * SOFT + (o - d) * BAND                // overscroll → accumulated push
const overOf = (a, d) => a <= d * SOFT ? a / SOFT : d + (a - d * SOFT) / BAND        // accumulated push → overscroll
export const bounce = pane => {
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

// The scroll area every scroller uses (document panes, the chat log): attrs to spread on it. Elastic overscroll; with `memo`
// it also goes back to where it was left: memo = { at: () => top | null (content not there yet), save: (top, fraction 0…1 | null while settling) => … }.
// `at` is asked on create and on each update until it answers once.
const placed = new WeakMap()                             // dom → when it was put back: scrolls while the layout settles (folding quotes, fonts) say nothing about reading
const place = (dom, memo) => { if (!memo || placed.has(dom)) return; const top = memo.at(); if (top == null) return
  placed.set(dom, performance.now()); dom.scrollTop = top; requestAnimationFrame(() => dom.scrollTop = top) }
export const scrollArea = memo => ({
  oncreate: ({ dom }) => { place(dom, memo); bounce(dom); if (memo) dom.addEventListener('scroll', () => memo.save(dom.scrollTop, performance.now() - (placed.get(dom) ?? Infinity) > 1000 ? dom.scrollTop / Math.max(1, dom.scrollHeight - dom.clientHeight) : null)) },
  onupdate: ({ dom }) => place(dom, memo) })
