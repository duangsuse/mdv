// Two columns: left = pinned doc, right = temporary preview. A pane is keyed by its doc, so promoting the right
// one just changes its slot: the CSS transition slides it over while the old left leaves.
// The empty right column (on phones: the whole screen, on demand) is the chat — chatDoc() says which document it sits beside.
import { app, T, root, cx, titleOf, text, narrow, readSecs } from './store.js'
import { MdView } from './md.js'
import { Chat, chatDoc } from './chat.js'
import { scrollArea } from './scroll.js'

const Pane = {
  onbeforeremove: ({ dom }) => {                           // wait for the exit animation unless a view transition does it
    if (app.vt) return
    dom.classList.add('out'); return new Promise(done => setTimeout(done, 280)) },
  oncreate: v => { const { dom, state: s } = v, doc = v.attrs.doc                 // a document that fits one screen cannot be scrolled to its end: it counts as read once it stayed open (tab visible) for its reading time
    s.seen = 0; s.tick = setInterval(() => { if (document.visibilityState !== 'visible' || typeof text(doc) != 'string') return
      if (dom.scrollHeight > dom.clientHeight + 1) return clearInterval(s.tick)                  // longer than a screen: scrolling to the end is what counts
      if (++s.seen >= readSecs(doc)) { app.markRead(doc); m.redraw(); clearInterval(s.tick) } }, 1000)
    new ResizeObserver(() => {          // CSS `resize` set an inline width: keep it as the split ratio instead
    if (!dom.style.width) return
    const box = dom.parentNode; box.classList.add('sizing'); clearTimeout(box.sizing); box.sizing = setTimeout(() => box.classList.remove('sizing'), 200)
    app.split = Math.min(.85, Math.max(.15, dom.offsetWidth / box.clientWidth)); dom.style.width = ''; m.redraw() }).observe(dom) },
  onremove: v => clearInterval(v.state.tick),
  view: ({ attrs: { doc, slot } }) => {
    const src = text(doc), ready = typeof src == 'string'
    return m('.pane', { class: slot ? 'r' : 'l', 'data-doc': doc, style: { '--slot': slot },
      ...scrollArea({ at: () => ready ? app.scroll[doc] || 0 : null, save: (top, frac) => typeof text(doc) == "string" && app.keepScroll(doc, top, frac) }) },   // back where this doc was left, once its text is there
      m('.doc', [m('h1.title', titleOf(doc)), ready ? m(MdView, { src, tldr: app.tldr }) : m('p.empty', '…')])) } }

export const Panes = {
  view() {
    if (!app.left) return m('main.panes', m('p.empty', T`${root} 里没有文档`))
    const panes = narrow.matches ? [[app.right || app.left, 0]] : [[app.left, 0], app.right && [app.right, 1]].filter(Boolean)
    const chatting = chatDoc()
    return m('main.panes', { style: { '--split': app.split * 100 + 'cqw' }, class: cx(!narrow.matches && !app.right && "solo", chatting && 'chatting'), 'data-hint': '悬停标签 → 在此预览 · 单击 → 替换左栏 · Ctrl+悬停 → 固定(Chat 上文)'.T },
      panes.map(([doc, slot]) => m(Pane, { key: doc, doc, slot })), chatting && m(Chat, { doc: chatting })) } }
