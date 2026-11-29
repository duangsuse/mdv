// Session changes: every write / edit the chat's tools make is remembered against what it replaced, so the reader sees "+a −b" per file
// (top right of the chat) and can take any of them back. The ledger survives reloads (IndexedDB); Ctrl+J / a new session accepts what is in it.
//   files[path] = { key: "分类/文", base: text | null (the file did not exist), from: 'folder' | 'web' | null, now, add, del }
import { sh, kv } from './sh.js'
import { reader, WORK, ns } from './kit.js'                             // the chat's side of the seam: the reader only through `reader`

export const changes = { files: {}, open: false }
const KEY = ns + 'changes'                                               // one ledger per docs root (the default root keeps the old key)
const ready = kv.get(KEY).then(f => { if (f) { changes.files = { ...f, ...changes.files }; m.redraw() } })   // a change recorded before this arrived is kept
const keep = () => ready.then(() => kv.set(KEY, Object.keys(changes.files).length ? changes.files : null))

// line counts (insertions, deletions) by Myers' O(ND) walk after trimming what both sides share
const linesOf = t => t ? t.replace(/\n$/, '').split('\n') : []
const delta = (x, y) => {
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
  else { await sh.rm(file); if (!WORK.test(reader.catOf(c.key))) await sh.rm(file.slice(0, file.lastIndexOf('/'))).catch(() => {}) }   // our copy was the only one in the folder: removing it uncovers the web version (or nothing); a copy-on-write folder left empty goes too
  if (c.base == null) reader.removeDoc(c.key)                                   // a document the chat made: it leaves the drawer
  else reader.put(c.key, c.base)
  delete changes.files[file]; keep(); m.redraw() }
export const revertAll = async () => { for (const f of Object.keys(changes.files)) await revert(f) }
export const accept = () => { const n = Object.keys(changes.files).length; changes.files = {}; changes.open = false; keep(); return n }
export const forget = cats => { for (const [f, c] of Object.entries(changes.files)) if (cats.includes(reader.catOf(c.key))) delete changes.files[f]; keep() }   // those folders were finished (moved away / deleted)
