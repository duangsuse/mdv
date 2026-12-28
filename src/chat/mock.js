// The mock model — the test kit. Token "mock" (setup dialog: "用 mock 试试") answers from a dictionary of canned replies and scripted tool rounds instead of a provider,
// as the same AssistantMessageEvents pi's loop gets from a real one, so the real loop, tools and files run unchanged. Loaded on the first mock reply (chat-api.js).
// test/index.html drives it black-box: only the chat's send / done events and sh.js. Add a canned reply or a script here, a case there.
import { WORK } from '../util.js'
import { blank } from './chat-api.js'

export const
  va‍rs = 'fn'
// mockReply as a pi stream function: the same AssistantMessageEvents a real provider streams (start, text/thinking deltas, tool calls, done | error)
, mockStream = make => (model, context, options) => { const s = make(), out = blank(model.id, [], { provider: model.provider }), at = () => out.content.length - 1
  const push = (type, more) => s.push({ type, partial: out, ...more }), part = (type, more) => push(type, { contentIndex: at(), ...more })
  let blk = null
  const close = () => { if (blk) push(blk.type + '_end', { contentIndex: out.content.indexOf(blk), content: blk.text ?? blk.thinking }); blk = null }
  const open = type => { if (blk?.type !== type) { close()
      out.content.push(blk = type === 'text' ? { type, text: '' } : { type, thinking: '' })
      part(type + '_start') }
    return blk }
  ;(async () => { push('start')
    try {
      for await (const d of mockReply(context, options)) {
        if (typeof d == 'string') { open('text').text += d; part('text_delta', { delta: d }) }
        else if (d.think != null) { open('thinking').thinking += d.think; part('thinking_delta', { delta: d.think }) }
        else { close(); const toolCall = { type: 'toolCall', id: d.id, name: d.name, arguments: d.args }; out.content.push(toolCall)
          part('toolcall_start'); part('toolcall_end', { toolCall }) } }
      close(); out.stopReason = out.content.some(c => c.type === 'toolCall') ? 'toolUse' : 'stop'; push('done', { reason: out.stopReason, message: out }) }
    catch (e) { close()
      out.stopReason = e.name === 'AbortError' ? 'aborted' : 'error'
      out.errorMessage = e.message
      push('error', { reason: out.stopReason, error: out }) } })()
  return s }

const
  va‍‍rs = 'fn'
// ---- mock replies: [pattern, reply(text of last user message, lines of the open doc)] ----
, lineNo = (lines, k) => lines[Math.min(lines.length - 1, k)]?.n ?? 1

, human = q => { let s = q.split('\n')[0].trim().replace(/[?？!！。.,，\s]+$/, '').slice(0, 60)     // the dumb echo: 你能听懂吗 → 能听懂! · 请整理文档 → 我在整理文档!
  if (/^(请|麻烦|帮我|帮忙|给我)/.test(s)) s = '我在' + s.replace(/^(请你?|麻烦你?|帮我|帮忙|给我)/, '')
  else if (/[吗嘛么呢]$/.test(s)) s = s.replace(/[吗嘛么呢]$/, '').replace(/^你/, '').replace(/(.)不\1/, '$1').replace('有没有', '有')
  else s = s.replace(/[你我]/g, c => c === '你' ? '我' : '你')
  return s + '!' }

, reasoningOf = effort => effort ? `reasoning: ${JSON.stringify({ effort })}\n` : ''   // what a real request would carry

, sleep = (ms, signal) => new Promise((ok, no) => { const stop = () => { clearTimeout(t); no(new DOMException('aborted', 'AbortError')) }, t = setTimeout(ok, ms)
  signal?.aborted ? stop() : signal?.addEventListener('abort', stop, { once: true }) })

// mock scripts: [pattern, steps]. A step gets the tool results so far (strings) and returns calls [[name, args]…] or the final text.
, first = r => r.split('\n').find(x => x.endsWith('/')) ?? ''
, titleOf = d => d.split('/').pop()
, lead = r => r.split('\n').map(x => x.trim()).filter(x => x && !/^#id:/.test(x)).slice(0, 6)
, call = (name, args) => ({ id: 'call_' + Math.random().toString(36).slice(2, 8), name, args })
, strOf = x => typeof x.content === 'string' ? x.content : x.content?.map?.(c => c.text ?? '').join('') ?? ''

const
  va‍‍‍rs = 'init-table'
, HELLO = `你好!我是 **mock** 模型,回复来自一本小字典。

**直接回答的关键词**:\`总结\`、\`翻译\`、\`代码\`、\`慢\`(约 5 秒吐完)、\`长\`、\`上文\`(看注入了哪些文档)

**会调用工具的**:\`蒸馏\`、\`全文翻译\`、\`完成\`(整理工作文件夹)、\`改写\`、\`搜索\`、\`打开\`、\`列出\`、\`读取\`、\`写入\`、\`编辑\`

**\`>>\` 命令**:

- \`>>L\` \`>>M\` \`>>H\` \`>>X\` \`>>Y\` + 问题:只这一条用该推理深度;单独输入则设为默认(再输入一次取消)
- \`>>0\` … \`>>10\`:注入搜索结果前 N 篇(没有搜索词就用搜过、看过的)
- \`>>sw 名\`:换模型(没见过的 id 会被记住,像 \`>>文字\` 一样) · \`>>md 前缀\`:之后每打开一篇新文档,自动发送该提示词(基于当前上文)
- \`>>good [标题]\`:把会话存成文章.md、文章-1.md……,标题写在第一行 · \`>>文字\`:记住一个 prompt · \`>>rm 文字\` / \`>>rm sw 名\`:删掉它(预置的模型也行)
- \`>>shift\`:折叠回复,再用一次复制自己的消息并展开 · \`>>unfold\`:显示折叠的命令提示,直到 Ctrl+J

**手势**:选中原文双击 Ctrl+C 引用 · Ctrl+悬停 固定文档(固定的就是上文) · \`##pin 词\` 只在固定的文档里搜 · Ctrl J 存档当前话题并新开(左上角切回,最近 8 个) · 指针停在对话上按住 Shift 折叠回复

别的话我只会学舌。`

, DICT = [
  [/^试读 [\w-]+$/, q => `先看 [:行内问题 ${q.slice(3)}]。\n\n${'这里是用来留出阅读距离的正文。\n\n'.repeat(20)}[:接着问]`],
  [/^(你好|hi|hello)/i, () => HELLO],
  [/总结|概括|tldr|summar/i, (q, L) => `这篇文章的要点(mock):\n\n1. 开头先交代背景 [[L${lineNo(L, 0)}-L${lineNo(L, 2)}]]\n2. 中段展开论证 [[L${lineNo(L, Math.floor(L.length / 2))}-L${lineNo(L, Math.floor(L.length / 2) + 2)}]]\n3. 结尾收束 [[L${lineNo(L, L.length - 3)}-L${lineNo(L, L.length - 1)}]]\n\n点击上面的行号范围,左栏会滚动并高亮对应原文。`],
  [/翻译|translate/i, () => 'Translation (mock): *the quick brown fox jumps over the lazy dog.*'],
  [/代码|code/i, () => '```js\nconst answer = 42 // mock\nconsole.log(answer)\n```\n\n这是一段字典里的代码。'],
  [/慢|slow/i, () => Array.from({ length: 6 }, (_, i) => `第 ${i + 1} 段(慢):这一段在随机的时间点一次性出现,整条回复大约 5 秒吐完。`).join('\n\n'), 'slow'],
  [/长|long/i, () => Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 段:这是一段较长的 mock 输出,用来试 Shift 折叠动画和双击复制全文。`).join('\n\n')],
  [/展开|nut/i, (q, L) => `[^梯度]: 损失函数下降最快的方向。\n[^噪声]: 随机、不可预测的扰动。\n\n先说结论 [[L${lineNo(L, 0)}-L${lineNo(L, 2)}]]:这里有个术语 [:梯度] 和一个 [:噪声],打字时也该能点开;还有一个没有注解的 [:熵],它带着 ❓。\n\n${Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 段:边打字边悬停行号胶囊、点开术语,都不该闪烁,也不该被下一帧收回 [[L${lineNo(L, i + 2)}-L${lineNo(L, i + 3)}]]。`).join('\n\n')}`],
  [/上文|context|注入/i, (q, L, ctx) => ctx.length ? `当前上下文里有 ${ctx.length} 篇额外文档:\n\n${ctx.map(c => '- ' + c).join('\n')}` : '没有额外注入的文档。试试输入 `>>2` 回车,再提问。'],
]

, SCRIPTS = [
  [/^词表释义$/, [() => [['set-nutwords', { terms: ['梯度=损失函数变化最快的方向。', '噪声=词表的噪声定义。'] }]], () => '已标注术语(mock)。']],
  [/^清空词表$/, [() => [['set-nutwords', { clear: true }]], () => '已清空词表(mock)。']],
  [/蒸馏|distill/i, [(r, d) => [['mkdir', { path: '/short.' + d.split('/')[0] }]], (r, d) => [['read', { path: d + '.md' }]], (r, d) => [['write', { path: `short.${d.split('/')[0]}/${titleOf(d)}.md`, content: `# ${titleOf(d)} · 蒸馏\n\n> mock:取原文前几句当要点\n\n${lead(r[1]).map(x => '- ' + x.replace(/^[#>*\-\s]+/, '').slice(0, 60)).join('\n')}\n` }]], r => `蒸馏好了(mock),放进了工作文件夹 short.分类:\n\n- ${r.at(-1)}\n\n满意后说「完成」把它们整理成独立的 mdRoot;右上角的变更里可以查看、撤回。`]],
  [/全文翻译|翻译全文|译成/, [(r, d) => [['mkdir', { path: '/en.' + d.split('/')[0] }]], (r, d) => [['read', { path: d + '.md' }]], (r, d) => [['write', { path: `en.${d.split('/')[0]}/${titleOf(d)}.md`, content: `# ${titleOf(d)} (translated, mock)\n\n${lead(r[1]).map(x => '(en) ' + x.slice(0, 60)).join('\n\n')}\n` }]], r => `翻译好了(mock):\n\n- ${r.at(-1)}\n\n满意后说「完成」。`]],
  [/^\s*(完成|整理|finish)/i, [() => [['ls', { path: '' }]], r => { const dirs = r[0].split('\n').map(x => x.replace(/\/$/, '')).filter(x => WORK.test(x))
    return dirs.length ? [['finish-dirs', { dirs }]] : '没有 prefix.分类 / tmp 工作文件夹可整理(mock)。' }, r => `整理好了(mock):\n\n\`\`\`\n${r.at(-1)}\n\`\`\``]],
  [/改写|润色|\brewrite\b/i, [(r, d) => [['read', { path: d + '.md' }]], (r, d) => { const l = r[0].split('\n').find(x => x.trim()) ?? ''
    return [['edit', { path: d + '.md', oldText: l, newText: l + ' ✎' }]] }, r => `改写结果(mock): ${r.at(-1)}`]],
  [/行搜索/, [() => [['grep', { pattern: 'FORIF', ignoreCase: true, path: 'PNP', context: 1 }]], r => `行搜索(mock):\n\n\`\`\`\n${r[0]}\n\`\`\``]],
  [/暂存/, [() => [['write', { path: 'tmp/草稿/第一步.md', content: '暂存的草稿\n' }]], r => `暂存(mock): ${r[0]}`]],
  [/搜索|查找|\bgrep\b/i, [() => [['grep', { pattern: '#math' }]], r => `搜索 \`#math\`(mock):\n\n\`\`\`\n${r[0]}\n\`\`\``]],
  [/打开|\bviewer\b/i, [() => [['grep', { pattern: 'forif' }]], r => [['viewer', { paths: r[0].split('\n').map(x => /^(.*?\.md)/.exec(x)?.[1]).filter(Boolean).slice(0, 3) }]], r => `已打开(mock): ${r.at(-1)}`]],
  [/列出|\bls\b|\blist\b/i, [() => [['ls', { path: '' }]], r => [['ls', { path: first(r[0]) }]], r => `目录(mock):\n\n${r.map(x => '```\n' + x + '\n```').join('\n\n')}`]],
  [/读取|\bread\b/i, [(r, d) => [['read', { path: d + '.md' }]], r => `读到了 ${r[0].length} 个字符(mock)。开头:\n\n> ${r[0].replace(/\s+/g, ' ').slice(0, 80)}`]],
  [/写入|\bwrite\b|新建|创建/i, [() => [['mkdir', { path: '/my.草稿' }]], () => [['write', { path: 'my.草稿/笔记一.md', content: '# 笔记一\n\n这是 mock 写入的第一份文档。\n' }], ['write', { path: 'my.草稿/笔记二.md', content: '# 笔记二\n\n这是 mock 写入的第二份文档。\n' }]], r => `处理了 ${r.length - 1} 个文件(mock),在工作文件夹 my.草稿 里(说「完成」它就成为分类「草稿」):\n\n${r.slice(1).map(x => '- ' + x).join('\n')}`]],
  [/批量编辑/, [() => [['edit', { path: 'my.草稿/笔记一.md', oldText: '一', newText: '1' }], ['edit', { path: 'my.草稿/笔记二.md', oldText: '二', newText: '2' }]], r => `批量编辑(mock): ${r.join(', ')}`]],
  [/行号编辑/, [() => [['edit', { path: 'my.草稿/重复.md', oldText: '<details>', newText: '#q:23884\n\n<details>', line: 1 }]], r => `行号编辑(mock): ${r.at(-1)}`]],
  [/非法操作/, [() => [['mkdir', { path: '/prefix.PNP' }], ['ls', { path: '不存在/' }]], r => `非法操作(mock): ${r.join(' | ')}`]],
  [/编辑|\bedit\b/i, [() => [['read', { path: 'my.草稿/笔记一.md' }]], () => [['edit', { path: 'my.草稿/笔记一.md', oldText: 'mock', newText: '已编辑的' }]], r => `编辑结果(mock): ${r.at(-1)}`]]]

// The mock model: async-iterates text deltas (strings), thinking deltas ({think}) and tool calls ({id, name, args}) for pi's context.
// The system prompt carries the documents as sections: "# DOC 分类/文" (hashline-numbered), "# OPEN 分类/文" (which of them is open on screen).
async function* mockReply({ systemPrompt: sys = '', messages, tools = [] }, { effort, signal }) {
  const lastUser = messages.findLastIndex(x => x.role === 'user'), q = strOf(messages[lastUser] ?? { content: '' })
  const results = messages.slice(lastUser + 1).filter(x => x.role === 'toolResult').map(x => strOf(x))
  const parts = sys.split(/\n\n(?=# (?:DOC|OPEN)\b)/), open = parts.find(x => x.startsWith('# OPEN '))?.slice(7), docs = parts.filter(x => x.startsWith('# DOC ')), doc = docs.find(x => x.startsWith('# DOC ' + open + '\n')) ?? ''
  const L = [...doc.matchAll(/^(\d+)\| (.*)$/gm)].filter(x => x[2].trim()).map(x => ({ n: +x[1], t: x[2] }))
  const ctx = docs.filter(x => x !== doc).map(x => x.slice(6, x.indexOf('\n')))
  const anchors = [...q.matchAll(/\[\[L\d+(?:-L?\d+)?\]\]/g)].map(x => x[0])
  const allowed = new Set(tools.map(t => t.name))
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
  if (anchors.length) out += `你引用了原文的 ${anchors.join('、')}。(mock)这一段的大意是:先提出观点,再给例子。\n\n${anchors.at(-1)}`
  else { const hit = DICT.find(([re]) => re.test(q))
    slow = hit?.[2] === 'slow'
    out += hit ? hit[1](q, L, ctx) : `${human(q)}\n\n(mock · 说「你好」看我会什么 · 文章开头 [[L${lineNo(L, 0)}-L${lineNo(L, 1)}]])` }
  await sleep(250, signal)
  if (slow) {                                          // 【慢】: paragraph by paragraph, random gaps adding up to ~5 s
    const ps = out.split('\n\n'), w = ps.map(() => .2 + Math.random()), sum = w.reduce((a, b) => a + b)
    for (const [i, p] of ps.entries()) { await sleep(5000 * w[i] / sum, signal); yield p + (i < ps.length - 1 ? '\n\n' : '') }
    return }
  yield* type(out) }
