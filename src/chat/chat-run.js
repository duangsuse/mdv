// The model side of the chat: one run answers a message (pi's agent loop, chat-api.js, with chat-tools.js's tools), the typewriter shows the reply, the send queue (the textarea) feeds the runs one by one,
// and Nutshell answers (md.js `[:词]`) are asked here too. The state is chat.js's; wireRun() hooks the reader's Nutshell links and the double Ctrl+C quote up (chat-view.js calls it once).
import { emit, narrow } from '../util.js'
import { T } from '../store.js'
import { inf, reader, slot, chatDoc, ui } from '../kit.js'
import { sh, kv } from '../io/sh.js'
import { cfg } from '../fmt/md.js'
import { copied } from '../fmt/mathcopy.js'
import { api, blank, parts, fence } from './chat-api.js'
import { agentTools } from './chat-tools.js'
import { nutWords } from '../fmt/pyexpander.js'

export function createRun(lane) {
  const { left, root, chat, session, here, keep, keepSoon, add, stick, nextId, cancelNut } = lane
  const hash = s => s.split('\n').map((l, i) => `${i + 1}| ${l}`).join('\n')   // hashline: every line numbered, so replies can cite [[L12-L18]]
  // session messages → pi's Message[] (user / assistant with toolCall blocks / toolResult). Calls without a result (cut off) and results without a call are dropped.
  , piMsg = (role, content, more) => ({ role, content, timestamp: 0, ...more })
  , said = text => blank(chat.model, text, { timestamp: 0 })

  , wire = (msgs, cur) => msgs.flatMap(x => {
    const note = x.doc && x.doc !== cur ? `\n\n(this was about 「${x.doc}」, not the open document)` : ''   // lines cited earlier belong to the document it was about
    if (x.role !== 'assistant') return [piMsg(x.role, x.text + note)]
    const out = []; let text = '', calls = [], res = []
    const flush = () => { const done = new Set(res.map(r => r.toolCallId)), ok = calls.filter(c => done.has(c.id)), t = text.trim()
      if (t || ok.length) out.push({ ...said([...t ? [{ type: 'text', text: t + note }] : [], ...ok.map(c => ({ type: 'toolCall', id: c.id, name: c.name, arguments: c.args ?? {}, ...c.sig && { thoughtSignature: c.sig } }))]),
        stopReason: ok.length ? 'toolUse' : 'stop' }, ...res.filter(r => ok.some(c => c.id === r.toolCallId)))
      text = ''; calls = []; res = [] }
    for (const s of parts(x.text)) {
      if (s.text != null) { if (calls.length && s.text.trim()) flush(); text += s.text }
      else if (s.kind === 'tool') { if (res.length) flush(); calls.push(s.json) }
      else if (s.kind === 'result') res.push(piMsg('toolResult', [{ type: 'text', text: s.json.text ?? '' }], { toolCallId: s.json.id, toolName: s.json.name, isError: !!s.json.isError })) }
    flush(); return out })

  , system = (doc, writable, nut) => { add(reader.pins)                       // (a pin made while the chat was not ready, or before this topic began)
    return [inf.SYS + (writable ? inf.SYS_EDIT : inf.SYS_RO) + `\nState: ${reader.docs.length} documents; glossary: ${nutWords().size} terms`, ...[...session.injected, ...!doc || session.injected.includes(doc) ? [] : [doc]].map(k => `# DOC ${k}\n` + hash(text(k) || '')),
      ...doc ? [`# OPEN ${doc}`] : [], ...nut ? [inf.NUT] : []].join('\n\n') }

  // md.js: `[:词]` with no footnote `[^词]` to open — the AI's short answer to 词. It is asked in this chat, where the reader can watch it: a message ":词❓" with the lines around the link (pyexpander.js) goes into the talk,
  // the box streams the reply as it comes, and when it is back both messages leave the talk (nothing of it stays in the conversation) and the answer is kept in IndexedDB (per docs root, note and article) so the next click is free.
  // A reply of the reader's own is never cut off: the question waits until it is done. Right-click → regenerate asks cfg.hint first: the next Enter in the input is the hint (empty is fine).
  , nutKey = (note, doc) => `nut:${reader.root}\0${note}\0${doc.length}:${doc.slice(0, 60)}`

  , askOne = (c, signal, onAll) => new Promise(ok => {                         // write / edit wait for the reader: click = approve one, >>y / >>n = approve / refuse all remaining in this reply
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

  , upTo = (prose, from, want) => { let to = from                                 // the end of the first word that makes `want` characters from `from`
    for (const { segment, isWordLike } of words.segment(prose.slice(from, from + want + 64))) { to += segment.length; if (isWordLike && to - from >= want) break }
    return to }

  // Gemini's reasoning summaries head each step **like this**: the newest heading shows beside "推理 · 12s" (chat-view.js) and is typed out by the same ticker.
  , subtitleOf = think => [...(think ?? '').matchAll(/^\*\*(.+?)\*\*[ \t]*$/gm)].at(-1)?.[1]

  , typewrite = reply => { clearInterval(reply.typer)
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

  , run = async ({ effort = null, at, nut = false } = {}) => {              // answer msgs[at] (default: the last one); a reply after it is regenerated in place
    const t = session; t.busy?.abort()                                              // stop the running reply before its message may be reused
    const ctl = new AbortController(), i = at ?? t.msgs.length - 1, doc = left ? '' : t.msgs[i].doc || here(); let reply = t.msgs[i + 1]
    if (at != null && reply?.role === 'assistant') Object.assign(reply, { text: '', doc }); else t.msgs.splice(i + 1, 0, reply = { role: 'assistant', text: '', id: nextId(), doc })
    t.busy = ctl; reply.live = true; delete reply.think; delete reply.thinkAt; typewrite(reply)
    const mine = () => t.busy === ctl                                               // a newer run (re-asked, new topic) owns the reply now: write nothing more
    const add = s => { if (mine()) { reply.text += s; m.redraw() } }
    const gap = () => reply.text && !reply.text.endsWith('\n\n') ? '\n\n' : ''
    const note = s => { reply.err = s; add(gap() + '⚠ ' + s) }                                     // an error, the round limit: plain text in the reply, as always
    const t0 = performance.now(), tick = setInterval(() => { chat.clock = performance.now() - t0; m.redraw() }, inf.timing.CLOCK_MS); chat.clock = 0
    let turns = 0, batch = null                                                     // batch (true | false): >>y / >>n applies to the rest of this reply (finish-dirs still asks unless it was the pending call)
    const ask = (c, sig) => batch != null && !(batch && c.name === 'finish-dirs') ? Promise.resolve(batch) : askOne(c, sig, v => batch = v)
    try { const writable = await sh.state() === 'granted'
      await api.run({ system: system(doc, writable, nut), messages: wire(t.msgs.slice(0, i + 1).filter((x, k) => !x.nut || k === i), doc),   // (a Nutshell question is no part of the conversation: only its own run sees it)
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
            for (const c of e.message.content.filter(c => c.type === 'toolCall')) add(gap() + fence('tool', { id: c.id, name: c.name, args: c.arguments, ...c.thoughtSignature && { sig: c.thoughtSignature } }))   // sig: Gemini 3+ rejects a later request whose calls lost it
            if (e.message.stopReason === 'error') note(e.message.errorMessage || 'error')
            else if (e.message.stopReason === 'length') note(T`已达长度上限 · 回复被截断`) }
          else if (e.type === 'tool_execution_end') add(fence('result', { id: e.toolCallId, name: e.toolName, ...e.isError && { isError: true }, text: e.result.content.map(c => c.text ?? '').join('') })) } })
      if (turns >= inf.ROUNDS) add(gap() + T`⚠ 已到 ${inf.ROUNDS} 轮上限 · 说「继续」接着做`) }
    catch (e) { if (e.name !== 'AbortError') note(e.message) }
    finally { clearInterval(tick); reply.live = false; if (mine()) chat.clock = performance.now() - t0 }
    if (!mine()) return                                                             // superseded
    t.busy = null
    keep()
    m.redraw()
    emit(left ? 'done-left' : 'done', { text: reply.text })
    if (performance.now() - t0 >= 5000) ui.flash(root(), 'bulb');
    pump() }   // the clock stopped after a long wait (5 s+): one soft flicker

  , send = (content, { effort = null } = {}) => {
    const t = session
    t.msgs.push({ role: 'user', text: content, id: nextId(), doc: here() }); keep(); stick(); return run({ effort }) }

  , sendNext = content => {                                                   // consumes the one-shot effort
    const effort = chat.effort ?? chat.effortDefault
    chat.effort = null; return send(content, { effort }) }

  , pump = () => { if (session.busy || !session.queued) return                // the textarea is the send queue: items split by "\n---\n", sent one after another
    const [first, ...rest] = chat.draft.split('\n---\n').map(x => x.trim()).filter(Boolean)
    chat.draft = rest.join('\n---\n'); session.queued = rest.length > 0; if (first) sendNext(first); m.redraw() }

  , edit = (i, v) => { Object.assign(session.msgs[i], { text: v, id: nextId() }); run({ at: i }) }   // rewriting a question regenerates only the next reply

  // ">>md": whenever a document the prefix has not been sent for is open, send the prefix (the open doc is already in # DOC context)
  , auto = doc => {
    if (chat.prefix == null || !slot.ready || session.busy || session.autoed.has(doc) || typeof text(doc) != 'string') return
    session.autoed.add(doc); send(chat.prefix, { effort: chat.effortDefault }) }

  // Offer a line to the talk: sent at once when nothing is typed or running, else it joins the draft like a quote.
  , offer = (text, go = sendNext) => { if (!chat.input.trim() && !chat.draft.trim() && !session.busy) go(text); else drafted(text)
    m.redraw() }

  , drafted = text => { chat.draft = [chat.draft, chat.input.trim(), text].filter(Boolean).join('\n'); chat.input = '' }   // after what is typed

  // A quoted passage (double Ctrl+C) only ever joins the draft (the textarea): sending it takes Ctrl+Enter — a selection gesture must not submit by accident.
  , toDraft = text => { drafted(text); chat.toDraft = true; m.redraw() }

  // Hooks into the reader: the Nutshell links (md.js: cfg.*) and, in the document, a double Ctrl+C that quotes the selection into the talk.
  , wireRun = forElement => { let lastCopy = 0
    cfg.cached = async (note, doc) => !!await kv.get(nutKey(note, doc))   // the ❗ on a link whose answer is kept
    cfg.send = (s, a) => forElement(a).offer(s)                                                                          // a quick-reply link in the last message: the reader's next message (or queued behind what is typed / running)
    cfg.hint = (note, prev = '') => { cancelNut()
      return new Promise(ok => { chat.nutAsk = { note, ok }
        chat.input = prev
        if (narrow.matches) slot.full = true;
        m.redraw()
        setTimeout(() => root()?.querySelector('.say')?.focus(), 50) }) }
    cfg.gen = async (note, doc, onText, signal, { fresh = false, extra = '', key = '', around = '' } = {}) => {      // fresh: skip the kept answer and replace it · extra: the reader's hint · around: the quoted lines
      if (!slot.ready) throw new Error(T`AI 未配置 · 右键 TLDR`)
      const kept = nutKey(note, doc), hit = !fresh && await kv.get(kept); if (hit) return hit
      const stop = () => new DOMException('aborted', 'AbortError')
      while (session.busy) { if (signal.aborted) throw stop(); await new Promise(r => setTimeout(r, 300)) }
      const t = session, q = { role: 'user', text: [`:${note}❓`, around, extra].filter(Boolean).join('\n'), id: nextId(), doc: key || here(), nut: true }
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
    document.addEventListener('copy', e => {
      const s = getSelection(); if (s.isCollapsed) return
      const doc = chatDoc(), at = s.anchorNode?.parentElement, pane = at?.closest('.pane')
      const inDoc = doc && pane?.dataset.doc === doc, inChat = !!at?.closest('.chat .msg')   // the open document, or what the chat itself says
      if (!inDoc && !inChat) return
      const now = Date.now(); if (now - lastCopy > 500) return void (lastCopy = now)
      lastCopy = 0; const sel = (copied(e)?.text ?? s.toString()).trim(), ln = inDoc && ui.linesOf(doc, sel)
      const quote = (ln ? `[[L${ln[0]}-L${ln[1]}]]\n` : '') + sel.split('\n').map(l => '> ' + l).join('\n')
      forElement(at).toDraft(quote) }) }   // only into the draft (focused): Ctrl+Enter sends it

  // The reply: pi's agent loop (chat-api.js) runs model → tools → model…; its events are written into the reply as text and fences, which is all the session keeps.
  // The tools are chat-tools.js's, one at a time; write / edit / finish-dirs wait for the reader's approval (`ask` above) inside them.
  // The typewriter: a reply shows `reply.shown` characters of its prose (chat-view.js; a tool block counts as nothing and comes out once the prose before it has). The pointer chases what has
  // streamed in — a token per tick at least, faster the longer the backlog (it catches up in about a third of a second). A token is a word as Intl.Segmenter sees it (it knows where Chinese words end);
  // the spaces and marks before it come out with it.
  // Other replies (a restored session, a saved topic) have no `shown`: all of it. Reduced motion: no typing.
  const { text } = reader
  , calm = matchMedia('(prefers-reduced-motion: reduce)')
  , words = new Intl.Segmenter(navigator.language, { granularity: 'word' })

  return { sendNext, edit, auto, subtitleOf, wireRun, offer, toDraft }
}
