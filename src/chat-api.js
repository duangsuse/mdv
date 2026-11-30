// The one seam between the chat UI (chat.js) and the outside world: models, token, folder, the agent loop, topic storage.
// The loop is pi's (vendor/pi.mjs, loaded on the first reply: tools/vendor-pi.mjs builds it): model → tool calls → results → model…, streamed.
// The token's provider (openrouter / zenmux / magpie) is called through pi's OpenAI-compatible /chat/completions; the token "mock" answers
// from the test kit's canned replies instead (mock.js: the same events, so the same loop runs it).

import { sh, kv } from './sh.js'
import { inf, reader } from './kit.js'


// the provider from the key's prefix (inf.PROVIDERS)
const detect = tok => inf.PROVIDERS.find(([re]) => re.test(tok.trim()))

// pi's model object for a model id. One request shape for every model: `reasoning: {effort}` only when an effort is asked for (OpenRouter maps it to each
// vendor's own knob, Gemini's thinking budget included), else no reasoning field at all (the model's default). pi's levels stop at xhigh: >>Y sends "max" on that level.
const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const modelOf = ([, provider, baseUrl], id, effort) => ({ id: provider === 'magpie' ? 'auto/' + id.split('/').pop() : id, name: id,   // Magpie names its models auto/<name>
  api: 'openai-completions', provider, baseUrl, reasoning: true, thinkingLevelMap: { off: null, xhigh: effort === 'max' ? 'max' : 'xhigh' },
  input: ['text'], cost: ZERO, contextWindow: 0, maxTokens: 0,                // maxTokens 0: no max_tokens field, as before
  compat: { thinkingFormat: 'openrouter', supportsStore: false, supportsDeveloperRole: false } })   // gateways: nested reasoning, a plain system role
const levelOf = effort => effort && (effort === 'max' ? 'xhigh' : effort)
const pi = (() => { let p; return () => p ??= import('../vendor/pi.mjs') })()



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
  { name: 'read', description: `Read a document (分类/文.md). At most ${inf.MAX_READ} chars per call: a longer one is cut at a line and says where to continue; offset (first line, from 1) and limit (max lines) read a part.`, parameters: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'integer' }, limit: { type: 'integer' } }, required: ['path'] } },
  { name: 'viewer', description: 'Open up to 5 documents (["分类/文.md", …]) in the reader (first in left pane, rest in recent bar).', parameters: { type: 'object', properties: { paths: { type: 'array', items: { type: 'string' } } }, required: ['paths'] } },
  { name: 'write', description: 'Write one document (分类/文.md). Category must exist (use mkdir for work folders). Pinned docs are read-only; overwriting an existing doc, or writing outside the work folders (prefix.分类, my.目录, tmp), requires reader approval.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'edit', description: 'Replace one unique exact occurrence of oldText with newText in a document (分类/文.md). Pinned docs are read-only; requires reader approval.', parameters: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path', 'oldText', 'newText'] } },
  { name: 'mkdir', description: 'Create a top-level work folder ("/name"): prefix.分类 (e.g. en.PNP, short.PNP → new doc root on finish), my.目录 (→ 目录 in this root), or tmp (scratch).', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'finish-dirs', description: 'Finalize work folders (irreversible, requires reader approval): moves prefix.分类 to <root>-prefix/分类/, renames my.目录 to 目录/, deletes tmp.', parameters: { type: 'object', properties: { dirs: { type: 'array', items: { type: 'string' } } }, required: ['dirs'] } }]


export const api = {
  models: inf.MODELS,
  async init() { const token = await kv.get('token'), dir = await kv.get('dir')
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? '' : '', folder: dir?.name ?? '', mdRoot: await kv.get('mdroot') ?? '' } },
  async setup(token) { token = token.trim(); await kv.set('token', token || null)
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? 'unknown' : '' } },
  pickFolder: () => sh.pick(),                                          // → folder name
  async docDirs() { return (await sh.ls('').catch(() => [])).filter(x => /^doc.*\/$/.test(x)) },   // the doc* folders inside it: candidates for mdRoot
  setMdRoot: name => kv.set('mdroot', name || null),
  ensure: () => sh.ensure(),                                            // needs a user gesture: call from Enter

  // One reply: pi's agent loop over `messages` (pi's Message[], ending in a user message or tool results) until the model answers in text, or `stop()` says so.
  // transform(messages) → messages: what the model gets to see this turn (a copy: the loop's own messages stay whole)
  // on(event): pi's AgentEvents (message_update / message_end / tool_execution_end …). tools: pi AgentTools (chat.js runs them). A model error ends as an
  // assistant message with stopReason "error"; an abort as "aborted".
  async run({ system, messages, tools, model, effort, signal, on, stop, transform }) {
    const token = ((await kv.get('token')) ?? '').trim(), p = detect(token)
    if (!p) throw new Error(token ? 'unknown token: sk-or-… (OpenRouter), sk-payg-/sk-subs-… (ZenMux), sk-magpie-… (Magpie) or mock' : 'no token (right-click TLDR)')
    const { runAgentLoopContinue, streamSimpleOpenAICompletions, createAssistantMessageEventStream } = await pi()
    await runAgentLoopContinue({ systemPrompt: system, messages, tools },
      { model: modelOf(p, model, effort), apiKey: token, reasoning: levelOf(effort), effort, maxRetries: inf.RETRIES,     // retries: 429 / 5xx / network, before anything streamed
        convertToLlm: x => x, toolExecution: 'sequential', shouldStopAfterTurn: stop, transformContext: transform && (async msgs => transform(msgs)) },                         // one tool at a time: approvals come one by one
      on, signal, p[1] === 'mock' ? (await import('./mock.js')).mockStream(createAssistantMessageEventStream) : streamSimpleOpenAICompletions) },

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
  // the live session survives a reload, in IndexedDB (localStorage's 5 MB filled up silently; an old localStorage copy moves over once). Not a file; nothing else reads it.
  // keep → true when it was stored for real
  keep: t => { localStorage.removeItem(inf.ls); return kv.set(inf.ls, t ? { md: toMd(t), good: t.good || '' } : null) },
  async restore() { let j = await kv.get(inf.ls)
    if (j == null) { try { j = JSON.parse(localStorage[inf.ls]) } catch {}; if (j && await kv.set(inf.ls, j)) localStorage.removeItem(inf.ls) }
    try { return j && { ...fromMd(j.md), good: j.good } } catch { return null } },
}
