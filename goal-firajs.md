# goal-firajs：静态 JS 的 Claude 工程风格与工具链

## 定位与闭环

零构建（no-build）、纯 ESM、以 `acorn` 单依赖为底座的 AI-Native 静态 JS 工程闭环（入口 `./tools/js.cjs` + `./tools/lib/{ast,layout,query}.cjs`）。把传统 TS + ESLint + Prettier + Bundler 的职责拆为三层：

1. **确定性机械规范（`pre-commit` 自动执行）**：`check` 门禁 + `fmt --write` 文本切片排版 + 注释守恒校验。
2. **结构化静态体检（CLI 喂给 Claude）**：`deps` / `exports` / `size` / `outline`，直接支持 `.html` 内联 `<script>`（空白填充保留原行号），输出紧凑文本与 `--json`。
3. **提交后人机整理仪式（`post-commit` 驱动）**：输出 `outline` 与 `>> To the AI:` 协议，让 AI 展示 `dup-class` 及 `up@L` / `down@L` / `stays@L`，询问人后再 `git commit --amend`。

```mermaid
flowchart LR
  Write["写代码 (人 / Claude)"] --> Pre["pre-commit"]
  Pre --> Check["js.cjs check<br/>解析 / ZWJ / 禁导 / export*"]
  Check --> Fmt["js.cjs fmt --write<br/>inline宏 → 顶层分型重排 → 注释守恒"]
  Fmt --> Commit["git commit"]
  Commit --> Post["post-commit<br/>js.cjs outline"]
  Post --> AI["Claude 读 dup-class / up / down / stays<br/>询问人后 amend"]
  Write -. 平时按需 .-> Q["js.cjs deps / exports / size<br/>模块依赖 · 环 · 死导入 · 拆分热点"]
```

核心设计取舍：
- **文本切片而非 AST 打印**：`layout.cjs` 按 Acorn offset 搬运顶层语句，保留语句内部紧凑排版，并用 `commentsOf(src) === commentsOf(text)` 做注释守恒硬门禁（丢一条注释即整批拒写）。
- **机械与判断分层**：只有绝对无副作用的 `view`/`fn` 自动上提；涉及加载顺序的 `init`/`initial` 不强行移动，交给 `outline` 计算依赖提示后由人决策。

---

## 设计判断（已定原则）

| 项 | 判断 | 理由 |
|---|---|---|
| ZWJ 哨兵（`va‍rs` / `mu‍t`） | **保留作为视觉特性** | `U+200D` 在 VS Code 中会产生高亮，方便人眼快速锚定声明分组与可变块 |
| 逗号哨兵（comma-first） | **保留** | 目标是确保每个声明项结构独立（首行无特殊格式，任意增删移动行互不牵连），而不是依赖事后格式化补救 |
| 假导出污染防护 | **`export *` / `Object.keys(mod)` 进 lint** | 与非法 ZWJ 标识符同等对待，在 `js.cjs check` 中静态禁止，隔离 `export const va‍rs` 进入运行时命名空间的风险 |
| 函数内 `let` 语义 | **拟强制 `let` 走 `const` 语义，`let mut,` 才是真 `let`** | 顶层已受 `fmt`/`outline` 控制，函数内拟通过工具链 autofix + lint 约束（期望每函数仅允许 1 次可变块，细则见下文评估） |

---

## 顶层布局规范

文件顶层抽象为 **5 种声明类 + 1 种编译期宏**：

| 类别 | 识别规则 | 排版行为 |
|---|---|---|
| `view` | 首字母大写且非全大写（如 `Bar`） | 若求值无副作用（`lazy`），提升至 `import` 之后 |
| `fn` | 函数表达式 / 普通 `function`（无 `this`/`arguments`/`new.target`/generator） | 改写为箭头函数 declarator，排在 `view` 之后 |
| `init-table` | 字面量、`{}`、`[]` | 保持原相对顺序，同类合并 |
| `init` | 其他 `const`（含调用、表达式、`await`） | 保持原相对顺序，同类合并 |
| `initial` | `let`（模块可变状态） | 保持原相对顺序，同类合并 |
| `init-must-inline` | 手写标记，仅允许字面量或 `a.b.c` 链 | Pass 1 静态内联到使用处并删去声明 |

### 示例

转换前：

```js
import { app } from './store.js'

const
  vars = 'init-must-inline'
, MS = 120

let timer
const ROW = 36
function reset() { clearTimeout(timer) }
export const Bar = { view: () => m('nav', ROW) }
export function ping() { timer = setTimeout(reset, MS) }
```

`node tools/js.cjs fmt --write` 之后：

```js
import { app } from './store.js'

export const
  va‍rs = 'view'
, Bar = { view: () => m('nav', ROW) }

export const
  va‍‍rs = 'fn'
, ping = () => { timer = setTimeout(reset, 120) }

const
  va‍‍‍rs = 'fn'
, reset = () => { clearTimeout(timer) }

let
  va‍‍‍‍rs = 'initial'
, timer

const
  va‍‍‍‍‍rs = 'init-table'
, ROW = 36
```

---

## 拟议扩展：函数内 `let` 不可变 + `let mut, a = 1`

### 对 Claude 的影响评估（是否降智）

规则本身不会让 Claude 降智，但以下三点会显著抬高误判与返工率，设计时需避开：

1. **同一文件内 `let` 语义分裂（最大风险）**：若顶层保持 `const` = 不可变、`let`（`initial`）= 可变，而函数内反过来变成 `let` = 不可变、`let mut,` = 可变，同一文件里 `let` 语义互反，长对话下 Claude 极易混淆。
2. **假变量 `mut` 触发死代码清理本能**：`let mut, a = 1` 在语法上是未使用的 `mut = undefined`，Claude 重构时可能顺手删掉或按普通 `let` 直接重赋值。用带 ZWJ 的 `mu‍t` 可与顶层 `va‍rs` 形成统一哨兵体系，显著降低误删概率。
3. **跨会话上下文缺失时的信号损失**：全量 `const` 洗成 `let` 后，未注入规则说明的新会话 / 子 agent 失去词法级 `const` 信号，需要扫作用域确认是否被重赋值。

### 工具链工作模式对比

| 模式 | 工作方式 | 对 Claude 的影响 | 价值 |
|---|---|---|---|
| **A. Formatter 推导模式** | 正常写标准 `const`/`let`；`fmt` 静态分析绑定是否重赋值：未重赋值 → `let`，有重赋值 → 自动标 `let mut,` | **零降智、零返工**；写代码沿用标准 JS 先验，读代码享受统一视觉 | 100% 诚实的真可变性视觉标注 |
| **B. Lint 拦截模式** | `const` 自动洗成 `let`；**不自动加 `mut`**；无 `mut` 的 `let` 被重赋值时 `check` 报错要求显式声明 | 偶尔撞 `pre-commit` 后秒改；依赖自解释错误文案 | 真正防住意外重赋值（Rust 式显式可变） |

**推荐折中**：`const` 自动洗成 `let`（兼容 Claude 写 `const` 的习惯），仅 `let mut,`（或 `let mu‍t,`）允许重赋值；`check` 报错直接给修复范式，例如：
`src/foo.js:12:4: 'x' is reassigned; declare it in 'let mu‍t, x = ...'`

### “每函数仅允许 1 次 `let mut,`” 的 4 个硬冲突

对照现有 `src/` 代码，硬限制“全函数只能写 1 次”会撞上真实语义问题：

1. **`for` 循环头无法合并，且 `for-of` / `for-in` 语法不支持哨兵**：
   - `src/kit.js:68`、`src/io/changes.js:16`、`src/io/docs.js:38` 存在嵌套 `for (let i = 0; ...)` 及循环内闭包，每次迭代需要独立绑定，不能提到函数顶。
   - `for (let mut, x of xs)` 是非法 JS 语法（`for-of`/`for-in` 只允许单 declarator）。
2. **强行提升作用域会制造脏状态 bug**：
   - 如 `src/store.js:45` 的 `for (const r of tried) { let j; try { j = JSON.parse(...) } catch {} if (j) ... }`，把 `j` 提到循环外会导致失败迭代读到上一轮残留值。
3. **初始化依赖顺序冲突**：
   - `src/fmt/pyexpander.js:43,106,117`、`src/io/changes.js:11,17` 等大量“先算不可变中间值，再初始化可变变量”的写法，强制合并到函数顶会制造未初始化窗口与多余赋值。
4. **嵌套箭头函数的 `mut` 遮蔽**：内外层函数各含 `let mut,` 时，内层必然遮蔽外层，后续 `no-shadow` 检查需豁免哨兵名。

**收敛建议**：
- 必须放行 `for (...)` 循环头（`for-of`/`for-in` 绑定若在循环体内重赋值再报错）。
- “全函数仅 1 次”建议改为**每块级作用域至多 1 次**，或作为 `outline`/软告警而非硬报错。
- 哨兵统一采用 ZWJ 风格（`mu‍t`）并与顶层 `let` 语义保持一致（消除顶层与函数内的 `let` 语义分裂）。

### 重赋值静态分析实现清单

`tools/lib/ast.cjs` 当前按名字近似判断作用域，重赋值 lint 需升级精度：

1. **词法绑定解析**：按声明节点建立绑定表，避免同名局部变量重赋值误伤外层 `let`。
2. **完整写操作覆盖**：除 `AssignmentExpression` 外，必须覆盖 `UpdateExpression`（`++x` / `x--`）、解构赋值（`[a, b] = ...` / `({ a } = ...)`，复用 `patIds(node.left)`）、无声明的 `for (x of xs)` / `for (x in o)`。
3. **禁止非 `mut` 的无初值声明**：非 `for-in`/`for-of` 的裸 `let x` 永为 `undefined`，`check` 直接报错。
4. **禁止读写哨兵**：禁止任何代码读取或赋值给 `mut` / `mu‍t`；`check` 仅允许它出现在声明首项。
5. **跨闭包写入**：内层箭头函数/回调中对外部 `let` 的重赋值必须计入外层绑定的写操作。

---

## 已知问题与隐患

### A. 现有 `tools/lib/` 实现中的 Bug 与盲区

1. **单字母大写误判为 `view`**（`tools/lib/layout.cjs:20`）
   - `isView` 仅排除长度 ≥ 2 的全大写常量，导致 `src/store.js:10-12` 的 i18n 标签函数 `T` 被归类为 `export const va‍rs = 'view'`。
   - 建议改为 `/^[A-Z][a-z]/`（至少两位且第二位小写）。
2. **`lazy()` 未检查计算属性键**（`tools/lib/layout.cjs:19`）
   - `const X = { [setup()]: () => {} }` 的计算键求值有副作用，但当前只检查属性 `value` 是否为函数，仍会错误提升到顶部。
3. **`init-must-inline` 三个边界问题**（`tools/lib/layout.cjs:29-40`）
   - **带注释必炸**：`L31` 整段删除标记声明；若块内有任何注释，`format()`（`L90-91`）会报 `the rewrite would lose N comment(s)` 拒绝写入。
   - **缺少优先级括号**：`L40` 直接文本替换，例如 `NEG = -1` 替换进 `NEG ** 2` 会生成非法语法 `-1 ** 2`。
   - **静默忽略 `export const`**：`L29` 只匹配未导出的 `VariableDeclaration`，误写成 `export const` 时既不展开也不报错。
4. **ASI（自动分号插入）拼接隐患**（`tools/lib/layout.cjs:79-81`）
   - `fmt` 输出的 `const`/`let` 末尾不带 `;`。若紧跟其后的 `raw` 语句以 `(`、`[`、`` ` ``、`/`、`+`、`-` 开头（如 `[a, b].forEach(...)` 或 IIFE），会静默拼接成属性访问或函数调用，且仍能通过 `parse()`。
   - 建议输出该类 `raw` 语句前若前一条语句无分号，自动补前置 `;`。
5. **`deps` 缺失导入不返回失败码**（`tools/lib/query.cjs:116`）
   - `fail: bad.length > 0` 未计入 `unresolved.length > 0`，导入不存在的相对路径时进程仍 exit 0。
6. **`outline` 移动判定过严 / 过松并存**（`tools/lib/query.cjs:39`）
   - `up` 用 `meet(x.all, g.own)` 拦截：若中间语句仅在函数体内懒引用 `g.own`，上移其实是安全的，当前会误报 `stays`。
   - `side` 仅检查共享顶层标识符，无法察觉 DOM / `localStorage` / 跨模块对象变异的隐式顺序依赖（当前靠人肉审核兜底）。
7. **`SwitchStatement` 块作用域遗漏**（`tools/lib/ast.cjs:54`）
   - `declaredIn` 未处理 `switch` 主体内直接声明的 `const`/`let`。
8. **Hook 脚本路径未加引号**（`.githooks/pre-commit:8-9`、`.githooks/post-commit:5`）
   - `$files` 直接展开，目录或文件名含空格时会拆词失败。

### B. 语义与工程级隐患

1. **`export const va‍rs` 的运行时命名空间泄漏**
   - `query.cjs:75` 过滤掉了 `isMarker`，但 JS 运行时仍真实导出了 `va\u200drs` 等属性；一旦代码使用 `export * from`、`import * as M` 后遍历 `Object.keys(M)` / `for..in` / `{ ...M }`，哨兵会泄漏甚至造成重名冲突。
   - **对策**：纳入 `js.cjs check` 静态禁止（`ExportAllDeclaration`、对 namespace import 的 `Object.keys/values/entries` / spread / 动态下标访问）。
2. **`function` 改写为 `const` 箭头函数放大循环依赖 TDZ 风险**
   - 失去函数提升后，任何静态循环导入都更容易触发 Temporal Dead Zone 运行时崩溃。
   - **对策**：将 `deps --cycles` 与 `unresolved` 纳入 `check` / `pre-commit` 门禁（支持显式注释豁免）。
3. **局部遮蔽顶层符号（已发生过的真实 bug）**
   - 仓库历史 `6b1df4b` 已出现局部 `log` 遮蔽顶层 `log()` 的问题；纯 JS 下 AI 极易重复踩坑。
   - **对策**：在 `check` 增加局部遮蔽顶层 `fn`/`import` 的 `no-shadow` 规则（豁免 `va‍rs`/`mu‍t` 哨兵）。

---

## 演进优先级（Checklist）

1. **补齐 `js.cjs check` 门禁**
   - 禁止 `export *` 及对 namespace import 的 `Object.keys`/`Object.entries`/`Object.values`/spread（与非法 ZWJ 同级）。
   - 加入局部遮蔽顶层 `fn`/`import` 的 `no-shadow` 检查。
   - 将缺失导入（`unresolved`）与静态循环依赖（`cycles`）升级为可门禁失败项。
2. **修补 `layout.cjs` / `ast.cjs` 边界 bug**
   - 修正 `isView`、补充 `lazy()` 计算键检查、处理 ASI 前置 `;`、修复 `SwitchStatement` 作用域、明确 `init-must-inline` 括号与注释策略（或拆为显式 `fmt --inline`）。
3. **试点函数内 `let` / `let mu‍t,` 规则**
   - 实现词法绑定级重赋值分析；放行 `for` 头；先在 1–2 个文件实测 Claude 多轮编辑的撞墙率，再决定全仓推行与“每块/每函数 1 次”的严格度。
4. **轻量模块契约 + 工具自测**
   - 核心状态模块顶部约定固定注释（如 `@typedef` / `// shape:`）并由 `outline`/`exports` 摘录，防跨文件字段漂移。
   - 为 `tools/js.cjs` 配最小 fixture 自测：验证 `fmt(fmt(x)) === fmt(x)` 幂等性、注释守恒、ASI、`inline` 优先级、`export *`/ZWJ/`no-shadow`/重赋值 lint。
