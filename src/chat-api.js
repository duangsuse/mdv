// The one seam between the chat UI (chat.js) and the outside world: models, token, folder, the agent loop, topic storage.
// The loop is pi's (vendor/pi.mjs, loaded on the first reply: tools/vendor-pi.mjs builds it): model → tool calls → results → model…, streamed.
// The token's provider (openrouter / zenmux / magpie) is called through pi's OpenAI-compatible /chat/completions; the token "mock" answers
// from a small dictionary of canned replies instead (mockStream: the same events, so the same loop runs it).

import { sh, kv } from './sh.js'
import { reader, WORK, ns, lsKey } from './kit.js'

export const MODELS = [                     // the preset list `>>sw` picks from (short = what you type); the reader's own additions / removals live in chat.js (`>>sw id`, `>>rm sw name`)
  { id: 'google/gemini-4-neon', short: 'neon' },
  { id: 'openai/gpt-6-astra', short: 'astra' },
  { id: 'anthropic/claude-haiku-5-5', short: 'haiku' },
  { id: 'deepseek/deepseek-v4.1-flash', short: 'dpsc' }]
export const EFFORTS = { L: 'low', M: 'medium', H: 'high', X: 'xhigh', Y: 'max' }   // >>L/M/H/X/Y

// provider from the key prefix: [pattern, name, base URL]
const PROVIDERS = [[/^sk-or-/, 'openrouter', 'https://openrouter.ai/api/v1'],
  [/^sk-(payg|subs)-/, 'zenmux', 'https://zenmux.ai/api/v1'],
  [/^sk-magpie-/, 'magpie', 'http://127.0.0.1:3425/v1'],   // Magpie on this machine (its gateway key)
  [/^mock$/i, 'mock', '']]   // "mock": canned replies (the setup dialog's "Try mock mode")
const detect = tok => PROVIDERS.find(([re]) => re.test(tok.trim()))

// pi's model object for a model id. One request shape for every model: `reasoning: {effort}` only when an effort is asked for (OpenRouter maps it to each
// vendor's own knob, Gemini's thinking budget included), else no reasoning field at all (the model's default). pi's levels stop at xhigh: >>Y sends "max" on that level.
const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const modelOf = ([, provider, baseUrl], id, effort) => ({ id: provider === 'magpie' ? 'auto/' + id.split('/').pop() : id, name: id,   // Magpie names its models auto/<name>
  api: 'openai-completions', provider, baseUrl, reasoning: true, thinkingLevelMap: { off: null, xhigh: effort === 'max' ? 'max' : 'xhigh' },
  input: ['text'], cost: ZERO, contextWindow: 0, maxTokens: 0,                // maxTokens 0: no max_tokens field, as before
  compat: { thinkingFormat: 'openrouter', supportsStore: false, supportsDeveloperRole: false } })   // gateways: nested reasoning, a plain system role
const levelOf = effort => effort && (effort === 'max' ? 'xhigh' : effort)
const pi = (() => { let p; return () => p ??= import('../vendor/pi.mjs') })()

// ---- mock replies: [pattern, reply(text of last user message, lines of the open doc)] ----
const lineNo = (lines, k) => lines[Math.min(lines.length - 1, k)]?.n ?? 1
const HELLO = `你好!我是 **mock** 模型,回复来自一本小字典。

**直接回答的关键词**:\`总结\`、\`翻译\`、\`代码\`、\`慢\`(约 5 秒吐完)、\`长\`、\`上文\`(看注入了哪些文档)

**会调用工具的**:\`蒸馏\`、\`全文翻译\`、\`完成\`(整理工作文件夹)、\`改写\`、\`搜索\`、\`打开\`、\`列出\`、\`读取\`、\`写入\`、\`编辑\`

**\`>>\` 命令**:

- \`>>L\` \`>>M\` \`>>H\` \`>>X\` \`>>Y\` + 问题:只这一条用该推理深度;单独输入则设为默认(再输入一次取消)
- \`>>0\` … \`>>10\`:注入搜索结果前 N 篇(没有搜索词就用搜过、看过的)
- \`>>sw 名\`:换模型(没见过的 id 会被记住,像 \`>>文字\` 一样) · \`>>md 前缀\`:之后每打开一篇新文档,自动发送前缀 + 全文
- \`>>good [名]\`:把会话存成文件(带名字的进文集的 all 分类) · \`>>文字\`:记住一个 prompt · \`>>rm 文字\` / \`>>rm sw 名\`:删掉它(预置的模型也行)

**手势**:选中原文双击 Ctrl+C 引用 · Ctrl+悬停 固定文档(固定的就是上文) · \`##pin 词\` 只在固定的文档里搜 · Ctrl J 存档当前话题并新开(左上角切回,最近 8 个) · 按住 Ctrl 折叠回复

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
const reasoningOf = effort => effort ? `reasoning: ${JSON.stringify({ effort })}\n` : ''         // what a real request would carry

const sleep = (ms, signal) => new Promise((ok, no) => { const stop = () => { clearTimeout(t); no(new DOMException('aborted', 'AbortError')) }, t = setTimeout(ok, ms)
  signal?.aborted ? stop() : signal?.addEventListener('abort', stop, { once: true }) })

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
  { name: 'ls', description: 'List categories ("") or documents in a category ("分类/").', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'grep', description: 'Search documents. Syntax: words (all match title/body), "# words" (titles only), "##分类 words" (in category), "##pin words" (pinned), "##xref words" (quoted docs), "##" (list categories).', parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] } },
  { name: 'read', description: 'Read a document (分类/文.md).', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'viewer', description: 'Open up to 5 documents (["分类/文.md", …]) in the reader (first in left pane, rest in recent bar).', parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } } }, required: ['paths'] } },
  { name: 'write', description: 'Write one document (分类/文.md). Category must exist (use mkdir for work folders). Pinned docs are read-only; overwriting existing docs requires reader approval.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'edit', description: 'Replace one unique exact occurrence of oldText with newText in a document (分类/文.md). Pinned docs are read-only; requires reader approval.', parameters: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path', 'oldText', 'newText'] } },
  { name: 'mkdir', description: 'Create a top-level work folder ("/name"): prefix.分类 (e.g. en.PNP, short.PNP → new doc root on finish), my.目录 (→ 目录 in this root), or tmp (scratch).', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'finish-dirs', description: 'Finalize work folders (irreversible, requires reader approval): moves prefix.分类 to <root>-prefix/分类/, renames my.目录 to 目录/, deletes tmp.', parameters: { type: 'object', properties: { dirs: { type: 'array', items: { type: 'string' } } }, required: ['dirs'] } }]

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
  [/写入|\bwrite\b|新建|创建/i, [() => [['mkdir', { path: '/my.草稿' }]], () => [['write', { path: 'my.草稿/笔记一.md', content: '# 笔记一\n\n这是 mock 写入的第一份文档。\n' }], ['write', { path: 'my.草稿/笔记二.md', content: '# 笔记二\n\n这是 mock 写入的第二份文档。\n' }]], r => `处理了 ${r.length - 1} 个文件(mock),在工作文件夹 my.草稿 里(说「完成」它就成为分类「草稿」):\n\n${r.slice(1).map(x => '- ' + x).join('\n')}`]],
  [/编辑|\bedit\b/i, [() => [['read', { path: 'my.草稿/笔记一.md' }]], () => [['edit', { path: 'my.草稿/笔记一.md', oldText: 'mock', newText: '已编辑的' }]], r => `编辑结果(mock): ${r.at(-1)}`]]]
const call = (name, args) => ({ id: 'call_' + Math.random().toString(36).slice(2, 8), name, args })
const strOf = x => typeof x.content === 'string' ? x.content : x.content?.map?.(c => c.text ?? '').join('') ?? ''

// The mock model: async-iterates text deltas (strings), thinking deltas ({think}) and tool calls ({id, name, args}) for pi's context.
// The system prompt carries the documents as sections: "# DOC 分类/文" (hashline-numbered), "# CONTEXT 分类/文"…, "# ANCHOR".
async function* mockReply({ systemPrompt: sys = '', messages, tools = [] }, { effort, signal }) {
  const lastUser = messages.findLastIndex(x => x.role === 'user'), q = strOf(messages[lastUser] ?? { content: '' })
  const results = messages.slice(lastUser + 1).filter(x => x.role === 'toolResult').map(x => strOf(x))
  const parts = sys.split(/\n\n(?=# (?:DOC|CONTEXT|ANCHOR)\b)/), doc = parts.find(x => x.startsWith('# DOC ')) ?? ''
  const L = [...doc.matchAll(/^(\d+)\| (.*)$/gm)].filter(x => x[2].trim()).map(x => ({ n: +x[1], t: x[2] }))
  const ctx = parts.filter(x => x.startsWith('# CONTEXT ')).map(x => x.slice(10, x.indexOf('\n')))
  const anchors = [...q.matchAll(/\[\[L\d+(?:-L?\d+)?\]\]/g)].map(x => x[0])
  const only = parts.some(x => x.startsWith('# ANCHOR')), allowed = new Set(tools.map(t => t.name))
  const script = !anchors.length && SCRIPTS.find(([re]) => re.test(q))?.[1]
  const type = async function* (s) { for (let i = 0; i < s.length; i += 4) { yield s.slice(i, i + 4); await sleep(18, signal) } }
  if (script) {                                                         // tool-calling scripts: step by step, one round per model call
    await sleep(250, signal); let used = 0
    for (const st of script) { const o = st(results, doc.slice(6, doc.indexOf('\n')))
      if (typeof o == 'string') return yield* type(o)
      if (results.length - used >= o.length) { used += o.length; continue }
      if (o.some(([n]) => !allowed.has(n))) return yield* type('这个演示要写文件,但现在是只读模式:先在设置里打开本地文集文件夹(mock)。')
      if (!used) yield '好的,我来处理。(mock)\n'
      for (const [n, a] of o) yield call(n, a)
      return } }
  let slow = false, out = ''
  const think = reasoningOf(effort)
  if (think) for (const w of think.match(/.{1,12}/gs)) { yield { think: w }; await sleep(40, signal) }      // the reasoning stream (own deltas, not part of the text)
  if (only && anchors.length) out += `这是对所选原文的解读(mock):它在讲上面引用的这一段。\n\n${anchors.at(-1)}`
  else if (anchors.length) out += `你引用了原文的 ${anchors.join('、')}。(mock)这一段的大意是:先提出观点,再给例子。\n\n${anchors.at(-1)}`
  else { const hit = DICT.find(([re]) => re.test(q)); slow = hit?.[2] === 'slow'; out += hit ? hit[1](q, L, ctx) : `${human(q)}\n\n(mock · 说「你好」看我会什么 · 文章开头 [[L${lineNo(L, 0)}-L${lineNo(L, 1)}]])` }
  await sleep(250, signal)
  if (slow) {                                          // 【慢】: paragraph by paragraph, random gaps adding up to ~5 s
    const ps = out.split('\n\n'), w = ps.map(() => .2 + Math.random()), sum = w.reduce((a, b) => a + b)
    for (const [i, p] of ps.entries()) { await sleep(5000 * w[i] / sum, signal); yield p + (i < ps.length - 1 ? '\n\n' : '') }
    return }
  yield* type(out) }
// mockReply as a pi stream function: the same AssistantMessageEvents a real provider streams (start, text/thinking deltas, tool calls, done | error)
const mockStream = make => (model, context, options) => { const s = make(), at = () => out.content.length - 1
  const out = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, stopReason: 'stop', timestamp: Date.now(),
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { ...ZERO, total: 0 } } }
  let blk = null
  const close = () => { if (blk) s.push({ type: blk.type + '_end', contentIndex: out.content.indexOf(blk), content: blk.text ?? blk.thinking, partial: out }); blk = null }
  const open = type => { if (blk?.type !== type) { close(); out.content.push(blk = type === 'text' ? { type, text: '' } : { type, thinking: '' }); s.push({ type: type + '_start', contentIndex: at(), partial: out }) } return blk }
  ;(async () => { s.push({ type: 'start', partial: out })
    try {
      for await (const d of mockReply(context, options)) {
        if (typeof d == 'string') { open('text').text += d; s.push({ type: 'text_delta', contentIndex: at(), delta: d, partial: out }) }
        else if (d.think != null) { open('thinking').thinking += d.think; s.push({ type: 'thinking_delta', contentIndex: at(), delta: d.think, partial: out }) }
        else { close(); const toolCall = { type: 'toolCall', id: d.id, name: d.name, arguments: d.args }; out.content.push(toolCall)
          s.push({ type: 'toolcall_start', contentIndex: at(), partial: out }); s.push({ type: 'toolcall_end', contentIndex: at(), toolCall, partial: out }) } }
      close(); out.stopReason = out.content.some(c => c.type === 'toolCall') ? 'toolUse' : 'stop'; s.push({ type: 'done', reason: out.stopReason, message: out }) }
    catch (e) { close(); out.stopReason = e.name === 'AbortError' ? 'aborted' : 'error'; out.errorMessage = e.message; s.push({ type: 'error', reason: out.stopReason, error: out }) } })()
  return s }

export const api = {
  models: MODELS,
  async init() { const token = await kv.get('token'), dir = await kv.get('dir')
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? '' : '', folder: dir?.name ?? '', mdRoot: await kv.get('mdroot') ?? '' } },
  async setup(token) { token = token.trim(); await kv.set('token', token || null)
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? 'unknown' : '' } },
  pickFolder: () => sh.pick(),                                          // → folder name
  async docDirs() { return (await sh.ls('').catch(() => [])).filter(x => /^doc.*\/$/.test(x)) },   // the doc* folders inside it: candidates for mdRoot
  setMdRoot: name => kv.set('mdroot', name || null),
  ensure: () => sh.ensure(),                                            // needs a user gesture: call from Enter

  // One reply: pi's agent loop over `messages` (pi's Message[], ending in a user message or tool results) until the model answers in text, or `stop()` says so.
  // on(event): pi's AgentEvents (message_update / message_end / tool_execution_end …). tools: pi AgentTools (chat.js runs them). A model error ends as an
  // assistant message with stopReason "error"; an abort as "aborted".
  async run({ system, messages, tools, model, effort, signal, on, stop }) {
    const token = ((await kv.get('token')) ?? '').trim(), p = detect(token)
    if (!p) throw new Error(token ? 'unknown token: sk-or-… (OpenRouter), sk-payg-/sk-subs-… (ZenMux), sk-magpie-… (Magpie) or mock' : 'no token (right-click TLDR)')
    const { runAgentLoopContinue, streamSimpleOpenAICompletions, createAssistantMessageEventStream } = await pi()
    await runAgentLoopContinue({ systemPrompt: system, messages, tools },
      { model: modelOf(p, model, effort), apiKey: token, reasoning: levelOf(effort), effort, maxRetries: 2,     // retries: 429 / 5xx / network, before anything streamed
        convertToLlm: x => x, toolExecution: 'sequential', shouldStopAfterTurn: stop },                         // one tool at a time: approvals come one by one
      on, signal, p[1] === 'mock' ? mockStream(createAssistantMessageEventStream) : streamSimpleOpenAICompletions) },

  // The recent topics (the 8 most recently left sessions, newest first): one list per docs root in IndexedDB, each {md, good, at, title, n, snip}. Not files; >>good makes a file.
  recents: async () => (await kv.get('sessions:' + reader.root)) ?? [],
  setRecents: list => kv.set('sessions:' + reader.root, list),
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
