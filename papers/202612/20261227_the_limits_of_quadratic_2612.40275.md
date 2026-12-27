---
paper_id: '20261227_2612.40275'
arxiv_id: '2612.40275'
title: 'The Limits of Quadratic Intuition: Hessian Rotation in Large-Step LLM Optimization'
title_zh: 当局部曲率不再可靠：大学习率 LLM 优化中二次直觉的边界与 Hessian 旋转
topic: LLM 架构与训练
date: '2026-12-27'
source_type: auto
submitted_by: ''
summary_short: 论文系统检验了以二次模型为核心的 LLM 优化直觉，发现四个反例：最大 sharpness 远超 2 仍可训练、Hessian 投影无法隔离
  River 动力学、最陡 Hessian 方向几乎没有 loss 降幅、模型合并无法稳定替代学习率衰减。作者用二样本 logistic 回归证明，大学习率下主导曲率的样本会切换，
matched_authors:
- 朱军 (清华)
highlights: 🌟 关注学者：朱军 (清华)
---

# 当局部曲率不再可靠：大学习率 LLM 优化中二次直觉的边界与 Hessian 旋转

> **核心摘要**：论文系统检验了以二次模型为核心的 LLM 优化直觉，发现四个反例：最大 sharpness 远超 2 仍可训练、Hessian 投影无法隔离 River 动力学、最陡 Hessian 方向几乎没有 loss 降幅、模型合并无法稳定替代学习率衰减。作者用二样本 logistic 回归证明，大学习率下主导曲率的样本会切换，导致 Hessian 主特征方向每步旋转超过 75°，并在 LLM 全批量 GD 中观测到平均可达 79.2°/步的旋转。我的判断是：这并不否定二次模型作为局部解释工具的价值，但它划出了一条清晰边界——一旦进入大步长、非二次性主导的区间，把 Hessian 特征方向当作稳定坐标系来设计二阶优化器，前提本身就可能不成立。

## 论文信息

- **论文标题**：The Limits of Quadratic Intuition: Hessian Rotation in Large-Step LLM Optimization
- **作者**：Huanran Chen, Kaiyue Wen, Haodong Wen, Ke Shen, Kaifeng Lyu, Jun Zhu
- **机构**：清华大学、字节跳动 Seed、斯坦福大学
- **提交日期**：2026-12-24（UTC）
- **论文链接**：https://arxiv.org/abs/2612.40275
- **代码/项目链接**：未注明
- **研究方向**：LLM 架构与训练
- **特别标注**：🌟 关注学者：朱军（清华）

## 一、核心问题与动机：二次理论从“解释工具”变成“设计指南”后的四次失灵

二次模型在深度学习优化理论中地位很高。Noisy quadratic model 被用来解释 SGD 波动、batch size、momentum 和 preconditioning；正定二次损失上的稳定性阈值 $\eta\lambda_{\max}(H)=2$ 支撑了 Edge-of-Stability、self-stabilization、adaptive optimization 和 central flows 等理论；River–Valley 假设则被用来解释大学习率与学习率衰减的互补作用，以及 momentum 为什么能稳定更大的学习率。更近一些的工作还用二次回归模型预测 LLM 预训练 loss 和调度策略。

问题在于，这些成功很容易让人从“解释现象”走向“直接开药方”。论文提出的核心问题是：

> 二次直觉到底能在多大程度上指导大学习率 LLM 优化？

论文没有提出一个新优化器，而是把几个由二次直觉自然推出的方案逐一拿来检验，结果出现四个反例：

1. **最大 sharpness 判据失效**：正定二次损失上，$\eta\lambda_{\max}(H)>2$ 通常意味着发散；但在 LLM 全批量训练中，$\eta\lambda_{\max}(H_t)$ 可以达到数百甚至数千，loss 仍在下降。
2. **Hessian 投影失效**：如果损失面是“陡峭谷壁 + 平坦河流”，投影掉最陡 Hessian 方向似乎应该消除振荡、沿河前进；实际却要么触发严重 loss spike，要么完全不能加速。
3. **最陡 Hessian 方向并不对应主要 loss 降幅**：沿顶部 Hessian 特征向量走，当前点往往已经接近该一维损失面的底部；真正能降低 loss 的仍是梯度方向。
4. **模型合并不能替代学习率衰减**：在 noisy quadratic model 上，uniform model merging 的渐近收敛率 $T^{-1}$ 严格优于若干衰减策略的 $T^{-1/2}$ 与 $T^{-2/3}$；但在 LLM 预训练中，哪怕只做 1,000 步学习率衰减，也优于覆盖 20,000 步的所有测试合并配置。

这四点共同指向一个结构性软肋：二次模型默认 Hessian 固定、特征方向稳定，因此“陡方向”和“平坦方向”可以被长期区分；而在大学习率、非二次性显著的 LLM 优化中，Hessian 本身可能在快速变化，甚至主特征方向每步都在旋转。

## 二、核心方法拆解：四类诊断、投影干预与 Hessian 旋转

### 2.1 二次稳定性判据与方向 sharpness

论文先回顾正定二次损失：

$$
L(\theta)=\frac{1}{2}(\theta-\theta^\star)^\top H(\theta-\theta^\star),\qquad H\succ 0.
$$

梯度下降满足

$$
\theta_{t+1}-\theta^\star=(I-\eta H)(\theta_t-\theta^\star),
$$

并且 loss 有精确表达式

$$
L(\theta_t)=\frac{1}{2}(\theta_0-\theta^\star)^\top H(I-\eta H)^{2t}(\theta_0-\theta^\star).
$$

因此二次模型给出三个严格区间：$\eta\lambda_{\max}(H)<2$ 时指数收敛；$=2$ 时在顶部特征空间持续振荡但不消失；$>2$ 时指数发散。非二次网络中的 Edge-of-Stability 现象则表现为 $\eta\lambda_{\max}(\nabla^2 L(\theta_t))$ 逐渐上升并在 2 附近波动，经历 progressive sharpening、blowup、self-stabilization、return to stability 等阶段。

论文的关键诊断是：LLM 训练中，最大 sharpness 和“梯度方向上的方向 sharpness”出现明显分离。后者定义为

$$
\eta\lambda_{\text{directional}}(\theta_t)
=
\eta\frac{\nabla L(\theta_t)^\top \nabla^2 L(\theta_t)\nabla L(\theta_t)}
{\|\nabla L(\theta_t)\|^2}.
$$

也就是说，$\eta\lambda_{\max}$ 看的是整个 Hessian 的最坏曲率，而 $\eta\lambda_{\text{directional}}$ 看的是当前梯度实际感受到的曲率。论文观察到前者可以远超 2，后者却继续围绕 2 振荡，这成为第一类反例的核心证据。

### 2.2 Hessian 投影：River Mode 与 Valley Mode

为检验 River–Valley 直觉，论文对 Hessian 做特征分解：

$$
H_t=\sum_{i=1}^d \lambda_i(H_t)v_i(H_t)v_i(H_t)^\top,
\qquad \lambda_1(H_t)\ge\cdots\ge\lambda_d(H_t).
$$

定义顶部 $k$ 维 Valley 投影和剩余 River 投影：

$$
P_{V,t}=\sum_{i=1}^k v_i(H_t)v_i(H_t)^\top,\qquad
P_{R,t}=I-P_{V,t}.
$$

对应两种投影梯度更新：

$$
\text{Valley Mode: }\theta_{t+1}=\theta_t-\eta P_{V,t}\nabla L(\theta_t),
$$

$$
\text{River Mode: }\theta_{t+1}=\theta_t-\eta P_{R,t}\nabla L(\theta_t).
$$

在正定二次损失上，Hessian 固定，$P_{V,t}\equiv P_V$。若只保留最陡方向，loss 变化为

$$
L(\theta_{t+1})-L(\theta_t)
=
-\eta\left(1-\frac{\eta\lambda_{\max}(H)}{2}\right)
\|P_V\nabla L(\theta_t)\|^2.
$$

当 $\eta\lambda_{\max}(H)=2$ 时，Valley Mode 只在最陡方向上振荡而不改变 loss。若投影到剩余子空间，则最大曲率变为 $\lambda_{k+1}(H)$，有

$$
L(\theta_{t+1})-L(\theta_t)
\le
-\eta\left(1-\frac{\eta\lambda_{k+1}(H)}{2}\right)
\|P_R\nabla L(\theta_t)\|^2.
$$

所以只要 $\eta\lambda_{k+1}(H)<2$，River Mode 在二次模型上应保证 loss 单调不增。这正是“投影掉陡方向即可稳定沿河前进”的理论依据。

### 2.3 一维 loss landscape 诊断

论文进一步直接检查：最陡 Hessian 方向到底是不是“谷壁方向”？对每个 checkpoint $\theta_t$，分别沿归一化梯度和顶部 Hessian 特征向量扫描一维损失面：

$$
L(\theta_t+s u),
$$

其中 $u$ 分别是 $\nabla L(\theta_t)/\|\nabla L(\theta_t)\|$ 或 $v_1(H_t)$。记录从当前 checkpoint 到该一维扫描最低点的 loss 降幅。若 River–Valley 图像成立，当前点应主要是在陡峭谷壁上振荡，沿顶部 Hessian 方向应有较大下降空间；但论文发现当前点往往已经接近该方向的底部。

### 2.4 模型合并的渐近率与 anytime pretraining

论文还在 noisy quadratic model 上比较了线性衰减、余弦衰减、WSD 与 uniform model merging 的渐近收敛率。结论是 model merging 可达到 $T^{-1}$，严格优于所考虑衰减策略的 $T^{-1/2}$ 和 $T^{-2/3}$。这为“用合并替代 decay、实现 anytime pretraining”提供了理论动机：训练时保持恒定学习率，随时平均 checkpoint 得到一个低 loss 模型，并可继续训练而不用重新进入 decay 阶段。但论文随后在 LLM 预训练和确定性全批量 GD 中检验，发现这一理论优势没有转化。

### 2.5 Hessian 旋转：从二样本 logistic 回归到 LLM

论文最关键的理论构造是一个非常小的非二次模型：二维、仅两个训练样本的可分 logistic 回归，在 full-batch GD 下没有随机梯度噪声。作者证明：对任意给定训练时域 $T$ 和阈值 $K>2$，存在足够大的学习率和相应 GD 轨迹，使得

$$
\eta\lambda_{\max}(H_t)>K,\qquad t=0,\ldots,T,
$$

同时在整个时域内 loss 降低超过一半。这直接说明：即使没有随机噪声、目标函数是凸的，GD 也可以在长时间内维持超临界 sharpness 并显著降低 loss。

机制不是“固定谷壁上的振荡”，而是**主导局部曲率的样本在每一步切换**。每次越过 river 时，哪个样本主导 Hessian 发生变化，导致顶部 Hessian 特征方向剧烈旋转；论文证明该旋转角可以每一步都超过 75°，图示单步约为 75.4°。这解释了为什么二次模型中的“固定陡方向”假设会失效：sharpness 很高，但高曲率所在的坐标本身在快速变化。

在 LLM 全批量 GD 中，论文观察到类似现象：小学习率下最 sharp Hessian 特征方向几乎固定；大学习率下，相邻优化步之间的平均旋转角可达 79.2°。并且这种旋转不限于单个顶部特征向量，在 Hessian 和 Gauss–Newton 矩阵的 top-32 特征空间中也有显著旋转。

## 三、关键实验与对比

论文的实验设置覆盖三类场景：130M Llama 风格模型在 1,024 个固定样本上的 full-batch GD；27M Llama 模型在 4 TPP 数据上的 full-batch GD；以及 130M/520M LLM speedrun 和 Adam-to-GD 低 loss 场景。核心量化结果如下。

### 3.1 沿梯度方向与顶部 Hessian 方向的 loss 降幅

论文在十个 checkpoint 上平均，比较当前 checkpoint 到一维扫描最低点的 loss 降幅。结果见表 1。

| 设置 | Checkpoint loss | 梯度方向平均降幅 | 顶部 Hessian 特征向量平均降幅 | 降幅比例 |
|---|---:|---:|---:|---:|
| 130M Adam speedrun | 2.2936 | 0.00314 | $3.67\times 10^{-6}$ | 0.12% |
| 27M GD，$\eta=0.04$ | 1.3294 | 0.02906 | 0.00484 | 16.65% |
| 27M GD，$\eta=0.1$ | 1.4703 | 0.13519 | 0.02136 | 15.80% |

这组数字非常直观：在 LLM speedrun 中，最陡 Hessian 方向的平均 loss 降幅只有梯度方向的 0.12%；即便在更干净的全批量 GD 设置中，也只有约 16%。这意味着“最陡方向”更多是局部曲率最大的方向，而不是当前最值得走的方向。

### 3.2 其他关键观察与消融

| 观察维度 | 设置 | 关键结果 | 解读 |
|---|---|---|---|
| 最大 sharpness 远超 2 | 130M 模型，1,024 样本 full-batch GD | $\eta=0.4$ 时 $\eta\lambda_{\max}$ 中位数约 35；$\eta=0.8$ 时中位数约 305；后者在 94% 的测量步上超过 100，最大值超过 5,000 | loss 仍显著下降，二次发散判据不适用 |
| 方向 sharpness 仍围绕 2 | 同上及 27M、4 TPP 设置 | $\eta\lambda_{\text{directional}}$ 在多个学习率下继续围绕 2 振荡 | 真正与当前更新相关的方向曲率更稳定 |
| Hessian 投影失败 | 130M speedrun，step 30,000 后干预 | River Mode 产生近 30 的 loss spike；同期 Adam baseline 约 2.34；Valley Mode 也升到 3 以上 | 投影掉顶部特征方向并不能隔离稳定 river |
| Hessian 投影在低 loss 全批量 GD 中仍失败 | 27M，先 Adam 5,000 步再切 GD | $\eta=0.1$ 时 River Mode 严重 spike；$\eta=0.04$ 时无加速；Valley Mode 基本不改变 loss | 排除 Adam 自适应预条件、随机采样和高 loss 区间后仍成立 |
| River Mode 的方向 sharpness 回归 2 | 27M，$\eta=0.04$ | 去掉最陡方向后，第二特征值增大，$\eta\lambda_{\text{directional}}$ 回到 2 附近 | 抹掉一个陡方向，剩余方向会“补位”成新的陡方向 |
| 梯度振荡随 batch size 增强 | 520M speedrun，batch 256/1,024/4,096 | batch 4,096 时连续梯度余弦相似度约 Adam $-0.4$、Muon $-0.92$ | 随机噪声下降后，大 learning-rate 的振荡本质更明显 |
| Hessian 旋转 | full-batch GD，大学习率 | 顶部 Hessian 方向相邻步平均旋转可达 79.2°；top-32 eigenspace 也有显著旋转 | 局部曲率坐标系本身快速变化 |
| 模型合并不替代 decay | LLM 预训练 | 1,000 步学习率衰减优于所有覆盖 20,000 步的测试合并配置；最佳合并只有最佳衰减约一半的 loss 降幅 | noisy quadratic 的渐近率优势未转化为 LLM 收益 |

其中，Hessian 投影实验的分层设计值得注意：作者先在 Adam speedrun 中看到失败，随后又构造“Adam 先降到低 loss，再切 full-batch GD”的干净设置，排除 adaptive preconditioning、随机采样和高 loss 区间等混杂因素。即便如此，River Mode 仍然要么 spike、要么不加速。这是论文最有说服力的消融之一。

## 四、局限性与工程启示

### 局限性

第一，论文的主要机制性实验集中在相对小规模模型和 full-batch GD。130M、27M 和 520M 的结果很有诊断价值，但不等同于完整 LLM 预训练中 AdamW、大批量异步训练、长上下文和万亿 token 规模下的动态。论文自己也把“二阶优化的困境”表述为猜想，而不是定理。

第二，Hessian 相关测量在计算上受限，只能间隔采样部分步数，且部分结论基于 top-32 特征空间，而非完整谱。顶部特征向量旋转 79.2° 是强信号，但不能直接外推为所有曲率方向都同样不稳定。

第三，二样本 logistic 回归的定理是存在性构造：它证明“超临界 sharpness 长时间存在且 loss 可下降”是可能的，并不说明所有非二次问题都会如此。它的价值在于给出机制反例，而不是统计规律。

第四，模型合并的失败结论依赖具体合并配置和训练设置。论文没有证明所有可能的 merging 策略都无效，但足以说明“理论渐近率更优”不能自动推出 LLM 预训练中优于 decay。

### 工程启示

1. **不要把 $\eta\lambda_{\max}>2$ 当作 LLM 训练的硬发散警报。** 在非二次、Hessian 快速变化的区域，这个量可以远超 2 而 loss 仍下降。更有诊断价值的是 $\eta\lambda_{\text{directional}}$，论文中它更稳定地围绕 2 波动。
2. **不要盲目投影掉顶部 Hessian 方向。** 顶部特征向量不是固定的“谷壁坐标”。一旦去掉最陡方向，第二特征值可能补位，方向 sharpness 又回到稳定性边界；更糟的是，投影可能破坏当前有效的下降方向并触发 spike。
3. **二阶优化器面临一个真实两难。** 小学习率下 Hessian 方向稳定，二阶方法理论上可利用曲率信息，但可能跑不过大步长一阶方法；大学习率下一阶方法更快，但 Hessian 方向快速旋转，局部二阶信息很快过期。论文的猜想是，这可能解释二阶方法为何难以在 LLM 预训练中稳定超过一阶方法。
4. **模型合并适合作为 anytime evaluation 工具，但不宜轻率替代学习率衰减。** 如果团队追求最终 loss，decay 仍是更可靠的基线；merging 更适合作为额外集成或低成本检查点平均手段，而不是理论上有 $T^{-1}$ 优势就默认更好。
5. **几何直觉需要直接干预验证。** River–Valley 这类图像解释力很强，但论文提醒：解释性理论不等于可操作处方。若要基于曲率结构设计算法，至少应做一维 loss scan、Hessian 投影消融和方向 sharpness 监测，而不是只依赖二次模型推演。

## 五、总结判断

这篇论文的价值不在于提出一个更强优化器，而在于给“二次直觉”划出边界。二次模型仍然是理解优化动力学的重要语言：它能解释稳定性、噪声、动量和调度中的许多现象。但当学习率足够大、非二次性足够强时，Hessian 的特征方向不再是稳定坐标系；主导曲率的样本切换会造成剧烈 Hessian rotation，使“固定谷壁”“固定 river”“投影掉陡方向”这些直觉同时失效。

更克制的结论是：**二次模型适合做局部、短时、近似解释，不适合被无条件当作大步长 LLM 优化的设计公理。** 对二阶优化而言，论文给出的不是死刑判决，而是一个明确警告：如果曲率坐标系本身每步都在转动，那么任何依赖“当前 Hessian 特征方向仍然有效”的算法，都必须先回答一个更基本的问题——这个方向能稳定多久。
