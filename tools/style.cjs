// jscodeshift codemod (npx -y jscodeshift -t tools/style.cjs <files>), text-based so every comment stays where it is:
//  * top-level `function f(a){}` → declarator `f = (a) => {}` (not when it uses this / arguments / yield)
//  * a run of top-level const / let (and of `export const`) → ONE statement, comma first, 0 indent:   const\n  a = …\n, b = …
//  * view components (`X = { view() … }`: every property a function) go first, right after the imports
// shortcut: a view only moves when nothing runs while it is evaluated; a function moved into a const is no longer hoisted (a circular import may read it too early).
module.exports = (file, { jscodeshift: j }) => {
  const src = file.source, body = j(src).get().node.program.body
  if (!body.length) return src
  const text = (a, b) => src.slice(a, b)
  const plain = f => !f.generator && !j(f.body).find(j.ThisExpression).length && !j(f.body).find(j.Identifier, { name: 'arguments' }).length
  const head = text(0, body[0].start)                                        // the file header: pinned
  const units = body.map((s, i) => {
    const prev = i ? body[i - 1].end : body[0].start, gap = text(prev, s.start), nl = gap.indexOf('\n')
    const trail = i && nl >= 0 && gap.slice(0, nl).trim() ? gap.slice(0, nl).trim() : ''   // a comment after the previous statement on its line
    const lead = i ? gap.slice(trail ? nl : 0) : ''
    return { s, trail, blank: /\n[ \t]*\n/.test(lead), lead: lead.trim() } })
  const rest0 = text(body[body.length - 1].end, src.length), nl0 = rest0.indexOf('\n'), t0 = (nl0 < 0 ? rest0 : rest0.slice(0, nl0)).trim()
  const tail = t0 ? rest0.slice(nl0 < 0 ? rest0.length : nl0) : rest0
  units.forEach((u, i) => { if (i) { u.prevTrail = u.trail } })                      // `trail` read from the gap before a statement belongs to the one before it
  units.forEach((u, i) => { u.trail = i + 1 < units.length ? units[i + 1].prevTrail : t0 })
  const exp = s => s.type === 'ExportNamedDeclaration', inner = s => exp(s) ? s.declaration : s
  for (const u of units) { const d = inner(u.s)
    if (d?.type === 'FunctionDeclaration' && d.id && plain(d)) {
      const ps = d.params.length ? text(d.params[0].start, d.params[d.params.length - 1].end) : ''
      u.kind = 'const'; u.export = exp(u.s); u.decls = [{ view: false, text: `${d.id.name} = ${d.async ? 'async ' : ''}(${ps}) => ${text(d.body.start, d.body.end)}` }] }
    else if (d?.type === 'VariableDeclaration' && d.kind !== 'var') {
      u.kind = d.kind; u.export = exp(u.s)
      u.decls = d.declarations.map(x => ({ text: text(x.start, x.end), view: x.init?.type === 'ObjectExpression' && x.init.properties.some(p => p.key?.name === 'view') && x.init.properties.every(p => /Function/.test(p.value?.type) || p.method) })) } }
  const imports = units.filter(u => u.s.type === 'ImportDeclaration'), rest = units.filter(u => u.s.type !== 'ImportDeclaration')
  const view = u => u.decls?.every(d => d.view)
  const order = [...rest.filter(view), ...rest.filter(u => !view(u))]
  const out = []                                                              // [{ blank, parts: [lead, text, trail][], kind, export }]
  for (const u of [...imports, ...order]) { const p = out[out.length - 1], one = u.decls?.length ? [u] : null
    if (p?.decls && u.decls && p.kind === u.kind && p.export === u.export) { p.decls.push(...u.decls.map((d, k) => ({ ...d, lead: k ? '' : u.lead, trail: k == u.decls.length - 1 ? u.trail : '' }))); p.trail = '' }
    else out.push(u.decls ? { ...u, decls: u.decls.map((d, k) => ({ ...d, lead: k ? '' : u.lead, trail: k == u.decls.length - 1 ? u.trail : '' })), lead: u.lead, trail: '' } : u) }
  const fmt = u => u.decls
    ? (u.lead ? u.lead + '\n' : '') + (u.export ? 'export ' : '') + u.kind + '\n' + u.decls.map((d, k) => (k && d.lead ? d.lead + '\n' : '') + (k ? ', ' : '  ') + d.text + (d.trail ? '   ' + d.trail : '')).join('\n')
    : (u.lead ? u.lead + '\n' : '') + text(u.s.start, u.s.end) + (u.trail ? '   ' + u.trail : '')
  // first declarator's own lead was emitted above; for it, d.lead is the same text, so drop it there
  return head + out.map((u, i) => (i && u.blank ? '\n' : '') + (i ? '' : '') + fmt(u)).join('\n') + (tail.trim() ? '\n' + tail.trim() : '') + '\n' }
