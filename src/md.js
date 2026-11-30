// MdView — Mithril component rendering markdown via MiniGFM.
//   m(MdView, {src})
// Extras on top of GFM:
//   * <details>…</details>  -> TDesktop-style quote; expandable (chevron) only if it overflows the 4-line clamp.
//                              Expanding adds ≤3 lines → open by default; more → folded (TLDR toggle hides it).
//                              `<summary>` becomes the quote title.
//   * #hashtag               -> tag pill
import { MiniGFM } from '../vendor/minigfm.mjs'

// `#id:N` opens the message N of a sample link (T_ME, e.g. https://t.me/dsuse/23927: its trailing number is replaced). Unknown: t.me/wtf/1.
// cfg.docOf(id) → doc title|undefined and cfg.openq(id) are set by the app: `#q:ID` (quoted message) acts like a nav pill.
// cfg.keyOf(text) → the document key a `xx.md` in inline code points at (or undefined), cfg.open(key) opens it in the left pane: such code is a link.
export const cfg = { tme: '', docOf: () => undefined, openq: null, find: null, keyOf: () => undefined, open: null, rev: 0 } // bump rev when docOf answers change (invalidates the render cache)
export const setTme = t => { cfg.tme = (t || 'https://t.me/wtf/1').replace(/^(?!\w+:)/, 'https://').replace(/\d+\/?$/, '{id}'); cfg.rev++ }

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
      const id = /^id:(\d+)$/.exec(t)?.[1], q = /^q:(\d+)$/.exec(t)?.[1], to = q && cfg.docOf(q)
      const attr = id ? ` href="${cfg.tme.replace('{id}', id)}" target="_blank" rel="noopener"`
        : q ? ` data-q="${q}" title="${to ? to.replace(/"/g, '&quot;') : '未收录'.T}"`
        : t.includes(':') ? '' : ` data-find="${t}"`                  // plain #tag: click = full-text search for it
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
// MiniGFM doesn't autolink bare URLs and would read their `_x_` as emphasis: park them behind a placeholder while
// parsing (skipping code, [text](url) targets and <tags>), then put back real links.
const BARE = /(?<![\w"'(<\]=])https?:\/\/[^\s<>"'）)\]，。、；：！？」』]+/g
const park = (md, urls) => md.split(/(```[\s\S]*?```|`[^`\n]*`|\]\([^)\n]*\)|<[^>\n]+>)/).map((x, i) => i % 2 ? x : x.replace(BARE, u => {
  const tail = /[.,;:!?]+$/.exec(u)?.[0] ?? ''; urls.push(tail ? u.slice(0, -tail.length) : u); return `\u0001${urls.length - 1}\u0001${tail}` })).join('')
const unpark = (html, urls) => html.replace(/\u0001(\d+)\u0001/g, (_, i) => { const u = urls[i].replace(/&/g, '&amp;'); return `<a href="${u}" target="_blank" rel="noopener">${u}</a>` })
// Sanitize: the corpus may come from anywhere (?mdroot=gh/…, a pasted AI reply), and raw HTML passes through MiniGFM (`unsafe`), so the result goes through
// the browser's own Sanitizer API (setHTML: scripts, handlers and javascript: URLs never survive) with this whitelist. Without the API nothing is trusted: the markup shows as text.
const KEEP = ['a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul']
const ATTR = ['href', 'src', 'alt', 'title', 'target', 'rel', 'class', 'open', 'colspan', 'rowspan', 'align', 'width', 'height', 'start']      // + every data-* (the tag pills' data-find / data-q)
const native = typeof Sanitizer == 'function' && 'setHTML' in Element.prototype ? new Sanitizer({ elements: KEEP, attributes: ATTR, dataAttributes: true }) : null
export const sanitize = html => { const d = document.createElement('div')
  if (!native) { d.textContent = html; return d.innerHTML }
  d.setHTML(html, { sanitizer: native })
  d.querySelectorAll('a[target=_blank]').forEach(a => a.setAttribute('rel', 'noopener noreferrer')); return d.innerHTML }
const docs = html => html.replace(/<code>([^<]+\.md)<\/code>/g, (all, t) => { const k = cfg.keyOf(t.replace(/&amp;/g, '&')); return k ? `<code class="doc" data-doc="${k.replace(/"/g, '&quot;')}">${t}</code>` : all })   // `分类/文.md` that is a document
const renderNow = md => sanitize(docs(tags(fix(blocks(md).map(b => { const urls = [], h = unpark(gfm.parse(park(b, urls)), urls); return /^\s*<(p|h\d|ul|ol|li|pre|table|hr|blockquote|div)\b/.test(h) ? h : `<p>${h}</p>` }).join('')))))

// Parsing is the expensive part and views redraw often (every hover/drag), so memoize per source string.
const memo = fn => { const c = new Map(); let rev = -1
  return a => { if (rev !== cfg.rev) { c.clear(); rev = cfg.rev } if (!c.has(a)) c.set(a, fn(a)); return c.get(a) } }
const render = memo(renderNow)

// split into [{html}] / [{quote:{open,title,body}}]
const DET = /<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?([\s\S]*?)<\/details>/g
function segmentsOf(src) {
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
const segments = memo(segmentsOf)

const Html = { view: v => m('div.md-chunk', m.trust(v.attrs.html)) }

const IcoQuote = () => m('svg.q-ico', { viewBox: '0 0 24 24' },
  m('path', { d: 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z' }))
export const IcoChev = () => m('svg.q-ico.q-chev', { viewBox: '0 0 24 24' },
  m('path', { d: 'M7 10l5 5 5-5', fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))

// Expand/collapse animation, reflow-conscious: layout is read twice per toggle (before/after the state
// flip, via redraw.sync), then a single compositor-friendly WAAPI height animation runs on .q-body only.
// Overflow is measured once on create and when the width changes (ResizeObserver) — never per redraw.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const folded = new Set() // long blocks shown folded, page-wide: the TLDR toggle shows its size
export const foldedCount = () => folded.size
export const unfoldAll = () => { for (const s of [...folded]) { s.expanded = s.touched = true; fold(s) } m.redraw.sync() }   // every folded quote open at once (the veil needs the passages where they really are)
const fold = s => { // s.folded mirrors membership in `folded`
  const f = !!(s.long && !s.expanded)
  if (f !== !!s.folded) { s.folded = f; f ? folded.add(s) : folded.delete(s) } }
function measure(v) { // long = expanding adds more than 3 lines; untouched blocks open unless long
  const s = v.state, body = v.dom.querySelector('.q-body'), lh = parseFloat(getComputedStyle(v.dom).lineHeight)
  const over = body.scrollHeight - 4 * lh // px beyond the 4-line clamp (scrollHeight ignores max-height)
  const next = { overflow: over > 2, long: over > 3 * lh }
  if (!s.touched) next.expanded = !!v.attrs.open || !next.long
  if (Object.keys(next).some(k => next[k] !== s[k])) { Object.assign(s, next); fold(s); m.redraw() }
}
function toggle(v) {
  const s = v.state, body = v.dom.querySelector('.q-body')
  const from = body.offsetHeight
  s.expanded = !s.expanded; s.touched = true; fold(s); m.redraw.sync()
  const to = body.offsetHeight
  s.anim?.cancel()
  if (reduced.matches || from === to) return
  body.style.overflow = 'hidden'
  const hs = [from + 'px', to + 'px'] // maxHeight too: the collapsed CSS clamp would otherwise cut a closing animation short
  s.anim = body.animate({ height: hs, maxHeight: hs }, { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' })
  s.anim.onfinish = s.anim.oncancel = () => { body.style.overflow = ''; s.anim = null }
}

const Quote = {
  oninit(v) { v.state.expanded = !!v.attrs.open; v.state.overflow = v.state.long = false },
  oncreate(v) {
    measure(v)
    let w = v.dom.clientWidth
    v.state.ro = new ResizeObserver(() => { if (v.dom.clientWidth !== w) { w = v.dom.clientWidth; measure(v) } })
    v.state.ro.observe(v.dom)
  },
  onremove(v) { v.state.ro?.disconnect(); if (v.state.folded) { folded.delete(v.state); m.redraw() } },
  view(v) {
    const { title, body, tldr, live } = v.attrs, s = v.state
    const clamped = s.overflow && !s.expanded, hid = tldr && s.long && !s.expanded
    return m('blockquote.tgq', {
      class: (s.overflow ? 'expandable ' : '') + (clamped ? 'collapsed' : s.overflow ? 'expanded' : '') + (hid ? ' tldr-hidden' : '') + (s.long && !s.expanded ? ' fold' : ''),
      onclick(e) { e.redraw = false; if (e.target.closest('a')) return; if (s.overflow && (clamped || getSelection().isCollapsed)) toggle(v) },
    }, [
      title && m('.q-title', title),
      m('.q-body', m.trust((live ? renderNow : render)(body))),
      s.overflow ? IcoChev() : IcoQuote(),
    ])
  },
}

export const MdView = {
  view: v => m('article.md', {
    onclick(e) { // delegated: #q:ID pill → open that doc (nothing when not collected) · `xx.md` code → the left pane
      const code = e.target.closest('code[data-doc]'); if (code && getSelection().isCollapsed) return cfg.open?.(code.dataset.doc)
      const tag = e.target.closest('a[data-find]'); if (tag) return cfg.find?.('#' + tag.dataset.find)
      const a = e.target.closest('a[data-q]'); if (!a) return
      e.preventDefault(); const id = a.dataset.q
      if (cfg.docOf(id)) cfg.openq?.(id)
    },
  }, (v.attrs.live ? segmentsOf : segments)(v.attrs.src).map(s =>      // live: a reply still being typed, every frame a new string: not worth remembering
    s.quote ? m(Quote, { ...s.quote, tldr: v.attrs.tldr, live: v.attrs.live }) : m(Html, { html: (v.attrs.live ? renderNow : render)(s.md) }))),
}
