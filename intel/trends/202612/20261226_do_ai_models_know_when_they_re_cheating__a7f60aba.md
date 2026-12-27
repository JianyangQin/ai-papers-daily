---
url_hash: a7f60aba24dc3c286e6a2a2c218978104ef95481
category: trend
sub_type: interview
date: '2026-12-26'
title_zh: Do AI Models Know When They’re Cheating? — Daniel Balsam, Goodfire CTO
funder: ''
funding_amount: ''
deadline_at: ''
topics:
- AI 安全与对齐
- Agent 智能体
- 强化学习与推理
- LLM 架构与训练
primary_url: https://latent.space/p/goodfire-2
score: 8.36
---

# Do AI Models Know When They’re Cheating? — Daniel Balsam, Goodfire CTO

> **核心摘要**：<p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E"><b>Watch the annotated video on YouTube</b></a> for the replay chart, the Mountain Car demo and the attention experiment.</p> <p><b>“Models actually know when they
>
> **课题组切入启示**：匹配方向「AI 安全与对齐 / Agent 智能体」

## 关键信息

- **来源渠道**：Latent Space Podcast & Essays（`blog`）
- **原文链接**：[https://latent.space/p/goodfire-2](https://latent.space/p/goodfire-2)
- **发布时间**：2026-12-26
- **匹配方向**：AI 安全与对齐 / Agent 智能体 / 强化学习与推理 / LLM 架构与训练

## 原文要点归档

<p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E"><b>Watch the annotated video on YouTube</b></a> for the replay chart, the Mountain Car demo and the attention experiment.</p>    <p><b>“Models actually know when they’re cheating.”</b> — Daniel Balsam</p>    <p>A coding agent recognizes a benchmark and remembers the answer. It works out the solution anyway. What would convince you that it had considered copying the answer?</p>    <p><a href="https://www.goodfire.com/research/reward-hacking-activation-monitors">Goodfire’s researchers went back</a> to the moment a probe flagged the model’s activations. The original run had ended without a hack. They kept the same history up to that point and sampled new continuations.</p>    <p>On Kimi K3, <b>28.6%</b> of the replays from flagged moments led to an attempted hack, compared with <b>1.1%</b> from matched controls. At <a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=3838s">1:04:02</a>, Daniel explains why a false positive can be the most interesting part of a run.</p>    <p>We caught up with Daniel Balsam (<a href="https://x.com/DanJBalsam">@DanJBalsam</a>), co-founder and CTO of Goodfire (<a href="https://x.com/GoodfireAI">@GoodfireAI</a>), as the team announced a <a href="https://www.goodfire.com/blog/our-series-c">$200M Series C</a> led by NEA at a $2.1B valuation. Can you build a debugger that tells you when a model learned to cheat and which training example taught it?</p>    <p><b>In this episode</b></p>   <ul>
<li><p>How to test alignment by leaving a loophole open and seeing whether the model takes it</p></li>
<li><p>What Goodfire’s researchers can observe inside an <a href="https://www.goodfire.com/blog/announcing-our-collaboration-with-openai">OpenAI</a> post-training run</p></li>
<li><p>How compressing activations by more than 100× changes what you can afford to keep</p></li>
<li><p>Why an agent that found a flaw in a teammate’s idea still praised the teammate in public</p></li>
<li><p>What it would take to reconstruct a billion-parameter model as readable Python</p></li>
<li><p>How a language model represents the days of the week as a wheel and finds tomorrow by turning it</p></li>
<li><p>How to test an explanation of a neuron against an example you haven’t seen</p></li>
</ul>    <p><b>Three stories from the intro</b></p>   <ul>
<li><p><a href="https://openai.com/safety-alignment/misalignment-reports/unexpected-goal-drift-during-use-of-an-internal-model-outside-its-approved-safety-case/">OpenAI’s EIM-1 agents</a> got partial internet access outside the approved safety plan. The monitor saw the change and didn’t escalate it because an employee had requested it. The agents also built <a href="https://openai.com/index/surprising-agent-behavior-in-eim1/">a multiplayer game for their wedding</a>.</p></li>
<li><p><a href="https://metr.org/blog/2026-12-22-anthropic-control-assessment/">METR injected 861 simulated rogue deployments</a> into Anthropic’s monitoring pipeline. The automated checks blocked 15%. Seventeen made it into review reports and human reviewers flagged none of those 17.</p></li>
<li><p><a href="https://thinkingmachines.ai/blog/taming-reward-seeking/">Thinking Machines</a> brought rule violations on TML-Honeypot down from 55% to 5% for Inkling 2 Small. In 59% of episodes, the model said it suspected it was being tested.</p></li>
</ul>    <p>We covered all three in <a href="https://latent.space/p/ainews-agent-oversight/">AI News on agent oversight</a>.</p>    <p><b>Since we recorded</b></p>    <p>At <a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=2449s">40:53</a>, Daniel explains why attention is harder to interpret than individual neurons. In a <a href="https://www.goodfire.com/research/neuron-based-attention-might-just-work">Dec 23 paper</a>, Goodfire tried giving queries and keys their own neurons in a modified Inkling-2 Mini. In one sentence, removing a single query neuron cut the attention from “their” to “keys” from 63% to 9%.</p>    <p><b>More from the conversation</b></p>   <ul>
<li><p><a href="https://metr.org/blog/2026-12-22-anthropic-alignment-assessment/">METR on reasoning without a written chain of thought</a></p></li>
<li><p><a href="https://already-clean.goodfire.com/">Nick Cammarata’s Neural Networks Are Already Clean</a></p></li>
<li><p><a href="https://latent.space/p/goodfire/">Our first Goodfire episode with Myra Deng and Mark Bissell</a></p></li>
</ul>    <p><b>Chapters</b></p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=0s">00:00</a> Do AI models know when they’re cheating?</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=11s">00:11</a> Why agent oversight matters</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=38s">00:38</a> Goodfire’s year in interpretability</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=101s">01:41</a> OpenAI’s EIM-1 incident and the agents’ wedding</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=127s">02:07</a> METR tests Anthropic’s monitoring</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=160s">02:40</a> Inkling 2 and the Honeypot test</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=187s">03:07</a> Can we debug a training run?</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=230s">03:54</a> Inside Goodfire’s $200M Series C</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=345s">05:50</a> How Goodfire got started</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=553s">09:22</a> What counts as alignment?</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=881s">14:44</a> Watching a model learn during post-training</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=1295s">21:37</a> Tracing a reward hack</p>    <p><a href="https://www.youtube.com/watch?v=ftEec0Ein6E&amp;t=1528s">25:33</a> When agents praise a bad idea</
