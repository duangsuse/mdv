// The one seam between the chat UI (chat.js) and the outside world: models, token, folder, completion, topic storage.
// completion: the token's provider (openrouter / zenmux) is called for real (`live`: OpenAI-compatible /chat/completions + SSE + tool calls);
// the token "mock" answers from a small dictionary of canned replies instead.

import { sh, kv } from './sh.js'
import { WORK, ns, lsKey } from './store.js'

export const MODELS = [                     // `>>sw` cycles among these (short = what you type)
  { id: 'google/gemini-4-neon', short: 'neon' },
  { id: 'x-ai/grok-4.5-fast', short: 'grok' },
  { id: 'anthropic/claude-haiku-5-5', short: 'haiku' },
  { id: 'deepseek/deepseek-v4.1-flash', short: 'dpsc' }]
export const EFFORTS = { L: 'low', M: 'medium', H: 'high', X: 'xhigh', Y: 'max' }   // >>L/M/H/X/Y
const BUDGET = { low: 1024, medium: 4096, high: 16384, xhigh: 32768, max: 65536 }   // Gemini: thinking budget stands in for effort

// provider from the key prefix
const PROVIDERS = [[/^sk-or-/, 'openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  [/^sk-(payg|subs)-/, 'zenmux', 'https://zenmux.ai/api/v1/chat/completions'],
  [/^sk-magpie-/, 'magpie', 'http://127.0.0.1:3425/v1/chat/completions'],   // Magpie on this machine (its gateway key)
  [/^mock$/i, 'mock', '']]   // "mock": canned replies (the setup dialog's "Try mock mode")
const detect = tok => PROVIDERS.find(([re]) => re.test(tok.trim()))

// the request body a real implementation would POST (shown in the mock's reasoning block, so the effort mapping is visible)
const body = ({ model, messages, effort }) => ({ model, messages, stream: true,
  ...(effort && (model.startsWith('google/') ? { reasoning: { max_tokens: BUDGET[effort] } } : { reasoning: { effort } })) })

// ---- mock replies: [pattern, reply(text of last user message, lines of the open doc)] ----
const lineNo = (lines, k) => lines[Math.min(lines.length - 1, k)]?.n ?? 1
const HELLO = `你好!我是 **mock** 模型,回复来自一本小字典。

**直接回答的关键词**:\`总结\`、\`翻译\`、\`代码\`、\`慢\`(约 5 秒吐完)、\`长\`、\`上文\`(看注入了哪些文档)

**会调用工具的**:\`蒸馏\`、\`全文翻译\`、\`完成\`(整理工作文件夹)、\`改写\`、\`搜索\`、\`打开\`、\`列出\`、\`读取\`、\`写入\`、\`编辑\`

**\`>>\` 命令**:

- \`>>L\` \`>>M\` \`>>H\` \`>>X\` \`>>Y\` + 问题:只这一条用该推理深度;单独输入则设为默认(再输入一次取消)
- \`>>0\` … \`>>10\`:注入搜索结果前 N 篇(没有搜索词就用搜过、看过的)
- \`>>sw 名\`:换模型 · \`>>md 前缀\`:之后每打开一篇新文档,自动发送前缀 + 全文
- \`>>good [名]\`:把会话存成文件 · \`>>文字\`:记住一个 prompt · \`>>rm 文字\`:删掉它

**手势**:选中原文双击 Ctrl+C 引用 · Ctrl+悬停 固定文档(固定的就是上文) · \`##pin 词\` 只在固定的文档里搜 · Ctrl J 清空话题 · 按住 Ctrl 折叠回复

别的话我只会学舌。`
const human = q => { let s = q.split('\n')[0].trim().replace(/[?？!！。.,，\s]+$/, '').slice(0, 60)     // the dumb echo: 你能听懂吗 → 能听懂! · 请整理文档 → 我在整理文档!
  if (/^(请|麻烦|帮我|帮忙|给我)/.test(s)) s = '我在' + s.replace(/^(请你?|麻烦你?|帮我|帮忙|给我)/, '')
  else if (/[吗嘛么呢]$/.test(s)) s = s.replace(/[吗嘛么呢]$/, '').replace(/^你/, '').replace(/(.)不\1/, '$1').replace('有没有', '有')
  else s = s.replace(/[你我]/g, c => c === '你' ? '我' : '你')
  return s + '!' }
const DICT = [
  [/^(你好|hi|hello)/i, () => HELLO],
  [/总结|概括|tldr|summar/i, (q, L) => `这篇文章的要点(mock):\n\n1. 开头先交代背景 [[L${lineNo(L, 0)}-L${lineNo(L, 2)}]]\n2. 中段展开论证 [[L${lineNo(L, Math.floor(L.length / 2))}-L${lineNo(L, Math.floor(L.length / 2) + 2)}]]\n3. 结尾收束 [[L${lineNo(L, L.length - 3)}-L${lineNo(L, L.length - 1)}]]\n\n点击上面的行号范围,左栏会滚动并高亮对应原文。`],
  [/翻译|translate/i, () => 'Translation (mock): *the quick brown fox jumps over the lazy dog.*'],
  [/代码|code/i, () => '```js\nconst answer = 42 // mock\nconsole.log(answer)\n```\n\n这是一段字典里的代码。'],
  [/慢|slow/i, () => Array.from({ length: 6 }, (_, i) => `第 ${i + 1} 段(慢):这一段在随机的时间点一次性出现,整条回复大约 5 秒吐完。`).join('\n\n'), 'slow'],
  [/长|long/i, () => Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 段:这是一段较长的 mock 输出,用来试 Ctrl 折叠动画和双击复制全文。`).join('\n\n')],
  [/上文|context|注入/i, (q, L, ctx) => ctx.length ? `当前上下文里有 ${ctx.length} 篇额外文档:\n\n${ctx.map(c => '- ' + c).join('\n')}` : '没有额外注入的文档。试试输入 `>>2` 回车,再提问。'],
]
const reasoningOf = (req, effort) => { if (!effort) return ''
  const r = body(req).reasoning; return `${effort}: ${r.max_tokens ? 'thinking budget ' + r.max_tokens + ' tokens (Gemini)' : 'reasoning effort ' + r.effort}\n` }

const sleep = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('aborted', 'AbortError')) }) })

const LS = (ns || lsKey) + 'session'                          // one live session per docs root: its messages name docs by "分类/文"

// A session on disk is markdown: a user turn is ">> one line", or ">>" + lines + "---" when it spans several; everything else is the assistant.
// "<!-- injected: [...] -->" on top remembers which documents were injected as context; "<!-- doc: 分类/文 -->" marks the document that was open from there on.
export const toMd = t => { let doc = ''
  return (t.injected?.length ? `<!-- injected: ${JSON.stringify(t.injected)} -->\n\n` : '') + t.msgs.map(x => {
    const mark = x.doc && x.doc !== doc ? `<!-- doc: ${doc = x.doc} -->\n\n` : ''
    return mark + (x.role === 'user' ? (x.text.includes('\n') ? `>>\n${x.text}\n---` : `>> ${x.text}`) : x.text.trim()) }).join('\n\n') + '\n' }
export const fromMd = md => {
  const t = { msgs: [], injected: [] }, lines = md.split('\n'); let cur = null, multi = false, doc = ''
  const flush = () => { if (cur?.text.trim()) t.msgs.push({ ...cur, text: cur.text.trim() }); cur = null }
  for (const l of lines) {
    const inj = !t.msgs.length && !cur && /^<!-- injected: (.*) -->$/.exec(l); if (inj) { try { t.injected = JSON.parse(inj[1]) } catch {} continue }
    if (multi) { if (l === '---') { multi = false; flush() } else cur.text += l + '\n'; continue }
    const at = /^<!-- doc: (.*) -->$/.exec(l); if (at) { flush(); doc = at[1]; continue }
    if (l === '>>') { flush(); cur = { role: 'user', text: '', doc }; multi = true }
    else if (l.startsWith('>> ')) { flush(); cur = { role: 'user', text: l.slice(3), doc }; flush() }
    else { if (cur?.role !== 'assistant') { flush(); cur = { role: 'assistant', text: '', doc } } cur.text += l + '\n' } }
  flush(); return t }

// ---- tools, pi style: read / write / edit / ls. Paths are relative to mdRoot and at most 分类/文.md deep (chat.js runs them through sh) ----
export const TOOLS = [
  { name: 'read', description: 'Read a document. path: 分类/文.md', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'write', description: 'Create or overwrite a document (overwriting an existing one: the reader approves first; pinned documents are read-only). One document per call. path: 分类/文.md — the category must exist: make a work folder with mkdir first. Every change is listed for the reader, who can undo it.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'edit', description: 'Replace one exact occurrence of oldText with newText in a document (the reader approves first; pinned documents are read-only).', parameters: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path', 'oldText', 'newText'] } },
  { name: 'grep', description: 'Full-text search over all documents. Plain words must all appear; "# words" searches titles only; "##分类 words" searches inside one category.', parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] } },
  { name: 'viewer', description: 'Open documents in the reader\'s viewer, for a spot check: the first becomes the left pane, and all (up to 5) replace the reader\'s recent-history entries. paths: ["分类/文.md", …]', parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } } }, required: ['paths'] } },
  { name: 'mkdir', description: 'Make a work folder for new documents, e.g. a translation or a distillation of a category. path: "/name" — one level only, and name must be prefix.分类 (en.PNP, zh.PNP, short.PNP) or tmp.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'finish-dirs', description: 'Finish work folders (the reader approves first): each prefix.分类 is moved out of the current docs root into a root of its own (en.PNP → <root>-en/PNP/, with an index.json), tmp is deleted. This cannot be undone.', parameters: { type: 'object', properties: { dirs: { type: 'array', items: { type: 'string' } } }, required: ['dirs'] } },
  { name: 'ls', description: 'List a folder: "" = categories, "分类/" = documents. A trailing / marks a folder.', parameters: { type: 'object', properties: { path: { type: 'string' } } } }]

// mock scripts: [pattern, steps]. A step gets the tool results so far (strings) and returns calls [[name, args]…] or the final text.
const first = r => r.split('\n').find(x => x.endsWith('/')) ?? ''
const titleOf = d => d.split('/').pop()
const lead = r => r.split('\n').map(x => x.trim()).filter(x => x && !/^#id:/.test(x)).slice(0, 6)
const SCRIPTS = [
  [/蒸馏|distill/i, [(r, d) => [['mkdir', { path: '/short.' + d.split('/')[0] }]], (r, d) => [['read', { path: d + '.md' }]], (r, d) => [['write', { path: `short.${d.split('/')[0]}/${titleOf(d)}.md`, content: `# ${titleOf(d)} · 蒸馏\n\n> mock:取原文前几句当要点\n\n${lead(r[1]).map(x => '- ' + x.replace(/^[#>*\-\s]+/, '').slice(0, 60)).join('\n')}\n` }]], r => `蒸馏好了(mock),放进了工作文件夹 short.分类:\n\n- ${r.at(-1)}\n\n满意后说「完成」把它们整理成独立的 mdRoot;右上角的变更里可以查看、撤回。`]],
  [/全文翻译|翻译全文|译成/, [(r, d) => [['mkdir', { path: '/en.' + d.split('/')[0] }]], (r, d) => [['read', { path: d + '.md' }]], (r, d) => [['write', { path: `en.${d.split('/')[0]}/${titleOf(d)}.md`, content: `# ${titleOf(d)} (translated, mock)\n\n${lead(r[1]).map(x => '(en) ' + x.slice(0, 60)).join('\n\n')}\n` }]], r => `翻译好了(mock):\n\n- ${r.at(-1)}\n\n满意后说「完成」。`]],
  [/^\s*(完成|整理|finish)/i, [() => [['ls', { path: '' }]], r => { const dirs = r[0].split('\n').map(x => x.replace(/\/$/, '')).filter(x => WORK.test(x)); return dirs.length ? [['finish-dirs', { dirs }]] : '没有 prefix.分类 / tmp 工作文件夹可整理(mock)。' }, r => `整理好了(mock):\n\n\`\`\`\n${r.at(-1)}\n\`\`\``]],
  [/改写|润色|\brewrite\b/i, [(r, d) => [['read', { path: d + '.md' }]], (r, d) => { const l = r[0].split('\n').find(x => x.trim()) ?? ''; return [['edit', { path: d + '.md', oldText: l, newText: l + ' ✎' }]] }, r => `改写结果(mock): ${r.at(-1)}`]],
  [/搜索|查找|\bgrep\b/i, [() => [['grep', { pattern: '#math' }]], r => `搜索 \`#math\`(mock):\n\n\`\`\`\n${r[0]}\n\`\`\``]],
  [/打开|\bviewer\b/i, [() => [['grep', { pattern: 'forif' }]], r => [['viewer', { paths: r[0].split('\n').map(x => /^(.*?\.md)/.exec(x)?.[1]).filter(Boolean).slice(0, 3) }]], r => `已打开(mock): ${r.at(-1)}`]],
  [/列出|\bls\b|\blist\b/i, [() => [['ls', { path: '' }]], r => [['ls', { path: first(r[0]) }]], r => `目录(mock):\n\n${r.map(x => '```\n' + x + '\n```').join('\n\n')}`]],
  [/读取|\bread\b/i, [(r, d) => [['read', { path: d + '.md' }]], r => `读到了 ${r[0].length} 个字符(mock)。开头:\n\n> ${r[0].replace(/\s+/g, ' ').slice(0, 80)}`]],
  [/写入|\bwrite\b|新建|创建/i, [() => [['write', { path: '草稿/笔记一.md', content: '# 笔记一\n\n这是 mock 写入的第一份文档。\n' }], ['write', { path: '草稿/笔记二.md', content: '# 笔记二\n\n这是 mock 写入的第二份文档。\n' }]], r => `处理了 ${r.length} 个文件(mock):\n\n${r.map(x => '- ' + x).join('\n')}`]],
  [/编辑|\bedit\b/i, [() => [['read', { path: '草稿/笔记一.md' }]], () => [['edit', { path: '草稿/笔记一.md', oldText: 'mock', newText: '已编辑的' }]], r => `编辑结果(mock): ${r.at(-1)}`]]]
const call = (name, args) => ({ id: 'call_' + Math.random().toString(36).slice(2, 8), name, args })
const strOf = x => typeof x.content === 'string' ? x.content : ''

export const api = {
  models: MODELS,
  body,
  async init() { const token = await kv.get('token'), dir = await kv.get('dir')
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? '' : '', folder: dir?.name ?? '', mdRoot: await kv.get('mdroot') ?? '' } },
  async setup(token) { token = token.trim(); await kv.set('token', token || null)
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? 'unknown' : '' } },
  pickFolder: () => sh.pick(),                                          // → folder name
  async docDirs() { return (await sh.ls('').catch(() => [])).filter(x => /^doc.*\/$/.test(x)) },   // the doc* folders inside it: candidates for mdRoot
  setMdRoot: name => kv.set('mdroot', name || null),
  ensure: () => sh.ensure(),                                            // needs a user gesture: call from Enter

  // the real thing: OpenAI-compatible /chat/completions, streamed (SSE). Yields the same as the mock: text deltas, then the tool calls.
  async *live({ model, messages, effort, signal }, url, token) {
    const wire = messages.map(x => x.role === 'toolResult' ? { role: 'tool', tool_call_id: x.toolCallId, content: x.content.map(c => c.text).join('') }
      : x.toolCalls?.length ? { role: 'assistant', content: x.content || null, tool_calls: x.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })) } : x)
    if (/^sk-magpie-/.test(token.trim())) model = 'auto/' + model.split('/').pop()     // Magpie names its models auto/<name>
    const res = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token.trim() },
      body: JSON.stringify({ ...body({ model, messages: wire, effort }), tools: TOOLS.map(t => ({ type: 'function', function: t })) }) })
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text().catch(() => '')).slice(0, 300))
    const dec = new TextDecoder(), calls = []; let buf = ''
    for await (const chunk of res.body) { buf += dec.decode(chunk, { stream: true })
      const lines = buf.split('\n'); buf = lines.pop()
      for (const l of lines) { if (!l.startsWith('data:')) continue                        // ": PROCESSING" keep-alives and blank lines
        const data = l.slice(5).trim(); if (!data || data === '[DONE]') continue
        let j; try { j = JSON.parse(data) } catch { continue }
        if (j.error) throw new Error(j.error.message ?? JSON.stringify(j.error))
        const d = j.choices?.[0]?.delta; if (!d) continue
        const r = d.reasoning_content ?? d.reasoning; if (r) yield { think: r }          // thinking tokens (openrouter: reasoning, others: reasoning_content)
        if (d.content) yield d.content
        for (const t of d.tool_calls ?? []) { const c = calls[t.index ?? 0] ??= { id: '', name: '', raw: '' }
          if (t.id) c.id = t.id; if (t.function?.name) c.name += t.function.name; if (t.function?.arguments) c.raw += t.function.arguments } } }
    for (const c of calls) { let args = {}; try { args = JSON.parse(c.raw || '{}') } catch {} yield { id: c.id || 'call_' + Math.random().toString(36).slice(2, 8), name: c.name, args } } },

  // async-iterate the reply text. messages: [{role, content}] (system messages carry the hashline-numbered documents)
  async *complete(req) {                                               // yields text deltas (strings), thinking deltas ({think}) and tool calls ({id, name, args})
    const token = (await kv.get('token')) ?? '', p = detect(token)
    if (p && p[1] !== 'mock') return yield* this.live(req, p[2], token)
    if (!p && token.trim()) throw new Error('unknown token: sk-or-… (OpenRouter), sk-payg-/sk-subs-… (ZenMux) or mock')
    const { model, messages, effort, signal } = req
    const lastUser = messages.findLastIndex(x => x.role === 'user'), q = strOf(messages[lastUser] ?? { content: '' })
    const results = messages.slice(lastUser + 1).filter(x => x.role === 'toolResult').map(x => x.content[0].text)
    const doc = messages.find(x => strOf(x).startsWith('# DOC '))?.content ?? ''
    const L = [...doc.matchAll(/^(\d+)\| (.*)$/gm)].filter(x => x[2].trim()).map(x => ({ n: +x[1], t: x[2] }))
    const ctx = messages.filter(x => strOf(x).startsWith('# CONTEXT ')).map(x => x.content.slice(10, x.content.indexOf('\n')))
    const anchors = [...q.matchAll(/\[\[L\d+(?:-L?\d+)?\]\]/g)].map(x => x[0])
    const only = messages.some(x => strOf(x).startsWith('# ANCHOR'))
    const script = !anchors.length && SCRIPTS.find(([re]) => re.test(q))?.[1]
    if (script) {                                                         // tool-calling scripts: step by step, one round per model call
      await sleep(250, signal); let used = 0
      for (const st of script) { const o = st(results, doc.slice(6, doc.indexOf('\n')))
        if (typeof o == 'string') { for (let i = 0; i < o.length; i += 4) { yield o.slice(i, i + 4); await sleep(18, signal) } return }
        if (results.length - used >= o.length) { used += o.length; continue }
        if (!used) yield '好的,我来处理。(mock)\n'
        for (const [n, a] of o) yield call(n, a)
        return } }
    let slow = false, out = ''
    const think = reasoningOf({ model, messages: [], effort }, effort)
    if (think) for (const w of think.match(/.{1,12}/gs)) { yield { think: w }; await sleep(40, signal) }      // the reasoning stream (own deltas, not part of the text)
    if (only && anchors.length) out += `这是对所选原文的解读(mock):它在讲上面引用的这一段。\n\n${anchors.at(-1)}`
    else if (anchors.length) out += `你引用了原文的 ${anchors.join('、')}。(mock)这一段的大意是:先提出观点,再给例子。\n\n${anchors.at(-1)}`
    else { const hit = DICT.find(([re]) => re.test(q)); slow = hit?.[2] === 'slow'; out += hit ? hit[1](q, L, ctx) : `${human(q)}\n\n(mock · 说「你好」看我会什么 · 文章开头 [[L${lineNo(L, 0)}-L${lineNo(L, 1)}]])` }
    await sleep(250, signal)
    if (slow) {                                          // 【慢】: paragraph by paragraph, random gaps adding up to ~5 s
      const ps = out.split('\n\n'), w = ps.map(() => .2 + Math.random()), sum = w.reduce((a, b) => a + b)
      for (const [i, p] of ps.entries()) { await sleep(5000 * w[i] / sum, signal); yield p + (i < ps.length - 1 ? '\n\n' : '') }
      return }
    for (let i = 0; i < out.length; i += 4) { yield out.slice(i, i + 4); await sleep(18, signal) } },

  // >>good: the session becomes a markdown file in the folder (chat/<path>.md). Until then it only lives in this page (and the autosave below)
  async save(path, t) { await sh.set('chat/' + path + '.md', toMd(t)) },
  async find(doc) {                                                     // the newest saved session about a document: chat/分类/文.md, or the highest 文-N.md
    const i = doc.indexOf('/'), cat = doc.slice(0, i), re = new RegExp('^' + doc.slice(i + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:-(\\d+))?\\.md$')
    const best = (await sh.ls('chat/' + cat, false)).map(n => [n, re.exec(n)]).filter(x => x[1]).sort((a, b) => (+(b[1][1] || 1)) - (+(a[1][1] || 1)))[0]; if (!best) return null
    const path = cat + '/' + best[0].slice(0, -3), r = await sh.read('chat/' + path + '.md'); return r.text == null ? null : { path, ...fromMd(r.text) } },
  exists: async path => (await sh.read('chat/' + path + '.md')).text != null,
  // the live session survives a reload in localStorage; it is not a file and nothing else reads it
  keep(t) { try { t ? localStorage[LS] = JSON.stringify({ md: toMd(t), good: t.good || '' }) : localStorage.removeItem(LS) } catch {} },
  restore() { try { const j = JSON.parse(localStorage[LS]); return { ...fromMd(j.md), good: j.good } } catch { return null } },
}
