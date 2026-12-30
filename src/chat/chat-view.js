// Chat views: the log, the head (topics, changes), the input, the setup dialog, mounted in the reader's Host divs (kit.js: the chat seam). Only draws: state and actions are chat.js's `chat`
// (session is the transcript), anchors and gestures that reach into the document are there too.
import { on, cx, narrow, coarse } from '../util.js'
import { T } from '../store.js'
import { cfg, MdView, IcoChev, glide, reduced } from '../fmt/md.js'
import { copied } from '../fmt/mathcopy.js'
import { inf, reader, slot, chatDoc, hostOf, ui, readLabel, iconfont } from '../kit.js'
import { changes, revert, revertAll, totals } from '../io/changes.js'
import { api, parts } from './chat-api.js'
import { toolOf, labelOf } from './chat-tools.js'
import { primary, createChat } from './chat.js'
import { createRun } from './chat-run.js'
import { createCmds } from './chat-cmds.js'

const
  va‍rs = 'view'
, Setup = { oninit: ({ state }) => advanceTry(state),
  oncreate: v => { iconfont(); form.err = ''; loadDocs(); v.dom.querySelector('.secret')?.focus() },
  view: ({ state }) => m('.chat-setup', [
    m('label', 'token', m('input.secret', { type: 'text', name: 'tk', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'data-lpignore': true, 'data-1p-ignore': true,     // no <form>/password field: Chrome would offer to save a "password"
      placeholder: slot.ready ? T`已配置 (${chat.provider}) · 留空保持不变 · rm 清除` : T`OpenRouter / ZenMux token · Magpie本机`, value: form.token, oninput: e => form.token = e.target.value, onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) form.token.trim() === 'rm' ? removeToken() : finish() } })),
    m('.row.links', { onclick: e => { if (!e.target.closest('a')) advanceTry(state) } }, [
      state.links.map(([icon, href, label, tip]) => m('a', { key: href, href, target: '_blank', rel: 'noopener', title: tip }, [m('i', { class: icon, 'aria-hidden': 'true' }), label()])),
      m('button.next-links', { type: 'button', title: T`下一组推荐` }, '↻')]),   // a glyph, not the icon font: shown offline too
    m('.row', [
      m('button', { onclick: async () => { try { chat.folder = await api.pickFolder()
          form.err = ''
          await loadDocs() } catch (e) { form.err = e.name === 'AbortError' ? '' : T`此浏览器不能打开文件夹(需要 Chromium)` } } },
        chat.folder ? T`文件夹` + ': ' + chat.folder : T`打开 chat 文件夹…`),
      !slot.ready && m('button', { onclick: () => { form.token = 'mock'; finish() } }, T`用 mock 试试`),
      slot.ready && (!narrow.matches || second) && m('button', { 'aria-pressed': String(!!second), onclick: toggleLeft }, T`切换左栏Chat`)]),
    form.docs.length > 0 && m('label', T`mdRoot(文档目录)`, m('select', { name: 'mdroot', value: form.pick, onchange: e => form.pick = e.target.value },
      form.docs.map(d => m('option', { value: d, selected: d === form.pick }, d)))),
    form.err && m('.det', form.err) ]) }

export const
  va‍‍rs = 'fn'
, createView = (lane) => {
  const { left, root, log, chat, session, follow, memo, shown, drop, say, stick, pauseFollow, models, pending, holdMessage, revealMessage, cancelNut, clearTopic, swap, archivesOf, resume } = lane
  const sendFollowing = text => { stick(); return run.sendNext(text) }
  const run = createRun(lane, sendFollowing), cmds = createCmds(lane, { sendNext: sendFollowing })
  const { subtitleOf, edit } = run, { commands, picks, submit } = cmds
  const auto = doc => {   // >>md: on a new document, follow the automatically sent prompt and its reply
    if (chat.prefix == null || !slot.ready || session.busy || session.autoed.has(doc) || typeof text(doc) != 'string') return
    session.autoed.add(doc); stick(); run.send(chat.prefix, { effort: chat.effortDefault }) }

  const drafted = text => { chat.draft = [chat.draft, chat.input.trim(), text].filter(Boolean).join('\n'); chat.input = '' }
  const toDraft = text => { drafted(text); chat.toDraft = true; m.redraw() }
  const offer = text => { if (!chat.input.trim() && !chat.draft.trim() && !session.busy) { pauseFollow(); run.sendNext(text) }
    else drafted(text)
    m.redraw() }
  const hintNut = (note, prev, at) => { cancelNut()
    if (at.closest('.chat')) pauseFollow()
    return new Promise(ok => { chat.nutAsk = { note, ok }
      chat.input = prev
      if (narrow.matches) slot.full = true;
      m.redraw()
      setTimeout(() => root()?.querySelector('.say')?.focus({ preventScroll: true }), 50) }) }
  const askNut = (note, doc, onText, signal, { at, ...opts }) => {
    const inChat = !!at.closest('.chat'); if (inChat) pauseFollow()
    return run.askNut(note, doc, onText, signal, opts, inChat ? undefined : stick) }
  const list = left ? 'chat-opts-left' : 'chat-opts'
  const pickMessage = {
    onmousedown: e => { if (!chat.fold) return; e.preventDefault(); e.redraw = false   // no edit focus; Shift holds the row until keyup
      if (chat.fold === true) holdMessage(e.currentTarget) },
    onclick: e => { if (chat.fold === 'cmd') { e.preventDefault(); revealMessage(e.currentTarget) } } }
  const User = { view: ({ attrs: { i, msg } }) => m('.msg.u', {
    ...pickMessage,
    oncreate: ({ dom }) => { dom.contentEditable = 'plaintext-only'   // not an attr: Mithril would rewrite the content on redraw, eating the edit
      if (!msg.slideIn) return
      delete msg.slideIn   // only the send, not a remount of the log or an edit
      if (!reduced.matches) glide(dom, { translate: ['12px 8px', '0px 0px'], opacity: [0, 1] }) },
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

  , Call = (msg, call, res, state) => { const t = session, a = call.args || {}, tool = toolOf(call.name)
    const fresh = msg.live != null   // true while running, false when done; absent on replies loaded from Markdown
    const toggled = fresh ? open : (state.calls ??= new Set())   // reopening history starts folded, even with the same call ids
    const ask = fresh && t.ask?.c.id === call.id, shown = ask || toggled.has(call.id) !== (fresh && !!tool?.open)
    const detail = tool?.detail?.(a, ask) ?? ''
    return m('.msg.c', { key: call.id, class: cx(ask && 'ask', res?.isError && 'err', shown && 'open'),
      onclick: () => { if (ask) coarse.matches ? root()?.querySelector('.say')?.focus() : t.ask.ok(true); else toggled.has(call.id) ? toggled.delete(call.id) : toggled.add(call.id) },   // touch: a stray tap must not approve — answer in the input (>>y / >>n)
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
    return m('.inj', { key: 'inj' }, m('.k', T`上文`), keys.map(k => m('.c', { key: k, title: k, class: k !== doc ? 'x' : '', onclick: k !== doc ? () => drop(k) : null },
      m('span.t', k), m('span.s', [len(k) ? Math.max(1, Math.round(len(k) / all * 100)) + '%' : '', ' ', readLabel(k)])))) }

  , Assistant = { view: ({ attrs: { msg }, state }) => { const ps = parts(msg.text), th = msg.think ? [Think(msg)] : []
    if (!msg.text) return th.length ? th : msg.live ? [m('.msg.a', { key: 'typing' }, m('.body', m('.typing', '…')))] : []   // always a keyed list: the component's DOM is patched, never swapped
    const end = ps.findLastIndex(s => s.text != null && s.text.trim())            // the reply's last piece of prose: its last paragraph holds the quick replies (pyexpander.js)
    let left = msg.shown ?? Infinity
    const typing = left !== Infinity    // the typewriter (chat-run.js): how many more characters of prose may show; a tool block comes out once the prose before it has
    const live = typing || msg.live      // the reply still streams with reduced motion (no typewriter)
    const out = ps.flatMap((s, i) => { if (s.text == null) return s.kind === 'tool' && left >= 0 ? [Call(msg, s.json, ps.find(x => x.kind === 'result' && x.json.id === s.json.id)?.json, state)] : []
      const shown = s.text.slice(0, Math.max(0, left)), done = left >= s.text.length && i < ps.length - 1; left -= s.text.length   // done: all of it is out and a tool call follows, so it is final while the run goes on
      return shown.trim() ? [m('.msg.a', { key: 'a' + i, class: cx(typing && 'writing', i === end && 'end'), 'data-doc': msg.doc, ondblclick: e => { const el = e.currentTarget
        copyAll(e, s.text.trim())
        showAnchors(el) } }, m('.body', m(MdView, { src: withAnchors(shown), live: live && !done, figureMs: inf.timing.ANCHOR_MS })))] : [] })   // data-doc: where its anchors point
    return th.length || out.length || !msg.live ? th.concat(out) : [m('.msg.a', { key: 'typing' }, m('.body', m('.typing', '…')))] } }

  , Topics = t => { const label = t.good || t.source ? '★ ' + (t.title || titleOf(t.good)) : t.msgs.length ? T`话题` + ' · ' + T`未保存` : T`话题`
    return m('.ttlw', [chat.topics.dropdown({ items: chat.recent, pick: swap, hover, empty: m('.none', T`还没有存档的话题` + ' · ' + T`Ctrl J 新建`),
        title: T`最近话题` + ' · ' + (t.good ? T`Ctrl J 新建` : T`只有 >>good 才会存成文件`), label: [label, chat.recent.length > 0 && m('i.n', chat.recent.length)],
        row: (s, at) => m('button.res', { key: s.at, title: s.good ? '★ ' + s.good : '', ...at }, [m('.rt', (s.good ? '★ ' : '') + s.title, m('span.rc', when(s.at) + ' · ' + s.n)), s.snip && m('.rs', s.snip)]) }),
      m('button.new', { title: T`新建话题 (Ctrl+J)`, onclick: clearTopic }, '+')]) }

  , Archives = doc => { const topics = archivesOf(doc), first = topics[0]
    if (topics.length === 1 && first.legacy) {
      if (session.source === first.source) return []
      const banner = key => m('.at', { key }, m('span', titleOf(doc) + ' · ' + T`旧话题只读`),
        m('button', { type: 'button', title: first.file, onclick: () => resume(first) }, T`(继续对话?)`))
      return [m('.arch', { key: first.file }, [banner('top'), ...first.msgs.map((msg, i) => msg.role === 'user'
        ? m('.msg.u.ro', { key: i, ...pickMessage, ondblclick: e => copyAll(e, msg.text) }, msg.text)
        : m(Assistant, { key: i, msg })), banner('bottom')])] }
    if (!first) return []
    const list = key => m.fragment({ key }, topics.map(a => m('.at', { key: a.file },
      m('button', { type: 'button', title: a.file, disabled: a.source ? session.source === a.source : session.good === a.path, onclick: () => resume(a) },
        m('span', a.title), m('small', a.duration)))))
    return [list('archives-top'), list('archives-bottom')] }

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
      if (doc) (v.state.ro = new ResizeObserver(() => memo.fit(doc.parentNode))).observe(doc) },
    onremove: v => { v.state.ro?.disconnect(); memo.flush() },
    onupdate: () => !left && auto(chatDoc()),
    view: () => {
      if (!left && !chatDoc()) return null
      const doc = lane.here()                                   // (the reader is about to remove the Host)
      const t = session, d = chat.draft
      const [chip, panel] = Changes(), [arch, archEnd] = left ? [] : Archives(doc)
      let at = ''                                                                   // the session spans documents: a divider where the open one changes
      const rows = t.msgs.flatMap((x, i) => { const sep = x.doc && x.doc !== at ? (at = x.doc, [m('.at', { key: 'at' + x.id, onclick: () => reader.open(x.doc) }, m('span', titleOf(x.doc)))]) : []
        return [...sep, x.role === 'user' ? m(User, { key: x.id, i, msg: x }) : m(Assistant, { key: x.id, msg: x })] })
      return m('.chat', { class: cx(left ? 'left' : 'main', chat.fold && 'fold', slot.full && narrow.matches && 'full'),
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
          !t.msgs.length && !arch && m('.hint', { key: 'hint' }, T`问点什么。三击Tab拉开导航 · 选中原文双击 Ctrl+C 引用 · Ctrl+悬停 固定为上文`),
          rows,
          archEnd,
          m('i.caret', { key: 'caret', oncreate: v => place(v.dom), onupdate: v => place(v.dom) })].flat().filter(Boolean))),
        m('.foot', [
          chat.note && m('.note', chat.note),
          chat.nutAsk && m('.note', T`:${chat.nutAsk.note}❓ · 额外提示(可留空) · Enter 重新生成 · Esc 取消`),
          chat.effort && m('.stage', { title: chat.effort }, T`推理深度` + ' · ' + inf.MOON[chat.effort]),
          (d || chat.editing) && m('textarea.draft', { oncreate: takeFocus, onupdate: takeFocus, value: d, rows: Math.min(8, d.split('\n').length), spellcheck: false, placeholder: T`待发送`, title: T`Ctrl+Enter 发送 · Esc 返回输入框`,
            oninput: e => { chat.draft = e.target.value }, onfocus: () => chat.editing = true, onblur: () => chat.editing = false,
            onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); root().querySelector('.say').focus() } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } } }),
          m('input.say', { value: chat.input, list, placeholder: pending() ? T`等待审批: ${YN()}` : T`>> 命令 · Shift-C 转记录 · [ ] j k 换着读`, name: 'say', autocomplete: 'off', spellcheck: false,
            oninput: e => { chat.input = e.target.value
              if ((!e.inputType || e.inputType === 'insertReplacementText') && picks().includes(chat.input)) submit() },        // picked from the datalist
            onpaste: e => { const p = e.clipboardData?.getData('text') ?? ''
              if (!/\n/.test(p.trim())) return      // several lines: as if Shift+Enter had been pressed (an <input> would flatten them) — the textarea queue takes them
              e.preventDefault(); const el = e.currentTarget, v = chat.input
              chat.draft = [d, (v.slice(0, el.selectionStart) + p.replace(/\r\n?/g, '\n').trim() + v.slice(el.selectionEnd)).trim()].filter(Boolean).join('\n')
              chat.input = ''
              m.redraw(); focusDraft() },
            onkeydown: e => {
              if (e.isComposing) return
              if (e.key === 'Enter' && e.shiftKey) { e.preventDefault()
                if (chat.input.trim()) { chat.draft = [d, chat.input.trim()].filter(Boolean).join('\n')
                  chat.input = ''; focusDraft() } }
              else if (e.key === 'Enter') { e.preventDefault(); submit() }
              else if (e.key === 'Backspace' && !chat.input && d) { e.preventDefault(); const l = d.split('\n'); chat.input = l.pop(); chat.draft = l.join('\n') }
              else if (e.key === 'Escape') { e.stopPropagation()
                chat.nutAsk ? cancelNut() : chgOpen() ? changes.open = false : chat.input ? chat.input = '' : d ? chat.draft = '' : slot.full ? slot.full = false : t.busy?.abort() } } }),
          m('datalist', { id: list }, commands(chat.input).map(([value, label]) => m('option', { value, label })))])]) } }


  const YN = () => '>>y ' + T`全部批准` + ' · >>n ' + T`全部拒绝`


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

  , when = at => { const d = new Date(at)
    return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5) : d.getMonth() + 1 + '/' + d.getDate() }

  , hover = (e, open) => { if (e.pointerType !== 'mouse') return; e.redraw = false; clearTimeout(hover.t)
    hover.t = setTimeout(() => { if (open && !chat.topics.open) chat.topics.reset();
      chat.topics.open = open
      m.redraw() }, open ? inf.timing.HOVER_MS : inf.timing.TOPICS_CLOSE_MS) }   // reset the highlight only when the list opens: the list itself hears this too, and must not undo a row the pointer already reached

  // top right: "+a −b" over everything the tools changed this session; click for the list (file · lines · undo)
  , chgOpen = () => changes.open && Object.keys(changes.files).length > 0   // an emptied ledger shows no list, whatever `open` says

  // A double click counts across the full width of a row: a bubble of yours is only as wide as its text, so a click beside it (in the log's blank space, level with it) is handed to the row.
  , rowOf = e => { if (e.target.closest('.msg')) return; e.redraw = false
    ;
    [...e.currentTarget.querySelectorAll('.msg.u,.msg.a')].find(r => { const b = r.getBoundingClientRect()
      return e.clientY >= b.top && e.clientY <= b.bottom })?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: e.clientX, clientY: e.clientY })) }

  , focusDraft = () => chat.toDraft = true
  , takeFocus = v => { if (chat.toDraft) { chat.toDraft = false; v.dom.focus() } }   // a second line was made: the input hands over to the textarea (once it is drawn)
  , free = e => { e.redraw = false; memo.free() }   // the reader took over the scrolling


  const { titleOf, text } = reader
  , ANCHOR = String.raw`\[\[L\d+(?:-L?\d+)?\]\]`
  , open = new Set()   // tool blocks / reasoning the reader toggled away from their default

  return { Chat, run, cmds, offer, toDraft, hintNut, askNut, dispose: () => { clearTimeout(hover.t); lane.dispose() } }
}

const
  va‍‍‍rs = 'fn'
// Remember the layout, not the left conversation. Wait for a configured chat before replacing the document.
, setLeft = on => { if (on === !!second) return
  second?.dispose(); second = on ? createView(createChat(true)) : null; slot.left = on }

, toggleLeft = () => { prefs.leftChat = !second; setLeft(prefs.leftChat); chat.setup = false }
, configure = s => { primary.configure(s); setLeft(slot.ready && prefs.leftChat) }

, loadDocs = async () => { form.docs = await api.docDirs()
  form.pick = form.docs.includes(form.pick) ? form.pick : form.docs.includes(chat.mdRoot) ? chat.mdRoot : form.docs.includes(reader.root) ? reader.root : form.docs[0] || ''
  m.redraw() }

// "rm" + Enter clears the token at once and touches nothing else; Done never takes "rm" as a token.
, removeToken = async () => { form.token = ''; configure(await api.setup('')); chat.setup = false; say(T`已清除 token`) }

, finish = async () => { const tok = form.token.trim() === 'rm' ? '' : form.token.trim()
  if (tok) configure(await api.setup(tok))
  chat.setup = false
  form.token = ''   // an empty box keeps the saved token
  if (form.pick && form.pick !== (chat.mdRoot || reader.root)) { await api.setMdRoot(form.pick); return location.reload() }       // store.js reads mdRoot once, at start-up
  if (tok) say(chat.provider === 'mock' ? T`mock 模式已就绪` : T`已保存 token`)
  else m.redraw() }

, advanceTry = state => { state.links = TRY[nextTry]; nextTry = (nextTry + 1) % TRY.length }

// ---- mounting: the reader renders an empty Host where each root goes (kit.js: the chat seam); it can come and go with the layout ----
, mountAt = (name, root) => { let at = null
  const put = dom => { if (dom === at) return; if (at) m.mount(at, null); at = dom; if (dom) m.mount(dom, root) }
  put(hostOf(name)); on('host', h => h.name === name && put(h.dom)) }

// Reader gestures go through the panel that owns the link or selection.
, panelFor = el => el?.closest('.chat.left') && second ? second : main

const
  va‍‍‍‍rs = 'init'
, main = createView(primary)
, { chat, prefs, say } = primary

let
  va‍‍‍‍‍rs = 'initial'
, second = null
, nextTry = 0   // advance on open or on demand, not on redraw

const
  va‍‍‍‍‍‍rs = 'init-table'
// ---- initial setup: token (provider detected from its prefix) + the folder (documents are read from its doc* folder, topics go to chat/) ----
, form = { token: '', err: '', docs: [], pick: '' }

// The chat's part of the settings dialog (the reader's: settings.js renders the dialog and a Host for this); it is mounted while the dialog is open. 完成 arrives as the 'settings' 'done' event.
// things to try, for reading (icon font classes · link · label · what it is)
, TRY = [
  [['fa-solid fa-moon', 'https://darkreader.org/', () => T`全局暗色模式`, 'Dark Reader: dark mode on every site'],
   ['fa-solid fa-highlighter', 'https://info-lens.app/', () => T`token信息高亮`, 'Info Lens: highlights what a token or number means'],
   ['fa-solid fa-file-arrow-down', 'https://chromewebstore.google.com/detail/singlefile/mpiodijhokgodhhofbcjdecpffjipkle', () => T`单页转单文件`, 'SingleFile']],
  [['fa-solid fa-rss', 'https://chromewebstore.google.com/detail/rsshub-radar/kefjpfngnndepjbopdmoebkipbgkggaa', () => T`全平台追更`, 'RSSHub Radar'],
   ['fa-solid fa-language', 'https://immersivetranslate.com/', () => T`全平台翻译`, 'Immersive Translate'],
   ['fa-solid fa-folder-tree', 'https://uamo11.github.io/OpenManager/', () => T`OhMyMT2`, 'OpenManager'],
   ['fa-solid fa-terminal', 'https://dropdown-terminals.grok.me/', () => T`bash转下拉`, 'Dropdown Terminals']],
  [['fa-solid fa-box-archive', 'https://quartz.jzhao.xyz/hosting', () => T`滴答档案馆`, 'Quartz'],
   ['fa-solid fa-code', 'https://hackmd.io/c/tutorials', () => T`极客MD`, 'HackMD'],
   ['fa-solid fa-book-open', 'https://web.readest.com/', () => T`极简书架`, 'Readest'],
   ['fa-solid fa-cubes', 'https://www.notion.com/templates/collections', () => T`盒子Notion`, 'Notion Templates']],
  [['fa-brands fa-wikipedia-w', 'https://tiddlywiki.com/', () => T`维基.NUSH`, 'TiddlyWiki'],
   ['fa-brands fa-youtube', 'https://glasp.co/youtube-highlighter', () => T`油管.NUSH`, 'Glasp for YouTube'],
   ['fa-solid fa-list-check', 'https://docs.logseq.com/#/all-pages', () => T`Log短笔记`, 'Logseq'],
   ['fa-solid fa-laptop-code', 'https://foam.md/#features', () => T`VSC笔记`, 'Foam']],
  [['fa-solid fa-book-open', 'https://sspai.com/post/39491', () => T`中文简悦`, 'sspai: reading Chinese web media without friction'],
   ['fa-solid fa-chalkboard', 'https://affine.pro/whiteboard', () => T`多人白板`, 'AFFiNE Whiteboard'],
   ['fa-solid fa-table-columns', 'https://www.yuque.com/yuque/blog/yuque-info-tech-encyclopedia', () => T`三栏语雀`, 'Yuque'],
   ['fa-solid fa-glasses', 'https://read.readwise.io/', () => T`付费wise`, 'Readwise Reader']],
  [['fa-solid fa-gem', 'https://obsidian.md/clipper', () => T`黑曜石`, 'Obsidian Clipper'],
   ['fa-solid fa-highlighter', 'https://saladict.crimx.com/download', () => T`沙拉划词`, 'Saladict'],
   ['fa-brands fa-telegram', 'https://instantview.telegram.org/', () => T`多语言读者`, 'Telegram Instant View: zero-friction reading of web media'],
   ['fa-brands fa-discord', 'https://vesktop.dev/', () => 'TG->DC', 'Vesktop']]]
api.init().then(s => { configure(s); m.redraw() })
on('settings', what => what === 'done' && finish())
mountAt('chat', { view: () => [chatDoc() && m(main.Chat), second && !narrow.matches && m(second.Chat)] })
mountAt('chat-setup', Setup)
main.cmds.wireCmds()
cfg.cached = main.run.cachedNut
cfg.send = (text, at) => panelFor(at).offer(text)
cfg.hint = (note, prev, at) => panelFor(at).hintNut(note, prev, at)
cfg.gen = (note, doc, onText, signal, opts) => panelFor(opts.at).askNut(note, doc, onText, signal, opts)

let
  va‍‍‍‍‍‍‍rs = 'initial'
, lastCopy = 0
addEventListener('copy', e => {
  const s = getSelection(); if (s.isCollapsed) return
  const doc = chatDoc(), at = s.anchorNode?.parentElement, pane = at?.closest('.pane')
  const inDoc = doc && pane?.dataset.doc === doc
  if (!inDoc && !at?.closest('.chat .msg')) return
  const now = Date.now(); if (now - lastCopy > 500) return void (lastCopy = now)
  lastCopy = 0; const sel = (copied(e)?.text ?? s.toString()).trim(), ln = inDoc && ui.linesOf(doc, sel)
  const quote = (ln ? `[[L${ln[0]}-L${ln[1]}]]\n` : '') + sel.split('\n').map(l => '> ' + l).join('\n')
  panelFor(at).toDraft(quote) })   // only into the draft (focused): Ctrl+Enter sends it
