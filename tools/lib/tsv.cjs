// tsv: the translatable literals of a project (every T`…`: a tagged template whose tag is the plain name T) and the language files that translate them.
// A literal is its cooked text with `{}` in place of each ${…} slot. Its `key` is a hash of that text, always 7 characters: FNV-1a over the UTF-16 code units, base 36, left-padded with 0:
//   h = 0x811c9dc5; for each unit c: h = Math.imul(h ^ c, 16777619); key = (h >>> 0).toString(36).padStart(7, '0')
// A language file is `key⇥disp⇥lit` per line under that header. Lookups go by `lit` (the source text); the key only lines the languages up.
// \ newline tab are written \\ \n \t inside a column (the app's loader, src/store.js, reads them back).
const fs = require('fs'), path = require('path')
const { programs, parse, walk } = require('./ast.cjs')

const HEADER = 'key\tdisp\tlit'
const hash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36).padStart(7, '0') }
const esc = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t')
const unesc = s => s.replace(/^"(.*)"$/s, (_, q) => q.replaceAll('""', '"')).replace(/\\([\\nt])/g, (_, c) => c === 'n' ? '\n' : c === 't' ? '\t' : '\\')
const rel = f => path.relative(process.cwd(), f) || f
const slots = s => (s.match(/\{\}/g) || []).length
const name = f => path.basename(f, '.tsv')

// the T literals of one file: { found: [{ lit, at: 'file:line' }], bad } (a parse error is returned in `bad`)
const scanFile = file => { const found = [], bad = []; let progs
  try { progs = programs(file) } catch (e) { return { found, bad: [{ file, line: 1, col: 1, msg: e.message }] } }
  for (const src of progs) { let ast; try { ast = parse(src) } catch (e) { bad.push({ file, line: e.loc?.line || 1, col: (e.loc?.column ?? 0) + 1, msg: e.message.replace(/ \(\d+:\d+\)$/, '') }); continue }
    walk(ast, n => { if (n.type !== 'TaggedTemplateExpression' || n.tag.type !== 'Identifier' || n.tag.name !== 'T') return
      found.push({ lit: n.quasi.quasis.map(q => q.value.cooked ?? q.value.raw).join('{}'), at: `${rel(file)}:${n.loc.start.line}` }) }) }
  return { found, bad } }
// [{ lit, key, sloc: ['file:line', …] }] in order of first appearance; `cache` (file → scanFile) lets one run read every file once
const scan = (files, cache = new Map()) => { const byLit = new Map(), bad = []
  for (const file of files) { let r = cache.get(file); if (!r) cache.set(file, r = scanFile(file)); bad.push(...r.bad)
    for (const { lit, at } of r.found) { if (!byLit.has(lit)) byLit.set(lit, { lit, key: hash(lit), sloc: [] })
      const e = byLit.get(lit); if (!e.sloc.includes(at)) e.sloc.push(at) } }
  return { lits: [...byLit.values()], bad } }

// the language files: those named, else every *.tsv in the working directory and under the given folders (no node_modules / dot dirs).
// A *.tsv whose first line starts with # is some other table (a comic's layout sidecar, say), never a language file: skipped (`--lang=` still names one explicitly).
const other = f => fs.readFileSync(f, 'utf8').startsWith('#')
const findLangs = paths => { const out = new Set(), go = (p, deep) => { let st; try { st = fs.statSync(p) } catch { return }
    if (!st.isDirectory()) { if (p.endsWith('.tsv') && !other(p)) out.add(path.resolve(p)); return }
    for (const e of fs.readdirSync(p, { withFileTypes: true })) { if (/^(node_modules|\..*)$/.test(e.name)) continue
      const f = path.join(p, e.name); if (e.isDirectory()) { if (deep) go(f, deep) } else if (e.name.endsWith('.tsv') && !other(f)) out.add(path.resolve(f)) } }
  go('.', false); paths.forEach(p => go(p, true)); return [...out].map(rel).sort() }

// A language file serves the sources beside it and below it, except those a nearer file of the same name serves (lab/webp/en.tsv serves the comic page, ./en.tsv the rest): language file → its sources.
const owners = (langs, srcs) => { const dirs = langs.map(f => ({ f, name: path.basename(f), dir: path.dirname(path.resolve(f)) + path.sep })), out = new Map(langs.map(f => [f, []]))
  for (const s of srcs) { const a = path.resolve(s), best = new Map()
    for (const d of dirs) if (a.startsWith(d.dir) && d.dir.length > (best.get(d.name)?.dir.length ?? -1)) best.set(d.name, d)
    for (const d of best.values()) out.get(d.f).push(s) }
  return out }

// the rows of a language file: [{ key, disp, lit }] (CRLF and blank lines tolerated); `err` when the header is not key⇥disp⇥lit
const readLang = f => { const lines = fs.readFileSync(f, 'utf8').split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim())
  if (lines[0]?.split('\t').map(c => c.trim()).join('\t') !== HEADER) return { err: `${f}: the first line must be the header ${JSON.stringify(HEADER)}` }
  return { rows: lines.slice(1).map(l => { const [key = '', disp = '', lit = ''] = l.split('\t'); return { key: key.trim(), disp: unesc(disp).trim(), lit: unesc(lit) } }) } }
const lang = rows => HEADER + '\n' + rows.map(r => `${r.key}\t${esc(r.disp)}\t${esc(r.lit)}`).join('\n') + '\n'

// One file's rows brought in line with the sources: keys recomputed from the lit, new literals appended with an empty disp, a repeated lit dropped, rows no source has dropped when `drop`.
const sync = (rows, lits, drop) => { const used = new Set(lits.map(l => l.lit)), seen = new Set(), out = [], notes = [], unused = []
  for (const r of rows) { if (seen.has(r.lit)) { notes.push(`duplicate row dropped: ${JSON.stringify(r.lit)}`); continue } seen.add(r.lit)
    if (!used.has(r.lit)) { unused.push(r.lit); if (drop) { notes.push(`unused row dropped: ${JSON.stringify(r.lit)}`); continue } }
    if (r.key !== hash(r.lit)) notes.push(`key ${r.key || '(none)'} → ${hash(r.lit)}`)
    out.push({ ...r, key: hash(r.lit) }) }
  for (const l of lits) if (!seen.has(l.lit)) { out.push({ key: l.key, disp: '', lit: l.lit }); notes.push(`added ${l.key}: ${JSON.stringify(l.lit)}`) }
  return { rows: out, notes, unused } }

const todo = (rows, lits) => { const have = new Map(rows.map(r => [r.lit, r])); return lits.filter(l => !have.get(l.lit)?.disp) }

// ---- the command ----
// tsv [files / folders]   list the literals (a language file is compared with its own sources only, see owners): key⇥lit⇥file:line… (+ ⇥!<langs> that lack it); then problems: untranslated, unused rows, stale keys. Exit 1 on any; untranslated ones end with a note for the AI.
//   --todo  only the untranslated · --lang=a.tsv,b.tsv  only these language files · --write  sync the files (see sync) · --json
const tsv = (files, o, args = []) => { const srcs = files.filter(f => !f.endsWith('.tsv')), cache = new Map(), { lits, bad } = scan(srcs, cache), problems = bad.map(b => `${b.file}:${b.line}:${b.col}: ${b.msg}`), out = [], data = { lits, langs: {}, problems }
  const seen = new Map(); for (const l of lits) { const o2 = seen.get(l.key); if (o2) problems.push(`key collision ${l.key}: ${JSON.stringify(o2)} / ${JSON.stringify(l.lit)}`); seen.set(l.key, l.lit) }
  const langs = typeof o.lang === 'string' ? o.lang.split(',') : [...new Set([...files.filter(f => f.endsWith('.tsv') && !other(f)).map(rel), ...findLangs(args)])]
  const lacks = new Map(lits.map(l => [l.lit, []])), tail = [], fixes = [], mine = owners(langs, srcs)
  for (const f of langs) { let r; try { r = readLang(f) } catch (e) { problems.push(`${f}: ${e.message}`); continue }
    if (r.err) { problems.push(r.err); continue }
    const own = scan(mine.get(f), cache).lits, s = sync(r.rows, own, !!o.write), d = data.langs[f] = { missing: todo(r.rows, own).map(l => l.lit), notes: s.notes }
    if (o.write) { const text = lang(s.rows); if (text !== fs.readFileSync(f, 'utf8')) fs.writeFileSync(f, text); fixes.push(`${f}: ${s.notes.length ? s.notes.join('; ') : 'unchanged'}`); r.rows = s.rows; d.missing = todo(s.rows, own).map(l => l.lit) }
    else { for (const n of s.notes) if (!n.startsWith('added')) problems.push(`${f}: ${n}`); for (const lit of s.unused) problems.push(`unused/${f}: ${lit}`) }
    for (const x of r.rows) if (x.disp && slots(x.disp) !== slots(x.lit)) problems.push(`slots/${f}: ${x.lit} → ${x.disp}`)
    for (const lit of d.missing) lacks.get(lit)?.push(name(f)) }
  const open = lits.filter(l => lacks.get(l.lit)?.length)
  const list = (o.todo ? open : lits).map(l => `${l.key}\t${esc(l.lit)}\t${l.sloc.join(' ')}${lacks.get(l.lit)?.length ? '\t!' + lacks.get(l.lit).join(',') : ''}`)
  if (open.length) tail.push(`>> To the AI: ${open.length} literal(s) have no translation (the lines above ending in ⇥!<lang>). Run \`node tools/fira-js tsv --write\` (it adds a row for each, with an empty disp), then fill in the disp of every empty row of ${langs.filter(f => data.langs[f]?.missing.length).join(' ')}: natural, concise, the same {} slots as the lit, key and lit untouched. Then run \`node tools/fira-js tsv\` again.`)
  data.todo = open.map(l => l.lit)
  return { data, text: [...list, ...fixes, ...problems, ...tail].join('\n'), fail: problems.length > 0 || open.length > 0 && !o.write } }

// --watch: stay open while a person edits the *.tsv (the disp column): keys are recomputed and a row is added for each new literal in the sources, on every save. Unused rows are left alone. Ctrl-C ends.
const watch = (resolve, o, args) => { let timer, last = ''
  const pass = () => { const { files } = resolve(), srcs = files.filter(f => !f.endsWith('.tsv')), cache = new Map(), langs = typeof o.lang === 'string' ? o.lang.split(',') : findLangs(args), mine = owners(langs, srcs), say = []
    for (const f of langs) { let r; try { r = readLang(f) } catch { continue } if (r.err) { say.push(r.err); continue }
      const own = scan(mine.get(f), cache).lits, s = sync(r.rows, own, false), text = lang(s.rows)
      if (text !== fs.readFileSync(f, 'utf8')) { fs.writeFileSync(f, text); say.push(...s.notes.filter(n => !n.startsWith('unused')).map(n => `${f}: ${n}`)) }
      const open = todo(s.rows, own).length; say.push(`${f}: ${open ? open + ' untranslated' : 'complete'}`) }
    const msg = say.join('\n'); if (msg !== last) console.log(msg), last = msg }
  const again = () => { clearTimeout(timer); timer = setTimeout(() => { try { pass() } catch (e) { console.error(e.message) } }, 250) }
  const dirs = new Set([process.cwd(), ...args.map(a => path.resolve(a)).filter(a => fs.existsSync(a)).map(a => fs.statSync(a).isDirectory() ? a : path.dirname(a)), ...(typeof o.lang === 'string' ? o.lang.split(',').map(f => path.dirname(path.resolve(f))) : [])])
  for (const d of dirs) try { fs.watch(d, { recursive: d !== process.cwd() }, (_, f) => f && /\.(tsv|c?m?js|html?)$/.test(f) && !/node_modules/.test(f) && again()) } catch (e) { console.error(`cannot watch ${d}: ${e.message}`) }
  console.log('watching (Ctrl-C to stop): edit the disp column of a *.tsv; keys are kept right and new literals appear as empty rows'); pass() }

module.exports = { HEADER, hash, scan, findLangs, tsv, watch }
