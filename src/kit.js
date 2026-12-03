// Reusable view pieces, and the seam between the reader and the chat. Data flows one way: views read `app` (store.js) / `chat`, events call their actions, Mithril redraws.
// Nothing here keeps app state; the only state is per-gesture (pinAt) or per-popup (the selected row), plus `slot` (what the chat tells the reader).
//
// 功能点索引（按文件里出现的顺序；括号里是导出名）
//   参数表      inf — 所有「定值」：聊天（轮数 / 重试 / 工具结果压缩 / read 上限 / 推理档位）、给模型的提示（SYS · SYS_EDIT · SYS_RO · NUT · ANCHOR）、字体、模型预设、
//               服务商识别、会话与变更账本的存储键、锚点吸附与配色，以及 timing（悬停 / 离开 / 长按 / 滚动保存 / 阅读速度等毫秒数）
//   阅读时长    readSecs / readLabel — 文档的预计阅读秒数，和抽屉行右侧的 `<2m` / `N′` 标签
//   原文 ↔ 页面  select / paneOf / scrollToRange · locate（搜索预览：滚到命中处并选中整行）· rangeFor（源码行号 → 页面 Range）·
//               spanOf / docOf（锚点链接 → 行号、文档）· linesOf（选中的文字 → 源码行号）
//   手势小件    scrollPreview（滚轮在标签 / 搜索框上时滚动预览栏）· flash（重放一次性 CSS 动画）
//   滚动区      bounce（弹性过冲）· scrollArea（所有滚动容器：弹性 + 位置记忆，首次布局稳定后才恢复）
//   遮罩        showVeil / unveil — 整屏 SVG，画出一条回复的锚点各指向正文的哪里（样式在 chat.css）
//   文档条目    docItem — 药丸 / 抽屉行 / 搜索命中共用的手势（悬停预览、Ctrl+悬停固定、点击替换左栏）和状态类（on · pv · pin · 阅读进度）
//   补全弹窗    menu — 搜索框下的补全菜单（聊天输入框用原生 <datalist>，安卓键盘会当成建议）
//   聊天接缝    Host / hostOf（聊天挂载点）· emit / on（阅读器 ↔ 聊天的事件）· slot（聊天告诉阅读器的状态）· chatDoc（聊天坐在哪篇文档旁）·
//               reader（聊天眼中的阅读器：当前文档、分类、固定、打开、搜索，并带上 docs.js 对文档集的改动）· ui（聊天用的 DOM 小工具合集）
//   其他        iconfont（图标字体，用到才加载）· Lightbox（图片灯箱，md.js 经 cfg.zoom 调用）
//   重新导出    T cx transition narrow coarse WORK ns lsKey stored MdView IcoChev — 让聊天只依赖 kit.js
import { app, cx, reEsc, posInt, T, transition, narrow, coarse, root, index, WORK, ns, lsKey, titleOf, catOf, emit, on, stored } from './store.js'
import { docs } from './io/docs.js'
import { MdView, IcoChev, unfoldAll, cfg } from './fmt/md.js'

// ---- inf: the parameters that hold still, in one place (UPPER_CASE = a constant · lower case = worked out from the reader's root) ----
export const inf = {
  // chat · how a reply is made
  ROUNDS: 60,                          // model turns in one reply: a whole category goes document by document
  RETRIES: 2,                            // requests retried before anything streamed (429 / 5xx / network)
  COMPACT: { KEEP: 2, STEP: 8, READ: 1200, WRITE: 800, EDIT: 1200, GREP: 1500, GREP_LINES: 5, ERROR: 2000 },   // chat-api.js compact(): what earlier tool rounds shrink to (chars) — the newest KEEP rounds stay whole, the rest are cut back every STEP rounds
  MAX_READ: 30000,                       // chars one `read` call returns (a longer document is cut at a line, with a note on where to go on)
  EFFORTS: { L: 'low', M: 'medium', H: 'high', X: 'xhigh', Y: 'max' },   // >>L/M/H/X/Y
  MOON: { low: '🌑', medium: '🌓', high: '🌔', xhigh: '🌝', max: '🔥' },   // reasoning effort, as shown
  // chat · what it says to the model
  SYS: `Reading and document-processing assistant. Reply in the reader's language.
Documents are 分类/文.md (wrap \`分类/文.md\` in inline code for a clickable link; filenames render as the page title, so omit H1 titles inside docs).
Context: "# DOC 分类/文" sections are complete line-numbered ("12| text") docs—do not re-read them, and strip "N| " when quoting or editing. "# OPEN 分类/文" is on screen; other "# DOC" sections are pinned/injected context.
Nutshell (inline expandable notes) — three jobs; the main text must stand alone and carry the core answer, never hide it in a note:
1. \`[:词]\` + \`[^词]: text\` at the end (cite ONLY as \`[:词]\`, never \`[^词]\`; single paragraph or 2-space indented continuation with NO blank lines): derivations, counter-examples, a short snippet, or the exact local meaning of a term. Unreferenced definitions stay hidden; notes may nest.
2. Bare \`[:具体问题]\` (no definition) = lazy follow-up (clicked → streamed AI note; unclicked → free). In explanatory replies with genuine branches, place 1–3 concrete hooks (\`[:为什么不能用贪心？]\`, \`[:举一个反例]\`); skip for short, routine, or editing replies, and never use empty labels (\`[:详情]\`, \`[:更多]\`).
3. \`[:词](分类/文.md#标题)\` or \`#L12-L18\` / \`#L12\` pulls from OTHER docs inline (no # = whole doc; use \`[[L12-L18]]\`, not Nutshell, for \`# OPEN\`; \`(#标题)\` = a heading in the doc or reply being written — never write \`(#L...)\` in a reply). Link only verified targets (\`grep "##sec 词"\` or line numbers from \`# DOC\` / \`read\`); never read docs just to link them.
Reading a collection that mechanically marks short terms (【词】, ⟦词⟧…)? Call \`set-nutwords-grep\` once (group 1 = term; cap length e.g. \`{1,12}\` so full sentences are not matched) to make every match a \`[:词]\` link.
Anchors (for # OPEN only): cite as [[L12-L18]] or [[L12]], bare (never in backticks, bold, or links). Follow ascending line order, placing 4–7 anchors across main sections by default (fewer for narrow questions).
Math: never use single dollars $x$. For inline variables/short math, use inline code with Unicode math (e.g. \`O(n²)\`, \`∠=±30°\`). For TeX formulas, put \`$$tex$$\` alone on ONE line (display), or use a \`\`\`katex fence for multi-line equations. Diagrams: \`\`\`mermaid.`,
  SYS_EDIT: `\nEditing: leave existing categories untouched unless asked (use edit for small fixes).
Line-1 tags: docs may start with #id:N, #q:N, #dt:YYYYMMDD; if line 1 is a block (<details, #, >, list, fence), put tags on a new line above it with a blank line after.
Batch work (translation, distillation…): mkdir a concrete work folder (/en.分类, /short.分类, /my.目录 — never literal "prefix."; scratch goes to tmp/… at any depth: no mkdir, never shown to the reader), ls the category, process one doc at a time (read → write, preserving #id:/#q: tags), viewer a few for spot-check, and call finish-dirs ONLY after confirmation.
Annotating ("伴读" notes, to a copy): mkdir /note.分类, write each doc with the author's wording untouched; only mark unfamiliar terms, allusions and prerequisites as \`[:词]\` with \`[^词]: …\` at the end, or link an existing section (\`grep "##sec 词"\`) instead of explaining it again.
Distilling (lossless): write only the skeleton and hang each cut argument or example on its key sentence. A \`/short.分类\` folder becomes a docs root of its own on \`finish-dirs\`, where \`分类/文.md\` refers to the skeleton itself — so keep cut text self-contained in \`[^…]:\` notes there (never cross-link the original); links to the original (\`[:原论证](原分类/原文.md#L15-L28)\`, lines from \`read\`) only work in a \`/my.目录\` folder of this same root.
Translating (\`/en.分类\`): keep prose tight; put cultural or domain-specific background in \`[:term]\` + \`[^term]: …\` instead of padding the text. Teaching pieces may leave 1–2 bare slots (\`[:给我一个类比]\`, \`[:换一种直觉解释]\`).
Cross-references (keep it fast): to link doc A → B (#id:N), add " #q:N" to A's line 1 (or prepend a tag line above a block) with edit (pass line:1 if line 1 repeats). Run 2–4 targeted greps, pick top candidates from snippets, read with limit=1 (do not full-read many docs), then edit; skip if B has no #id.`,
  SYS_RO: `\nRead-only: no local folder is open, so file editing is unavailable (reader can open one via >>set or right-clicking TLDR).`,
  NUT: '# NUT\nThe reader clicked ":词❓" in the quoted passage below (prev / current / next line; an optional reader hint follows). Answer strictly for this passage, in the reader\'s language, as one short self-contained markdown note (up to 120 words, single paragraph when possible; no headings, no preamble, no Nutshell links, no [[L...]] anchors): define a term as used here, or answer a question directly. Use read-only tools only if a lookup is needed.',
  ANCHOR: '# ANCHOR\nThe reader quoted a passage without a question. Explain it briefly and end with exactly one anchor [[Lx-Ly]] pointing back at it.',
  // reading fonts (picked in the settings dialog, set as --read in md.css): FONTS.EN = Latin faces shipped in vendor/fonts (@font-face in md.css) [family, what it is] · FONTS.CJK = Chinese faces loaded from a CDN on first pick [label, family, stylesheets]
  FONTS: { EN: [['Lexend', 'sans · easy reading'], ['Literata', 'serif'], ['Atkinson Hyperlegible Next', 'sans · high legibility'], ['Nunito', 'rounded sans']],
    CJK: [['思源宋体', 'Noto Serif SC', ['https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5/400.css', 'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5/700.css']],   // split by unicode-range: only the pieces a page uses are fetched
      ['霞鹜新致宋', 'LXGW Neo ZhiSong', ['https://cdn.jsdelivr.net/npm/lxgw-neo-zhisong-webfont@1.0.0/style.css']],                                                                // one 4.4 MB file, regular only (the service worker keeps it after the first load)
      ['霞鹜文楷', 'LXGW WenKai', ['https://cdn.bootcdn.net/ajax/libs/lxgw-wenkai-webfont/1.7.0/lxgwwenkai-regular.css', 'https://cdn.bootcdn.net/ajax/libs/lxgw-wenkai-webfont/1.7.0/lxgwwenkai-bold.css']]] },
  // chat · models and services
  MODELS: [                            // the presets `>>sw` picks from (short = what you type); the reader's own additions / removals live in chat.js (`>>sw id`, `>>rm sw name`)
    { id: 'google/gemini-4-neon', short: 'neon' },
    { id: 'openai/gpt-6-astra', short: 'astra' },
    { id: 'anthropic/claude-haiku-5.5', short: 'haiku' },
    { id: 'deepseek/deepseek-v4.1-flash', short: 'dpsc' }],
  PROVIDERS: [                         // by the key's prefix: [pattern, name, base URL]
    [/^sk-or-/, 'openrouter', 'https://openrouter.ai/api/v1'],
    [/^sk-(payg|subs)-/, 'zenmux', 'https://zenmux.ai/api/v1'],
    [/^sk-magpie-/, 'magpie', 'http://127.0.0.1:3425/v1'],   // Magpie on this machine (its gateway key)
    [/^mock$/i, 'mock', '']],                                // "mock": canned replies (the setup dialog's "Try mock mode")
  // chat · the transcript and the session
  FENCE: /~~~(tool|result)\n(.*)\n~~~/g,                    // ~~~tool / ~~~result blocks of a saved topic (>>good's file format)
  RECENT: 8,                                       // recent topics kept (newest first, the oldest drops off)
  ls: (ns || lsKey) + 'session',        // the live session in localStorage: one per docs root
  key: ns + 'changes',                  // the session's change ledger in kv: one per docs root (the default root keeps the old key)
  // chat · the log
  NEAR: 4,                                // anchors: how many lines from a click still count as near
  BLOCKS: 'p,li,h1,h2,h3,h4,h5,h6,pre,td,th,.q-body',   // the blocks a click is snapped to
  // reader
  PALETTE: ['var(--accent)', 'var(--yellow)', 'var(--magenta)', 'var(--green)', 'var(--red)', 'var(--cyan)'],   // the veil's link colours: the themes' own, so it reads on dark and light alike
  // time CSS 过渡时长绑定的数值(unveil 260、sizing 200、对话框退出 80),以及 flash 的 500 和 900
  timing: {
    FADE_MS: 280,                        // a pane's exit animation
    HOVER_MS: 170,                       // a pointer rests this long on a pill / row / hit before it previews
    LEAVE_MS: 450,                       // …and a preview it opened closes this long after the pointer left the item without entering the preview
    PEEK_MS: 100,                        // the pointer rests on the bar's empty end this long: the drawer pulls down
    LONG_PRESS_MS: 450,                  // touch / pen: a press this long on TLDR is the toggle
    SAVE_SCROLL_MS: 250,                 // a document's scroll position is stored this long after it stopped moving
    RETRY_MS: 3000,                      // a document that failed to load is asked for again on the draw after this (a really gone one: every RETRY_MS while it is open)
    TOPICS_CLOSE_MS: 250,                // chat: the recent-topics list closes this long after the pointer left it
    CLOCK_MS: 250,                       // chat: the reply clock ticks this often
    JUMP_MS: 450,                        // chat: an anchor in another document waits this long for it to open, then points
    ANCHOR_MS: 3500,                     // chat: the pointed-at passage stays highlighted this long
    READ_CJK_PER_MIN: 400, READ_WORDS_PER_MIN: 220, READ_MIN_SECS: 5 } }   // expected reading time: never under 5 s (a hover must not count as reading)

// Expected reading time of a loaded document, in seconds (0 until it is loaded) · and as the drawer's label
const secsMemo = new Map(), CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g
export const readSecs = k => { const t = docs.peek(k); if (!t) return 0
  let e = secsMemo.get(k)
  if (e?.src !== t) { const { READ_CJK_PER_MIN, READ_WORDS_PER_MIN, READ_MIN_SECS } = inf.timing, cjk = (t.match(CJK) || []).length, words = (t.replace(CJK, ' ').match(/[\p{L}\p{N}]+/gu) || []).length
    secsMemo.set(k, e = { src: t, secs: Math.max(READ_MIN_SECS, Math.round(cjk / READ_CJK_PER_MIN * 60 + words / READ_WORDS_PER_MIN * 60)) }) }
  return e.secs }
export const readLabel = k => { const s = readSecs(k); return s ? (s < 90 ? '<2m' : Math.round(s / 60) + '′') : '' }

export const select = r => { const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
export const paneOf = doc => [...document.querySelectorAll('.pane')].find(p => p.dataset.doc === doc)
// put a range at `frac` of its pane's height (the top, when it is taller than that)
export const scrollToRange = (pane, r, frac = .5) => { const at = r.getBoundingClientRect(), box = pane.getBoundingClientRect()
  pane.scrollTo({ top: pane.scrollTop + at.top - box.top - Math.max(0, box.height * frac - at.height / 2), behavior: 'smooth' }) }
function* texts(pane) { const w = document.createTreeWalker(pane.querySelector('.doc'), NodeFilter.SHOW_TEXT)
  for (let n; (n = w.nextNode());) yield n }   // a pane's text nodes, in order
// search preview: the first occurrence of `term` in the middle of its pane, its whole line selected
export const locate = (doc, term) => {
  const pane = paneOf(doc); if (!pane) return
  for (const n of texts(pane)) {
    const i = n.data.toLowerCase().indexOf(term.toLowerCase()); if (i < 0) continue
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length); scrollToRange(pane, r)
    select(r); const s = getSelection(); s.modify?.('move', 'backward', 'lineboundary'); s.modify?.('extend', 'forward', 'lineboundary')
    return } }
// Lines of a document's source ↔ its rendered text (the chat's anchors [[L12-L18]] and quotes): markdown syntax is stripped and whitespace ignored on both sides
const plain = l => l.replace(/<[^>]+>/g, '').replace(/^[\s#>*\-+\d.|]+/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim()
const norm = s => s.replace(/\s+/g, '').toLowerCase()
export const rangeFor = (doc, a, b) => {                           // source lines a..b → {r: the Range in the document's pane, pane}
  const pane = paneOf(doc), src = (docs.text(doc) || '').split('\n'); if (!pane) return
  const live = src.slice(a - 1, b).map(l => norm(plain(l))).filter(l => l.length > 1); if (!live.length) return
  const at = []; let buf = ''
  for (const n of texts(pane)) for (let i = 0; i < n.data.length; i++) if (!/\s/.test(n.data[i])) { buf += n.data[i].toLowerCase(); at.push([n, i]) }
  let s = -1; for (const l of live) if ((s = buf.indexOf(l.slice(0, 14))) >= 0) break; if (s < 0) return
  const tail = live.at(-1).slice(-14), t = buf.indexOf(tail, s), e = t >= 0 ? t + tail.length - 1 : s, r = document.createRange()
  r.setStart(...at[s]); r.setEnd(at[e][0], at[e][1] + 1); return { r, pane } }
export const spanOf = a => a.getAttribute('href').slice(8).split('-').map(Number)       // an anchor link "#anchor:12-18" → [12, 18]
export const docOf = a => a.closest('[data-doc]')?.dataset.doc                       // …and the document its message was about
export const linesOf = (doc, sel) => {                             // selected text → [first, last] source lines
  const src = (docs.text(doc) || '').split('\n').map(plain), want = sel.split('\n').map(l => norm(plain(l))).filter(Boolean)
  if (!want.length) return
  const find = (needle, from) => src.findIndex((l, i) => i >= from && norm(l).includes(needle))
  const a = find(want[0].slice(0, 16), 0); if (a < 0) return
  const b = find(want.at(-1).slice(-16), a); return [a + 1, (b < 0 ? a : b) + 1] }
// wheel over a pill / the search box / a list that does not scroll itself: scrolls the preview (or the only pane) instead
export const scrollPreview = e => { e.preventDefault(); e.redraw = false
  ;(document.querySelector('.pane.r') || document.querySelector('.pane'))?.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1)) }
// replay a one-shot CSS animation class (bulb flicker, copied…)
export const flash = (el, cls, ms = 1000) => { if (!el) return
  el.classList.remove(cls)
  void el.offsetWidth
  el.classList.add(cls)
  clearTimeout(el['_' + cls])
  el['_' + cls] = setTimeout(() => el.classList.remove(cls), ms) }

// ---- scroll areas: elastic overscroll + scroll memory, for any scroller whose first child is its content ----
// Overscroll after TDesktop (ElasticScroll): scrolling itself stays native; only a push past an edge (wheel / touch)
// is ours. It accumulates, maps to an offset that is soft for the first 4rem (÷2.5) and ×20 stiffer after, and on release
// springs back as (x0 + v0·amplitude·t)·e^(−stiffness/period·t), at most 1 s (v0 zeroed after 100 ms of stillness).
// The document slides (never stretches) and the edge glows in the accent colour.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const BAND = 20, SOFT = 2.5, AMPLITUDE = .31, PERIOD = 1.6, RETURN_MS = 1000, ZERO_V_MS = 100, MAX_V = 6000
const clamp = (x, m) => Math.max(-m, Math.min(m, x))
const accOf = (o, d) => o <= d ? o * SOFT : d * SOFT + (o - d) * BAND                // overscroll → accumulated push
const overOf = (a, d) => a <= d * SOFT ? a / SOFT : d + (a - d * SOFT) / BAND        // accumulated push → overscroll
// A scroller inside the pane (a code block, a tall tool result) that can still move in that direction keeps the gesture: the pane's edge push must not swallow it
const inner = (el, pane, dy) => { for (; el && el !== pane; el = el.parentElement) { const o = getComputedStyle(el).overflowY
  if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1 && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true }
  return false }
export const bounce = pane => {
  const doc = pane.firstChild, rem = () => 4 * parseFloat(getComputedStyle(document.documentElement).fontSize)   // 4rem
  let acc = 0, y = 0, v = 0, at = 0, side = 0, spring = 0, idle   // y: offset px (+ past the top, − past the bottom)
  const draw = () => {
    doc.style.transform = y ? `translateY(${y}px)` : ''
    const glow = Math.min(1, Math.abs(y) / rem()) ** .7                    // quick to show, saturating at 4rem
    pane.style.setProperty('--gy', Math.abs(y) + 'px')
    pane.style.setProperty('--gt', side > 0 ? glow : 0); pane.style.setProperty('--gb', side < 0 ? glow : 0) }
  const bounceBack = (x0, v0) => { const t0 = performance.now(); acc = 0; cancelAnimationFrame(spring)
    spring = requestAnimationFrame(function step(now) {
      const t = (now - t0) / 1000
      y = t * 1000 >= RETURN_MS ? 0 : (x0 + v0 * AMPLITUDE * t) * Math.exp(-BAND / PERIOD * t)
      if (Math.abs(y) < .3) y = 0
      draw(); spring = y ? requestAnimationFrame(step) : 0 }) }
  const release = () => bounceBack(y, performance.now() - at > ZERO_V_MS ? 0 : v)
  const push = dy => {                                      // dy > 0 scrolls down. true = used (the pane itself must not scroll)
    const top = pane.scrollTop <= 0, end = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1
    if (!y && !((top && dy < 0) || (end && dy > 0))) return false
    if (spring) { cancelAnimationFrame(spring); spring = 0; acc = Math.sign(y) * accOf(Math.abs(y), rem()) }   // caught mid-spring
    side = side && y ? side : dy < 0 ? 1 : -1
    acc = Math.max(0, side * acc - dy * side) * side         // pushing back in shrinks it, never past 0
    const prev = y, now = performance.now()
    y = side * overOf(Math.abs(acc), rem())
    v = clamp((y - prev) / Math.max(.001, (now - at) / 1000), MAX_V); at = now
    draw(); return true }
  if (reduced.matches) return
  pane.addEventListener('wheel', e => { const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1); if (inner(e.target, pane, dy) || !push(dy)) return
    e.preventDefault(); clearTimeout(idle); idle = setTimeout(() => y && release(), 90) }, { passive: false })
  // A non-passive touchmove handler makes the browser wait for the main thread on every scroll: it is only attached while the pane sits at an edge (or is springing back),
  // the one place where a push may be ours. In the middle of a document the scroll stays on the compositor.
  let last = 0, armed = false
  const move = e => { const now = e.touches[0].clientY, d = last - now; last = now; if (!inner(e.target, pane, d) && push(d)) e.preventDefault() }
  const arm = () => { const edge = !!y || pane.scrollTop <= 0 || pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1
    if (edge !== armed) { armed = edge; pane[edge ? 'addEventListener' : 'removeEventListener']('touchmove', move, { passive: false }) } }
  pane.addEventListener('scroll', arm, { passive: true }); arm()
  pane.addEventListener('touchstart', e => { last = e.touches[0].clientY; arm() }, { passive: true })
  const lift = () => y && release()
  pane.addEventListener('touchend', lift); pane.addEventListener('touchcancel', lift) }
// The attrs to spread on a scroller. With `memo` it also goes back to where it was left:
// memo = { at: () => top | null (content not there yet), save: (top, fraction 0…1 | null while settling) => … }. `at` is asked on create and on each update until it answers once.
const placed = new WeakMap()                             // dom → when it was put back: scrolls while the layout settles (folding quotes, fonts) say nothing about reading
const place = (dom, memo) => { if (!memo || placed.has(dom)) return; const top = memo.at(); if (top == null) return
  placed.set(dom, performance.now()); dom.scrollTop = top; requestAnimationFrame(() => dom.scrollTop = top) }
export const scrollArea = memo => ({
  oncreate: ({ dom }) => { place(dom, memo)
    bounce(dom)
    if (memo) dom.addEventListener('scroll', () => memo.save(dom.scrollTop, performance.now() - (placed.get(dom) ?? Infinity) > 1000 ? dom.scrollTop / Math.max(1, dom.scrollHeight - dom.clientHeight) : null)) },
  onupdate: ({ dom }) => place(dom, memo) })

// ---- veil: where a reply's anchors point, in one full-screen SVG (its styles are the chat's: chat.css) ----
// showVeil([{from, box, pane}]) — DOMRects: the anchor in the chat, its passage in the document, the pane that holds it. Each link gets the next colour of inf.PALETTE:
// a curve from the anchor to the passage and, when the passage is on screen, a faint box over it. Boxes that overlap: the smaller one stays whole, the bigger one is cut open
// (transparent) where they meet. Off screen, the curve ends at the pane's edge the passage lies beyond. It fades in like a bulb and stays until the reader scrolls, wheels, drags, clicks, presses a scrolling key, resizes or hits Esc.
let veil = null, veilId = 0
export const unveil = () => { const v = veil; veil = null; if (!v) return; v.classList.add('out'); setTimeout(() => v.remove(), 260) }
document.addEventListener('scroll', e => { if (veil && (e.target === document || e.target.matches?.('.pane,.scroll'))) unveil() }, true)
// A scroll event never comes when there is nowhere left to scroll (up at the top, down at the end), so the intent is read too: wheel, touch drag, a click, a scrolling key.
for (const t of ['wheel', 'touchmove', 'pointerdown']) document.addEventListener(t, unveil, { capture: true, passive: true })
addEventListener('resize', unveil)
addEventListener('keydown', e => { if (e.key === 'Escape' || /^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) unveil() })
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const showVeil = links => { unveil()
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), id = ++veilId
  const el = (tag, attrs, parent = svg) => { const n = document.createElementNS(NS, tag)
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.append(n)
    return n }
  const shape = links.map(({ from, box, pane }, i) => { const on = box.bottom > pane.top && box.top < pane.bottom, top = Math.max(box.top, pane.top), bottom = Math.min(box.bottom, pane.bottom)
    return { i, color: inf.PALETTE[i % inf.PALETTE.length], on, from,
      rect: { x: box.left - 4, y: top - 2, w: box.width + 8, h: bottom - top + 4 },
      to: { x: Math.min(box.right + 6, pane.right - 8), y: on ? (top + bottom) / 2 : box.top < pane.top ? pane.top + 6 : pane.bottom - 6 } } })
  const shown = shape.filter(s => s.on).sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h)      // biggest first: the smaller ones are drawn over it
  const defs = el('defs', {})
  for (const s of shown) {
    const g = el('g', { style: `--c:${s.color}` }), cut = shown.filter(o => o !== s && o.rect.w * o.rect.h < s.rect.w * s.rect.h && hits(o.rect, s.rect))
    if (cut.length) { const mk = el('mask', { id: `veil${id}-${s.i}`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: innerWidth, height: innerHeight }, defs)
      el('rect', { x: 0, y: 0, width: innerWidth, height: innerHeight, fill: '#fff' }, mk)
      for (const o of cut) el('rect', { x: o.rect.x, y: o.rect.y, width: o.rect.w, height: o.rect.h, rx: 5, fill: '#000' }, mk)
      g.setAttribute('mask', `url(#veil${id}-${s.i})`) }
    el('rect', { x: s.rect.x, y: s.rect.y, width: s.rect.w, height: s.rect.h, rx: 5 }, g) }
  for (const s of shape) { const g = el('g', { style: `--c:${s.color}` }), ax = s.from.left, ay = s.from.top + s.from.height / 2, { x, y } = s.to
    el('path', { d: `M${ax} ${ay}C${ax - 70} ${ay} ${x + 70} ${y} ${x} ${y}` }, g)
    el('circle', { cx: x, cy: y, r: 3 }, g)
    el('circle', { cx: ax, cy: ay, r: 2.5 }, g) }
  if (!shape.length) return
  svg.setAttribute('class', 'veil'); document.body.append(svg); veil = svg }

// ---- a document in a list ----
//   hover (mouse, 0.1 s) → preview it, then `found` (e.g. scroll to the hit) · Ctrl/⌘ + hover → pin / unpin instead, no preview
//   wheel → scrolls the preview, unless the list ([data-scrolls]) can scroll itself · click → `pick` (default: it becomes the left pane)
// `cls` / `enter` / `pick` let a container add its own class and hooks (the menu's selected row).
let pinAt                                                // where the last Ctrl+hover toggled: the bar reorders under a still pointer, which is no new hover
const pinHover = (e, k) => { if (!(e.ctrlKey || e.metaKey)) return false
  app.unhover(); const at = pinAt; pinAt = [e.clientX, e.clientY]
  if (!at || Math.abs(e.clientX - at[0]) > 2 || Math.abs(e.clientY - at[1]) > 2) app.togglePin(k)
  return true }
export const docItem = (k, { cls, enter, pick, found } = {}) => ({
  'aria-current': k === app.left ? 'page' : null,
  style: app.read[k] > 1 ? { '--p': app.read[k] + '%' } : null,       // reading progress: ui.css paints it behind the label
  class: cx(cls, k === app.left && 'on', k === app.right && 'pv', app.pins.includes(k) && 'pin'),
  onpointerenter: e => { enter?.(); if (e.pointerType === 'mouse' && !pinHover(e, k)) app.hover(k, found, inf.timing.HOVER_MS) },
  onpointerleave: () => { app.unhover(); app.leave(inf.timing.LEAVE_MS) },
  onwheel: e => { const box = e.currentTarget.closest('[data-scrolls]')
    if (box && box.scrollHeight > box.clientHeight) e.redraw = false; else scrollPreview(e) },
  onclick: () => { app.unhover(); pick ? pick() : app.promote(k) } })

// ---- completion popup, owned by an input ----
// ↑↓ move the selection, Enter picks it, hovering a row selects it, a click picks it. Pressing on the list never takes the focus
// from the input, so it stays open (its scrollbar included). `first`: the selection after every change of the input
// (0: Enter takes the top row · −1: nothing selected, Enter belongs to the input until ↑↓).
export const menu = (first = 0) => { const s = { sel: first, dom: null,
  reset() { s.sel = first },
  key(e, items, pick) {                                  // true = handled
    const n = items.length; if (!n) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1
      s.sel = s.sel < 0 ? (d > 0 ? 0 : n - 1) : (s.sel + d + n) % n
      setTimeout(() => s.dom?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })); return true }
    if (e.key === 'Enter' && items[s.sel]) { e.preventDefault(); pick(items[s.sel]); return true }
    return false },
  // row(item, attrs, i): attrs = {class, onpointerenter, onclick} to spread on the row (or hand to docItem as cls / enter / pick)
  view: ({ items, pick, row, empty, ...attrs }) => m('.menu', { 'data-scrolls': '', ...attrs,
    onmousedown: e => { e.preventDefault(); e.redraw = false }, oncreate: v => s.dom = v.dom, onremove: () => s.dom = null },
  items.length ? items.map((x, i) => row(x, { class: cx(i === s.sel && 'sel'), onpointerenter: () => s.sel = i, onclick: () => pick(x) }, i)) : empty) }
  return s }

// ---- the chat seam ----
// The chat (chat.js, chat-view.js, chat-tools.js, chat-api.js, changes.js) is a guest: it imports only this file and sh.js, and nothing of the reader imports it (index.html just loads it).
// The two share
//   divs   — the reader renders an empty m(Host, {name}) where the guest goes ('chat': beside the open document · 'chat-setup': its part of the settings dialog);
//            the guest mounts its own Mithril root in it (hostOf / the 'host' event). Mithril redraws every root together.
//   files  — sh.js: documents, saved topics
//   events — emit / on, DOM CustomEvents "mdv:<type>" on window:
//              reader → chat: 'pin' {k, on} (a document was pinned / unpinned) · 'chat' 'main' (the TLDR button, phones) · 'settings' 'done' (the dialog's 完成: the chat saves its part) · 'host' {name, dom | null}
// and nothing else: whatever else the guest does to the reader goes through `reader`, and what the reader needs to know of the guest is `slot`.
export { emit, on }                            // (store.js: it emits 'pin' itself)
const hosts = {}
export const hostOf = name => hosts[name] ?? null
export const Host = {
  oncreate: ({ dom, attrs: { name } }) => { hosts[name] = dom; emit('host', { name, dom }) },
  onremove: ({ dom, attrs: { name } }) => { if (hosts[name] === dom) { delete hosts[name]; emit('host', { name, dom: null }) } },
  view: ({ attrs: { name } }) => m('div', { class: name + '-host' }) }        // never any children of its own: the guest's root renders into it
// slot: set by the guest — ready (configured: the chat takes the empty right column) · full (phones: it covers the document)
export const slot = { present: false, ready: false, full: false }
// Where the chat sits, derived (never stored): beside the left doc while no preview is open; on phones, fullscreen over the open one. '' = not shown.
export const chatDoc = () => !slot.ready || !app.left ? '' : narrow.matches ? (slot.full ? app.right || app.left : '') : app.right ? '' : app.left
// reader: everything the guest may read or do in the reader. Documents are keys "分类/文"; cats / docs / pins are the reader's own lists (read, never write them).
docs.retryMs = inf.timing.RETRY_MS
// The icon font (Font Awesome 7 from the CDN, `<i class="fa-solid fa-moon">`): loaded the first time something shows an icon (the site's logos, the settings dialog's links)
export const iconfont = () => { if (document.querySelector('link[data-icons]')) return
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://cdn.bootcdn.net/ajax/libs/font-awesome/7.0.1/css/all.min.css', crossOrigin: 'anonymous', integrity: 'sha384-rWj9FmWWt3OMqd9vBkWRhFavvVUYalYqGPoMdL1brs/qvvqz88gvLShYa4hKNyqb' })
  l.setAttribute('data-icons', ''); document.head.append(l) }
export const reader = {
  get left() { return app.left },                                             // the document open in the left pane
  get root() { return root },                                                 // the docs root ("doc/"), files are <root>分类/文.md
  get site() { return Object.fromEntries(Object.entries(index).filter(([, v]) => !Array.isArray(v))) },   // index.json's settings (TI, T_ME, NAV_LOGOS)
  get settings() { return app.settings }, set settings(v) { app.settings = v },   // the settings dialog (settings.js) is open: the chat's part of it is its own Host
  get cats() { return app.idx }, get docs() { return app.docs }, get pins() { return app.pins }, togglePin: k => app.togglePin(k),
  titleOf, catOf,
  progress: k => app.read[k] || 0, clearProgress: () => { app.read = {} },   // how far each document was read, in %
  open: k => app.promote(k), openMany: ks => app.openMany(ks),
  candidates: () => { const q = app.q.trim() || app.lastQ
    return q ? docs.search(q).map(h => h.k) : [...app.searched, ...app.history] },   // the search box's results (or its last query's), else what was opened from search, then history
  ...docs }                                                                  // the documents (docs.js): their text, search, and changes to the set (a document written, categories made or finished, the opened folder re-read)
export { T, cx, reEsc, posInt, transition, narrow, coarse, WORK, ns, lsKey, stored, MdView, IcoChev }
// the DOM helpers the chat uses, in one name: ui.flash(el, 'copied') …
export const ui = { flash, paneOf, scrollToRange, scrollArea, showVeil, menu, rangeFor, linesOf, spanOf, docOf, select, unfoldAll }

// The image lightbox: a click on an image in an article or a reply (md.js, through cfg.zoom) shows it large in a native modal <dialog>, in the settings dialog's manner
// (same backdrop, same pop). A click anywhere or Esc closes it; ← → step through the article's images (a counter says where). On a touch screen: tap the picture's left / right half to step, the background to close.
let list = [], at = -1
cfg.zoom = (imgs, i) => { list = imgs; at = i }
const close = () => { at = -1 }
const step = d => { at = (at + d + list.length) % list.length }
export const Lightbox = { view: () => at >= 0 && (() => { const { src, alt } = list[at]
  return m('dialog.lb', { oncreate: v => v.dom.showModal(), oncancel: e => { e.preventDefault(); close() }, onclick: e => { if (coarse.matches && list.length > 1 && e.target.tagName === 'IMG') { const r = e.target.getBoundingClientRect()
      return step(e.clientX < r.left + r.width / 2 ? -1 : 1) }
    close() },   // touch: tap the left / right half of the picture = previous / next, the background closes
    onkeydown: e => { if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1) } },
    onbeforeremove: v => { v.dom.classList.add('out'); return new Promise(r => setTimeout(r, 80)) } }, [
    m('img', { src, alt }),
    m('.cap', [alt, list.length > 1 && m('span.n', ` ${at + 1} / ${list.length}${coarse.matches ? '' : ' · ← →'}`)]) ]) })() }
