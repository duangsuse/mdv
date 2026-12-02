// The agent's tools: one row each, everything about a tool in one place — the schema the model sees, who may use it, how the log shows it, what it does.
// chat.js hands the table to pi's loop through agentTools(); a run returns the text for the model and refuses by throwing (pi turns that into an error result).
// Paths are relative to the docs root and at most 分类/文.md deep. A row:
//   args   — "name other? count?:integer list[]": a required string, unless `?` (optional) · `:type` · `[]` (array of strings) — see schema()
//   write  — needs the opened folder (a read-only session does not get it)
//   at     — what `path` names: 'doc' (分类/文.md) · 'dir' (one new work folder) · 'cat' ("" or 分类/) — checked once, in agentTools()
//   open   — its block starts expanded in the log · detail(a) — what the expanded block shows besides the result
//   run(a, c) — a: the arguments (pi has validated them against args) · c: { p (path segments), key (分类/文), file, ask() (the reader's yes / no), signal }
import { inf, reader, WORK } from './kit.js'
import { sh } from './sh.js'
import { record, forget } from './changes.js'
import { setNutWords } from './pyexpander.js'

const schema = (spec, desc = {}) => { const properties = {}, required = []
  for (const w of spec.split(' ')) { const [, k, arr, opt, type = 'string'] = /^(\w+)(\[\])?(\?)?(?::(\w+))?$/.exec(w)
    properties[k] = { ...arr ? { type: 'array', items: { type } } : { type }, ...desc[k] && { description: desc[k] } }; if (!opt) required.push(k) }
  return { type: 'object', properties, ...required.length && { required } } }
const seg = (path, at) => { const p = String(path ?? '').trim().replace(/^\/+/, '').split('/').filter(Boolean)
  if (p.some(x => x === '..' || x === '.')) throw new Error('bad path')
  if (at === 'dir') { if (p.length !== 1 || !WORK.test(p[0]) || /^prefix\./i.test(p[0])) throw new Error('mkdir /name: one level; use a real prefix like en.PNP / short.PNP, my.目录, or tmp'); return p }
  if (at === 'cat') { if (p.length > 1) throw new Error('ls: omit path to list categories, or pass "分类/"'); return p }
  if (p.length !== 2) throw new Error('path must be 分类/文.md (the app has no deeper documents)')
  if (!/\.md$/.test(p[1])) p[1] += '.md'; return p }
const keyOf = p => p.join('/').replace(/\.md$/, '')

export const made = new Set()                                                   // files this session created or already got approval for: write / edit on them need none
const refuse = () => { throw new Error('refused by the reader') }
const register = (p, content) => reader.addDoc(keyOf(p), content)               // a new document joins the drawer (index.json is not touched)
// finish-dirs: en.PNP → <root minus />-en/PNP/ (a docs root of its own, so it is a doc* folder the setup dialog offers); tmp is deleted
// my.目录 → 目录/ in this same root (only the prefix goes)
const aim = d => { if (d.toLowerCase() === 'tmp') return { del: true }; const [prefix, ...rest] = d.split('.'), cat = rest.join('.')
  return prefix.toLowerCase() === 'my' ? { here: true, cat } : { root: reader.root.replace(/\/$/, '') + '-' + prefix + '/', cat } }
const dirsOf = a => [].concat(a.dirs ?? []).map(d => String(d).replace(/^\/+|\/+$/g, '')).filter((d, i, l) => d && l.indexOf(d) === i)
export const labelOf = a => a.path ?? a.pattern ?? (a.paths ? [].concat(a.paths) : dirsOf(a)).join(' ')   // the one line a block shows beside the tool's name

const finishDirs = async (a, c) => { const dirs = dirsOf(a); if (!dirs.length) throw new Error('finish-dirs: dirs is empty')
  for (const d of dirs) { if (!WORK.test(d)) throw new Error(`${d}: only prefix.分类 and tmp can be finished`); if (!(d in reader.cats)) throw new Error('no such folder: ' + d) }
  const plan = [], root = reader.root, indexes = new Map()                          // indexes: each target root's index.json, read (and parsed) once — a bad one fails now, before anything moves
  const indexOf = async r => { if (!indexes.has(r)) { const t = (await sh.read(r + 'index.json', false)).text
      try { indexes.set(r, t == null ? { ...reader.site } : JSON.parse(t)) } catch { throw new Error(`${r}index.json is not valid JSON`) } }   // a new root carries the site settings along
    return indexes.get(r) }
  for (const d of dirs) { const to = aim(d), files = (await sh.ls(root + d + '/', false)).filter(x => x.endsWith('.md')).map(x => x.slice(0, -3))
    if (to.here && (to.cat in reader.cats || (await sh.ls(root + to.cat + '/', false)).length)) throw new Error(`${to.cat}/ already exists`)
    if (!to.del && !to.here) { await indexOf(to.root); for (const f of files) if ((await sh.read(to.root + to.cat + '/' + f + '.md', false)).text != null) throw new Error(`${to.root}${to.cat}/${f}.md already exists`) }   // nothing moves if anything would be overwritten
    plan.push({ d, to, files }) }
  if (!await c.ask()) refuse()
  const said = []; let failed = null
  const gone = d => { reader.dropCats([d]); forget([d]); for (const f of [...made]) if (f.startsWith(root + d + '/')) made.delete(f) }
  for (const { d, to, files } of plan) {                                           // one folder at a time: disk, then the reader's memory of it, so a failure leaves both in step
    const order = reader.cats[d] || [], landed = []
    try {
      if (to.del) { await sh.rm(root + d, true); said.push(`deleted ${d}/ (${files.length} docs)`) }
      else if (to.here) { await sh.mv(root + d, root + to.cat); said.push(`${d}/ → ${to.cat}/ (${files.length} docs)`)
        for (const f of [...new Set([...order.filter(t => files.includes(t)), ...files])]) landed.push([f, await sh.cat(root + to.cat + '/' + f + '.md')]) }
      else { await sh.mv(root + d, to.root + to.cat)
        const j = await indexOf(to.root); j[to.cat] = [...new Set([...(j[to.cat] || []), ...order.filter(t => files.includes(t)), ...files])]
        await sh.set(to.root + 'index.json', JSON.stringify(j, null, 1)); said.push(`${d}/ → ${to.root}${to.cat}/ (${files.length} docs)`) } }
    catch (e) { failed = `${d}: ${e.message}`; if (!(await sh.ls(root + d + '/', false)).length && !to.del) gone(d); break }   // (a folder already moved away but not yet indexed is gone from disk: the drawer drops it too)
    gone(d)
    if (to.here) { reader.addCat(to.cat); for (const [f, t] of landed) reader.addDoc(to.cat + '/' + f, t ?? '') } }
  const text = said.join('\n') + (plan.some(x => x.to.root) && !failed ? '\nnew docs roots can be chosen in the setup dialog (right-click TLDR, or >>set)' : '')
  if (failed) throw new Error((text ? text + '\n' : '') + 'stopped at ' + failed + (said.length ? ' (the folders above were finished, the rest untouched)' : ''))
  return text }

// read: whole lines from `offset` (1-based) while they fit `limit` lines and inf.MAX_READ chars; when it stops short, the note says where to go on
const slice = (x, offset, limit) => { const lines = x.split('\n'), total = lines.length, start = Math.max(1, Math.floor(+offset) || 1), max = Math.floor(+limit) > 0 ? Math.floor(+limit) : Infinity
  if (start > total) throw new Error(`offset ${start} is past the end: ${total} lines`)
  let end = start - 1, got = 0
  while (end < total && end - start + 1 < max && (end < start || got + lines[end].length + 1 <= inf.MAX_READ)) got += lines[end++].length + 1
  const text = lines.slice(start - 1, end).join('\n').slice(0, inf.MAX_READ)
  if (end === start && lines[start - 1].length > inf.MAX_READ) return text + `\n[truncated: line ${start} has ${lines[start - 1].length} chars, only the first ${inf.MAX_READ} are shown]`
  return end >= total ? text : text + `\n[truncated: lines ${start}-${end} of ${total} (${text.length}/${x.length} chars); call read with offset=${end + 1} to continue]` }

export const TOOLS = [
  { name: 'ls', args: 'path?', desc: { path: 'Omit to list categories, or pass "分类/"' }, at: 'cat',
    description: 'List all categories (omit path) or documents in one category (e.g. "分类/").',
    run: (a, c) => { if (c.p[0] && !(c.p[0] in reader.cats)) throw new Error('no such category: ' + c.p[0])
      return (c.p[0] ? reader.cats[c.p[0]].map(t => t + '.md') : Object.keys(reader.cats).map(k => k + '/')).join('\n') || '(empty)' } },   // the drawer's own index: what the reader sees
  { name: 'grep', args: 'pattern', desc: { pattern: 'Space-separated keywords (not regex), or prefix #, ##分类, ##pin, ##xref, ##dt[:mask], ##' }, open: true,
    description: 'Keyword search (not regex; space-separated words all match title/body). Prefixes: "# words" (titles only), "##分类 words" (in category), "##pin words" (pinned), "##sec words" (heading names: lists 分类/文.md#标题), "##xref words" (quoted docs), "##dt" or "##dt:2026XXXX" (docs with #dt:YYYYMMDD, newest first; X = any digit), "##" (list categories).',
    run: a => {                                                                    // the Ctrl K box, same lookup and same facts per hit
      let q = a.pattern.trimStart(); const { lookup, quotedBy } = reader
      if (/^##\S+$/.test(q) && lookup(q).cats.some(x => x.cat.toLowerCase() === q.slice(2).split(':')[0].toLowerCase())) q += ' '   // "##pin" alone: that folder's documents
      const r = lookup(q)
      if (r.cats) return r.cats.map(x => '##' + x.cat + ' · ' + (x.what === 'pinned' ? x.n + ' pinned' : x.what === 'quoted' ? 'documents quoted by others' : x.what === 'updated' ? 'documents with an update time (#dt:YYYYMMDD)' : x.what === 'sections' ? 'heading names (##sec words → 分类/文.md#标题, for [:词](…) links)' : x.n + ' docs')).join('\n') || 'no matches'
      if (/^##sec\b/i.test(q)) return r.hits.flatMap(h => h.heads.map(x => h.k + '.md#' + x)).slice(0, 60).join('\n') || 'no matches'    // the sections a [:词](分类/文.md#标题) can open
      const xref = /^##xref\b/i.test(q)
      const flags = k => [k === reader.left && 'open', reader.pins.includes(k) && 'pinned', reader.progress(k) > 1 && 'read ' + reader.progress(k) + '%', quotedBy(k).length && 'quoted by ' + quotedBy(k).length, reader.dtOf(k) && 'updated ' + reader.dtOf(k)].filter(Boolean)
      const snipOf = h => xref && !h.w ? '← ' + quotedBy(h.k).length + ' · ' + quotedBy(h.k).join(' · ') : h.snip
      return r.hits.map(h => h.k + '.md' + (flags(h.k).length ? ' [' + flags(h.k).join(', ') + ']' : '') + (snipOf(h) ? ': ' + snipOf(h) : '')).concat(r.more ? `… ${r.more} more` : []).join('\n') || 'no matches' } },
  { name: 'read', args: 'path offset?:integer limit?:integer', desc: { path: '分类/文.md', offset: '1-based start line', limit: 'Max lines (e.g. 1 for header tags)' }, at: 'doc',
    description: `Read a document (分类/文.md) not already in # DOC. Returns up to ${inf.MAX_READ} chars; use offset (1-based line) and limit (max lines) for partial reads.`,
    run: async (a, c) => { const x = await sh.cat(c.file); if (x == null) throw new Error('not found: ' + c.p.join('/')); return slice(x, a.offset, a.limit) } },
  { name: 'viewer', args: 'paths[]', desc: { paths: '1–5 document paths ["分类/文.md", …]' },
    description: 'Open up to 5 documents (["分类/文.md", …]) in the reader (first in left pane, rest in recent bar).',
    run: a => { const keys = [...new Set(a.paths.map(x => keyOf(seg(x, 'doc'))))].slice(0, 5)
      if (!keys.length) throw new Error('viewer: paths is empty')
      const miss = keys.filter(k => !reader.docs.includes(k)); if (miss.length) throw new Error('no such document: ' + miss.join(', '))
      reader.openMany(keys); return 'opened ' + keys.join(', ') } },
  { name: 'write', args: 'path content', desc: { path: '分类/文.md', content: 'Markdown body (omit H1 title; filename is the title)' }, at: 'doc', write: true,
    detail: (a, ask) => { const p = a.path ? String(a.path).trim().replace(/^\/+/, '').split('/').filter(Boolean) : [], old = ask && p.length === 2 ? reader.peek(keyOf(p)) : null
      return (typeof old === 'string' ? `[overwrite ${old.length} → ${String(a.content ?? '').length} chars]\n` : '') + (a.content ?? '') },
    description: 'Write one document (分类/文.md); omit H1 title (filename is the title). Category must exist (use mkdir for work folders). Pinned docs are read-only; overwriting an existing doc, or writing outside work folders (<tag>.<分类>, my.<目录>, tmp), requires reader approval.',
    run: async (a, c) => { const cat = c.p[0]
      if (!(cat in reader.cats)) throw new Error(`no such category: ${cat} — mkdir /name first (e.g. en.PNP, short.PNP, or tmp)`)
      const before = await sh.read(c.file)                                         // a new file (or one made this session) is written freely; overwriting an older one asks
      if (!made.has(c.file) && (before.text != null || !WORK.test(cat)) && !await c.ask()) refuse()   // asks to overwrite, and to add to a real category (the work folders are free)
      await sh.set(c.file, a.content); record(c.file, c.key, before, a.content); made.add(c.file); register(c.p, a.content); return `wrote ${a.content.length} chars to ${c.p.join('/')}` } },
  { name: 'edit', args: 'path oldText newText line?:integer', desc: { path: '分类/文.md', oldText: 'Exact text to replace (no "N| " prefix)', newText: 'Replacement text (no "N| " prefix)', line: 'Optional 1-based line number to disambiguate repeated oldText (e.g. 1)' }, at: 'doc', write: true,
    detail: a => (a.line ? `L${a.line}\n` : '') + `- ${a.oldText}\n+ ${a.newText}`,
    description: 'Replace one exact occurrence of oldText with newText in a document (分类/文.md). Never include "N| " line-number prefixes. Optional line (1-based) disambiguates repeated oldText (e.g. line=1). Pinned docs are read-only; requires reader approval.',
    run: async (a, c) => { const before = await sh.read(c.file); if (before.text == null) throw new Error('not found: ' + c.p.join('/'))
      const count = x => x ? before.text.split(x).length - 1 : 0, crlf = x => x.replace(/\r?\n/g, '\r\n')
      let [from, to] = [a.oldText, a.newText], n = count(from), at = -1
      if (!n && before.text.includes('\r\n')) { const cf = crlf(from); if (count(cf)) { from = cf; to = crlf(to); n = count(from) } }     // a CRLF file: the model wrote plain \n
      if (n > 1 && Math.floor(+a.line) >= 1) {
        const lines = before.text.split('\n'), ln = Math.floor(+a.line)
        if (ln > lines.length) throw new Error(`line ${ln} is past the end: ${lines.length} lines`)
        const off = lines.slice(0, ln - 1).reduce((s, l) => s + l.length + 1, 0), end = off + lines[ln - 1].length
        const i = before.text.indexOf(from, off), j = i >= 0 ? before.text.indexOf(from, i + 1) : -1
        if (i >= off && i <= end && (j < 0 || j > end)) { at = i; n = 1 } }
      if (n !== 1) throw new Error(`oldText must match exactly once, it matches ${n} times` + (n > 1 ? (a.line ? ` (none of them starts on line ${a.line}: check the line, or add context)` : ' (pass line or more context)') : ''))
      if (!made.has(c.file) && !await c.ask()) refuse()
      const next = at >= 0 ? before.text.slice(0, at) + to + before.text.slice(at + from.length) : before.text.replace(from, () => to)
      await sh.set(c.file, next); record(c.file, c.key, before, next); made.add(c.file); register(c.p, next); return 'edited ' + c.p.join('/') } },
  { name: 'set-nutwords-grep', args: 'pattern?', desc: { pattern: 'JavaScript regex source (flag u). Group 1, else the whole match, is the term the reader can click to ask about. Omit to clear.' }, open: true,
    detail: a => a.pattern || '(clear)',
    description: 'Make a collection\'s mechanical term markers clickable: every match of the regex, in every document, is shown as a Nutshell link [:term] (click → footnote [^term] if defined, else an AI answer). Use when reading shows a habit like 【自造词】 or ⟦term⟧; one regex for the whole docs root, replaces the previous one. Returns how many matches (and the top terms) it finds in the loaded documents; refused when none. Requires reader approval.',
    run: async (a, c) => { const src = String(a.pattern ?? '').trim(); let re                // shortcut: a pathological regex can stall the page, nothing times it out
      if (src) { try { re = new RegExp(src, 'gu') } catch (e) { throw new Error('bad regex: ' + e.message) }
        if (new RegExp(src, 'u').test('')) throw new Error('the pattern matches the empty string')
        const seen = new Map(); let docs = 0, n = 0
        for (const k of reader.docs) { const t = reader.text(k); if (typeof t != 'string') continue
          const all = [...t.matchAll(re)]; if (all.length) docs++; n += all.length
          for (const [m0, g] of all) { const w = typeof g == 'string' ? g : m0; seen.set(w, (seen.get(w) ?? 0) + 1) } }
        if (!n) throw new Error('no match in the loaded documents: not set')
        if (!await c.ask()) refuse()
        setNutWords(src)
        return `set: ${n} matches in ${docs} documents; top terms: ` + [...seen].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([w, k]) => w + '×' + k).join(' ') }
      if (!await c.ask()) refuse()
      setNutWords(''); return 'cleared' } },
  { name: 'mkdir', args: 'path', desc: { path: '"/<tag>.<分类>" (e.g. /en.PNP, /short.PNP), "/my.<目录>", or "/tmp"' }, at: 'dir', write: true,
    description: 'Create a top-level work folder ("/name"): <tag>.<分类> (e.g. /en.PNP, /short.PNP → new doc root on finish), /my.<目录> (→ 目录 in this root), or /tmp (scratch).',
    run: async (a, c) => { if (c.p[0] in reader.cats) return 'exists: ' + c.p[0]
      await sh.mkdir(reader.root + c.p[0]); reader.addCat(c.p[0]); return 'created ' + c.p[0] + '/' } },
  { name: 'finish-dirs', args: 'dirs[]', desc: { dirs: 'Work folder names to finalize, e.g. ["short.PNP"]' }, write: true, run: finishDirs,
    detail: a => dirsOf(a).map(d => aim(d).del ? d + '/ → deleted' : `${d}/ → ${aim(d).root ?? ''}${aim(d).cat}/`).concat('(cannot be undone)').join('\n'),
    description: 'Finalize work folders (irreversible, requires reader approval; call ONLY after reader confirms): moves <tag>.<分类> to <root>-<tag>/<分类>/, renames my.<目录> to <目录>/, deletes tmp.' }]
export const toolOf = name => TOOLS.find(t => t.name === name)

// pi's AgentTool[] for a session: the read-only ones, or all of them with the folder open. `ask(call, signal)` → the reader's yes / no (chat.js shows the block and waits).
export const agentTools = (writable, ask) => TOOLS.filter(t => writable || !t.write).map(t => ({ name: t.name, description: t.description, label: t.name, parameters: schema(t.args, t.desc),
  executionMode: t.write ? 'sequential' : 'parallel',
  execute: async (id, a, signal) => {
    if (signal?.aborted) throw new Error('aborted')                                // stopped: the calls after it do nothing
    const p = t.at && seg(a.path, t.at), key = p && keyOf(p)
    if (t.write && t.at === 'doc' && reader.pins.includes(key)) throw new Error(key + ' is pinned by the reader: read-only (open it with viewer, or write a copy into a work folder)')
    const text = await t.run(a, { p, key, file: p && reader.root + p.join('/'), signal, ask: () => ask({ id, name: t.name, args: a }, signal) })
    return { content: [{ type: 'text', text }], details: {} } } }))
