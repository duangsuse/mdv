// Chat: the state and the actions — one session, the model loop, the `>>` commands, topics, and the gestures that reach into the document. chat-view.js draws it (a guest of the
// reader, kit.js: the chat seam: mounts its own Mithril roots in the reader's Host divs, hears the reader's events, does everything else to it through `reader`).
// One session for the whole reader, not one per document: each message remembers the document that was open when it was written (anchors point there).
// It only becomes a file on `>>good`. Input is one line + a draft textarea (Shift+Enter / quotes land there; it doubles as the send queue, messages split by \n---\n). `>>` commands: see CMDS.
import { inf, reader, slot, chatDoc, on, emit, T, transition, narrow, coarse, lsKey, stored, ui } from '../kit.js'
import { sh, kv } from '../io/sh.js'
import { cfg } from '../fmt/md.js'
import { changes, accept, made } from '../io/changes.js'
import { api, blank, parts, fence, toMd, fromMd } from './chat-api.js'
import { agentTools, labelOf } from './chat-tools.js'
const { titleOf, text } = reader

const params = new URLSearchParams(location.search)
// What the reader keeps between visits (localStorage, written on assignment): the model list `>>sw` picks from is the presets (inf.MODELS) with the reader's changes on top
// ({add: [{id, short}], rm: [preset ids]}: only the changes, so new presets still arrive), and the `>>` prompts.
const prefs = Object.defineProperties({}, stored({ models: { add: [], rm: [] }, prompts: [], model: '', top: null }, lsKey))
const models = () => [...inf.MODELS.filter(x => !prefs.models.rm.includes(x.id)), ...prefs.models.add]
const chat = {
  provider: '', folder: '', mdRoot: '',
  get setup() { return reader.settings }, set setup(v) { reader.settings = v },   // the settings dialog is the reader's; this part of it shows while it is open
  model: params.get('chat') || models().find(x => x.id === prefs.model)?.id || models()[0]?.id || inf.MODELS[0].id,                                // ?chat=google/gemini-4-neon
  fold: false, hold: null, follow: { on: true },                           // fold: Ctrl held, assistant messages collapse · hold: {el, off} the Ctrl-clicked message · follow: the log sticks to its bottom
  input: '', draft: '', effort: null, prefix: null,           // draft: textarea text = pending messages split by \n---\n · effort: one-shot · prefix: >>md
  effortDefault: localStorage['mdv.effort'] || null,                        // >>H with nothing after it
  nutAsk: null,                                                             // {note, ok}: a Nutshell link was right-clicked, the next Enter in the input is its hint (ok(text); null = cancelled)
  note: '', clock: null,                                                    // clock: ms since the running reply started (or how long the last one took)
  recent: [], list: false }                                                  // recent: the topics left behind (newest first, at most inf.RECENT) · list: their popup under the title is open
// ready (configured) and full (phones: the chat covers the document) are the reader's to know: kit.js's slot
slot.present = true                                                         // the reader's TLDR button then hands its tap to the chat (without us it just toggles)
const configure = ({ ready, ...s }) => { slot.ready = ready; Object.assign(chat, s) }
const log = () => document.querySelector('.chat .log')
// Where the chat is on screen: chatDoc() (kit.js) — the reader renders the Host by it; quoting, anchors, Ctrl+J and >>md all go by it.
const say = (t, ms = 4500) => { chat.note = t; clearTimeout(say.t); say.t = setTimeout(() => { chat.note = ''; m.redraw() }, ms); m.redraw() }
api.init().then(s => { configure(s); m.redraw() })
api.recents().then(r => { chat.recent = r; m.redraw() })

// ---- the session: one for everything, loaded from the autosave ----
let uid = 0
const session = { msgs: [], injected: [], busy: null, queued: false, ask: null, good: '', autoed: new Set() }   // good: the file it was saved to by >>good · autoed: documents >>md already sent
api.restore().then(r => { if (r && !session.msgs.length) Object.assign(session, { msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: r.good || '' });
  if (prefs.top == null) stick(); else { follow.on = false; memo.hold(prefs.top) }
  ;
  m.redraw() })   // back where the log was left, or at its end (no top-level await: the reader mounts us as soon as this file has run)
let warned = false
const keep = () => api.keep(session.msgs.length ? session : null).then(ok => { if (!ok && !warned) { warned = true; say('会话未能持久化'.T) } })
let keptAt = 0, keptT                                                              // while a reply runs it is stored after each model turn (at most every 2 s, the last one always), so a reload mid-task keeps what was done
const keepSoon = () => { clearTimeout(keptT)
  const wait = keptAt + 2000 - Date.now()
  if (wait <= 0) { keptAt = Date.now(); keep() } else keptT = setTimeout(() => { keptAt = Date.now(); keep() }, wait) }
const here = () => chatDoc() || reader.left                                            // the document beside the chat

const hash = s => s.split('\n').map((l, i) => `${i + 1}| ${l}`).join('\n')        // hashline: every line numbered, so replies can cite [[L12-L18]]
// The context is session.injected, an append-only list (pins and >>N both only append what is missing, so the prompt's prefix stays put and the provider's cache keeps hitting).
// The open document is not part of it: it goes after them, as a "# DOC" like the rest, and "# OPEN" names it (a pinned open document keeps its place in the list).
const add = keys => { for (const k of keys) if (!session.injected.includes(k)) session.injected.push(k) }
const system = (doc, writable, anchor, nut) => { add(reader.pins)                       // (a pin made while the chat was not ready, or before this topic began)
  return [inf.SYS + (writable ? inf.SYS_EDIT : inf.SYS_RO), ...[...session.injected, ...session.injected.includes(doc) ? [] : [doc]].map(k => `# DOC ${k}\n` + hash(text(k) || '')),
    `# OPEN ${doc}`, ...anchor ? [inf.ANCHOR] : [], ...nut ? [inf.NUT] : []].join('\n\n') }
const drop = k => reader.pins.includes(k) ? reader.togglePin(k) : session.injected = session.injected.filter(x => x !== k)   // a pinned one is unpinned (its event does the rest)
const shown = doc => [doc, ...session.injected.filter(k => k !== doc)]              // what the reader is told, the open one first

// The log follows the bottom only while the reader is at the bottom: scrolling up lets go, coming back to the end (or sending) takes hold again.
// Growth is followed by a ResizeObserver (Chat.oncreate) — after layout, before paint — so streaming text never jitters and never drags a reader who is browsing back.
const follow = chat.follow
const stick = () => { follow.on = true; requestAnimationFrame(() => { const l = log(); l && (l.scrollTop = l.scrollHeight) }) }
let lastTop = 0
// The log's scroll position outlives the chat's remounts and a reload. The replies are laid out late (markdown, fonts), so a restored position is held for 1.5 s while the log grows
// (Chat.oncreate's ResizeObserver re-applies it; those programmatic scrolls are not saved) and let go at the first wheel / touch / press.
const memo = { settle: null, at: () => null, top: () => prefs.top,
  hold: top => { memo.settle = { top, until: performance.now() + 1500 }; const l = log(); if (l) l.scrollTop = top },
  active: () => memo.settle && performance.now() < memo.settle.until ? memo.settle : null,
  save: top => { if (memo.active()) return; clearTimeout(memo.t); memo.t = setTimeout(() => prefs.top = follow.on ? null : Math.round(top), 300) } }
document.addEventListener('scroll', e => { const l = e.target; if (!l.matches?.('.chat .log')) return
  const gap = l.scrollHeight - l.clientHeight - l.scrollTop
  if (gap < 8) follow.on = true; else if (l.scrollTop < lastTop - 1) follow.on = false
  lastTop = l.scrollTop }, true)
// session messages → pi's Message[] (user / assistant with toolCall blocks / toolResult). Calls without a result (cut off) and results without a call are dropped.
const piMsg = (role, content, more) => ({ role, content, timestamp: 0, ...more })
const said = text => blank(chat.model, text, { timestamp: 0 })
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

// md.js: `[:词]` with no footnote `[^词]` to open — the AI's short answer to 词. It is asked in this chat, where the reader can watch it: a message ":词❓" with the lines around the link (pyexpander.js) goes into the talk,
// the box streams the reply as it comes, and when it is back both messages leave the talk (nothing of it stays in the conversation) and the answer is kept in IndexedDB (per docs root, note and article) so the next click is free.
// A reply of the reader's own is never cut off: the question waits until it is done. Right-click → regenerate asks cfg.hint first: the next Enter in the input is the hint (empty is fine).
const nutKey = (note, doc) => `nut:${reader.root}\0${note}\0${doc.length}:${doc.slice(0, 60)}`
cfg.cached = async (note, doc) => !!await kv.get(nutKey(note, doc))                      // the ❗ on a link whose answer is kept
cfg.send = text => { const d = chat.draft                                                // a quick-reply link in the last message: the reader's next message (or queued behind what is typed / running)
  if (!chat.input.trim() && !d.trim() && !session.busy) sendNext(text); else { chat.draft = [d, chat.input.trim(), text].filter(Boolean).join('\n')
    chat.input = '' }
  m.redraw() }
const cancelNut = () => { chat.nutAsk?.ok(null); chat.nutAsk = null; m.redraw() }
cfg.hint = (note, prev = '') => { cancelNut()
  return new Promise(ok => { chat.nutAsk = { note, ok }
    chat.input = prev
    if (narrow.matches) slot.full = true;
    m.redraw()
    setTimeout(() => document.querySelector('.chat .say')?.focus(), 50) }) }
cfg.gen = async (note, doc, onText, signal, { fresh = false, extra = '', key = '', around = '' } = {}) => {      // fresh: skip the kept answer and replace it · extra: the reader's hint · around: the quoted lines
  if (!slot.ready) throw new Error('AI 未配置 · 右键 TLDR'.T)
  const kept = nutKey(note, doc), hit = !fresh && await kv.get(kept); if (hit) return hit
  const stop = () => new DOMException('aborted', 'AbortError')
  while (session.busy) { if (signal.aborted) throw stop(); await new Promise(r => setTimeout(r, 300)) }
  const t = session, q = { role: 'user', text: [`:${note}❓`, around, extra].filter(Boolean).join('\n'), id: ++uid, doc: key || here(), nut: true }
  t.msgs.push(q); stick(); const p = run({ nut: true, effort: chat.effortDefault }), reply = t.msgs.at(-1), ctl = t.busy; reply.nut = true
  const prose = () => parts(reply.text).map(x => x.text ?? '').join('').trim(), tick = setInterval(() => { const x = prose(); if (x) onText(x) }, 100), abort = () => ctl.abort()
  signal.addEventListener('abort', abort, { once: true })
  try { await p } finally { clearInterval(tick)
    signal.removeEventListener('abort', abort)
    for (const x of [reply, q]) { const i = t.msgs.indexOf(x); if (i >= 0) t.msgs.splice(i, 1) }
    ;
    keep()
    m.redraw() }
  if (ctl.signal.aborted) throw stop()                                                  // closed, or a newer reply took over
  if (reply.err) throw new Error(reply.err)
  const out = prose(); if (!out) throw new Error('no answer')
  kv.set(kept, out); return out }

const askOne = (c, signal, onAll) => new Promise(ok => {                         // write / edit wait for the reader: click = approve one, >>y / >>n = approve / refuse all remaining in this reply
  if (signal.aborted) return ok(false)
  let done = false; const onAbort = () => entry.ok(false)
  const entry = { c, ok: (v, all) => { if (done) return;
    done = true
    if (all) onAll?.(v);
    signal.removeEventListener('abort', onAbort)
    if (session.ask === entry) session.ask = null;
    ok(v)
    m.redraw() } }
  session.ask = entry; signal.addEventListener('abort', onAbort, { once: true }); m.redraw() })
// The reply: pi's agent loop (chat-api.js) runs model → tools → model…; its events are written into the reply as text and fences, which is all the session keeps.
// The tools are chat-tools.js's, one at a time; write / edit / finish-dirs wait for the reader's approval (`ask` above) inside them.
// The typewriter: a reply shows `reply.shown` characters of its prose (chat-view.js; a tool block counts as nothing and comes out once the prose before it has). The pointer chases what has
// streamed in — a token per tick at least, faster the longer the backlog (it catches up in about a third of a second). A token is a word as Intl.Segmenter sees it (it knows where Chinese words end);
// the spaces and marks before it come out with it.
// Other replies (a restored session, a saved topic) have no `shown`: all of it. Reduced motion: no typing.
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const words = new Intl.Segmenter(navigator.language, { granularity: 'word' })
const upTo = (prose, from, want) => { let to = from                                 // the end of the first word that makes `want` characters from `from`
  for (const { segment, isWordLike } of words.segment(prose.slice(from, from + want + 64))) { to += segment.length; if (isWordLike && to - from >= want) break }
  return to }
// Gemini's reasoning summaries head each step **like this**: the newest heading shows beside "推理 · 12s" (chat-view.js) and is typed out by the same ticker.
const subtitleOf = think => [...(think ?? '').matchAll(/^\*\*(.+?)\*\*[ \t]*$/gm)].at(-1)?.[1]
const typewrite = reply => { clearInterval(reply.typer)
  if (calm.matches) return void (reply.shown = Infinity);
  reply.shown = 0
  reply.sub = ''
  reply.subShown = 0
  reply.typer = setInterval(() => { if (!session.msgs.includes(reply)) return clearInterval(reply.typer)      // the topic was cleared meanwhile
    const prose = parts(reply.text).map(p => p.text ?? '').join(''), gap = prose.length - reply.shown, sub = subtitleOf(reply.think) ?? ''
    if (sub !== reply.sub) { reply.sub = sub; reply.subShown = 0 }                                            // a new heading starts over
    const typingSub = reply.subShown < sub.length
    if (gap <= 0 && !typingSub) { if (!reply.live) { clearInterval(reply.typer); reply.shown = reply.subShown = Infinity; m.redraw() } return }
    if (gap > 0) reply.shown = upTo(prose, reply.shown, Math.max(1, Math.ceil(gap / 12)))
    if (typingSub) reply.subShown = upTo(sub, reply.subShown, 1)
    m.redraw() }, 30) }
const run = async ({ anchor = false, effort = null, at, nut = false } = {}) => {              // answer msgs[at] (default: the last one); a reply after it is regenerated in place
  const t = session; t.busy?.abort()                                              // stop the running reply before its message may be reused
  const ctl = new AbortController(), i = at ?? t.msgs.length - 1, doc = t.msgs[i].doc || here(); let reply = t.msgs[i + 1]
  if (at != null && reply?.role === 'assistant') Object.assign(reply, { text: '', doc }); else t.msgs.splice(i + 1, 0, reply = { role: 'assistant', text: '', id: ++uid, doc })
  t.busy = ctl; reply.live = true; delete reply.think; delete reply.thinkAt; typewrite(reply)
  const mine = () => t.busy === ctl                                               // a newer run (re-asked, new topic) owns the reply now: write nothing more
  const add = s => { if (mine()) { reply.text += s; m.redraw() } }
  const gap = () => reply.text && !reply.text.endsWith('\n\n') ? '\n\n' : ''
  const note = s => { reply.err = s; add(gap() + '⚠ ' + s) }                                     // an error, the round limit: plain text in the reply, as always
  const t0 = performance.now(), tick = setInterval(() => { chat.clock = performance.now() - t0; m.redraw() }, inf.timing.CLOCK_MS); chat.clock = 0
  let turns = 0, batch = null                                                     // batch (true | false): >>y / >>n applies to the rest of this reply (finish-dirs still asks unless it was the pending call)
  const ask = (c, sig) => batch != null && !(batch && c.name === 'finish-dirs') ? Promise.resolve(batch) : askOne(c, sig, v => batch = v)
  try { const writable = await sh.state() === 'granted'
    await api.run({ system: system(doc, writable, anchor, nut), messages: wire(t.msgs.slice(0, i + 1).filter((x, k) => !x.nut || k === i), doc),   // (a Nutshell question is no part of the conversation: only its own run sees it)
      tools: nut ? agentTools(false, ask).filter(x => ['ls', 'grep', 'read'].includes(x.name)) : agentTools(writable, ask), model: chat.model, effort, signal: ctl.signal,   // (a Nutshell question may only look things up: ls, grep, read)
      stop: () => ctl.signal.aborted || ++turns >= inf.ROUNDS,                         // stopped (Esc, a newer run): no further turn
      on: e => { if (!mine()) return
        if (e.type === 'turn_end') keepSoon()
        if (e.type === 'message_update') { const d = e.assistantMessageEvent
          if (d.type === 'text_delta') add(d.delta)
          else if (d.type === 'thinking_delta') { reply.think = (reply.think ?? '') + d.delta
            reply.thinkAt ??= performance.now()
            reply.thinkMs = performance.now() - reply.thinkAt
            m.redraw() } }
        else if (e.type === 'message_end' && e.message.role === 'assistant') {             // the turn's calls, all before their results
          for (const c of e.message.content.filter(c => c.type === 'toolCall')) add(gap() + fence('tool', { id: c.id, name: c.name, args: c.arguments }))
          if (e.message.stopReason === 'error') note(e.message.errorMessage || 'error')
          else if (e.message.stopReason === 'length') note('已达长度上限 · 回复被截断'.T) }
        else if (e.type === 'tool_execution_end') add(fence('result', { id: e.toolCallId, name: e.toolName, ...e.isError && { isError: true }, text: e.result.content.map(c => c.text ?? '').join('') })) } })
    if (turns >= inf.ROUNDS) add(gap() + T`⚠ 已到 ${inf.ROUNDS} 轮上限 · 说「继续」接着做`) }
  catch (e) { if (e.name !== 'AbortError') note(e.message) }
  finally { clearInterval(tick); reply.live = false; if (mine()) chat.clock = performance.now() - t0 }
  if (!mine()) return                                                             // superseded
  t.busy = null
  keep()
  m.redraw()
  emit('done', { text: reply.text })
  if (performance.now() - t0 >= 5000) ui.flash(document.querySelector('.chat'), 'bulb');
  pump() }      // the clock stopped after a long wait (5 s+): one soft flicker

const send = (content, { anchor = false, effort = null } = {}) => {
  const t = session
  t.msgs.push({ role: 'user', text: content, id: ++uid, doc: here() }); keep(); stick(); return run({ anchor, effort }) }
const sendNext = content => {                                                   // consumes the one-shot effort
  const effort = chat.effort ?? chat.effortDefault
  chat.effort = null; return send(content, { effort }) }
const pump = () => { if (session.busy || !session.queued) return                // the textarea is the send queue: items split by "\n---\n", sent one after another
  const [first, ...rest] = chat.draft.split('\n---\n').map(x => x.trim()).filter(Boolean)
  chat.draft = rest.join('\n---\n'); session.queued = rest.length > 0; if (first) sendNext(first); m.redraw() }
const edit = (i, v) => { Object.assign(session.msgs[i], { text: v, id: ++uid }); run({ at: i }) }      // rewriting a question regenerates only the next reply

// ">>md": whenever a document the prefix has not been sent for is open, send the prefix (the open doc is already in # DOC context)
const auto = doc => {
  if (chat.prefix == null || !slot.ready || session.busy || session.autoed.has(doc) || typeof text(doc) != 'string') return
  session.autoed.add(doc); send(chat.prefix, { effort: chat.effortDefault }) }

// ">>N" (0-10): the first N results of the search box's query (the one typed now, or the last one it was left with);
// with no query, the documents opened from search, then history. Never one that is already context (the open one, a pinned one, an earlier >>N).
const fresh = keys => keys.filter((k, i, a) => a.indexOf(k) === i && !shown(here()).includes(k))
const pick = n => fresh(reader.candidates()).slice(0, n)
// Ctrl+hover (pills, drawer, search results) pins a document, and a pinned document is context like a >>N one: pinning appends it (if missing), unpinning takes it out, at once.
on('pin', ({ k, on }) => on ? add([k]) : void (session.injected = session.injected.filter(x => x !== k)))
// Recent topics: leaving a session (Ctrl+J, picking another, continuing an old md one) files it at the front of `chat.recent` (8 at most, the oldest drops off).
const snapOf = t => { const first = t.msgs.find(x => x.role === 'user'), last = [...t.msgs].reverse().find(x => x.role === 'assistant' && parts(x.text).some(p => p.text?.trim()))
  return { md: toMd(t), good: t.good || '', at: Date.now(), n: t.msgs.length, title: (first?.text ?? '').split('\n')[0].trim().slice(0, 60) || titleOf(t.msgs[0].doc || here()),
    snip: last ? parts(last.text).filter(p => p.text != null).map(p => p.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100) : '' } }
const stash = () => { if (!session.msgs.length) return false
  const s = snapOf(session)
  chat.recent = [s, ...chat.recent.filter(x => !(s.good && x.good === s.good))].slice(0, inf.RECENT)
  api.setRecents(chat.recent)
  return true }
const reset = (extra = {}) => { session.busy?.abort(); const n = accept(); made.clear()                                  // the changes so far are accepted
  Object.assign(session, { msgs: [], injected: [...reader.pins], good: '', queued: false, ask: null, busy: null, autoed: new Set([here()]), ...extra })
  chat.draft = ''; chat.clock = null; chat.list = false; return n }
const clearTopic = () => { const saved = stash(), n = reset(); keep()
  say(n ? T`话题已清空 · ${n} 个文件的变更已保留` : saved ? '话题已存档 · 点左上角切回'.T : '话题已清空'.T); m.redraw() }
const swap = s => transition(() => { chat.recent = chat.recent.filter(x => x !== s)
  stash()                // cross-fades (view transition) · the one picked leaves the list; the current one takes the front
  const r = fromMd(s.md); reset({ msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: s.good })
  api.setRecents(chat.recent); keep(); say(T`切到话题 · ${s.title}`); stick() })
// ">>good [name]": the session becomes chat/分类/文.md (the first document it was about) or chat/<name>.md; a name taken by an older session gets -2, -3…; asking again updates the same file
const good = async name => { const t = session; if (!t.msgs.length) return say('还没有内容可存'.T)
  try { name = name?.replace(/^\/+|\.md$/g, '')
    if (name || t.good.startsWith('/')) {                                       // with a name: a document in the docs root's "all" category (t.good "/all/名"), readable in the drawer
      const nm = (name ?? t.good.slice(5)).replace(/\//g, '-'), key = 'all/' + nm
      if (reader.docs.includes(key) && t.good !== '/' + key) return say(T`已有同名文档: ${key}`)
      const md = toMd(t)
      await sh.set(reader.root + key + '.md', md)
      reader.addCat('all')
      reader.addDoc(key, md)
      t.good = '/' + key
      keep()
      say(T`已存为 ${reader.root + key}.md`) }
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

// ---- the `>>` commands: one table. Each row says what a word after >> does (`is` · run), and how the input's help list shows it:
//   run(arg, word, draft) → nothing (done) or { rest } (go on and send `rest`; draft: the textarea has text, so a bare command still sends)
//   taps() — help rows [value, label] that one tap submits (the input's native <datalist>: on Android the keyboard shows it as suggestions)
//   typed  — its help row when it takes an argument ("…␠": picking it only fills the input) · sub(v) — the list of its own once you type `>>name`
//   also   — values the datalist submits without listing them
const pending = () => session.ask && `${session.ask.c.name} ${labelOf(session.ask.c.args)}`.trim()   // what waits for the reader's yes / no
const CMDS = {
  urgent: { taps: () => [...pending() ? [['>>y', T`全部批准 · ${pending()}`], ['>>n', T`全部拒绝 · ${pending()}`]] : [], ...session.busy ? [['>>stop', '停止当前生成'.T]] : []],   // always first
    is: /^stop$/, run: () => { if (!session.busy) return say('没有在生成'.T); session.busy.abort(); session.queued = false; say('已停止生成'.T) } },
  prompt: { taps: () => prefs.prompts.map(s => ['>>' + s, '您定义的任务'.T]) },
  sw: { is: /^sw$/, taps: () => models().map(x => ['>>sw ' + x.short, T`问问 ${x.id}`]), sub: () => models().map(x => ['>>sw ' + x.short, x.id]),   // each command is one help line; its arguments only show once you type it
    run: k => { if (!k) return say(T`当前: ${chat.model} · 可选: ${models().map(y => y.short).join(' ')}`)
      const pre = inf.MODELS.find(y => y.short === k || y.id === k)                     // a preset that was removed comes back; any other new id is remembered, like a >> prompt
      let mod = models().find(y => y.short === k || y.id === k)
      if (!mod) { if (pre) { prefs.models = { ...prefs.models, rm: prefs.models.rm.filter(id => id !== pre.id) }
          mod = pre } else { mod = { id: k, short: k.split('/').pop() }
          prefs.models = { ...prefs.models, add: [...prefs.models.add, mod] } } }
      chat.model = prefs.model = mod.id; say(T`模型: ${mod.id}`) } },
  good: { is: /^good$/, taps: () => [['>>good', '把这段会话存成 chat/分类/文.md · >>good 名: 存进文集的 all 分类'.T]], run: name => good(name) },
  set: { is: /^set(up)?$/, taps: () => [['>>set', 'Chat 设置 (token / 文件夹 / mdRoot)'.T]], run: () => openSetup() },
  N: { is: /^(10|\d)$/, taps: () => [['>>3', '0-10 = 注入搜索结果前 N 篇 · 试试 Ctrl+悬停 文档'.T]], also: ['>>0', '>>1', '>>2'],
    run: (arg, w, d) => { const keys = pick(+w)
      add(keys)                                       // like a pin: context at once (the 上文 line above the log; a click on it takes one out)
      if (keys.length) say(T`已加入上文 ${keys.length} 篇`); if (arg || d) return { rest: arg } } },
  M: { is: /^[LMHXY]$/, taps: () => [['>>L', '低推理提速(默认) · 再输取消'.T]], typed: ['>>M ', 'L/M/H/X/Y = 推理 low/medium/high/xhigh/max'.T],
    run: (arg, w, d) => { const e = inf.EFFORTS[w]
      if (arg || d) { chat.effort = e; return { rest: arg } }
      chat.effortDefault = chat.effortDefault === e ? null : e; chat.effortDefault ? localStorage['mdv.effort'] = e : localStorage.removeItem('mdv.effort')
      if (chat.effortDefault) say(T`默认推理深度: ${e}`) } },
  md: { is: /^md$/, typed: ['>>md ', '打开新文档时自动发送的提示词(基于当前上文)'.T],
    run: prefix => { chat.prefix = prefix || null
      if (chat.prefix != null && session.msgs.length) session.autoed.add(here())          // a conversation is going on: it starts with the next document
      say(chat.prefix == null ? '>>md 已关闭'.T : T`>>md: 之后每打开一篇没发过的文档,自动发送「${chat.prefix}」(刷新页面前有效)`) } },
  rm: { is: /^rm$/, typed: ['>>rm ', '删除记住的 prompt 或模型(>>rm sw 名) · 单独输入: 清除阅读进度'.T],
    sub: () => [...prefs.prompts.map(s => ['>>rm ' + s, '删除'.T]), ...models().map(x => ['>>rm sw ' + x.short, '删除'.T + ' · ' + x.id])],
    run: k => { if (!k) { reader.clearProgress(); return say('已清除阅读进度'.T) }          // a bare >>rm forgets how far each document was read (the pill / row tint)
      const name = /^sw\s+(.*)$/s.exec(k)?.[1].trim()                                   // ">>rm sw 名" is a model (presets too), ">>rm 文字" a prompt
      if (name == null && prefs.prompts.includes(k)) return void (prefs.prompts = prefs.prompts.filter(s => s !== k))
      const mod = models().find(y => y.short === (name ?? k) || y.id === (name ?? k)); if (!mod) return
      prefs.models = { add: prefs.models.add.filter(y => y.id !== mod.id), rm: inf.MODELS.some(y => y.id === mod.id) ? [...new Set([...prefs.models.rm, mod.id])] : prefs.models.rm }
      say(T`已删除模型: ${mod.id}`) } } }
// Touch has no typing: what is one tap away comes first — your prompts, then the models, then the one-tap commands, the typed ones last. A keyboard reaches the commands by typing, so there the prompts are last.
const ORDER = { touch: ['urgent', 'prompt', 'sw', 'good', 'set', 'N', 'M', 'md', 'rm'], keys: ['urgent', 'set', 'M', 'N', 'rm', 'md', 'good', 'sw', 'prompt'] }
const commands = v => { const own = Object.entries(CMDS).find(([k, c]) => c.sub && v.startsWith('>>' + k))
  return own ? own[1].sub() : ORDER[coarse.matches ? 'touch' : 'keys'].flatMap(k => [...CMDS[k].taps?.() ?? [], ...CMDS[k].typed ? [CMDS[k].typed] : []]) }
const picks = () => Object.values(CMDS).flatMap(c => [...c.taps?.().map(r => r[0]) ?? [], ...c.sub?.().map(r => r[0]) ?? [], ...c.also ?? []])   // what a datalist pick submits at once
const submit = async () => {
  if (chat.nutAsk) { const a = chat.nutAsk, v = chat.input.trim()
    chat.nutAsk = null
    chat.input = ''
    return a.ok(v) }      // the hint for the right-clicked Nutshell link
  await api.ensure()
  reader.rescan().catch(() => {})                                   // (permission asked on this keypress) the folder may have become readable
  const value = chat.input.trim(), t = session, d = chat.draft
  chat.input = ''
  const cmd = value.startsWith('>>') && value.slice(2).trim()
  if (value.startsWith('>>') && !cmd) return
  const word = cmd || value, yes = /^(y|yes|批准|同意)$/i.test(word) && word !== 'Y', no = /^(n|no|拒绝)$/i.test(word)     // (>>Y is the effort "max", so a bare Y is not a yes)
  if (t.ask && (yes || no)) return t.ask.ok(yes, true)                                   // >>y / >>n (or plain y / n): approve / refuse all remaining prompts in this reply
  let rest = value
  if (cmd) {                                       // a command with nothing after it changes a setting; with a prompt after it, it applies to that message only
    if (yes || no) return say('没有待审批的操作'.T)
    const [w] = cmd.split(/\s+/), c = Object.values(CMDS).find(x => x.is?.test(w))
    if (c) { const out = c.run(cmd.slice(w.length).trim(), w, !!d.trim())
      if (!(out && 'rest' in out)) return;
      rest = out.rest }   // only { rest } goes on (good() returns a promise)
    else if (!prefs.prompts.includes(cmd)) { prefs.prompts = [...prefs.prompts, cmd]; return say('已记住,点输入框即可复用'.T) }
    else rest = cmd }
  if (t.busy) { const item = rest.trim()                                       // non-blocking: it joins the queue in the textarea
    if (item || d.trim()) { chat.draft = [d.trim(), item].filter(Boolean).join('\n---\n'); t.queued = true } return }
  const all = [d, rest].filter(x => x.trim()).join('\n').split('\n---\n').map(x => x.trim()).filter(Boolean); if (!all.length) return
  chat.draft = all.slice(1).join('\n---\n'); t.queued = all.length > 1
  sendNext(all[0]) }

// ---- document-side gestures: double Ctrl+C quotes the selection · right click without selection flashes the chat ----
let lastCopy = 0
document.addEventListener('copy', () => {
  const doc = chatDoc(), s = getSelection(); if (!doc || s.isCollapsed) return
  const pane = s.anchorNode?.parentElement?.closest('.pane'); if (pane?.dataset.doc !== doc) return
  const now = Date.now(); if (now - lastCopy > 500) return void (lastCopy = now)
  lastCopy = 0; const sel = s.toString().trim(), ln = ui.linesOf(doc, sel)
  const quote = (ln ? `[[L${ln[0]}-L${ln[1]}]]\n` : '') + sel.split('\n').map(l => '> ' + l).join('\n')
  const d = chat.draft
  if (!chat.input.trim() && !d.trim() && !session.busy) { send(quote, { anchor: true }) }   // nothing typed: send it, ask for one anchor
  else { chat.draft = [d, chat.input.trim(), quote].filter(Boolean).join('\n'); chat.input = '' }
  m.redraw() })
// A passage selected in a reply (chat-view.js): "{selection} ?" — sent at once when nothing is typed or running, else it joins the draft like a quote.
const askSelection = s => { const d = chat.draft, q = s + ' ?'
  if (!chat.input.trim() && !d.trim() && !session.busy) sendNext(q); else { chat.draft = [d, chat.input.trim(), q].filter(Boolean).join('\n'); chat.input = '' }
  m.redraw() }
// Right click in the open document, with nothing selected (a selection keeps the browser's own menu): the chat scrolls to (and flashes) the anchor nearest to
// where you clicked, up to inf.NEAR lines away; again = the next nearest. Blank space counts: the nearest paragraph stands in.
// An anchor that covers the spot is just shown; one a few lines off also selects its exact range in the document. Nothing near: the whole chat flashes.
let cycle = { key: '', n: 0 }
const blockAt = (pane, e) => { const hit = e.target.closest(inf.BLOCKS); if (hit && pane.contains(hit)) return hit
  let best, near = Infinity
  for (const b of pane.querySelectorAll(inf.BLOCKS)) { const r = b.getBoundingClientRect(), d = Math.max(0, r.top - e.clientY, e.clientY - r.bottom)
    if (d < near) { near = d; best = b } }
  return best }
const pointAtChat = (doc, ln) => { if (!ln) return false
  const hits = [...document.querySelectorAll('.chat a[href^="#anchor:"]')].flatMap(a => {
    if (ui.docOf(a) !== doc) return []                           // anchors of another document
    const span = ui.spanOf(a), d = Math.max(0, span[0] - ln[1], ln[0] - span[1])   // lines between the two ranges
    return d <= inf.NEAR ? [{ a, d, span }] : [] }).sort((p, q) => p.d - q.d)
  if (!hits.length) return false
  const key = doc + ln; cycle = { key, n: cycle.key === key ? (cycle.n + 1) % hits.length : 0 }
  const { a, d, span } = hits[cycle.n]; a.scrollIntoView({ block: 'center', behavior: 'smooth' }); ui.flash(a, 'hit', 900)
  if (d) { const r = ui.rangeFor(doc, span[0], span[1])?.r; if (r) ui.select(r) }   // not exactly there: show what the anchor means
  return true }
addEventListener('contextmenu', e => {
  const doc = chatDoc(), pane = e.target.closest?.('.pane')
  if (!doc || !session.msgs.length || pane?.dataset.doc !== doc || !pane.querySelector('.doc') || !getSelection().isCollapsed) return
  const el = blockAt(pane, e), ln = el?.matches('.title') ? [1, 1] : el && ui.linesOf(doc, el.textContent.trim())   // the title stands for the top
  e.preventDefault(); pointAtChat(doc, ln) || ui.flash(document.querySelector('.chat'), 'bulb') })
// Ctrl held = the chat as a minimap: the replies fold away, the reader's own messages stay. Not while typing (an input has the focus: Ctrl+C / V / Enter there are the editor's).
//  · Ctrl+click a message of yours: where it is on screen is kept when the replies unfold again (hold)
//  · Ctrl+C (nothing selected): all your messages to the clipboard, split by "---" — the same as the textarea queue, so pasting it there and sending replays them
const typing = () => document.activeElement?.closest?.('input,textarea,[contenteditable]')
const unfold = () => { if (!chat.fold) return; chat.fold = false; m.redraw()
  const h = chat.hold; chat.hold = null; if (!h?.el.isConnected) return
  const box = log(), until = performance.now() + 450      // the replies unfold over .28 s: keep the message where it was meanwhile
  const step = () => { follow.on = false
    box.scrollTop += h.el.getBoundingClientRect().top - box.getBoundingClientRect().top - h.off
    if (performance.now() < until) requestAnimationFrame(step) }
  requestAnimationFrame(step) }
const myMessages = () => session.msgs.filter(x => x.role === 'user').map(x => x.text.trim()).join('\n---\n')
addEventListener('keydown', e => {
  if (e.key === 'Control' && !chat.fold && !typing()) { chat.fold = true; m.redraw() }
  if (chat.fold && e.ctrlKey && e.key.toLowerCase() === 'c' && getSelection().isCollapsed && session.msgs.length) { e.preventDefault()
    navigator.clipboard?.writeText(myMessages()); document.querySelectorAll('.chat .msg.u').forEach(el => ui.flash(el, 'copied', 500)) }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j' && chatDoc()) { e.preventDefault(); clearTopic() }
  if (e.key === 'Escape' && slot.full && !e.target.closest?.('[contenteditable],dialog')) { slot.full = false; m.redraw() } })
addEventListener('keyup', e => { if (e.key === 'Control') unfold() })
addEventListener('blur', unfold)
addEventListener('focusin', () => { if (chat.fold && typing()) unfold() })

// TLDR's main button (the reader's 'chat' event, phones): the settings, or once configured the fullscreen chat
const openSetup = () => { chat.setup = true }
const tldrMain = () => { if (narrow.matches && slot.ready) slot.full = !slot.full; else openSetup() }
on('send', text => { chat.input = text; submit() })                              // the black-box seam (test/): 'send' types a line and presses Enter, 'done' (emitted by run) carries the finished reply
on('chat', () => { tldrMain(); m.redraw() })   // the reader's TLDR (an event: no Mithril handler of ours redraws)
// what chat-view.js reads and calls
export { chat }
Object.assign(chat, { cancelNut, memo, session, shown, drop, askSelection, subtitleOf, models, pending, commands, picks, say, configure, submit, edit, swap, clearTopic, resume, archiveOf, stick, auto })
