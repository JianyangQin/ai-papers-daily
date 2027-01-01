---
url_hash: ef6f5fe531beef6d551efa0de5ea3098e63a533d
category: demand
sub_type: ''
date: '2026-12-03'
title_zh: 英伟达网络高级副总裁 Gilad Shainer：用五张网络把成千上万机架服务器连成'一台计算机'
funder: NVIDIA
funding_amount: ''
deadline_at: ''
topics:
- AI 工程实践与系统
- 多智能体博弈与治理
- Agent 安全
- AI芯片
primary_url: https://blogs.nvidia.com/blog/gtc-washington-dc-gilad-shainer
score: 7.2
---

# 英伟达网络高级副总裁 Gilad Shainer：用五张网络把成千上万机架服务器连成'一台计算机'

> **核心摘要**：NVIDIA 网络高级副总裁 Gilad Shainer 在 GTC Washington, D.C. 的 spotlight session 中提出，应把服务器、CPU/GPU/LPU、DPU、NIC、交换机等整体视为“一台计算机”，并用五张网络把服务器农场变成超级计算机：scale-up、scale-out、scale-across、context scale、scale-in。NVIDIA 同时推进多平面网络拓扑以提升规模并减少交换机数量，以及共封装光学（CPO）以降低光互连功耗；Lambda 的超万卡 Blackwell Ultra 集群对比显示，在扩展至完整 16-rack pod 时，CPO 方案延迟下降 10%、光模块运行温度低 15°C，吞吐与误码率保持稳定。

## 关键要素

| 要素 | 内容 |
|---|---|
| 资助/发榜方 | NVIDIA。原文为 NVIDIA 官方博客对 GTC Washington, D.C.  spotlight session 的报道，不是基金申报公告。 |
| 经费 | 原文未提及申报经费或资助金额。文中仅出现 CPO 经济性测算：每台交换机转为 CPO 约三年价值 10 万美元，原因是节省的电力可运行更多 GPU；该金额不是资助经费。 |
| 截止日期 | 原文未提及申报截止日期。文中仅提到 NVIDIA 计划在 3 月的光纤通信会议（Optical Fiber Communication conference）展示新的光模块，这不是申报截止日期。 |
| 资格条件 | 原文未提及；不适用。 |
| 原文链接 | https://blogs.nvidia.com/blog/gtc-washington-dc-gilad-shainer |

## 重点方向与技术拆解

### 1. 核心命题：网络是把“服务器农场”变成“一台计算机”的连接组织

Gilad Shainer 的出发点是：从服务器、CPU、GPU、LPU 到 DPU、NIC、交换机，不应被看作彼此独立的设备，而应被视为“a single unit of computing”“one computer”。网络的作用不是附属连接，而是把大量服务器从“server farm”变成“supercomputer”的 connective tissue。

这意味着研究评价不能只盯单机或单卡性能，而应关注端到端系统能力：连接规模、延迟、吞吐、功耗、可靠性、可维护性，以及网络拓扑与上层负载的协同。

### 2. 五张网络的分工与原文关键信息

| 网络 | 原文定位 | 原文关键信息 | 研究含义 |
|---|---|---|---|
| Scale-up | 用 NVIDIA NVLink 把 GPU 连接成单一单元 | 当前连接 72 个 GPU，计划扩展到 1000 个以上 | 关注单域内高带宽、低延迟互连；规模扩展后的拓扑、协议与封装约束 |
| Scale-out | 用 NVIDIA Spectrum-X Ethernet 和 InfiniBand 把多个 scale-up 单元连成数十万 GPU 的集群 | 连接数百上千个单元，形成 hundreds of thousands of GPUs 的集群 | 关注大规模集群网络、拥塞控制、路由、公平性、故障域与扩展效率 |
| Scale-across | 用 NVIDIA Spectrum-XGS 连接相距较远的数据中心，使其运行单一工作负载 | 跨数据中心运行 single workload | 关注跨域长距离互连、数据一致性、作业调度与跨站点协同 |
| Context scale | 基于 NVIDIA BlueField DPU 为推理数据提供新的存储层级 | 原文称其为 “a new storage tier for inference data” | 关注推理数据分层、DPU 卸载、存储与网络协同；原文未展开协议与架构细节 |
| Scale-in | 替代传统前端网络，并保障 agents、models、storage 之间的安全流量 | 原文称其 “replaces the traditional front-end network and secure traffic among agents, models and storage” | 关注前端网络融合、Agent/模型/存储通信安全、隔离与可观测性；原文未展开具体实现 |

原文还提到，NVIDIA 可能尚未停止增加网络：“We’ll figure out if the sixth is going to come somewhere in the future.” 这说明五张网络是当前框架，不是封闭分类。

### 3. 网络拓扑：多平面方法提升规模并减少交换机数量

原文指出，NVIDIA 正在推进网络拓扑，采用 multi-plane approach，以提升规模并减少交换机数量（improves scale while reducing the number of switches）。这提示研究风向不只是“堆带宽”，还包括：

- 多平面拓扑下的路由与负载均衡；
- 交换机数量、跳数、带宽与故障域之间的权衡；
- 大规模集群中的拥塞、尾延迟与可扩展性；
- 拓扑对成本、功耗和运维复杂度的约束。

### 4. 光学互连与共封装光学：功耗是核心约束

原文给出的关键判断是：随着网络规模增长，光学互连是重要功耗来源；当前光网络使用接近 10% 的计算功率（Optical networks use nearly 10% of compute power today）。NVIDIA 的应对方向是 co-packaged optics，即把 optical engine 与 switch chip 放在同一封装中。

Lambda 案例提供了可量化对比：

- 规模：超过 10,000 个 NVIDIA Blackwell Ultra GPU，分布在可插拔光模块与 CPO 两类方案中，可并排比较；
- 测试规模：扩展到完整 16-rack pod；
- 延迟：下降 10%；
- 温度：光模块比可插拔模块低 15°C；
- 吞吐与误码率：保持稳定；
- 经济性：每台交换机转为 CPO，约三年价值 10 万美元，因为节省的电力可运行更多 GPU；
- 可靠性：客户获得“real reliability gains”，包括更少中断和更快维修；
- 后续计划：Lambda 表示将“double down”该技术，以应对 power 和 reliability 两大约束。

### 5. 可提炼的核心考核指标与研究风向

综合原文，可归档为以下考核/观察指标：

1. **连接规模**：scale-up 从 72 GPU 向 1000+ GPU；scale-out 面向数十万 GPU；scale-across 面向跨数据中心单一工作负载。
2. **延迟与尾延迟**：Lambda 案例以 16-rack pod 为规模报告延迟下降 10%。
3. **功耗与热**：光网络接近 10% 计算功率；CPO 光模块温度低 15°C；节电可转化为更多 GPU 运行能力。
4. **吞吐与误码率**：CPO 对比中吞吐和 error rates 保持稳定，说明性能不是唯一指标，稳定性同样关键。
5. **可靠性与可维护性**：更少中断、更快维修；这是 CPO 被“double down”的重要原因。
6. **拓扑效率**：multi-plane 目标为提升规模并减少交换机数量。
7. **经济性/TCO**：原文以每交换机约三年 10 万美元价值说明节电收益，但该数字不应外推为通用资助或采购金额。
8. **安全与融合网络**：scale-in 涉及 agents、models、storage 的安全流量，提示 AI 集群前端网络与安全流量融合是方向之一。

## 对课题组的立项与研究启示

### 1. 把“网络即计算机”作为系统级课题，而不是单点网络设备课题

可立项切入点：构建面向大规模 AI 集群的“网络作为单一计算单元”评价框架，覆盖 scale-up、scale-out、scale-across、context scale、scale-in 五类网络。建议不要只测带宽，而应同时报告端到端作业延迟、尾延迟、吞吐、功耗、温度、误码率、故障恢复时间与 TCO。

注意事项：原文是产业博客，不是基金指南；五张网络是 NVIDIA 的架构表述，课题组可将其作为分析框架，但需避免把厂商路线等同于唯一技术路线。

### 2. 多平面拓扑与交换机数量优化

可落地研究：

- 建立多平面拓扑的数学规划或仿真模型，目标函数同时包含规模、带宽、跳数、交换机数量、功耗与故障域；
- 研究多平面路由、负载均衡与拥塞控制；
- 对比不同拓扑在数十万 GPU 规模下的扩展效率与尾延迟。

注意事项：原文只说明 multi-plane “improves scale while reducing the number of switches”，未给出具体拓扑参数；课题组需自行设定假设并明确标注为建模假设。

### 3. CPO 与可插拔光模块的对比测试方法

可落地研究：

- 设计 CPO vs. pluggable optics 的对照实验，指标至少包括延迟、光模块温度、吞吐、误码率、中断次数、维修时间；
- 研究 CPO 封装中的热-光-电协同设计与热管理；
- 在 pod 级规模下评估 CPO 的可靠性与可维护性。

注意事项：原文的 10% 延迟下降、15°C 温度差、吞吐与误码率稳定，来自 Lambda 特定集群对比，不能直接视为普遍结论；复现时应报告规模、负载、路由与测量方法。

### 4. 基于 DPU 的推理数据存储层级

可落地研究：围绕原文的 context scale，研究 DPU 卸载下的推理数据存储分层、数据放置、缓存/预取、网络与存储协同。由于原文只称其为 “a new storage tier for inference data”，课题组应避免自行编造具体协议细节，可将“推理数据分层与 DPU 卸载”作为开放问题。

### 5. scale-in 与 Agent/模型/存储安全流量

可落地研究：研究替代传统前端网络的融合架构，以及 agents、models、storage 之间的安全流量隔离、零信任、可观测性与异常检测。原文对 scale-in 的定义较简短，适合作为探索性方向，但立项时需明确边界和验证场景。

### 6. 可靠性与经济性评估

可落地研究：建立 CPO/光互连的可靠性模型与 TCO 模型，将节电折算为可运行 GPU 数量、三年价值与运维收益。原文提供“每交换机约三年 10 万美元价值”的案例，可作为案例引用，但不应外推为所有交换机或所有课题组的通用金额。

### 7. 立项注意事项

- **性质判断**：这是 NVIDIA 官方博客/技术发布，不是基金申报公告；无经费、截止日期、资格条件。
- **事实与推断分离**：五张网络、multi-plane、CPO、Lambda 对比数据是原文事实；“可立项方向”属于基于原文的研究建议。
- **避免过度外推**：原文未给出五张网络的完整协议栈、scale-in 的详细架构、context scale 的具体存储接口，也未给出 CPO 的通用成本模型。
- **实验报告规范**：若做 CPO 或大规模网络研究，建议同时报告吞吐、误码率、延迟、温度、可靠性、维修时间与规模，避免只报单一性能指标。
- **产业路线与学术问题结合**：可将 NVIDIA 的五网络框架转化为“大规模 AI 集群连接组织”“光互连能效与可靠性”“DPU 存储分层”“Agent 安全流量”等可验证学术问题。
