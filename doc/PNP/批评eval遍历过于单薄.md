“表达式产出 0..n 个值”（失败是 0 个，普通是 1 个，多值是 n 个）：jq、Prolog。GHC 的主要作者的 Verse 也是这个模型。Rx 的 Observable 是工程版：next* (error | complete)?，就是 List + Either + Async 叠好后焊死

【函数是关系的退化】成立：函数就是“全且单值”的关系。去掉单值就有了List，去掉全就有了失败，去掉方向就能反着跑。把依赖追踪、身份、多值合起来做的是增量 Datalog 这一支

git 只增集合，确实算最简单的 CRDT，但 merge 不是。git 只有内容身份（hash），没有元素身份（这一行还是不是原来那一行），所以会冲突，rename 靠猜。

【Reactive Var / match / 泛型】公共底座是合一，类型变量和逻辑变量是信息只增不改的 Var。Reactive Var 允许改写，所以多出了失效和CtrlZ

<details>

合一也就是 Lattice：逻辑变量和类型变量只能从 ⊥ 往上走，所以永远不用失效；Reactive Var 允许往下走，于是你就要么失效重算（Signal）要么保留历史（CtrlZ/Rx）。"身份是值语义的洞，所有 merge/reconcile 都在补它"

</details>

Lens 工程版是 Vue 的 v-model、form 库、Swift Binding，同样绕不开 keyed list (obj == obj)。——用户编辑了一项，哪一项对应源数据的哪一项。又回到身份。放在 HoTT 那边：univalence 定义了"等价即相等"，但一直算不动，直到 Cubical 才能计算。

Elm 最初的论文就是把 async 做进 Signal（后来又把 Signal 整个删了）。Solid 的 createResource、React Suspense 是同一个思路。

函数调用返回之后，“谁依赖我”这条边就丢了，响应式是把这条边留下来保留一次运行的 trace。await 把边留一次。generator 留着让消费者反复拉。Rx 留着让生产者反复推。Signal 留着，再加缓存和失效。

<details open>

函数调用 → await → generator → Rx → Signal 串成“依赖边的不同留存方式”，这个视角极其干净。身份是值语义的洞，这句话非常锋利，几乎可以概括半个工程界。

Visitor  （Rust enum vs Tagless）工程落地是 Rust 的 derive、Zig 的 comptime 反射、Clojure 全是 map/vector，Lisp 全是 S-expr，于是 clojure.walk 一招通吃 。Rust derive、Zig comptime 依然是封闭求和类型，但把写 Visitor 的机械劳动干了  

</details>

<details>

但 Rx 流和 Signal 不能互相替代： Signal 只关心当前值，中间值/stdio是后者。 async iter 是拉，天然有Rx不带的背压。异步节点仍会让 signal 图在同一时刻出现新旧值混用，跨 tick 就得靠版本号。

Rx 的{next* (error | complete)?}，代价是 hot/cold、scheduler、订阅时机这些变成运行时坑。RxJava 的 Flowable 有背压 .request(n)

D = f(Bnew, Cold) 这种新旧混用的 glitch ：要保旧（Stale-While-Revalidate），保在“输出端”，别喂在“中间”。一旦引入真正跨 tick 的 Async IO，单机内存里的 Signal 图就退化成了一个微型分布式系统。要么像 React Concurrent Transitions / Suspense 那样做双缓冲（fork 一棵新树，算完再原子切换，防止 tearing），要么就得接受最终一致性和过期响应丢弃（abort / epoch check）。

</details>


Fable 5.2 MAX 大人给出的思考……  确实， 但如果统一成一个模型，也会比到处dirty, shouldUpdate好吧

A\ : Promise/iterator/Observable/Signal 之所以四个，不只是历史包袱，它们各自焊死了一种背压和生命周期。

整体看：Eve死了，Verse 野心最大，没出来。Rx、Solid、Svelte 5、jq 这些跑起来的东西，作者多半没读那些论文。

# 从eval到变量本身的复杂性

> 你认为，不从计算理论角度出发（而是从code golf/quine-relay等直觉思考）， 无状态的【有for/if的函数】【guard/递归纯函数】， 与一个【实例化的、填满参数的函数】，差别在哪？ 

> 我们是想了解for/if（或参数化/值域化）究竟如何扩张了计算耗时（比如消融实验），而不仅仅是电路、if条件宏这些AST对应

编译期type可以被称为一个字典化的verify函数（或黑盒测试），但它有停机问题，只能用死板换sound（forif、变量(hole占位符)没有被消去）

不过有趣的是，本质上AST里的hole（无论怎么分配，比如LEGB定律）和 Vue ref() 很像，你提到的部分求值，本质上和 `paste(1, a=>(v=a+1)=>v+a)` 没区别。 hole可能没有我们以为的那么PLT，它只是运行时的一个【等位同值】的“箭头兄弟”关系的缩影。

没错。所以：py的解法是通过 `x=; def: nonlocal x 来引入一个; x=cellvar()`，总是用值捕获的概念。

不过，我们这里十分搞不清的，其实还是【吐槽】里的模糊性—— for if 和let是如何跨越参数与块，形成那种ChaCha20式的涌现阶级的。 比方说：如果把一个程序完全inline掉（只留argv一个变量），照样会出大问题。 

这是P/NP根本没想过的。这个【表达式膨胀】的结论很真实，但也不足以说服人。

**没错，cellvar,tailcall和CPS确实不能更清晰了。 【吐槽】里要找的，很大程度上就是CPS本身的可玩性导致的【从一个 u32 的概念， 到真正 0 1 2.. 上不设限】的停机问题**

它让N=O(n)里的那个n都显得无比虚无，变成像 for for = O(n n) 那样搞怪。 

那么，数学是缺了什么理解，才导致它无法完全识别 forif/arg ref() 的出现所产生的混沌效应，产生P/NP的信誓旦旦？

> 是非线性的状态折叠（cell共享地狱）。数学没有“看穿折叠”的显微镜：传统数学最擅长的是光滑、线性、有守恒不变量的系统，但只留argv不只是“体积指数膨胀”，是lifetime类型推理问题

> **公式 vs 电路：电路是 DAG，电路只能处理固定长度的输入，一个中间结果可以被多处使用。公式是树，每个结果只能用一次，再用就得重抄。x = x*x 抄N遍就是 2^n 个x**

> P/NP 大O侧的理解不是多项式的问题，而是怎么把 `【一个能够以n为宏观参数，生成动态N门电路】的大N压缩到多项式可表达`。至于靠什么precond暂不讨论。"给定一个函数，它有没有更小的电路"本身就是一个 NP 问题

> "表达式膨胀是否不可避免"基本就是 NC¹ vs P，至今未决。数学缺的不是"认出混沌"，而是下界技术

我是觉得这有点多此一举。 数学说到底还是系统性的缺乏一个描述【展开过程】的心智模型。 从它们的矩阵和线代就能看出这点。 ——数学课上的矩阵是脱离时间循环的“孤儿包”

一句话：数学QA是死的，1Q1A，甚至少有有意义的1:N，而且声明式和实现强耦合-【知识】缺乏退出机制。 如果说编程是默认EXPTIME的博弈，数学默认必须在【这次】完成一切，它认为n就够说了。

传统线代擅长写 `Ax = b` 这种一步到位的静态映射（1Q1A），讲初等行变换、高斯消元时，也是把矩阵当黑板上的静态表格，反复破坏性擦写；而在编程视角里，消元，其实是把“除当前行以外的行 map 一遍”的可叠滤镜的管线步骤。

算法是Knuth从里边偷师的，很大程度上是为了压行而用O记法，数学上，基本连 `词树= var | "word" | ((\ var*)? 词树*)` 这样的构造都没法动态写出。  `T = μX. V + W + (1 + V*) × X*` 是它冷门的证据，不是它兼容的理由。

- n → N → O(f(n)) 这套记法本身像拼接出来的。"for for = O(n·n)"只在骨架的控制完全不依赖算出来的值时成立，至于 O(n²) 这一样多项式化“摸瞎”就过度形式了。
- n 是位数、元素个数还是数值，是人为指定的。图有 V 和 E，背包有 n 和 W，硬压成一个 n 就已经丢了领域语义。把循环体换成 c += 1 时控制完全不依赖算出来的值，O(1) 成立。

数学十个x独立同算的这种思路，其实很先进。如果现代个人计算的CPU被正确设计，大概就是MCU+GPU的样式。 在消息隔离合适的时候，C所引入的抽象，本质上就是“命名复用与cellvar缓存失效”，一个给人脑一个给电脑。 用纯函数的思路去激进CSE，在另一个历史线上更好。 不过，这也造成了O(n)和perf的脱节
