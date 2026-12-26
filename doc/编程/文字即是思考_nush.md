`编程/文字即是思考.md` 的 Nutshell 伴读展开库：按对话推进顺序收纳《妙妙词典》各卷架构图、6 个核心代码块，以及从对称编解码通往 Rails / React 与“屠龙技 vs 小牛刀”的范式图谱。

## 展开导读

从正文开头进来，先玩这四件东西：[:仪器面向编程](#仪器面向编程) · [:富文本的构造路径](#富文本的构造路径) · [:文本也是一张活的图](#文本也是一张活的图) · [:构造路径](#构造路径)。词典第五卷见 [:多页面Web](#多页面Web)，第六卷拿 [:一个搜索框](#一个搜索框里的分布式系统) 把前五卷接起来。

从词典进来，以下五章各挑一个工程问题：

- [:虚拟DOM调和与轮询](#虚拟DOM调和与轮询)：连加三次，只画一次，账上到底多了几笔？分清更新队列与上屏快照，再去看剪贴板和 Notebook。
- [:AST与穷人的宏](#AST与穷人的宏)：Babel / SWC 转译 JSX、TypeScript 编译器、ESLint 的自动修复、Rails 的 `has_many` 这类 DSL、Rust 的 `serde` derive，全部是对语法树的变换。懂了它，就能写一次插件，让全公司的调用点一起生效；写错一次，也会一起出错。
- [:槽位替换与类型推理](#槽位替换与类型推理)：TypeScript、Rust、Haskell 写泛型代码时不必处处手标类型，背后正是把未知类型做成 `VarRef` 共享槽位，等约束到位后一处填值、全图联动。读懂它，就能明白为何编译器经常在看似无关的另一行报出类型冲突。
- [:环境帧：组装期与处理期之别](#环境帧-组装期与处理期之别)：JavaScript 闭包与 React Hooks 的“过期闭包”陷阱、Python 装饰器、Kotlin 与 Swift 的 lambda 捕获，都是环境帧的表现。看懂它，就能解释“回调里拿到的为什么是旧 state”，也就不会让促销页捕获旧价格，把账单多算出一个零。
- [:铁路面向编程与语言设计反思](#铁路面向编程与语言设计反思)：Rust 的 `?` 与 `Result`、Kotlin 的 `Result`、Swift 的 `throws`、Go 的 `if err != nil`，都在把悲伤路径从主流程里拆出来。历史上最贵的教训之一是 Ariane 5（1996），一个未被妥善处理的整数溢出异常让火箭自毁，直接损失约 3.7 亿美元。

## 代码-enum-Event

Rust 的 `enum` + `match` 是“它剖 / 仪目 / 馈睿”最教科书式的工业落地，连 [:守卫条件] 也能在剖开坐标的瞬间顺手完成筛选：

```rust
// 仪目（enum）：所有合法事件列清名目，每个分支自带对应的「它剖」
enum Event {
    Click(i32, i32),               // 它剖：只给点击事件配 (x, y) 坐标
    KeyPress(char),                // 只给按键事件配字符
    Payload { id: u64, ok: bool }, // 只给函数（异步）返回值分配编号
    Quit,                          // Ctrl+W 干干净净，啥也不带
}

// 馈睿（match）：声明式查询 + 顺手剖开取值，漏写分支编译器直接拦下
let msg = match event {
    Event::Click(x, y) if x > 0 => format!("右侧点击: ({x}, {y})"),
    Event::KeyPress(c)          => format!("按键: {c}"),
    Event::Payload { id, .. }   => format!("收到包 #{id}"),
    _                           => String::from("忽略或退出"),
};
```

## 代码-const-handlers

在 JS 里用 [:标签联合对象] + 箭头函数派发表 + [:解构赋值] 复刻黄金铁三角，再接入 JSON 列表的 `控伴同` 管道与 `postMessage` [:结构化克隆]：

```js
// 仪目 + 栏目答：按外层键名分栏，每个箭头函数直接「它剖」出 body 里自己关心的字段
const handlers = {
  Click:    ([x, y]) => x > 0 ? `右侧点击: (${x}, ${y})` : "忽略左侧点击",
  KeyPress: ({ key }) => `按键: ${key}`,
  Payload:  ({ id })  => `收到包 #${id}`,
  Quit:     ()        => "忽略或退出",
};

// 馈睿：取出唯一的外层键名查表，找不到就走兜底箭头函数
const formatEvent = (ev) => {
  const [tag, body] = Object.entries(ev)[0];
  return (handlers[tag] ?? (() => "未知事件"))(body);
};

const rawJson = `[
  {"Click":[180, 42]},
  {"Click":[-10, 15]},
  {"Payload":{"id":101, "ok":false}},
  {"Payload":{"id":102, "ok":true}},
  {"KeyPress":{"key":"Enter"}},
  {"Quit":[]}
]`;

// 控伴同（Combinator 管道）：只写每道工序，不写循环下标，不污染原数据
const logs = JSON.parse(rawJson)
  .filter(ev => !("Quit" in ev))
  .filter(ev => !("Payload" in ev) || ev.Payload.ok)
  .map(formatEvent)
  .filter(msg => !msg.startsWith("忽略"));

// 消息传递（postMessage）：打包成新“仪目”隔空递给主线程，绝不共享同一块内存
self.postMessage({
  kind: "BatchReport",
  count: logs.length,
  logs,
});
```

## 思考：标签放在哪里

把 `{"kind":"Click", "pos":[..]}` 改成 `{"Click":[..]}`（外部标签），还是改成 `{type:"Click", ...}`（内部标签），引用方变的是：

- **判别信息的位置**：从「对象唯一的键」搬到「名为 `type` 的字段」。消费方从 `Object.entries(ev)[0]` 改成 `ev.type`。
- **负载的形状约束**：内部标签要求负载是对象。`Click(i32, i32)` 这种元组变体无法内部标签（serde 直接报 `cannot serialize tagged newtype variant containing a sequence`），只能退回外部标签 `{"Click":[x, y]}`。这正是上文 Click 用数组的原因。
- **命名冲突**：内部标签下 `type` 成为保留字，负载里出现同名字段就撞车；外部标签把标签独占在外层键上，业务字段不会与之冲突。
- **跨边界的兼容成本**：消费方的分派逻辑要么同时认两种形态，要么一次性迁移；前者在生产中长期存在，后者要求生产方与消费方同时上线。

为什么 Python 靠 kwarg 在科学计算里站稳？

- **调用侧与数据侧同构**：契合bash参数风格，而且，`{Variant:{kw}}` 就是 `f(**kw)` 的 JSON 形态。配置从 YAML/JSON 读入后直接 `f(**cfg)` 展开，无需中间转换层。
- **调用即文档**：`plt.plot(x, y, color="r", linewidth=2)`、`np.sum(a, axis=0, keepdims=True)`、`pd.read_csv(sep=";", usecols=[...])`，读调用就知道每个值的含义，不必查位置表。
- **增加选项不破坏旧调用**：可选参数带默认值，新增一个键即可
- **减少熵增**：参数名可成为公共 API，位置参数一旦多一个，所有位置调用全部错位。十年以上的库必然要加参数，这一点决定性。

## 通用执行层

现代程序从“生面团源码”变成高速运转指令的完整流水线——既可冷启动秒开，也可跑热后切入高速通道：

```mermaid
flowchart TD
    SRC["源码（生面团）"] --> MACRO["码可揉 · macro<br/>下锅前先把代码揉捏变形"]
    MACRO --> TYPE["有联_应塞 · union & intersect<br/>安检门：划清分支与能力约束"]
    TYPE -->|"路径 A：说干就干"| INTERP["硬态匹蕊特 · Interpreter<br/>现场硬扛状态，逐句匹配递归算"]
    TYPE -->|"路径 B：谋定后动"| COMP["勘木排而 · Compiler<br/>先勘察语法树，排好最优工序"]
    COMP --> VM["微迈细硬 · VM<br/>软件搭的迷你虚拟硬件，按步迈进"]
    VM -.->|"跑热了触发优化"| COMP
```

- **码可揉（`macro`）**：借助 [:同像性]，在编译前把代码当面团揉捏展开，运行时零额外负担。
- **硬态匹蕊特（`Interpreter`）**：“硬”扛动态状态（靠随身 [:环境帧] 查账），逐项“匹”配 [:AST] 节点，以递归花“蕊”即时求值。
- **勘木排而 - 微迈细硬（`compiler - VM`）**：静态勘察语法树并排布优化，交由软件模拟的虚拟硬件步进执行；顶级引擎更用 [:JIT] 把解释与编译融成一体。

## 函数式

无副作用的数据流水线：从半结构化清洗，到强类型建模、无循环递归，再借组合子与消息传递解耦并发。

```mermaid
flowchart TD
    RAW["原始半结构化文本<br/>择深_徘深_正则择取"]
    ADT["强类型建模<br/>它剖 / 仪目"]
    CORE["纯函数核心计算<br/>栏目答 + 馈睿"]
    REC["无循环控制流<br/>蕊括深 / 蕊式钓"]
    PIPE["编排与并发隔离<br/>控伴同 + 消息传递"]
    DOWN["下游 Worker / Actor"]

    RAW --> ADT
    ADT --> CORE
    ADT --> REC
    CORE --> PIPE
    REC --> PIPE
    PIPE --> DOWN
```

- **它剖 / 仪目 / 馈睿（`tuple / enum / query`）**：[:积类型与和类型] 加上 [:穷尽模式匹配]，让非法状态从结构上写不出来。
- **蕊括深 / 蕊式钓（`recursion / Residual`）**：用结构递归替代可变循环；借 [:偏求值与柯里化] 与残差增量只钓未决余项。
- **控伴同 + 消息传递（`combinator + postMessage`）**：内部走 [:铁路面向编程] 笔直编排，外部隔空递信封避免共享内存打架。

展开示例：[:黄金铁三角与控伴同流水线](#黄金铁三角与控伴同) · [:Rust 版 enum Event](#代码-enum-Event) · [:JS 箭头函数版 const handlers](#代码-const-handlers)

## 黄金铁三角与控伴同

将“单条数据建骨架”与“批量数据走轨道”串成同一条实时日志清洗流水线：

```mermaid
flowchart TD
    JSON["原始 JSON 事件列表<br/>杂乱的原始报文"]
    F1["控伴同 · filter<br/>筛掉退出与坏包"]
    MAP["控伴同 · map(formatEvent)<br/>逐条送入黄金铁三角"]
    TRI["黄金铁三角<br/>仪目分流 → 它剖取值 → 馈睿产出"]
    F2["控伴同 · filter<br/>剔除被忽略的噪声"]
    POST["消息传递 · postMessage<br/>装信封发给主线程更新界面"]

    JSON --> F1
    F1 --> MAP
    MAP --> TRI
    TRI --> F2
    F2 --> POST
```

配套代码：[:Rust enum Event](#代码-enum-Event) · [:JS const handlers 与 JSON 控伴同](#代码-const-handlers)

## IO密集型

用 7 个“名中有位”的工位填平 CPU（纳秒）与网卡/磁盘（毫秒）之间百万倍的速度鸿沟：

```mermaid
flowchart TD
    REQ["客户端亮出 窟启 · Cookie"]
    ECHO["挨口 · echo<br/>紧贴端口逐行收流"]
    CTX["控态事 · Context<br/>绑上超时预算与取消总闸"]
    DEQUE["待客 · deque<br/>多核双端任务候客厅"]
    CORO["叩如探 · coro-utine<br/>遇慢 IO 挂入回调链表小睡"]
    ASYNC["偶醒刻 · async<br/>网卡就绪，唤醒干活一刻"]
    CHAN["迁篓 · Channel<br/>装篓迁移，满篓自动背压"]

    REQ --> ECHO --> CTX --> DEQUE --> CORO
    CORO -->|"等数据库 / 网卡"| ASYNC
    ASYNC -->|"就绪回队"| DEQUE
    CORO -->|"算完交棒"| CHAN
```

- **待客（`deque`）**：现代多核调度器的 [:工作窃取队列]——本地核心走前门趁热取新任务，空闲核心绕后门悄悄搬旧任务。
- **叩如探 - 回调链表（`coro-utine`）**：遇慢 IO 主动让出并串进零分配的 [:侵入式等待链表]，等内核就绪通知一拍即醒。
- **迁篓（`Channel`）**：数据装篓即转移所有权；篓容量有限，满篓自动触发 [:背压机制]，把流量洪峰优雅顶回上游。

## 面向事件

从双向握手进门，沿着“造饵 → 裹饵 → 夺饵”的食物链把信号送进响应式空洞：

```mermaid
flowchart TD
    SOCK["授齐易 · sockets<br/>双向管道握手配对"]
    HASH["海稀通证 · hashToken<br/>稀疏哈希门禁鉴权"]
    PARSE["爬撕饵 · parser<br/>第一饵：爬梳字节流，撕成结构化初饵"]
    CLOS["一问特_括需饵 · event_closure<br/>第二饵：事件触发，闭包裹紧上下文"]
    HAND["喊夺饵 · handler<br/>第三饵：事件循环一喊，处理器夺饵干活"]
    FNHO["仿行_候数 · Holes & Observers<br/>结果填入空洞，唤醒守候观察者"]

    SOCK --> HASH --> PARSE --> CLOS --> HAND --> FNHO
    FNHO -.->|"触发新事件或经爬撕饵写回管道"| PARSE
```

- **爬撕饵（`parser`）**：沿字节流一步步爬梳撕裂，把生文本切成下游能咽下的结构化初“饵”。
- **一问特_括需饵 + 喊夺饵（`event_closure` + `handler`）**：先靠闭包把即将销毁的局部状态裹成诱饵，等事件循环一声喊，处理器立刻夺饵干活。
- **仿行_候数（`Holes & Observers`）**：提前挖好待填的空洞并派观察者守候，填值瞬间像 [:多米诺骨牌] 一样级联更新。

延伸展开：[:真正的括需饵 const makeClickBait](#代码-const-makeClickBait) · [:饲蕊饵纵横脉络](#饲蕊饵纵横脉络) · [:BENC 对称编解码与铁轨图](#BENC与对称编解码)

## 代码-const-makeClickBait

光秃秃的纯函数只是“鱼钩”；把外层即将回收的局部状态（`user` 与 `clicks`）裹在钩上、等着未来某个异步点击来咬钩，才是真正的 **括需饵**（[:捕获环境]）：

```js
// 外层函数一返回，栈上的局部空间就撤了；
// 但 user 和 clicks 这团“需”，被死死括进了返回的回调“饵”里
const makeClickBait = (user) => {
  let clicks = 0; // ← 被裹进饵里的私人状态
  return ({ pos: [x, y] }) => { // ← 甩给事件总线的“括需饵”
    clicks += 1;
    return `${user} 第 ${clicks} 次点击 (${x}, ${y})`;
  };
};

// 把两颗裹着不同私货的“饵”挂到池塘里，静待点击事件来“喊夺饵”
const aliceBait = makeClickBait("Alice");
const bobBait   = makeClickBait("Bob");

aliceBait({ pos: [10, 20] }); // "Alice 第 1 次点击 (10, 20)"
aliceBait({ pos: [30, 40] }); // "Alice 第 2 次点击 (30, 40)"
bobBait({ pos: [5, 5] });     // "Bob 第 1 次点击 (5, 5)"（互不串味）
```

## 饲蕊饵纵横脉络

将 Serializer `饲睿饵` 升级为 **`饲蕊饵`** 后，它在词典的纵横两轴上同时咬合——纵向接通全词典的“蕊”字递归核心，横向与 `爬撕饵` 构成对称编解码双生：

纵轴·蕊字递归脉：

```mermaid
flowchart TD
    R1["蕊括深 · recursion<br/>结构递归剥洋葱"]
    R2["饲蕊饵 · serializer<br/>沿堆图递归压入调用栈"]
    R3["硬态匹蕊特 · Interpreter<br/>递归遍历语法树求值"]
    R1 --- R2 --- R3
```

横轴·饵字事件链：

```mermaid
flowchart TD
    E1["爬撕饵 · parser<br/>线 → 堆（读）"]
    E2["饲蕊饵 · serializer<br/>堆 → 线（写）"]
    E3["括需饵 · closure<br/>裹紧上下文"]
    E4["喊夺饵 · handler<br/>听喊吞饵干活"]
    E1 <--> E2
    E1 --> E3 --> E4
```

## BENC与对称编解码

把一棵嵌套的值树交给两个函数。写的时候，遇见列表就递归写里面的东西；读的时候，遇见列表头就递归读到它收口。两边的 [:递归调用栈] 长得多像！再配合 [:长度前缀自定界]，内容里连冒号都不用转义。

先埋两个彩蛋。把 `"js"` 换成 `"中文"`，[:长度是谁的长度](#一个字有多长)？把列表尾巴接回自己，[:堆上有图，线上有环吗](#链表为什么追得上)？

进一步用双向 `控“伴”同` 把 [:命令式游标杂务] 关进笼子，上层文法就能直接坍缩成与人类直觉 1:1 对应的铁轨图。

按抽象层级逐层展开：
- [:20 行调用栈往返：const dump / load](#代码-const-dump)
- [:双向控伴同组合子：const wrap](#代码-const-wrap)
- [:5 行极简铁轨图：BENC](#代码-BENC-铁轨图)

## 一个字有多长

`dump("中")` 写出 `1:中`，自己的 `load` 还原封不动读回来了。拿给另一个按 [BEP 3](https://www.bittorrent.org/beps/bep_0003.html#bencoding) 读字节的程序，它只吃掉“中”的头一个字节。**读写两头商量好一起错，往返测试照样全绿。**

把下面几行扔给 F12。最后那个 emoji 由“女人”、零宽连接符 ZWJ、“电脑”拼成。特意用转义写，好让眼睛看到接缝：

```js
const utf8 = new TextEncoder()
const glyphs = new Intl.Segmenter('zh', {granularity:'grapheme'})
const measure = s => [utf8.encode(s).byteLength, s.length,
                      [...s].length, [...glyphs.segment(s)].length]
measure('中')                       // [3, 1, 1, 1]
measure('e\u0301')                  // [3, 2, 2, 1]
measure('\u{1F469}\u200D\u{1F4BB}') // [11, 5, 3, 1]
```

- **文件、网口**问多少字节。BENC 串本来就能装任意字节；约好文本用 UTF-8，才有 `3:中`。读时先在 `Uint8Array` 上切满三字节，再 `TextDecoder`；半个字落在下一包就等，别先把两包各自解码。
- **JS 下标**问多少 UTF-16 码元。`length`、`slice`、`split('')` 用这把尺，可能从代理对中间一刀剁开。
- **`[...s]`** 按字符串迭代器走，能把配对的代理项合成码点。可上面那个 emoji 仍会拆成三段。**展开不是分词，连“光标往左一个字”也不一定办得到。**
- **编辑器**常按扩展字素簇移动。要切“词”再换 `granularity:'word'`，看 `isWordLike`；想切模型的 token，还得问模型配套的分词器。见 [Unicode 文本分段](https://www.unicode.org/reports/tr29/)。

再看 libc。`char *p` 只说“从这儿开始找”，连有多长都没说。`fread(buf, 1, n, fp)` 的返回值能告诉你实际读到几字节；`strlen` 却要求一条以零结尾的 C 串。`"A\0B"` 在 C 里 `strlen` 报 1，JS 里 `.length` 报 3。拿前一种约定去量一张图片，遇到零就提早下班了。

C 可以配长度、编码约定、宽字符转换和 Unicode 库。JS 的省心之处是拿起一个 `File`，`arrayBuffer()` 就是要原件，`text()` 就是按 UTF-8 读，另选编码还有 `TextDecoder`。**文件不是天生的文字；这些接口逼着我在动刀前先挑一把尺。**

回头改 [:双向组合子](#代码-const-wrap)，不能只把 `v.length` 换成字节数。游标、切片、字典键排序也要一起换到字节上。给协议加一条不问自家 `load` 的断言：`"中"` 那一项上线必须是十六进制 `33 3a e4 b8 ad`。

## 链表为什么追得上

```js
const a = {x: 1, xs: {x: 2, xs: {x: 3, xs: null}}}
```

`x` 是手里这一颗，`xs` 是“剩下的那些”。把 `a = {x:1, xs:…}` 的形状念一遍就是链表的递归定义：要么到头 `null`，要么一颗加一串。这里拿它讲对象身份，BENC 本身没有 `null` 这一支。

先看两种把树拧成图的办法：

```js
const pair = [a, a]
const copy = JSON.parse(JSON.stringify(pair))
copy[0] === copy[1]  // false：值印了两份，丢了“原来是同一个”
a.self = a            // 再 stringify(a) 就会报循环引用
const b = structuredClone(a)
b.self === b          // true：克隆时记住了旧节点对应哪个新节点
```

另开一个干净的例子 `const loop = {}; loop.self = loop`，交给 [:饲蕊饵](#代码-const-dump)，它没记这本账，遇到 `self` 会一层层调自己。真要传图，给节点编号，另传边，读端先造盒子再接线。**递归是走法，调用栈是沿途留下的回程票，不是整张地图。**

现在只准沿 `xs` 走。把第三颗的尾巴接回第二颗。不许在路上做记号，怎么知道自己绕了圈？这就是 Floyd 的快慢指针：

```js
a.xs.xs.xs = a.xs
function entry(head) {
  let slow = head, fast = head
  while (fast && fast.xs) {
    slow = slow.xs
    fast = fast.xs.xs
    if (slow !== fast) continue
    let p = head
    while (p !== slow) { p = p.xs; slow = slow.xs }
    return p
  }
  return null
}
entry(a) === a.xs  // true
```

脑筋急转弯第一问：快的会不会跨过慢的，永远遇不上？两人都进环以后，每拍一个走两步，一个走一步，**相对只多走一步**。环长 `L`，再过至多 `L` 拍，差距一定走到零。比的是同一颗对象，不是两人手里都写着 `x:2`。

第二问更妙：为什么相遇后把一个人送回起点，改成同速，就恰好在入口碰头？慢的走了 `t` 步，快的走了 `2t`，两脚落在同一颗，说明多走的 `t` 正好是整圈。假设起点到入口要 `d` 步，留在原地那人再走 `d` 步，总路程 `t+d`，比从头走 `d` 步恰好多几圈。两人就这样在入口会合。

空链表、断尾，快的先到头；自己指自己，一拍相遇。全程常数额外空间。若每个节点都像 `a` 一样还伸出 `self` 等岔路，快慢指针只能回答所选的那一条路，不能替整张图判环。

## 代码-BENC-铁轨图

<details>
<summary>展开：BENC 铁轨图源码</summary>

```
BENC (> I S L D <)
I  i /^-?\d+/ e
S  /^(\d+):/ :eatNChars
L  (BENC* l e :wrap)
D  (BENC* d e :wrap) :zipWithNext

# ── 逐行铁轨图解与双向语义 ──
# 1. BENC (> I S L D <)
#    道岔分合（alt）：进来分四条平行轨（读时依次试探，写时按类型择轨），出口重新汇成同一条轨。
#
# 2. I  i /^-?\d+/ e
#    直轨串联：头尾锁死字面量 'i' 与 'e'，中间夹一个整数正则。
#    写（dump）时顺轨拼接；读（load）时顺轨剥壳并转 Number。
#
# 3. S  /^(\d+):/ :eatNChars
#    上下文相关解析：前半段读出长度数字 N 并推上栈顶，后半段 :eatNChars 弹出 N，
#    直接吞下紧接着的 N 个原始字符（零转义！）；写时反向先算 length 再拼前缀。
#
# 4. L  (BENC* l e :wrap)
#    后缀栈式风格：先放主料（重复 0..N 次的 BENC*），再放左右边界 l 与 e，
#    最后交给 :wrap 一口包成夹心壳——括号嵌套即调用栈深度（饲蕊饵 ↔ 爬撕饵）。
#
# 5. D  (BENC* d e :wrap) :zipWithNext
#    极致复用 + 双向换壳（xmap）：根本不另写字典解析器，直接复用和 L 同构的平铺循环，
#    读出 [k1, v1, k2, v2] 后交给 :zipWithNext 两两拉链配对成对象；写时反向按 key 排序并摊平。
#    （注：若严格贴合 BitTorrent 规范，可将内部 BENC* 收紧为 (S BENC)* 以保证键必为字符串。）
```

</details>

## 代码-const-dump

用紧凑的 BitTorrent Bencode（BENC）教学子集，20 余行即可直观看到“堆上图转调用栈”的镜像对称（其中 `read` 捕获外层游标 `i`，本身就是一颗 `括需饵`）。下面两版只演示良构输入、ASCII 字符串、安全整数和无环值树。进网口前先看 [:Unicode 彩蛋](#一个字有多长) 和 [:循环引用](#链表为什么追得上)。

<details>
<summary>展开：const dump / load 完整代码</summary>

```js
// 1. 饲蕊饵 (dump)：堆上结构 → 借递归调用栈压扁成 BENC 串
const dump = (v) => {
  if (typeof v === "number") return `i${v}e`;
  if (typeof v === "string") return `${v.length}:${v}`;
  if (Array.isArray(v))      return `l${v.map(dump).join("")}e`;
  return `d${Object.keys(v).sort().map(k => dump(k) + dump(v[k])).join("")}e`;
};

// 2. 爬撕饵 (load)：单向游标 i + 同构递归调用栈 → 把串重新吹回堆上结构
const load = (s) => {
  let i = 0;
  const read = () => {
    const ch = s[i];
    if (ch === "i") {                             // 整数：i-7e
      const e = s.indexOf("e", ++i);
      const n = Number(s.slice(i, e));
      return (i = e + 1, n);
    }
    if (ch === "l") {                             // 列表：l...e（压栈递归）
      const arr = []; i++;
      while (s[i] !== "e") arr.push(read());
      return (i++, arr);
    }
    if (ch === "d") {                             // 字典：d<k><v>...e（压栈递归）
      const obj = {}; i++;
      while (s[i] !== "e") obj[read()] = read();
      return (i++, obj);
    }
    const col = s.indexOf(":", i);                // 字符串：<len>:<payload>
    const len = Number(s.slice(i, col));
    i = col + 1 + len;
    return s.slice(col + 1, i);
  };
  return read();
};

const wire = dump({ ok: 1, tags: ["js", "b:e"], n: -7 });
// "d1:ni-7e2:oki1e4:tagsl2:js3:b:eee"
const back = load(wire);
```

</details>

## 代码-const-wrap

把“爬撕饵（读）”和“饲蕊饵（写）”从出生起焊进同一对 [:双向编解码子] `{ match, load, dump }`，靠 [:纯游标传递] 消除“写易读难”，最后 6 行文法同时诞生 `load` 与 `dump`：

<details>
<summary>展开：const wrap 双向组合子完整代码</summary>

```js
// ── 第一层：控“伴”同（每个组合子都吃进「伴」，吐出更大的「伴」） ──

// 1. 夹心壳：前后套上 open/close（如 i...e、l...e、d...e）
const wrap = (open, close, inner) => ({
  match: inner.match,
  dump:  v => open + inner.dump(v) + close,
  load:  (s, i) => {
    if (!s.startsWith(open, i)) return null;
    const r = inner.load(s, i + open.length);
    return r && s.startsWith(close, r[1]) ? [r[0], r[1] + close.length] : null;
  },
});

// 2. 连读连写：重复匹配 0 次或多次
const many = (item) => ({
  match: Array.isArray,
  dump:  arr => arr.map(item.dump).join(""),
  load:  (s, i) => {
    const arr = [];
    for (let r; (r = item.load(s, i)); i = r[1]) arr.push(r[0]);
    return [arr, i];
  },
});

// 3. 成双成对：对应「它剖」(tuple)
const pair = (a, b) => ({
  match: v => Array.isArray(v) && a.match(v[0]) && b.match(v[1]),
  dump:  ([x, y]) => a.dump(x) + b.dump(y),
  load:  (s, i) => {
    const r1 = a.load(s, i);
    const r2 = r1 && b.load(s, r1[1]);
    return r2 && [[r1[0], r2[0]], r2[1]];
  },
});

// 4. 双向换壳：正反互逆映射（xmap）
const xmap = (c, to, from, match) => ({
  match,
  dump: v => c.dump(from(v)),
  load: (s, i) => { const r = c.load(s, i); return r && [to(r[0]), r[1]]; },
});

// 5. 多选一 + 延迟打结：对应「仪目/有联」与「蕊括深」自递归
const alt = (...cs) => ({
  match: v => cs.some(c => c.match(v)),
  dump:  v => cs.find(c => c.match(v)).dump(v),
  load:  (s, i) => {
    for (const c of cs) { const r = c.load(s, i); if (r) return r; }
    return null;
  },
});

const lazy = (fn) => ({
  match: v => fn().match(v),
  dump:  v => fn().dump(v),
  load:  (s, i) => fn().load(s, i),
});

// ── 第二层：两个最小原子「伴」 ──

const int = wrap("i", "e", {
  match: v => typeof v === "number",
  dump:  v => String(v),
  load:  (s, i) => {
    const m = s.slice(i).match(/^-?\d+/);
    return m ? [Number(m[0]), i + m[0].length] : null;
  },
});

const str = {
  match: v => typeof v === "string",
  dump:  v => `${v.length}:${v}`,
  load:  (s, i) => {
    const m = s.slice(i).match(/^(\d+):/);
    if (!m) return null;
    const start = i + m[0].length, end = start + Number(m[1]);
    return [s.slice(start, end), end];
  },
};

// ── 第三层：用“伴”拼出 BENC 文法（只写一遍，读写同时诞生） ──

const benc = lazy(() => alt(int, str, list, dict));
const list = wrap("l", "e", many(benc));
const dict = xmap(
  wrap("d", "e", many(pair(str, benc))),
  entries => Object.fromEntries(entries),
  obj     => Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  v       => !!v && typeof v === "object" && !Array.isArray(v)
);

const wire   = benc.dump({ ok: 1, tags: ["js", "b:e"], n: -7 });
const [back] = benc.load(wire, 0);
```

</details>

## 声明式跃迁-Rails与React

把繁琐的过程杂务关进引擎，只让人写一张与心智 1:1 对应的图纸——Rails 把它砸进了服务端边界，React 把它砸进了界面时间轴：

```mermaid
flowchart TD
    OLD["旧时代的命令式泥潭<br/>手管游标 / 手改 DOM / 胶水写三遍"]
    CORE["声明式跃迁（同一颗内核）<br/>人只写 1:1 心智图纸 · 引擎吞下过程杂务"]
    RAILS["Rails：重塑服务端边界<br/>一处领域声明 → 双向派生路由 / SQL / 表单"]
    REACT["React：重塑界面时间轴<br/>只画终态 UI = f(State) → 引擎接管增量 Diff"]

    OLD --> CORE
    CORE --> RAILS
    CORE --> REACT
```

- **Rails**：靠 `码可揉` 元编程与 [:约定优于配置]，一处 `resources` / 模型声明同时派生读写路由、SQL 映射与表单。
- **React**：靠 `UI = f(State)` 与 [:虚拟 DOM 调和]，把时间轴上的手动 DOM 补丁交给引擎。把 `UI` 换成实验报告，改一个参数，谁负责把下游那张图重画？见 [:从 Colab 到 marimo](#谁替我重跑下一格)。

## 屠龙技与小牛刀的张力

Ruby 的 [:最小惊讶原则] 与 WebAPI 的透明沙箱精神，都在追问同一件事：如何让工具真正成为思维的外骨骼，而非令人望而却步的 [:复杂性税]？

```mermaid
flowchart TD
    D1["旧时代的屠龙技<br/>重仪式 / 高壁垒 / 收费站思维<br/>（J2EE · XML · 重型桌面客户端）"]
    K1["范式降维：磨出小牛刀<br/>贴合直觉 / 极低摩擦 / 可拧旋钮<br/>（Ruby · Rails · React · WebAPI）"]
    APP["引爆 Killer App<br/>极小团队撬动新物种<br/>（GitHub · 现代浏览器交互工作台）"]
    D2["生态膨胀：小牛刀长出龙鳞<br/>构建链复杂化 / 样板回潮 / 新教条"]
    RET["工艺师的回归<br/>吃透底层龙骨，重铸趁手小仪器<br/>（ESM 单页 · 铁轨图 DSL · 妙妙词典）"]

    D1 -->|"声明式革命"| K1
    K1 -->|"释放探索欲"| APP
    APP -->|"工业规模化"| D2
    D2 -->|"世界模型破壁"| RET
    RET -.->|"酝酿下一把小牛刀"| K1
```

最高级的和解不是浅薄地反复杂，而是**内藏屠龙骨，外显小牛刀**——吃透代数类型、调度队列、背压管道与双向组合子这些硬核内功，再把它们压成三五条清晰的铁轨和顺手的旋钮，踩下油门奔向无人之境。


## 虚拟DOM调和与轮询


### 它在做什么

按一下按钮，要求计数器连加三次。以下两行各跑一回，起点都是 `n = 0`。猜猜每回最后显示几？

```js
setN(n + 1); setN(n + 1); setN(n + 1)
setN(x => x + 1); setN(x => x + 1); setN(x => x + 1)
```

第一回，回调抓着这次 render 的 `n`，三封信写的都是“换成 1”。第二回，三封信写的是“接到上一站的数，再加 1”。[React 按队列处理更新](https://react.dev/learn/queueing-a-series-of-state-updates)，后者算出 3，屏幕却可以从 0 一下跳到 3。**省掉了两张画，没省掉两笔账。**

### 有拉取就算轮询吗

拿 React 订阅外部数据的 [useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore) 当放大镜：`subscribe` 约定“有变化叫我”（push），`getSnapshot` 约定“我来取现在的值”（pull）。谁也没叫，每隔一秒自己去问，才是这里说的 [:轮询]（poll）。

更新触发后，[React 可以从发起更新的组件往下算](https://react.dev/learn/render-and-commit)，不必每次重跑全站。调和用新旧描述、类型和 [:key] 等判断谁还是原来那个组件；提交时才动 DOM。它并没规定数据源得用哪种办法报信。

试着把“有变化叫我”换成 [:用户按了粘贴](#粘贴时谁来选仪目)，把“哪些地方要重算”换成 [:marimo 的 cell 依赖](#谁替我重跑下一格)。前者要当场接住一封信，后者要找齐所有欠更新的图。

### 与队列、只取最后、阻塞推送、背压传导对比

这几招可以叠用。比如行情终端，成交要逐笔入账，走势图可以每帧只画最新一版。

| 手段 | 慢了怎么办 | 例子 |
| --- | --- | --- |
| 队列 | 先积压；满了得规定等、拒收还是丢 | 逐笔记账 |
| [:只取最后] | 新值覆盖尚未消费的旧值 | 鼠标悬停位置、[:mailbox 呈现] |
| [:阻塞推送] | 调用者等消费者返回 | 同步 Observer |
| [:背压传导] | 下游通过容量或 [:需求信号] 让上游减速 | 有界 channel 的等待式发送 |

**一秒查一次账本，照样能读出一秒内的每一笔。** 条件是你问“上次读到第 72 笔，往后还有哪些”，而不是问“现在余额多少”。要不要保存历史，得在设计账本时决定，不能等画图时再猜。

## AST与穷人的宏

代码在人眼里是一行行线性字符串，但在编译器眼里从来都是**树状图**。最直观的例子是 S-表达式 `(L(is)p)`：去掉括号语法糖，它就是嵌套列表 `["L", ["is"], "p"]`。只要想对这棵树做变换，代码结构就天然锁死为 **`list | str` 两条枝条**的递归匹配替换——碰到子树 `list` 就钻进去继续映射，碰到原子 `str` 就查表替换：

```python
from dataclasses import dataclass

# (L(is)p) 对应的内存树：["L", ["is"], "p"]
ast = ["L", ["is"], "p"]

def replace_var_in(node, env):
  match node:
    case list(): return [replace_var_in(child, env) for child in node] # 枝条 1：子树递归
    case str():  return env.get(node, node)                            # 枝条 2：原子替换
    case VarRef(): return node.v                                       # 解析槽位当前值
    case _:      return node                                           # 透传对象节点

replace_var_in(ast, {"is": "IS", "p": "P"}) # => ['L', ['IS'], 'P']

# 进一步把变量槽位与可调用节点对象化，就能直接驱动动态调用
@dataclass
class VarRef:
  v: object

@dataclass
class Fn:
  arity: int
  body: object
  def __call__(self, *args):
    assert len(args) == self.arity, f"期望 {self.arity} 个参数，收到 {len(args)}"
    return self.body(*args)

def eval_tree(node):
  match node:
    case [Fn() as fn, *args]: return fn(*(eval_tree(a) for a in args))
    case _:                   return node

add  = Fn(2, lambda A, B: A + B)

# 第一遍：槽位替换为 VarRef 引用（尚未取值）
slots = {"x": VarRef(None), "y": VarRef(None)}
tree = replace_var_in([add, "x", "y"], slots)
# 赋值：写入各槽位的 .v
slots["x"].v = 10
slots["y"].v = 32
# 第二遍：VarRef 解析为当前的 .v
tree = replace_var_in(tree, {})
eval_tree(tree) # => 42

# 错误例：直接替换为裸值，树里固化的是 10 与 32；之后改槽位不会影响树
# bad = replace_var_in([add, "x", "y"], {"x": 10, "y": 32})
# slots["x"].v = 100
# eval_tree(bad) # => 42（槽位改动无效）
```

#### 思考题：如果在 `replace_var_in` 里保留 `VarRef`、不取 `.v` 会怎样？

上面第一遍把字符串 `"x"` 换成 `VarRef` 盒子，第二遍才通过 `case VarRef(): return node.v` 拆封。假如**一直不拆 `.v`**，把挂着盒子的树直接交出去，会遇到两个议题：

1. **值还是引用？**（[:cellvar]）拆 `.v` 得到值快照，之后改 `slots["x"].v` 旧树不变；保留盒子则所有持有者共享同一个可变状态。其他语言有完全相同的难题：
   - Rust 的闭包借用可变状态要过借用检查器，共享可写只能用 `Rc<RefCell<T>>`：`Rc` 提供共享的盒子，`RefCell` 把可变性检查从编译期挪到运行期。
   - Kotlin 的 lambda 只能捕获 `val` 或 effectively final 的变量，所以闭包里要改外层变量，必须手动装进 `Ref` 或 `IntRef` 之类的盒子，正是 cellvar 的手工版。

   两者都说明：共享可变状态必须显式装盒子，编译器不会替你隐式共享。

2. **Macro 的引用时机**（[:准引用与反引用]）：树里哪些原样保留，哪些此刻求值？先拿 [:折叠、lazy init 和 quote](#折叠与求值) 做个对照，再看下面这个会撞名的宏。

这里有个经典陷阱，用 Lisp 风格的 `swap` 宏举例：

```lisp
(defmacro swap (a b)
  `(let ((tmp ,a)) (setf ,a ,b) (setf ,b tmp)))

(let ((tmp 1) (y 2)) (swap tmp y))
;; 展开后：(let ((tmp tmp)) (setf tmp y) (setf y tmp))  -- 用户的 tmp 被宏内 tmp 捕获，结果错
```

解法是 **gensym**：每次展开生成唯一名字（如 `#:tmp1`），与用户代码的任何名字都不会相同。

我们的 `VarRef` 没有这个问题，因为它不靠名字找。展开时 `VarRef` 对象直接挂进树，求值时通过对象引用访问，没有名字环境可供冲突。`env` 里的字符串 `"x"`、`"y"` 只在第一遍被替换掉，之后树里不再出现任何名字。所以它既不需要 gensym，也不存在捕获问题。

由此可以直接看穿**编译期计算的本质**：编译期天然偏好 **类似 JSON 的 [:无图纯树结构]**——所有节点自包含、无命名复用、无共享边，叶子全是已知字面量。

- **为什么排斥“图”与命名复用？** 一旦 AST 里出现两个节点指向同一个 `VarRef`，或指向像 `argv`、环境变量、用户输入这类运行期才揭晓的外部槽位，这棵“树”就长出了向外牵连的引用边，退化成了依赖外部状态的**图**。
- **编译期的硬红线**：编译期**禁止依赖 `argv` 等未知的 `VarRef`**。只要某棵子树里还挂着一个编译期未知的 `VarRef`，编译器就无法把它折叠成纯值，只能原样留给运行期；反过来，能被编译期彻底算死（常量折叠、宏展开、零成本抽象）的代码，本质上都是把外部引用与命名复用剥离干净后、可以像 JSON 一样独立求值的纯树。

### 反过来想-语法糖皆是图

> 反过来想：既然“保留 `VarRef` 不拆封”能把一棵纯树拧成**多处共享同一盒子的图**，让一处赋值自动广播到全图——这在编译期求值时是麻烦，但在另一个核心场景里却成了绝配。见下一章 [:槽位替换与类型推理](#槽位替换与类型推理)。

不仅是 Lisp，日常写的每一种语法糖，剥掉表皮后同样都是图：三元表达式 `(1 == 1) ? A : B` 和箭头函数 `(x, y) => x + 2 * y` 展开后分别长这样：

三元表达式 `(1 == 1) ? A : B`：

```mermaid
flowchart TD
    T_IF["Ternary (?:)"]
    T_EQ["Eq (==)"]
    T_1A["1"]
    T_1B["1"]
    T_A["A"]
    T_B["B"]
    T_IF -->|"cond"| T_EQ
    T_EQ --> T_1A
    T_EQ --> T_1B
    T_IF -->|"then"| T_A
    T_IF -->|"else"| T_B
```

箭头函数 `(x, y) => x + 2 * y`：

```mermaid
flowchart TD
    F_FN["Lambda (=>)"]
    F_P["Params: [x, y]"]
    F_ADD["Add (+)"]
    F_X["x"]
    F_MUL["Mul (*)"]
    F_2["2"]
    F_Y["y"]
    F_FN --> F_P
    F_FN -->|"body"| F_ADD
    F_ADD --> F_X
    F_ADD --> F_MUL
    F_MUL --> F_2
    F_MUL --> F_Y
```

既然语法本身就是树，静态语言往往要专门造一套编译期宏系统（Rust `macro_rules!`、Lisp `defmacro`）来批量生成样板结构。但 Python 这类动态语言走出了另一条捷径：**`def` 和 `class` 根本不是编译期静态声明，而是货真价实的可执行语句**——它们可以塞进 `if`、塞进 `for`、塞进另一个函数里按条件现场执行。

下一章可以学会 `let az = [0].map(f = (x => String(x))); az: ["", list]; f: [0, "", Fn]` 是怎么推出的，你就知道 `kotlinc` 的infer失败为什么扯到重载选择上，比如 `print(""::toInt)` 

[:也可阅读扩充版](/证明/类型推理.md#插嘴)

```mermaid
flowchart TD
    SIG["SIG · list 的 toString<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[[T, #39;list#39;], R, #39;Fn#39;]</span>"]
    ELEM["ELEM · 元素 toString<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[T, R, #39;Fn#39;]</span>"]
    CALL["CALL · 实参<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;list#39;]</span>"]
    PICK["PICK · 实现<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;str#39;, #39;Fn#39;]</span>"]
    T_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T</span>"))
    R_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R</span>"))

    SIG ~~~ ELEM
    CALL -->|"<span style='background:rgb(220,38,38);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>1</span> <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T.v</span> = i32"| T_SLOT
    T_SLOT -.->|"联动"| ELEM
    ELEM -->|"<span style='background:rgb(37,99,235);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>2</span> 查表"| PICK
    PICK -->|"<span style='background:rgb(22,163,74);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>3</span> <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R.v</span> = str"| R_SLOT
    R_SLOT -.->|"联动（完成后直接copy一份 [str, list]）"| SIG

    classDef slot fill:#fde68a,stroke:#b45309,color:#451a03
    classDef typ fill:#dbeafe,stroke:#1d4ed8,color:#172554
    classDef site fill:#dcfce7,stroke:#15803d,color:#052e16
    class T_SLOT,R_SLOT slot
    class SIG,ELEM typ
    class CALL,PICK site
```

这就是业内常说的**“非静态类型 + 闭包 = 穷人的宏”**：不需要碰编译器 AST，也不必写复杂的卫生宏，就能以极低摩擦批量生成一整排行为各异的 `def` 与 `class`：

<details>
<summary>展开：def/class 运行时定义与闭包式“穷人的宏”完整代码</summary>

```python
# 1. def / class 都是运行时语句：直接按环境分支定义

#ifdef (骗你的，不需要哦 ;)
DEBUG = True
if DEBUG:
  def trace(msg): print(f"[DEBUG] {msg}")
else:
  def trace(msg): pass


#define mkev(..)
# 批量生成领域类
def mkev(kind, required_fields):
  class DynamicEvent:
    event_kind = kind
    def __init__(self, **kw):
      missing = set(required_fields) - kw.keys()
      if missing:
        raise KeyError(f"{kind} 缺少字段: {missing}")
      self.__dict__.update(kw)
  DynamicEvent.__name__ = f"{kind}Event"
  return DynamicEvent

ClickEvent = mkev("Click", ["x", "y"])
PayEvent   = mkev("Pay",   ["order_id", "amount"])

# 2. 闭包 + 动态类构造 = 穷人的宏
def make_validator(field, min_val):
  ''' 零摩擦批量生产校验器与领域类(mydantic) '''
  def check(payload):
    if payload[field] < min_val:
      raise ValueError(f"{field} 必须 >= {min_val}")
  check.__name__ = f"check_{field}"
  return check

validators = {k: make_validator(k, v) for k, v in [("age", 18), ("score", 60)]}

# 3. 装饰器，同时容纳“可检查的数据 AST”与“任意一等闭包”
OPS = {">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, "==": lambda a, b: a == b}

def check(rule):
  pred = rule if callable(rule) else (lambda x: OPS[rule[0]](x, rule[1]))
  desc = rule if not callable(rule) else "<某个lambda>"
  def deco(fn):
    def wrapped(x):
      if not pred(x):
        raise ValueError(f"{fn.__name__} 校验失败: {x} 不满足 {desc}")
      return fn(x)
    wrapped.__rule__ = rule # 数据规则可直接被文档/前端表单内省导出
    return wrapped
  return deco

@check(['>=', 60])          # 数据即规则：透明、可序列化、可自动生成报错与 Schema
def pass_exam(score): return score

@check(lambda x: x >= 60)   # 闭包即规则：零门槛承接任意复杂逻辑，同一语法槽无缝切换
def pass_exam_fn(score): return score

```

</details>

### 从 `@check` 的表现力看 Java 世界的根本缺陷

把 `@check(['>=', 60])` 与 `@check(lambda x: x >= 60)` 并排摆在一起，恰恰照出了 **Java 世界在语言表现力上的结构性短板**：

1. **注解被锁死在“编译期常量牢笼”里**：Python 的 `@check(...)` 只是普通运行时函数调用，同一个位置既能接结构化数据 `['>=', 60]`（利于内省、拼错误文案、导出前端校验规则），也能随时无缝升级成一等闭包 `lambda x: x >= 60`。而 Java 注解参数只能塞入基本类型、字符串、枚举、`Class` 和它们的一维数组——你根本写不出 `@Check(x -> x >= 60)`，哪怕只多加一句跨字段判断，整套声明式写法立刻撞墙。
2. **表现力不足逼出“字符串里的寄生语言”**：因为注解塞不进真代码，Java 生态（Spring、Bean Validation）只能退化回把代码伪装成普通字符串塞进注解——`@PreAuthorize("#score >= 60 && hasRole('ADMIN')")`、`@ScriptAssert(script = "_this.start < _this.end")`。为了绕开静态语言的死板，反而丢掉了静态类型检查、自动补全与安全重构，还得额外养活 SpEL / OGNL 等运行时解释器，顺带埋下表达式注入隐患。
3. **声明与执行割裂，被迫用重型黑魔法补洞**：由于 Java 的 `class` 与方法不是一等可执行语句，既不能像 `mkev` 那样在循环里动态装配，也无法靠闭包直接包裹修饰行为，社区只能发明一整套沉重的旁路基础设施——反射扫描、APT 编译期注解处理器、ByteBuddy / CGLIB 字节码织入、层层套娃的动态代理链。原本三五行业务代码就能表达清楚的规则，在 Java 世界膨胀成了一整座维护成本高昂的框架神庙，向每一代开发者持续征收 [:复杂性税]。

### 重读两次

> 计算机科学两大难题：
> 缓存失效，和给东西起名字。——Phil Karlton

我不让你叫它 `b`，你只好再写一遍。我准你叫它 `b` 了，明天 `a` 一改，你又得知道昨天那个 `b` 还能不能用。这两道题怎么老是结伴出现？

先来找正文的茬。`a+(a+a)` 里 `a` 写了三回，头一回算读，后两回算【重读】。换成 `b=a+a; c=a+b`，`a` 仍读了三回，内层加法也只做了一次。**这一步买到的是给中间结果安个把手，没省一道加法。**

现在让另一位读者也用到 `b`。给定普通数值 `a`，要同时交两份作业：

```js
const tree = a => [a + (a + a), (a + a) * 2]
const graph = a => {
  const b = a + a
  return [a + b, b * 2]
}
```

照第一份源码画 AST，有两棵长得一样的 `a+a`。第二份的两个使用点都指向同一份定义，沿**值的依赖**画出来就是 DAG（有向无环图）。编译器也会在能证明等价时做公共子表达式消除（CSE）。语法树上写几遍，不等于机器真往内存跑几趟。

把 `a` 换成 `next()` 呢？`next()+next()` 可能是拿两张不同的号。先取一个号、把它加给自己，已经改了意思。再把 `b` 搬到函数外面，下次调用也想复用，就从“一次求值内的共享”跨到了“多次求值间的缓存”。输入、配置、[:版本](#一份配置能活多久) 哪个变了得重算？这下两大难题凑齐了。

回到滤镜。中间结果 `b` 有了名字，我才方便拿它接第二条线、接仪表、接旁路。**命名让我能改图，接线才真的改了图。** 残差 `y=x+F(x)` 多了一条直通边；标量求导多出 `1`，不是给 `F(x)` 起了个名就能治梯度消失。

## 槽位替换与类型推理

上一章末尾留下了一个伏笔：编译期求值厌恶 `VarRef` 共享引用，但**类型推理**却恰恰靠它运转。把 `VarRef` 当作 [:类型变量]（尚未确定时 `.v = None`，推出结果后填入具体类型名），就能用同一套“槽位 + 遍历”写出极简的类型推理核心。

### 1. 先读懂记法：把泛型签名写成列表树

先约定一套与 Lisp S-表达式同构的类型树写法（把类型构造器放在列表末尾，省掉尖括号语法糖）：

- `[T, "Box"]`：等价于常见语法里的 `Box<T>`（装着 `T` 类型元素的盒子）。
- `[T, R, "Fn"]`：等价于函数类型 `(T) -> R`（吃进 `T`，吐出 `R`）。
- `Fn(2, <T, R> let(x:[T, Box], op:[T, R, Fn]): R)`：一个接收 2 个参数的泛型函数——第 1 个参数 `x` 是 `Box<T>`，第 2 个参数 `op` 是 `(T) -> R`，函数返回值是 `R`。

假设下游又把返回值装进另一个盒子，声明了一个变量 `res1: [R, "Box"]`。注意：**这里的 `T` 和 `R` 不是字符串，而是两个 `VarRef` 槽位对象**。多个类型表达式里的 `T` 指向**内存里同一个 `T` 槽位**，`R` 同理：

```mermaid
flowchart TD
    X["x 的类型<br/>[T, 'Box']"]
    OP["op 的类型<br/>[T, R, 'Fn']"]
    RET["函数返回值<br/>R"]
    RES1["res1 的类型<br/>[R, 'Box']"]
    T_SLOT(("槽位 T<br/>VarRef(None)"))
    R_SLOT(("槽位 R<br/>VarRef(None)"))

    X -->|"共享引用"| T_SLOT
    OP -->|"共享引用"| T_SLOT
    OP -->|"共享引用"| R_SLOT
    RET -->|"共享引用"| R_SLOT
    RES1 -->|"共享引用"| R_SLOT
```

### 2. “保持”的含义：一处合一，全图同步生效

推理的核心在于**保持引用不拆封**：构造 `res1: [R, "Box"]` 时，放进去的是 `R` 这个 `VarRef` 盒子本身，而不是 `R.v`（此时还是 `None`）。只要上游约束通过 [:合一] 填定了某个槽位，**所有共享该槽位的类型表达式无需重建，下次遍历自动同步更新**：

```python
# 沿用上一章的 VarRef 与 replace_var_in（空 env 遍历 = 递归解出所有 VarRef.v）
T, R = VarRef(None), VarRef(None)

x_type   = [T, "Box"]       # Box<T>
op_type  = [T, R, "Fn"]     # (T) -> R
res1     = [R, "Box"]       # Box<R>：内部“保持”的是 R 槽位本身，而非 None

# 阶段 0：尚未获得任何调用约束
replace_var_in(res1, {})    # => [None, 'Box']

# 阶段 1：调用点传入 x = Box<Int>，合一 [T, "Box"] 与 ["Int", "Box"] → T.v = "Int"
T.v = "Int"
replace_var_in(op_type, {}) # => ['Int', None, 'Fn']（op 的入参自动收窄为 Int）

# 阶段 2：调用点传入 op = (Int) -> Str，合一 [T, R, "Fn"] 与 ["Int", "Str", "Fn"] → R.v = "Str"
R.v = "Str"
replace_var_in(res1, {})    # => ['Str', 'Box']（res1 根本没重建，直接跟着变成 Box<Str>）
```

如果此时另一处代码把 `op` 传成了 `(Bool) -> Str`，合一对账时发现 `T.v` 已经被钉死为 `"Int"` 而非 `"Bool"`，编译器立刻报错——这正是写泛型代码时，常常在“看似无关的另一行”撞见类型冲突的原因：那两行背后攥着同一个 `VarRef` 槽位。

### 3. 一个实例：`[i32, list]` 的 `toString`

把上面的记法落到具体调用：`toString` 对列表的实现，要“先对每个元素调用元素自己的 `T.toString`”：

- **`SIG`**（`[[T, "list"], R, "Fn"]`）：`list<T>` 这份 `toString` 实现的签名。它是“列表的 `toString`”，所以输入是 `list<T>`
- **`ELEM`**（`[T, R, "Fn"]`）：这份实现内部要对每个元素调用的“元素 `toString`”，吃进 `T`，吐出 `R`。
- **`CALL`**（`["i32", "list"]`）：调用点 `toString([1, 2, 3])` 的实参类型。
- **`PICK`**（`["i32", "str", "Fn"]`）：实现表里选中的那份，即 `i32` 的 `toString`。

`SIG` 与 `ELEM` 里的 `T` 是**同一个槽位**，`R` 也是，我们选择的 unify'AB 算法本质上只依靠这一点。

填值分三步：① `CALL` 与 `SIG` 的 `[T, "list"]` 合一，`T.v = i32`；② 按 `T = i32` 在实现表里选中 `PICK`

③ `PICK` 与 `ELEM` 合一，`R.v = str`。

先看缩小版（只留槽位与三步填值，我们先省去共享VarRef边）：

```mermaid
flowchart TD
    SIG["SIG · list 的 toString<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[[T, #39;list#39;], R, #39;Fn#39;]</span>"]
    ELEM["ELEM · 元素 toString<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[T, R, #39;Fn#39;]</span>"]
    CALL["CALL · 实参<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;list#39;]</span>"]
    PICK["PICK · 实现<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;str#39;, #39;Fn#39;]</span>"]
    T_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T</span>"))
    R_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R</span>"))

    SIG ~~~ ELEM
    CALL -->|"<span style='background:rgb(220,38,38);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>1</span> <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T.v</span> = i32"| T_SLOT
    T_SLOT -.->|"联动"| ELEM
    ELEM -->|"<span style='background:rgb(37,99,235);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>2</span> 查表"| PICK
    PICK -->|"<span style='background:rgb(22,163,74);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>3</span> <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R.v</span> = str"| R_SLOT
    R_SLOT -.->|"联动（完成后直接copy一份 [str, list]）"| SIG

    classDef slot fill:#fde68a,stroke:#b45309,color:#451a03
    classDef typ fill:#dbeafe,stroke:#1d4ed8,color:#172554
    classDef site fill:#dcfce7,stroke:#15803d,color:#052e16
    class T_SLOT,R_SLOT slot
    class SIG,ELEM typ
    class CALL,PICK site
```

完整版（含共享引用边）：

```mermaid
flowchart TD
    CALL["调用点实参<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[1, 2, 3] : [#39;i32#39;, #39;list#39;]</span>"]
    SIG["toString 签名<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[[T, #39;list#39;], R, #39;Fn#39;]</span>"]
    ELEM["列表实现内部需要的元素 toString<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[T, R, #39;Fn#39;]</span>"]
    T_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T</span><br/>VarRef(None)"))
    R_SLOT(("槽位 <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R</span><br/>VarRef(None)"))
    PICK["实现表命中<br/><span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;str#39;, #39;Fn#39;]</span>"]

    SIG -->|"共享引用"| T_SLOT
    SIG -->|"共享引用"| R_SLOT
    ELEM -->|"共享引用"| T_SLOT
    ELEM -->|"共享引用"| R_SLOT
    CALL -->|"<span style='background:rgb(220,38,38);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>1</span> 合一 <span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[T, #39;list#39;]</span> ≟ <span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, #39;list#39;]</span> → <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>T.v</span> = i32"| T_SLOT
    T_SLOT -.->|"联动：ELEM 变成 <span style='background:rgb(191,219,254);color:rgb(23,37,84);padding:0 4px;border-radius:3px;font-family:monospace'>[#39;i32#39;, R, #39;Fn#39;]</span>"| ELEM
    ELEM -->|"<span style='background:rgb(37,99,235);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>2</span> 查实现表"| PICK
    PICK -->|"<span style='background:rgb(22,163,74);color:white;padding:0 6px;border-radius:9px;font-weight:bold'>3</span> 合一 → <span style='background:rgb(252,211,77);color:rgb(69,26,3);padding:0 4px;border-radius:3px;font-family:monospace'>R.v</span> = str"| R_SLOT
    R_SLOT -.->|"联动：SIG 返回值变成 str"| SIG

    classDef slot fill:#fde68a,stroke:#b45309,color:#451a03
    classDef typ fill:#dbeafe,stroke:#1d4ed8,color:#172554
    classDef site fill:#dcfce7,stroke:#15803d,color:#052e16
    class T_SLOT,R_SLOT slot
    class SIG,ELEM typ
    class CALL,PICK site
```

前面“合一”都是手工写 `T.v = ...`，这里补上一个最小的 `unify`：空槽位填对方，已填槽位用它的值继续对账，列表逐项对齐，对不上就报冲突：

```python
def unify(a, b):
  match (a, b):
    case (VarRef(v=None), _): a.v = b           # 空槽位：填入对方
    case (_, VarRef(v=None)): b.v = a
    case (VarRef(), _):       unify(a.v, b)     # 已填槽位：拿它的值继续对账
    case (_, VarRef()):       unify(a, b.v)
    case (list(), list()) if len(a) == len(b):
      for x, y in zip(a, b): unify(x, y)        # 子树逐项对齐
    case _ if a == b: pass
    case _: raise TypeError(f"类型冲突: {a} vs {b}")

T, R = VarRef(None), VarRef(None)
to_string = [[T, "list"], R, "Fn"]       # list<T> -> R
elem      = [T, R, "Fn"]                 # 列表实现内部：T -> R

replace_var_in(to_string, {})            # => [[None, 'list'], None, 'Fn']
replace_var_in(elem, {})                 # => [None, None, 'Fn']

unify(to_string[0], ["i32", "list"])     # ① 调用点实参 list<i32>，T.v = 'i32'
replace_var_in(elem, {})                 # => ['i32', None, 'Fn']（elem 没重建，直接联动）

impls = {("i32", "str", "Fn"): lambda n: str(n)}
sig = next(k for k in impls if try_unify(elem, list(k)))  # ② 按 T=i32 在实现表里选中 i32 → str
                                         # ③ 合一同时 R.v = 'str'
replace_var_in(to_string, {})            # => [['i32', 'list'], 'str', 'Fn']（返回值 R 也联动）
show = impls[sig]
"[" + ", ".join(show(n) for n in [1, 2, 3]) + "]"   # => '[1, 2, 3]'

unify(to_string[0], ["bool", "list"])    # TypeError: 类型冲突: i32 vs bool
```

选实现靠的是 `T` 被填定之后的 `elem`，而 `R` 反过来由选中的实现填出：**输入类型决定分派到哪份 `toString`，被选中的实现又把返回类型回填到所有共享 `R` 的地方**；同一个 `T` 若被两个调用点钉成不同类型，冲突在合一那一步就暴露。（`try_unify` 即“`unify` 成功返回 `True`、遇到冲突返回 `False`”的包装，这里省略。）

### 4. 回到“图 vs 纯树”的闭环

把本章与上一章对照起来看，编译器的两段分工一目了然：

| 阶段 | 内部数据结构 | 对待 `VarRef` 的态度 | 目的 |
| --- | --- | --- | --- |
| **类型推理 / 约束求解期** | 共享槽位的**图（DAG）** | **刻意保留 `VarRef` 不拆封** | 利用 [:cellvar] 式引用共享，让一处合一自动联动所有关联类型 |
| **推理收尾 / 编译期常量折叠** | 类似 JSON 的 **[:无图纯树结构]** | **全部拆封 `.v`，严禁残余未知槽位** | 剥掉引用边与命名复用，落盘为独立、可序列化、可直接生成机器码的静态树 |

## 环境帧-组装期与处理期之别

如果把函数看作一台加工机器，**环境帧就是挂在机器侧面的一只暗盒**，里面藏着机器运转所需的私有因素。一旦看透这一点，函数式闭包与面向对象实例之间的高墙会瞬间倒塌：

```js
// 闭包版：外部调用 T(42) 时把 a=42 封进环境帧盒子
const T = (a) => () => a;

// 对象版：new T(42) 时把 a=42 封进实例属性盒子
class TClass {
  constructor(a) { this.a = a; }
  call = () => this.a;
}

T(42)() === new TClass(42).call(); // true —— 同构的“盒子 + 入口”
```

闭包是“只暴露一个方法的对象”，对象是“带字段名和多个方法的环境帧”。更重要的是，这个“装盒子”的动作直接把程序生命周期劈成了界限分明的两段：**图的组装期（Assembly / Init Phase）**与**数据的处理期（Execution / Runtime Phase）**。

```mermaid
flowchart TD
    subgraph "阶段一：组装期（Init / Build）"
        A1["读配置 / 注入依赖"] --> A2["可变构图：拼路由、挂闭包、填盒子"]
        A2 --> A3["校验拓扑 & 冻结不可变结构"]
    end
    subgraph "阶段二：处理期（Run / Handle）"
        B1["海量请求 / 事件流涌入"] --> B2["只读查表 + 零配置开销执行"]
    end
    A3 -->|"跨越边界：一次定型，万次复用"| B1
```

为什么优秀架构一定要严守**组装期**与**处理期**之别？
1. **可变性隔离**：组装期需要频繁增删节点、追加元素、建立互相引用；处理期一旦并发跑起来，任何结构变动都是数据竞争与不确定性的温床。
2. **成本前置**：正则编译、依赖解析、权限表展平、环境帧捕获全压在启动 `init` 阶段一次性算清，处理期只剩纯粹的热路径跳转。

Kotlin 标准库里的 **`buildList {}`** 与 **`buildString {}`** 是这一哲学最精炼的微缩模型：

```kotlin
// 组装期：Lambda 内部持有 MutableList / StringBuilder，可以自由 add / append / 写条件循环
val pipeline: List<String> = buildList {
  add("auth")
  if (enableAudit) add("audit")
  addAll(extraPlugins)
} // ← 花括号闭合的瞬间跨越边界：底层容器被冻结，对外只暴露只读 List

val sql: String = buildString {
  append("SELECT id, name FROM users")
  if (onlyActive) append(" WHERE active = 1")
  append(" LIMIT ").append(limit)
} // ← 走出组装块，收口为不可变 String，交给处理期高频复用
```

放大到整个系统，路由树、依赖图、中间件闭包都可以先组装好。可网站不关门，我偏要现在改配置呢？[:让新旧两张图同时活一会儿](#一份配置能活多久)。

## 一份配置能活多久

搜索服务正拿第 7 版词典查“活鱼”，查到一半我给“鱼”添了个同义词。**这一单该拿第几版给结果排次序？** 若查找用第 7 版，排序却用第 8 版，事后你拿哪一版都复现不出来。

```js
// 同一 JS 线程，build 同步校验、编译；发布后的内部数据不再改写
function engine(initial, build) {
  let current = {rev: 0, run: build(initial)}
  return {
    async search(q) {
      const {rev, run} = current
      return {rev, rows: await run(q)}
    },
    reload(config) {
      const run = build(config)
      current = {rev: current.rev + 1, run}
    }
  }
}
```

**热更新**只换入口。`build` 抛错，旧入口还在；老请求把旧 `run` 抓在 [:环境帧] 里，过了 `await` 也没换票。前提是 `run` 自己用的词典也属于那一版，别半路又去摸全局变量。旧版若还占着文件、连接，得等最后一个使用者退场再关。多线程发布得另做同步。

### 说是复制，能不能先欠着

换八万条词里的一个字，每次都复制八万条？**写时复制（CoW）**让两个版本先共用没变的部分，谁要写，谁取得一份私有副本。若词典分册，我可以只换那一页、那一册的目录、总目录，别册继续共读。应用里手工沿路径复制，跟操作系统按页复制，选的单位不同。

[mmap](https://man7.org/linux/man-pages/man2/mmap.2.html) 能把文件的一段映进进程地址空间。`MAP_PRIVATE` 的私有写入不写回原文件，常靠页级 CoW 实现；`MAP_SHARED` 的修改则可被同一映射区域的其他共享者看见。**私有写不等于文件快照**：别人后来改原文件，你能看到什么，不能拿它当版本协议。热更大词典可以另写新文件，完成后在同一文件系统内原子替换路径；旧映射仍指着旧文件，新打开的读者才接到新版。

改一个字节，若为此复制整张 4 KiB 页，光内存搬运就放大了 4096 倍。若每敲一个字又把整份 JSON 重写、同步给十个客户端，磁盘和网络还要各付一遍。说**写放大**得指明量哪一层；脏了一页可不等于硬盘当场写了一页。

### 为什么共享边界会闹到 CVE

隔离承诺说“你改你的，别人的不动”，优化却偏要大家先共用。所有写入路径、并发交接和对象寿命都得守住同一条约定。边界若还隔着不同权限的使用者，串写就可能从普通错误变成安全问题。CVE 是公开漏洞的编号，不是 CoW 的必然代价。

JS 原型链提供一面小镜子。`const draft = Object.create(defaults)`，读不到自有属性就往原型找。若 `defaults` 上的 `theme` 是普通可写字符串，`draft.theme = 'dark'` 可以在自己这层遮住它；可 `draft.palette` 若拿到一个共享对象，改它的字段，别的读者也会看见。**属性查找有后备，嵌套对象没有自动 CoW。** 浅拷贝和只冻外壳也保不住里面。让已发布的分支只读，编辑时复制要改的路径，能少猜许多“这个盒子是谁的”。

### 为什么消息里老有个 rev 加一

“把第 3 行删掉”送达两次，会删掉两行。“在第 7 版上删第 3 行，得到第 8 版”就能对账了。约好同一份列表由一个权威写端连续编号，修改与升版在同一笔事务里提交：

- 手里是 7，收到 `{base:7, rev:8, …}`，应用后一起换到 8。
- 手里已是 8 或更高，旧补丁不重放。
- 手里才 6，先补缺的那一版；补不到就取带版本的快照。新客也从快照起步。

两个编辑者都拿着 7 来写，不能各自喊一声 `+1` 就算成功。写端要原子核对基版，后到的重新读、合并或报告冲突。**`rev` 给状态排辈分，`requestId` 给提问排先后。** 新版词典也可能答的是上一个问题。见 [:第六卷](#一个搜索框里的分布式系统)。

## 铁路面向编程与语言设计反思

写业务代码时，人脑天然只关心**快乐路径（Happy Path）**——读配置、查用户、扣库存、发回执，顺顺当当一气呵成；但工程现实中处处埋伏着**悲伤路径（Sad Path）**——文件不存在、网络超时、字段非法、余额不足。铁路面向编程的核心，就是让快乐路径像直轨一样笔直写下来，任何一站出事故就自动拨道岔切进平行的悲伤轨道，绝不把主干淹没在层层缩进里。

真正剥离各种语言的花哨语法后会发现，99% 的业务悲伤路径其实只归结为**三类极其朴素的意图**：

```kotlin
// 1. 整体化失败消息：一段细碎步骤只要任一环节失败，对外统一收束成带业务语义的失败信息
val report = tryOr("生成月度结算单失败(uid=$uid)") {
  val orders = fetchOrders(uid)
  val tax    = calcTax(orders)
  renderPdf(orders, tax)
}

// 2. 降级默认值：非关键路径失败时回退安全值，主流程继续沿快乐轨道走
val retryLimit = tryOr({ 0 }) {
  readConfig("retry.limit").toInt()
}

// 3. 提前终止：守卫条件或前置步骤失败时直接截断当前函数，阻止后续副作用
val token = tryOr({ return }) {
  parseBearerHeader(req)
}
```

拿这三把尺子去量主流语言，高下立判：

| 语言 / 方案 | 应对三类悲伤路径的写法 | 核心痛点或亮点 |
| --- | --- | --- |
| **Go** | 每一步手工 `if err != nil { return ..., fmt.Errorf(...) }` | 把三类意图全部碾平为同一种低级分支；业务代码里一半行数是 `if err != nil`，快乐路径被切得支离破碎。 |
| **Rust (`anyhow`)** | `?` 配合 `.context("整体化失败消息")` / `.unwrap_or(0)` | 最逼近“双轨三类意图”的工业设计；但生态仍长期在应用层 `anyhow` 与库层 `thiserror` 之间来回拉扯，闭包与异步边界上的 `?` 也常打断心流。 |
| **Java** | Checked Exception 强迫沿调用链逐层 `throws` 或套 `try-catch` | 为了防漏错强加过重仪式，结果开发者被迫到处 `catch (Exception e) { throw new RuntimeException(e); }`，Stream Lambda 里更是直接与受检异常正面冲突。 |
| **Kotlin** | 取消受检异常；`runCatching` + `getOrDefault` / `getOrElse { return }`；外加 **`require`** / **`check`** | 实用主义最贴近三类原语：还把“谁的锅”在语言标准库里划得清清楚楚——**`require(cond) { "msg" }`** 专验外部入参契约（甩 `IllegalArgumentException`，调用方背锅），**`check(cond) { "msg" }`** 专验对象内部状态不变量（甩 `IllegalStateException`，自身状态机坏了）。 |

```kotlin
// Kotlin：用 require / check 划清责任边界，用 runCatching 贴近三类 tryOr
fun withdraw(amount: Int): Result<Int> {
  require(amount > 0) { "提现金额必须为正: $amount" }   // 外部契约：怪调用方
  check(status == Status.OPEN) { "账户未处于开启态" }    // 内部不变量：怪状态机

  val fee = runCatching { queryFee(amount) }.getOrDefault(0) // tryOr({ 0 })
  return runCatching { executeDebit(amount + fee) }
}
```

由此还能得出一个刺痛人心的推论：**为什么 LLM 在写错误处理这件事上表现得格外出色？**

帮 Go 补齐几十段 `if err != nil`、帮 Java 包装受检异常、帮 Rust 写一长串 `impl From<E1> for AppError`，LLM 几乎从不怯场，速度碾压人类。但这恰恰不是因为错误处理是什么深奥智力题，而是**主流编程语言在错误处理抽象上设计失败的铁证**：

本该用三类声明式意图（整体归因、回退默认、早退截断）寥寥几行就说清的悲伤路径，被语言强行拆碎成了海量低信息密度、高重复度、高度可预测的语法砖块。LLM 本质上是压缩与续写高冗余模式的机器——**一门语言越需要 LLM 替你疯狂补样板，越说明它向人类征收了过高的 [:复杂性税]。**


[^同像性]: 普通函数只能读写运行时传入的数据值，而宏在编译期直接把“代码本身”当成可遍历、可重写的数据结构来变换，展开后在运行时零额外负担。 **好比厨房里菜谱和食材长成了同一副模样——普通厨师只管把食材下锅翻炒，宏却能直接拿起剪刀把“菜谱纸”剪贴、折叠**、批量改写成一份全新菜谱，再交给厨师按新方子下锅。
[^AST]: 抽象语法树把一维线性文本拆解成嵌套的树状图——例如 `(L(is)p)` 对应 `["L", ["is"], "p"]`，处理时必须沿 `list | str` 两条枝条递归匹配替换；条件表达式、箭头函数本质也都是同构的节点图，而动态语言里语句化的 `def`/`class` 搭配闭包则成了零摩擦的“穷人的宏”。完整展开见 [:AST 与穷人的宏](#AST与穷人的宏)。
[^环境帧]: **就像盒子里藏着的私有因素，闭包或实例在初始化时把外部依赖封进随身盒子，直接挂钩于数据流与启动后 `init` 阶段的“图的组装期”——`T = a => () => a` 与 `class T(var a) { call = () => this.a }` 本质完全同理。**完整展开见 [:环境帧：组装期与处理期之别](#环境帧-组装期与处理期之别)。
[^JIT]: 即时编译把解释器的“冷启动秒开”与编译器的“热点极限吞吐”焊进同一台引擎：冷路径直接解释执行免去编译等待，一旦监测到某段循环反复跑热，后台立刻特化编译成机器码并无缝热切换。**就像老练的同声传译——偶遇生僻句先逐字硬翻保证不断线，一旦听出对方反复念同一句高频金句，立刻练成脱口而出的顺口溜，下次听见开头直接整句吐出。**
[^积类型与和类型]: 点奶茶时，积类型（`tuple`）是“杯型 × 甜度 × 加料”缺一不可；和类型（`enum`）是支付方式 **在“微信 | 支付宝 | 现金”里互斥择一，且各分支自带专属字段(Protocol)。**
[^穷尽模式匹配]: 编译器将和类型（`enum`）的全部合法分支收束为封闭清单，强制每个 `match` 必须为每一种变体交代去向；日后只要新增一个枚举分支，所有漏改的调用点都会在编译期直接拦停。**就像机场安检的分类传送带——牌子上列出的每类行李都必须接好对应滑道，少接一条或新添品类没安排出口，传送带直接锁死不让开机。**
[^偏求值与柯里化]: 提前固定多参函数里的公共上下文，生成只等剩余变动参数的特化函数。**就像在 Excel 里把固定列和绝对引用公式定好后整列下拉，每行只需修改各自变动的那几个格子**；从数据视角看，`form`（表单）本质上就是 `table > tr` 的个体化视角——表格把全量行摊平，表单则是锁死公共表头与默认值后，把单条记录摘出来逐格填写。
[^铁路面向编程]: 把执行流明确切分为并行的“快乐路径”与“悲伤路径”两条轨道，正常值顺轨推进，错误自动切轨直达出口；现实工程中几乎所有悲伤路径都能收束进三类 `tryOr` 语义。完整展开见 [:铁路面向编程与语言设计反思](#铁路面向编程与语言设计反思)。
[^守卫条件]: 在模式匹配命中分支并顺手剖出内部字段的同一瞬间，紧跟着追加一道布尔门槛（如 `if x > 0`），把 **“按结构分流”和“按数值二次筛滤”压进同一行声明式规则**，省去+1层嵌套的 `if`。**好比检票口旁边多立了一把身高尺——先按票型走对通道，再顺手过一道身高红线，两关都过才给你一张登机牌。**
[^标签联合对象]: 在动态或结构化类型体系中，给每种数据变体统一挂上一个不可变的判别字段（如 `kind: "Click"`），让派发表和类型收窄都能单凭标签在常数时间内锁定载荷形状，把异构消息安全收进同一协议。**就像物流仓里所有快递箱外面统一贴一张醒目的品名贴纸，分拣员连胶带都不用划开，扫一眼贴纸就知道里面装的是坐标还是按键。**
[^解构赋值]: **就像提前约定好“填空题里的下划线”，直接按位置或键名摘出姓名和班级，外面原本有几栏、怎么排序或翻译都不影响取值。**进一步说，`match` 搭配解构正是借用“声明—使用的对称性”（怎么构造数据，就用同构形状拆解它）大幅压低认知门槛，也极其契合 AI 编写；但一旦解构出的局部变量超过 5 个，满屏孤立名字反倒不如挂在实例上按 `this.var1~5` 点取，或**像 [:代码-const-handlers](#代码-const-handlers) 那样用闭包局部隔离。**
[^结构化克隆]: `postMessage` 跨线程传信时的默认隔离机制——自动递归深拷贝对象图、数组、日期与二进制缓冲，在目标线程重建一份独立副本，从根源上切断共享可变内存引发的数据竞争。**就像两间办公室隔窗递文件，绝不把唯一原稿交出去让两边同时涂改，而是先完整复印装进新信封递走，收发双方各改各的底稿，互不干扰。**
[^工作窃取队列]: 奶茶店两位店员各守一只两头开口的托盘：自己刚做好的热饮从前头顺手先封口，隔壁闲下来时绕到你后头端走几杯旧单子帮忙做。
[^侵入式等待链表]: 幼儿园小朋友排队领苹果，不用另写花名册，每人伸手搭在前一人肩膀上就自己串成了一支零额外开销的队伍。
[^背压机制]: 早高峰地铁站限流护栏：站台（竹篓）一旦站满，入口闸机自动放慢放行，把压力自然顶回站外，绝不把站台挤塌。
[^多米诺骨牌]: 摆骨牌的人在组装期就把每块牌之间的依赖一次摆好（谁依赖谁、谁触发谁），之后只推第一块，后面的牌自己依次倒下，无人逐块喊话。若两条路径汇到同一块牌，它必须只倒一次，否则会出现中间态“闪烁”（响应式里的 diamond 问题，靠拓扑排序解决）。
[^捕获环境]: **像宇航员出舱时背上的生命维持背包：外层函数返回，栈帧随之撤走，但 `user`、`clicks` 这些氧气被装进背包，跟着返回的回调一起活下去。**背包里装的是引用而非复印件，所以 `clicks += 1` 每次都改到同一份；Alice 与 Bob 各背一只独立背包，互不串气。代价也在这里：背包不卸，里面的东西就一直占着内存。
[^递归调用栈]: **像一叠往上摞的盘子：每往嵌套深处钻一层就新摞一只盘子，返回时再逐只端走。** 这叠盘子记得当前路径，却未必记得 [:以前见过谁](#链表为什么追得上)。
[^长度前缀自定界]: 报信前先喊一句“接下来 5 个字节直接抄”，哪怕里面夹着冒号或结束符也不怕。关键是两端得拿 [:同一把尺](#一个字有多长)。
[^命令式游标杂务]: 厨师边看菜谱边做菜，手里还得拿根筷子按着“现在读到第几行第几个字”，每切一刀都要回头确认。于是每个分支都在重复同一套手艺：`s[i]` 取字、`i++` 挪位、`indexOf` 找边界、`i = e + 1` 对账；读写两边还要各抄一遍同构的结构分支。两份几乎一样的样板，改一处就漏一处，游标越多、文法越深，重复越多——见 [:代码-const-dump](#代码-const-dump) 中 `load` 的每个分支，那根筷子始终被按在 `i` 上。
[^双向编解码子]: 用一份结构定义同时装配 `dump` 和 `load`，减少两边各改各的错位。至于两边是否都符合协议，还要拿 [:独立的字节样本](#一个字有多长) 对账。
[^纯游标传递]: 每个 `load(s, i)` 不偷偷修改外部下标，而是返回 `[值, 新位置]`；试探失败返回 `null` 时原位置毫发无损，天然支持回溯。
[^约定优于配置]: 顺手的厨房默认盐放左一格、酱油放左二格，平时做菜不用顿顿写调料摆放说明书，只在例外时才专门交代。
[^虚拟 DOM 调和]: 给定新的界面描述，哪些组件可以保留原有状态，哪些要换掉？这和谁通知更新、多久画一帧是不同的问题。见 [:虚拟DOM调和与轮询](#虚拟DOM调和与轮询)。
[^最小惊讶原则]: 门把手不该贴“请逆时针转 35 度再提拉”的说明书，顺着身体本能一握即开——Ruby 追求代码写出来**像大脑本来的直觉。**
[^复杂性税]: 下楼买根葱却要先穿防化服、走三道安检门——当工具本身的维护精力超过业务本身时，多出来的体力活就是复杂性税。
[^轮询]: 不等对方通知，自己反复去问“有没有变化”。像每隔一小时去快递柜看一眼。收到短信才出门取件，也有“取”，却不是轮询。
[^脏标记]: 在状态对象上贴一张“已过期”的便利贴。状态改了只贴标签，不立刻重画；等下一次调度时统一处理。**像办公室待办板，谁改了东西就写一笔，午休时统一处理。**
[^tick]: 调度器的一次“心跳”，例如浏览器每帧约 16.7 毫秒（60Hz）的渲染时机。同一个 tick 内的多次状态修改会被合并成一次渲染。
[^diff]: 比较两棵树的差异，只输出“哪里变了”。**像两版合同逐条对照，只标红改动的条款，不重印整份合同。**
[^memo]: 把组件上次的输入记在小本子上，新输入与旧输入浅比较相同，就直接沿用上次结果，跳过整棵子树。**像外卖订单没变，就不重新做一份。**
[^cellvar]: Python 为被内层闭包捕获的局部变量套上的“中转引用盒”（cell）：外层函数返回后盒子仍留在堆上，内外共享同一盒子而非值拷贝。**像合租屋的白板，谁改了数字，大家抬头都看得见。**
[^准引用与反引用]: Lisp 里单引号是 quote 的简写，整段当数据；反引号是 quasiquote，模板里可以用逗号 unquote 挖洞。洞里的式子在构造模板时求值；若模板在宏展开时构造，才是展开时求值。
[^无图纯树结构]: 每个节点只被唯一父节点引用、叶子全是字面量的树，不查外部环境就能递归求值或序列化。例如 `{"op": "add", "args": [1, 2]}` 是纯树。若 `args[0]` 换成一个要等 `argv` 才知道值的 `VarRef`，又与别处共享同一个盒子，它就成了依赖外部状态的图，编译期无法折叠。**像拆箱即拼的乐高；带未通电 `VarRef` 的图则像插着空插座的设备，出厂前无法定型。**
[^类型变量]: 类型推理阶段为未知类型预先占好的空位（如泛型中的 `T`、`R`），在代码里实现为一枚初始值为 `None` 的 `VarRef` 盒子。它本身不是具体类型，而是一张等待后续使用场景填写的空白支票；一旦填上 `"Int"`，所有引用这张支票的类型表达式同时兑现。
[^合一]: 类型推理里“把两棵带空槽位的类型树叠在一起对齐求解”的过程（Unification）：如果一边是具体类型 `"Int"`、另一边是空槽位 `T`，就把 `T.v` 设为 `"Int"`；如果两边都是已填好的具体类型但对不上（如 `"Int"` 撞上 `"Bool"`），立刻报类型冲突。**像把两张各有缺角的拼图叠在一起对光核对——一方缺口正好被另一方的图案补全，若同一格颜色打架，就说明两块根本不是同一套图。**
[^key]: 给列表每一项贴一个稳定的身份号。中间插入一条时，框架靠编号认出哪些节点原本就在，只移动它们，而不是全部重建。**像班级点名册，靠学号认人，而不是靠座位。**
[^中间态]: 状态在某一瞬间经历的过渡值。例如按钮从“加载中”切到“成功”，中间的“加载 50%”一闪而过；只渲染最终值，这些过渡就被丢掉了。
[^Signals]: 细粒度响应式的代表思路：每个值自己记得谁在用它，变化时直接通知订阅者，不必重跑整个组件。**像门铃系统，按一下只响到订阅的那几户。**
[^细粒度响应式]: 依赖关系在数据层直接建立，变化只更新用到它的那一小块界面，而不是从根重跑。与虚拟 DOM 的“拉”相对，是“推”。
[^只取最后]: 缓冲里只保留最新的一条，新值覆盖旧值。**像电梯按钮：按十次和按一次，电梯都只去一次目的地。**
[^CG]: 计算机图形学（Computer Graphics）。这里指游戏与渲染引擎的 GPU 呈现流程。
[^mailbox 呈现]: 图形呈现的一种模式：只有一个“信箱”槽位，渲染线程不断把新完成的帧投进去，显示器取走的永远是最新一帧，旧帧直接被覆盖。**像信箱只留最新一封信，旧信压在下面直接扔掉。**
[^三缓冲]: 三块帧缓冲：一块给显示器读，一块待显示，一块给 GPU 画。GPU 不必等显示器，画好的新帧直接覆盖待显示的那块。**像三个交接盒，永远取到最新的一份。**
[^背压传导]: 下游处理不过来，就沿链路把“慢”一级级回传给上游，迫使上游减速。**像水管堵了，压力从出口倒推回水源。**
[^阻塞推送]: 生产者直接调用消费者函数，并等它完整执行完才返回。**像打电话时对方讲完才能挂机，对方慢，你就一直等。**
[^需求信号]: Reactive Streams 的 `request(n)` 协议：消费者主动告诉上游“我还能接 n 个”，上游只发这么多。把推送变成按需取用。**像自助餐按人头取菜，厨房不会一股脑倒满整桌。**

## 仪器面向编程

给我一张照片。我说“再亮一点”，你把 `1.2` 改成 `1.3`，重跑，给我第二张。第三次我说“还是第一张好，但嘴角那块能不能单独调？”

**前两回你交付了两张图。第三回，干脆把钮也给我。**

下面是一个能单独存成 HTML 的小仪器。拿一行字当底片，拧到透明，再拧回来。把 [:importmap] 放在使用它的模块前面：

```html
<p id="film">亮一点点。再亮一点点。</p>
<script type="importmap">
{"imports":{"lil-gui":"https://cdn.jsdelivr.net/npm/lil-gui@0.20.0/+esm"}}
</script>
<script type="module">
  import GUI from 'lil-gui'
  const film = document.querySelector('#film')
  const p = { gain: 1 }
  const render = () => { film.style.opacity = p.gain }
  new GUI().add(p, 'gain', 0, 1, 0.01).onChange(render)
  render()
</script>
```

换成 Tweakpane，绑定那行是 `pane.addBinding(p, 'gain', {min: 0, max: 1}).on('change', render)`。改的是同一个 `p.gain`。先给它接字的透明度，明天换成滤镜 `x + gain * F(x)` 的残差强度，面板都不用认得照片。

这里藏着一个 [:环境帧] 实验。把 `const { gain } = p` 写在 `render` 外面，让回调只读 `gain`，再拧拧看。面板上的数明明动了，字却不动了！**组装时抄了一个数，和处理时去同一只盒子里取数，差一个取值时机。**

下一步：[:把这只钮寄给别人](#单页仪器的参数表)，或者 [:把它装到实验报告里](#谁替我重跑下一格)。

## 谁替我重跑下一格

[Colab 的表单](https://colab.research.google.com/notebooks/forms.ipynb) 很妙。给一行 Python 的尾巴添个注释，Python 当没看见，编辑器却读出了一把尺子：

```python
#@title 嘴角提亮
gain = 0.2 #@param {type:"slider", min:0, max:1, step:0.01}
```

在 `.ipynb` 里换个做法。[ipywidgets](https://ipywidgets.readthedocs.io/en/stable/examples/Using%20Interact.html) 的 `interact` 可以把关键字参数接到控件，拖一下就拿新值调用一次函数：

```python
from ipywidgets import interact

@interact(gain=(0.0, 1.0, 0.01))
def preview(gain=0.2):
    return 100 + gain * 20
```

一个把表单声明贴在赋值旁，一个把 widget 接到函数入口。可我在**另一格**也画了张图呢？谁告诉那一格，该醒了？

试试普通 Notebook，先让 A 格写 `gain = 0.2`，三格从上往下跑完，再把 A 改成 `0.8`，只跑 A 和 C：

| 格 | 纸面上写着 | 内核里留下的值 |
| --- | --- | --- |
| A | `gain = 0.8` | `0.8` |
| B | `y = 100 + gain * 20` | 上次用 `0.2` 算的 `104` |
| C | `print(gain, y)` | `0.8 104.0` |

重启内核、全部运行，变成 `0.8 116.0`。**读者拿到了我的文章，没拿到我当时按 Shift+Enter 的先后顺序。** 保存下来的输出也不是可以复活那次内核的存档。

[marimo.io](https://marimo.io/) 在这儿换了一条规矩：从每格定义和读取的名字画出[依赖图](https://docs.marimo.io/guides/reactivity/)。把 C 拖到文章最上面给人先看，机器仍知道 B 得先算。默认改跑 A 就连带重跑 B、C；昂贵的实验可选 lazy，先标过期，等我点头再算。

想给它装同一只钮？先单独一格 `import marimo as mo`，A 格建 `knob = mo.ui.slider(0, 100, value=20)` 并在末行写 `knob`，另开一格 `gain = knob.value / 100`。B、C 不动。别把读 `.value` 塞回造控件的格里。

跟 [:React](#虚拟DOM调和与轮询) 对照：那边改状态，重算依赖它的画面；这边改上游，重算依赖它的实验。文件被别的进程改了，或者偷偷给列表 `append`，光看变量名可猜不出来。把输入版本也写成参数，重算才有据可依。

## 单页仪器的参数表

我说“把你刚才那张图发来”，你发了 `lab.html?gain=0.2`。我一打开就能继续拧。**一条地址，兼做了程序名、实参表和实验记录。** 这台 [:ESM] 单页仪器，哪些东西该跟着地址走？

| 我想改的是 | 放哪儿 | 换台机器还在吗 |
| --- | --- | --- |
| `import 'lil-gui'` 究竟取哪一版 | [:importmap] | 随页面发布，最好钉住版本 |
| 这次实验的 `gain` | [:URL参数] | 分享的链接里有 |
| 我习惯用的默认亮度 | [:localStorage] | 留在这个浏览器的同源存储里 |
| 拖到一半的临时值 | [:环境帧] 里的 `p` | 不必跟过去 |

把 [:单页例子](#仪器面向编程) 里的 `const p = …` 换成这几行。约好**链接优先，其次本机，最后出厂值**。尤其要试 `?gain=0`，不能拿 `|| 1` 偷懒：

```js
const url = new URL(location.href)
const gainOf = s => s?.trim() && Number(s) >= 0 && Number(s) <= 1
  ? Number(s) : undefined
const p = { gain: gainOf(url.searchParams.get('gain'))
  ?? gainOf(localStorage.getItem('lab.gain')) ?? 1 }
```

再给那行 `.onChange(render)` 接一个 `.onFinishChange(save)`，松手才记账。`save` 放在同一模块里：

```js
function save() {
  url.searchParams.set('gain', String(p.gain))
  history.replaceState(history.state, '', url)
  localStorage.setItem('lab.gain', String(p.gain))
}
```

为什么不用 `pushState`？试想从 0 拧到 1，按一百次返回才退得出实验室。真有一张图值得留下，就另设一个“存为对照”按钮，[:给它单开一页历史](#多页面Web)。本机存储可能被禁用，正式版可把读写包成失败时退回默认值的可选项。

### 退回 C 和 Java，少了什么

`getenv("GAIN")`、`System.getenv("GAIN")` 都能捞出字符串。C 的 `argv` 算上程序名，Java `main(String[] args)` 收到的是应用参数。写 `-g .2`、`--gain=.2`，还是 `-Dgain=.2`？最后这个放在 Java 类名前是 JVM 系统属性，要用 `System.getProperty` 取，压根没进 `args`。

[POSIX getopt](https://pubs.opengroup.org/onlinepubs/9799919799/functions/getopt.html) 当然有规范，它管短选项怎么拆；长选项、重名取首个还是末个、列表怎么拼、配置与环境变量谁盖过谁，各家继续约定。标准 C 库和 Java SE 也没给你一对开箱即用的通用 JSON 读写函数。一个项目引库，另一个项目又发明一套逗号转义。

Web 的 `?k=v` 和 Storage 也只给字符串。好用在 `URLSearchParams` 已经会拆重复键、转义，`JSON.stringify` / `JSON.parse` 能接手结构，浏览器还附送地址栏、书签和分享键。**我嫌 env 贫瘠，最直观的理由是：你怎么把刚跑通的那次调用，原样拖进收藏夹？**

再给仪器加四件小东西：拧得太快，用 [:requestAnimationFrame] 合并重画；嫌慢，用 [:performance.now] 量；想留一份对照组，先 [:structuredClone]；想把临时实验变成随手能调的工具，存进 [:DevTools Snippets]。

## 富文本的构造路径

挑一段带链接的粗体字，折起来，发到 TG，再粘进编辑器。看起来都是同一段字，动手的人却换了三回：

- [:默认折叠](#折叠与求值)：作者先把解释放好，读者决定什么时候看。
- [:OG 和 Telegram IV](#链接自带的两种读法)：我只发地址，收信的软件替我挑出头图，甚至排好整篇文章。
- [:粘贴格式保留](#粘贴时谁来选仪目)：源程序递出几种读法，目标程序挑自己还会编辑的那一种。

## 折叠与求值

`<details><summary>赶快点我</summary>折叠了！</details>` 没写 `open`，所以默认收着。写 `open="false"` 反而开了：布尔属性看在不在。给几段设相同的 `name`，还能让它们互斥展开。见 [HTML Living Standard](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-details-element)。

把“折叠了！”换成一张昂贵的图。**我还没点开，机器有没有付钱？**

- **折叠**：图的节点已经在 DOM 里。藏住不是延迟下载的保证。
- **lazy init**：只留画布，第一次展开才造图；合上再开，沿用那张。给 `details` 监听 `toggle`，回调里写 `if (box.open) chart ??= makeChart()`，其中 `let chart` 留在外头，`makeChart` 返回图表实例。
- **延迟调用**：给你 `() => makeChart()`，你每调用一回就重做一回。要只做一次，还得有上面那个记得结果的槽位。
- **Lisp 的 quote**：`'(+ 1 2)` 是 `(quote (+ 1 2))` 的简写，拿到的是能拆、能改写的列表，不是 3，也没有约定哪天自动帮你算成 3。`'quote` 本身则是引用符号 `quote`。

这就能分清 Quoted Reply 和“等会儿再说”了。我把你问的那句话摘出来，今天偏要研究它的措辞，不必照它的吩咐做。要在引文里留几个现场填写的洞，再看 [:准引用与反引用]。

## 链接自带的两种读法

人点 `essay.html#fish`，浏览器找 `id="fish"`。聊天软件拿到同一条地址，还没等人点，已经去读页面头上的 [Open Graph](https://ogp.me/) 名片了：

```html
<meta property="og:title" content="活鱼vs机器">
<meta property="og:type" content="article">
<meta property="og:url" content="https://example.org/essay.html">
<meta property="og:image" content="https://example.org/fish.jpg">
```

想让两篇文章各有头图，却只换了 `#fish` 和 `#machine`？片段不随 HTTP 请求发给服务器。给两篇文章各一个能直接返回对应 `<head>` 的地址，别指望预览程序替你跑完前端 JS。换图后还见旧图，先分清是源页面没改，还是预览被缓存了。

Telegram 的 [Instant View（IV）](https://instantview.telegram.org/) 更进一步：有匹配模板时，按规则抽出正文，排成轻量阅读页并缓存。**和 HTML 自带的 anchor 一样高级：我只给你一个地址，你却能替我省掉“翻到那一段”或“把正文从满屏杂物中找出来”的手工活。**

## 粘贴时谁来选仪目

从网页复制一个带超链接的词，先粘到地址栏，再粘到富文本框。一次 Ctrl+C，怎么能粘出两样东西？在 F12 跑一句，再往页面里粘一次：

```js
document.addEventListener('paste', e => console.log([...e.clipboardData.types]), {once:true})
```

看源程序给了什么。可能同时有 `text/plain`、`text/html`，也可能只有一种。[剪贴板](https://www.w3.org/TR/clipboard-apis/#clipboard-event-paste) 像一份菜单，**菜单能列好几道菜，点完单才是【仪目】里互斥的一支。**

1. **选仪目**：代码框选纯文本；富文本框会保留链接，优先取 HTML，没有就退回文本。接管浏览器默认插入时记得 `preventDefault()`，免得粘两遍。
2. **爬撕饵 parser**：在事件里用 `getData` 取走选中的表示。按编辑器允许的节点与属性解析，留下文字、粗体和链接，不把整块外来 HTML 直接塞进页面。
3. **action**：带上当时的选区，交出一封 `ReplaceSelection(range, nodes)`。撤销栈记一次，工具栏、字数和预览各自从新文档读状态。

[:React 那边的推与拉](#虚拟DOM调和与轮询) 在这里很好分：`paste` 把机会推过来，我当场拉取所需格式。连粘两次，即使最后只重画一次，也该有两份字。若只设一个 `lastPaste` 等下次 render 再猜发生了几次，第二次恰好粘了相同内容呢？

## 文本也是一张活的图

> 我聊话题，从来不会像论文那样盖章+死掉。

拿这句试试。今天我给“论文”补一句限定，三年前引用过它的人，**希望我改到他眼前那份吗？**

### 译文为什么像源码的 fork

把原文 fork 出去，一个人翻中文版，一个人翻日文版。两边都在原路径上整篇覆盖，合回来 Git 只知道同一行改出了两种答案。可我明明两种都要！

换个目录就好办了：`src/fish.md` 留原文，`zh/fish.md`、`ja/fish.md` 各写一份，连同插图、术语表一起合回同一仓库。每份译文记下它依据的原文 commit。下次 `git diff <那一版> HEAD -- src/fish.md`，译者只看上游改了哪几段。**合回来解决的是三份能共存，不是三种语言从此会自动同步。**

### Share 的是改错的机会

假如我在十门课的讲义里贴了十次“React 每个 tick 从根重画”。有学生做实验把我驳倒了。改完这份讲义，另外九班凭什么知道？明年助教还会从自己的下载目录再生出第十一份。

我对学院派最不满意的地方就在这里：发讲义时人人都有份，发勘误时却放任每个人各自落后。若十门课都引用 [:同一个计数器实验](#虚拟DOM调和与轮询)，我改一次，下回大家打开就是新版。`#xref` 还让我反过来找到哪些课得重新审视结论。这正是 [:共享槽位](#槽位替换与类型推理) 在文章里的用处。

### 给人读的名字，为什么不宜兼任永久地址

“虚拟 DOM 本质是轮询”后来被我改成了问句。倘若标题就是唯一的 ID，为了不让所有旧链接断掉，岂不是连认错都得保留原句？给段落一枚不随标题改的锚，如 `id="p72"`，链接上照样能写人话。已有的标题链接则留旧锚或做映射。

名字还会被抢注，甚至不用谁有恶意。Rust 的 HTTP 客户端怎么叫 `reqwest`？[作者在发布文末交代了](https://seanmonstar.com/blog/introducing-reqwest/#fn:1)：当时 `request` 已有人用，项目近乎停摆又联系不上作者，`requests` 也另有其人。**先到者占下一个好词，后来所有人都得学一次怪拼法。**

[Cargo 允许在使用处改名](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html#renaming-dependencies-in-cargotoml)。在 `[dependencies]` 里写 `web = { package = "reqwest", version = "0.12" }`，这边能写 `web::Client`，上游不必跟着改名。公共包名、本地叫法、版本约束，终于不用一个词干三份活。

### 什么时候偏要那条死鱼

若你正在反驳我三年前的原话，我把那句话改对了，倒显得你在胡说。Quoted Reply 可以留下当时那一句，旁边再附一条回到今天全文的链接。

Git 这个“网盘”还附赠回档。想看今天怎么用，给分支链接；要复核当年的实验，给 commit 的永久链接。新版库删了 API，老程序一启动就报错；也有人单纯喜欢旧界面。试 `git worktree add --detach ../old <提交号>`，新旧两版可以并排开着，不用拿今天的工作区陪葬。要跑出当年的效果，依赖锁文件、工具链和数据也得留。

**跟着我想，用活链接；查我当时说过什么，用快照。** 好的引用界面两个都给。

## 构造路径

我给你两张一模一样的曲线图。现在，把横轴从线性改成对数，再把第三个点删掉。

一张是截图，另一张是 [:有参数的实验](#谁替我重跑下一格)。到要改图时，才看出第一张把哪些东西压没了。语音念一遍括号很快，过十分钟我要把其中三项提成公因式呢？触屏把按钮放大也容易，可原本靠悬停预览、右键另开、两栏并排的那条路，手指从哪儿走？

我管这个叫【构造路径】。要比较两件仪器，别只掐表看第一张图谁先画完。**等人看过结果，反悔一次，再掐表。**

- 反悔的是数值：[:拧回那只钮](#仪器面向编程)。
- 反悔的是措辞：[:沿引用改回原文](#文本也是一张活的图)。
- 反悔的是刚才点进来的那一页：[:返回时有谁还活着](#多页面Web)？

## 多页面Web

《妙妙词典》第五卷。搜“活鱼”，翻到第 3 页，点进文章，再按返回。**我想回第 3 页的那一行，可没说要从首页再搜一次。**

| 办法 | 换了什么 | 回来时要找谁 |
| --- | --- | --- |
| 普通跨文档导航 | 主文档换了 | 浏览器可能从 BFCache 恢复旧页，也可能重建 |
| 画架嵌入 iframe | 画框里有独立文档 | 子页也能导航，它的历史可能先消费一次返回 |
| 疲架可撕 PJAX | 取回局部 HTML，换掉一块 DOM，配合 History API 改地址 | 应用按历史条目恢复那一块 |
| 矮架可撕 AJAX | 异步取数据，回来的也可以是 JSON | 要不要换页面、记历史，另行决定 |

一个 F12 实验：在列表页运行 `addEventListener('pageshow', e => console.log('恢复旧页？', e.persisted))`，再点进详情、后退。看到 `true`，旧文档连监听器一起回来了；若重建文档，临时敲进去的监听器也没了。想两路都看到，把这句放进页面自己的脚本。别只在 `load` 里写“每次回来都要做”的事。

[:落靠] 也跟着这次导航走吗？如果第 3 页是按语言排序，换台机器打开同一链接，连第 3 页有哪些人都可能不同。要分享同样的排序，显式带上 `lang`，还要让前后端认同排序规则。

再往下拆：[:地址栏像不像带 kwarg 的调用栈](#地址栏与调用栈)？[:页面还在，进程却能死掉](#活鱼与机器)？

## 地址栏与调用栈

`search(q="活鱼", page=3)` 与 `/search?q=活鱼&page=3`，把后一个地址复制给别人，像不像把一次带 [:kwarg] 的调用写成了纸条？路径点名要办什么事，查询串写具名实参。区别是纸条上只有字符串，`page` 得自己转整数，`?tag=a&tag=b` 还允许同名多值。

| 动作 | 函数调用 | 浏览器 | Android 默认同一 task 内 |
| --- | --- | --- | --- |
| 进详情 | 压入一次调用，留下返回点 | 导航到详情，新增历史条目 | `startActivity`，用 Intent extras 带入文章 ID |
| 回去 | `return`，调用者接着跑 | Back 移回上一条，还可以 Forward | Back 通常结束栈顶详情 Activity，露出列表 |
| 把详情寄给别人 | 传函数名和参数不等于传整条栈 | 新标签打开深链接，没有你那次搜索的前史 | 深链接的返回路径取决于 task 和导航配置 |

所以 URL stack 更像一串**带游标的调用记录**。[浏览器历史](https://html.spec.whatwg.org/multipage/browsing-the-web.html) 可以前进，普通 `return` 可没留一把 Forward 键。`history.state` 能夹一张只属于这条历史的便条，复制地址却不会带走它。

工程上我这么分：`q`、`page` 写进地址；刚才读到的行号，用 `replaceState` 记在当前条目；进详情才 `pushState`。这两次写入都不自动发 `popstate`，写完自己画；前进后退切回同文档条目时，再按 `location` 和 `event.state` 恢复。直接打开地址也得能画第一屏。

## 活鱼与机器

[:《爱车、传送门与【可微之宏】》里的 #活鱼vs机器](编程/爱车、传送门与【可微之宏】.md#活鱼vs机器) 说，编程重视【顺应变量】。把它放到手机上问：**我切出去回个消息，回来还要接着读。为了保住这句话，得让多少东西一直活着？**

**PID 到 coro。** 一条连接等一行字，给它单开一个进程当然能等。可我要留住的，不过是“读到半行，下次从这里接”。一个进程本来就可以有多条线程；同一线程又可以轮流推进许多协程。遇到能挂起的 `await`，留下续跑位置和仍需用的局部量，线程先去接别的客。把同步阻塞调用塞进来，写了 `async` 也不会凭空多一双手。

**Activity 到 Fragment。** 在手机上，目录和正文像前后两页；平板横过来，我偏要它们左右同屏。若“一页”绑死“一整个 Activity”，这时该把哪一个 Activity 剪开？一个宿主可以摆两个 Fragment；窄屏时换掉一个，把这次事务 `addToBackStack(null)`，返回时撤销这次替换。它和 [Activity 的任务栈](https://developer.android.com/guide/components/activities/tasks-and-back-stack) 是两层东西，见 [FragmentManager](https://developer.android.com/guide/fragments/fragmentmanager)。

Fragment 的视图可以先销毁，宿主进程在后台也可能被回收。文章 ID、选区、滚动锚点得另存，重建时才接得上。协程挂起可没这个本事，PID 真没了，内存里的协程也没了。两段故事相通在：**先认出究竟是哪一点东西需要活，才知道哪副躯壳可以扔。**

### 十万行列表和一行需求

再缩小一级。列表有十万行，屏幕放得下三十行。凭什么每条数据都得养一套活控件？

- Android 的 `RecyclerView.Adapter` 把创建 ViewHolder、绑定第几行、报告数据量分开。视图滚出屏幕后可复用。昨天那行勾过，今天这行没勾，绑定时两个方向都得写回，否则复用的壳子会串戏。
- [Clusterize.js](https://clusterize.js.org/) 接收行 HTML，按滚动位置只挂附近几簇，上下用占位补齐总高度。等高、只读的日志尤其趁手。要让行高乱变、行内编辑不丢焦点，就得再算这笔账。

[:《软件幻灭》](技术哲学/软件幻灭.md) 里我嫌 Java 过度设计，拿这俩作对照。Adapter 给复杂交互留的那些接缝确实有用；可我只想多显示一列时间，为什么每次都要先接管一套控件的生老病死？

AIGC 能替我把十几处样板一口气写完。明天我把“按行选中”改成“按文章选中”，滚走再回来、排序后、删掉上一行后，它们究竟还认不认同一个人？**打字的钱省了，核对十几处约定有没有一起变的钱，谁付？** 若一处 `row(article)` 加一个稳定 ID 就够我把事情说完，下次我连让 AI 生成那套架子的念头都不会有。

## 一个搜索框里的分布式系统

《妙妙词典》第六卷。面试官问：“当你在浏览器地址栏输入时，发生了什么？”你说 DNS、TCP、TLS……等会儿，**我还没按回车，你怎么知道我已经想好去哪儿了？**

### 第一张图：光标还在闪

地址栏既能收地址又能收搜索词。敲到一半，书签、历史、已开的标签页就能在本机抢答。是否发远程建议，取决于浏览器、搜索服务和设置。下面借这副交互做一个站内搜索框，`r → ru → rus → rust`，故意让第一封回信绕个远路。

```mermaid
sequenceDiagram
    participant U as 手指
    participant B as 搜索框
    participant L as 本机索引
    participant S as 建议服务
    U->>B: r，编号 1
    B->>L: 先查本机
    L-->>B: 历史与书签
    B->>S: 停顿后发 r，编号 1
    U->>B: ru、rus、rust，编号升到 4
    B->>B: 撤掉旧定时器，尝试取消旧请求
    S-->>B: 编号 1 回来，已过期
    B->>S: 停顿后只发 rust，编号 4
    S-->>B: 编号 4，合并候选
    U->>B: 回车，选定目标
```

彩蛋在第一封信回来的位置：`rust` 还在防抖，根本没发出去。若等到 `fetch` 才给编号加一，`r` 仍会堂而皇之占掉整个候选框。**变的是人的意图，编号就该在输入时换。** 清空、选中、离开也算换意图。中文输入法组词时可先让旧结果失效，等组合结束再查。

- **输入防抖**省掉还没发的信。**取消**用 `AbortController` 叫停本机还在等的工作，不保证对方没开工。**只取最后**在写回前核对编号，连旧错误、旧请求收尾时关掉的转圈动画也得核对。
- **位可投 Vector**：候选先当作一列有序的值。把 [:函数式](#函数式) 那张流水线图摊开，`rank(query, local, remote, weights)` 就在纯计算那一格。存下这四样，同版函数就能复现排序。若还看时钟、位置、词典版本，也请把它们端上桌。若另用向量相似度召回，那是另一层“向量”，不是每个联想框都得上模型。

在这张图里，[:面向事件](#面向事件) 管“谁喊谁接”，[:黄金铁三角](#黄金铁三角与控伴同) 管本地与远端两路候选的筛选、变形和合并，[:环境帧](#环境帧-组装期与处理期之别) 让每封回信记住出发时的编号。[:React 的队列与快照](#虚拟DOM调和与轮询) 则解释为什么屏幕可以少画几帧，却不能漏掉一次确认。

### 第二张图：回车以后，按返回以前

确认的是网址，就导航到网址；确认的是搜索词，浏览器先按搜索引擎的模板构造 URL。两路现在才汇合。下图画一次需要联网的搜索和随后订阅结果的 App；缓存命中可以抄近道，普通网页也未必需要订阅。

```mermaid
flowchart TD
    Q[搜索词] -->|套搜索模板| URL[目标 URL]
    A[网址或书签] --> URL
    URL --> C{缓存可直接用吗}
    C -->|能| D[文档与首屏]
    C -->|不能| N[复用连接或解析域名并建连]
    N --> H[HTTP 请求]
    H --> R[查索引与排序]
    R --> D
    D --> P[快照 rev 与分页游标]
    P --> V[显示这一页]
    V -->|下一页| R
    P -->|从 rev 续订| S[增量消息]
    S --> T{基版接得上吗}
    T -->|接上| V
    T -->|缺版，补取快照| R
```

新建 HTTPS 连接可能走 TCP 加 TLS，也可能走 HTTP/3 的 QUIC。域名、连接、文档各有自己的复用机会。[:多页面 Web](#多页面Web) 那张对照表负责区分导航和局部更新；[:通用执行层](#通用执行层) 管脚本如何跑起来；[:IO 密集型](#IO密集型) 那七个工位管等待、取消和慢消费者。[:BENC 铁轨图](#代码-BENC-铁轨图) 借来的是“线上的字节如何还原为值”的眼光，没说搜索引擎在用 Bencode。

**分页。** 第一页读到第十条，榜首忽然插进一条。再拿 `offset=10`，刚读过的第十条又来了一次。改传最后一条的排序键和唯一 ID 当游标，先解决并列和位置漂移。若分数也会变，还要绑定查询与快照版本，或明说这是实时榜，不能许诺一条不重不漏。

**串塞 Transaction、瀑息 Push、Sync 新客。** 收藏一条结果，把收藏变更和待发消息同事务记下，提交后再推。新手机先领 `rev=7` 的收藏快照，领完才连上推送，期间第 8 条已经发走了怎么办？服务端得能从 7 往后补，或先订阅并暂存、再按快照版本去重。[:CoW 与 rev](#一份配置能活多久) 讲了如何对账。图里订阅的是一份有版本的列表；收藏和搜索榜各有自己的版本，别拿两只表对时。

**转圈与重试。** 查建议超时了，先让本地结果可用。仍是这次查询才在总时间预算内退避重试，给等待时间加点随机量，免得大家约好一起回来。收藏超时则不同：可能早已提交，只是回执没到。重试沿用同一个操作 ID，让服务端去重，别把“收藏”做成重放一次就取消的开关。这里就是 [:铁路面向编程](#铁路面向编程与语言设计反思) 的道岔：哪些失败可回退，哪些要停，哪些得先对账。

翻到第 3 页，点进一篇文章，再按一次 Back。[:地址栏与调用栈](#地址栏与调用栈) 里那张纸条，应该带我回“搜 rust 的第 3 页”，不是带我逐字倒放 `rus → ru → r`。**搜索框里有许多次输入，可我只确认过一次搜索。**

[^importmap]: 浏览器的模块名对照表。`imports` 把源码里的裸名字映到 URL，`scopes` 还能按导入者所在路径选不同映射。它不替你下载整个依赖树或解版本冲突。见 [HTML Living Standard](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps)。
[^URL参数]: `new URL(location.href).searchParams` 给你一张允许重名的表。`get` 取第一个，`getAll` 取全部，`set` 改成单值。改 URL 对象不等于已经改了地址栏。见 [URL Standard](https://url.spec.whatwg.org/#interface-urlsearchparams)。
[^localStorage]: 同源页面可用的持久字符串表，协议、主机、端口换一项就不是同一个源。结构值用 JSON 编解码；读写是同步的，别每画一帧就存一遍。见 [Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html)。
[^落靠]: locale 是藏起来的参数。Unix 下 `LC_ALL` 覆盖 `LC_COLLATE` 等分类设置，未单设的分类再看 `LANG`。试 `LC_ALL=C sort names.txt` 和本机默认排序。浏览器里的 `Intl.Collator('zh-CN')` 可以显式选中文比较规则，并不直接读远端服务器的 `LC_ALL`。
[^kwarg]: keyword argument，按名字传实参。Python 里 `search(**{"q":"活鱼", "page":3})` 等同于 `search(q="活鱼", page=3)`。名字一旦让调用者写出来，改参数名也会破坏 API。
[^ESM]: ECMAScript Modules。`<script type="module">` 指出入口，浏览器顺着 `import` 找依赖；同一页面里两个模块导入同一模块 URL，通常共享那次初始化的结果。把单页存成 `lab.html`，在所在目录跑 `python3 -m http.server 8000 --bind 127.0.0.1`，从 `http://127.0.0.1:8000/lab.html` 打开，免得 `file:` 下的模块和存储限制搅局。
[^requestAnimationFrame]: 它只负责约下一帧，不自动合并回调。每次改参数先更新 `p`，若已有预约就返回；否则约一次，回调里清掉预约标记，再读最新的 `p` 重画。
[^performance.now]: 用单调时钟量两次读数之差，单位毫秒。把 `render()` 夹在中间，量到的是这段同步工作，不代表像素已经上屏。
[^structuredClone]: `const before = structuredClone(p)` 给可克隆的参数图留底，嵌套对象也能独立修改。别把 GUI 控件和回调一起打包，函数不能这样克隆。
[^DevTools Snippets]: Chrome 的 Sources → Snippets 可以保存一段稍后在当前页面重跑的 JS。比如记下观察粘贴格式的那一行。模块顶层的 `const p` 不会自动变成 `window.p`，要从外头拧钮得另留入口。
