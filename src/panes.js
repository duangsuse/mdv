// Two columns: left = pinned doc, right = temporary preview. A pane is keyed by its doc, so promoting the right
// one just changes its slot: the CSS transition slides it over while the old left leaves.
import { app, T, root, cx, titleOf, text, narrow } from './store.js'
import { MdView } from './md.js'
import { Chat, chat } from './chat.js'
import { bounce } from './scroll.js'


// scroll memory: every doc's scroll position survives closing the pane and reloading the page (newest 60 kept)
const saving = {}
const save = (doc, top) => { clearTimeout(saving[doc]); saving[doc] = setTimeout(() => {
  const { [doc]: _, ...rest } = app.scroll; app.scroll = Object.fromEntries(Object.entries({ ...rest, [doc]: top }).slice(-60)) }, 250) }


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
    const chatting = chat.ready && (narrow.matches ? chat.full : !app.right)       // the empty right column (or the whole screen on phones) is the chat
    if (!chatting) chat.showing = ''
    return m('main.panes', { style: { '--split': app.split * 100 + 'cqw' }, class: cx(!narrow.matches && !app.right && "solo", chatting && 'chatting'), 'data-hint': '悬停标签 → 在此预览 · 单击 → 替换左栏 · Ctrl+悬停 → 固定(Chat 上文)'.T },
      panes.map(([doc, slot]) => m(Pane, { key: doc, doc, slot })), chatting && m(Chat, { doc: narrow.matches ? app.right || app.left : app.left })) } }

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
