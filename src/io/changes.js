// Session changes and the chat's IO: every write / edit the chat's tools make is remembered against what it replaced, so the reader sees "+a −b" per file
// (top right of the chat) and can take any of them back. The ledger survives reloads (IndexedDB); Ctrl+J / a new session accepts what is in it.
//   files[path] = { key: "分类/文", base: text | null (the file did not exist), from: 'folder' | 'web' | null, now, add, del }
import { sh, kv } from './sh.js'
import { inf, reader, WORK } from '../kit.js'                             // the chat's side of the seam: the reader only through `reader`

export const changes = { files: {}, open: false }
const ready = kv.get(inf.key).then(f => { if (f) { changes.files = { ...f, ...changes.files }; m.redraw() } })   // a change recorded before this arrived is kept
const keep = () => ready.then(() => kv.set(inf.key, Object.keys(changes.files).length ? changes.files : null))

// line counts (insertions, deletions) by Myers' O(ND) walk after trimming what both sides share
const linesOf = t => t ? t.replace(/\n$/, '').split('\n') : []
export const delta = (x, y) => {
  const a = linesOf(x), b = linesOf(y); let s = 0, e = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e), n = A.length, k = B.length, max = n + k, v = new Int32Array(2 * max + 3)
  let d = 0
  search: for (; d <= max; d++) for (let i = -d; i <= d; i += 2) {
    let px = i === -d || (i !== d && v[max + i - 1] < v[max + i + 1]) ? v[max + i + 1] : v[max + i - 1] + 1, py = px - i
    while (px < n && py < k && A[px] === B[py]) { px++; py++ }
    v[max + i] = px; if (px >= n && py >= k) break search }
  const common = (max - d) / 2; return { add: k - common, del: n - common } }

export const totals = () => Object.values(changes.files).reduce((t, c) => ({ add: t.add + c.add, del: t.del + c.del }), { add: 0, del: 0 })

// `before` is what sh.read gave just before the write; only the first touch of a file fixes its base
export const record = (file, key, before, now) => {
  let c = changes.files[file]
  if (!c) { if (before.text === now) return; c = changes.files[file] = { key, base: before.text, from: before.from } }
  Object.assign(c, { now }, delta(c.base ?? '', now))
  if (c.base === now) delete changes.files[file]                         // edited back to where it started
  keep() }

export const revert = async file => { const c = changes.files[file]; if (!c) return
  if (c.from === 'folder') await sh.set(file, c.base)                    // the folder had its own copy: put that back
  else { await sh.rm(file)
    if (!WORK.test(reader.catOf(c.key))) await sh.rm(file.slice(0, file.lastIndexOf('/'))).catch(() => {}) }   // our copy was the only one in the folder: removing it uncovers the web version (or nothing); a copy-on-write folder left empty goes too
  if (c.base == null) reader.removeDoc(c.key)                                   // a document the chat made: it leaves the drawer
  else reader.put(c.key, c.base)
  delete changes.files[file]; keep(); m.redraw() }
export const revertAll = async () => { for (const f of Object.keys(changes.files)) await revert(f) }
export const accept = () => { const n = Object.keys(changes.files).length; changes.files = {}; changes.open = false; keep(); return n }
export const forget = cats => { for (const [f, c] of Object.entries(changes.files)) if (cats.includes(reader.catOf(c.key))) delete changes.files[f];
  keep() }   // those folders were finished (moved away / deleted)

// ---- the chat's writes: every file it changes goes through `save`, every work folder it finishes through `finish` ----
export const made = new Set()                                                   // files this session created or already got approval for: writing them again needs none
export const isTmp = p => p[0]?.toLowerCase() === 'tmp'                         // tmp/…: the agent's scratch, any depth, never shown by the reader nor kept in the ledger
// key: the document ("分类/文"), or null for a scratch file. On disk, then the ledger, then the drawer (index.json is never touched).
export const save = async (file, key, before, text) => { await sh.set(file, text); made.add(file)
  if (key) { record(file, key, before, text); reader.addDoc(key, text) } }

// finish-dirs: en.PNP → <root minus />-en/PNP/ (a docs root of its own, so it is a doc* folder the setup dialog offers) · my.目录 → 目录/ in this same root (only the prefix goes) · tmp is deleted
export const aim = d => { if (d.toLowerCase() === 'tmp') return { del: true }; const [prefix, ...rest] = d.split('.'), cat = rest.join('.')
  return prefix.toLowerCase() === 'my' ? { here: true, cat } : { root: reader.root.replace(/\/$/, '') + '-' + prefix + '/', cat } }
export const dirsOf = a => [].concat(a.dirs ?? []).map(d => String(d).replace(/^\/+|\/+$/g, '')).filter((d, i, l) => d && l.indexOf(d) === i)
// ask() → the reader's yes / no; refused: throws. Every check runs before anything moves.
export const finish = async (dirs, ask) => { if (!dirs.length) throw new Error('finish-dirs: dirs is empty')
  const plan = [], root = reader.root, indexes = new Map()                          // indexes: each target root's index.json, read (and parsed) once — a bad one fails now, before anything moves
  const indexOf = async r => { if (!indexes.has(r)) { const t = (await sh.read(r + 'index.json', false)).text
      try { indexes.set(r, t == null ? { ...reader.site } : JSON.parse(t)) } catch { throw new Error(`${r}index.json is not valid JSON`) } }   // a new root carries the site settings along
    return indexes.get(r) }
  for (const d of dirs) { if (!WORK.test(d)) throw new Error(`${d}: only prefix.分类, my.目录 and tmp can be finished`)
    const to = aim(d), files = to.del ? await sh.find(root + d + '/') : (await sh.ls(root + d + '/', false)).filter(x => x.endsWith('.md')).map(x => x.slice(0, -3))
    if (to.del ? !files.length : !(d in reader.cats)) throw new Error('no such folder: ' + d)
    if (to.here && (to.cat in reader.cats || (await sh.ls(root + to.cat + '/', false)).length)) throw new Error(`${to.cat}/ already exists`)
    if (!to.del && !to.here) { await indexOf(to.root)
      for (const f of files) if ((await sh.read(to.root + to.cat + '/' + f + '.md', false)).text != null) throw new Error(`${to.root}${to.cat}/${f}.md already exists`) }   // nothing moves if anything would be overwritten
    plan.push({ d, to, files }) }
  if (!await ask()) throw new Error('refused by the reader')
  const said = []; let failed = null
  const gone = d => { reader.dropCats([d]); forget([d]); for (const f of [...made]) if (f.startsWith(root + d + '/')) made.delete(f) }
  for (const { d, to, files } of plan) {                                           // one folder at a time: disk, then the reader's memory of it, so a failure leaves both in step
    const order = reader.cats[d] || [], landed = []
    try {
      if (to.del) { await sh.rm(root + d, true); said.push(`deleted ${d}/ (${files.length} files)`) }
      else if (to.here) { await sh.mv(root + d, root + to.cat); said.push(`${d}/ → ${to.cat}/ (${files.length} docs)`)
        for (const f of [...new Set([...order.filter(t => files.includes(t)), ...files])]) landed.push([f, await sh.cat(root + to.cat + '/' + f + '.md')]) }
      else { await sh.mv(root + d, to.root + to.cat)
        const j = await indexOf(to.root); j[to.cat] = [...new Set([...(j[to.cat] || []), ...order.filter(t => files.includes(t)), ...files])]
        await sh.set(to.root + 'index.json', JSON.stringify(j, null, 1)); said.push(`${d}/ → ${to.root}${to.cat}/ (${files.length} docs)`) } }
    catch (e) { failed = `${d}: ${e.message}`
      if (!(await sh.ls(root + d + '/', false)).length && !to.del) gone(d);
      break }   // (a folder already moved away but not yet indexed is gone from disk: the drawer drops it too)
    gone(d)
    if (to.here) { reader.addCat(to.cat); for (const [f, t] of landed) reader.addDoc(to.cat + '/' + f, t ?? '') } }
  const text = said.join('\n') + (plan.some(x => x.to.root) && !failed ? '\nnew docs roots can be chosen in the setup dialog (right-click TLDR, or >>set)' : '')
  if (failed) throw new Error((text ? text + '\n' : '') + 'stopped at ' + failed + (said.length ? ' (the folders above were finished, the rest untouched)' : ''))
  return text }
