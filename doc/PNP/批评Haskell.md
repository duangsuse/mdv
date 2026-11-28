#id:23764 #PLT Haskell 的毛病在于 Maybe、List、Either 是三个类型，要合用得靠 transformer 叠罗汉。广播其实比 fmap 好用，是因为不用你手动。

<details>

函数是关系的退化形式。主流 FP 把退化形式研究得很深，却把依赖追踪、身份、多值和失败的统一这些留给工程

</details>

然后FP世界还有人吹Elm和Lens，还有CRDT(git hash就是一种弱化)。 好吧，其实我不懂这些玩意，但学院派废话真的太多了。  我有很长一段时间拒绝吸纳其中的点，因为【私货】太多了。

Reactive Var() 本身，和 match语法（尤其是作为动态组装的pat match）、泛型<T>检查，都可以有关系的。  

async/async iter/stdio 也可以以Rx流或Signal Var()的形式封装，而不是隔离出去，响应式本来是一种类似于线程callstack或【函数模型】级别的体系。 我没看见人提起过，但用同一种思路理解问题会更简单。

<details>

Var依赖图就是不销毁的调用栈。这事有人提过，但确实不在主流话语里，别人当它Observer|Iterable|Promise，其实它早就和function()这个语法平权了，只是大众不当那回事

</details>

类型枚举的Visitor和递归下降，本身也应该是标准库级的内化（而不是 JSON.parse/loads）

结果最后 data->UIUX->data 这条边没一个语言做到往返identity。 这也是我讨厌FP的一点。 id=(x=>x) 是个谎言，你必须用行为（或哲学）来定义什么叫数据等同（就像unification）， 这很难，但学院派不做或做的稀里糊涂让我觉得很没意思。

<details>

😓 确实，HoTT就是认真定义【内涵相等性】，比Java的值类型（还拖几年）好多了，但他们做了，就感觉【没做】一样。

</details>

ES6做完是立刻起效的：从Coffee引入的=>、{wtf:wtf, ...kwrest}、安全字符串模板、??  ?.、new Proxy、Thenable、Channel …… 不止是【web常青藤】在起效，它本身也很开放心态，一个特性两行就鲜明了，许多语言做不到或不重视

#learn #PLT 

这不是说，学 Haskell 或 Scala ，以及Nim那些【小众编程语言】没意义了（当然Lisp类可能只有配合Emacs学有意义）

与之相反：因为有LLM的支持，大家可以说是得到了我当年想都不敢想的资料和导师，不会一边连语法都看不懂，然后又看不懂 PEG（或被带歪了），死递归了。  😅

而且现代许多语言，比如Go和Rust enum，都能和 .hs 里的语法直接对应。 

作为一种【开阔眼界】是很好的。 在一开始接触编程时，许多人把 printf、cout<<、 vararg和arr={1,2};  (int)mWhat 这些都当成【语法】，对长期维护和API设计有害处

纯函数系在这方面的【直觉】比较好，但运行时优先(Runtime > std) 的理解是负的，这方面WebAPIs最好，也是之后我学的主要内容。（这点上ErlangVM上的编程语言算是例外，但要选自己喜欢的学）

谈到对fmap的批评…… #js 

React 系核心大量用 .map 做列表转换，但真正难的是 key、memo、细粒度更新、缓存失效，其实用起来不如vue SFC。 它就是给了人一种 pure func hype ，就像Rust原神一样。 但是抛开这个title，我觉得它是怪胎。

CG 和游戏开发/Svelte 之所以把fmap真正做成了【a[]->b[] 结构性投影】，而不是链表fmap，是因为他们确实是以数学(sdf) 和高性能计算为eval的，没落地真会TLE， 而FP只要你出张嘴 做做表面工夫。 

同一个 fmap，放在数组或 SoA 上就是 numpy 和 shader。 如果你只学FP，你就没明白纯函数
