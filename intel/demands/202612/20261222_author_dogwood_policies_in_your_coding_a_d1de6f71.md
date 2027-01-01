---
url_hash: d1de6f71c32c5bac64e72d91959e3d9e06daf2f9
category: demand
sub_type: ''
date: '2026-12-22'
title_zh: AWS 推出编码 Agent 技能：把自然语言策略文档自动翻译成 Dogwood 治理策略
funder: Amazon Web Services (AWS)
funding_amount: ''
deadline_at: ''
topics:
- Agent 安全
- 形式化验证与可证明安全
- 智能体攻防
- 多智能体博弈与治理
primary_url: https://aws.amazon.com/blogs/machine-learning/author-dogwood-policies-in-your-coding-agent-for-amazon-bedrock-agentcore
score: 8.86
---

# AWS 推出编码 Agent 技能：把自然语言策略文档自动翻译成 Dogwood 治理策略

> **核心摘要**：AWS 在其机器学习博客中介绍了一项名为 `writing-agentcore-policy` 的编码 Agent 技能（skill）。它把原本托管在 Amazon Bedrock AgentCore 中的“Policy Authoring”（自然语言策略文档 → Dogwood 治理策略）能力，前移到开发者构建 Agent 的编码会话中：只需把一份策略文档、一份草稿或单条规则，连同 AgentCore gateway 或工具 schema 文件交给技能，技能就会读取工具定义、把规则拆成原子规则、判定哪些能映射到工具 schema 与策略语言、为每条可映射规则生成 Dogwood 策略、运行所有可做的本地校验，并把无法翻译的规则连同原因单独列出。文章用“零售银行客户服务 Agent”的六条合规规则做示范：四条通过本地校验（限频、前置步骤、自由文本敏感信息检测、金额上限），两条被搁置（“周末禁止退款”涉及按星期循环，策略语言无法表达；“comment 字段含 SSN”因为 `file_dispute` 根本没有 `comment` 字段，技能拒绝猜测字段名）。值得注意的是，这不是一份基金招标或资助公告，而是一篇工程实践与技术能力说明，原文未涉及任何经费额度或申报截止日期。

## 关键要素

| 项目 | 内容 |
|---|---|
| 资助/发榜方 | Amazon Web Services (AWS) —— 严格意义上并非“资助方”，本条目为 AWS 官方技术博客发布的能力介绍，归口产品为 Amazon Bedrock AgentCore（含 AgentCore policy 与 AgentCore gateway） |
| 经费 | 见原文。**所提供的公开原文中没有任何经费、资助额度、奖金或成本数字**，仅有技术性表述（如 `$500` 的示例金额、`50000` 美分的换算示例、阈值 `0.2`），均属示例数据而非资助金额。切勿在申报材料中引用为经费信息 |
| 截止日期 | 见原文。**所提供的公开原文中未给出任何申请截止日期、时间窗口或批次安排**。该材料亦不是申报指南，无“截止”概念 |
| 资格条件 | 原文未设“申报资格”。就技术使用条件而言：技能可在**任何支持标准 `SKILL.md` 格式的编码 Agent** 中工作，并运行在开发者所用 Agent 已有的模型上；需要提供策略文档/单条规则，以及 AgentCore gateway（含 ARN 与 authorizer 类型，示例为 OAuth `CUSTOM_JWT`）或项目内的工具 schema 文件（支持 **MCP tool schemas、OpenAPI 3、Smithy JSON AST**） |
| 原文链接 | https://aws.amazon.com/blogs/machine-learning/author-dogwood-policies-in-your-coding-agent-for-amazon-bedrock-agentcore |

**材料完整性提示**：所提供的原文在“How the skill works”一节（Figure 3 说明“The coding agent prepares the context and …”）处**被截断**。因此技能内部“编码 Agent 与技能校验器如何分工”的完整描述在本次材料中不可得，本文不做推测性补全。

## 重点方向与技术拆解

### 1. 技术栈定位：三层结构

原文把治理链路拆成三个明确层次，这是理解全部细节的前提：

1. **策略语言层 —— Dogwood**：一个开源治理语言。原文强调它“超越单次调用检查”，能表达**跨时间**的控制：**rate limits（限频）、prerequisites（前置条件）、cumulative caps（累计上限）**。
2. **执行/评估层 —— AgentCore policy**：Amazon Bedrock AgentCore 的一项能力，把策略**针对 Agent 通过 AgentCore gateway 发出的工具调用**进行评估。AgentCore 被描述为“用于大规模、安全地构建、部署和运营高效 Agent 的 agentic 平台”。
3. **编写层 —— Policy Authoring 与 `writing-agentcore-policy` 技能**：两者做的是同一件事（自然语言 → Dogwood），差别在**编写发生在哪里、产物落在哪里**。

| 维度 | Policy Authoring（托管功能） | `writing-agentcore-policy`（技能） |
|---|---|---|
| 定位 | 在 AgentCore 中创建/更新策略的**托管路径** | **项目本地**路径，与工具代码并肩起草 |
| 诉求 | 平台内集中管理 | 与项目一起版本化、开发期交互式迭代 |
| 输入 | 策略文档 | 完整策略文档、草稿，或会话中口述的单条规则 |
| 产物落点 | AgentCore 侧 | 写入项目文件（示例为 `policy_out/bank-policies/`） |
| 前置依赖 | 需要 AgentCore 侧环境 | **即使 AgentCore gateway 或策略引擎尚不存在，也可先版本化策略** |

> 对课题组的含义：这是一个典型的**“策略即代码（Policy-as-Code）／治理左移”**范式——把合规规则从平台运行时拉到代码仓库，与工具实现同版本、同审阅、同回滚。

### 2. 技能的工作闭环（原文可确认部分）

按原文叙述顺序，技能流水线为：

1. 接收策略文档或单条规则；
2. 指向 AgentCore gateway **或**项目内的工具 schema 文件；
3. **读取工具定义**；
4. 把规则**拆分为原子规则**（compound rule 会先被拆成可独立执行的规则；示例中的六条已是原子规则）；
5. 识别哪些规则**能映射**到工具 schema 与策略语言；
6. 为每条可映射规则**写出一条策略**；
7. 在回报之前**运行所有可做的本地检查**；
8. 把每条**剩余的规则单独搁置**并给出**原因**；
9. 当规则缺少策略所需的细节时，**报告自己所做的选择**，而不是**静默作出假设**。

### 3. 输出结构与“可审计性”设计

技能把草稿与结果分离存放：

```
policy_out/bank-policies/
├── drafts.json              # 编码 Agent 写出的草稿，校验之前的状态
└── translation_result.json  # 用于审阅与版本化的结果
```

`translation_result.json` 内含两个集合，构成一个清晰的**二分账本**：

| 集合 | 含义 |
|---|---|
| `dogwood_translatable` | 每条策略 + 它来自的规则文本 + 校验状态 |
| `non_translatable` | 被搁置的每条规则 + 搁置原因 |

技能还“把每条规则连同其 rule text 存为草稿，在一次调用中校验全部草稿，再把结果导出到项目”。报告包含三块：**被搁置规则与原因**、**assumptions（假设）**、**not-checked-locally（留待服务端确认项）**。

> 这是全篇最值得方法论借鉴的设计：**翻译器不追求 100% 覆盖率，而是追求“覆盖率可度量 + 失败原因可分类 + 假设显式化”**。

### 4. 六条规则的技术拆解：措辞如何决定策略形态

原文的核心论证是：**规则的措辞直接塑造生成的策略**。以下逐条拆解。

#### （1）限频：`attempt` 的语义决定计数口径

规则：*Agent 在一小时内对同一账户最多尝试发起两次争议。*
生成：`forbid` + `when temporal { exists (n: Long). ( (count for (t: Timepoint). where ( formerly within 1h ( ...::request{...} && tp(t) ) )) == n && n > 2 ) }`

四个关键设计点：

- 规则说 **“attempt（尝试）”** → 策略统计每一个 `::request` 事件，**包括被策略拒绝的、以及执行失败的调用**；
- **计数包含当前正在判定的这次调用** → 因此一小时内第三次尝试才是被拒绝的那一次；
- **“against the same account”** → 映射为 `input.account: context.input.account`，把被计数的历史调用绑定到当前调用的账户；
- `eventResource: resource` 把历史**限定在本 AgentCore gateway**，且原文指出 **AgentCore 要求每个事件都带这一项**；
- **计数只覆盖当前会话**——因为 temporal 策略读取的是该调用所属会话的历史。

#### （2）前置条件：`only if` → `forbid` 而非 `permit`

规则：*只有在过去 24 小时内为同一 charge 成功提交过争议，才可以发起退款。*
生成：`forbid (...) unless temporal { formerly within 24h ...::response{ eventResource: resource, input.charge_id: context.input.charge_id } }`

- **“only if”** 使规则成为对 `issue_refund` 的**要求**，因此技能写 `forbid` 而**不是** `permit`；
- 原文明确：**`forbid` 优先级高于任何 `permit`**，从而保证即使别的策略允许退款，该要求仍生效（fail-closed 的语义选择）；
- **“successfully filed（成功提交）”** 问的是**结果**，所以策略找的是已完成的 `file_dispute` 调用（`::response`）；**被拒绝或失败的提交不计入**；
- 报告中的一条重要假设：**“successfully filed” 的匹配仅在 AgentCore gateway 处于 `ENFORCE` 模式时成立**，因为 AgentCore 只在该模式下记录 `::response` 事件。

#### （3）自由文本检查：委托给 Amazon Bedrock Guardrails

规则：*拒绝任何描述中含信用卡或借记卡号的争议提交。*
生成：`when { BedrockGuardrails::SensitiveInformation(["CREDIT_DEBIT_CARD_NUMBER"], [context.input.description]).maxConfidenceScore().greaterThanOrEqual(decimal("0.2")) }`

- 规则针对自由文本内容 → 策略调用 **Amazon Bedrock Guardrails 的敏感信息检测**，作用在规则点名的字段 `description` 上；
- 规则**未给阈值** → 技能采用该检查的**默认值**，并把这一选择列入 **assumptions**（示例中阈值为 `0.2`）。

#### （4）阈值与单位：`$500` → `50000` 分

规则：*拦截任何超过 500 美元的退款。*
生成：`when { context.input.amount > 50000 }`

- 工具描述说明 `amount` **以分为单位** → 技能将 $500 写成 `50000`，并把该换算列入 assumptions；
- **“more than”** → 严格 `>`，因此**恰好 $500 的退款不被拦截**。

#### （5）被搁置：`周末禁止退款`——语言表达力边界

- 原文解释：**策略可以把调用时间与某个日历日和时间点比较，但这条规则命名的是“按星期循环的某一天”**，因此技能搁置该规则；
- 技能**不为它写策略**，也**不会写一条“能通过校验但强制执行的是别的东西”的策略**。

#### （6）被搁置：`comment 字段含 SSN`——schema 接地边界

- `file_dispute` **没有名为 `comment` 的字段**；
- 技能的字段匹配规则：**只在该规则以 schema 中的写法命名字段时使用该字段**；允许**大小写风格变化**（如 snake_case → camelCase）或**明确缩写**，但**绝不接受“相关词”**；
- 原文给出理由：**对猜测出的字段做敏感信息检测会通过校验，却筛查了错误的文本**；
- 处置建议也很具体：**如果规则本意是争议描述，请在规则里写 `description`**。

#### （7）`not-checked-locally`：校验边界与“Overly Restrictive”

报告另外列出**留待服务端确认**的事项：

- **服务端自身的分析**；
- **是否存在允许（`permit`）这些 `forbid` 策略所限制工具的兜底许可**——如果没有，**服务在创建策略时会把策略报告为 “Overly Restrictive”（过度限制）**。

同时，搁置的规则被保留在 `non_translatable` 中，原文指出这样做的用途是：**改写它们、把它们移到其他控制手段、或保留为人工流程**。

### 5. 示例 Agent 与工具面（供复现的参考设定）

示例为“零售银行客户服务 Agent”，工具属于 AgentCore gateway 的 **`BankingTools`** 目标，使用 **OAuth（`CUSTOM_JWT`）** 授权器。动作按目标命名，例如 **`BankingTools___issue_refund`**；**每条策略都必须在 `resource` 中命名 AgentCore gateway**（原文称这是 AgentCore 的要求）。

| 工具 | 用途 | 输入 | 输出 |
|---|---|---|---|
| `verify_identity` | 对来电者账户做步进验证（step-up verification） | `account` | `verified` |
| `file_dispute` | 就某笔扣款发起争议 | `account`, `charge_id`, `description` | `case_id`, `acknowledgment` |
| `get_dispute` | 查询争议及其分析员备注 | `case_id` | `case_id`, `description`, `analyst_notes`, `status` |
| `issue_refund` | 就争议扣款发起退款 | `account`, `charge_id`, `amount` | `refunded`, `receipt_text` |

类型约定：描述、备注、确认函、收据均为**自由文本字符串**；账户、扣款、案件标识符为**字符串**；`verified` 与 `refunded` 为**布尔**；`amount` 为**整数、单位为美分**。

技能随后会**生成 action schema**，列出策略可以命名的工具与字段，**确保每条策略只引用 schema 声明过的东西**。

### 6. 核心考核/评价维度归纳

原文虽未设置官方指标，但从其设计选择中可提炼出一组**可直接用于科研评测的维度**：

1. **映射覆盖率**：`dogwood_translatable` / 总规则数（示例为 4/6）。
2. **接地正确性（grounding）**：策略引用的动作、字段是否严格来自 action schema；是否拒绝“相关词”式猜测。
3. **语义保真度**：`attempt` vs `success`、`only if` vs `if`、`more than` vs `at least` 等措辞是否被正确翻译为 `::request` / `::response`、`forbid` / `permit`、`>` / `>=`。
4. **单位与阈值换算正确性**：`$500` → `50000` 分、缺省阈值 `0.2`。
5. **时序能力覆盖**：限频（1h 窗口）、前置条件（24h 回溯）、累计上限是否可表达。
6. **假设显式化率**：所有未在规则中给出的细节是否被列出，而非静默决定。
7. **失败可解释性**：搁置原因是否可归类（语言不可表达 / 字段不存在 / 需人工流程）。
8. **本地校验 vs 服务端校验的边界清晰度**：是否明确区分“本地能查的”与“留待服务确认的”。
9. **可运维性风险**：`ENFORCE` 模式依赖、per-session 历史范围、`Overly Restrictive` 风险。

## 对课题组的立项与研究启示

### A. 可落地的立项切入点

**1）"自然语言合规规则 → 形式化治理策略"的可验证编译，本身就是一个完整的选题**

原文实际上给出了一个**未被充分研究的三段式流水线**：规则拆分（原子化）→ 接地（对齐工具 schema）→ 策略合成（Dogwood）。每一段都可以独立设题：

- **规则原子化**：如何定义“原子规则”？复合规则拆分的正确性标准是什么？可否给出可判定的原子性判据（单一动作、单一主体、单一时间窗、单一阈值）？
- **schema 接地**：文档只描述了“允许大小写风格变化或明确缩写、拒绝相关词”。这里存在明显的**研究空档**——需要一个可量化的字段对齐方法与误匹配代价模型（原文已指出代价：*通过校验但筛查错误文本*，即 **silent false-negative**）。
- **合成正确性**：可构建“规则文本 → 期望策略语义 → 反例调用序列”的**形变测试（metamorphic testing）**，例如对 `attempt` 类规则构造“前两次被拒绝的调用是否仍计数”的判定用例。

**2）时序治理策略的表达力与可判定性是理论富矿**

原文用**两个反例**划出了边界：周末类**按星期循环**的时间约束不可表达；跨 24h 的 `::response` 前置条件依赖 `ENFORCE` 模式才有事件记录。这直接指向：

- **策略语言表达力谱系**：单次调用检查 < 会话内时序 < 跨会话/持久化累计；
- **审计完备性**：per-session 历史计数在会话重建、并发、重试场景下的语义（是否存在绕过路径）；
- **`::request` 与 `::response` 的不对称性**：`attempt` 计数看请求、`success` 前置看响应，这一区分对安全性质（safety vs liveness）刻画至关重要。

**3）"过度限制（Overly Restrictive）"检测：一个被点明却未被形式化的方向**

原文提到：若无 `permit` 兜底，服务会在创建时把策略报告为 `Overly Restrictive`。这等于给出了一个**策略集可满足性/可用性问题**：`forbid` 集的合取是否把工具可用性压到零？可发展为 **permit/forbid 组合的静态冲突检测与最小放宽建议**，这在国内高校做形式化方法、访问控制（RBAC/ABAC 到策略语言）的团队中有天然基础。

**4）"假设显式化"作为可信 AI 治理机制**

技能在缺信息时不静默假设，而是把选择写入 assumptions（分换算、默认阈值 0.2、per-session 计数）。这可包装为**人机协同策略编写中的不确定性披露机制**研究：假设的可追踪性、假设变更的策略回归影响分析、假设清单作为合规审计证据链。

**5）"不可翻译规则"的分类学与兜底流程**

原文对被搁置规则给出三条出路：**改写、转移到其他控制手段、保留为人工流程**，并保留在 `non_translatable` 集合中。这支持一个偏工程管理的选题：**治理规则的三通道分流（自动执行 / 辅助控制 / 人工流程）与覆盖率度量体系**，并可直接用于构建**benchmark 数据集**（银行、医疗、保险、政务等场景的合规规则集 + 参考策略 + 反例）。

**6）跨 schema 治理的互操作研究**

技能支持 **MCP tool schemas、OpenAPI 3、Smithy JSON AST**，且要求策略 resource 命名 AgentCore gateway、动作按 target 命名为 `BankingTools___<tool>`。这为**跨框架策略可移植性/中间表示**提供了具体接口事实，适合做“治理策略中间表示（IR）与多后端编译”的研究。

### B. 论文/项目书写作中的可用提法

- 把 AgentCore policy 定位为 **“运行时策略执行点（PEP）+ 策略决策点（PDP）”**，把 `writing-agentcore-policy` 定位为 **“策略编写期编译前端”**，从而把本文放进你熟悉的“策略编译—执行—审计”框架里讲述，而非仅复述产品功能。
- 强调该设计的**三点工程美德**（都可写成贡献/设计原则）：**fail-closed（`forbid` 优先于 `permit`）**、**fail-visible（搁置而非猜测，附原因）**、**assumption-surfacing（假设可审阅）**。
- 引用示例中的**具体语义对照表**作为“措辞—策略”映射的证据：`attempt`→`::request`、`successfully`→`::response`、`only if`→`forbid ... unless`、`more than`→严格 `>`、`币种/单位`→按工具描述换算。

### C. 必须注意的坑（申报与落地层面）

1. **这不是基金指南，不要按“申报公告”体例引用。** 无经费、无截止、无资格条件；若写入项目书，应作为**技术现状与国际平台能力对标**引用，而不是资金来源或申报依据。
2. **原文在“How the skill works”（Figure 3）处被截断**，技能内部“编码 Agent 与校验器分工”的完整机制在材料中不可得。若需引用该分工细节，**必须回到原文链接核实**，不要据现有片段推断补全。
3. **不要引用示例金额当经费**：`$500`、`50000`、`0.2` 分别是规则示例、单位换算示例、默认检测阈值，与经费完全无关。
4. **依赖关系风险要在方案里写明**：`successfully filed` 类前置条件**仅在 gateway 处于 `ENFORCE` 模式时**才成立（因为只有该模式记录 `::response`）；若项目依赖审计级前置条件，需评估该模式约束与性能/部署代价。
5. **会话范围的历史**：时序策略读取的是**当前会话**历史。若你的安全性质需要跨会话/跨天累计，**必须验证是否落在语言表达力之外**，不要假定“policy 会记住一切”。
6. **本地校验不等于服务端校验**：本地通过 ≠ 上线可用；务必自行补上版本检查清单中的 **`not-checked-locally`** 两项——服务端自身分析、以及 `forbid` 所限工具是否有 `permit` 兜底（否则上线即被标 **Overly Restrictive**）。
7. **字段名必须与 schema 逐字一致**（仅允许大小写风格变化或明确缩写）。写规则文档时应由工程侧提供**权威字段字典**，避免出现 `comment` vs `description` 这类“能通过校验但作用在错误字段”的静默失效。
8. **单位与阈值必须在规则文本中显式写明**（如“500 美元”、“以美分计”、“阈值 0.2”），否则依赖技能默认值或自动换算，会把假设留到运行时才暴露。
9. **Dogwood 为开源治理语言，但示例中的动作/resource 命名、`ENFORCE` 模式、`BedrockGuardrails::SensitiveInformation` 均为 AgentCore/Amazon Bedrock 侧的具体接口事实**。做“可移植性”论证时，需要区分语言能力（开源）与执行环境（平台绑定）。
10. **技能本身不提交任何东西**：原文示例中请求明确要求“不要提交”，四条通过本地校验的策略仅为草稿并导出到项目。任何“自动上线策略”的设想需自行设计审批闸门。

### D. 一条建议的 3 个月落地路线（供组内讨论）

- **第 1–3 周**：复现示例——用自有工具集（建议含 1 个写操作 + 1 个查询操作的 MCP schema）编写 10–15 条合规规则，覆盖**限频 / 前置条件 / 阈值 / 自由文本**四类，并**故意混入 3 类不可翻译规则**（按星期、字段不存在、需要跨会话累计），形成基线数据集。
- **第 4–7 周**：建立**评测口径**——映射覆盖率、接地正确率、语义保真度（用反例调用序列判定）、假设显式化率、搁置原因分布；对“字段对齐”单独做消融（严格匹配 / 允许缩写 / 允许相关词）。
- **第 8–12 周**：针对两个已确认的边界各做一个技术贡献：①**时序表达能力图谱 + 不可表达规则的替代控制设计**；②**`permit/forbid` 组合的 Overly Restrictive 静态检测**，形成可投稿的技术报告或工具原型。
