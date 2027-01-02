---
paper_id: '20270102_2612.51113'
arxiv_id: '2612.51113'
title: 'Sign-Symmetric Perturbation Credit for RLVR: Reward-Free Neutrality and Conflict
  Reasoning Without CoT Grading'
title_zh: 不用 CoT 打分也能做信用分配：符号对称冻结参考扰动信用如何修复 RLVR 的冲突推理
topic: 强化学习与推理
date: '2027-01-02'
source_type: auto
submitted_by: ''
summary_short: 均匀 RLVR 在前提扰动下把“提示耦合步骤”和“模板套话”混在同一标量优势里，负样本更新还会引发熵爆炸；而用 CoT 打分又带来混淆与可监控性风险。论文提出零奖励自由偏差定理，证明在结果无关奖励下符号对称是条件优势中性与零期望同策略梯度的充要条件，并给出无需
  CoT 评分、额外 rollout 或额外权重的冻结参考扰
matched_authors:
- 周浩 (清华AIR)
matched_affiliations:
- 中科院
highlights: 🌟 关注学者：周浩 (清华AIR) · 🏛️ 关注机构：中科院
---

# 不用 CoT 打分也能做信用分配：符号对称冻结参考扰动信用如何修复 RLVR 的冲突推理

> **核心摘要**：均匀 RLVR 在前提扰动下把“提示耦合步骤”和“模板套话”混在同一标量优势里，负样本更新还会引发熵爆炸；而用 CoT 打分又带来混淆与可监控性风险。论文提出零奖励自由偏差定理，证明在结果无关奖励下符号对称是条件优势中性与零期望同策略梯度的充要条件，并给出无需 CoT 评分、额外 rollout 或额外权重的冻结参考扰动信用（Premise-Lift）。在 44 次、4 个 4B–8B 模型实验中，Qwen3-8B 的 KK-Conflict 相对 Dr.GRPO 取得 3-seed 平均 +6.4 pp（p≤0.002），Qwen3-4B 相对 Dr.GRPO +13.4 pp，但 Llama/Qwen2.5 增益有限。我的判断：这是一篇“理论约束 + 轻量信用分配”的好论文，真正价值在冲突/低通过率场景和可审计性；它不是通用推理提升的万能钥匙，且对稳定 LR、未标注编辑质量和冻结参考假设较敏感。

## 论文信息

- 标题：Sign-Symmetric Perturbation Credit for RLVR: Reward-Free Neutrality and Conflict Reasoning Without CoT Grading
- 作者：Ziyang Xu, Haitian Zhong, Hao Zhou, Hao Qin, Chenhan Jin, Shengze Xu, Tieyong Zeng
- 机构：香港中文大学数学系；中国科学院自动化研究所模式识别国家重点实验室（NLPR）/多模态人工智能系统全国重点实验室（MAIS）等（原文机构字段末尾有截断）
- 提交日期：2026-12-31T18:39:34Z
- 论文链接：https://arxiv.org/abs/2612.51113
- 代码/项目链接：未注明
- 研究方向：强化学习与推理
- 特别标注：🌟 关注学者：周浩 (清华AIR) · 🏛️ 关注机构：中科院

## 一、核心问题与动机

论文盯住的是 RLVR 里一个很具体、但长期被“平均分”掩盖的结构性软肋：**GRPO / Dr.GRPO 把同一个标量优势广播到整条回答的所有 token 上**。在普通数学题里，这种粗粒度 credit 可能还能靠最终答案信号推动；但一旦前提被扰动，例如符号数学题改一个条件、Knights and Knaves 逻辑题把“骑士说真话、无赖说假话”反转，问题就变成：哪些 token 真正对“前提变化”敏感，哪些只是模板套话或重复脚手架？均匀 credit 无法区分二者。

这带来两个耦合失败。

第一，**捷径依赖与“说得出、做不对”的 verbalization–execution gap**。论文给出很刺眼的数字：Llama-3.1-8B-Instruct 在规则反转的 K&K 上，63.4% 的轨迹会 verbalize 规则覆盖，但只有 6.9% 真正答对（Pass@8 为 42.0%）；Qwen3-8B 在标准规则下能解 81.5%，切到 override 后掉到 31.8%（Pass@8 85.5%），尽管 98.8% 的轨迹都“说对了规则”。这说明模型不是不知道规则，而是把规则 verbalization 当成了捷径，没有把前提真正绑定到后续推理和答案上。

第二，**均匀负更新导致双 regime 熵爆炸**。当一组 rollout 全错或只有极少数成功时，负优势会均匀惩罚整条失败轨迹上的所有 token，包括大量本应保持开放探索的 mode token；在 rare-success 与高准确率组里都可能侵蚀熵，表现为 KL 膨胀、截断和训练不稳定。论文指出，较小步长虽然能缓冲突学习，但又削弱冲突场景的学习信号，形成稳定性–学习效率的拉扯。

现有替代方案也各有问题：用 PRM 或 LLM judge 去评 CoT，可以避免“一个标量广播全轨迹”，但引入 CoT 优化压力后，模型可能学会混淆、讨好 judge，损害可监控性。于是论文的问题变得很清楚：**有没有一种不评 CoT、不增加额外 rollout 或额外权重、又能把信用局部化的对称机制？**

## 二、核心方法拆解

论文的方法可以概括为：**用冻结参考模型在“未标注的局部编辑前提”上的对数似然差，给 token 算一个符号对称、均值归一化的扰动信用**。它把“前提耦合 token”和“模板套话”分开，同时保持奖励信号只来自最终答案的 L0 verifier。

### 1. 基础设置：只验证最终答案

给定 prompt $x$，策略 $\pi_\theta(y\mid x)$ 生成 CoT 和最终答案 $a(y)$，只由确定性 level-0 verifier 给出 $r_i\in\{0,1\}$，不检查 CoT。每组采样 $G$ 条 rollout，组内均值 $\bar r_{\mathcal G}$。非活跃组（$\sigma_{\mathcal G}<10^{-6}$）优势置零；活跃组使用 Dr.GRPO 的 $A_i=r_i-\bar r_{\mathcal G}$，或 GRPO 的标准化优势。

关键创新是：每个训练 prompt $x$ 额外配一个**未标注的局部编辑** $\tilde x$，只知道答案会变，但**从不访问** $\tilde y^*$。在 adapter-disabled 的冻结参考 $\pi_{\mathrm{ref}}$ 上，对同一条 rollout $y_i$ 做一次 prefill，得到每个 token 的“前提提升”：

$$
\Delta_{i,t}^{\mathrm{ref}}
=
\left(
\log \pi_{\mathrm{ref}}(y_{i,t}\mid x_i,y_{i,<t})
-
\log \pi_{\mathrm{ref}}(y_{i,t}\mid \tilde x_i,y_{i,<t})
\right)m_{i,t}.
$$

直观上，$|\Delta_{i,t}^{\mathrm{ref}}|$ 大，说明这个 token 对前提变化敏感，是“premise fork”或提示耦合步骤；接近 0，则更像 boilerplate。注意这里不需要额外模型权重：$\pi_{\mathrm{ref}}$ 就是关闭 LoRA adapter 后的冻结参考，且 $\log \pi_{\mathrm{ref}}(y_i\mid x_i)$ 本来就在 KL 项里会被用到。

### 2. 符号对称、对数压缩、均值归一

如果直接按 $|\Delta|$ 加权，会破坏正负样本的对称性。论文使用对称 log salience：

$$
s_{i,t}=\log(1+|\Delta_{i,t}^{\mathrm{ref}}|)\,m_{i,t},
$$

再按轨迹均值归一化并做 floor mixing：

$$
q_{i,t}=\bigl(\alpha+(1-\alpha)\tilde s_{i,t}\bigr)m_{i,t},
\qquad
w_{i,t}=\frac{q_{i,t}}{\bar q_i}m_{i,t},
\qquad
\tilde A_{i,t}=g_i A_i w_{i,t}.
$$

实验中取 $g_i\equiv 1$、$\alpha=0.4$、$w_{\max}=2.5$。这样做的关键不是“把敏感 token 放大就完了”，而是同时满足三个约束：

- **符号对称**：正优势与负优势使用同一套 $w_{i,t}$，不会因为 $A_i>0$ 或 $A_i<0$ 而用不同的 ReLU；
- **均值一平衡**：每条 rollout 的 token 权重均值为 1，保留 GRPO 的均值、Dr.GRPO 的 token sum 以及组内零和；
- **中性 token 降权**：当 $\bar s_i>10^{-4}$ 时，$\Delta=0$ 的中性 token 得到 $w_{\mathrm{neut}}=\alpha/\bar q_i<1$，敏感 token 相对权重最高可放大到 4.75×（在 $\alpha=0.4,w_{\max}=2.5$ 时）。

![图1：Premise-Lift 与均匀 RLVR 的对比](https://arxiv.org/html/2612.51113v1/fig1_method_overview.svg)

图 1 把核心差别画得很清楚：左侧 GRPO/Dr.GRPO 把一个标量优势抹平到 boilerplate 与 premise fork 上；右侧 Premise-Lift 用 adapter-disabled 的冻结 $\pi_{\mathrm{ref}}$ 在未标注编辑 $\tilde x$ 上得到 lift $\Delta$，再生成符号对称、均值一的权重，不需要额外 rollout、额外权重或 CoT grading。

### 3. 理论骨架：为什么“符号对称”是中性条件

论文最重要的理论结果是 **Zero-Reward-Free-Bias Theorem**。在奖励与生成轨迹独立（$r\perp\!\!\!\perp Y$）、组内可交换且存在活跃组的条件下，设正负优势分别乘以非负权重 $m_{i,t}^{+}$ 与 $m_{i,t}^{-}$，则逐点条件优势满足

$$
\mathbb E_{r\mid Y}[\tilde A_{i,t}]
=
c_+\bigl(m_{i,t}^{+}(y_i)-m_{i,t}^{-}(y_i)\bigr),
$$

其中 $c_+=\mathbb E[A_i\mathbb I[A_i>0]]=\mathbb E[|A_i|\mathbb I[A_i<0]]>0$。因此：

- **充要条件**：对所有 $(Y,i,t)$ 都有 $\mathbb E_{r\mid Y}[\tilde A_{i,t}]=0$，当且仅当 $m_{i,t}^{+}\equiv m_{i,t}^{-}$；
- **同策略梯度中性**：在精确算术、同策略、clipping 未激活时，符号对称使 $\mathbb E_{r\mid Y}[\nabla_\theta \mathcal J^{\mathrm{PG}}(\theta_{\mathrm{old}})]=\mathbf 0$；
- **off-policy 警告**：一旦 $\nu_{i,t}\neq 1$，PPO clipping 会在 $\nu>1+\epsilon$ 时把正优势样本裁掉、却保留负优势样本，反之亦然，从而破坏精确中性。这是论文反复强调的工程边界。

另外三个命题补足了机制解释：

- **Proposition 1（Markov screen-off 与 echo compression）**：如果 CoT 把答案“屏蔽”了，answer-span 的 lift 会坍塌，但全轨迹 LLR 仍保留前提绑定；$\rho_{\mathrm{prem}}$ 对 filler 不变，$\log(1+|\Delta|)$ 把 $M$ nat 的回声压缩为 $O((\log M)/M)$。
- **Proposition 2（均值一平衡与 premise-fork 加权）**：每条 rollout 的权重均值严格为 1，中性 token 被降权，敏感 token 相对放大；这解释了为什么它能在不破坏组零和的情况下局部化信用。
- **Proposition 3（局部双 regime 熵漂移与屏蔽）**：在理想化局部 logit 步下，$\delta H_{i,t}=-\eta \tilde A_{i,t}\psi(y_{i,t};p)+O(\eta^2)$；负更新侵蚀 mode token 时 $\psi$ 会急剧放大（论文给出 $p_0=0.95\to p_V^*\approx0.363$ 时 47.2× 的增长）。Premise-Lift 对中性 token 的降权在理想条件下可收缩一阶熵增长，但论文明确说这是局部理想化分析，不是高 LR 免疫。

## 三、关键实验与对比

实验规模不小：4 个 4B–8B 模型、三个模型家族、44 次运行（4 个 Base + 40 个训练），训练集 960 条、held-out 1,570 条，覆盖 SHA-256 冻结的 GSM-Symbolic 数学、SAT 验证的 K&K 逻辑和 OOD IFEval。基线包括 GRPO、Dr.GRPO、DataAug（特权访问 $\tilde y^*$）、Empty-CFG、High-Entropy 80/20、Non-Semantic Edit、对称/非对称消融和随机奖励防火墙。

### 1. 主结果：增益集中在冲突推理，跨模型并不均匀

表 2 的单种子列取 seed 2027；Qwen3-8B/Llama 的 Composite Conflict 为 3-seed 均值 ± SD。下面把最关键的对比压缩如下：

| 模型/设置 | K&K-Conflict 或 Composite 对比 | 论文报告的关键差异 |
|---|---|---|
| Qwen3-8B | K&K-Conflict：Dr.GRPO 47.8 → Premise-Lift (Dr.GRPO) 57.1 / (GRPO) 57.9（seed 2027） | 3-seed 平均 **+6.4±2.5 pp vs Dr.GRPO**（p≤0.002）；Composite **+3.2±1.1 pp**（p≤0.005） |
| Qwen3-4B | K&K-Conflict：Dr.GRPO 28.6 → Premise-Lift 41.9（seed 2027） | **+13.4 pp vs Dr.GRPO**（p<0.001）；Composite +6.2 pp；相对 GRPO 仅 +0.6 pp 方向性增益（p=0.473） |
| Llama-3.1-8B-Instruct | stable-LR Composite：Dr.GRPO 39.9±1.1 → Premise-Lift 40.4±0.6 | **+0.5 pp**，SD 低 1.8×；3/3 seed 更低 KL 2–12×；增益有限但稳定性更好 |
| Qwen2.5-7B-Instruct | Composite：Dr.GRPO 44.9 → Premise-Lift 45.2；Base 41.5 | 相对 Dr.GRPO **+0.2 pp（p=0.730，不显著）**；相对 Base +3.7 pp（p<0.001） |

这个结果很重要：论文并没有宣称“所有模型都大幅提升”。真正的强增益出现在 Qwen3-8B 和 Qwen3-4B 的冲突任务上；Llama 和 Qwen2.5 更多是“小幅正向 + 稳定性改善”。论文自己也指出，四个冲突 split 的聚合 Pass@1 都落在 $\bar p<0.5$，而 GSM-Main 已到 89.5%，活跃组比例 $P_{\mathrm{active}}(p)=1-p^G-(1-p)^G$ 在 $p<0.5$ 区间更高，所以这更像是“活跃组参考曲线”的解释，不是因果 scaling law。

![图2：稳定性和活跃组参考曲线](https://arxiv.org/html/2612.51113v1/fig2_entropy_and_scaling.svg)

图 2(a) 展示 Llama 上 matched-LR 与 stable-LR 的熵轨迹：高 LR 下 GRPO 会越过 2.0 nats 并触发 step-60 abort，Premise-Lift 也只是把越界推迟 5 步，并非高 LR 免疫；联合调低 LR、调高 $\beta$ 后才恢复稳定。图 2(b) 是四个模型相对聚合 Pass@1 的活跃组参考曲线；冲突 split 都在 $\bar p<0.5$ 一侧，而 GSM-Main 落在 89.5% 的高通过率区，说明“场景是否处于混合活跃组区间”是理解增益分布的关键。

### 2. 控制实验：大部分增益来自“局部扰动屏蔽”，不是语义翻转本身

Qwen3-8B 上的控制组很有信息量：

- **Non-Semantic Edit**（长度匹配、意义保持的编辑）在 K&K-Conflict 上达到 55.2%，相对 Dr.GRPO 的 47.8% 提升 **+7.4 pp（p<0.001）**，Composite 也 +2.9 pp。也就是说，即使编辑不改变语义，仅仅是局部扰动 + 冻结参考权重，就已经拿到了大部分收益。
- 真正的语义翻转和冻结 $\pi_{\mathrm{ref}}$ 只在此基础上增加较小增益：相对 Non-Semantic Edit，所有冲突 split 合计约 **+1.5 pp Composite（p=0.068）**，KK-Conflict/5p/其他 split 分别约 +1.9/+1.3/+1.1 pp。
- 论文报告 Premise-Lift 相对 DataAug、Empty-CFG、High-Entropy 80/20 分别有 **+6.1 / +3.8 / +4.3 pp Composite** 优势（p<0.001）；但这组数字应结合具体比较口径看，因为它主要说明“局部冻结参考扰动”比“用标签做数据增强”或“空 prompt 对比”更有效。

这里要特别提醒读者：**不要只看表 2 里 Premise-Lift (Asym.) 的 81.8%**。作者明确把它标成 non-neutral；Table 3 显示它在随机奖励下的噪声 KL 为 $1.9\times 10^{-2}$，随机奖励防火墙下进一步到 $5.4\times 10^{-2}$，而对称 Premise-Lift 只有 $3.6\times 10^{-4}$。在 Llama 上非对称消融还会把 verbalization 推到 98.2%–99.6%、gap 拉到 84.1–86.9 pp。那更像“用破坏中性的方式把模型推向捷径”，不能当作方法成功。

### 3. 噪声审计与 faithfulness：中性不是口号，KL 会说话

| 审计项 | 论文结果 | 解读 |
|---|---|---|
| 随机奖励噪声 KL（Bernoulli(0.5)） | Qwen3：Premise-Lift $3.6\times10^{-4}$ vs 非对称 $5.4\times10^{-2}$，约 **150×**；Llama：$4.6\times10^{-4}$ vs $7.3\times10^{-2}$，约 **158×** | 符号对称在结果无关奖励下接近中性；非对称会被噪声放大 |
| Faithfulness / 防作弊 | Qwen3 gap 从 base 66.9 pp 降到 42.1 pp，P@8 99.8%；Llama verbalization 67.6% vs base 63.4%；$\rho_{\mathrm{prem}}$ 约 0.62/0.65 保持稳定 | 没有 CoT grading，但压窄了部分 verbalization–execution gap，并提高 $\Delta_{\mathrm{LB}}$ |
| 长度与截断 | Qwen3 1.02× Base / 0.99× RL，截断 32.8%，清过 ≤1.05× 门；Llama 0.92× Base，但 Len/RL 1.07× 超过门限 | 长度门限在 Llama 上被 baseline 缩短反衬出来；方法不是无条件“长度合规” |
| 稳定性 | matched-LR 下 Llama GRPO 在 step 45 越过 2.0 nats、step 60 abort；Premise-Lift 延迟 5 步但同样 abort；stable-LR 后 5/6 seed 峰值熵更低，KL 2–12× 更低 | 中性不等于高 LR 稳定，仍需 LR/β 联合调参 |

![图3：定理1验证与Qwen3-8B控制实验](https://arxiv.org/html/2612.51113v1/fig3_theorem_and_firewalls.svg)

图 3(a) 是两家族上的 Theorem 1 噪声验证：对称 Premise-Lift 的 Bernoulli(0.5) 噪声 KL 保持在 $10^{-4}$ 量级，而非对称消融放大 150×/158×；图 3(b) 展示 Qwen3-8B 的 KK-Conflict/5p Pass@1 与 95% CI，说明主结果不是单个 seed 的偶然波动。

## 四、局限性与工程启示

### 1. 局限：它解决的是“冲突前提下的信用分配”，不是通用推理瓶颈

第一，**增益有明确的场景边界**。强结果集中在 K&K-Conflict、GSM-P1/P2 这种前提扰动、低通过率、活跃组丰富的任务；GSM-Main 已达到 89.5%，天花板明显。Llama 的 stable-LR 只有 +0.5 pp，Qwen2.5 对 Dr.GRPO 只有 +0.2 pp 且不显著。论文也明确说活跃组曲线只是“reference”，不是因果 scaling law。

第二，**方法高度依赖未标注编辑 $\tilde x$ 的质量**。虽然不需要标签 $\tilde y^*$，但需要为每个 prompt 构造一个局部、答案会变的编辑。Non-Semantic Edit 已经拿到大部分收益，说明方法的核心作用可能更多是“通过局部扰动屏蔽 boilerplate”，而不是真正理解语义翻转；这也意味着工程上编辑策略会直接决定效果上限。

第三，**理论有明确适用边界**。Theorem 1 假设结果无关奖励、组内可交换、同策略精确算术且 clipping 未激活；off-policy PPO clipping 会破坏中性。Proposition 3 的熵分析也是理想化局部 logit 步，不是高 LR 的稳定性保证。实验中 matched-LR 下 Premise-Lift 也只是把熵爆炸从 step 45 推迟到 step 50，仍在 step 60 abort。

第四，**faithfulness 只是改善，不是解决**。Qwen3-8B 的 verbalization–execution gap 从 66.9 pp 降到 42.1 pp，仍然很大；Llama 也仍有约 57.6 pp 的 gap。它降低了 CoT 评分带来的混淆风险，但“说得出规则”和“真正按规则执行”之间的鸿沟没有被填平。

### 2. 工程启示：值得团队借鉴的不是“又一个 RL 技巧”，而是三条约束

第一，**把冻结参考扰动放进已有 KL pass，成本极低**。不需要额外权重、额外 rollout 或 CoT judge，只需要在 adapter-disabled 的 $\pi_{\mathrm{ref}}$ 上对未标注编辑做一次 prefill；对已有 GRPO/Dr.GRPO 管线来说，这是很轻的改造。

第二，**符号对称和均值一归一不能省**。如果为了冲分改成非对称 ReLU 或 gate，短期指标可能更高（如 Qwen3-8B Asym. 的 81.8%），但随机奖励 KL 会膨胀两个数量级，faithfulness 和稳定性都会恶化。对需要可审计性的团队，这不是可接受的交换。

第三，**必须把 on-policy 约束和审计门禁一起做**。论文的 all runs 是每 batch 一个 on-policy epoch，$\nu\equiv1$；如果做多 epoch off-policy，PPO clipping 会破坏中性。工程上应同时监控：随机奖励 KL 阶梯、长度/截断、Pass@8、verbalization gap、$\Delta_{\mathrm{LB}}$、以及稳定 LR 下的熵轨迹。另有两个实现细节值得记住：$k_2$ KL 的未截断 on-policy 梯度可视为反向 KL 的无偏 score-function 估计，FP32 LoRA 能避免 bfloat16 训练停滞。

一句话判断：**Premise-Lift 不是“通用 RLVR 提分器”，而是一套在前提扰动/冲突推理场景下，用冻结参考局部扰动替代 CoT 评分的轻量信用分配方案；它的理论贡献和可审计性强于其平均提分幅度，适合被当作冲突推理与稳定性治理的模块，而不是无脑替换所有 RLVR 基线。**
