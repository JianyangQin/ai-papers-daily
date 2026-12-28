---
paper_id: '20261228_2409.04109'
arxiv_id: '2409.04109'
title: Can LLMs Generate Novel Research Ideas? A Large-Scale Human Study with 100+
  NLP Researchers
title_zh: AI 能提出比专家更新颖的研究想法吗？——基于 100+ NLP 研究者盲审的证据
topic: Agent 智能体
date: '2026-12-28'
source_type: auto
submitted_by: ''
summary_short: 这篇论文直击研究型 Agent 评估的结构性痛点：以往工作多用小规模专家评审、压缩版 idea 或 LLM-as-a-judge 作代理指标，缺少与人类专家想法的严格头对头比较。作者设计了三条件盲审实验，并用“RAG
  检索 + 大规模过生成 + 成对排序”的极简 ideation agent 生成候选想法。结果显示，A
matched_authors:
- 杨笛一 (Stanford)
- Tatsunori Hashimoto (Stanford)
matched_affiliations:
- 🏆 International Conference on Learning Representations (2025 · 853 cites)
highlights: 🌟 关注学者：杨笛一 (Stanford)、Tatsunori Hashimoto (Stanford) · 🏛️ 关注机构：🏆 International
  Conference on Learning Representations (2025 · 853 cites)
---

# AI 能提出比专家更新颖的研究想法吗？——基于 100+ NLP 研究者盲审的证据

> **核心摘要**：这篇论文直击研究型 Agent 评估的结构性痛点：以往工作多用小规模专家评审、压缩版 idea 或 LLM-as-a-judge 作代理指标，缺少与人类专家想法的严格头对头比较。作者设计了三条件盲审实验，并用“RAG 检索 + 大规模过生成 + 成对排序”的极简 ideation agent 生成候选想法。结果显示，AI 想法的新颖性评分显著高于人类专家想法（5.64/5.81 vs 4.84，$p<0.01$/$p<0.001$），且跨三种统计口径稳健；可行性方向略低但未显著。我的判断是：当前 LLM 已经能在“想法新颖性”这一关超过专家基线，但这远不等于可自主科研，真正的瓶颈正在转向多样性、可靠自评、筛选校准与落地执行。

## 论文信息

- **标题**：Can LLMs Generate Novel Research Ideas? A Large-Scale Human Study with 100+ NLP Researchers
- **作者**：Chenglei Si、Diyi Yang、Tatsunori B. Hashimoto
- **机构**：Stanford University
- **提交日期**：2025-05-01
- **论文链接**：https://arxiv.org/abs/2409.04109
- **代码/项目链接**：https://github.com/NoviScl/AI-Researcher （正文给出；另附端到端执行研究报名链接：https://tinyurl.com/execution-study）
- **研究方向**：Agent 智能体
- **特别标注**：🌟 关注学者：杨笛一 (Stanford)、Tatsunori Hashimoto (Stanford) · 🏛️ 关注机构：🏆 International Conference on Learning Representations (2025 · 853 cites)

## 一、核心问题与动机

研究型 Agent 的第一道门槛不是写代码、跑实验，而是**提出一个值得做、足够新、可执行的研究想法**。如果这一步都过不了专家关，所谓“自主科研 Agent”就很难成立。但现有研究型 Agent 工作大多采用“方法中心”的评估方式：要么只找少量专家看几个 idea，要么把 idea 压缩成短文本，要么直接让 LLM 当评审。这些做法成本低，却有一个共同软肋：**评估代理指标与真实专家判断之间可能存在系统性偏差**。

更麻烦的是，研究想法评估本身充满混淆变量。LLM 与人类可能在选题分布上不同，写作风格不同，评审宽严不同；如果直接比较，很容易把“选题偏好差异”或“写作包装差异”误读成“想法质量差异”。论文因此把研究想法评估拆成三个部分：**idea 本身、writeup 表达、专家评审**，并分别做控制：统一主题分布、统一 proposal 模板、用 LLM 做风格归一化、匿名盲审、避免同机构评审。作者还强调，这是一个“评估中心”的工作，而不是又一个堆模块的研究 Agent 论文：它要给出大规模人类专家基线和可复用的评估协议。

## 二、核心方法拆解

### 2.1 三条件盲审与混淆控制

实验比较三类条件：

1. **Human Ideas**：49 位专家研究者撰写的 idea；
2. **AI Ideas**：LLM agent 生成并由 LLM ranker 选出的 top idea；
3. **AI Ideas + Human Rerank**：同一批 AI 生成候选，但由第一作者人工 rerank，作为 AI 想法质量的上界估计。

研究招募了 49 位 idea writer 和 79 位 reviewer，共 104 位参与者，其中 24 人同时参与写作与评审；每位评审平均写 3.8 条 review，每条 idea 由 2–4 位评审盲审。评审表包含 novelty、excitement、feasibility、expected effectiveness 和 overall 五项 1–10 分指标，并要求给出文本理由。为减少写作风格泄漏，作者用 LLM 做风格归一化；小规模人测中，专家区分 AI/human idea 的准确率只有 50%，接近随机。作者还人工核验了归一化没有实质改变人类 idea 内容。

![研究流程总览：79 位专家对三类各 49 个 idea 进行盲审；所有条件先做格式与风格标准化，再比较 AI 与人类专家想法](https://arxiv.org/html/2409.04109v1/flow_chart.svg)

图 1 的关键信息是：这不是“让 LLM 随便写几个 idea 给专家看”的演示实验，而是把**主题分布、写作模板、风格、盲审流程**都尽量拉齐后的对照实验。它解释了为什么最终的新颖性差异更值得认真对待。

### 2.2 Ideation Agent：RAG、过生成与成对排序

Agent 采用极简三段式：**论文检索、想法生成、想法排序**。主干模型为 `claude-3-5-sonnet-20240620`。

**检索阶段**使用 Semantic Scholar API，动作空间包括 `KeywordQuery`、`PaperQuery`、`GetReferences`；每次调用保留 top $k=20$ 篇，最多检索 $N=120$ 篇，再用 LLM 按“主题相关、实证论文、有趣且能启发新项目”三条标准打分排序。生成阶段每个主题生成 **4000 个 seed ideas**，提示中放入 6 个手工整理的演示样例和 top 10 篇检索论文的标题与摘要，并附上此前已生成 idea 的标题以避免重复。

去重使用 Sentence-Transformers 的 `all-MiniLM-L6-v2` 编码，计算两两余弦相似度：

$$s_{ij}=\cos\big(E(i),E(j)\big),\quad \text{若 } s_{ij}\ge 0.8 \text{ 则视为重复}$$

论文报告，去重后大约只剩 **5% 非重复 idea**。这既是方法细节，也是后面“生成多样性不足”的关键证据。

排序阶段不直接让 LLM 预测分数，而是做**成对比较**。作者抓取 1200 篇 ICLR 2024 与 LLM 相关的投稿，将 accepted/rejected 论文转成统一 proposal 格式，随机配对让模型判断哪篇更可能被接收。Claude-3.5-Sonnet zero-shot 达到 **71.4%** 准确率，高于 GPT-4o 的 61.1% 和 Claude-3-Opus 的 63.5%。随后用 Swiss system 做 $N=5$ 轮成对比较，每个 idea 的累计胜场可写为：

$$S_i^{(N)}=\sum_{r=1}^{N}\mathbf{1}\big[\text{ranker}(i,j_r)=i\big],\quad S_i^{(N)}\in\{0,\dots,N\},\;N=5$$

在 ICLR 验证集上，$N=5$ 时 top-10 与 bottom-10 的平均 ICLR 评审分分别为 **6.42** 和 **4.69**，差距 **1.73**，说明成对 ranker 至少有可用的区分能力。但注意，这只是代理验证，不是“LLM 评审已可靠”的证明。

## 三、关键实验与对比

主结果在三种统计口径下都做了检验：

- **Test 1**：每条 review 视为独立样本，双尾 Welch’s t-test + Bonferroni；
- **Test 2**：先对每个 idea 的多次评审取平均，再以 idea 为样本；
- **Test 3**：以 reviewer 为样本，计算同一评审对 AI 与 Human 的平均分差，做单样本 t-test：

$$\Delta_r(c)=\bar{s}_{r,c}-\bar{s}_{r,\mathrm{Human}},\qquad H_0:\mathbb{E}[\Delta_r(c)]=0$$

下表汇总 Test 1 的核心结果（1–10 分，评审级分析；显著性为相对 Human 基线）：

| 指标 | Human Ideas | AI Ideas | AI + Human Rerank | AI vs Human | AI+HR vs Human |
|---|---:|---:|---:|---|---|
| Novelty | 4.84 | 5.64 | 5.81 | $p<0.01$ | $p<0.001$ |
| Excitement | 4.55 | 5.19 | 5.46 | $p<0.05$ | $p<0.01$ |
| Feasibility | 6.61 | 6.34 | 6.44 | n.s. | n.s. |
| Expected Effectiveness | 5.13 | 5.47 | 5.55 | n.s. | n.s. |
| Overall | 4.68 | 4.85 | 5.34 | n.s. | $p<0.05$ |

![三类条件在全部评审指标上的对比：AI 在 novelty 与 excitement 上显著占优，feasibility 方向略低但未达显著](https://arxiv.org/html/2409.04109v1/barplots_all_metrics.svg)

图 2 直观显示了两个关键点：第一，**AI 的新颖性优势不是单点偶然**，在 AI Ideas 和 AI+Human Rerank 两个条件下都出现；第二，**可行性并没有显著崩掉**，只是方向性略低于人类。论文的表述也很克制：AI 想法被判断为更新颖，但在 feasibility 上“slightly weaker”，且研究规模不足以对所有次级指标下强结论。

跨统计口径看，Novelty 最稳：Test 2 中 Human 4.86、AI 5.62（$p=0.03$）、AI+HR 5.78（$p<0.01$）；Test 3 中 AI-Human 平均差 0.94（$p<0.01$），AI+HR-Human 平均差 0.86（$p<0.01$）。Excitement 在多个口径下也显著；Overall 只有 AI+Human Rerank 在部分口径下显著，因此不能简单说“AI 整体想法碾压专家”。AI+Human Rerank 相对 AI Ideas 的提升（Novelty 5.81 vs 5.64，Overall 5.34 vs 4.85）也说明：**LLM ranker 还远未达到人类筛选水平**，49 个 AI+HR idea 中只有 17 个与 AI Ideas 重合，32 个不同。

参与者质量也值得一提：idea writer 平均发表 12 篇论文、477 次引用；reviewer 平均 15 篇论文、635 次引用、h-index 7，且 72/79 曾为顶会或期刊审稿。评审平均 confidence 3.7/5，与 ICLR 2024 语言模型相关投稿的评审 confidence 持平；平均每条 review 31.7 分钟、231.9 词，接近 ICLR strengths/weaknesses 部分 247.4 词的长度。这增强了结果可信度，但也提醒我们：这仍是一个特定专家群体、特定主题下的盲审实验。

## 四、局限性与工程启示

第一，**外部有效性有限**。实验只覆盖 prompting-based NLP 的 7 个主题，三条件各 49 个 idea，参与者主要来自美国、以 PhD/Postdoc 为主，并要求至少发表过一篇主要 AI  venue 论文。它证明的是“在受控 NLP prompting 选题下，LLM 想法的新颖性可通过专家盲审”，不能直接外推到所有学科、所有研究类型或完整科研流程。

第二，**新颖性判断本身有主观性**。专家盲审仍是人类判断，论文也承认即便是专家，判断 novelty 也很难。风格归一化虽把专家区分 AI/human 的准确率压到 50%，但这不等于完全消除写作线索；AI+Human Rerank 由第一作者人工挑选，也可能引入个人偏好。更稳妥的结论是“AI 想法在盲审中被评为更新颖”，而不是“AI 想法客观更新颖”。

第三，**可行性未显著下降，但也未证明可执行**。论文说 AI 想法在 feasibility 上“slightly weaker”，但表中差异不显著；同时研究规模对 feasibility 和 overall 的统计功效有限。更关键的是，这篇论文只评估 idea，不执行项目。作者提出的 end-to-end execution study 正是下一步：把 idea 真正做成项目，才能判断 novelty 分数是否转化为有意义的科研结果。

第四，**多样性是明显短板**。每个主题生成 4000 个 seed ideas，去重后仅约 5% 非重复；这说明“过生成 + rerank”能捞到好想法，但生成分布高度集中，长期看会限制研究组合的多样性。LLM 自评和自动 ranker 也不可靠：LLM 直接预测 ICLR 分数/接收结果校准很差，成对比较才勉强可用；AI+HR 与 AI Ideas 只有 17/49 重合，进一步暴露 ranker 的筛选误差。

![AI idea 的重复性：随着生成桶增加，非重复 idea 比例下降；累积非重复数量增长趋缓](https://arxiv.org/html/2409.04109v1/duplication_comparison.svg)

图 4 把“多样性瓶颈”量化了：继续让 Agent 生成更多 idea，新增桶里的非重复比例会下降，累积非重复 idea 的增长也会趋缓。这意味着 inference-time scaling 不是免费午餐——算力可以买到更多候选，但不一定买到同样多的新方向。

对工程团队的启示是明确的：**不要把“生成更多 + LLM 自评”当成研究 Agent 的核心闭环**。更值得借鉴的是这篇论文的评估工程：固定主题分布、统一 proposal 模板、风格归一化、匿名盲审、多统计口径验证；在系统侧，则应把 RAG 检索覆盖、去重与多样性指标、成对 ranker 校准、人类 rerank 上界、执行可行性验证分开建设。当前 LLM 已经能过“新颖性”这一关，但科研 Agent 的下一关是**筛选可靠性、想法多样性和真实执行结果**。这三关不过，novelty 分数再高也还只是上半场。
