// The read-only commands: each takes (files, options) and returns { data, text, fail } — `data` for --json, `text` for people, `fail` when the exit code must be 1. Nothing here writes a file.
const fs = require('fs'), path = require('path')
const { ZWJ, programs, parse, where, walk, isFn, patIds, refs } = require('./ast.cjs')
const { isMarker, exp, inner, format } = require('./layout.cjs')

const rel = f => path.relative(process.cwd(), f) || f
const pos = n => ({ line: n.loc.start.line, col: n.loc.start.column + 1 })
const fail = (file, e) => ({ file, line: e.loc?.line || 1, col: (e.loc?.column ?? 0) + 1, msg: e.message.replace(/ \(\d+:\d+\)$/, '') })
const read = f => { try { return { src: fs.readFileSync(f, 'utf8') } } catch (e) { return { err: { file: f, line: 1, col: 1, msg: e.message } } } }
const problemsText = ps => ps.map(p => `${p.file}:${p.line}:${p.col}: ${p.msg}`).join('\n')

// ---- check: what must never be committed ----
// parse errors · a ZWJ (U+200D) inside an identifier, except in the class marker the formatter writes · --forbid-import=<regex>: an import statement whose source text matches
const check = (files, o) => { const bad = [], forbid = typeof o['forbid-import'] === 'string' && new RegExp(o['forbid-import'])
  for (const file of files) { const { src, err } = read(file); if (err) { bad.push(err); continue }
    let ast; try { ast = parse(src) } catch (e) { bad.push(fail(file, e)); continue }
    walk(ast, (n, anc) => { const q = anc[anc.length - 1]
      if (n.type === 'Identifier' && n.name.includes(ZWJ) && !(q?.type === 'VariableDeclarator' && q.id === n && isMarker(q)))
        bad.push({ file, ...pos(n), msg: `U+200D in identifier ${JSON.stringify(n.name)} (allowed only in the class marker)` })
      if (forbid && n.type === 'ImportDeclaration' && forbid.test(src.slice(n.start, n.end))) bad.push({ file, ...pos(n), msg: `forbidden import: ${src.slice(n.start, n.end).replace(/\s+/g, ' ').slice(0, 80)}` }) }) }
  return { data: bad, text: problemsText(bad), fail: bad.length > 0 } }

// ---- outline: the top-level layout as the formatter leaves it ----
// One line per statement group: `from-to head {names}`; a class that appears more than once is listed in `dup-class:`, and on its later group `up@L` / `down@L` / `stays@L` says, by names only, whether it can join the earlier one at line L:
// up = this group can move up next to it; down = that one can move down next to this; stays = blocked, with the statement that blocks each way.
const declared = d => d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration' ? [d.id.name] : d?.type === 'VariableDeclaration' ? d.declarations.slice(+isMarker(d.declarations[0])).flatMap(x => patIds(x.id).map(i => i.name)) : []
const meet = (a, b) => [...a].filter(x => b.has(x))
const groups = src => { const out = [], seen = {}
  for (const s of parse(src).body) { const e = exp(s), d = inner(s), kind = d?.type === 'VariableDeclaration' ? d.kind : '', own = new Set(declared(d)), a = s.loc.start.line, b = s.loc.end.line
    const rs = refs(s).filter(r => !r.decl && !r.shadow), prev = out[out.length - 1]
    const base = { a, b, own, eager: new Set(rs.filter(r => r.eager).map(r => r.name).filter(x => !own.has(x))), all: new Set(rs.map(r => r.name).filter(x => !own.has(x))) }
    if (kind && isMarker(d.declarations[0])) { const cls = d.declarations[0].init.value, key = `${e ? 'export ' : ''}${kind} ${cls}`
      out.push({ ...base, head: `${e ? 'export ' : ''}${kind} ${cls}`, names: d.declarations.slice(1).map(x => x.id.name || '{…}'), key }); seen[key] = (seen[key] || 0) + 1 }
    else { const head = s.type === 'ImportDeclaration' ? 'import' : kind ? `${kind} unmarked` : s.type === 'ExpressionStatement' ? 'expr' : s.type.replace(/Declaration|Statement/, '').toLowerCase()
      if (prev && !prev.names && prev.head === head) { prev.b = b; base.eager.forEach(x => prev.eager.add(x)); base.all.forEach(x => prev.all.add(x)) } else out.push({ ...base, head, raw: true }) } }
  out.forEach((g, i) => { if (!g.key) return
    const t = out.findLastIndex((x, k) => k < i && x.key === g.key); if (t < 0) return
    const gap = out.slice(t + 1, i)
    const up = () => { for (const x of gap) { const need = meet(x.all, g.own), dep = meet(g.eager, x.own), side = x.raw && x.head !== 'import' ? meet(g.eager, x.eager) : []
      if (need.length || dep.length || side.length) return `L${x.a} ${x.head}: ${[...need, ...dep, ...side].slice(0, 4).join(', ')}` } return '' }
    const down = () => { for (const x of gap) { const need = meet(x.eager, out[t].own), side = x.raw ? meet(out[t].eager, x.eager) : []
      if (need.length || side.length) return `L${x.a} ${x.head}: ${[...need, ...side].slice(0, 4).join(', ')}` } return '' }
    const u = up(), dn = down()
    g.hint = !u ? { move: 'up', to: out[t].a } : !dn ? { move: 'down', to: out[t].a } : { move: 'stays', to: out[t].a, up: u, down: dn } })
  return { groups: out, dup: Object.entries(seen).filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`) } }
const hintText = h => h.move === 'stays' ? ` stays@${h.to} up-blocked-by:${h.up} down-blocked-by:${h.down}` : ` ${h.move}@${h.to}`
const NAMES = 8
const outline = files => { const data = [], bad = [], lines = []
  for (const file of files) { const { src, err } = read(file); if (err) { bad.push(err); continue }
    const r = format(src); if (r.problems) { bad.push(...r.problems.map(p => ({ file, ...p }))); continue }
    const { groups: gs, dup } = groups(r.text)
    data.push({ file, groups: gs.map(g => ({ head: g.head, from: g.a, to: g.b, names: g.names, hint: g.hint })), dup })
    lines.push(file)
    for (const g of gs) lines.push(`${g.a}-${g.b} ${g.head}${g.names ? ` {${g.names.slice(0, NAMES).join(',')}${g.names.length > NAMES ? ` +${g.names.length - NAMES}` : ''}}` : ''}${g.hint ? hintText(g.hint) : ''}`)
    if (dup.length) lines.push(`dup-class: ${dup.join(', ')}`) }
  return { data: { files: data, problems: bad }, text: [problemsText(bad), ...lines].filter(Boolean).join('\n'), fail: bad.length > 0 } }

// ---- the import graph, shared by exports and deps ----
const resolve = (spec, from) => { if (!/^\.\.?\//.test(spec)) return null                     // null: a package / URL
  const base = path.resolve(path.dirname(from), spec)
  for (const c of [base, base + '.js', base + '.mjs', base + '.cjs', path.join(base, 'index.js')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return rel(c)
  return undefined }                                                                          // undefined: relative, but there is no such file
const strOf = n => n.name ?? n.value
// → { file, imports: [{ spec, to, line, dynamic, names: [{ name, local }] }], exports: [{ name, kind, line }], unused: [{ name, line, how }] }
const scan = file => { const rec = { file, imports: [], exports: [], unused: [] }
  for (const src of programs(file)) { const ast = parse(src), all = refs(ast)
    const use = local => { const rs = all.filter(r => r.name === local && !r.decl && !r.shadow); return rs.length ? rs.every(r => r.parent.type === 'ExportSpecifier') ? 'reexport' : 'used' : 'none' }
    const add = (spec, node, names, dynamic = false) => rec.imports.push({ spec, to: resolve(spec, file), line: node.loc.start.line, dynamic, names })
    walk(ast, n => { switch (n.type) {
      case 'ImportDeclaration': add(n.source.value, n, n.specifiers.map(s => ({ name: s.type === 'ImportNamespaceSpecifier' ? '*' : s.type === 'ImportDefaultSpecifier' ? 'default' : strOf(s.imported), local: s.local.name })))
        for (const s of n.specifiers) { const u = use(s.local.name); if (u !== 'used') rec.unused.push({ name: s.local.name, line: n.loc.start.line, how: u === 'none' ? 'unused' : 're-export only' }) }; break
      case 'ExportNamedDeclaration': {
        if (n.source) add(n.source.value, n, n.specifiers.map(s => ({ name: strOf(s.local), local: strOf(s.exported) })))
        const d = n.declaration
        if (d) (d.declarations ? d.declarations.filter(x => !isMarker(x)).flatMap(x => patIds(x.id).map(i => [i, /^(Arrow)?FunctionExpression$/.test(x.init?.type) ? 'fn' : d.kind])) : [[d.id, d.type === 'ClassDeclaration' ? 'class' : 'fn']])
          .forEach(([i, kind]) => rec.exports.push({ name: i.name, kind, line: i.loc.start.line }))
        else n.specifiers.forEach(s => rec.exports.push({ name: strOf(s.exported), kind: n.source ? 'from' : 'reexport', line: s.loc.start.line })); break }
      case 'ExportAllDeclaration': add(n.source.value, n, [{ name: '*', local: n.exported ? strOf(n.exported) : '*' }]); rec.exports.push({ name: n.exported ? strOf(n.exported) : '*', kind: 'star', line: n.loc.start.line }); break
      case 'ExportDefaultDeclaration': rec.exports.push({ name: 'default', kind: 'default', line: n.loc.start.line }); break
      case 'ImportExpression': if (n.source.type === 'Literal') add(n.source.value, n, [{ name: '*', local: '*' }], true) } }) }
  return rec }
const scanAll = files => { const recs = [], bad = []
  for (const f of files) try { recs.push(scan(f)) } catch (e) { bad.push(fail(f, e)) }
  return { recs, bad } }

// ---- exports: what each module offers, and which of the given files take it ----
const exportsOf = (files, o) => { const { recs, bad } = scanAll(files), by = {}
  for (const r of recs) for (const i of r.imports) if (i.to) for (const n of i.names) (by[i.to + '\0' + n.name] ??= new Set()).add(r.file)
  const users = (file, name) => [...new Set([...(by[file + '\0' + name] || []), ...(by[file + '\0*'] || [])])]
  const data = recs.map(r => ({ file: r.file, count: r.exports.length, exports: r.exports.map(e => ({ ...e, usedBy: users(rel(path.resolve(r.file)), e.name) })) }))
  const text = data.map(f => f.file + '\n' + f.exports.map(e => `${e.name} ${e.kind} L${e.line} <- ${e.usedBy.join(',') || 'none'}`).join('\n')).join('\n')
  return { data: { files: data, problems: bad }, text: [problemsText(bad), text].filter(Boolean).join('\n'), fail: bad.length > 0 } }

// ---- deps: who imports whom ----
// default: per file its imports (a name that is never used, or only re-exported, is marked), then the cycles (static imports only) and the files nobody imports.
// --who-imports=<file>: the files that import it, with the names. --cycles / --unused: only that part.
const sccs = (nodes, edges) => { let t = 0; const idx = {}, low = {}, on = new Set(), st = [], out = []
  const go = v => { idx[v] = low[v] = t++; st.push(v); on.add(v)
    for (const w of edges[v] || []) { if (!(w in idx)) { go(w); low[v] = Math.min(low[v], low[w]) } else if (on.has(w)) low[v] = Math.min(low[v], idx[w]) }
    if (low[v] === idx[v]) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w) } while (w !== v); if (c.length > 1 || (edges[v] || []).includes(v)) out.push(c.reverse()) } }
  nodes.forEach(v => v in idx || go(v)); return out }
const deps = (files, o) => { const { recs, bad } = scanAll(files), names = recs.map(r => rel(path.resolve(r.file))), edges = {}
  recs.forEach((r, k) => { edges[names[k]] = [...new Set(r.imports.filter(i => i.to && !i.dynamic && names.includes(i.to)).map(i => i.to))] })
  const cycles = sccs(names, edges), imported = new Set(recs.flatMap(r => r.imports.map(i => i.to)))
  const unresolved = recs.flatMap(r => r.imports.filter(i => i.to === undefined).map(i => ({ file: r.file, line: i.line, msg: `missing ${i.spec}` })))
  const who = typeof o['who-imports'] === 'string' ? rel(path.resolve(o['who-imports'])) : null
  const data = { files: recs.map(r => ({ file: r.file, imports: r.imports.map(({ spec, to, line, dynamic, names }) => ({ spec, to, line, dynamic, names: names.map(n => n.local === n.name || n.local === '*' ? n.name : `${n.name} as ${n.local}`) })), unused: r.unused })),
    cycles, noImporter: names.filter(n => !imported.has(n)), unresolved, problems: bad }
  const sec = []
  if (who) { const ls = recs.flatMap(r => r.imports.filter(i => i.to === who).map(i => `${r.file}:${i.line} ${i.dynamic ? 'import()' : i.names.map(n => n.name).join(',')}`)); sec.push(ls.join('\n') || 'none') }
  else { const only = o.cycles || o.unused
    if (!only) for (const r of recs) sec.push(r.file + '\n' + r.imports.map(i => `${i.spec}${i.to === undefined ? ' MISSING' : ''}${i.dynamic ? ' dynamic' : ''}: ${i.names.map(n => n.name).join(',')}`).join('\n'))
    if (!only || o.unused) { const u = recs.flatMap(r => r.unused.map(x => `${r.file}:${x.line} ${x.name} ${x.how}`)); if (u.length || o.unused) sec.push(`unused-imports:\n${u.join('\n') || 'none'}`) }
    if (!only || o.cycles) sec.push(cycles.length ? 'cycles:\n' + cycles.map(c => [...c, c[0]].join(' > ')).join('\n') : 'cycles: none')
    if (!only) sec.push(`no-importer: ${data.noImporter.join(' ') || 'none'}`) }
  return { data, text: [problemsText([...bad, ...unresolved]), ...sec].filter(Boolean).join('\n'), fail: bad.length > 0 } }

// ---- size: where the lines are ----
// per file its lines, and the biggest top-level declarations (lines, and branches: if / ?: / && || ?? / loops / case / catch): the candidates for splitting a module
const BRANCH = /^(IfStatement|ConditionalExpression|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|CatchClause)$/
const branches = n => { let c = 0; walk(n, m => { if (BRANCH.test(m.type) || m.type === 'LogicalExpression' || m.type === 'SwitchCase' && m.test) c++ }); return c }
const size = (files, o) => { const top = +o.top > 0 ? +o.top : 10, fs_ = [], decls = [], bad = []
  for (const file of files) { const { src, err } = read(file); if (err) { bad.push(err); continue }
    let ast; try { ast = parse(src) } catch (e) { bad.push(fail(file, e)); continue }
    fs_.push({ file, lines: src.split('\n').length, statements: ast.body.length })
    for (const s of ast.body) { const d = inner(s)
      const add = (name, n) => decls.push({ file, name, line: n.loc.start.line, lines: n.loc.end.line - n.loc.start.line + 1, branches: branches(n) })
      if (d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration') add(d.id?.name || '(anonymous)', d)
      else if (d?.type === 'VariableDeclaration') d.declarations.filter(x => !isMarker(x)).forEach(x => add(patIds(x.id).map(i => i.name).join(', ') || '{…}', x)) } }
  fs_.sort((a, b) => b.lines - a.lines); decls.sort((a, b) => b.lines - a.lines)
  const text = [problemsText(bad), `files (${fs_.length}, ${fs_.reduce((t, f) => t + f.lines, 0)} lines): lines file statements`, ...fs_.slice(0, top).map(f => `${f.lines} ${f.file} ${f.statements}`),
    'declarations: lines branches file:line name', ...decls.slice(0, top).map(d => `${d.lines} ${d.branches} ${d.file}:${d.line} ${d.name}`)].filter(Boolean).join('\n')
  return { data: { files: fs_, declarations: decls, problems: bad }, text, fail: bad.length > 0 } }

module.exports = { check, outline, exports: exportsOf, deps, size, problemsText }
