// MdView — Mithril component rendering markdown via quikdown.
//   m(MdView, {src})
// Extras on top of GFM:
//   * code blocks: a language sugar-high knows (the fence's, or guessed when untagged: js/ts/py/sh/md/yaml/json/html/diff…) is coloured by it; the rest by gpu-lexer (WebGPU, language-agnostic) when there is
//     WebGPU; ```tool / ```result (a saved topic's tool calls), ```text / log / output stay plain
//   * ```mermaid / ```katex (math, tex, latex), `$$tex$$` on one line -> diagram / formula, the library is loaded from the CDN (pinned + SRI) the first time a document has one (until then: the source as a code block)
//   * <details>…</details>  -> TDesktop-style quote; expandable (chevron) only if it overflows the 4-line clamp.
//                              Expanding adds ≤3 lines → open by default; more → folded (TLDR toggle hides it).
//                              `<summary>` becomes the quote title.
//   * footnotes [^1] (GFM): the reference and the note scroll to each other inside the article (ids become data-fn: the sanitizer has no ids)
//   * an image click opens the lightbox (kit.js, through cfg.zoom)
//   * ![vid](URL) / ![video](URL) embeds a GitHub attachment as a video (its URL alone doesn't distinguish it from an image)
//   * #hashtag               -> tag pill
//   * Nutshell (ncase.me/nutshell): `[:词](分类/文.md#标题)` expands that section under the paragraph (recursively; `#标题` = this document) · `[:词]` expands the footnote `[^词]: …`, or when
//     there is none, the AI's answer to 词 (cfg.gen, cached) · `[:: 词]` is reserved for runnable embeds (shown as \(ツ)> 词, does nothing yet)
import quikdown from '../../vendor/quikdown.esm.min.js'
import { sheet, script } from '../util.js'
import { LIGHT, T } from '../store.js'
import './mathcopy.js'

export const
  va‍rs = 'view'
, IcoChev = () => m('svg.q-ico.q-chev', { viewBox: '0 0 24 24' },
  m('path', { d: 'M7 10l5 5 5-5', fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))

const
  va‍‍rs = 'view'
, IcoQuote = () => m('svg.q-ico', { viewBox: '0 0 24 24' },
  m('path', { d: 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z' }))

, Quote = {
  oninit(v) { v.state.expanded = !!v.attrs.open; v.state.overflow = v.state.long = false},
  oncreate(v) {
    measure(v)
    let w = v.dom.clientWidth
    v.state.ro = new ResizeObserver(() => { if (v.dom.clientWidth !== w) { w = v.dom.clientWidth; measure(v) } })
    v.state.ro.observe(v.dom)
  },
  onbeforeupdate: (v, old) => { if (v.attrs.body !== old.attrs.body) old.dom.querySelectorAll('.nut-box').forEach(dropBox) },
  onremove(v) { v.state.ro?.disconnect(); if (v.state.folded) { folded.delete(v.state); m.redraw() } },
  view(v) {
    const { title, body, tldr, live, scan } = v.attrs, s = v.state
    const clamped = s.overflow && !s.expanded, hid = tldr && s.long && !s.expanded
    return m('blockquote.tgq', {
      class: (s.overflow ? 'expandable ' : '') + (clamped ? 'collapsed' : s.overflow ? 'expanded' : '') + (hid ? ' tldr-hidden' : '') + (s.long && !s.expanded ? ' fold' : ''),
      onclick(e) { e.redraw = false; if (e.target.closest('a, video, .nut-box')) return; if (s.overflow && (clamped || getSelection().isCollapsed)) toggle(v) },
    }, [
      title && m('.q-title', title),
      m('.q-body', { oncreate: fill, onupdate: fill }, m.trust(live ? renderMd(body, true, words, scan) : render(body))),
      s.overflow ? IcoChev() : IcoQuote(),
    ])
  },
}

, Html = { oninit: v => { v.state.morph = !!v.attrs.live },
   oncreate: v => { patch(v); fill(v) }, onupdate: v => { patch(v); fill(v) },
   onbeforeupdate: (v, old) => { if (v.attrs.html !== old.attrs.html && !v.state.morph) old.dom.querySelectorAll('.nut-box').forEach(dropBox) },   // the boxes (inside a list item too) are foreign nodes: gone before the html is replaced (a patched chunk keeps them)
   view: v => m('div.md-chunk', v.state.morph ? null : m.trust(v.attrs.html)) }

export const
  va‍‍‍rs = 'fn'
, setTme = t => { cfg.tme = (t || 'https://t.me/wtf/1').replace(/^(?!\w+:)/, 'https://').replace(/\d+\/?$/, '{id}'); cfg.rev++ }

, sanitize = html => { const d = document.createElement('div')
  if (!native) { d.textContent = html; return d.innerHTML }
  d.setHTML(html, { sanitizer: native })
  d.querySelectorAll('a[target=_blank], video[src]').forEach(el => {
    if (el.localName === 'a') el.setAttribute('rel', 'noopener noreferrer')
    else if (!/^(https?|file):/.test(el.src)) el.removeAttribute('src')  // setHTML does not filter URL schemes on media elements
  }); return d.innerHTML }

, fill = v => { v.dom.querySelectorAll('.fig[data-fig]:not(.done), .fig.mermaid.done').forEach(el => {
    const done = el.classList.contains('done'), f = done ? el._fig : figs.get(el.dataset.fig + '\0' + el.textContent)
    if (!f) return
    const theme = f.kind === 'mermaid' ? diagramTheme() : null
    if (done && el._theme === theme) return
    const h = figureHtml(f, theme)   // keep the previous SVG in place until the current palette is ready
    if (h) { el.innerHTML = h; el._fig = f; el._theme = theme; el.classList.add('done') } })
  v.dom.querySelectorAll('pre > code:not(.hl)').forEach(c => { if (!c.closest('.fig')) lex(c) }) }

, renderNow = (md, typing) => renderMd(md, typing, words)

// Inspect explicit Nutshell links with the glossary off. Raw headings are section targets;
// neither they nor footnote definitions are body text.
, nutLinkInspector = ref => { const tpl = document.createElement('template')
  const inspect = (md, visit, snapshot) => { for (const s of segmentsOf(md)) {
    tpl.innerHTML = renderMd(s.quote?.body ?? s.md, true)
    for (const a of tpl.content.querySelectorAll('a.nut[data-ref]')) if (!a.closest('.footnotes,h1,h2,h3,h4,h5,h6')) visit(a)
    if (snapshot) snapshot.push(s.quote ? [s.quote.open, s.quote.title, tpl.innerHTML] : tpl.innerHTML) } }
  return {
    eachLabel: (md, visit) => inspect(md, a => visit(a.dataset.ref)),
    shape: md => { let count = 0; const chunks = []
      inspect(md, a => { if (a.dataset.ref === ref) { count++; a.replaceWith(...a.childNodes) } }, chunks)
      return { count, html: JSON.stringify(chunks) } },
  } }

// glide: the one easing every expand / collapse uses (the quote's, and pyexpander.js's boxes); `more`: other timing options
, glide = (el, frames, more) => el.animate(frames, { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)', ...more })
, foldedCount = () => folded.size

, unfoldAll = () => { for (const s of [...folded]) { s.anim?.cancel(); s.expanded = s.touched = true; fold(s) }
  m.redraw.sync() }   // every folded quote open at once (the veil needs the passages where they really are)

const
  va‍‍‍‍rs = 'fn'
, watchFigures = ({ attrs: { live, figureMs }, state: s }) => {
  if (live && figureMs) {
    s.figureTimer ??= setInterval(() => {
      if (s.src === s.scanned) return
      s.scanFigures = true; m.redraw()
    }, figureMs)
  } else if (s.figureTimer != null) {
    clearInterval(s.figureTimer); delete s.figureTimer
    s.scanFigures = false
  }
}

, nut = (c, attr, v, t) => c == '::' ? `<a class="nut emb" data-embed="1" role="button" tabindex="0">\\(ツ)&gt; ${t}</a>` : `<a class="nut" data-${attr}="${v}" role="button" tabindex="0">${t}</a>`   // `[:词]` · `[::词]` (c = the colons)
, words = s => !cfg.words ? s : s.split(/(<a [^>]*>[^<]*<\/a>)/).map((p, i) => i % 2 ? p : p.replace(cfg.words, (all, g) => nut(':', 'ref', esc(typeof g == 'string' ? g : all), all))).join('')   // never inside a link already made

, renderMd = (md, typing, gloss, scan) => { live = !!typing; scanFigures = !live || scan; tex.length = 0; quotes.length = 0
  try { return sanitize(unparkTex(docs(tags(unpark(qd(md)), gloss)))) } finally { live = false; scanFigures = false } }

, tags = (html, gloss = s => s) => { // hashtag pills, but never inside <code>/<pre>/<a>
  let skip = 0
  return html.split(/(<[^>]+>)/).map((s, i) => {
    if (i % 2) { const t = /^<(\/?)(code|pre|a)\b/.exec(s); if (t) skip += t[1] ? -1 : 1; return s }
    return skip > 0 ? s : gloss(s.replace(/\[(::?)[ \t]*([^\]\n<]+?)\](?!\()/g, (_, c, t) => nut(c, 'ref', t, t))
      .replace(/(^|[\s，。、；：（(“"])#([\w\u4e00-\u9fff]+(?::[\w-]+)?)/g, (_, a, t) => { // #tag pill; #id:N → link to the message (T_ME); #q:N → opens the quoted doc
      const id = /^id:(\d+)$/.exec(t)?.[1], q = /^q:(\d+)$/.exec(t)?.[1], to = q && cfg.docOf(q)
      const attr = id ? ` href="${cfg.tme.replace('{id}', id)}" target="_blank" rel="noopener"`
        : q ? ` data-q="${q}" title="${to ? to.replace(/"/g, '&quot;') : T`未收录`}"`
        : t.includes(':') ? '' : ` data-find="${t}"`                  // plain #tag: click = full-text search for it
      return `${a}<a class="tag${q ? ' q' + (to ? '' : ' miss') : ''}"${attr}>#${t}</a>`
    }))
  }).join('')
}

, docs = html => html.replace(/<code>([^<]+\.md)<\/code>/g, (all, t) => { const k = cfg.keyOf(t.replace(/&amp;/g, '&'))
  return k ? `<code class="doc" data-doc="${k.replace(/"/g, '&quot;')}">${t}</code>` : all })   // `分类/文.md` that is a document

, post = h => h.replace(/<a class="quikdown-a" href="(?!https?:)([^"]*)">(:{1,2})[ \t]*([^<]*)<\/a>/g, (_, to, c, t) => nut(c, 'nut', to, t))   // [:词](目标) · [::词](…)
  .replace(/<a class="quikdown-a" href="(?=https?:)/g, '<a target="_blank" href="')
  .replace(/<a href="#(fn-[^"]*)" id="(fnref-[^"]*)">/g, '<a data-go="$1" data-fn="$2">').replace(/<a href="#(fnref-[^"]*)" class="quikdown-footnote-backref">/g, '<a data-go="$1" class="back">')   // footnotes: ids / #links would clash with the page (several articles, the #hash is the open document)
  .replace(/<li class="quikdown-li" id="(fn-[^"]*)">/g, '<li data-fn="$1">').replace('<section class="quikdown-footnotes">', '<div class="footnotes">').replace('</section>', '</div>')
  .replace(/<img class="quikdown-img" src="(https:\/\/github\.com\/user-attachments\/assets\/[\w-]+(?:[?#][^"<>]*)?)" alt="(?:vid|video)"( title="[^"]*")?>/gi,
    (_, src, title = '') => `<video src="${src}" controls playsinline preload="metadata"${title}></video>`)
  .replace(/ class="quikdown-[\w-]+"/g, '')   // external links open a tab; quikdown's own classes are not used (md.css styles the tags)

, esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
, katex = () => (make.k ??= (sheet(...CDN.katexCss), script(...CDN.katex).then(() => window.katex)))

, fig = (kind, code, tag = 'div') => {
  if (scanFigures) { const key = kind + '\0' + code
    if (!figs.has(key)) figs.set(key, { kind, code, tag, cache: new Map() }) }   // live: only at a scan; quikdown calls fence only for closed blocks
  return tag == 'div' ? `<div class="fig ${kind}" data-fig="${kind}"><pre><code>${esc(code)}</code></pre></div>` : `<span class="fig ${kind}" data-fig="${kind}">${esc(code)}</span>`
}

, figureHtml = ({ kind, code, tag, cache }, theme) => {
  if (!cache.has(theme)) {
    cache.set(theme, null)
    queue = queue.then(() => make[kind](code, theme)).catch(e => { const t = esc(code + '\n\n' + (e.message || e))
      return tag == 'div' ? `<pre class="err"><code>${t}</code></pre>` : `<code class="err">${t}</code>` })
      .then(h => { cache.set(theme, h); m.redraw() })   // one at a time: mermaid.render shares a scratch element
  }
  return cache.get(theme)
}

, diagramTheme = () => {
  const root = document.documentElement, name = root.dataset.theme
  if (!LIGHT.includes(name)) return dark
  if (!palettes.has(name)) {
    const css = getComputedStyle(root), color = k => css.getPropertyValue('--' + k).trim(), fg = color('fg'), bg = color('bg')
    palettes.set(name, { theme: 'base', themeVariables: { background: bg, primaryColor: color('sel'), primaryBorderColor: color('accent'),
      primaryTextColor: fg, textColor: fg, lineColor: fg, edgeLabelBackground: bg } })
  }
  return palettes.get(name)
}

, fence = (code, lang) => { const kind = KIND[(lang || '').toLowerCase()]
  if (kind) return fig(kind, code);
  if (live) return `<pre><code class="hl">${esc(code)}</code></pre>` }   // live: a block still being typed is left plain (`hl` = done)

, lex = code => { code.classList.add('hl'); const src = code.textContent, name = /\blanguage-(\S+)/.exec(code.className)?.[1]
  lq = lq.then(async () => { const spans = PLAIN.test(name ?? '') ? null : await sugar(src, name) ?? await gpu(src)   // one at a time: the first call sets up the GPU device; apart from `queue` so a stuck GPU never holds a diagram back
    if (spans && code.textContent === src) code.replaceChildren(...spans.map(x => { const t = src.slice(x.start, x.end)
      if (x.type == 'plain') return t;
      const e = document.createElement('span')
      e.className = 'tk-' + x.type
      e.textContent = t
      return e })) }).catch(() => {}) }

// gpu-lexer (vendor/gpu-lexer.js, WebGPU): [{start, end, type}] for what sugar-high cannot name · null without WebGPU; a failure (no adapter, no shader-f16, the file left out) turns it off for the page
, gpu = async src => { if (!navigator.gpu || noGpu) return null
  try { const { parse } = await (lexer ??= import('../../vendor/gpu-lexer.js')); return await parse(src) } catch (e) { noGpu = true; console.info('gpu-lexer off —', e?.message ?? e); return null } }

// sugar-high (vendor/sugar-high.js, plain JS): the same spans, from the fence's language (```py, ```bash, ```yml… through its aliases) or, untagged, a guess; null = not a language it knows
, sugar = async (src, name) => { const s = await (sh ??= import('../../vendor/sugar-high.js')), id = name ? s.lang(name) : guess(src)
  if (!id || id == 'plaintext') return null
  const out = []; let at = 0
  for (const [k, t] of s.tokenize(src, s.configFor(id))) { const type = SH[k] == 'type' && /^[\d.]/.test(t) ? 'number' : SH[k] ?? 'plain'
    out.push({ start: at, end: at += t.length, type }) }
  if (id == 'diff') { let p = 0; for (const l of src.split('\n')) { const type = l[0] == '+' ? 'string' : l[0] == '-' ? 'keyword' : l[0] == '@' ? 'type' : ''   // whole lines: added / removed / hunk header
    if (type && !/^(\+\+\+|---) /.test(l)) for (const x of out) if (x.start >= p && x.end <= p + l.length) x.type = type
    p += l.length + 1 } }
  return out }

// an untagged block: a cheap look at its first lines
, guess = src => { const s = src.slice(0, 600)
  return /^#!.*\b(ba|z)?sh\b|^\s*\$ \w/m.test(s) ? 'shell'
    : /^(diff --git|@@ .* @@|--- \S|\+\+\+ \S)/m.test(s) ? 'diff'
    : /^\s*(def |class \w+(\(|:)|from \w+ import |import \w+$)|print\(|^\s*elif /m.test(s) ? 'python'
    : /^\s*[{[]/.test(s) && /^\s*"[^"]*"\s*:/m.test(s) ? 'json'
    : /^\s*<(!doctype|\w+[\s>])/i.test(s) ? 'html'
    : /\b(const|let|var|function|import|export|return)\b|=>|;\s*$/m.test(s) ? 'typescript'
    : /^#{1,6} \S|^\s*[-*] \[?|^```/m.test(s) ? 'markdown'
    : /^[\w.-]+:( |$)/m.test(s) ? 'yaml'
    : /^\s*\[[\w.]+\]\s*$/m.test(s) ? 'toml'
    : null }

, qd = md => post(quikdown(park(md), { allow_unsafe_html: true, footnotes: true, fence_plugin: { render: fence } }))

, hoist = md => { const out = []; let g = null, fenced = false
  const flush = () => { if (!g) return; quotes.push(qd(g.join('\n'))); out.push('', `\u0003${quotes.length - 1}\u0003`, ''); g = null }
  for (const l of md.split('\n')) { if (/^\s*(```|~~~)/.test(l)) fenced = !fenced
    const q = !fenced && /^ {0,3}>[ ]?(.*)$/.exec(l); if (q) (g ??= []).push(q[1]); else { flush(); out.push(l) } }
  flush(); return out.join('\n') }

, park = md => hoist(md).replace(TEX, (all, code, t, at, s) => { if (code) return all
  const end = at + all.length
  tex.push([(!at || s[at - 1] == '\n') && (end == s.length || s[end] == '\n') ? 'katex' : 'katexi', t.trim()])
  return `\u0002${tex.length - 1}\u0002` })

, unpark = h => { while (/\u0003\d+\u0003/.test(h)) h = h.replace(/(?:<p>)?\u0003(\d+)\u0003(?:<\/p>)?/g, (_, i) => `<blockquote>${quotes[i]}</blockquote>`);
  return h }

, unparkTex = h => h.replace(/\u0002(\d+)\u0002/g, (_, i) => fig(...tex[i], 'span'))

// Parsing is the expensive part and views redraw often (every hover/drag), so memoize per source string.
, memo = fn => { const c = new Map(); let rev = -1
  return a => { if (rev !== cfg.rev) { c.clear(); rev = cfg.rev } if (!c.has(a)) c.set(a, fn(a)); return c.get(a) } }

, segmentsOf = (src) => {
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

// A reply that is being typed has new html every frame. Replacing it whole would also replace what the reader is pointing at (a hovered link loses its :hover and flickers, a selection is gone, an
// open Nutshell box is dropped), so such a chunk (state.morph, kept for the rest of its life) patches its DOM instead: what did not change stays the very same node. What pyexpander.js made of it
// (a paragraph cut by an open box: .nut-head, its box and the rest of it, the marks on its links) is left as it is: the text a link may be opened in is already complete (see typed).
, patch = v => { const s = v.state, html = v.attrs.html
  if (!s.morph || s.html === html) return
  s.html = html; const box = document.createElement('div'); box.innerHTML = html; sync(v.dom, box) }

, sync = (a, b) => { let x = a.firstChild
  for (let y = b.firstChild, next; y; y = next) { next = y.nextSibling
    while (x?.matches?.('.nut-box, .nut-rest')) x = x.nextSibling
    if (!x) { a.append(y); continue }
    const after = x.nextSibling
    if (x.matches?.('.nut-head') || same(x, y) || x.isEqualNode(y)) { }
    else if (x.nodeType === 3 && y.nodeType === 3) x.data = y.data
    else if (x.nodeType === 1 && y.nodeType === 1 && x.nodeName === y.nodeName) { attrsOf(x, y); sync(x, y) }
    else a.replaceChild(y, x)
    x = after }
  while (x) { const after = x.nextSibling; if (!x.matches?.('.nut-box, .nut-rest')) x.remove(); x = after } }

, same = (x, y) => x._fig && x.nodeName === y.nodeName && x.classList.contains('done') && x._fig.kind === y.dataset.fig && x._fig.code === y.textContent   // keep rendered MathML / SVG when the reply grows
  || x.matches?.('a.nut') && y.matches?.('a.nut') && x.dataset.ref === y.dataset.ref && x.dataset.nut === y.dataset.nut && x.firstChild?.data === y.textContent   // a link pyexpander has marked (❓ ❗ open seen) is the same link

, attrsOf = (x, y) => { for (const n of x.getAttributeNames()) if (!y.hasAttribute(n)) x.removeAttribute(n)
  for (const n of y.getAttributeNames()) if (x.getAttribute(n) !== y.getAttribute(n)) x.setAttribute(n, y.getAttribute(n)) }

// Is this link in the text still being typed? Its block is the last one of the reply (a list item: the last of the last list …), so what follows it is yet to come. Only a link past that point opens
// (a paragraph cut under the typewriter's hand could not follow it), and one in a quote never does: the quote's html is replaced whole each frame.
, typed = a => { if (a.closest('.nut-box')) return false           // (an open box's own text is complete)
  if (a.closest('.tgq')) return true
  let e = a.closest('p,li,td,th,h1,h2,h3,h4,h5,h6')
  for (; e && !e.matches('.md-chunk'); e = e.parentElement) if (e.nextElementSibling) return false
  return !e?.nextElementSibling }

, dropBox = b => { b._abort?.abort(); b._unsplit?.(); b.remove() }   // a Nutshell box (pyexpander.js) is a foreign node: gone before the html around it is replaced

, fold = s => { // s.folded mirrors membership in `folded`
  const f = !!(s.long && !s.expanded)
  if (f !== !!s.folded) { s.folded = f; f ? folded.add(s) : folded.delete(s) } }

, measure = (v) => { // long = expanding adds more than 3 lines; untouched blocks open unless long
  const s = v.state, body = v.dom.querySelector('.q-body'), lh = parseFloat(getComputedStyle(v.dom).lineHeight)
  const over = body.scrollHeight - 4 * lh // px beyond the 4-line clamp (scrollHeight ignores max-height)
  const next = { overflow: over > 2, long: over > 3 * lh }
  if (!s.touched) next.expanded = !!v.attrs.open || !next.long
  if (Object.keys(next).some(k => next[k] !== s[k])) { Object.assign(s, next); fold(s); m.redraw() }
}

// Snapshot the visible frame before cancelling: a second click reverses from here, but the
// destination must be measured without the previous animation overriding the CSS clamp.
, quoteFrame = body => { const css = getComputedStyle(body), height = css.height
  return { height, maxHeight: height, overflow: 'hidden', '--fade': css.getPropertyValue('--fade') } }

, toggle = v => {
  const s = v.state, body = v.dom.querySelector('.q-body')
  const from = !reduced.matches && quoteFrame(body)
  s.anim?.cancel()
  s.expanded = !s.expanded; s.touched = true; fold(s); m.redraw.sync()
  if (!from) return
  const to = quoteFrame(body), distance = Math.abs(parseFloat(to.height) - parseFloat(from.height))
  if (!distance) return
  const duration = Math.min(360, 150 + 7 * Math.sqrt(distance))
  s.anim = glide(body, [from, to], { duration, easing: s.expanded ? 'cubic-bezier(.22,.65,.25,1)' : 'cubic-bezier(.35,0,.25,1)' })
}

export const
  va‍‍‍‍‍rs = 'view'
, MdView = {
  oncreate: watchFigures, onupdate: watchFigures,
  onremove: ({ state }) => clearInterval(state.figureTimer),
  view(v) {
    const { src, live, tldr } = v.attrs, s = v.state
    const scan = live && s.scanFigures
    s.src = src
    if (scan) { s.scanFigures = false; s.scanned = src }
    return m('article.md', {
      oncreate: x => cfg.mark?.(x.dom, src), onupdate: x => cfg.mark?.(x.dom, src),
      onkeydown(e) { if (e.key === 'Enter' && e.target.matches?.('a.nut')) e.target.click() },
      oncontextmenu(e) { e.redraw = false; cfg.nutContext?.(e, src) },
      onpointerover(e) { e.redraw = false
        const a = e.pointerType === 'mouse' && e.target.closest('a.nut:is([data-nut],[data-ref]):not([data-ask])')
        if (a && !a.contains(e.relatedTarget) && !(live && typed(a))) cfg.peek?.(a, src) },
      onclick(e) { // delegated: #q:ID pill → open that doc (nothing when not collected) · `xx.md` code → the left pane · footnote ↔ note · an image → the lightbox
        const nut = e.target.closest('a.nut'); if (nut) { e.preventDefault(); if (!nut.dataset.embed && !(live && typed(nut))) cfg.expand?.(nut, src, e); return }
        const go = e.target.closest('a[data-go]')
        if (go) { const to = e.currentTarget.querySelector(`[data-fn="${CSS.escape(go.dataset.go)}"]`)
          if (to) { to.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' })
            to.classList.add('hit')
            to.addEventListener('animationend', () => to.classList.remove('hit'), { once: true }) }
          return }
        const img = e.target.closest('img')
        if (img && !img.closest('a')) { const all = [...e.currentTarget.querySelectorAll('img')].filter(x => !x.closest('a'))
          return cfg.zoom?.(all.map(x => ({ src: x.currentSrc || x.src, alt: x.alt })), all.indexOf(img)) }
        const fig = e.target.closest('div.fig.mermaid')?.querySelector('svg'); if (fig && getSelection().isCollapsed) return cfg.zoom?.([{ html: fig.outerHTML, alt: '' }], 0)   // a diagram: the same lightbox (zoom / pan)
        const code = e.target.closest('code[data-doc]'); if (code && getSelection().isCollapsed) return cfg.open?.(code.dataset.doc)
        const tag = e.target.closest('a[data-find]'); if (tag) return cfg.find?.('#' + tag.dataset.find)
        const a = e.target.closest('a[data-q]'); if (!a) return
        e.preventDefault(); const id = a.dataset.q
        if (cfg.docOf(id)) cfg.openq?.(id)
      },
    }, (live ? segmentsOf : segments)(src).map(s =>      // live: a reply still being typed, every frame a new string: not worth remembering
      s.quote ? m(Quote, { ...s.quote, tldr, live, scan }) : m(Html, { html: live ? renderMd(s.md, true, words, scan) : render(s.md), live })))
  },
}

export const
  va‍‍‍‍‍‍rs = 'init-table'
// `#id:N` opens the message N of a sample link (T_ME, e.g. https://t.me/dsuse/23927: its trailing number is replaced). Unknown: t.me/wtf/1.
// cfg.docOf(id) → doc title|undefined and cfg.openq(id) are set by the app: `#q:ID` (quoted message) acts like a nav pill.
// cfg.keyOf(text) → the document key a `xx.md` in inline code points at (or undefined), cfg.open(key) opens it in the left pane: such code is a link.
// cfg.mark(dom, src) decorates the bare `[:词]` links after a render (pyexpander.js) · cfg.send(text): a quick-reply link sends it as the reader's chat message · cfg.cached(note, src) → Promise<kept AI answer?>
// cfg.words: a RegExp (pyexpander.js addNutWords, built from cfg.gloss: term → note) whose matches in the text become `[:词]` links on their own
// cfg.zoom(imgs, i) shows the lightbox (kit.js) · cfg.expand(link, src, event) toggles a Nutshell link (pyexpander.js)
, cfg = { zoom: null, expand: null, load: null, gen: null, tme: '', docOf: () => undefined, openq: null, find: null, keyOf: () => undefined, open: null, words: null, gloss: new Map(), mark: null, send: null, cached: null, rev: 0 }   // bump rev when docOf answers change (invalidates the render cache)

const
  va‍‍‍‍‍‍‍rs = 'init-table'
// Sanitize: the corpus may come from anywhere (?mdroot=gh/…, a pasted AI reply), and raw HTML passes through quikdown (`allow_unsafe_html`: corpus is local; <u> etc. must survive), so the result goes through
// the browser's own Sanitizer API (setHTML: scripts, handlers and javascript: URLs never survive) with this whitelist. Without the API nothing is trusted: the markup shows as text.
, KEEP = ['a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', { name: 'video', attributes: ['controls', 'playsinline', 'preload'] }]
, ATTR = ['tabindex', 'role', 'href', 'src', 'alt', 'title', 'target', 'rel', 'class', 'open', 'colspan', 'rowspan', 'align', 'width', 'height', 'start']   // + every data-* (the tag pills' data-find / data-q)

// ```mermaid / ```katex and `$$tex$$` on one line: a placeholder (the source as text) is parsed in; when the library has rendered it, `fill` swaps the result in after the sanitizer
// (it would strip the svg / MathML; both libraries sanitize their own output). figs: kind + source → per-palette HTML cache, null while loading. Kinds: katex = display, katexi = inline.
, CDN = { // pinned versions + SRI (sha384 of the very file the CDN serves): bump the version and the hash together (curl -sL URL | openssl dgst -sha384 -binary | base64)
  katex: ['https://cdn.jsdelivr.net/npm/katex@0.16.47/dist/katex.min.js', 'sha384-CwjPRVHTvLiMBFjEoij+QZViMV5rhTOIp7CJzl24JEqpRDA1sJFHVXXLURktbYYp'],
  katexCss: ['https://cdn.jsdelivr.net/npm/katex@0.16.47/dist/katex.min.css', 'sha384-nH0MfJ44wi1dd7w6jinlyBgljjS8EJAh2JBoRad8a3VDw2K69vfaaqm4WnR+gXtA'],
  mermaid: ['https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.min.js', 'sha384-EOXBFmc3gx5mb+vn0vPvvGqACToJD24hhacX5Yx+8NUUQrHIle/Qi5Bg9o3zKwW2'] }

// sugar-high's token kinds (its TokenTypes order: identifier keyword string class property entity jsxliterals sign comment break space) → gpu-lexer's tk-* classes (md.css)
, SH = [, 'keyword', 'string', 'type', 'constant', 'function', , 'operator', 'comment']
, PLAIN = /^(tool|result|text|txt|plain|plaintext|log|output|console)$/i   // fences never coloured
, dark = { theme: 'dark' }
, KIND = { mermaid: 'mermaid', katex: 'katex', math: 'katex', tex: 'katex', latex: 'katex' }

, make = { n: 0, // each: (source) → html; import() runs once per library (n: the diagram counter)
  // output 'mathml': the default (html + hidden MathML) copies every formula twice; MathML alone is drawn by the browser, selectable, and copies once as Unicode math symbols
  async katex(src) { return (await katex()).renderToString(src, { displayMode: true, throwOnError: false, output: 'mathml' }) },
  async katexi(src) { return (await katex()).renderToString(src, { displayMode: false, throwOnError: false, output: 'mathml' }) },
  async mermaid(src, theme) { const mm = await (make.m ??= script(...CDN.mermaid).then(() => window.mermaid))
    if (make.theme !== theme) { mm.initialize({ startOnLoad: false, securityLevel: 'strict', ...theme }); make.theme = theme }
    const id = 'mmd' + ++make.n                                      // a fresh id each time: mermaid.render removes the first element in the page with its id, which would be an earlier diagram
    try { return (await mm.render(id, src)).svg } finally { document.getElementById('d' + id)?.remove() } },   // a failed render leaves its error "bomb" in <body>: cleared
}

// `$$tex$$` (one line, outside code) → a token that survives quikdown (its `_` / `*` would be read as emphasis); alone on its line it is display math
, TEX = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)|\$\$([^\n$]+?)\$\$/g
, tex = []
// `> quote` lines (GitHub style, nested): quikdown does not read them once raw html is allowed. Each run of them is rendered on its own (inner `>` stripped) and parked behind a token the outer
// document carries as a paragraph; unpark puts the <blockquote> back.
, quotes = []
// split into [{html}] / [{quote:{open,title,body}}]
, DET = /<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?([\s\S]*?)<\/details>/g

const
  va‍‍‍‍‍‍‍‍rs = 'init'
, native = typeof Sanitizer == 'function' && 'setHTML' in Element.prototype ? new Sanitizer({ elements: KEEP, attributes: ATTR, dataAttributes: true }) : null
, figs = new Map()
, palettes = new Map()
, segments = memo(segmentsOf)
, folded = new Set()   // long blocks shown folded, page-wide: the TLDR toggle shows its size

let
  va‍‍‍‍‍‍‍‍‍rs = 'initial'
, live = false
, scanFigures = false
, queue = Promise.resolve()
// Code blocks are coloured by gpu-lexer (vendor/gpu-lexer.js, imported on the first block; needs WebGPU) or else sugar-high (vendor/sugar-high.js): spans, classes tk-<type> (md.css).
, lexer
, sh
, noGpu = false
, lq = Promise.resolve()

export const
  va‍‍‍‍‍‍‍‍‍‍rs = 'init'
, render = memo(a => renderNow(a))
, reduced = matchMedia('(prefers-reduced-motion: reduce)')
