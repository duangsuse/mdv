// jscodeshift codemod (npx -y jscodeshift -t tools/style.cjs <files>), text-based so every comment stays where it is:
//  * top-level `function f(a){}` → declarator `f = (a) => {}` (not when it uses this / arguments / yield)
//  * a run of top-level const / let of one class (and of `export const`) → ONE statement, comma first, 0 indent. Its first line is the class marker, so no real line is special:
//        const\n  vars = 'fn'\n, close = () => …\n, outside = e => …          (class: 'view' | 'fn' | 'init' | 'initial'; the names va+U+200D+rs, va+U+200D+U+200D+rs … stack one more ZWJ (U+200D, an identifier part) per run, in file order)
//    The marker is added, or corrected when the class changed, every run.
//  * views (a capitalised name) go first, right after the imports, then the functions: both are moved up, wherever they were (see `rank`)
// shortcut: a capitalised declarator is class 'view' but only moves to the front when nothing runs while it is evaluated (a component object / a function); a function moved into a const is no longer hoisted (a circular import may read it too early); `var` and a destructuring declarator are left to class 'init'.
module.exports = (file, { jscodeshift: j }) => {
  const src = file.source, body = j(src).get().node.program.body
  if (!body.length) return src
  const text = (a, b) => src.slice(a, b)
  const plain = f => !f.generator && !j(f.body).find(j.ThisExpression).length && !j(f.body).find(j.Identifier, { name: 'arguments' }).length
  const exp = s => s.type === 'ExportNamedDeclaration', inner = s => exp(s) ? s.declaration : s
  const marker = x => /^(va\u200D*rs|vars(\d+|\u200D*))$/.test(x.id.name) && typeof x.init?.value === 'string'            // an earlier run's class marker: dropped, then written again
  const fn = x => /^(Arrow)?FunctionExpression$/.test(x.init?.type)
  const lazy = x => fn(x) || x.init?.type === 'ObjectExpression' && x.init.properties.every(p => /Function/.test(p.value?.type) || p.method)   // evaluating it runs nothing: it may move
  const view = x => /^[A-Z]/.test(x.id?.name || '') && !/^[A-Z0-9_$]{2,}$/.test(x.id.name)              // a capital first letter (Settings, Host, T): not an ALL_CAPS constant
  const head = text(0, body[0].start)                                              // the file header: pinned
  const rest0 = text(body[body.length - 1].end, src.length), nl0 = rest0.indexOf('\n'), t0 = (nl0 < 0 ? rest0 : rest0.slice(0, nl0)).trim()
  const tail = t0 ? rest0.slice(nl0 < 0 ? rest0.length : nl0) : rest0
  const gaps = body.map((s, i) => { const gap = i ? text(body[i - 1].end, s.start) : '', nl = gap.indexOf('\n')
    const trail = i && nl >= 0 ? gap.slice(0, nl).trim() : ''                       // a comment after the previous statement, on its line
    return { trail, lead: gap.slice(trail ? nl : 0).trim(), blank: /\n[ \t]*\n/.test(gap.slice(trail ? nl : 0)) } })
  const comments = g => { const cut = g.indexOf('\n'), cs = [...g.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)].map(m => ({ t: m[0].trim(), first: cut < 0 || m.index < cut }))   // a gap holds only space, one comma, comments
    return { trail: cs.filter(c => c.first).map(c => c.t).join(' '), lead: cs.filter(c => !c.first).map(c => c.t).join('\n') } }
  const items = []                                                                // a declarator: { kind, exp, cls, text, lead, trail, blank } · another statement: { raw, imp, lead, trail, blank }
  body.forEach((s, i) => { const d = inner(s), g = gaps[i], trail = i + 1 < body.length ? gaps[i + 1].trail : t0
    let ds
    if (d?.type === 'FunctionDeclaration' && d.id && plain(d)) {
      const ps = d.params.length ? text(d.params[0].start, d.params[d.params.length - 1].end) : ''
      ds = [{ cls: 'fn', text: `${d.id.name} = ${d.async ? 'async ' : ''}(${ps}) => ${text(d.body.start, d.body.end)}`, lead: g.lead, trail }] }
    else if (d?.type === 'VariableDeclaration' && d.kind !== 'var') {
      const xs = d.declarations, between = xs.map((x, k) => k ? comments(text(xs[k - 1].end, x.start)) : { lead: g.lead })   // the comments in a gap between two declarators: the first line ends the one before, the rest lead the next
      let carry = []; ds = []
      xs.forEach((x, k) => { const lead = between[k].lead, tr = k + 1 < xs.length ? between[k + 1].trail : trail
        if (marker(x)) return carry.push(lead, tr)                               // the marker goes, its comments stay (on the next line)
        ds.push({ cls: d.kind === 'let' ? 'initial' : view(x) ? 'view' : fn(x) ? 'fn' : 'init', up: view(x) && lazy(x), text: text(x.start, x.end), lead: [...carry, lead].filter(Boolean).join('\n'), trail: tr }); carry = [] }) }
    if (!ds) return items.push({ raw: text(s.start, s.end), imp: s.type === 'ImportDeclaration', ...g, trail })
    ds.forEach((x, k) => items.push({ kind: d.kind || 'const', exp: exp(s), ...x, blank: !k ? g.blank : false })) })
  // the layout: imports · views · functions (each: `export` first, so a run is one statement) · the rest as it was. A view / function evaluates nothing when the module loads: moving it up can only make a name available earlier.
  const rank = x => x.imp ? 0 : x.up ? 2 + !x.exp : x.cls == 'fn' ? 4 + !x.exp : 6
  const order = items.map((x, i) => [rank(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(a => a[2])
  const out = []
  for (const x of order) { const p = out[out.length - 1]
    if (x.raw || !p || p.raw || p.kind != x.kind || p.exp != x.exp || p.cls != x.cls) out.push(x.raw ? x : { kind: x.kind, exp: x.exp, cls: x.cls, items: [x], blank: true })
    else p.items.push(x) }
  let n = 0
  const fmt = u => u.raw ? (u.lead ? u.lead + '\n' : '') + u.raw + (u.trail ? '   ' + u.trail : '')
    : (u.exp ? 'export ' : '') + u.kind + `\n  va${'\u200D'.repeat(++n)}rs = '${u.cls}'\n` + u.items.map(x => (x.lead ? x.lead + '\n' : '') + ', ' + x.text + (x.trail ? '   ' + x.trail : '')).join('\n')
  return head + out.map((u, i) => (i && (!u.raw || u.blank) ? '\n' : '') + fmt(u)).join('\n') + (tail.trim() ? '\n' + tail.trim() : '') + '\n' }
