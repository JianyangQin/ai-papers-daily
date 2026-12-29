---
paper_id: '20261229_2312.17617'
arxiv_id: '2312.17617'
title: 'Large language models for generative information extraction: a survey'
title_zh: '生成式信息抽取的路线图：LLM 如何统一 NER、RE 与 EE——兼评《Large language models for generative
  information extraction: a survey》'
topic: LLM 架构与训练
date: '2026-12-29'
source_type: auto
submitted_by: ''
summary_short: 传统 IE 以判别式、单任务模型为主，面临任务碎片化、标注成本高、复杂 schema 与低资源泛化差等结构性软肋。该综述以“IE 子任务
  × LLM 适配技术”两套分类梳理生成式 IE，覆盖 NER/RE/EE、自然语言与代码两类统一框架，以及数据增强、提示设计、零样本/少样本与 SFT 等路线。汇总比较显示
  SFT/
matched_authors:
- 张超 (清华)
- 陈卫 (微软亚研)
matched_affiliations:
- 🏆 Frontiers of Computer Science (2024 · 862 cites)
highlights: 🌟 关注学者：张超 (清华)、陈卫 (微软亚研) · 🏛️ 关注机构：🏆 Frontiers of Computer Science (2024
  · 862 cites)
---

# 生成式信息抽取的路线图：LLM 如何统一 NER、RE 与 EE——兼评《Large language models for generative information extraction: a survey》

> **核心摘要**：传统 IE 以判别式、单任务模型为主，面临任务碎片化、标注成本高、复杂 schema 与低资源泛化差等结构性软肋。该综述以“IE 子任务 × LLM 适配技术”两套分类梳理生成式 IE，覆盖 NER/RE/EE、自然语言与代码两类统一框架，以及数据增强、提示设计、零样本/少样本与 SFT 等路线。汇总比较显示 SFT/数据增强在多数基准上仍领先，但统一生成模型在严格 RE 和事件论元分类上展现潜力（如 InstructUIE 在 ACE05 事件论元分类达 72.94%）；我的判断是：统一生成范式方向明确，但低资源、跨域稳定性和结构化输出约束仍是落地瓶颈，综述的更大价值在于分类框架与对比视角，而非给出新 SOTA。

## 论文信息

- **标题**：Large language models for generative information extraction: a survey
- **作者**：Derong Xu, Wei Chen, Wenjun Peng, Chao Zhang, Tong Xu, Xiangyu Zhao, Xian Wu, Yefeng Zheng, Yan Wang, Enhong Chen
- **机构**：见论文原文
- **提交日期**：2024-11-11
- **论文链接**：https://arxiv.org/abs/2312.17617
- **代码/项目链接**：未注明；论文摘要称维护公开 GitHub 仓库 LLM4IE
- **研究方向**：LLM 架构与训练
- **特别标注**：🌟 关注学者：张超 (清华)、陈卫 (微软亚研) · 🏛️ 关注机构：🏆 Frontiers of Computer Science (2024 · 862 cites)

## 一、核心问题与动机：判别式 IE 的结构性软肋

信息抽取的目标是把非结构化文本转成结构化知识，典型任务包括命名实体识别（NER）、关系抽取（RE）和事件抽取（EE）。论文指出，传统判别式 IE 的核心问题不是“模型不够大”，而是**任务形态与模型组织方式天然碎片化**：NER 需要识别 span 与类型，RE 需要判定实体对关系或生成三元组，EE 需要识别触发词与论元角色；不同任务、不同 schema、不同领域往往需要独立模型和独立标注语料。判别式模型通常最大化三元组或标签序列的似然，例如：

$$p_{cls}(t\mid x)=\prod_{(s,r,o)\in t_j}p((s,r,o)\mid x_j)$$

序列标注路线则对每个位置使用 BIESO 标签体系，学习隐藏向量到标签序列的条件概率。这类方法在闭域、充足标注下有效，但带来了三类结构性成本：一是任务越多、模型越多，训练与维护成本线性上升；二是 schema 变化和跨域迁移需要重新标注与训练；三是自然语言输出与结构化形式之间存在错配，LLM 还可能产生幻觉、上下文依赖和知识更新困难等问题。

生成式 IE 的出发点，是把“从文本中判别结构”改成“让模型自回归生成结构”。给定输入文本 $\mathcal{X}=[x_1,\dots,x_n]$、提示 $\mathcal{P}$ 和目标抽取序列 $\mathcal{Y}=[y_1,\dots,y_m]$，训练目标为：

$$p_\theta(\mathcal{Y}\mid \mathcal{X},\mathcal{P})=\prod_{i=1}^{m}p_\theta(y_i\mid \mathcal{X},\mathcal{P},y_{<i})$$

其中 $\theta$ 可以是冻结的 LLM 参数，也可以是微调后的参数。这样，同一套生成接口可以承载 NER、RE、EE，甚至通过统一 schema 学习任务间依赖。论文的价值在于把这个快速膨胀的方向系统化：既按 IE 子任务分类，也按 LLM 适配技术分类，并专门讨论统一 IE 框架与低资源学习。

![LLM 生成式信息抽取研究版图](https://arxiv.org/html/2312.17617v3/FCS-240555-fig1.png)

图 1 给出了全文的研究版图：LLM 已被广泛用于生成式 IE，相关研究既包括面向单一子任务的技术与专用框架，也包括能同时处理多个子任务的统一框架。换句话说，论文试图回答的不是“某个模型是否刷榜”，而是“生成式 IE 已经形成了哪些技术路线、它们各自适合什么场景”。

## 二、核心方法拆解：从子任务生成到统一 IE

论文首先把三类核心 IE 任务统一到生成式框架下：

- **NER**：包括实体识别（找 span）与实体类型判定。
- **RE**：论文区分关系分类（给定两个实体判关系）、关系三元组（同时抽头尾实体与关系）和严格关系抽取（关系类型、实体 span 与实体类型都要正确）。
- **EE**：包括事件检测/触发词抽取与事件论元抽取。

在方法层面，论文把 LLM 适配 IE 的技术归纳为数据增强、提示设计、零样本学习、约束解码、少样本学习和监督微调等路线。其机制差异可以概括为：

1. **数据增强（DA）**：用 LLM 生成或改写训练数据，论文进一步分为直接数据标注、知识检索、逆向生成、合成微调数据集四类。核心不是“多造数据”，而是用 LLM 补足低资源场景下的标签与上下文多样性。
2. **提示设计**：不改模型参数，通过 QA 化、思维链（CoT）和自校验/自改进来诱导结构化输出。例如把 RE 改写成多项选择 QA，或让模型先抽 span 再判类型。
3. **零样本与少样本**：冻结 LLM，依靠指令、in-context examples 或检索式示例完成抽取；优点是部署快，缺点是稳定性与格式遵循能力有限。
4. **约束解码**：在生成时施加 schema、语法或格式约束，降低“生成得通顺但结构不对”的风险。
5. **监督微调（SFT）**：用标注 IE 数据继续训练 LLM，通常能显著缩小与任务专用模型的差距，也是当前统一 IE 模型的主流做法。

统一 IE 是综述的重点。论文把统一框架分成两条路线：**NL-LLMs** 与 **Code-LLMs**。前者用自然语言 schema 和指令把多任务统一成 text-to-structure 生成，例如 UIE、InstructUIE、ChatIE；后者用 Python 类等代码结构定义 schema，让模型生成可执行或可解析的抽取代码，例如 Code4UIE、CodeKGC、GoLLIE。

![NL-LLMs 与 Code-LLMs 的统一 IE 提示对比](https://arxiv.org/html/2312.17617v3/FCS-240555-fig4.png)

图 4 直观展示了两类统一 IE 的差异：NL-LLMs 的提示更接近自然语言指令，设计门槛低、可读性强，但输出可能不符合结构化语法；Code-LLMs 用代码 schema 精确表达结构，适合复杂结构预测，但 Python 类定义会占用大量上下文，压缩可放入的样本数量。论文的判断是：NL 路线更易设计，Code 路线更利于结构约束，二者不是简单替代关系。

![LLM 数据增强方法对比](https://arxiv.org/html/2312.17617v3/FCS-240555-fig5.png)

图 5 对比了数据增强方法。结合正文，可将 LLM 数据增强理解为四条路径：让 LLM 直接标注结构数据、从 LLM 检索相关知识、把结构反向生成自然文本、以及生成用于指令微调的合成数据集。它们分别对应“补标签”“补知识”“补文本多样性”和“补指令数据”的不同目标。

## 三、关键实验与对比：SFT 仍强，统一生成在复杂任务上有潜力

需要强调的是，以下数字均来自论文表 1—4 对原始论文结果的汇总，并非在同一实验条件下重新复现；因此更适合看趋势，不宜当作严格横评。表中 `†` 表示判别式模型，`√` 表示统一 IE 模型，指标为 Micro-F1（%）。

### NER 代表性结果

| 模型 | 技术/范式 | 统一 | Backbone | ACE04 | ACE05 | CoNLL03 | OntoNotes 5 | GENIA |
|---|---|---|---:|---|---:|---:|---:|---:|---:|
| GPT-NER | ICL | — | Text-davinci-003 | 74.20 | 73.59 | 90.91 | 82.20 | 64.42 |
| Yan et al. | SFT | — | BART-large | 86.84 | 84.74 | 93.24 | 90.38 | 79.23 |
| EnTDA | DA | — | T5-base | 88.21 | 87.56 | 93.88 | 91.34 | 82.25 |
| YAYI-UIE | SFT | √ | Baichuan2-13B | — | 81.78 | 96.77 | 87.04 | 75.21 |
| KnowCoder | SFT | √ | LLaMA2-7B | 86.20 | 86.10 | 95.10 | 88.20 | 76.70 |
| USM† | SFT | √ | RoBERTa-large | 87.62 | 87.14 | 93.16 | — | — |
| RexUIE† | SFT | √ | DeBERTa-v3-large | 87.25 | 87.23 | 93.67 | — | — |

论文从 NER 汇总中给出几个重要观察：第一，少样本/零样本与 SFT、数据增强之间仍有明显差距；第二，ICL 范式内部方法差异很大，GPT-NER 在多个数据集上相对其他 ICL 方法有明显优势，例如 CoNLL03 达 90.91；第三，SFT 之后不同骨干模型的参数规模可差数百倍，但性能差距反而较小；第四，统一模型跨数据集方差明显，YAYI-UIE 在 CoNLL03 达 96.77，却在 GENIA 降至 75.21，KnowCoder 也从 CoNLL03 的 95.10 降至 GENIA 的 76.70，论文推测这与训练数据多来自新闻/社交媒体、而 GENIA 属生物医学领域有关；第五，EnTDA 在五个数据集上表现稳定，CoNLL03 达 93.88、GENIA 达 82.25，说明数据增强对特定任务鲁棒性有实际价值。

### 严格 RE 与 EE 代表性结果

| 任务/模型 | 技术/范式 | 统一 | Backbone | 关键指标 |
|---|---|---|---:|---|
| Code4UIE（RE Strict） | ICL | √ | Text-davinci-002 | NYT 54.40；ADE 58.60；CoNLL04 54.40 |
| REBEL（RE Strict） | SFT | — | BART-large | NYT 91.96；ADE 82.21；CoNLL04 75.35 |
| InstructUIE（RE Strict） | SFT | √ | Flan-T5-11B | NYT 90.47；ADE 82.31；CoNLL04 78.48；SciERC 45.15 |
| KnowCoder（RE Strict） | SFT | √ | LLaMA2-7B | NYT 93.70；ACE05 64.50；ADE 84.80；CoNLL04 73.30 |
| RexUIE†（RE Strict） | SFT | √ | DeBERTa-v3-large | ACE05 64.87；CoNLL04 78.39；SciERC 38.37 |
| Code4Struct（EE） | ICL | — | Code-davinci-002 | Arg-I 62.10；Arg-C 58.50 |
| Code4UIE（EE） | ICL | √ | GPT-3.5-turbo-16k | Trg-C 37.40；Arg-C 21.30 |
| InstructUIE（EE） | SFT | √ | Flan-T5-11B | Trg-C 77.13；Arg-C 72.94 |
| KnowCoder（EE） | SFT | √ | LLaMA2-7B | Trg-C 74.20；Arg-C 70.30 |
| GoLLIE（EE） | SFT | √ | Code-LLaMA-34B | Trg-C 71.90；Arg-C 68.60 |
| USM†（EE） | SFT | √ | RoBERTa-large | Trg-C 72.41；Arg-C 55.83 |
| RexUIE†（EE） | SFT | √ | DeBERTa-v3-large | Trg-C 75.17；Arg-C 59.15 |

这些结果支持论文的核心经验判断：在严格 RE 上，统一 SFT 模型通常比只做单任务的模型更有竞争力，原因可能是多任务训练学到了任务间依赖；在 EE 上，生成式方法在论元分类（Arg-C）上相对判别式模型优势明显，例如 InstructUIE 的 72.94 对比 USM 的 55.83、RexUIE 的 59.15。但另一方面，零样本/ICL 的 EE 结果仍低，Code4UIE 的 Arg-C 仅 21.30，说明“统一生成”并不自动等于低资源可用。

论文没有做统一控制变量的消融，而是从跨论文汇总中提炼经验发现：ICL 方法间波动大；SFT 跨域方差显著；统一模型需要同时拟合多任务，可能放大领域分布差异；Code-LLMs 的结构表达能力更强但上下文成本更高；NL-LLMs 更易写提示但输出格式约束较弱。

## 四、局限性与工程启示：别把综述表格当排行榜

这篇综述的贡献是分类、对照和问题清单，而不是提出一个新模型。因此阅读时必须注意实验条件边界：表 1—4 汇总的是不同论文的原始结果，数据集版本、backbone、prompt、微调策略、评测脚本并不完全一致；统一模型与任务专用模型的参数量也可能相差数百倍。把这些数字直接当作“谁更强”的排行榜，会高估某些方法、低估复现成本。

论文也明确暴露了生成式 IE 的几类硬约束：自然语言输出与结构化形式之间存在错配；LLM 幻觉会污染实体、关系和事件论元；长上下文与 schema 定义会挤占示例空间；跨域分布差异会显著拉低统一模型在生物医学等垂直领域的表现；零样本/少样本与 SFT 之间仍有明显性能鸿沟；此外还有算力成本和内部知识更新困难。Code-LLMs 用代码 schema 换来了结构精度，但 Python 类定义会让 prompt 变长，限制可放入的上下文样本量；NL-LLMs 提示简洁，却更容易生成“看起来合理但格式不对”的结果。

对工程团队，比较可取的借鉴是：

- **先建统一 schema 与评测矩阵，再选模型**：不要只追单个数据集 SOTA，应同时看跨域、跨 schema、跨任务方差。
- **低资源场景优先考虑数据增强 + ICL/QA/CoT 组合**：但要配验证器或自校验，不能把 LLM 生成标签直接当真值。
- **结构化要求高的任务可评估 Code-LLMs 或约束解码**：代价是提示长度和工程复杂度上升。
- **跨域落地必须做领域适配**：GENIA 上的性能落差说明“通用统一模型”并不天然等于“垂直领域可用”。
- **把 SFT 当作当前稳定基线**：论文汇总显示 SFT/DA 仍是多数基准的强基线，统一模型要在多任务依赖和跨域鲁棒性上证明自己，而不是只证明“一个模型能跑多个任务”。

总体判断：这篇综述把生成式 IE 的研究地图画得比较清楚，尤其适合作为团队选型和技术调研的入口；但它也提醒我们，生成式统一 IE 仍处在“范式有前景、工程未收敛”的阶段。真正值得关注的不是再刷一个统一框架，而是低资源稳定性、结构化约束、跨域迁移和可验证性。
