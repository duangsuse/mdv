# H5 Agent 修复与改进交接方案

> **2026-11-29 第二次修订：Agent 循环已迁移到 pi，聊天已与主应用解耦（改动在工作区，未提交）。**
> 本文按当前代码重新整理：已完成或因迁移而作废的条目只留结论，仍待做的条目按新代码更新了位置和方案。
> 行号以当前工作区为准。

---

## 0. 现状

### 0.1 已完成的结构改动
- **Agent 循环用 pi**：`vendor/pi.mjs` 打包了 pi-agent-core 0.73.1 和 pi-ai 的 `openai-completions`，加载流程如下：
  - 未用到的 provider、内置模型目录和默认 stream 注册表都已去掉。
  - 体积 286k 原始 / 77k gzip，第一次回复时才加载。
  - 重新打包用 `tools/vendor-pi.mjs`，文件开头写了用法。
- **`chat-api.js`**：
  - `api.run({ system, messages, tools, model, effort, signal, on, stop })` 调用 `runAgentLoopContinue`。
  - 真实请求用 `streamSimpleOpenAICompletions`。
  - mock 改造成 pi 的流函数 `mockStream`，和真实请求走同一个循环。
  - 原来手写的 SSE 解析（`live()` / `complete()`）已删除。
- **`chat.js`**：
  - `run()` 只监听 pi 的事件，按原格式写进回复：
    - `text_delta`、`thinking_delta` 写入回复正文和推理；
    - `message_end` 时一次写出这一轮的全部 `~~~tool`；
    - `tool_execution_end` 时写 `~~~result`。
  - `wire()` 只负责把 markdown 历史转成 pi 的 `Message[]`。
  - 工具仍由 `exec()` 执行，一次一个（`toolExecution: 'sequential'`），审批在 `exec()` 里面。
- **`>>good` 存档格式不变**：`<!-- doc -->`、`>> 问题`、`~~~tool` / `~~~result` 都和以前一样。唯一的区别：同一轮的多个调用先连着写 tool 块，再连着写 result 块。旧存档里交错的写法会按串行轮次读回，可以接受。
- **解耦**（`src/kit.js` 的「the chat seam」一节）：
  - 聊天这边（`chat.js`、`chat-api.js`、`changes.js`）只 import `kit.js` 和 `sh.js`；主应用的模块不 import 聊天，只有 `index.html` 加载一次。
  - 共享的 div：主应用渲染空的 `Host`（`chat`、`chat-setup`），聊天把自己的 Mithril 根挂进去。
  - 共享的事件：`mdv:pin`、`mdv:chat`（`main` | `setup`）、`mdv:host`。
  - 共享的文件：`sh.js`。
  - 其他交互：聊天对主应用的操作全部走 `reader`；主应用只通过 `slot`（`ready` / `full`）和 `chatDoc()` 知道聊天的状态。
- **文件合并**：`scroll.js` 并进了 `kit.js`；`panes.js` 写进了 `index.html` 的内联脚本。
- **`sw.js`**：`.mjs` 也按应用代码缓存，更新后不会继续用旧的 `pi.mjs`。

### 0.2 原条目状态

| 条目 | 状态 | 说明 |
|---|---|---|
| 1.1 Setup 清掉 token | ⏳ 待做 | 见 §1 |
| 1.2 多轮工具调用被合并 | ✅ 完成 | `wire()` 规则「遇到 tool 而前面已有 result 就开始新一轮」；`run()` 先写全部 tool 再写 result |
| 1.3 审批中止的竞态 | ✅ 完成 | 见 0.3 |
| 1.5 SSE 解析边界 | ⛔ 作废 | pi 接管解析：`index` 分组；`partial-json` 增量解析参数；缺必填参数时由 schema 校验返回错误结果给模型，不会拿 `{}` 执行 |
| 1.6 `finish-dirs` 非原子 | ⏳ 待做 | 见 §1 |
| 1.7 mock 写入/编辑、只读 | ✅ 完成 | 写进 `my.草稿`；只读模式下 mock 不再发写工具，直接提示 |
| 1.8 会话持久化 | ⏳ 待做 | 见 §1 |
| 1.9 消息清洗 / 错误不进历史 | 部分 | 消息清洗由 pi 接管 ✅；错误文字**不改**：为保持 `>>good` 格式，报错仍以 `⚠ …` 纯文本写进回复，下一轮会发回给模型 |
| 2.1–2.3 手机端 `>>` 命令 | ⏳ 待做 | 见 §2 |
| 3.1 压缩历史工具输出 | ⏳ 待做，**方案改了** | 要放进 pi 的 `transformContext`，见 §3 |
| 3.2 a/b/c 工具接口 | ⏳ 待做 | 见 §3 |
| 3.5 请求重试 | ✅ 完成 | `maxRetries: 2`（OpenAI SDK：429 / 5xx / 网络错误，只在流开始前重试）。界面上看不到正在重试 |
| 3.6 用量显示 | ⏳ 可选，变简单了 | 见 §3 |
| §6 推理签名 | 部分 | 一次回复内 pi 会保留；跨提问仍需实测，见 §6 |

### 0.3 已验证（隔离的 Chrome 配置 + mock + 本地假 OpenAI 服务，没用真实 token）
- **多轮工具调用**：mock 的「列出」「打开」都能多轮跑完。读回历史时，串行轮次拆成多对 assistant + tool，同一轮的并行调用仍放在一条 assistant 消息里（抓包确认）。
- **推理深度**：`>>H` 只对这一条发送 `reasoning: {"effort":"high"}`；不加时请求里没有 `reasoning` 字段，和以前一样。
- **报错**：上游报错显示为 `⚠` 文字。
- **审批**：覆盖已有文档时弹出审批。
- **Esc 停止**：
  - 审批中按 Esc：结果记为拒绝，不再多跑一轮；
  - 后面的工具调用不再执行（各记一条 `aborted` 错误结果）；
  - 生成中按 Esc：计时器正常停止。
- **改写重发**：审批时改写上一条问题重发，新回复里不会混入旧回复的结果。
- **上文与锚点**：Ctrl+悬停固定文档后进入上文；锚点能跳转并高亮。
- **窄屏**：全屏聊天的打开、关闭、再打开都正常，会话不丢（聊天根随宿主 div 卸载、重挂）。
- **`>>good`**：存档格式核对过。
- **CORS 预检**：pi 底层的 OpenAI SDK 会额外发 `x-stainless-*` 请求头。
  - OpenRouter：明确允许这些头；
  - ZenMux：允许任意头（`*`）；
  - 本机 Magpie：只对 `http://localhost:8765` 放行（这个 origin 下会原样回显请求的头），`127.0.0.1` 返回 404，和迁移前一样。

### 0.4 新发现、未处理
- mock 的「慢」在吐出第一段之前按停止，会留下一个空回复，显示为 `…`。以前就有这个问题。
- 模型因长度上限停止（`stopReason: 'length'`）时没有任何提示。

---

## 0.5 范围与非目标（沿用）
- **不做 1.4**：iOS Safari / 原生 `Sanitizer` 降级。
- **不做 2.4**：只读模式已完成；不引入 OPFS/IDB 虚拟写层。
- **不做跨文档锚点**：`read` 输出不加行号前缀。
- **不做 3.3 / 3.4**：不扩展自定义 Base URL；**不改 `toMd` / `fromMd` 格式**（`>>good` 存档格式不变；附加信息只能作为 `~~~tool` / `~~~result` 一行 JSON 里的新字段）。
- **不再自己维护 Agent 循环**：循环、SSE、重试由 pi 负责，要改行为优先用它的钩子（`transformContext` / `beforeToolCall` / `afterToolCall` / `shouldStopAfterTurn`），升级就重新打包 `vendor/pi.mjs`。

---

## 1. 待做的 Bug 修复

### 1.1 Setup 弹窗切 `mdRoot` 误清已保存 Token
- **位置**：`src/chat.js:508`（`finish`）、`src/chat.js:511`（`Setup`）、`src/chat-api.js` 的 `api.setup`
- **根因**：`finish()` 提交后清空 `form.token`。再次打开 Setup 只切换 `mdRoot` 并点「完成」时，`finish()` 照样调用 `api.setup(form.token)`（空串），导致 `kv.set('token', null)`，已保存的 token 被清掉。
- **方案**：
  1. `finish()` 只在 `form.token.trim()` 非空时调用 `api.setup`。
  2. `chat.ready` 时：
     - token 输入框的 `placeholder` 显示 `已配置 (${chat.provider}) · 留空保持不变`；
     - 增加「清除 token」按钮（`api.setup('')`，然后 `chat.ready = false; chat.provider = ''`）。`chat.ready` 是 `slot.ready` 的访问器，赋值后 `chatDoc()` 会跟着变。
  3. 只改了 `mdRoot`：直接 `setMdRoot` 并 `location.reload()`。两样都没改：直接关闭弹窗。

### 1.6 `finish-dirs` 非原子，部分失败后磁盘与内存不一致
- **位置**：`src/chat.js:104`（`finishDirs`）
- **根因**：目录是逐个 `sh.mv` 的（源目录随即删除）。如果后面的步骤（如解析目标 `index.json`，或移动下一个目录）抛错，`reader.dropCats(dirs)`、`forget(dirs)`、`made.delete` 都不会执行，界面上还留着已经移走的目录。
- **方案**：
  1. **预检**（`ask()` 之前，不写磁盘）：
     - 除现有的重名检查外，先读取并 `JSON.parse` 每个 `to.root + 'index.json'`，解析失败就直接报错中止；
     - 同一个 `to.root` 有多个目录迁入时，合并检查。
  2. **逐目录提交**：每个目录的磁盘操作完成后，**立即**同步这个目录的内存状态：
     - `reader.dropCats([d])`、`forget([d])`；
     - 清理 `made` 里该目录前缀的项；
     - 若是 `to.here`，`reader.addCat` 加上 `reader.addDoc`。
  3. 中途出错时，返回已完成部分的摘要加失败原因。

### 1.8 会话持久化：配额静默失败，且只在回复结束时保存
- **位置**：`src/chat-api.js:204-205`（`keep` / `restore`）、`src/chat.js:34`、`src/chat.js:189`
- **根因**：
  1. 当前会话转成 markdown 存进 localStorage，配额约 5MB；超出时被 `try/catch` 吞掉，刷新后会话丢失。
  2. `keep()` 只在发送时和 `run()` 结束时调用，长任务中途刷新会丢掉整个回复的记录。
- **方案**：
  1. `keep` / `restore` 改用 `kv`（IndexedDB）。`restore` 变成异步，`chat.js:34` 用顶层 await。迁移：IndexedDB 里没有而 localStorage 里有时，读出写入并删除旧值。
  2. 在 `run()` 的 `on` 里遇到 `turn_end` 就调用 `keep()`（节流约 2 秒，最后一次一定写入）。
  3. `kv.set` 失败时用 `say()` 提示一次「会话未能持久化」。

---

## 2. 手机端交互：统一走输入框（`>>` 命令 + `<datalist>`）
设计原则不变：不加工具栏按钮，沿用 `<input.say list="chat-opts">` 和 `COMPLETE()`（Android 键盘或下拉点选即提交）。
- **位置**：`submit` `src/chat.js:264`、`commands` / `COMPLETE` `src/chat.js:254-255`、`Call` `src/chat.js:411`
- **前提**：新命令必须在命令解析的最前面拦截，早于把未识别的 `>>xxx` 存成 prompt 的兜底分支（`src/chat.js:294`），也早于 `if (t.busy)` 入队判断。没有待审批时输入 `>>y`，提示「没有待审批的操作」，不要存成 prompt。

### 2.1 工具审批
1. `session.ask` 非空时：
   - `>>y`（以及 `y` / `yes` / `批准` / `同意`）→ `session.ask.ok(true)`；
   - `>>n`（以及 `n` / `no` / `拒绝`）→ `session.ask.ok(false)`。
   - `ask()` 已经可以重复调用，`ok` 调用两次没有副作用。
2. `session.ask` 非空时，`commands()` 顶部插入 `>>y` / `>>n`（说明里带工具名和路径），`COMPLETE()` 同步加上。
3. `.say` 的 `placeholder` 切换为 `等待审批: >>y 批准 · >>n 拒绝`。
4. 防误触：`coarse.matches` 时点击 `.msg.c.ask` 不再直接批准，改为展开详情并聚焦输入框。桌面端保留「左键批准 · 右键拒绝」。

### 2.2 设置入口
- `>>set`（别名 `>>setup`）调用 `openSetup()`。
- 手机端 `commands()` 加入 `['>>set', 'Chat 设置 (token / 文件夹 / mdRoot)'.T]`，`COMPLETE()` 加入 `'>>set'`。
- 打开弹窗后要 `m.redraw()`（`showSetup` 走 `transition`，里面已经同步重绘）。

### 2.3 停止生成、新建话题
1. **`>>stop`**：只在 `session.busy` 时出现。执行 `session.busy.abort(); session.queued = false; say('已停止生成'.T)`。中止后 `shouldStopAfterTurn` 会结束循环，剩下的工具调用会收到 `aborted`（已验证）。
2. **`>>new`**：执行 `clearTopic()`，等同 Ctrl+J。

---

## 3. 上下文与工具接口

### 3.1 压缩历史工具输出（**改为 pi 的 `transformContext`**）
- **为什么不能放在 `wire()` 里**：`wire()` 只生成「本次提问之前」的历史。一次回复内部的多轮工具结果由 pi 自己累积在上下文里，批量翻译、蒸馏的膨胀恰恰发生在这里。pi 每一轮请求前都会调用 `transformContext(messages, signal)`，传入的是包括本轮在内的完整 `Message[]`，压缩应放在这里。
- **接法**：`api.run` 增加参数 `transform`，透传为 config 的 `transformContext`；`chat.js` 提供一个纯函数 `compact(messages)`。它只改发出去的副本，不碰 `session.msgs` 和存档。
- **轮次**：每条带 `toolCall` 块的 assistant 消息，加上它后面的 `toolResult`，算一个 tool round。
- **阶梯式窗口**（为了让 Prompt Cache 尽量稳定）：保留最近 `KEEP = 2` 轮原文。未压缩的轮次累积到 `KEEP + STEP`（2 + 8）时，一次性压缩 `k < cut` 的轮次，`cut = Math.max(0, Math.floor((total - KEEP) / STEP) * STEP)`。这样前缀每 8 轮才变一次。
- **压缩规则**（只压缩超出窗口的轮次）：
  - `read` 的 `toolResult`（非错误，且超过 1200 字）→ `[omitted earlier read of ${path}: ${len} chars, ${lines} lines; call read again if needed]`
  - `write` 的 `toolCall.arguments.content`（对应结果非错误，且超过 800 字）→ `[omitted: wrote ${len} chars to ${path}]`
  - `edit` 的 `oldText` + `newText` 超过 1200 字 → 各自换成 `[omitted: ${len} chars]`
  - `grep` 结果超过 1500 字 → 保留前 5 行，加上 `[omitted ${n} lines from earlier grep]`
  - **不压缩**：错误结果（最多截到 2000 字）、`ls`、`mkdir`、`viewer`、`finish-dirs`。
- **注意**：
  - 改的是对象副本，不能原地修改 pi 的消息（pi 会继续复用它们）；
  - 不能删除 `thinking` 块和 `toolCall.thoughtSignature`（见 §6）。

### 3.2 工具接口
- **位置**：工具执行在 `exec` `src/chat.js:125`（`read` 137 行，`write` 146 行，`edit` 150 行）；工具描述在 `TOOLS` `src/chat-api.js:94-96`。

#### (a) `read`：分段读取，截断时明确提示（不加行号）
- schema 增加 `offset`（从 1 开始的行号）和 `limit`（最多行数）。
- 按行累加，到 `limit` 或 `MAX_READ = 30000` 字时停止。没读到结尾时，在末尾追加：`[truncated: lines ${start}-${end} of ${total} (${got}/${len} chars); call read with offset=${end + 1} to continue]`。
- `offset` 超出总行数时返回错误。

#### (b) `write`：工作文件夹以外新建文件也要审批
- 条件改为 `const needAsk = !made.has(file) && (before.text != null || !WORK.test(p[0]))`。
- 同步更新 `write` 的描述。

#### (c) `edit`：兼容 CRLF
- 精确匹配 0 次、且原文含 `\r\n` 时，把 `oldText` / `newText` 的换行转成 `\r\n` 再匹配一次；唯一匹配就按 CRLF 版本替换。

### 3.6 用量显示（可选）
- pi 已经在请求里带 `stream_options.include_usage`，`message_end` 事件里的 `message.usage`（`input` / `output` / `cacheRead`）可以直接用。
- 在 `run()` 的 `on` 里按一次回复累加，显示在 `.clk` 旁边，例如 `12.3k↑ 2.1k↓`。
- `cost` 需要模型单价：目前 `modelOf` 里全是 0，可以只显示 token 数。

---

## 4. i18n 更新清单（`en.tsv`）
- `已配置 ({}) · 留空保持不变` → `Configured ({}) · leave blank to keep`
- `清除 token` → `Clear token`
- `已清除 token` → `Token cleared`
- `等待审批: >>y 批准 · >>n 拒绝` → `Approval needed: >>y approve · >>n deny`
- `点输入框选 >>y 批准 · >>n 拒绝` → `Use input: >>y approve · >>n deny`
- `批准 {} {}` → `Approve {} {}`
- `拒绝 {} {}` → `Deny {} {}`
- `Chat 设置 (token / 文件夹 / mdRoot)` → `Chat setup (token / folder / mdRoot)`
- `停止当前生成` → `Stop generating`
- `已停止生成` → `Stopped`
- `存档当前话题并新建 (Ctrl+J)` → `File current topic & start new (Ctrl+J)`
- `没有待审批的操作` → `Nothing awaiting approval`
- `会话未能持久化` → `Session could not be saved`

---

## 5. 实施与验收

### 实施顺序
0. **先做 §6**（需要真实 token，约半小时）。结果决定 `wire()` 要不要读回签名字段，也影响 3.1 不能删什么。
1. 1.1（Setup 保留 token）、1.6（`finishDirs`）：互相独立，改动小。
2. 2.1–2.3（手机端命令）。
3. 3.2 a–c（工具接口）。
4. 1.8（持久化）。
5. 3.1（`transformContext` 压缩）。
6. `en.tsv`；可选 3.6。

### 验收场景（✅ = 本次迁移已验证）
1. ⏳ **Token 保留（1.1）**：只切 `mdRoot`，刷新后 `chat.ready` 仍为 `true`；「清除 token」可用。
2. ✅ **轮次划分（1.2）**；⏳ **压缩（3.1）**：mock「蒸馏」跑一个 10 篇以上的分类，确认超出窗口的 `read` / `write` 已折叠为摘要，界面展开工具卡片仍是全文，存档不变。
3. ✅ **竞态中止（1.3）**：审批中改写重发、Esc 中止，都不会混入旧结果，也不会卡住。
4. ⛔ SSE 边界（1.5）：已由 pi 接管。
5. ⏳ **`finish-dirs`（1.6）**：目标 `doc-en/index.json` 是非法 JSON 时，审批前就失败，源目录和抽屉都没有变化。
6. ⏳ **手机端（2.1–2.3）**：DevTools 模拟 `coarse` + `narrow`，依次验证 `>>n` / `>>y` 审批、`>>set`、`慢` + `>>stop`、`>>new`。
7. ⏳ **工具接口（3.2）**；✅ mock 写入 / 编辑（1.7）。
8. ✅ **中止后一致性**：已执行的调用照常记录结果，后续调用不执行，之后能正常发消息。
9. ⏳ **持久化（1.8）**：批量任务中途刷新后记录还在；会话超过 10MB 也能恢复。
10. ✅ **重试（3.5）**：由 SDK 负责（未单独做 503 注入测试）。

### 自动化验收（已确认可行，无需改代码）
- 在**隔离的浏览器配置**里，把 OPFS 根目录当作「打开的文件夹」：
  ```js
  const root = await navigator.storage.getDirectory()     // queryPermission({mode:'readwrite'}) 直接返回 'granted'（已验证）
  // IndexedDB 'mdv-chat' / store 'kv'：put(root, 'dir')，put('mock', 'token')，然后刷新
  ```
  `sh.js` 不用改，写入落在 OPFS 的 `doc/…`、`chat/…`。
- 真实请求路径：在页面里包一层 `fetch`，把 `https://openrouter.ai/api/v1` 改写到本地假的 SSE 服务（要返回 CORS 头），token 用 `sk-or-test`。可以检查每一轮的请求体。
- 可以用 chrome-devtools MCP 或 Playwright 写成脚本，`package.json` 的 `test` 改为实际运行它们。

---

## 6. 待验证：推理模型的多轮工具调用
- **现状**：
  - 一次回复之内，pi 自己的上下文会保留 `thinking` 块，以及 OpenRouter 的加密推理（存为 `toolCall.thoughtSignature`），下一轮请求时回传。
  - 跨提问时，历史由 `wire()` 从 markdown 重建，**没有**签名，也没有推理内容。
- **验证**：真实的 OpenRouter token，分别用 `neon`、`haiku`，在「不加 effort」和「`>>H`」两种设置下：
  1. 「列出所有分类再读第一篇」（一次回复内多轮）；
  2. 接着再问一个需要工具的问题（跨提问）。
  - ZenMux 和 Magpie（`http://localhost:8765` 下）各跑一次。
- **如果第 2 步返回 400**：
  - 在 `message_end` 时把 `toolCall.thoughtSignature` 存进对应 `~~~tool` 的 JSON（新字段 `sig`，仍是一行 JSON，存档格式兼容）；
  - `wire()` 读回到 `toolCall.thoughtSignature`；
  - 同时让 `said()` 里的字段和实际请求的模型一致：`provider` 设成当前的 provider（目前是空串），`model` 设成 `modelOf()` 算出的 id（Magpie 是 `auto/<name>`，不是 `chat.model`）。pi 的 `transformMessages`（`transform-messages.js:65-67`）只在 provider、api、model 三者都相同时才保留 `thinking` 块和签名，否则会删掉。
  - 3.1 的压缩不能删除 `sig`。
