// Parsing and the small analysis every command shares. acorn only (ES2024 modules, top-level await; no JSX / TS).
// shortcut: scopes are decided by names (a function, block, loop head or catch that declares the same name), not by a full binding analysis; upgrade to eslint-scope when a use must be exact.
const acorn = require('acorn'), fs = require('fs')
const ZWJ = '‍'

// The source of a file as one or more programs: a script file is one; an .html file gives each inline <script> blank-padded, so every offset and line stays the file's own.
const programs = file => { const src = fs.readFileSync(file, 'utf8')
  if (!/\.html?$/i.test(file)) return [src]
  return [...src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\bsrc\s*=/.test(m[1]) && m[2].trim())
    .map(m => { const at = m.index + m[0].indexOf('>') + 1; return src.slice(0, at).replace(/[^\n]/g, ' ') + m[2] }) }

// A module first, a classic script when that fails (the module error is the one reported). Comments hang off `ast.comments`, not enumerable: a walk never meets them.
const parse = src => { const comments = [], o = { ecmaVersion: 'latest', locations: true, allowHashBang: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true, onComment: comments }
  let ast
  try { ast = acorn.parse(src, { ...o, sourceType: 'module' }) } catch (e) { comments.length = 0; try { ast = acorn.parse(src, { ...o, sourceType: 'script' }) } catch { throw e } }
  return Object.defineProperty(ast, 'comments', { value: comments }) }
const where = e => e.loc ? `${e.loc.line}:${e.loc.column + 1}: ${e.message.replace(/ \(\d+:\d+\)$/, '')}` : e.message

// f(node, ancestors) in source order; false skips the children. `ancestors` is live: copy it to keep it.
const walk = (n, f, anc = []) => { if (f(n, anc) === false) return
  anc.push(n)
  for (const k in n) { const v = n[k]; if (k === 'loc' || !v || typeof v !== 'object') continue
    if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && walk(c, f, anc)); else if (typeof v.type === 'string') walk(v, f, anc) }
  anc.pop() }

const isFn = n => /Function/.test(n.type)

// the identifiers a pattern binds
const patIds = (p, out = []) => { switch (p?.type) {
  case 'Identifier': out.push(p); break
  case 'ObjectPattern': p.properties.forEach(x => patIds(x.type === 'RestElement' ? x.argument : x.value, out)); break
  case 'ArrayPattern': p.elements.forEach(x => patIds(x, out)); break
  case 'AssignmentPattern': patIds(p.left, out); break
  case 'RestElement': patIds(p.argument, out) }
  return out }

// every identifier node that declares a name (a variable, parameter, function / class name, catch parameter, import)
const declIds = root => { const s = new Set()
  walk(root, n => { const add = p => patIds(p).forEach(i => s.add(i))
    if (n.type === 'VariableDeclarator') add(n.id)
    else if (isFn(n)) { n.params.forEach(add); n.id && s.add(n.id) }
    else if (/^Class(Declaration|Expression)$/.test(n.type)) n.id && s.add(n.id)
    else if (n.type === 'CatchClause') add(n.param)
    else if (/^Import(Default|Namespace)?Specifier$/.test(n.type)) s.add(n.local) })
  return s }

// the names one scope-making node declares (cached): a function (parameters, `var`s), a block (let / const / class / function), a loop head, a catch
const scopes = new WeakMap()
const declaredIn = n => { let s = scopes.get(n); if (s) return s
  scopes.set(n, s = new Set())
  const add = p => patIds(p).forEach(i => s.add(i.name)), decl = d => d.type === 'VariableDeclaration' ? d.declarations.forEach(x => add(x.id)) : d.id && s.add(d.id.name)
  if (isFn(n)) { n.params.forEach(add); if (n.type !== 'ArrowFunctionExpression') s.add('arguments'); if (n.type === 'FunctionExpression' && n.id) s.add(n.id.name)
    walk(n.body, m => { if (m !== n.body && isFn(m)) return false; if (m.type === 'VariableDeclaration' && m.kind === 'var') decl(m) }) }
  else if (n.type === 'BlockStatement' || n.type === 'StaticBlock') n.body.forEach(d => { if (/^(Class|Function)Declaration$/.test(d.type) || d.type === 'VariableDeclaration' && d.kind !== 'var') decl(d) })
  else if (n.type === 'CatchClause') n.param && add(n.param)
  else if (/^For(In|Of)?Statement$/.test(n.type)) { const d = n.init || n.left; if (d?.type === 'VariableDeclaration' && d.kind !== 'var') decl(d) }
  return s }
const scopeNode = n => isFn(n) || /^(BlockStatement|StaticBlock|CatchClause|For(In|Of)?Statement)$/.test(n.type)

// The uses of names under `root`: { name, node, parent, decl (it declares), shadow (a scope inside `root` declares the same name), eager (outside every function: it runs while the module loads) }.
// Not a use: a member's property, a non-shorthand key, an import's / export's outer name, a label.
const refs = root => { const decls = declIds(root), out = []
  walk(root, (n, anc) => { if (n.type !== 'Identifier') return
    const q = anc[anc.length - 1]
    if (q) { if (q.type === 'MemberExpression' && q.property === n && !q.computed) return
      if (/^(Property|MethodDefinition|PropertyDefinition)$/.test(q.type) && q.key === n && !q.computed) return
      if (/^(LabeledStatement|BreakStatement|ContinueStatement)$/.test(q.type) || q.type === 'MetaProperty') return
      if (q.type === 'ImportSpecifier' && q.imported === n && q.local !== n) return
      if (q.type === 'ExportSpecifier' && (q.exported === n && q.local !== n || anc[anc.length - 2]?.source)) return
      if (q.type === 'ExportAllDeclaration') return }
    out.push({ name: n.name, node: n, parent: q, decl: decls.has(n), shadow: anc.some(a => scopeNode(a) && declaredIn(a).has(n.name)), eager: !anc.some(isFn) }) })
  return out }

module.exports = { ZWJ, programs, parse, where, walk, isFn, patIds, declIds, refs }
