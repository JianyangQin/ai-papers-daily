---
paper_id: '20261225_2612.38896'
arxiv_id: '2612.38896'
title: Environment-Free Learning from Agent Trajectories with Bottleneck Upsampling
title_zh: 环境不可重建，智能体如何从“走不到终点”的轨迹里学会后半程——CDUP 瓶颈上采样深度解读
topic: Agent 智能体
date: '2026-12-25'
source_type: auto
submitted_by: ''
summary_short: '部署轨迹可以免费获得，但环境往往不可重建；已有上下文蒸馏能从轨迹经验中自蒸馏，却因弱部署策略很少到达任务后期阶段，导致学生“前面会走、后面不会做”。CDUP
  用 LM agent 把轨迹切成有序阶段，按 episode reach 定位第一个低到达率瓶颈，并在固定总训练预算下对瓶颈及之后状态上采样；在 WebShop '
matched_authors:
- Bryan Hooi (NUS)
highlights: 🌟 关注学者：Bryan Hooi (NUS)
---

# 环境不可重建，智能体如何从“走不到终点”的轨迹里学会后半程——CDUP 瓶颈上采样深度解读

> **核心摘要**：部署轨迹可以免费获得，但环境往往不可重建；已有上下文蒸馏能从轨迹经验中自蒸馏，却因弱部署策略很少到达任务后期阶段，导致学生“前面会走、后面不会做”。CDUP 用 LM agent 把轨迹切成有序阶段，按 episode reach 定位第一个低到达率瓶颈，并在固定总训练预算下对瓶颈及之后状态上采样；在 WebShop 上 Llama-3.2-3B 成功率从 2.3% 提到 18.8%，ScienceWorld 从 21.4% 提到 38.3%。我的判断：这不是复杂的新训练范式，而是对训练状态分布的一次精准纠偏，机制简单、证据链完整，但前提是任务能被可靠分段且瓶颈真实存在，不能替代对日志覆盖面的根本治理。

## 论文信息

- **标题**：Environment-Free Learning from Agent Trajectories with Bottleneck Upsampling
- **作者**：Shuyao Xu, Xinyu Zhu, Wei-Lin Chen, Zhepei Wei, Rongcan Pei, Kunjun Li, Tongyan Hu, Bryan Hooi, Yu Meng
- **机构**：University of Virginia；National University of Singapore；Stanford University；University of California, Berkeley
- **提交日期**：2026-12-23T11:40:32Z
- **论文链接**：https://arxiv.org/abs/2612.38896
- **代码/项目链接**：https://github.com/tim-siu/cdup
- **研究方向**：Agent 智能体
- **特别标注**：🌟 关注学者：Bryan Hooi (NUS)

## 一、核心问题与动机：不是教师不会，而是学生没在后期状态上练过

论文讨论的是**环境自由学习**：给定部署策略已经收集好的轨迹，不再回到环境执行动作、观察反馈或收集新 rollout，能否让智能体变强。这个设定很现实：生产环境可能 proprietary、涉及真实用户、动作有副作用，重建成本极高；而 RL 和在线轨迹蒸馏都要求重新与环境交互。

自然的替代方案是**重标轨迹**：在每个状态 \(s\) 上，让一个教师模型给出“这里本应怎么做”，再训练学生只在普通 prompt 下复现教师行为。近期工作把教师取自轨迹本身——将轨迹总结成经验 \(c\)，用部署模型在经验条件下的行为作为**自教师** \(\pi_0(\cdot\mid s,c)\)。监督式版本是上下文蒸馏（CD），在线版本是 on-policy context distillation（OPCD）。

问题在于：这套方法在不同基准上的收益极不均匀。论文的 Table 1 显示，CD 在 ALFWorld 上几乎追平上下文教师（Llama \(+1.6\)、Qwen \(-1.7\) 点），但在 WebShop 上落后 \(38.1\) 和 \(14.1\) 点，在 ScienceWorld 上落后 \(34.9\) 和 \(30.4\) 点。

作者把原因追溯到了**轨迹的状态覆盖偏差**。弱部署策略大部分步数耗在任务前段，很少到达后段；而标准训练对每个状态均匀采样，于是后期阶段的状态只按其在轨迹中出现的频率获得训练。以 WebShop 为例，Llama-3.2-3B 的 1,440 个部署 episode 中只有 33 个打开商品页；商品页因此成为瓶颈，训练数据里只有几十个商品页状态，均匀训练花在它们上的预算不到 1%。结果学生策略能打开商品页（97.7%）、能选选项（96.1%），但只有 7.0% 点击“buy now”；而上下文教师有 99.2% 会执行购买动作。教师知道在商品页该做什么，学生却没在这些状态上被充分训练。

这就是论文的核心诊断：**训练瓶颈不在教师能力，而在训练状态分布**。在不能回到环境补状态的设定下，DAgger 式增广不可行；但可以改变“每个已记录状态被训练多少次”。

## 二、核心方法拆解：从“自教师重标”到“按瓶颈重分配预算”

### 2.1 问题设定与自蒸馏目标

给定部署策略 \(\pi_0\) 留下的轨迹集合 \(\mathcal D=\{\tau^{(1)},\dots,\tau^{(N)}\}\)，每条轨迹记录每一步的 prompt \(s_t\)、响应 \(y_t\) 和最终结果 \(R\)。状态 \(s\) 是序列化 prompt，包含任务、近期历史、当前 observation 和可选动作；训练时不能执行动作，但可以读取轨迹、总结经验、在任意状态查询模型。评估时策略只看到普通 prompt。

经验 \(c\) 可以来自原始轨迹、摘要或任务指导，也可以由另一个模型生成。自教师是部署模型在经验条件下的版本 \(\pi_0(\cdot\mid s,c)\)。CD 在每个状态上让自教师采样一条包含推理和动作的响应 \(y\)，从不执行；无效动作响应被丢弃。学生 \(\pi_\theta\) 只在普通 prompt 上训练复现该响应：

\[
\mathcal L_{\rm CD}(\theta)
=\mathbb E_{s\sim\mathcal D}\big[-\log\pi_\theta(y\mid s)\big],
\qquad
y\sim\pi_0(\cdot\mid s,c).
\]

OPCD 则让学生自己采样 \(y\sim\pi_\theta(\cdot\mid s)\)，由冻结的自教师在经验条件下给每个 token 打分：

\[
r_k=\log\pi_0(y_k\mid s,c,y_{<k})-\log\pi_\theta(y_k\mid s,y_{<k}),
\]

\[
\mathcal L_{\rm OPCD}(\theta)
=-\mathbb E_{s\sim\mathcal D,\;y\sim\pi_\theta(\cdot\mid s)}
\left[\sum_k \operatorname{sg}(r_k)\log\pi_\theta(y_k\mid s,y_{<k})\right],
\]

其中 \(\operatorname{sg}\) 停止梯度。它最小化的是从学生到自教师的 token-level reverse KL 的采样估计。

### 2.2 任务阶段、episode reach 与瓶颈

CDUP 的关键不是改损失函数，而是改**每个状态被使用的次数**。它先用一个 LM agent 阅读轨迹，提出有序任务阶段 \(1,\dots,K\)，并写一个分类器，根据动作发生前的交互把每个状态 \(s_{it}\) 分到阶段 \(z_{it}\)。

对第 \(i\) 条轨迹，令 \(M_i\) 为它到达的最远阶段；阶段 \(j\) 的 **episode reach** 定义为到达该阶段的 episode 比例：

\[
\rho_j=\frac{1}{N}\sum_{i=1}^N \mathbf 1[M_i\ge j].
\]

一个 episode 无论在某阶段停留多久都只计一次；到达更后阶段也计入更早阶段。给定阈值 \(\eta\)，**瓶颈**是第一个 reach 低于 \(\eta\) 的阶段，瓶颈状态集合为：

\[
j^\star=\min\{j:\rho_j<\eta\},
\qquad
\mathcal B=\{s_{it}:z_{it}\ge j^\star\}.
\]

其余状态记为 \(\bar{\mathcal B}\)。这一步把“哪些状态稀缺”从直觉变成了可计算统计量。

### 2.3 固定预算下的瓶颈上采样

设均匀训练总 pass 数为 \(V\)，论文中记上采样比例为 \(\alpha\)（默认 \(\alpha=8\)）。CDUP 保持总预算 \(V\) 不变，将预算重新分配给瓶颈状态和其余状态：

\[
V_{\mathcal B}
=\min\left\{
\left\lfloor
V\cdot\frac{\alpha|\mathcal B|}
{\alpha|\mathcal B|+|\bar{\mathcal B}|}
\right\rceil,\;
V-|\bar{\mathcal B}|
\right\},
\qquad
V_{\bar{\mathcal B}}=V-V_{\mathcal B}.
\]

其中上界 \(V-|\bar{\mathcal B}|\) 保证每个非瓶颈状态至少有一个 pass；论文称该 cap 在其设置中不绑定。组内均匀分配。对应的训练目标为：

\[
\mathcal L_{\rm CDUP}(\theta)
=\frac{1}{V}\left[
\frac{V_{\mathcal B}}{|\mathcal B|}
\sum_{s\in\mathcal B}\ell(s)
+
\frac{V_{\bar{\mathcal B}}}{|\bar{\mathcal B}|}
\sum_{s\in\bar{\mathcal B}}\ell(s)
\right],
\quad
\ell(s)=-\log\pi_\theta(y\mid s).
\]

当 \(\alpha=1\) 时退化为普通 CD/均匀训练；\(\alpha>1\) 时瓶颈状态每个状态大约获得 \(\alpha\) 倍 pass。它不新增数据、不接触环境，只改训练次数，因此可以直接套到 OPCD 或外部专家教师上。

算法可以概括为三步：**LM agent 分段并定位瓶颈 → 固定总预算重分配 → 用 CD/OPCD/外部教师损失训练**。默认所有四个主设置都用 \(\eta=10\%\)、\(\alpha=8\)。

## 三、关键实验与对比：固定预算下，CDUP 把成功率推过瓶颈

实验使用两个 3B 指令模型 Qwen2.5-3B-Instruct 和 Llama-3.2-3B-Instruct，在 ALFWorld、WebShop、ScienceWorld 上验证。同一模型同时是部署策略、自教师、学生初始化和无训练 base；只有经验摘要和任务阶段由更强的 GPT-5.6 Sol 生成，以模拟实际部署中开发者用更强模型分析轨迹。训练用学习率 \(10^{-5}\)、有效 batch 64、每个状态两遍；主表每单元 384 个 held-out episode。ALFWorld 上均匀训练已追平上下文教师，因此不做上采样。

主结果如下，表中数字为百分数，“成功 / 得分”对应 WebShop 的 exact success / task score，“成功 / 进展”对应 ScienceWorld 的 exact success / progress：

| 模型 / 基准 | 指标（%，成功 / 得分或进展） | 上下文教师 | CD | CDUP（本文） |
|---|---|---:|---:|---:|
| Llama-3.2-3B / WebShop | 成功 / 得分 | 40.4 / 66.2 | 2.3 / 3.4 | **18.8 / 37.3** |
| Qwen2.5-3B / WebShop | 成功 / 得分 | 21.9 / 43.0 | 7.8 / 25.3 | **10.9 / 40.4** |
| Llama-3.2-3B / ScienceWorld | 成功 / 进展 | 56.3 / 66.7 | 21.4 / 53.4 | **38.3 / 60.2** |
| Qwen2.5-3B / ScienceWorld | 成功 / 进展 | 45.8 / 62.0 | 15.4 / 46.1 | **25.3 / 52.8** |

论文摘要按未四舍五入数值报告：WebShop 上 CDUP 相对 CD 提升 16.4 个百分点（Llama）和 3.1 个百分点（Qwen），ScienceWorld 上提升 16.9 和 9.9 个百分点。表中一位小数显示下 Llama WebShop 为 2.3→18.8，与摘要口径存在四舍五入差异。Qwen WebShop 的增益主要体现在 task score：25.3→40.4，而成功率只从 7.8 到 10.9；这说明瓶颈上采样让策略更接近完成购买，但未必每个模型都能跨过最终成功门槛。

![图2：各任务阶段的 episode reach 与最终成功率。阴影标出瓶颈及其后续阶段；CDUP 在瓶颈之后继续推进，而不是停在瓶颈。](https://arxiv.org/html/2612.38896v1/funnel.svg)

图 2 的关键信息是“策略走到哪一步”。WebShop 的五个阶段是 search、results page、product page、option selected、purchase；ScienceWorld 是 search、focus、pick up、box’s room、move issued。CD 和 CDUP 到达瓶颈的比例接近，但 CDUP 在瓶颈之后继续推进：Llama-3.2-3B 在 WebShop 上的购买尝试从 7.0% 提高到 57.6%，最终成功率从 2.3% 到 18.8%。这支持论文的机制解释：CDUP 不是让学生更会“走到商品页”，而是让它在商品页之后真正学会选选项和下单。

论文还报告，增益在多个训练种子上保持，CDUP 在四组设置中均高于 CD 和 OPCD；在 Llama-3.1-8B 与 Qwen2.5-7B 上，CD 本身更强，CDUP 仍在四组设置中把成功率提高 3.6 到 13.8 点（附录 F.1）。这说明方法不只对 3B 弱模型有效，但主实验规模仍是文本环境和较小模型。

## 四、消融与机制验证：增益来自“选对状态”，不是简单的不均匀训练

CDUP 同时做了两件事：给特定状态更多训练，以及让训练分布变得不均匀。消融需要回答：增益到底来自“选对瓶颈状态”，还是“只要不均匀就行”？

![图3：强调哪些状态、如何强调的对照。随机状态对照把 CDUP 的额外 pass 数给等量随机非瓶颈状态；loss weighting 保持均匀训练但调整每个状态的总权重。](https://arxiv.org/html/2612.38896v1/control.svg)

图 3 对应的核心结论是：

| 变体 | 关键观察 |
|---|---|
| 随机状态对照 | 在四组模型–基准上，成功率与 CD 的差距都在 2 点以内；CDUP 在 WebShop Llama 和 ScienceWorld 两个模型上超过对照，Qwen WebShop 主要体现为得分 40.4 对 20.9 |
| Loss weighting | 四组都优于 CD；在 ScienceWorld Llama 和 WebShop Qwen 上接近 CDUP，在另外两组明显落后。CDUP 选择“重复采样”是因为它更稳定 |
| Balanced sampling | 不需要阈值和比例，让每个阶段占相同训练份额；ScienceWorld 上约等于 CDUP，WebShop 上明显更差。原因是它忽略阶段内状态数量，可能把少数状态重复过度，或挤占其他阶段所需训练 |
| 阈值与比例扫描 | 附录 D.2 扫描 \(\eta\) 与 \(\alpha\)；默认 \(\eta=10\%\)、\(\alpha=8\)。图 4 显示存在一段阈值区间会选择同一个瓶颈 |

![图4：部署轨迹任务阶段的 episode reach（对数尺度）。阴影带是选出与 \(\eta=10\%\) 相同瓶颈的阈值范围，实心标记对应瓶颈阶段。](https://arxiv.org/html/2612.38896v1/threshold.svg)

图 4 说明阈值选择有一定稳健性：只要 reach 曲线的下降位置清晰，\(\eta\) 在一段范围内变化不会改变瓶颈。但它同时也暴露了方法的前提——任务阶段必须能被合理定义，且 reach 曲线确实存在明显“断层”。如果阶段划分错误或到达率平缓下降，瓶颈定位就会变得敏感。

论文还验证了瓶颈上采样不绑定于 CD。Llama-3.2-3B 的 WebShop OPCD 在均匀训练下成功/得分为 2.6/7.9，上采样后为 6.5/20.0。外部教师 Spark-1.5B 的设置更强：

| 训练数据 / 设置（学生 Qwen2.5-3B） | 成功 / 得分 | 说明 |
|---|---:|---|
| 教师模型 Spark-1.5B | 58.6 / 70.4 | 教师自身作为参照 |
| 教师轨迹 SFT | 44.8 / 66.0 | 在教师自己的轨迹上训练 |
| 教师响应重标部署状态 | 2.1 / 13.9 | 均匀训练 |
| + 瓶颈上采样 | **20.6 / 33.3** | \(\alpha=8\) |
| + 随机状态对照 | 1.8 / 13.5 | 同预算 |

这里只有 50 个教师响应位于瓶颈及之后阶段；均匀训练在 32,064 个总 pass 中只给它们 100 个 pass。上采样到 \(\alpha=8\) 后变成 783 个 pass，成功率从 2.1% 到 20.6%，而随机状态对照仍为 1.8%。这组实验是全文最有说服力的证据：**当后期状态极端稀缺时，同样的教师信号，仅靠重新分配训练次数就能释放出大量价值**。

## 五、局限性与工程启示：先画 reach 曲线，再谈上采样

论文的边界需要说清楚。主实验是 3B 模型、文本基准、每单元 384 个 held-out episode；经验摘要和阶段划分由更强的 GPT-5.6 Sol 完成，而不是让小模型自分析。这符合“前沿模型部署、开发者用强模型分析日志”的实际设定，但也意味着 CDUP 的效果部分依赖一个可靠的外部分析器。若阶段划分错误，或任务没有清晰的有序子目标，瓶颈定义会失效。

此外，固定总预算意味着给瓶颈更多 pass 就必然减少其他状态的训练。极端稀疏时，上采样可能变成对少量状态的反复重复，带来过拟合或方差；论文中外部教师设置只有 50 个瓶颈后响应，却被上采样到 783 个 pass，这既是收益来源，也是风险来源。阈值 \(\eta\) 和比例 \(\alpha\) 仍是超参数；balanced sampling 在 ScienceWorld 上接近 CDUP、在 WebShop 上明显更差，说明“如何强调瓶颈”还没有唯一答案。最后，“环境自由”不等于零成本：仍需存储轨迹、总结经验、调用教师模型和 LM agent 分段，只是不重新执行环境动作。

对工程团队而言，最值得借鉴的不是“默认 \(\alpha=8\)”，而是一个诊断流程：记录每步完整 prompt、动作和结果；按任务阶段画 episode reach 曲线；检查策略是否停在某个低到达率阶段；在固定预算下对该阶段及之后状态重采样；同时做随机状态对照，确认增益不是“训练不均匀”本身造成。若日志中后期状态极少，上采样只能放大已有信号；若根本没有足够信号，仍需外部教师、主动探索或更强部署策略。

**一句话判断：CDUP 是日志驱动后训练中一笔低成本、可复现的“训练预算重分配”，适合作为第一把手术刀；但它修补的是状态分布，不是日志覆盖面的根。先画 reach 曲线，再决定是否上采样。**
