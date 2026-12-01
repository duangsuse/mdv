// The image lightbox: a click on an image in an article or a reply (md.js) shows it large in a native modal <dialog>, in the settings dialog's manner
// (same backdrop, same pop). A click anywhere or Esc closes it; ← → step through the article's images (a counter says where).
let list = [], at = -1
export const show = (imgs, i) => { list = imgs; at = i }
const close = () => { at = -1 }
const step = d => { at = (at + d + list.length) % list.length }
export const Lightbox = { view: () => at >= 0 && (() => { const { src, alt } = list[at]
  return m('dialog.lb', { oncreate: v => v.dom.showModal(), oncancel: e => { e.preventDefault(); close() }, onclick: close,
    onkeydown: e => { if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1) } },
    onbeforeremove: v => { v.dom.classList.add('out'); return new Promise(r => setTimeout(r, 80)) } }, [
    m('img', { src, alt }),
    m('.cap', [alt, list.length > 1 && m('span.n', ` ${at + 1} / ${list.length} · ← →`)]) ]) })() }
