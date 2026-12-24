---
paper_id: '20261224_2612.10888'
arxiv_id: '2612.10888'
title: 'ProxyEditor: Learning Task-Agnostic Video Editing via Edit-Local Executable
  3D Proxies'
title_zh: ProxyEditor：用“编辑局部可执行3D代理”把视频编辑的规划与渲染拆开
topic: 多模态与 VLM
date: '2026-12-24'
source_type: auto
submitted_by: ''
summary_short: 端到端视频编辑器把时空规划与像素合成纠缠在同一个生成模型里，面对时序编排、因果推理和参考引导的结构迁移时容易“记捷径、难泛化”。ProxyEditor
  的本质是只建模编辑局部的3D结构增量 $\Delta S$，让多模态编码代理输出可执行 Three.js 代理视频，再用轻量 LoRA 把预训练视频生成器训练成“源视频
matched_authors:
- 张文涛 (北大)
highlights: 🌟 关注学者：张文涛 (北大)
---

# ProxyEditor：用“编辑局部可执行3D代理”把视频编辑的规划与渲染拆开

> **核心摘要**：端到端视频编辑器把时空规划与像素合成纠缠在同一个生成模型里，面对时序编排、因果推理和参考引导的结构迁移时容易“记捷径、难泛化”。ProxyEditor 的本质是只建模编辑局部的3D结构增量 $\Delta S$，让多模态编码代理输出可执行 Three.js 代理视频，再用轻量 LoRA 把预训练视频生成器训练成“源视频锚定的结构渲染器”。仅用 ProxyTemp-5K 单轨时序数据，它把 INT8 MiniMax-H3 在 OmniEdit-Bench 上从 2.62 提到 3.34（+27.2%），Temporal +93.2%，零样本 Reasoning +45.8%、Reference +25.1%，整体超过 H3-Proprietary、Wan 3.0 与 Seedance 2.5；我的判断是，这是一次“接口设计”层面的范式胜利，但落地瓶颈仍在 Stage 1 多模态编码代理的稳定性、成本与可审计性。

## 论文信息

- **标题**：ProxyEditor: Learning Task-Agnostic Video Editing via Edit-Local Executable 3D Proxies
- **作者**：Yuanhong Zheng, Boyang Xia, Rui Wang, Ruichuan An, Jungang Li, Shujie Li, Yifan Zhang, Siyi Qian, Yuanxing Zhang, Wentao Zhang
- **机构**：见论文原文（提供的正文未展开）
- **提交日期**：2026-12-24
- **论文链接**：https://arxiv.org/abs/2612.10888
- **代码/项目链接**：https://github.com/Yuanhong-Zheng/proxyeditor
- **研究方向**：多模态与 VLM
- **特别标注**：🌟 关注学者：张文涛 (北大)

## 一、核心问题与动机：端到端编辑的“任务纠缠”

论文要解决的不是“能不能把视频改得像”，而是**规划与渲染被绑在一起**后的结构性瓶颈。主流指令视频编辑器要么直接操纵预训练注意力/概率流，要么用百万级配对视频做监督微调；它们把开放世界的时空规划、物理因果和像素级真实感合成全部压进同一个生成器。结果是：时序数据上的微调容易学到窄的“文本—运动”相关性，换到空间、推理、参考迁移等未见任务时出现分布漂移。

旧路线的软肋可以拆成三层：

1. **端到端监督的任务纠缠**：像素级监督迫使一个生成器同时学“怎么规划”和“怎么渲染”，数据规模越大，越容易记住域内捷径，而不是获得可迁移的结构理解。
2. **2D 关键帧代理的物理缺口**：用前沿图像编辑器改稀疏关键帧再插值，离散 2D 像素锚点无法编码连续 3D 轨迹、遮挡关系和物理接触，还会带来跨帧外观漂移。
3. **全场景 3D 重建的冗余与昂贵**：视频编辑从真实源视频出发，源视频已经提供了未编辑区域的外观、光照、纹理和身份。若让编码代理重建完整 3D 场景，不仅 token 预算暴涨，还把规划能力浪费在不变区域；而冻结的视频生成器也并不天然理解平面着色 3D 代理。

因此论文提出一个很关键的视角转换：**编辑不需要完整世界模型，只需要“编辑局部的结构增量”**。代理视频只描述被编辑的演员、道具、接触、遮挡、运动轨迹、形变和最小必要的颜色线索，不变的一切继续留在源视频里。

![图1：ProxyEditor 的范式对比与零样本示例](https://arxiv.org/html/2612.10888v2/fig1_teaser_graphic.png)

图中关键信息：图1(a) 对比了传统端到端编辑与 ProxyEditor——后者只编译编辑局部的 3D 结构增量 $\Delta S$，未变外观仍由源视频提供；图1(b) 展示了 Frontier 商业编辑器在因果绳结拓扑或参考纹理泄漏上失败的零样本案例；图1(c) 则说明仅用 ProxyTemp-5K 时序数据训练，就能把开放权重 H3-Open 从 2.62 提到 3.34，并在四个 track 上全面增益。

## 二、核心方法拆解：可执行3D代理 + 任务无关结构渲染

ProxyEditor 把编辑分布显式因子化：

$$
p(V_{\mathrm{tgt}}\mid V_{\mathrm{src}},c,R)
=
\int p_{\theta+\Delta\theta}(V_{\mathrm{tgt}}\mid V_{\mathrm{src}},P,\tilde c,R)\,
p_{\mathrm{agent}}(P\mid V_{\mathrm{src}},c,R)\,dP
$$

其中 $V_{\mathrm{src}}$ 是源视频，$c$ 是编辑指令，$R$ 是可选参考媒体，$P=\mathcal R(\Pi)$ 是由 Three.js 场景程序 $\Pi$ 确定性渲染出的代理视频，$\tilde c$ 是追加了简洁结构渲染提示的指令。这个式子的含义很直白：**Stage 1 负责开放世界规划，Stage 2 只负责把结构代理渲染回源视频锚定的真实像素**。

### Stage 1：Edit-Local Proxy Compiler

Stage 1 是一个四阶段“计划—编译—验证—修补”流水线：

1. **坐标锚定规划**：源关键帧加上归一化屏幕坐标标尺，与 $(c,R)$ 一起输入多模态编码代理。代理先输出结构化 JSON 编辑计划，明确哪些演员/道具需要建模、哪些未变场景要省略，以及接触锚点、遮挡边界和事件时间戳。
2. **模块化编译与范围审计**：代理用可复用的关节骨架、关键帧运动时间线、曲面和景深光学工具写紧凑 Three.js 脚本；渲染前自动审计格式、中性背景和带标签 mesh 范围，防止静态场景泄漏进代理。
3. **事件帧配对视觉验证**：自动抽取与计划关键事件时间对齐的“源帧—代理帧”网格，并对接触/形变区域做局部放大；多模态 reviewer 检查空间对齐、运动时序、物理接触和指令忠实度。
4. **定向 diff-patch 修补**：发现错误时只改失败参数或几何，而不是整段重写，最多四轮。

这里有一个重要工程细节：离线构建 ProxyTemp-5K 时，编译器采用**目标对齐模式**，代理能看到源帧和真实目标关键帧，并直接对目标验证代理，因此训练代理与目标视频的时序、轨迹和几何更接近；测试时编译器严格只看 $(V_{\mathrm{src}},c,R)$，不看目标视频。这个训练/测试协议差异是理解其泛化结论时必须记住的边界。

![图2：ProxyEditor 的两阶段总览](https://arxiv.org/html/2612.10888v2/fig2_overview_graphic.png)

图中关键信息：Stage 1 从坐标标注源帧与编辑输入出发，规划、编译模块化 Three.js 代码，经轻量预检查和配对视觉审计后渲染编辑局部代理 $P$，再用精确 diff-patch 修复；Stage 2 在冻结的 MiniMax-H3（INT8）上挂轻量 LoRA，在早期 shifted-flow 步骤注入已验证代理 $P^*$，同时全程保留源视频 $V_{\mathrm{src}}$，最终学习任务无关的结构渲染器。

### Stage 2：任务无关结构渲染

Stage 2 使用预训练的 shifted rectified-flow 视频 transformer。噪声调度为

$$
\sigma(u)=\frac{s\,u}{1+(s-1)u},\qquad u\in[0,1],\ s=12.0
$$

训练目标是原生 shifted flow-matching 损失：

$$
\mathcal L(\Delta\theta)=\mathbb E\left[
w(\sigma)\left\|\hat v_{\theta+\Delta\theta}(z_\sigma,\sigma,C(\sigma))-v^*\right\|_2^2
\right]
$$

其中 $z_\sigma=(1-\sigma)z_0+\sigma\epsilon$，$v^*=\epsilon-z_0$，$C(\sigma)$ 是条件流。关键设计是**早期步代理条件化**：

$$
C(\sigma)=
\begin{cases}
[V_{\mathrm{src}},P,\tilde c,R], & \sigma>\sigma_{\mathrm{cut}},\\
[V_{\mathrm{src}},\tilde c,R], & \sigma\le \sigma_{\mathrm{cut}},
\end{cases}
\quad \sigma_{\mathrm{cut}}=\sigma_5\approx0.973
$$

也就是说，代理只在前五个高噪声步骤参与结构形成，之后移除代理、保留源视频条件，让生成器在低噪声阶段自由细化真实感与源外观。论文明确说，持续注入粗代理会过度约束低噪声细化，损害照片真实感和源保持。

为什么单轨时序训练能泛化到空间、推理、参考？作者的论证是：在式 (1) 下，Stage 1 已经把任务特定的语义和物理规划吸收进统一的编辑局部 3D 代理 $P$；因此 Stage 2 学到的条件渲染映射 $p_{\theta+\Delta\theta}(V_{\mathrm{tgt}}\mid V_{\mathrm{src}},P,\tilde c,R)$ 跨任务大体不变。它只学“如何把代理结构渲染到源视频上”，而不是重新学“什么任务该怎么规划”。

## 三、关键实验与对比：收益来自代理接口，不是单纯 LoRA

实验只用 ProxyTemp-5K：5,352 条单轨时序编辑，覆盖延迟、变速、顺序反转、渐变状态等，**不含任何 Spatial、Reasoning、Reference 训练对**。主基准 OmniEdit-Bench 去掉 100 条音频任务后含 690 条视觉任务：Spatial 240、Temporal 200、Reasoning 50、Reference 200；官方协议用 Gemini-3.1-Pro 以 0–5 分评 Overall 和四个维度。作者还报告了跨家族 VLM judge（GPT-6.2-Sol，Pearson $r=0.996$）与盲人偏好研究作为补充。

### OmniEdit-Bench 核心结果

| 方法 | Overall | Spatial | Temporal | Reasoning | Reference |
|---|---:|---:|---:|---:|---:|
| H3-Open (INT8) | 2.62 | 3.76 | 1.30 | 1.98 | 2.77 |
| AVE (H3-Open，2D 关键帧代理) | 2.90 | 3.52 | 2.28 | 1.98 | 3.01 |
| No-Proxy LoRA（同数据控制） | 3.03 | 3.95 | 2.12 | 2.18 | 3.04 |
| Wan 3.0（商业） | 3.02 | **4.09** | 2.09 | 1.67 | 3.00 |
| H3-Proprietary（商业） | 3.06 | 3.94 | 2.00 | 2.50 | 3.37 |
| Seedance 2.5（商业） | 2.56 | 3.72 | 1.31 | 1.60 | 2.63 |
| **ProxyEditor（Ours）** | **3.34** | 4.03 | **2.51** | **2.88** | **3.47** |

几个关键判断：

- **主增益在 Temporal 与 Reasoning**：Temporal 从 1.30 到 2.51（+93.2%），Reasoning 从 1.98 到 2.88（+45.8%），Reference 从 2.77 到 3.47（+25.1%），Spatial 从 3.76 到 4.03（+7.2%）。ProxyEditor 在 Temporal、Reasoning、Reference 上超过所有列出的开放与闭源端到端基线；Spatial 仍略低于 Wan 3.0 的 4.09，差 0.06。
- **不是“LoRA 一训就赢”**：同数据 No-Proxy LoRA 只有 3.03，ProxyEditor 比它高 10.2%；其中 Reasoning +32.0%、Reference +14.3%、Temporal +18.6%。训练-free 加代理也只有 2.77，Reasoning 仍停在 1.98。说明“代理接口”和“适配生成器”缺一不可。
- **优于 2D 关键帧代理**：AVE (H3-Open) 2.90，ProxyEditor 高 0.44，四轨全胜，Reasoning 高 0.90、Spatial 高 0.51；子指标上源保持 4.15 vs 3.30、时序一致性 4.16 vs 2.98，支持连续 3D 代理优于稀疏 2D 锚点。
- **相对商业编辑器的幅度**：整体比 H3-Proprietary 高 0.28（相对 +9.0%），比 Wan 3.0 高 0.32（+10.5%），比 Seedance 2.5 高 0.78（+30.3%）；与 Wan 3.0 的盲人偏好研究净优势 +22.5%，Fleiss $\kappa=0.63$。但要注意 Spatial 不是全胜，商业模型仍有局部强项。

![图3：复杂时序编排与零样本编辑的定性对比](https://arxiv.org/html/2612.10888v2/fig_qualitative_grid.png)

图中关键信息：四行分别对应域内 Temporal 与三个未见零样本 track——Spatial、Reference、Reasoning。图中展示源视频、编辑局部 3D 代理、H3-Proprietary、Wan 3.0 与 ProxyEditor 的对比：时序生长任务中基线仍把孩子留在儿童身高；空间重定位中代理只标出要移动的黑色奔驰而省略静态环境，ProxyEditor 移动车辆并保住前景沥青场地，基线却把整块沥青改成草地；参考风格中代理编码粗粒度色彩与旋涡笔触，ProxyEditor 迁移星空风格同时保留地平线与前景剪影；因果推理中 3D 保龄球瓶接触几何引导全倒与合理散射，基线会留瓶或把瓶擦掉。

### 外部零样本泛化

| 方法 | PhyCoVE Joint (%) ↑ | CoVEBench UAS ↑ |
|---|---:|---:|
| H3-Open (INT8) | 8.6 | 63.48 |
| Kling 4.0 | 8.3 | 65.63 |
| Seedance 2.5 | 12.0 | 62.00 |
| H3-Proprietary | 11.1 | 70.77 |
| Wan 3.0 | 9.9 | **77.08** |
| **ProxyEditor** | **14.1** | 74.77 |

ProxyEditor 在 PhyCoVE 上以 14.1% Joint 排名第一，高于 Seedance 2.5 的 12.0%、H3-Proprietary 的 11.1%、Wan 3.0 的 9.9%；在 CoVEBench 上把 H3-Open 的 Union Accuracy 提升 +11.3 到 74.77，超过 H3-Proprietary、Kling 4.0、Seedance 2.5，仅次于 Wan 3.0 的 77.08。论文强调它是唯一同时在两个外部基准上进入前二的模型；但也要看到，PhyCoVE 的绝对 Joint 分数 14.1% 仍然很低，物理反事实编辑远未解决。

### 消融、成本与样本效率

| 变体 | Overall | Temporal | Reasoning | Reference | $/Clip |
|---|---:|---:|---:|---:|---:|
| H3-Open | 2.62 | 1.30 | 1.98 | 2.77 | $0.00 |
| H3-Open + Proxy（训练-free） | 2.77 | 1.92 | 1.98 | 3.07 | $0.28 |
| No-Proxy LoRA（ProxyTemp-5K） | 3.03 | 2.12 | 2.18 | 3.04 | $0.00 |
| **ProxyEditor（LoRA + Proxy）** | **3.34** | **2.51** | **2.88** | **3.47** | $0.28 |
| Full-Scene 3D Proxy（无约束） | 3.37 | 2.60 | 2.33 | 3.58 | $5.65 |
| Claude Opus 5.5 替换规划器 | 3.35 | 2.42 | 2.83 | 3.73 | $0.46 |
| Wan2.2-VACE + ProxyEditor | 2.02 | 1.58 | 1.22 | 2.17 | $0.28 |

- **编辑局部代理的成本优势**：无约束全场景重建平均需要 58.0 次 API 请求、2.68M tokens、$5.65/片段；最终编辑局部编译降到 $0.28/片段，约 20.2× 成本下降。全场景代理整体 3.37 略高于 3.34，但 Reasoning 只有 2.33（低于 2.88），成本高约 20 倍。因此更准确的理解是：**编辑局部不是在所有维度无损最优，而是用极小成本换取了更好的结构泛化与可扩展性**。
- **模块化**：把默认 Kimi K3.1 Pro 换成 Claude Opus 5.5 无需重训，整体 3.35、Reference 3.73；把 Stage 2 换到 Wan2.2-VACE，基座从 1.17 提到 2.02，约 1.72×。说明收益不是某个闭源规划器或某个视频底座的偶然产物。
- **样本效率**：只训 1,008 条就达到 3.23，超过全量 5.3k 数据训练的 No-Proxy LoRA 的 3.03，约 5.3× 样本效率；在未见 Reasoning 上，No-Proxy LoRA 在 1k–4k 片段间甚至出现负迁移，而 ProxyEditor 随训练规模稳步提升到 2.88。

## 四、局限性与工程启示

**实验条件边界**。第一，主训练集只有 5,352 条时序编辑，虽然 Spatial/Reasoning/Reference 是零样本，但基准仍集中在 OmniEdit-Bench，外部 PhyCoVE、CoVEBench 提供了补充而非全部覆盖。第二，评测依赖 VLM judge，作者用跨家族 judge 和人类研究做了稳健性检查，但 0–5 分制与 judge 偏差仍会影响小差距结论。第三，Stage 1 使用前沿多模态编码代理，默认 Kimi K3.1 Pro，可换 Claude Opus 5.5；$0.28/片段只是代理编译成本，不含 Stage 2 视频生成、验证和失败重试的全部系统开销。第四，离线训练代理采用目标对齐模式，训练代理质量高于测试时无目标可见的代理，存在训练—测试代理质量差。第五，编辑局部代理在 Spatial、Temporal、Reference 上略逊于全场景代理的整体分数，说明“局部化”是成本与泛化的折中，不是无损压缩；全局重布局、多物体密集接触、复杂遮挡、细粒度外观重绘等场景仍需验证。

**适用场景**。ProxyEditor 最适合“源视频锚定强、编辑目标是结构增量”的任务：时序编排（延迟、变速、顺序反转、渐变）、因果接触、参考引导的结构/风格迁移、空间重定位、需要显式运动轨迹和遮挡关系的编辑。不太适合需要从零重建完整场景、源视频外观参考很弱、或 3D 代码生成错误容忍度极低的生产任务。

**值得团队借鉴之处**。最重要的不是“再训一个视频编辑 LoRA”，而是把规划外置成**可执行、可审计、可 diff-patch 修复的中间表示**；视频生成器只学习源视频锚定的结构渲染。工程上可复用四点：用坐标标尺和结构化 JSON 计划约束编码代理；用范围审计防止代理重建不变场景；用事件帧配对验证和局部 diff-patch 控制代理质量；在去噪早期注入结构代理、后期回归源视频条件以保住真实感与身份。我的总体判断是：这篇论文的价值在于证明“任务无关结构渲染器”可以成立，并用单轨数据撬动跨轨零样本迁移；但它离“通用视频编辑基础模型”还有距离，真正的规模化瓶颈会落在 Stage 1 编码代理的可靠性、成本与失败恢复，而不是视频生成器本身。
