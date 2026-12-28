前文：有趣的几条AI知识


# 荒谬与极简

> 极度“上层/荒诞”的载体（Excel、gpt2.sql、llama.ttf）：基础乘加和激活函数就能infer下一批词。

> 极度“底层/纯粹”的载体（llm.asm、llamafile）：反过来扒光了现代 AI 基础设施的臃肿。

https://github.com/bbycroft/llm-viz 🤔 [:具体的GPT2长多大]

Spreadsheets-are-all-you-need / gpt2.sql：用 Excel 和 SQL ，纯靠 Excel 单元格公式（SUMPRODUCT、EXP 等）完整跑通 GPT-2 的前向。

2026，5GB 左右的模型已经远好于 2019 年的 GPT-2，如Qwen3.5/Gemma 4。GPT-2 当时“太危险所以分阶段发布”，现在，一个中小模型就能碾压它

**不相信“深层次”乘法叠加能涌现智能？玩玩这个 (4x4社交热力图)！** https://duangsuse.github.io/NebulaRemix/c_life_wgpu.html?_=o6e#k8jero6e

btw. EML 只靠常数 1 和一个二参数算子 `eml(x, y) = eˣ - ln(y)` 就足够搭出全部初等函数！再借欧拉公式 `e(i x)` 及其逆运算，就连所有三角与反三角函数，也能全部收进同一棵二叉树。包括且不限于精确加法、乘除、幂指对运算，只靠【log空间视角】与树结构（如同电路界 NAND 门移植到连续数学）

![](https://github.com/user-attachments/assets/fcefda47-bf14-437e-b8b7-a8e8890be7fe)

[:粒子生命的复杂之美](编程/人类与LLM-B.md#粒子生命的复杂之美)

GPT 靠确定性的查表（Embedding）、加权求和（MatMul）和剪枝（指GELU/Softmax）。N-gram 却无法理解“天气”和“心情”在语义上的相似性， 没见过完全一致的前缀就会失效。 GPT2优化目标：困惑度，即N元选择交叉熵loss（Perplexity 是loss的表现, PPL = 10 即有10个等概率补齐）

「GPT in 500 lines of SQL」（用 PostgreSQL + pgvector 纯 SQL 实现 GPT-2 风格推理），以及后来更完整的 pg_gpt2 同理。

![](https://github.com/user-attachments/assets/fb5a8a20-5c69-46d5-9f42-95a1c6cfbee2)

**这样的实词虚词，通过多层次“折纸”和反复后训练精调的“Adam下山”，权重空间已经没有《辞海》上的字面语义**，DNN中间层的意图与丰富的上文通过“残差总线”纠缠在一起。

[![](https://github.com/user-attachments/assets/bae90bb5-f43a-4bb0-b252-1df03ee94012)](https://jalammar.github.io/illustrated-transformer/)

并且，能够跨模态对齐且无需人工标注框框点点：

[![](https://github.com/user-attachments/assets/c78d48ad-17eb-4c3b-8043-f2b789f08768)](https://newsletter.maartengrootendorst.com/p/a-visual-guide-to-multimodal-generation)

[^具体的GPT2长多大]: 不如问问神奇的 https://github.com/poloclub/transformer-explainer https://distill.pub/2017/feature-visualization/ ![](https://github.com/user-attachments/assets/8f80fc4b-3537-43ab-ab8b-3922e2f37660) ![](https://github.com/user-attachments/assets/206e2186-473d-4a43-bd64-41e7cf86889f)

<details>

nesformer：把一台完整的计算机（红白机）编译进神经网络权重里，把大模型当硬件用。

llm.asm：砍掉操作系统、编译器、一切运行时，用纯汇编让硬件直接跑模型，把大模型当操作系统用。  
llama.ttf：一个会推理大模型的字体文件：HarfBuzz 支持 Wasm，字形渲染会驱动 LLM 推理，直接把续写出来的文字“画”在屏幕上

nncp（Fabrice Bellard）：用 Transformer 当压缩软件，长期霸榜全球文本压缩率榜单（Large Text Compression Benchmark）。

还有更多： BitNet b1.58：权重只取 `{-1, 0, +1}` 三个值，矩阵乘法=纯整数加减法，2025的2B4T证明了CPU可跑2B级三值模型。 [EML就是连续数学的Lisp](https://peleg773.github.io/EML-graphing/)

从三元组合，只靠二叉树表达任何数：如欧拉 `e(x)-ln(1)` 得exp、e1-ln1得e-0常数（加减乘除、幂指对，扩展到复数域连三角函数、反三角函数，都能靠“上帝公式”和减法的diff生出来）

nncp 并不是“魔改”了 Transformer，它只是把语言模型本来就在做的事（压缩概率分布）直接接上了算术编码器。这也是为什么常说 “Compression is intelligence”。

现在开源世界对模型的理解只是推理（算子）和力大砖飞层吗？ 比如只是logProb和某些通用loss，甚至只是RLHF和Eval做题家行会？

并非如此：尽管有 Bitter Lesson（苦涩的教训）+ 商业堆卡时 ROI + 语料库主导。也找到许多： SAE-Steering / 电路式解释 / 性格向量嵌入、打破从左到右逐字的LLaDA、打破二次型Attention的RWKV，DS R1-Zero 自发从RL搜索悟出反思、回溯和分配思考时间的元策略。  

</details>

<details>

并非纯粹的炼丹，也有tune技巧俗称“合模/炼蛊”。

Task Vectors（任务向量）与 LoRA 可以实现 git cherry-pick：基础模型 + (代码能力 diff) - (有毒语言 diff)，直接mergekit拼出一个新模型

Anthropic 在 2024 年底搞出了 Crosscoders（交叉编码器）：Base 模型和 RLHF/Chat 模型共享的稀疏字典，告诉你——经过 RLHF 之后，模型里哪些旧概念原封不动，新增了哪些“绿色特征”（比如“AI 助手人格”、“拒绝回答有害请求”、“倾向于分点作答”）

2025 年最新对 Claude 3.5 Haiku 的反编译，可以找到【特征到特征】的概念级因果干预。模加法的傅里叶时钟、查重头/抑制头 

补全请求写 model: ckpt+seed 也无法锁定行为。system_fingerprint没变seed不变temperature=0，也会因为GPU浮点编排产生新输出。模型推理普遍使用的 BF16 / FP16 / FP8 下，广度优于深度，Batch拼车机制、MoE 架构都会产生【跨域请求污染】——别人问了个问题，直接改变了你的答案。

Logit （可调词表得分）差了 0.001, temperature = 0 也会送入回路导致蝴蝶效应

</details>

<details>

完整解析 nesformer：约 1GB 千问权重里跑红白机

比真实红白机慢 150–290 倍的 6502 CPU 直接编译进标准 Qwen3.5 模型的权重里，没有经过任何传统训练，权重完全由编译器生成。平台（全部 151 条官方指令、寻址模式、寄存器、堆栈、NMI 等）、2KB 工作 RAM、32KB 程序 ROM。

模型约 466.6M 参数（bf16 约 933MB），但非零参数只有 9.3M，压缩后仅 3.3MB。正确性验证严格。无声音、PPU 部分特效简化

ROM通过初始状态/输入注入（如超级马里奥兄弟、大金刚）。纯 Softmax 注意力跑不了游戏机，次抛会浪费 KV Cache。但用 one-hot key 当地址索引时，矩阵乘法直接退化成了精准的 RAM 原地读写。这样，神经网络算子、存算编程体系结构，真正打通了。

纯 Softmax Attention 架构没有办法“原地覆写内存”，状态必须靠不断变长的 KV Cache 堆叠，跑几帧游戏上下文就爆了。靠 Append-only “把地址 0x10 的值改成 42” 很快耗尽上文，别说打通，跳跃都难

而 Qwen3.5 引入的线性注意力机制（Gated DeltaNet）自带按地址覆写。用独热向量（one-hot key）做索引，矩阵乘法就直接退化成了精准的 RAM 寻址读写——把衰减系数设为 1、学习率设为 1，推理过程即单线执行！

</details>

> llm.asm：裸机运行千问模型

现代 AI 推理栈通常重得吓人：`Linux 内核 + 驱动 + Docker + Python + PyTorch/vLLM + 各种 C++ 依赖库`，动辄几个 GB、启动十几秒。 

llamafile （cosmocc同作者）和Bellard的作品却不同，展示了 AI 裸机微内核 / Unikernel 的创意

24KB 纯汇编写成的可引导操作系统，在 x86-64 硬件或 KVM 虚拟机上直接运行 Qwen3-0.6B，在 AMD EPYC 7642（16 核 KVM）上解码速度可达约 135 tokens/s；完全不依赖 Linux/Windows、C、Rust 或 libc。

24KB 包含 SMP 多核、2MiB 大页，长模式切换、ACPI 解析、串口/VGA/PS2 键盘驱动、SMP 唤醒等全部底层代码。

**到交互式多轮对话界面只需 74–94 毫秒。支持持久 KV 缓存的多轮对话，数学与推理核心复用项目第一阶段的汇编。**

# 先验vs广度搜索

> 变强的是模型，壳只能是不挡路。“找模型已经会的东西”

fyi. 文件系统又赢了（对话历史作为值，比4工具的 `pi Agent` 更进一步）

「苦涩的教训」轮到Agent Harness了：微软开源Freehand只留一个bash+本轮meter，11组测试全胜Codex和CC

预设（角色扮演、超多skill）对弱模型是拐杖，对前沿模型是笼子。Astra Opus Carbon 11 组评测，全部胜过各自的官方框架，单任务成本降了 49%，OSWorld 2.1 才最能看出差距。

不规定步骤，也不在中途插提醒；几十个专用工具删成唯一一个 `bash(command, timeout_s?)` 允许jobs并发，干掉了“轮询税”

<u>对话历史只暴露一个可选区编辑的 Responses JSON 文件，由模型自己判断，什么时候删中间输出、历史截图</u>

Freehand 200字提示词只讲清循环怎么跑（Meter含当前上下文占比、Token 与缓存命中率、累计花费、耗时），不预设工作流和专用工具集。

微软研究院公开论文并按 MIT 协议开源。WSL2 也可用， `uvx --from freehand-ai freehand`

人类侧则是完整的：终端、浏览器 UI、桌面应用（beta）、会话恢复、中断、误删上文时回滚等。

---

离线榜单 SOTA 不等于人机协同 SOTA。试着让Clawd与屏幕外的动物一同参与拿分。


**这个评测把收益过度局限于token和正确率。 实际上Agent一词的要义就是【人机交互】，使用人类的工具能让人感到安心，并且可以了解工作进度**

但是 “Clawd们” 的不满非常有依据——dev 自己什么时候有 read_file、edit_code 这些工具？不都是直接 `cat|head; sed; rg -l; python3 -c ..` 最好学么？而且 “水管工” 更Geek。 

问题是，bash自己的解析器太差，如果UI把管道分号渲染成工具调用（oh-my-pi 最近如此） 并精确沙盒化（F12那样直观log），会更好协调。

- 人类做错的事：两件事焊在了同一层。替模型管理任务记忆。脚手架没有过期机制（无法自动跑消融）。
- 人类的安心感：来自落盘的字节，而不是模型自述。中断后恢复的成本，eg. F12 调色, 截图和MCP的审查, git 回撤.. 是要补的。

「苦涩的教训」有些标题党。Freehand 本身是精心且突破盲点的人工设计： meter 暴露哪些信号、历史以原厂格式落盘、jobs 怎么并发……

都是人的判断力。无非是实现时字数少很多。

**实现字数少不能用于佐证人没干活/没做精选。RegExp、einops、bash生态字数普遍大砍，L-Sys和各种CA被用于无限世界/体素游戏，你敢说Einstein不是人类先验吗？**

《苦涩的教训》讲的是能随算力免费scale的通用算法（搜索、学习）胜出，注入人类知识在短期内总是有效，但高费人力不可能一直跟着。AlphaZero 里 MCTS、网络结构、【自对弈流程】全是人力设计的。

提炼对称性/守恒量/可组合性，还是很明确的，但动宾动补那种生成式(run backwards) 都不过的，怎能算先验呢？真先验过期时只是变得冗余，脚本启发式过期时变成笼子。


# 发散未来

压缩即智能：从代码、数学证明、人类历史、蛋白质序列、甚至多模态信号，全部被拍扁成统一的离散 Token 流

再到 DeepSeek-R1 这类 RLVR（基于可验证奖励的强化学习），代码编译器或数学验证器 `anything -> i1`，直接插入【完全不可微】的步骤去学习。RLHF/RLAIF(Claude.ai) 也是如此

数学上的大一统：

扩散模型（Flow Matching）解决了硬切 Token 的 MSE 均值模糊陷阱，**不让你一步登天猜最终频谱，而是把一个干净的人声频谱学怎么在【新prompt的迷雾】中下山，减小了“电子罐头味”**。作者甚至不需要从纯随机白噪声开始硬画，就像自带了 ControlNet 一样，从（程序化生成）的线条里产生沙哑感、呼吸声和空气感。拒绝模糊，从高斯和香农开始！

> —— 这次讨论的密度有那么高吗？！ 我觉得概括性还不错。解释了外行看来的许多要点，以及ML和HPC的关键问题。

如何发散呢？我探索过几个方向：

**PagedAttention（vLLM）= Linux mmap/path**：为了解决 KV Cache 的显存碎片化，直接抄了 OS 的页表机制。SGLang 抄的是bcache+CoW：把多轮对话、Agent 共享的 System Prompt 存成前缀树（Radix Tree），不同请求直接共享同一段上文

**显卡驱动/Shader vs. AI 编译器**（Triton / MLIR / TileLang）：以前图形程序员写 GLSL/HLSL 手搓渲染管线，现在 AI 底层极客在写 FlashAttention 算子，本质都是在和 GPU 的 L1/L2 Cache、Warp 调度、XOR Swizzle（Bank 伪共享）搏斗。以前写CUDA，脑子里想的是“每个线程算一个像素”而不是Tile消费。

FlashAttention 的封神之处压根不是发明了新数学，而是Softmax“更高峰缩放系数”动态纠偏，才把数据切成一个个极小的 Tile，死锁在几十 KB 的片上。几百个线程的同步、寄存器溢出和 SHM Bank Conflict 实在太反人类了。

<details>

**隐空间连续思考**：DeepSeek-R1 现在的思考过程（就像草稿纸那样用 DFS，选定一条路往下写，错了再 Wait 回头），还是要把中间念头强行翻译成粗糙的英文思维链（极其浪费带宽）。如果模型直接在高维连续向量空间里“静默循环思考”，直到想透了再解码成文字呢？一个 Token，就必须做一次argmax采样，缺乏静默循环思考也不能 /dream 长期记忆，但；离散化本身就是种ECC，向量“孤词生殖”噪声会指数级放大。

**实时视频扩散 / 世界模型**（World Model），根据手柄按键实时“去噪生成”每一帧可交互的 3D 游戏画面？空间一致性问题最大，不过！ Cycles 光追和蒙特卡洛渲染也有帧抖动问题，EEvEE/ sdf  光影和高斯泼溅（3DGS/空间记忆体）最前沿，但资产格式太吃人力。

**现在的极客折腾的ML是 GGUF 非对称动态量化**（手动写正则把共享专家锁在显存、把路由专家透明压缩）、模型融合（MergeKit）、消融去审查（Abliteration），不需要拿数据集的源码，几乎不损智商。

fyi. 现在ML世界的HPC，已经演进到“分布式文件系统 & Swap”了（Prefill-Decode 分离），分页、缓存、调度、网络 IO，都在显存里重演了一遍。线性+离散的CoT会像BFS那样慢，但稳——数字计算机当年为什么能彻底杀死模拟计算机？

</details>

**“一瞎封神”的 Online Softmax 有种【山不向我走来，我就像山走去】的感觉。一叶障目的病根，用一叶叶“滤镜”来治。不变的是Dijkstra算法般的【守恒量】哲学。**

# 尽在无言中

> 瑞士 AI 公司 Weight Space Labs 开源了模型家族 Theta，分 2 亿、10 亿和 30 亿参数三个版本，代码和权重均采用 MIT 协议。

常见 AI 靠读文章、看图片训练，Theta 单靠读参数就把 5 万个模型里 94% 的模型和同类自动聚在了一起（网络里的参数统一切成固定大小的数字块），证明它真的看懂了不同 AI 的内部构造。

Theta 已经能把现成模型压缩一半再还原出来运行，而且自身规模越大效果越好。直接在它的压缩空间里找参数方向，训一个图像分类小模型比常规训练方法的 7934 步节省 2.8x

它很容易让人想到最近爆火的 Jev。TypeSafe 是把 AI 从「生成文字」改成「直接做选择」。

Jev 真实场景提速大约只有 5–25 倍；LLM「批处理评估 Schema + 单次 KV Cache」也是 5-7 倍，让外界质疑它是换了套话术的受限解码与 logit 读出+蒸馏Qwen。

如果 Jev 代表「推理侧的去语言化+置信度稳定」，Theta 指向的则是「训练侧的去梯度下降化」，比 Text-to-LoRA 更深入。但 Theta 视野只有 52.4 万参数，一个 ResNet-50 要切约 10 万个 token，Llama-3.2-1B 要切 480 万个 token。

Theta 引入了一种叫 LAPE（语言增强位置编码） 的机制，用来告诉模型每个 256 维权重块属于哪一层。不同领域架构填充游程特征差异极大，几乎无法证明它「看懂了模型功能」。可比GPT-1时刻，想「颠覆 Adam」太早

但因为是从「给人用」分化出「给机器和模型用」，它的意义目前主要在验证了「权重块 VAE 存在一定 Scaling 效应」，以及在 CIFAR-10 CNN、tiny ViT 和 Higgs MLP 三个小模型上，比 Adam 训节省 1.46x

去文本化主线还有：LLaDA (2025.02)（双向扩散去噪）、Coconut (2024.12)（潜空间CoT不落文字推理/DFS转BFS）

```mermaid
timeline
    title ML 破局时刻 · 打破 5 项默认假设
    section 2019.06 · 早期先声
        拓扑先验 : 🧬 WANN · Google Brain
                 : 🎲 单随机标量 + 进化拓扑/激活
                 : 架构即先验 · 抛弃梯度炼权
                 : 离散进化难扩至大参数
    section 间隔近 5 年 · 2024.03
        基因杂交 : 🐟 Evo Merging · Sakana AI
                 : 🔀 零梯度进化参数 + 层间路由
                 : 开源即基因库 · 跨模态免重训
                 : 仅重组旧能 · 难凭空生新知
    section 间隔 4 个月 · 2024.07
        边读边训 : ⚡ TTT Layers · 斯坦福/UCSD/Meta
                 : 🧠 隐状态变小网 + 读时自监督求导
                 : 推理即在线微调 · 打破权重冻结
                 : 内循环求导拖累算子与吞吐
    section 间隔 7 个月 · 2025.02
        双向去噪 : 🌫️ LLaDA 8B · 人大/蚂蚁
                 : 🧩 掩码离散扩散 + 整段并行生成
                 : 双向注意力 · 破左到右自回归
                 : 缺精确 KV Cache · 块扩散回调因果
    section 间隔 9 个月 · 2025.11
        嵌套活权 : 🌀 Hope / Nested Learning · Google
                 : 🗂️ 多层嵌套优化 + CMS 连续记忆
                 : 快慢频分层更权 · 缓释遗忘
                 : 卡在多租户显存隔离与防漂移
```

Coconut 的亲戚，理解世界不必靠像素：剑走偏锋，“只可意会、难言传” 的具身智能与【跨模态控制路线】的 {I,V}-JEPA。

放弃像素解码，不必训练 “遮住照片里一只猫的下半身，要求0px偏差重绘”，直接在表征空间（潜空间）预测被遮挡区域的特征。V-JEPA 进一步在视频中用时空块遮挡预测，就涌现出直觉物理理解

btw. Absolute Zero (XXX Zero) 很新奇吗？ Prolog等传统搜索工具就能自己出题，只是泛化力不够。 足够封闭的问题本就可以碰出有意义的QA。难题是没有外部确定性验证器时，怎么自进化？“梦境”自我整理。

# 可解释性吐槽

> 执行上只重视结果，理论上也不会干练很多。

ML 本身代码质量就没太多好的，他们普遍的水平就是Jupyter里编程而已。 ML 世界真正的一线离 llama.cpp/llamafile 的工程品味层次，还很远。

Lisp曾经被吹成AI研究，但现代随便找个能-mobile部署的网络，理论油渍都比Lisp七大公理乱10倍，甚至不如ONNX。

torch 帮做个“宏录制”都能吊打之前的榜一，那软件工艺能力都不知道有多低了。ML世界的【知识归纳和传递能力】远不如Go、JS为代表的编程圈，硬件未普及/同质化可调包只是一方面。

有“DSP血统”的人最开始可能都是把 BASIC/Matlab 的任意数组当 named tuple 用的，带类型名tuple可能都没见过，一切以能跑过、能PDF化为bench，而且他们居然跑通了。 这样的人管理ML代码复杂度，就算能达到物理瓶颈的多少多少，也缺乏“双语”能力，可能还会误导WEB与AI自己RSI了……


| 项目 | 拆掉的默认假设 | 更深层的问题 |
|---|---|---|
| WANN | 必须精调权重 | 能力存在于数值还是结构？ |
| Evo Merging | 必须重新训练 | 已有能力能否直接组合？ |
| TTT | 推理时参数冻结 | 推理和学习有明确边界吗？ |
| LLaDA | 必须从左往右生成 | 语言的顺序是否等于计算顺序？ |
| Nested Learning | 记忆只有少数几档 | 学习能否发生在多个时间尺度？ |
| Theta | 权重只能执行 | 权重本身能否成为学习对象？ |
| Coconut | 思考必须落成文字 | 语言是否是推理的必要介质？ |
| JEPA | 理解需要重建输入 | 能否只预测与理解相关的东西？ |

| 技术 | 不再直接制造什么 | 转而学习什么 |
|---|---|---|
| 压缩 | 记录全部数据 | 数据的规律 |
| RLVR | 人工编写解题步骤 | 产生正确答案的策略 |
| Flow Matching | 一步猜出完整作品 | 通向作品的速度场 |
| FlashAttention | 实例化完整中间矩阵 | 维护等价计算所需的统计量 |
| Coconut | 每一步都写成文字 | 内部状态的演化 |
| Theta | 每次从头寻找全部权重 | 权重分布中的结构 |
| TTT | 只读取固定规则 | 在推理中更新学习状态 |
| JEPA | 重建所有像素 | 预测有关世界的表征 |
| Nested Learning | 单一速度的记忆 | 多尺度的变化规律 |

# 粒子生命的复杂之美

**整个宇宙的性格，只有 4x4 个浮点数，像CNN的卷积核。**

正数喜欢，负数讨厌，零是无感。

| 我↓ 它→ | 🔴 | 🟡 | 🔵 | 🟢 |
|---|---:|---:|---:|---:|
| 🔴 | +0.3 | +0.8 | −0.5 | 0 |
| 🟡 | −0.6 | +0.2 | +0.7 | −0.1 |
| 🔵 | +0.5 | −0.8 | −0.2 | +0.6 |
| 🟢 | 0 | +0.4 | −0.3 | +0.1 |

<img width="635" height="290" alt="image" src="https://github.com/user-attachments/assets/f1f94484-fda4-441a-a404-4585435dcce8" />

<img width="652" height="314" alt="image" src="https://github.com/user-attachments/assets/05a67c78-031b-45fd-8ec6-14a27a4d9657" />

人类一般是先有名词，再赋予行为：这是 "狼"，所以它会追 "羊"。

涌现则反过来：A追B，所以我们识别出A，叫作狼。

词典把意义放在定义里，神经网络把意义分布在可计算的关系里。`我买了一个苹果。` 或 `苹果发布了新的处理器……` 经过一层层上下文交互之后，其内部表征会走向不同的区域。

`基础模型 - 英文理解 = 剔除浅层MoE的专门任务模型`；`基础模型 + (代码能力 diff) - (有毒语言 diff)`，直接mergekit拼出一个新模型

```js
// ps: [{x, y, vx, vy, t}]，t 为颜色种类，比如2类是2x2矩阵 K[a][b]: a 受 b 的力系数（正吸引、负排斥）
// "A 追 B、B 躲 A"违反牛顿第三定律，相当于持续注入能量，所以会出现追逐、成团、类似细胞的结构。
// 因此，阻尼 0.5 旧速度每帧衰减一半。粒子几乎没有惯性，受力直接决定速度，所以系统很稳定、不会爆炸。
let update = (ps, K, R = 80) => {
  let a, b, dx, dy, d, fx, fy;
  for (a of ps) {
    fx = fy = 0;
    // 累加半径 R 内其他粒子对 a 的作用力
    for (b of ps) {
      dx = b.x - a.x; dy = b.y - a.y; d = Math.hypot(dx, dy);
      if (d > 0 && d < R) { fx += K[a.t][b.t] * dx / d; fy += K[a.t][b.t] * dy / d; }
    }
    // 速度加上受力后乘 0.5 空气阻尼
    a.vx = (a.vx + fx) * .5;
    a.vy = (a.vy + fy) * .5;
  }
  // 所有速度算完后再统一更新位置，一般可以空间Hash分桶加速。如果边算边移动，后面的粒子会看到前面粒子的错误位置
  for (a of ps) { a.x += a.vx; a.y += a.vy; }
};
```

换数组向量来写：

```python
import numpy as np
from scipy.spatial import cKDTree

# p: (n,2) 位置，v: (n,2) 速度（都是 float 数组），t: (n,) 种类，K: (m,m) 力系数
def update(p, v, t, K, R=80):
    d = p - p[:, None]                               # d[i,j] = p[j] - p[i]
    r = np.linalg.norm(d, axis=2, keepdims=True)     # 两两距离; torch: dim=2, keepdim=True
    f = K[t[:, None], t][..., None] * (r < R) / (r + 1e-9) * d   # 半径 R 内的单位方向 × 系数
    v[:] = (v + f.sum(1)) * .5                       # 合力加到速度上，再乘阻尼 ；JAX：数组不可变改伪递归
    p += v

# 等效，用kD树查邻居
def pairs_update(p, v, t, K, R=80):
    i, j = cKDTree(p).query_pairs(R, output_type='ndarray').T   # 距离 ≤ R 的所有配对 (i<j)
    d = p[j] - p[i]
    u = d / (np.linalg.norm(d, axis=1, keepdims=True) + 1e-9)   # i 指向 j 的单位方向
    f = np.zeros_like(v)
    np.add.at(f, i,  K[t[i], t[j]][:, None] * u)                # i 受 j 的力
    np.add.at(f, j, -K[t[j], t[i]][:, None] * u)                # j 受 i 的力，方向相反
    v[:] = (v + f) * .5
    p += v
```

逻辑与 JS 版一致，`p`、`v` 原地更新。会生成 n×n 的中间数组，几千个粒子没问题，内存带宽 n=10k 时峰值数 GB！

TF.js、PyTorch、JAX、CuPy 的写法几乎一样但能在 GPU 上跑。原生 JS 没有广播，循环版基本已是最短。

> 60fps 上限：JS 网格 + 字符串键 + hypot 约 3000；JS 双循环 + sqrt 约 2000；CuPy(f32) 或 JS 网格 + 整数键 + sqrt 可算 1~2 万

此外 Math.hypot 在 V8 中明显慢于 `Math.sqrt(dx*dx + dy*dy)`，因为弱类型

```js
  // 每帧，按边长 R 的格子分桶
  for (a of ps) {
    k = (a.cx = Math.floor(a.x / R)) + ',' + (a.cy = Math.floor(a.y / R));
    g.has(k) ? g.get(k).push(a) : g.set(k, [a]);
  }
  //for a
    for (b of g.get((a.cx + i) + ',' + (a.cy + j)) || []) {
            dx = b.x - a.x; dy = b.y - a.y; d = Math.hypot(dx, dy);

```


```text
┌──────┬──────┬──────┬──────┬──────┐
│      │      │      │      │      │
├──────┼──────┼──────┼──────┼──────┤
│      │  ·   │ · ·  │  ·   │      │
├──────┼──────┼──────┼──────┼──────┤
│      │ · ·  │  √   │ · ·  │      │
├──────┼──────┼──────┼──────┼──────┤
│      │  ·   │ · ·  │  ·   │      │
├──────┼──────┼──────┼──────┼──────┤
│      │      │      │      │      │
└──────┴──────┴──────┴──────┴──────┘
```


用hash，复杂度从 O(n²) 降到 O(n × 邻域粒子数)。在粒子对象上多写 cx、cy 两个字段。可以把键换成整数聚类 `cx + cy * W`（W 为每行格子数）
