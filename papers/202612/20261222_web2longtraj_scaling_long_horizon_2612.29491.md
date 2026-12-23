---
paper_id: '20261222_2612.29491'
arxiv_id: '2612.29491'
title: 'Web2LongTraj: Scaling Long-Horizon Agent Trajectories from Natural Web Corpora
  for Mid-Training'
title_zh: 从网页记录到 227K 长程 Agent 轨迹：Web2LongTraj 的语料优先路线深度解读
topic: Agent 与工具调用
date: '2026-12-22'
source_type: auto
submitted_by: ''
summary_short: 训练长程 Agent 的主流做法是“先造可执行环境，再合成轨迹”，但环境建设成本高、覆盖域受设计边界限制。Web2LongTraj 反向从自然
  Web 语料中挖掘带动作—结果证据的记录，重建并审计为 ReAct 短轨迹，再用 AnchorStretch 拉开早先前提与后续依赖的距离、用 ArtifactStitch
  按
---

# 从网页记录到 227K 长程 Agent 轨迹：Web2LongTraj 的语料优先路线深度解读

> **核心摘要**：训练长程 Agent 的主流做法是“先造可执行环境，再合成轨迹”，但环境建设成本高、覆盖域受设计边界限制。Web2LongTraj 反向从自然 Web 语料中挖掘带动作—结果证据的记录，重建并审计为 ReAct 短轨迹，再用 AnchorStretch 拉开早先前提与后续依赖的距离、用 ArtifactStitch 按共享 artifact 图拼接多任务会话，把 1.90B audited SeedTraj tokens 扩展为 10.6B 长程轨迹 tokens。Olmo-3-7B 在固定 60B token 预算下，八项 agent/code 基准平均提升 **+4.7**（Instruct SFT）和 **+9.9**（Think SFT），Olmo-3-32B 上也提升 **+3.4 / +5.8**。我的判断：这是一条工程性价比很高、可审计的“语料优先”路线，适合把 agent 能力前置到 mid-training；但它不是环境合成的替代品，长程多样性和依赖真实性仍受源语料与 LLM 审核器质量约束。

## 论文信息

- 标题：Web2LongTraj: Scaling Long-Horizon Agent Trajectories from Natural Web Corpora for Mid-Training
- 作者：Weize Liu, Yunhao Wang, Zongxia Li, Chen Qian, Chengcheng Xu, Jiangtao Guan, Feng Zhang
- 机构：见论文原文（元信息未列出具体机构）
- 提交日期：2026-12-22
- 论文链接：https://arxiv.org/abs/2612.29491
- 代码/项目链接：https://attention-is-all-i-need.github.io/Web2LongTraj/
- 研究方向：Agent 与工具调用

## 一、核心问题与动机

论文瞄准的是长程 Agent 训练中的数据供给问题。现有常见范式是构造可执行环境，在环境中合成轨迹。这条路线监督信号可控，但结构性软肋也很明显：

1. **成本高**：每个新领域往往需要定制工具、环境设计、验证流水线，工程与算力开销都大。
2. **覆盖受环境边界限制**：环境设计到什么范围，模型就只能观察到什么范围的任务、失败模式和交互模式。
3. **长程结构不足**：很多合成轨迹能覆盖单步工具调用，却不一定覆盖“做完一大段无关工作后回到早先前提”或“同一会话中连续处理多个相关任务”的真实长程行为。

论文的观察是：大量自然 Web 记录其实已经隐含了 Agent 交互结构。论坛讨论、issue thread、notebook、执行日志中，经常出现用户提出问题、执行动作、观察输出、迭代修正的完整过程。缺的不是“过程内容”，而是显式的 Agent 形式。

因此，Web2LongTraj 的核心命题是：**能否不新建环境，直接从自然 Web 语料中重建 source-grounded 的短轨迹，再通过可控扩展算子把它们拉成长程监督？** 论文把“变长”拆成两个轴：

- **依赖距离变长**：早先前提与后续依赖之间插入大量主题相近的完整轨迹，迫使模型跨越干扰恢复早先信息；
- **多任务会话变长**：把共享文件、工具和工作环境的多个相关任务拼成一个 session，迫使模型识别任务边界、复用共享上下文，同时避免已完成任务的假设污染新请求。

这比简单“把网页文本拼长”更有针对性。论文的贡献也集中在三点：语料优先的轨迹构建流水线、AnchorStretch 与 ArtifactStitch 两个扩展算子、以及固定预算下的系统消融。

## 二、从 Web 记录到 SeedTraj：三道门先保证“像 Agent 轨迹”

![Figure 1: Overview of Web2LongTraj. Web records are reconstructed into audited short trajectories; AnchorStretch separat…](https://arxiv.org/html/2612.29491v1/fig01_integrated_pipeline_v24.svg)


论文把一条 Agent 轨迹形式化表示为：

$$
\tau=(u,r_1,a_1,o_1,\ldots,r_T,a_T,o_T,y)
$$

其中 $u$ 是用户请求，$r_t$ 是推理，$a_t$ 是动作，$o_t$ 是观察，$y$ 是最终回复。Stage 1 的目标是从 Web 语料中筛出并重建短轨迹，形成可审计的 SeedTraj。

### Gate 1：这条记录值不值得编译？

论文没有直接用“知识质量”筛数据，而是定义 Agentic Readiness Score（ARS）。一个评分器在六个维度上给记录打分：程序性、可执行性、可观察性、决策密度、轨迹可转换性、知识质量。最终分数不是简单加权，而是带结构上限：

$$
\mathrm{ARS}(d)=\min\bigl\{A(\mathbf{s}(d)),\;C(d)\bigr\}
$$

其中 $A(\mathbf{s}(d))$ 是六维分数所支持的水平，$C(d)\in\{1,2,3,5\}$ 是 rubric 硬门控施加的结构上限。这个设计的含义很关键：**其他维度再高，也不能补偿结构缺陷**。例如文本知识性很强但没有动作—结果证据，就不应被当成 Agent 轨迹。

论文报告，$\mathrm{ARS}\geq 4$ 的记录占 317.4M 条记录的 **2.1%**，构成 seed pool。

### Gate 2：轨迹真的存在吗？

对合格记录，论文用 GLM-5.2-FP8 编译器把已有元素重建为 `think / action / observation / say / final` 的类型化序列，再由 Python 渲染成训练协议。该阶段保留 seed pool 的 **28.3%**，把 6.68M 个 seed 转成 **1,893,342** 条轨迹，平均 **1,657 tokens**、**3.52 个 observation**。

这一步的本质是“抽取式重建”，不是让模型自由编造工具输出。论文反复强调动作和观察要忠实于源证据。

### Gate 3：每个 observation 真的是机器输出吗？

这是全文最有判断力的一道门。论文指出，危险失败不是“没有来源”，而是“人类总结伪装成工具输出”。一段人类叙述可能准确描述了结果，但它不是 shell、编译器、API、数据库或浏览器返回的字面输出。

论文让 GLM-5.2-FP8 judge 只看 observation 文本，判断它是否像真实机器输出。结果是：在 6.67M 个 observation 中，**22.26%** 被标为 narrated。由于一条轨迹中只要有一个 narrated observation 就整条拒绝，最终 **39.02%** 的轨迹被拒绝，留下 **1,154,483** 条轨迹、**1.90B tokens**，即 SeedTraj。

这一步很重要。它把“网页里讲了什么”与“Agent 训练里能监督什么”区分开。没有 observation audit，后面的长程扩展很可能只是把不可信文本拉长。

## 三、两个长程扩展算子：拉依赖距离，也拉多任务结构

![Figure 2: Construction of SeedTraj through readiness scoring, source-grounded multi-step reconstruction, and rejection o…](https://arxiv.org/html/2612.29491v1/fig02_mining_v6.svg)


SeedTraj 的平均长度只有约 1.6K tokens。它能教单任务交互，但不足以监督“跨大量中间步骤恢复早先依赖”和“同一 session 中管理多个相关任务”。论文用两个算子分别补这两个轴。

### AnchorStretch：把同一条轨迹的依赖拉开

论文把一条已审计轨迹写成平衡块 $b_1,\ldots,b_n$，找出一个早期 anchor $a$ 和一个后续 continuation 起点 $b_k$，使得后续推理依赖 $k$ 之前建立的信息：

$$
\tau=p\parallel s,\quad p=b_{1:k-1},\quad s=b_{k:n}
$$

两部分按字节复制，不新增动作、观察或结果。独立 reviewer 检查 continuation 是否真的需要 anchor、是否不能仅凭 $s$ 回答、打断后是否仍连贯。论文报告，独立 reviewer 只保留 **23.2%** 的候选 split。

然后，在 $p$ 和 $s$ 之间插入 $M$ 条完整、已审计、主题相近的干扰轨迹：

$$
x=h\parallel p\parallel\tau_1^{-}\parallel\cdots\parallel\tau_M^{-}\parallel c\parallel s
$$

其中 $h$ 是 system 与 tool header，$c$ 是 resume cue。每个 distractor 都是完整轨迹，且通过同样的 observation audit。header 声明样本中出现的所有工具，避免“未声明工具”成为定位主轨迹的捷径。

这里的关键不是“长上下文”，而是“语义干扰下的依赖恢复”：如果插入的是无关主题，模型可以靠话题切换找到主轨迹；只有主题相近的完整轨迹，才会迫使模型真正跨干扰恢复早先前提。论文把依赖距离从约 1.6K 拉到 **52K、109K、227K**。

检索策略也很关键。论文比较 random、lexical 和 hybrid。Lexical 检索受语料中相似轨迹数量限制，其占比从 64K 时的 **32.1%** 降到 256K 时的 **15.3%**；语义检索在各长度都接近 **30%**。因此 hybrid 对长上下文尤其重要。

论文还用反事实检验依赖是否真实：

$$
\Delta=\mathbb{E}\bigl[V\mid \text{context contains }\pi\bigr]-\mathbb{E}\bigl[V\mid \pi\text{ removed}\bigr]
$$

其中 $V\in\{0,1\}$ 表示 grader 是否判断后续部分被正确生成。AnchorStretch 的 split 得到 $\Delta\approx+0.60$，即移除早先前提后，同一批样本的 grader 通过率下降约 60 个百分点。这说明样本确实需要长程依赖，而不是仅仅“很长且主题相关”。

### ArtifactStitch：把相关任务拼成多任务 session

真实 Agent session 往往不是单任务。用户可能先配置服务，再诊断失败，再验证修复，期间一直使用相同文件、工具和环境。ArtifactStitch 用共享 artifact 构造这种多任务监督。

具体做法是：以每条轨迹为节点，以文件名及扩展名作为 artifact，先找可能属于同一工作环境的轨迹对，避免把 Windows 和 Linux、不同软件栈或工作流阶段明显不兼容的轨迹连在一起；对 `test.py` 这类通用名称，还要求被该 artifact 连接的轨迹对同时是 embedding 邻居的概率远高于随机。论文报告，保留的 artifact 所连接轨迹对成为邻居的概率至少是随机对的 **2,400 倍**。然后在稀疏图上做有界 walk，拆成连贯 session，最终产生 **13,164** 个多任务 session，并在共享 tool declaration 下拼接。

AnchorStretch 和 ArtifactStitch 的职责不同：前者拉伸“一个任务内部的依赖距离”，后者暴露“同一工作上下文中多个相关任务之间的切换”。二者合起来，把 1.90B audited pool 扩成 **10.6B** 长程轨迹 tokens。

## 四、关键实验与消融：收益来自结构，不是单纯加长

### 实验设置与主结果

论文主要在 Olmo-3-7B 和 Olmo-3-32B 上做 mid-training。7B 的固定预算是 60B tokens：Stage 2 用 40B、序列长度 8,192，其中 SeedTraj 配方用 1.90B SeedTraj + 38.10B 官方 Olmo 3 Stage 2 数据；Stage 3 用 20B，分 64K、128K、256K 三个子阶段并启用 YaRN。32B 则是 Stage 2 20B + Stage 3 20B。所有对比保持 checkpoint、预算和评测协议一致。

下表整理 Olmo-3-7B 上完整 Web2LongTraj 与 Olmo 3 long data 控制组的八项 agent/code 基准结果：

| Olmo-3-7B 设置 | BFCL | IC-Bash | $\tau^2$-bench | LongMemEval | AMA | CL | MBPP+ | BCB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Instruct：Olmo 3 long data | 23.9 | 75.8 | 9.0 | 23.3 | 24.6 | 20.3 | 45.2 | 24.5 |
| Instruct：Web2LongTraj | **29.5** | **80.6** | **12.6** | **30.5** | **27.8** | **23.8** | **52.1** | **27.5** |
| Think：Olmo 3 long data | 12.6 | 60.9 | 17.7 | 21.7 | 12.6 | 14.5 | 24.1 | 19.0 |
| Think：Web2LongTraj | **25.3** | **78.1** | **27.2** | **33.9** | **21.3** | **17.2** | **36.0** | **23.4** |

论文报告，Web2LongTraj 在两种 SFT 下都提升全部八项基准，平均提升分别为 **+4.7**（Instruct）和 **+9.9**（Think）。在 32B 上，八项平均提升为 **+3.4** 和 **+5.8**。完整配方在五个主配方、两种 SFT 的 16 次比较中取得 15 次最佳（含一次并列）。

另一个重要结果是“加性”而非“替代”：在完整 150B Olmo 3 long data 配方上再追加 12B Web2LongTraj tokens，八项基准在两种 SFT 下仍全部提升。例如 Instruct 下 BFCL 从 27.1 到 29.1、LongMemEval 从 25.6 到 28.0、BCB 从 26.1 到 32.6；Think 下 LongMemEval 从 26.6 到 33.3、BCB 从 16.1 到 20.9。说明收益不只来自“替换控制数据”。

论文还称，完整流水线在多数基准上高于 TOUCAN + Open-SWE-Traces 这类环境优先基线，且不需要手工任务环境、MCP server 或 Docker sandbox；但论文也承认该基线强于部分单组件消融，因此不能把结论理解成“环境合成无用”。

### 消融：哪些设计真的在起作用？

| 消融组 | 关键对比 | 关键量化结果 | 解读 |
|---|---|---|---|
| SeedTraj：raw web vs agent form | 原始网页文本 vs 编译成 ReAct 轨迹 | SeedTraj 在两种 SFT 下均优于 raw web，八项全提升；Instruct BFCL 25.4 vs 24.4，LongMemEval 28.2 vs 22.6 | “显式 Agent 形式”本身有价值 |
| SeedTraj：observation audit | 有审计 vs 无审计 | 审计版在两种 SFT 下提升全部八项；Instruct BFCL 25.4 vs 24.0，LongMemEval 28.2 vs 20.8；Think BFCL 23.0 vs 20.6 | 观察审计是路线成立的前提之一 |
| AnchorStretch：dependency split | 按依赖 split vs 不 split、直接拼完整 episode | LongMemEval：Instruct 29.9 vs 20.1（+9.8），Think 32.6 vs 24.5（+8.1）；不 split 在该项甚至低于 SeedTraj | 长上下文只有在承载依赖时才有长程监督价值 |
| AnchorStretch：检索策略 | hybrid vs random / lexical | hybrid 在两种 SFT 下均为三种策略中最佳，八项中七项最好，并全面优于 random | 主题相近的 distractor 才能制造语义干扰 |
| AnchorStretch：依赖准入 | 独立 reviewer vs 构建模型自评分 | 独立 reviewer 在两种 SFT 下提升全部八项 | 依赖真实性需要独立审核 |
| ArtifactStitch：图分组 | graph walk vs random grouping | 图分组在 IC-Bash、$\tau^2$-bench、AMA、MBPP+、BCB 上于两种 SFT 下均优于随机分组 | 收益不只来自“多任务格式”，还来自共享工作上下文的图结构 |

此外，上下文长度扩展实验显示：在 Think SFT 下，AnchorStretch 相对 token-matched SeedTraj 控制组的 LongMemEval 优势从 64K 的 **+2.4** 扩大到 128K 的 **+4.0**、256K 的 **+6.1**；AMA 优势从 **+0.7** 到 **+2.2** 再到 **+4.3**。这说明 AnchorStretch 的收益随上下文窗口增大而扩大，但也注意窗口是累积的、预算不同，比较依赖 token-matched 控制。

通用能力方面，Web2LongTraj 在 7B 上把五项通用基准均值提升 **+0.4**（Instruct）和 **+3.3**（Think）。Think 下五项全部提升，其中 BBH **+9.3**、GPQA-Diamond **+3.5**；Instruct 下 MMLU 与 IFEval 略低于控制但差距在 1 分以内。论文据此认为替换部分官方数据不会明显牺牲通用知识与指令遵循。

## 五、局限性与工程启示

### 局限性：这是一条强路线，但不是无边界结论

第一，**实验范围仍有限**。结论主要建立在 Olmo-3-7B/32B、固定 60B/40B mid-training 预算、next-token objective 且无 loss masking 的设置上；之后接 Instruct/Think SFT。它没有证明在其他模型家族、更大规模、RL 后训练或不同数据配比下同样成立。论文也明确提醒，Instruct 与 Think 的绝对分数因后训练混合和预算不同不可直接比较。

第二，**源语料决定上限**。AnchorStretch 和 ArtifactStitch 都是抽取式组合，动作和观察按字节复制，不新增动作或结果。好处是忠实、少幻觉；代价是长程行为的多样性仍受原始 Web 记录限制。网页中的过时实践、噪声、偏差和安全风险也可能被继承。

第三，**LLM 审核器是双刃剑**。ARS 评分、ReAct 编译、observation audit、dependency reviewer 都依赖 LLM judge。它们能提高数据纯度，但会引入 judge bias、成本和可复现性问题。observation audit 的拒绝率很高：22.26% observation 被标为 narrated，导致 39.02% 轨迹被拒。这是高精度策略，但数据损失不小。

第四，**长程构造仍是“拼接”，不是真实环境交互**。AnchorStretch 验证了 $\Delta\approx+0.60$ 的依赖必要性，ArtifactStitch 也过滤了环境兼容性，但合成 session 仍可能带有拼接痕迹。ArtifactStitch 最终只有 13,164 个多任务 session，规模相对 SeedTraj 小；通用 artifact 名靠 embedding 邻接过滤，关键词规则判断环境兼容也可能漏判。

### 工程启示：最值得借鉴的是“先审计，再扩长”

我会把 Web2LongTraj 定位为 mid-training 阶段的“高覆盖 agent 先验”，而不是环境合成的终局替代。它最值得团队借鉴的不是两个算子本身，而是流水线的顺序：

1. **先证明记录有动作—结果证据**：ARS 的结构上限比简单加权更值得抄，避免“知识性强但不可执行”的文本混入。
2. **先审计 observation 是否像机器输出**：这是把网页文本变成 Agent 监督的关键分水岭。跳过这一步，长程扩展很容易把叙事噪声拉长。
3. **把“长”拆成依赖距离和多任务共享上下文**：AnchorStretch 解决跨干扰恢复，ArtifactStitch 解决任务边界与共享上下文；两者互补，不应混为一个“长上下文数据”桶。
4. **用独立 reviewer 和反事实指标守住依赖真实性**：$\Delta$ 这类“移除前提后通过率下降”的检验，比只看长度或主题相似度更可靠。
5. **保留 equal-budget 控制**：论文的消融说明，很多收益来自结构设计而非 token 数；工程团队若只比较“加了多少数据”，很容易误判。

一句话判断：**Web2LongTraj 证明了自然 Web 语料可以成为长程 Agent mid-training 的高性价比来源，但它的成立前提是严格审计；如果源语料没有 action–outcome 证据，AnchorStretch 只会把噪声拉得更长。**
