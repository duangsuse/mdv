// Chat views: the log, the head (topics, changes), the input, the setup dialog, mounted in the reader's Host divs (kit.js: the chat seam). Only draws: state and actions are chat.js's `chat`
// (session is the transcript), anchors and gestures that reach into the document are there too.
import { on, cx, narrow, coarse } from '../util.js'
import { T } from '../store.js'
import { MdView, IcoChev } from '../fmt/md.js'
import { inf, reader, slot, chatDoc, hostOf, ui, readLabel, iconfont } from '../kit.js'
import { changes, revert, revertAll, totals } from '../io/changes.js'
import { api, parts } from './chat-api.js'
import { toolOf, labelOf } from './chat-tools.js'
import { chat, session, follow, memo, shown, drop, say, stick, models, pending, cancelNut, configure, clearTopic, swap, archiveOf, resume } from './chat.js'
import { subtitleOf, askSelection, edit, auto, wireRun } from './chat-run.js'
import { commands, picks, submit, wireCmds } from './chat-cmds.js'

const
  va‍rs = 'view'
, User = { view: ({ attrs: { i, msg, ro } }) => ro ? m('.msg.u.ro', { ondblclick: e => copyAll(e, msg.text) }, msg.text) : m('.msg.u', {
  onmousedown: e => { if (!chat.fold) return; e.preventDefault(); e.redraw = false           // Ctrl+click: no editing, just remember where this message is
    const el = e.currentTarget; chat.hold = { el, off: el.getBoundingClientRect().top - log().getBoundingClientRect().top }; ui.flash(el, 'copied', 500) },
  oncreate: v => v.dom.contentEditable = 'plaintext-only',   // not an attr: Mithril rewrites the html of a contenteditable vnode on every redraw (a click redraws), eating the edit
  spellcheck: false, title: T`Enter 提交修改 · Esc / 离开 撤销 · 双击复制`,
  ondblclick: e => { e.redraw = false
    const el = e.currentTarget
    if (el.textContent !== msg.text) return    // double click while typing is just selecting a word
    copy(el, msg.text) },
  onkeydown: e => { const el = e.currentTarget; e.redraw = false
    if (e.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); el.blur() }                      // blur reverts
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault()
      el.dataset.ok = 1
      const v = el.textContent.trim()
      el.blur()
      if (v && v !== msg.text) edit(i, v); else m.redraw() } },
  onblur: e => { const el = e.currentTarget; e.redraw = false
    if (el.dataset.ok) return void delete el.dataset.ok
    if (!document.hasFocus()) return                                              // the window lost focus (alt-tab, devtools): keep the edit
    if (el.textContent !== msg.text) navigator.clipboard?.writeText(el.textContent)                  // the edit is dropped: its text stays on the clipboard
    el.textContent = msg.text } }, m.trust(msg.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'))) }

, Call = (t, call, res) => { const ask = t.ask?.c.id === call.id, a = call.args || {}, tool = toolOf(call.name), shown = ask || open.has(call.id) !== !!tool?.open
  const detail = tool?.detail?.(a, ask) ?? ''
  return m('.msg.c', { key: call.id, class: cx(ask && 'ask', res?.isError && 'err', shown && 'open'),
    onclick: () => { if (ask) coarse.matches ? document.querySelector('.chat .say')?.focus() : t.ask.ok(true); else open.has(call.id) ? open.delete(call.id) : open.add(call.id) },   // touch: a stray tap must not approve — answer in the input (>>y / >>n)
    oncontextmenu: e => { if (ask && !coarse.matches) { e.preventDefault(); t.ask.ok(false) } } }, [
    m('.cl', m('i', ask ? '?' : !res ? '…' : res.isError ? '✗' : '✓'), m('b', call.name), ' ', labelOf(a), ask && m('em', ' ' + (coarse.matches ? T`点输入框选 ${YN()}` : T`点击批准 · 右键拒绝 · >>y/n 全部`))),
    shown && m('pre', [detail && detail + '\n', res ? '→ ' + res.text : ''].filter(Boolean).join('\n'))]) }

, Think = msg => { const id = 'th' + msg.id, on = open.has(id), live = msg.live && !msg.text
  const sub = subtitleOf(msg.think), head = sub?.slice(0, msg.subShown == null ? Infinity : msg.sub === sub ? msg.subShown : 0)   // the newest **heading**, being typed out (chat-run.js)
  return m('blockquote.tgq.expandable.th', { key: 'think', class: on ? 'expanded' : '', onclick: () => { if (getSelection().isCollapsed) on ? open.delete(id) : open.add(id) } }, [
    m('.q-title', T`推理` + ' · ' + Math.round((msg.thinkMs || 0) / 1000) + 's' + (head ? ' · ' + head : '') + (live ? ' …' : '')),
    m('.q-body', { oncreate: v => slide(v.dom, !on), onupdate: v => slide(v.dom, !on) }, m('.q-in', msg.think.trim())),
    IcoChev()]) }

// The context, one row per document (the open one first): its share of the context's text on the right, and its reading time. A click takes any but the open one out.
, Context = doc => { const keys = shown(doc), len = k => (reader.text(k) || '').length, all = keys.reduce((n, k) => n + len(k), 0)
  return m('.inj', { key: 'inj' }, m('.k', T`上文`), keys.map((k, i) => m('.c', { key: k, title: k, class: i ? 'x' : '', onclick: i ? () => drop(k) : null },
    m('span.t', k), m('span.s', [len(k) ? Math.max(1, Math.round(len(k) / all * 100)) + '%' : '', ' ', readLabel(k)])))) }

, Assistant = { view: ({ attrs: { msg } }) => { const t = session, ps = parts(msg.text), th = msg.think ? [Think(msg)] : []
  if (!msg.text) return th.length ? th : msg.live ? [m('.msg.a', { key: 'typing' }, m('.body', m('.typing', '…')))] : []   // always a keyed list: the component's DOM is patched, never swapped
  const end = ps.findLastIndex(s => s.text != null && s.text.trim())            // the reply's last piece of prose: its last paragraph holds the quick replies (pyexpander.js)
  let left = msg.shown ?? Infinity
  const typing = left !== Infinity    // the typewriter (chat-run.js): how many more characters of prose may show; a tool block comes out once the prose before it has
  const out = ps.flatMap((s, i) => { if (s.text == null) return s.kind === 'tool' && left >= 0 ? [Call(t, s.json, ps.find(x => x.kind === 'result' && x.json.id === s.json.id)?.json ?? null)] : []
    const shown = s.text.slice(0, Math.max(0, left)), done = typing && left >= s.text.length && i < ps.length - 1; left -= s.text.length   // done: all of it is out and a tool call follows, so it is final while the run goes on
    return shown.trim() ? [m('.msg.a', { key: 'a' + i, class: cx(typing && 'writing', i === end && 'end'), 'data-doc': msg.doc, ondblclick: e => { const el = e.currentTarget, sel = narrowed()
      if (sel) { e.preventDefault()
        getSelection().removeAllRanges()
        return askSelection(sel) }
      copyAll(e, s.text.trim())
      showAnchors(el) } }, m('.body', m(MdView, { src: withAnchors(shown), live: typing && !done })))] : [] })   // data-doc: where its anchors point
  return th.length || out.length || !msg.live ? th.concat(out) : [m('.msg.a', { key: 'typing' }, m('.body', m('.typing', '…')))] } }

, Topics = t => { const label = t.good ? '★ ' + (t.good[0] === '/' ? reader.root + t.good.slice(1) : 'chat/' + t.good) + '.md' : t.msgs.length ? T`话题` + ' · ' + T`未保存` : T`话题`
  const shut = () => { chat.list = false; m.redraw() }
  // A mouse opens the list by resting on the title (inf.timing.HOVER_MS, like the pills) and closes it a moment after leaving the title and the list (the "+" is neither); touch / keyboard click toggles
  const rest = { onpointerenter: e => hover(e, true), onpointerleave: e => hover(e, false) }
  return m('.ttlw', [m('button.ttl', { ...rest, title: T`最近话题` + ' · ' + (t.good ? T`Ctrl J 新建` : T`只有 >>good 才会存成文件`), 'aria-expanded': chat.list,
      onclick: e => { if (e.pointerType === 'mouse') return; chat.list = !chat.list; topics.reset() }, onblur: () => { chat.list = false },
      onkeydown: e => { if (!chat.list) return;
        if (!topics.key(e, chat.recent, swap) && e.key === 'Escape') { e.stopPropagation(); chat.list = false } } },
      label, chat.recent.length > 0 && m('i.n', chat.recent.length)),
    m('button.new', { title: T`新建话题 (Ctrl+J)`, onclick: clearTopic }, '+'),
    chat.list && topics.view({ ...rest, items: chat.recent, pick: swap, empty: m('.none', T`还没有存档的话题` + ' · ' + T`Ctrl J 新建`),
      row: (s, at) => m('button.res', { key: s.at, title: s.good ? '★ ' + s.good : '', ...at }, [m('.rt', (s.good ? '★ ' : '') + s.title, m('span.rc', when(s.at) + ' · ' + s.n)), s.snip && m('.rs', s.snip)]) })]) }

, Archive = doc => { const a = archiveOf(doc); if (!a || session.good === a.path) return null
  return m('.arch', { key: 'arch' }, [m('.at', { key: 'arch-at' }, [m('span', titleOf(doc) + ' · ' + T`旧话题只读`),
      m('button', { title: 'chat/' + a.path + '.md', onclick: () => resume(a) }, T`(继续对话?)`)]),
    ...a.msgs.map(x => x.role === 'user' ? m(User, { key: x.id, msg: x, ro: true }) : m(Assistant, { key: x.id, msg: x }))]) }

, Changes = () => { const fs = Object.entries(changes.files), { add, del } = totals(); if (!fs.length) return [null, null]
  const undo = f => revert(f).catch(e => say(T`撤回失败: ${e.message}`))
  return [m('button.chg', { title: T`会话变更 · 点击查看`, class: chgOpen() ? 'on' : '', onclick: () => changes.open = !chgOpen() }, m('b.add', '+' + add), m('b.del', '−' + del)),
    chgOpen() && m('.chgs', [m('.list', fs.map(([f, c]) => m('.f', { key: f }, [
        m('a.n', { title: f, onclick: () => reader.open(c.key) }, c.key, c.base == null && m('i.new', T`新`)),
        m('span.d', m('b.add', '+' + c.add), m('b.del', '−' + c.del)),
        m('button.rv', { title: T`撤回这一个`, onclick: () => undo(f) }, '↶')]))),
      m('.all', [m('span', T`${fs.length} 个文件`), m('button', { onclick: () => revertAll().catch(e => say(T`撤回失败: ${e.message}`)) }, T`全部撤回`)])])] }

, Chat = {                                                                    // the root mounted in the reader's 'chat' Host; beside the document chatDoc()
  oncreate: v => { if (follow.on) stick(); else memo.hold(memo.top())   // (never takes the focus: on a phone that would pop up the keyboard, on a desktop the chat remounts whenever a hover preview closes and the reader's j k [ ] keys would stop)
    const doc = v.dom.querySelector('.log > .doc')
    if (doc) (v.state.ro = new ResizeObserver(() => { if (follow.on) doc.parentNode.scrollTop = doc.parentNode.scrollHeight; else if (memo.active()) doc.parentNode.scrollTop = memo.active().top })).observe(doc) },
  onremove: v => v.state.ro?.disconnect(),
  onupdate: () => auto(chatDoc()),
  view: () => {
    const doc = chatDoc(); if (!doc) return null                                   // (the reader is about to remove the Host)
    const t = session, d = chat.draft
    const [chip, panel] = Changes(), arch = Archive(doc)
    let at = ''                                                                   // the session spans documents: a divider where the open one changes
    const rows = t.msgs.flatMap((x, i) => { const sep = x.doc && x.doc !== at ? (at = x.doc, [m('.at', { key: 'at' + x.id, onclick: () => reader.open(x.doc) }, m('span', titleOf(x.doc)))]) : []
      return [...sep, x.role === 'user' ? m(User, { key: x.id, i, msg: x }) : m(Assistant, { key: x.id, msg: x })] })
    return m('.chat', { class: cx(chat.fold && 'fold', slot.full && narrow.matches && 'full'),
      onclick: e => { const a = e.target.closest('a[href^="#anchor:"]'); if (!a) return
        e.preventDefault()
        if (e.pointerType === 'mouse' && (ui.docOf(a) || doc) === doc) return;
        pointAt(a, doc) },       // a mouse already pointed by resting on it (a passage of another document still needs the click: it opens it)
      onpointerover: e => { const a = e.pointerType === 'mouse' && e.target.closest('a[href^="#anchor:"]'); e.redraw = false
        if (!a || a.contains(e.relatedTarget) || (ui.docOf(a) || doc) !== doc) return;
        clearTimeout(pointAt.t)
        pointAt.t = setTimeout(() => pointAt(a, doc), inf.timing.HOVER_MS) },
      onpointerout: e => { e.redraw = false; if (e.target.closest('a[href^="#anchor:"]')) clearTimeout(pointAt.t) } }, [
      m('.head', [Topics(t),
        // the whole corner starts a new topic, except its changes button (it opens the list)
        m('.hr', { title: T`新建话题 (Ctrl+J)`, onclick: e => { if (!e.target.closest('.chg')) clearTopic() } }, [chip, m('span.mod', models().find(x => x.id === chat.model)?.short ?? chat.model),
          chat.effortDefault && m('i.eff', { title: T`推理深度` + ': ' + chat.effortDefault + ' (' + T`默认` + ')' }, inf.MOON[chat.effortDefault]),
          chat.clock != null && m('span.clk', { class: t.busy ? 'on' : '' }, clockOf(chat.clock))])]),
      panel,
      m('.log.scroll', { class: t.msgs.length ? 'has' : '', ...ui.scrollArea(memo), ondblclick: rowOf, onwheel: free, ontouchstart: free, onpointerdown: free }, m('.doc', [                                  // the same scroll area as the document panes: native scroll + elastic overscroll
        arch,
        Context(doc),
        !t.msgs.length && !arch && m('.hint', { key: 'hint' }, T`问点什么。输入 >>L 低推理提速 · 选中原文双击 Ctrl+C 引用 · Ctrl+悬停 固定为上文`),
        rows,
        m('i.caret', { key: 'caret', oncreate: v => place(v.dom), onupdate: v => place(v.dom) })].flat().filter(Boolean))),
      m('.foot', [
        chat.note && m('.note', chat.note),
        chat.nutAsk && m('.note', T`:${chat.nutAsk.note}❓ · 额外提示(可留空) · Enter 重新生成 · Esc 取消`),
        chat.effort && m('.stage', { title: chat.effort }, T`推理深度` + ' · ' + inf.MOON[chat.effort]),
        (d || chat.editing) && m('textarea.draft', { oncreate: takeFocus, onupdate: takeFocus, value: d, rows: Math.min(8, d.split('\n').length), spellcheck: false, placeholder: T`待发送`, title: T`Ctrl+Enter 发送 · Esc 返回输入框`,
          oninput: e => { chat.draft = e.target.value }, onfocus: () => chat.editing = true, onblur: () => chat.editing = false,
          onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); document.querySelector('.say').focus() } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } } }),
        m('input.say', { value: chat.input, list: 'chat-opts', placeholder: pending() ? T`等待审批: ${YN()}` : T`>> 命令 · Enter 发送 · [ ] j k 换着读`, name: 'say', autocomplete: 'off', spellcheck: false,
          oninput: e => { chat.input = e.target.value
            if ((!e.inputType || e.inputType === 'insertReplacementText') && picks().includes(chat.input)) submit() },        // picked from the datalist
          onpaste: e => { const p = e.clipboardData?.getData('text') ?? ''
            if (!/\n/.test(p.trim())) return      // several lines: as if Shift+Enter had been pressed (an <input> would flatten them) — the textarea queue takes them
            e.preventDefault(); const el = e.currentTarget, v = chat.input
            chat.draft = [d, (v.slice(0, el.selectionStart) + p.replace(/\r\n?/g, '\n').trim() + v.slice(el.selectionEnd)).trim()].filter(Boolean).join('\n')
            chat.input = ''
            m.redraw(); toDraft() },
          onkeydown: e => {
            if (e.isComposing) return
            if (e.key === 'Enter' && e.shiftKey) { e.preventDefault()
              if (chat.input.trim()) { chat.draft = [d, chat.input.trim()].filter(Boolean).join('\n')
                chat.input = ''; toDraft() } }
            else if (e.key === 'Enter') { e.preventDefault(); submit() }
            else if (e.key === 'Backspace' && !chat.input && d) { e.preventDefault(); const l = d.split('\n'); chat.input = l.pop(); chat.draft = l.join('\n') }
            else if (e.key === 'Escape') { e.stopPropagation()
              chat.nutAsk ? cancelNut() : chgOpen() ? changes.open = false : chat.input ? chat.input = '' : d ? chat.draft = '' : slot.full ? slot.full = false : t.busy?.abort() } } }),
        m('datalist#chat-opts', commands(chat.input).map(([value, label]) => m('option', { value, label })))])]) } }

, Setup = { oncreate: v => { iconfont(); form.err = ''; loadDocs(); v.dom.querySelector('.secret')?.focus() },
  view: () => m('.chat-setup', [
    m('label', 'token', m('input.secret', { type: 'text', name: 'tk', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'data-lpignore': true, 'data-1p-ignore': true,     // no <form>/password field: Chrome would offer to save a "password"
      placeholder: slot.ready ? T`已配置 (${chat.provider}) · 留空保持不变` : T`OpenRouter / ZenMux token · Magpie本机`, value: form.token, oninput: e => form.token = e.target.value, onkeydown: e => { if (e.key === 'Enter') finish() } })),
    m('.det', T`话题只在 >>good 时存为 Chat文件夹/:分类/:内容名.md`),
    m('.row.links', TRY.map(([icon, href, label, tip]) => m('a', { href, target: '_blank', rel: 'noopener', title: tip }, [m('i', { class: icon }), label()]))),
    m('.row', [
      m('button', { onclick: async () => { try { chat.folder = await api.pickFolder()
          form.err = ''
          await loadDocs() } catch (e) { form.err = e.name === 'AbortError' ? '' : T`此浏览器不能打开文件夹(需要 Chromium)` } } },
        chat.folder ? T`文件夹` + ': ' + chat.folder : T`打开 chat 文件夹…`),
      slot.ready ? m('button', { onclick: clearToken }, T`清除 token`) : m('button', { onclick: () => { form.token = 'mock'; finish() } }, T`用 mock 试试`)]),
    form.docs.length > 0 && m('label', T`mdRoot(文档目录)`, m('select', { name: 'mdroot', value: form.pick, onchange: e => form.pick = e.target.value },
      form.docs.map(d => m('option', { value: d, selected: d === form.pick }, d)))),
    form.err && m('.det', form.err) ]) }

const
  va‍‍rs = 'fn'
, YN = () => '>>y ' + T`全部批准` + ' · >>n ' + T`全部拒绝`
, log = () => document.querySelector('.chat .log')

, clockOf = ms => { const s = Math.floor(ms / 1000), z = n => String(n).padStart(2, '0')
  return s < 60 ? z(s) + 's' : Math.floor(s / 60) + 'm' + z(s % 60) + 's' }

, showAnchors = el => { const box = log()?.getBoundingClientRect(); if (!box) return
  ui.unfoldAll()                                                                    // a passage inside a folded <details> is not where it seems: open them all first
  ui.showVeil([...el.querySelectorAll('a[href^="#anchor:"]')].slice(0, 12).flatMap(a => {
    const [x, y] = ui.spanOf(a), doc = ui.docOf(a), hit = doc && ui.rangeFor(doc, x, y), from = a.getBoundingClientRect()
    return !hit || from.bottom < box.top || from.top > box.bottom ? [] : [{ from, box: hit.r.getBoundingClientRect(), pane: hit.pane.getBoundingClientRect() }] })) }   // not shown: its passage is not on a pane, or the anchor itself is scrolled out of the log

, jump = (doc, a, b, opened) => {
  const same = doc === chatDoc()
  if (narrow.matches && slot.full) { slot.full = false; m.redraw.sync() }          // phones: an anchor leads to the document, so the chat steps aside
  if (!same && !opened) { reader.open(doc)
    return void setTimeout(() => jump(doc, a, b, true), inf.timing.JUMP_MS) }   // the anchor belongs to another document: open it, then point
  const hit = ui.rangeFor(doc, a, b); if (!hit) return
  const { r, pane } = hit; ui.scrollToRange(pane, r, .4)
  if (CSS.highlights) { CSS.highlights.set('anchor', new Highlight(r))
    clearTimeout(jump.t)
    jump.t = setTimeout(() => CSS.highlights.delete('anchor'), inf.timing.ANCHOR_MS) }
  else ui.select(r) }

, pointAt = (a, doc) => { const [x, y] = ui.spanOf(a); jump(ui.docOf(a) || doc, x, y) }
// ---- views ----
, copy = (el, s) => { navigator.clipboard?.writeText(s); ui.flash(el, 'copied', 500) }
, copyAll = (e, s) => { e.preventDefault(); getSelection().removeAllRanges(); copy(e.currentTarget, s) }

, withAnchors = s => s.replace(new RegExp('(`+)\\s*(' + ANCHOR + '(?:[\\s,，、]*' + ANCHOR + ')*)\\s*\\1', 'g'), '$2')     // models like to wrap them in backticks: `[[L3-L7]]` is an anchor all the same, not code
  .replace(/\[\[L(\d+)(?:-L?(\d+))?\]\]/g, (_, a, b) => `[L${a}${b ? '-L' + b : ''}](#anchor:${a}-${b || a})`)

// The reasoning keeps the quote style of the documents (.tgq), at a fixed height: while it streams the newest text sits at the bottom of a 4-line window, so the log never jumps; click for all of it.
// The reasoning shows its newest lines in a window of fixed height: the text sits in .q-in, which slides up (a CSS ease) as it grows, instead of the window jumping to the bottom.
, slide = (dom, collapsed) => { const inn = dom.firstChild, d = collapsed ? Math.max(0, inn.offsetHeight - dom.clientHeight) : 0
  inn.style.transform = d ? `translateY(${-d}px)` : '' }

// The caret: a real element placed after the last character that is out, wherever that is (inside bold, code, a list item), measured with a Range — it is always at the visual end of the text.
, place = el => { const box = el.parentNode, at = [...box.querySelectorAll('.msg.a.writing')].at(-1), w = at && document.createTreeWalker(at, NodeFilter.SHOW_TEXT, { acceptNode: n => n.data.trim() ? 1 : 3 })
  let last = null; for (let n; w && (n = w.nextNode());) last = n
  const r = document.createRange(), end = last?.data.trimEnd().length
  if (last) { r.setStart(last, end - 1); r.setEnd(last, end) }
  const rs = last ? r.getClientRects() : [], q = rs[rs.length - 1], b = box.getBoundingClientRect(), was = el.hidden
  if (!q) return void (el.hidden = true)
  if (was) el.style.transition = 'none'                                            // it appears where it is, it does not fly in from the corner
  el.hidden = false; el.style.height = q.height + 'px'; el.style.transform = `translate(${q.right - b.left}px, ${q.top - b.top}px)`
  if (was) { void el.offsetWidth; el.style.transition = '' } }

, narrowed = () => { const w = getSelection().toString().trim(), was = selAtDown.trim()
  selAtDown = ''
  return w && was.length > w.length && was.includes(w) ? was : '' }

, when = at => { const d = new Date(at)
  return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5) : d.getMonth() + 1 + '/' + d.getDate() }

, hover = (e, open) => { if (e.pointerType !== 'mouse') return; e.redraw = false; clearTimeout(hover.t)
  hover.t = setTimeout(() => { if (open && !chat.list) topics.reset();
    chat.list = open
    m.redraw() }, open ? inf.timing.HOVER_MS : inf.timing.TOPICS_CLOSE_MS) }   // reset the highlight only when the list opens: the list itself hears this too, and must not undo a row the pointer already reached

// top right: "+a −b" over everything the tools changed this session; click for the list (file · lines · undo)
, chgOpen = () => changes.open && Object.keys(changes.files).length > 0   // an emptied ledger shows no list, whatever `open` says

// A double click counts across the full width of a row: a bubble of yours is only as wide as its text, so a click beside it (in the log's blank space, level with it) is handed to the row.
, rowOf = e => { if (e.target.closest('.msg')) return; e.redraw = false
  ;
  [...e.currentTarget.querySelectorAll('.msg.u,.msg.a')].find(r => { const b = r.getBoundingClientRect()
    return e.clientY >= b.top && e.clientY <= b.bottom })?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: e.clientX, clientY: e.clientY })) }

, toDraft = () => chat.toDraft = true
, takeFocus = v => { if (chat.toDraft) { chat.toDraft = false; v.dom.focus() } }   // a second line was made: the input hands over to the textarea (once it is drawn)
, free = e => { e.redraw = false; memo.settle = null }   // the reader took over the scrolling: stop holding the restored position

, loadDocs = async () => { form.docs = await api.docDirs()
  form.pick = form.docs.includes(form.pick) ? form.pick : form.docs.includes(chat.mdRoot) ? chat.mdRoot : form.docs.includes(reader.root) ? reader.root : form.docs[0] || ''
  m.redraw() }

, finish = async () => { const tok = form.token.trim()
  if (tok) configure(await api.setup(tok));
  (chat.setup = false)
  form.token = ''   // an empty box keeps the saved token
  if (form.pick && form.pick !== (chat.mdRoot || reader.root)) { await api.setMdRoot(form.pick); return location.reload() }       // store.js reads mdRoot once, at start-up
  m.redraw(); if (tok && slot.ready) say(chat.provider === 'mock' ? T`mock 模式已就绪` : T`已保存 token`) }

, clearToken = async () => { configure(await api.setup('')); form.token = ''; say(T`已清除 token`) }

// ---- mounting: the reader renders an empty Host where each root goes (kit.js: the chat seam); it can come and go with the layout ----
, mountAt = (name, root) => { let at = null
  const put = dom => { if (dom === at) return; if (at) m.mount(at, null); at = dom; if (dom) m.mount(dom, root) }
  put(hostOf(name)); on('host', h => h.name === name && put(h.dom)) }

const
  va‍‍‍rs = 'init'
, { titleOf, text } = reader
, ANCHOR = String.raw`\[\[L\d+(?:-L?\d+)?\]\]`
, open = new Set()   // tool blocks / reasoning the reader toggled away from their default
// The title (top left) opens the recent topics under it: kit.js's completion menu, the same rows as Ctrl K's results. Click or Enter switches to it.
, topics = ui.menu(0)

let
  va‍‍‍‍rs = 'initial'
// A double click inside a reply's selection (the browser narrows it to one word) asks about the whole selection: "{selection} ?". (The press that starts the double click collapses the selection before 'dblclick' fires, so it is kept from the first press.)
, selAtDown = ''
document.addEventListener('mousedown', e => { if (e.detail !== 1) return;
  const s = getSelection()
  selAtDown = !s.isCollapsed && s.anchorNode?.parentElement?.closest('.chat .msg.a') ? s.toString() : '' }, true)

const
  va‍‍‍‍‍rs = 'init-table'
// ---- initial setup: token (provider detected from its prefix) + the folder (documents are read from its doc* folder, topics go to chat/) ----
, form = { token: '', err: '', docs: [], pick: '' }

// The chat's part of the settings dialog (the reader's: settings.js renders the dialog and a Host for this); it is mounted while the dialog is open. 完成 arrives as the 'settings' 'done' event.
// things to try, for reading (icon font classes · link · label · what it is)
, TRY = [['fa-solid fa-moon', 'https://darkreader.org/', () => T`全局暗色模式`, 'Dark Reader: dark mode on every site'], ['fa-solid fa-highlighter', 'https://info-lens.app/', () => T`token信息高亮`, 'Info Lens: highlights what a token or number means'],
  ['fa-brands fa-telegram', 'https://instantview.telegram.org/', () => T`多语言读者`, 'Telegram Instant View: zero-friction reading of web media'], ['fa-solid fa-book-open', 'https://sspai.com/post/39491', () => T`中文读者`, 'sspai: reading Chinese web media without friction']]
on('settings', what => what === 'done' && finish())
mountAt('chat', Chat);
mountAt('chat-setup', Setup)
wireRun()
wireCmds()
