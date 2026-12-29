---
paper_id: '20261229_2606.19348'
arxiv_id: '2606.19348'
title: 'DeepSeek-V4: Towards Highly Efficient Million-Token Context Intelligence'
title_zh: DeepSeek-V4 深度解读：用混合 CSA/HCA 注意力把百万上下文推理 FLOPs 压到 V3.2 的 27%
topic: LLM 架构与训练
date: '2026-12-29'
source_type: auto
submitted_by: ''
summary_short: 长上下文推理的核心瓶颈仍是注意力二次复杂度与 KV cache 随序列线性膨胀，DeepSeek-V4 用“压缩稀疏注意力 CSA +
  重压缩注意力 HCA”的混合注意力，把百万 token 上下文的单 token 推理成本压到可常规部署的区间。论文报告在 1M 上下文下，V4-Pro 的单 token
  推理 FLOP
matched_authors:
- 赵成罡 (DeepSeek)
matched_affiliations:
- DeepSeek (深度求索)
highlights: 🌟 关注学者：赵成罡 (DeepSeek) · 🏛️ 关注机构：DeepSeek (深度求索)
---

# DeepSeek-V4 深度解读：用混合 CSA/HCA 注意力把百万上下文推理 FLOPs 压到 V3.2 的 27%

> **核心摘要**：长上下文推理的核心瓶颈仍是注意力二次复杂度与 KV cache 随序列线性膨胀，DeepSeek-V4 用“压缩稀疏注意力 CSA + 重压缩注意力 HCA”的混合注意力，把百万 token 上下文的单 token 推理成本压到可常规部署的区间。论文报告在 1M 上下文下，V4-Pro 的单 token 推理 FLOPs 仅为 DeepSeek-V3.2 的 27%、KV cache 为 10%，V4-Flash 进一步降到 10% 和 7%。我的判断：这是一次以架构与系统工程协同换效率的务实突破，但论文缺少逐项消融，且与闭源前沿仍有约 3~6 个月差距，实际收益高度依赖稀疏选择质量与硬件支持。

## 论文信息

- **标题**：DeepSeek-V4: Towards Highly Efficient Million-Token Context Intelligence
- **作者**：DeepSeek-AI, Anyi Xu, Bangcai Lin, Bing Xue, Bingxuan Wang, Bingzheng Xu, Bochao Wu, Bowei Zhang, C Y Lin, Chen Dong, Chenchen Ling, Chengda Lu 等
- **机构**：见论文原文（DeepSeek-AI）
- **提交日期**：2026-04-26
- **论文链接**：https://arxiv.org/abs/2606.19348
- **代码/项目链接**：模型集合：https://huggingface.co/collections/deepseek-ai/deepseek-v4 ；推理实现：https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/tree/main/inference
- **研究方向**：LLM 架构与训练
- **特别标注**：🌟 关注学者：赵成罡 (DeepSeek) · 🏛️ 关注机构：DeepSeek (深度求索)

## 一、核心问题与动机

DeepSeek-V4 要解决的不是“模型能不能吃下 1M token”，而是“能否以可接受的推理成本常规支持 1M token”。论文的出发点很明确：推理模型带来的 test-time scaling 需要更长的思维链和更长的上下文，但 vanilla attention 的计算复杂度随序列长度二次增长，KV cache 又随上下文线性膨胀；当上下文进入百万级，注意力成为主导瓶颈，长程 agent 工作流、跨文档分析等场景会被成本卡住。

旧方法的软肋在于取舍：稀疏注意力减少参与计算的 KV，但 KV cache 本身仍然庞大；压缩 KV 能降低存储，但过度压缩会损失细粒度依赖；单纯做局部窗口又丢全局信息。DeepSeek-V4 的思路是把不同粒度的效率工具组合起来，而不是押注单一机制：用 CSA 做“压缩 + 稀疏选择”，用 HCA 做“更重压缩 + 稠密注意力”，并在层间交错使用；同时用 mHC 强化残差连接的数值稳定性，用 Muon 优化器改善收敛与训练稳定性。目标是把百万上下文从“能力演示”推向“成本可运营”。

## 二、核心方法拆解

### 2.1 总体架构：保留 MoE/MTP，升级注意力、残差与优化器

DeepSeek-V4 系列保留 Transformer 主干、DeepSeekMoE 前馈网络和 Multi-Token Prediction（MTP）模块，三项关键升级是：混合 CSA/HCA 注意力、Manifold-Constrained Hyper-Connections（mHC）残差连接、Muon 优化器。MoE 侧还有几处小改：亲和度激活从 $\operatorname{Sigmoid}(\cdot)$ 改为 $\operatorname{Sqrt}(\operatorname{Softplus}(\cdot))$；前几个 Transformer 块中的 dense FFN 被带 Hash routing 的 MoE 层替换；负载均衡继续采用无辅助损失策略，并加一个轻微的序列级平衡损失。路由目标节点数约束被移除，并行策略重新设计。

![图 2：DeepSeek-V4 系列总体架构](https://arxiv.org/html/2606.19348v1/basic_arch.svg)

图 2 把三项升级放在同一个 Transformer block 语境中：注意力层采用 CSA/HCA 混合，FFN 采用 DeepSeekMoE，相邻层之间的残差连接由 mHC 强化。注意力负责长上下文效率，MoE 负责稀疏激活参数效率，mHC 负责深层信号传播稳定性。

### 2.2 mHC：把残差映射约束到双随机矩阵

标准 Hyper-Connections（HC）把残差流宽度从 $\mathbb{R}^{d}$ 扩展到 $\mathbb{R}^{n_{\text{hc}}\times d}$，用三个线性映射 $A_l\in\mathbb{R}^{1\times n_{\text{hc}}}$、$B_l\in\mathbb{R}^{n_{\text{hc}}\times n_{\text{hc}}}$、$C_l\in\mathbb{R}^{n_{\text{hc}}\times 1}$ 更新残差状态：

$$X_{l+1}=B_l X_l + C_l \mathcal{F}_l(A_l X_l).$$

HC 的优点是扩展残差宽度但不改变内层 hidden size，计算开销小；问题是多层堆叠时训练频繁出现数值不稳定。mHC 的核心做法是把残差映射矩阵 $B_l$ 约束到双随机矩阵流形（Birkhoff polytope）：

$$B_l\in\mathcal{M}:=\{M\in\mathbb{R}^{n\times n}\mid M\mathbf{1}_n=\mathbf{1}_n,\ \mathbf{1}_n^\top M=\mathbf{1}_n^\top,\ M\ge 0\}.$$

这一约束使 $\|B_l\|_2\le 1$，残差变换是非扩张的，从而提升前向与反向传播的数值稳定性；同时 $\mathcal{M}$ 对乘法封闭，适合深层堆叠。输入和输出映射也做非负、有界约束：$A_l=\sigma(\tilde A_l)$，$C_l=2\sigma(\tilde C_l)$。参数动态生成，由输入相关分量与静态偏置分量组成；$B_l$ 通过 Sinkhorn-Knopp 算法投影到 $\mathcal{M}$，先取指数保证正性，再迭代行列归一化：

$$M^{(t)}=\mathcal{T}_r(\mathcal{T}_c(M^{(t-1)})),$$

论文取 $t_{\max}=20$ 作为实用值。这里的工程含义是：mHC 不是简单“加宽残差”，而是给残差流加了一个可学习的、保持范数受控的混合矩阵，用迭代归一化换稳定性。

### 2.3 CSA：先压缩 KV，再用稀疏索引选 top-k

CSA 是 DeepSeek-V4 长上下文效率的核心之一。它先对每 $m$ 个 token 的 KV 做压缩，把序列维 KV entry 数压到 $1/m$，然后应用 DeepSeek Sparse Attention（DSA）思路，让每个 query 只关注 top-k 个压缩 KV。

压缩不是简单平均。CSA 先计算两组 KV 条目 $C^a,C^b\in\mathbb{R}^{n\times c}$ 和对应压缩权重 $Z^a,Z^b\in\mathbb{R}^{n\times c}$，每个压缩块 $C_i^{\text{Comp}}$ 由相邻两块共 $2m$ 个条目按权重聚合：

$$C_i^{\text{Comp}}=\sum_{j=mi}^{m(i+1)-1}S_j^a\odot C_j^a+\sum_{j=m(i-1)}^{mi-1}S_j^b\odot C_j^b,$$

其中 $[S^a;S^b]=\operatorname{Softmax}_{\text{row}}([Z^a+B^a;Z^b+B^b])$，$B^a,B^b$ 是可学习位置偏置。虽然每个压缩块看 $2m$ 个条目，但相邻块索引重叠，因此净压缩率仍是 $1/m$。

![图 3：CSA 的核心架构](https://arxiv.org/html/2606.19348v1/CSA.svg)

图 3 显示 CSA 的两段式结构：先按块压缩 KV，再用 Lightning Indexer 计算索引分数并选 top-k 压缩 KV，最后与少量滑动窗口 KV 一起做核心注意力。滑动窗口的作用是补回局部细粒度依赖，避免压缩后的全局块丢失邻近信息。

稀疏选择由一个低秩 indexer 完成。query 先压到潜在向量 $\mathbf{c}_t^Q$，再生成多 head 的 indexer query 和权重；query token $t$ 对压缩块 $s$ 的索引分数为：

$$I_{t,s}=\sum_{h=1}^{n_h^I} w_{t,h}^I\cdot\operatorname{ReLU}\left(\mathbf{q}_{t,h}^I\cdot K_s^{\text{IComp}}\right).$$

随后只保留 $\operatorname{Top-k}(I_{t,:})$ 对应的压缩 KV 进入核心注意力。核心注意力采用共享 KV 的 MQA：同一组压缩 KV 既作 key 又作 value，query 从共享潜在向量上投影。由于 $c n_h$ 很大，直接输出投影成本高，CSA 还把输出分成 $g$ 组，先投到较低维 $d_g$ 中间表示，再拼回 $d$ 维输出。

### 2.4 HCA：更重压缩，但不做稀疏选择

HCA 与 CSA 的压缩思路类似，但更激进：每 $m'$ 个 token 的 KV 压成一个 entry，且 $m'\gg m$，同时不做重叠压缩。其压缩公式更直接：

$$S_{m'i:m'(i+1)-1}=\operatorname{Softmax}_{\text{row}}(Z_{m'i:m'(i+1)-1}+B),$$

$$C_i^{\text{Comp}}=\sum_{j=m'i}^{m'(i+1)-1}S_j\odot C_j.$$

压缩后序列长度变为 $1/m'$，然后直接对全部压缩 KV 做稠密核心注意力，不使用 top-k 稀疏选择。HCA 同样采用共享 KV 的 MQA、分组输出投影和少量滑动窗口 KV。它与 CSA 形成互补：CSA 保留更多细粒度信息，并用稀疏选择控制成本；HCA 用极低成本的粗粒度全局覆盖兜底。两者交错构成混合注意力，是 1M 上下文效率的主要来源。

### 2.5 训练与后训练：优化器、量化与专家蒸馏

训练侧，DeepSeek-V4 引入 Muon 优化器以获得更快收敛和更好稳定性；MoE 路由专家参数和 indexer QK 路径在 post-training 阶段使用 FP4 量化感知训练。论文特别说明，当前硬件上 FP4×FP8 的峰值 FLOPs 与 FP8×FP8 相同，但未来硬件理论上可实现约 $1/3$ 的额外效率提升，因此 FP4 更多是面向未来硬件的提前布局。

基础设施上，论文提到 MoE 单融合 kernel 重叠计算、通信与访存，使用 TileLang DSL，提供 batch-invariant 与确定性 kernel 以保证训练/推理位级可复现；训练框架扩展了 tensor-level checkpointing、混合 ZeRO、mHC 重计算与融合 kernel、两阶段上下文并行；推理框架设计异构 KV cache 与磁盘存储，支持共享前缀复用。后训练采用两阶段：先按数学、代码、agent、指令遵循等领域分别做 SFT + GRPO 培养专家，再通过 on-policy distillation 让统一模型以 reverse KL 学习多个教师，整合能力。

## 三、关键实验与对比

![图 1：DeepSeek-V4-Pro-Max 的基准性能，以及 DeepSeek-V4 系列与 DeepSeek-V3.2 的推理 FLOPs 和 KV cache 对比](https://arxiv.org/html/2606.19348v1/dsv4_performance.png)

图 1 左半部分是 DeepSeek-V4-Pro-Max 与同类模型的 benchmark 对比；右半部分是不同上下文长度下估计的单 token 推理 FLOPs 与累计 KV cache。最关键的读数是 1M 上下文处：V4-Pro 为 V3.2 的 27% FLOPs、10% KV cache；V4-Flash 为 10%、7%。注意这是论文给出的估计值，用于展示趋势和量级，不是独立第三方实测。

**表 1：1M 上下文下的效率对比（相对 DeepSeek-V3.2）**

| 模型 | 总参数 / 激活参数 | 单 token 推理 FLOPs | 累计 KV cache | 备注 |
|---|---:|---:|---:|---|
| DeepSeek-V3.2 | — | 100% | 100% | 基线 |
| DeepSeek-V4-Pro | 1.6T / 49B | 27% | 10% | FLOPs 以等效 FP8 FLOPs 计 |
| DeepSeek-V4-Flash | 284B / 13B | 10% | 7% | 更小激活参数，效率更高 |

**表 2：论文报告的能力定位（定性总结，非精确分数）**

| 能力维度 | 论文结论 | 备注 |
|---|---|---|
| 世界知识 | Pro-Max 在 SimpleQA、Chinese-SimpleQA 上显著优于领先开源模型；MMLU-Pro、HLE、GPQA 略领先开源，但仍落后 Gemini-3.1-Pro | 知识仍是闭源前沿的强项 |
| 推理 | 扩展 reasoning tokens 后，Pro-Max 优于 GPT-5.2、Gemini-3.0-Pro；略逊 GPT-5.4、Gemini-3.1-Pro | 论文判断约落后前沿 3~6 个月 |
| Agent | 公开基准与 Kimi-K2.6、GLM-5.1 持平，略逊闭源前沿；内部评估优于 Claude Sonnet 4.5，接近 Opus 4.5 | 高难度任务仍是差距所在 |
| 长上下文 | Pro-Max 在 1M 上下文的合成与真实用例上表现强，学术基准超过 Gemini-3.1-Pro | 这是 V4 的核心卖点 |
| Flash-Max | 知识较弱；推理在更大 thinking budget 下可比；agent 部分基准匹配 Pro-Max，高难度任务落后 | 性价比路线 |

**表 3：关键设计、论文证据与消融信息**

| 设计 | 论文中的作用/证据 | 消融情况 |
|---|---|---|
| CSA + HCA 混合注意力 | 1M 上下文下大幅降低 FLOPs 与 KV cache；CSA 压缩 $1/m$ 后 top-k 稀疏，HCA 压缩 $1/m'$ 且不稀疏 | 论文未给出逐项消融数字 |
| mHC | 将 $B_l$ 约束到双随机矩阵，解决 HC 多层堆叠的数值不稳定；Sinkhorn 迭代 20 次 | 论文未给出逐项消融数字 |
| Muon | 更快收敛、训练更稳定 | 论文未给出逐项消融数字 |
| FP4 QAT | MoE 路由专家权重与 indexer QK 路径使用 FP4；未来硬件理论上约 $1/3$ 更高效 | 当前硬件峰值与 FP8 相同 |
| 预训练数据 | Flash 32T tokens，Pro 33T tokens | — |
| 后训练 | 领域专家 SFT + GRPO，再 on-policy distillation 统一 | — |

需要强调：论文正文没有报告 mHC、CSA、HCA、Muon 的逐项消融表，因此不能把 27%/10% 的效率收益精确归因到某一项。可确认的是整体组合带来了数量级上的长上下文成本下降；至于每项贡献多少，需要额外实验或复现。

## 四、局限性与工程启示

**证据边界**。第一，效率数字来自论文 Figure 1 的估计，而不是独立基准测试；实际部署还会受 kernel 实现、硬件、batch 形态和共享前缀命中率影响。第二，能力对比多为论文自评，缺少逐项消融，无法量化 CSA/HCA、mHC、Muon、FP4 各自的边际贡献。第三，论文自述推理能力仍落后闭源前沿约 3~6 个月，知识任务仍落后 Gemini-3.1-Pro，说明 V4 的突破主要在效率与长上下文，而不是全面超越前沿。

**机制边界**。CSA 的压缩和 top-k 稀疏会损失部分细粒度信息，滑动窗口只是局部补丁；HCA 的重压缩适合全局粗粒度覆盖，不适合精细检索。indexer 本身有计算成本，top-k 的召回质量会直接影响长上下文任务表现。mHC 的 Sinkhorn 迭代 20 次带来额外开销，虽然论文认为换来了训练稳定性。FP4 的额外收益要等未来硬件，当前硬件上更多是内存与带宽收益，而非峰值算力收益。

**适用场景**。V4 最适合长文档分析、跨文档检索、长程 agent 工作流、多轮推理和共享前缀服务。对于需要高精度局部召回的任务，应评估压缩/稀疏带来的召回损失，必要时结合滑动窗口、检索增强或更保守的注意力配置。

**工程启示**。DeepSeek-V4 值得团队借鉴的不是单一“稀疏注意力”技巧，而是组合拳：用 CSA/HCA 分层处理不同粒度的上下文依赖；用 mHC 给残差流加范数约束，换深层训练稳定性；用 Muon、FP4 QAT、融合 kernel、确定性 kernel、tensor-level checkpointing、混合 ZeRO、两阶段上下文并行、异构 KV cache 与磁盘共享前缀，把算法效率落到可运营的系统上；后训练用领域专家 + on-policy distillation 统一能力。这些细节决定了“百万上下文”是论文指标还是生产可用的成本曲线。

一句话总结：DeepSeek-V4 把百万上下文从“能力演示”推向“成本可运营”，真正的护城河在软硬件协同与训练稳定性细节；但若要做高精度长上下文检索，仍需谨慎评估压缩与稀疏的召回代价。
