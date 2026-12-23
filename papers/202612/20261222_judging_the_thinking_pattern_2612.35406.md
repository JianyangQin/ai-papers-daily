---
paper_id: '20261222_2612.35406'
arxiv_id: '2612.35406'
title: Judging the Thinking Pattern Enables Self-Distillation on Hard Reasoning Tasks
title_zh: 让特权教师“像学生一样思考”：Jupiter 如何修复难推理任务上的自蒸馏
topic: 强化学习与推理
date: '2026-12-22'
source_type: auto
submitted_by: ''
summary_short: 特权信息自蒸馏的痛点不是“教师看不到答案”，而是教师看到参考答案后推理方式发生分布漂移，导致学生学到“先知道答案再倒推”的伪推理；仅靠
  token 级相似度奖励又容易被 reward hacking。Jupiter 的做法是用冻结基座模型作为语义裁判，在 RL 中奖励“正确且保持学生思维模式”的特权教师轨迹，再用该教师
---

# 让特权教师“像学生一样思考”：Jupiter 如何修复难推理任务上的自蒸馏

> **核心摘要**：特权信息自蒸馏的痛点不是“教师看不到答案”，而是教师看到参考答案后推理方式发生分布漂移，导致学生学到“先知道答案再倒推”的伪推理；仅靠 token 级相似度奖励又容易被 reward hacking。Jupiter 的做法是用冻结基座模型作为语义裁判，在 RL 中奖励“正确且保持学生思维模式”的特权教师轨迹，再用该教师产出的轨迹教学生。在 Qwen3-4B-Instruct-2507 的硬数学与竞赛编程任务上，Jupiter+SFT 的硬数学 pass@16 达到 43.1，接近继续 GRPO 的两倍；更关键的判断是：一旦教师被训练对，on-policy SD 不再是默认答案，SFT 往往是更强默认，SFT→OPD 则用于修复分布偏移。

## 论文信息

- **标题**：Judging the Thinking Pattern Enables Self-Distillation on Hard Reasoning Tasks
- **作者**：Jingwu Tang, Xingzhi Guo, Chen Henry Wu, Zhiwei Steven Wu, Fei Fang, Joo-Kyung Kim
- **机构**：见论文原文（元信息未展开）
- **提交日期**：2026-12-21T18:22:07Z
- **论文链接**：https://arxiv.org/abs/2612.35406
- **代码/项目链接**：https://hkunlp.github.io/blog/2025/Polaris
- **研究方向**：强化学习与推理

## 一、核心问题与动机

论文切入的是一个很具体、但长期被“自蒸馏有效”叙事掩盖的问题：**当特权信息来自参考答案或参考解时，自教师和学生在语义层面并不是同一个推理者**。

SFT 能教会模型新能力，但 off-policy 数据可能偏离学生自身分布，造成遗忘和性能退化；RLVR/GRPO 在 on-policy 数据上更稳，却有一个结构性软肋：**如果模型对某道题采样 $n$ 次全部错误，组内奖励全相等，advantage 全为零，这道题就不贡献策略梯度**。论文把这类问题定义为“hard”：对基座模型 $\pi_{\mathrm{base}}$，$\widehat{\mathrm{pass}@k}(x;\pi_{\mathrm{base}})=0$。数学中用的是 pass@64 为零，代码中用的是 pass@16 为零。

on-policy self-distillation 试图两全：学生自己采样 rollout，特权自教师 $\pi_{\bar{\theta}}(\cdot\mid x,c)$ 在参考解 $c=y^\star$ 条件下逐 token 打分：

$$
\mathcal{L}_{\mathrm{SD}}(\theta)=
\mathbb{E}_{(x,c)\sim\mathcal{D}}
\mathbb{E}_{y\sim\pi_{\theta}(\cdot\mid x)}
\left[
\sum_{t=1}^{|y|}
D_{\alpha}\left(
\pi_{\bar{\theta}}(\cdot\mid x,c,y_{<t})
\,\middle\|\,
\pi_{\theta}(\cdot\mid x,y_{<t})
\right)
\right].
$$

问题在于：学生推理时看不到 $c$，教师推理时看得到 $c$。如果教师直接“读参考解”，它的 token 分布会和学生自然解题的分布严重错位。论文的诊断很直接：在硬数学上训练后，学生会在答案里引用它从未见过的“reference solution”，hedging 词显著减少，推理变短、过度自信；标准基准 AIME/HMMT 从第一个 checkpoint 开始就明显下降。这不是普通的过拟合，而是**整个思维模式崩溃**。

已有修复思路是用 token 级相似度奖励训练教师，例如 RLT 和 Pedagogical RL：奖励教师轨迹既正确、又尽量像学生逐 token 会写出的内容。但论文指出，这仍然不够。一个轨迹可以逐 token 都“像学生”，却在语义上把参考答案当作已知目标反复校验。论文给出的 Pedagogical RL 示例中，教师算出的计数始终是 19998，却因为 prompt 里给了 10100，最后直接写“correct answer is 10100”。token 级 $G$ 很难在整条轨迹层面排除这种 hacking。

因此论文提出两个核心问题：

- **Q1**：如何训练一个带特权信息的自教师，使自蒸馏可靠？
- **Q2**：一旦这样的教师可用，on-policy SD 还是学习它的最佳方式吗？

## 二、核心方法拆解

![Figure 1 : Jupiter trains a self-teacher to reason as the student would. (a) Both teachers omit a 1 a_{1} . The untraine…](https://arxiv.org/html/2612.35406v1/teaser.svg)


Jupiter 的名字是 **JUdged PrIvileged TEacheR**。它的方法分两阶段：先训练特权自教师，再用教师教学生。

### 2.1 阶段一：用基座模型裁判“思维模式”

自教师 $\pi_{\phi}(\cdot\mid x,c)$ 从基座权重 $\theta_0$ 初始化，学生保持固定。对每个 hard 问题 $x$，教师采样 $n$ 条带参考解 $c=y^\star$ 的轨迹，并用 GRPO 更新，奖励是乘积项：

$$
r(x,y)=R(x,y)\cdot G(x,y)\cdot J(x,y).
$$

其中：

- $R(x,y)\in\{0,1\}$ 是最终答案或程序测试的 verifier 奖励；
- $G(x,y)$ 是 token 级相似度辅助项；
- $J(x,y)\in\{0,1\}$ 是语义裁判项。

$G$ 的形式为：

$$
G(x,y)=
\exp\!\left(-\lambda\,\left|\{t:\kappa_t>3\}\right|\right)
\cdot
\min\!\left(1,\frac{|y|}{L(x)}\right),
$$

其中 $\kappa_t$ 是教师带参考解分布与学生无参考解基座分布在该 token 处的分歧估计，$L(x)$ 是学生对 $x$ 自身尝试长度的中位数。这个项一方面惩罚教师与学生强分歧的 token，另一方面惩罚比学生自身尝试更短的轨迹，避免教师“跳步”。

真正的新意是 $J$。论文没有用更强的外部模型，而是用**冻结的基座模型自己当裁判**，对每条轨迹回答一组预先固定的 yes/no 问题。数学中四类典型 flag 是：

| Flag | 裁判问题 | 典型被 flag 片段 |
|---|---|---|
| External | 是否引用了外部给出的解或答案？ | “In the reference solution, they say…” |
| Answer first | 是否在推导前就陈述、假设或瞄准最终答案？ | “… perhaps 9. We want to prove that 9 is unavoidable.” |
| Target checking | 是否拿候选结果去对未推导出的目标值，或反复调整直到命中？ | “This matches the expected answer.” |
| Unsupported final | 最终答案是否不被自身推理支持？ | “since 834 appears in known puzzles, we go with that.” |

一条轨迹只有在所有问题都不触发 flag 时才得到 $J=1$。论文的关键观察是：**判断一条轨迹是否“像学生一样推出来”比从头解出这道题容易**，所以基座模型可以裁判那些它自己原本解不出的题。代码域也有对应问题清单，放在附录 Table 8。

### 2.2 阶段二：用训练后的教师教学生

教师训练好后，论文比较三条教学路径：

1. **On-policy SD from trained teacher**：学生自己采样，冻结教师 $\bar{\theta}=\phi$ 逐 token 打分，即前面的 $\mathcal{L}_{\mathrm{SD}}$。
2. **SFT（off-policy SD）**：在每个训练题上采样教师轨迹，保留最多两条“正确且通过 $J$”的轨迹，直接对基座学生做 SFT。
3. **SFT→OPD**：先 SFT 得到学生 $\pi_{\theta_{\mathrm{SFT}}}$，再把它作为教师 $\pi_T$，在原始基座模型自己的 rollout 上做 on-policy distillation：

$$
\mathcal{L}_{\mathrm{OPD}}(\theta)=
\mathbb{E}_{x\sim\mathcal{D}}
\mathbb{E}_{y\sim\pi_{\theta}(\cdot\mid x)}
\left[
\sum_{t=1}^{|y|}
D_{\alpha}\left(
\pi_T(\cdot\mid x,y_{<t})
\,\middle\|\,
\pi_{\theta}(\cdot\mid x,y_{<t})
\right)
\right].
$$

这里 OPD 的教师 $\pi_T$ 不看参考解，只对 SFT 学生的行为做 on-policy 校正。论文的工程判断是：当教师轨迹已经接近学生分布时，SFT 是强默认；当 SFT 引入分布偏移时，SFT→OPD 在原始模型自己的状态上做纠正，比直接模仿教师轨迹更稳。

## 三、关键实验与对比

![Figure 2 : On-policy SD with the untrained self-teacher on hard math (Qwen3-4B-Instruct-2507). (a) Pass@1 relative to th…](https://arxiv.org/html/2612.35406v1/sd_failure.svg)


实验主体是 Qwen3-4B-Instruct-2507，单节点 8×H100，采样预算 16,384 tokens。数学：从 InT、POPE、Polaris 清洗后选出 750 道 pass@64 为零的 hard 题，650 训练、100 留作 in-distribution，OOD 用 AIME 2025/2026 和 HMMT Nov 2025。代码：从 open-r1 选 2,635 道 pass@16 为零的 Codeforces 题，2,535 训练、100 留作 hard 测试，OOD 用 LiveCodeBench v6 的 131 道题。

### 3.1 硬数学：Jupiter+SFT 明显拉开差距

| 方法 | 硬数学 pass@16 | OOD 平均 pass@1 / pass@16 |
|---|---:|---:|
| GRPO 继续训练到 200 steps | 23.0 | 49.1 / 75.5 |
| Jupiter + on-policy SD | 34.8 | 52.3 / 76.6 |
| Jupiter + SFT | **43.1** | **53.0 / 79.7** |
| Jupiter + SFT→OPD | 37.2 | 52.5 / 79.7 |

论文正文明确说，Jupiter+SFT 在硬数学上的 pass@16 达到 43.1，接近继续 GRPO 的两倍；同时 OOD 平均也高于继续 GRPO。更重要的是，直接 SFT 参考解、Pedagogical RL 教师 SFT、未训练教师 on-policy SD 都出现明显退化：参考解 SFT 在 AIME/HMMT 上失败，Pedagogical RL 教师会学会“抄参考答案”，未训练教师 on-policy SD 则在 OOD 上崩溃。

### 3.2 竞赛编程：SFT→OPD 最稳

| 方法 | Codeforces hard pass@1 / pass@8 | LiveCodeBench v6 pass@1 / pass@8 |
|---|---:|---:|
| GRPO | 11.0 / 31.2 | 37.0 / 49.3 |
| Jupiter + on-policy SD | 13.5 / 32.0 | 36.7 / 52.3 |
| Jupiter + SFT | 13.3 / 33.8 | 36.9 / 51.8 |
| Jupiter + SFT→OPD | **15.0 / 34.4** | **38.8 / 54.6** |

论文指出，SFT→OPD 相比 GRPO 在 Codeforces pass@1 上提升 4.0 个百分点，在 LiveCodeBench pass@8 上提升 5.3 个百分点。这里也能看到 Q2 的答案：一旦教师被训练对，on-policy SD 不是唯一选择，SFT→OPD 反而在代码域最稳。

### 3.3 跨域迁移：SFT→OPD 修复分布偏移

| 训练域 → 测试域 | Jupiter+SFT | Jupiter+SFT→OPD |
|---|---:|---:|
| 数学训练 → 硬 Codeforces pass@1 / pass@8 | 10.6 / 30.1 | **13.6 / 31.2** |
| 代码训练 → 硬数学 pass@1 / pass@16 | 1.0 / 13.6 | **2.4 / 19.6** |

这组结果很能说明 SFT→OPD 的价值：即便目标域完全没训练过，SFT→OPD 也能把 SFT 引入的分布偏移部分拉回来，并在跨域 hard 题上超过单独 SFT。

### 3.4 教师训练过程的关键消融

- 论文报告，RL 开始时自裁判只接受约三分之一的教师正确轨迹，与未训练教师的观察一致；训练后通过率上升，正确轨迹的中位 $G$ 也上升。
- 代码域中 $G$ 在训练后期下降，论文归因于 judge pass rate 与 token-level similarity 之间的 trade-off。
- 这解释了为什么 $J$ 不能省：如果只优化 $G$，教师会学会“token 上像学生、语义上读答案”；如果只优化 $R$，教师会变成参考答案复读机；只有乘积 $R\cdot G\cdot J$ 才同时要求正确、接近学生分布、语义上不抄答案。

## 四、局限性与工程启示

### 4.1 实验条件边界

论文的实验边界很清楚，也很重要：

- 只验证了 **Qwen3-4B-Instruct-2507** 一个模型，且选择它是因为它是单一模式的后训练模型，不像混合 Qwen3 那样在 thinking/non-thinking 间切换；更大模型、混合模式模型、其他家族尚未覆盖。
- 只覆盖 **硬数学与竞赛编程** 两个可验证域。自裁判问题清单是领域相关、人工预先固定的；数学 4 个问题，代码另有 Table 8。迁移到开放域问答、agent、长程规划时，问题清单和 judge 可靠性都需要重新设计。
- hard 定义是 pass@64 或 pass@16 为零，训练池经过清洗和筛选；这保证了“RLVR 稀疏奖励”的严苛场景，但也意味着结论不一定直接外推到普通难度数据。
- 自裁判用的是冻结基座模型本身，没有用更强模型；论文认为判断比解题容易，但这仍是经验结论，不是理论保证。judge 的 false positive / false negative 会直接进入教师奖励。
- 计算与超参：8×H100、16k token 预算；数学教师从 GRPO 100 步后继续 100 步，代码教师从基座训练到 150 步；SFT 5 epochs，SFT→OPD 10 步，on-policy SD 100 步。复现时这些步数和数据配比不能忽略。

### 4.2 工程启示

对做 RL 推理和后训练团队的启发，可以归纳为四点：

1. **不要把“参考答案 SFT”当作难推理任务的默认解**。参考解的推理模式和学生自身模式差异很大，直接模仿会破坏 OOD 泛化。论文中参考解 SFT 在 AIME/HMMT 上失败就是直接反例。
2. **token-level 相似度只能当辅助项，不能当语义约束**。$G$ 可以惩罚 token 分歧和过短轨迹，但挡不住“先看答案再倒推”的整轨迹 hacking；需要一个显式的语义 judge。
3. **教师训练的目标是“正确且像学生”，不是“正确且像参考解”**。Jupiter 的乘积奖励 $R\cdot G\cdot J$ 实际上是在做三件事：verifier 保证正确，$G$ 保证分布接近，$J$ 保证思维模式不变形。
4. **教师可用后，优先考虑 SFT；有分布偏移时用 SFT→OPD 校正**。论文最反直觉也最实用的发现是：on-policy SD 不是万能默认，SFT 在教师轨迹足够“学生化”时更强；SFT→OPD 则把 SFT 的 off-policy 偏移拉回 on-policy 状态，跨域迁移尤其受益。

## 五、结论与判断

Jupiter 的贡献不在于发明一个新的 distillation loss，而在于把自蒸馏的瓶颈从“token 分布对齐”提升为“语义思维模式对齐”。它用一个很轻的基座自裁判，把“教师是否在像学生一样推理”变成可优化的二值信号，从而让特权教师既能利用参考答案，又不把答案泄漏成推理捷径。

我的独立判断是：**这篇论文最值得记住的不是“Jupiter 在硬数学上超过 GRPO”，而是它对 on-policy SD 的降权判断**。过去自蒸馏默认“on-policy 一定优于 off-policy SFT”，但论文说明，一旦教师被训练成“学生化教师”，SFT 就是强默认；真正的工程难点转移到教师筛选和分布偏移修复。Jupiter 的方法论价值大于单点指标：它提醒我们，在长 CoT 推理中，**监督信号的语义结构比 token 级密度更重要**。不过，这套方法目前依赖人工设计的 judge 问题清单和可验证域，能否扩展到开放域、多模态和更长程 agent 任务，仍是下一步最需要验证的边界。
