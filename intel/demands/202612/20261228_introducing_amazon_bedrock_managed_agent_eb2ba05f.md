---
url_hash: eb2ba05f71bcec22122353e7e49216462d101d0f
category: demand
sub_type: ''
date: '2026-12-28'
title_zh: AWS 推出 Amazon Bedrock Managed Agents for OpenAI（预览）：托管 OpenAI Codex 运行循环，支持有状态长时
  Agent
funder: Amazon Web Services
funding_amount: ''
deadline_at: ''
topics:
- Agent 智能体
- RAG 与记忆系统
- AI 工程实践与系统
primary_url: https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-managed-agents-for-openai-preview
score: 8.27
---

# AWS 推出 Amazon Bedrock Managed Agents for OpenAI（预览）：托管 OpenAI Codex 运行循环，支持有状态长时 Agent

> **核心摘要**：AWS 在 Amazon Bedrock 上推出预览版 **Amazon Bedrock Managed Agents for OpenAI（BMA）**，把 OpenAI Codex 产品背后的 agent 运行循环（Codex harness）作为托管能力运行在 Bedrock 上。用户只负责提供模型选择、指令、Skills、MCP 工具、可选的执行环境与 IAM 角色，而 agent 循环、会话状态存储、上下文压缩（context compaction）、子 agent 编排与工具调用路由由 BMA 托管。推理与会话状态留在 Amazon Bedrock，命令与本地工具在用户控制的执行环境中运行，远程 MCP 工具通过 Amazon Bedrock AgentCore gateway 调用；请求以 IAM 授权并用 SigV4 签名（不再用 API key），可写入 AWS CloudTrail 审计。原文用一个发票核对案例（$18,400 的发票对比 $16,000 的采购订单，超出 $2,400 / 15%）演示了「同一 session 内跨轮延续上下文 + 挂起付款 + 人工复核 + 清除挂起」的长时任务闭环。**注意：这是产品技术预览，不是科研资助公告，原文未给出任何资助金额或截止日期。**

## 关键要素

| 项目 | 内容 |
|---|---|
| 资助/发榜方 | Amazon Web Services（AWS）。**性质说明**：本文为 AWS Machine Learning Blog 的产品发布与技术说明文章，属于**能力预览（preview）**，不是基金或课题招标，因此没有"经费""截止日期"等申报要素 |
| 经费 | 原文**未提及**任何资助额度、试用额度或定价信息；原文仅在架构层面说明计费相关组件（Bedrock 推理、AgentCore runtime 等），未给出任何金额。归档时不得自行填数 |
| 截止日期 | 原文**未提及**申请截止、预览开放期限或任何时间节点。原文提到的时间尺度仅为功能描述（会话可跨越"hours or days"、agent 可持续运行"for hours"），并非截止日期 |
| 资格条件 | 原文未设置申报资格。实际使用前置条件为：拥有 AWS 账户；使用区域化的 Bedrock 端点 `bedrock.<region>.amazonaws.com/openai/v1`；配置可被 BMA 承担的 session role（IAM，通过 `role_arn` 设定）；如需执行命令/本地工具，需提供自托管执行环境或 AgentCore runtime（并在其中运行 `codex exec-server`）；如需远程工具，需通过 AgentCore gateway 暴露 MCP 工具 |
| 原文链接 | https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-managed-agents-for-openai-preview |
| 材料完整度说明 | 提供的原文摘录在结尾处被截断（"This example shows the basic pattern behind BM…"），因此文中前言提到的"starting your first agent and session"上手步骤在本摘录中并不完整，归档时不应据此推断具体操作细节或配额 |

## 重点方向与技术拆解

### 1. 核心抽象：把「agent 循环」从应用代码中剥离为托管服务

原文的立论是：**模型只回答一个问题，agent 才完成一项任务**——向模型问下一步、用工具执行、读结果、再重复，直到任务完成。围绕这个循环的是让 agent "属于你"的部分：

- **Instructions**：描述任务的指令；
- **Skills**：任务需要时才加载的可复用指令；
- **Tools**：由 MCP（Model Context Protocol）server 暴露的工具；
- **Execution environment**：agent 运行命令的环境；
- **IAM roles**：限制 agent 能触达的范围。

BMA 的定位是：自建这套循环要"写并托管循环、存会话、随历史增长裁剪上下文、安全地跑工具、从中断中恢复、接入认证与审计"，团队会为每个 agent 重复造管道，且在"agents run continuously for hours and touch real systems"的生产场景下更难。BMA 把循环接管，让团队专注 instructions / tools / environment / limits。

### 2. Harness 能力清单（原文表格的中文拆解）

| 能力 | 作用 |
|---|---|
| Agent loop | 调用模型、执行模型要求的工具或命令、把结果回灌、重复直到本轮（turn）结束 |
| Session state | 会话保存在服务侧，跨轮、跨小时、跨天保持上下文；**一个工作单元一个 session**（如一张发票、一个工单），不相关工作必须新建 session，因为上下文不跨 session 传递 |
| Context compaction | 压缩不断增长的历史，使长时任务仍能塞进模型上下文窗口 |
| Subagent orchestration | 把独立任务分给并行 subagent 再合并结果；**可选**，通过 agent 配置中的 `multi_agent` 打开 |
| Tool coordination | 把每次工具调用路由到你的执行环境、本地 MCP server，或经 AgentCore gateway 路由，并把结果返回模型 |
| Skills | 发现含 `SKILL.md` 的 skill 文件夹，在任务需要时应用 |
| Steering | 支持轮（turn）中途给出新方向而不必重来；也支持取消正在运行的 turn |

**研究风向读数**：`context compaction` 与 `session durability` 被列为 harness 级一等能力，说明"长时程 agent 的记忆/上下文管理"已从论文问题变成工程接口问题；`multi_agent` 作为可选开关存在，说明多 agent 并行编排目前仍是**可选增强而非默认路径**。

### 3. 运行机制与关键概念

**概念层级**：Agent（可复用配置：模型、指令、工具、运行的 IAM 角色，创建一次后用其 ID 启动 session）→ Session（BMA 存储的对话：turns、items、以及所用执行环境；创建时复制 agent 配置快照，存活至被删除）→ Turn（响应一条消息所做的工作：推理、工具调用、输出）。

**一次 turn 的链路（原文编号步骤）**：

1. 应用向区域端点 `bedrock.<region>.amazonaws.com/openai/v1` 签名发起请求，创建 session 或提交消息；
2. BMA 承担 session role，调用 Bedrock 上的 OpenAI 模型；
3. 模型要求运行命令或本地工具时，BMA 发给执行环境中的 exec server；远程 MCP 工具则走 AgentCore gateway（**无需执行环境**）；
4. 命令/工具执行并返回输出；
5. BMA 把输出回灌模型并重复，直到 turn 结束；
6. 应用在 turn 运行期间流式接收 events，随后读取落盘的 durable items。

**连接方向设计**：exec server（`codex exec-server`）由执行环境**主动向外**连接 BMA 端点，用 SigV4 签名，因此**不需要开放入站端口**——这是安全边界的关键卖点，也是可研究点（企业内网/校内集群接入的可行性）。

**重要约束**：session 生命周期与 workspace 文件生命周期**相互独立**；session 是 agent 配置的快照，因此改配置不会回溯已在跑的 session；上下文不跨 session。

### 4. 执行环境三选项

| 选项 | 你需要提供 | 适用 |
|---|---|---|
| None（`environment={"type":"none"}`） | 无需提供 | 只需对话、返回结构化输出、处理图像，或工具全部是经 AgentCore gateway 的远程 MCP 工具；无 workspace，不能跑本地命令或代码 |
| Self-hosted（`"self_hosted"`） | 一台主机、workspace、网络连通性、运行中的 exec server | 想复用已有开发机、容器或算力集群 |
| AgentCore runtime（`"aws_bedrock_agentcore"`） | 一个内含 exec server 的 AgentCore runtime | 想要 AWS 托管、但位于自己 AWS 账户内的计算与存储 |

三者使用**同一套 session API**，仅在 session 的 `environment` 块中切换。注意：AgentCore runtime 的 session 与 BMA 的 session 是**两套独立 session**。

### 5. 可审计性与证据链（原文重点强调）

- **Items vs Events**：items 是 session 的持久记录（消息、推理摘要、命令执行、MCP 工具调用），events 是 turn 运行期间的流式进度。命令执行 item 记录**命令本身、退出码、输出**，且每个 item 携带产生它的 `turn_id`。
- 由此可以做"事后对着真实输出核验"（check it afterwards against real output），并导出给合规/财务留档后再删除 session。

### 6. 安全与治理的关键分寸（最值得注意的设计判断）

原文在发票案例里明确区分了两类"规则"：

- **invoice-policy skill** 用自然语言写财务规则（"发票、订单、交付三者匹配；价格高于订单 2% 以上即挂起"），但原文直言：**"The skill guides the agent. It does not enforce the rule."** —— skill 是引导，不是强制。
- **真正强制**发生在 API 侧：`hold_payment` / `clear_hold` 背后是 AgentCore gateway + AWS Lambda，**只有 Lambda 从 AWS Secrets Manager 读取 API key**；原文结论是"**the finance API, not the agent's instructions, decides which actions this caller can take**"。
- 同理，本地 MCP 工具的暴露范围由 `allowed_tools` 白名单控制；skills 需放在 `environment.capability_directories` 列出的路径下，且**skills 依赖执行环境**。

同时，agent 在案例中**没有付款权限**——它只能挂起（hold），由人复核后决定是否付款。这是"最小权限 + 人在环"的教科书式切分。

### 7. 案例数据（用于可复现的实验设计参照）

- 400 个 monitor arm，订单单价 $40，订单合计 $16,000；供应商发票 $18,400，**超出 $2,400（15%）**；
- 策略阈值：高于订单 **2%** 即挂起；
- Turn 1：「Should we pay this $18,400 invoice?」→ agent 比对发票/订单/交付，识别 $2,400 超收，调用 `hold_payment`；
- Turn 2（**同一 session**）：「They sent a new one for $16,000. OK now?」→ 应用把更正后的发票放进 workspace，只发新消息；agent 沿用 turn 1 已知的超收上下文，核对 400×$40 与订单一致，调用 `clear_hold`；**由人完成付款**；
- 应用导出需留档的 items，然后删除 session。

组件侧还包括：AgentCore runtime 提供 workspace 与运行 Python 的算力；Purchasing MCP server 以 STDIO 在执行环境内运行 `get_order` / `get_delivery` 并经 `allowed_tools` 暴露；Trigger Lambda + DynamoDB 负责在发票到达或变更时启动 turn，并维护"发票 → session ID"的映射。

### 8. 生态兼容性

- BMA 的 API **遵循 OpenAI 的 Agents API**，已有 OpenAI 开发范式的团队可迁移已有模式；
- 请求以 IAM 授权 + **SigV4 签名替代 API key**，并可记入 **AWS CloudTrail**；
- 模型为 Bedrock 上可选的 OpenAI 模型（原文表述为"you choose the model"）。

## 对课题组的立项与研究启示

### A. 可落地的切入点（按"易出成果 → 需平台资源"排序）

1. **Skill 作为程序性知识的表示与检索评测**：BMA 的 skill 是含 `SKILL.md` 的文件夹，由 harness 在"任务需要时"发现并加载。可研究：skill 的粒度/命名/描述如何影响**被发现率与误触发率**；多 skill 冲突时的选择策略；把"skill 发现"变成一个可量化 benchmark。成本低，只需 API 访问与自建 skill 集。
2. **上下文压缩（context compaction）的保真度—代价权衡**：构造长时程任务（跨多轮、跨天、含大量工具输出），系统评测压缩策略对**任务成功率、错误回溯能力、关键证据（如退出码、异常项）保留率**的影响。这是原始材料中"明确被列为托管能力但未给出机制细节"的空白区，学术价值高且切口清晰。
3. **可审计执行轨迹（items）作为研究数据集**：items 天然带有 `turn_id`、命令、退出码、输出与工具结果，可用来做**agent 过程监督、失败归因、可解释性**研究，也可作为"长时程工具使用"评测集的采集管道。注意：原文只承诺 items 可列出与导出，未给出格式规范，需自行设计 schema 并说明可复现性限制。
4. **策略强制点的形式化研究（最有理论味道的一条）**：原文给了极强的论断——"skill 只引导，不强制；决定权限的是下游 API"。可形式化"**引导层（指令/skill）**"与"**强制层（IAM/API 白名单/密钥隔离）**"分离的模型，研究在提示注入、工具滥用、越权调用场景下，仅靠指令层防御的失效率与强制层的必要覆盖范围，并给出"哪些约束必须下沉到 API"的判定准则。
5. **执行环境边界与攻击面分析**：exec server 采用**仅出站连接 + SigV4 签名、无入站端口**的设计。可做威胁建模：workspace 内恶意文件、skills 目录投毒、`allowed_tools` 白名单逃逸、命令注入与退出码伪造对审计结论的影响。
6. **长时中断恢复与幂等性**：session 可跨天恢复、可由多个客户端同时操作同一 session。可研究**多客户端并发下的状态一致性**、中断后重启的动作幂等性（尤其对 hold/clear_hold 这类有副作用的外部 API 调用）。
7. **多 agent 编排的收益边界**：`multi_agent` 为可选开关。可做对照实验：并行 subagent 在**分解独立性、结果融合正确性、总 token/时延成本**上的净收益边界，回答"什么时候不该上多 agent"。
8. **人机协同的流程建模**：案例中"agent 只能 hold、人才能 pay"，是高风险决策分层的清晰样本。可将其抽象为**不可逆动作的授权分级模型**，并评测不同分级策略对任务吞吐与风险的影响。
9. **跨模型/harness 可移植性**：API 兼容 OpenAI Agents API + 模型可自选，为"harness 与模型耦合度"研究提供了对照条件（同一 harness 换模型 / 同一任务换 harness 的失败模式迁移）。

### B. 立项与申报书写作注意事项

- **不要把它写成"资助项目"**：本文是产品预览，无经费、无截止日期。若用作立项依据，只能放在"**外部技术环境与可用平台**"或"**研究基础/实验条件**"部分，不能写成"资助来源"。
- **明确区分原文承诺与你的假设**：原文未给出定价、配额、区域可用性清单、SLA、item 导出格式、context compaction 算法细节、subagent 并行度上限等。申报书里凡涉及这些的，必须标注为"需实测确认"，切勿写成已知条件。
- **预案版本风险**：材料明确标注 preview。凡把 BMA 作为技术路线关键环节的课题，应设计**降级路径**（如自托管 loop 或等价的本地 harness）并在里程碑中留出接口变更缓冲；不要把关键交付绑定在预览能力上。
- **数据合规与驻留要在申报书中写清**：推理与会话状态在 Bedrock（区域端点），命令在自控算力，远程工具经 AgentCore gateway。涉及校内数据/财务/医疗等敏感数据时，需说明数据分级、是否出校出域、密钥管理方式（原文示范为 Secrets Manager + 仅 Lambda 读取）。
- **权限最小化作为方案亮点而非附录**：把 `role_arn` 的 session role、`allowed_tools` 白名单、skill 目录范围、以及"高影响动作由 API 侧强制"写进技术方案的**架构图**，评审更容易识别安全设计成熟度。
- **评测设计上务必区分"引导层失败"与"强制层拦截"**：否则实验结论会被混淆（skill 生效=模型听话，还是 API 本来就不允许？）。对照组建议设：仅指令/skill、仅 API 强制、双层叠加。
- **成本核算需自测**：原文无价格信息。长时程多轮任务的主要成本来自工具调用轮次与上下文压缩带来的重复推理，开题预算应按"token × 轮次 × 会话留存时长"建模并做小规模实测外推。
- **可复现性声明**：若基于预览服务发表论文，需注明访问时间、区域端点、模型版本、session/items 导出方式及快照保存策略；因 session 是 agent 配置的快照、且上下文不跨 session，实验需严格控制"session 划分"这一变量。
