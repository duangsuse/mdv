#!/usr/bin/env node
// Static-analysis and layout CLI for plain JavaScript projects (ES modules or scripts; acorn is the only dependency). Nothing in it knows the project it runs on.
// Files may be directories (searched for .js .mjs .cjs, skipping node_modules, dot folders and *.min.js; `deps` and `exports` also take .html, reading its inline <script>s).
// Exit code: 0 fine · 1 a problem was found (printed as file:line:col: message) · 2 a wrong command line.
const fs = require('fs'), path = require('path')
const { format } = require('./lib/layout.cjs'), q = require('./lib/query.cjs')

const USAGE = `usage: node tools/js.cjs <command> [options] <files or folders>   (folders: .js .mjs .cjs, no node_modules / dot dirs / *.min.js)
  fmt [--write]       top-level layout: const / let runs grouped by class (view, fn, init-table, init, initial) one comma-first statement each, views and functions first, init-must-inline expanded. Without --write: lists the files it would change (exit 1).
                      Nothing is written if any file fails (parse error, or a rewrite that would lose a comment).
  check [--forbid-import=<regex>]
                      parse errors, stray invisible characters in identifiers, imports whose text matches the regex
  outline             top-level groups per file as fmt leaves them: from-to, class, names; for a repeated class whether it can join the earlier group (up@L / down@L / stays@L)
  size [--top=N]      longest files and top-level declarations (lines, branches): where to look for modules worth splitting
  exports             per file: exported names, kind, which given files import each
  deps [--who-imports=<file>] [--cycles] [--unused]
                      import graph (.html inline scripts too): imports per file, unused / re-export-only names, cycles, files nobody imports, missing targets
--json: same result as compact JSON. Exit: 0 ok, 1 problem found, 2 bad command line. Problems: file:line:col msg.`
const [cmd, ...rest] = process.argv.slice(2), o = {}, args = []
for (const a of rest) { const m = /^--([\w-]+)(?:=(.*))?$/.exec(a); m ? o[m[1]] = m[2] ?? true : args.push(a) }
const die = (msg, code = 2) => { console.error(msg); process.exit(code) }

const expand = (list, html) => list.flatMap(p => { let st; try { st = fs.statSync(p) } catch { die(`${p}: no such file or folder`) }
  if (!st.isDirectory()) return [p]
  return fs.readdirSync(p, { withFileTypes: true }).filter(e => !/^(node_modules|\..*)$/.test(e.name)).flatMap(e => { const f = path.join(p, e.name)
    return e.isDirectory() ? expand([f], html) : /\.(c|m)?js$/.test(e.name) && !/\.min\.js$/.test(e.name) || html && /\.html?$/.test(e.name) ? [f] : [] }) })

const fmt = files => { const res = files.map(file => ({ file, src: fs.readFileSync(file, 'utf8') })).map(x => ({ ...x, ...format(x.src) }))
  const problems = res.flatMap(r => (r.problems || []).map(p => ({ file: r.file, ...p }))), changed = res.filter(r => r.text != null && r.text !== r.src)
  if (o.write && !problems.length) for (const r of changed) fs.writeFileSync(r.file, r.text)
  const names = changed.map(r => r.file)
  return { data: { changed: names, written: !!o.write && !problems.length, problems },
    text: [q.problemsText(problems), names.length ? `${o.write && !problems.length ? 'formatted' : 'would change'}: ${names.join(' ')}` : ''].filter(Boolean).join('\n'),
    fail: problems.length > 0 || !o.write && names.length > 0 } }

const commands = { fmt, check: q.check, outline: q.outline, size: q.size, exports: q.exports, deps: q.deps }
if (!commands[cmd]) die(USAGE, cmd && cmd !== '--help' && cmd !== 'help' ? 2 : 0)
const files = expand(args, cmd === 'deps' || cmd === 'exports')
if (!files.length) die(`${cmd}: no files given\n\n${USAGE}`)
const r = commands[cmd](files, o)
if (o.json) console.log(JSON.stringify(r.data)); else console.log(r.text || 'ok')
process.exit(r.fail ? 1 : 0)
