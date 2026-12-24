---
paper_id: '20261224_2612.36522'
arxiv_id: '2612.36522'
title: Benchmarking Multi-Teacher On-Policy Distillation for Practical Capability
  Consolidation
title_zh: 多教师在线蒸馏的“统一测距仪”：MOPD 的收益、幻觉与多轮能力陷阱
topic: 模型蒸馏与知识迁移
date: '2026-12-24'
source_type: auto
submitted_by: ''
summary_short: 工业界已广泛采用多教师在线蒸馏（MOPD）把领域专家整合进一个学生模型，但学术 OPD 研究仍以单教师为主：作者对 203 篇预印本的
  90 天调查中，83.7% 聚焦单教师，且教师池、数据混合与评测协议高度不一致，导致结论难比较。论文在 Qwen3.5-2B/4B/9B 上，用 6 个冻结 GRPO
  专家教师、6 个
matched_authors:
- 沈春华 (浙大)
highlights: 🌟 关注学者：沈春华 (浙大)
---

# 多教师在线蒸馏的“统一测距仪”：MOPD 的收益、幻觉与多轮能力陷阱

> **核心摘要**：工业界已广泛采用多教师在线蒸馏（MOPD）把领域专家整合进一个学生模型，但学术 OPD 研究仍以单教师为主：作者对 203 篇预印本的 90 天调查中，83.7% 聚焦单教师，且教师池、数据混合与评测协议高度不一致，导致结论难比较。论文在 Qwen3.5-2B/4B/9B 上，用 6 个冻结 GRPO 专家教师、6 个领域、14 个基准系统比较 10 类方法，累计 450 次 checkpoint 评估、12,915.4 TPU-hours。结果显示：基础 OPD 目标已逼近教师组合参照，复杂方法没有稳定优势；相近的单轮平均分下，收敛速度、稳定性与多轮 agentic 表现差异巨大。我的判断：这是一篇“校准行业直觉”的基准论文，最大价值是把 MOPD 从单点涨分叙事拉回到多轮能力保持、训练稳定性与算力成本的工程权衡。

## 论文信息

- **标题**：Benchmarking Multi-Teacher On-Policy Distillation for Practical Capability Consolidation
- **作者**：Linhao Zhong, Huanyi Zheng, Liyang Li, Xuehao Wang, Duochao Shi, Haokai Zhang, Jiuhe Shu, Xiaoman Li, Hao Chen, Jingdong Chen, Chunhua Shen
- **机构**：见论文原文
- **提交日期**：2026-12-24
- **论文链接**：https://arxiv.org/abs/2612.36522
- **代码/项目链接**：https://github.com/aim-uofa/MOPD-Bench
- **研究方向**：模型蒸馏与知识迁移
- **特别标注**：🌟 关注学者：沈春华 (浙大)

## 一、核心问题与动机

这篇论文抓住了一个很现实的错位：**工业界已经在用 MOPD，学术界的 OPD 研究却大多还在单教师设定里“卷目标函数”。**

作者给出的动机链条很清晰：

1. **单教师研究占绝对主导**。论文称，在其 90 天、203 篇 LLM OPD 预印本调查中，83.7% 聚焦单教师。单教师上的孤立增益，能否迁移到多教师整合，并不清楚。
2. **工业界对 MOPD 目标函数存在分歧**。DeepSeek-V4、Solar Open 2 等报告更偏好分布匹配以降低梯度方差；Kimi K3、Nemotron 3 Ultra 等则更偏好 sampled-token OPD，并观察到 top-$K$ 变体在 agentic 任务上没有明显收益甚至掉点。
3. **已有 MOPD 研究难以横向比较**。不同工作使用不同 backbone、教师池、数据混合和评测协议；很多只报告单轮最终分数，掩盖了训练不稳定、算力成本和多轮 agentic 失败。
4. **专家教师训练与多领域 rollout 成本高**，缺少共享测试床，导致受控复现困难。

![图1：MOPD 研究的动机与统一实验设计总览](https://arxiv.org/html/2612.36522v1/overview_figure.svg)

图1把论文的出发点和实验设计放在同一张图里：左侧是单教师主导、工业报告冲突、实验设置不一致和专家训练成本高四个痛点；右侧是将六个单轮与多轮 agentic 领域的专家教师整合进一个学生，并在三种模型规模、14 个基准、450 次 checkpoint 评估上比较 10 类方法。它强调的不是“提出一个新损失函数”，而是“先建立可比较的基准”。

**判断**：论文的问题意识是准确的。MOPD 的真正难点往往不在“有没有更花哨的蒸馏目标”，而在于多领域能力整合后，学生是否还能保持多轮 agentic 行为、训练是否稳定、算力是否可接受。现有文献确实容易用单轮平均分掩盖这些问题。

## 二、核心方法拆解：统一 MOPD 设定与 10 类方法

论文没有提出一个全新的 MOPD 算法，而是建立了一个受控比较框架。其统一设定可概括为：学生策略 $\pi_\theta$，六个冻结的领域专家教师 $\{\pi_{T_k}\}_{k=1}^{6}$，领域数据分布 $\mathcal{D}$，学生沿自身 rollout 采样，教师在这些学生轨迹上提供稠密监督。

基础 MOPD 目标可以写成：

$$
\mathcal{L}_{\mathrm{MOPD}}(\theta)
=
\mathbb{E}_{(x,k)\sim\mathcal{D}}
\mathbb{E}_{y\sim \pi_\theta(\cdot|x)}
\left[
\frac{1}{|y|}
\sum_{t=1}^{|y|}
\ell\left(
\pi_\theta(\cdot|s_t),
\pi_{T_k}(\cdot|s_t)
\right)
\right],
\quad s_t=(x,y_{<t})
$$

其中 $\ell$ 是 token 级蒸馏损失。若采用 reverse-KL，并用学生采样 token 做单样本估计，可写成：

$$
\ell_{\mathrm{sample}}(s_t)
=
\log \pi_\theta(y_t|s_t)
-
\log \pi_{T_k}(y_t|s_t),
\quad y_t\sim \pi_\theta(\cdot|s_t)
$$

其期望对应 $D_{\mathrm{KL}}(\pi_\theta\|\pi_{T_k})$。top-$K$ 变体则把监督限制在教师或学生概率最高的 token 子集上，例如：

$$
\mathcal{V}_K(s_t)
=
\operatorname{TopK}\left(
\pi_\theta(\cdot|s_t)\ \text{或}\ \pi_{T_k}(\cdot|s_t),
K
\right)
$$

$$
\ell_{\mathrm{top}K}(s_t)
=
\sum_{v\in \mathcal{V}_K(s_t)}
\tilde{\pi}_\theta(v|s_t)
\left[
\log \tilde{\pi}_\theta(v|s_t)
-
\log \tilde{\pi}_{T_k}(v|s_t)
\right]
$$

这里的关键不是公式本身，而是**多教师条件下的三个设计维度**： supervise 哪个教师、在哪些 token 上监督、以及如何控制多领域训练稳定性。

论文比较的 10 类方法可分为三组：

- **标准 OPD 基线**：OPD (Sampled)、OPD (Student Top-$K$)、OPD (Teacher Top-$K$)。它们代表最直接的 sampled-token 或 top-$K$ 截断监督。
- **单教师 OPD 方法迁移到 MOPD**：ExOPD、EOPD、AOPD、vOPD。它们来自单教师 OPD 中的参考锚定外推、熵/优势门控、控制变量等思路，被直接放到多教师设定中检验。
- **专用 MOPD 方法**：Latent-MOPD、MOPD-Router、TrustMOPD。它们涉及隐状态/路由/信任机制等更复杂的多教师整合设计。

所有方法在每个规模上共享相同的任务序列、解码设置和优化超参数，但各自生成 on-policy rollout。这种控制变量设计是论文可信度的核心。

**判断**：论文的方法部分不是“新算法秀”，而是把 MOPD 拆成“基础目标是否足够、单教师技巧能否迁移、专用多教师设计是否值得”三个层次。这个分层比较比单纯堆一个复杂方法更有信息量。

## 三、关键实验与对比：平均分接近，多轮能力分化

论文的实验规模是：Qwen3.5-2B/4B/9B 三个规模，六个领域（数学、代码、指令遵循，以及 ALFWorld、WebShop、Search-QA 三个多轮 agentic 领域），14 个基准，450 次 checkpoint 评估，总计 12,915.4 记录 TPU-hours。下面摘录可核对的 2B 与 4B 核心结果；Avg-14 为 14 个基准等权平均。

### 表1：Qwen3.5-2B 的总体与多轮 agentic 结果

| 方法 | Avg-14 | ALFWorld | WebShop | Search-QA |
|---|---:|---:|---:|---:|
| Pretrained | 31.51 | 10.00 | 5.40 | 13.74 |
| Domain Teachers | 52.44 | 34.11 | 81.46 | 32.10 |
| OPD (Sampled) | 51.01 | 34.82 | 71.76 | 31.78 |
| OPD (Student Top-$K$) | 52.27 | 31.96 | 81.69 | 32.54 |
| OPD (Teacher Top-$K$) | 50.78 | 35.71 | 79.40 | 12.25 |
| ExOPD | 52.55 | 35.89 | 80.27 | 31.98 |
| EOPD | 46.35 | 33.39 | 0.00 | 33.36 |
| AOPD | 50.13 | 30.89 | 58.72 | 32.27 |
| vOPD | 46.17 | 34.29 | 0.00 | 32.26 |
| Latent-MOPD | 48.40 | 35.71 | 28.54 | 33.34 |
| MOPD-Router | 46.21 | 13.93 | 79.60 | 32.18 |
| TrustMOPD | 49.56 | 21.61 | 62.34 | 32.17 |

### 表2：Qwen3.5-4B 的总体与多轮 agentic 结果

| 方法 | Avg-14 | ALFWorld | WebShop | Search-QA |
|---|---:|---:|---:|---:|
| Pretrained | 53.58 | 35.54 | 7.99 | 23.55 |
| Domain Teachers | 69.50 | 72.68 | 60.19 | 41.47 |
| OPD (Sampled) | 70.03 | 75.00 | 62.65 | 41.34 |
| OPD (Student Top-$K$) | 69.99 | 73.57 | 63.45 | 41.54 |
| OPD (Teacher Top-$K$) | 69.46 | 73.21 | 61.83 | 41.58 |
| ExOPD | 70.31 | 76.43 | 65.37 | 41.60 |
| EOPD | 69.87 | 73.21 | 63.19 | 41.69 |
| AOPD | 69.26 | 74.46 | 60.36 | 41.53 |
| vOPD | 69.27 | 72.68 | 61.36 | 41.71 |
| Latent-MOPD | 69.47 | 73.75 | 61.63 | 41.67 |
| MOPD-Router | 62.49 | 43.57 | 51.02 | 29.90 |
| TrustMOPD | 70.36 | 68.75 | 76.87 | 41.50 |

从这两张表可以读出三个关键发现。

**第一，基础 OPD 已经是强基线，复杂方法没有稳定胜出。**  
2B 上，Domain Teachers 的 Avg-14 为 52.44，OPD (Student Top-$K$) 达到 52.27，ExOPD 为 52.55；4B 上，Domain Teachers 为 69.50，OPD (Sampled) 为 70.03，TrustMOPD 为 70.36，ExOPD 为 70.31。也就是说，很多复杂方法最终只落在教师组合参照附近，且不同规模、不同方法之间互有胜负。论文的核心结论之一是：**标准 OPD 目标已接近教师组合参照，留给复杂方法提升最终精度的空间有限。**

**第二，相近平均分掩盖了严重的多轮 agentic 分化。**  
2B 上最刺眼：EOPD 和 vOPD 的 WebShop 直接掉到 0.00；MOPD-Router 的 ALFWorld 只有 13.93；Latent-MOPD 的 WebShop 为 28.54；TrustMOPD 的 ALFWorld 为 21.61。4B 上 MOPD-Router 的 Avg-14 只有 62.49，明显低于其他方法；而 TrustMOPD 的 WebShop 达到 76.87，高于 Domain Teachers 的 60.19，但 ALFWorld 68.75 又低于教师参照 72.68。**平均分不能替代多轮 agentic 的逐环境检查。**

**第三，单轮表现接近，不代表多轮能力一致。**  
论文明确给出 finding：在 11 个单轮基准上方法间表现接近，但在多轮 agentic 任务上出现尖锐分歧和严重退化。

![图2：不同模型规模下训练轨迹与算力成本](https://arxiv.org/html/2612.36522v1/generated_convergence_and_cost.svg)

图2展示了 Qwen3.5-2B、4B、9B 上的训练轨迹与计算成本：横跨 15 个 checkpoint，step 0 是预训练 backbone，虚线是专家教师组合参照，纵轴是 14 个基准的等权平均。图中关键信息是：**最终分数相近并不等于训练过程相同**——不同方法的收敛速度、轨迹稳定性和多教师计算成本存在明显差异。论文因此把“收敛速度、训练稳定性、算力成本”作为与最终精度并列的评估维度。

![图3：单轮一致性与多轮 agentic 分歧及失败诊断](https://arxiv.org/html/2612.36522v1/generated_domain_divergence_routing.svg)

图3进一步对比了 11 个单轮基准与 3 个多轮 agentic 基准在 2B、4B、9B 上的 step-300 平均分，虚线为对应专家教师参照。图中要传达的核心是：**单轮分数看起来“都差不多”，多轮 agentic 却能拉开巨大差距，甚至出现局部崩溃**。这正是论文认为现有 MOPD 评估最容易漏掉的部分。

**判断**：这组结果对工程实践很有杀伤力。很多团队会用 14 基准平均分或单轮 benchmark 选 MOPD 方法，但表1、表2说明，某些方法在总平均上只差一两个点，实际却可能把 WebShop 或 ALFWorld 打穿。MOPD 的选型不能只看“总榜”。

## 四、局限性与工程启示

### 局限性

1. **结论边界受模型规模和教师池限制**。论文覆盖 Qwen3.5-2B/4B/9B、六个冻结 GRPO 教师、六个领域。更大模型、更强教师、异构 RL 教师、不同数据混合比例下，结论是否成立仍需验证。
2. **“教师组合参照”不是单一可部署上界**。Domain Teachers 是按领域专家教师拼出的复合参照，用于衡量能力整合上限，不等价于一个真实可部署的单一教师模型。
3. **多轮 agentic 覆盖仍有限**。ALFWorld、WebShop、Search-QA 能暴露多轮退化，但真实产品中的长程工具调用、状态追踪、安全约束、跨轮记忆等并未完全覆盖。
4. **算力成本是总量记录，不等于逐方法成本曲线**。论文记录了 12,915.4 TPU-hours 的总实验成本，并指出不同方法存在多教师计算成本差异；但工程选型仍需按自身集群、rollout 长度和教师数量重新估算。
5. **基准论文的天然限制**：它告诉我们“在这套受控设定下谁更稳”，而不是证明某个目标函数在所有 MOPD 场景下最优。

### 工程启示

- **先把基础 sampled OPD 跑成强基线**。论文显示标准 OPD 已能逼近教师组合参照；在引入复杂路由、top-$K$、隐状态融合之前，应先确认基础目标在你的数据上是否已经够用。
- **把多轮 agentic 回归测试作为上线门槛**。2B 上 EOPD/vOPD 的 WebShop 直接归零、MOPD-Router 的 ALFWorld 崩到 13.93，说明平均分无法兜底。至少应按环境、轮次、失败类型拆分评估。
- **top-$K$ 与教师路由不是“免费午餐”**。论文的工业报告分歧和实验结果都提示：top-$K$ 可能降低梯度方差，也可能在 agentic 任务上造成退化；路由方法在 4B 的 MOPD-Router 上出现明显总均分下滑，需要更严格的稳定性验证。
- **报告训练轨迹，而不只是最终 checkpoint**。图2说明最终分数相近的方法，收敛速度和成本可能完全不同；工程上应记录 step-wise 曲线、跨域方差和每 token 监督成本。
- **建立自己的 teacher composite 参照线**。没有参照线，就很难判断一个复杂 MOPD 方法是在“真正超过教师组合”，还是只是在平均分上抖动了零点几个点。

## 五、结论：MOPD 的“最后一公里”不是目标函数

这篇论文最值得肯定的地方，是它敢于给出一个不那么“论文友好”的结论：**在统一受控设定下，基础 MOPD 已经很强，复杂方法没有稳定优势；真正被平均分掩盖的是多轮 agentic 退化、训练稳定性和算力成本。**

从研究视角看，它把 MOPD 的竞争从“谁的损失函数更复杂”拉回到“谁能更稳地把多个专家能力整合进一个学生，并在多轮任务中不崩”。从工程视角看，它提醒团队：MOPD 选型不能只看单轮总榜，必须把多轮 agentic、收敛轨迹和成本一起纳入决策。

一句话总结：**这篇论文不是 MOPD 的新算法突破，而是一套很有价值的“测距仪”和“负面结果清单”；对真正要做能力整合的团队来说，后者往往比再堆一个复杂目标更有用。**
