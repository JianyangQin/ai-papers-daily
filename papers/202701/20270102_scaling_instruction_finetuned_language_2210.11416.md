---
paper_id: '20270102_2210.11416'
arxiv_id: '2210.11416'
title: Scaling Instruction-Finetuned Language Models
title_zh: 从 1.8K 任务到零样本推理：Flan 指令微调如何把“会答题”变成“会听指令”
topic: LLM 架构与训练
date: '2027-01-02'
source_type: auto
submitted_by: ''
summary_short: 预训练语言模型虽强，却常常不按指令回答、依赖少样本示例，而且普通指令微调会显著损伤链式思维（CoT）推理能力。Flan 的本质是把 1,836
  个任务（473 个数据集、146 个任务类别，含 9 个 CoT 数据集）统一为指令微调混合，并系统缩放任务数与模型规模，同时覆盖有/无示例、有/无 CoT 的格式。Flan-
matched_authors:
- Hyung Won Chung (Meta)
- Shayne Longpre (MIT)
- William Fedus (Periodic Labs)
- Yi Tay (DeepMind)
matched_affiliations:
- 🏆 Journal of Machine Learning Research (2024 · 6314 cites)
highlights: 🌟 关注学者：Hyung Won Chung (Meta)、Shayne Longpre (MIT)、William Fedus (Periodic
  Labs)、Yi Tay (DeepMind) · 🏛️ 关注机构：🏆 Journal of Machine Learning Research (2024 ·
  6314 cites)
---

# 从 1.8K 任务到零样本推理：Flan 指令微调如何把“会答题”变成“会听指令”

> **核心摘要**：预训练语言模型虽强，却常常不按指令回答、依赖少样本示例，而且普通指令微调会显著损伤链式思维（CoT）推理能力。Flan 的本质是把 1,836 个任务（473 个数据集、146 个任务类别，含 9 个 CoT 数据集）统一为指令微调混合，并系统缩放任务数与模型规模，同时覆盖有/无示例、有/无 CoT 的格式。Flan-PaLM 540B 在未见基准上的归一化平均提升 9.4%，五样本 MMLU 经 CoT+自一致性达 75.2%，开放生成人类偏好 79%；我的判断是，这不是架构突破，而是把“指令微调 + 少量 CoT 数据 + 格式覆盖”确立为高性价比后训练范式的关键工程论文。

## 论文信息

- 标题：Scaling Instruction-Finetuned Language Models
- 作者：Hyung Won Chung, Le Hou, Shayne Longpre, Barret Zoph, Yi Tay, William Fedus, Yunxuan Li, Xuezhi Wang, Mostafa Dehghani, Siddhartha Brahma, Albert Webson, Shixiang Shane Gu 等
- 机构：Google（元信息还列出 William Fedus、Albert Webson、Aakanksha Chowdhery、Dasha Valter、Yanping Huang、Jeff Dean、Jason Wei 等署名/脚注信息）
- 提交日期：2024-01-01（按所给元信息；arXiv 编号 2210.11416）
- 论文链接：https://arxiv.org/abs/2210.11416
- 代码/项目链接：Flan-T5 checkpoints：https://github.com/google-research/t5x/blob/main/docs/models.md#flan-t5-checkpoints （正文公开；未注明独立代码主页）
- 研究方向：LLM 架构与训练
- 特别标注：🌟 关注学者：Hyung Won Chung (Meta)、Shayne Longpre (MIT)、William Fedus (Periodic Labs)、Yi Tay (DeepMind) · 🏛️ 关注机构：🏆 Journal of Machine Learning Research (2024 · 6314 cites)

## 一、核心问题与动机：预训练很强，但不等于“可用”

论文要解决的不是“模型知识不够”，而是“模型不会按人的接口方式使用知识”。预训练语言模型在 next-token prediction 目标下可以记住大量世界知识，但在零样本场景中常见三类失败：继续生成相关文本而不是回答问题、重复输入问题、不知道何时停止生成。这些问题在少样本示例下可被部分缓解，但示例本身需要提示工程，部署成本高。

更关键的结构性软肋在于：**指令微调的效果受“提示范式”约束**。论文的消融显示，如果只用非 CoT 指令数据微调，模型在未见过的非 CoT 任务上会变好，但在 CoT 推理评测上会显著退化。也就是说，旧方法并非普遍提升“推理能力”，而更像是在同一 prompting paradigm 内做分布对齐。另一个未解问题是：任务数和模型规模同时放大时，指令微调是否仍然有效？此前工作要么任务多但模型小，要么模型大但任务少，缺少联合 scaling 曲线。

Flan 的动机因此很明确：把指令微调做成一个可缩放的通用后训练过程——扩大任务数、扩大模型规模、加入 CoT 数据，并在零样本、少样本、CoT 三种设置下同时验证泛化。

## 二、核心方法拆解：数据配方、格式覆盖与训练目标

Flan 不是新架构，而是一套数据与训练配方。其任务混合可写成：

$$
\mathcal{D}_{\text{Flan}}
=
\mathcal{D}_{\text{Muffin}}
\cup
\mathcal{D}_{\text{T0-SF}}
\cup
\mathcal{D}_{\text{NIV2}}
\cup
\mathcal{D}_{\text{CoT}}
$$

其中 Muffin 80 个任务、T0-SF 193 个任务、NIV2 1,554 个任务、CoT 9 个任务，合计 1,836 个任务。底层覆盖 473 个数据集、146 个任务类别。论文特别移除了 NIV2 中与 MMLU 相关的 44 个任务，以避免评测集污染。CoT 混合只有 9 个数据集，但覆盖算术推理、多跳推理、自然语言推理等，每个任务人工编写约 10 个指令模板。

![图1：Flan 的整体实验设计](https://arxiv.org/html/2210.11416v5/flan2_pull_simple.svg)

图 1 的关键信息不在模型结构，而在实验设计：模型在 1.8K 个指令任务上微调，在未见任务上评估，并同时覆盖零样本/少样本、有/无 CoT 的设置。它解释了本文为何不是单一 benchmark 刷分，而是跨 prompting 设置验证泛化。

![图2：微调数据构成](https://arxiv.org/html/2210.11416v5/flan-2-datasets-larger-font.svg)

图 2 说明 1,836 是任务级实例化后的数量，不是 1,836 个独立数据集；底层是 473 个数据集、146 个任务类别。这个层级差异是理解 Flan 数据配方和后续任务数 scaling 的关键。

训练目标仍是标准的条件最大似然：

$$
\mathcal{L}_{\text{Flan}}(\theta)
=
-\mathbb{E}_{(x,y)\sim \mathcal{D}_{\text{inst}}}
\left[
\sum_{t=1}^{|y|}
\log p_\theta(y_t \mid x, y_{<t})
\right]
$$

其中 $x$ 是拼接后的指令、可选 few-shot exemplars 与可选 CoT 触发格式，$y$ 是目标输出（直接答案，或推理链加最终答案）。关键不在损失函数，而在 $x,y$ 的构造：论文同时使用有/无示例、有/无 CoT 的模板，并为 few-shot 模板随机选择示例分隔符。只有 9 个 CoT 数据集使用 CoT 格式，其余任务以非 CoT 指令格式为主。

训练工程上，论文使用 JAX/T5X、Adafactor、常数学习率、packing 将多条样本拼进同一序列，并用 masking 阻止跨 packed example 的注意力。微调算力只占预训练算力很小比例：例如 Flan-PaLM 540B 仅用约 0.2% 的预训练算力（约 512 个 v4 TPU 芯片 37 小时）。这为“高 ROI 后训练”提供了直接证据。

评估聚合指标是六项归一化分数的宏平均：

$$
\tilde{s}_k=\frac{s_k-b_k}{1-b_k},
\qquad
\bar{s}=\frac{1}{6}\sum_{k=1}^{6}\tilde{s}_k
$$

其中 $b_k$ 是任务下界（如随机猜测），六项分别为 MMLU-Direct、MMLU-CoT、BBH-Direct、BBH-CoT、TyDiQA-Direct、MGSM-CoT。这个设计比单看 raw accuracy 更能反映跨任务、跨提示范式的综合变化。

## 三、关键实验与对比：任务数、模型规模与 CoT 的联合效应

先看 scaling。论文在 PaLM 8B、62B、540B 上逐步加入任务混合，得到如下 held-out 归一化平均：

| 模型规模 | 无微调 | Flan 全混合（1,836 tasks） | 绝对变化 |
|---|---:|---:|---:|
| 8B | 6.4 | 21.9 | +15.5 |
| 62B | 28.4 | 38.8 | +10.4 |
| 540B | 49.1 | 58.5 | +9.4 |

数据来源为论文 Table 3。绝对增益在小模型上更大，但论文也指出，540B 的相对错误率下降为 18.4%，高于 8B 的 16.6%。这说明“小模型受益更多”与“大模型错误率降幅更大”可以同时成立，不能只看绝对分数。

任务数 scaling 的边际收益更值得注意。以 540B 为例：

| 540B 微调任务数 | 归一化平均 | 相对无微调 |
|---|---:|---:|
| 9 | 52.6 | +3.5 |
| 89 | 57.0 | +7.9 |
| 282 | 57.5 | +8.4 |
| 1,836 | 58.5 | +9.4 |

多数提升发生在 282 个任务之前，从 282 到 1,836 的增益明显变小。论文给出两种解释：新增任务多样性不足，或者指令微调主要是在激活预训练已学到的知识，而非注入大量新知识。考虑到预训练使用 780B tokens，而指令微调仅使用 1.4B tokens（约 0.2%），第二种解释很有说服力。

再看 Flan-PaLM 540B 与 PaLM 540B 的核心基准对比：

| 设置 | MMLU | BBH-alg | MGSM | TyDiQA |
|---|---:|---:|---:|---:|
| PaLM 540B，direct | 69.3 | 38.3 | 18.3 | 52.9 |
| PaLM 540B，CoT + SC | 69.5 | 62.2 | 57.9 | — |
| Flan-PaLM 540B，direct | 72.2 | 48.2 | 21.2 | 67.8 |
| Flan-PaLM 540B，CoT + SC | 75.2 | 66.5 | 72.0 | — |

数据来自 Table 4；MMLU 为 test set，TyDiQA 为 direct prompting，MGSM 为 CoT/SC。关键变化是：MMLU 五样本从 PaLM 的 69.3% 提升到 Flan-PaLM 的 72.2%（direct），CoT+SC 进一步到 75.2%；BBH-algo 从 62.2% 提升到 66.5%；MGSM 从 57.9% 提升到 72.0%；TyDiQA direct 从 52.9% 提升到 67.8%，对应论文摘要所说的 14.9% 绝对提升。论文还报告在代表性不足语言上的算术推理绝对提升 8.1%。

跨模型类泛化同样明显：

| 模型 | 微调前/后归一化平均 | 关键结果 |
|---|---:|---|
| Flan-T5-XXL 11B | -2.9 → 23.7（+26.6） | MMLU direct 55.1 |
| Flan-T5-XL 3B | -4.1 → 19.1（+23.2） | MMLU 52.4，超过 GPT-3 175B 的 43.9 |
| Flan-U-PaLM 540B | 50.2 → 59.1（+8.9） | 论文中最强整体模型 |

这说明 Flan 不依赖单一架构：T5 的 encoder-decoder、PaLM 的 decoder-only、U-PaLM 的 UL2 继续预训练都可受益。T5 因非多语言、基线较弱，增益尤其大；而 Flan-U-PaLM 表明指令微调与 UL2 继续预训练是互补的算力高效方法。

CoT 消融是本文最重要的机制发现之一：

| 发现 | 证据 |
|---|---|
| 仅非 CoT 指令微调会损伤 CoT 推理 | Figure 5 左侧：held-out CoT 基准显著下降 |
| 9 个 CoT 数据集混入后可同时保住两类能力 | 联合 CoT+非 CoT 在 CoT 与非 CoT 评测上均不妥协或提升 |
| 少量 CoT 数据解锁零样本推理 | Flan-PaLM 在 BBH 上受益于“let’s think step-by-step”，PaLM 不生成可用 CoT |
| 开放生成可用性显著提升 | 190 个挑战性样例上，人类评分者 79% 偏好 Flan-PaLM 而非 PaLM |
| 微调算力占比很低 | Flan-PaLM 540B 约 0.2% 预训练算力 |

![图7：零样本 CoT 示例](https://arxiv.org/html/2210.11416v5/zero-shot-cot-examples.svg)

图 7 展示零样本 CoT 的定性证据：混合中加入少量 CoT 数据后，Flan-PaLM 面对未见的 BIG-Bench 任务，能在“let’s think step-by-step”触发下生成推理链；这解释了 Figure 6 中 BBH 的提升。论文也澄清，这与 Kojima 等人的零样本 CoT 结果并不矛盾，因为后者多数成功实验实际使用了已指令微调的 InstructGPT，而 PaLM 原始模型在数学题之外并不稳定。

开放生成评测中，论文构造了 190 个样例，覆盖创造力、上下文推理、复杂推理、规划、解释等类别，其中 60 个加入 CoT 触发短语，30 个为 few-shot 输入。Flan-PaLM 在总体上被偏好 79%；每个零样本设置均大幅领先，CoT 触发短语下偏好进一步增加约 10%，few-shot 场景没有回退。这个结果比 benchmark 分数更能说明“可用性”变化。

## 四、局限性与工程启示：高 ROI 后训练，但不是万能药

**实验条件边界需要看清。** 第一，大规模结论主要建立在 PaLM 540B、U-PaLM 540B 和 T5 系列上，公开 checkpoint 主要是 Flan-T5；复现 540B 结论的算力门槛很高。第二，开放生成人类评测只有 190 个样例，且每对输出由一名评分者评分，温度采样与过滤规则也带有启发式色彩，结论方向可信，但精细排名不宜过度解读。第三，GSM8K 的训练集包含在指令微调混合中，因此论文报告的 83.9% 不能当作纯 held-out 结果。第四，模型仍未达到专家水平：MMLU 上 Flan-PaLM 的 75.2% 距平均人类专家 89.8% 仍有明显差距；BBH-algo 仍不如 code-davinci-002，TyDiQA 仍不如专门微调的 ByT5。第五，T5 本身不是多语言模型，跨语言结论主要来自 PaLM/U-PaLM 系列。

**工程上最值得借鉴的是“能力保留”视角。** 很多团队做指令微调时只盯目标 benchmark，容易把 CoT、长推理、零样本遵循等能力洗掉。Flan 的消融说明：不是“CoT 数据越多越好”，而是“必须有少量 CoT 数据参与混合”，否则模型会在 CoT 评测上灾难性遗忘。对于资源有限的团队，9 个 CoT 数据集这种量级提示我们：先保证提示范式和任务类别的覆盖，再考虑堆任务数。

**第二点借鉴是任务多样性与边际收益管理。** 282 个任务之后收益明显递减，说明“任务数”不是无脑扩展的 KPI。更合理的做法是看任务类别覆盖、提示格式覆盖和 held-out 泛化，而不是只追求混合规模。论文的归一化平均也提醒评估要分 direct/CoT、zero-shot/few-shot，否则会掩盖某一范式的能力退化。

**第三点借鉴是后训练算力预算。** 指令微调只占预训练算力的 0.2% 左右，却能带来 9.4% 的归一化平均提升和显著的可用性变化。对已经拥有预训练基座的团队，这是性价比极高的投入；但它更像“激活与对齐已有知识”，不要期待用小模型微调出大模型的知识容量。公开的 Flan-T5 checkpoints 适合资源有限团队做基线，但不应把“Flan 后小模型超过某大模型”的个别结果外推为普遍规律。

我的判断是：Flan 的长期价值不在 75.2% 的 MMLU 数字，而在于它把指令微调从“任务集合”推进为“可复制的后训练配方”——多任务指令数据打底，少量 CoT 数据保推理，格式覆盖保零样本与少样本可用性，再用 held-out 多范式评估验收。这个配方不新潮，但非常工程化，也非常有效。
