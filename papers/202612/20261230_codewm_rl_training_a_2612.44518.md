---
paper_id: '20261230_2612.44518'
arxiv_id: '2612.44518'
title: 'CodeWM-RL: Training a Small Language Model to Write Executable World Models
  from Verifier Feedback'
title_zh: 别让世界模型只会“走格子”：CodeWM-RL 用效果分层奖励与规划器感知选择训练可执行世界模型
topic: 世界模型与可控仿真环境
date: '2026-12-30'
source_type: auto
submitted_by: ''
summary_short: 论文抓住的可执行世界模型训练痛点很具体：随机探索日志高度偏斜、目标奖励极稀疏，标准 SFT/GRPO 的“精确回放”奖励会奖励忽略稀有交互的
  no-op 捷径，且更准的转移预测不等于更好的规划。CodeWM-RL 把程序拆成状态程序与结果程序，用效果分层回放奖励训练状态程序、用不经过 RL 的 SFT
  适配器写结果程序
matched_authors:
- 宋阳秋 (港科大)
matched_affiliations:
- DeepSeek (深度求索)
- 清华大学
highlights: 🌟 关注学者：宋阳秋 (港科大) · 🏛️ 关注机构：DeepSeek (深度求索)、清华大学
---

# 别让世界模型只会“走格子”：CodeWM-RL 用效果分层奖励与规划器感知选择训练可执行世界模型

> **核心摘要**：论文抓住的可执行世界模型训练痛点很具体：随机探索日志高度偏斜、目标奖励极稀疏，标准 SFT/GRPO 的“精确回放”奖励会奖励忽略稀有交互的 no-op 捷径，且更准的转移预测不等于更好的规划。CodeWM-RL 把程序拆成状态程序与结果程序，用效果分层回放奖励训练状态程序、用不经过 RL 的 SFT 适配器写结果程序，再用规划器感知选择过滤“能拟合日志但规划器用不了”的候选。论文报告 Qwen3.5-4B 的 held-out Test 闭环成功率从 SFT 的 36.3% 提到 44.2%，33 个主任务总体成功率从 31.8% 提到 47.7%，在奖励消融中将 Test 有效 pickup 准确率从 uniform 奖励的 1.9% 提到 81.6%。我的判断是：这篇论文的真正贡献不是“又一个 RL 写代码”，而是把可验证奖励的代理目标错位拆成了可操作的三件事；但它目前仍牢牢限定在确定性符号状态、短时规划与离散动作的边界内。

## 论文信息

- **标题**：CodeWM-RL: Training a Small Language Model to Write Executable World Models from Verifier Feedback
- **作者**：Jiaxin Bai, Jiaxuan Xiong, Weizhi Fei, Hao Shi, Hongjun Xu, Yufei Li, Yisen Gao, Haoyu Huang, Zhongwei Xie, Hong Ting Tsang, Boyi Zhang, Qiao Xiao
- **机构**：Hong Kong Baptist University；Tsinghua University；The Hong Kong University of Science and Technology；The Hong Kong University of Science and Technology (Guangzhou)
- **提交日期**：2026-12-30
- **论文链接**：https://arxiv.org/abs/2612.44518
- **代码/项目链接**：https://github.com/HKBU-KnowComp/CodeWM-RL
- **研究方向**：世界模型与可控仿真环境
- **特别标注**：🌟 关注学者：宋阳秋 (港科大) · 🏛️ 关注机构：DeepSeek (深度求索)、清华大学

## 一、核心问题与动机

可执行世界模型的目标很直接：给定环境状态 $s$ 与动作 $a$，程序预测下一状态 $s'$、奖励与终止标志，规划器再沿着这个程序做搜索。相比神经世界模型，程序化世界模型的优势是能从少量 episode 推断、可回放定位错误、可被反例修复，并能直接交给规划器使用。论文的问题设定是：只给一个未知环境的简短随机探索日志 $\mathcal{T}_{\text{fit}}$，让一个 4B 级小模型写出自包含 Python 世界模型，再让规划器在新种子上完成任务。

旧路线有两个结构性软肋。第一，直接 prompt 大模型为每个环境重新写程序，成本高且不稳定；第二，想用“回放日志”作为免费 verifier 来训练小模型，会遇到代理目标错位。论文把失败归因于三点。

**其一，精确回放奖励会奖励捷径。** 随机探索日志中移动与无操作步骤占主导，pickup、drop、toggle 等交互只占很小比例。论文统计，在来自 21 个 MiniGrid 训练环境的 63 份日志中，只有 8.8% 的转移触发了对象交互，Validation 上为 11.6%。一个“只学会移动、忽略 pickup/drop/toggle”的 no-op 捷径，在 held-out 转移上可以正确 90.3%，但规划器永远打不开门。更糟的是，逐字段准确率会给“复制未变化字段”部分得分，进一步压缩交互程序与捷径之间的奖励差距，最终出现论文所称的 **advantage inversion**：GRPO 给捷径的优势反而大于有小错误但真正建模交互的程序。动作平衡也不能根治，因为失败的 pickup 尝试远多于有效 pickup。

**其二，状态监督与奖励监督极不对称。** 日志中的每一步都能监督状态如何变化，但随机动作很少触发目标奖励；论文的 24 个 MiniGrid 训练日志中有 16 个不含正奖励。于是 replay RL 能改善状态预测，却会侵蚀 SFT 从 mission 文本学到的奖励先验。一个共享适配器在 DoorKey-6x6 上可以做到 99.6% 状态准确率，却只有 0% 控制成功率，因为它的 outcome 程序从不预测目标奖励。

**其三，更好的转移预测不等于更好的规划。** 规划器依赖的恰恰是平均准确率掩盖的稀有交互与奖励事件。按日志拟合度选程序，可能选中“从不预测奖励”的死程序对，也可能选中“过度预测奖励”的宽松规则，后者会被规划器利用。论文主表中，有四个模型的 Test 转移准确率高于 CodeWM-RL，但总体闭环成功率仍落后 11 到 16 个百分点，这就是准确率—规划鸿沟的直接证据。

![图1：任务与动机。给定未知环境的少量日志，4B LLM 写出分解式 Python 世界模型，经回放检查后交给规划器在新种子上使用；移动步骤主导日志时，SFT 修复容易停滞，uniform replay reward 会学出 no-op 捷径，而效果分层奖励保留稀有交互。](https://arxiv.org/html/2612.44518v1/fig_task.svg)

图 1 把论文的动机压缩得很清楚：问题不是“程序能不能拟合日志”，而是“程序能不能让规划器在新种子上完成任务”。图中对比了三种训练信号下的行为：SFT 在 repair 阶段容易复读旧程序；标准 SFT+RL 在 uniform replay reward $D_{\text{unif}}$ 下学出忽略交互的 no-op 捷径；CodeWM-RL 用效果分层奖励 $D_{\text{eff}}$ 保留稀有交互。这个对比也解释了为什么论文不直接优化“平均转移准确率”。

## 二、核心方法拆解

### 1. 问题设定与分解式合成

环境暴露符号状态 $s$，通常是包含 agent 坐标、朝向、携带物、二维网格、mission 字符串等字段的类型化字典；同时暴露动作集或动作范围、奖励与终止标志。模型拿到的是字段类型和动作范围的 schema，以及由 8 条随机 episode、每条至多 80 步组成的探索日志 $\mathcal{T}_{\text{fit}}$，约 13 到 640 条转移；它看不到环境名称和规则方程。输出是自包含 Python 代码，运行在只允许 `math` 模块的沙箱中。

CodeWM-RL 把世界模型分解为两个顺序程序：

- **状态程序** `StateModel`：实现 `predict_state(s, a)`，预测下一状态 $s'$；
- **结果程序** `OutcomeModel`：实现 `predict_outcome(s, a, s')`，预测奖励与终止，并可通过 `reset` 保留历史依赖目标所需的内存。

合成时，prompt 把 $\mathcal{T}_{\text{fit}}$ 概括为按动作分组的逐转移状态差分；离散动作按动作分组，连续动作按动作分位数采样。每个阶段最多 4 轮，反馈包括逐字段准确率和最多 6 个反例；每轮取 $\mathcal{T}_{\text{fit}}$ 准确率最高的程序。除非使用树搜索，每个环境每阶段采样 4 个候选，即 Best-of-N，共 16 次调用。连续状态环境中的浮点字面量会用多起点最小二乘拟合到 $\mathcal{T}_{\text{fit}}$，只在提升拟合准确率时保留。

规划器是领域无关的。离散状态用 BFS，最多扩展 900 个节点、深度 35、折扣 0.99；每步递增 1 的时钟字段从 visited-state key 中排除，但保留 outcome 程序的内存。连续状态、离散动作用 random-shooting MPC：64 条 rollout、35 步 horizon，一半 rollout 将每个动作重复 8 步；预测状态与观测偏离时重置到观测并重新规划。BFS 找不到正奖励时先执行一个 fallback 动作；每步都有负奖励时允许提前终止。论文主结果使用这个“修订版规划器”。

SFT 阶段用 LoRA 适配器，rank $r=32$、scaling $\alpha=64$，作用于所有 attention 与 MLP 投影；训练 11,138 个样本，其中超过 96% 来自 10 个程序化世界家族，其余是 40 条经验证的 DeepSeek-V3 教师轨迹重复 10 倍，来自 12 个与评测不相交的 MiniGrid 训练环境。没有 SFT 时，Qwen3.5-4B 在 Test 上有 30% 的轮次无法编译；SFT 将编译率提升到 93.4%。

### 2. 效果分层回放奖励

标准回放奖励的核心问题是“按转移平均”。设 $f$ 是状态程序，$\mathrm{acc}(f;\mathcal{S})$ 是它在转移集合 $\mathcal{S}\subseteq\mathcal{T}_{\text{fit}}$ 上精确预测的比例。uniform reward $D_{\text{unif}}$ 混合了 $\mathrm{acc}(f;\mathcal{T}_{\text{fit}})$ 与逐字段平均准确率；动作平衡奖励也只是按动作再平均一次。它们都容易被频繁移动步骤主导，并且给“复制未变化字段”部分得分。

论文的做法是先忽略 **时钟字段**：在 $\mathcal{T}_{\text{fit}}$ 中每一步都精确加 1 的整数字段。然后给每条转移打效果标签：

$$
e =
\begin{cases}
1, & \text{动作改变了其他字段}\\
0, & \text{动作没有改变其他字段}
\end{cases}
$$

动作 $a$ 与效果标签 $e$ 组成分组 $\mathcal{T}_{a,e}$。对非空分组集合 $\mathcal{G}$，效果分层奖励定义为：

$$
D_{\mathrm{eff}}(f)=\frac{1}{|\mathcal{G}|}\sum_{(a,e)\in\mathcal{G}}\mathrm{acc}(f;\mathcal{T}_{a,e})
$$

这个公式的关键有两点。第一，每个非空 action–effect 组等权，因此一次稀有的有效 pickup 与大量普通移动一样重要；第二，去掉了逐字段部分得分，no-op 捷径不能再靠“复制不变字段”拿分。论文报告，在 63 份 MiniGrid 日志中，移动-only 捷径在精确性奖励前可拿到 0.758，而完整程序为 0.800，差距只有 0.042；动作平衡只把差距拉到 0.066，效果分层把差距拉大到 0.160，约 3.8 倍。作者也强调，效果分层不需要环境元数据，只用日志本身就能定义分组。

GRPO 阶段对状态程序的奖励由编译奖励、稠密回放分数 $D(f)\in[0,1]$ 和 $\mathcal{T}_{\text{fit}}$ 精确拟合奖励组成；repair 轮还奖励相对上一轮的准确率提升，并惩罚与上一轮完全相同的程序。效果分层只替换其中的 $D(f)$，SFT 权重、prompt 与 GRPO 设置不变。对 outcome prompt，GRPO 用 outcome accuracy 奖励；但论文随后发现 RL 会侵蚀稀疏奖励先验，因此最终系统不让 RL 接管结果程序。

![图3：CodeWM-RL 总览。效果分层奖励给每个 action–effect 组等权，no-op 捷径漏掉两个有效 pickup 时得分从 0.87 降到 0.67；冻结骨干分别加载 GRPO 适配器与 SFT 适配器；规划器乐观检查拒绝规划器无法到达奖励的候选，并由规划器闭环执行。](https://arxiv.org/html/2612.44518v1/fig_method.svg)

图 3 展示了最终系统的三个关键设计：效果分层奖励改变的是分组权重，而不是简单调大奖励尺度；同一个冻结骨干加载两个轻量适配器，GRPO 适配器负责状态程序，SFT 适配器负责结果程序，额外权重约 35 MB 且不增加调用；选择阶段不是只看日志拟合，而是检查候选程序对规划器是否“有奖励可追”。

### 3. 阶段解耦与规划器感知选择

论文把“状态程序”和“结果程序”分开训练，理由不是工程洁癖，而是监督信号不对称。每条日志转移都能教状态变化，但随机动作很少触发奖励，因此 outcome 程序的奖励规则必须依赖 SFT 从 mission 文本学到的先验。如果让 RL 或共享适配器更新 outcome，RL 会把 mission-conditioned 奖励规则替换成拟合 buffer 的通用启发式，规划器就失去目标。最终方案是在同一冻结骨干上加载两个 LoRA 适配器：GRPO 适配器写状态程序，SFT 适配器写结果程序，后者不经过 RL 更新。

选择器也分两级。状态候选按 $D_{\mathrm{eff}}(f)$ 与 $\mathrm{acc}(f;\mathcal{T}_{\text{fit}})$ 的平均排序，短代码打破平局。结果候选按 $\mathcal{T}_{\text{fit}}$ 上的普通 outcome accuracy 排序，而不是 macro-average；论文称之为 **precision-preserving ranking**。原因是正奖励在日志中极稀疏，macro-average 会让一两个奖励事件主导排序，偏向“奖励预测过多”的程序，例如把打开任何颜色的门都判为奖励，规划器会利用这种假阳性。平局时再用 informative reward/termination 事件上的平均准确率与长度打破。

最后是 **planner-optimism filtering**：从 $\mathcal{T}_{\text{fit}}$ 的初始状态跑 BFS，如果选中的程序对无法到达高于最常见奖励值的奖励，就切换到 best near-tied 中“规划器能到达奖励”的状态/结果程序。这个检查专门处理“死程序对”：日志里没有目标奖励时，一个从不预测奖励的程序可能拟合得最好，但对规划器毫无用处。

## 三、关键实验与对比

实验覆盖 33 个主评测环境：11 个 BabyAI、10 个 MiniGrid、7 个符号 arcade/crafting、5 个 Gymnasium 物理与表格控制环境；另有 9 个未见 BabyAI 任务组成 Extra-Test。所有评测任务与训练世界不相交。主指标是修订版规划器下的闭环成功率，取三次 GRPO 运行平均，无法编译的草稿按 0% 计。主表使用 Qwen3.5-4B 非思考模式、2048 token 上限、每阶段 16 次调用。

| 方法 | Test 转移准确率 | Val 控制 (%) | Test 控制 (%) | All 控制 (%) |
|---|---:|---:|---:|---:|
| Random policy | – | 12.1 | 11.1 | 11.5 |
| DeepSeek-V3 671B zero-shot | 0.981 | 60.7 | 61.6 | 61.2 |
| Qwen3.5-4B Best-of-N | 0.553 | 10.7 | 12.1 | 11.5 |
| + WorldCoder | 0.522 | 10.0 | 20.5 | 16.1 |
| + GIF-MCTS | 0.559 | 15.7 | 23.2 | 20.0 |
| SFT Best-of-N | 0.799 | 25.7 | 36.3 | 31.8 |
| SFT + GIF-MCTS | 0.760 | 30.0 | 34.7 | 32.7 |
| Uniform reward, shared† | 0.752 | 36.0 | 29.6 | 32.3 |
| Action-balanced, shared† | 0.783 | 35.7 | 27.7 | 31.1 |
| Action-balanced + GIF-MCTS† | 0.810 | 34.3 | 36.8 | 35.8 |
| Effect-stratified, shared† | 0.800 | 34.3 | 37.7 | 36.3 |
| Effect-stratified + GIF-MCTS† | 0.805 | 33.3 | 31.4 | 32.2 |
| **CodeWM-RL†** | 0.792 | **52.4** | **44.2** | **47.7** |
| CodeWM-RL + GIF-MCTS† | 0.781 | 45.7 | 36.3 | 40.3 |

注：All 汇总 Validation 与 Test；† 表示三次训练运行平均；DeepSeek-V3 671B 为每任务一次调用的 zero-shot 参考。

主表有三个值得注意的结论。第一，在相同 16 次/阶段预算下，base 模型上的 test-time search 远低于训练后模型；WorldCoder 与 GIF-MCTS 的预算大量耗在语法错误上。第二，SFT 把 Test 控制从 12.1% 拉到 36.3%，但 CodeWM-RL 进一步到 44.2%，总体从 31.8% 到 47.7%，约为 GIF-MCTS 的 2.4 倍、WorldCoder 的 3.0 倍。第三，GIF-MCTS 并不总是加分：它把 SFT 的 Val 从 25.7% 提到 30.0%，却把 Test 从 36.3% 降到 34.7%；加到 CodeWM-RL 上也在两个 split 都下降，虽然 arcade 从 37.5% 提到 51.7%，但抵不过 grid 损失。更重要的是，四个 Test 转移准确率高于 CodeWM-RL 的模型——从 0.799 的 SFT 到 0.810 的 action-balanced+GIF-MCTS——总体控制仍落后 11 到 16 个百分点，直接说明“预测更准”不等于“规划更好”。

奖励消融进一步验证 no-op collapse 的诊断：

| 变体 | Val pickup (%) | Val 控制 (%) | Test pickup (%) | Test 控制 (%) | All 控制 (%) |
|---|---:|---:|---:|---:|---:|
| CodeWM-RL | 84.2 | 52.4 | 81.6 | 44.2 | 47.7 |
| w/ action-balanced | 38.1 | 40.5 | 30.4 | 37.7 | 38.9 |
| w/ uniform reward | 9.7 | 38.3 | 1.9 | 30.0 | 33.5 |
| w/o RL (SFT) | 30.9 | 25.7 | 23.6 | 36.3 | 31.8 |

在 uniform 奖励下，每次运行都塌缩到 movement-only 捷径，后期捷径率可达 51.7%，而效果分层为 14.1%；动作平衡在不同运行间不稳定；效果分层在所有运行中都避免塌缩，并把 Test 有效 pickup 准确率从 uniform 的 1.9% 提到 81.6%。论文还做了单因素消融，结论是“分层”和“去掉逐字段部分得分”两者都需要。

![图4：no-op collapse 及其解决。左图比较 17 个 SFT no-op 捷径与 44 个交互候选在三种回放奖励下的平均 GRPO 优势；右图给出 Test 上逐动作网格准确率，对应表3的四行，RL 柱为三次训练运行平均。](https://arxiv.org/html/2612.44518v1/fig_noop_collapse.svg)

图 4 的左图解释了优势反转：在 uniform 与 action-balanced 奖励下，17 个捷径中有 16 个获得正优势，而效果分层把符号反转；右图则显示效果分层不仅恢复总体准确率，还恢复了 pickup 这类稀有交互的逐动作准确率。这就是为什么论文反复强调：精确 replay 作为 verifier 并不自动等于正确的训练信号。

阶段解耦与选择器的消融也支撑方法设计：

| 变体 | Val 控制 (%) | Test 控制 (%) | All 控制 (%) |
|---|---:|---:|---:|
| CodeWM-RL | 52.4 | 44.2 | 47.7 |
| w/o planner-aware selection | 50.0 | 33.5 | 40.5 |
| w/ shared RL adapter | 34.3 | 37.7 | 36.3 |
| w/o RL (SFT) | 25.7 | 36.3 | 31.8 |

共享 RL 适配器时，Val 只有 34.3%，原因是 outcome 程序被 RL 侵蚀；保留冻结 SFT 适配器写 outcome，在加入选择器前就把 Val 提到 50.0%，总体从 36.3% 提到 47.7%。规划器感知选择则把解耦后的 Test 从 33.5% 提到 44.2%，All 从 40.5% 提到 47.7%；同样的选择检查对 SFT 没有帮助，说明它是在 RL 提供强状态程序后才真正产生收益。论文还报告，把三次运行的候选池合并后 Val 从 52.4% 降到 47.9%，这是 proxy overoptimization 的直接迹象：在代理指标上过度挑选会伤害真实规划。

跨模型与迁移方面，论文报告增益可迁移到 Llama-3.1-8B，但其状态 RL 只能在程序化世界上跑，因为 MiniGrid 日志会抹掉它的 SFT 交互模板。推理模式下 Qwen3.5-9B 的 CodeWM-RL 在 Test 达到 64.0%，高于 trace-SFT 的 57.9% 与 zero-shot DeepSeek-V3 671B 的 61.6%，在 9 个 Extra-Test 上平均 88.5%；不过 Validation 三次运行均值 56.4% 比 trace-SFT 低 0.7 个百分点，其中一次运行因 outcome 更新缩短 CartPole 推理而降到 40.0%。这些结果说明方向成立，但还不是全面碾压。

## 四、局限性与工程启示

论文的局限性写得很克制，也基本决定了它的适用边界。第一，环境是确定性的，状态是紧凑的符号字典；要扩展到随机动力学或像素观测，需要概率程序或 object-centric 前端。第二，训练集中在 grid 与程序化世界，零样本迁移到不熟悉的外部机制仍有限。第三，闭环控制使用短时 BFS 与离散动作的 random-shooting MPC，长时任务如 MountainCar 和连续动作控制留给未来工作。第四，zero-shot 前沿模型在 Validation 上仍领先，Llama-3.1-8B 结果和若干附录消融是单次运行。第五，由于随机探索很少看到目标奖励，outcome 程序本质上依赖 SFT 先验而不是 replay RL；这也意味着方法对 mission 文本质量和 SFT 教师轨迹很敏感。

对做可控仿真环境与可执行世界模型的团队，这篇论文有几条直接可借鉴的工程启示。

**不要把“转移平均准确率”直接当 RL 奖励。** 只要日志里移动步骤占主导，精确 replay 就会奖励忽略稀有交互的捷径。效果分层是一个成本很低的修正：从日志里识别时钟字段，按动作与是否改变状态分组，组间等权，并去掉逐字段部分得分。它不需要环境标签，适合任何“日志偏斜 + 因果事件稀疏”的程序合成任务。

**让不同程序部分接受不同监督信号。** 状态程序适合 replay RL，结果程序适合保留 SFT 先验；一个共享适配器会把奖励规则冲掉。两个 LoRA 适配器共享冻结骨干只增加约 35 MB 权重且不增加调用，是性价比很高的解耦方式。这个思路可以推广到任何“稠密可验证信号 + 稀疏奖励/规则先验”的程序学习系统。

**选择器要模拟下游使用方式，而不是模拟日志拟合。** 结果程序用 precision-preserving ranking 抑制假阳性奖励，再用 BFS 做 reachability 检查过滤“死程序对”；这两步直接对应规划器会不会被假奖励骗、会不会根本没有奖励可追。工程上，如果下游是搜索器或控制器，候选选择就应该至少跑一次轻量下游可达性检查，而不是只看 loss 或平均准确率。

**评估必须闭环。** 论文最有说服力的不是 Test 转移准确率 0.792，而是四个更高转移准确率的模型在闭环控制上仍落后 11 到 16 个百分点。对于世界模型，单步预测准确率是必要但不充分的指标；只要程序会被规划器链式调用，就应该把闭环成功率作为主指标。

**适用场景判断。** CodeWM-RL 更适合“状态可符号化、动力学确定性、动作离散、任务短时、需要从少量随机日志快速合成可修复程序”的环境，例如网格交互、符号 arcade、简单 crafting、表格控制。它不适合直接当作像素级、随机动力学、连续动作或长时程任务的世界模型方案。论文的真正普适教训是：在可验证奖励 RL 中，verifier 的“精确”不等于对下游任务“有用”；奖励分组、阶段解耦与下游感知选择，必须一起设计。
