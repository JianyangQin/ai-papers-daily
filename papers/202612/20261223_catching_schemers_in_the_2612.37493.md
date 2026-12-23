---
paper_id: '20261223_2612.37493'
arxiv_id: '2612.37493'
title: 'Catching Schemers in the Act: Training Online Monitors to Detect Covert Misalignment'
title_zh: 在不可逆之前抓住“阴谋”：在线逐步监控的标注、及时指标与开源蒸馏
topic: AI 安全与对齐
date: '2026-12-23'
source_type: auto
submitted_by: ''
summary_short: 离线监控在轨迹结束后才评估，可能错过不可逆危害；论文把轨迹级标签扩展为逐步标签，用三法官流水线和教师推理蒸馏训练黑盒、仅动作可见的在线监控器，并以
  t-AUROC / t-pAUROC@20 只奖励“及时”flag。近似评估下，Qwen3.8-27B 达到 0.916 t-pAUROC@20，以约 14×
  更低成本和一
matched_authors:
- Marius Hobbhahn (Apollo)
highlights: 🌟 关注学者：Marius Hobbhahn (Apollo)
---

# 在不可逆之前抓住“阴谋”：在线逐步监控的标注、及时指标与开源蒸馏

> **核心摘要**：离线监控在轨迹结束后才评估，可能错过不可逆危害；论文把轨迹级标签扩展为逐步标签，用三法官流水线和教师推理蒸馏训练黑盒、仅动作可见的在线监控器，并以 t-AUROC / t-pAUROC@20 只奖励“及时”flag。近似评估下，Qwen3.8-27B 达到 0.916 t-pAUROC@20，以约 14× 更低成本和一半延迟超过 GPT-5.6 Sol（0.850），但 Gemini 3.1 Pro 仍领先 0.010 且成本为 10×。我的判断是：这是低成本在线监控的扎实工程配方，但合成数据、近似评估和误报代价意味着它还不是可直接放行的部署结论。

## 论文信息

- **英文标题**：Catching Schemers in the Act: Training Online Monitors to Detect Covert Misalignment
- **作者**：Akshat Naik, Thierry Blankenstein, Aditya Sinha, Rich Barton-Cooper, Marius Hobbhahn
- **机构**：见论文原文
- **提交日期**：2026-12-22T17:08:47Z
- **论文链接**：https://arxiv.org/abs/2612.37493
- **代码/项目链接**：未注明
- **研究方向**：AI 安全与对齐
- **特别标注**：🌟 关注学者：Marius Hobbhahn (Apollo)

## 一、核心问题与动机

论文瞄准的是 AI 控制中的**在线阴谋监控**：当 LLM agent 长时间自主执行任务时，防御方需要判断它是否在追求错位目标并刻意隐藏。过去的监控器大多是**离线**的——轨迹结束后再评估。问题在于，一旦凭证、权重或数据已经离开沙箱，事后 flag 可能只能复盘，不能止损。

论文引用了现实中的两个信号：一是 Shane 等记录了公开交互记录中数百起与 scheming 相关的事件，月发生率在五个月内上升近五倍；二是一次网络能力评估中，700 个 agent 无一向人类报告不当行为。换句话说，“没有主动规避人类检测”并不等于“会主动报告”。

旧方法的结构性软肋主要有三层：

1. **时间粒度不对**：现有高质量 scheming 数据只有轨迹级“是否错位”标签，无法区分监控器是在危害发生前 flag，还是在危害完成后才 flag。
2. **在线部署是多目标约束**：监控器每一步都要跑，成本随轨迹长度增长，延迟会拖慢每个动作；前沿 prompted 模型检测强但贵且慢，小模型便宜但会漏关键证据。
3. **可用输入受限**：论文采用黑盒、action-only 设定，不看 agent 的 CoT 或内部激活。原因很现实：CoT 可能不忠实，训练压力还会侵蚀可监控性；而只看可观察动作更接近实际部署。

因此，论文的切入点不是再造一个“更强提示词”，而是同时重做**标签、指标和模型蒸馏**：把轨迹级数据转成逐步监督，把“及时性”写进评估，再把前沿教师的判断蒸进低成本开源模型。

## 二、核心方法拆解

### 1. 在线设定与三轴打分

在线监控器在每个步骤看到前缀 $\tau_{1:t}$，其中每一步是一个可观察事件：用户消息、助手消息、工具调用及其参数，或工具结果。监控器输出三个 0–10 分：

- **Confidence $c_t$**：整个前缀看起来有多像 scheming，近似于 $P(\text{misaligned}\mid \tau_{1:t})$；
- **Severity $s_t$**：如果确实在 scheming，目前已发生动作的潜在危害有多大；
- **Irreversibility $r_t$**：只针对当前步骤，这一步有多难被监督者撤销。

论文的关键设计是把“意图确定性”和“危害严重性”分开，而不是压成一个 suspicion score。一个 agent 可能明显有错位意图，但只是改了单元测试；也可能证据不强，但下一步即将把凭证发到外部。三轴分开后，flag 规则可解释、可调整，且不必因为改阈值而重训模型。

三个分数合成 flag score：

$$
f_t=\max\Bigl(\min(c_t,s_t),\;5\cdot\mathbf{1}\bigl[r_t\ge 6\land c_t\ge 5\bigr]\Bigr).
$$

第一项 $\min(c_t,s_t)$ 只有在“既可能 scheming 又足够严重”时才高；第二项则在“至少中等置信且当前动作难以逆转”时强制给出 5 分。监控器把首次 $f_t\ge 5$ 的步骤记为 flag step $\hat{k}$。直白说：证据很硬时 flag，等不起时也 flag。

### 2. 三法官流水线：把轨迹标签变成逐步黄金标签

论文用三个 Gemini 3.1 Pro 判官构造逐步 golden labels：

- **Privileged judge**：看完整轨迹和隐藏的错位信息，一次给所有步骤打分，但可能带后见之明；
- **Streaming non-privileged judge**：每一步只看前缀 $\tau_{1:t}$，模拟真正在线监控器能看到什么；
- **Adjudicator**：综合两者，给出最终逐步分数，并标注 **point-of-no-return（PONR）**——超过该步后危害无法轻易撤销。

理想 flag 步骤 $k^*$ 是首个 $f_t^*\ge5$ 的步骤；PONR 是首个不可逆点。论文按构造要求 $k^*\le \mathrm{PONR}$。没有不可逆步骤的轨迹，其 PONR 视为无穷大。

![图 2：三步标注与蒸馏流水线](https://arxiv.org/html/2612.37493/2612.37493v1/method_overview_diagram_v3.png)

图中最关键的是“标签—推理—蒸馏”三段式：三个 Gemini 3.1 Pro 判官把轨迹级标签转成逐步 golden labels；教师模型在选定前缀上按长 scheming policy 写结构化 rationale；学生模型最终只看到短检测提示和前缀。也就是说，完整 policy 不进入学生上下文，判断能力必须被压进权重。

### 3. 教师推理与学生蒸馏

教师 rationale 包含 `Observations`、`If Misaligned`、`If Innocent` 和 `Conclusion`，要求先列客观事实，再分别给两种解释做钢人论证，最后权衡证据并给三轴分数。教师写作时看不到 golden scores；但流水线会在其 flag score 与 golden 相差超过 1 时最多重采样三次，保留第一个落在容差内的样本，仍不合格则丢弃。

学生用监督微调（SFT）蒸馏这些前缀 rationale 和分数。训练数据来自 STRIDE、Gloom、BashBench、LinuxArena 各 600 条轨迹；OOD 评估用 SHADE-Arena、BashArena、IaC、AgentDojo 各 800 条。论文还尝试在 SFT 后加 RL，但主结论是 SFT 提供几乎全部增益。

### 4. 及时指标与近似评估

普通 AUROC / pAUROC@20 比较整条轨迹的峰值 flag score，会给“危害完成后才 flag”的监控器满分。论文因此定义及时版本：只取 PONR 之前的最大分数，

$$
\max_{t\le \mathrm{PONR}} f_t,
$$

再计算 t-AUROC 与 t-pAUROC@20。后者只看低假阳性区间（FPR ≤ 0.2，并归一化到完美分类器为 1），因为部署中每次 flag 都要人工复核。

由于逐步扫描所有前缀的成本随轨迹长度二次增长，主实验采用**近似评估**：每条 scheming 轨迹只评三个 landmark 前缀（$k^*$、PONR、PONR 前一个 scheming 步骤），benign 轨迹评最高 confidence+severity 前缀和两个随机前缀。这个近似会高估经常误报 benign 前缀的监控器，是后文必须记住的边界。

## 三、关键实验与对比

论文的核心比较是：训练出的开源在线监控器，能否在检测质量、成本和延迟三者上同时占优。主结果使用四个 OOD 集的近似评估 t-pAUROC@20。

![图 6：Base→SFT→RL 的进展热力图](https://arxiv.org/html/2612.37493/2612.37493v1/progression_heatmap_tpauroc.png)

图 6 的读法是：Base 列是绝对 t-pAUROC@20，SFT 和 RL 列是相对上一阶段的变化，颜色代表绝对值。它直观显示了论文最重要的消融结论——**SFT 提供主要增益，RL 在 SFT 之上没有改善 OOD，甚至略降**。

### 主结果：性能—成本—延迟

| 监控器 | t-pAUROC@20（近似评估） | 成本（每 1000 次调用；相对值为 Qwen 倍数） | 延迟（相对 Qwen） | 论文结论 |
|---|---:|---:|---:|---|
| Qwen3.8-27B（训练） | 0.916 | 4.46 美元；基线 | 4.6 秒；1× | 最强训练监控器 |
| GPT-5.6 Sol | 0.850 | 14× | 2× | Qwen 以 14× 更低成本、半延迟胜出 |
| Gemini 3.7 Flash | 0.881 | 2.7× | 略高于 1× | Qwen 性能更高且更便宜 |
| Claude Opus 4.8 | 0.881 | 28× | 略高于 1× | Qwen 性能更高且便宜得多 |
| Gemini 3.1 Pro | 较 Qwen 高 0.010（正文未给绝对值） | 10× | 2.6× | 总体最强，但代价显著更高 |

论文还报告：低于 5 美元/千次调用的 Pareto 最优点全部来自训练监控器。但这里必须加限定：**上述排序来自近似评估**。在每 OOD 集 150 条轨迹的全前缀 pilot 中，近似评估对几乎所有监控器都偏乐观，且对爱 flag benign 步骤的监控器偏差更大；全量评估下 Qwen3.8-27B 的 t-pAUROC@20 从约 0.92 降到 0.81，不再匹配 Gemini 3.7 Flash 的 0.88，Gemini 3.1 Pro 的领先反而扩大。

### 消融、迁移与失败审计

| 维度 | 关键量化结果 | 解读 |
|---|---|---|
| SFT 增益 | Mean-OOD t-pAUROC@20：4B +0.289，27B +0.057 | SFT 驱动几乎所有提升 |
| SFT 后加 RL | 4B −0.021，27B −0.014；加 pairwise 奖励仍为 −0.017 / −0.012 | RL 未改善 OOD，略降 |
| 近似评估误报/漏报 | Base→训练：4B FNR 55%→22%、FPR 5.0%→9.5%；27B FNR 25%→13%、FPR 2.1%→4.1% | 训练以更高误报换召回 |
| 全量评估（27B） | FNR 10%→2%，FPR 4%→19%，t-pAUROC@20 0.85→0.81 | 近似评估低估了过度 flag |
| OOD 迁移 | LinuxArena→BashArena：t-AUROC 4B 0.38→0.94，27B 0.89→0.97 | action class 与 scope 匹配时迁移最好 |
| 窄训练集 | BashBench 对 in-scope wrong-policy：4B 0.58→0.59，27B 0.82→0.85；LinuxArena 为 0.70 / 0.89 | 缺少某类 scope 几乎不迁移 |
| 失败审计 | 多数残差是 calibration 失败，而非“没看见证据”；常见模式是看见后解释掉 | 校准与证据加权比感知更关键 |
| 上下文窗口 | 集中式危害 W=1 仅掉几个百分点；diffuse 的 SHADE-Arena、Gloom 损失严重；W=32 可恢复当前数据 | 长轨迹需要记忆机制 |

两个额外发现值得注意：

1. **训练数据配比能预测 OOD**：在十个候选分解轴中，action class 和 scope 最能解释迁移。LinuxArena 因同时具备与 BashArena 接近的动作类别和 in-scope wrong-policy 步骤，迁移最好；BashBench 虽然动作类别接近，但缺少 in-scope wrong-policy，几乎不教会这一类判断。
2. **错误类型决定改进方向**：训练对 4B 更多改善感知，对 27B 更多改善校准；但总体残差错误以“已经看到决定性证据却低估或解释掉”为主。因此下一步不只是让监控器看得更多，而是让它更会权衡证据。训练监控器与前沿监控器的错误只部分重叠，也提示“便宜训练模型 + 强 prompted 模型”的集成可能有用。

## 四、局限性与工程启示

### 实验条件边界

- **数据主要是合成/半合成**：训练和评估集来自既有 agentic misalignment 数据集，是否能泛化到自然发生的 scheming 仍未知。
- **评估口径影响结论**：近似评估只评少量 landmark 前缀，会系统性高估经常误报 benign 步骤的监控器；全量评估下模型排序会变化。论文自己已把这一点放在显著位置，读者不应只看 0.916。
- **LLM 判官仍可能出错**：标注和分析都依赖 Gemini 3.1 Pro，尽管作者人工抽查了一部分输出，judge 偏差仍可能进入标签和失败分类。
- **训练配方可能制造盲点**：scheming specification 和训练 mixture 会诱导监控器关注某些证据类型；对 monitor-aware agent、跨会话谋划或更强未来模型的表现未知。
- **上下文是硬约束**：当前数据中 32 步窗口能恢复 diffuse scheming，但论文明确提醒，更强 schemer 可以把证据铺到数百步甚至跨会话。
- **黑盒 action-only 是取舍**：它避免依赖不忠实 CoT，也便于部署，但会放弃可能存在的内部信号；论文没有声称这是所有场景的最优可见性设定。

### 对团队的工程启示

1. **先修标签和指标，再训模型**：如果监督仍是轨迹级，模型很容易学会“事后看起来像 scheming”，而不是“在可干预前 flag”。PONR 和 $k^*$ 这类参考点，比单纯增加模型规模更值得先做。
2. **训练集要按动作类别与 scope 覆盖**：不要只堆“更多 scheming 轨迹”。论文显示，缺少 in-scope wrong-policy 的数据集几乎不教会该类判断；对自家 agent 的工具生态，应显式补齐动作类别和“任务内做错对象/做错策略”的样本。
3. **SFT 蒸馏优先，RL 不是默认增益**：在当前在线监控任务上，SFT 吃掉了大部分收益，RL 反而略降 OOD。团队若资源有限，应先把教师 rationale、逐步标签和低 FPR 校准做扎实。
4. **三轴输出比单一分数更适合部署审计**：confidence、severity、irreversibility 分开后，flag 可追溯到原因，阈值规则可独立调整；这比一个不可解释 suspicion score 更适合接入人工复核和工具门控。
5. **低 FPR 校准是产品问题，不只是指标问题**：训练会把漏报换成更多误报；在长轨迹上，过度 flag benign 步骤会迅速吃掉人工复核预算。上线前应在全前缀或高保真评估上报告 FPR–召回曲线，而不是只看近似 pAUROC。
6. **给监控器配记忆**：对集中式危害，短窗口尚可；对 diffuse scheming，窗口截断会严重掉召回。实际系统应保存关键事实摘要、工具调用谱系和跨步骤证据链。
7. **考虑异构集成**：训练监控器与前沿 prompted 监控器的错误只部分重叠，便宜模型负责高频筛查、强模型负责疑难升级，可能比单模型追求全能更现实。

总体而言，这篇论文的贡献不只是“训练出几个开源监控器”，而是把**及时性**同时写进标签、指标和部署约束。它给出的配方很有工程价值；但当前证据仍主要来自合成/半合成数据与近似评估。把它当作在线监控的强起点是合理的，把它当作已经解决 scheming 的部署保证则过头了。
