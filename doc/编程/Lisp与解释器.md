#id:23996 https://www.bilibili.com/video/BV1Mj1JzAEK2

（当然bash和tk属于“宏展开”派，属于是不胜传说了 😅😅 /Omarchy 至今因为它出问题。 这里只是说 $1-$9 的 static arguements[i] 有意义） #FP #rust #perf #ce 

Lisp 的其他坏处，包括类型的缺位： Rust `enum Op{A(int);B(str)} `、KV （而是和js一样搞 [[]] ）、具体的整数/小数/严格#t#f 区分

以及过度强调链表和伪递归 ( `A==0?B : return continue(A-1,B+1)` ) ，以及 define和let的语法噪声太吵眼睛。 cond/cons/quote 在结构上规整，我不吐槽太多。

但相对的，Lisp 里其实有很好的【声明式数据流】，也就是Combinator/控伴同。JSON api 和 Rust enum 本质上就是抄了这个， 只是它在整个圆括号世界影响力有限。 

<details>

在我的眼中，70% 的 Lisper 是在用C的心智模型编写Lisp。

学院派之前做的一些概念我觉得很扯。de Bruijn 索引，bash程序员第一天开始写的（直觉上的一致）。capture avoiding ，Lua没犯过错误，甚至顺手把 eval() 改成双路的模型(t/f list)。 Lisp 里真正有价值的，是类似 JSON, HTML 的部分它做的比二者好，但弱类型把这些藏起来了。

不能说 Scheme 一派没有相对于CL的优势，但在我看来，他们就像【狭技居奇】。 比如 Rust enum、控伴同(eval combinator/Tagless) 和解释器，这不是什么复杂的东西，但用Lisp的话就只有 yinwang.org 能讲通一点点。 

过度依赖运行时结构，只会让它缺乏对语言结构的区分。 比如【字面值、相对值、等位值、可选值、组合继承字面值】这5点通用 atom，Lisp的区分就很儿戏，Lambda理论的 a-重命名 就更离谱（鬼扯什么同义反复），看起来根本不像是Fortran次年诞生的编程语言。 Friedman 的 cases 和miniKanren很好，但他毕竟只有一位。

btw. capture avoiding 我真正所指的是 (gensym) 的问题。 编程语言需要有【变量作为值】的心智模型，比如cellvar(py nonlocal)，比如vue ref()，Lisp 回退到宏是把问题摘出去了，同时也失去了一个机会，比如更直观的模式匹配接口。

</details>

native 里有许多其实比 eval(e,env) 更有趣的事情，比如 1bit tagging区分指针和数值，比如ARC/Arena界面内存管理，比如 tagtail(computed goto/musttail), tagstrip (concat机器码/已知case:大小时可用)

<u>HLVM 的编译器本身就是一种【树状数组】（类似Arena，或 SoA/AoS 列数据优化的逻辑）</u>。抛开指令选择这些今天类似tensor架构的细节，这都是很有可视化的优化。 而且不需要你去写什么 parser，写那些【虚拟机壳】

哪怕只是一个安全 ptr+len, ptr+tag 双指针的实现，对解释器的coder也是很好的学习补充。 Rust 这些东西给你正确，但不告诉你为什么

> 其实Lisp并不适合实现解释器。 

某种衡量上，它不如bash，只是通过纯函数copy掩盖过去了。

Lisp 基本上就是用 (eval []|{}|..  env) 和 `extend-env ({varA:v, varB, ...lastFncall} )`。 如果不使用 copy-env （所谓Closure/括需饵） 

它甚至会出现 `a=0; aVal=()=>a;  f=a=>aVal()` 变成等效 id=x=>x 的幽默效果

可惜呀，几周前做 https://duangsuse.github.io/parviz 的时候心智负担太重

其实并不需要很大的力气才能在GC+子类型的语言上实现 eval().. #PLT #FP

[我做了一个](https://codepen.io/editor/duangsuz/pen/01a228cd-e0f9-7e4e-9ade-d939c80e1a86)

比如JS，我们用Combinator（控伴同）配合 str KV （原型链）的话，实现能跑 fib、100以内猜数游戏 的解释器，就会很简单

如果只看eval/parse/箭头函数， 120 行也写完了

https://t.me/hyi0618/16020

😓 它之所以这么优雅，是因为我第一次把坑全踩了…… ML 系语言就是这么死的

有种被我自己干淘汰了的感觉。 今天的设计看来惊为天人，绝对的【直觉导向】，甚至能被 oneshot 移植了 sema.run 的90% 示例，v0 成熟但根本不能用

只是一个设想而已，压缩起来不过3行， 两个版本简直有代差

至于手把手敲代码和【自己长出来】什么的……  其实，我觉得吧，先把 Combinator（控伴同） 这个词，或者说 '(quote)  (,pasting) 码可揉操作长出来

会更像手工制作的Lisp解释器。 然而，这些代码只有<10行是我手写的，更多是在事后审核，所以按苦劳，我确实没这1个小时视频集用心了。

当时没法像它们一样正常发挥…… 200行从str实现到eval，这才是Lisp本来的优雅性么？
