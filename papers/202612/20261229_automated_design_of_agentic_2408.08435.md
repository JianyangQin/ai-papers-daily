---
paper_id: '20261229_2408.08435'
arxiv_id: '2408.08435'
title: Automated Design of Agentic Systems
title_zh: 让智能体写代码造智能体：ADAS 与 Meta Agent Search 的深度解读
topic: 持续学习与自我进化 (RSI)
date: '2026-12-29'
source_type: auto
submitted_by: ''
summary_short: 手工设计智能体的提示、工具、记忆、反思和工作流成本高、组合空间大，而只优化 prompt 的方法无法发明新架构。论文提出 ADAS（Automated
  Design of Agentic Systems），并用 Meta Agent Search 让元智能体在代码空间中迭代编写、评估、归档新智能体，以档案中的“踏脚石”
matched_authors:
- Jeff Clune (UBC)
- Shengran Hu (UBC)
matched_affiliations:
- 🏆 International Conference on Learning Representations (2025 · 1104 cites)
highlights: 🌟 关注学者：Jeff Clune (UBC)、Shengran Hu (UBC) · 🏛️ 关注机构：🏆 International Conference
  on Learning Representations (2025 · 1104 cites)
---

# 让智能体写代码造智能体：ADAS 与 Meta Agent Search 的深度解读

> **核心摘要**：手工设计智能体的提示、工具、记忆、反思和工作流成本高、组合空间大，而只优化 prompt 的方法无法发明新架构。论文提出 ADAS（Automated Design of Agentic Systems），并用 Meta Agent Search 让元智能体在代码空间中迭代编写、评估、归档新智能体，以档案中的“踏脚石”驱动开放搜索。实验在 DROP 上把 F1 从最强手工基线 65.8 提升到 79.4（+13.6/100），MGSM 准确率从 39.0% 提升到 53.4%（论文表述为 +14.4%），且跨域/跨模型迁移仍优于手工基线；我的判断是：方向重要、证据扎实，但当前仍是成本较高、评测范围受限的概念验证，距离安全可规模化的自动智能体设计还有工程与安全鸿沟。

## 论文信息

- 标题：Automated Design of Agentic Systems
- 作者：Shengran Hu, Cong Lu, Jeff Clune
- 机构：University of British Columbia; Vector Institute; Canada CIFAR AI Chair
- 提交日期：2025-05-01
- 论文链接：https://arxiv.org/abs/2408.08435
- 代码/项目链接：https://github.com/ShengranHu/ADAS（论文正文开源声明）
- 研究方向：持续学习与自我进化 (RSI)
- 特别标注：🌟 关注学者：Jeff Clune (UBC)、Shengran Hu (UBC) · 🏛️ 关注机构：🏆 International Conference on Learning Representations (2025 · 1104 cites)

## 一、核心问题与动机：手工智能体的“结构软肋”

论文的出发点很直接：Foundation Model 很强，但可靠解决复杂任务往往不是“一次模型查询”，而是需要一个由多个组件构成的 **agentic system**，包括提示、思维链规划、记忆、工具调用、自我反思、角色分工、工作流等。问题在于，这些组件及其组合方式目前主要依赖研究者手工设计和领域特定调优。

这带来两个结构性软肋：

1. **组件空间巨大，手工发现速度跟不上**。论文列举了 CoT、Self-Reflection、Toolformer、Memory、RAG、多智能体协作等大量 building blocks。即便已有组件足够多，把它们组合成有效系统仍然困难，因为组合与交互方式非常多。
2. **只优化 prompt 的自动化方法视野太窄**。论文明确指出，部分已有 ADAS 相关工作只搜索提示词，工作流等组件保持固定，因此无法表示和发现新的 agent 设计模式。图结构、前馈网络等搜索空间虽有探索，但难以直接继承人类已有的代码生态和 FM 的 coding prior。

论文用机器学习的历史类比来论证：手工特征 HOG 最终被 CNN 学习到的特征取代；AutoML、NAS、AI-Generating Algorithms 也反复说明，随着算力和数据增长，手工产物会被学习到的方案替代。于是核心研究问题变成：

> **Can we automate the design of agentic systems?**
>
> 我们能否自动化地设计智能体系统？

论文给出的回答是 ADAS：把智能体设计视为一个优化问题，在搜索空间中用搜索算法寻找能优化评估函数的智能体。更关键的是，作者主张把 **整个 agentic system 定义在代码中**，让元智能体通过写代码来发现新智能体。由于 Python 等语言图灵完备，代码搜索空间理论上可以表示任何可能的提示、工具使用、工作流及其组合。

我的判断是：这篇论文的真正新意不只是“让 LLM 写 agent”，而是把 **agent 设计本身变成程序搜索问题**。这让 ADAS 与 prompt optimization、固定工作流搜索区分开来，也让“发现新 building blocks”成为可能。

## 二、核心方法拆解：ADAS 三件套与 Meta Agent Search

### 2.1 ADAS 的统一框架

论文将 ADAS 拆成三个关键组件：

- **Search Space**：决定哪些 agentic systems 可以被表示和发现。代码空间是本文重点。
- **Search Algorithm**：决定如何在巨大甚至无界的搜索空间中探索，权衡 exploration-exploitation。
- **Evaluation Function**：定义如何评估候选智能体，目标可以是性能、成本、延迟、安全性等。

论文没有给出显式优化公式；用标准形式可以概括为：

$$
a^\star=\arg\max_{a\in\mathcal{S}} E(a)
$$

其中 $\mathcal{S}$ 是搜索空间，$E(a)$ 是评估函数。本文的核心选择是 $\mathcal{S}_{\text{code}}$：智能体以代码定义，元智能体通过编程生成新候选。

![ADAS 三组件](https://arxiv.org/html/2408.08435v2/problem_framework.png)

图中把 ADAS 拆成搜索空间、搜索算法和评估函数三部分。关键信息是：搜索空间决定“能发明什么”，搜索算法决定“怎么找”，评估函数决定“什么算好”。本文的差异化选择是把搜索空间放到代码层，而不是只搜 prompt 或固定图结构。

### 2.2 Meta Agent Search：元智能体写代码，档案驱动开放搜索

Meta Agent Search 的流程可以拆成五步：

1. **初始化档案**：archive 可选地用 Chain-of-Thought、Self-Refine 等基线智能体初始化。
2. **生成新智能体**：元智能体基于当前 archive，先生成高层设计描述，再实现为代码。
3. **新颖性自反思**：设计经过两次 self-reflection，确保“interestingly new”，即新颖或有价值。
4. **评估与错误修复**：在目标域验证集上评估；若执行出错，元智能体自反思修正，最多重复五次。
5. **归档与迭代**：把智能体及其评估指标加入 archive，继续下一轮，直到最大迭代次数。

用形式化方式可写成：

$$
A_{t+1}=A_t\cup\{a_t\},\quad
a_t\sim p_\theta(\cdot\mid A_t,\mathcal{T}),\quad
y_t=E_{\mathcal{D}_{val}}(a_t)
$$

其中 $A_t$ 是第 $t$ 轮档案，$\mathcal{T}$ 是任务描述，$p_\theta$ 是元智能体生成代码的概率模型，$y_t$ 是验证集评估结果。这个公式不是论文原文公式，而是对算法流程的标准概括。

工程实现上，论文刻意保持框架简单：约 100 行代码，提供查询 FM、格式化 prompt 等基础函数；元智能体只需要编写一个 `forward` 函数来定义新 agentic system。这类似 FunSearch 的做法，降低了“从零写整个系统”的负担。

![Meta Agent Search 总览](https://arxiv.org/html/2408.08435v2/algo.png)

图中展示了 Meta Agent Search 的迭代循环：元智能体编程新智能体、测试性能、加入档案，再用档案指导下一轮。右侧示例智能体的名称由元智能体自动生成。关键机制是 **archive 作为 stepping stones**：不要求每个中间发现立刻最优，而是让后续设计能组合、改进此前的局部创新。

### 2.3 为什么代码空间值得重视

论文给出几条理由：

- **理论上可表示任意智能体系统**：图灵完备语言可以表达提示、工具、工作流及其任意组合。
- **可解释与可调试**：代码通常可读，便于理解设计模式、定位错误。
- **可继承人类工程资产**：可以在 LangChain 等开源框架和已有工具基础上搜索。
- **可利用 FM 的 coding prior**：FM 擅长写代码，代码搜索比自定义图搜索更能发挥已有能力。

我认为这里最值得强调的是“**代码即搜索空间**”带来的表达力与工程复用性；但也要看到，表达力越强，搜索空间越大，评估成本和安全性挑战也越高。

## 三、关键实验与对比：跨域、跨模型、可迁移

### 3.1 ARC 案例：渐进发现而非一次生成

ARC 是抽象与推理挑战，题目给若干视觉输入输出网格示例，要求智能体推断变换规则并生成代码。论文只在 grid 尺寸 $\leq 5\times 5$ 的 “Public Training Set (Easy)” 中采样，验证集 20 题、测试集 60 题，每个 agent 评估五次以降低 FM 随机性影响。Meta Agent Search 运行 25 轮，元智能体用 GPT-4，被搜索出的智能体和基线用 GPT-3.5 评估。

论文强调搜索结果不是突然出现一个“神级 agent”，而是通过 stepping stones 逐步组合：

- 第 3 轮出现“多个 CoT 生成答案、精炼、再 ensemble”的设计模式；
- 第 5、11、12 轮分别出现多样化反馈、按专家评估效率/简洁性等特质、类人反馈等想法；
- 最终最佳智能体把这些踏脚石组合成复杂反馈机制。

![ARC 最佳发现智能体](https://arxiv.org/html/2408.08435v2/bestArcAgent.png)

图中展示 ARC 上发现的最佳智能体。其复杂反馈机制并非凭空出现，而是由多样化反馈、专家特质评估、类人反馈等中间发现逐步组合而来。这正是 archive 驱动开放搜索的价值：保留暂时不最优但可能有用的“踏脚石”。

### 3.2 多域主结果：阅读与数学提升最大

在 DROP、MGSM、MMLU、GPQA 四个域上，搜索独立进行，Meta Agent Search 运行 30 轮，元智能体 GPT-4，被评估智能体与基线 GPT-3.5。核心结果如下：

| 任务/指标 | 最强手工基线（文中） | Prompt Optimization | Meta Agent Search | 关键结论 |
|---|---:|---:|---:|---|
| DROP / F1 | Role Assignment 65.8±0.9 | 69.1±0.9 | **79.4±0.8** | 较最强手工基线 +13.6/100 |
| MGSM / 准确率 | LLM Debate 39.0±3.4 | 30.6±3.2 | **53.4±3.5** | 论文表述为 +14.4% |
| MMLU / 准确率 | COT-SC 65.9±3.2 | 67.6±3.2 | **69.6±3.2** | 优于 OPRO，差距较小 |
| GPQA / 准确率 | Self-Refine 31.6±3.2 | 32.9±3.2 | **34.6±3.2** | 优于 OPRO，差距较小 |

论文的解释是：在阅读理解和数学域，FM 已具备足够知识，错误主要来自幻觉或计算错误，好的 agentic system 能显著缓解；在科学和多任务域，部分难题受限于 FM 知识本身，优化智能体系统带来的提升较小。这个解释合理，但也说明 ADAS 不是“万能放大器”：当底座模型知识不足时，系统设计的边际收益会下降。

### 3.3 跨域迁移：数学域发现的智能体也能打非数学任务

论文把 MGSM 上搜索出的 top 3 智能体迁移到数学域 GSM8K、GSM-Hard 和非数学域 MMLU、DROP。下表省略置信区间，均值来自原文 Table 2：

| 方法 | MGSM | GSM8K | GSM-Hard | MMLU | DROP |
|---|---:|---:|---:|---:|---:|
| 最强手工基线 | 39.0 | 43.6 | 18.0 | 65.9 | 65.8 |
| Dynamic Role-Playing Architecture | **53.4** | **69.5** | **31.2** | 62.4 | 70.4 |
| Structured Multimodal Feedback Loop | 50.2 | 64.5 | 30.1 | **67.0** | 70.4 |
| Interactive Multimodal Feedback Loop | 47.4 | 64.9 | 27.6 | 64.8 | **71.9** |

关键数字：迁移到 GSM8K 后，最佳搜索智能体达到 69.5，相比最强手工基线 43.6 提升 25.9 个百分点；GSM-Hard 达到 31.2，相比 18.0 提升 13.2 个百分点。更意外的是，数学域发现的智能体迁移到 MMLU、DROP 仍能超过手工基线，但低于目标域专门搜索出的 69.6 和 79.4。这说明迁移的是 **通用设计模式**，不是任务特定最优解。

### 3.4 跨模型迁移：ARC 上接近 50%

论文把 ARC 上用 GPT-3.5 搜索出的 top 3 智能体迁移到 Claude-Haiku、GPT-4、Claude-Sonnet：

| 目标模型 | 最强手工基线 | 最佳搜索智能体 | ARC 准确率 |
|---|---:|---|---:|
| GPT-3.5 | COT-SC 8.0±3.2 | Structured Feedback and Ensemble Agent | **13.7±3.9** |
| Claude-Haiku | Self-Refine 6.3±2.8 | Dynamic Memory and Refinement Agent | **9.7±3.3** |
| GPT-4 | Self-Refine 23.0±5.2 | Dynamic Memory and Refinement Agent | **37.0±5.3** |
| Claude-Sonnet | Self-Refine 39.3±5.5 | Dynamic Memory and Refinement Agent | **48.3±5.7** |

Claude-Sonnet 上最佳搜索智能体达到 48.3%，论文称“接近 50%”。这组结果很有说服力：搜索出的不是只对 GPT-3.5 过拟合的提示，而是可迁移到更强模型的设计模式。

## 四、局限性与工程启示：方向值得押注，但别把 demo 当终局

### 4.1 局限与边界

1. **搜索成本与延迟未被充分量化**。Meta Agent Search 需要元智能体写代码、执行、评估、错误修复，ARC 跑 25 轮、其他域跑 30 轮，且每个 agent 多次评估。正文没有给出完整搜索成本、token 消耗和延迟拆分，工程落地前必须补齐。
2. **ARC 评测范围较窄**。实验只在 grid 尺寸 $\leq 5\times 5$ 的 easy 子集上做，验证 20 题、测试 60 题；这足以证明概念，但不能直接推出完整 ARC 或真实复杂任务上的能力。
3. **安全与可验证性风险**。代码空间图灵完备，理论上能生成任何智能体，也意味着可能生成不安全工具调用、错误权限或不可验证逻辑。论文承认需要“safely develop”，但实验未系统评估安全性；实际部署必须有沙箱、权限控制、审计和评估器约束。
4. **基线是代表性设计，不是穷尽所有 SOTA**。论文的手工基线覆盖 CoT、COT-SC、Self-Refine、LLM Debate、Quality-Diversity、Step-back、Role Assignment、OPRO 等，代表性不错，但不同任务上可能还有更强手工系统未纳入。
5. **迁移不等于通用最优**。跨域迁移后的智能体虽超过手工基线，但仍低于目标域专门搜索的智能体；它证明的是设计模式可迁移，不是“一次搜索，处处最优”。
6. **与 RSI 的关系要克制理解**。本文更像离线自动化架构搜索/开放式搜索，搜索结束后智能体固定，并非在线持续自我修改。它给 RSI 提供了“自动设计智能体”的路径，但还不是完整的持续学习系统。

### 4.2 工程启示

对团队而言，这篇论文最值得借鉴的不是某个具体 agent 名称，而是四个工程原则：

- **把 agent 设计代码化**：用可读、可执行、可版本管理的代码定义智能体，而不是只调 prompt。
- **评估器前置**：搜索质量由 evaluation function 决定；除了准确率，还应把成本、延迟、安全、工具调用合法性纳入多目标评估。
- **维护 archive 与踏脚石**：不要只保留当前最优解，保留暂时不优但可组合的中间发现，这是开放搜索的关键。
- **沙箱化执行与人类监督**：代码搜索必须配合隔离执行、权限白名单、审计日志和人工抽检；安全性不能后置。

总体判断：ADAS 是把 AutoML/NAS 思想推进到 agentic system 层的重要方向，Meta Agent Search 用“代码空间 + 档案 + 元智能体自反思”给出了一个简单有效的概念验证。它的实验证据足以让人认真对待这条路线，但当前结果仍受限于搜索成本、评测范围和安全性，距离“自动、持续、安全地发明更强智能体”还有明显距离。
