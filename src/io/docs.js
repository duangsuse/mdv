// The documents' text and what is searched in it: fetched once and cached (never touched again), a plain object `docs` for everything that reads or changes the document set.
// The set changes only here (and in app.load for a whole new index): the drawer (app.idx), the text cache and `ids` stay in step. The chat reaches it as `reader` (kit.js).
import { sh } from './sh.js'
import { WORK, catOf, titleOf, unesc } from '../util.js'
import { app, root, hashDoc, overlay, merge, T } from '../store.js'

const
  va‍rs = 'fn'
// Markdown sources: fetched once, cached; `#id:N` index so `#q:N` tags can open that doc.
, pathOf = k => root + k + '.md'
, pull = k => sh.cat(pathOf(k)).catch(() => null)   // null: not there (yet) — never cached, see load

, idOf = (k, t) => { for (const [n, v] of Object.entries(ids)) if (v === k) delete ids[n]       // each doc's leading "#id:N" → ids[N] = key
  const id = /^#id:(\d+)/.exec(t ?? '')?.[1]; if (id) ids[id] = k }

, put = (k, t) => { cache.set(k, t); idOf(k, t); refs = null; m.redraw() }   // a document's text changed (written by the chat's tools, or reverted)
// The document set changes only here (and in app.load for a whole new index): the drawer, the text cache and `ids` stay in step.
, addCat = c => { if (!(c in app.idx)) { app.idx = { ...app.idx, [c]: [] }; m.redraw() } }

, addDoc = (k, t) => { const c = catOf(k), list = app.idx[c] || []; put(k, t)
  if (!list.includes(titleOf(k))) app.idx = { ...app.idx, [c]: [...list, titleOf(k)] } }

, forgetText = k => { cache.delete(k); lower.delete(k); nuts.delete(k); idOf(k, null); refs = null }

, removeDoc = k => { const c = catOf(k), list = (app.idx[c] || []).filter(t => t !== titleOf(k)), idx = { ...app.idx, [c]: list }
  if (!list.length && !WORK.test(c)) delete idx[c]               // a category left empty goes (a work folder made by mkdir stays, empty)
  forgetText(k); app.load(idx) }

, dropCats = cs => { const idx = { ...app.idx }
  for (const c of cs) { for (const t of idx[c] || []) forgetText(c + '/' + t); delete idx[c] }
  app.load(idx) }

, rescan = async () => { const extra = await overlay(); if (!extra) return       // the folder became readable later (permission granted after a reload)
  const want = hashDoc()                                    // read before load() rewrites the #hash
  app.load(merge(app.idx, extra))
  if (want && want !== app.left && app.docs.includes(want)) app.show(want)   // the doc the URL asked for was in the folder: open it now
  const keys = Object.entries(extra).flatMap(([c, fs]) => fs.map(f => c + '/' + f)); let i = 0
  for (let w = 0; w < 6; w++) (async () => { for (let k, t; (k = keys[i++]);) if ((t = await pull(k)) != null) put(k, t) })() }   // 6 at a time, as scan does

, peek = k => cache.get(k)   // what is loaded, without asking for more

// a failed fetch is forgotten after docs.retryMs (kit.js: inf.timing.RETRY_MS; docs.js sits below it), and the next draw asks again
, load = k => loading.get(k) ?? (loading.set(k, pull(k).then(t => { loading.delete(k)
  if (t == null && cache.get(k) == null) setTimeout(() => { if (cache.get(k) == null) cache.delete(k); m.redraw() }, docs.retryMs)
  else if (cache.get(k) == null) { cache.set(k, t); idOf(k, t); refs = null } return cache.get(k) })), loading.get(k))

, text = k => {                    // string once loaded, null while loading
  if (!cache.has(k)) { cache.set(k, null); load(k).then(() => m.redraw()) }
  return cache.get(k) }

, scan = async (keys) => {            // 6 workers: load every source, filling `ids`
  let i = 0
  await Promise.all(Array.from({ length: 6 }, async () => { for (let k; (k = keys[i++]);) cache.get(k) ?? await load(k) }))
  refs = null; m.redraw() }

, lo = k => { const s = text(k); if (!s) return ''
  let e = lower.get(k); if (e?.src !== s) lower.set(k, e = { src: s, low: s.toLowerCase() }); return e.low }

, dtOf = k => /(?:^|\s)#dt:(\d{8})\b/.exec((text(k) || '').split('\n', 1)[0])?.[1]   // the first line may carry #dt:20261201 (updated that day) next to #id / #q / #img
, day = d => d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6)

, lines = t => { let f = false                                         // a text's lines outside code fences
  return t.split('\n').filter(l => { if (/^\s*(```|~~~)/.test(l)) f = !f; return !f }) }

// A document named the way a link names it: `分类/文.md`, `doc/分类/文.md`, or `文.md` when that title is unique; undefined when it is none. Built once per document set (app.idx is replaced, never changed in place).
, resolver = () => { if (named?.idx === app.idx) return named.of
  const known = new Set(app.docs), titles = new Map()
  for (const k of known) titles.set(titleOf(k), titles.has(titleOf(k)) ? null : k)   // null: two documents share the title
  named = { idx: app.idx, of: t => { let k = t.trim().replace(/^\/+/, '').replace(/\.md$/, ''); if (k.startsWith(root)) k = k.slice(root.length)
    return known.has(k) ? k : titles.get(k) ?? undefined } }
  return named.of }

, keyOf = t => resolver()(t)

// The Nutshell links of a text, outside code: [[path, heading]] of `[:词](路径#标题)` (path '' = the text itself); parsed once per text
, nutsOf = (k, t) => { let e = nuts.get(k)
  if (e?.src !== t) nuts.set(k, e = { src: t, list: t.includes('[:') ? [...lines(t).join('\n').replace(/`[^`\n]*`/g, '').matchAll(NUT)].map(x => [unesc(x[1]), x[2] == null ? '' : unesc(x[2])]) : [] })
  return e.list }

// Who points at a document: `#q:ID`, and a Nutshell link into it (a link to a heading of its own text counts). Per document: [{ k: who points, kind, secs: the headings its Nutshell links open }], best kind first.
, xrefs = () => { if (refs?.idx === app.idx) return refs      // (a new document set changes what a link names)
  const key = resolver(), found = new Map()
  const add = (to, from, kind, sec) => { const by = found.get(to) ?? found.set(to, new Map()).get(to), x = by.get(from)
    if (!x) by.set(from, { k: from, kind, secs: sec ? [sec] : [] })
    else { x.kind = Math.min(x.kind, kind); if (sec && !x.secs.includes(sec)) x.secs.push(sec) } }
  for (const [from, t] of cache) { if (!t) continue
    for (const [, id] of t.matchAll(/#q:(\d+)/g)) { const to = ids[id]; if (to && to !== from) add(to, from, QUOTE) }
    for (const [path, frag] of nutsOf(from, t)) { const to = path ? key(path) : from
      if (to) add(to, from, to === from ? NUT_HERE : NUT_ELSE, frag) } }
  refs = new Map([...found].map(([to, by]) => [to, [...by.values()].sort((a, b) => a.kind - b.kind)])); refs.idx = app.idx
  return refs }

, headsOf = k => { const out = []                                       // a document's heading texts (outside code fences), in order
  for (const l of lines(text(k) || '')) { const h = /^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(l)
    if (h?.[1]) out.push(h[1]) }
  return out }

// what points at k: its own text first, then #q:, then other documents' links (read only; k itself is there when its own links lead to it) · the same without k · one entry as a line, "标题 #节 #节 +2" (name(who, isK): how a document is called)
, quotes = k => xrefs().get(k) ?? []
, quotedBy = k => quotes(k).filter(x => x.k !== k).map(x => x.k)
, quoter = (x, k, name = (a, self) => self ? T`本文` : titleOf(a)) => name(x.k, x.k === k) + x.secs.slice(0, 3).map(s => ' #' + s).join('') + (x.secs.length > 3 ? ' +' + (x.secs.length - 3) : '')

// What Ctrl K shows for a query, for the search box and the chat's grep alike: "##" + a partial name lists categories {cat, n (how many docs), what ('pinned' | 'quoted' | 'updated' for the pseudo ones)}, ##dt, ##pin, ##xref in that order; anything else is hits (capped; `more` = how many were cut)
, lookup = q => { const typing = /^##([^\s:]*)(:\S*)?$/.exec(q)               // (a ##dt:mask is still typing the name)
  if (typing) return { cats: [DT, SEC, ...app.pins.length ? [PIN] : [], XREF, ...Object.keys(app.idx)].filter(c => c.toLowerCase().includes(typing[1].toLowerCase()))
    .map(cat => cat === PIN ? { cat, n: app.pins.length, what: 'pinned' } : cat === XREF ? { cat, what: 'quoted' } : cat === DT ? { cat, what: 'updated' } : cat === SEC ? { cat, what: 'sections' } : { cat, n: app.idx[cat].length }) }
  const all = search(q), cap = q.startsWith('#') ? 40 : 12; return { hits: all.slice(0, cap), more: Math.max(0, all.length - cap) } }

, search = q => {                  // all terms must appear (title or body); title matches first
  const cat = /^##([^\s:]*)(?::(\S*))?\s*/.exec(q), name = cat?.[1].toLowerCase(), xref = name === XREF, dt = name === DT, sec = name === SEC, titleOnly = !cat && /^#(\s|$)/.test(q)    // "##分类 词…" = text inside that category · "##pin 词…" = inside the pinned docs · "# 词" (with a space) = titles only · "#词" is plain text
  const pool = !cat || sec ? app.docs : name === PIN ? app.pins.filter(k => app.docs.includes(k))   // pins that exist, in pin order
    : xref ? app.docs.filter(k => quotes(k).length).sort((a, b) => quotes(a)[0].kind - quotes(b)[0].kind || quotes(b).length - quotes(a).length)   // its own text first, then #q:, then other documents; most quoted first within each
    : dt ? app.docs.filter(k => dtOf(k) && [...(cat[2] || '').toUpperCase()].every((c, i) => c === 'X' || c === '?' || c === dtOf(k)[i])).sort((a, b) => dtOf(b).localeCompare(dtOf(a)))   // ##dt:2026XXXX = a mask (X / ? = any digit; shorter = a prefix), newest first
    : app.docs.filter(k => catOf(k).toLowerCase().includes(cat[1].toLowerCase()))
  const terms = q.slice(cat ? cat[0].length : titleOnly ? 1 : 0).toLowerCase().split(/\s+/).filter(Boolean)
  const who = k => { const by = quotes(k); return '← ' + by.length + ' · ' + by.map(x => quoter(x, k)).join(' · ') }      // ##xref: how many point at it, and who (with the sections a Nutshell link opens)
  if (sec) return terms.length ? pool.flatMap(k => { const hs = headsOf(k).filter(h => terms.every(w => h.toLowerCase().includes(w)))
    return hs.length ? [{ k, heads: hs, snip: hs.map(h => '#' + h).join(' · ') }] : [] }) : []   // ##sec 词: the headings with it
  if (!terms.length) return cat || titleOnly ? pool.map(k => ({ k, title: true, snip: xref ? who(k) : dt ? day(dtOf(k)) : '' })) : []
  const hits = pool.flatMap(k => {
    const t = titleOf(k).toLowerCase(), b = titleOnly ? '' : lo(k), by = xref ? quotes(k).map(x => titleOf(x.k) + ' ' + x.secs.join(' ')).join('\n').toLowerCase() : ''   // reverse lookup: a term can also name a quoting doc or a section it opens
    if (!terms.every(w => t.includes(w) || b.includes(w) || by.includes(w))) return []
    const w = terms.find(w => b.includes(w)), i = w ? b.indexOf(w) : -1
    return [{ k, w, title: terms.every(w => t.includes(w)),
      snip: xref && i < 0 ? who(k) : dt && i < 0 ? day(dtOf(k)) : i < 0 ? '' : text(k).slice(Math.max(0, i - 20), i + 70).replace(/\s+/g, ' ') }] })
  return xref || dt ? hits : hits.sort((a, b) => b.title - a.title) }

const
  va‍‍rs = 'init'
, cache = new Map()
, loading = new Map()   // one fetch per document, however many ask; a text put meanwhile (the chat wrote it) wins over the fetched one
// Full-text search needs no backend: every source is already in `cache` (scan above), so just filter it.
// Lower-cased copies are built lazily, on the first query (and rebuilt if a source changes).
, lower = new Map()
, nuts = new Map()   // document → its Nutshell links (nutsOf)

const
  va‍‍‍rs = 'init-table'
, ids = {}
, PIN = 'pin'
, XREF = 'xref'
, DT = 'dt'
, SEC = 'sec'   // the query language's pseudo-categories (private: callers get them as lookup's `what`) — ##sec: the docs whose headings (the sections `[:词](分类/文.md#标题)` can open) match, with those headings · ##pin: the pinned docs · ##xref: the docs other docs quote (#q:ID or a Nutshell link), with who quotes them · ##dt: the docs with an update time, newest first (##dt:2026XXXX: only those matching the mask)
, NUT_HERE = 0
, QUOTE = 1
, NUT_ELSE = 2   // a quoting document's kind, ##xref's order: a Nutshell link into its own text · #q:ID · a Nutshell link into another document
, NUT = /\[:(?!:)[ \t]*[^\]\n]+\]\((?!\))([^()#\n]*)(?:#((?:[^()\n]|\([^()\n]*\))*))?\)/g   // `[:词](路径#标题)` → path, heading (`[::词]` is an embed, no link; `()` is no link either)

let
  va‍‍‍‍rs = 'initial'
, refs = null   // Map<quoted key, quoting entries> (+ .idx: the document set it was read for), rebuilt lazily after any source changed (put / scan / removal)
, named = null   // resolver's answer for the current app.idx

export const
  va‍‍‍‍‍rs = 'init-table'
, docs = { retryMs: 0, ids, text, peek, load, put, addDoc, addCat, removeDoc, dropCats, rescan, scan, search, lookup, quotes, quotedBy, quoter, keyOf, dtOf }
