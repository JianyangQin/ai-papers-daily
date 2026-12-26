---
paper_id: '20261226_2612.41057'
arxiv_id: '2612.41057'
title: Nesterov Policy Optimization
title_zh: Nesterov 锚点如何驯服异步 RL：NPO 在推理增益与通用能力保持之间的再平衡
topic: 强化学习与推理
date: '2026-12-26'
source_type: auto
submitted_by: ''
summary_short: 异步 rollout、策略陈旧与训练–推理不匹配，使 LLM 的 off-policy RL 暴露尖锐权衡：GRPO/SC 类方法易出现精度塌缩与通用文本困惑度漂移，冻结
  \(\pi_0\) 锚点又限制任务上限。NPO 把 Policy Mirror Descent 的锚点改为 Nesterov 慢平均 + looka
matched_authors:
- 韦福如 (MSRA)
- 董力 (MSRA)
highlights: 🌟 关注学者：韦福如 (MSRA)、董力 (MSRA)
---

# Nesterov 锚点如何驯服异步 RL：NPO 在推理增益与通用能力保持之间的再平衡

> **核心摘要**：异步 rollout、策略陈旧与训练–推理不匹配，使 LLM 的 off-policy RL 暴露尖锐权衡：GRPO/SC 类方法易出现精度塌缩与通用文本困惑度漂移，冻结 \(\pi_0\) 锚点又限制任务上限。NPO 把 Policy Mirror Descent 的锚点改为 Nesterov 慢平均 + lookahead 的移动锚，并推导出行为策略 \(\mu\) 下的无重要性比、行为中心方差损失；在 Qwen3.6-35B-A3B 的 FP4 异步训练中，Countdown 达 83.98% Pass@1 且 \(\Delta\mathrm{PPL}=-0.04\)，Agentic 达 85.81% 且 \(\Delta\mathrm{PPL}=+0.04\)。我的判断：其真正价值不在又一个 clipping 技巧，而在“锚点几何 + 解析方差正则”的原则性设计；但单次运行、超参敏感与行为分布记录成本意味着它更像强工程范式，而非开箱即用的万能替代。

## 论文信息

- **标题**：Nesterov Policy Optimization
- **作者**：Yuzhong Zhao, Lingjie Jiang, Yilin Jia, Xun Wu, Daixuan Cheng, Tengchao Lv, Zhiliang Peng, Shaohan Huang, Li Dong, Lei Cui, Furu Wei
- **机构**：Microsoft Research（元信息同时列出 Tengchao Lv 与 https://aka.ms/GeneralAI）
- **提交日期**：2026-12-24
- **论文链接**：[https://arxiv.org/abs/2612.41057](https://arxiv.org/abs/2612.41057)
- **代码/项目链接**：[https://github.com/callsys/NPO](https://github.com/callsys/NPO)
- **研究方向**：强化学习与推理
- **特别标注**：🌟 关注学者：韦福如 (MSRA)、董力 (MSRA)

## 一、核心问题与动机

论文研究的不是理想化的 on-policy RLVR，而是现实部署中的 **off-policy LLM RL**：异步 actor–learner 管线让 rollout 来自若干更新之前的策略，产生 policy staleness；推理栈与训练栈的差异——尤其是量化——引入 training–inference mismatch；这些偏移会给每一步梯度注入相关噪声，把策略推离基座模型 \(\pi_0\)。

作者把现有方法的结构性软肋归为两类，这个诊断是全文最有价值的部分之一：

1. **单步稳定化不足以控制长程漂移。** PPO/GRPO 依赖重要性采样比值，策略陈旧和训练–推理不匹配会让比值远离 1，方差膨胀，clip 也可能失效。SC/TIS-SC 通过行为策略 \(\mu\) 下的 score centering 缓解单步 mismatch，但没有跨更新的持久锚点，噪声仍会随训练累积。
2. **锚点选择本身构成能力–遗忘权衡。** 无锚定的 GRPO、SC、TIS-SC 在 Countdown 上塌缩，GSPO、BPO 则随通用文本困惑度上升而丢失精度；但把锚点冻结在 \(\pi_0\) 又会在保护通用能力的同时，持续把策略拉回初始模型，压低任务性能上限。

![图1：无锚定、冻结锚与 NPO 移动锚的对比](https://arxiv.org/html/2612.41057v1/figs/fig1_teaser.png)

图1用示意方式概括了论文的核心动机：无锚定 RL 会漂向高困惑度区域并错过高奖励最优；冻结锚能保持通用能力但限制任务进展；NPO 则用移动的 Nesterov 锚抑制虚假漂移，同时向高奖励区域推进。换言之，论文要解决的不是“某一步梯度太大”，而是“长期优化轨迹该被什么参照系约束”。

## 二、核心方法拆解

### 1. 从 PMD 更新到移动锚点

NPO 在每一步 \(k\) 先做一次 Policy Mirror Descent 更新：在行为策略 \(\mu\) 采样的状态分布上，最大化高优势动作的期望收益，同时惩罚当前策略 \(\pi_\theta\) 与锚点策略 \(\pi_{\phi_k}\) 的 KL 散度：

\[
\theta_{k+1}=\arg\max_{\theta}\;
\mathbb{E}_{s\sim\mu}\Big[
\mathbb{E}_{a\sim\pi_{\theta}(\cdot\mid s)}\big[A^{\mu}(s,a)\big]
-D_{\mathrm{KL}}\big(\pi_{\theta}(\cdot\mid s)\,\|\,\pi_{\phi_k}(\cdot\mid s)\big)
\Big].
\]

锚点不是固定的 \(\pi_0\)，而是由慢平均 \(m_k\) 和 lookahead 共同构成：

\[
m_{k+1}=\beta m_k+(1-\beta)\theta_{k+1},
\qquad
\phi_{k+1}=\alpha\theta_{k+1}+(1-\alpha)m_{k+1}.
\]

其中 \(\beta\) 控制慢平均的记忆长度，约 \((1-\beta)^{-1}\) 次更新；\(\alpha\) 控制锚点向当前策略靠近的程度。论文给出一个很关键的几何关系：

\[
\theta_k-\phi_k=(1-\alpha)(\theta_k-m_k).
\]

因此，降低 \(\alpha\) 会增强向旧参数的拉回，但不会缩短锚点的长期记忆；而单纯降低 \(\beta\) 虽然也会让锚点更靠近当前策略，却会牺牲对更早迭代的记忆。消去 \(m_k\) 后，锚点递推可写成：

\[
\phi_{k+1}=\beta\phi_k+(1-\beta)\theta_{k+1}
+\alpha\beta(\theta_{k+1}-\theta_k),
\]

这正是“移动平均 + Nesterov 速度修正”的形式。

### 2. 为什么能得到无重要性比的损失

PMD 目标在固定状态下对动作分布是严格凹的。若最优更新可由 \(\pi_\theta\) 实现，则最优策略满足

\[
\pi_{\theta_{k+1}}(a\mid s)
=
\frac{\pi_{\phi_k}(a\mid s)\exp(A^{\mu}(s,a))}{Z_k(s)},
\]

其中 \(Z_k(s)\) 是难算的归一化常数。取对数后有

\[
\log\frac{\pi_{\theta_{k+1}}(a\mid s)}{\pi_{\phi_k}(a\mid s)}
-A^{\mu}(s,a)
=-\log Z_k(s).
\]

右侧与动作 \(a\) 无关。于是，在行为分布 \(\mu(\cdot\mid s)\) 下最小化左侧残差的方差，就能拟合 \(\pi_{\theta_{k+1}}\)，且不需要重要性比值 \(\pi_\theta/\mu\)。展开方差后得到“协方差奖励项 + 非负方差正则项”。定义行为中心化 log-ratio

\[
h_\theta(s,a)
=
\log\frac{\pi_\theta(a\mid s)}{\pi_{\phi_k}(a\mid s)}
-
\mathbb{E}_{v\sim\mu(\cdot\mid s)}
\left[
\log\frac{\pi_\theta(v\mid s)}{\pi_{\phi_k}(v\mid s)}
\right],
\]

最终训练损失为

\[
\mathcal{L}_{\mathrm{NPO}}(\theta;\phi_k)
=
\mathbb{E}_{x,\{y_i\}\sim\mu}
\left[
\frac{1}{N}\sum_{i,t}
\left(
-\hat A_i\,h_\theta(s_{i,t},a_{i,t})
+\frac{1}{2}\mathbb{E}_{v\sim\mu(\cdot\mid s_{i,t})}
\big[h_\theta(s_{i,t},v)^2\big]
\right)
\right],
\]

其中 \(\hat A_i\) 是组内中心化奖励，第二项直接在 logged behavior distribution 上计算，实际实现采用 top-\(K\) 加 tail 分组近似。

### 3. 梯度直觉与与 SC/BPO 的区别

论文的梯度分析指出，NPO 的梯度是“锚点调整后的优势”乘以“在行为策略 \(\mu\) 下中心化的 score”。当 \(\theta=\phi_k\) 时，锚点修正消失，退化为无锚点的 SC；与 BPO 同属 PMD 思路，但 BPO 是序列级、锚定最近策略的 KL，而 NPO 是 token 级、锚定 Nesterov 更新策略的解析方差正则。这个区别很重要：NPO 的“无重要性比”不是不需要行为策略信息，而是把稳定性从高方差比值转移到行为分布下的方差控制。

## 三、关键实验与对比

实验主干在 Qwen3.6-35B-A3B 上完成，训练 Countdown、Math 和 Agentic RL；异步 rollout 每 32 次策略更新同步一次权重，并用 W4A16、group size 128 模拟 FP4 量化带来的训练–推理不匹配。NPO 的 mean lag 在 Countdown、Math、Agentic 上分别为 2.73、1.64、5.85 个版本。评估时每实例采样 8 次、温度 1.0。

| 任务 | 指标 | 最强基线（论文报告） | NPO | 提升 | NPO \(\Delta\mathrm{PPL}\) |
|---|---|---|---:|---:|---:|
| Countdown | Pass@1 | GSPO 68.16% | 83.98% | +15.82 pp | -0.04 |
| AIME 24–26 | 平均 Pass@1 | TIS-SC 48.33% | 51.67% | +3.34 pp | -0.05 |
| Agentic RL | 平均成功率 | BPO 63.15% | 85.81% | +22.66 pp | +0.04 |

注：Countdown 的 83.98% 为论文报告峰值，最终 3,200 更新时 NPO 仍保持 82.42% Pass@1；AIME 的 51.67% 为最终更新平均；Agentic 为论文报告的平均成功率。

![图2：训练动态对比](https://arxiv.org/html/2612.41057v1/fig3_async06b_dynamics.png)

图2从左到右分别展示 Countdown、AIME 24–26 和 Agentic RL，三行分别是任务性能、通用文本困惑度和 actor 梯度范数。图中最重要的现象是：五类基线普遍“先上冲、后塌缩或漂移”，而 NPO 在较长时间内保持稳定改进；论文报告 NPO 的梯度范数中位数约在 0.14–0.16，基线则出现数量级震荡、尖峰或塌缩后的近零梯度。

最终阶段的对比更能说明问题。Countdown 训练到 3,200 更新时，NPO 仍有 82.42% Pass@1（PPL 6.53），GSPO 和 BPO 分别降到 32.52% 和 12.94%，GRPO、SC、TIS-SC 接近 0%，SC 的 PPL 漂到 8.52。AIME 上，所有基线在峰值后退化，最终落在 0.00%–31.25%；TIS-SC 虽峰值 48.33%，但 \(\Delta\mathrm{PPL}=+0.65\)，NPO 为 51.67% 且 \(\Delta\mathrm{PPL}=-0.05\)。Agentic RL 中，GRPO 峰值 49.54% 时 \(\Delta\mathrm{PPL}\) 已达 \(+63.21\)，PPL 一度冲到 464、结束时仍有 294；SC、TIS-SC、GSPO 到 3,200 更新时均塌缩到 0.00%，GSPO 的 PPL 漂到 18.56。NPO 在 ALFWorld、Sokoban、WebShop 上分别为 88.87%、88.67%、79.88%，均值 85.81%，\(\Delta\mathrm{PPL}=+0.04\)。

论文还做了一个容易被忽略但很关键的分解：用全局温度 \(\tau^*\) 校准后，把困惑度变化拆成“真实能力损失” \(\Delta\mathrm{PPL}^*\) 与“可通过温度缩放消除的输出锐化差距”。

![图3：遗忘与输出锐化分解](https://arxiv.org/html/2612.41057v1/fig_forgetting_decomp.png)

图3中实心柱是温度校准后的真实遗忘，斜线部分是全局温度缩放可移除的锐化差距。结果显示，SC 在 Countdown 和 AIME 上仍分别保留 \(+1.20\)、\(+1.21\) 的 \(\Delta\mathrm{PPL}^*\)，GRPO 在 Agentic 上保留 \(+82.20\)，GSPO 在 Agentic 上保留 \(+7.14\)；NPO 的最终 \(\Delta\mathrm{PPL}^*\) 在三个任务上都落在 \([-0.01,+0.10]\) 内。也就是说，NPO 压制的是真实能力退化，而不只是把 logits 整体调平。

## 四、消融与机制验证

消融在 Qwen3.5-2B 的 Countdown 上完成，使用 128 道 held-out 题、1,600 次策略更新，因此数值不能与 35B 主表直接横比。

| 变体 | Pass@1 (%) | Best@8 (%) | \(\Delta\mathrm{PPL}\) |
|---|---:|---:|---:|
| Base Model (\(\pi_0\)) | 0.29 | 1.48 | 0.00 |
| \(\beta=0.96,\alpha=0.90\) | 53.71 | 63.23 | +2.57 |
| \(\beta=0.999,\alpha=0.90\) | 62.70 | 76.68 | +1.16 |
| \(\beta=0.99,\alpha=0.50\) | 52.83 | 77.34 | +0.94 |
| \(\beta=0.99,\alpha=0.99\) | 23.93 | 47.26 | +1.91 |
| NPO 默认 \(\beta=0.99,\alpha=0.90\) | 64.55 | 77.51 | +1.78 |

消融清楚展示了两个旋钮的独立作用。缩短记忆（\(\beta=0.96\)）会同时损失精度并把 \(\Delta\mathrm{PPL}\) 推到 \(+2.57\)，PPL 最终达到 14.72；延长记忆（\(\beta=0.999\)）降低 \(\Delta\mathrm{PPL}\) 到 \(+1.16\)，但 Pass@1 略降至 62.70%。减小 lookahead（\(\alpha=0.50\)）增强拉回，\(\Delta\mathrm{PPL}\) 降到 \(+0.94\)，但任务进度变慢；把 \(\alpha\) 推到 0.99 则正则过弱，Pass@1 峰值仅 23.93%，随后塌缩到 1.76%，PPL 发散。默认 \((\beta,\alpha)=(0.99,0.90)\) 在测试变体中取得最高 Pass@1，说明论文的“移动锚”不是单点魔法，而是有明确时间尺度权衡的机制。

机制上，NPO 的解析方差正则等价于在 logit 空间约束 \(z_\theta-z_{\phi_k}\) 的方差；任何径向的 logit 膨胀 \(z_\theta=\gamma z_{\phi_k}\)（即温度锐化）都会付出二次惩罚。这一点解释了为什么 NPO 的 sharpening gap 接近 0.00–0.01 PPL，而 BPO 的采样序列级惩罚仍有 0.07–0.31 PPL 的锐化空间。我的判断是：这是论文最扎实的机制解释之一——它把“遗忘”拆成真实能力损失与输出分布锐化，并说明 PMD 方差项确实能同时约束二者。

## 五、局限性与工程启示

**边界条件要看清。** 论文每个配置只报告一次训练运行，评估采样 8 次、温度 1.0；AIME 每年仅 30 题，Agentic 每环境 64 题；FP4 是 W4A16、group size 128 的模拟量化，并非真实 FP4 训练栈；超参 \((\beta,\alpha)=(0.99,0.90)\) 跨任务固定，但消融显示该权衡对超参明显敏感。因此，这些结果足以证明 NPO 在论文设定下很强，但还不能说它在所有异步 RL 系统中“免调参”。复现时至少应补多 seed、不同 lag 分布和真实量化 kernel 的验证。

**工程上最值得借鉴的三点：**

1. **把长程漂移控制放在 clipping 之前。** 继续细化 ratio clip 只能缓解单步方差，解决不了无锚点系统的累积漂移；移动锚点是一个更接近问题本质的参照系设计。
2. **用行为中心方差损失替代高方差重要性比。** NPO 的损失只需 logged behavior distribution 上的 log-ratio 期望与方差，不乘 \(\pi_\theta/\mu\)；但代价是必须可靠保存 rollout 时的行为分布，并用 top-\(K\)+tail 近似期望。
3. **遗忘评估要温度校准。** 只看原始 PPL 会把“输出变尖”误判为能力遗忘；论文的 \(\Delta\mathrm{PPL}^*\) 分解值得所有 RLVR 团队纳入常规监控。

**适用场景与保留意见。** NPO 最适合异步 actor–learner、策略陈旧明显、训练–推理存在量化或栈差异，同时又要求保持通用文本能力的 RLVR 管线。如果系统无法可靠记录行为策略 \(\mu\) 的分布，或者训练严格 on-policy、mismatch 很小，NPO 的解析方差项会失去关键输入，收益需要重新验证。总的来说，我认可这篇论文的方向：它没有继续在重要性比值上打补丁，而是把锚点从静态正则变成带记忆和前瞻的几何对象；但它不是超参无关的万能药，团队落地前应先在小模型上扫清 \(\beta/\alpha\) 的时间尺度，再谈大规模收益。
