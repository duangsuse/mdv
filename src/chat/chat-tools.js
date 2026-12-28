// The agent's tools: one row each, everything about a tool in one place — the schema the model sees, who may use it, how the log shows it, what it does.
// chat-run.js hands the table to pi's loop through agentTools(); a run returns the text for the model and refuses by throwing (pi turns that into an error result).
// Paths are relative to the docs root and at most 分类/文.md deep — except tmp/…, the agent's scratch (any depth, any file name; the reader never shows it). A row:
//   args   — "name other? count?:integer list[]": a required string, unless `?` (optional) · `:type` · `[]` (array of strings) — see schema()
//   write  — needs the opened folder (a read-only session does not get it)
//   at     — what `path` names: 'doc' (分类/文.md) · 'dir' (one new work folder) · 'cat' ("" or 分类/) — checked once, in agentTools()
//   open   — its block starts expanded in the log · detail(a) — what the expanded block shows besides the result
//   run(a, c) — a: the arguments (pi has validated them against args) · c: { p (path segments), key (分类/文, null under tmp/), file, ask() (the reader's yes / no), signal }
// Writing to disk, the change ledger and finishing work folders are io/changes.js's (save, finish).
import { WORK, reEsc } from '../util.js'
import { inf, reader } from '../kit.js'
import { sh } from '../io/sh.js'
import { save, made, isTmp, finish, aim, dirsOf } from '../io/changes.js'
import { addNutWords, nutWords } from '../fmt/pyexpander.js'

export const
  va‍rs = 'fn'
, labelOf = a => a.pattern ?? a.path ?? (a.terms ? a.terms.map(t => String(t).split('=')[0]) : a.clear ? ['(clear)'] : a.paths ? [].concat(a.paths) : dirsOf(a)).join(' ')   // the one line a block shows beside the tool's name
// read: whole lines from `offset` (1-based) while they fit `limit` lines and inf.MAX_READ chars; when it stops short, the note says where to go on
, posInt = (x, d) => Math.floor(+x) > 0 ? Math.floor(+x) : d   // a positive whole number, else the default

, slice = (x, offset, limit) => { const lines = x.split('\n'), total = lines.length, start = posInt(offset, 1), max = posInt(limit, Infinity)
  if (start > total) throw new Error(`offset ${start} is past the end: ${total} lines`)
  let end = start - 1, got = 0
  while (end < total && end - start + 1 < max && (end < start || got + lines[end].length + 1 <= inf.MAX_READ)) got += lines[end++].length + 1
  const text = lines.slice(start - 1, end).join('\n').slice(0, inf.MAX_READ)
  if (end === start && lines[start - 1].length > inf.MAX_READ) return text + `\n[truncated: line ${start} has ${lines[start - 1].length} chars, only the first ${inf.MAX_READ} are shown]`
  return end >= total ? text : text + `\n[truncated: lines ${start}-${end} of ${total} (${text.length}/${x.length} chars); call read with offset=${end + 1} to continue]` }

// grep's line mode (pi's grep / ripgrep): matching lines with line numbers over the loaded documents (the same texts Ctrl+K searches), or with path tmp/… over the scratch files on disk
, globRe = g => new RegExp('^' + g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, x) => '(' + x.split(',').join('|') + ')').replace(/\*\*\/?|\*|\?/g, t => t === '?' ? '[^/]' : t === '*' ? '[^/]*' : '.*') + '$')
, toolOf = name => TOOLS.find(t => t.name === name)

// pi's AgentTool[] for a session: the read-only ones, or all of them with the folder open. `ask(call, signal)` → the reader's yes / no (chat.js shows the block and waits).
, agentTools = (writable, ask) => TOOLS.filter(t => writable || !t.write).map(t => ({ name: t.name, description: t.description, label: t.name, parameters: schema(t.args, t.desc),
  executionMode: t.write ? 'sequential' : 'parallel',
  execute: async (id, a, signal) => {
    if (signal?.aborted) throw new Error('aborted')                                // stopped: the calls after it do nothing
    const p = t.at && seg(a.path, t.at), key = p && !isTmp(p) ? keyOf(p) : null
    const text = await t.run(a, { p, key, file: p && reader.root + p.join('/'), signal, ask: () => ask({ id, name: t.name, args: a }, signal) })
    return { content: [{ type: 'text', text }], details: {} } } }))

const
  va‍‍rs = 'fn'
, schema = (spec, desc = {}) => { const properties = {}, required = []
  for (const w of spec.split(' ')) { const [, k, arr, opt, type = 'string'] = /^(\w+)(\[\])?(\?)?(?::(\w+))?$/.exec(w)
    properties[k] = { ...arr ? { type: 'array', items: { type } } : { type }, ...desc[k] && { description: desc[k] } }; if (!opt) required.push(k) }
  return { type: 'object', properties, ...required.length && { required } } }

, seg = (path, at) => { const p = String(path ?? '').trim().replace(/^\/+/, '').split('/').filter(Boolean)
  if (p.some(x => x === '..' || x === '.')) throw new Error('bad path')
  if (at !== 'dir' && isTmp(p)) return p                                             // scratch: any depth, the name as given
  if (at === 'dir') { if (isTmp(p)) throw new Error('tmp needs no mkdir: write tmp/… directly');
    if (p.length !== 1 || !WORK.test(p[0]) || /^prefix\./i.test(p[0])) throw new Error('mkdir /name: one level; use a real prefix like en.PNP / short.PNP or my.目录 (tmp/文.md needs no mkdir)');
    return p }
  if (at === 'cat') { if (p.length > 1) throw new Error('ls: omit path to list categories, or pass "分类/" (or "tmp/…")'); return p }
  if (p.length !== 2) throw new Error('path must be 分类/文.md (the app has no deeper documents; only tmp/… can be deeper)')
  if (!/\.md$/.test(p[1])) p[1] += '.md'; return p }

, keyOf = p => p.join('/').replace(/\.md$/, '')
, refuse = () => { throw new Error('refused by the reader') }

, sources = async (path, g, glob) => { const p = String(path ?? '').trim().replace(/^\/+|\/+$/g, ''), ok = f => !g || g.test(glob.includes('/') ? f : f.split('/').pop())   // → [[name, text | null (still loading)]]
  if (isTmp(p.split('/'))) { const under = (await sh.find(reader.root + p + '/')).map(f => p + '/' + f), names = (under.length ? under : [p]).filter(ok)
    const all = (await Promise.all(names.map(async f => [f, await sh.read(reader.root + f, false).then(r => r.text)]))).filter(([, t]) => t != null)
    if (!all.length && !g) throw new Error('no such path: ' + p); return all }
  const k0 = p.replace(/\.md$/, ''), keys = reader.docs.filter(k => !k0 || k === k0 || k.startsWith(k0 + '/'))
  if (k0 && !keys.length) throw new Error('no such path: ' + p)
  return keys.map(k => [k + '.md', reader.text(k)]).filter(([f]) => ok(f)) }

, lines = async a => { let re, g
  try { re = new RegExp(a.literal ? reEsc(a.pattern) : a.pattern, a.ignoreCase ? 'iu' : 'u') } catch (e) { throw new Error('bad regex: ' + e.message) }
  try { g = a.glob && globRe(a.glob) } catch { throw new Error('bad glob: ' + a.glob) }
  const ctx = posInt(a.context, 0), max = posInt(a.limit, 100)
  const out = []; let n = 0, waiting = 0
  for (const [f, t] of await sources(a.path, g, a.glob)) { if (typeof t != 'string') { waiting++; continue }
    const L = t.split('\n').map(l => l.replace(/\r$/, '')), hits = []
    for (let i = 0; i < L.length && n + hits.length < max; i++) if (re.test(L[i])) hits.push(i)
    if (!hits.length) continue; n += hits.length
    const show = [...new Set(hits.flatMap(i => Array.from({ length: 2 * ctx + 1 }, (_, d) => i - ctx + d)))].filter(j => j >= 0 && j < L.length).sort((x, y) => x - y)
    if (ctx && out.length) out.push('--')
    show.forEach((j, x) => { const s = hits.includes(j) ? ':' : '-'; if (x && j > show[x - 1] + 1) out.push('--')
      out.push(`${f}${s}${j + 1}${s} ${L[j].length > 500 ? L[j].slice(0, 500) + '… [line truncated]' : L[j]}`) })
    if (n >= max) break }
  let text = out.join('\n') || 'no matches'
  if (text.length > inf.MAX_READ) text = text.slice(0, inf.MAX_READ) + '\n[output truncated: narrow with path / glob, or lower context]'
  return text + (n >= max ? `\n[limit ${max} matches reached: narrow the pattern / path, or raise limit]` : '') + (waiting ? `\n[${waiting} documents still loading, not searched]` : '') }

export const
  va‍‍‍rs = 'init-table'
, TOOLS = [
  { name: 'ls', args: 'path?', desc: { path: 'Omit to list categories, or pass "分类/"' }, at: 'cat',
    description: 'List all categories (omit path), documents in one category (e.g. "分类/"), or a scratch folder ("tmp/…").',
    run: async (a, c) => { const tmp = (await sh.ls(reader.root + 'tmp/', false)).length ? ['tmp/'] : []
      if (isTmp(c.p)) return (await sh.ls(reader.root + c.p.join('/') + '/', false)).join('\n') || '(empty)'
      if (c.p[0] && !(c.p[0] in reader.cats)) throw new Error('no such category: ' + c.p[0])
      return (c.p[0] ? reader.cats[c.p[0]].map(t => t + '.md') : Object.keys(reader.cats).map(k => k + '/').concat(tmp)).join('\n') || '(empty)' } },   // the drawer's own index: what the reader sees
  { name: 'grep', args: 'pattern regex?:boolean literal?:boolean path? glob? ignoreCase?:boolean context?:integer limit?:integer', open: true,
    desc: { pattern: 'Keywords (Ctrl+K syntax), or a JavaScript regex / fixed string in line mode', regex: 'Line mode: pattern is a regex', literal: 'Line mode: pattern is a fixed string',
      path: 'Line mode: only "分类", "分类/文.md", or scratch "tmp/…"', glob: 'Line mode: filter files, e.g. "*.md", "PNP/*", "{PNP,编程}/**"', ignoreCase: 'Line mode: case-insensitive', context: 'Line mode: lines before and after each match', limit: 'Line mode: max matches (default 100)' },
    description: 'Search the documents. Default (Ctrl+K): space-separated keywords all match title/body, one line per doc with a snippet and flags. Prefixes: "# words" (titles only), "##分类 words" (in category), "##pin words" (pinned), "##sec words" (heading names: lists 分类/文.md#标题), "##xref words" (quoted docs), "##dt" or "##dt:2026XXXX" (docs with #dt:YYYYMMDD, newest first; X = any digit), "##" (list categories). '
      + 'Line mode (like ripgrep), on when regex, literal, path, glob, ignoreCase or context is given: every matching line as "分类/文.md:N: text" (context lines "分类/文.md-N- text", groups split by "--"); N works for read offset / edit line / #L links.',
    run: a => {                                                                    // the Ctrl K box, same lookup and same facts per hit
      if (a.regex || a.literal || a.path != null || a.glob || a.ignoreCase != null || a.context != null) return lines(a)
      let q = a.pattern.trimStart(); const { lookup, quotedBy, quotes, quoter } = reader
      if (/^##\S+$/.test(q) && lookup(q).cats.some(x => x.cat.toLowerCase() === q.slice(2).split(':')[0].toLowerCase())) q += ' '   // "##pin" alone: that folder's documents
      const r = lookup(q)
      if (r.cats) return r.cats.map(x => '##' + x.cat + ' · ' + (x.what === 'pinned' ? x.n + ' pinned' : x.what === 'quoted' ? 'documents quoted by others' : x.what === 'updated' ? 'documents with an update time (#dt:YYYYMMDD)' : x.what === 'sections' ? 'heading names (##sec words → 分类/文.md#标题, for [:词](…) links)' : x.n + ' docs')).join('\n') || 'no matches'
      if (/^##sec\b/i.test(q)) return r.hits.flatMap(h => h.heads.map(x => h.k + '.md#' + x)).slice(0, 60).join('\n') || 'no matches'    // the sections a [:词](分类/文.md#标题) can open
      const xref = /^##xref\b/i.test(q)
      const flags = k => [k === reader.left && 'open', reader.pins.includes(k) && 'pinned', reader.progress(k) > 1 && 'read ' + reader.progress(k) + '%', quotedBy(k).length && 'quoted by ' + quotedBy(k).length, reader.dtOf(k) && 'updated ' + reader.dtOf(k)].filter(Boolean)
      const snipOf = h => xref && !h.w ? '← ' + quotes(h.k).length + ' · ' + quotes(h.k).map(x => quoter(x, h.k, (k, self) => self ? 'itself' : k)).join(' · ') : h.snip
      return r.hits.map(h => h.k + '.md' + (flags(h.k).length ? ' [' + flags(h.k).join(', ') + ']' : '') + (snipOf(h) ? ': ' + snipOf(h) : '')).concat(r.more ? `… ${r.more} more` : []).join('\n') || 'no matches' } },
  { name: 'read', args: 'path offset?:integer limit?:integer', desc: { path: '分类/文.md', offset: '1-based start line', limit: 'Max lines (e.g. 1 for header tags)' }, at: 'doc',
    description: `Read a document (分类/文.md) not already in # DOC. Returns up to ${inf.MAX_READ} chars; use offset (1-based line) and limit (max lines) for partial reads.`,
    run: async (a, c) => { const x = await sh.cat(c.file)
      if (x == null) throw new Error('not found: ' + c.p.join('/'));
      return slice(x, a.offset, a.limit) } },
  { name: 'viewer', args: 'paths[]', desc: { paths: '1–5 document paths ["分类/文.md", …]' },
    description: 'Open up to 5 documents (["分类/文.md", …]) in the reader (first in left pane, rest in recent bar).',
    run: a => { const keys = [...new Set(a.paths.map(x => keyOf(seg(x, 'doc'))))].slice(0, 5)
      if (!keys.length) throw new Error('viewer: paths is empty')
      const miss = keys.filter(k => !reader.docs.includes(k)); if (miss.length) throw new Error('no such document: ' + miss.join(', '))
      reader.openMany(keys); return 'opened ' + keys.join(', ') } },
  { name: 'write', args: 'path content', desc: { path: '分类/文.md', content: 'Markdown body (omit H1 title; filename is the title)' }, at: 'doc', write: true,
    detail: (a, ask) => { const p = a.path ? String(a.path).trim().replace(/^\/+/, '').split('/').filter(Boolean) : [], old = ask && p.length === 2 ? reader.peek(keyOf(p)) : null
      return (typeof old === 'string' ? `[overwrite ${old.length} → ${String(a.content ?? '').length} chars]\n` : '') + (a.content ?? '') },
    description: 'Write one document (分类/文.md); omit H1 title (filename is the title). Category must exist (use mkdir for work folders). Scratch: tmp/<any/depth/file> needs no mkdir, is free to write and never shown to the reader. Overwriting an existing doc, or writing outside work folders (<tag>.<分类>, my.<目录>, tmp), requires reader approval.',
    run: async (a, c) => { const cat = c.p[0], tmp = isTmp(c.p)
      if (!tmp && !(cat in reader.cats)) throw new Error(`no such category: ${cat} — mkdir /name first (e.g. en.PNP, short.PNP, my.目录), or write scratch to tmp/…`)
      const before = await sh.read(c.file, !tmp)                                   // a new file (or one made this session) is written freely; overwriting an older one asks
      if (!made.has(c.file) && (before.text != null || !WORK.test(cat)) && !await c.ask()) refuse()   // asks to overwrite, and to add to a real category (the work folders are free)
      await save(c.file, c.key, before, a.content); return `wrote ${a.content.length} chars to ${c.p.join('/')}` } },
  { name: 'edit', args: 'path oldText newText line?:integer', desc: { path: '分类/文.md', oldText: 'Exact text to replace (no "N| " prefix)', newText: 'Replacement text (no "N| " prefix)', line: 'Optional 1-based line number to disambiguate repeated oldText (e.g. 1)' }, at: 'doc', write: true,
    detail: a => (a.line ? `L${a.line}\n` : '') + `- ${a.oldText}\n+ ${a.newText}`,
    description: 'Replace one exact occurrence of oldText with newText in a document (分类/文.md). Never include "N| " line-number prefixes. Optional line (1-based) disambiguates repeated oldText (e.g. line=1). Requires reader approval.',
    run: async (a, c) => { const before = await sh.read(c.file); if (before.text == null) throw new Error('not found: ' + c.p.join('/'))
      const count = x => x ? before.text.split(x).length - 1 : 0, crlf = x => x.replace(/\r?\n/g, '\r\n')
      let [from, to] = [a.oldText, a.newText], n = count(from), at = -1
      if (!n && before.text.includes('\r\n')) { const cf = crlf(from)
        if (count(cf)) { from = cf; to = crlf(to); n = count(from) } }     // a CRLF file: the model wrote plain \n
      if (n > 1 && posInt(a.line, 0)) {
        const lines = before.text.split('\n'), ln = posInt(a.line)
        if (ln > lines.length) throw new Error(`line ${ln} is past the end: ${lines.length} lines`)
        const off = lines.slice(0, ln - 1).reduce((s, l) => s + l.length + 1, 0), end = off + lines[ln - 1].length
        const i = before.text.indexOf(from, off), j = i >= 0 ? before.text.indexOf(from, i + 1) : -1
        if (i >= off && i <= end && (j < 0 || j > end)) { at = i; n = 1 } }
      if (n !== 1) throw new Error(`oldText must match exactly once, it matches ${n} times` + (n > 1 ? (a.line ? ` (none of them starts on line ${a.line}: check the line, or add context)` : ' (pass line or more context)') : ''))
      if (!made.has(c.file) && !await c.ask()) refuse()
      const next = at >= 0 ? before.text.slice(0, at) + to + before.text.slice(at + from.length) : before.text.replace(from, () => to)
      await save(c.file, c.key, before, next); return 'edited ' + c.p.join('/') } },
  { name: 'set-nutwords', args: 'terms[]? clear?:boolean',
    desc: { terms: 'Strings "term=short note", as many as you like in one call. The term is the exact text as written in the documents; the note is one or two plain sentences (Markdown allowed).', clear: 'Drop the whole glossary first (omit to add to it)' },
    detail: a => (a.clear ? '(clear)\n' : '') + (a.terms ?? []).join('\n'),
    description: 'Gloss terms in the documents themselves, like abbr that opens: every exact occurrence of a term, in every document, becomes a clickable Nutshell link [:term] showing your short note at once. '
      + 'Give many terms per call, e.g. ["熵=无序度的度量", "KL=两个分布差异的度量"]. Adds to the glossary (same term: the note is replaced); clear:true starts over. In memory only (gone on reload), no approval. A footnote [^term]: … written in a document wins over the glossary. '
      + 'Returns each term with how many places it matches in the loaded documents (×0 = never appears: check the spelling).',
    run: a => { const bad = [], pairs = (a.terms ?? []).map(s => { const x = String(s), i = x.indexOf('='), t = x.slice(0, i).trim(), n = x.slice(i + 1).trim()
        if (i < 1 || !t || !n) bad.push(x); return [t, n] })
      if (bad.length) throw new Error('each entry must be "term=short note": ' + bad.join(' | '))
      if (!pairs.length && !a.clear) throw new Error('nothing to set: pass terms ["term=short note", …] or clear:true')
      addNutWords(pairs, a.clear)
      const texts = reader.docs.map(k => reader.text(k)).filter(t => typeof t == 'string')
      return (a.clear ? 'cleared; ' : '') + `glossary: ${nutWords().size} terms` + (pairs.length ? ' · ' + pairs.map(([t]) => t + '×' + texts.reduce((n, x) => n + x.split(t).length - 1, 0)).join(' ') : '') } },
  { name: 'mkdir', args: 'path', desc: { path: '"/<tag>.<分类>" (e.g. /en.PNP, /short.PNP) or "/my.<目录>"' }, at: 'dir', write: true,
    description: 'Create a top-level work folder ("/name"): <tag>.<分类> (e.g. /en.PNP, /short.PNP → new doc root on finish) or /my.<目录> (→ 目录 in this root). Scratch needs none: write tmp/文.md.',
    run: async (a, c) => { if (c.p[0] in reader.cats) return 'exists: ' + c.p[0]
      await sh.mkdir(reader.root + c.p[0]); reader.addCat(c.p[0]); return 'created ' + c.p[0] + '/' } },
  { name: 'finish-dirs', args: 'dirs[]', desc: { dirs: 'Work folder names to finalize, e.g. ["short.PNP"]' }, write: true, run: (a, c) => finish(dirsOf(a), c.ask),
    detail: a => dirsOf(a).map(d => aim(d).del ? d + '/ → deleted' : `${d}/ → ${aim(d).root ?? ''}${aim(d).cat}/`).concat('(cannot be undone)').join('\n'),
    description: 'Finalize work folders (irreversible, requires reader approval; call ONLY after reader confirms): moves <tag>.<分类> to <root>-<tag>/<分类>/, renames my.<目录> to <目录>/, deletes tmp.' }]
