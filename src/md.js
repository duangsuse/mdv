// MdView — Mithril component rendering markdown via MiniGFM.
//   m(MdView, {src})
// Extras on top of GFM:
//   * <details>…</details>  -> TDesktop-style quote; no `open` attr = expandable (clamped w/ fade + chevron
//                              only if it actually overflows). `<summary>` becomes the quote title.
//   * #hashtag               -> tag pill
import { MiniGFM } from '../vendor/minigfm.mjs'

// T_ME template, e.g. https://t.me/dsuse/{id}; a sample link (…/23927) is accepted too. `#id:N` tags link there.
// cfg.docOf(id) → doc title|undefined and cfg.openq(id) are set by the app: `#q:ID` (quoted message) acts like a nav pill.
export const cfg = { tme: '', docOf: () => undefined, openq: null }
export const setTme = t => { cfg.tme = !t ? '' : t.includes('{id}') ? t : t.replace(/\d+\/?$/, '{id}') }

const gfm = new MiniGFM({ unsafe: true }) // corpus is local; <u> etc. must survive

// MiniGFM quirks: emits <br /> between blocks, bare <li> without <ul>, and mangles stray </details>.
const fix = html => html
  .replace(/>\s*<br \/>\s*</g, '><')
  .replace(/(?:<li>[\s\S]*?<\/li>\s*)+/g, l => `<ul>${l}</ul>`)
  .replace(/<p>\s*<\/p>/g, '')
const tags = html => { // hashtag pills, but never inside <code>/<pre>/<a>
  let skip = 0
  return html.split(/(<[^>]+>)/).map((s, i) => {
    if (i % 2) { const t = /^<(\/?)(code|pre|a)\b/.exec(s); if (t) skip += t[1] ? -1 : 1; return s }
    return skip > 0 ? s : s.replace(/(^|[\s，。、；：（(“"])#([\w\u4e00-\u9fff]+(?::[\w-]+)?)/g, (_, a, t) => { // #tag pill; #id:N → link to the message (T_ME); #q:N → opens the quoted doc
      const id = cfg.tme && /^id:(\d+)$/.exec(t)?.[1], q = /^q:(\d+)$/.exec(t)?.[1], to = q && cfg.docOf(q)
      const attr = id ? ` href="${cfg.tme.replace('{id}', id)}" target="_blank" rel="noopener"`
        : q ? ` data-q="${q}" title="${to ? to.replace(/"/g, '&quot;') : cfg.tme ? 'open on Telegram' : 'not collected'}"` : ''
      return `${a}<a class="tag${q ? ' q' + (to ? '' : ' miss') : ''}"${attr}>#${t}</a>`
    })
  }).join('')
}

// MiniGFM treats a paragraph starting with an inline tag (<u>…) as a raw HTML block and glues it to the
// next one, so parse blank-line-separated blocks individually (keeping ``` fences intact).
function blocks(md) {
  const out = []; let cur = null
  for (const b of md.trim().split(/\n{2,}/)) {
    cur = cur == null ? b : cur + '\n\n' + b
    if ((cur.match(/^ {0,3}```/gm) || []).length % 2 === 0) { out.push(cur); cur = null }
  }
  if (cur != null) out.push(cur)
  return out
}
const render = md => tags(fix(blocks(md).map(b => { const h = gfm.parse(b); return /^\s*<(p|h\d|ul|ol|li|pre|table|hr|blockquote|div)\b/.test(h) ? h : `<p>${h}</p>` }).join('')))

// split into [{html}] / [{quote:{open,title,body}}]
const DET = /<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?([\s\S]*?)<\/details>/g
function segments(src) {
  const out = []; let last = 0, x
  DET.lastIndex = 0
  while ((x = DET.exec(src))) {
    if (x.index > last) out.push({ md: src.slice(last, x.index) })
    out.push({ quote: { open: !!x[1], title: x[2], body: x[3] } })
    last = DET.lastIndex
  }
  if (last < src.length) out.push({ md: src.slice(last) })
  return out.filter(s => s.quote || s.md.trim())
}

const Html = { view: v => m('div.md-chunk', m.trust(v.attrs.html)) }

const IcoQuote = () => m('svg.q-ico', { viewBox: '0 0 24 24' },
  m('path', { d: 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z' }))
const IcoChev = () => m('svg.q-ico.q-chev', { viewBox: '0 0 24 24' },
  m('path', { d: 'M7 10l5 5 5-5', fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))

// Expand/collapse animation, reflow-conscious: layout is read twice per toggle (before/after the state
// flip, via redraw.sync), then a single compositor-friendly WAAPI height animation runs on .q-body only.
// Overflow is measured once on create and when the width changes (ResizeObserver) — never per redraw.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function measure(v) {
  const s = v.state, body = v.dom.querySelector('.q-body'), cs = getComputedStyle(v.dom)
  const clamp = 4 * parseFloat(cs.lineHeight) // --lines × line-height
  const ov = body.scrollHeight > clamp + 2
  if (ov !== s.overflow) { s.overflow = ov; m.redraw() }
}
function toggle(v) {
  const s = v.state, body = v.dom.querySelector('.q-body')
  const from = body.offsetHeight
  s.expanded = !s.expanded; m.redraw.sync()
  const to = body.offsetHeight
  s.anim?.cancel()
  if (reduced.matches || from === to) return
  body.style.overflow = 'hidden'
  const hs = [from + 'px', to + 'px'] // maxHeight too: the collapsed CSS clamp would otherwise cut a closing animation short
  s.anim = body.animate({ height: hs, maxHeight: hs }, { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' })
  s.anim.onfinish = s.anim.oncancel = () => { body.style.overflow = ''; s.anim = null }
}

const Quote = {
  oninit(v) { v.state.expanded = v.attrs.open; v.state.overflow = false },
  oncreate(v) {
    measure(v)
    let w = v.dom.clientWidth
    v.state.ro = new ResizeObserver(() => { if (v.dom.clientWidth !== w) { w = v.dom.clientWidth; measure(v) } })
    v.state.ro.observe(v.dom)
  },
  onremove: v => v.state.ro?.disconnect(),
  view(v) {
    const { title, body } = v.attrs, s = v.state
    const clamped = s.overflow && !s.expanded
    return m('blockquote.tgq', {
      class: (s.overflow ? 'expandable ' : '') + (clamped ? 'collapsed' : s.overflow ? 'expanded' : ''),
      onclick(e) { e.redraw = false; if (e.target.closest('a')) return; if (s.overflow && (clamped || getSelection().isCollapsed)) toggle(v) },
    }, [
      title && m('.q-title', title),
      m('.q-body', m.trust(render(body))),
      s.overflow ? IcoChev() : IcoQuote(),
    ])
  },
}

export const MdView = {
  view: v => m('article.md', {
    onclick(e) { // delegated: #q:ID pill → open that doc (or its Telegram message when not collected)
      const a = e.target.closest('a[data-q]'); if (!a) return
      e.preventDefault(); const id = a.dataset.q
      cfg.docOf(id) ? cfg.openq?.(id) : cfg.tme && open(cfg.tme.replace('{id}', id), '_blank')
    },
  }, segments(v.attrs.src).map(s =>
    s.quote ? m(Quote, s.quote) : m(Html, { html: render(s.md) }))),
}
