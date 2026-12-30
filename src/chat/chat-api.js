// The one seam between the chat UI (chat.js) and the outside world: models, token, folder, the agent loop, topic storage.
// The loop is pi's (vendor/pi.mjs, loaded on the first reply: tools/vendor-pi.mjs builds it): model → tool calls → results → model…, streamed.
// The token's provider (openrouter / zenmux / magpie) is called through pi's OpenAI-compatible /chat/completions; the token "mock" answers
// from the test kit's canned replies instead (mock.js: the same events, so the same loop runs it).

import { sh, kv, chatSources, defaultChat } from '../io/sh.js'
import { inf, reader, readTextLabel } from '../kit.js'

export const
  va‍rs = 'fn'
// an assistant message with nothing in it yet (the shape pi's loop and its providers use): chat.js files the saved turns under it, the mock streams into it
, blank = (model, content = [], more) => ({ role: 'assistant', content, api: 'openai-completions', provider: '', model, stopReason: 'stop', timestamp: Date.now(),
  usage: { ...ZERO, totalTokens: 0, cost: { ...ZERO, total: 0 } }, ...more })

// Gemini 3+ rejects a replayed functionCall that has no thought signature, and Magpie neither returns the signatures nor takes them back (checked: extra_content, function / tool_call thought_signature
// and reasoning_details are all ignored → HTTP 400). So for Gemini the earlier tool rounds go out as plain text: the call as "[tool call name] {args}", its results as one user message. A turn that
// still carries OpenRouter's reasoning_details is left alone. Edits the request in place.
, gemini3 = pl => { if (!/gemini/i.test(pl.model)) return
  const out = [], names = new Map(), merged = new Set(), str = c => typeof c == 'string' ? c : JSON.stringify(c)
  for (const x of pl.messages) {
    if (x.role === 'assistant' && x.tool_calls?.length && !x.reasoning_details?.length) {
      for (const c of x.tool_calls) names.set(c.id, c.function.name)
      out.push({ role: 'assistant', content: [x.content, ...x.tool_calls.map(c => `[tool call ${c.function.name}] ${c.function.arguments}`)].filter(Boolean).join('\n') }) }
    else if (x.role === 'tool' && names.has(x.tool_call_id)) { const t = `[tool result ${names.get(x.tool_call_id)}] ${str(x.content)}`, last = out.at(-1)
      if (merged.has(last)) last.content += '\n' + t; else { const u = { role: 'user', content: t }; merged.add(u); out.push(u) } }
    else out.push(x) }
  pl.messages = out }

// ---- tool calls, pi style. A call and its result live inside the assistant text as one-line-JSON fences, so a saved session stays plain markdown:
//   ~~~tool\n{"id","name","args","sig"?}\n~~~   ~~~result\n{"id","name","isError","text"}\n~~~
// One model turn writes all its calls first, then their results (tool1 tool2 result1 result2), so a tool after a result starts the next turn.
, fence = (kind, json) => `~~~${kind}\n${JSON.stringify(json)}\n~~~\n\n`

, parts = src => { const out = []; let last = 0
  for (const x of src.matchAll(inf.FENCE)) { if (x.index > last) out.push({ text: src.slice(last, x.index) })
    let json; try { json = JSON.parse(x[2]) } catch { json = {} } out.push({ kind: x[1], json }); last = x.index + x[0].length }
  if (last < src.length) out.push({ text: src.slice(last) }); return out }

// A session on disk is markdown: a user turn is ">> one line", or ">>" + lines + "---" when it spans several; everything else is the assistant.
// "<!-- injected: [...] -->" on top remembers which documents were injected as context; "<!-- doc: 分类/文 -->" marks the document that was open from there on.
, toMd = t => { let doc = ''
  return (t.injected?.length ? `<!-- injected: ${JSON.stringify(t.injected)} -->\n\n` : '') + t.msgs.map(x => {
    const mark = x.doc && x.doc !== doc ? `<!-- doc: ${doc = x.doc} -->\n\n` : ''
    return mark + (x.role === 'user' ? (x.text.includes('\n') ? `>>\n${x.text}\n---` : `>> ${x.text}`) : x.text.trim()) }).join('\n\n') + '\n' }

, fromMd = md => {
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

const
  va‍‍rs = 'fn'
// the provider from the key's prefix (inf.PROVIDERS)
, detect = tok => inf.PROVIDERS.find(([re]) => re.test(tok.trim()))

, modelOf = ([, provider, baseUrl], id, effort) => ({ id: provider === 'magpie' ? 'auto/' + id.split('/').pop() : id, name: id,   // Magpie names its models auto/<name>
  api: 'openai-completions', provider, baseUrl, reasoning: true, thinkingLevelMap: { off: null, xhigh: effort === 'max' ? 'max' : 'xhigh' },
  input: ['text'], cost: ZERO, contextWindow: 0, maxTokens: 0,                // maxTokens 0: no max_tokens field, as before
  compat: { thinkingFormat: 'openrouter', supportsStore: false, supportsDeveloperRole: false } })   // gateways: nested reasoning, a plain system role

, levelOf = effort => effort && (effort === 'max' ? 'xhigh' : effort)

// site null: the folder only. A host that answers a missing file with its HTML page has no topic there.
, topicText = async (dir, site, path) => { const file = path + '.md'
  // Cache Storage still serves hits; after a logo click, revalidate the browser's HTTP copy on a miss.
  const text = (await sh.read(dir + file, false)).text ?? (site == null ? null : await sh.site(site + file, { cache: 'no-cache' }))
  return text != null && /^\s*<(?:!doctype|html)/i.test(text) ? null : text }

// The first missing number ends the list and is also the filename for the next save. Saves before numbering went A, A-2, A-3: a missing -1 alone does not end it.
, scanTopics = async (dir, site, doc, visit) => { let free = ''
  for (let n = 1; n <= MAX_TOPICS; n++) {
    const path = `${doc}-${n}`, text = await topicText(dir, site, path)
    if (text == null) { free ||= path; if (n > 1) return free; continue }
    visit?.(path, text) }
  return free || `${doc}-${MAX_TOPICS + 1}` }

, readTopic = (text, dir, site, doc, path) => {
  if (text == null) return null
  const file = dir + path + '.md', marked = /^([^\r\n]+)\r?\n<!-- chat -->\r?\n/.exec(text), legacy = path === doc && !marked
  // The marker disambiguates titles that look like turns; also accept numbered files with a plain title above the transcript.
  const head = marked ?? (path !== doc && !/^(?:>>(?: |\r?\n)|<!-- )/.test(text) && /^([^\r\n]+)\r?\n(?:\r?\n)*(?=>>[ \r\n]|<!-- (?:doc|injected): )/.exec(text))
  const t = fromMd((head ? text.slice(head[0].length) : text).replace(/\r\n/g, '\n'))
  if (!t.msgs.length || path !== doc && t.msgs[0].doc && t.msgs[0].doc !== doc) return null   // A's -1 may be the article A-1's own topic
  for (const x of t.msgs) x.doc ||= doc
  return { ...t, dir, site, doc, path, file, legacy, source: dir !== defaultChat || legacy ? file : '', title: head?.[1] || t.msgs[0].text.split('\n', 1)[0],
    duration: readTextLabel(t.msgs.map(x => x.role === 'assistant' ? x.text.replace(inf.FENCE, '') : x.text).join('\n')) } }

, numberedTopics = async (dir, site, doc) => { const rows = []
  await scanTopics(dir, site, doc, (path, text) => { const row = readTopic(text, dir, site, doc, path); if (row) rows.push(row) })
  return rows }

// What the model sees of the earlier tool rounds (a round = an assistant message with calls + their results). Only a copy is changed — the transcript and the saved session keep everything.
// The newest KEEP rounds stay whole; the older ones are shrunk in steps of STEP rounds (the request prefix then changes only every STEP rounds, which keeps the provider's prompt cache).
// Shrunk: what a read returned, what a write / edit sent, long grep results, long errors; the model can call read again. ls / mkdir / viewer / finish-dirs are short and stay; reasoning and its signatures are never touched.
, compact = messages => { const C = inf.COMPACT, rounds = []
  messages.forEach((x, i) => { if (x.role === 'assistant' && Array.isArray(x.content) && x.content.some(b => b.type === 'toolCall')) rounds.push(i) })
  const cut = Math.max(0, Math.floor((rounds.length - C.KEEP) / C.STEP) * C.STEP); if (!cut) return messages
  const until = rounds[cut], calls = new Map(), failed = new Set(), body = x => x.content.map(c => c.text ?? '').join('')
  for (const x of messages) { if (x.role === 'assistant' && Array.isArray(x.content)) for (const b of x.content) if (b.type === 'toolCall') calls.set(b.id, b);
    if (x.role === 'toolResult' && x.isError) failed.add(x.toolCallId) }
  const shrink = (b, a = b.arguments ?? {}) => {
    if (b.name === 'write' && !failed.has(b.id) && String(a.content ?? '').length > C.WRITE) return { ...b, arguments: { ...a, content: `[omitted: wrote ${a.content.length} chars to ${a.path}]` } }
    if (b.name === 'edit' && !failed.has(b.id) && String(a.oldText ?? '').length + String(a.newText ?? '').length > C.EDIT) return { ...b, arguments: { ...a, oldText: `[omitted: ${String(a.oldText ?? '').length} chars]`, newText: `[omitted: ${String(a.newText ?? '').length} chars]` } }
    return b }
  const reword = (x, text) => ({ ...x, content: [{ type: 'text', text }] })
  return messages.map((x, i) => { if (i >= until) return x
    if (x.role === 'assistant' && Array.isArray(x.content)) return x.content.some(b => b.type === 'toolCall') ? { ...x, content: x.content.map(b => b.type === 'toolCall' ? shrink(b) : b) } : x
    if (x.role !== 'toolResult') return x
    const t = body(x), lines = t.split('\n')
    if (x.isError) return t.length > C.ERROR ? reword(x, t.slice(0, C.ERROR) + '…') : x
    if (x.toolName === 'read' && t.length > C.READ) return reword(x, `[omitted earlier read of ${calls.get(x.toolCallId)?.arguments?.path}: ${t.length} chars, ${lines.length} lines; call read again if needed]`)
    if (x.toolName === 'grep' && t.length > C.GREP) return reword(x, lines.slice(0, C.GREP_LINES).join('\n') + `\n[omitted ${lines.length - C.GREP_LINES} lines from earlier grep]`)
    return x }) }

const
  va‍‍‍rs = 'init-table'
// pi's model object for a model id. One request shape for every model: `reasoning: {effort}` only when an effort is asked for (OpenRouter maps it to each
// vendor's own knob, Gemini's thinking budget included), else no reasoning field at all (the model's default). pi's levels stop at xhigh: >>Y sends "max" on that level.
, ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
, MAX_TOPICS = 99

const
  va‍‍‍‍rs = 'init'
, pi = (() => { let p; return () => p ??= import('../../vendor/pi.mjs') })()

export const
  va‍‍‍‍‍rs = 'init-table'
, api = {
  models: inf.MODELS,
  async init() { const token = await kv.get('token'), dir = await kv.get('dir')
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? '' : '', folder: dir?.name ?? '', mdRoot: await kv.get('mdroot') ?? '' } },
  async setup(token) { token = token.trim(); await kv.set('token', token || null)
    return { ready: !!token, provider: token ? detect(token)?.[1] ?? 'unknown' : '' } },
  pickFolder: () => sh.pick(),                                          // → folder name
  async docDirs() { const dirs = (await sh.ls('').catch(() => [])).filter(x => x.endsWith('/') && x[0] !== '.')       // the folders inside it that hold an index.json (or the open root): candidates for mdRoot, whatever they are called
    const has = await Promise.all(dirs.map(d => d === reader.root || sh.ls(d).then(l => l.includes('index.json'), () => false)))
    return dirs.filter((_, i) => has[i]) },
  setMdRoot: name => kv.set('mdroot', name || null),
  ensure: () => sh.ensure(),                                            // needs a user gesture: call from Enter

  // One reply: pi's agent loop over `messages` (pi's Message[], ending in a user message or tool results) until the model answers in text, or `stop()` says so.
  // compact() above is what the model gets to see of the earlier rounds each turn (a copy: the loop's own messages stay whole)
  // on(event): pi's AgentEvents (message_update / message_end / tool_execution_end …). tools: pi AgentTools (chat-run.js runs them). A model error ends as an
  // assistant message with stopReason "error"; an abort as "aborted".
  async run({ system, messages, tools, model, effort, signal, on, stop }) {
    const token = ((await kv.get('token')) ?? '').trim(), p = detect(token)
    if (!p) throw new Error(token ? 'unknown token: sk-or-… (OpenRouter), sk-payg-/sk-subs-… (ZenMux), sk-magpie-… (Magpie) or mock' : 'no token (right-click TLDR)')
    const { runAgentLoopContinue, streamSimpleOpenAICompletions, createAssistantMessageEventStream } = await pi()
    await runAgentLoopContinue({ systemPrompt: system, messages, tools },
      { model: modelOf(p, model, effort), apiKey: token, reasoning: levelOf(effort), effort, maxRetries: inf.RETRIES,     // retries: 429 / 5xx / network, before anything streamed
        onPayload: gemini3, convertToLlm: x => x, toolExecution: 'parallel', shouldStopAfterTurn: stop, transformContext: async msgs => compact(msgs) },                         // read-only tools run in parallel; write tools set executionMode:'sequential'
      on, signal, p[1] === 'mock' ? (await import('./mock.js')).mockStream(createAssistantMessageEventStream) : streamSimpleOpenAICompletions) },

  // The recent topics (the 8 most recently left sessions, newest first): one list per docs root in IndexedDB. Not files; >>good makes a file.
  recents: async () => (await kv.get('sessions:' + reader.root)) ?? [],
  setRecents: list => kv.set('sessions:' + reader.root, list),
  async save(doc, path, title, md) {
    if (!path) { const { site } = chatSources(reader.root)
      path = await topicText(defaultChat, site, doc) == null ? doc : await scanTopics(defaultChat, site, doc) }
    await sh.set(defaultChat + path + '.md', `${title}\n<!-- chat -->\n\n${md}`)
    return path },
  async open({ dir, site, doc, path }) { return readTopic(await topicText(dir, site, path), dir, site, doc, path) },
  async find(doc) {
    const { site, alternate: extra } = chatSources(reader.root), extraSite = extra === site ? null : extra   // ?mdChat= the site's chat/: only its folder overlay is extra
    const [first, normal, extraFirst, alternate] = await Promise.all([
      api.open({ dir: defaultChat, site, doc, path: doc }), numberedTopics(defaultChat, site, doc),
      extra && api.open({ dir: extra, site: extraSite, doc, path: doc }), extra ? numberedTopics(extra, extraSite, doc) : []])
    if (extraFirst) alternate.unshift(extraFirst)
    if (first && (!extraFirst || !first.legacy)) alternate.unshift(first)
    return alternate.concat(normal) },
  // the live session survives a reload, in IndexedDB (localStorage's 5 MB filled up silently; an old localStorage copy moves over once). Not a file; nothing else reads it.
  // keep → true when it was stored for real
  keep: t => { localStorage.removeItem(inf.ls); return kv.set(inf.ls, t ? { md: toMd(t), good: t.good, source: t.source, title: t.title } : null) },
  async restore() { let j = await kv.get(inf.ls)
    if (j == null) { try { j = JSON.parse(localStorage[inf.ls]) } catch {}; if (j && await kv.set(inf.ls, j)) localStorage.removeItem(inf.ls) }
    try { return j && { ...fromMd(j.md), good: j.good, source: j.source, title: j.title } } catch { return null } },
}
