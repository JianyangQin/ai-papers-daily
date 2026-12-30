---
paper_id: '20261230_2612.45238'
arxiv_id: '2612.45238'
title: Reinforcement Learning for Diffusion LLMs via Energy-Based Gibbs Alignment
title_zh: DGA：绕开不可算边际似然，用能量排序与加权扩散对齐 dLLM 的强化学习
topic: 强化学习与推理
date: '2026-12-30'
source_type: auto
submitted_by: ''
summary_short: 掩码扩散大模型（dLLM）的序列边际似然需要对所有去噪排列路径积分，导致标准策略梯度难以直接使用，树搜索或均值场近似又带来开销与偏差。DGA
  将 dLLM 的 RL 改写为 Gibbs 分布匹配，用“对比能量排序”学习相对质量，再用“重要性加权扩散对齐”更新策略，从而不显式计算 $\log p_\theta(x|q)$
matched_authors:
- 刘洺堉 (NVIDIA)
highlights: 🌟 关注学者：刘洺堉 (NVIDIA)
---

# DGA：绕开不可算边际似然，用能量排序与加权扩散对齐 dLLM 的强化学习

> **核心摘要**：掩码扩散大模型（dLLM）的序列边际似然需要对所有去噪排列路径积分，导致标准策略梯度难以直接使用，树搜索或均值场近似又带来开销与偏差。DGA 将 dLLM 的 RL 改写为 Gibbs 分布匹配，用“对比能量排序”学习相对质量，再用“重要性加权扩散对齐”更新策略，从而不显式计算 $\log p_\theta(x|q)$。在匹配 rollout 预算下，DGA 在 Sudoku、Countdown、GSM8K、MATH500（256）和 MBPP 上取得最佳 Pass@1，较最强基线最高提升 34.2 分，GSM8K 训练耗时 7.4 小时，低于 Diffu-GRPO 的 9.0 小时和 d-TreeRPO 的 14.5 小时。我的判断是：这条“能量排序 + 重加权扩散损失”的路线在方法学上更贴合 dLLM 的结构，但当前证据主要来自可验证奖励的推理/代码任务，尚不能视为通用 RLHF 银弹。

## 论文信息

- **标题**：Reinforcement Learning for Diffusion LLMs via Energy-Based Gibbs Alignment
- **作者**：Yijia Fan, Jing Yang, Mingyu Liu, Kaitong Cai, Jian Wang, Keze Wang, Jusheng Zhang
- **机构**：Sun Yat-sen University；Snap Inc.
- **提交日期**：2026-12-28T17:47:34Z
- **论文链接**：https://arxiv.org/abs/2612.45238
- **代码/项目链接**：https://github.com/waltstephen/DGA
- **研究方向**：强化学习与推理
- **特别标注**：🌟 关注学者：刘洺堉 (NVIDIA)

## 一、核心问题与动机

自回归 LLM 的强化学习之所以工程上可行，关键不在于 RL 算法本身，而在于序列对数概率可以被链式法则精确分解：

$$
\log p_\theta(x|q)=\sum_{t=1}^{L}\log p_\theta(x_t|x_{<t},q).
$$

有了这个可微、可估计的 $\log p_\theta$，PPO、GRPO 等策略梯度方法才能稳定工作。但掩码扩散语言模型（如 LLaDA）的生成过程是并行去噪，序列边际似然需要边缘化所有可能的去噪排列路径：

$$
p_\theta(x|q)=\mathbb{E}_{\pi\sim\mathrm{Unif}(S_L)}
\left[\prod_{l=1}^{L}p_\theta(x_{\pi_l}|x_{\pi_{<l}},q)\right].
$$

这条积分在长度较大时不可精确计算，因而 $\nabla_\theta \log p_\theta(x|q)$ 也无法直接获得。旧方法的软肋正来自这里：

- **d-TreeRPO 类方法**：用树搜索 rollout 估计结构优势，但训练和推理开销大；
- **Diffu-GRPO、VRPO 类方法**：用均值场近似或代理概率绕开边际似然，但概率估计偏差会进入梯度，带来优化不稳定；
- **统一困境**：dLLM 的 RL 不能简单照搬 AR 模型的“对数概率 + 策略梯度”范式。

DGA 的出发点是一个重要转向：既然精确的 $\log p_\theta(x|q)$ 不可得，能否只建模样本之间的**相对质量**？能量函数不需要归一化常数，天然适合做相对排序；而排序信号又可以转成重要性权重，用来重加权标准的掩码扩散损失。这样，RL 被改写为分布匹配问题，而不是对不可算边际似然求梯度。

## 二、核心方法拆解

### 2.1 从策略梯度到 Gibbs 分布匹配

DGA 采用 control-as-inference 视角，把最优目标策略定义为奖励指数重加权后的 Gibbs 分布：

$$
\pi^*(x|q)=\frac{1}{Z^*(q)}p_{\text{prior}}(x|q)
\exp\left(\frac{R(x,q)}{\tau}\right),
$$

其中 $\tau$ 是温度，$Z^*(q)$ 是归一化常数。为了近似这个目标，DGA 在当前扩散策略 $p_\theta$ 上引入一个可学习的残差能量 $E_\phi(x,q)$：

$$
\pi_{\text{joint}}(x|q;\theta,\phi)
=\frac{1}{Z_{\text{joint}}(q)}
p_\theta(x|q)\exp\left(-E_\phi(x,q)\right).
$$

然后最小化联合策略与最优 Gibbs 分布之间的 reverse KL：

$$
\min_{\theta,\phi}\mathbb{E}_{q\sim\mathcal{Q}}
\left[D_{\mathrm{KL}}\left(\pi_{\text{joint}}(\cdot|q)\|\pi^*(\cdot|q)\right)\right].
$$

直接优化仍受制于 $Z_{\text{joint}}$ 和 $Z^*$。论文将其转成等价的变分最大化目标 $\mathcal{J}(\theta,\phi)$，并采用坐标上升：固定 $\theta$ 学能量 $\phi$，再固定 $\phi$ 更新策略 $\theta$。这一步是 DGA 的结构核心——它把“不可算的对数概率梯度”拆成两个可操作的子问题。

### 2.2 第一阶段：对比能量排序

固定策略 $\theta$ 后，DGA 不直接回归奖励，而是把能量模型当作偏好模型。对同一 prompt $q$ 采样 $K$ 条轨迹 $\{x_i\}$，用 verifier 得到奖励 $R_i$，构造偏好对 $\mathcal{P}(q)=\{(i,j)|R_i>R_j\}$。假设偏好概率服从 Bradley–Terry 模型：

$$
P(x_i\succ x_j|q)
=\sigma\left(\frac{E_\phi(x_j,q)-E_\phi(x_i,q)}{\beta}\right),
$$

则能量模型通过最小化负对数似然学习：

$$
\mathcal{L}_{\text{Energy}}(\phi)
=-\mathbb{E}_{q}\mathbb{E}_{(i,j)\in\mathcal{P}(q)}
\left[\log\sigma\left(
\frac{E_\phi(x_j,q)-E_\phi(x_i,q)}{\beta}
\right)\right].
$$

这个目标只依赖能量差，具有平移不变性，因此避开了 partition function。学到的能量近似满足 $E_\phi(x,q)\approx -R(x,q)+c(q)$（至多差一个尺度）。换言之，能量模型把稀疏、不可微的 verifier 奖励，压成了一个可微的连续标量，为后续策略更新提供 dense shaping signal。

![图1：DGA 框架概览。上半部分为第一阶段，通过对比能量排序近似奖励景观；下半部分为第二阶段，用能量模型导出的重要性加权梯度对齐掩码扩散过程。](https://arxiv.org/html/2612.45238v1/dga_pipeline.png)

图 1 的关键信息是“两阶段解耦”：第一阶段只学相对排序，不碰不可算的序列概率；第二阶段只做加权扩散对齐，不直接求策略梯度。这样避免了树搜索式 rollout 和均值场代理概率带来的额外复杂度。

### 2.3 第二阶段：重要性加权扩散对齐

固定能量 $\phi$ 后，DGA 对 $\theta$ 的梯度仍包含 score-function 项；论文推导出显式项与 $\nabla_\theta \log Z_{\text{joint}}$ 抵消，得到：

$$
\nabla_\theta \mathcal{J}
=\mathbb{E}_{q}\mathbb{E}_{x\sim\pi_{\text{joint}}}
\left[\left(g(x,q)-\bar{g}(q)\right)
\nabla_\theta \log p_\theta(x|q)\right],
$$

其中

$$
g(x,q)=\frac{R(x,q)}{\tau}
+\log\frac{p_{\text{prior}}(x|q)}{p_\theta(x|q)}
+E_\phi(x,q).
$$

但 $\pi_{\text{joint}}$ 难以直接采样，且 $\log p_\theta(x|q)$ 仍不可算。DGA 用当前策略 $p_{\theta_{\text{old}}}$ 作为提议分布做自归一化重要性采样（SNIS）：对每个 prompt 采样 $K$ 个候选，计算实用分数

$$
S_i=R(x_i,q)+w_f F(x_i)-\lambda_E z_i,
$$

其中 $F$ 是格式项，$z_i$ 是组中心化并裁剪后的归一化能量。Gibbs 权重为

$$
w_i=\frac{\exp(S_i/\eta)}{\sum_{j=1}^{K}\exp(S_j/\eta)},
\qquad
A_i=K w_i-1\approx\frac{S_i-\bar{S}}{\eta}.
$$

最后，DGA 不直接对不可算的 $\log p_\theta$ 求梯度，而是用 $A_i$ 重加权标准的掩码扩散损失：

$$
\min_\theta \mathcal{L}_{\text{Align}}(\theta)
=\mathbb{E}_q\sum_{i=1}^{K}\tilde{A}_i
\cdot\mathbb{E}_{t,m}\left[
\mathcal{L}_{\text{MDM}}(x_i,q,t,m;\theta)
\right].
$$

对 $\tilde{A}_i\ge 0$ 的候选，这等价于负 ELBO；对 $\tilde{A}_i<0$ 的候选，论文使用 ELBO 与证据上界 EUBO 的等量混合来降低其似然。直观上，DGA 不是把梯度直接乘到“序列对数概率”上，而是把重要性权重乘到每个掩码 token 的交叉熵损失上，从而把概率质量推向低能量、高奖励区域。

### 2.4 工程实现：符号权威与稳定化

DGA 的实际实现有几个值得注意的细节：

- **能量进入权重的时机**：训练前 10 次迭代后能量才参与权重，避免早期能量未学好时污染策略；
- **权重裁剪**：归一化能量裁剪到 $[-c,c]$，论文取 $c=2.5$；
- **verifier 符号权威**：对权重做符号约束

$$
\tilde{A}_i=
\begin{cases}
\max(A_i,0),&R_i>\bar{R},\\
\min(A_i,0),&R_i<\bar{R},\\
A_i,&R_i=\bar{R}.
\end{cases}
$$

也就是说，能量只能在同一奖励裁决内调整权重幅度，不能翻转 verifier 的正负判断。这个设计很关键：它防止能量模型在早期“带偏”策略，同时在所有 rollout 奖励相同的组里，能量成为唯一的学习信号。

- **可选 trust region**：论文还给出掩码位置上的局部 KL 惩罚，但主实验使用 $\lambda=0$，消融显示 $\lambda=0.05$ 反而降分；
- **监控 ESS**：用 $\mathrm{ESS}=1/\sum_i w_i^2$ 监控 Gibbs 权重是否退化。

实验配置上，DGA 使用 LLaDA-8B-Instruct，LoRA rank $r=128$、$\alpha=64$；能量模型共享策略 backbone，但使用独立 LoRA $r=32$ 和 completion 均值池化隐状态上的 MLP head。每个 prompt 采 $K=8$ 条 rollout，每次迭代 256 条 rollout，内层更新 $\mu=4$ 次；Sudoku 按 cell 赋权，并采用 4 个前缀、每个前缀 4 条 completion 的共享前缀 rollout。

## 三、关键实验与对比

### 3.1 主结果：推理任务增益大，但不是全面碾压

论文在 LLaDA-8B-Instruct 上比较 Diffu-GRPO、VRPO、wd1、d-TreeRPO 与 DGA，所有方法共享各任务的 rollout 预算：GSM8K 61,440、MATH 52,736、Countdown 38,400、Sudoku 45,568、代码 15,360 条完成 rollout。评价指标为 greedy decoding 下的 Pass@1，block length 32，去噪步数为生成长度的一半。

| 方法 | Sudoku 256 | Countdown 256 | GSM8K 256 | GSM8K 512 | MATH500 256 | MATH500 512 | HumanEval 256 | MBPP 256 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| LLaDA-8B-Instruct | 6.9 | 17.6 | 76.6 | 80.0 | 33.0 | 35.8 | 32.9 | 40.5 |
| + Diffu-GRPO | 16.5 | 23.0 | 79.7 | 81.3 | 36.2 | 39.4 | 35.4 | 39.7 |
| + VRPO | 8.7 | 18.0 | 79.7 | 81.1 | 32.2 | 37.2 | 35.4 | 42.8 |
| + wd1 | 57.4 | 59.0 | 78.5 | 78.8 | 33.4 | 36.4 | 36.0 | 42.4 |
| + d-TreeRPO | 57.3 | 32.0 | 77.9 | 80.4 | 34.8 | 36.4 | – | – |
| **+ DGA** | **91.6** | **76.6** | **82.9** | **83.4** | **36.6** | 38.2 | 34.8 | **45.9** |

关键读数：

- **Sudoku**：DGA 达到 91.6%，较最强基线 wd1 的 57.4% 提升 **34.2 分**，较 base 提升 84.7 分；
- **Countdown**：76.6%，较 wd1 的 59.0% 提升 **17.6 分**；
- **GSM8K**：256/512 分别达到 82.9%/83.4%，较最佳基线提升 **3.2/2.1 分**；
- **MATH500**：256 长度下 36.6% 为最佳，但 512 长度下 38.2% 低于 Diffu-GRPO 的 39.4%；
- **HumanEval**：DGA 34.8%，低于 wd1 的 36.0% 和 Diffu-GRPO/VRPO 的 35.4%，并非最佳；
- **MBPP**：45.9%，较最佳基线 VRPO 的 42.8% 提升 **3.1 分**，较 base 提升 5.4 分。

因此，论文摘要中“最高提升 34.2 分”对应的是 Sudoku 上相对最强基线的增益；DGA 的强项集中在约束满足类逻辑任务和部分数学/代码任务，而不是所有 benchmark 全面领先。这一点在解读时需要保持克制。

效率方面，论文报告 GSM8K 上 DGA 训练耗时 **7.4 小时**，低于 Diffu-GRPO 的 **9.0 小时**和 d-TreeRPO 的 **14.5 小时**；推理时使用普通直接采样，不需要树搜索。这与方法设计一致：DGA 去掉了对序列对数概率的显式估计，也避免了树搜索 rollout 的重型开销。

### 3.2 训练稳定性：验证精度平滑上升，熵无突降

![图2：GSM8K 训练动态（61,440 条 rollout）。DGA 将验证精度从 80.6% 提升到 87.0%，Diffu-GRPO 峰值 83.6%；DGA 策略熵平滑下降，归一化奖励保持在 0.73–0.81。](https://arxiv.org/html/2612.45238v1/optimized_training_plot.svg)

图 2 显示，在 GSM8K 全预算训练中，DGA 的验证精度从 80.6% 上升到峰值 **87.0%**，而 Diffu-GRPO 峰值只有 **83.6%**；从 15k rollout 之后，DGA 在每次评估中都高于 Diffu-GRPO 的最佳 checkpoint。DGA 的归一化训练奖励始终维持在 **0.73–0.81**，而 Diffu-GRPO 早期需要先学会答案格式，约 15k rollout 后才到 0.6–0.7。DGA 的策略熵从 **0.28** 平滑降到 **0.10 nats/token**，没有突然塌缩，说明能量加权目标在探索与利用之间保持了较平滑的过渡。这比单点 accuracy 更能说明训练稳定性。

### 3.3 能量景观与消融：能量是“稠密平滑器”，但收益依赖任务

![图3：能量分数分布与真实奖励。错误样本（灰色）平均能量为 3.88，正确样本（橙色）平均能量为 0.20，呈现明显分离。](https://arxiv.org/html/2612.45238v1/energy_correlation_scatter.svg)

论文从最终 DGA 策略在 GSM8K 上采样 2,000 条轨迹（250 个开发 prompt，每个 8 条，温度 0.9），用能量模型打分并与真实正确性标签对比。图 3 显示：错误样本平均能量 **3.88**，正确样本平均能量 **0.20**，分离清晰；能量与正确性 Pearson 相关系数为 **-0.67**，最低能量四分位的准确率达到 **100.0%**，而全部轨迹平均为 **86.0%**。这说明学到的能量不是随机噪声，而是与任务正确性有强语义关联的连续代理信号。

| 消融变体 | GSM8K Acc. | ΔAcc. | 奖励标准差 $\sigma_R$ | 平均 ESS | Failure Mode |
|---|---:|---:|---:|---:|---|
| Full DGA | 83.4 | – | 0.048 | 93.5% | None |
| w/o Energy Model | 83.6 | +0.2 | 0.044 | 96.5% | None |
| + Masked KL ($\lambda=0.05$) | 82.9 | -0.5 | 0.048 | 91.3% | None |
| w/o Weight Clipping | 82.3 | -1.1 | 0.049 | 93.4% | None |

消融结果给出几个重要判断：

1. **权重裁剪是 GSM8K 上最重要的组件**：去掉后准确率下降 1.1 分，说明符号权威与幅度裁剪对控制重要性权重方差很关键；
2. **掩码 KL trust region 并非默认有益**：加入 $\lambda=0.05$ 后准确率下降 0.5 分，ESS 从 93.5% 降到 91.3%，支持主实验取 $\lambda=0$；
3. **能量模型在 GSM8K 上不是主要增益源**：去掉能量后 GSM8K 反而 +0.2，说明当 verifier 已能提供足够对比信号时，能量模型的边际价值有限；
4. **能量模型在“无正确 rollout”的组里价值突出**：论文指出 Countdown 和 Sudoku 分别有 **32%** 和 **11%** 的训练组没有任何正确 rollout，此时能量是唯一能区分 rollout 的信号；去掉能量后，Countdown 从 76.6% 降到 71.1%，Sudoku 从 91.6% 降到 90.3%。这印证了能量模型作为“稀疏离散奖励的稠密平滑器”的定位，而不是在所有任务上无条件加分。

## 四、局限性与工程启示

### 4.1 实验条件边界

这篇论文的证据边界需要明确：

- **模型与训练配置单一**：主实验围绕 LLaDA-8B-Instruct，LoRA 微调，NVIDIA B200 训练；结论是否能迁移到其他 dLLM 架构、全参数训练或更大模型，论文未覆盖；
- **奖励来源是可验证 verifier**：Sudoku、Countdown、数学和代码任务都有明确正确性信号，适合构造偏好对和符号权威权重；开放域对话、人类偏好、非可验证奖励场景尚未验证；
- **任务级结果并非全面领先**：MATH500 512 长度和 HumanEval 上 DGA 没有超过最佳基线，说明“能量排序 + 加权扩散对齐”不是无条件优于所有 dLLM RL 方法；
- **Sudoku/Countdown 的巨大增益可能包含任务结构因素**：Sudoku 按 cell 赋权、共享前缀 rollout 等实现细节，与约束满足任务高度匹配；把这一增益外推到一般推理任务需要谨慎；
- **计算效率结论限于论文报告**：GSM8K 上 7.4 小时 vs 9.0/14.5 小时是具体配置下的结果，不能直接等同于所有任务上的训练成本优势；推理端“直接采样”是明确优势，但训练端仍需额外能量模型与排序开销。

### 4.2 工程启示

对做 dLLM RL 的团队，DGA 最值得借鉴的不是某个超参数，而是四个组合设计：

1. **不要硬算不可算的边际似然**：如果目标模型是掩码扩散，优先考虑“相对质量建模 + 重加权扩散损失”，而不是强行构造代理 $\log p_\theta$；
2. **把 verifier 的符号权威保留下来**：能量模型只调整权重幅度，不翻转奖励正负判断，这是一条很实用的安全阀，能显著降低早期能量模型带偏策略的风险；
3. **权重裁剪与 ESS 监控应成为默认组件**：消融中 weight clipping 的收益最大，说明重要性采样方差控制比复杂 trust region 更关键；
4. **能量模型的价值在“无对比组”**：当一组 rollout 全错或全对时，verifier 无法提供排序，能量模型才真正发挥稠密信号作用；如果任务奖励本身已经密集，不必期待能量模型带来大幅增益。

### 4.3 总体判断

DGA 的方法论价值大于单点 benchmark 数字。它把 dLLM 的 RL 从“对不可算边际似然求策略梯度”转向“学习相对能量排序，再用重要性权重对齐掩码扩散损失”，这条路径与掩码扩散的生成结构更匹配，也解释了为什么它能在不依赖树搜索的情况下取得稳定训练和直接采样推理。与此同时，当前结果更像是在**可验证推理任务上的强对齐方案**：Sudoku/Countdown 的增益非常突出，GSM8K 稳定提升，但 MATH500 512 和 HumanEval 并未占优，能量模型的收益也明显依赖任务是否存在“无正确 rollout”的稀疏组。因此，DGA 值得作为 dLLM RL 的强基线认真复现，但不应被解读为通用 RLHF 的终局方案。
