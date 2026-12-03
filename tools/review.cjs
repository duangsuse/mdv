// node tools/review.cjs check <files>    — a ZWJ (U+200D) inside an identifier is an error `file:line:col` (exit 1), except in the class marker `va‍rs = '…'` that style.cjs writes
// node tools/review.cjs outline <files>  — the top-level layout of each file after style.cjs: one line per statement group (class, line range, size), the names in it; what the AI is told after a commit
// shortcut: parse only (jscodeshift's parser), no scope analysis; the outline shows top-level statements, never what is inside a function.
const j = require('jscodeshift'), fs = require('fs')
const ZWJ = '‍', marker = /^va‍*rs$/
const parse = f => j(fs.readFileSync(f, 'utf8')).get().node.program.body
const isMarker = d => d?.id?.type === 'Identifier' && marker.test(d.id.name) && typeof d.init?.value === 'string'
const [mode, ...files] = process.argv.slice(2)
if (mode === 'check') {
  let bad = 0
  for (const f of files) j(fs.readFileSync(f, 'utf8')).find(j.Identifier).forEach(p => {
    if (!p.node.name.includes(ZWJ) || p.parent.node.type === 'VariableDeclarator' && p.parent.node.id === p.node && isMarker(p.parent.node)) return
    const { line, column } = p.node.loc.start; bad++
    console.error(`${f}:${line}:${column + 1}: U+200D (ZWJ) in the identifier ${JSON.stringify(p.node.name)}: only the class marker va${ZWJ}rs = '…' may have it`) })
  process.exit(bad ? 1 : 0) }
if (mode === 'outline') {
  const NAMES = 6
  for (const f of files) { const out = [], seen = {}
    for (const s of parse(f)) { const exp = s.type === 'ExportNamedDeclaration', d = exp ? s.declaration : s, a = s.loc.start.line, b = s.loc.end.line
      const prev = out[out.length - 1], kind = d?.type === 'VariableDeclaration' ? d.kind : ''
      if (kind && isMarker(d.declarations[0])) {
        const cls = d.declarations[0].init.value, names = d.declarations.slice(1).map(x => x.id.name || '{…}')
        out.push({ head: `${exp ? 'export ' : ''}${kind} vars// ${cls}`, a, b, names }); const k = `${exp ? 'export ' : ''}${kind} ${cls}`; seen[k] = (seen[k] || 0) + 1 }
      else { const head = s.type === 'ImportDeclaration' ? 'import' : kind ? `${kind} (no class marker yet)` : s.type === 'ExpressionStatement' ? 'expr' : s.type.replace(/Declaration|Statement/, '').toLowerCase()
        if (prev && !prev.names && prev.head === head) prev.b = b; else out.push({ head, a, b }) } }
    console.log(`//== ${f} ==//`)
    for (const o of out) { console.log(`${o.head}, L${o.a}~L${o.b}, ${o.b - o.a + 1} lines`)
      if (o.names) console.log(`  {${o.names.slice(0, NAMES).join(', ')}${o.names.length > NAMES ? ' ..' : ''}}`) }
    const dup = Object.entries(seen).filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`)
    if (dup.length) console.log(`!! the same class appears more than once: ${dup.join(', ')}`) } }
