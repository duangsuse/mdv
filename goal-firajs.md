# goal-firajs：静态 JS 的 Claude 工程风格与工具链

## 定位与闭环

开发零构建（no-build）、发布期可临时脱糖、纯 ESM、以 `acorn` 单依赖为底座的 AI-Native 静态 JS 工程闭环（入口 `./tools/js-fira` + `./tools/lib/{ast,layout,query}.cjs`）。把传统 TS + ESLint + Prettier + Bundler 的职责拆为三层：

1. **确定性机械规范（`pre-commit` 自动执行）**：`check` 门禁 + `fmt --write` 文本切片排版 + 注释守恒校验。
2. **结构化静态体检（CLI 喂给 Claude）**：`deps` / `exports` / `size` / `outline`，直接支持 `.html` 内联 `<script>`（空白填充保留原行号），输出紧凑文本与 `--json`。
3. **提交后人机整理仪式（`post-commit` 驱动）**：输出 `outline` 与 `>> To the AI:` 协议，让 AI 展示 `dup-class` 及 `up@L` / `down@L` / `stays@L`，询问人后再 `git commit --amend`。

```mermaid
flowchart LR
  Write["写代码 (人 / Claude)"] --> Pre["pre-commit"]
  Pre --> Check["js-fira check<br/>解析 / 哨兵 / 可变性 / 私有状态_ / imported: / TDZ / 环 / 遮蔽"]
  Check --> Fmt["js-fira fmt --write<br/>关键字归一化 → 顶层分型重排 → export 列表 → 注释守恒"]
  Fmt --> Commit["git commit"]
  Commit --> Post["post-commit<br/>js-fira outline"]
  Post --> AI["Claude 读 dup-class / up / down / stays<br/>询问人后 amend"]
  Write -. 平时按需 .-> Q["js-fira deps / exports / size<br/>模块依赖 · 环 · 死导入 · 拆分热点"]
  Write -. 发布构建 .-> Run["js-fira run vite build<br/>临时脱糖 args→class → 执行命令 → 还原文件"]
```

核心设计取舍：
- **文本切片而非 AST 打印**：`layout.cjs` 按 Acorn offset 搬运顶层语句，保留语句内部紧凑排版，并用 `commentsOf(src) === commentsOf(text)` 做注释守恒硬门禁（丢一条注释即整批拒写）。
- **机械与判断分层**：求值时不跑任何代码的声明（惰性）才自动上提；`init` / `init-mut` 涉及加载顺序，不移动，交给 `outline` 计算依赖提示后由人决策。
- **顶层 `const` / 函数内 `let`，可变性显式**：顶层不可重绑定段一律用 `const`，只有 `init-mut` 用 `let`；函数内全用 `let`，能被写的绑定必须带 `mu‍t` 标记，由 `check` 拦截。

---

## 设计判断（已定）

| 项 | 判断 | 理由 |
|---|---|---|
| 声明关键字 | 顶层不可重绑定用 `const`，仅 `init-mut` 用 `let`；函数内只用 `let`（`fmt` 洗掉函数内 `const`） | 与 Rust 对齐（模块级 `const`/`fn`/`struct`，函数体 `let`/`let mut`）。顶层不出现裸 `let`，无语义分裂，且保留引擎对顶层重赋值的原生报错；函数内 `const` → `let` 不改变 TDZ、块作用域与 `for-of` 每轮独立绑定 |
| 可变性 | 显式声明，`check` 拦截，工具不自动补 | 顶层重绑定由引擎 `const` + `check` 双重兜底，变更调用与函数内可变性由 `check` 拦截；自动补只剩标注、没有保护 |
| 可变标记 | 顶层用类名 `init-mut` / `init-mut-subtree`（豁免 `mu‍t,`）；函数内用 `let mu‍t,` | 类名共享 `init` 前缀，可前缀 grep |
| `mu‍t` 次数 | 不限；同一块内多次由 `fmt` 用 ZWJ 编号 | 「每函数 1 次」的来源只是 JS 禁止同块重复声明；编号后不必为它提升作用域 |
| ZWJ 哨兵（`va‍rs` / `mu‍t`） | 保留作为视觉特性 | `U+200D` 在 VS Code 中会产生高亮，方便人眼快速锚定声明分组与可变块 |
| 逗号哨兵（comma-first） | 保留 | 每个声明项结构独立（首行无特殊格式，任意增删移动行互不牵连） |
| 导出 | 每文件一条 `export { … }` 列表，`fmt` 把 `export let/const/function` 收拢进去 | 哨兵从构造上不被导出，不需要 lint；同类不再按是否导出拆成两段。代价：导出名写两遍，声明处看不出是否公开 |
| `init-must-inline` | 移出声明类，改成显式命令 `fmt --inline NAME` | 它是一次性重构动作，不是声明的属性 |
| 循环依赖 / 缺失导入 | 进 `check` 门禁 | `function` 改写成箭头后失去提升，这是改写的前提 |
| 局部遮蔽 | `check` 加 `no-shadow`（豁免哨兵名） | 仓库历史 `6b1df4b` 已出现局部 `log` 遮蔽顶层 `log()` |
| ASI | `fmt` 在以 `(` `[` `` ` `` `/` `+` `-` 开头的裸语句前补 `;` | 静默改语义且仍能通过 `parse()` |
| `args` 工厂类 | `const va‍rs = 'args'` 写 `(A, B) => new class { … }`；开发直跑，发布由 `js-fira run` 脱糖为标准 `class` | 免去 `constructor` 与 `this.#x` 样板，开发保持零构建，生产消除每次实例化新建类与闭包的开销 |
| `js-fira run` | 临时原地改写需脱糖的文件，命令结束（含失败与信号中断）后还原 | 不引入源码/产物双目录与构建缓存，保持仓库里始终是原生可运行源码 |
| 私有模块状态 | 非导出的 `init` / `init-mut` / `init-mut-subtree` 必须 `_` 前缀，由 `check` 拦截、不自动改名 | 在函数体内一眼区分模块级状态与局部变量，补足 `export { … }` 的可见性信号；豁免 `view`/`args`/`fn`/`fn-delayed`/`init-table` 避免污染 `{ flash, paneOf }` 门面对象简写与常量名 |
| `fn-delayed` | 顶层 `async` 函数归入 `fn-delayed`；手写放进该类的返回 Promise 普通函数 `fmt` 保留不降级 | I/O 与异步边界视觉分离，`rg "rs = 'fn"` 搜全函数、`rg "rs = 'fn-delayed'"` 搜全部异步入口；避免强行 `async` 破坏 Promise 缓存去重 |
| `imported:` 块 | 模块加载副作用统一收拢在文件尾部的 `imported: { … }` 或 `imported: await (async () => { … })()` | 声明区与执行区彻底分离，消除 `init*` 被裸语句切碎；标签语法天然免疫 ASI；`rg '^imported:'` 一键搜全仓加载副作用 |
| 顶层调用图 TDZ | `check` 沿顶层非惰性语句（含 `imported:`）的 `fn`/`fn-delayed` 调用图检查前向引用 | `fn` 上提后在模块加载期被调用易踩 TDZ，静态兜底比人工标注可靠 |

---

## 顶层布局规范

文件顶层固定顺序：`import` → `export { … }` → `view` → `args` → `fn` → `fn-delayed` → `init-table` → 惰性的 `init-mut-subtree` → 其余按原相对顺序 → `imported:`。同类相邻声明合并成一条 `const`（仅 `init-mut` 为 `let`），首行是类标记。

| 类 | 关键字 | 归类 | 门控 | 移动 | 允许的写 |
|---|---|---|---|---|---|
| `view` | `const` | `fmt` 推导 | 名字匹配 `/^[A-Z][a-z]/`（非 `args`） | 初值惰性时上提，否则留原位 | 无 |
| `args` | `const` | `fmt` 推导（优先于 `view`） | 初值形如 `(...) => new class { … }` | 上提 | 无 |
| `fn` | `const` | `fmt` 推导 | 初值是同步函数（非 `args`）；`function` 声明在参数与函数体都无 `this` / `arguments` / `new.target` 且非 generator 时改写为箭头 | 上提 | 无 |
| `fn-delayed` | `const` | `fmt` 推导（`async`）；手写非 `async` 保留 | 初值是 `async` 函数（含可改写的 `async function`），或手写归入的返回 Promise 函数 | 上提 | 无 |
| `init-table` | `const` | `fmt` 推导 | 初值惰性 | 上提 | 无 |
| `init` | `const` | `fmt` 推导 | 其余 | 留原位 | 无 |
| `init-mut-subtree` | `const` | 手写，`fmt` 保留 | 无 | 初值惰性或是空容器时上提，否则留原位 | 变更调用（`.push` / `.set` …） |
| `init-mut` | `let` | 手写，`fmt` 保留 | 无 | 留原位 | 重绑定 |

- **惰性**：字面量（含正则、无插值模板、`-1` 这类一元字面量）、函数，以及只由它们组成的数组 / 对象字面量；不读任何标识符，无 spread，无计算键。`view`、`init-table`、`init-mut-subtree` 共用这一个谓词。
- **空容器**：`[]`、`{}`、无参的 `new Map()` / `new Set()` / `new WeakMap()` / `new WeakSet()`。
- **手写类**：写 `let vars = 'init-mut', _timer` 或 `const vars1 = 'init-mut-subtree', _seen = new Set()`（一个文件里第二个标记写 `vars1`），或直接把 `, name = …` 加进已有的段；`fmt` 改成 ZWJ 哨兵、重新编号，并按类归一化 `const` / `let`。
- 一个名字只属于一个类：既要重绑定又要变更调用的绑定不存在，见下文冲突。
- **私有状态 `_` 命名**：非导出的 `init` / `init-mut` / `init-mut-subtree` 绑定必须以 `_` 开头（如 `_cache`、`_refs`、`_mounted`）；`view` / `args` / `fn` / `fn-delayed` / `init-table` 与导出绑定不加 `_`。由 `check` 拦截，`fmt` 永不自动重命名。
- **尾部 `imported:` 块**：每文件至多 1 个，必须位于文件末尾；`imported:` 之外禁止裸顶层副作用语句（表达式语句、`if`、`for`、`await` 等）。同步用 `imported: { … }`，异步用 `imported: await (async () => { … })()`；块内禁止导出声明。若 `init` 声明依赖异步加载结果（如 `src/store.js` 的 `ns`），改为 `export let`（活绑定）并在 `imported:` 中赋值。

前缀 grep：

| 命令 | 找到 |
|---|---|
| `rg "rs = 'fn"` | 全部顶层函数（同步 + 异步） |
| `rg "rs = 'fn-delayed'"` | 全部顶层异步函数边界 |
| `rg "rs = 'init"` | 全部数据声明 |
| `rg "rs = 'init-mut"` | 全部顶层可变状态 |
| `rg "rs = 'init-mut-subtree'"` | 内容可变的容器 |
| `rg "rs = 'init-mut'"` | 可重绑定的绑定 |
| `rg 'let mu\x{200d}+t,'` | 函数内的可变声明 |
| `rg '^imported:'` | 全部模块加载期副作用 |

### 示例

转换前：

```js
import { app } from './store.js'

const MS = 120
let vars = 'init-mut', _timer
const vars1 = 'init-mut-subtree', _seen = new Set()
function reset() { clearTimeout(_timer) }
async function sync() { await fetch('/ping') }
export const Bar = { view: () => m('nav', MS) }
export function ping() { _seen.add(Date.now()); _timer = setTimeout(reset, MS) }
imported: {
  addEventListener('beforeunload', reset)
}
```

`node tools/js-fira fmt --write` 之后：

```js
import { app } from './store.js'

export {
  Bar,
  ping,
}

const
  va‍rs = 'view'
, Bar = { view: () => m('nav', MS) }

const
  va‍‍rs = 'fn'
, reset = () => { clearTimeout(_timer) }
, ping = () => { _seen.add(Date.now()); _timer = setTimeout(reset, MS) }

const
  va‍‍‍rs = 'fn-delayed'
, sync = async () => { await fetch('/ping') }

const
  va‍‍‍‍rs = 'init-table'
, MS = 120

const
  va‍‍‍‍‍rs = 'init-mut-subtree'
, _seen = new Set()

let
  va‍‍‍‍‍‍rs = 'init-mut'
, _timer

imported: {
  addEventListener('beforeunload', reset)
}
```

`export` 列表每行一个名字、尾逗号：没有哨兵可放，尾逗号同样让每行格式一致。

---

## 可变性：一条规则

绑定可被写，当且仅当它的声明带可变标记。写分两种，分开检查：

| 写 | 形式 |
|---|---|
| 重绑定 | `x = …`、`x += …`、`x++`、解构赋值（`[x] = …` / `({ x } = …)`）、无声明的 `for (x of …)` / `for (x in …)` |
| 变更调用 | `x.m(…)`，`m` ∈ `push pop shift unshift splice sort reverse fill copyWithin set add delete clear`；只看直接接收者 `x` |

| 位置 | 声明 | 重绑定 | 变更调用 |
|---|---|---|---|
| 顶层 | `const`：`view` / `args` / `fn` / `fn-delayed` / `init-table` / `init` | ✗ | ✗ |
| 顶层 | `let`：`init-mut` | ✓ | ✗ |
| 顶层 | `const`：`init-mut-subtree` | ✗ | ✓ |
| 函数内 | `let x = …` | ✗ | ✗ |
| 函数内 | `let mu‍t, x = …` | ✓ | ✓ |
| `for (;;)` 头 | `for (let i = 0; …)` | ✓（隐式，不写哨兵） | ✗ |
| `for-of` / `for-in` 头、函数参数、`catch` 参数 | — | ✗ | ✗ |
| `import` | — | ✗（语言保证） | 随导出方声明的类 |

- **自家方法豁免**：接收者的初值是对象字面量且自身定义了同名键时不算变更调用（`kv = { get, set }` 上的 `kv.set(…)`）。
- **无初值的声明必须带可变标记**（`for-of` / `for-in` 头除外）：裸 `let x` 不被写就永远是 `undefined`。
- **需要改参数或 `for-of` 变量时**在函数体内另声明：`let mu‍t, t = token`。

```js
let tally = xs => { let mu‍t, total = 0
  for (let x of xs) total += x
  let mu‍‍t, seen = new Set()
  for (let x of xs) seen.add(x)
  return [total, seen.size] }
```

### `fmt` 自动做的，与不做的

- 关键字归一化：顶层 `init-mut` 归 `let`，其余顶层类归 `const`；函数内 `const` → `let`。
- 手写的 `mut` / `vars` / `varsN` → ZWJ 哨兵并编号：`va‍rs` 按文件顺序，`mu‍t` 按同一块内的顺序。
- 多余的标记摘掉（对应 rustc 的 `unused_mut`）：
  - 函数内 `mu‍t`：整条声明里没有任何名字被重绑定、被变更调用、被属性赋值（`x.k = …` / `x[k] = …` / `delete x.k`）时摘掉；只要一个名字需要就整条保留。
  - 顶层 `init-mut`：有初值且全文件无重绑定的项退回推导类（并随推导类转为 `const`）。导入方不能重绑定，单文件判断是精确的。
  - 顶层 `init-mut-subtree`：不自动降级（别名和跨模块的写看不全），由 `outline` 报「未见写入」。
- 永不自动添加可变标记。摘除判据比强制判据宽：强制只看变更调用，摘除还算上属性赋值，手写的标注只要有任何写就保留。

### `check` 报错文案

```
src/foo.js:12:4: 'x' is reassigned; declare it in 'let mu‍t, x = ...'
src/foo.js:15:2: 'out' is mutated (.push); declare it in 'let mu‍t, out = ...'
src/foo.js:30:0: '_timer' is reassigned; move it under let va‍rs = 'init-mut'
src/foo.js:31:0: '_seen' is mutated (.add); move it under const va‍rs = 'init-mut-subtree'
src/foo.js:35:0: 'cache' is private module state (init-mut-subtree); rename to '_cache'
src/foo.js:40:6: 'x' has no initial value; declare it in 'let mu‍t, x'
src/foo.js:48:0: top-level side effect must be inside trailing 'imported:' block
src/foo.js:52:0: 'load()' reads '_mounted' declared later at line 60 (TDZ risk)
```

### 实测影响（`src/` 一次性 AST 扫描）

按词法作用域解析。格式为「处 / 名」；名字按「文件:名字」去重，是绑定数的下界。

| 现声明 | 重绑定 | 变更调用 | 属性赋值（不强制） |
|---|---|---|---|
| 顶层 `const` | 0 | 35 / 16 | 61 / 23 |
| 顶层 `let` | 56 / 30 | 1 / 1 | 0 |
| 函数内 `const` | 0 | 42 / 25 | 76 / 29 |
| 函数内 `let` | 129 / 92 | 2 / 2 | 20 / 5 |
| `for (;;)` 头 | 13 / 12 | 0 | 0 |
| 函数参数 | 4 / 4 | 0 | 35 / 12 |
| `for-of` / `for-in` 头 | 0 | 0 | 3 / 2 |
| `import` | — | 14 / 8 | 95 / 21 |

- **顶层**：15 个名字要移入 `init-mut-subtree`（16 个里 `src/io/sh.js` 的 `kv` 属自家方法豁免）；现有 `'initial'` 段整体改名 `init-mut`。
- **函数内**：25 个名字的 `const` 要加 `mu‍t`，典型是 `out.push` 累加器。
- **参数**：重绑定 4 处要改（`src/chat/chat-api.js:96` `token`、`src/chat/chat.js:63` `name`、`src/fmt/md.js:167` `h`、`src/kit.js:216` `el`）；参数与 `for-of` 头上的变更调用为 0，规则统一适用不产生返工。
- **`import`**：8 个「文件:名字」里 7 个是 `kv.set` / `sh.set`（自家方法豁免），跨模块变更只有 `src/chat/chat.js` 的 `made.clear`。
- **冲突 1 处**：`src/io/docs.js:119` 的 `refs` 既被重绑定（`refs = null` / `refs = new Map()`）又被 `refs.set`。留在 `init-mut`，在函数内用 `let mu‍t, r = new Map()` 建好再 `refs = r`。

### 已接受的代价

1. **`check` 是函数内与变更调用的唯一防线**：顶层重绑定仍有引擎 `const` 兜底，但函数内重赋值与所有变更调用全靠静态分析，漏一处即静默放行；`git commit --no-verify` 整体绕过。
2. **函数内 `const` 词法信号消失**：未注入规则的新会话 / 子 agent 在函数体内看不到 `const`，要靠 `mu‍t` 标记的有无判断，靠报错文案自解释（顶层仍保留 `const` / `let` 区分）。
3. **`mu‍t` 是语法上未使用的变量**：重构时可能被当死代码删掉。`check` 只允许哨兵出现在声明首项，禁止读写；ZWJ 高亮降低误删概率。
4. **只查直接接收者**：别名（`let a = x; a.push(1)` 会报错，但 `a.k = 1` 不会）和深层路径（`x.a.push()`）查不到，这点不如 Rust。

### 待定：属性赋值是否强制

`hosts[name] = dom`、`app.tldr = …` 这类写目前不强制标记，`{}` 字典（`ids`、`hosts`、`scrolling`）只能靠手工放进 `init-mut-subtree`。倾向只在顶层强制（23 个名字，另有 `import` 侧 95 处随导出方的类放行）；函数内再加 25 个名字，参数上有 35 处，强制就得给参数发明可变标记。


---

## `args` 类与构建期脱糖（`js-fira run`）

用闭包参数 + 匿名类表达式写出无样板的值对象 / 轻量类，开发期浏览器原生直跑，发布期由 `js-fira run <cmd>` 临时脱糖为标准顶层 `class` 再交由构建工具打包。

### 写法与脱糖结果

源码（单行方法用箭头字段，多行方法直接写标准方法 `f() {}`）：

```js
const
  va‍rs = 'args'

, Pair = (A, B) => new class {
    swap = () => Pair(B, A)
    fst  = () => A
    fmt(sep) {
      let s = `${A}${sep}${B}`
      return s
    }
  }

, Str = (s) => new class {
    len  = () => s.length
  }
```

`js-fira run vite build` 期间临时改写为：

```js
class _Pair {
  #A; #B
  constructor(A, B) { this.#A = A; this.#B = B }
  swap() { return Pair(this.#B, this.#A) }
  fst() { return this.#A }
  fmt(sep) {
    let s = `${this.#A}${sep}${this.#B}`
    return s
  }
}
class _Str {
  #s
  constructor(s) { this.#s = s }
  len() { return this.#s.length }
}

const
  va‍rs = 'args'
, Pair = (A, B) => new _Pair(A, B)
, Str = (s) => new _Str(s)
```

变换规则：
- 仅处理顶层 `args` 段中形如 `Name = (params) => new class { … }` 的声明；内部类名生成 `_Name`（若同文件存在同名冲突则追加后缀）。
- 工厂参数收集为私有字段 `#param` 并在 `constructor` 中赋值；复用词法绑定表，仅替换实际解析到工厂参数的标识符，避开方法内的局部遮蔽。工厂参数不可重绑定（已由「可变性」规则保证），无需考虑写回。
- 箭头字段方法 `m = (ps) => expr` 改写为原型方法 `m(ps) { return expr }`（块体箭头保留原体）；多行标准方法 `f(ps) { … }` 保持原型方法。

### 保持 dev / prod 语义一致的门禁（`check`）

1. **方法内禁止 `function`**：`args` 类的方法体（含箭头字段与标准方法）内禁止普通 `function` 声明与 `function` 表达式，避免内层 `this` 重绑导致替换后的 `this.#param` 失效；嵌套回调一律用箭头函数。
2. **禁止方法解绑**：原生箭头字段捕获闭包，解绑后仍可调用，但脱糖为原型方法后会因丢失 `this` 报 `TypeError`。`check` 对 `args` 实例的方法解绑一律报错，仅允许直接成员调用 `p.m(…)`：
   - 解构方法：`let { swap } = p`
   - 取值不调用：`let f = p.swap`、`xs.map(p.fst)`、`return p.fst`
   - 静态跟踪边界：跟踪直接由 `Name(…)` 初始化的绑定及显式可知来源（如同类方法返回）；无类型 JS 下跨动态别名/不透明对象的解绑无法 100% 静态穷举，作为规则契约禁止。
3. **不依赖方法可枚举性**：dev 下箭头字段在实例自有属性上可枚举，prod 下原型方法不可枚举；禁止对 `args` 实例执行 `Object.keys` / `{ ...p }` / `JSON.stringify`。

### `js-fira run <cmd>` 临时改写与还原

1. 扫描目标源码（如 `src/`），仅收集包含 `args` 段的待脱糖文件；若检测到上次异常中断残留的还原清单，先报错或按 `--recover` 还原，不叠加二次改写。
2. 将待改写文件的原始字节写入临时备份清单（带路径与内容快照），原地写入脱糖结果。
3. 以子进程执行 `<cmd>`（如 `vite build`），透传 stdio 与退出码。
4. 无论子进程成功、失败，还是进程收到 `SIGINT` / `SIGTERM` / 未捕获异常，都在退出前逐文件还原原始字节并清理备份清单，确保工作区零残留。
---

## 写操作静态分析实现清单

`tools/lib/ast.cjs` 当前按名字近似判断作用域。JS 是词法作用域，「最近的、声明了该名字的祖先作用域」就是精确绑定，不需要引入 `eslint-scope`：

1. **绑定表**：`declaredIn` 从 `Set<name>` 改成 `name → 声明节点`，才能判断声明是否以哨兵开头、属于哪个类；补 `SwitchStatement`（`scopeNode` 与 `declaredIn` 都漏了）和顶层 `Program`。
2. **写操作穷举**：`AssignmentExpression`（左侧过 `patIds`）、`UpdateExpression`、无声明的 `for-in` / `for-of` 左侧；变更调用是 `CallExpression`，其 callee 为非计算 `MemberExpression`、属性名在列表内、对象是 `Identifier`。
3. **解析不到绑定的写一律报错**，不放行（`src/` 当前对全局名的重绑定与变更调用均为 0）。
4. **闭包内的写计入外层绑定**：按词法解析后自然成立。
5. **`import` 的变更调用**：跨文件取导出方声明的类与初值（`src/` 的 30 条 `import` 全是相对路径）。
6. **哨兵**：`mu‍t` / `va‍rs` 只能出现在声明首项，禁止读写；手写的普通 `mut` 作首项且无初值时视为哨兵。
7. **`check` 在函数内把 `const` 当 `let` 处理**：`pre-commit` 先 `check` 后 `fmt`，`check` 看到的是洗之前的源码；顶层 `const` / `let` 按段类规则校验。
8. **顶层初始化调用图 TDZ 检查**：从每条顶层非惰性声明与 `imported:` 块（行 `L`）出发，沿文件内顶层 `fn` / `fn-delayed` 静态调用图 DFS；若可达函数读取了声明在 `> L` 的顶层绑定（尚未求值），直接报错。

---

## 已知问题与隐患

### A. 现有 `tools/lib/` 实现中的 Bug 与盲区

1. **单字母大写误判为 `view`**（`tools/lib/layout.cjs:20`）
   - `isView` 仅排除长度 ≥ 2 的全大写常量，导致 `src/store.js:10-12` 的 i18n 标签函数 `T` 被归类为 `view`。
   - 改为 `/^[A-Z][a-z]/`。
2. **`lazy()` 未检查计算属性键**（`tools/lib/layout.cjs:19`）
   - `{ [setup()]: () => {} }` 的计算键求值有副作用，仍会被上提。并入统一的「惰性」谓词。
3. **`init-table` 按形状而非惰性归类**（`tools/lib/layout.cjs:23`）
   - `src/store.js:58` 的 `names = [...new Set([want, want.split('-')[0]])]` 根节点是数组就算 table，实际跑代码且依赖上文 `want`。
   - 该类没有排版行为却会打断 `init`：`src/store.js:51-73` 一条依赖链被切成 init → init-table → init 三段。
4. **`plain()` 只遍历函数体**（`tools/lib/layout.cjs:24-25`）
   - 参数默认值里的 `this` / `arguments`（`function f(a = this.x)`）不被发现，仍改写成箭头。
5. **`init-must-inline` 三个边界问题**（`tools/lib/layout.cjs:29-40`），迁到 `fmt --inline NAME` 时一并处理
   - **带注释必炸**：整段删除标记声明后，`format()` 报 `the rewrite would lose N comment(s)` 拒绝写入。
   - **缺少优先级括号**：`NEG = -1` 替换进 `NEG ** 2` 生成非法的 `-1 ** 2`。
   - **静默忽略 `export const`**：只匹配未导出的声明，既不展开也不报错。
6. **ASI 拼接隐患**（`tools/lib/layout.cjs:79-81`）
   - `fmt` 输出的声明末尾不带 `;`，后接以 `(` `[` `` ` `` `/` `+` `-` 开头的裸语句会静默拼接成属性访问或函数调用。
7. **`deps` 缺失导入不返回失败码**（`tools/lib/query.cjs:116`）
   - `fail: bad.length > 0` 未计入 `unresolved.length > 0`，导入不存在的相对路径时进程仍 exit 0。
8. **`outline` 移动判定过严 / 过松并存**（`tools/lib/query.cjs:39`）
   - `up` 用 `meet(x.all, g.own)` 拦截：中间语句仅在函数体内懒引用 `g.own` 时上移其实安全，当前误报 `stays`。
   - `side` 仅检查共享顶层标识符，察觉不到 DOM / `localStorage` / 跨模块对象变异的隐式顺序依赖（靠人肉审核兜底）。
9. **`SwitchStatement` 块作用域遗漏**（`tools/lib/ast.cjs:54`）
   - `declaredIn` 未处理 `switch` 主体内直接声明的绑定。
10. **Hook 脚本路径未加引号**（`.githooks/pre-commit:8-9`、`.githooks/post-commit:5`）
    - `$files` 直接展开，目录或文件名含空格时会拆词失败。

### B. 语义与工程级隐患

1. **`function` 改写为箭头放大循环依赖 TDZ 风险**
   - 失去函数提升后，任何静态循环导入都更容易触发 Temporal Dead Zone 运行时崩溃。
   - **对策**：`deps --cycles` 与 `unresolved` 纳入 `check` / `pre-commit` 门禁（支持显式注释豁免）。
2. **局部遮蔽顶层符号（已发生过的真实 bug）**
   - **对策**：`check` 增加局部遮蔽顶层 `fn` / `import` 的 `no-shadow` 规则（豁免 `va‍rs` / `mu‍t`）。
3. **可变性只有 lint 保证**：见上文「已接受的代价」。

---

## 演进优先级（Checklist）

1. **补齐 `js-fira check` 门禁**
   - 缺失导入（`unresolved`）与静态循环依赖（`cycles`）升级为门禁失败项。
   - 局部遮蔽顶层 `fn` / `fn-delayed` / `import` 的 `no-shadow`。
   - 私有模块状态（非导出 `init` / `init-mut` / `init-mut-subtree`）强制 `_` 前缀。
   - 尾部 `imported:` 块约束（禁止块外裸顶层副作用、每文件至多 1 个且在末尾）与顶层初始化调用图 TDZ 检查。
2. **写操作分析 + fixture 自测，必须先于洗 `const`**
   - 按上文实现清单升级 `ast.cjs`；fixture 覆盖重绑定、变更调用、自家方法豁免、闭包、遮蔽、`switch`、`for` 头、哨兵读写、顶层调用图 TDZ。
   - 顺序反了会有一段时间既没有引擎保护也没有 lint 保护。
3. **`layout.cjs` 改造**
   - 统一的惰性谓词；八类（新增 `args`、`fn-delayed`）与手写类保留；`export { … }` 列表；尾部 `imported:` 块置底；顶层 `const`/`let` 归一化与函数内 `const` → `let`；`mu‍t` 编号与摘除；ASI 前置 `;`；`isView`、`plain()` 参数、`SwitchStatement` 修正；`init-must-inline` 改为 `fmt --inline NAME`。
4. **一次性迁移**
   - `'initial'` → `'init-mut'`；有变更调用的顶层名字移入 `'init-mut-subtree'`；非导出模块状态补 `_` 前缀；散落的顶层副作用语句（含 `src/store.js` 的顶层 `await` 与 `ns`）收拢进尾部 `imported:`；函数内有重绑定或变更调用的声明加 `mu‍t`；`refs` 与 4 处参数重绑定手改。此后只走显式声明。
5. **先试点再推全仓**
   - 在 1–2 个文件实测 Claude 多轮编辑的撞墙率，再决定全仓推行与「属性赋值是否强制」。
6. **`args` 门禁与 `js-fira run` 脱糖**
   - `check` 拦截 `args` 方法内 `function` 与方法解绑；`js-fira run` 实现临时原地脱糖、子进程透传与 `finally`/信号级文件还原。
   - fixture 覆盖 dev/prod 输出一致性、嵌套局部遮蔽、多行方法、`SIGINT` / 子进程失败后工作区字节级还原。
7. **轻量模块契约 + 工具自测**
   - 核心状态模块顶部约定固定注释（如 `@typedef` / `// shape:`）并由 `outline` / `exports` 摘录，防跨文件字段漂移。
   - `fmt(fmt(x)) === fmt(x)` 幂等性、注释守恒、ASI、`--inline` 优先级。
