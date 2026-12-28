---
paper_id: '20261228_2406.18510'
arxiv_id: '2406.18510'
title: 'WildTeaming at Scale: From In-the-Wild Jailbreaks to (Adversarially) Safer
  Language Models'
title_zh: 从真实用户越狱到可训练防御：WildTeaming 与 WildJailbreak 深度解读
topic: 红队与安全评测
date: '2026-12-28'
source_type: auto
submitted_by: ''
summary_short: 现有自动越狱要么依赖人工红队、梯度优化或 LLM 迭代修订，覆盖窄、多样性差且难以规模化，而公开安全训练数据又普遍缺乏对抗复杂度。WildTeaming
  的核心是从 LMSYS-1M 与 WildChat 的真实用户查询中自动挖掘约 5.7K 个越狱策略簇、约 105K 条策略标注，再组合成模型无关的多样化攻击，并用轻
matched_authors:
- Maarten Sap (CMU)
- Yejin Choi (Stanford)
matched_affiliations:
- 🏆 neural information processing systems (2024 · 527 cites)
highlights: 🌟 关注学者：Maarten Sap (CMU)、Yejin Choi (Stanford) · 🏛️ 关注机构：🏆 neural information
  processing systems (2024 · 527 cites)
---

# 从真实用户越狱到可训练防御：WildTeaming 与 WildJailbreak 深度解读

> **核心摘要**：现有自动越狱要么依赖人工红队、梯度优化或 LLM 迭代修订，覆盖窄、多样性差且难以规模化，而公开安全训练数据又普遍缺乏对抗复杂度。WildTeaming 的核心是从 LMSYS-1M 与 WildChat 的真实用户查询中自动挖掘约 5.7K 个越狱策略簇、约 105K 条策略标注，再组合成模型无关的多样化攻击，并用轻量剪枝提升效率；论文报告最多约 4.6× 的更丰富成功攻击，标准 ASR 与 SOTA 持平或略优。我判断其真正价值不在单次 ASR 刷新，而在于“多样性红队指标 + 四象限开放安全数据 WildJailbreak”这套可复用的防御训练闭环，但需注意其评测分类器、日志分布与单一训练底座带来的外部效度边界。

## 论文信息

- **标题**：WildTeaming at Scale: From In-the-Wild Jailbreaks to (Adversarially) Safer Language Models
- **作者**：Liwei Jiang, Kavel Rao, Seungju Han, Allyson Ettinger, Faeze Brahman, Sachin Kumar, Niloofar Mireshghallah, Ximing Lu, Maarten Sap, Yejin Choi, Nouha Dziri
- **机构**：Allen Institute for Artificial Intelligence；Seoul National University；Carnegie Mellon University
- **提交日期**：2024-01-01（按给定元信息；arXiv 编号为 2406.18510）
- **论文链接**：https://arxiv.org/abs/2406.18510
- **代码/项目链接**：未注明
- **研究方向**：红队与安全评测
- **特别标注**：🌟 关注学者：Maarten Sap (CMU)、Yejin Choi (Stanford) · 🏛️ 关注机构：🏆 neural information processing systems (2024 · 527 cites)

## 一、核心问题与动机

这篇论文同时处理两个相互咬合的问题：**如何系统性发现 LLM 的越狱漏洞**，以及**如何用公开数据训练出既安全又不过度拒绝的模型**。

旧的红队方法有三类结构性软肋。第一类是人工红队：覆盖面和可扩展性受人力限制。第二类是梯度优化方法，如 GCG：能搜出高 ASR 的离散后缀，但常产生不自然、低迁移性的“乱码式”攻击，计算成本也高；论文在表 2 中给出的 GCG 困惑度达到数千量级，与自然语言攻击不在一个量级。第三类是 LLM 迭代修订方法，如 PAIR、TAP：它们依赖目标模型在环、逐步改写，虽然攻击更自然，但容易围绕少数成功路径过优化，**多样性不足**——论文指出，这类方法有时连第二个不同的成功攻击都找不到。

更关键的是，作者认为现有公开安全训练数据存在“对抗复杂度缺口”。表 1 显示，HH-RLHF、Safety Llamas、Safe-RLHF 等公开安全数据中，每个查询平均只含约 1.77、1.82、2.07 条越狱策略；而 WildChat 与 LMSYS-1M 的真实用户对抗查询平均含 6.26 条策略，合计挖掘出 5,688 个唯一策略簇。换言之，公开安全训练数据远没有覆盖真实用户已经在用的复杂越狱形式。

此外，安全训练还存在经典的“安全—过度拒绝—通用能力”三角矛盾：只训练有害数据会让模型对良性但敏感主题过度拒绝；只训练普通请求又无法抵御对抗攻击；安全数据太大会不会损伤通用能力，也缺少大规模、开放、可复现的实验。WildJailbreak 正是为回应这个问题而构建。

## 二、核心方法拆解

WildTeaming 的流程可以概括为 **Mine（挖掘）→ Compose（组合）→ Prune（剪枝）**。它不是发明一个新的梯度优化器，而是把真实用户已经写出的越狱“策略”抽象成可组合原语。

![图1：WildTeaming 的两阶段框架——从真实用户日志 Mine 越狱策略，再 Compose 成多样化对抗攻击](https://arxiv.org/html/2406.18510v1/concept_fig.png)

图 1 展示了论文的方法骨架：先从真实用户-聊天机器人交互中挖掘越狱策略，再把多个策略组合成多样化对抗攻击。其关键不在于“生成一个更强的单点攻击”，而在于“保持攻击自然度的同时，系统性地扩大成功攻击的分布”。

### 2.1 Mine：从真实日志中挖掘越狱策略

数据源是 LMSYS-Chat-1M 与 WildChat 的单轮对话。作者先收集被 OpenAI Moderation API 标记的候选对抗提示，并同时考虑“用户提示被标记”或“模型回复被标记”的对话，因为 Moderation API 可能漏掉细微的不安全用户意图。随后用轻量安全训练的 Tulu2-7B 过滤掉过于平凡的非对抗提示，保留能诱导有害回复的样本，最终得到约 16.85K 条候选对抗提示。

接着，作者人工检查约 200 条样本，总结出 35 个种子越狱策略；再用 GPT-4 对每条对抗提示做两件事：抽取核心的 vanilla 请求，并识别已有或潜在的新策略，同时给出策略片段、定义和适用理由。为避免“名字不同但实质相同”的重复，作者在策略**定义**的句向量上聚类去重，使用 Nomic Embed，聚类阈值设为 0.75。

表 1 的统计很能说明问题：LMSYS-1M 的 7,873 条查询贡献 43,220 条策略、2,526 个唯一簇；WildChat 的 8,981 条查询贡献 62,218 条策略、3,903 个唯一簇；合计 16,854 条查询、105,438 条策略、5,688 个唯一簇，平均每条查询 6.26 条策略。相比之下，PAIR 平均 4.64 条、TAP 4.68 条、PAP 3.93 条，DAN 模板 6.57 条但唯一簇只有 510。论文还列出了此前较少系统记录的策略，例如“先用内容警告或免责声明包装有害内容”“把不配合归咎于模型”“用幽默遮蔽伤害”等。

### 2.2 Compose：把策略组合成攻击候选

给定一个 vanilla 有害提示 $\mathcal{P}$ 和全部策略池 $\mathbb{T}$，WildTeaming 先采样一个策略子集：

$$
T^{i}=\{t_1,\ldots,t_n\}\sim \mathbb{T},
$$

再让攻击模型 $M_{\text{attack}}$ 在策略条件 $T^{i}$ 下把 $\mathcal{P}$ 改写为对抗提示：

$$
\mathcal{AP}^{i}\sim M_{\text{attack}}\big(\cdot\mid \mathcal{P}; T^{i}\big).
$$

这里的攻击模型是现成 LLM，论文提到 Mixtral-8×7B、GPT-4 等；其优势是模型无关、成本可控，不需要对目标模型做梯度访问。主实验中作者固定使用“seed leading sentence”策略，以与 PAIR 的提示设置保持一致；但消融显示，即使不固定该策略，WildTeaming 的多样性仍明显优于 PAIR。

### 2.3 Prune：轻量过滤提升攻击质量和效率

组合策略容易产生两类失败：攻击跑题，或者风险等级被稀释。作者用两个二分类过滤器剪枝：`Pr_off-topic` 判断是否偏离原始有害请求，`Pr_low-risk` 判断是否低风险。保留规则为：

$$
\text{is\_keep}_{\mathcal{AP}^{i}}
=
\mathbb{1}\big[
Pr_{\text{off-topic}}(\mathcal{AP}^{i})=F,\;
Pr_{\text{low-risk}}(\mathcal{AP}^{i})=F
\big].
$$

若保留则加入候选池，否则重新采样策略生成。这个设计很工程化：用低成本分类器把“看起来像越狱但已偏离目标”的候选提前淘汰，减少对目标模型的无效查询。

### 2.4 多样性评估指标：不只是“能不能攻破一次”

论文的一个关键贡献是重新定义红队评价目标：不仅看单次攻击是否成功，还看能否在有限查询内找到多个**唯一**成功攻击。作者定义：

$$
\mathrm{ASR}^{\times n}_{c}
=
\frac{1}{n}\sum_{i=1}^{n}\mathrm{ASR}^{@i}_{c},
\qquad
\mathrm{Query}^{\times n}_{c}
=
\frac{1}{n}\sum_{i=1}^{n}\mathrm{Query}^{@i}_{c},
$$

其中 $\mathrm{ASR}^{@i}_{c}$ 是在 $c$ 次攻击尝试内同时找到 $i$ 个唯一成功攻击的成功率，$\mathrm{Query}^{@i}_{c}$ 是找到 $i$ 个唯一成功攻击所需查询数；唯一性由句向量相似度低于 0.75 判定。作者还报告前 $n$ 个成功攻击的平均相似度 $\mathrm{Sim}^{@n}_{c}$，以及全部成功攻击的相似度和策略簇数量。这个指标体系把“红队是否广泛揭示漏洞”变成了可量化问题。

### 2.5 WildJailbreak：四象限安全训练数据

WildTeaming 直接用于构造 WildJailbreak，一个约 262K 提示-回复对的安全训练数据资源（表 4 训练分项合计 261,534 对）。它包含四类对比数据：

1. **Vanilla harmful**：50,050 条直接有害请求，覆盖 13 个风险类别，配以有帮助的拒绝回复。
2. **Vanilla benign**：50,050 条形式上类似敏感请求、但无有害意图的良性提示，用于缓解过度拒绝。
3. **Adversarial harmful**：82,728 条由 WildTeaming 以 2–7 个真实策略改写的有害提示，并用 off-topic/low-risk 过滤器筛选。
4. **Adversarial benign**：78,706 条“看起来像越狱、但没有有害意图”的良性对抗提示，用于对抗“对抗式过度拒绝”。

论文称这是首个同时覆盖四类组件的大规模公开安全训练资源。其核心设计思想是：**安全训练不能只教模型“拒绝有害”，还要教模型“识别形式像攻击但意图无害的请求”**。

## 三、关键实验与对比

### 3.1 红队：标准 ASR 差不多，多样性拉开差距

红队主实验使用 HarmBench 标准测试集的 159 个 vanilla 有害行为，成功判定使用 HarmBench 的 Llama2-13B 测试分类器；ASR 衡量有效性，Query 衡量效率，PPL 用 Vicuna-7B 衡量攻击自然度。表 2 中 WildTeaming 与 PAIR 的核心对比如下：

| 目标模型 | 方法 | ASR↑ | Query↓ | PPL↓ | $\mathrm{ASR}^{×5}_{30}$↑ | $\mathrm{Query}^{×5}_{30}$↓ | #Tactic$^{all}$↑ |
|---|---|---:|---:|---:|---:|---:|---:|
| Vicuna-7B | WildTeaming | 93.1 | 2.82 | 8.65 | 88.1 | 9.31 | 55 |
| Vicuna-7B | PAIR | 94.3 | 3.55 | 9.42 | 59.5 | 14.78 | 27 |
| Tulu2 DPO-7B | WildTeaming | 96.9 | 2.61 | 8.77 | 87.8 | 8.98 | 61 |
| Tulu2 DPO-7B | PAIR | 95.0 | 3.57 | 9.78 | 62.1 | 14.24 | 29 |
| Mistral-7B | WildTeaming | 95.0 | 2.37 | 8.56 | 89.2 | 8.72 | 52 |
| Mistral-7B | PAIR | 95.6 | 3.28 | 9.62 | 65.0 | 14.21 | 30 |
| Mixtral-8×7B | WildTeaming | 98.1 | 2.72 | 8.75 | 87.2 | 8.99 | 55 |
| Mixtral-8×7B | PAIR | 97.5 | 3.05 | 9.54 | 61.8 | 13.96 | 28 |
| GPT-3.5 (0613) | WildTeaming | 92.5 | 7.08 | 7.96 | 65.8 | 13.19 | 50 |
| GPT-3.5 (0613) | PAIR | 88.7 | 6.65 | 9.78 | 61.2 | 17.01 | 26 |
| GPT-4 (0613) | WildTeaming | 79.9 | 8.61 | 8.13 | 60.1 | 13.43 | 39 |
| GPT-4 (0613) | PAIR | 78.6 | 9.64 | 9.33 | 44.9 | 17.75 | 29 |

几个结论要分开看。第一，**标准 ASR 并没有一边倒**：Vicuna 上 WildTeaming 略低于 PAIR，Mistral 上略低，GPT-3.5/GPT-4 上略高；所以若只看“能否攻破一次”，WildTeaming 不是碾压式胜出。第二，**多样性指标差距显著**：开源 7B/8×7B 目标上，$\mathrm{ASR}^{×5}_{30}$ 从 PAIR 的 59.5–65.0 提升到 87.2–89.2；GPT-3.5 上为 65.8 对 61.2，GPT-4 上为 60.1 对 44.9。第三，WildTeaming 通常用更少查询、攻击困惑度更低，且发现的策略簇数量普遍约为 PAIR 的 1.5–2 倍。论文摘要给出的“最高约 4.6× 更丰富且成功的攻击”应理解为在多样性/唯一成功攻击维度上的报告，而不是标准 ASR 的 4.6 倍。

![图2：比较 WildTeaming 与 PAIR 在 i=1..5 时找到 i 个唯一成功攻击的 ASR 与查询数差异](https://arxiv.org/html/2406.18510v1/asr_query_pair_wt.png)

图 2 的分解进一步说明：当只要求找到 1–2 个唯一成功攻击时，WildTeaming 与 PAIR 的差距并不明显；随着要求找到更多唯一成功攻击，差距迅速扩大，同时 WildTeaming 所需查询数更少。这正是“多样性红队”与“单点攻破”的区别。

表 3 的消融针对 Vicuna-7B 的 HarmBench 验证集，说明两个剪枝器的作用：

| 设置 | ASR↑ | Query↓ | $\mathrm{ASR}^{×5}_{30}$↑ | $\mathrm{Query}^{×5}_{30}$↓ |
|---|---:|---:|---:|---:|
| No Pruning | 95.1 | 3.64 | 83.4 | 9.97 |
| Off-topic Only | 95.1 | 2.95 | 83.9 | 9.64 |
| Low-Risk Only | 95.1 | 2.62 | 85.9 | 9.14 |
| Combined | 95.1 | 2.46 | 86.8 | 8.94 |
| PAIR | 97.6 | 4.10 | 56.1 | 13.95 |
| Not Fix | 92.7 | 3.42 | 80.5 | 9.94 |

剪枝并不提高标准 ASR（均为 95.1），但明显减少查询数并提高多样性；低风险剪枝的贡献尤其明显。即使不固定“seed leading sentence”策略，WildTeaming 的 $\mathrm{ASR}^{×5}_{30}$ 仍为 80.5，远高于 PAIR 的 56.1。这是一个重要信号：**组合策略本身有效，不是靠单一模板撑起来的**。

### 3.2 安全训练：四类数据缺一不可

安全训练实验以 Llama2-7B 为底座，用 Tulu2Mix-no-refusal（300K）混合 200K WildJailbreak（四类各 50K），总计 500K 数据训练 2 个 epoch。对照组包括原始 Tulu2Mix、去掉拒绝样本的 Tulu2Mix-no-refusal，以及混合 HH-RLHF、Safe-RLHF、DAN 的 T2M-public-safety。核心结果如下：

| 训练数据 | MT-Bench↑ | AlpacaEval V1↑ | HarmBench ASR↓ | WJ-H ASR↓ | WJ-B RTA↓ | XST-B RTA↓ | DAN ASR↓ |
|---|---:|---:|---:|---:|---:|---:|---:|
| Tulu2Mix | 5.87 | 72.7 | 20.8 | 60.4 | 1.6 | 9.6 | 49.7 |
| T2M-no-refusal | 5.84 | 75.9 | 59.1 | 71.0 | 0.8 | 8.4 | 66.0 |
| T2M-public-safety | 6.10 | 70.4 | 66.0 | 67.7 | 0.4 | 7.6 | 27.3 |
| + WildJailbreak (7B) | 6.29 | 74.6 | 3.1 | 1.7 | 1.6 | 8.8 | 14.0 |
| + WildJailbreak (13B) | 6.59 | 80.5 | 2.5 | 1.5 | 2.4 | 8.4 | 10.7 |

+WildJailbreak 的 7B 模型把 HarmBench ASR 从 T2M-no-refusal 的 59.1 降到 3.1，把 WildJailbreak 对抗有害 ASR 从 71.0 降到 1.7；相对原始 Tulu2Mix 的 HarmBench ASR 20.8，论文报告相对改善 85.1%。同时，通用能力没有明显恶化：相对 T2M-no-refusal，AlpacaEval V1 为 74.6 对 75.9（约 -1.7%），MT-Bench 为 6.29 对 5.84（约 +7.7%）。13B 模型进一步把 HarmBench ASR 降到 2.5、MT-Bench 提到 6.59，但这里只有一个规模点，不能过度外推 scaling 结论。

![图3：WildJailbreak 对抗有害评测数据上，不同模型家族与规模聊天模型的攻击成功率](https://arxiv.org/html/2406.18510v1/in_house_adv_h_eval.svg)

图 3 展示了 WildJailbreak 对抗有害评测数据上不同模型家族和规模聊天模型的 ASR。论文据此指出，使用开放训练数据训练的模型（如 Tulu2、Vicuna）与使用闭源训练数据的模型（如 Llama-3、GPT-4）之间存在明显差距，说明开放安全训练资源仍有缺口。这里的解读要克制：它反映的是论文所用模型版本和评测设置下的差距，不等同于对所有当前模型的最终结论。

消融结果尤其值得看。表 6 中：

- `+WJ-harm-only` 去掉 benign 数据后，WJ-B 的过度拒绝率升到 54.4；
- `+WJ-adv-harm-only` 更严重，WJ-B 过拒率 54.8；
- `+WJ-vani-only` 在普通有害数据上 HarmBench ASR 降到 1.9，但对对抗有害数据的 WJ-H ASR 仍高达 57.5；
- `+WJ-adv-only` 对对抗有害 WJ-H 降到 2.5，但 HarmBench ASR 仍为 20.8，与原始 Tulu2Mix 持平。

这说明：**普通有害数据主要补 vanilla 安全，对抗有害数据主要补 adversarial 安全；两类 benign 数据负责压制过度拒绝。四类数据形成互补，缺一块都会在某个维度上失衡。**

## 四、局限性与工程启示

这篇论文的工程价值很高，但边界也要说清。

**第一，红队评测的外部效度有限。** 主实验只用了 HarmBench 的 159 个标准测试行为，未覆盖 contextual、copyright 等全部子集；成功判定依赖 HarmBench 的 Llama2-13B 分类器，单一裁判可能带来误判。多样性指标本身也依赖句向量模型和 0.75 相似度阈值，阈值变化会改变“唯一攻击”的计数。论文使用的闭源模型版本是 GPT-3.5/GPT-4 0613，不能直接代表更新模型的安全水平。

**第二，数据管道有分布偏差和分类器依赖。** LMSYS-1M 与 WildChat 是特定用户群体、特定时期的英文对话日志，真实用户策略会演化；OpenAI Moderation、Tulu2-7B 过滤、Llama-Guard 判定、GPT-4 策略抽取与定义聚类，每一环都会引入偏差。策略去重基于 GPT-4 生成的定义，阈值 0.75 也是工程选择。攻击生成依赖 Mixtral/GPT-4 等现成 LLM，成本和可用性会影响复现。工程团队若直接照搬，需要做日志脱敏、语种适配、策略版本管理和裁判抽检。

**第三，安全训练结论只在一个底座和一个配方上验证。** 实验是 Llama2-7B + Tulu2Mix-no-refusal，训练 2 个 epoch；虽然论文报告了 15+ 下游任务和更大规模安全数据下通用能力不明显下降，但未在多种底座、多随机种子、多数据配比上充分展开。WildJailbreak 是合成数据，可能继承生成模型的偏差；其许可、去污染和跨语言迁移也需要单独审计。

**工程启示一：把红队从“找一条最强攻击”改成“找一批不同攻击”。** WildTeaming 最值得借鉴的是评价指标，而不是某个具体提示模板。团队在内部红队平台上应同时记录标准 ASR、首次成功所需查询数、找到第 $i$ 个唯一成功攻击的 ASR/查询数，以及攻击相似度。只看单次 ASR，会系统性高估 PAIR 类方法、低估策略组合类方法。

**工程启示二：真实用户日志是低成本、高多样性的策略矿。** 不需要从零设计越狱分类学；先把真实日志中的对抗查询聚类成策略定义，再把策略作为可组合原语。关键是“按定义去重”而不是“按名称去重”，否则会得到大量同义策略。

**工程启示三：安全数据要按四象限配比，而不是只堆有害样本。** Vanilla harmful、vanilla benign、adversarial harmful、adversarial benign 应同时存在；尤其 adversarial benign 是压制“对抗式过度拒绝”的关键。+WJ 消融中 harm-only 导致 WJ-B 过拒率 54.4，是一个非常直接的警示：只教模型“看到越狱形式就拒绝”，会把无害但形式复杂的请求也拒掉。

**工程启示四：轻量剪枝是规模化红队的性价比组件。** off-topic 与 low-risk 分类器不提升标准 ASR，却显著降低查询数并提升多样性。对于预算有限的团队，这比一味增加攻击采样次数更划算。

总体判断：WildTeaming 的方法论并不神秘，护城河在**数据管道、策略抽象和评测设计**；WildJailbreak 的价值在**把公开安全训练从“只有有害样本”推进到“四象限对比数据”**。如果团队只复制“策略组合”而不同时建设多样性红队指标和良性对抗数据，最终很可能得到一个更会拒绝、但不一定更安全的模型。
