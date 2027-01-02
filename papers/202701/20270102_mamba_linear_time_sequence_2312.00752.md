---
paper_id: '20270102_2312.00752'
arxiv_id: '2312.00752'
title: 'Mamba: Linear-Time Sequence Modeling with Selective State Spaces'
title_zh: Mamba：用选择性状态空间把“内容感知压缩”写进线性序列模型
topic: LLM 架构与训练
date: '2027-01-02'
source_type: auto
submitted_by: ''
summary_short: Transformer 的痛点在于长序列上的二次复杂度与推理时难以避免的 KV cache；现有线性注意力、门控卷积和结构化 SSM
  虽线性高效，却因线性时不变（LTI）而难以做内容感知的选择与遗忘。Mamba 让 SSM 的 $\Delta,B,C$ 依赖输入，并用硬件感知的 selective
  scan 融合、并行
matched_authors:
- Albert Gu (CMU/Mamba)
- Tri Dao (Princeton)
matched_affiliations:
- 🏆 NeurIPS (2023 · 15033 cites)
highlights: 🌟 关注学者：Albert Gu (CMU/Mamba)、Tri Dao (Princeton) · 🏛️ 关注机构：🏆 NeurIPS (2023
  · 15033 cites)
---

# Mamba：用选择性状态空间把“内容感知压缩”写进线性序列模型

> **核心摘要**：Transformer 的痛点在于长序列上的二次复杂度与推理时难以避免的 KV cache；现有线性注意力、门控卷积和结构化 SSM 虽线性高效，却因线性时不变（LTI）而难以做内容感知的选择与遗忘。Mamba 让 SSM 的 $\Delta,B,C$ 依赖输入，并用硬件感知的 selective scan 融合、并行扫描与重计算，在不物化 $BLDN$ 隐状态的前提下保持线性训练和常数步推理；论文报告 Mamba-3B 匹配两倍规模 Transformer、生成吞吐约 5×，并在音频/基因组与百万长度上下文上取得强结果。我的判断是：这是“高效序列模型能否在语言上追上注意力”的强证据，但更大规模预训练、复杂推理与工程生态仍决定它是否真正替代 Transformer。

## 论文信息

- 标题：Mamba: Linear-Time Sequence Modeling with Selective State Spaces
- 作者：Albert Gu, Tri Dao
- 机构：Carnegie Mellon University（Machine Learning Department）；Princeton University（Department of Computer Science）
- 提交日期：2023-12-01
- 论文链接：https://arxiv.org/abs/2312.00752
- 代码/项目链接：https://github.com/state-spaces/mamba
- 研究方向：LLM 架构与训练
- 特别标注：🌟 关注学者：Albert Gu (CMU/Mamba)、Tri Dao (Princeton) · 🏛️ 关注机构：🏆 NeurIPS (2023 · 15033 cites)

## 一、核心问题与动机：LTI 是高效序列模型的结构性软肋

Transformer 的优势是自注意力能在上下文窗口内密集路由信息，但代价也很直接：训练随序列长度二次增长，自回归推理需要显式保存历史上下文，即 KV cache。线性注意力、门控卷积、RNN 与结构化 SSM 试图用线性或近线性成本替代注意力，但论文指出，它们此前在语言这类离散、信息密集模态上往往不如注意力。

作者把问题归结为“如何把上下文压缩进更小的状态”。注意力几乎不压缩上下文，因此有效但昂贵；循环模型有固定大小状态，因此高效，但效果取决于状态能否保留必要信息。此前 SSM 为了使用卷积模式高效训练，必须保持线性时不变（LTI）：$(\Delta,A,B,C)$ 不随时间变化。于是模型可以从循环形式改写为全局卷积，训练可并行，但也失去了根据当前 token 选择“记住还是忽略”的能力。

论文用两个合成任务说明这一失败模式。标准 Copying 任务中，输入与输出间距固定，LTI 模型可以用卷积核解决；Selective Copying 的间距随机，模型必须按内容选择要记忆的 token；Induction Heads 则要求根据上下文检索正确答案，是在上下文学习中被广泛讨论的机制。

![图 2：标准 Copying、Selective Copying 与 Induction Heads 任务示意](https://arxiv.org/html/2312.00752v2/copying.svg)

图中左侧是标准 Copying：输入与输出元素间距固定，时间不变模型即可处理。右上 Selective Copying 在输入之间插入随机间距，要求模型内容感知地记住彩色 token、过滤白色 token。右下 Induction Heads 更像基于上下文的关联检索。三者共同说明：仅靠时间感知不够，序列模型还需要沿序列维度做内容感知的选择。

因此，Mamba 的核心动机不是简单“再加一个门控”，而是把选择性作为序列建模的基本原则：让影响序列交互的参数由输入决定，从而在压缩状态时主动过滤无关信息、保留相关信息。

## 二、核心方法拆解：选择性 SSM、硬件感知扫描与同质架构

### 2.1 从连续 SSM 到离散递归与卷积

结构化 SSM 用连续系统描述一维序列映射：

$$
h'(t)=A h(t)+B x(t),\qquad y(t)=C h(t)
$$

离散化后得到递归形式：

$$
h_t=\bar A h_{t-1}+\bar B x_t,\qquad y_t=C h_t
$$

其中零阶保持离散化可写为：

$$
\bar A=\exp(\Delta A),\qquad
\bar B=(\Delta A)^{-1}(\exp(\Delta A)-I)\cdot \Delta B
$$

由于 LTI 模型中参数不随时间变化，递归可以展开为卷积：

$$
\bar K=(C\bar B,C\bar A\bar B,\dots,C\bar A^k\bar B,\dots),\qquad
y=x*\bar K
$$

这就是此前 SSM 的高效来源：训练时用卷积并行，推理时切回递归。但它也把模型锁死在时间不变动态上。论文的关键观察是：若让参数随输入变化，模型获得选择性，但卷积等价被破坏，必须重新设计高效计算路径。

### 2.2 选择机制：让 $\Delta,B,C$ 成为输入的函数

Mamba 的选择机制很简洁：保留 $A$ 为参数，但让 $B,C,\Delta$ 由输入 $x$ 产生：

$$
B_t=s_B(x_t),\qquad C_t=s_C(x_t),\qquad
\Delta_t=\tau_\Delta(\text{Parameter}+s_\Delta(x_t))
$$

论文具体选择：

$$
s_B(x)=\mathsf{Linear}_N(x),\quad
s_C(x)=\mathsf{Linear}_N(x),\quad
s_\Delta(x)=\mathsf{Broadcast}_D(\mathsf{Linear}_1(x)),
\quad \tau_\Delta=\mathsf{softplus}
$$

于是 $B,C$ 的形状从时间不变的 $(D,N)$ 变成 $(B,L,N)$，$\Delta$ 从 $(D)$ 变成 $(B,L,D)$，离散化后的 $\bar A,\bar B$ 具有 $(B,L,D,N)$ 维度。模型从时间不变变为时间变化，只能走递归/扫描路径，但获得了按内容选择信息的能力。

![图 1：选择性 SSM 概览](https://arxiv.org/html/2312.00752v2/selection.svg)

图 1 展示了 SSM 的基本映射：每个通道独立地通过更高维隐状态 $h$ 从输入 $x$ 映射到输出 $y$。此前 SSM 通过卷积等替代路径避免物化大小为 $DN$（再乘 batch 和序列长度）的有效状态；Mamba 加入输入依赖动态后，需要硬件感知算法，只在更高效的内存层级中物化扩展状态，避免把巨大的中间状态反复写入 HBM。

### 2.3 Selective Scan：不物化大状态，靠融合、并行扫描和重计算

选择性 SSM 不能再用卷积，但朴素递归会面临两个问题：递归的序列依赖，以及 $h$ 的显存开销。论文的工程解法包含三项经典技术：

1. **内核融合**：不把 $(\bar A,\bar B)$ 的 $(B,L,D,N)$ 张量先写到 GPU HBM，而是把 $(\Delta,A,B,C)$ 从 HBM 载入 SRAM，在 SRAM 中完成离散化和递归，再把 $(B,L,D)$ 输出写回 HBM。
2. **并行扫描**：虽然选择性递归不再线性时不变，但仍可用 work-efficient parallel scan 并行化。
3. **重计算**：反向传播需要中间状态，但不保存全部中间状态，而是在反向时从 HBM 重新载入输入并在 SRAM 中重算。

论文还指出，朴素递归的计算量是 $O(BLDN)$，卷积路径是 $O(BLD\log L)$；在长序列且状态维度 $N$ 不太大时，递归路径的 FLOPs 常数因子反而可能更低。配合融合与重计算，选择性扫描层的内存需求可与优化后的 FlashAttention 实现处于同一量级，并在 A100 上相对此前方法最高约 3× 加速。

### 2.4 Mamba 架构：把 H3 块与 MLP 块合并为同质块

Mamba 的架构设计同样服务于简化。此前 SSM 架构如 H3 通常把 SSM 块与 MLP 块交错堆叠；Mamba 将它们合并为一个同质块，并重复堆叠。块内通过扩展因子 $E$ 扩展模型维度，论文实验中固定 $E=2$，用两层块匹配 Transformer 中交错 MHA 与 MLP 的 $12D^2$ 参数量。激活函数使用 SiLU/Swish，并可加可选 LayerNorm。

![图 3：Mamba 架构](https://arxiv.org/html/2312.00752v2/architecture.svg)

图 3 的关键是“合二为一”：Mamba 不再使用独立的 attention 块和独立 MLP 块，而是把 H3 式门控结构与 MLP 投影合并为单一同质块。相比 H3，Mamba 把第一个乘性门控替换为激活函数；相比 MLP，Mamba 在主分支加入 SSM。这样既保留门控/投影的表达力，又让 SSM 成为主干。

### 2.5 选择机制与 RNN 门控的联系

论文给出一个漂亮的理论连接：当 $N=1$、$A=-1$、$B=1$、$s_\Delta=\mathsf{Linear}(x)$、$\tau_\Delta=\mathsf{softplus}$ 时，选择性 SSM 递归退化为经典门控形式：

$$
g_t=\sigma(\mathsf{Linear}(x_t)),\qquad
h_t=(1-g_t)h_{t-1}+g_t x_t
$$

也就是说，$\Delta$ 可看作广义 RNN 门控：大的 $\Delta$ 倾向于重置状态、关注当前输入；小的 $\Delta$ 倾向于保持状态、忽略当前输入。选择性还带来三个机制效果：过滤无关 token 的变间距能力、在长上下文中过滤无关历史、以及在不同序列边界处重置状态。论文认为 $A$ 本身不必选择性，因为它通过 $\bar A=\exp(\Delta A)$ 与 $\Delta$ 交互，$\Delta$ 的选择性已足够。

## 三、关键实验与对比：线性模型首次在语言上逼近 Transformer 质量

论文的实验覆盖语言建模、合成任务、音频与基因组。需要说明的是，正文给出的多是结论性数字与对比，并未在当前摘录中给出完整逐项表格；下表只整理论文明确报告的核心结果。

| 实验/设置 | 对比对象 | 论文报告结果 | 解读 |
|---|---|---|---|
| 语言建模预训练与下游 | 同规模 Transformer、两倍规模 Transformer | Mamba-3B 在同规模上优于 Transformer，并匹配两倍规模 Transformer；相对 Pythia-3B 的常识推理平均高约 4 点，并超过 Pythia-7B | 这是论文最强主张：线性时间模型首次在语言质量上达到 Transformer 级别 |
| 生成吞吐 | 相似规模 Transformer | 约 5× 生成吞吐 | 递归推理每步常数时间，不需要保存历史 KV cache |
| 训练内核效率 | 此前 SSM/卷积路径 | A100 上最高约 3× 加速；序列长度线性扩展，对比卷积式 SSM 的伪线性 | 选择性打破卷积等价后，硬件感知 selective scan 是能否实用的关键 |
| 合成任务 | Selective Copying、Induction Heads | Mamba 可解决，并可外推到超过 1M tokens | 直接验证内容感知选择与长程外推能力 |
| 音频与基因组 | SaShiMi、Hyena、Transformer 等 | 在音频波形与 DNA 序列的预训练和下游指标上优于此前 SOTA；某挑战性语音生成数据集 FID 降低一半以上；在百万长度内性能随上下文提升 | 说明选择性 SSM 不只适用于文本，且在长上下文模态上有优势 |
| 消融与机制证据 | LTI SSM、不同选择参数、架构简化 | LTI 模型难以解决 Selective Copying/Induction Heads；输入依赖 $\Delta,B,C$ 使模型时间变化；同质块在匹配参数下工作；Theorem 1 将 $\Delta$ 与 RNN 门控联系 | 选择机制不是装饰，而是解决内容感知推理的结构性改动 |

从结果看，Mamba 的贡献不是单点刷榜，而是同时给出三件事：**选择性机制**让 SSM 具备内容感知；**硬件感知算法**让时间变化递归仍可高效训练；**简化架构**让模型可作为通用序列主干。三者缺一不可。论文还报告 scaling laws 做到 1B 参数，并强调 Mamba-3B 的预训练与下游评估同时匹配两倍规模 Transformer，而不是只在一个指标上取胜。

## 四、局限性与工程启示：强证据，但不是“无代价替代”

### 局限性

1. **规模边界仍有限**。论文的 scaling laws 到 1B 参数，语言模型主结果集中在 Mamba-3B；这足以证明路线可行，但还不足以证明在更大规模、复杂推理、工具调用、RLHF 后训练等完整 LLM 流程中能全面替代 Transformer。
2. **百万上下文不是全场景承诺**。论文报告在真实数据上可提升到百万长度，并在音频/基因组等模态展示长上下文收益；但这不等于所有语言任务都能线性受益，长程检索与复杂推理仍需独立验证。
3. **工程门槛高**。选择性 SSM 失去卷积等价，训练依赖自定义 CUDA kernel、并行扫描、SRAM/HBM 内存层级利用和重计算。论文的加速来自硬件感知实现，不是把公式写出来就自动获得。
4. **生态与可解释性仍在早期**。Transformer 有成熟注意力内核、并行训练配方、KV cache 优化与庞大工具链；Mamba 的推理优势明显，但训练稳定性、混合架构、分布式实现和社区生态仍需时间沉淀。
5. **选择机制仍有设计空间**。论文选择让 $\Delta,B,C$ 输入依赖而保留 $A$ 为参数，并用门控理论解释 $\Delta$；但不同选择参数、不同 $s(x)$、不同离散化规则的系统性影响，仍值得进一步消融。

### 工程启示

对团队而言，Mamba 最值得借鉴的不是“照搬一个块”，而是三条方法论：

- **用诊断任务检验架构假设**。Selective Copying 和 Induction Heads 能直接暴露 LTI 模型的内容感知缺陷，比只看 perplexity 更能定位结构问题。
- **把算法-硬件协同设计前置**。选择性 SSM 的公式并不复杂，真正难的是不物化 $BLDN$ 状态、在 SRAM 中融合离散化与递归、用并行扫描和重计算换取显存。这与 FlashAttention 的工程哲学一致。
- **做公平的参数匹配比较**。Mamba 用 $E=2$ 和两层块匹配 Transformer 的 $12D^2$ 参数量，避免“参数更多所以更强”的误读。
- **适合优先试点的场景**：长序列、流式生成、音频/基因组、边缘侧推理等对 KV cache 和二次复杂度敏感的任务；但通用 LLM 替换应先做小规模对照与内核成熟度评估。

## 五、结论与判断

Mamba 的核心贡献可以浓缩为一句话：**把“按内容选择信息”从注意力机制的专属能力，改写为状态空间模型的可学习动态，再用硬件感知扫描把线性成本真正落地**。它没有否定 Transformer，而是证明了一条长期被认为“效率高但语言弱”的路线，可以通过选择性机制跨过关键质量门槛。

我的判断是：Mamba 是序列建模架构的重要分水岭，尤其对长上下文和流式推理有现实吸引力；但论文阶段的证据仍主要是 1B 级 scaling 与 3B 模型对比，距离“通用 LLM 默认骨干”还有规模化训练、复杂推理验证和工程生态三关。更合理的预期不是“明天取代 Transformer”，而是“Transformer 之外第一次出现可在语言质量上正面竞争、并在长序列成本上占优的通用序列主干”。
