---
paper_id: '20270102_2304.08485'
arxiv_id: '2304.08485'
title: Visual Instruction Tuning
title_zh: 用纯文本 GPT-4 造多模态指令数据：LLaVA 与视觉指令微调的范式转折
topic: 多模态与 VLM
date: '2027-01-02'
source_type: auto
submitted_by: ''
summary_short: 多模态模型长期缺的是“可规模化的视觉指令跟随数据”，以及把视觉特征接入语言指令接口的训练范式。LLaVA 的本质不是复杂新架构，而是用纯文本
  GPT-4 将图像-文本对改写成对话、详细描述、复杂推理三类视觉指令数据，再用一个线性投影把 CLIP 视觉编码器接到 Vicuna 上做两阶段指令微调。论文在
  LLaVA-Be
matched_authors:
- 李春源 (Meta)
- Yong Jae Lee (UW-Madison)
matched_affiliations:
- 🏆 neural information processing systems (2023 · 14685 cites)
highlights: 🌟 关注学者：李春源 (Meta)、Yong Jae Lee (UW-Madison) · 🏛️ 关注机构：🏆 neural information
  processing systems (2023 · 14685 cites)
---

# 用纯文本 GPT-4 造多模态指令数据：LLaVA 与视觉指令微调的范式转折

> **核心摘要**：多模态模型长期缺的是“可规模化的视觉指令跟随数据”，以及把视觉特征接入语言指令接口的训练范式。LLaVA 的本质不是复杂新架构，而是用纯文本 GPT-4 将图像-文本对改写成对话、详细描述、复杂推理三类视觉指令数据，再用一个线性投影把 CLIP 视觉编码器接到 Vicuna 上做两阶段指令微调。论文在 LLaVA-Bench (COCO) 上取得相对 GPT-4 参考 85.1% 的分数，并以 LLaVA+GPT-4 judge 在 ScienceQA 上达到 92.53% 的新 SoTA。我的判断是：这篇工作的真正杠杆在“数据重构 + 轻量对齐”，而非连接器复杂度；但合成数据的同源偏差、高分辨率细节与评测偏置，也决定了它更像一个强基线，而非通用视觉助理的终局。

## 论文信息

- **标题**：Visual Instruction Tuning
- **作者**：Haotian Liu, Chunyuan Li, Qingyang Wu, Yong Jae Lee
- **机构**：University of Wisconsin–Madison、Microsoft Research、Columbia University
- **提交日期**：2023-01-01（按给定元信息；arXiv 编号 2304.08485）
- **论文链接**：https://arxiv.org/abs/2304.08485
- **代码/项目链接**：项目主页 https://llava-vl.github.io （论文声明开源视觉指令数据、代码、模型 checkpoint 与 demo；给定元信息未单列代码仓库）
- **研究方向**：多模态与 VLM
- **特别标注**：🌟 关注学者：李春源 (Meta)、Yong Jae Lee (UW-Madison) · 🏛️ 关注机构：🏆 neural information processing systems (2023 · 14685 cites)

## 一、核心问题与动机：多模态模型缺少“指令接口”

论文切入的是一个结构性缺口：视觉模型在分类、检测、分割、描述等任务上很强，但大多仍是“一个任务一个模型”，任务指令隐含在模型设计中，语言只负责描述图像内容，交互接口固定、适应性有限。与此同时，LLM 已经证明语言可以作为通用任务接口——用户用自然语言给出指令，模型端到端切换到目标任务。问题在于，这种指令微调的成功主要发生在纯文本领域，多模态空间里缺少对应的指令跟随数据。

作者把缺口拆成两层：

1. **数据层**：图像-文本对很多，例如 CC、LAION，但“视觉指令跟随数据”很少。人工构造昂贵且流程不明确。
2. **模型层**：已有 LMM 如 Flamingo、BLIP-2、OpenFlamingo 等展示了图文理解与任务迁移能力，但没有显式用视觉-语言指令数据微调，因此在多模态任务上的指令跟随表现常弱于纯语言任务。

LLaVA 的定位因此很清晰：借鉴 NLP 的 instruction tuning，把“视觉指令微调”作为多模态助手的基础步骤。论文也特别区分：视觉指令微调不同于 visual prompt tuning；前者提升指令跟随能力，后者提升参数高效适配。

## 二、核心方法拆解：用语言教师造数据，用线性投影接模型

### 2.1 数据生成：GPT-4 不看图，只看“符号化视觉上下文”

论文的关键工程判断是：当时 GPT-4 是纯文本模型，不能直接吃图像，但可以把图像转成 LLM 可识别的符号序列。具体使用两类上下文：

- **Captions**：从多个视角描述视觉场景；
- **Bounding boxes**：给出对象概念与空间位置，例如 `person: [0.681, 0.242, 0.774, 0.694]`。

然后把这些符号化上下文与人工设计的少量 seed examples 一起喂给 GPT-4，让 GPT-4 生成三类指令跟随数据：

1. **Conversation**：多轮问答，覆盖对象类型、计数、动作、位置、相对位置等；
2. **Detailed description**：对图像进行丰富而具体的描述；
3. **Complex reasoning**：需要逐步逻辑推理的复杂问题。

最终收集 **158K** 条唯一语言-图像指令样本：**58K** 对话、**23K** 详细描述、**77K** 复杂推理。论文消融发现 GPT-4 生成的数据质量整体高于 ChatGPT，尤其体现在空间推理等方面。

![LLaVA 视觉指令数据生成示例](https://arxiv.org/html/2304.08485v2/figures/car_bbox.jpg)

图中展示了一个关键细节：上半部分是喂给 GPT 的上下文，包括多组 caption 和对象框；下半部分是 GPT 生成的三种回答类型。**原始图像并不用于提示 GPT，只作为人类参考展示**。这解释了 LLaVA 数据合成的本质：不是“让 GPT-4 看图”，而是“把视觉信息符号化后让语言教师重写成指令数据”。优点是低成本、可扩展；代价是细粒度视觉信息在符号化阶段可能丢失。

### 2.2 模型架构：CLIP + 线性投影 + Vicuna

LLaVA 的架构非常克制：视觉端使用预训练 CLIP ViT-L/14，语言端使用 Vicuna，中间只用一个可训练线性投影矩阵把视觉特征映射到词嵌入空间。对输入图像 $\mathbf{X}_{\texttt{v}}$，视觉编码器给出：

$$
\mathbf{Z}_{\texttt{v}} = g(\mathbf{X}_{\texttt{v}})
$$

再通过投影矩阵 $\mathbf{W}$ 得到与语言模型词嵌入同维的视觉 token：

$$
\mathbf{H}_{\texttt{v}} = \mathbf{W}\cdot \mathbf{Z}_{\texttt{v}}
$$

论文明确说，这种简单投影是轻量方案，便于快速做数据为中心的实验；更复杂的 gated cross-attention、Q-former 等留作未来工作。这个选择很重要：LLaVA 的贡献重心不在“连接器越复杂越好”，而在“指令数据配方 + 对齐训练流程”。

![LLaVA 网络架构](https://arxiv.org/html/2304.08485v2/llava_arch.svg)

图中可以看到，图像经 CLIP 视觉编码器得到视觉特征，经线性投影转为视觉 token，再与语言指令一起送入 Vicuna 做自回归生成。整个系统是端到端可训练的，但视觉编码器在训练中保持冻结。

### 2.3 训练目标：只对 assistant 回答计算损失

对于多轮对话数据 $(\mathbf{X}_{\texttt{q}}^1,\mathbf{X}_{\texttt{a}}^1,\cdots,\mathbf{X}_{\texttt{q}}^T,\mathbf{X}_{\texttt{a}}^T)$，第一轮指令随机选择 $[\mathbf{X}_{\texttt{q}}^1,\mathbf{X}_{\texttt{v}}]$ 或 $[\mathbf{X}_{\texttt{v}},\mathbf{X}_{\texttt{q}}^1]$，后续轮次使用 $\mathbf{X}_{\texttt{q}}^t$。训练时使用自回归目标，计算目标回答的概率：

$$
p(\mathbf{X}_{\texttt{a}}\mid \mathbf{X}_{\texttt{v}},\mathbf{X}_{\texttt{instruct}})
=
\prod_{i=1}^{L}
p_{\boldsymbol{\theta}}
\left(
\boldsymbol{x}_i
\mid
\mathbf{X}_{\texttt{v}},
\mathbf{X}_{\texttt{instruct},<i},
\mathbf{X}_{\texttt{a},<i}
\right)
$$

其中 $\boldsymbol{\theta}$ 是可训练参数，模型只对 assistant 的回答 token 和停止位置计算损失，不把用户指令当作预测目标。

训练分两阶段：

- **Stage 1：特征对齐预训练**。从 CC3M 过滤出 **595K** 图像-文本对，转成朴素单轮指令数据；冻结视觉编码器和 LLM，只训练投影矩阵 $\mathbf{W}$。这相当于为冻结 LLM 训练一个兼容的“视觉 tokenizer”。
- **Stage 2：端到端指令微调**。视觉编码器仍冻结，更新投影层和 LLM 参数。两个场景：多模态 Chatbot 使用 158K 指令数据；ScienceQA 则把问题与上下文作为指令、推理与答案作为目标。

## 三、关键实验与对比：指令数据带来的是“能力形态”变化

### 3.1 LLaVA-Bench (COCO)：最强消融证据

论文从 COCO-Val-2014 随机选 30 张图，每张生成 conversation、detailed description、complex reasoning 三类问题，共 90 题，用 GPT-4 作为 judge，比较候选回答与“使用真值 caption/box 的纯文本 GPT-4”参考回答，给出相对分数。核心消融如下：

| 训练数据配置 | Conversation | Detail description | Complex reasoning | All |
|---|---:|---:|---:|---:|
| Full data | 83.1 | 75.3 | 96.5 | **85.1** |
| Detail + Complex | 81.5 (-1.6) | 73.3 (-2.0) | 90.8 (-5.7) | 81.9 (-3.2) |
| Conv + 5% Detail + 10% Complex | 81.0 (-2.1) | 68.4 (-7.1) | 91.5 (-5.0) | 80.5 (-4.4) |
| Conversation only | 76.5 (-6.6) | 59.8 (-16.2) | 84.9 (-12.4) | 73.8 (-11.3) |
| No Instruction Tuning | 22.0 (-61.1) | 24.0 (-51.3) | 18.5 (-78.0) | 21.5 (-63.6) |

两个结论很硬：

1. **指令微调把整体表现从 21.5 拉到 85.1**，提升超过 50 分，说明模型不是“不会看图”，而是缺少符合人类指令的回答形态。
2. **三类数据互补**：只保留 conversation 时整体 73.8；加入少量 detailed description 和 complex reasoning 后明显提升；全量三类数据最好。尤其 complex reasoning 对复杂推理分数贡献大，说明推理型数据会反向补强对话能力。

### 3.2 LLaVA-Bench (In-the-Wild)：跨域泛化与复杂推理

论文另收集 24 张图、60 个问题，覆盖室内外场景、表情包、绘画、素描等，并配详细人工标注。相对分数如下：

| 模型 | Conversation | Detail description | Complex reasoning | All |
|---|---:|---:|---:|---:|
| OpenFlamingo | 19.3±0.5 | 19.0±0.5 | 19.1±0.7 | 19.1±0.4 |
| BLIP-2 | 54.6±1.4 | 29.1±1.2 | 32.9±0.7 | 38.1±1.0 |
| LLaVA | 57.3±1.9 | 52.5±6.3 | 81.7±1.8 | **67.3±2.0** |
| LLaVA† | 58.8±0.6 | 49.2±0.8 | 81.4±0.3 | 66.7±0.3 |

LLaVA 整体 67.3，明显高于 BLIP-2 的 38.1 和 OpenFlamingo 的 19.1。最有信息量的是 complex reasoning：LLaVA 达到 81.7，而 BLIP-2 只有 32.9。这说明视觉指令微调改变的不是简单 caption 质量，而是模型更愿意按用户指令做推理式回答。

![LLaVA 与 BLIP-2、OpenFlamingo、GPT-4 的定性对比](https://arxiv.org/html/2304.08485v2/figures/img_extreme_ironing.png)

图中是 GPT-4 论文中的“极限熨衣”示例。BLIP-2 和 OpenFlamingo 更偏向描述场景，LLaVA 能围绕“unusual”给出较完整回答；论文还称在该示例中 LLaVA 的回答比 GPT-4 更全面。需要克制看待：这是定性示例，能说明指令跟随形态改善，但不能单独证明通用视觉推理能力。

### 3.3 ScienceQA：LLaVA + GPT-4 judge 达到 92.53%

ScienceQA 包含约 21K 多模态选择题，覆盖 3 个学科、26 个主题、127 个类别、379 项技能。关键结果：

| 方法 | 平均准确率 |
|---|---:|
| Human | 88.40 |
| GPT-3.5 w/ CoT | 75.17 |
| LLaMA-Adapter | 85.19 |
| MM-CoT Large | 91.68 |
| GPT-4（2-shot） | 82.69 |
| LLaVA | 90.92 |
| LLaVA + GPT-4（complement） | 90.97 |
| LLaVA + GPT-4（judge） | **92.53** |

LLaVA 单模型 90.92，已接近当时 SoTA 91.68；当 LLaVA 与 GPT-4 输出不一致时，让 GPT-4 基于问题和两个候选答案做最终裁决，达到 **92.53%** 新 SoTA。论文强调，纯文本 GPT-4 虽不能看图，但能识别部分“其实不需要图像上下文”的题目并纠正 LLaVA 的错误。这是早期“LLM 作为模型集成 judge”的有趣尝试，但也要注意其成本、可复现性与同源偏置。

## 四、局限性与工程启示：强基线，但不是终局

### 4.1 实验条件边界与局限

1. **数据生成依赖符号化上下文**：GPT-4 生成数据时看不到原图，只看到 caption 和 bounding box。高分辨率细节、细粒度空间关系、文本图像混合信息，可能在符号化阶段已经丢失。
2. **合成数据同源偏差**：训练数据由 GPT-4/ChatGPT 生成，评测又大量使用 GPT-4 作为 judge。相对分数能反映指令跟随形态，但存在教师模型偏好、评价偏置与数据泄漏风险。
3. **“bag of patches”失败模式**：论文在 In-the-Wild 示例中观察到，LLaVA 会把冰箱里的草莓和酸奶错误推断为“有草莓味酸奶”。作者判断模型有时把图像看成“patch 集合”，未真正把握复杂语义。这是高分辨率感知与组合推理的典型短板。
4. **复杂知识与多语言能力不足**：拉面店名、酸奶品牌等示例需要外部知识、多语言理解或高分辨率 OCR 能力，LLaVA 并不天然具备。
5. **模型规模与数据规模有限**：Chatbot 训练约 80K 唯一图像，虽然数据效率高，但覆盖面和长尾场景有限；简单线性投影也限制了视觉信息注入的精细度。
6. **评测基准规模偏小**：LLaVA-Bench (COCO) 90 题、In-the-Wild 60 题，适合快速诊断，不宜作为通用能力定论。

### 4.2 对工程团队的启示

- **先修数据配方，再堆连接器**：LLaVA 的强结果很大程度来自“把图文对改写成三类指令数据”。对多数团队，构建高质量、多类型、覆盖推理链的指令数据，比直接上复杂 cross-attention 更划算。
- **两阶段对齐很实用**：先冻结 LLM 只训投影层做特征对齐，再解冻 LLM 做指令微调。这个流程简单、稳定，适合作为 VLM 基线。
- **只对 assistant 回答算 loss**：多轮数据中避免把用户指令纳入监督，能减少模型“复述问题”的倾向。
- **评测要分层**：对话、详细描述、复杂推理应分开看；只看整体分数会掩盖能力结构。LLaVA 的消融说明 complex reasoning 数据对整体能力有外溢收益。
- **谨慎使用 GPT-4 judge/ensemble**：它能把 ScienceQA 推到 92.53%，但工程上要评估成本、延迟、可复现性和 judge 偏置；更适合作为离线评估与困难样本仲裁，而非默认在线组件。
- **警惕“看起来会推理”与“真正看清图”的差距**：LLaVA 的定性示例很亮眼，但冰箱案例提醒我们，高分辨率感知、OCR、细粒度组合推理仍需专门设计。

总体而言，LLaVA 的价值不在于提出复杂网络，而在于把“视觉指令微调”做成了一条可复制的数据-模型-评测流水线：用语言教师合成多模态指令数据，用轻量投影连接视觉与语言，用两阶段训练完成对齐。它奠定了后续大量 VLM 的工程基线，但也清楚暴露了合成数据、视觉细节和评测同源性的边界。
