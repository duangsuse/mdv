#id:23969 #ML #news #learn 有趣的几条AI知识

https://github.com/bbycroft/llm-viz 🤔 具体的GPT2长多大

Spreadsheets-are-all-you-need / gpt2.sql：用 Excel 和 SQL ，纯靠 Excel 单元格公式（SUMPRODUCT、EXP 等）完整跑通 GPT-2 的前向。

确定性的查表（Embedding）、加权求和（MatMul）和剪枝（GELU/Softmax）。N-gram 却无法理解“天气”和“心情”在语义上的相似性， 没见过完全一致的前缀就会失效。 GPT2优化目标：困惑度，即N元选择交叉熵

2026，5GB 左右的模型已经远好于 2019 年的 GPT-2，如Qwen3.5/Gemma 4。「GPT in 500 lines of SQL」（用 PostgreSQL + pgvector 纯 SQL 实现 GPT-2 风格推理），以及后来更完整的 pg_gpt2 同理。GPT-2 当时“太危险所以分阶段发布”，现在，一个中小模型就能碾压它

<details>

nesformer：把一台完整的计算机（红白机）编译进神经网络权重里，把大模型当硬件用。

llm.asm：砍掉操作系统、编译器、一切运行时，用纯汇编让硬件直接跑模型，把大模型当操作系统用。  
llama.ttf：一个会推理大模型的字体文件：HarfBuzz 支持 Wasm，字形渲染会驱动 LLM 推理，直接把续写出来的文字“画”在屏幕上

nncp（Fabrice Bellard）：用 Transformer 当压缩软件，长期霸榜全球文本压缩率榜单（Large Text Compression Benchmark）。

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

1. nesformer：约 1GB 千问权重里跑红白机

比真实红白机慢 150–290 倍的 6502 CPU 直接编译进标准 Qwen3.5 模型的权重里，没有经过任何传统训练，权重完全由编译器生成。平台（全部 151 条官方指令、寻址模式、寄存器、堆栈、NMI 等）、2KB 工作 RAM、32KB 程序 ROM。

模型约 466.6M 参数（bf16 约 933MB），但非零参数只有 9.3M，压缩后仅 3.3MB。正确性验证严格。无声音、PPU 部分特效简化

ROM通过初始状态/输入注入（如超级马里奥兄弟、大金刚）。纯 Softmax Attention 架构没有真正意义上的“原地覆写内存”，状态必须靠不断变长的 KV Cache 堆叠，跑几帧游戏上下文就爆了。它本质上是Append-only，“把地址 0x10 的值改成 42”很快耗尽上文 

而 Qwen3.5 引入的线性注意力机制（Gated DeltaNet）自带按地址覆写。用独热向量（one-hot key）做索引，矩阵乘法就直接退化成了精准的 RAM 寻址读写——把衰减系数设为 1、学习率设为 1，推理过程即单线执行

</details>

2. llm.asm：裸机运行千问模型

现代 AI 推理栈通常重得吓人：Linux 内核 + 驱动 + Docker + Python + PyTorch/vLLM + 各种 C++ 依赖库，动辄几个 GB、启动十几秒。 llamafile （cosmocc同作者）和Bellard的作品却不同，展示了 AI 裸机微内核 / Unikernel 的创意

24KB 纯汇编写成的可引导操作系统，在 x86-64 硬件或 KVM 虚拟机上直接运行 Qwen3-0.6B，在 AMD EPYC 7642（16 核 KVM）上解码速度可达约 135 tokens/s；完全不依赖 Linux/Windows、C、Rust 或 libc。

到交互式多轮对话界面只需 74–94 毫秒。支持持久 KV 缓存的多轮对话、SMP 多核、2MiB 大页，包含长模式切换、ACPI 解析、串口/VGA/PS2 键盘驱动、SMP 唤醒等全部底层代码

数学与推理核心复用项目第一阶段的汇编
