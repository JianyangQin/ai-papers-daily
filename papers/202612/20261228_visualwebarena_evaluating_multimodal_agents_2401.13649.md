---
paper_id: '20261228_2401.13649'
arxiv_id: '2401.13649'
title: 'VisualWebArena: Evaluating Multimodal Agents on Realistic Visual Web Tasks'
title_zh: 当网页 Agent 必须“看见”网页：VisualWebArena 的多模态 Web Agent 现实体检
topic: 多模态与 VLM
date: '2026-12-28'
source_type: auto
submitted_by: ''
summary_short: 现有 Web Agent 评测多依赖 DOM/可访问性树，难以覆盖颜色、图标、商品图、OCR 和图像输入等视觉接地任务。VisualWebArena
  在自托管 Shopping、Reddit 与新增 Classifieds 环境上构建 910 个任务，用执行式奖励评估多模态 Agent；最佳 GPT-4V+SoM
  总体
matched_authors:
- Daniel Fried (CMU)
- Graham Neubig (CMU)
- 周舒然 (Duke)
matched_affiliations:
- 🏆 Proceedings of the conference - Association for Computational Linguistics. Meeting
  (2024 · 1078 cites)
highlights: 🌟 关注学者：Daniel Fried (CMU)、Graham Neubig (CMU)、周舒然 (Duke) · 🏛️ 关注机构：🏆 Proceedings
  of the conference - Association for Computational Linguistics. Meeting (2024 · 1078
  cites)
---

# 当网页 Agent 必须“看见”网页：VisualWebArena 的多模态 Web Agent 现实体检

> **核心摘要**：现有 Web Agent 评测多依赖 DOM/可访问性树，难以覆盖颜色、图标、商品图、OCR 和图像输入等视觉接地任务。VisualWebArena 在自托管 Shopping、Reddit 与新增 Classifieds 环境上构建 910 个任务，用执行式奖励评估多模态 Agent；最佳 GPT-4V+SoM 总体成功率仅 16.37%，人类为 88.70%。我的判断是：这份基准把“看见网页”从加分项变成硬门槛，但当前 VLM Agent 仍远未可用，SoM 更像强模型上的有效接口优化，而非通用解法。

## 论文信息

- 标题：VisualWebArena: Evaluating Multimodal Agents on Realistic Visual Web Tasks
- 作者：Jing Yu Koh, Robert Lo, Lawrence Keunho Jang, Vikram Duvvur, Ming Kim Lim, Po‐Yu Huang, Graham Neubig, Shuyan Zhou, Russ R. Salakhutdinov, Daniel Fried
- 机构：Carnegie Mellon University、Duke University 等（按元信息与特别标注；作者含跨机构合作）
- 提交日期：2024-01-01
- 论文链接：[https://arxiv.org/abs/2401.13649](https://arxiv.org/abs/2401.13649)
- 代码/项目链接：未注明（论文正文未提供）
- 研究方向：多模态与 VLM（多模态 Web Agent 评测基准）
- **特别标注**：🌟 关注学者：Daniel Fried (CMU)、Graham Neubig (CMU)、周舒然 (Duke) · 🏛️ 关注机构：🏆 Proceedings of the conference - Association for Computational Linguistics. Meeting (2024 · 1078 cites)

## 一、核心问题与动机：文本 Web Agent 的结构性软肋

旧一代 Web Agent 基准的默认假设是：网页可以被“文本化”为 DOM 树或可访问性树，Agent 只需在这些结构化文本上推理、输出动作。这个假设在表单填写、站内搜索等任务上成立，但在真实网页里很快失效。现代网页主要是为人类视觉设计的：商品颜色、图标含义、图片中的文字、图表趋势、缩略图内容、输入图像与页面图像的匹配关系，往往并不以可靠文本形式出现在 DOM 或 alt-text 中。论文举的例子很典型：“帮我买一件绿色 polo 衫”，颜色可能是视觉可辨但文本未显式标注的信息；又或者用户给出一张图片，要求 Agent 在论坛中找到同一张图并执行操作。

这就是 VisualWebArena 要补的缺口。WebArena 已经提供了可复现的自托管环境和执行式评估，但其任务并不以视觉理解为硬性前提。VisualWebArena 继承 WebArena 的框架，新增 Classifieds 环境，并复用 Shopping 与 Reddit，把任务改造成“必须看图才能做对”的视觉接地任务。论文报告：共 910 个任务，覆盖 Classifieds、Shopping、Reddit 三个站点；25.2% 的任务包含输入图像，需要处理交错图文输入；另有 17.1% 的任务需要 OCR，8.7% 需要精确图像匹配。

![VisualWebArena 概览：910 个视觉接地任务分布在 Classifieds、Shopping、Reddit 三个自托管网站](https://arxiv.org/html/2401.13649v2/overview.png)

图 1 给出基准的整体形态：任务不是抽象问答，而是在自托管网站上完成导航、搜索、比较、发布、评论等操作。它的关键设计不是“加几张图”，而是让视觉信息成为完成任务的前置条件。

从评测角度看，旧方法还有第二层软肋：仅靠最终答案或 URL 的文本匹配，很难判断一个开放式视觉任务是否真的完成。比如“把图中男子穿的类似款加入愿望单”，最终页面上可能有很多商品，必须检查具体图片是否符合“polo 衫”“绿色”等视觉属性。VisualWebArena 因此引入执行式奖励原语，把最终页面状态、图像内容和文本输出一起纳入判断。这使基准更接近真实 Web 任务，但也把评测系统的设计难度一并抬高。

## 二、核心方法拆解：观察空间、SoM 动作接口与执行式奖励

### 1. 环境建模：确定性 POMDP

论文把环境形式化为部分可观测马尔可夫决策过程：

$$
\mathcal{E}=(S,A,\Omega,T),\quad T:S\times A\to S
$$

其中 $S$ 是状态集合，$A$ 是动作集合，$\Omega$ 是观察集合，$T$ 是确定性转移函数。在时刻 $t$，Agent 观察到 $o_t\in\Omega$，选择动作 $a_t\in A$，环境转移到 $s_{t+1}$ 并给出新的部分观察 $o_{t+1}$。奖励函数定义为：

$$
R:S\times A\to\{0,1\}
$$

最终状态满足任务目标时给 1，否则给 0。这个形式化本身不新，但 VisualWebArena 的关键在于：观察空间和动作空间都围绕“视觉接地”重新设计。

### 2. 观察空间：从 DOM 到 SoM 标注截图

论文讨论了四种网页内容表示：

1. 原始 HTML/DOM 树；
2. 可访问性树（WebArena 基线的主要输入）；
3. RGB 网页截图；
4. 作者提出的 Set-of-Marks（SoM）视觉表示。

SoM 的做法是：用 JavaScript 自动标注网页上每个可交互元素，给它画一个边界框并分配唯一 ID，然后把标注后的截图和文本形式的 SoM 表示一起交给 VLM。模型不再预测 $(x,y)$ 坐标，而是直接输出元素 ID，例如 `click [12]`。论文明确说，这样做是为了把“低层坐标定位”转化为“高层元素选择”，因为许多 SOTA VLM/LLM 并未针对细粒度坐标预测训练。

![Set-of-Marks 标注示例：每个可交互元素被边界框和唯一 ID 标记](https://arxiv.org/html/2401.13649v2/som_figure.svg)

图 2 展示了 SoM 的核心：网页截图不再是纯像素，而是带有可操作元素 ID 的“视觉动作地图”。对于视觉密集、元素空间接近的页面，这种表示比可访问性树更容易让强 VLM 区分“该点哪个”。

动作空间包括 `click [elem]`、`hover [elem]`、`type [elem] [text]`、`press [key_comb]`、`new_tab`、`tab_focus [index]`、`tab_close`、`goto [url]`、`go_back`、`go_forward`、`scroll [up|down]`、`stop [answer]`。动作参数使用当前观察中的元素 ID；对于可访问性树 Agent，参数是树中的元素 ID；对于 SoM Agent，参数是标注截图中的唯一 ID。

### 3. 奖励设计：把“视觉正确”变成可执行检查

VisualWebArena 的奖励不是单一字符串匹配，而是一组可组合原语。信息寻求任务使用：

- `exact_match`：$\mathbf{1}_{\{\hat a=a^*\}}$，要求输出与标准答案完全一致；
- `must_include`：标准答案集合 $a^*$ 中所有元素都出现在输出 $\hat a$ 中才给 1；
- `must_exclude`：输出中不得出现禁止元素集合中的任何元素；
- `fuzzy_match`：调用 GPT-4-Turbo 判断语义是否等价，输出 “correct / incorrect / partially correct”，仅 “correct” 给 1。

视觉开放式任务新增：

- `eval_vqa`：用 BLIP-2-T5XL 对图像和问题做 VQA，若 VLM 输出包含标准答案给 1；
- `eval_fuzzy_image_match`：用 SSIM 比较查询图像与标准图像，超过阈值 $t\in[0,1]$ 给 1。

导航与动作任务则通过 `locator` + URL 检查最终页面状态：定位特定 CSS 类或 `img` 元素，再复用上述文本/视觉函数判断。这个设计很重要：它让“买最便宜的红毯子”“把图中男子穿的类似款加入愿望单”“在对应论坛发帖”这类开放式任务可以被自动评分，而不是只检查 Agent 是否访问了某个 URL。

## 三、关键实验与对比：16.37% 对 88.70% 的差距

实验采用 prompt-based 基线，所有模型提供 3 个 in-context 示例（三个环境各一个），且与基准任务无重叠。文本 Agent 使用可访问性树 + Chain-of-Thought；Caption-augmented Agent 用 BLIP-2-T5XL 给页面图片和输入图像生成 caption；多模态 Agent 则输入截图、caption 和可访问性树，或输入截图、caption 和 SoM。核心结果如下（成功率单位为 %）：

| 设置 | 模型与输入 | Classifieds | Reddit | Shopping | Overall |
|---|---|---:|---:|---:|---:|
| 文本-only | GPT-4 + Acc. Tree | 5.56 | 4.76 | 9.23 | **7.25** |
| Caption-augmented | GPT-4 + Acc. Tree + BLIP-2 captions | 8.55 | 8.57 | 16.74 | **12.75** |
| 多模态 | GPT-4V + Image + Caps + Acc. Tree | 8.12 | 12.38 | 19.74 | **15.05** |
| 多模态+SoM | GPT-4V + Image + Caps + SoM | 9.83 | 17.14 | 19.31 | **16.37** |
| 人类 | Webpage | 91.07 | 87.10 | 88.39 | **88.70** |

这张表给出三个清晰信号。第一，纯文本 LLM 明显不够：最好的 GPT-4 也只有 7.25%，说明可访问性树丢失了大量视觉接地信息。第二，加 caption 有显著收益：GPT-4 从 7.25% 提升到 12.75%，说明“把图片转成文字”是低成本的有效补充，但仍不是完整视觉理解。第三，多模态输入继续提升：GPT-4V 达到 15.05%，SoM 进一步推到 16.37%。不过，距离人类 88.70% 仍有巨大鸿沟。

Gemini-Pro 的趋势也说明多模态有帮助但 SoM 不是普适增益：文本-only 2.20%，caption-augmented 3.85%，多模态 6.04%，SoM 反而降到 5.71%。开源模型整体更低：LLaMA-2-70B 文本-only 1.10%，Mixtral-8x7B 1.76%；多模态设置下 IDEFICS-80B-Instruct 0.77%，CogVLM 0.33%。论文将 SoM 对非 GPT-4V 模型收益不明显，归因于此前 Yang et al. 的发现：只有 GPT-4V 明显具备 SoM grounding 能力，可能与模型规模或训练数据有关。

![GPT-4V + SoM 在 Reddit 任务中的成功执行轨迹：搜索论坛、定位违规图片、屏蔽发帖用户](https://arxiv.org/html/2401.13649v2/execution_trace_v2.png)

图 3 是论文特别展示的成功案例：Reddit 任务 #139 要求找到某张图片的发帖用户并将其屏蔽。Agent 先尝试搜索论坛，失败后转到论坛列表，最终进入 `/f/memes`，在众多图片中识别出目标图片并屏蔽作者。这个轨迹说明 SoM 的价值不只是“看得更清楚”，而是把视觉定位转化为可执行的元素 ID 选择，减少无关动作。

论文进一步按任务类型拆解 GPT-4V+SoM 的表现：

| 任务子集 | 占比 | GPT-4V+SoM 成功率 |
|---|---:|---:|
| 需要 OCR | 17.1% | 13.4% |
| 不需要 OCR | 82.9% | 16.9% |
| 需要精确图像匹配 | 8.7% | 18.9% |
| 不需要精确图像匹配 | 91.3% | 16.2% |
| 含图像输入 | 25.2% | 19.0% |
| 不含图像输入 | 74.8% | 14.9% |

这组消融发现很关键：OCR 是当前瓶颈（13.4% vs 16.9%），精确图像匹配反而不是主要瓶颈（18.9% vs 16.2%），含输入图像的任务反而更容易（19.0% vs 14.9%）。这说明“看图”不是单一能力：识别小字、读取商品图文字、理解图像细节仍然困难，而“给一张图让模型找相似图”在强 VLM 上已有一定可行性。

## 四、局限性与工程启示：基准很强，但离生产很远

**实验条件边界。** 首先，所有结果都是 prompt-based 基线，使用 3 个 in-context 示例，不代表经过专门微调或强化学习后的上限。其次，环境是自托管、确定性的沙盒网站，不是开放互联网；动作空间也只有 12 类高层动作，真实网页的动态加载、弹窗、反爬和跨站登录都未覆盖。第三，任务和奖励函数由作者手工设计：6 名研究生撰写 intent templates，共 314 个模板、平均 2.9 个任务/模板；其中 46 个（5.1%）是不可完成任务，要求 Agent 输出不可完成原因，并用 `fuzzy_match` 评判。人类评估只抽样了 230 个任务，且任务创建者参与标注，虽然避免了“自己评自己创建的任务”，但难度判断和任务分布仍有人工偏差。第四，`fuzzy_match` 依赖 GPT-4-Turbo，`eval_vqa` 依赖 BLIP-2-T5XL，奖励函数本身会引入模型噪声；论文也承认只使用二值奖励，未探索连续评分。

**适用场景。** VisualWebArena 最适合做多模态 Web Agent 的研发选型与消融：比较文本树、caption 增强、截图输入、SoM 接口的差异；测试 OCR、图像匹配、输入图像理解、跨站导航和不可任务终止能力。它不适合直接外推为“Agent 已可在真实网站部署”的证据。16.37% 对 88.70% 的差距说明，当前系统在可靠性和长程规划上仍远未达到生产要求。

**值得团队借鉴的工程点。** 第一，SoM 是一种务实的观察-动作接口：把坐标回归变成元素 ID 选择，降低 VLM 的 grounding 负担；但它只在强 VLM 上明显有效，不能假设换任何模型都涨点。第二，caption 增强性价比高：GPT-4 从 7.25% 到 12.75%，说明在无法端到端看图时，先做图像描述仍是有效工程折中。第三，评测要执行式：用 URL + locator 检查最终页面状态，比只看最终文本更接近真实任务。第四，OCR 应作为独立能力模块处理，不能指望通用 VLM 顺带解决小字和商品图文字。第五，必须设计“不可完成”检测和终止机制；真实场景中，Agent 需要知道什么时候该停下并解释原因。第六，开源模型在 medium/hard 任务上接近 0，但在 easy 子集上有非零信号，适合用来做快速迭代和回归测试，而不是直接作为最终方案。

我的独立判断是：VisualWebArena 的最大贡献不是给出一个更高的 SOTA 数字，而是把多模态 Web Agent 的评测从“文本树 + 最终答案”推进到“视觉观察 + 元素级动作 + 执行式状态检查”。它暴露了一个被文本基准掩盖的事实：网页 Agent 的瓶颈往往不在语言推理，而在视觉定位、OCR、密集小图区分和可靠终止。SoM 是重要的一步，但它更像强模型上的接口优化；真正可用的多模态 Web Agent，仍需要在视觉编码、长程规划和奖励可靠性上同时补课。
