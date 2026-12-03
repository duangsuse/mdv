// The top-level layout rules, text-based so every comment stays where it is (statements are cut out of the source by offset and put back in order).
//  * top-level `function f(a){}` → declarator `f = (a) => {}` (not when it uses this / arguments / new.target, or is a generator)
//  * a run of top-level const / let of one class (and of `export const`) → ONE statement, comma first, 0 indent. Its first line is the class marker, so no real line is special:
//        const\n  vars = 'fn'\n, close = () => …\n, outside = e => …
//    a multi-line declarator is set off by a blank line above (unless it is the first, right under the marker) and below.
//    class: 'view' (a capitalised name) | 'fn' (a function) | 'init-table' (= {} / [] / a literal) | 'init' (the rest of the consts) | 'initial' (let).
//    The marker's name is va+rs with one ZWJ (U+200D, an identifier part) more per run, in file order; it is added, or corrected when the class changed, every run.
//  * 'init-must-inline' is a class you write, not one it finds: those declarators (only `a = b.c.d` name chains and literals) are removed and every use of the name in the file becomes the expression;
//    a use that a local of the same name shadows is left alone; anything else is an error.
//  * views go first, right after the imports, then the functions: both are moved up, wherever they were (see `rank`)
// shortcut: a capitalised declarator is class 'view' but only moves to the front when nothing runs while it is evaluated (a component object / a function); a function moved into a const is no longer hoisted
// (a circular import may read it too early); a `var` and a destructuring declarator are left as they are.
const { ZWJ, parse, walk, refs } = require('./ast.cjs')

const MARKER = new RegExp(`^(va${ZWJ}*rs|vars(\\d+|${ZWJ}*))$`)   // `vars1` / `vars` are older spellings: dropped, then written again
const isMarker = x => x.id?.type === 'Identifier' && MARKER.test(x.id.name) && typeof x.init?.value === 'string'
const exp = s => s.type === 'ExportNamedDeclaration', inner = s => exp(s) ? s.declaration : s
const isFnInit = x => /^(Arrow)?FunctionExpression$/.test(x.init?.type)
const lazy = x => isFnInit(x) || x.init?.type === 'ObjectExpression' && x.init.properties.every(p => /Function/.test(p.value?.type) || p.method)   // evaluating it runs nothing: it may move
const isView = x => /^[A-Z]/.test(x.id?.name || '') && !/^[A-Z0-9_$]{2,}$/.test(x.id.name)   // a capital first letter (Settings, Host, T): not an ALL_CAPS constant
const lit = n => n?.type === 'Literal' || n?.type === 'TemplateLiteral' && !n.expressions.length || n?.type === 'UnaryExpression' && /^[-+!]$/.test(n.operator) && lit(n.argument)
const chain = n => n?.type === 'Identifier' || n?.type === 'MemberExpression' && !n.computed && chain(n.object)
const isTable = x => /^(Object|Array)Expression$/.test(x.init?.type) || lit(x.init)
const plain = f => { if (f.generator) return false
  let ok = true; walk(f.body, n => { if (n.type === 'ThisExpression' || n.type === 'MetaProperty' || n.type === 'Identifier' && n.name === 'arguments') ok = false }); return ok }

// pass 1: remove the 'init-must-inline' declarations, writing their expressions where the names were used
const inline = (src, problems) => { const ast = parse(src), names = {}, edits = []
  const marked = ast.body.filter(s => s.type === 'VariableDeclaration' && s.kind === 'const' && isMarker(s.declarations[0]) && s.declarations[0].init.value === 'init-must-inline')
  if (!marked.length) return src
  for (const s of marked) { edits.push([s.start, s.end, ''])
    for (const x of s.declarations.slice(1)) { if (x.id.type === 'Identifier' && (chain(x.init) || lit(x.init))) names[x.id.name] = x.init
      else problems.push({ line: x.loc.start.line, col: x.loc.start.column + 1, msg: `init-must-inline: ${src.slice(x.start, x.end).slice(0, 60)} is neither a name chain nor a literal` }) } }
  const inside = n => marked.some(s => n.start >= s.start && n.end <= s.end)
  const expr = (name, seen = []) => { const n = names[name]; let r = n; while (r.type === 'MemberExpression') r = r.object        // the root of a chain may itself be an inline name
    return r.type === 'Identifier' && names[r.name] && r.name !== name && !seen.includes(r.name) ? expr(r.name, [...seen, name]) + src.slice(r.end, n.end) : src.slice(n.start, n.end) }
  for (const r of refs(ast)) { const n = r.node, q = r.parent
    if (!names[r.name] || r.decl || r.shadow || inside(n)) continue
    if (q.type === 'ExportSpecifier') { problems.push({ line: n.loc.start.line, col: n.loc.start.column + 1, msg: `init-must-inline: ${r.name} is exported` }); continue }
    edits.push([n.start, n.end, q.type === 'Property' && q.shorthand && q.value === n ? `${r.name}: ${expr(r.name)}` : expr(r.name)]) }
  let out = src; for (const [a, b, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, a) + t + out.slice(b)
  return out }

// pass 2: the layout
const layout = src => { const body = parse(src).body
  if (!body.length) return src
  const text = (a, b) => src.slice(a, b)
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
        if (isMarker(x)) return carry.push(lead, tr)                               // the marker goes, its comments stay (on the next line)
        ds.push({ cls: d.kind === 'let' ? 'initial' : isView(x) ? 'view' : isFnInit(x) ? 'fn' : isTable(x) ? 'init-table' : 'init', up: isView(x) && lazy(x), text: text(x.start, x.end), lead: [...carry, lead].filter(Boolean).join('\n'), trail: tr }); carry = [] }) }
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
  const many = x => x.text.includes('\n')                                         // a multi-line item has a blank line before and after it (the marker is not an item)
  const fmt = u => u.raw ? (u.lead ? u.lead + '\n' : '') + u.raw + (u.trail ? '   ' + u.trail : '')
    : (u.exp ? 'export ' : '') + u.kind + `\n  va${ZWJ.repeat(++n)}rs = '${u.cls}'\n` + u.items.map((x, i) => (i && (many(x) || many(u.items[i - 1])) ? '\n' : '') + (x.lead ? x.lead + '\n' : '') + ', ' + x.text + (x.trail ? '   ' + x.trail : '')).join('\n')
  return head + out.map((u, i) => (i && (!u.raw || u.blank) ? '\n' : '') + fmt(u)).join('\n') + (tail.trim() ? '\n' + tail.trim() : '') + '\n' }

// The comments of a source, as texts in order: the rewrite only moves them, so the same texts must come back.
const commentsOf = src => parse(src).comments.map(c => src.slice(c.start, c.end)).sort()

// → { text } the formatted source, or { problems: [{ line, col, msg }] }. Nothing is returned that does not parse, or that lost a comment.
const format = src => { const problems = []
  try { const mid = inline(src, problems); if (problems.length) return { problems }
    const text = layout(mid), a = commentsOf(src), b = commentsOf(text)
    const lost = a.filter(c => { const k = b.indexOf(c); if (k < 0) return true; b.splice(k, 1) })
    if (lost.length) return { problems: [{ line: 1, col: 1, msg: `the rewrite would lose ${lost.length} comment(s), the first: ${lost[0].slice(0, 70)}` }] }
    return { text } }
  catch (e) { return { problems: [{ line: e.loc?.line || 1, col: (e.loc?.column ?? 0) + 1, msg: e.message.replace(/ \(\d+:\d+\)$/, '') }] } } }

module.exports = { MARKER, isMarker, exp, inner, format }
