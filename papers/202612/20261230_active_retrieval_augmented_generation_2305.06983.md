---
paper_id: '20261230_2305.06983'
arxiv_id: '2305.06983'
title: Active Retrieval Augmented Generation
title_zh: 先想象下一句，再决定是否检索：FLARE 如何把 RAG 从“一次性外挂”变成主动式生成流程
topic: RAG 与记忆系统
date: '2026-12-30'
source_type: auto
submitted_by: ''
summary_short: 传统 retrieve-and-generate 往往只在用户输入时检索一次，难以覆盖长文本生成过程中逐步显现的信息需求；FLARE
  的本质是让语言模型先在无检索条件下“预演”下一句，用低置信 token 判断何时检索，再用下一句、掩码句或生成的问题决定查什么，并基于检索结果重写该句。在 2WikiMultihopQA
matched_authors:
- Graham Neubig (CMU)
- Jamie Callan (CMU)
matched_affiliations:
- 🏆 Conference on Empirical Methods in Natural Language Processing (EMNLP) (2023 ·
  2243 cites)
highlights: 🌟 关注学者：Graham Neubig (CMU)、Jamie Callan (CMU) · 🏛️ 关注机构：🏆 Conference on
  Empirical Methods in Natural Language Processing (EMNLP) (2023 · 2243 cites)
---

# 先想象下一句，再决定是否检索：FLARE 如何把 RAG 从“一次性外挂”变成主动式生成流程

> **核心摘要**：传统 retrieve-and-generate 往往只在用户输入时检索一次，难以覆盖长文本生成过程中逐步显现的信息需求；FLARE 的本质是让语言模型先在无检索条件下“预演”下一句，用低置信 token 判断何时检索，再用下一句、掩码句或生成的问题决定查什么，并基于检索结果重写该句。在 2WikiMultihopQA 上，FLARE$_{\text{direct}}$ 将 EM 从单次检索的 39.4 提升到 51.0，在 StrategyQA 上 EM 达 77.3，整体优于 previous-window、previous-sentence 与问题分解基线。我的判断：这是推理时主动 RAG 的清晰范式与强基线，但收益高度依赖任务的长文本/多跳属性，工程落地必须解决阈值校准、延迟与查询噪声，不能把“多检索”当默认答案。

## 论文信息

- **标题**：Active Retrieval Augmented Generation
- **作者**：Zhengbao Jiang, Frank F. Xu, Luyu Gao, Zhiqing Sun, Qian Liu, Jane Dwivedi-Yu, Yiming Yang, Jamie Callan, Graham Neubig
- **机构**：Language Technologies Institute, Carnegie Mellon University；Sea AI Lab；FAIR, Meta
- **提交日期**：2023-01-01（元信息标注）
- **论文链接**：https://arxiv.org/abs/2305.06983
- **代码/项目链接**：https://github.com/jzbjyb/FLARE（论文正文给出；元信息未注明）
- **研究方向**：RAG 与记忆系统
- **特别标注**：🌟 关注学者：Graham Neubig (CMU)、Jamie Callan (CMU) · 🏛️ 关注机构：🏆 Conference on Empirical Methods in Natural Language Processing (EMNLP) (2023 · 2243 cites)

## 一、核心问题与动机

论文要解决的不是“检索有没有用”，而是**检索应该发生在生成过程的哪个时刻、用什么查询去检索**。常见的 RAG 采用一次性 retrieve-and-generate：用用户输入 $\bm{x}$ 检索文档 $\mathcal{D}_{\bm{x}}$，再生成完整答案：

$$
\bm{y}=\text{LM}([\mathcal{D}_{\bm{x}},\bm{x}]).
$$

这在事实型短问答中通常足够，因为信息需求在输入里已经比较明确。但长文本生成——多跳 QA、常识推理、长答案 QA、开放域摘要——的信息需求往往**在生成过程中才逐步暴露**。例如写“Joe Biden”的摘要，初始检索可能覆盖其身份与政治生涯，但生成到教育经历或竞选宣布日期时，才需要补查更细的事实。

论文把旧方法的结构性软肋归为三类：

1. **单次检索**：只在输入时查一次，无法覆盖后续生成中新出现的信息需求。
2. **被动多时刻检索**：按固定窗口或上一句触发检索，可能在不合适的时机检索，且用过去上下文构造查询未必反映模型接下来想说什么。
3. **问题分解方法**：如 self-ask 依赖任务特定、人工标注的子问题 exemplar，泛化到新任务需要额外提示工程。

因此，论文提出一个更一般的主动 RAG 框架：**在生成过程中主动决定何时检索、检索什么**。FLARE 的核心假设是：语言模型在生成低概率 token 时往往表示知识不足；而检索查询应当“向前看”，反映即将生成的内容，而不是只回望已生成文本。

## 二、核心方法拆解：FLARE 如何决定“何时查、查什么”

### 1. 主动 RAG 的统一框架

给定用户输入 $\bm{x}$、语料 $\mathcal{D}=\{\bm{d}_i\}$，目标生成答案 $\bm{y}=[\bm{s}_1,\dots,\bm{s}_m]=[w_1,\dots,w_n]$。主动 RAG 在第 $t$ 步根据输入和已生成内容构造查询：

$$
\bm{q}_t=\text{qry}(\bm{x},\bm{y}_{<t}),
$$

其中 $\bm{y}_{<t}=[\bm{y}_0,\dots,\bm{y}_{t-1}]$，初始时 $\bm{q}_1=\bm{x}$。检索得到 $\mathcal{D}_{\bm{q}_t}=\text{ret}(\bm{q}_t)$，然后生成：

$$
\bm{y}_t=\text{LM}([\mathcal{D}_{\bm{q}_t},\bm{x},\bm{y}_{<t}]).
$$

论文特别说明：为避免超过 LM 输入长度限制，只使用当前步检索到的文档，丢弃此前检索文档 $\cup_{t'<t}\mathcal{D}_{\bm{q}_{t'}}$。这使方法保持简单，但也意味着跨步证据整合能力有限。

### 2. FLARE$_{\text{direct}}$：先预演下一句，再决定是否检索

FLARE$_{\text{direct}}$ 是最核心的实现。它在第 $t$ 步先**不检索**，让 LM 生成一个临时下一句：

$$
\hat{\bm{s}}_t=\text{LM}([\bm{x},\bm{y}_{<t}]).
$$

然后检查 $\hat{\bm{s}}_t$ 中是否有 token 概率低于阈值 $\theta$。若所有 token 概率都不低于 $\theta$，直接接受该句；否则，用 $\hat{\bm{s}}_t$ 构造查询 $\bm{q}_t$，检索文档并重新生成该句：

$$
\bm{y}_t=
\begin{cases}
\hat{\bm{s}}_t, & \text{if all tokens of }\hat{\bm{s}}_t\text{ have probs}\geq\theta,\\
\bm{s}_t=\text{LM}([\mathcal{D}_{\bm{q}_t},\bm{x},\bm{y}_{<t}]), & \text{otherwise}.
\end{cases}
$$

这里 $\theta=0$ 表示几乎不触发检索，$\theta=1$ 表示每句都触发。论文选择“句子”作为迭代单位，理由是句子是既不太短也不太长的语义单元；也可换成短语或段落。

![图1：FLARE 的向前看主动检索流程](https://arxiv.org/html/2305.06983v2/illustration.png)

图中灰色斜体是模型临时生成的下一句，带下划线的 token 表示低置信位置；一旦出现低置信 token，系统就用该临时句检索并重写下一句。这个流程的关键不是“生成后再检索”，而是**用一次无检索的预演来探测未知，再决定是否补证据**。

### 3. 查询构造：直接用下一句、掩码低置信 token，或生成显式问题

直接用临时下一句 $\hat{\bm{s}}_t$ 作为查询，类似“生成假设答案再检索”的思路，但风险是错误 token 会污染查询。例如模型错误生成“Joe Biden attended the University of Pennsylvania”，直接拿整句检索可能召回误导信息。论文给出两种缓解方式：

- **隐式查询：掩码低置信 token**。将 $\hat{\bm{s}}_t$ 中概率低于 $\beta$ 的 token 掩掉，降低错误 token 对检索器的干扰；$\beta$ 越大，掩码越激进。
- **显式查询：为低置信 span 生成问题**。抽取概率低于 $\beta$ 的 span $\bm{z}$，用 `gpt-3.5-turbo` 做零样本问题生成，提示为“Given the above passage, ask a question to which the answer is the term/entity/phrase ‘$\bm{z}$’”，再对每个问题检索并交错合并文档。

统一写为：

$$
\bm{q}_t=
\begin{cases}
\emptyset, & \text{if all tokens of }\hat{\bm{s}}_t\text{ have probs}\geq\theta,\\
\text{mask}(\hat{\bm{s}}_t)\text{ or }\text{qgen}(\hat{\bm{s}}_t), & \text{otherwise}.
\end{cases}
$$

![图3：隐式与显式查询构造](https://arxiv.org/html/2305.06983v2/queryformulation.png)

图中低概率 token 被下划线标出；隐式方法把低置信位置掩码后检索，显式方法则围绕低置信 span 生成问题。论文后续消融显示两者效果接近，说明“把不确定位置变成可检索查询”比具体采用哪种查询形式更重要。

### 4. FLARE$_{\text{instruct}}$：用检索指令让模型自己发 `[Search(query)]`

另一条路线是受 Toolformer 启发的 FLARE$_{\text{instruct}}$：通过 few-shot prompt 把“生成搜索查询”作为 Skill 1，把下游任务作为 Skill 2，让模型在需要时输出 `[Search(query)]`，系统截断生成、执行检索，再把文档 prepend 到输入前继续生成。

但论文发现，在只能 API 访问的黑盒 GPT-3.5 上，靠检索指令诱导出的查询并不可靠。2WikiMultihopQA 上 FLARE$_{\text{instruct}}$ 的 EM 只有 42.4，明显低于 FLARE$_{\text{direct}}$ 的 51.0。这是论文中一个很诚实的负面发现：**让模型“自己说要查什么”并不天然优于用生成置信度触发的直接机制**。

## 三、关键实验与对比

论文使用 `text-davinci-003`，以 few-shot in-context learning 在 4 个知识密集任务上评测；每个数据集最多子采样 500 个样本以控制成本。检索器方面，Wikipedia 类数据使用 Wikipedia dump + BM25，开放网页类数据使用 Bing。基线包括无检索、单次检索、previous-window（每 16 token 检索）、previous-sentence（每句检索）和问题分解（self-ask 类）。

### 1. 2WikiMultihopQA：FLARE 大幅领先

| 方法 | EM | F1 | Prec. | Rec. |
|---|---:|---:|---:|---:|
| No retrieval | 28.2 | 36.8 | 36.5 | 38.6 |
| Single-time retrieval | 39.4 | 48.8 | 48.6 | 51.5 |
| Previous-window | 43.2 | 52.3 | 51.7 | 54.5 |
| Previous-sentence | 39.0 | 49.2 | 48.9 | 51.8 |
| Question decomposition | 47.8 | 56.4 | 56.1 | 58.6 |
| FLARE$_{\text{instruct}}$ | 42.4 | 49.8 | 49.1 | 52.5 |
| **FLARE$_{\text{direct}}$** | **51.0** | **59.7** | **59.1** | **62.6** |

FLARE$_{\text{direct}}$ 比单次检索 EM 高 11.6 个点，比最强的问题分解基线高 3.2 个点。论文认为多跳 QA 的任务目标清晰，模型更容易生成“在题上”的下一句，因此向前看检索收益最明显。

### 2. 其他任务：整体优于基线，但幅度分化

| 数据集/指标 | No retrieval | Single-time | Previous-window | Previous-sentence | FLARE |
|---|---:|---:|---:|---:|---:|
| StrategyQA EM | 72.9 | 68.6 | 71.2 | 71.0 | **77.3** |
| ASQA EM | 33.8 | 40.0 | 39.9 | 39.9 | **41.3** |
| ASQA-hint EM | 40.1 | 43.2 | 43.7 | 44.7 | **46.2** |
| WikiAsp UniEval | 47.1 | 52.4 | 51.8 | 52.6 | **53.4** |

几个值得注意的现象：

- StrategyQA 上单次检索反而低于无检索（68.6 vs 72.9），说明检索文档可能引入噪声；FLARE 通过“只在低置信时查”把 EM 拉到 77.3。
- ASQA 的开放性和歧义识别难度更高，FLARE 相对单次检索只从 40.0 提到 41.3；加入通用 hint 后 ASQA-hint 从 43.2 提到 46.2，说明**任务提示与主动检索存在互补**。
- WikiAsp 上 FLARE 的 UniEval 为 53.4，仅比 previous-sentence 的 52.6 高 0.8。开放域摘要的收益更有限，论文也指出开放任务更难生成和评估。

![图4：FLARE 与各基线在全部任务/数据集上的主指标对比](https://arxiv.org/html/2305.06983v2/exp_all6.svg)

图中每个数据集报告主指标：2WikiMultihopQA、StrategyQA、ASQA 用 EM，WikiAsp 用 UniEval。整体趋势是 FLARE 在所有任务上达到最优或竞争性表现，但多跳 QA 的提升最突出，开放长文本任务的提升更温和。

## 四、消融与机制分析

### 1. 向前看检索确实优于回看历史

论文直接比较“用上一句检索”和“用下一句检索”，两者都每句检索、直接用完整句子作为查询：

| 设置 | 2Wiki EM | ASQA-hint EM |
|---|---:|---:|
| Previous sentence | 39.0 | 42.5 |
| Next sentence | **48.8** | **45.9** |

下一句检索在两个数据集上都明显更好，支持“未来意图比过去上下文更适合作为查询”的假设。previous-window 的 token 数消融也显示：用 16 或 32 个历史 token 时 EM 为 43.2/43.6，增加到 48 或全部历史反而降到 40.0/39.0。**历史上下文不是越多越好；过长历史可能把查询拉离下一步意图。**

### 2. 主动检索不是“查得越多越好”

通过调节 $\theta$ 改变触发检索的句子比例，论文观察到：

- 2WikiMultihopQA 上，检索比例超过约 60% 后性能进入平台期，说明模型已经自信时再检索没有必要。
- StrategyQA 上，检索比例超过约 50% 后性能下降，说明不必要检索会引入噪声、干扰原生成。
- 跨任务来看，**40%–80% 的句子触发检索通常较好**，但具体阈值需按任务校准。

这直接反驳了“多检索总比少检索好”的朴素工程直觉。

### 3. 掩码低置信 token 有用，隐式/显式查询接近

在 2WikiMultihopQA 上，掩码阈值 $\beta$ 消融显示：$\beta=0.0$（不掩码，直接用完整句）EM 为 48.8；$\beta=0.2$ 为 49.8；$\beta=0.4$ 达到 51.0；$\beta=0.6$ 回落到 50.6。适度掩码低置信 token 能减少检索器被错误 token 干扰，但过度掩码会损失上下文。

隐式查询与显式问题生成在 ASQA-hint 和 WikiAsp 上非常接近：ASQA-hint EM 45.7 vs 46.2，WikiAsp UniEval 均为 53.4。论文的结论是两者都能有效表达信息需求；工程上应优先选择成本更低、延迟更小的方案。

## 五、局限性与工程启示

### 1. 实验条件边界

论文的局限在正文“Limitations”中已有明确说明：在 Wizard of Wikipedia 和 ELI5 上，FLARE 没有带来显著增益。Wizard of Wikipedia 的输出较短（平均约 20 token），多轮分散检索未必必要；ELI5 则要求更深入的长答案，单靠“下一句预演 + 当前步文档”可能不够。此外：

- 只验证了 `text-davinci-003` 这一黑盒 API 模型，未覆盖开源模型或可微调模型。
- 检索器使用现成 BM25/Bing，未联合优化 retriever 与 generator。
- 每个数据集最多 500 个样本，结果有成本约束下的采样偏差。
- $\theta$、$\beta$ 需在开发集上选，跨任务迁移要重新校准。
- 每步丢弃历史检索文档，虽避免长度限制，但也可能丢失前文已经检索到的证据。

### 2. 适用场景

FLARE 更适合**信息需求在生成中逐步展开、且输出较长**的任务：多跳 QA、需要链式证据的推理、长答案问答、带方面的开放摘要。对短事实问答、短对话、输出只有一两句的场景，主动多检索的收益可能被延迟和噪声抵消。

### 3. 对 RAG 团队的可借鉴之处

- **把“是否检索”做成生成过程中的门控**，而不是默认每次请求都检索。用 token 置信度或校准后的不确定性触发，是低成本可落地的起点。
- **查询要向前看**：用“即将生成的句子”或“低置信 span 对应的问题”构造查询，通常比用上一句或固定窗口更贴近真实信息需求。
- **对低置信 token 做掩码或问题化**，能减少错误假设污染检索。若预算有限，隐式掩码比调用额外 LLM 生成问题更工程友好。
- **不要追求全量检索**：论文显示 40%–80% 的句子触发检索较合理，过多检索在 StrategyQA 上会掉点。上线前应按任务校准阈值，并监控“检索触发率—事实性—延迟”的拐点。
- **为歧义任务加轻量 hint**：ASQA-hint 的增益说明，通用任务提示可以与主动检索互补；工程上可把用户意图澄清或领域提示作为检索门控的额外信号。

总体判断：FLARE 的价值不在于提出复杂的新训练架构，而在于把“何时查、查什么”明确拆成可实现的推理时控制策略，并用系统实验证明“向前看 + 低置信触发”是有效基线。它不是万能 RAG 方案，但它把主动检索从工程技巧提升为可复现的研究框架，后续很多 adaptive/agentic RAG 都能在这一框架下找到位置。
