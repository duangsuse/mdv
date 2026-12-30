// Nutshell (ncase.me/nutshell) for the reader: a `.nut` link (md.js writes it for `[:词](…)` / `[:词]`) opens a `.nut-box` under the block it is in — a section of a document, a footnote, or the AI's
// answer to the link text; boxes nest. md.js only parses; it hands the click over through cfg.expand. The other expanders (a runnable python block, goal-pyassist.md) belong here too.
import { cfg, fill, render, renderNow, nutLinkInspector, reduced, glide } from './md.js'
import { reEsc, pointer, unesc } from '../util.js'
import { T } from '../store.js'
import { reader, inf, ui } from '../kit.js'
import { sh } from '../io/sh.js'
import { save } from '../io/changes.js'

export const
  va‍rs = 'fn'
, secOf = (src, title) => { const L = src.split('\n'), r = /^L(\d+)(?:-L?(\d+))?$/.exec(title.trim())
  let lv = 0, a = -1, fenced = false     // the lines under the heading `title`, up to the next heading of its level or above — or, for `L12-L20` / `L12` (the line numbers of "# DOC"), exactly those lines
  if (r) { const x = +r[1], y = +(r[2] ?? r[1]); return x >= 1 && x <= y && x <= L.length ? L.slice(x - 1, y).join('\n') : null }
  for (let i = 0; i < L.length; i++) { if (/^\s*(```|~~~)/.test(L[i])) fenced = !fenced; if (fenced) continue
    const h = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(L[i]); if (!h) continue
    if (a < 0) { if (norm(h[2]) === norm(title)) { a = i + 1; lv = h[1].length } } else if (h[1].length <= lv) return L.slice(a, i).join('\n') }
  return a < 0 ? null : L.slice(a).join('\n') }

// Nutshell glossary: term → short note, set by the agent (chat-tools.js `set-nutwords`). Every exact occurrence of a term in a document becomes a `[:词]` link, and noteOf() answers it from here
// when the document has no `[^词]: …` of its own. Kept in memory only (gone on reload). A Latin term must not sit inside a longer word (KL ≠ KLD); CJK terms match anywhere.
, nutWords = () => cfg.gloss

, addNutWords = (pairs, clear) => { if (clear) cfg.gloss.clear()
  for (const [t, n] of pairs) cfg.gloss.set(t, n)
  cfg.words = cfg.gloss.size ? new RegExp([...cfg.gloss.keys()].sort((a, b) => b.length - a.length).map(wordPattern).join('|'), 'gu') : null   // longest first: 梯度下降 before 梯度
  cfg.rev++; m.redraw() }

, nutCount = () => { for (const b of boxes) if (!b.isConnected) boxes.delete(b); return boxes.size }

, nutClose = () => { for (const b of [...boxes]) shut(b);
  document.querySelectorAll('a.nut.open').forEach(a => a.classList.remove('open'))
  m.redraw() }

, nutLinks = () => [...document.querySelector('.pane:not(.out)')?.querySelectorAll('.md a.nut:not(.emb)') ?? []].filter(a => !a.closest('.nut-box')).length   // the document's own links (those inside an opened box are not counted)

, nutSweep = (onScreen = false) => {
  const paneOf = el => el?.closest?.('.pane,.chat')
  const pane = (onScreen && (paneOf(document.activeElement) ?? paneOf(pointer))) || document.querySelector('.pane:not(.out)')
  if (!pane) return false
  const pr = onScreen && (pane.querySelector('.log') ?? pane).getBoundingClientRect()   // in the chat, the log clips the transcript
  const selector = '.md a.nut:not(.emb), .md .nut-recap .nut-lnk.open'
  const links = [...pane.querySelectorAll(onScreen ? selector + ', .nut-box:not(.folding) > .nut-actions > .nut-fold' : selector)].filter(a => { if (!pr) return true; const r = a.getBoundingClientRect()
    return r.width && r.bottom > pr.top && r.top < pr.bottom && r.bottom > 0 && r.top < innerHeight })
  if (!links.length) return false
  const open = links.filter(a => a.matches('.open,.nut-fold'))
  // Recaps and footers stand for the original link. Click each link once, so it cannot reopen in the same sweep.
  const linkOf = a => a.classList.contains('nut-fold') ? a.closest('.nut-box')._link
    : a.classList.contains('nut-lnk') ? [...boxes].find(b => b._rest?.contains(a))?._link : a
  const targets = new Set((open.length ? open : links).map(linkOf).filter(Boolean))
  const terms = !onScreen && !open.length ? new Set() : null   // only deduplicate when NUSH opens; closing still visits every box
  auto = true
  try { for (const a of targets) {
    if (!terms) { a.click(); continue }
    const t = a.dataset.ref != null ? `ref:${a.dataset.ref}` : `nut:${a.dataset.nut}`
    if (terms.has(t)) continue
    a.click()
    if (a.classList.contains('open')) terms.add(t) } } finally { auto = false }
  return true }

const
  va‍‍rs = 'fn'
// Closing: a box shrinks with the quote's own glide (height and its padding / margin to nothing) while it flies off to the right, and is removed at the end. Opening: a short fade-in, then the content grows out of the placeholder.
, squish = b => { if (reduced.matches) return null
  const c = getComputedStyle(b), ks = ['height', 'paddingTop', 'paddingBottom', 'marginTop', 'marginBottom']   // (no border widths: the box has none, see pyexpander.css)
  const gap = (e, k) => e ? parseFloat(getComputedStyle(e)[k]) || 0 : 0, pull = Math.min(gap(b.previousElementSibling, 'marginBottom'), gap(b.nextElementSibling, 'marginTop'))   // without the box the two neighbours' margins collapse (one, the larger); with it gone to 0 they would add up: so the box's bottom margin ends at minus the smaller, and the last frame equals the layout after removal
  b.style.overflow = 'hidden'; b.classList.add('folding')       // folding: pyexpander.css clips the sideways flight, so the pane gets no horizontal scrollbar
  const a = glide(b, [{ ...Object.fromEntries(ks.map(k => [k, c[k]])), opacity: c.opacity, transform: c.transform }, { ...Object.fromEntries(ks.map(k => [k, '0px'])), marginBottom: -pull + 'px', opacity: 0, transform: 'translateX(45%)' }], { fill: 'forwards' })   // forwards: until it is removed it stays gone, not back at full size
  a.addEventListener('finish', () => { b.style.overflow = '' }); return a }

// A paragraph a link is in is cut right after the link while its box is open: head | box | rest, the rest starting with a dim recap of the sentence so far (Nutshell's "recap"), so the reader never loses the thread. Folding back joins them again.
, unsplit = (b, fade) => { const h = b._head, r = b._rest
  if (!r) return
  b._rest = null; folding.delete(b)
  h._finishJoin?.(); r._finishJoin?.()
  const li = h.tagName === 'LI', animate = fade && !reduced.matches && h.isConnected
  // Joining often saves a line. Let the following blocks settle with the fade instead of jumping up.
  const height = () => h.getBoundingClientRect().height
  const before = animate && height() + (li ? 0 : r.getBoundingClientRect().height)
  r.querySelector(':scope > .nut-recap')?.remove()
  const span = animate && document.createElement('span')
  if (span) span.append(...r.childNodes)
  const kids = span ? [span] : [...r.childNodes]
  if (li) r.replaceWith(...kids)
  else { h.append(...kids); r.remove() }
  const siblings = [...boxes, ...folding]
  for (const o of siblings) if (o._head === r) o._head = h
  if (!siblings.some(o => o._head === h && o._rest)) h.classList.remove('nut-head')
  if (span) {
    const after = height(), timing = { duration: 160, easing: 'ease-out' }
    const settle = before !== after && glide(h, { height: [before + 'px', after + 'px'] }, timing)
    const show = glide(span, { opacity: [.15, 1] }, timing)
    // A fresh cut must not clone the temporary wrapper or inherit a fixed height.
    h._finishJoin = show.onfinish = show.oncancel = () => {
      h._finishJoin = show.onfinish = show.oncancel = null
      if (settle) settle.cancel()
      span.replaceWith(...span.childNodes) } } }

, shut = (b, instant = false) => { const l = b._link
  if (l) { l._box = null; l.classList.remove('open') }
  boxes.delete(b)
  b._pin?.()
  b._abort?.abort()
  b._unwait?.()
  b._clean?.()
  if (instant) { unsplit(b); b.remove(); return }
  const a = squish(b), r = b._rest
  if (a && r) {
    folding.add(b)
    // The recap goes with the box. Keep the continuation readable until just before it moves.
    glide(r.firstElementChild, { opacity: [1, 0] })
    glide(r, { opacity: [getComputedStyle(r).opacity, .15] }, { easing: 'ease-in', fill: 'forwards' }) }
  const end = () => { unsplit(b, true); b.remove() }
  if (a) a.onfinish = a.oncancel = end
  else end()
  return a }

, wordPattern = t => (/^\w/.test(t) ? '(?<!\\w)' : '') + reEsc(t) + (/\w$/.test(t) ? '(?!\\w)' : '')
, norm = t => t.replace(/[*_`#\s]+/g, ' ').trim().toLowerCase()
, whole = t => t.replace(/^\s*#(?!#)[^\n]*\n/, '')   // a whole document: without its H1 (the filename is the title)
, defOf = label => new RegExp('^\\[\\^' + reEsc(label) + '\\]:[ \\t]*([^\\n]*(?:\\n(?: {2,}|\\t)[^\\n]*)*)', 'm')   // the footnote definition `[^label]: …` and its indented lines

, noteOf = (src, label) => { const x = defOf(label).exec(src)
  return x ? x[1].replace(/\n(?: {1,4}|\t)/g, '\n') : cfg.gloss.get(label) }   // the document's own footnote wins over the glossary

// Rewrite Markdown at its original offsets. Probe with identifiable links so the same
// parser that displays the article decides which occurrences can be links.
, freezeNutLinks = (src, ref) => {
  const offsets = []
  let marker = '\uE000'; while (src.includes(marker)) marker += '\uE000'
  const stem = ref + marker
  const probe = src.replace(new RegExp(wordPattern(ref), 'gu'), (word, at) => {
    const paren = src[at + word.length] === '('
    offsets.push(at)
    return `[:${stem}${offsets.length - 1}]` + (paren ? ' ' : '') })
  if (!offsets.length) return src
  const picked = new Set(), { eachLabel, shape } = nutLinkInspector(ref)
  eachLabel(probe, label => { if (label.startsWith(stem)) picked.add(+label.slice(stem.length)) })
  if (!picked.size) return src
  const candidates = offsets.filter((_, i) => picked.has(i)), base = shape(src)
  let next = src, count = base.count
  // A probe can perturb Markdown delimiters. Accept only batches whose new links
  // unwrap to the original rendering; split rejected batches to salvage safe edits.
  const apply = (lo, hi) => { let out = '', p = 0; const shift = next.length - src.length
    for (let i = lo; i < hi; i++) { const at = candidates[i] + shift, end = at + ref.length, paren = next[end] === '('
      out += next.slice(p, at) + `[:${ref}]` + (paren ? '&#40;' : '')   // `[:词](` would start a link destination
      p = paren ? end + 1 : end }
    out += next.slice(p)
    const trial = shape(out)
    if (trial.html === base.html && trial.count === count + hi - lo) { next = out; count = trial.count }
    else if (hi - lo > 1) { const mid = (lo + hi) >>> 1; apply(lo, mid); apply(mid, hi) } }
  apply(0, candidates.length)
  return next }

// Blank lines end a footnote definition, so join its paragraphs with <br><br>.
, withFootnote = (src, ref, md) => {
  const def = `[^${ref}]: ` + md.trim().replace(/\n\s*\n/g, '<br><br>\n').replace(/\n/g, '\n  '), re = defOf(ref)
  const text = freezeNutLinks(src, ref)
  return re.test(text) ? text.replace(re, () => def) : text.replace(/\s*$/, '') + '\n\n' + def + '\n' }

, saveNote = async (key, ref, md) => {
  if (await sh.state() !== 'granted') throw new Error(T`没有打开文件夹 · >>set`)
  const file = reader.root + key + '.md', before = await sh.read(file); if (before.text == null) throw new Error('not found: ' + key)
  await save(file, key, before, withFootnote(before.text, ref, md)) }

, tailOf = (frag, n) => { const box = document.createElement('div'); box.append(frag)                     // the markup from the n-th character on
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let node, left = n
  while ((node = w.nextNode())) { if (left <= node.length) break; left -= node.length }
  if (!node) return document.createDocumentFragment()
  const r = document.createRange(); r.setStart(node, left); r.setEnd(box, box.childNodes.length); return r.extractContents() }

, setMark = (a, c) => { a.dataset.ask = c
  let k = a.querySelector(':scope > .nut-mark')
  if (!k) { k = Object.assign(document.createElement('span'), { className: 'nut-mark' })
    a.querySelector(':scope > .nut-hint') ? a.querySelector(':scope > .nut-hint').before(k) : a.append(k) }
  k.textContent = c == '!' ? '❗️' : '❓' }

, key = a => a.dataset.ref ?? a.dataset.nut
, markSeen = root => root.querySelectorAll('a.nut').forEach(a => a.classList.toggle('seen', seen.has(key(a))))

, markIn = (root, doc, owner = null) => { markSeen(root)
  if (typeof doc != 'string') return
  for (const a of root.querySelectorAll('a.nut[data-ref]')) { if (a.closest('.nut-box') !== owner) continue
    if (noteOf(doc, a.dataset.ref) != null) { delete a.dataset.ask; a.querySelector(':scope > .nut-mark')?.remove(); continue }
    if (a.dataset.ask) continue
    setMark(a, '?'); cfg.cached?.(a.dataset.ref, doc).then(hit => { if (hit && a.isConnected && a.dataset.ask === '?') setMark(a, '!') }) } }

// Hover previews notes and short sections / files (< 50vh). At the end of a chat the log would follow the growing box and move the link out from under the pointer.
, peek = (a, src) => {
  if (a._box?.isConnected) return
  const timer = setTimeout(() => {
    if (!a.isConnected || a._box?.isConnected) return
    const log = a.closest('.chat .log')
    if (log && ui.atBottom(log)) return
    nutOpen(a, src) }, inf.timing.PEEK_MS)
  a.addEventListener('pointerleave', () => clearTimeout(timer), { once: true }) }

// Allow crossing the gap to the box. Clicking the link keeps this same box.
, transient = (a, box) => {
  const life = new AbortController(), opts = { signal: life.signal }
  let timer
  const stay = () => clearTimeout(timer), leave = () => { stay(); if (box.hidden) return shut(box, true)
    timer = setTimeout(() => {
    if (box.isConnected && a._box === box) { shut(box); m.redraw() } }, inf.timing.LEAVE_MS) }
  for (const el of [a, box]) { el.addEventListener('pointerenter', stay, opts); el.addEventListener('pointerleave', leave, opts) }
  box._pin = () => { stay(); life.abort(); box._pin = null } }

, alignTo = (el, y) => { for (let p = el.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) { p.scrollTop += el.getBoundingClientRect().top - y; return } }

// Once the paragraph rejoins, put the link where the tapped word was (the original or its recap), not where the last swipe ended.
, closeAt = (box, word) => { const y = !auto && word.getBoundingClientRect().top, s = shut(box)
  if (!auto) {
    if (s) for (const ev of ['finish', 'cancel']) s.addEventListener(ev, () => alignTo(box._link, y), { once: true })
    else alignTo(box._link, y) }
  m.redraw() }

, actionRow = box => { const row = Object.assign(document.createElement('div'), { className: 'nut-actions' }); box.append(row); return row }
, actionButton = (row, label, onclick, attrs = {}) => { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick, ...attrs }); row.append(b); return b }

, nutContext = (e, src) => {
  const a = e.target.closest('a.nut'), owner = e.target.closest('.nut-box')
  let box = a ? a._box : owner
  if (!box && a?.dataset.ref != null && a.closest('.pane[data-doc]')) {
    const ref = a.dataset.ref, doc = owner ? owner._doc : src
    if (cfg.gloss.has(ref) && !defOf(ref).test(doc)) { nutOpen(a, src, e); box = a._box } }
  if (!box || (!box._pin && !box._actions)) return
  e.preventDefault(); e.stopPropagation()
  box._pin?.(); box._actions?.() }

, nutOpen = async (a, src, e) => {
  const preview = !e   // only peek opens without a click
  if (!auto && a._box?._pin) { a._box._pin(); ui.flash(a, 'bulb'); return }
  if (a._box?.isConnected) return closeAt(a._box, a)
  const up = a.closest('.nut-box'), chain = []; for (let b = up; b; b = b.parentElement?.closest('.nut-box')) chain.push(b.dataset.id)
  const ref = a.dataset.ref, [path, frag = ''] = (a.dataset.nut ?? '').split(/#(.*)/s), id = ref != null ? '^' + ref : path + '#' + frag
  if (chain.length >= NUT_DEPTH || chain.includes(id)) return
  if (preview && a.matches(HOOK)) return
  if ((auto || preview) && ref != null && noteOf(up ? up._doc : src, ref) == null) return
  if (cfg.send && a.matches(HOOK)) return cfg.send(a.dataset.ref, a)
  const host = a.closest('.md-chunk,.nut-body,.q-body'); if (!host) return
  const top = () => { const b = a.parentElement?.closest('p,li,.nut-rest')                                      // the paragraph / list item the link is in (the piece of one a cut left); else the top-level block
    if (b && host.contains(b) && b.closest('.nut-box') === a.closest('.nut-box')) return b
    let x = a; while (x.parentElement !== host) x = x.parentElement; return x }
  let blk = top()
  // Finish a pending join before cutting either half again. Other open links stay put.
  for (const b of folding) if (b._head === blk || b._rest === blk) { unsplit(b); b.remove(); blk = top() }
  blk._finishJoin?.()
  const box = document.createElement('div'), from = document.createElement('div'), body = document.createElement('div')
  box.className = 'nut-box'
  box.dataset.id = id
  box.hidden = true
  from.className = 'nut-from'
  body.className = 'nut-body'
  box.append(from, body)     // hidden until there is something to show: what is awaited is told on the link (`:词❓`), not in a box
  let doc = up ? up._doc : src
  box._doc = doc
  box._key = up ? up._key : a.closest('.pane[data-doc]')?.dataset.doc     // the document this text comes from, not the article a chat reply is about
  const ctx = ref != null ? around() : ''                                                                // (the lines around the link, before the paragraph is cut)
  box._link = a; box._unsplit = () => unsplit(box)
  const tail = document.createRange(); tail.setStartAfter(a); tail.setEnd(blk, blk.childNodes.length)
  const li = blk.tagName === 'LI', put = () => li ? blk.append(box) : blk.after(box)                      // a list item holds its box (and the rest of its sentence) itself
  if (blk.matches('p,li,.nut-rest') && /[^\s。，、；：.,;:!?！？)）」』"”]/.test(tail.toString())) {                       // something of the sentence is left: cut after the link
    const pre = document.createRange()
    pre.setStart(blk, 0)
    pre.setEndAfter(a)
    const head = pre.cloneContents()
    head.querySelectorAll('.nut-recap,.nut-hint').forEach(x => x.remove())
    const text = head.textContent, w = a.textContent       // (an earlier cut's recap is not part of the sentence)
    const k = Math.max(...[...'。！？；!?.\n'].map(c => text.lastIndexOf(c, text.length - w.length - 1)))
    let from = Math.max(k + 1, text.length - 60)
    while (/\s/.test(text[from] ?? '')) from++                    // the sentence so far, at most 60 characters back
    const recap = Object.assign(document.createElement('span'), { className: 'nut-recap' }); if (from > 0) recap.append('…')
    recap.append(tailOf(head, from), ' ')
    const last = [...recap.querySelectorAll('a.nut')].at(-1); last?.classList.add('open')
    for (const x of recap.querySelectorAll('a.nut')) { const l = Object.assign(document.createElement('span'), { className: x.className.replace(/\bnut\b/, 'nut-lnk') })
      l.append(...x.childNodes)
      if (x === last) l.addEventListener('click', () => { if (a._box === box) closeAt(box, l) })
      x.replaceWith(l) }     // the links in it keep their look (the dots) but are not links
    const rest = li ? document.createElement('div') : blk.cloneNode(false)
    rest.removeAttribute('id'); rest.className = 'nut-rest'; blk.classList.add('nut-head')
    rest.append(recap, tail.extractContents()); box._head = blk; box._rest = rest; put(); box.after(rest)
    // Cutting before an already open link moves its head into this continuation (inverse of unsplit).
    for (const b of boxes) if (b._head === blk && rest.contains(b._link)) b._head = rest
    if (!reduced.matches) glide(rest, { opacity: [.45, 1] }, { duration: 180 }) }
  else put()
  if (preview) transient(a, box)
  else if (ui.finger(e)) box._dismissUntil = e.timeStamp + inf.timing.RETRY_MS
  boxes.add(box); a._box = box; a.classList.add('open')
  const visit = () => { seen.add(key(a)); markSeen(document); host.closest('.tgq')?.classList.add('nut-open') }
  if (!preview) visit()
  const reveal = () => { if (!box.hidden) return; box.hidden = false
    if (!reduced.matches) box.animate({ opacity: [0, 1], transform: ['translateY(-6px)', 'none'] }, { duration: 200, easing: 'ease-out' })
    const at = a.getBoundingClientRect(), bx = box.getBoundingClientRect()
    box.style.setProperty('--x', Math.max(14, at.left + at.width / 2 - bx.left) + 'px') }
  const show = (html, fin) => { if (!box.isConnected) return;
    reveal()
    const h0 = body.offsetHeight
    body.classList.remove('err')
    body.innerHTML = html
    fill({ dom: box })
    if (preview) {   // Check the rendered height before the grow animation starts.
      if (box._pin && ref == null && box.getBoundingClientRect().height >= innerHeight * .5) return shut(box, true)
      visit() }
    markIn(body, box._doc, box)
    if (!box._shown && !reduced.matches) { box._shown = true
      const h1 = body.offsetHeight                              // the first content grows out of the placeholder (the quote's glide); later streamed text just extends it
      if (h1 > h0) { body.style.overflow = 'hidden'
        glide(body, { height: [h0 + 'px', h1 + 'px'] }).addEventListener('finish', () => { body.style.overflow = '' }) } }
    if (fin) { const t = setInterval(() => { fill({ dom: box })
        if (!box.isConnected || !box.querySelector('.fig:not(.done)')) clearInterval(t) }, 300) } }       // the diagrams arrive later
  const fail = e => { if (e.name === 'AbortError' || !box.isConnected) return; reveal(); body.textContent = '⚠ ' + (e.message || e); body.classList.add('err') }
  let answer, saveButton, againButton, busy = false
  const actions = again => {
    if (!box._key) { if (again) box._actions = again; return }
    box._actions = () => {
      if (saveButton) return
      const row = actionRow(box)
      saveButton = actionButton(row, T`写入脚注`, async () => {
        saveButton.disabled = true; if (againButton) againButton.disabled = true
        try { await saveNote(box._key, ref, answer); saveButton.textContent = '✓ ' + T`已写入` }
        catch (e) { saveButton.disabled = false; saveButton.textContent = '⚠ ' + (e.message || e) }
        finally { if (againButton) againButton.disabled = false }
      }, { className: 'nut-save', disabled: busy || answer == null, title: '[^' + ref + ']: …' })
      if (again) againButton = actionButton(row, T`重新生成`, again, { disabled: busy }) } }
  const unwait = box._unwait = () => a.classList.remove('wait'), wait = () => a.classList.add('wait')                    // while the AI is asked the mark pulses
  function around() { const sib = k => { let e = blk[k]
      while (e?.classList?.contains('nut-box')) e = e[k];
      return e }, flat = e => (e?.textContent ?? '').replace(/\s+/g, ' ').trim()
    let mid = flat(blk); const w = a.dataset.ref ?? a.textContent, at = mid.indexOf(w)
    if (mid.length > 500) { const from = Math.max(0, at - 250); mid = (from ? '…' : '') + mid.slice(from, from + 500) + '…' }
    mid = mid.replace(w, '**' + w + '**')                                                                  // (the passage's own words, the term marked)
    return [flat(sib('previousElementSibling')).slice(-300), mid, flat(sib('nextElementSibling')).slice(0, 300)].filter(Boolean).map(l => '> ' + l).join('\n') }
  m.redraw()
  try { let md
    if (ref != null) { md = noteOf(doc, ref)
      if (md != null) { if (!defOf(ref).test(doc)) { answer = md; actions() } }
      else { if (!cfg.gen) throw new Error(T`AI 未配置 · 右键 TLDR`)
        const ask = async o => { const ctl = box._abort = new AbortController()
          busy = true; answer = undefined
          if (saveButton) { saveButton.disabled = true; saveButton.textContent = T`写入脚注` }
          if (againButton) againButton.disabled = true
          wait()      // no such footnote: ask the AI with the lines around the link
          try { answer = await cfg.gen(ref, doc, t => { unwait(); show(renderNow(t, true)) }, ctl.signal, { at: a, key: box._key, around: ctx, ...o })
            show(render(answer), true); if (a.dataset.ask) setMark(a, '!') }
          finally { busy = false; unwait(); if (saveButton) saveButton.disabled = answer == null; if (againButton) againButton.disabled = false } }
        const again = async () => { if (busy || !box.isConnected) return
          const extra = await cfg.hint?.(ref, box._extra ?? '', a); if (extra == null || busy || !box.isConnected) return
          box._extra = extra
          try { await ask({ fresh: true, extra }) } catch (x) { fail(x) } }
        const hint = Object.assign(document.createElement('small'), { className: 'nut-hint', textContent: box._key ? T`(右键操作)` : T`(右键重生成)` })
        a.append(hint)
        box._clean = () => hint.remove()
        actions(again)
        return await ask() } }
    else if (path) { const key = cfg.keyOf(unesc(path)), t = key && await cfg.load?.(key); if (t == null) throw new Error(path + ' ?')
      doc = box._doc = t
      box._key = key
      const c = Object.assign(document.createElement('code'), { className: 'doc', textContent: key + '.md' })
      c.dataset.doc = key
      from.append('from ', c)
      md = frag ? secOf(t, unesc(frag)) : whole(t) }
    else md = secOf(doc, unesc(frag))
    if (md == null) throw new Error('# ' + unesc(frag) + ' ?')
    if (ref == null) actionButton(actionRow(box), 'h', e => { if (a._box === box) closeAt(box, e.currentTarget) }, { className: 'nut-fold', title: T`折叠章节` })
    show(render(md), true) }
  catch (e) { if (box._pin) shut(box, true); else fail(e) } }

const
  va‍‍‍rs = 'init'
, seen = new Set()   // :visited — what was opened this session (a term or a target, wherever it is linked); in memory only
, boxes = new Set()
, folding = new Set()   // pending joins still need their heads updated when several links in one paragraph close together

const
  va‍‍‍‍rs = 'init-table'
// ---- Nutshell: a `.nut` link opens a `.nut-box` after the block it is in (a foreign node inside Mithril's trusted html: the chunk drops its boxes before its html changes, see Html / Quote).
// A box remembers its document (_doc) so a `[:词](#标题)` inside it means that document, and its id: a link whose target is already above it does not open (a loop), nor deeper than NUT_DEPTH.
, NUT_DEPTH = 4
// The mark on a bare `[:词]` (one with no `[^词]:` to open): ❓ = the AI will be asked, ❗ = its answer is already kept — never mistaken for an immediate one. md.js calls cfg.mark(dom, src) after every render
// (links in boxes: `show`). In the last paragraph (or the list ending it, every item) of each reply in the chat such a link is a quick reply instead (HOOK; the same selector styles it in pyexpander.css): a click sends its text as the reader's message.
, HOOK = '.chat .doc>.msg.a.end .md-chunk:last-child>:is(p:nth-last-child(1 of :not(.footnotes)), :is(ul,ol):nth-last-child(1 of :not(.footnotes))) a.nut[data-ask]'

cfg.mark = (dom, src) => markIn(dom, src)
cfg.peek = peek
cfg.expand = nutOpen
cfg.nutContext = nutContext

let
  va‍‍‍‍‍rs = 'initial'
// Batch controls. The header acts on the whole document; h acts on visible links and section footers
// in the pane with focus, then the one under the pointer, falling back to the document.
, auto = false   // batch clicks must neither ask the AI nor pin a hover preview

// The box alone is inside. Even blank space gets pointerup (a scroll gets pointercancel); capture before another control handles the tap.
// The original word and its recap close on click themselves, preserving their position via closeAt.
for (const type of ['pointerup', 'click']) addEventListener(type, e => {
  if (!ui.finger(e)) return
  for (const b of boxes) {
    if (!b._dismissUntil || e.timeStamp > b._dismissUntil || !b.isConnected || b.contains(e.target)) continue
    if (b._link.contains(e.target) || (b._rest?.contains(e.target) && e.target.closest('.nut-recap .nut-lnk.open'))) continue
    shut(b); m.redraw() }
}, true)

addEventListener('keydown', e => { if (e.key !== 'h' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable]')) return
  if (nutSweep(true)) e.preventDefault() })
