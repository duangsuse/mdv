// The input line and its `>>` commands: what Enter does with the text (a command, an answer to an approval, a message for the queue), the datalist of help rows, and the CMDS table. The state is chat.js's, the runs chat-run.js's.
import { on, coarse } from '../util.js'
import { T } from '../store.js'
import { inf, reader } from '../kit.js'
import { api } from './chat-api.js'

export const
  va‍rs = 'fn'
, createCmds = (lane, { sendNext }) => {
  const { left, signal, chat, session, prefs, models, say, here, add, shown, pending, good, openSetup, shiftCmd } = lane
  // ">>N" (0-10): the first N results of the search box's query (the one typed now, or the last one it was left with);
  // with no query, the documents opened from search, then history. Never one that is already context (the open one, a pinned one, an earlier >>N).
  const fresh = keys => keys.filter((k, i, a) => a.indexOf(k) === i && !shown(here()).includes(k))
  , pick = n => fresh(reader.candidates()).slice(0, n)
  , prompts = () => prefs.prompts.length ? prefs.prompts : [T`继续`, T`生成一些nutshell问题列表`]

  , order = () => ORDER[coarse.matches ? 'touch' : 'keys'][chat.commandsOpen ? 'open' : 'folded']
  , commands = v => { const keys = order(), own = keys.find(k => CMDS[k].sub && v.startsWith('>>' + k))
    return own ? CMDS[own].sub() : keys.flatMap(k => [...CMDS[k].taps?.() ?? [], ...CMDS[k].typed ? [CMDS[k].typed] : []]) }

  , picks = () => order().flatMap(k => { const c = CMDS[k]; return [...c.taps?.().map(r => r[0]) ?? [], ...c.sub?.().map(r => r[0]) ?? [], ...c.also ?? []] })   // what a datalist pick submits at once

  , submit = async () => {
    if (chat.nutAsk) { const a = chat.nutAsk, v = chat.input.trim()
      chat.nutAsk = null
      chat.input = ''
      return a.ok(v) }      // the hint for the right-clicked Nutshell link
    if (/^>>\s*shift$/.test(chat.input.trim())) { chat.input = ''; return shiftCmd() }   // synchronous: the clipboard write needs the Enter keypress' user activation, which `await` below can outlive
    await api.ensure()
    if (signal.aborted) return
    reader.rescan().catch(() => {})                                   // (permission asked on this keypress) the folder may have become readable
    const value = chat.input.trim(), t = session, d = chat.draft
    chat.input = ''
    const cmd = value.startsWith('>>') && value.slice(2).trim()
    if (value.startsWith('>>') && !cmd) return
    const word = cmd || value, yes = /^(y|yes|批准|同意)$/i.test(word) && word !== 'Y', no = /^(n|no|拒绝)$/i.test(word)     // (>>Y is the effort "max", so a bare Y is not a yes)
    if (t.ask && (yes || no)) return t.ask.ok(yes, true)                                   // >>y / >>n (or plain y / n): approve / refuse all remaining prompts in this reply
    let rest = value
    if (cmd) {                                       // a command with nothing after it changes a setting; with a prompt after it, it applies to that message only
      if (yes || no) return say(T`没有待审批的操作`)
      const [w] = cmd.split(/\s+/), c = Object.values(CMDS).find(x => x.is?.test(w))
      if (c) { const out = c.run(cmd.slice(w.length).trim(), w, !!d.trim())
        if (!(out && 'rest' in out)) return;
        rest = out.rest }   // only { rest } goes on (good() returns a promise)
      else if (!prompts().includes(cmd)) { prefs.prompts = [...prefs.prompts, cmd]; return say(T`已记住,点输入框即可复用`) }
      else rest = cmd }
    if (t.busy) { const item = rest.trim()                                       // non-blocking: it joins the queue in the textarea
      if (item || d.trim()) { chat.draft = [d.trim(), item].filter(Boolean).join('\n---\n'); t.queued = true } return }
    const all = [d, rest].filter(x => x.trim()).join('\n').split('\n---\n').map(x => x.trim()).filter(Boolean); if (!all.length) return
    chat.draft = all.slice(1).join('\n---\n'); t.queued = all.length > 1
    sendNext(all[0]) }

  // the black-box seam (test/): 'send' types a line and presses Enter, 'done' (emitted by run) carries the finished reply
  , wireCmds = () => on('send', text => { chat.input = text; submit() })

  const STOP = () => ['>>stop', T`停止当前生成`]   // a function: T must run at draw time, not at module load
  // ---- the `>>` commands: one table. Each row says what a word after >> does (`is` · run), and how the input's help list shows it:
  //   run(arg, word, draft) → nothing (done) or { rest } (go on and send `rest`; draft: the textarea has text, so a bare command still sends)
  //   taps() — help rows [value, label] that one tap submits (the input's native <datalist>: on Android the keyboard shows it as suggestions)
  //   typed  — its help row when it takes an argument ("…␠": picking it only fills the input) · sub(v) — the list of its own once you type `>>name`
  //   also   — values the datalist submits without listing them
  , CMDS = {
    urgent: { taps: () => [...pending() ? [['>>y', T`全部批准` + ' · ' + pending()], ['>>n', T`全部拒绝` + ' · ' + pending()]] : [], ...session.busy && coarse.matches ? [STOP()] : []],   // always first (>>stop on touch too; a keyboard has it last: stop)
      is: /^stop$/, run: () => { if (!session.busy) return say(T`没有在生成`); session.busy.abort(); session.queued = false; say(T`已停止生成`) } },
    stop: { taps: () => session.busy && !coarse.matches ? [STOP()] : [] },   // keyboard: the very last row
    unfold: { is: /^unfold$/, taps: () => [['>>unfold', T`展开其余命令 · Ctrl+J 后重置`]], run: () => { chat.commandsOpen = true; m.redraw() } },
    shift: { is: /^shift$/, taps: () => [['>>shift', chat.fold ? T`复制我的全部消息并展开` : T`折叠回复 · 再点一条自己的消息`]], run: shiftCmd },
    prompt: { taps: () => prompts().map(s => ['>>' + s, T`您定义的任务`]) },
    sw: { is: /^sw$/, taps: () => models().map(x => ['>>sw ' + x.short, T`问问 ${x.id}`]), sub: () => models().map(x => ['>>sw ' + x.short, x.id]),   // each command is one help line; its arguments only show once you type it
      run: k => { if (!k) return say(T`当前: ${chat.model} · 可选: ${models().map(y => y.short).join(' ')}`)
        const pre = inf.MODELS.find(y => y.short === k || y.id === k)                     // a preset that was removed comes back; any other new id is remembered, like a >> prompt
        let mod = models().find(y => y.short === k || y.id === k)
        if (!mod) { if (pre) { prefs.models = { ...prefs.models, rm: prefs.models.rm.filter(id => id !== pre.id) }
            mod = pre } else { mod = { id: k, short: k.split('/').pop() }
            prefs.models = { ...prefs.models, add: [...prefs.models.add, mod] } } }
        chat.model = prefs.model = mod.id; say(T`模型: ${mod.id}`) } },
    good: { is: /^good$/, taps: () => [['>>good', T`把对话存到 chat/分类/文章.md、文章-1.md… · >>good 标题: 设置首行标题`]], run: good },
    set: { is: /^set(up)?$/, taps: () => [['>>set', T`Chat 设置 (token / 文件夹 / mdRoot)`]], run: () => openSetup() },
    N: { is: /^(10|\d)$/, taps: () => [['>>3', T`0-10 = 注入搜索结果前 N 篇 · 试试 Ctrl+悬停 文档`]], also: ['>>0', '>>1', '>>2'],
      run: (arg, w, d) => { const keys = pick(+w)
        add(keys)                                       // like a pin: context at once (the 上文 line above the log; a click on it takes one out)
        if (keys.length) say(T`已加入上文 ${keys.length} 篇`); if (arg || d) return { rest: arg } } },
    M: { is: /^[LMHXY]$/, typed: ['>>M ', T`L/M/H/X/Y = 推理 low/medium/high/xhigh/max`],
      run: (arg, w, d) => { const e = inf.EFFORTS[w]
        if (arg || d) { chat.effort = e; return { rest: arg } }
        chat.effortDefault = chat.effortDefault === e ? null : e; if (!left) chat.effortDefault ? localStorage['mdv.effort'] = e : localStorage.removeItem('mdv.effort')
        if (chat.effortDefault) say(T`推理深度` + ': ' + e + ' (' + T`默认` + ')') } },
    md: { is: /^md$/, typed: ['>>md ', T`打开新文档时自动发送的提示词(基于当前上文)`],
      run: prefix => { chat.prefix = prefix || null
        if (chat.prefix != null && session.msgs.length) session.autoed.add(here())          // a conversation is going on: it starts with the next document
        say(chat.prefix == null ? T`>>md 已关闭` : T`>>md: 之后每打开一篇没发过的文档,自动发送「${chat.prefix}」(刷新页面前有效)`) } },
    rm: { is: /^rm$/, typed: ['>>rm ', T`删除记住的 prompt 或模型(>>rm sw 名) · 单独输入: 清除阅读进度`],
      sub: () => [...prefs.prompts.map(s => ['>>rm ' + s, T`删除`]), ...models().map(x => ['>>rm sw ' + x.short, T`删除` + ' · ' + x.id])],
      run: k => { if (!k) { reader.clearProgress(); return say(T`已清除阅读进度`) }          // a bare >>rm forgets how far each document was read (the pill / row tint)
        const name = /^sw\s+(.*)$/s.exec(k)?.[1].trim()                                   // ">>rm sw 名" is a model (presets too), ">>rm 文字" a prompt
        if (name == null && prefs.prompts.includes(k)) return void (prefs.prompts = prefs.prompts.filter(s => s !== k))
        const mod = models().find(y => y.short === (name ?? k) || y.id === (name ?? k)); if (!mod) return
        prefs.models = { add: prefs.models.add.filter(y => y.id !== mod.id), rm: inf.MODELS.some(y => y.id === mod.id) ? [...new Set([...prefs.models.rm, mod.id])] : prefs.models.rm }
        say(T`已删除模型: ${mod.id}`) } } }

  // Fold the advanced desktop suggestions, and on touch hide model choices and the commands below >>good.
  , BASIC = ['good', 'sw', 'prompt', 'stop']
  , TOUCH_HEAD = ['urgent', 'prompt', 'shift', 'set']
  , ORDER = {
    keys: { folded: ['urgent', 'unfold', ...BASIC], open: ['urgent', 'set', 'rm', 'M', 'N', 'shift', 'md', ...BASIC] },
    touch: { folded: [...TOUCH_HEAD, 'unfold', 'good'], open: [...TOUCH_HEAD, 'sw', 'good', 'N', 'M', 'md', 'rm'] } }

  return { submit, commands, picks, wireCmds }
}
