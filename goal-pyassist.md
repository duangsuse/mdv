# goal-pyassist：文章里的可运行、可调 Python 块

## 目标

文章（左右栏）和 AI 栏回复里的 ` ```python ` 块变成一张"卡片"：可编辑、可运行，输出在左，**可调参数（lil-gui）在输出右侧**。
用途：给文章做可视化、做助教式的演示（拖一个滑块看曲线怎么变）。模型只要写一个 python 块，读者就能玩，不需要工具调用往返。

不做：.ipynb 兼容、marimo 式的反应式依赖图、JupyterLite 嵌入（太重，且与沉浸式阅读和自托管相悖）、Monty（没有 matplotlib / numpy / pypi）。

## 决定

| 项 | 选择 | 理由 |
|---|---|---|
| 运行时 | Pyodide（jsdelivr CDN，首次点击才加载） | 有 numpy / matplotlib / pandas，纯 Python 包可 micropip |
| 隔离 | `<iframe sandbox="allow-scripts">`，**不加 allow-same-origin**，srcdoc 自带 meta CSP | 同源 Worker 能读 IndexedDB（token 在 `kv` 里）；不透明源碰不到 |
| 通信 | 只用 postMessage：`{run, scope, code, theme, files}` → `{out, err, figs, html, ms}` | 协议简单，易 mock |
| 控件 | lil-gui，放进 `vendor/`（连同 LICENSE，同 gpu-lexer 的做法） | 用户指定；它的 CSS 变量能跟主题 |
| 单一真相源 | 源码本身：控件改写源码里的字面量 | 无隐藏命名空间；复制代码即当前状态；GitHub 上看也是合法 markdown / Python |
| 触发 | 只点击 / 快捷键，**永不自动运行** | 语料可能不可信（`?mdroot=gh/…`） |

## 调参约定（`#|`）

赋值行末尾的 `#|` 标记生成一个控件，类型由字面量决定：

```python
freq  = 3        #| 1..10        滑块（整数）
amp   = 1.0      #| 0..2 .1      滑块（浮点，步长 .1）
mode  = "sin"    #| sin cos tan  下拉
show  = True                     复选框（布尔不需要标记也可，但没有 #| 的普通赋值不成控件）
color = "#cc9966" #| color       取色器

def btn_reseed():                顶层的 btn_* 函数 → 按钮，标签 "reseed"
    ...
```

- 控件改动 → 改写源码字面量（保留行尾注释）→ 防抖重跑该块。
- 点按钮 → 在该块的命名空间里调用函数，其 print / 图 / html 作为输出替换；**不**重跑整块（默认，见「待定」）。
- 解析和改写是纯函数（`parseTunables(src)`、`setLiteral(src, line, value)`），可单独测试。

## 布局

```
┌ 工具条：▶ 运行 · ↺ 还原 · 状态 ───────────────┐
│ <textarea> 叠在 pre 上（gpu-lexer 着色；无 WebGPU 则纯文本） │
├──────────────────────────┬────────────┤
│ 输出：文本 / 图(svg) / 动态 html │ lil-gui 面板  │
└──────────────────────────┴────────────┘
```
窄屏（`narrow`）面板移到输出下方。打印时只留代码和最后一次输出，控件隐藏（`@media print`）。

## 输出种类

1. **文本**：stdout、最后一个表达式的 repr、traceback。
2. **图**：matplotlib → svg（`plt.show()` 被替换为发送图）；按主题给暗色样式。
3. **动态 html / canvas**：Python 调 `display_html(s)`，字符串放进**每块一个的输出 iframe**（`sandbox="allow-scripts"`，同样不透明源）；`<canvas>` + `<script>` 由此实现。
   不放进父页面：父页面的 `sanitize` 会剥掉脚本。

## 作用域与共享命名空间

- 一个作用域 = 一篇文档（pane 的 key）；AI 栏整个对话是一个作用域 `chat`。同一作用域里的块按**文中顺序**共享一个全局字典（`runPythonAsync(code, {globals})`）。
- 「从开头重执行到此」= 新建字典，按顺序跑到当前块。
- 超时（默认 30 s）：Pyodide 不能在没有跨源隔离时被中断 → 销毁并重建 iframe，所有作用域的命名空间丢失，状态栏提示；再按 Ctrl+Shift+Enter 即可恢复。
- 运行串行排队；滑块连续拖动时「最新者胜」，旧结果丢弃。

## 快捷键

只在代码块的编辑区聚焦时生效（Mac 用 Cmd 代替 Ctrl）：

| 键 | 动作 |
|---|---|
| Ctrl+Enter | 运行当前块 |
| Shift+Enter | 运行当前块，焦点跳到下一个 python 块（滚到可见；没有下一个就留在原处） |
| Ctrl+Shift+Enter | 从本作用域开头重执行到此块（新命名空间） |
| Ctrl+Shift+Enter（未聚焦任何块） | 全文执行：本作用域的所有块，从头到尾（作用域 = 鼠标最近停留 / 最近聚焦的 pane，默认左栏文档） |
| Esc | 退出编辑区（Tab 在编辑区内缩进，所以靠 Esc 离开，保证键盘可达） |

与现有键的关系：
- 全局的 `[ ] j k` 已经不在 `textarea` 里触发，不冲突。
- AI 栏输入框的 Ctrl+Enter 是"发送"，以**聚焦的元素**区分：块的编辑区里是运行，`input.say` 里是发送。
- 「未聚焦」的全文执行放在 `index.html` 的全局 `keydown` 里，沿用它的守卫（不在 dialog、不在输入控件、不在手机全屏聊天时）。

## 模块划分

- `src/pyrun.js`：沙箱 iframe 的创建、Pyodide 加载、协议、排队、超时重建。`export run(scope, code, opts)`。
- `src/pycell.js`：卡片组件（编辑区、工具条、输出、lil-gui）、`#|` 解析与改写、快捷键。
- `md.js`：`fence()` 里 `python` 语言 → 占位；`fill` 里挂载 `pycell`（沿用 `figs` / `lex` 的做法）。`live`（回复还在逐字输出）时保持纯代码，输出完成后才变成卡片。
- `index.html`：全局 keydown 里加「全文执行」；CSP 加 `'wasm-unsafe-eval'`。
- `kit.js`：`inf.SYS` 加两三行（见下）；`inf.PY`：超时、CDN 地址等常量。
- `vendor/lil-gui.*` + `lil-gui.LICENSE`；`src/ui.css` / `md.css`：卡片、面板的主题变量。
- `en.tsv`、README（中英）、`sw.js` 无需改（跨源 GET 已进 RES 缓存；Pyodide 体积大，注意 `RES_MAX`）。

## 给模型的提示（`inf.SYS` 追加，约这么长）

> A ```python block in your reply is runnable by the reader (numpy, matplotlib, pandas available; `plt.show()` displays a figure; `display_html(s)` shows html). Mark tunables with a trailing `#| 1..10` / `#| a b c` / `#| color`; a top-level `def btn_name():` becomes a button. Use it for visualizations and demos, keep each block self-contained.

## 与果壳（Nutshell）展开结合（设想）

`src/pyexpander.js` 已经是「链接 → 块下方展开」的宿主（`[:词](分类/文.md#标题)`、`[:词]` 脚注 / AI 答案，带递归、防循环、折叠动画）。python 卡片作为第二种展开内容放进同一个宿主，不另起一套：

- **`[:: 词](分类/文.md#章节)`**：展开成该章节里的 python 块（卡片，可编辑可运行），而不是静态文字。没有括号的 `[:: 可视化/可交互]` 让 AI 现写一个带 `#|` 控件的块，规则同 `[:词]`：流式、按 词 + 文章存缓存，右键重新生成（`prompt()` 给额外提示）。渲染成 `\(ツ)> 词`（md.js 已先占位，点击暂无反应）。
- **作用域**：展开块里的卡片算所在文档的作用域，按它在文中的位置（锚点段落）排序，共享该文档的命名空间；AI 栏回复里的仍是 `chat`。（待定：每个展开块是否各自独立作用域。）
- **永不自动运行**：展开只显示代码，运行仍要点 ▶ / 快捷键。
- **给阅读 Agent 的索引**：`grep "##sec 词"` 已能按章节名找到 `分类/文.md#标题`（所以 Agent 能链到已有章节，不必读文）。再加 `##py 词`：列出含 python 块的章节（`分类/文.md#标题` + 首行注释 / 变量名摘要），让 Agent 优先链接已有的可运行章节，而不是重写一份。
- **提示词**：`inf.SYS` 的 Nutshell 一行之后再加一句 `[:: 词](…)` 的用法；没有可链的章节时才写新的 python 块。
- **模块**：`pycell.js` 导出 `mount(el, src, scope)`；`pyexpander.js` 在 `::` 展开时调用它，与 `fill` 里直接挂载的块共用同一个组件。

## 分阶段

| 阶段 | 内容 | 通过标准 |
|---|---|---|
| 0 验证（先做，半天） | 沙箱 iframe + Pyodide + numpy/matplotlib，一个滑块驱动 `sin(freq*x)` | 记下冷启动耗时和下载量、重绘延迟；srcdoc 沙箱能从 CDN 加载 Pyodide；确认读不到父页面的 IndexedDB。**不行就停，回头看 JS-only 卡片** |
| 1 运行 + 卡片 | `pyrun.js`、`pycell.js`（可编辑、Ctrl+Enter、文本 / 图输出）、md.js 钩子、AI 栏可用 | 文档与回复里的 python 块都能点运行 |
| 2 可调 | `#|` 解析、lil-gui、字面量改写、`btn_*` | 拖滑块 → 源码里的数字变 → 图重画 |
| 3 快捷键与作用域 | Shift+Enter、Ctrl+Shift+Enter、全文执行、共享命名空间、超时重建 | 见下表的测试 |
| 4 收尾 | html / canvas 输出 iframe、`doc.md` 文件注入、提示词、README、en.tsv、打印样式 | 文章"词频图"之类的例子能跑 |

## 测试

`test/index.html` 是 mock 模型的黑盒测试，不适合拉 CDN。做法：

- `pyrun` 支持 mock 运行器（如 `?pyrun=mock`：按代码里的标记返回固定输出），测快捷键与调度：Ctrl+Enter 只跑一块、Shift+Enter 跳到下一块、Ctrl+Shift+Enter 按顺序跑到此块、未聚焦时全文执行、最新者胜、超时后命名空间重建。
- `parseTunables` / `setLiteral` 直接做断言：整数、浮点步长、下拉、取色、`btn_*`、保留行尾注释、字符串里含 `#|` 不误判。
- 真实 Pyodide 只做手动清单（阶段 0 和 4 各一次），不进自动测试。

## 风险

- **体积**：Pyodide + matplotlib 首次下载很大（数字待阶段 0 实测）。第一次点击前给提示；离线靠 sw 的 RES 缓存。
- **安全**：沙箱里的代码有网络（CSP 只放行 jsdelivr，pypi 默认**不放行**，需要时在设置里加开关）。它拿不到 token，但能读到被传入的文档文本。
- **UX**：textarea 叠加着色在滚动 / 换行时容易错位；先做等宽、不换行的版本。
- **手机**：没有 Ctrl 键，靠工具条的 ▶；lil-gui 的触控尺寸要放大。

## 待定（默认值先这样）

1. 点按钮后：只调用函数并显示其输出（默认），还是同时重跑整块？
2. 编辑过的代码是否按「文档 + 块序号」存进 localStorage？（默认：本页内存，有「还原」；不存。）
3. 要不要之后加一个把输出回传给模型的 `py` 工具？（默认：不加；走同一个宿主即可补上。）
4. AI 栏的作用域是整个对话共享一个，还是每条回复一个？（默认：整个对话。）
