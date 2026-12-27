// Chat: the state — `chat` (what the views show), `session` (the transcript), `prefs` — and what changes it without asking the model: the context list, topics (file / switch / resume), >>good, and the
// gestures that only touch the document or the log. chat-run.js asks the model (the loop, the send queue, Nutshell answers); chat-cmds.js is the input line and its `>>` commands; chat-view.js draws it all
// (a guest of the reader, kit.js: the chat seam: mounts its own Mithril roots in the reader's Host divs, hears the reader's events, does everything else to it through `reader`).
// The main chat follows the reader, not one session per document: each message remembers the document that was open when it was written (anchors point there).
// It only becomes a file on `>>good`.
import { on, transition, narrow, pointer } from '../util.js'
import { T, lsKey, stored } from '../store.js'
import { inf, reader, slot, chatDoc, ui } from '../kit.js'
import { sh } from '../io/sh.js'
import { accept, made } from '../io/changes.js'
import { api, parts, toMd, fromMd } from './chat-api.js'
import { labelOf, toolOf } from './chat-tools.js'

export const
  va‍rs = 'fn'
, createChat = (left = false) => {
  const life = new AbortController(), opts = { signal: life.signal }
  const prefs = left ? { ...saved, top: null, draft: '' } : saved
  const selector = left ? '.chat.left' : '.chat.main'
  const root = () => document.querySelector(selector)
  const models = () => [...inf.MODELS.filter(x => !prefs.models.rm.includes(x.id)), ...prefs.models.add]
  , configure = ({ ready, ...s }) => { slot.ready = ready; Object.assign(chat, s) }
  , log = () => root()?.querySelector('.log')
  , say = (t, ms = 4500) => { chat.note = t; clearTimeout(say.t); say.t = setTimeout(() => { chat.note = ''; m.redraw() }, ms); m.redraw() }
  // Where the chat is on screen: chatDoc() (kit.js) — the reader renders the Host by it; quoting, anchors, Ctrl+J and >>md all go by it.
  , here = () => left ? '' : chatDoc() || reader.left   // the document beside the chat
  , keep = () => !left && api.keep(session.msgs.length ? session : null).then(ok => { if (!ok && !warned) { warned = true; say(T`会话未能持久化`) } })

  , keepSoon = () => { if (left) return; clearTimeout(keptT)
    const wait = keptAt + 2000 - Date.now()
    if (wait <= 0) { keptAt = Date.now(); keep() } else keptT = setTimeout(() => { keptAt = Date.now(); keep() }, wait) }

  // The context is session.injected, an append-only list (pins and >>N both only append what is missing, so the prompt's prefix stays put and the provider's cache keeps hitting).
  // The open document is not part of it: it goes after them, as a "# DOC" like the rest, and "# OPEN" names it (a pinned open document keeps its place in the list).
  , add = keys => { for (const k of keys) if (!session.injected.includes(k)) session.injected.push(k) }
  , drop = k => reader.pins.includes(k) ? reader.togglePin(k) : session.injected = session.injected.filter(x => x !== k)   // a pinned one is unpinned (its event does the rest)
  , shown = doc => doc ? [doc, ...session.injected.filter(k => k !== doc)] : session.injected   // what the reader is told, the open one first
  , stick = () => { memo.free(); follow.on = true; memo.remember(null)
    requestAnimationFrame(() => { const l = log(); if (l && follow.on) l.scrollTop = l.scrollHeight }) }
  , pauseFollow = () => { memo.free(); follow.on = false; const l = log(); if (l) memo.remember(Math.round(l.scrollTop)) }
  , cancelNut = () => { chat.nutAsk?.ok(null); chat.nutAsk = null; m.redraw() }
  // a message id: unique for the page's life (the log keys its rows by it)
  , nextId = () => ++uid

  // Recent topics: leaving a session (Ctrl+J, picking another, continuing an old md one) files it at the front of `chat.recent` (8 at most, the oldest drops off).
  , snapOf = t => { const first = t.msgs.find(x => x.role === 'user'), last = [...t.msgs].reverse().find(x => x.role === 'assistant' && parts(x.text).some(p => p.text?.trim()))
    return { md: toMd(t), good: t.good || '', source: t.source, at: Date.now(), n: t.msgs.length, title: (first?.text ?? '').split('\n')[0].trim().slice(0, 60) || titleOf(t.msgs[0].doc || here()),
      snip: last ? parts(last.text).filter(p => p.text != null).map(p => p.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100) : '' } }

  // the glossary is in memory only: a session taken up again gets it back by replaying its own `set-nutwords` calls (their fences are in the saved text)
  , regloss = msgs => { for (const x of msgs) if (x.role === 'assistant') for (const p of parts(x.text)) if (p.json?.name === 'set-nutwords') try { toolOf('set-nutwords').run(p.json.args ?? {}) } catch {} }

  , stash = () => { if (!session.msgs.length) return false
    const s = snapOf(session)
    chat.recent = [s, ...chat.recent.filter(x => !(s.good && x.good === s.good))].slice(0, inf.RECENT)
    api.setRecents(chat.recent)
    return true }

  , reset = (extra = {}) => { session.busy?.abort(); const n = left ? 0 : accept(); if (!left) made.clear()                                  // the changes so far are accepted
    Object.assign(session, { msgs: [], injected: [...reader.pins], good: '', source: '', queued: false, ask: null, busy: null, autoed: new Set([here()]), ...extra })
    chat.draft = ''; chat.clock = null; chat.topics.open = false; return n }

  , clearTopic = () => { const saved = stash(), n = reset(); keep()
    say(n ? T`话题已清空` + ' · ' + T`${n} 个文件的变更已保留` : saved ? T`话题已存档 · 点左上角切回` : T`话题已清空`); m.redraw() }

  , swap = s => transition(() => { if (!left) chat.recent = chat.recent.filter(x => x !== s)
    stash()                // cross-fades (view transition) · the one picked leaves the list; the current one takes the front
    const r = fromMd(s.md); reset({ msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: s.good, source: s.source }); regloss(r.msgs)
    api.setRecents(chat.recent); keep(); say(T`切到话题 · ${s.title}`); stick() })

  // ">>good [name]": the session becomes chat/分类/文.md (the first document it was about) or chat/<name>.md; a name taken by an older session gets -2, -3…; asking again updates the same file
  , good = async name => { const t = session; if (!t.msgs.length) return say(T`还没有内容可存`)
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
        say(T`已存为 ${reader.root + key + '.md'}`) }
      else { const base = t.msgs[0].doc || here() || 'all/Chat'; let path = t.good || base
        if (!t.good) for (let n = 2; await api.exists(path); n++) path = base + '-' + n
        await api.save(path, t); t.good = path; archives.clear(); keep(); say(T`已存为 ${'chat/' + path + '.md'}`) } }
    catch (e) { say(T`保存失败: ${e.message}`) } m.redraw() }

  , archiveOf = doc => { if (!archives.has(doc)) { archives.set(doc, null)
    api.find(doc).then(r => { archives.set(doc, r && { ...r, msgs: r.msgs.map(x => ({ ...x, id: ++uid })) }); m.redraw() }).catch(() => {}) }
    return archives.get(doc) }

  , resume = a => { stash()
    // An archive from a different directory is not a local save: >>good must pick a free filename.
    reset({ msgs: a.msgs.map(x => ({ ...x, id: ++uid })), injected: [...a.injected], good: a.source ? '' : a.path, source: a.source }); regloss(a.msgs)
    keep(); say(T`继续对话 · ${a.source || 'chat/' + a.path + '.md'}`); stick(); m.redraw() }

  , pending = () => session.ask && `${session.ask.c.name} ${labelOf(session.ask.c.args)}`.trim()   // what waits for the reader's yes / no

  , blockAt = (pane, e) => { const hit = e.target.closest(inf.BLOCKS); if (hit && pane.contains(hit)) return hit
    let best, near = Infinity
    for (const b of pane.querySelectorAll(inf.BLOCKS)) { const r = b.getBoundingClientRect(), d = Math.max(0, r.top - e.clientY, e.clientY - r.bottom)
      if (d < near) { near = d; best = b } }
    return best }

  , pointAtChat = (doc, ln) => { if (!ln) return false
    const hits = [...root().querySelectorAll('a[href^="#anchor:"]')].flatMap(a => {
      if (ui.docOf(a) !== doc) return []                           // anchors of another document
      const span = ui.spanOf(a), d = Math.max(0, span[0] - ln[1], ln[0] - span[1])   // lines between the two ranges
      return d <= inf.NEAR ? [{ a, d, span }] : [] }).sort((p, q) => p.d - q.d)
    if (!hits.length) return false
    const key = doc + ln; cycle = { key, n: cycle.key === key ? (cycle.n + 1) % hits.length : 0 }
    const { a, d, span } = hits[cycle.n]; a.scrollIntoView({ block: 'center', behavior: 'smooth' }); ui.flash(a, 'hit', 900)
    if (d) { const r = ui.rangeFor(doc, span[0], span[1])?.r; if (r) ui.select(r) }   // not exactly there: show what the anchor means
    return true }

  // Shift held = the chat as a minimap: the replies fold away, the reader's own messages stay. Only with the pointer over this chat, and not while typing (an input has the focus: Shift is the editor's there).
  //  · Shift+click a message of yours: where it is on screen is kept when the replies unfold again (hold)
  //  · Shift+C (nothing selected): all your messages to the clipboard, split by "---" — the same as the textarea queue, so pasting it there and sending replays them
  , typing = () => document.activeElement?.closest?.('input,textarea,select,[contenteditable]')
  , offset = (box, el) => el.getBoundingClientRect().top - box.getBoundingClientRect().top
  , holdMessage = (el, off = offset(log(), el)) => { chat.hold = { el, off }; ui.flash(el, 'copied', 500) }
  , revealMessage = (el, off) => { holdMessage(el, off); unfold() }

  // Brackets choose from the current view; the fold click and the shortcut land the same way.
  , stepPrompt = d => { const box = log(); if (!box) return false
    const top = box.getBoundingClientRect().top; let target
    for (const el of box.querySelectorAll('.msg.u')) { const y = el.getBoundingClientRect().top - top
      if (y > 1) { if (d > 0) target = el; break }
      if (d < 0 && y < -1) target = el }
    if (!target) return false
    revealMessage(target, 0); return true }

  , foldKey = () => { const box = log()
    preview = box && { box, top: preview?.box === box ? preview.top : box.scrollTop, restoring: false }
    chat.fold = true; m.redraw() }

  , unfold = () => {
    const h = chat.hold, animate = chat.fold || preview?.restoring
    if (!chat.fold && !h) return
    if (chat.fold) { chat.fold = false; m.redraw() }
    chat.hold = null
    const box = h ? log() : preview?.box
    if (!box) return
    if (h) { memo.free(); follow.on = false }   // an explicitly chosen question takes precedence over the old scroll position
    const p = preview ?? { box, top: box.scrollTop }, place = () => { box.scrollTop = h ? box.scrollTop + offset(box, h.el) - h.off : p.top }
    if (!animate) { place(); memo.save(box.scrollTop); return }
    preview = p; p.restoring = true
    const until = performance.now() + 450      // the replies unfold over .28 s and can initially clamp scrollTop
    const step = () => {
      if (preview !== p || chat.fold) return
      if (!box.isConnected || h && !box.contains(h.el)) { preview = null; return }
      place()
      if (performance.now() < until) requestAnimationFrame(step)
      else { preview = null; memo.save(box.scrollTop) } }
    requestAnimationFrame(step) }

  , copyMine = () => { const rows = log()?.querySelectorAll('.msg.u')
    if (!rows?.length) return
    const text = Array.from(rows, el => el.textContent.trim()).join('\n---\n')
    navigator.clipboard?.writeText(text).catch(() => {                // refused (no activation / focus): the old way
      const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'
      document.body.append(t); t.select(); document.execCommand('copy'); t.remove() })
    rows.forEach(el => ui.flash(el, 'copied', 500)) }

  // `>>fold` holds Shift across input focus. Tapping a question releases it; repeating the command instead is Shift+C.
  , foldCmd = () => {
    if (!chat.fold) { chat.fold = 'cmd'; return m.redraw() }
    copyMine()
    unfold() }
  // TLDR's main button (the reader's 'chat' event, phones): the settings, or once configured the fullscreen chat
  , openSetup = () => { chat.setup = true }
  , tldrMain = () => { if (narrow.matches && slot.ready) slot.full = !slot.full; else openSetup() }

  const { titleOf } = reader
  , params = new URLSearchParams(location.search)

  const chat = {
    provider: '', folder: '', mdRoot: '',
    get setup() { return reader.settings }, set setup(v) { reader.settings = v },   // the settings dialog is the reader's; this part of it shows while it is open
    model: (left ? primary.chat.model : params.get('chat')) || models().find(x => x.id === prefs.model)?.id || models()[0]?.id || inf.MODELS[0].id,                                // ?chat=google/gemini-4-neon
    fold: false, hold: null, follow: { on: prefs.top == null },               // null is the saved tail, a number is a reading position
    input: '', get draft() { return prefs.draft }, set draft(v) { prefs.draft = v }, effort: null, prefix: null,           // draft: textarea text = pending messages split by \n---\n · effort: one-shot · prefix: >>md
    effortDefault: left ? primary.chat.effortDefault : localStorage['mdv.effort'] || null,                        // >>H with nothing after it
    nutAsk: null,                                                             // {note, ok}: a Nutshell link was right-clicked, the next Enter in the input is its hint (ok(text); null = cancelled)
    note: '', clock: null,                                                    // clock: ms since the running reply started (or how long the last one took)
    get recent() { return recent }, set recent(v) { recent = v }, topics: ui.menu() }   // recent topics (newest first, at most inf.RECENT) and their dropdown

  , session = { msgs: [], injected: [...reader.pins], busy: null, queued: false, ask: null, good: '', source: '', autoed: new Set() }   // source: alternate archive it was resumed from · good: file saved by >>good


  // ---- the main session, loaded from the autosave ----
  let uid = 0
  , warned = false
  , keptAt = 0
  , keptT   // while a reply runs it is stored after each model turn (at most every 2 s, the last one always), so a reload mid-task keeps what was done
  , lastTop = 0
  , readingTop = prefs.top   // updated immediately; only the storage write is debounced
  , preview = null   // the log and scrollTop before Shift, retained until scrolling input or restoration
  , cycle = { key: '', n: 0 }

  if (!left) api.restore().then(r => { if (r && !session.msgs.length) Object.assign(session, { msgs: r.msgs.map(x => ({ ...x, id: ++uid })), injected: r.injected, good: r.good || '', source: r.source }), regloss(r.msgs);
    if (follow.on) stick(); else memo.hold(readingTop)
    ;
    m.redraw() })   // back where the log was left, or at its end (no top-level await: the reader mounts us as soon as this file has run)

  // The log follows the bottom only while the reader is at the bottom: scrolling up lets go, coming back to the end (or sending) takes hold again.
  // Growth is followed by a ResizeObserver (Chat.oncreate) — after layout, before paint — so streaming text never jitters and never drags a reader who is browsing back.
  const follow = chat.follow
  // A document that already has a saved session (>>good) shows it read-only above the live one; "(继续对话?)" on its divider replaces the live session with it
  , archives = new Map()   // doc → {path, source?, msgs, injected} | null

  // The log's scroll position outlives the chat's remounts and a reload. The replies are laid out late (markdown, fonts), so a restored position is held for 1.5 s while the log grows
  // (Chat.oncreate's ResizeObserver re-applies it; those programmatic scrolls are not saved) and let go at the first wheel / touch / press.
  const memo = { settle: null, at: () => null, top: () => readingTop,
    hold: top => { memo.settle = { top, until: performance.now() + 1500 }; const l = log(); if (l) l.scrollTop = top },
    active: () => memo.settle && performance.now() < memo.settle.until ? memo.settle : null,
    free: () => { memo.settle = null; preview = null },
    fit: l => { if (preview?.box === l && preview.restoring) return   // unfold owns the scroll position during the animation
      if (follow.on) l.scrollTop = l.scrollHeight; else if (memo.active()) l.scrollTop = memo.active().top },
    remember: top => { if (top === readingTop) return
      readingTop = top; clearTimeout(memo.t); memo.t = setTimeout(memo.flush, 300) },
    flush: () => { clearTimeout(memo.t); if (prefs.top !== readingTop) prefs.top = readingTop },
    save: top => { if (!preview && !memo.active()) memo.remember(follow.on ? null : Math.round(top)) } }
  if (!left) addEventListener('pagehide', memo.flush, opts)
  document.addEventListener('scroll', e => { const l = e.target; if (!l.matches?.(selector + ' .log')) return
    const top = l.scrollTop
    if (preview?.box !== l && !memo.active()) {
      if (ui.atBottom(l)) { if (top > lastTop) follow.on = true }
      else if (top < lastTop - 1) follow.on = false }
    lastTop = top }, { ...opts, capture: true })

  // Ctrl+hover (pills, drawer, search results) pins a document, and a pinned document is context like a >>N one: pinning appends it (if missing), unpinning takes it out, at once.
  on('pin', ({ k, on }) => on ? add([k]) : void (session.injected = session.injected.filter(x => x !== k)), opts)

  // Right click in the open document, with nothing selected (a selection keeps the browser's own menu): the chat scrolls to (and flashes) the anchor nearest to
  // where you clicked, up to inf.NEAR lines away; again = the next nearest. Blank space counts: the nearest paragraph stands in.
  // An anchor that covers the spot is just shown; one a few lines off also selects its exact range in the document. Nothing near: the whole chat flashes.
  if (!left) addEventListener('contextmenu', e => {
    const doc = chatDoc(), pane = e.target.closest?.('.pane')
    if (!doc || !session.msgs.length || pane?.dataset.doc !== doc || !pane.querySelector('.doc') || !getSelection().isCollapsed) return
    const el = blockAt(pane, e), ln = el?.matches('.title') ? [1, 1] : el && ui.linesOf(doc, el.textContent.trim())   // the title stands for the top
    e.preventDefault(); pointAtChat(doc, ln) || ui.flash(root(), 'bulb') })
  addEventListener('keydown', e => {
    if (e.key === 'Shift' && !chat.fold && !typing() && pointer?.closest?.(selector) && !document.querySelector('dialog[open]')) foldKey()
    const active = e.target.closest?.('.chat') || pointer?.closest?.('.chat')
    if (left !== !!active?.classList.contains('left')) return
    if (preview && preview.box.contains(e.target) && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) memo.free()
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.defaultPrevented && !e.isComposing && !typing() && !document.querySelector('dialog[open]')) {
      const d = e.code === 'BracketLeft' || e.key === '{' || e.key === '[' ? -1 : e.code === 'BracketRight' || e.key === '}' || e.key === ']' ? 1 : 0
      if (d && stepPrompt(d)) e.preventDefault() }
    if (chat.fold && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'c' && getSelection().isCollapsed) { e.preventDefault(); copyMine() }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j' && chatDoc()) { e.preventDefault(); clearTopic() }
    if (e.key === 'Escape' && slot.full && !e.target.closest?.('[contenteditable],dialog')) { slot.full = false; m.redraw() } }, opts)
  addEventListener('keyup', e => { if (e.key === 'Shift' && chat.fold === true) unfold() }, opts)
  addEventListener('blur', unfold, opts)
  addEventListener('focusin', () => { if (chat.fold === true && typing()) unfold() }, opts)
  if (!left) on('chat', () => { tldrMain(); m.redraw() })   // the reader's TLDR (an event: no Mithril handler of ours redraws)

  const dispose = () => {
    life.abort(); session.busy?.abort(); session.busy = null; session.msgs = []
    clearTimeout(say.t); clearTimeout(memo.t) }
  return { left, root, log, dispose, signal: life.signal, chat, session, prefs, follow, memo, models, configure, say, keep, keepSoon, here, add, shown, drop, stick, pauseFollow, nextId, pending, openSetup, foldCmd, holdMessage, revealMessage, cancelNut, clearTopic, swap, resume, archiveOf, good }
}

const
  va‍‍rs = 'init'
// What the reader keeps between visits (localStorage, written on assignment): the model list `>>sw` picks from is the presets (inf.MODELS) with the reader's changes on top
// ({add: [{id, short}], rm: [preset ids]}: only the changes, so new presets still arrive), and the `>>` prompts.
, saved = Object.defineProperties({}, stored({ leftChat: false, models: { add: [], rm: [] }, prompts: [], model: '', top: null, draft: '' }, lsKey))   // draft: the textarea of the send area, kept over a reload

let
  va‍‍‍rs = 'initial'
, recent = []   // both chats pick from the same list; only the main chat autosaves its live session

export const
  va‍‍‍‍rs = 'init'
, primary = createChat()
// ready (configured) and full (phones: the chat covers the document) are the reader's to know: kit.js's slot
slot.present = true   // the reader's TLDR button then hands its tap to the chat (without us it just toggles)
api.recents().then(r => { recent = r; m.redraw() })
