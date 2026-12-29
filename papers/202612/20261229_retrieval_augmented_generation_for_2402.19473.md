---
paper_id: '20261229_2402.19473'
arxiv_id: '2402.19473'
title: 'Retrieval-Augmented Generation for AI-Generated Content: A Survey'
title_zh: 从检索到生成：一篇把 RAG 拆成基础范式、增强手段与多模态应用的系统综述
topic: RAG 与记忆系统
date: '2026-12-29'
source_type: auto
submitted_by: ''
summary_short: 'AIGC 的痛点是知识过期、长尾覆盖不足、隐私泄露与训练/推理成本高；RAG 用可更新的非参数记忆检索相关对象，再按查询输入、隐表示、logits
  或推测式替代四类方式增强生成。本文是一篇系统综述，重点不是报告新实验的量化提升——本解读所见正文未给出自建实验/消融数字，唯一可核验的量化信息是元信息特别标注的
  1097 '
matched_authors:
- 崔斌 (北大)
- 张文涛 (北大)
matched_affiliations:
- 🏆 Data Science and Engineering (2026 · 1097 cites)
highlights: 🌟 关注学者：崔斌 (北大)、张文涛 (北大) · 🏛️ 关注机构：🏆 Data Science and Engineering (2026
  · 1097 cites)
---

# 从检索到生成：一篇把 RAG 拆成基础范式、增强手段与多模态应用的系统综述

> **核心摘要**：AIGC 的痛点是知识过期、长尾覆盖不足、隐私泄露与训练/推理成本高；RAG 用可更新的非参数记忆检索相关对象，再按查询输入、隐表示、logits 或推测式替代四类方式增强生成。本文是一篇系统综述，重点不是报告新实验的量化提升——本解读所见正文未给出自建实验/消融数字，唯一可核验的量化信息是元信息特别标注的 1097 cites（截至标注）。我的判断：它最有价值的是把 RAG 从“文本 prompt 拼接”还原成跨模态的架构选型框架；工程落地仍须自建基准，不能拿综述当性能结论。

## 论文信息

- **标题**：Retrieval-Augmented Generation for AI-Generated Content: A Survey
- **作者**：Penghao Zhao, Hailin Zhang, Qinhan Yu, Zhengren Wang, Yunteng Geng, Fangcheng Fu, Ling Yang, Wentao Zhang, Jie Jiang, Bin Cui
- **机构**：元信息未给出完整机构名；Affiliation 行仅列作者 Fangcheng Fu†、Ling Yang、Wentao Zhang†、Jie Jiang、Bin Cui†。特别标注关注北大崔斌、张文涛。
- **提交日期**：2026-01-02（按元信息）
- **论文链接**：https://arxiv.org/abs/2402.19473
- **代码/项目链接**：https://github.com/PKU-DAIR/RAG-Survey（论文摘要给出）
- **研究方向**：RAG 与记忆系统
- **特别标注**：🌟 关注学者：崔斌（北大）、张文涛（北大） · 🏛️ 关注机构：🏆 Data Science and Engineering（2026 · 1097 cites）

## 一、核心问题与动机：纯生成模型的“参数记忆”有结构性软肋

这篇综述的出发点不是“RAG 如何再涨点”，而是 AIGC 的四个硬问题：**知识更新、长尾数据、数据泄露、训练与推理成本**。纯生成模型把知识压进参数，训练完成后知识就相对固化；要更新知识，往往意味着再训练、再微调或依赖昂贵上下文。长尾知识在参数中覆盖不足，私有数据进入训练又会带来泄露风险。RAG 的解法是把一部分知识放到可检索的外部数据源中，形成“非参数记忆”：它容易更新、能容纳长尾、可编码机密数据，并有机会降低模型规模、缓解长上下文压力，甚至省掉某些生成步骤。

但现有综述有一个明显缺口：多数工作把 RAG 等同于“文本 LLM + query 拼接检索结果”，只讨论 query-based RAG 的增强技巧，忽略隐表示、logits、推测式等其他增强位置，也忽略代码、音频、图像、视频、3D、知识与 AI for Science 等多模态应用。本文的动机就是把这些碎片统一到同一套抽象下：**检索器如何增强生成器**。

![图 1：通用 RAG 架构。用户查询可跨模态，同时作为检索器与生成器的输入；检索器从数据源提取相关信息，生成器与检索结果交互并输出多种模态内容。](https://arxiv.org/html/2402.19473v6/RAG_overview.png)

图 1 的关键信息是：RAG 不是“文本检索 + 文本生成”的单线管道，而是一个**双模块、多模态交互系统**。查询同时影响检索与生成，检索结果也不是只能拼进 prompt，而是可以在生成过程的不同位置介入。这为后文的四类 foundation 分类埋下伏笔。

## 二、核心方法拆解：四类 RAG 基础范式与五类增强层

### 2.1 通用形式化

设数据源为键值集合：

$$
D=\{(k_i,v_i)\}_{i=1}^{N}
$$

给定查询 $q$，检索器用相似度函数 $s(q,k_i)$ 返回 top-$k$ 对象：

$$
R_q=\operatorname{TopK}_{i}\, s(q,k_i),\qquad V_q=\{v_i\mid (k_i,v_i)\in R_q\}
$$

生成器 $G_\theta$ 接收查询与检索值的某种增强形式 $A(q,V_q)$，输出 $y$：

$$
y=G_\theta\big(A(q,V_q)\big)
$$

为便于理解，下面公式是综述分类的抽象示意，不是论文原文逐字公式。RAG 四类 foundation 的本质区别，就是 $A$ 作用在生成器的**输入、隐表示、输出 logits，还是替代部分生成步骤**。

### 2.2 检索器与生成器

检索器部分，论文按相似度函数分为三类：

- **稀疏检索**：以 TF-IDF、query likelihood、BM25 等词项匹配为核心，通常配倒排索引，适合大规模文档检索。
- **稠密检索**：把查询与键编码为稠密向量，用余弦、内积或 L2 距离计算相似度，配合 ANN 索引；训练常用对比学习与 hard negative。DPR 是文本中的代表。
- **其他检索**：编辑距离、代码 AST 距离、知识图谱 $k$-hop 邻居搜索、NER 等。

生成器部分，论文列出 Transformer、LSTM、扩散模型、GAN 四类常见生成器，对应文本、图像、视频、音频等不同模态。这里的关键判断是：**RAG 的“增强位置”比“生成器类型”更决定系统改造成本**。

### 2.3 四类 RAG Foundations

![图 3：RAG foundations 分类树。论文按检索器如何增强生成器，将基础范式分为 query-based、latent representation-based、logit-based 与 speculative RAG。](https://arxiv.org/html/2402.19473v6/RAG_Foundations.svg)

图 3 展示了论文的核心分类学。它比“RAG = 检索后拼 prompt”更完整：

1. **Query-based RAG**：检索结果与原始查询合并，送入生成器输入阶段。抽象为：

$$
y=G_\theta\big([q;\operatorname{concat}(V_q)]\big)
$$

代表工作包括 REALM、Lewis 等人的 DPR+BART、SELF-RAG、REPLUG、In-Context RALM。优点是模块化、对黑盒 LLM API 友好；代价是依赖 prompt 设计与上下文长度，检索噪声会直接污染输入。

2. **Latent representation-based RAG**：检索对象以隐表示进入生成器，典型是 FiD 与 RETRO。可抽象为：

$$
h=\operatorname{Fuse}_\phi\big(E_q(q),\{E_r(v_i)\}\big),\qquad y=G_\theta(h)
$$

FiD 用独立编码器处理每个检索段落再融合解码；RETRO 用 Chunked Cross-Attention 把检索内容与子查询 token 结合。优点是融合更细粒度，适合多模态；代价是需要额外训练对齐隐空间。

3. **Logit-based RAG**：在解码阶段融合检索带来的概率或 logits。典型是 kNN-LM 及其变体 TRIME、NPM，也有代码与图像 caption 应用。抽象为：

$$
p(y_t\mid y_{<t})=\lambda p_G(y_t\mid y_{<t},q)+(1-\lambda)p_R(y_t\mid y_{<t},V_q)
$$

它适合序列生成，能利用历史相似前缀控制输出；代价是要维护检索库、设计概率融合，并改造解码流程。

4. **Speculative RAG**：用检索替代部分纯生成，以省资源、降延迟。REST 用检索替代 speculative decoding 中的小模型草稿；GPTCache 做语义缓存；COG 把生成拆成 copy-and-paste 式的检索操作。它主要适用于顺序数据，核心变量是检索命中率与验证成本。

### 2.4 五类 RAG Enhancements

![图 4：RAG enhancements 分类树。论文按增强目标分为输入、检索器、生成器、结果与整个 pipeline 五类。](https://arxiv.org/html/2402.19473v6/RAG_Enhancements.svg)

图 4 的工程含义很直接：RAG 不是一个“检索器 + 生成器”就结束的黑盒，而是一条可逐层优化的流水线。论文重点展开了输入增强与检索器增强：

- **输入增强**：查询变换，如 Query2doc、HyDE 生成伪文档，TOC、RQ-RAG 做子查询分解；数据增强，如 Make-An-Audio 补音频描述、LESS 做数据选择、ReACC 做代码数据增强、Telco-RAG 做领域词表路由。
- **检索器增强**：递归检索（ReACT、RATP）、chunk 优化（LlamaIndex 的 small-to-big、RAPTOR 多级树、Prompt-RAG 目录）、检索器微调（REPLUG、APICoder、EDITSUM、SYNCHROMESH）、混合检索（RAP-Gen、BlendedRAG、CRAG）、重排（Re2G、AceCoder、UDAPDR、LLM-R）、检索结果变换（FILCO 去噪、FiD-Light 压缩、RRR 重构）。

论文还列出生成器、结果与整个 pipeline 的增强类目，但本解读所见正文片段未展开其具体方法，因此不在此补写。

## 三、关键实验与对比：这是一篇综述，不是实验论文

必须先把边界说清楚：**本解读所见正文没有自建实验、没有消融表、没有统一 benchmark 分数**。论文目录确实规划了 benchmarks 章节，但所给正文片段未展开具体结果。因此，任何“某方法提升多少点”的数字都不应从这里编造。下面两张表只做两件事：整理论文给出的定性对比，以及审计“哪些量化证据存在”。

### 表 1：四类 RAG foundation 的综述对比

| 范式 | 检索结果进入生成器的方式 | 论文代表工作 | 主要优点 | 主要代价/边界 |
|---|---|---|---|---|
| Query-based | 与查询拼接，进入输入/prompt | REALM、Lewis et al.、SELF-RAG、REPLUG、In-Context RALM | 模块化、兼容黑盒 LLM API、部署快 | 依赖 prompt 设计；上下文长度受限；检索噪声直接进入输入 |
| Latent representation-based | 以隐表示融合，进入编码器/解码器 | FiD、RETRO、CCA、ReMoDiffuse、Re-AudioLDM | 融合细粒度、跨模态适配性强 | 需额外训练对齐隐空间，改造成本高 |
| Logit-based | 解码时融合概率/logits | kNN-LM、TRIME、NPM、EDITSUM、MA | 适合序列生成，可利用相似前缀与长尾 | 需维护检索库、改造解码与概率融合 |
| Speculative RAG | 用检索替代部分生成或缓存结果 | REST、GPTCache、COG、Cao et al. | 省资源、降延迟、可解耦检索与生成 | 依赖检索命中率与验证机制；主要适用于顺序数据 |

### 表 2：量化结果与消融证据审计

| 证据项 | 论文/所给正文状态 | 可解读结论 |
|---|---|---|
| 自建实验与统一对比 | 所给正文未包含实验章节与统一分数 | 不能把本文当作性能排行榜 |
| 消融实验 | 未报告消融表 | 不能声称哪类 enhancement 贡献最大 |
| Benchmark 章节 | 目录列有 Section V benchmarks，但所给正文未展开具体结果 | 需回原文完整版核对具体 benchmark |
| 可核验量化信息 | 特别标注：Data Science and Engineering（2026 · 1097 cites） | 这是元数据引用量，不是方法性能提升 |
| 综述归纳 | 四类 foundation、五类 enhancement、多模态应用版图 | 定性框架价值明确，量化证据需另补 |

因此，这篇论文的“关键对比”不是实验对比，而是**分类学对比**：它把 query-based RAG 之外的 latent、logit、speculative 三条路线摆到同一张桌子上。对工程团队而言，这比再多一个“某数据集 +2.1 分”的结论更有长期价值，但也更容易被误读成“RAG 已经有统一最优解”。

## 四、局限性与工程启示：分类学很值钱，但不能替你做评测

### 4.1 实验条件与适用边界

这篇综述的局限首先来自“综述体裁”本身：它没有统一实验设置，跨模态 benchmark 不统一，不同检索器与生成器的组合差异很大。论文讨论的“降低训练与推理成本”是机制性判断，不是本文实测的成本曲线。Query-based RAG 适合快速接入黑盒 LLM，但上下文长度、prompt 敏感性和检索噪声会限制上限；latent RAG 融合更深，却需要训练对齐；logit RAG 适合序列生成，却要改造解码与维护检索库；speculative RAG 能省资源，但高度依赖命中率与验证策略。

### 4.2 工程上值得借鉴的落地顺序

第一，先确定**增强位置**，再选组件。若团队用 API 黑盒模型，query-based 是低摩擦起点；若追求细粒度融合且能训练，latent 路线值得评估；若任务强序列生成且历史前缀可复用，logit 路线可做增量；若延迟和成本是主矛盾，speculative/cache 路线优先做命中率实验。

第二，优先做**输入与检索器增强**，因为它们对幻觉和上下文污染最直接。查询改写、子查询分解、chunk small-to-big、混合检索、rerank、检索结果去噪，通常比直接换更大生成器更可控。第三，必须自建评测：检索命中率、上下文 token 成本、端到端延迟、事实一致性、拒答率、隐私泄露风险，都要单独监控。综述能给你架构地图，不能给你上线阈值。

### 4.3 独立判断

这篇综述的真正贡献是**把 RAG 从“文本 prompt 工程”提升为“跨模态增强架构”**：四类 foundation 解释了检索结果可以在哪里介入，五类 enhancement 解释了流水线可以在哪里优化。它的风险也在这里——分类越完整，越容易被当成“万能路线图”。我的判断是：它适合作为团队做 RAG 架构选型与术语对齐的第一份材料，但不适合作为性能结论来源；落地前必须补自己的 benchmark、消融与成本核算。若只记住一句话：**RAG 的竞争力不在“有没有检索”，而在“检索结果以什么形态、在什么位置、以什么成本进入生成过程”。**
