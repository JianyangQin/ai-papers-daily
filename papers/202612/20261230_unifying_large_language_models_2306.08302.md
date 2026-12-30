---
paper_id: '20261230_2306.08302'
arxiv_id: '2306.08302'
title: 'Unifying Large Language Models and Knowledge Graphs: A Roadmap'
title_zh: LLM与知识图谱的统一路线图：三条路径、分类学与RAG记忆系统的工程边界
topic: RAG 与记忆系统
date: '2026-12-30'
source_type: auto
submitted_by: ''
summary_short: LLM 有语言泛化能力却缺少显式事实、可解释性与可更新知识，KG 有结构化准确知识却难构建、难理解文本、难处理未见事实，二者的互补是知识形态层面的结构性需求。本文不是提出新模型的实验论文，而是一份把“LLM+KG”统一为
  KG 增强 LLM、LLM 增强 KG、双向协同三条路线的 roadmap，并给出细粒度分类与代表
matched_authors:
- 潘世瑞 (Griffith)
matched_affiliations:
- 🏆 IEEE Transactions on Knowledge and Data Engineering (2024 · 2999 cites)
highlights: 🌟 关注学者：潘世瑞 (Griffith) · 🏛️ 关注机构：🏆 IEEE Transactions on Knowledge and Data
  Engineering (2024 · 2999 cites)
---

# LLM与知识图谱的统一路线图：三条路径、分类学与RAG记忆系统的工程边界

> **核心摘要**：LLM 有语言泛化能力却缺少显式事实、可解释性与可更新知识，KG 有结构化准确知识却难构建、难理解文本、难处理未见事实，二者的互补是知识形态层面的结构性需求。本文不是提出新模型的实验论文，而是一份把“LLM+KG”统一为 KG 增强 LLM、LLM 增强 KG、双向协同三条路线的 roadmap，并给出细粒度分类与代表方法。论文没有报告统一基准上的准确率/F1 或消融数字；可核验的量化信息主要是元信息标注的 2999 次引用（2024）。我的判断是：它最大的价值是分类学与工程路线图，而非性能结论；对 RAG/记忆系统团队，最可直接落地的是推理期 KG 检索与提示融合，而不是一开始就做预训练注入。

## 论文信息

- 标题：Unifying Large Language Models and Knowledge Graphs: A Roadmap（统一大语言模型与知识图谱：一份路线图）
- 作者：Shirui Pan, Linhao Luo, Yufei Wang, Chen Chen, Jiapu Wang, Xindong Wu
- 机构：元信息标注为 “Affiliation: Yufei Wang, Chen Chen, Jiapu Wang, Xindong Wu, Fellow, IEEE”；其余作者机构未在给定元信息中完整列出
- 提交日期：2024-01-10
- 论文链接：https://arxiv.org/abs/2306.08302
- 代码/项目链接：未注明（正文未提供代码或项目主页）
- 研究方向：RAG 与记忆系统
- 特别标注：🌟 关注学者：潘世瑞 (Griffith) · 🏛️ 关注机构：🏆 IEEE Transactions on Knowledge and Data Engineering (2024 · 2999 cites)

## 一、核心问题与动机：互补性来自知识形态，而不是“外挂一个库”

这篇论文的出发点很明确：LLM 与 KG 的优缺点不是重叠的，而是错位的。LLM 把知识隐式地压缩在参数里，擅长语言理解、生成和泛化，但会遇到幻觉、知识不可追溯、黑箱、决策不果断，以及缺少领域知识和新知识等问题。KG 以三元组显式存储事实，准确、可解释、可演化、可领域定制，但天然不完整，缺少语言理解能力，难以表示未见事实，构建和维护成本高，传统 KG 方法还常常针对特定图或任务定制，泛化不足。

![图1：LLM与KG优缺点汇总](https://arxiv.org/html/2306.08302v3/figs/LLM_vs_KG.png)

图1把这种互补关系压缩成一张对照表：LLM 的强项是通用知识、语言处理和泛化，弱项是隐式知识、幻觉、不果断、黑箱与缺少领域/新知识；KG 的强项是结构化、准确、果断、可解释、领域知识与演化能力，弱项是不完整、缺少语言理解与未见事实。图中关键信息不是“谁更强”，而是两边的短板几乎正好对应另一边的长板。这也是论文标题中“unifying”的合法性来源。

论文原文将 KG 写作：

$$\mathcal{KG}=\{(h,r,t)\subseteq\mathcal{E}\times\mathcal{R}\times\mathcal{E}\}$$

其中 $\mathcal{E}$ 和 $\mathcal{R}$ 分别表示实体集与关系集。更直观的等价表述是：

$$\mathcal{KG}=\{(h,r,t)\mid h,t\in\mathcal{E},\ r\in\mathcal{R}\}$$

我的判断：这个动机在 2023—2024 年成立，今天仍然成立，但需要更克制的表述。KG 不是“事实正确性”的自动保证，图谱本身也会过期、冲突和不完整；LLM 也不是只会幻觉，它在开放域语言理解和长尾语义上仍然不可替代。真正的工程问题不是“LLM 还是 KG”，而是“在哪个环节让哪种知识形态承担哪类责任”。

## 二、核心方法拆解：三条路线如何把“互补”变成机制

论文的核心贡献是 Fig.6 给出的三条统一路线，以及 Fig.8 的细粒度分类。它们分别是：KG-enhanced LLMs、LLM-augmented KGs、Synergized LLMs + KGs。前两条是并行路线，分别增强 LLM 与 KG；第三条是双向协同的愿景框架。

### 2.1 KG-enhanced LLMs：把 KG 注入预训练、推理与解释

这一路线又分为三类。

第一类是 KG-enhanced LLM pre-training。论文把它归纳为三种机制：把 KG 融入训练目标、把 KG 融入模型输入、用 KG 做指令微调。训练目标层面的代表思路包括 ERNIE 的文本 token 与知识实体对齐目标、KEPLER 将 KG 嵌入目标与 masked language modeling 联合优化、GLM 按图结构分配实体掩码概率、WKLM 通过实体替换判别注入知识等。可把这类联合训练概括为示意性目标：

$$\mathcal{L}_{\text{joint}}=\mathcal{L}_{\text{LM}}+\lambda\mathcal{L}_{\text{KG}}$$

这里 $\mathcal{L}_{\text{KG}}$ 可能是实体预测、知识嵌入、文本—实体对齐或关系路径约束；$\lambda$ 控制语言建模与知识目标的相对权重。需要强调，这是对论文所述方法的概括性表达，不是论文给出的统一公式。输入层面的代表工作包括 ERNIE 3.0 直接拼接知识三元组、K-BERT 用可见矩阵限制句子 token 与知识 token 的交互、CoLAKE 构造统一词—知识图以缓解“Knowledge Noise”。指令微调层面则用 KG 事实与结构构造指令数据，让 LLM 学会理解图结构并执行 KG 相关任务，如 KP-PLM、OntoPrompt、ChatKBQA、RoG。

第二类是 KG-enhanced LLM inference。这是与 RAG 最接近的部分：在推理时检索 KG 中的相关事实或子图，再与输入文本融合，使 LLM 无需重训练即可访问最新知识。论文列出的代表方向包括 KGLM、REALM、RAG、EMAT 等检索增强知识融合，以及 Li 等人的 KG 线性化模板、Mindmap、ChatRule、CoK 等 KG prompting 方法。其一般形式可概括为：

$$p(y\mid x)\approx \sum_{g\in\mathcal{G}_{\text{ret}}(x)} w_g\,p(y\mid x,g)$$

其中 $g$ 是检索到的知识子图或三元组，$w_g$ 是融合权重。论文没有给出统一权重公式，但这条式子有助于理解：KG 在这里扮演的是外部显式记忆，LLM 是条件生成器。

![图4：情感分类提示示例，展示Instruction、Context与Input Text三要素](https://arxiv.org/html/2306.08302v3/prompt.svg)

图4虽是情感分类 prompt 示例，但说明了论文强调的 prompt 三要素：Instruction、Context、Input Text。对 KG-enhanced inference 来说，KG 子图通常就是通过模板线性化或图转文本后被放入 Context，成为 LLM 可读的外部知识。这也是 KG prompting 轻量、无需微调、工程上最容易起步的原因。

第三类是 KG-enhanced LLM interpretability。代表工作包括 LAMA、LPAQA、Autoprompt、MedLAMA、LLM-facteval 等用 KG 做 LLM probing，以及 KagNet、Interpret-lm、knowledge-neurons 等用 KG 分析 LLM 的知识与推理。这个方向的价值在于：KG 提供了可核验的事实锚点，使“模型是否知道某个事实”“模型为什么给出这个答案”有了外部参照。

我的判断：三条子路线中，推理期 KG 检索的工程成熟度最高，预训练注入的研究价值高但复现成本与收益不确定性大。对多数团队，先把 KG 做成 RAG 的检索源，比先改预训练目标更现实。

### 2.2 LLM-augmented KGs：让 LLM 反向补 KG 的短板

论文把 LLM 对 KG 的增强分为五类任务：KG embedding、KG completion、KG construction、KG-to-text generation、KG question answering。核心逻辑是：传统 KG 方法难以处理不完整图谱、难以利用丰富文本、难以泛化到未见实体；LLM 正好可以作为文本编码器、关系抽取器、事实生成器和自然语言接口。

具体而言，KG embedding 用 LLM 编码实体和关系的文本描述，丰富结构化表示；KG completion 用 LLM 编码文本或生成候选事实，补全缺失三元组；KG construction 用 LLM 做实体发现、共指消解和关系抽取；KG-to-text 把图事实转成自然语言；KGQA 则用 LLM 桥接自然语言问题与 KG 查询。论文列出的代表方法包括 KEPLER 等 KG embedding 工作、KG completion 中的 LLM 编码与生成方法、KG construction 中的关系抽取方法，以及 ChatKBQA、RoG 等 KGQA 方向。

我的判断：LLM-augmented KG 的潜力很大，但风险也最直接：LLM 生成的事实可能错，自动构建的 KG 可能把噪声固化进结构化记忆。工程上必须把“LLM 提议”和“KG 入库”分开，加入人工抽检、规则校验、置信度阈值和来源追溯，否则只是在把幻觉从文本层搬到图谱层。

### 2.3 Synergized LLMs + KGs：双向协同是愿景，不是现成答案

论文提出一个四层统一框架：Data 层分别处理文本与结构化数据，未来扩展到图像、音频、视频；Synergized Model 层让 LLM 与 KG 相互增强；Technique 层吸收双方技术；Application 层面向搜索引擎、推荐系统和 AI 助手。其核心不是“LLM 查 KG”，而是让 LLM 与 KG 在知识表示和推理上双向驱动：LLM 帮助 KG 构建、补全和自然语言化，KG 帮助 LLM 约束事实、提供可解释路径和结构化记忆。

我的判断：这是论文最有前瞻性、但工程成熟度最低的部分。它更像研究议程，而不是可直接复制的系统架构。论文没有给出统一评测，因此不能据此断言“双向协同优于单向增强”。对 RAG 与记忆系统团队，更稳妥的路径是先把单向 KG-RAG 做扎实，再考虑双向更新闭环。

## 三、关键实验与对比：一篇路线图综述的“结果”应该怎样读

需要先说明：本文是 roadmap/survey，不是提出新模型的实验论文。正文没有统一数据集上的准确率、F1 或正式消融表。因此下面表格整理的是论文给出的定性对比、分类对比与代表方法映射；“量化结果”一栏明确标注为无原创实验数字，避免把综述误读为基准论文。

表1：LLM 与 KG 的能力对照（依据论文 Fig.1 与 Appendix A 的定性总结）

| 维度 | LLM | KG | 论文中的含义 |
|---|---|---|---|
| 知识形态 | 隐式，存储在参数中 | 显式，存储为三元组 | LLM 难验证，KG 可追溯 |
| 事实准确性 | 易幻觉、知识不可靠 | 准确但可能不完整 | 互补而非替代 |
| 可解释性 | 黑箱，推理过程难验证 | 符号推理，结果可解释 | KG 可做事实锚点 |
| 领域与新知识 | 缺领域知识、更新慢 | 可领域定制、可持续演化 | KG 适合外部记忆 |
| 语言理解 | 强 | 弱 | LLM 是自然语言接口 |
| 构建与泛化 | 泛化强 | 构建难、任务定制多 | LLM 可辅助 KG 构建 |
| 决策性 | 概率模型，常不果断 | 结构化查询，较果断 | 高风险场景更需 KG |

表2：三条统一路线的对比（论文未报告统一量化实验）

| 框架 | 核心目标 | KG 的角色 | LLM 的角色 | 代表子方向 | 论文中的量化结果/消融 |
|---|---|---|---|---|---|
| KG-enhanced LLMs | 增强 LLM 的事实性、可解释性与知识更新 | 外部知识源、训练信号、解释锚点 | 被增强的语言模型 | 预训练注入、推理期检索、KG probing | 未报告统一基准数字 |
| LLM-augmented KGs | 增强 KG 的构建、补全、表示与问答 | 被增强的结构化知识 | 文本编码器、抽取器、生成器、接口 | KG embedding/completion/construction/graph-to-text/QA | 未报告统一基准数字 |
| Synergized LLMs + KGs | 双向增强，数据与知识共同驱动推理 | 与 LLM 对等的协同组件 | 与 KG 对等的协同组件 | 知识表示、双向推理、四层统一框架 | 未报告统一基准数字 |

表3：论文层面可提炼的定性“消融”与设计取舍（不是正式消融实验）

| 问题 | 论文中的证据/方法 | 工程含义 |
|---|---|---|
| 直接拼接三元组会引入 Knowledge Noise | K-BERT 用可见矩阵限制交互，CoLAKE 用统一词—知识图 | KG 注入不是越多越好，需控制 token 级交互范围 |
| 预训练注入偏热门实体，长尾不足 | DkLLM 处理长尾实体，Dict-BERT 用词典定义增强稀有词 | 领域 KG 要专门覆盖长尾与低频实体 |
| KG 不完整、难表示未见事实 | LLM-augmented KG completion/construction | LLM 可提议补全，但需校验后入库 |
| LLM 黑箱、事实难验证 | LAMA 等 probing，KagNet 等分析 | KG 应作为可审计的外部记忆，而非仅作训练材料 |
| 传统 KG 方法忽略文本、泛化弱 | LLM 作为文本编码器与自然语言接口 | 文本与结构必须联合建模，不能只做图嵌入 |

我的判断：这篇论文最值得读的不是“哪个方法 SOTA”，而是它把问题拆成了可比较的层次：预训练注入、推理检索、指令微调、KG 构建、双向协同。它没有提供统一实验，因此任何“KG 比 RAG 好多少”的结论都不能直接从本文推出。论文中可视为定性发现的核心是：知识噪声、长尾实体、KG 不完整和黑箱解释是四条长期约束，而不是一次性技巧能解决的问题。

## 四、局限性与工程启示：把 KG 当记忆层，而不是万能补丁

先看边界。第一，本文发表于 2024 年初，覆盖的是 ChatGPT/GPT-4 早期阶段的 LLM 与 KG 研究，之后的多模态大模型、长上下文、Agentic RAG 和更强工具调用能力会改变部分工程取舍。第二，论文是综述与路线图，没有统一评测协议，也没有报告消融，因此它适合用来建立分类框架，不适合用来做选型性能背书。第三，Synergized LLM+KG 和多模态 KG 仍处于早期，论文给出的是四层框架与研究议程，不是经过大规模验证的生产架构。第四，KG 的构建、维护、实体链接与冲突消解成本往往被低估；把 LLM 接入 KG 并不会自动解决图谱质量问题。

对 RAG 与记忆系统团队，论文的工程启示可以压成几条：

1. **先把 KG 当外部显式记忆层，而不是训练材料。** 在 RAG 架构中，KG 可以作为独立检索索引：查询先做实体链接与关系识别，再检索相关子图或三元组，经模板线性化后放入 prompt 的 Context。这样更新知识只需更新图谱，不必重训 LLM。
2. **控制知识噪声。** 论文中 K-BERT 与 CoLAKE 的讨论说明，直接拼接大量三元组会稀释文本语义。工程上应做子图裁剪、相关性排序、token 预算控制和可见范围限制，而不是把整张图塞进 prompt。
3. **让 LLM 做 KG 的“提议者”，不要做“最终裁决者”。** LLM 适合做关系抽取、候选补全、自然语言查询转图查询；但入库前应有规则校验、来源追溯、置信度阈值和人工抽检，避免把幻觉固化进记忆。
4. **评测要分层。** 至少分开评估事实正确性、答案可追溯性、知识更新成本、检索延迟和图谱覆盖率。只测端到端回答准确率，会掩盖检索噪声与图谱缺失。
5. **适用场景优先选高事实密度、强审计需求领域。** 医疗、法律、金融、企业知识库更适合 KG-RAG；开放闲聊、快速变化且缺乏结构化沉淀的场景，KG 的维护成本可能高于收益。

我的判断：这篇论文对“LLM+KG”的最大提醒不是“赶紧建图”，而是“把知识形态分工说清楚”。LLM 负责语言理解、泛化与交互，KG 负责显式事实、结构化约束与可解释记忆；两者之间需要检索、对齐、校验和更新闭环。谁把 KG 当万能补丁，谁就会在知识噪声、图谱维护和评测缺失上付出代价。
