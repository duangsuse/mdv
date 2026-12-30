// Reusable view pieces, and the seam between the reader and the chat. Data flows one way: views read `app` (store.js) / `chat`, events call their actions, Mithril redraws.
// Nothing here keeps app state; the only state is per-gesture (pinAt) or per-popup (the selected row), plus `slot` (what the chat tells the reader).
//
// 功能点索引（按文件里出现的顺序；括号里是导出名）
//   参数表      inf — 所有「定值」：聊天（轮数 / 重试 / 工具结果压缩 / read 上限 / 推理档位）、给模型的提示（SYS · SYS_EDIT · SYS_RO · NUT）、字体、模型预设、
//               服务商识别、会话与变更账本的存储键、锚点吸附与配色，以及 timing（悬停 / 离开 / 长按 / 滚动保存 / 阅读速度等毫秒数）
//   阅读时长    readSecs / readLabel — 文档的预计阅读秒数，和抽屉行右侧的 `<2m` / `N′` 标签
//   原文 ↔ 页面  select / paneOf / scrollToRange · locate（搜索预览：滚到命中处并选中整行）· rangeFor（源码行号 → 页面 Range）· showFrag（链接里的文字片段 → 选中并滚到那里）· picked（n 框用：选区及其覆盖的章节标题）·
//               spanOf / docOf（锚点链接 → 行号、文档）· linesOf（选中的文字 → 源码行号）
//   手势小件    scrollPreview（滚轮在标签 / 搜索框上时滚动预览栏）· flash（重放一次性 CSS 动画）
//   滚动区      bounce（弹性过冲）· scrollArea（所有滚动容器：弹性 + 位置记忆，首次布局稳定后才恢复）
//   遮罩        showVeil / unveil — 整屏 SVG，画出一条回复的锚点各指向正文的哪里（样式在 chat.css）；helpHints — F1 显示当前页面的提示
//   文档条目    docItem — 药丸 / 抽屉行 / 搜索命中共用的手势（悬停预览、Ctrl+悬停固定、点击替换左栏）和状态类（on · pv · pin · 阅读进度）
//   下拉菜单    menu — 搜索框补全、站点链接和最近话题
//   聊天接缝    Host / hostOf（聊天挂载点）· slot（聊天告诉阅读器的状态）· chatDoc（聊天坐在哪篇文档旁）·
//               reader（聊天眼中的阅读器：当前文档、分类、固定、打开、搜索，并带上 docs.js 对文档集的改动）· ui（聊天用的 DOM 小工具合集）
//   灯箱        Lightbox（md.js 经 cfg.zoom 调用：图片，或 mermaid 图）— 滚轮缩放 · 拖动平移 · 0 复位（pzAt / pzPut / pzHome）·
//               spot / pick（mermaid 图按语义高亮：流程图节点+连线、时间线列、时序图消息/参与者、饼图、甘特图，其余变暗）
//   其他        iconfont（图标字体，CDN 锁版本 + SRI，用到才加载）
import { cx, narrow, coarse, titleOf, catOf, emit, sheet } from './util.js'
import { app, root, index, ns, lsKey, T } from './store.js'
import { docs } from './io/docs.js'
import { unfoldAll, cfg } from './fmt/md.js'

export const
  va‍rs = 'view'
, Host = {
  oncreate: ({ dom, attrs: { name } }) => { hosts[name] = dom; emit('host', { name, dom }) },
  onremove: ({ dom, attrs: { name } }) => { if (hosts[name] === dom) { delete hosts[name]; emit('host', { name, dom: null }) } },
  view: ({ attrs: { name } }) => m('div', { class: name + '-host' }) }   // never any children of its own: the guest's root renders into it

, Lightbox = { view: () => at >= 0 && (() => { const { src, alt, html } = list[at]
  return m('dialog.lb', { oncreate: v => v.dom.showModal(), oncancel: e => { e.preventDefault(); close() }, onclick: e => { if (pz.moved) return void (pz.moved = false)   // the end of a drag is no click
      if (pz.k > 1 && e.target.closest('.pz')) return                      // zoomed in: only the background closes
      if (coarse.matches && list.length > 1 && e.target.tagName === 'IMG') { const r = e.target.getBoundingClientRect()
      return step(e.clientX < r.left + r.width / 2 ? -1 : 1) }
    close() },   // touch: tap the left / right half of the picture = previous / next, the background closes
    onkeydown: e => { if (e.key === '0') pzHome()
      if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1) } },
    onbeforeremove: v => { v.dom.classList.add('out'); return new Promise(r => setTimeout(r, 80)) } }, [
    m('.pz', { oncreate: () => setTimeout(() => spot(document.elementFromPoint(...ptr)), 300),   // opened under the pointer: its piece is lit at once
      onwheel: e => { e.preventDefault(); e.redraw = false; pzAt(e.currentTarget, pz.k * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0015)), e.clientX, e.clientY) },
      onpointerdown: e => { e.redraw = false; if (pz.k > 1) { pz.from = [e.clientX, e.clientY, pz.x, pz.y]; pz.moved = false; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('drag') } },
      onpointermove: e => { e.redraw = false; if (!pz.from) return; const [cx, cy, x, y] = pz.from
        if (Math.hypot(e.clientX - cx, e.clientY - cy) > 4) pz.moved = true
        if (pz.moved) { pz.x = x + e.clientX - cx; pz.y = y + e.clientY - cy; pzPut(e.currentTarget) } },
      onpointerup: e => { e.redraw = false; pz.from = null; e.currentTarget.classList.remove('drag') } }, html ? m.trust(html) : m('img', { src, alt })),
    m('.cap', [alt, list.length > 1 && m('span.n', ` ${at + 1} / ${list.length}${coarse.matches ? '' : ' · ← →'}`)]),
    list.length > 1 && [-1, 1].map(d => m('button.step', { key: d, class: d < 0 ? 'prev' : 'next', 'aria-label': d < 0 ? '←' : '→', onclick: e => { e.stopPropagation(); step(d) } },   // touch: the bottom corners step (ui.css shows them only there)
      m('svg', { viewBox: '0 0 24 24' }, m('path', { d: d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7' }))))]) })() }

export const
  va‍‍rs = 'fn'
, readSecs = k => { const t = docs.peek(k); if (!t) return 0
  let e = secsMemo.get(k)
  if (e?.src !== t) secsMemo.set(k, e = { src: t, secs: estimateReadSecs(t) })
  return e.secs }

, readLabel = k => minutes(readSecs(k))
, readTextLabel = t => minutes(estimateReadSecs(t))
, select = r => { const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
, paneOf = doc => [...document.querySelectorAll('.pane')].find(p => p.dataset.doc === doc)

// put a range at `frac` of its pane's height (the top, when it is taller than that)
, scrollToRange = (pane, r, frac = .5) => { const at = r.getBoundingClientRect(), box = pane.getBoundingClientRect()
  pane.scrollTo({ top: pane.scrollTop + at.top - box.top - Math.max(0, box.height * frac - at.height / 2), behavior: 'smooth' }) }

// search preview: the first occurrence of `term` in the middle of its pane, its whole line selected
, locate = (doc, term) => {
  const pane = paneOf(doc); if (!pane) return
  for (const n of texts(pane)) {
    const i = n.data.toLowerCase().indexOf(term.toLowerCase()); if (i < 0) continue
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length); scrollToRange(pane, r)
    select(r); const s = getSelection(); s.modify?.('move', 'backward', 'lineboundary'); s.modify?.('extend', 'forward', 'lineboundary')
    return } }

, rangeFor = (doc, a, b) => {                           // source lines a..b → {r: the Range in the document's pane, pane}
  const pane = paneOf(doc), src = (docs.text(doc) || '').split('\n'); if (!pane) return
  const live = src.slice(a - 1, b).map(l => norm(plain(l))).filter(l => l.length > 1); if (!live.length) return
  const { buf, at } = flat(pane)
  let s = -1; for (const l of live) if ((s = buf.indexOf(l.slice(0, 14))) >= 0) break; if (s < 0) return
  const tail = live.at(-1).slice(-14), t = buf.indexOf(tail, s), e = t >= 0 ? t + tail.length - 1 : s, r = document.createRange()
  r.setStart(...at[s]); r.setEnd(at[e][0], at[e][1] + 1); return { r, pane } }

// a link's text fragment (util.js fragOf: start[, end]) → the passage selected and put in the middle of its pane; false while it is not there (the document is not drawn yet, or has no such text)
, showFrag = (doc, [start, end]) => { const pane = paneOf(doc); if (!pane?.querySelector('article.md')) return false
  const { buf, at } = flat(pane, true), a = norm(start), i = a ? buf.indexOf(a) : -1; if (i < 0) return false
  const b = end ? norm(end) : '', j = b ? buf.indexOf(b, i + a.length) : -1, z = j >= 0 ? j + b.length : i + a.length
  const r = document.createRange(); r.setStart(...at[i]); r.setEnd(at[z - 1][0], at[z - 1][1] + 1)
  select(r); scrollToRange(pane, r); return true }

, showHead = (doc, id) => { const pane = paneOf(doc); if (!pane) return
  for (const [h, key] of headings(pane)) if (key === id) { const r = document.createRange(); r.selectNodeContents(h); select(r); scrollToRange(pane, r); break } }

// what is selected in a document's pane, for the n box: { doc, text, heads: [{ id, title }] } — null when it is nothing of the document's own text (none, in the chat, or reaching into an opened Nutshell box)
, picked = () => { const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null
  const r = s.getRangeAt(0), at = r.commonAncestorContainer, pane = (at.nodeType === 1 ? at : at.parentElement)?.closest('.pane[data-doc]'), text = s.toString().trim()
  if (!pane || !text || [...pane.querySelectorAll('.nut-box')].some(b => r.intersectsNode(b))) return null
  const heads = []
  for (const [h, id, title] of headings(pane)) { if (!r.intersectsNode(h)) continue
    const x = r.cloneRange(), all = document.createRange(); all.selectNodeContents(h)                    // some of its words are selected, not only its edge (a triple click ends at the start of the next block)
    if (x.compareBoundaryPoints(Range.START_TO_START, all) < 0) x.setStart(all.startContainer, all.startOffset)
    if (x.compareBoundaryPoints(Range.END_TO_END, all) > 0) x.setEnd(all.endContainer, all.endOffset)
    if (x.toString().trim()) heads.push({ id, title }) }
  return { doc: pane.dataset.doc, text, heads } }

, spanOf = a => a.getAttribute('href').slice(8).split('-').map(Number)   // an anchor link "#anchor:12-18" → [12, 18]
, docOf = a => a.closest('[data-doc]')?.dataset.doc   // …and the document its message was about

, linesOf = (doc, sel) => {                             // selected text → [first, last] source lines
  const src = (docs.text(doc) || '').split('\n').map(plain), want = sel.split('\n').map(l => norm(plain(l))).filter(Boolean)
  if (!want.length) return
  const find = (needle, from) => src.findIndex((l, i) => i >= from && norm(l).includes(needle))
  const a = find(want[0].slice(0, 16), 0); if (a < 0) return
  const b = find(want.at(-1).slice(-16), a); return [a + 1, (b < 0 ? a : b) + 1] }

// wheel over a pill / the search box / a list that does not scroll itself: scrolls the preview (or the only pane) instead
, scrollPreview = e => { e.preventDefault(); e.redraw = false
  ;(document.querySelector('.pane.r:not(.out)') || document.querySelector('.pane:not(.out)'))?.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1)) }

// replay a one-shot CSS animation class (bulb flicker, copied…)
, flash = (el, cls, ms = 1000) => { if (!el) return
  el.classList.remove(cls)
  void el.offsetWidth
  el.classList.add(cls)
  clearTimeout(el['_' + cls])
  el['_' + cls] = setTimeout(() => el.classList.remove(cls), ms) }

, bounce = pane => {
  if (reduced.matches) return
  const content = pane.firstChild, style = pane.style
  const atEnd = top => top + pane.clientHeight >= pane.scrollHeight - 1
  let acc = 0, y = 0, v = 0, at = 0, side = 0, bandAt   // y: offset px (+ past the top, − past the bottom)
  let frame = 0, drawn = 0, glowSide = 0, springAt = null, x0, v0, idle = 0, wheelAt
  const draw = () => {
    const nextSide = y ? side : 0
    if (y === drawn && nextSide === glowSide) return
    if (glowSide && glowSide !== nextSide) style.removeProperty(glowSide > 0 ? '--gt' : '--gb')
    content.style.transform = y ? `translateY(${y}px)` : ''
    if (y) {
      const px = Math.abs(y)
      style.setProperty('--gy', px + 'px')
      style.setProperty(nextSide > 0 ? '--gt' : '--gb', Math.min(1, px / bandAt) ** .7)   // quick to show, saturating at 4rem
    } else style.removeProperty('--gy')
    drawn = y; glowSide = nextSide }
  // Consume every delta, but paint only the latest displacement once per frame.
  const step = now => {
    frame = 0
    if (springAt !== null) {
      const elapsed = now - springAt, t = elapsed / 1000
      y = elapsed >= RETURN_MS ? 0 : (x0 + v0 * AMPLITUDE * t) * Math.exp(-BAND / PERIOD * t)
      if (Math.abs(y) < .3) { y = 0; springAt = null }
      else schedule() }
    draw() }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(step) }
  const release = () => { if (!y) return
    springAt = performance.now(); x0 = y; v0 = springAt - at > ZERO_V_MS ? 0 : v; acc = 0; schedule() }
  const push = (target, dy) => {                             // dy > 0 scrolls down. true = used (the pane itself must not scroll)
    if (!dy) return false
    if (!y) { const top = pane.scrollTop; if (dy < 0 ? top > 0 : !atEnd(top)) return false }
    if (inner(target, pane, dy)) return false
    if (!y) bandAt = 4 * parseFloat(getComputedStyle(document.documentElement).fontSize)
    if (springAt !== null) { springAt = null; acc = Math.sign(y) * accOf(Math.abs(y), bandAt) }   // caught mid-spring
    if (!y) side = dy < 0 ? 1 : -1
    acc = Math.max(0, side * acc - dy * side) * side         // pushing back in shrinks it, never past 0
    const prev = y, now = performance.now()
    y = side * overOf(Math.abs(acc), bandAt)
    v = clamp((y - prev) / Math.max(.001, (now - at) / 1000), MAX_V); at = now
    schedule(); return true }
  const wheelIdle = () => { const wait = wheelAt + 90 - performance.now()
    if (wait > 0) idle = setTimeout(wheelIdle, wait)
    else { idle = 0; release() } }
  pane.addEventListener('wheel', e => { const mode = e.deltaMode; if (!push(e.target, e.deltaY * (mode === 1 ? 16 : 1))) return
    e.preventDefault(); wheelAt = at; if (!idle) idle = setTimeout(wheelIdle, 90) }, { passive: false })
  // A non-passive touchmove handler makes the browser wait for the main thread on every scroll: it is only attached while the pane sits at an edge (or is springing back),
  // the one place where a push may be ours. In the middle of a document the scroll stays on the compositor.
  let last = 0, armed = false
  const move = e => { const now = e.touches[0].clientY, d = last - now; last = now; if (push(e.target, d)) e.preventDefault() }
  const arm = () => { const top = pane.scrollTop, edge = !!y || top <= 0 || atEnd(top)
    if (edge !== armed) { armed = edge; pane[edge ? 'addEventListener' : 'removeEventListener']('touchmove', move, { passive: false }) } }
  pane.addEventListener('scroll', arm, { passive: true }); arm()
  pane.addEventListener('touchstart', e => { last = e.touches[0].clientY; arm() }, { passive: true })
  pane.addEventListener('touchend', release); pane.addEventListener('touchcancel', release) }

, scrollArea = memo => ({
  oncreate: ({ dom }) => { place(dom, memo)
    bounce(dom)
    if (memo) dom.addEventListener('scroll', () => memo.save(dom.scrollTop, performance.now() - (placed.get(dom) ?? Infinity) > 1000 ? dom.scrollTop / Math.max(1, dom.scrollHeight - dom.clientHeight) : null)) },
  onupdate: ({ dom }) => place(dom, memo) })

, unveil = () => { const v = veil; veil = null; if (!v) return; v.classList.add('out'); setTimeout(() => v.remove(), 260) }

, showVeil = links => { unveil()
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), id = ++veilId
  const el = (tag, attrs, parent = svg) => { const n = document.createElementNS(NS, tag)
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.append(n)
    return n }
  const shape = links.map(({ from, box, pane }, i) => { const on = box.bottom > pane.top && box.top < pane.bottom, top = Math.max(box.top, pane.top), bottom = Math.min(box.bottom, pane.bottom)
    return { i, color: inf.PALETTE[i % inf.PALETTE.length], on, from,
      rect: { x: box.left - 4, y: top - 2, w: box.width + 8, h: bottom - top + 4 },
      to: { x: Math.min(box.right + 6, pane.right - 8), y: on ? (top + bottom) / 2 : box.top < pane.top ? pane.top + 6 : pane.bottom - 6 } } })
  const shown = shape.filter(s => s.on).sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h)      // biggest first: the smaller ones are drawn over it
  const defs = el('defs', {})
  for (const s of shown) {
    const g = el('g', { style: `--c:${s.color}` }), cut = shown.filter(o => o !== s && o.rect.w * o.rect.h < s.rect.w * s.rect.h && hits(o.rect, s.rect))
    if (cut.length) { const mk = el('mask', { id: `veil${id}-${s.i}`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: innerWidth, height: innerHeight }, defs)
      el('rect', { x: 0, y: 0, width: innerWidth, height: innerHeight, fill: '#fff' }, mk)
      for (const o of cut) el('rect', { x: o.rect.x, y: o.rect.y, width: o.rect.w, height: o.rect.h, rx: 5, fill: '#000' }, mk)
      g.setAttribute('mask', `url(#veil${id}-${s.i})`) }
    el('rect', { x: s.rect.x, y: s.rect.y, width: s.rect.w, height: s.rect.h, rx: 5 }, g) }
  for (const s of shape) { const g = el('g', { style: `--c:${s.color}` }), ax = s.from.left, ay = s.from.top + s.from.height / 2, { x, y } = s.to
    el('path', { d: `M${ax} ${ay}C${ax - 70} ${ay} ${x + 70} ${y} ${x} ${y}` }, g)
    el('circle', { cx: x, cy: y, r: 3 }, g)
    el('circle', { cx: ax, cy: ay, r: 2.5 }, g) }
  if (!shape.length) return
  svg.setAttribute('class', 'veil'); document.body.append(svg); veil = svg }

, docItem = (k, { cls, enter, pick, found } = {}) => ({
  'aria-current': k === app.left ? 'page' : null,
  style: app.read[k] > 1 || k === app.left ? { '--p': (app.read[k] || 0) + '%' } : null,       // reading progress: ui.css paints it behind the label (the open one always has it: near the top its look must not flip with the 1% threshold)
  class: cx(cls, k === app.left && 'on', k === app.right && 'pv', app.pins.includes(k) && 'pin'),
  onpointerenter: e => { enter?.(); if (e.pointerType === 'mouse' && !pinHover(e, k)) app.hover(k, found, inf.timing.HOVER_MS) },
  onpointerleave: () => { app.unhover(); app.leave(inf.timing.LEAVE_MS) },
  onwheel: e => { const box = e.currentTarget.closest('[data-scrolls]')
    if (box && box.scrollHeight > box.clientHeight) e.redraw = false; else scrollPreview(e) },
  onclick: () => { app.unhover(); pick ? pick() : app.promote(k) } })

// ---- shared menu, owned by an input or a button ----
// ↑↓ move the selection, Enter picks it, hovering a row selects it, a click picks it. Pressing on the list never takes the focus
// from the input, so it stays open (its scrollbar included). `first`: the selection after every change of the input
// (0: Enter takes the top row · −1: nothing selected, Enter belongs to the input until ↑↓).
, menu = (first = 0) => { const s = { sel: first, dom: null, open: false,
  reset() { s.sel = first },
  key(e, items, pick) {                                  // true = handled
    const n = items.length; if (!n) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1
      s.sel = s.sel < 0 ? (d > 0 ? 0 : n - 1) : (s.sel + d + n) % n
      setTimeout(() => s.dom?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })); return true }
    if (e.key === 'Enter' && items[s.sel]) { e.preventDefault(); pick(items[s.sel]); return true }
    return false },
  // Button dropdown. Enter clicks the actual row so anchors keep their native navigation.
  dropdown({ title, label, items, pick, hover, ...opts }) {
    const rest = hover && { onpointerenter: e => hover(e, true), onpointerleave: e => hover(e, false) }
    return [m('button.ttl', { ...rest, title, 'aria-expanded': s.open,
      onclick: e => { if (hover && e.pointerType === 'mouse') return; e.currentTarget.focus(); s.open = !s.open; s.reset() }, onblur: () => { s.open = false },
      onkeydown: e => { if (s.open && !s.key(e, items, () => s.dom?.children[s.sel]?.click()) && e.key === 'Escape') { e.stopPropagation(); s.open = false } } }, label),
    s.open && s.view({ ...rest, ...opts, items, pick: x => { s.open = false; pick(x) } })] },
  // row(item, attrs, i): attrs = {class, onpointerenter, onclick} to spread on the row (or hand to docItem as cls / enter / pick)
  view: ({ items, pick, row, empty, ...attrs }) => m('.menu', { 'data-scrolls': '', ...attrs,
    onmousedown: e => { e.preventDefault(); e.redraw = false }, oncreate: v => { s.dom = v.dom; v.dom.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }) }, onremove: () => s.dom = null },
  items.length ? items.map((x, i) => row(x, { class: cx(i === s.sel && 'sel'), onpointerenter: () => s.sel = i, onclick: () => pick(x) }, i)) : empty) }
  return s }

, hostOf = name => hosts[name] ?? null
// Where the chat sits, derived (never stored): beside the left doc while no preview is open; on phones, fullscreen over the open one. '' = not shown.
, chatDoc = () => !slot.ready || !app.left ? '' : narrow.matches ? (slot.full ? app.right || app.left : '') : app.right ? '' : app.left
// The icon font (Font Awesome 7 from the CDN, `<i class="fa-solid fa-moon">`): loaded the first time something shows an icon (the site's logos, the settings dialog's links)
, iconfont = () => sheet('https://cdn.bootcdn.net/ajax/libs/font-awesome/7.0.1/css/all.min.css', 'sha384-rWj9FmWWt3OMqd9vBkWRhFavvVUYalYqGPoMdL1brs/qvvqz88gvLShYa4hKNyqb')

const
  va‍‍‍rs = 'fn'
, estimateReadSecs = (t) => {
  const { READ_CJK_PER_MIN, READ_WORDS_PER_MIN, READ_MIN_SECS } = inf.timing
  const cjk = (t.match(CJK) || []).length, words = (t.replace(CJK, ' ').match(/[\p{L}\p{N}]+/gu) || []).length
  return Math.max(READ_MIN_SECS, Math.round(cjk / READ_CJK_PER_MIN * 60 + words / READ_WORDS_PER_MIN * 60))
}

, helpHints = () => {
  let overlay
  const close = () => { const d = overlay; overlay = null; d.close(); d.remove() }
  addEventListener('keydown', e => {
    const f1 = e.key === 'F1' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
    if (!f1 && !overlay) return
    e.stopPropagation()
    if (!f1 && e.key !== 'Escape') return
    e.preventDefault()
    if (e.repeat) return
    if (overlay) return close()

    const dialog = Object.assign(document.createElement('dialog'), { className: 'f1-hints' }), badges = document.createDocumentFragment()
    const hints = new Map(), seen = new Set(), gap = 6
    for (const el of document.querySelectorAll('[title]')) {
      const text = el.getAttribute('title').trim()
      if (!text || seen.has(text) || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
      for (const r of el.getClientRects()) {
        const l = Math.max(r.left, 0), t = Math.max(r.top, 0), b = Math.min(r.bottom, innerHeight), right = Math.min(r.right, innerWidth)
        // A client rect can still be clipped by a scroller or covered by a menu or modal.
        if (l >= right || t >= b || !el.contains(document.elementFromPoint((l + right) / 2, (t + b) / 2))) continue
        const badge = Object.assign(document.createElement('span'), { className: 'f1-hint', tabIndex: 0,
          textContent: text.replace(/\s+/g, ' ').replace(/^(.{9}).+$/u, '$1…') })
        badge.setAttribute('aria-label', text)
        badge.style.left = gap + clamp(l - gap, innerWidth - 40) + 'px'
        badge.style.top = gap + clamp(t - gap, innerHeight - 28) + 'px'
        badge.style.setProperty('--hint-width', Math.max(28, right - l) + 'px')
        hints.set(badge, text); seen.add(text); badges.append(badge); break
      }
    }
    if (!hints.size) return
    const detail = Object.assign(document.createElement('span'), { className: 'f1-detail', hidden: true })
    detail.setAttribute('aria-hidden', 'true') // the focusable badge already has the full label
    const show = ({ target }) => {
      const text = hints.get(target); if (!text) return
      detail.textContent = text; detail.hidden = false
      const r = target.getBoundingClientRect(), w = detail.offsetWidth, h = detail.offsetHeight
      detail.style.left = gap + clamp(r.left - gap, innerWidth - w - 2 * gap) + 'px'
      const y = r.bottom + gap + h <= innerHeight - gap ? r.bottom + gap : r.top - gap - h
      detail.style.top = gap + clamp(y - gap, innerHeight - h - 2 * gap) + 'px' }
    const hide = () => { detail.hidden = true }
    dialog.addEventListener('pointerover', show); dialog.addEventListener('pointerout', hide)
    dialog.addEventListener('focusin', show); dialog.addEventListener('focusout', hide)
    dialog.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); close() })
    dialog.addEventListener('close', () => { if (overlay === dialog) close() })   // closed by the system (Android Back)
    dialog.setAttribute('aria-label', T`页面提示`)
    document.body.append(dialog); overlay = dialog; dialog.showModal() // focus the dialog before inserting tabbable badges
    dialog.append(badges, detail)
  }, true) }

, minutes = (s) => { return s ? (s < 90 ? '<2m' : Math.round(s / 60) + '′') : '' }
// Lines of a document's source ↔ its rendered text (the chat's anchors [[L12-L18]] and quotes): markdown syntax is stripped and whitespace ignored on both sides
, plain = l => l.replace(/<[^>]+>/g, '').replace(/^[\s#>*\-+\d.|]+/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim()
, norm = s => s.replace(/\s+/g, '').toLowerCase()

// Section IDs are scoped to the article; keep Unicode and disambiguate repeated headings in document order.
, headings = function* (pane) { const used = new Set()
  for (const h of pane.querySelectorAll('article.md :is(h1,h2,h3,h4,h5,h6)')) { if (h.closest('.nut-box,.tgq,blockquote')) continue
    const title = h.textContent.trim(); if (!title) continue
    const base = title.replace(/\s+/g, '-'); let id = base
    for (let n = 2; used.has(id); n++) id = base + '-' + n
    used.add(id); yield [h, id, title] } }

// a pane's text without whitespace, lower-cased, and where each of its characters is: { buf, at: [[text node, index]] } (own: not what an opened Nutshell box adds)
, flat = (pane, own = false) => { const at = []; let buf = ''
  for (const n of texts(pane)) { if (own && n.parentElement.closest('.nut-box')) continue
    for (let i = 0; i < n.data.length; i++) { if (/\s/.test(n.data[i])) continue
      const c = n.data[i].toLowerCase(); buf += c; for (let k = 0; k < c.length; k++) at.push([n, i]) } }
  return { buf, at } }

, clamp = (x, m) => Math.max(-m, Math.min(m, x))
, accOf = (o, d) => o <= d ? o * SOFT : d * SOFT + (o - d) * BAND   // overscroll → accumulated push
, overOf = (a, d) => a <= d * SOFT ? a / SOFT : d + (a - d * SOFT) / BAND   // accumulated push → overscroll

// A scroller inside the pane (a code block, a tall tool result) that can still move in that direction keeps the gesture: the pane's edge push must not swallow it
, inner = (el, pane, dy) => { for (; el && el !== pane; el = el.parentElement) { const o = getComputedStyle(el).overflowY
  if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1 && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true }
  return false }

, place = (dom, memo) => { if (!memo || placed.has(dom)) return; const top = memo.at(); if (top == null) return
  placed.set(dom, performance.now()); dom.scrollTop = top; requestAnimationFrame(() => dom.scrollTop = top) }

, hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

, pinHover = (e, k) => { if (!(e.ctrlKey || e.metaKey)) return false
  app.unhover(); const at = pinAt; pinAt = [e.clientX, e.clientY]
  if (!at || Math.abs(e.clientX - at[0]) > 2 || Math.abs(e.clientY - at[1]) > 2) app.togglePin(k)
  return true }

, close = () => { at = -1; pzHome(); spot(null) }
, step = d => { at = (at + d + list.length) % list.length; pzHome() }

, pick = (svg, t) => { const all = q => [...svg.querySelectorAll(q)], cx = e => { const r = e.getBoundingClientRect(); return (r.left + r.right) / 2 }, fill = e => getComputedStyle(e).fill
  const node = t.closest('.node'), eLab = t.closest('.edgeLabel'), ePath = t.closest('path[data-edge]')
  if (node || eLab || ePath) { const edges = all('path[data-edge]'), labels = all('.edgeLabel'), nodes = all('.node')
    const ends = p => { const m = p.getScreenCTM(), L = p.getTotalLength(); return [0, L].map(l => { const q = p.getPointAtLength(l); return [q.x * m.a + q.y * m.c + m.e, q.x * m.b + q.y * m.d + m.f] }) }
    const on = (n, [x, y]) => { const r = n.getBoundingClientRect(); return x > r.left - 10 && x < r.right + 10 && y > r.top - 10 && y < r.bottom + 10 }
    const labelOf = p => labels.find(l => l.querySelector(`[data-id="${CSS.escape(p.dataset.id)}"]`))
    const ke = node ? edges.filter(p => ends(p).some(q => on(node, q))) : [ePath || edges.find(p => labelOf(p) === eLab)].filter(Boolean)
    const kn = nodes.filter(n => n === node || ke.some(p => ends(p).some(q => on(n, q)))), kl = ke.map(labelOf)
    return [...nodes.filter(n => !kn.includes(n)), ...edges.filter(p => !ke.includes(p)), ...labels.filter(l => !kl.includes(l))] }
  const col = t.closest('.timeline-node, .taskWrapper, .eventWrapper, .lineWrapper')
  if (col) { const b = col.getBoundingClientRect(), c = (b.left + b.right) / 2
    return all('.taskWrapper, .eventWrapper, .lineWrapper, .timeline-node:not(.taskWrapper *, .eventWrapper *, .lineWrapper *)').filter(x => { const r = x.getBoundingClientRect(), m = (r.left + r.right) / 2
      return !((m >= b.left - 1 && m <= b.right + 1) || (r.left - 1 <= c && c <= r.right + 1)) }) }
  const lives = all('line.actor-line'), msg = t.closest('text.messageText, line[class^=messageLine]'), act = t.closest('rect.actor, text.actor, line.actor-line')
  if (lives.length && (msg || act)) { const actors = lives.map(l => ({ x: cx(l), els: [l, ...all('rect.actor, text.actor').filter(e => Math.abs(cx(e) - cx(l)) < 4)] }))
    const lines = all('line[class^=messageLine]'), msgs = lines.map(l => ({ els: [l, /messageText/.test(l.previousElementSibling?.getAttribute('class')) && l.previousElementSibling].filter(Boolean), r: l.getBoundingClientRect() }))
    const touch = (m, a) => Math.abs(m.r.left - a.x) < 12 || Math.abs(m.r.right - a.x) < 12
    const km = msg ? msgs.filter(m => m.els.includes(msg)) : []
    const ka = msg ? actors.filter(a => km.some(m => touch(m, a))) : actors.filter(a => a.els.includes(act))
    const keepM = msg ? km : msgs.filter(m => ka.some(a => touch(m, a))), keepA = msg ? ka : actors.filter(a => ka.includes(a) || keepM.some(m => touch(m, a)))
    const keep = [...keepM, ...keepA].flatMap(x => x.els)
    return [...actors, ...msgs].flatMap(x => x.els).filter(e => !keep.includes(e)) }
  const sl = t.closest('path.pieCircle, text.slice, .legend')
  if (sl) { const ps = all('path.pieCircle'), ts = all('text.slice'), lg = all('.legend'), key = l => fill(l.querySelector('rect'))
    const i = sl.matches('path') ? ps.indexOf(sl) : sl.matches('text') ? ts.indexOf(sl) : ps.findIndex(p => fill(p) === key(sl)); if (i < 0) return []
    const keep = [ps[i], ts[i], lg.find(l => key(l) === fill(ps[i]))]; return [...ps, ...ts, ...lg].filter(x => !keep.includes(x)) }
  const task = t.closest('rect.task, text.taskText')
  if (task) { const id = task.id.replace(/-text$/, ''); return all('rect.task, text.taskText').filter(x => x.id.replace(/-text$/, '') !== id) }
  for (let e = t; e !== svg && !e.matches('.root,.nodes,.clusters,.subgraphs'); e = e.parentElement) {
    const sib = [...e.parentElement.children].filter(x => !x.matches('style,defs,marker,title,desc,metadata')); if (sib.length < 3) continue
    return sib.filter(x => x !== e) }
  return [] }

, spot = t => { const svg = t?.closest?.('.fig.mermaid svg, .lb .pz svg'), next = svg ? pick(svg, t) : []
  for (const e of dimmed) if (!next.includes(e)) { e.classList.remove('mmd-dim'); dimmed.delete(e) }
  for (const e of next) { e.classList.add('mmd-dim'); dimmed.add(e) } }

, pzPut = el => { const lx = Math.max(0, (el.offsetWidth * pz.k - innerWidth) / 2), ly = Math.max(0, (el.offsetHeight * pz.k - innerHeight) / 2)
  pz.x = clamp(pz.x, lx); pz.y = clamp(pz.y, ly)
  el.classList.toggle('z', pz.k > 1); el.style.transform = pz.k === 1 ? '' : `translate(${pz.x}px,${pz.y}px) scale(${pz.k})` }

, pzAt = (el, k, cx, cy) => { k = Math.max(1, Math.min(8, k)); const f = k / pz.k, px = cx - innerWidth / 2, py = cy - innerHeight / 2
  pz.x = px - (px - pz.x) * f; pz.y = py - (py - pz.y) * f; pz.k = k; pzPut(el) }

, pzHome = () => { Object.assign(pz, { k: 1, x: 0, y: 0, from: null, moved: false }); document.querySelector('.lb .pz')?.style.removeProperty('transform') }
, finger = e => e.pointerType === 'touch' || e.pointerType === 'pen'

const
  va‍‍‍‍rs = 'init'
// Mermaid spotlight (in the text and in the lightbox): what is under the pointer stays, what does not belong to it steps back (.mmd-dim). By meaning, per kind of diagram:
// graph kinds (flowchart, state, class, er, mindmap): the node, the edges that end at it (found by geometry: their ends sit on its box), those edges' labels and the nodes at their other ends · an edge: itself, its label, its two nodes ·
// timeline: the column (a period and its events, the section header over it; a section header: all its columns) · sequence: a message (text + line) with the two participants, a participant (box, lifeline) with its messages and their peers ·
// pie: slice + its figure + its legend row · gantt: a task's bar + text · anything else: the first level with 3+ siblings above the target.
, dimmed = new Set()
// Expected reading time of a loaded document, in seconds (0 until it is loaded) · and as the drawer's label
, secsMemo = new Map()
// ---- scroll areas: elastic overscroll + scroll memory, for any scroller whose first child is its content ----
// Overscroll after TDesktop (ElasticScroll): scrolling itself stays native; only a push past an edge (wheel / touch)
// is ours. It accumulates, maps to an offset that is soft for the first 4rem (÷2.5) and ×20 stiffer after, and on release
// springs back as (x0 + v0·amplitude·t)·e^(−stiffness/period·t), at most 1 s (v0 zeroed after 100 ms of stillness).
// The document slides (never stretches) and the edge glows in the accent colour.
, reduced = matchMedia('(prefers-reduced-motion: reduce)')
// The attrs to spread on a scroller. With `memo` it also goes back to where it was left:
// memo = { at: () => top | null (content not there yet), save: (top, fraction 0…1 | null while settling) => … }. `at` is asked on create and on each update until it answers once.
, placed = new WeakMap()   // dom → when it was put back: scrolls while the layout settles (folding quotes, fonts) say nothing about reading

const
  va‍‍‍‍‍rs = 'init-table'
, ptr = [0, 0]
// touch has no hover: a tap on a diagram lights the piece under the finger (what the mouse's hover does), and a long press opens it in the lightbox (a mouse clicks to open).
// t: the long-press timer · at: where the finger went down · swallow: the click that ends a long press is eaten (it would close the lightbox that just opened)
, press = { at: [0, 0], t: 0, swallow: false }
// lightbox pan / zoom: the wheel zooms around the pointer (1–8×), a drag pans while zoomed (the picture's edge stops at the screen's), 0 resets. shortcut: no pinch on touch, no double click (a click closes)
, pz = { k: 1, x: 0, y: 0, from: null, moved: false }
, CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g
, BAND = 20
, SOFT = 2.5
, AMPLITUDE = .31
, PERIOD = 1.6
, RETURN_MS = 1000
, ZERO_V_MS = 100
, MAX_V = 6000
// ---- the chat seam ----
// The chat (chat.js, chat-run.js, chat-cmds.js, chat-view.js, chat-tools.js, chat-api.js, changes.js) is a guest: it reaches the reader only through this file (`reader`, `slot`, Host, ui …) and takes the shared helpers (util.js, store.js, fmt/md.js) from where they are defined, and nothing of the reader imports it (index.html just loads it).
// The events are util.js's `emit` / `on` (store.js emits 'pin' itself).
// The two share
//   divs   — the reader renders an empty m(Host, {name}) where the guest goes ('chat': beside the open document · 'chat-setup': its part of the settings dialog);
//            the guest mounts its own Mithril root in it (hostOf / the 'host' event). Mithril redraws every root together.
//   files  — sh.js: documents, saved topics
//   events — emit / on, DOM CustomEvents "mdv:<type>" on window:
//              reader → chat: 'pin' {k, on} (a document was pinned / unpinned) · 'chat' 'main' (the TLDR button, phones) · 'settings' 'done' (the dialog's 完成: the chat saves its part) · 'host' {name, dom | null}
// and nothing else: whatever else the guest does to the reader goes through `reader`, and what the reader needs to know of the guest is `slot`.
, hosts = {}

export const
  va‍‍‍‍‍‍rs = 'init-table'
// ---- inf: the parameters that hold still, in one place (UPPER_CASE = a constant · lower case = worked out from the reader's root) ----
, inf = {
  // chat · how a reply is made
  ROUNDS: 60,                          // model turns in one reply: a whole category goes document by document
  RETRIES: 2,                            // requests retried before anything streamed (429 / 5xx / network)
  COMPACT: { KEEP: 2, STEP: 8, READ: 1200, WRITE: 800, EDIT: 1200, GREP: 1500, GREP_LINES: 5, ERROR: 2000 },   // chat-api.js compact(): what earlier tool rounds shrink to (chars) — the newest KEEP rounds stay whole, the rest are cut back every STEP rounds
  MAX_READ: 30000,                       // chars one `read` call returns (a longer document is cut at a line, with a note on where to go on)
  EFFORTS: { L: 'low', M: 'medium', H: 'high', X: 'xhigh', Y: 'max' },   // >>L/M/H/X/Y
  MOON: { low: '🌑', medium: '🌓', high: '🌔', xhigh: '🌝', max: '🔥' },   // reasoning effort, as shown
  // chat · what it says to the model
  SYS: `Reading and document-processing assistant. Reply in the reader's language.
Documents are 分类/文.md (wrap \`分类/文.md\` in inline code for a clickable link; filenames render as the page title, so omit H1 titles inside docs).
Context: "# DOC 分类/文" sections are complete line-numbered ("12| text") docs—do not re-read them, and strip "N| " when quoting or editing. "# OPEN 分类/文" is on screen; other "# DOC" sections are pinned/injected context.
References — the main text must stand alone and carry the core answer; a note never hides it. Pick the form by target:
- \`[[L12-L18]]\` / \`[[L12]]\` → a passage of "# OPEN" only. Bare (never in backticks, bold, or links), ascending line order, 4–7 anchors across the main sections by default (fewer for narrow questions).
- \`[:词]\` + \`[^词]: text\` at the end → a note on a term: derivation, counter-example, short snippet, exact local meaning. Cite ONLY as \`[:词]\`, never \`[^词]\`; one paragraph or 2-space indented continuation, NO blank lines; unreferenced definitions stay hidden; notes may nest.
- bare \`[:具体问题]\` (no definition) → lazy follow-up (clicked → streamed AI note; unclicked → free). In explanatory replies with genuine branches place 1–3 concrete hooks (\`[:为什么不能用贪心？]\`, \`[:举一个反例]\`); none in short, routine or editing replies; never empty labels (\`[:详情]\`, \`[:更多]\`).
- \`[:词](分类/文.md#标题)\` / \`#L12-L18\` / \`#L12\` → pulls from OTHER docs inline (no # = whole doc; never for "# OPEN", use [[L…]]). Link only verified targets (\`grep "##sec 词"\`, or line numbers from "# DOC" / \`read\`); never read docs just to link them.
- \`[:词](#标题)\` → a heading in the doc or reply being written; never write \`(#L...)\` in a reply.
Glossing the document text: call \`set-nutwords\` with many \`term=short note\` entries — each exact occurrence becomes a \`[:term]\` link that opens your note (in memory, no approval). Close reading of a passage: proactively gloss its terms in one call. Reading a whole document: gloss only the unfamiliar ones, 3–5 in total. Also whenever the reader asks. Your own reply keeps using \`[:词]\` + \`[^词]:\`.
Math: never use single dollars $x$. For inline variables/short math, use inline code with Unicode math (e.g. \`O(n²)\`, \`∠=±30°\`). For TeX formulas, put \`$$tex$$\` alone on ONE line (display), or use a \`\`\`katex fence for multi-line equations. Diagrams: \`\`\`mermaid.`,
  SYS_EDIT: `\nEditing: leave existing categories untouched unless asked (use edit for small fixes).
Line-1 tags: docs may start with #id:N, #q:N, #dt:YYYYMMDD; if line 1 is a block (<details, #, >, list, fence), put tags on a new line above it with a blank line after.
Batch work (translation, distillation…): mkdir a concrete work folder (/en.分类, /short.分类, /my.目录 — never literal "prefix."; scratch goes to tmp/… at any depth: no mkdir, never shown to the reader), ls the category, process one doc at a time (read → write, preserving #id:/#q: tags), viewer a few for spot-check, and call finish-dirs ONLY after confirmation.
Annotating ("伴读" notes, to a copy): mkdir /note.分类, write each doc with the author's wording untouched; only mark unfamiliar terms, allusions and prerequisites as \`[:词]\` with \`[^词]: …\` at the end, or link an existing section (\`grep "##sec 词"\`) instead of explaining it again.
Distilling (lossless): write only the skeleton and hang each cut argument or example on its key sentence. A \`/short.分类\` folder becomes a docs root of its own on \`finish-dirs\`, where \`分类/文.md\` refers to the skeleton itself — so keep cut text self-contained in \`[^…]:\` notes there (never cross-link the original); links to the original (\`[:原论证](原分类/原文.md#L15-L28)\`, lines from \`read\`) only work in a \`/my.目录\` folder of this same root.
Translating (\`/en.分类\`): keep prose tight; put cultural or domain-specific background in \`[:term]\` + \`[^term]: …\` instead of padding the text. Teaching pieces may leave 1–2 bare slots (\`[:给我一个类比]\`, \`[:换一种直觉解释]\`).
Cross-references (keep it fast): to link doc A → B (#id:N), add " #q:N" to A's line 1 (or prepend a tag line above a block) with edit (pass line:1 if line 1 repeats). Run 2–4 targeted greps, pick top candidates from snippets, read with limit=1 (do not full-read many docs), then edit; skip if B has no #id.`,
  SYS_RO: `\nRead-only: no local folder is open, so file editing is unavailable (reader can open one via >>set or right-clicking TLDR).`,
  NUT: '# NUT\nThe reader clicked ":词❓" in the quoted passage below (prev / current / next line; an optional reader hint follows). In the reader\'s language, write a self-contained Markdown note defining the term as used here or answering the question directly. Give as much detail as the question and the reader\'s hint warrant. No preamble, Nutshell links or [[L...]] anchors. Use read-only tools only if a lookup is needed.',
  // Reading fonts: [label, CSS family]. Latin faces ship in vendor/fonts (md.css); Chinese faces add tracking in em, [[CDN stylesheet, SRI]…] and an optional old preference name.
  FONTS: { EN: [['Lexend', 'Lexend'], ['Hyperlegi', 'Atkinson Hyperlegible Next'], ['Newsreader', 'Newsreader'], ['Bitter', 'Bitter'], ['Nunito', 'Nunito'], ['OpenDyslexic', 'OpenDyslexic'], ['Piazzolla', 'Piazzolla']],
    CJK: [['霞鹜楷书', 'LXGW WenKai', .025, [['https://cdn.bootcdn.net/ajax/libs/lxgw-wenkai-webfont/1.7.0/lxgwwenkai-regular.css', 'sha384-usAwS4GuP3EymPRjfL7yc7ZFZZl45NeR7Lbl/krLMVINoRHVKYgQG/6WTGXNyNOH'],
        ['https://cdn.bootcdn.net/ajax/libs/lxgw-wenkai-webfont/1.7.0/lxgwwenkai-bold.css', 'sha384-wvyC9BCHtJEZ8WmLkhXV9p66P71K/TY9GjKAotcuTWdws6Bxynnh1tNPyc5+N9yA']], '霞鹜文楷'],
      ['朱雀宋体', 'Zhuque Fangsong (technical preview)', .035, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/zqfs@3.0.0/dist/ZhuqueFangsong-Regular/result.css', 'sha384-+UYrRHirGEBEHc7ltppHKZVqzFK5QjQQjKvwZfCeJeud7pFoZksq7s3W1uAtqzNK']], '朱雀仿宋'],
      ['悠哉书写', 'Yozai', .050, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/yozai@3.0.0/dist/Yozai-Regular/result.css', 'sha384-kVYYIPetREwmPi28RgyY4fKTUEhrL/1bKKJft+zo2hb6aE4DvDxdksg4McCi6rMG'],
        ['https://cdn.jsdelivr.net/npm/@chinese-fonts/yozai@3.0.0/dist/Yozai-Bold/result.css', 'sha384-bfqACL7iLq/qGpgiAS9GaottHahtawZsQytgcAMeqdMlWasBc1oJKuAL2UssThFN']], '悠哉字体'],
      ['ToneOZ serif', 'ToneOZ-Tsuipita-TC', .035, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/toneoz-tsuipita@2.0.0/dist/ToneOZ-Tsuipita-TC/result.css', 'sha384-Ir7zHtInDZy5RWSv+bVp0zlwSCc9Gm3AwmITVzmhHSOYBlcjkB6McgWGEInToMSw']]],
      ['思源方正宋', 'Noto Serif SC', .050, [['https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.3.2/400.css', 'sha384-UefTnjb2Zzhl5b+PHyEiGvZNneiO8tMBoAbo03a/MB3cqypVc4/ecnKMw2SdAfeA'],
        ['https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.3.2/700.css', 'sha384-oKzFJLqQAVSo0Xo48unbsoQ0/G4g2ZbPSTTG0Xq5nxu2KUzN6B1Bp/jKROkq7ntE']], '思源宋体'],
      ['霞鹜方正宋', 'LXGW Neo ZhiSong', .020, [['https://cdn.jsdelivr.net/npm/lxgw-neo-zhisong-webfont@1.0.0/style.css', 'sha384-a6XSu+k1ms+okJbscjPqDf2k8fyiTWH9fNhU/y7CT5YbEXCrhTiCoM8dkN3UfgPi']], '霞鹜新致宋'],
      ['京華老宋', 'KingHwa_OldSong', .060, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/jhlst@3.0.0/dist/京華老宋体v2_002/result.css', 'sha384-3rqlIdsWfeNA6pcJEL0Ia9yodCOysUe72PCb5Xfcq3xPFm3FjZ64SSI8I7D8Q4fJ']]],
      ['霞鹜随笔黑', 'LXGW Marker Gothic', .040, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/lxgwmanhei@3.0.0/dist/LXGWMarkerGothic/result.css', 'sha384-MaYLElq1+DVGL6qV5KXwOK4x6v+XEhkefTBzO05F35IDzlGewi6VcVaDFug6gar4']], '霞鹜漫黑'],
      ['游趣体', 'Child Fun Sans Demo', .025, [['https://cdn.jsdelivr.net/npm/@chinese-fonts/yqt@2.0.0/dist/ChildFunSans-Demo/result.css', 'sha384-3l92ZY/zoLEvPZlVpIiAWf80ajDTybMIM/Mghb5f2ph0ODNTNCsHh24e1dFinKzm']]]] },
  // chat · models and services
  MODELS: [                            // the presets `>>sw` picks from (short = what you type); the reader's own additions / removals live in chat.js (`>>sw id`, `>>rm sw name`)
    { id: 'google/gemini-4-neon', short: 'neon' },
    { id: 'openai/gpt-6.3-astra', short: 'astra' },
    { id: 'anthropic/claude-haiku-5.5', short: 'haiku' },
    { id: 'deepseek/deepseek-v4.1-flash', short: 'dpsc' }],
  PROVIDERS: [                         // by the key's prefix: [pattern, name, base URL]
    [/^sk-or-/, 'openrouter', 'https://openrouter.ai/api/v1'],
    [/^sk-(payg|subs)-/, 'zenmux', 'https://zenmux.ai/api/v1'],
    [/^sk-magpie-/, 'magpie', 'http://127.0.0.1:3425/v1'],   // Magpie on this machine (its gateway key)
    [/^mock$/i, 'mock', '']],                                // "mock": canned replies (the setup dialog's "Try mock mode")
  // chat · the transcript and the session
  FENCE: /~~~(tool|result)\n(.*)\n~~~/g,                    // ~~~tool / ~~~result blocks of a saved topic (>>good's file format)
  RECENT: 8,                                       // recent topics kept (newest first, the oldest drops off)
  ls: (ns || lsKey) + 'session',        // the live session in localStorage: one per docs root
  key: ns + 'changes',                  // the session's change ledger in kv: one per docs root (the default root keeps the old key)
  // chat · the log
  NEAR: 4,                                // anchors: how many lines from a click still count as near
  BLOCKS: 'p,li,h1,h2,h3,h4,h5,h6,pre,td,th,.q-body',   // the blocks a click is snapped to
  // reader
  PALETTE: ['var(--accent)', 'var(--yellow)', 'var(--magenta)', 'var(--green)', 'var(--red)', 'var(--cyan)'],   // the veil's link colours: the themes' own, so it reads on dark and light alike
  // time CSS 过渡时长绑定的数值(unveil 260、sizing 200、对话框 / 浮框退出 80),以及 flash 的 500 和 900
  timing: {
    FADE_MS: 280,                        // a pane's exit animation
    HOVER_MS: 170,                       // a pointer rests this long on a pill / row / hit before it previews
    LEAVE_MS: 450,                       // …and a preview it opened closes this long after the pointer left the item without entering the preview
    PEEK_MS: 100,                        // rest on the end of the bar to open the drawer, or on a Nutshell link to peek
    LONG_PRESS_MS: 450,                  // touch / pen: a press this long on TLDR is the toggle
    DOUBLE_TAP_MS: 300,                  // touch / pen: a second tap on an article this soon opens the quick box
    SEEK_MS: 5000,                       // a link to a passage (#文~:text=…) waits this long for its document to be drawn
    SAVE_SCROLL_MS: 250,                 // a document's scroll position is stored this long after it stopped moving
    RETRY_MS: 3000,                      // a document that failed to load is asked for again on the draw after this (a really gone one: every RETRY_MS while it is open)
    TOPICS_CLOSE_MS: 250,                // chat: the recent-topics list closes this long after the pointer left it · touch: the quick box still knows the selection the first tap of a double tap cleared
    CLOCK_MS: 250,                       // chat: the reply clock ticks this often
    JUMP_MS: 450,                        // chat: an anchor in another document waits this long for it to open, then points
    ANCHOR_MS: 3500,                     // chat: the pointed-at passage stays highlighted this long
    READ_CJK_PER_MIN: 400, READ_WORDS_PER_MIN: 220, READ_MIN_SECS: 5 } }   // expected reading time: never under 5 s (a hover must not count as reading)

// slot: set by the guest — ready (configured: the chat takes the empty right column) · full (phones: it covers the document)
, slot = { present: false, ready: false, full: false,
  set left(v) { app.leftChat = v; app.unhover(); app.closePreview() } }

// reader: everything the guest may read or do in the reader. Documents are keys "分类/文"; cats / docs / pins are the reader's own lists (read, never write them).
, reader = {
  get left() { return app.left },                                             // the document open in the left pane
  get root() { return root },                                                 // the docs root ("doc/"), files are <root>分类/文.md
  get site() { return Object.fromEntries(Object.entries(index).filter(([, v]) => !Array.isArray(v))) },   // index.json's settings (TI, T_ME, NAV_LOGOS)
  get settings() { return app.settings }, set settings(v) { app.settings = v },   // the settings dialog (settings.js) is open: the chat's part of it is its own Host
  get cats() { return app.idx }, get docs() { return app.docs }, get pins() { return app.pins }, togglePin: k => app.togglePin(k),
  titleOf, catOf,
  progress: k => app.read[k] || 0, clearProgress: () => { app.read = {} },   // how far each document was read, in %
  open: k => app.promote(k), openMany: ks => app.openMany(ks),
  candidates: () => { const q = app.q.trim() || app.lastQ
    return q ? docs.search(q).map(h => h.k) : [...app.searched, ...app.history] },   // the search box's results (or its last query's), else what was opened from search, then history
  ...docs }   // the documents (docs.js): their text, search, and changes to the set (a document written, categories made or finished, the opened folder re-read)

// the DOM helpers the chat uses, in one name: ui.flash(el, 'copied') …
, ui = { atBottom: el => el.scrollHeight - el.clientHeight - el.scrollTop < 8, finger, flash, paneOf, scrollToRange, scrollArea, showVeil, menu, rangeFor, linesOf, spanOf, docOf, select, unfoldAll }
function* texts(pane) { const w = document.createTreeWalker(pane.querySelector('.doc'), NodeFilter.SHOW_TEXT)
  for (let n; (n = w.nextNode());) yield n }   // a pane's text nodes, in order

let
  va‍‍‍‍‍‍‍rs = 'initial'
// ---- veil: where a reply's anchors point, in one full-screen SVG (its styles are the chat's: chat.css) ----
// showVeil([{from, box, pane}]) — DOMRects: the anchor in the chat, its passage in the document, the pane that holds it. Each link gets the next colour of inf.PALETTE:
// a curve from the anchor to the passage and, when the passage is on screen, a faint box over it. Boxes that overlap: the smaller one stays whole, the bigger one is cut open
// (transparent) where they meet. Off screen, the curve ends at the pane's edge the passage lies beyond. It fades in like a bulb and stays until the reader scrolls, wheels, drags, clicks, presses a scrolling key, resizes or hits Esc.
, veil = null
, veilId = 0
// ---- a document in a list ----
//   hover (mouse, 0.1 s) → preview it, then `found` (e.g. scroll to the hit) · Ctrl/⌘ + hover → pin / unpin instead, no preview
//   wheel → scrolls the preview, unless the list ([data-scrolls]) can scroll itself · click → `pick` (default: it becomes the left pane)
// `cls` / `enter` / `pick` let a container add its own class and hooks (the menu's selected row).
, pinAt   // where the last Ctrl+hover toggled: the bar reorders under a still pointer, which is no new hover
// The image lightbox: a click on an image in an article or a reply (md.js, through cfg.zoom) shows it large in a native modal <dialog>, in the settings dialog's manner
// (same backdrop, same pop). A click anywhere or Esc closes it; ← → step through the article's images (a counter says where). On a touch screen: tap the picture's left / right half, or the arrows in the bottom corners, to step; the background (or a long press on a diagram) closes.
, list = []
, at = -1
document.addEventListener('scroll', e => { if (veil && (e.target === document || e.target.matches?.('.pane,.scroll'))) unveil() }, true)
// A scroll event never comes when there is nowhere left to scroll (up at the top, down at the end), so the intent is read too: wheel, touch drag, a click, a scrolling key.
for (const t of ['wheel', 'touchmove', 'pointerdown']) document.addEventListener(t, unveil, { capture: true, passive: true })
addEventListener('resize', unveil)
addEventListener('keydown', e => { if (e.key === 'Escape' || /^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) unveil() })
helpHints()

docs.retryMs = inf.timing.RETRY_MS

cfg.zoom = (imgs, i) => { list = imgs; at = i; pzHome() }
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { ptr[0] = e.clientX; ptr[1] = e.clientY } }, true)   // (a finger is not hovering: a lightbox opened by a press lights nothing)
addEventListener('pointerover', e => { if (e.pointerType === 'mouse') spot(e.target) }, true)
// Touch / pen on a diagram (in the text, or in the lightbox): a tap lights the piece under it, a tap elsewhere lets go; holding still (inf.timing.LONG_PRESS_MS) opens it in the lightbox, or closes it there.
// A press that moves first is a scroll (or a pan) and is left alone.
addEventListener('pointerdown', e => { clearTimeout(press.t); press.swallow = false
  if (!finger(e)) return
  if (!e.target.closest?.('.fig.mermaid, .lb .pz svg') && dimmed.size) spot(null)
  const lit = e.target.closest?.('.lb .pz svg'), svg = lit ?? e.target.closest?.('.fig.mermaid')?.querySelector('svg'); if (!svg) return
  press.at = [e.clientX, e.clientY]
  press.t = setTimeout(() => { press.swallow = true; spot(null); lit ? close() : cfg.zoom([{ html: svg.outerHTML, alt: '' }], 0); m.redraw() }, inf.timing.LONG_PRESS_MS) }, true)
addEventListener('pointermove', e => { if (finger(e) && Math.hypot(e.clientX - press.at[0], e.clientY - press.at[1]) > 10) clearTimeout(press.t) }, true)
addEventListener('pointerup', e => { if (finger(e)) clearTimeout(press.t) }, true)
addEventListener('pointercancel', () => clearTimeout(press.t), true)
addEventListener('click', e => { if (press.swallow) { press.swallow = false; e.preventDefault(); return e.stopPropagation() }
  if (!finger(e) || pz.moved || !e.target.closest?.('.fig.mermaid, .lb .pz svg')) return   // (a click made by the keyboard, or the end of a pan, goes its way)
  e.stopPropagation(); spot(e.target.closest('svg') ? e.target : null) }, true)   // (the text's click would open the lightbox, the lightbox's close it)
addEventListener('contextmenu', e => { if (press.swallow) e.preventDefault() }, true)
