---
paper_id: '20261231_2612.46308'
arxiv_id: '2612.46308'
title: 'Robota-PD: Compressing Reasoning and Accelerating Training in Robot-Use Agents
  via Privileged Distillation'
title_zh: 用特权蒸馏压缩机器人 Agent 的推理与训练成本：Robota-PD 深度解读
topic: 强化学习与推理
date: '2026-12-31'
source_type: auto
submitted_by: ''
summary_short: 机器人使用 Agent 把 VLM 放进控制闭环，长思维链拖慢每一步，纯 RL 多轮训练又极其昂贵。Robota-PD 的核心是“同族冻结教师
  + 可训练学生”的双分支特权蒸馏：教师的高推理档位或仿真真值只通过奖励与优势影响学生，学生始终只从自己的 rollout 学习，并用轨迹奖励、超越教师 Boost、CoT
  奖励
matched_authors:
- Jim Fan 范麟熙 (NVIDIA)
- 韩松 (MIT)
- 朱玉可 (UT Austin/NVIDIA)
highlights: 🌟 关注学者：Jim Fan 范麟熙 (NVIDIA)、韩松 (MIT)、朱玉可 (UT Austin/NVIDIA)
---

# 用特权蒸馏压缩机器人 Agent 的推理与训练成本：Robota-PD 深度解读

> **核心摘要**：机器人使用 Agent 把 VLM 放进控制闭环，长思维链拖慢每一步，纯 RL 多轮训练又极其昂贵。Robota-PD 的核心是“同族冻结教师 + 可训练学生”的双分支特权蒸馏：教师的高推理档位或仿真真值只通过奖励与优势影响学生，学生始终只从自己的 rollout 学习，并用轨迹奖励、超越教师 Boost、CoT 奖励和显式感知 harness 分别压缩推理与训练成本。量化上，Robota-PD-Fast 将低努力成功率从 LIBERO 的 13.3% 提到 46.3%、零样本 RoboDojo 的 17.7% 提到 29.3%，思考 token 少 2.5–2.7×；Robota-PD-Lite 以 4k+ GPU-hours 达 72.7% 三套件、6k+ 达 71.3% 四套件。我的判断是：它不是“免费午餐”，而是把特权信息从输入/监督搬到在线奖励塑形的务实路线，训练效率优势明确，但真实闭环与教师上限仍需验证。

## 论文信息

- **标题**：Robota-PD: Compressing Reasoning and Accelerating Training in Robot-Use Agents via Privileged Distillation
- **作者**：Peiran Wu, Yunze Liu, Jing Wang, Haonan Ge, Yuchao Gu, Jin Cao, Yunong Liu, Zhuoyang Zhang, Wenkun He, Yecheng Wu, Dantong Niu, Zhen Dong
- **机构**：见论文原文（所给材料未列出具体单位）
- **提交日期**：2026-12-31
- **论文链接**：https://arxiv.org/abs/2612.46308
- **代码/项目链接**：https://robota-ai.github.io/robota-pd/
- **研究方向**：强化学习与推理
- **特别标注**：🌟 关注学者：Jim Fan 范麟熙 (NVIDIA)、韩松 (MIT)、朱玉可 (UT Austin/NVIDIA)

## 一、核心问题与动机：机器人 Agent 的两笔账，旧方法都绕不开

机器人使用 Agent（Robot-Use Agent, RUA）与 VLA 策略的关键区别在于：VLA 通常通过监督微调学习“图像 + 指令 → 动作”，而 RUA 把 VLM 直接放进控制回路，让模型读取图像和机器人状态，先写思维链，再输出末端位姿或工具调用。这条路线更接近“用通用 VLM 操作机器人”，但也把 VLM 的推理成本带进了每一步控制。

论文指出的核心痛点有两个，且彼此纠缠。

第一是**推理成本**。用在线 RL 训练出的机器人 Agent 往往在每一轮都写很长的 CoT，增加延迟；更麻烦的是，一旦在部署时降低 reasoning effort，成功率会明显下滑。也就是说，模型学到的成功行为与“长推理”绑定，而不是与“必须的推理”绑定。

第二是**训练成本**。机器人任务往往是长程、多轮、最终只有二元成功信号。纯 RL 从结果奖励中学习控制与自纠错，代价是超过一万 GPU-hours 的训练量；而且二元结果并不直接告诉模型“3D 感知是否准确”，直接输出位姿的策略容易拟合仿真器几何，在真实图像上掉精度。

旧路线各有结构性软肋：

- **离线蒸馏**：从 GPT-6 Astra、Claude Opus 等前沿模型收集成功 rollout，再监督微调。问题是学生被外部教师上限约束，rollout 收集昂贵，模仿学习也缺少从自身错误中恢复的练习。
- **纯在线 RL（以 PEAR 为代表）**：不依赖人类演示或外部教师，能在仿真中学习控制与自纠错，但推理和训练两项成本都很高；且最终策略可能只在高端推理设置下有效。
- **直接 token/logit 蒸馏**：若把教师文本或 logits 当作监督，会偏离“学生从自己的 rollout 中学”的纯 RL 设定，也容易把教师的长思维链习惯复制给学生。

Robota-PD 的动机可以概括为：**教师可以拥有学生没有的特权，但特权只应进入训练期的奖励与优势，不应进入学生输入，也不应变成 token 级模仿目标。** 这样既保留纯 RL 的在线自纠错，又利用教师的额外信息做稠密塑形。

## 二、核心方法拆解：同族冻结教师、奖励塑形与“超越教师”的 Boost

### 2.1 双分支特权蒸馏：教师只做在线参考，不做 token 监督

论文以 GRPO/DAPO 为优化骨架。对任务实例 \(\xi\)，从当前策略 \(\pi_\theta\) 采样一组 \(G\) 条 rollout \(\{\tau_i\}_{i=1}^G\)，得到标量回报 \(\{R_i\}_{i=1}^G\)。沿用 DAPO 的动态采样，剔除组内回报方差为零的组，使批次 \(\mathcal B\) 中每组都带梯度信号。策略在 assistant token 集合 \(\mathcal M_i\) 上做 token-mean 更新：

$$
\mathcal L(\theta)=-\frac{1}{\sum_{i\in\mathcal B}|\mathcal M_i|}
\sum_{i\in\mathcal B}\sum_{t\in\mathcal M_i}
\hat A_i \log \pi_\theta(y_{i,t}\mid c_{i,t}),
\qquad
\hat A_i=\frac{R_i-\mu_S}{\sigma_S+\varepsilon}.
$$

这里 \(\mu_S,\sigma_S\) 是组内回报均值和总体标准差；每步只做一次梯度更新，不做 importance clipping 或 KL penalty。论文强调，在单位重要性比率下，裁剪版 GRPO/DAPO surrogate 与式 (1) 梯度相同。

关键设计是**双分支 rollout**：学生 \(\pi_\theta\) 与同模型家族的冻结教师 \(\pi_T\) 配对。教师持有一种“特权”，要么是更高 reasoning effort，要么是仿真器 ground truth 输入；学生训练和部署时都拿不到该特权。对每个任务实例，学生采样 \(G\) 条轨迹，教师采样 \(G_T\) 条轨迹，二者从同一初始状态出发。教师轨迹被 mask 掉，不进入损失，也不进入学生组的 \(\mu_S,\sigma_S\)，只作为在线评分参考。

任务奖励是二元的：

$$
R_{\text{task}}(\tau)=\mathbb I[\text{success}(\tau)]\in\{0,1\}.
$$

设学生结果为 \(s_i\)，教师组最佳结果为 \(R_T^{\max}=\max_k R_{\text{task}}(\tau_T^{(k)})\)。只有在两种“教师比较能补充信息”的情形下，教师才额外影响学生：

1. **教师成功、学生失败**（\(R_T^{\max}=1,s_i=0\)）：任务从该状态可解，用 **Trajectory reward** 把学生往成功参考轨迹引导。
2. **学生成功、所有教师失败**（\(R_T^{\max}=0,s_i=1\)）：学生发现了教师没有的行为，用 **beyond-teacher Boost** 放大更新，避免冻结教师成为天花板。

![Robota-PD 双分支特权蒸馏训练流程，以 Robota-PD-Lite 为例](https://arxiv.org/html/2612.46308v1/method_dual_branch_distillation.png)

*图 2 展示双分支训练机制：Stage 1 分别训练教师和学生；Stage 2 冻结教师，二者从同一初始状态 rollout，学生轨迹以教师轨迹为参考计算 Trajectory reward；Boost 改变的是成功样本的优势，而不是奖励本身。*

**Trajectory reward 的要点**不是比较机械臂运动轨迹，而是比较 rollout 对物体的效果。对教师参考 \(\tau_T\)，先找出教师移动超过阈值 \(\delta_T\) 的活跃物体集合 \(\mathcal O_{\text{act}}\)，再对该集合中物体的 3D 运动做对齐：

$$
S_{\text{traj}}(\tau_i,\tau_T)=
\left[
\frac{1}{|\mathcal O_{\text{act}}|}
\sum_{o\in\mathcal O_{\text{act}}}
\Big((1-w_r)s_{\text{obj}}(o)+w_r s_{\text{reach}}(o)\Big)
\right]
\cdot
\max\!\big(0,1-\eta_{\text{rej}}r_{\text{rej}}^S\big).
$$

其中 \(s_{\text{obj}}(o)\) 结合目标进度和动态时间规整下的 3D 物体路径相似度，并且只有在学生确实移动物体超过 \(\delta_S\) 时才计入；\(s_{\text{reach}}(o)\) 衡量夹爪接近物体的程度，在训练早期学生还不会移动物体时提供信号。最后一项按无效工具调用比例 \(r_{\text{rej}}^S\) 折扣。多条教师轨迹成功时，取对齐最好的那条。该奖励只在 \(R_T^{\max}=1,s_i=0\) 时以权重 \(\lambda_{\text{traj}}\) 进入回报，把稠密塑形集中在“可恢复的失败”上。

**beyond-teacher Boost 解决的是 group normalization compression。** 论文给了一个理想化推导：若组内有 \(m\) 个成功、\(G-m\) 个失败，成功均值 \(\bar R_+\)、失败均值 \(\bar R_-=\bar R_+-\Delta\)，忽略组内方差和 \(\varepsilon\)，则每个成功样本的优势为

$$
\hat A_i=\frac{\bar R_+-\mu_S}{\sigma_S}
=\sqrt{\frac{G-m}{m}}.
$$

这个优势不依赖 \(\Delta\)，且当 \(m>G/2\) 时小于 1；当 \(m=G\) 时 \(\sigma_S=0\)，该组被过滤。也就是说，学生越成功，组归一化反而越会压缩“超越教师成功”的更新力度。为此，论文对满足 \(s_i=1,R_T^{\max}=0\) 且教师组完整完成的样本替换优势：

$$
\tilde A_i=
\begin{cases}
(1+\beta)\max\!\big(\hat A_i,a_{\text{floor}}\big),
& s_i=1,\ R_T^{\max}=0,\ \text{教师组完整},\\[4pt]
\hat A_i, & \text{其他}.
\end{cases}
$$

这里 \(\beta>0\) 是 boost 因子，\(a_{\text{floor}}>0\) 是优势下限。奖励本身不变，变的是优势，因此学生仍可继续超过冻结教师。

### 2.2 Robota-PD-Fast：把“高努力教师”蒸馏成“低努力学生”

Robota-PD-Fast 面向黑盒操作，即策略直接输出动作。教师和学生都从同一个 PEAR LIBERO-only checkpoint（step 225）开始；冻结教师保持 xhigh effort 作为特权，学生以 low effort 训练。学生回报为：

$$
R_i=
R_{\text{task}}(\tau_i)
+\lambda_{\text{traj}}\mathbb I[R_T^{\max}=1,s_i=0]
S_{\text{traj}}(\tau_i,\{\tau_T^{(k)}\})
+R_{\text{cot}}(\tau_i).
$$

其中 CoT 奖励由“死区长度惩罚”和“成功门控奖励”组成。设每轮 `</think>` 前的 thinking token 数为 \(\{L_j\}_{j=1}^{T_i}\)，阈值满足 \(0\le L_{\text{floor}}<L_0<L_{\text{cap}}\)。长度惩罚先把超出 \(L_0\) 的部分归一化并截断：

$$
e_j=\operatorname{clip}\!\left(\frac{L_j-L_0}{L_{\text{cap}}-L_0},0,1\right),
$$

若 rollout 耗尽响应预算则直接罚 \(-\lambda_{\text{pen}}\)；否则

$$
R_{\text{pen}}(\tau_i)=
-\lambda_{\text{pen}}\big(w_m\bar e+(1-w_m)\max_j e_j\big),
\quad
\bar e=\frac{1}{T_i}\sum_{j=1}^{T_i}e_j.
$$

均值项抑制全程啰嗦，最大项抑制某一轮卡住。成功门控奖励只给有效成功 rollout：

$$
R_{\text{bonus}}(\tau_i)=
\lambda_{\text{bonus}}\mathbb I[\text{valid success}(\tau_i)]
\operatorname{clip}\!\left(\frac{L_0-\bar L}{L_0-L_{\text{floor}}},0,1\right),
\quad
\bar L=\frac{1}{T_i}\sum_{j=1}^{T_i}L_j.
$$

论文设置 \(\lambda_{\text{pen}}+\lambda_{\text{traj}}<1\)，使任何成功 rollout 即便吃满长度惩罚，仍排在所有失败 rollout 之上。这个约束很重要：它防止学生为了短思维链牺牲任务成功。

![Robota-PD-Fast 训练与低努力推理示例](https://arxiv.org/html/2612.46308v1/robota_fast_method.png)

*图 3 展示 Fast 的训练设置：教师在 xhigh effort 下运行，学生在 low effort 下运行，插图给出 40 个训练步内每轮平均 thinking token 的变化；右侧 LIBERO-Spatial 示例中，PEAR 在 xhigh 下能解、low 下失败，而 Robota-PD-Fast 在 low 下能解。*

### 2.3 Robota-PD-Lite：用显式感知 harness 降低训练成本

Robota-PD-Lite 的目标不是压缩推理，而是加速训练，并改善 3D 感知。它从基座模型开始，教师特权是仿真器 ground truth。模型通过一个**显式多视图感知 harness** 与环境交互：每轮 VLM 观察两个已标定 RGB 视角（`cam_high` 和 `cam_right_wrist`）、本体状态、语言指令和压缩后的交互历史，返回 JSON 响应，其中包含工具调用 \(\{\texttt{locate},\texttt{measure},\texttt{look},\texttt{reach},\texttt{note},\texttt{finish}\}\) 与笛卡尔运动增量，由 IK 执行。

这个 harness 不含视觉模型，只做确定性几何：

- `locate`：VLM 预测归一化 2D 坐标 \(\mathbf u\)，harness 用标定内参和外参反投影；通过多视角光线最小二乘三角化，或与高度 \(h\) 的平面求交，恢复 3D 位置，并报告重投影检查与灵敏度。
- `measure`：把轮廓点投影到平面 \(z=h\)，拟合最小面积有向框，得到 footprint 和抓取 yaw。
- `look`：把重投影点叠加回图像。
- `reach`：检查 IK 可行性。

![Robota-PD-Lite 的显式感知 harness](https://arxiv.org/html/2612.46308v1/method_explicit_harness.png)

*图 4 展示 harness 协议：VLM 写下自己的 3D 估计，harness 返回确定性几何结果；`locate` 用两视角光线求交，`measure` 在平面上拟合框；教师和学生使用同一 harness，但教师的 `locate`/`measure` 输入被替换为仿真器 ground truth。*

训练分两阶段。Stage 1 中，特权教师与仅 RGB 学生分别从基座模型训练：教师在特权 harness 中优化 Task reward，其 `locate`/`measure` 输入由仿真器 ground-truth 坐标和高度替换，但后续几何引擎相同；学生在无特权 harness 中冷启动，只靠 RGB 和 Task + Perceptual reward。Stage 2 冻结教师，用双分支特权蒸馏继续训练学生，仍在无特权 harness 中。部署时学生只看 RGB。

Stage 2 的回报为：

$$
R_i=
R_{\text{task}}(\tau_i)
+\lambda_{\text{perc}}S_{\text{perc}}(\tau_i)
+\lambda_{\text{traj}}\mathbb I[R_T^{\max}=1,s_i=0]
S_{\text{traj}}(\tau_i,\{\tau_T^{(k)}\}).
$$

Perceptual reward \(S_{\text{perc}}\in[0,1]\) 对每个任务物体重放学生最后的 `locate` 与 `measure` 调用，并从三个轴对仿真真值打分：识别（面积归一化 2D 像素误差）、深度（3D 点或高度误差）、位姿（平面协方差间的 Bures 距离）。每个误差 \(e\) 在精度锚点 \(e_{\min}\) 与饱和锚点 \(e_{\max}\) 之间做对数线性映射：

$$
s(e;e_{\min},e_{\max})=
\begin{cases}
1, & e\le e_{\min},\\
\operatorname{clip}\!\left(
\frac{\ln(e_{\max}/e)}{\ln(e_{\max}/e_{\min})},0,1
\right), & \text{其他}.
\end{cases}
$$

各轴、各物体平均后以 \(\lambda_{\text{perc}}\) 加权。论文同样设置 \(\lambda_{\text{perc}}+\lambda_{\text{traj}}<1\)，保证成功 rollout 始终排在失败之上。

## 三、关键实验与对比：Fast 省推理，Lite 省训练

### 3.1 Robota-PD-Fast：低努力下的成功率与思考长度

Robota-PD-Fast 从 PEAR LIBERO-only step 225 开始，训练 40 步，约 0.2k 等效 H100 GPU-hours。评测中 PEAR 与 Robota-PD-Fast 都在 low effort 下运行；注意论文明确说明，PEAR 论文对同一设置报告 21.9%，而本文自己的评测得到 13.3%，因此跨论文数字不能直接混用。

| 基准 | PEAR low 成功率 | Robota-PD-Fast low 成功率 | PEAR 每轮 thinking token | Robota-PD-Fast 每轮 thinking token | token 降幅 |
|---|---:|---:|---:|---:|---:|
| LIBERO four-suite（2,000 episodes） | 13.3% | **46.3%** | 0.92k | **0.37k** | **2.5×** |
| 零样本 RoboDojo（328 episodes） | 17.7% | **29.3%** | 1.12k | **0.42k** | **2.7×** |

分套件看，LIBERO 四个套件全部提升：Spatial 13.6%→58.0%，Object 22.8%→72.4%，Goal 15.8%→40.0%，Long 0.8%→14.8%。其中 Long 未被 Fast 训练，但起始 checkpoint 曾训练过。零样本 RoboDojo 使用未训练过的双臂机器人：General Pickup 28.2%→38.7%，Align Blocks 7.3%→20.0%；Align Blocks 的思考长度从 1.38k 降到 0.48k。案例中 Robota-PD-Fast 在 low effort 下解决 PEAR xhigh 才能解决的 LIBERO-Spatial episode，且 thinking token 比 PEAR xhigh 少 8.2×。

### 3.2 Robota-PD-Lite：三套件训练效率

先看 harness 本身对基座模型的影响：不做任何训练，Qwen3.8-27B 直接预测位姿的成功率为 1.9%，使用感知 harness 后为 10.8%；Object 从 1.8% 到 11.8%，Goal 从 2.8% 到 14.4%。这说明显式几何协议本身提供了强归纳偏置，但真正学会使用它仍需 RL。

| 模型/阶段 | 协议 | 算力（等效 H100 GPU-hours） | Spatial | Object | Goal | Overall |
|---|---|---:|---:|---:|---:|---:|
| Qwen3.8-27B Base | Black-box | 0 | 1.2 | 1.8 | 2.8 | 1.9 |
| Qwen3.8-27B Base | Harness | 0 | 6.2 | 11.8 | 14.4 | 10.8 |
| PEAR LIBERO-only（复现） | Black-box | 4k+ | 39.2 | 30.0 | 32.4 | 33.9 |
| PEAR LIBERO-only†（step 148，同三套件） | Black-box | 13k+ | 79.6 | 87.8 | 53.4 | 73.6 |
| PEAR LIBERO-only（最终，四套件） | Black-box | 20k+ | 85.8 | 97.0 | 61.4 | 81.4 |
| PEAR LIBERO-only（最终） | Harness | 20k+ | 7.4 | 38.4 | 18.0 | 21.3 |
| Robota-PD-Lite Stage 1 Teacher | Harness + GT | ~0.6k | 73.4 | 85.8 | 56.8 | 72.0 |
| Robota-PD-Lite Stage 1 Student | Harness | ~2k | 49.6 | 48.8 | 40.6 | 46.3 |
| Robota-PD-Lite Stage 2 | Harness | 4k+ | 72.8 | 81.4 | 64.0 | **72.7** |

关键结论有三点：

1. **效率优势明确**：Robota-PD-Lite 用 4k+ GPU-hours 达到 72.7%，与官方 PEAR 同三套件权重 73.6%（13k+）基本持平，算力少 2.7×以上；最终 PEAR 用 20k+ 达到 81.4%，算力超过 4×。
2. **Stage 1 学生已超过同算力复现 PEAR**：Stage 1 学生 46.3%，高于同总算力下复现 PEAR 的最终 33.9%；Stage 2 后训练成功率升至 70.6%，复现 PEAR 停在 35.1%。
3. **harness 必须学，不能即插即用**：PEAR 最终模型若被迫走 harness，成功率从 81.4% 掉到 21.3%。这意味着直接输出位姿的策略与工具调用式感知协议之间存在协议鸿沟，harness 的收益来自训练期适配，而不是推理期外挂。

### 3.3 四套件、鲁棒性与真实图像 3D 感知

| 模型 | 协议 | 算力 | Spatial | Object | Goal | Long | Overall |
|---|---|---:|---:|---:|---:|---:|---:|
| PEAR LIBERO-only†（三套件训练） | Black-box | 13k+ | 79.6 | 87.8 | 53.4 | 38.6 | 64.9 |
| Robota-PD-Lite（三套件训练） | Harness | 4k+ | 72.8 | 81.4 | 64.0 | 33.4 | 62.9 |
| PEAR LIBERO-only（四套件训练） | Black-box | 20k+ | 85.8 | 97.0 | 61.4 | 53.2 | **74.4** |
| Robota-PD-Lite（四套件训练） | Harness | 6k+ | 77.0 | 91.0 | 69.0 | 48.0 | **71.3** |

扩展到 LIBERO-Long 后，Robota-PD-Lite 用 6k+ GPU-hours 达到 71.3%，比 PEAR 的 74.4%（20k+）低 3.1 个百分点，算力少 3×以上；但在 Goal 上领先（69.0% vs 61.4%），Spatial、Object、Long 落后。

扰动鲁棒性方面，四套件 Robota-PD-Lite 与 PEAR 最终模型在 LIBERO-Plus 上为 61.3% vs 62.2%，在 LIBERO-Pro 上为 61.7% vs 62.1%，总体接近。由于 Robota-PD-Lite 的无扰动起点更低（71.3% vs 74.4%），其扰动掉分反而更少：LIBERO-Plus 掉 10.0 分 vs 12.2 分，LIBERO-Pro 掉 9.6 分 vs 12.3 分。分维度看，Robota-PD-Lite 在 LIBERO-Pro 的 Task 上领先（62.0% vs 57.4%），Position 基本持平（58.4% vs 57.5%），Semantic 与 Object 落后；在 LIBERO-Plus 上最突出的是 Initial State：61.7% vs 37.9%，这与 harness 从当前臂位通过 IK 规划运动的设计一致。最弱项是 Noise：46.0% vs 60.0%，论文认为噪声会让 VLM 预测的 2D 点先变不准，再经三角化放大。

真实图像 3D 感知方面，论文在 BOP YCB-Video 的 500 对已标定立体 RGB-D 图像上测试三套件 Robota-PD-Lite：平均 3D 定位误差为 2.85 cm，PEAR LIBERO-only 为 3.30 cm；论文称其也优于基座模型。需要区分：这是零样本多视图定位/深度估计评测，不是真实机器人闭环操作评测。

通用能力方面，论文在 AIME 2026、GPQA Diamond、IFBench、LiveCodeBench v6、RealWorldQA、ERQA、MMMU、MMMU-Pro 等基准上评估，并报告 Robota-PD-Lite 保持基座模型通用能力。所给材料未展开表 4 的具体分数，因此本文不引用未给出的数值。

## 四、局限性与工程启示：路线务实，但别把“省算力”误读成“全面超越”

### 4.1 实验条件边界与适用场景

- **仿真训练、仿真主评测**：Robota-PD-Lite 的训练全部在仿真中完成，LIBERO 与 RoboDojo 也是仿真/基准评测；真实世界只验证了 BOP YCB-Video 上的零样本 3D 感知，不是真实闭环抓取。真实机器人上的延迟、标定误差、IK 失败和接触动力学仍是另一道关。
- **教师特权依赖仿真真值或高推理档位**：Lite 的教师需要仿真器 ground truth；Fast 的教师需要 xhigh effort。若没有可靠仿真真值，或高 effort 教师本身成功率不高，特权蒸馏的上限会受限。Stage 1 教师仍消耗约 0.6k GPU-hours，并非零成本。
- **冻结教师不是绝对天花板，但 Boost 有条件**：beyond-teacher Boost 只在学生成功、教师全失败且教师组完整完成时触发。若教师 rollout 常超时，或教师组不完整，Boost 可能不生效；\(\beta,a_{\text{floor}},\lambda\) 等超参也影响稳定性。
- **harness 有强假设**：需要已标定双视角、相机内外参、平面高度、IK 可行性。LIBERO-Plus 中 Noise 维度明显落后，说明 2D 预测误差会经几何链路放大；PEAR 走 harness 从 81.4% 掉到 21.3%，也说明协议切换不是零成本。
- **绝对性能并非全面领先**：四套件 71.3% 仍低于 PEAR 74.4%；Spatial、Object、Long 落后，Noise 维度也落后。它的优势主要在训练算力、Goal、Initial State 鲁棒性和真实图像 3D 定位。
- **比较口径需谨慎**：PEAR 论文报告 low-effort 21.9%，本文自评 13.3%；复现 PEAR 4k+ 为 33.9%，官方同三套件 13k+ 为 73.6%。这些差异提示算力、训练步数、评测协议和实现细节都会显著影响结论，跨表比较要看清权重与协议。

### 4.2 值得工程团队借鉴的设计

第一，**把特权信息放在奖励里，而不是输入里**。Robota-PD 的学生部署时不接触 ground truth 或高推理档位，教师只通过 Trajectory reward 和优势 Boost 影响学生。这对任何“训练期有仿真真值、部署期只有传感器”的机器人学习团队都适用：特权信息最适合做稠密评估器，而不是做学生输入或 token 监督。

第二，**用物体效果而非机械臂轨迹做稠密奖励**。Trajectory reward 对齐活跃物体的 3D 运动、目标进度和夹爪接近度，比逐帧动作模仿更接近任务语义，也更能容忍不同运动方式。对长程操作任务，这种“结果对齐 + 早期 reach 信号”的组合值得借鉴。

第三，**优势塑形要和 group normalization 的压缩效应一起设计**。beyond-teacher Boost 不改奖励、只改优势下限与放大系数，避免学生越成功、超越教师的梯度反而越弱。工程上若使用 GRPO/DAPO 类组归一化算法，应检查“稀有成功”是否被组统计量稀释。

第四，**压缩推理要用死区 + 成功门控，而不是简单惩罚长度**。CoT reward 在 \(L_0\) 以下不罚，给必要推理留空间；超过 \(L_{\text{cap}}\) 饱和；成功奖励只给有效成功 rollout，并用 \(\lambda_{\text{pen}}+\lambda_{\text{traj}}<1\) 保证成功优先于简短。这比“越短越好”的线性惩罚稳健得多。

第五，**显式几何 harness 是强归纳偏置，但要端到端学协议**。Lite 的 harness 不含视觉模型，只做确定性的三角化、平面框拟合和 IK 检查，却让基座模型零样本从 1.9% 提到 10.8%；但 PEAR 直接套 harness 会崩到 21.3%，说明协议必须通过 RL 学会。团队若引入工具式感知接口，应把“接口调用”纳入训练分布，而不是部署时临时替换。

### 4.3 独立判断

Robota-PD 最值得肯定的不是某个单点技巧，而是把“特权蒸馏”重新定义为**纯 RL 中的在线奖励塑形问题**：教师不提供 token，不提供 logits，只提供同初始状态下的结果参考和优势修正。这让方法在概念上干净，也解释了为什么它能同时服务“压缩推理”和“加速训练”两个目标。

但它不是全面替代 PEAR 的结论。Robota-PD-Lite 在训练算力上确实有 2.7–3× 级优势，三套件基本追平同三套件 PEAR，四套件仍落后约 3 个百分点；Robota-PD-Fast 把低努力成功率大幅拉高，但绝对成功率 46.3% 仍不算高，零样本 RoboDojo 29.3% 也说明跨具身泛化仍有很大空间。更准确的定位是：**它提供了一条以仿真真值和高 effort 教师为“训练期特权”、以奖励塑形换取推理与训练效率的务实路线；是否能在真实闭环和更强教师条件下成立，是下一步最关键的验证。**
