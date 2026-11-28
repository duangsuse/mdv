// Two columns: left = pinned doc, right = temporary preview. A pane is keyed by its doc, so promoting the right
// one just changes its slot: the CSS transition slides it over while the old left leaves.
import { app, cx, titleOf, text } from './store.js'
import { MdView } from './md.js'

const narrow = matchMedia('(max-width: 860px)')           // narrow → one column (the preview if any)
narrow.onchange = () => m.redraw()

const Pane = {
  onbeforeremove: ({ dom }) => {                           // wait for the exit animation unless a view transition does it
    if (app.vt) return
    dom.classList.add('out'); return new Promise(done => setTimeout(done, 280)) },
  view: ({ attrs: { doc, slot } }) => {
    const src = text(doc)
    return m('.pane', { class: slot ? 'r' : 'l', style: { '--slot': slot } },
      m('.doc', [m('h1.title', titleOf(doc)), typeof src == 'string' ? m(MdView, { src, tldr: app.tldr }) : m('p.empty', '…')])) } }

export const Panes = {
  view() {
    if (!app.left) return m('main.panes', m('p.empty', 'doc/ is empty — run tools/clip.mjs'))
    const panes = narrow.matches ? [[app.right || app.left, 0]] : [[app.left, 0], app.right && [app.right, 1]].filter(Boolean)
    return m('main.panes', { class: cx(!narrow.matches && !app.right && "solo"), 'data-hint': '悬停标签 → 在此预览 · 单击 → 替换左栏' },
      panes.map(([doc, slot]) => m(Pane, { key: doc, doc, slot }))) } }
