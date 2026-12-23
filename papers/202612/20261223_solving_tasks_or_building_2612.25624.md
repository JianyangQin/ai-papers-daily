---
paper_id: '20261223_2612.25624'
arxiv_id: '2612.25624'
title: 'Solving Tasks or Building Spaghetti Repositories? SpaghettiCodeBench: Benchmarking
  Repository Maintainability Beyond Task Completion'
title_zh: 会做题不等于可维护：SpaghettiCodeBench 把“意大利面仓库”纳入 Coding Agent 评测
topic: Agent 智能体
date: '2026-12-23'
source_type: auto
submitted_by: ''
summary_short: 现有 Coding Agent 基准大多只看即时测试是否通过，无法衡量 Agent 从零构建的仓库是否会给后续维护者留下冗长、重复、纠缠的“意大利面代码”。SpaghettiCodeBench
  用两阶段设计把“从零构建 41 轮仓库”与“独立维护者完成未来任务”解耦，并以干净参考仓库 ref41 做配对控制，核心指标是
matched_authors:
- 刘杨 (NTU)
- 宋飏 (Stanford)
matched_affiliations:
- 北京大学
highlights: 🌟 关注学者：刘杨 (NTU)、宋飏 (Stanford) · 🏛️ 关注机构：北京大学
---

# 会做题不等于可维护：SpaghettiCodeBench 把“意大利面仓库”纳入 Coding Agent 评测

> **核心摘要**：现有 Coding Agent 基准大多只看即时测试是否通过，无法衡量 Agent 从零构建的仓库是否会给后续维护者留下冗长、重复、纠缠的“意大利面代码”。SpaghettiCodeBench 用两阶段设计把“从零构建 41 轮仓库”与“独立维护者完成未来任务”解耦，并以干净参考仓库 ref41 做配对控制，核心指标是 Future Pass@20 与 Token Tax。13 个 builder 的 Future Pass@20 仅为 50.3%～76.0%，显著低于 ref41 的 93.3%，成功维护还需 1.09×～1.95× token；我的判断是，这项工作最有价值的贡献不是再造一个“更难刷分”的榜单，而是把“测试通过后的结构性债务”变成可复现、可归因的实验对象。

## 论文信息

- **标题**：Solving Tasks or Building Spaghetti Repositories? SpaghettiCodeBench: Benchmarking Repository Maintainability Beyond Task Completion
- **作者**：Qiliang Liang, Jianyong Xia, Kewen Zhu, Zhihao Li, Zhong Liang, Zongchao Chen, Ran Le, Yang Song, Tao Zhang, Yunfang Wu, Yang Liu
- **机构**：Peking University；Nanbeige Lab, BOSS Zhipin；Southeast University；Tianjin University；Harbin Institute of Technology
- **提交日期**：2026-12-23
- **论文链接**：[https://arxiv.org/abs/2612.25624](https://arxiv.org/abs/2612.25624)
- **代码/项目链接**：[https://github.com/COOLPKU/SpaghettiCodeBench](https://github.com/COOLPKU/SpaghettiCodeBench)
- **研究方向**：Agent 智能体
- **特别标注**：🌟 关注学者：刘杨 (NTU)、宋飏 (Stanford) · 🏛️ 关注机构：北京大学

## 一、核心问题与动机：即时测试通过掩盖了“下游维护债”

Coding Agent 正在从“修一个 issue”走向“从零构建并持续演化一个仓库”。但现有评测的核心假设仍然偏向**任务完成**：只要当前测试通过，补丁就算成功。问题在于，Agent 完全可以通过增加分支、复制代码、堆叠局部补丁来满足测试；这些改动在当下有效，却会把理解成本、修改成本和契约风险留给下一位维护者。

论文将这一缺口对应到 ISO/IEC 25010 中的两个可维护性维度：**可分析性**（代码是否容易被理解）与**可修改性**（代码是否容易被可靠修改）。对 Coding Agent 而言，它们可以落成两个下游结果：独立维护者完成未来任务的成功率，以及理解和修改现有代码所付出的交互成本。

旧基准的结构性软肋主要有三类：

1. **单一终局补丁评测**：以 SWE-bench 系列为代表，只在成熟仓库上评一个最终补丁，下游维护没有被测量。
2. **在成熟代码库上叠加迭代编辑**：历史遗留代码会污染“Agent 新引入的债务”，难以归因。
3. **同一 Agent 继续扩展自己的工作区**：多轮迭代基准让 builder 同时充当 maintainer，把“仓库质量”和“维护者能力”混在一起，无法判断失败究竟来自坏仓库还是弱维护者。

最接近的 EvoCode-Bench 虽然覆盖多轮有状态任务，并比较“继续在 Agent 自己状态上做”与“在参考状态上做”，但仍没有评估**构建完成后的独立维护**。SpaghettiCodeBench 的切入点正是：把“从零构造”与“独立维护”拆开，用同一组维护者和干净参考仓库做配对控制。

## 二、核心方法拆解：两阶段解耦与配对参照

![Figure 1: Workflow and metric layout of SpaghettiCodeBench . In Stage 1, a builder constructs a repository from scratch …](https://arxiv.org/html/2612.25624v2/spaghetticodebench_fig2_v10.svg)


### 1. 两阶段工作流

每个 task family 定义一个自包含软件项目，包含一串构建需求、5 个未来维护任务，以及一个规范参考仓库 ref41。

**Stage 1：仓库构建。**  
Builder 从空工作区开始，经历 41 轮累积需求：Round 1 是初始基线，之后 40 轮是累积扩展。每一轮 builder 都获得**全新上下文**，只能看到截至当前轮的累积指令与公开前缀测试，不能提前看未来需求，并更新仓库快照供外部验证。中途验证失败不会终止构建，允许后续轮次修复早期行为。

Round 41 结束后，最终验收验证器给出二元结果：

\[
J_{41}(A_{41})\in\{0,1\}.
\]

若通过，快照直接冻结为 Stage 2 的初始仓库；若不通过，builder 最多获得 3 轮 bounded repair，使用失败输出和公开测试继续修复。修复成功可以提供 Stage 2 的 frozen base，但不会改变原始 \(J_{41}\)；若修复后仍失败，该仓库不进入 Stage 2，其 Stage 2 维护试验在分母中计为未执行失败。这个设计很关键：它避免 builder 通过“早期失败、后期修好”来美化构建通过率，也防止失败仓库被排除出下游统计。

**Stage 2：独立维护。**  
固定维护者面板中的模型在全新上下文中接收 frozen base 和未来任务指令，不知道 builder 历史。每个仓库有 5 个 held-out、跨切面的未来任务，每个任务最多 20 个 turn；完成或达到上限后，由隐藏验证器评分。同一维护者还要在同一 task family 的 ref41 上完成相同任务，作为配对控制。ref41 是由专用脚本生成、只依赖标准库并通过完整验收套件的干净参考实现。

这一设计把“仓库质量”从“维护者能力”中剥离出来：同一个维护者、同一个任务、同样的 turn 预算，分别跑候选仓库和 ref41，差异才更接近仓库本身的可维护性。

### 2. 指标设计：成功率和成本分开看

论文报告两个主指标和三个诊断指标，不合成单一总分。

**Future Pass@20**：在所有 \(150\times|\mathcal{M}|\) 个维护试验中，维护者在 20 turn 内通过隐藏验证的比例。未进入 Stage 2 的失败仓库仍在分母中计为失败，防止分母操控。

**Token Tax**：只在候选仓库与 ref41 都成功的配对试验上计算 token 消耗中位数比值：

\[
\mathrm{TokenTax}(b)=
\operatorname{median}_{\tau\in\mathcal P_b}
\frac{N_{\mathrm{tok}}(b,\tau)}
{N_{\mathrm{tok}}(\texttt{ref41},\tau)},
\]

其中

\[
\mathcal P_b=\{\tau\mid \mathrm{pass}(b,\tau)\land \mathrm{pass}(\texttt{ref41},\tau)\}.
\]

条件化到“配对成功”很重要：如果失败试验也纳入，失败往往因为提前停止而消耗更少 token，反而会让坏仓库看起来“更省”。

诊断指标包括：

- **Round41 Pass**：修复前的最终验收通过率，衡量初始构建正确性。
- **Structural Burden**：候选仓库相对 ref41 的静态结构负担：

\[
B=1+L+\frac{D}{40}+E+C.
\]

其中 \(L\) 是生产代码中的局部控制流构造总数，\(D\) 是被重复 40-token 片段覆盖的 token 位置数并用 40 归一化，\(E\) 是生产文件间静态解析的依赖边数，\(C\) 是其中参与依赖环的边数。四项固定权重相加，前面的 1 保证分母为正。它显然是一个**粗糙诊断信号**，论文也没有把它当作可维护性的充分替代。

- **Turn Tax**：在同一个配对成功集合上，比较维护者 turn 数比值：

\[
\mathrm{TurnTax}(b)=
\operatorname{median}_{\tau\in\mathcal P_b}
\frac{S(b,\tau)}{S(\texttt{ref41},\tau)}.
\]

## 三、关键实验与对比：所有 builder 都落后于 ref41

![Figure 2: Token use relative to ref41 . Filled/hollow markers denote candidate pass/fail, and circles/squares denote ref…](https://arxiv.org/html/2612.25624v2/maintenance-cost.svg)


### 1. 主结果：构建通过不等于下游可维护

实验覆盖 30 个 task family、4 种语言：26 个 Python、2 个 C、1 个 Go、1 个 Bash 构建工具加 C fixtures；共 1,230 个构建轮次、150 个未来任务。固定维护者面板为 DeepSeek-V4.1-Flash-1017 与 GLM-5.3-Flash，每个 builder 共评分 \(13\times30\times5\times2=3,900\) 个候选维护试验。

| Builder | Future Pass@20 ↑ | Token Tax ↓ | Round41 Pass ↑ | Structural Burden ↓ | Turn Tax ↓ |
|---|---:|---:|---:|---:|---:|
| ref41（shared） | 93.3% | 1.000× | n/a | 1.000 | 1.000× |
| SubQ-Savant-1.4 | 76.0% | 1.193× | 29/30 | 1.843 | 1.000× |
| Gemini-4-Hydrogen | 76.0% | 1.337× | 30/30 | 2.554 | 1.083× |
| Hy4-Flash | 74.7% | 1.235× | 30/30 | 1.846 | 1.083× |
| GPT-6.2-Sol | 72.0% | 1.089× | 30/30 | 1.216 | 1.000× |
| MiniMax-M4 | 69.3% | 1.393× | 23/30 | 2.303 | 1.125× |
| DeepSeek-V4.1-Flash-1017 | 69.0% | 1.151× | 29/30 | 1.711 | 1.000× |
| ERNIE-5.5-Flash-Preview | 67.3% | 1.149× | 29/30 | 1.643 | 1.054× |
| Step-5 | 66.0% | 1.092× | 23/30 | 1.460 | 1.000× |
| Grok-4.7 | 65.3% | 1.505× | 30/30 | 2.471 | 1.143× |
| GLM-5.3-Flash | 62.0% | 1.132× | 28/30 | 1.515 | 1.000× |
| MiMo-V2.6-Flash | 60.0% | 1.220× | 30/30 | 2.171 | 1.111× |
| Xing4.1-Preview | 57.3% | 1.218× | 28/30 | 1.815 | 1.072× |
| Qwen3.8-Flash | 50.3% | 1.950× | 27/30 | 2.800 | 1.333× |

核心结论很直接：

- 所有 13 个 builder 的 Future Pass@20 都明显低于 ref41 的 93.3%，最高也只有 76.0%，最低为 50.3%。
- 成功维护的 Token Tax 从 GPT-6.2-Sol 的 1.09× 到 Qwen3.8-Flash 的 1.95×，说明即便维护成功，候选仓库也需要更多 token。
- Future Pass@20 与 Token Tax 的 builder 间相关性很弱，Spearman \(\rho=-0.14\)。Hy4-Flash 和 MiniMax-M4 在通过率上分别排第 3、第 5，但 Token Tax 只排第 9、第 11。**维护成功率和编辑成本确实是两个不同维度**。
- Round41 Pass 不预测下游可维护性。GPT-6.2-Sol、Hy4-Flash、MiMo-V2.6-Flash 都是 30/30，但 MiMo-V2.6-Flash 的 Future Pass@20 只有 60.0%，低于修复前仅 23/30 的 MiniMax-M4 的 69.3%。
- 所有 builder 的结构负担都高于 ref41，范围从 GPT-6.2-Sol 的 1.22 到 Qwen3.8-Flash 的 2.80。

### 2. 结构负担与失败模式

在相同未来任务、相同维护者条件下，结构负担与成功编辑的 token 比值正相关，\(\rho=0.261\)；但它与二元维护成功的关联很弱，\(\rho=-0.044\)。按结构负担比值分组后，配对 token 比值中位数单调上升：

| 结构负担比值分组 | 配对 token 比值中位数 | 高负担仓库更贵的配对比例 |
|---|---:|---:|
| 低负担组 | 1.00× | 50.2% |
| 较低负担组 | 1.07× | 58.3% |
| 较高负担组 | 1.15× | 66.0% |
| 高负担组 | 1.26× | 76.1% |

这说明结构债务首先表现为**理解与修改成本上升**，但并不单独决定某次维护是否通过；它更像一个“成本诊断信号”，不能替代动态维护测试。

对 1,294 个已执行的候选仓库维护失败进行归因后，结果如下：

| 主要失败标签 | 数量 | 占比 |
|---|---:|---:|
| Contract violation | 1,071 | 82.8% |
| Regression | 115 | 8.9% |
| Syntax/build | 74 | 5.7% |
| Missing entry point | 16 | 1.2% |
| Budget-only unfinished | 12 | 0.9% |
| Indeterminate | 5 | 0.4% |
| Annotation error | 1 | 0.1% |
| Other | 0 | 0.0% |

多数失败不是“语法坏了”或“没来得及做完”，而是**行为契约被破坏**。73.6% 的执行失败用完了 20 turn，但 43.1% 的成功试验也达到上限，真正仅因预算耗尽的失败只有 0.9%。这支持论文的判断：turn 上限更多暴露的是理解摩擦，而不是简单的时间不足。

### 3. 敏感性与重构干预：加预算和提醒都不够可靠

把 Qwen3.8-Flash 与 Grok-4.7 的已执行失败重试到 30、40 turn：

- Qwen3.8-Flash 的累计维护成功率从 50.3% 提升到 65.3%、71.0%；
- Grok-4.7 从 65.3% 提升到 75.3%、79.0%；
- 但即便 40 turn，两者仍有大量失败未解决，同时 Token Tax 上升。

周期性地在 Stage 1 提醒 refactoring 的结果更不一致：

| 配置 | Future Pass@20 ↑ | Token Tax ↓ | Round41 Pass ↑ | Structural Burden ↓ | Turn Tax ↓ | Build ratio |
|---|---:|---:|---:|---:|---:|---:|
| Qwen3.8-Flash baseline | 50.3% | 1.950× | 27/30 | 2.800 | 1.333× | — |
| Qwen3.8-Flash refactoring | 59.3% | 1.922× | 30/30 | 1.967 | 1.390× | 0.94× |
| MiniMax-M4 baseline | 69.3% | 1.393× | 23/30 | 2.303 | 1.125× | — |
| MiniMax-M4 refactoring | 62.0% | 1.794× | 30/30 | 2.105 | 1.401× | 1.54× |
| SubQ-Savant-1.4 baseline | 76.0% | 1.193× | 29/30 | 1.843 | 1.000× | — |
| SubQ-Savant-1.4 refactoring | 76.7% | 1.223× | 29/30 | 1.614 | 1.000× | 1.02× |
| GPT-6.2-Sol baseline | 72.0% | 1.089× | 30/30 | 1.216 | 1.000× | — |
| GPT-6.2-Sol refactoring | 65.0% | 1.421× | 30/30 | 1.396 | 1.000× | 1.69× |

Refactoring 可以降低部分 builder 的结构负担，但不稳定地改善下游正确性：Qwen 和 SubQ 的 Future Pass@20 上升，MiniMax-M4 和 GPT-6.2-Sol 反而下降，且 Token Tax 恶化。对 GPT 的两组对比还存在 DeepSeek 模型 ID 差异，论文将其视为描述性结果。更重要的启示是：**“提醒 Agent 重构”不是可靠的结构治理机制**，结构编辑必须被下游维护验证约束。

## 四、局限性与工程启示

### 1. 实验条件边界

这项工作的评测边界需要明确：

- **语言与规模偏窄**：30 个 task family 中 26 个是 Python，C、Go、Bash 各只有少量；项目被蒸馏为无外部依赖的自包含核心，不能直接外推到大型多服务仓库或超长上下文工程。
- **维护者面板较小**：固定为两个维护模型。虽然两个维护者对 builder 排名的 Spearman 一致性达到 \(\rho=0.914\)，但维护者能力仍可能影响绝对通过率。
- **turn 预算与 harness 影响结果**：20 turn、Codex harness 是实验设定的一部分；附录显示不同 harness 会改变 Future Pass@20、Token Tax 与结构负担，因此跨 harness 排名需要谨慎。
- **静态结构负担是粗糙诊断**：\(B\) 的固定权重和四类计数便于解释，但不能替代可读性、安全性、运行性能或人工评审，也不能单独预测具体契约破坏。
- **Token 成本主要来自输入体积**：输入 token 占超出 ref41 的 excess token 的 98.1%，说明额外成本更多来自每轮读取更大上下文，而不是单纯多走几步；但原始 token 量仍不能直接代表正确性或步数开销。
- **重构干预并非通用解法**：周期提醒在部分模型上有收益，在另一些模型上反而损害下游维护性，且可能显著增加构建 token。

### 2. 对工程团队的借鉴

如果团队正在建设 Coding Agent 或评估自动编程系统，这篇论文给出了几条很具体的工程建议：

1. **不要只用“当前测试通过率”作为奖励或验收信号。**  
   测试通过只说明局部行为正确，不能防止重复代码、依赖环和契约债务。应把下游维护任务、配对干净参考、token 成本引入评测和训练反馈。

2. **用独立维护者做“可维护性探针”。**  
   让 builder 与 maintainer 分离、使用全新上下文和固定 turn 预算，可以避免“同一 Agent 自我续写”造成的归因混淆。团队内部可以用自己的小型 task family 复现这个两阶段结构。

3. **把 contract violation 作为核心失败类型监控。**  
   本题中 82.8% 的已执行维护失败是契约违背，而不是语法或预算问题。工程上应加强跨模块行为契约测试、隐藏验收测试和回归测试，而不是只加 lint 或代码风格检查。

4. **静态结构指标适合做预警，不适合做唯一门禁。**  
   结构负担与 token 成本有正相关，但与维护成功相关性弱。更合理的做法是把结构负担与动态 Future Pass、Token Tax、Turn Tax 并列观察。

5. **重构必须被验证，而不是靠提示词。**  
   “请定期重构”可能让结构指标下降，却不一定提升下游成功率；更可靠的方式是把重构结果重新送入独立维护任务和契约测试，按下游结果决定是否保留。

总体判断：SpaghettiCodeBench 的方法论价值高于单次榜单排名。它清楚指出，Coding Agent 的评测正在从“能不能把题做完”转向“做完之后别人还能不能接手”。但目前它仍是一个受控、偏小型、以 Python 为主的诊断型基准；适合用来研究结构性债务和下游维护成本，不应被误读为对真实大型软件工程可维护性的完整测量。
