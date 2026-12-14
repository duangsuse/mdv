<!-- doc: 直觉/人类与LLM -->

>> 展示一下你支持的数学和 图表输出

下面展示支持的数学排版与 Mermaid 图表输出形式：

---

### 一、数学输出

#### 1. 行内公式（行内代码 + Unicode 符号）
适合穿插在正文中的短变量、复杂度与关系式，例如：
- 复杂度：`O(n²)`、`O(n log n)`
- 集合与不等式：`x ∈ ℝⁿ`、`α · β ≥ 0`、`θ ∈ [0, 2π]`
- 统计与几何：`μ = ∑ xᵢ / n`、`∠ = ±30°`、`Δx → 0`

#### 2. 单行独立公式（Display TeX）
缩放点积注意力（Scaled Dot-Product Attention）：

$$\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V$$

高斯积分与欧拉恒等式：

$$\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}, \qquad e^{i\pi} + 1 = 0$$

#### 3. 多行推导与方程组（KaTeX 代码块）
对齐推导（语言模型交叉熵与困惑度）：

```katex
\begin{aligned}
\mathcal{L}(\theta) &= -\frac{1}{N} \sum_{i=1}^{N} \log P_\theta(x_i \mid x_{<i}) \\
\text{PPL} &= \exp\bigl(\mathcal{L}(\theta)\bigr)
\end{aligned}
```

分段函数与矩阵：

```katex
\text{ELU}(x) =
\begin{cases}
x & x > 0 \\
\alpha(e^x - 1) & x \le 0
\end{cases}
\qquad
R(\theta) =
\begin{bmatrix}
\cos\theta & -\sin\theta \\
\sin\theta & \cos\theta
\end{bmatrix}
```

---

### 二、图表输出（Mermaid）

#### 1. 流程图（Flowchart）
```mermaid
flowchart LR
    A[输入文本] --> B[Tokenizer 分词]
    B --> C[Embedding 查表]
    C --> D{Transformer 层}
    D -->|循环 N 层| D
    D --> E[Logits 映射]
    E --> F[Softmax 采样]
```

#### 2. 时序图（Sequence Diagram）
```mermaid
sequenceDiagram
    participant U as 用户
    participant E as 推理引擎
    participant K as KV Cache
    U->>E: 发送 Prompt
    E->>K: Prefill 计算并缓存 KV
    loop 自回归解码
        E->>K: 读取历史 KV
        K-->>E: 返回上下文状态
        E-->>U: 流式输出 Token
    end
```

#### 3. 状态图（State Diagram）
```mermaid
stateDiagram-v2
    [*] --> 待机
    待机 --> 预填充: 收到请求
    预填充 --> 解码中: 首字就绪
    解码中 --> 解码中: 追加 Token
    解码中 --> 完成: 命中 EOS / 达最大长度
    完成 --> [*]
```

#### 4. 饼图（Pie Chart）
```mermaid
pie title 示例：模型参数占比
    "线性投影 (FFN)" : 62
    "注意力权重 (Attention)" : 28
    "词表嵌入 (Embedding)" : 10
```

此外 Mermaid 还支持类图（`classDiagram`）、甘特图（`gantt`）、ER 图（`erDiagram`）、思维导图（`mindmap`）等，按需使用即可。
