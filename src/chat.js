// Chat pane: lives in the right column while no preview is open (or fullscreen on phones). A guest of the reader (kit.js: the chat seam): it mounts its own
// Mithril roots in the reader's Host divs, hears the reader's events, and does everything else to it through `reader`. The model and files go through `api`.
// One session for the whole reader, not one per document: each message remembers the document that was open when it was written (anchors point there).
// It only becomes a file on `>>good`. Input is one line + a draft textarea (Shift+Enter / quotes land there; it doubles as the send queue, messages split by \\n---\\n). `>>` commands: see `submit`.
import { reader, slot, chatDoc, hostOf, on, T, transition, narrow, coarse, WORK, MdView, IcoChev, scrollArea, paneOf, scrollToRange, flash, showVeil, menu } from './kit.js'
import { sh } from './sh.js'
import { changes, record, revert, revertAll, accept, forget, totals } from './changes.js'
import { api, toMd, fromMd, MODELS, EFFORTS, TOOLS } from './chat-api.js'
const { titleOf, text } = reader

const params = new URLSearchParams(location.search)
// The model list `>>sw` picks from: the presets (chat-api.js) with the reader's changes on top, kept like the `>>` prompts. Only the changes are stored, so new presets still arrive.
const mine = (() => { try { return { add: [], rm: [], ...JSON.parse(localStorage['mdv.models']) } } catch { return { add: [], rm: [] } } })()   // add: [{id, short}] · rm: preset ids
const models = () => [...MODELS.filter(x => !mine.rm.includes(x.id)), ...mine.add]
const keepModels = () => localStorage['mdv.models'] = JSON.stringify(mine)
const chat = {
  provider: '', folder: '', mdRoot: '', setup: false,
  model: params.get('chat') || models()[0]?.id || MODELS[0].id,                                // ?chat=google/gemini-4-neon
  fold: false,                                                              // Ctrl held: assistant messages collapse
  input: '', draft: '', staged: null, effort: null, prefix: null,           // draft: textarea text = pending messages split by \n---\n · staged: {keys} · effort: one-shot · prefix: >>md
  effortDefault: localStorage['mdv.effort'] || null,                        // >>H with nothing after it
  saved: JSON.parse(localStorage['mdv.prompts'] || '[]'), note: '', clock: null,
  recent: [], list: false }                                                  // recent: the topics left behind (newest first, at most RECENT) · list: their popup under the title is open   // clock: ms since the running reply started (or how long the last one took)
// ready (configured) and full (phones: the chat covers the document) are the reader's to know: kit.js's slot
Object.defineProperties(chat, Object.fromEntries(['ready', 'full'].map(k => [k, { enumerable: true, get: () => slot[k], set: v => { slot[k] = v } }])))
// Where the chat is on screen: chatDoc() (kit.js) — the reader renders the Host by it; quoting, anchors, Ctrl+J and >>md all go by it.
const say = (t, ms = 4500) => { chat.note = t; clearTimeout(say.t); say.t = setTimeout(() => { chat.note = ''; m.redraw() }, ms); m.redraw() }
api.init().then(s => { Object.assign(chat, s); m.redraw() })
api.recents().then(r => { chat.recent = r; m.redraw() })

// ---- the session: one for everything, loaded from the autosave ----
let uid = 0
const session = { msgs: [], injected: [], busy: null, queued: false, ask: null, good: '', autoed: new Set() }   // good: the file it was saved to by >>good · autoed: documents >>md already sent
{ const r = api.restore(); if (r) Object.assign(session, { msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: r.good || '' }) }
const keep = () => api.keep(session.msgs.length ? session : null)
const here = () => chatDoc() || reader.left                                            // the document beside the chat

const hash = s => s.split('\n').map((l, i) => `${i + 1}| ${l}`).join('\n')        // hashline: every line numbered, so replies can cite [[L12-L18]]
const SYS = `Reading and document-processing assistant. Reply in the reader's language.
Documents are 分类/文.md; the open document (# DOC) is line-numbered ("12| text").
Anchors (for # DOC only): cite as [[L12-L18]] (or [[L12]]). Follow the article's structure in ascending line order, placing 4–7 anchors across its main sections/arguments by default (fewer only for narrow questions) so the reader can scan and jump easily.`
const SYS_EDIT = `\nEditing: leave existing categories untouched unless asked (use edit for small fixes). For batch work on a category (translation, distillation…): mkdir a work folder, ls the category, process one doc at a time (read → write), viewer a few for spot-check, and call finish-dirs only after the reader confirms.`
const SYS_RO = `\nRead-only: no local folder is open, so file editing is unavailable.`
const ANCHOR = '# ANCHOR\nThe reader quoted a passage without a question. Explain it briefly and end with exactly one anchor [[Lx-Ly]] pointing back at it.'
const READ_ONLY = new Set(['ls', 'grep', 'read', 'viewer'])
const system = (doc, t, writable, anchor) => [SYS + (writable ? SYS_EDIT : SYS_RO), `# DOC ${doc}\n` + hash(text(doc) || ''),
  ...t.injected.filter(k => k !== doc).map(k => `# CONTEXT ${k}\n` + hash(text(k) || '')), ...anchor ? [ANCHOR] : []].join('\n\n')

// The log follows the bottom only while the reader is at the bottom: scrolling up lets go, coming back to the end (or sending) takes hold again.
// Growth is followed by a ResizeObserver (Chat.oncreate) — after layout, before paint — so streaming text never jitters and never drags a reader who is browsing back.
const follow = { on: true }
const stick = () => { follow.on = true; requestAnimationFrame(() => { const l = document.querySelector('.chat .log'); l && (l.scrollTop = l.scrollHeight) }) }
let lastTop = 0
document.addEventListener('scroll', e => { const l = e.target; if (!l.matches?.('.chat .log')) return
  const gap = l.scrollHeight - l.clientHeight - l.scrollTop
  if (gap < 8) follow.on = true; else if (l.scrollTop < lastTop - 1) follow.on = false
  lastTop = l.scrollTop }, true)
const clockOf = ms => { const s = Math.floor(ms / 1000), z = n => String(n).padStart(2, '0'); return s < 60 ? z(s) + 's' : Math.floor(s / 60) + 'm' + z(s % 60) + 's' }
// ---- tool calls, pi style. A call and its result live inside the assistant text as one-line-JSON fences, so a saved session stays plain markdown:
//   ~~~tool\n{"id","name","args"}\n~~~   ~~~result\n{"id","name","isError","text"}\n~~~
// One model turn writes all its calls first, then their results (tool1 tool2 result1 result2), so a tool after a result starts the next turn.
const FENCE = /~~~(tool|result)\n(.*)\n~~~/g
const fence = (kind, json) => `~~~${kind}\n${JSON.stringify(json)}\n~~~\n\n`
const parts = src => { const out = []; let last = 0
  for (const x of src.matchAll(FENCE)) { if (x.index > last) out.push({ text: src.slice(last, x.index) })
    let json; try { json = JSON.parse(x[2]) } catch { json = {} } out.push({ kind: x[1], json }); last = x.index + x[0].length }
  if (last < src.length) out.push({ text: src.slice(last) }); return out }
// session messages → pi's Message[] (user / assistant with toolCall blocks / toolResult). Calls without a result (cut off) and results without a call are dropped.
const piMsg = (role, content, more) => ({ role, content, timestamp: 0, ...more })
const said = text => piMsg('assistant', text, { api: 'openai-completions', provider: '', model: chat.model, stopReason: 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } })
const wire = (msgs, cur) => msgs.flatMap(x => {
  const note = x.doc && x.doc !== cur ? `\n\n(this was about 「${x.doc}」, not the open document)` : ''   // lines cited earlier belong to the document it was about
  if (x.role !== 'assistant') return [piMsg(x.role, x.text + note)]
  const out = []; let text = '', calls = [], res = []
  const flush = () => { const done = new Set(res.map(r => r.toolCallId)), ok = calls.filter(c => done.has(c.id)), t = text.trim()
    if (t || ok.length) out.push({ ...said([...t ? [{ type: 'text', text: t + note }] : [], ...ok.map(c => ({ type: 'toolCall', id: c.id, name: c.name, arguments: c.args ?? {} }))]),
      stopReason: ok.length ? 'toolUse' : 'stop' }, ...res.filter(r => ok.some(c => c.id === r.toolCallId)))
    text = ''; calls = []; res = [] }
  for (const s of parts(x.text)) {
    if (s.text != null) { if (calls.length && s.text.trim()) flush(); text += s.text }
    else if (s.kind === 'tool') { if (res.length) flush(); calls.push(s.json) }
    else if (s.kind === 'result') res.push(piMsg('toolResult', [{ type: 'text', text: s.json.text ?? '' }], { toolCallId: s.json.id, toolName: s.json.name, isError: !!s.json.isError })) }
  flush(); return out })

const pathOf = c => { const p = String(c.args?.path ?? '').trim().replace(/^\/+/, '').split('/').filter(Boolean)
  if (p.some(x => x === '..' || x === '.')) throw new Error('bad path')
  if (c.name === 'grep' || c.name === 'finish-dirs') return p
  if (c.name === 'mkdir') { if (p.length !== 1 || !WORK.test(p[0])) throw new Error('mkdir /name: one level, and name must be prefix.分类 (en.PNP, zh.PNP, short.PNP), my.目录 or tmp'); return p }
  if (c.name === 'ls') { if (p.length > 1) throw new Error('ls: only "" (categories) or "分类/" (documents)'); return p }
  if (p.length !== 2) throw new Error('path must be 分类/文.md (the app has no deeper documents)')
  if (!/\.md$/.test(p[1])) p[1] += '.md'; return p }
const made = new Set()                                                          // files this session created or already got approval for: write/edit on them need none
const ask = (c, signal) => new Promise(ok => {                                  // write / edit wait for the reader: click the block = approve, right click = refuse
  if (signal.aborted) return ok(false)
  let done = false; const onAbort = () => entry.ok(false)
  const entry = { c, ok: v => { if (done) return; done = true; signal.removeEventListener('abort', onAbort); if (session.ask === entry) session.ask = null; ok(v); m.redraw() } }
  session.ask = entry; signal.addEventListener('abort', onAbort, { once: true }); m.redraw() })
const register = (p, content) => reader.addDoc(p[0] + '/' + p[1].replace(/\.md$/, ''), content)   // a new document joins the drawer (index.json is not touched)
// finish-dirs: en.PNP → <root minus />-en/PNP/ (a docs root of its own, so it is a doc* folder the setup dialog offers); tmp is deleted
// my.目录 → 目录/ in this same root (only the prefix goes)
const aim = d => { if (d.toLowerCase() === 'tmp') return { del: true }; const [prefix, ...rest] = d.split('.'), cat = rest.join('.')
  return prefix.toLowerCase() === 'my' ? { here: true, cat } : { root: reader.root.replace(/\/$/, '') + '-' + prefix + '/', cat } }
const dirsOf = c => [].concat(c.args?.dirs ?? []).map(d => String(d).replace(/^\/+|\/+$/g, '')).filter(Boolean)
const finishDirs = async (c, signal) => { const dirs = dirsOf(c); if (!dirs.length) throw new Error('finish-dirs: dirs is empty')
  for (const d of dirs) { if (!WORK.test(d)) throw new Error(`${d}: only prefix.分类 and tmp can be finished`); if (!(d in reader.cats)) throw new Error('no such folder: ' + d) }
  const plan = []
  const root = reader.root
  for (const d of dirs) { const to = aim(d), files = (await sh.ls(root + d + '/', false)).filter(x => x.endsWith('.md')).map(x => x.slice(0, -3))
    if (to.here && (to.cat in reader.cats || (await sh.ls(root + to.cat + '/', false)).length)) throw new Error(`${to.cat}/ already exists`)
    if (!to.del && !to.here) for (const f of files) if ((await sh.read(to.root + to.cat + '/' + f + '.md', false)).text != null) throw new Error(`${to.root}${to.cat}/${f}.md already exists`)   // nothing moves if anything would be overwritten
    plan.push({ d, to, files }) }
  if (!await ask(c, signal)) return { isError: true, text: 'refused by the reader' }
  const said = [], landed = []                                                    // landed: [category, doc, text] of my.目录 folders, joining the drawer under their new name
  for (const { d, to, files } of plan) {
    if (to.del) { await sh.rm(root + d, true); said.push(`deleted ${d}/ (${files.length} docs)`); continue }
    if (to.here) { await sh.mv(root + d, root + to.cat); said.push(`${d}/ → ${to.cat}/ (${files.length} docs)`)
      const order = reader.cats[d] || []; for (const f of [...new Set([...order.filter(t => files.includes(t)), ...files])]) landed.push([to.cat, f, await sh.cat(root + to.cat + '/' + f + '.md')]); continue }
    await sh.mv(root + d, to.root + to.cat)
    const j = JSON.parse((await sh.read(to.root + 'index.json', false)).text ?? 'null') ?? reader.site   // a new root carries the site settings along
    const order = reader.cats[d] || []; j[to.cat] = [...new Set([...(j[to.cat] || []), ...order.filter(t => files.includes(t)), ...files])]
    await sh.set(to.root + 'index.json', JSON.stringify(j, null, 1)); said.push(`${d}/ → ${to.root}${to.cat}/ (${files.length} docs)`) }
  reader.dropCats(dirs); forget(dirs); for (const f of [...made]) if (dirs.some(d => f.startsWith(root + d + '/'))) made.delete(f)
  for (const [c, f, t] of landed) { reader.addCat(c); reader.addDoc(c + '/' + f, t ?? '') }
  return { text: said.join('\n') + (plan.some(x => x.to.root) ? '\nnew docs roots can be chosen in the setup dialog (click TLDR)' : '') } }
const exec = async (c, signal) => {
  if (signal?.aborted) return { isError: true, text: 'aborted' }                // stopped: the calls after it do nothing
  try {
    if (c.name === 'viewer') { const raw = [].concat(c.args?.paths ?? c.args?.path ?? []), keys = [...new Set(raw.map(x => pathOf({ name: 'read', args: { path: x } }).join('/').replace(/\.md$/, '')))].slice(0, 5)
      if (!keys.length) return { isError: true, text: 'viewer: paths is empty' }
      const miss = keys.filter(k => !reader.docs.includes(k)); if (miss.length) return { isError: true, text: 'no such document: ' + miss.join(', ') }
      reader.openMany(keys); return { text: 'opened ' + keys.join(', ') } }
    const p = pathOf(c), file = reader.root + p.join('/'), key = p.join('/').replace(/\.md$/, ''), a = c.args || {}
    if (c.name === 'mkdir') { if (p[0] in reader.cats) return { text: 'exists: ' + p[0] }
      await sh.mkdir(reader.root + p[0]); reader.addCat(p[0]); return { text: 'created ' + p[0] + '/' } }
    if (c.name === 'finish-dirs') return finishDirs(c, signal)
    if (c.name === 'ls') return { text: (p[0] ? (reader.cats[p[0]] || []).map(t => t + '.md') : Object.keys(reader.cats).map(k => k + '/')).join('\n') || '(empty)' }   // the drawer's own index: what the reader sees
    if (c.name === 'read') { const x = await sh.cat(file); return x == null ? { isError: true, text: 'not found: ' + p.join('/') } : { text: x.slice(0, 30000) } }
    if (c.name === 'grep') {                                                      // the Ctrl K box, same lookup and same facts per hit
      let q = String(a.pattern ?? '').trimStart(); const { lookup, quotedBy, PIN, XREF } = reader
      if (/^##\S+$/.test(q) && lookup(q).cats.some(k => k.toLowerCase() === q.slice(2).toLowerCase())) q += ' '   // "##pin" alone: that folder's documents
      const r = lookup(q)
      if (r.cats) return { text: r.cats.map(k => '##' + k + ' · ' + (k === PIN ? reader.pins.length + ' pinned' : k === XREF ? 'documents quoted by others' : reader.cats[k].length + ' docs')).join('\n') || 'no matches' }
      const flags = k => [k === reader.left && 'open', reader.pins.includes(k) && 'pinned', reader.progress(k) > 1 && 'read ' + reader.progress(k) + '%', quotedBy(k).length && 'quoted by ' + quotedBy(k).length].filter(Boolean)
      return { text: r.hits.map(h => h.k + '.md' + (flags(h.k).length ? ' [' + flags(h.k).join(', ') + ']' : '') + (h.snip ? ': ' + h.snip : '')).concat(r.more ? `… ${r.more} more` : []).join('\n') || 'no matches' } }
    if ((c.name === 'write' || c.name === 'edit') && reader.pins.includes(key)) return { isError: true, text: key + ' is pinned by the reader: read-only (open it with viewer, or write a copy into a work folder)' }
    if (c.name === 'write') { if (!(p[0] in reader.cats)) return { isError: true, text: `no such category: ${p[0]} — mkdir /name first (prefix.分类 such as en.PNP, or tmp)` }
      const content = String(a.content ?? ''), before = await sh.read(file)    // a new file (or one made this session) is written freely; overwriting an older one asks
      if (before.text != null && !made.has(file) && !await ask(c, signal)) return { isError: true, text: 'refused by the reader' }
      await sh.set(file, content); record(file, key, before, content); made.add(file); register(p, content); return { text: `wrote ${content.length} chars to ${p.join('/')}` } }
    if (c.name === 'edit') { const before = await sh.read(file); if (before.text == null) return { isError: true, text: 'not found: ' + p.join('/') }
      const n = a.oldText ? before.text.split(a.oldText).length - 1 : 0; if (n !== 1) return { isError: true, text: `oldText must match exactly once, it matches ${n} times` }
      if (!made.has(file) && !await ask(c, signal)) return { isError: true, text: 'refused by the reader' }
      const next = before.text.replace(a.oldText, () => a.newText ?? ''); await sh.set(file, next); record(file, key, before, next); made.add(file); register(p, next); return { text: 'edited ' + p.join('/') } }
    return { isError: true, text: 'unknown tool: ' + c.name }
  } catch (e) { return { isError: true, text: e.message } } }

// The reply: pi's agent loop (chat-api.js) runs model → tools → model…; its events are written into the reply as text and fences, which is all the session keeps.
// The tools are exec() above, one at a time; write / edit / finish-dirs wait for the reader's approval inside it.
const ROUNDS = 60                                                                  // model turns in one reply: a whole category goes document by document
const agentTools = writable => TOOLS.filter(x => writable || READ_ONLY.has(x.name)).map(x => ({ ...x, label: x.name,
  execute: async (id, args, signal) => { const r = await exec({ id, name: x.name, args }, signal); if (r.isError) throw new Error(r.text)
    return { content: [{ type: 'text', text: r.text }], details: {} } } }))
const run = async ({ anchor = false, effort = null, at } = {}) => {              // answer msgs[at] (default: the last one); a reply after it is regenerated in place
  const t = session; t.busy?.abort()                                              // stop the running reply before its message may be reused
  const ctl = new AbortController(), i = at ?? t.msgs.length - 1, doc = t.msgs[i].doc || here(); let reply = t.msgs[i + 1]
  if (at != null && reply?.role === 'assistant') Object.assign(reply, { text: '', doc }); else t.msgs.splice(i + 1, 0, reply = { role: 'assistant', text: '', id: ++uid, doc })
  t.busy = ctl; reply.live = true; delete reply.think; delete reply.thinkAt
  const mine = () => t.busy === ctl                                               // a newer run (re-asked, new topic) owns the reply now: write nothing more
  const add = s => { if (mine()) { reply.text += s; m.redraw() } }
  const gap = () => reply.text && !reply.text.endsWith('\n\n') ? '\n\n' : ''
  const note = s => add(gap() + '⚠ ' + s)                                     // an error, the round limit: plain text in the reply, as always
  const t0 = performance.now(), tick = setInterval(() => { chat.clock = performance.now() - t0; m.redraw() }, 250); chat.clock = 0
  let turns = 0
  try { const writable = await sh.state() === 'granted'
    await api.run({ system: system(doc, t, writable, anchor), messages: wire(t.msgs.slice(0, i + 1), doc), tools: agentTools(writable), model: chat.model, effort, signal: ctl.signal,
      stop: () => ctl.signal.aborted || ++turns >= ROUNDS,                         // stopped (Esc, a newer run): no further turn
      on: e => { if (!mine()) return
        if (e.type === 'message_update') { const d = e.assistantMessageEvent
          if (d.type === 'text_delta') add(d.delta)
          else if (d.type === 'thinking_delta') { reply.think = (reply.think ?? '') + d.delta; reply.thinkAt ??= performance.now(); reply.thinkMs = performance.now() - reply.thinkAt; m.redraw() } }
        else if (e.type === 'message_end' && e.message.role === 'assistant') {             // the turn's calls, all before their results
          for (const c of e.message.content.filter(c => c.type === 'toolCall')) add(gap() + fence('tool', { id: c.id, name: c.name, args: c.arguments }))
          if (e.message.stopReason === 'error') note(e.message.errorMessage || 'error') }
        else if (e.type === 'tool_execution_end') add(fence('result', { id: e.toolCallId, name: e.toolName, ...e.isError && { isError: true }, text: e.result.content.map(c => c.text ?? '').join('') })) } })
    if (turns >= ROUNDS) add(gap() + T`⚠ 已到 ${ROUNDS} 轮上限 · 说「继续」接着做`) }
  catch (e) { if (e.name !== 'AbortError') note(e.message) }
  finally { clearInterval(tick); reply.live = false; if (mine()) chat.clock = performance.now() - t0 }
  if (!mine()) return                                                             // superseded
  t.busy = null; keep(); m.redraw(); if (performance.now() - t0 >= 5000) flash(document.querySelector('.chat'), 'bulb'); pump() }      // the clock stopped after a long wait (5 s+): one soft flicker

const send = (content, { anchor = false, extra = [], effort = null } = {}) => {
  const t = session; t.injected.push(...extra.filter(k => !t.injected.includes(k)))
  t.msgs.push({ role: 'user', text: content, id: ++uid, doc: here() }); keep(); stick(); return run({ anchor, effort }) }
const sendNext = content => {                                                   // consumes the one-shot effort and the staged injection
  const effort = chat.effort ?? chat.effortDefault, extra = chat.staged?.keys ?? []
  chat.effort = null; chat.staged = null; return send(content, { extra, effort }) }
const pump = () => { if (session.busy || !session.queued) return                // the textarea is the send queue: items split by "\n---\n", sent one after another
  const [first, ...rest] = chat.draft.split('\n---\n').map(x => x.trim()).filter(Boolean)
  chat.draft = rest.join('\n---\n'); session.queued = rest.length > 0; if (first) sendNext(first); m.redraw() }
const edit = (i, v) => { Object.assign(session.msgs[i], { text: v, id: ++uid }); run({ at: i }) }      // rewriting a question regenerates only the next reply

// ">>md": whenever a document the prefix has not been sent for is open, send "{prefix}\n\n{full text}" (until the page is reloaded)
const auto = doc => {
  if (chat.prefix == null || !chat.ready || session.busy || session.autoed.has(doc) || typeof text(doc) != 'string') return
  session.autoed.add(doc); send(chat.prefix + '\n\n' + text(doc)) }

// ">>N" (0-10): the first N results of the search box's query (the one typed now, or the last one it was left with);
// with no query, the documents opened from search, then history. Never the open one, never one already injected.
const fresh = keys => keys.filter((k, i, a) => a.indexOf(k) === i && k !== here() && !session.injected.includes(k))
const pick = n => fresh(reader.candidates()).slice(0, n)
// Ctrl+hover (pills, drawer, search results) pins a document, and a pinned document is context: pinning adds it to the staged
// injection (made if there is none), unpinning takes it out. Sending consumes the staging; pins already injected stay out of it.
on('pin', ({ k, on }) => { if (!chat.ready || (!on && !chat.staged?.keys.includes(k))) return
  const keys = on ? fresh([...(chat.staged?.keys ?? []), ...reader.pins]) : (chat.staged?.keys ?? []).filter(x => x !== k)
  chat.staged = keys.length ? { keys } : null
  if (keys.length) say(T`上文 · ${keys.length} 篇,下次发送时带上 · 点预览(↩️)`) })
// Recent topics: leaving a session (Ctrl+J, picking another, continuing an old md one) files it at the front of `chat.recent` (8 at most, the oldest drops off).
const RECENT = 8
const snapOf = t => { const first = t.msgs.find(x => x.role === 'user'), last = [...t.msgs].reverse().find(x => x.role === 'assistant' && parts(x.text).some(p => p.text?.trim()))
  return { md: toMd(t), good: t.good || '', at: Date.now(), n: t.msgs.length, title: (first?.text ?? '').split('\n')[0].trim().slice(0, 60) || titleOf(t.msgs[0].doc || here()),
    snip: last ? parts(last.text).filter(p => p.text != null).map(p => p.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100) : '' } }
const stash = () => { if (!session.msgs.length) return false
  const s = snapOf(session); chat.recent = [s, ...chat.recent.filter(x => !(s.good && x.good === s.good))].slice(0, RECENT); api.setRecents(chat.recent); return true }
const reset = (extra = {}) => { session.busy?.abort(); const n = accept(); made.clear()                                  // the changes so far are accepted
  Object.assign(session, { msgs: [], injected: [], good: '', queued: false, ask: null, busy: null, autoed: new Set([here()]), ...extra })
  chat.draft = ''; chat.staged = null; chat.clock = null; chat.list = false; return n }
const clearTopic = () => { const saved = stash(), n = reset(); keep()
  say(n ? T`话题已清空 · ${n} 个文件的变更已保留` : saved ? '话题已存档 · 点左上角切回'.T : '话题已清空'.T); m.redraw() }
const swap = s => { chat.recent = chat.recent.filter(x => x !== s); stash()                                 // the one picked leaves the list; the current one takes the front
  const r = fromMd(s.md); reset({ msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: s.good })
  api.setRecents(chat.recent); keep(); say(T`切到话题 · ${s.title}`); stick(); m.redraw() }
// ">>good [name]": the session becomes chat/分类/文.md (the first document it was about) or chat/<name>.md; a name taken by an older session gets -2, -3…; asking again updates the same file
const good = async name => { const t = session; if (!t.msgs.length) return say('还没有内容可存'.T)
  try { name = name?.replace(/^\/+|\.md$/g, '')
    if (name || t.good.startsWith('/')) {                                       // with a name: a document in the docs root's "all" category (t.good "/all/名"), readable in the drawer
      const nm = (name ?? t.good.slice(5)).replace(/\//g, '-'), key = 'all/' + nm
      if (reader.docs.includes(key) && t.good !== '/' + key) return say(T`已有同名文档: ${key}`)
      const md = toMd(t); await sh.set(reader.root + key + '.md', md); reader.addCat('all'); reader.addDoc(key, md); t.good = '/' + key; keep(); say(T`已存为 ${reader.root + key}.md`) }
    else { const base = t.msgs[0].doc || here(); let path = t.good || base
      if (!t.good) for (let n = 2; await api.exists(path); n++) path = base + '-' + n
      await api.save(path, t); t.good = path; archives.clear(); keep(); say(T`已存为 chat/${path}.md`) } }
  catch (e) { say(T`保存失败: ${e.message}`) } m.redraw() }

// A document that already has a saved session (>>good) shows it read-only above the live one; "(继续对话?)" on its divider replaces the live session with it
const archives = new Map()                                                      // doc → {path, msgs, injected} | null
const archiveOf = doc => { if (!archives.has(doc)) { archives.set(doc, null)
  api.find(doc).then(r => { archives.set(doc, r && { ...r, msgs: r.msgs.map(x => ({ ...x, id: ++uid })) }); m.redraw() }).catch(() => {}) }
  return archives.get(doc) }
const resume = a => { stash(); reset({ msgs: a.msgs.map(x => ({ ...x, id: ++uid })), injected: [...a.injected], good: a.path })
  keep(); say(T`继续对话 · chat/${a.path}.md`); stick(); m.redraw() }

// The input's <datalist> (native: on Android the keyboard shows it as suggestions). Picking one of these submits at once;
// a command that takes an argument ("…␠") only fills the input.
const COMPLETE = () => [...models().map(x => '>>sw ' + x.short), ...models().map(x => '>>rm sw ' + x.short), ...chat.saved.map(s => '>>rm ' + s), ...chat.saved.map(s => '>>' + s), '>>good', '>>0', '>>1', '>>2', '>>3']
const commands = v => {
  if (v.startsWith('>>sw')) return models().map(x => ['>>sw ' + x.short, x.id])             // each command is one help line; its arguments only show once you type it
  if (v.startsWith('>>rm')) return [...chat.saved.map(s => ['>>rm ' + s, '删除'.T]), ...models().map(x => ['>>rm sw ' + x.short, '删除'.T + ' · ' + x.id])]
  const all = [['>>M ', 'L/M/H/X/Y = 推理 low/medium/high/xhigh/max'.T], ['>>3', '0-10 = 注入搜索结果前 N 篇 · 试试 Ctrl+悬停 文档'.T],
    ['>>rm ', '删除记住的 prompt 或模型(>>rm sw 名) · 单独输入: 清除阅读进度'.T], ['>>md ', '打开新文档时自动发送的 前缀+全文'.T], ['>>good', '把这段会话存成 chat/分类/文.md · >>good 名: 存进文集的 all 分类'.T],
    ...models().map(x => ['>>sw ' + x.short, T`问问 ${x.id}`])]
  all.splice(coarse.matches ? 0 : all.length, 0, ...chat.saved.map(s => ['>>' + s, '您定义的任务'.T]))   // remembered prompts: last, but first on phones (touch, no typing)
  return all }
const keepPrompts = () => localStorage['mdv.prompts'] = JSON.stringify(chat.saved)
const submit = async () => {
  await api.ensure(); reader.rescan().catch(() => {})                                   // (permission asked on this keypress) the folder may have become readable
  const value = chat.input.trim(), t = session, d = chat.draft
  chat.input = ''
  let rest = value, x
  const cmd = value.startsWith('>>') && value.slice(2).trim()
  if (value.startsWith('>>') && !cmd) return
  if (cmd) {                                       // a command with nothing after it changes a setting; with a prompt after it, it applies to that message only
    if ((x = /^sw(?:\s+(.*))?$/.exec(cmd))) { const k = x[1]?.trim(); if (!k) return say(T`当前: ${chat.model} · 可选: ${models().map(y => y.short).join(' ')}`)
      const pre = MODELS.find(y => y.short === k || y.id === k)                     // a preset that was removed comes back; any other new id is remembered, like a >> prompt
      let mod = models().find(y => y.short === k || y.id === k)
      if (!mod) { if (pre) { mine.rm = mine.rm.filter(id => id !== pre.id); mod = pre } else { mod = { id: k, short: k.split('/').pop() }; mine.add = [...mine.add, mod] }; keepModels() }
      return (chat.model = mod.id, say(T`模型: ${mod.id}`)) }
    if (cmd === 'rm') { reader.clearProgress(); return say('已清除阅读进度'.T) }                  // a bare >>rm forgets how far each document was read (the pill / row tint)
    if ((x = /^rm\s+(.*)$/s.exec(cmd))) { const k = x[1].trim(), name = /^sw\s+(.*)$/s.exec(k)?.[1].trim()      // ">>rm sw 名" is a model (presets too), ">>rm 文字" a prompt
      if (name == null && chat.saved.includes(k)) { chat.saved = chat.saved.filter(s => s !== k); keepPrompts(); return }
      const mod = models().find(y => y.short === (name ?? k) || y.id === (name ?? k)); if (!mod) return
      mine.add = mine.add.filter(y => y.id !== mod.id); if (MODELS.some(y => y.id === mod.id)) mine.rm = [...new Set([...mine.rm, mod.id])]
      keepModels(); return say(T`已删除模型: ${mod.id}`) }
    if ((x = /^good(?:\s+(.*))?$/s.exec(cmd))) return good(x[1]?.trim())
    if ((x = /^md(?:\s+(.*))?$/s.exec(cmd))) { chat.prefix = x[1]?.trim() ?? null
      if (chat.prefix != null && t.msgs.length) t.autoed.add(here())                // a conversation is going on: it starts with the next document
      return say(chat.prefix == null ? '>>md 已关闭'.T : T`>>md: 之后每打开一篇没发过的文档,自动发送「${chat.prefix}」+ 全文(刷新页面前有效)`) }
    if ((x = /^(10|\d)\b\s*(.*)$/s.exec(cmd))) { const keys = pick(+x[1]); chat.staged = keys.length ? { keys } : null      // takes effect at once (shown above the input)
      if (keys.length) say(T`将注入 ${keys.length} 篇,点预览可撤回`); rest = x[2].trim(); if (!rest && !d.trim()) return }
    else if ((x = /^([LMHXY])\b\s*(.*)$/s.exec(cmd))) { const e = EFFORTS[x[1]]; rest = x[2].trim()
      if (rest || d.trim()) chat.effort = e
      else { chat.effortDefault = chat.effortDefault === e ? null : e; chat.effortDefault ? localStorage['mdv.effort'] = e : localStorage.removeItem('mdv.effort')
        if (chat.effortDefault) say(T`默认推理深度: ${e}`); return } }
    else if (chat.saved.includes(cmd)) rest = cmd
    else { chat.saved = [...chat.saved, cmd]; keepPrompts(); return say('已记住,点输入框即可复用'.T) } }
  if (t.busy) { const item = rest.trim()                                       // non-blocking: it joins the queue in the textarea
    if (item || d.trim()) { chat.draft = [d.trim(), item].filter(Boolean).join('\n---\n'); t.queued = true } return }
  const all = [d, rest].filter(x => x.trim()).join('\n').split('\n---\n').map(x => x.trim()).filter(Boolean); if (!all.length) return
  chat.draft = all.slice(1).join('\n---\n'); t.queued = all.length > 1
  sendNext(all[0]) }

// ---- anchors: lines ↔ rendered text ----
const plain = l => l.replace(/<[^>]+>/g, '').replace(/^[\s#>*\-+\d.|]+/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim()
const norm = s => s.replace(/\s+/g, '').toLowerCase()
const rangeFor = (doc, a, b) => {                                  // match whitespace-free text across inline elements
  const pane = paneOf(doc), src = (text(doc) || '').split('\n'); if (!pane) return
  const live = src.slice(a - 1, b).map(l => norm(plain(l))).filter(l => l.length > 1); if (!live.length) return
  const w = document.createTreeWalker(pane.querySelector('.doc'), NodeFilter.SHOW_TEXT), at = []; let buf = ''
  for (let n; (n = w.nextNode());) for (let i = 0; i < n.data.length; i++) if (!/\s/.test(n.data[i])) { buf += n.data[i].toLowerCase(); at.push([n, i]) }
  let s = -1; for (const l of live) if ((s = buf.indexOf(l.slice(0, 14))) >= 0) break; if (s < 0) return
  const tail = live.at(-1).slice(-14), t = buf.indexOf(tail, s), e = t >= 0 ? t + tail.length - 1 : s, r = document.createRange()
  r.setStart(...at[s]); r.setEnd(at[e][0], at[e][1] + 1); return { r, pane } }
// Double-click copy of a reply also shows where its anchors point (kit.js showVeil draws it): the rangeFor boxes of the anchors that are visible, in the order they appear.
const showAnchors = el => { const log = document.querySelector('.chat .log')?.getBoundingClientRect(); if (!log) return
  showVeil([...el.querySelectorAll('a[href^="#anchor:"]')].slice(0, 12).flatMap(a => {
    const [x, y] = a.getAttribute('href').slice(8).split('-').map(Number), doc = a.closest('[data-doc]')?.dataset.doc, hit = doc && rangeFor(doc, x, y), from = a.getBoundingClientRect()
    return !hit || from.bottom < log.top || from.top > log.bottom ? [] : [{ from, box: hit.r.getBoundingClientRect(), pane: hit.pane.getBoundingClientRect() }] })) }   // not shown: its passage is not on a pane, or the anchor itself is scrolled out of the log
const jump = (doc, a, b, opened) => {
  const same = doc === chatDoc()
  if (narrow.matches && chat.full) { chat.full = false; m.redraw.sync() }          // phones: an anchor leads to the document, so the chat steps aside
  if (!same && !opened) { reader.open(doc); return void setTimeout(() => jump(doc, a, b, true), 450) }   // the anchor belongs to another document: open it, then point
  const hit = rangeFor(doc, a, b); if (!hit) return
  const { r, pane } = hit; scrollToRange(pane, r, .4)
  if (CSS.highlights) { CSS.highlights.set('anchor', new Highlight(r)); clearTimeout(jump.t); jump.t = setTimeout(() => CSS.highlights.delete('anchor'), 3500) }
  else { const s = getSelection(); s.removeAllRanges(); s.addRange(r) } }
const linesOf = (doc, sel) => {                                     // selected text → [first, last] source lines
  const src = (text(doc) || '').split('\n').map(plain), want = sel.split('\n').map(l => norm(plain(l))).filter(Boolean); if (!want.length) return
  const find = (needle, from) => src.findIndex((l, i) => i >= from && norm(l).includes(needle))
  const a = find(want[0].slice(0, 16), 0); if (a < 0) return
  const b = find(want.at(-1).slice(-16), a); return [a + 1, (b < 0 ? a : b) + 1] }

// ---- document-side gestures: double Ctrl+C quotes the selection · right click without selection flashes the chat ----
let lastCopy = 0
document.addEventListener('copy', () => {
  const doc = chatDoc(), s = getSelection(); if (!doc || s.isCollapsed) return
  const pane = s.anchorNode?.parentElement?.closest('.pane'); if (pane?.dataset.doc !== doc) return
  const now = Date.now(); if (now - lastCopy > 500) return void (lastCopy = now)
  lastCopy = 0; const sel = s.toString().trim(), ln = linesOf(doc, sel)
  const quote = (ln ? `[[L${ln[0]}-L${ln[1]}]]\n` : '') + sel.split('\n').map(l => '> ' + l).join('\n')
  const d = chat.draft
  if (!chat.input.trim() && !d.trim() && !session.busy) { send(quote, { anchor: true }) }   // nothing typed: send it, ask for one anchor
  else { chat.draft = [d, chat.input.trim(), quote].filter(Boolean).join('\n'); chat.input = '' }
  m.redraw() })
// Right click in the open document, with nothing selected (a selection keeps the browser's own menu): the chat scrolls to (and flashes) the anchor nearest to
// where you clicked, up to NEAR lines away; again = the next nearest. Blank space counts: the nearest paragraph stands in.
// An anchor that covers the spot is just shown; one a few lines off also selects its exact range in the document. Nothing near: the whole chat flashes.
const NEAR = 4, BLOCKS = 'p,li,h1,h2,h3,h4,h5,h6,pre,td,th,.q-body'
let cycle = { key: '', n: 0 }
const blockAt = (pane, e) => { const hit = e.target.closest(BLOCKS); if (hit && pane.contains(hit)) return hit
  let best, near = Infinity
  for (const b of pane.querySelectorAll(BLOCKS)) { const r = b.getBoundingClientRect(), d = Math.max(0, r.top - e.clientY, e.clientY - r.bottom); if (d < near) { near = d; best = b } }
  return best }
const pointAtChat = (doc, ln) => { if (!ln) return false
  const hits = [...document.querySelectorAll('.chat a[href^="#anchor:"]')].flatMap(a => {
    if (a.closest('[data-doc]')?.dataset.doc !== doc) return []                           // anchors of another document
    const span = a.getAttribute('href').slice(8).split('-').map(Number), d = Math.max(0, span[0] - ln[1], ln[0] - span[1])   // lines between the two ranges
    return d <= NEAR ? [{ a, d, span }] : [] }).sort((p, q) => p.d - q.d)
  if (!hits.length) return false
  const key = doc + ln; cycle = { key, n: cycle.key === key ? (cycle.n + 1) % hits.length : 0 }
  const { a, d, span } = hits[cycle.n]; a.scrollIntoView({ block: 'center', behavior: 'smooth' }); flash(a, 'hit', 900)
  if (d) { const r = rangeFor(doc, span[0], span[1])?.r; if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r) } }   // not exactly there: show what the anchor means
  return true }
addEventListener('contextmenu', e => {
  const doc = chatDoc(), pane = e.target.closest?.('.pane'); if (!doc || !session.msgs.length || pane?.dataset.doc !== doc || !pane.querySelector('.doc') || !getSelection().isCollapsed) return
  const el = blockAt(pane, e), ln = el?.matches('.title') ? [1, 1] : el && linesOf(doc, el.textContent.trim())   // the title stands for the top
  e.preventDefault(); pointAtChat(doc, ln) || flash(document.querySelector('.chat'), 'bulb') })
// Ctrl held = the chat as a minimap: the replies fold away, the reader's own messages stay. Not while typing (an input has the focus: Ctrl+C / V / Enter there are the editor's).
//  · Ctrl+click a message of yours: where it is on screen is kept when the replies unfold again (hold)
//  · Ctrl+C (nothing selected): all your messages to the clipboard, split by "---" — the same as the textarea queue, so pasting it there and sending replays them
const typing = () => document.activeElement?.closest?.('input,textarea,[contenteditable]')
let hold = null                                                                   // {el, off}: the clicked message and its distance from the log's top
const unfold = () => { if (!chat.fold) return; chat.fold = false; m.redraw()
  const h = hold; hold = null; if (!h?.el.isConnected) return
  const log = document.querySelector('.chat .log'), until = performance.now() + 450      // the replies unfold over .28 s: keep the message where it was meanwhile
  const step = () => { follow.on = false; log.scrollTop += h.el.getBoundingClientRect().top - log.getBoundingClientRect().top - h.off; if (performance.now() < until) requestAnimationFrame(step) }
  requestAnimationFrame(step) }
const myMessages = () => session.msgs.filter(x => x.role === 'user').map(x => x.text.trim()).join('\n---\n')
addEventListener('keydown', e => {
  if (e.key === 'Control' && !chat.fold && !typing()) { chat.fold = true; m.redraw() }
  if (chat.fold && e.ctrlKey && e.key.toLowerCase() === 'c' && getSelection().isCollapsed && session.msgs.length) { e.preventDefault()
    navigator.clipboard?.writeText(myMessages()); document.querySelectorAll('.chat .msg.u').forEach(el => flash(el, 'copied', 500)) }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j' && chatDoc()) { e.preventDefault(); clearTopic() }
  if (e.key === 'Escape' && chat.full && !e.target.closest?.('[contenteditable],.modal')) { chat.full = false; m.redraw() } })
addEventListener('keyup', e => { if (e.key === 'Control') unfold() })
addEventListener('blur', unfold)
addEventListener('focusin', () => { if (chat.fold && typing()) unfold() })

// TLDR's main button (the reader's 'chat' event): the chat setup, or on phones (once configured) the fullscreen chat
const tldrMain = () => { if (narrow.matches && chat.ready) chat.full = !chat.full; else openSetup() }

// ---- views ----
const copy = (el, s) => { navigator.clipboard?.writeText(s); flash(el, 'copied', 500) }
const copyAll = (e, s) => { e.preventDefault(); getSelection().removeAllRanges(); copy(e.currentTarget, s) }
const withAnchors = s => s.replace(/\[\[L(\d+)(?:-L?(\d+))?\]\]/g, (_, a, b) => `[L${a}${b ? '-L' + b : ''}](#anchor:${a}-${b || a})`)

const User = { view: ({ attrs: { i, msg, ro } }) => ro ? m('.msg.u.ro', { ondblclick: e => copyAll(e, msg.text) }, msg.text) : m('.msg.u', {
  onmousedown: e => { if (!chat.fold) return; e.preventDefault(); e.redraw = false           // Ctrl+click: no editing, just remember where this message is
    const el = e.currentTarget; hold = { el, off: el.getBoundingClientRect().top - document.querySelector('.chat .log').getBoundingClientRect().top }; flash(el, 'copied', 500) },
  contenteditable: 'plaintext-only', spellcheck: false, title: 'Enter 提交修改 · Esc / 离开 撤销 · 双击复制'.T,
  ondblclick: e => { e.redraw = false; const el = e.currentTarget; if (el.textContent !== msg.text) return    // double click while typing is just selecting a word
    copy(el, msg.text) },
  onkeydown: e => { const el = e.currentTarget; e.redraw = false
    if (e.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); el.blur() }                      // blur reverts
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.dataset.ok = 1; const v = el.textContent.trim(); el.blur(); if (v && v !== msg.text) edit(i, v); else m.redraw() } },
  onblur: e => { const el = e.currentTarget; e.redraw = false
    if (el.dataset.ok) return void delete el.dataset.ok
    if (!document.hasFocus()) return                                              // the window lost focus (alt-tab, devtools): keep the edit
    el.textContent = msg.text } }, m.trust(msg.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'))) }

const open = new Set()                                                            // tool blocks the reader expanded
const Call = (t, call, res) => { const ask = t.ask?.c.id === call.id, a = call.args || {}
  const detail = call.name === 'write' ? a.content : call.name === 'edit' ? `- ${a.oldText}\n+ ${a.newText}`
    : call.name === 'finish-dirs' ? dirsOf(call).map(d => aim(d).del ? d + '/ → deleted' : `${d}/ → ${aim(d).root ?? ''}${aim(d).cat}/`).concat('(cannot be undone)').join('\n') : ''
  return m('.msg.c', { key: call.id, class: [ask && 'ask', res?.isError && 'err', (ask || open.has(call.id)) && 'open'].filter(Boolean).join(' '),
    onclick: () => { if (ask) t.ask.ok(true); else open.has(call.id) ? open.delete(call.id) : open.add(call.id) },
    oncontextmenu: e => { if (ask) { e.preventDefault(); t.ask.ok(false) } } }, [
    m('.cl', m('i', ask ? '?' : !res ? '…' : res.isError ? '✗' : '✓'), m('b', call.name), ' ', a.path ?? (a.paths ? [].concat(a.paths).join(' ') : dirsOf(call).join(' ')), ask && m('em', ' ' + '点击批准 · 右键拒绝'.T)),
    (ask || open.has(call.id)) && m('pre', [detail && detail + '\n', res ? '→ ' + res.text : ''].filter(Boolean).join('\n'))]) }

// The reasoning keeps the quote style of the documents (.tgq), at a fixed height: while it streams the newest text sits at the bottom of a 4-line window, so the log never jumps; click for all of it.
const Think = msg => { const id = 'th' + msg.id, on = open.has(id), live = msg.live && !msg.text
  return m('blockquote.tgq.expandable.th' + (on ? '.expanded' : ''), { key: 'think', onclick: () => { if (getSelection().isCollapsed) on ? open.delete(id) : open.add(id) } }, [
    m('.q-title', '推理'.T + ' · ' + Math.round((msg.thinkMs || 0) / 1000) + 's' + (live ? ' …' : '')),
    m('.q-body', { oncreate: v => v.dom.scrollTop = v.dom.scrollHeight, onupdate: v => { if (live && !on) v.dom.scrollTop = v.dom.scrollHeight } }, msg.think.trim()),
    IcoChev()]) }
const Assistant = { view: ({ attrs: { msg } }) => { const t = session, ps = parts(msg.text), th = msg.think ? [Think(msg)] : []
  if (!msg.text) return th.length ? th : m('.msg.a', m('.body', m('.typing', '…')))
  return th.concat(ps.flatMap((s, i) => s.text != null ? (s.text.trim() ? [m('.msg.a', { key: 'a' + i, 'data-doc': msg.doc, ondblclick: e => { const el = e.currentTarget; copyAll(e, s.text.trim()); showAnchors(el) } }, m('.body', m(MdView, { src: withAnchors(s.text) })))] : [])   // data-doc: where its anchors point
    : s.kind === 'tool' ? [Call(t, s.json, ps.find(x => x.kind === 'result' && x.json.id === s.json.id)?.json ?? null)] : [])) } }

// The title (top left) opens the recent topics under it: kit.js's completion menu, the same rows as Ctrl K's results. Click or Enter switches to it.
const topics = menu(0), when = at => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5) : d.getMonth() + 1 + '/' + d.getDate() }
const Topics = t => { const label = t.good ? '★ ' + (t.good[0] === '/' ? reader.root + t.good.slice(1) : 'chat/' + t.good) + '.md' : t.msgs.length ? '话题 · 未保存'.T : '话题'.T
  const shut = () => { chat.list = false; m.redraw() }
  return m('.ttlw', [m('button.ttl', { title: t.good ? '最近话题 · Ctrl J 新建'.T : '最近话题 · 只有 >>good 才会存成文件'.T, 'aria-expanded': chat.list,
      onclick: () => { chat.list = !chat.list; topics.reset() }, onblur: () => { chat.list = false },
      onkeydown: e => { if (!chat.list) return; if (!topics.key(e, chat.recent, swap) && e.key === 'Escape') { e.stopPropagation(); chat.list = false } } },
      label, chat.recent.length > 0 && m('i.n', chat.recent.length)),
    chat.list && topics.view({ items: chat.recent, pick: swap, empty: m('.none', '还没有存档的话题 · Ctrl J 新建'.T),
      row: (s, at) => m('button.res', { key: s.at, title: s.good ? '★ ' + s.good : '', ...at }, [m('.rt', (s.good ? '★ ' : '') + s.title, m('span.rc', when(s.at) + ' · ' + s.n)), s.snip && m('.rs', s.snip)]) })]) }

const Archive = doc => { const a = archiveOf(doc); if (!a || session.good === a.path) return null
  return m('.arch', { key: 'arch' }, [m('.at', { key: 'arch-at' }, [m('span', titleOf(doc) + ' · ' + '旧话题只读'.T),
      m('button', { title: 'chat/' + a.path + '.md', onclick: () => resume(a) }, '(继续对话?)'.T)]),
    ...a.msgs.map(x => x.role === 'user' ? m(User, { key: x.id, msg: x, ro: true }) : m(Assistant, { key: x.id, msg: x }))]) }

// top right: "+a −b" over everything the tools changed this session; click for the list (file · lines · undo)
const chgOpen = () => changes.open && Object.keys(changes.files).length > 0         // an emptied ledger shows no list, whatever `open` says
const Changes = () => { const fs = Object.entries(changes.files), { add, del } = totals(); if (!fs.length) return [null, null]
  const undo = f => revert(f).catch(e => say(T`撤回失败: ${e.message}`))
  return [m('button.chg', { title: '会话变更 · 点击查看'.T, class: chgOpen() ? 'on' : '', onclick: () => changes.open = !chgOpen() }, m('b.add', '+' + add), m('b.del', '−' + del)),
    chgOpen() && m('.chgs', [m('.list', fs.map(([f, c]) => m('.f', { key: f }, [
        m('a.n', { title: f, onclick: () => reader.open(c.key) }, c.key, c.base == null && m('i.new', '新'.T)),
        m('span.d', m('b.add', '+' + c.add), m('b.del', '−' + c.del)),
        m('button.rv', { title: '撤回这一个'.T, onclick: () => undo(f) }, '↶')]))),
      m('.all', [m('span', T`${fs.length} 个文件`), m('button', { onclick: () => revertAll().catch(e => say(T`撤回失败: ${e.message}`)) }, '全部撤回'.T)])])] }

const Chat = {                                                                    // the root mounted in the reader's 'chat' Host; beside the document chatDoc()
  oncreate: v => { v.dom.querySelector('.say')?.focus(); stick()
    const doc = v.dom.querySelector('.log > .doc'); if (doc) new ResizeObserver(() => { if (follow.on) doc.parentNode.scrollTop = doc.parentNode.scrollHeight }).observe(doc) },
  onupdate: () => auto(chatDoc()),
  view: () => {
    const doc = chatDoc(); if (!doc) return null                                   // (the reader is about to remove the Host)
    const t = session, d = chat.draft, st = chat.staged
    const [chip, panel] = Changes(), arch = Archive(doc)
    let at = ''                                                                   // the session spans documents: a divider where the open one changes
    const log = t.msgs.flatMap((x, i) => { const sep = x.doc && x.doc !== at ? (at = x.doc, [m('.at', { key: 'at' + x.id, onclick: () => reader.open(x.doc) }, m('span', titleOf(x.doc)))]) : []
      return [...sep, x.role === 'user' ? m(User, { key: x.id, i, msg: x }) : m(Assistant, { key: x.id, msg: x })] })
    return m('.chat', { class: [chat.fold && 'fold', chat.full && narrow.matches && 'full'].filter(Boolean).join(' '),
      onclick: e => { const a = e.target.closest('a[href^="#anchor:"]'); if (!a) return
        e.preventDefault(); const [x, y] = a.getAttribute('href').slice(8).split('-').map(Number); jump(a.closest('[data-doc]')?.dataset.doc || doc, x, y) } }, [
      m('.head', [Topics(t),
        m('.hr', [chip, m('span.mod', (models().find(x => x.id === chat.model)?.short ?? chat.model) + (chat.effortDefault ? ' · ' + chat.effortDefault : '')),
          chat.clock != null && m('span.clk', { class: t.busy ? 'on' : '' }, clockOf(chat.clock))])]),
      panel,
      m('.log.scroll' + (t.msgs.length ? '.has' : ''), scrollArea(), m('.doc', [                                  // the same scroll area as the document panes: native scroll + elastic overscroll
        arch,
        t.injected.length > 0 && m('.inj', { key: 'inj' }, T`上文 · ${t.injected.map(titleOf).join('、'.T)}`),
        !t.msgs.length && !arch && m('.hint', { key: 'hint' }, '问点什么。选中原文后双击 Ctrl+C 可引用 · Ctrl+悬停 标签/目录/搜索结果 = 选为上文'.T),
        log,
        st && m('.msg.t', { key: 'inject', onclick: () => chat.staged = null },       // >>N: a centred preview in the log; click withdraws it
          m('.k', '注入 · 下次发送时带上'.T), st.keys.map(k => m('.i', titleOf(k), m('span', ((text(k) || '').length / 1000).toFixed(1) + 'k'))))].flat().filter(Boolean))),
      m('.foot', [
        chat.note && m('.note', chat.note),
        chat.effort && m('.stage', T`推理深度 · ${chat.effort}`),
        (d || chat.editing) && m('textarea.draft', { value: d, rows: Math.min(8, d.split('\n').length), spellcheck: false, placeholder: '待发送'.T, title: 'Ctrl+Enter 发送 · Esc 返回输入框'.T,
          oninput: e => { chat.draft = e.target.value }, onfocus: () => chat.editing = true, onblur: () => chat.editing = false,
          onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); document.querySelector('.say').focus() } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } } }),
        m('input.say', { value: chat.input, list: 'chat-opts', placeholder: '>> 命令 · Enter 发送 · Shift+Enter 换行'.T, name: 'say', autocomplete: 'off', spellcheck: false,
          oninput: e => { chat.input = e.target.value
            if ((!e.inputType || e.inputType === 'insertReplacementText') && COMPLETE().includes(chat.input)) submit() },        // picked from the datalist
          onpaste: e => { const p = e.clipboardData?.getData('text') ?? ''; if (!/\n/.test(p.trim())) return      // several lines: as if Shift+Enter had been pressed (an <input> would flatten them) — the textarea queue takes them
            e.preventDefault(); const el = e.currentTarget, v = chat.input
            chat.draft = [d, (v.slice(0, el.selectionStart) + p.replace(/\r\n?/g, '\n').trim() + v.slice(el.selectionEnd)).trim()].filter(Boolean).join('\n'); chat.input = ''; m.redraw() },
          onkeydown: e => {
            if (e.isComposing) return
            if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); if (chat.input.trim()) { chat.draft = [d, chat.input.trim()].filter(Boolean).join('\n'); chat.input = '' } }
            else if (e.key === 'Enter') { e.preventDefault(); submit() }
            else if (e.key === 'Backspace' && !chat.input && d) { e.preventDefault(); const l = d.split('\n'); chat.input = l.pop(); chat.draft = l.join('\n') }
            else if (e.key === 'Escape') { e.stopPropagation(); chgOpen() ? changes.open = false : chat.input ? chat.input = '' : d ? chat.draft = '' : chat.full ? chat.full = false : t.busy?.abort() } } }),
        m('datalist#chat-opts', commands(chat.input).map(([value, label]) => m('option', { value, label })))])]) } }

// ---- initial setup: token (provider detected from its prefix) + the folder (documents are read from its doc* folder, topics go to chat/) ----
const form = { token: '', err: '', docs: [], pick: '' }
const loadDocs = async () => { form.docs = await api.docDirs(); form.pick = form.docs.includes(form.pick) ? form.pick : form.docs.includes(chat.mdRoot) ? chat.mdRoot : form.docs.includes('doc/') ? 'doc/' : form.docs[0] || ''; m.redraw() }
const showSetup = on => transition(() => chat.setup = on)                        // the dialog fades / pops under a view transition
const openSetup = () => { form.err = ''; showSetup(true); loadDocs() }
const finish = async () => { Object.assign(chat, await api.setup(form.token)); showSetup(false); form.token = ''
  if (form.pick && form.pick !== (chat.mdRoot || 'doc/')) { await api.setMdRoot(form.pick); return location.reload() }       // store.js reads mdRoot once, at start-up
  m.redraw(); if (chat.ready) say(chat.provider === 'mock' ? 'mock 模式已就绪'.T : '已保存 token'.T) }
const Setup = { view: () => chat.setup && m('.modal', { onclick: e => { if (e.target === e.currentTarget) showSetup(false) } },
  m('.setup', { onkeydown: e => { if (e.key === 'Escape') showSetup(false) } }, [          // no <form>/password field: Chrome would offer to save a "password"
    m('h3', 'Chat 初始设置'.T),
    m('label', 'token', m('input.secret', { type: 'text', autofocus: true, name: 'tk', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'data-lpignore': true, 'data-1p-ignore': true,
      placeholder: 'OpenRouter / ZenMux token · Magpie本机'.T, value: form.token, oninput: e => form.token = e.target.value, onkeydown: e => { if (e.key === 'Enter') finish() } })),
    m('.det', '话题只在 >>good 时存为 Chat文件夹/:分类/:内容名.md'.T),
    m('.row', [
      m('button[type=button]', { onclick: async () => { try { chat.folder = await api.pickFolder(); form.err = ''; await loadDocs() } catch (e) { form.err = e.name === 'AbortError' ? '' : '此浏览器不能打开文件夹(需要 Chromium)'.T } } },
        chat.folder ? T`文件夹: ${chat.folder}` : '打开 chat 文件夹…'.T),
      m('button[type=button]', { onclick: () => { form.token = 'mock'; finish() } }, '用 mock 试试'.T)]),
    form.docs.length > 0 && m('label', 'mdRoot(文档目录)'.T, m('select', { name: 'mdroot', value: form.pick, onchange: e => form.pick = e.target.value },
      form.docs.map(d => m('option', { value: d, selected: d === form.pick }, d)))),
    form.err && m('.det', form.err),
    m('.row', [m('button[type=button]', { onclick: () => showSetup(false) }, '取消'.T), m('button.go[type=button]', { onclick: finish }, '完成'.T)])])) }

// ---- mounting: the reader renders an empty Host where each root goes (kit.js: the chat seam); it can come and go with the layout ----
const mountAt = (name, root) => { let at = null
  const put = dom => { if (dom === at) return; if (at) m.mount(at, null); at = dom; if (dom) m.mount(dom, root) }
  put(hostOf(name)); on('host', h => h.name === name && put(h.dom)) }
mountAt('chat', Chat); mountAt('chat-setup', Setup)
on('chat', what => { what === 'setup' ? openSetup() : tldrMain(); m.redraw() })   // the reader's TLDR (an event: no Mithril handler of ours redraws)
