---
url_hash: 387e9364dd0db1c04603143d385ce8da8d81ffea
category: demand
sub_type: ''
date: '2026-12-24'
title_zh: AWS 在 Bedrock AgentCore 中正式接入第三方护栏，统一管控 Agent 安全策略
funder: Amazon Web Services (AWS)
funding_amount: ''
deadline_at: ''
topics:
- Agent 安全
- 智能体攻防
- 红队与安全评测
- 企业级Agent
primary_url: https://aws.amazon.com/blogs/machine-learning/bring-third-party-guardrails-to-your-ai-agents-in-amazon-bedrock-agentcore
score: 9.15
---

# AWS 在 Bedrock AgentCore 中正式接入第三方护栏，统一管控 Agent 安全策略

> **核心摘要**：AWS 宣布 Amazon Bedrock AgentCore 的 policy（策略）能力正式支持第三方护栏（guardrail）提供商，将企业已有的 AI 安全检测能力（如提示注入、敏感数据、有害内容识别）统一收敛到 AgentCore 网关背后的策略引擎中执行。企业无需改造每个 Agent，只需用既有许可证注册提供商，通过 AgentCore Identity 管理凭证，在 Cedar 策略中以命名空间方式调用检测器或既有 profile，由 AgentCore 在做出一致性 allow/deny 决策前完成评估。首发接入 5 家（Check Point、Netskope、Rubrik、SentinelOne、Zscaler），并预公告 CrowdStrike。核心设计原则是“检测可以是概率性的，但执行必须是确定性的”，且当提供商不可达、超时、凭证被拒或报错时一律拒绝请求（fail-closed）。**注意：本文是产品能力发布与技术博客，不是基金/项目申报通知，原文未给出任何经费额度与截止日期。**

## 关键要素

| 项目 | 内容 |
| --- | --- |
| 资助/发榜方 | Amazon Web Services (AWS)（原文为官方 Machine Learning Blog 技术发布，非科研资助机构） |
| 经费 | 原文未提及任何经费、资助额度或成本报价（原文仅提示“需持有第三方提供商的有效许可证”与 API 凭证） |
| 截止日期 | 原文未提及任何申报/申请截止日期（不适用） |
| 资格条件 | 见下方“使用前置条件”一栏；本质是技术接入前提，而非申报资格 |
| 时间节点 | 原文称：2026 年 6 月宣布在 AgentCore policy 中支持 Amazon Bedrock Guardrails，并**预公告**第三方护栏提供商支持；在 AWS re:Invent 2026 宣布第三方护栏在 Amazon Bedrock AgentCore policy 中**正式可用（GA）** |
| 首发提供商 | Check Point AI Guardrails、Netskope AI Guardrails、Rubrik Agent Cloud、SentinelOne Prompt Security、Zscaler AI Guard；已预公告计划支持 CrowdStrike |
| 原文链接 | https://aws.amazon.com/blogs/machine-learning/bring-third-party-guardrails-to-your-ai-agents-in-amazon-bedrock-agentcore |

**技术接入前置条件（原文 Prerequisites 汇总）**

- 具备创建与管理 AgentCore 网关、策略引擎、策略，以及 AgentCore Identity 中 API key 凭证提供方的 AWS 账号权限；
- 一个已挂载 AgentCore runtime 目标的 AgentCore 网关；
- 与该网关关联的策略引擎，或具备创建并关联策略引擎的权限（**每个网关只能关联一个策略引擎**）；
- 目标第三方护栏提供商的有效许可证与 API 凭证；
- 若复用既有安全团队管理的配置，需提供提供商 **profile ID**；
- 网关执行角色需具备读取提供商凭证的权限；
- 网关需部署在支持第三方护栏的 AWS 区域。

## 重点方向与技术拆解

### 1. 着力解决的三类工程痛点

原文把“把安全厂商的检测能力放到每个 Agent 前面”的难点归纳为：各提供商 API、凭证、返回格式、重试行为互不相同；每个 Agent 各自集成会导致重复开发；缺少统一策略下发点，也无法解释某次动作为何被允许或被拒绝。由此，AgentCore 的定位是**在网关层建立单一策略执行点（PEP）**，而不是把 SDK 塞进 Agent。

### 2. 请求链路与判定机制

- 用户在客户端发起请求 → 进入 **AgentCore 网关** → 受治理流量被送往关联的 **策略引擎**；
- 策略引擎调用已配置的 Amazon Bedrock Guardrails 与第三方提供商检测；
- 提供商执行检测并返回结果，AgentCore policy 将结果与 **Cedar 策略** 比对评估；
- 评估输出三种处置：**允许、拒绝，或抑制/脱敏输出**；
- 允许的请求才到达网关目标（如运行在 AgentCore runtime 上的 Agent）；
- **AgentCore Identity** 保存提供商 API key；决策记录写入 **AgentCore Observability 与 Amazon CloudWatch**。

**关键设计原则：**

| 原则 | 含义 | 研究/工程价值点 |
| --- | --- | --- |
| 检测概率性 / 执行确定性 | “Detection can be probabilistic, but enforcement is deterministic.” | 把不确定模型输出转为可审计的二元治理决策 |
| Fail-closed | 提供商不可达、超时、凭证被拒或返回错误时，请求被拒绝 | 可用性与安全性的权衡，是可靠性与 SLA 设计的关键变量 |
| 策略外置化 | 检查运行在 Agent 之外的网关/策略层，移除 Agent 内集成代码，防止 Agent 自行更改策略判定 | 面向不可信/可能被提示注入操纵的 Agent 的隔离假设 |
| 拒绝优先 + 显式允许 | 策略引擎默认 deny，`forbid` 只收窄已由 `permit` 授予的访问 | 需要先建立 baseline permit（示例中为 `AgentCore::Action::"<TargetName>___POST:/invocations"` 针对 `AgentCore::Gateway::"<gateway-arn>"`） |

### 3. 三种核心收益（原文明确列出）

1. **复用既有安全运营资产**：安全团队继续使用已调优的提供商、检测器类别与 profile，无需为每个 Agent 重建；
2. **构建单点确定性执行**：将 Bedrock Guardrails、第三方提供商与其他策略条件的结果综合为一致的 allow/deny，并集中可视化；
3. **把执行留在 Agent 之外**：降低提示注入改写策略判定的风险。

### 4. 典型应用场景（原文 Use cases）

- **跨 Agent 团队统一一套 AI 安全策略**：安全团队一次配置既有 provider profile 到 AgentCore policy，取代各团队各自集成；
- **在执行受治理动作前拦截提示注入**：在 Agent 调用工具或访问数据之前，拒绝疑似提示注入、越狱尝试、有害内容；
- **防止受监管数据外泄**：对金融、医疗等行业，在响应到达调用方之前拦截含个人数据的输出；对最敏感数据可叠加 Amazon Bedrock Guardrails 与第三方检查。

### 5. 三个实施步骤与关键配置细节

**Step 1 注册提供商**：在与网关关联的策略引擎中，于 Guardrail providers 区域注册；Amazon Bedrock Guardrails 是默认唯一列出的提供商。推荐先以 **“Emits logs only”（仅输出日志）** 的 enforcement 模式关联网关，此模式下 AgentCore 逐请求评估但不阻断，CloudWatch 策略指标统计“本会被允许/拒绝”的请求量——即**影子模式/灰度验证**。注册项包括：

- Provider：选择支持的提供商；
- API key：在 AgentCore Identity 中选择或创建 API key 凭证提供方；也可自建 **AWS Secrets Manager** 密钥并打标签 `BedrockAgentCoreThirdPartyGuardrailsSecret`；
- Detection endpoint：优先用提供商默认端点；需租户专属端点时填入提供商给出的 URL。

**Step 2 编写策略**：可用 Prompt、Form、Code 三种方式，示例走 Code。原文示例的 `forbid` 语句语义为：当目标匹配时，调用 `<Namespace>::Custom("<profile>", [context.input.prompt]).allowed()`，若 profile 不允许则拒绝。需注意**先有 baseline permit 才可通过默认的 Strict 校验模式**；示例 permit 对所有 principal 生效，Strict 校验可能告警，故在 Permissive 模式下创建，**生产环境应将 permit 收敛到可调用该 Agent 的 principal 范围**。

**Step 3 先测试再强制（enforce）**。

### 6. 五家首发提供商的检测器与阈值（原文表格整理）

| 提供商 | 返回语义 | 提示注入检查（示例写法） | Profile 检查 |
| --- | --- | --- | --- |
| Check Point AI Guardrails | Level | `["l1_confident", "l2_very_likely"].contains(CheckPoint::PromptAttack([context.input.prompt]).level)` | `!CheckPoint::Custom("<project-id>", [context.input.prompt]).allowed()` |
| Netskope AI Guardrails | Level | `["high"].contains(Netskope::PromptInjectionAndJailbreaking([...]).level)` | `!Netskope::Custom("<profile-name>", [...])` |
| Rubrik Agent Cloud | Score | `Rubrik::PromptInjectionDirect([...]).confidenceScore.greaterThanOrEqual(decimal("0.75"))` | `!Rubrik::Custom("<policy-uuid>", [...])` |
| SentinelOne Prompt Security | Score | `PromptSecurity::Security::PromptInjectionEngine(["CLASSIFIER"], [...]).CLASSIFIER.confidenceScore.greaterThanOrEqual(decimal("0.8"))` | `!PromptSecurity::Custom("<policy-name>", [...])` |
| Zscaler AI Guard | Score | `Zscaler::PromptInjection([...]).confidenceScore.greaterThanOrEqual(decimal("0.9"))` | `!Zscaler::Custom("<ai-guard-user>", [...])` |

可见 **Level 型（离散置信等级，闭集判断）与 Score 型（连续置信度，需设阈值 0.75 / 0.8 / 0.9）的异构返回语义，被统一抽象到 Cedar 策略表达式层**，这是本次集成最值得关注的“接口归一化”设计。

### 7. 可观测性与指标口径（原文可核实项）

- 策略指标发布到 **Amazon CloudWatch**；
- 在 **enforce 模式** 且开启**网关追踪**时，policy span 内含：**授权决策、起决定作用的策略（determining policies）、策略引擎模式、总延迟与各提供商护栏延迟**；
- 这意味着**延迟可按提供商分别计量**，是研究多提供商并联检测开销的关键数据来源。

## 对课题组的立项与研究启示

> 首先明确边界：本文是 AWS 产品能力发布博客，**不是基金/项目申报指南**，原文也不含经费额度、截止日期、申报资格。因此它更适合被用作**“企业前沿平台能力与工程约束”的调研证据**、预研基础，或横向合作/产学研对接的技术依据；不应被写成“资助通知”类条目。若需申报，请以国家自然科学基金、国家重点研发计划、省部级课题等正式指南为准。

### 可落地的切入点

1. **概率检测 → 确定性执行的形式化与验证（强学术属性）**：原文“检测概率性、执行确定性”加上 Cedar 策略，天然构成“概率性上游信号 + 确定性策略语言”的组合。可做 Cedar 策略集的一致性/冗余/冲突检测、`forbid` 与 `permit` 组合的可满足性判定、授权决策的可解释性（determining policies）验证，以及“影子模式指标 → enforce 后误拒率”的离线估计方法。
2. **Fail-closed 语义下的可用性—安全性权衡建模**：原文明确“不可达/超时/凭证被拒/报错即拒绝”。可建立带超时与重试参数的双目标模型（安全事件漏放率 vs 服务可用性/尾延迟），研究多提供商并联/串联、熔断与降级策略的最优配置。这类工作有清晰的落地价值。
3. **异构检测器接口归一化与阈值标定**：Check Point/Netskope 用 Level，Rubrik/SentinelOne/Zscaler 用 Score 且阈值不同（0.75/0.8/0.9）。可研究跨提供商的阈值对齐、等级—分数映射、校准方法（conformal prediction、风险控制）、多检测器融合与共识策略。
4. **提示注入/越狱检测的基准与对抗评测**：原文将“在工具调用或触达数据前拦截”列为核心用例，且列出各家的专用注入检测器。可在统一网关入口构建多提供商横向评测框架（含直接注入 `PromptInjectionDirect`、分类器 `CLASSIFIER`、引擎类 `PromptInjectionEngine` 等不同检测范式），研究跨检测器迁移性、对抗鲁棒性、以及被集成的 profile 与单检测器之间的漏报差异。
5. **网关层集中治理的可审计性与合规**：CloudWatch + Observability 记录决策与分提供商延迟，可用于“AI 系统审计日志最小充分集”“决策可复现性”研究；对金融/医疗场景（原文明确提及），可研究敏感数据脱敏（suppress/redact）在网关层的策略表达与最小化外发数据（避免把全量提示词发往第三方）的设计。
6. **多 Agent / 多团队策略一致性**：每个网关仅可关联一个策略引擎、策略引擎是唯一执行点——这为“组织级 AI 安全基线唯一化”提供了天然的实验对象。可研究跨网关策略同步、策略漂移检测、以及不同 Agent 团队共享 profile 时的权限最小化（把示例中宽泛 permit 收敛到 principal 范围作为最佳实践与实验变量）。

### 注意事项（易踩坑）

- **不要把“预公告”当“已可用”**：原文区分了 GA 的 5 家与**预公告**的 CrowdStrike；立项材料里引用能力矩阵时要标注状态与时点（2026 年 6 月预公告 / re:Invent 2026 GA）。
- **不要自行补全未披露信息**：原文未给出各提供商的价格、限流、支持的完整区域列表、检测器类别清单、SLA 数值，也没有给出任何成本估算；论证书中若需这些数据，须另行调研并注明来源。
- **官方政策示例使用了全员可调用的 permit**，原文自己提示 Strict 校验可能告警、生产环境需按 principal 收敛——引用示例代码时应保留这一警示，避免把“教学用宽松配置”当作生产基线。
- **合规与数据出境/外发**：第三方护栏意味着提示词与模型输出需发送到外部提供商，研究方案与伦理审查材料中应说明数据最小化、脱敏与日志留存边界。
- **平台依赖风险**：能力绑定在 AWS 生态（AgentCore 网关/策略引擎/Identity/CloudWatch），课题若强调自主可控或跨云可移植，建议在方案中并行设计抽象层与自建基线（如开源检测器 + 自研策略引擎），把 AWS 侧作为对照系统之一。
- **建议的实验可复现性抓手**：固定 provider profile、enforcement 模式（先 logs only 再 enforce）、追踪开关与阈值参数，并同时报告总延迟与分提供商延迟，否则跨工作负载的对比结论不可比。
