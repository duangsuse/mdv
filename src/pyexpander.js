// Nutshell (ncase.me/nutshell) for the reader: a `.nut` link (md.js writes it for `[:词](…)` / `[:词]`) opens a `.nut-box` under the block it is in — a section of a document, a footnote, or the AI's
// answer to the link text; boxes nest. md.js only parses; it hands the click over through cfg.expand. The other expanders (a runnable python block, goal-pyassist.md) belong here too.
import { cfg, fill, render, renderNow, reduced, glide } from './md.js'

// ---- Nutshell: a `.nut` link opens a `.nut-box` after the block it is in (a foreign node inside Mithril's trusted html: the chunk drops its boxes before its html changes, see Html / Quote).
// A box remembers its document (_doc) so a `[:词](#标题)` inside it means that document, and its id: a link whose target is already above it does not open (a loop), nor deeper than NUT_DEPTH.
const NUT_DEPTH = 4, boxes = new Set()
export const nutCount = () => { for (const b of boxes) if (!b.isConnected) boxes.delete(b); return boxes.size }
// Closing: a box shrinks with the quote's own glide (height and its padding / margin / border to nothing) while it flies off to the right, and is removed at the end. Opening: a short fade-in, then the content grows out of the placeholder.
const squish = b => { if (reduced.matches) return null
  const c = getComputedStyle(b), ks = ['height', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth', 'marginTop', 'marginBottom']
  b.style.overflow = 'hidden'
  const a = glide(b, [{ ...Object.fromEntries(ks.map(k => [k, c[k]])), opacity: 1, transform: 'none' }, { ...Object.fromEntries(ks.map(k => [k, '0px'])), opacity: 0, transform: 'translateX(45%)' }], { fill: 'forwards' })   // forwards: until it is removed it stays gone, not back at full size
  a.addEventListener('finish', () => { b.style.overflow = '' }); return a }
const fly = b => { boxes.delete(b); b._abort?.abort(); const a = squish(b); a ? a.addEventListener('finish', () => b.remove()) : b.remove() }
export const nutClose = () => { for (const b of [...boxes]) fly(b); document.querySelectorAll('a.nut.open').forEach(a => a.classList.remove('open')); m.redraw() }
const norm = t => t.replace(/[*_`#\s]+/g, ' ').trim().toLowerCase()
const secOf = (src, title) => { const L = src.split('\n'); let lv = 0, a = -1, fenced = false     // the lines under the heading `title`, up to the next heading of its level or above
  for (let i = 0; i < L.length; i++) { if (/^\s*(```|~~~)/.test(L[i])) fenced = !fenced; if (fenced) continue
    const h = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(L[i]); if (!h) continue
    if (a < 0) { if (norm(h[2]) === norm(title)) { a = i + 1; lv = h[1].length } } else if (h[1].length <= lv) return L.slice(a, i).join('\n') }
  return a < 0 ? null : L.slice(a).join('\n') }
const whole = t => t.replace(/^\s*#(?!#)[^\n]*\n/, '')                                                  // a whole document: without its H1 (the filename is the title)
const noteOf = (src, label) => { const x = new RegExp('^\\[\\^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\]:[ \\t]*([^\\n]*(?:\\n(?: {2,}|\\t)[^\\n]*)*)', 'm').exec(src)
  return x && x[1].replace(/\n(?: {1,4}|\t)/g, '\n') }
const unesc = t => { try { return decodeURIComponent(t) } catch { return t } }
async function nutOpen(a, src) {
  if (a._box?.isConnected) { fly(a._box); a._box = null; a.classList.remove('open'); return m.redraw() }
  const up = a.closest('.nut-box'), chain = []; for (let b = up; b; b = b.parentElement?.closest('.nut-box')) chain.push(b.dataset.id)
  const ref = a.dataset.ref, [path, frag = ''] = (a.dataset.nut ?? '').split(/#(.*)/s), id = ref != null ? '^' + ref : path + '#' + frag
  if (chain.length >= NUT_DEPTH || chain.includes(id)) return
  const host = a.closest('.md-chunk,.nut-body,.q-body'); if (!host) return
  let blk = a; while (blk.parentElement !== host) blk = blk.parentElement
  const box = document.createElement('div'), from = document.createElement('div'), body = document.createElement('div')
  box.className = 'nut-box'; box.dataset.id = id; from.className = 'nut-from'; body.className = 'nut-body'; body.textContent = ':..❓'; box.append(from, body)
  let doc = up ? up._doc : src; box._doc = doc
  blk.after(box); boxes.add(box); a._box = box; a.classList.add('open'); host.closest('.tgq')?.classList.add('nut-open')
  if (!reduced.matches) box.animate({ opacity: [0, 1], transform: ['translateY(-6px)', 'none'] }, { duration: 200, easing: 'ease-out' })
  const at = a.getBoundingClientRect(), bx = box.getBoundingClientRect(); box.style.setProperty('--x', Math.max(14, at.left + at.width / 2 - bx.left) + 'px')
  const show = (html, fin) => { if (!box.isConnected) return; const h0 = body.offsetHeight; body.innerHTML = html; fill({ dom: box })
    if (!box._shown && !reduced.matches) { box._shown = true; const h1 = body.offsetHeight                              // the first content grows out of the placeholder (the quote's glide); later streamed text just extends it
      if (h1 > h0) { body.style.overflow = 'hidden'; glide(body, { height: [h0 + 'px', h1 + 'px'] }).addEventListener('finish', () => { body.style.overflow = '' }) } }
    if (fin) { const t = setInterval(() => { fill({ dom: box }); if (!box.isConnected || !box.querySelector('.fig:not(.done)')) clearInterval(t) }, 300) } }       // the diagrams arrive later
  m.redraw()
  try { let md
    if (ref != null) { md = noteOf(doc, ref)
      if (md == null) { if (!cfg.gen) throw new Error('AI 未配置 · 右键 TLDR'.T)
        const ctl = box._abort = new AbortController(); md = await cfg.gen(ref, doc, t => show(renderNow(t, true)), ctl.signal) } }       // no such footnote: the reader's prompt, answered (and remembered) by the AI
    else if (path) { const key = cfg.keyOf(unesc(path)), t = key && await cfg.load?.(key); if (t == null) throw new Error(path + ' ?')
      doc = box._doc = t; const c = Object.assign(document.createElement('code'), { className: 'doc', textContent: key + '.md' }); c.dataset.doc = key; from.append('from ', c)
      md = frag ? secOf(t, unesc(frag)) : whole(t) }
    else md = secOf(doc, unesc(frag))
    if (md == null) throw new Error('# ' + unesc(frag) + ' ?')
    show(render(md), true) }
  catch (e) { if (e.name !== 'AbortError') { body.textContent = '⚠ ' + (e.message || e); body.classList.add('err') } } }

cfg.expand = nutOpen
