“表达式产出 0..n 个值”（失败是 0 个，普通是 1 个，多值是 n 个）：jq、Prolog。GHC 的主要作者的 Verse 也是这个模型。Rx 的 Observable 是工程版：next* (error | complete)?，就是 List + Either + Async 叠好后焊死

【函数是关系的退化】成立：函数就是“全且单值”的关系。去掉单值就有了List，去掉全就有了失败，去掉方向就能反着跑。把依赖追踪、身份、多值合起来做的是增量 Datalog 这一支

git 只增集合，确实算最简单的 CRDT，但 merge 不是。git 只有内容身份（hash），没有元素身份（这一行还是不是原来那一行），所以会冲突，rename 靠猜。

【Reactive Var / match / 泛型】公共底座是合一，类型变量和逻辑变量是信息只增不改的 Var。Reactive Var 允许改写，所以多出了失效和CtrlZ

<details>

合一也就是 Lattice：逻辑变量和类型变量只能从 ⊥ 往上走，所以永远不用失效；Reactive Var 允许往下走，于是你就要么失效重算（Signal）要么保留历史（CtrlZ/Rx）。"身份是值语义的洞，所有 merge/reconcile 都在补它"

</details>

Lens 工程版是 Vue 的 v-model、form 库、Swift Binding，同样绕不开 key。——用户编辑了一项，哪一项对应源数据的哪一项。又回到身份。放在 HoTT 那边：univalence 定义了"等价即相等"，但一直算不动，直到 Cubical 才能计算。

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

