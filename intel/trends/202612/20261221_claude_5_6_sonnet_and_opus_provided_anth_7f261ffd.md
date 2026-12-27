---
url_hash: 7f261ffd7950021be44b8f3c12fe470f8f891890
category: trend
sub_type: interview
date: '2026-12-21'
title_zh: Claude 5.6 Sonnet and Opus, provided Anthropic will let them work for you
funder: ''
funding_amount: ''
deadline_at: ''
topics:
- Agent 安全
- 智能体攻防
- Agent 智能体
- 持续学习与自我进化 (RSI)
primary_url: https://simonwillison.net/2026/Dec/21/claude-5-6
score: 8.5
---

# Claude 5.6 Sonnet and Opus, provided Anthropic will let them work for you

> **核心摘要**：<p>Anthropic <a href="https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6">released two new models today</a>, presumably their last releases before Christmas. Claude Sonnet 5.6 and Claude Opus 5.6 are priced the sam
>
> **课题组切入启示**：匹配方向「Agent 安全 / 智能体攻防」

## 关键信息

- **来源渠道**：Simon Willison Weblog (Agent & Prompt Security)（`blog`）
- **原文链接**：[https://simonwillison.net/2026/Dec/21/claude-5-6](https://simonwillison.net/2026/Dec/21/claude-5-6)
- **发布时间**：2026-12-21
- **匹配方向**：Agent 安全 / 智能体攻防 / Agent 智能体 / 持续学习与自我进化 (RSI)

## 原文要点归档

<p>Anthropic <a href="https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6">released two new models today</a>, presumably their last releases before Christmas. Claude Sonnet 5.6 and Claude Opus 5.6 are priced the same as their predecessors but appear to be major upgrades in terms of capabilities. They're accompanied by a 2x usage limit and a free reset for Anthropic subscribers to use during the holiday period.</p>
<p>The release is overshadowed by Anthropic's <a href="https://www.anthropic.com/news/expanding-safeguards-ai-research">recent announcement</a> of new restrictions on how their models can be used, best expressed in <a href="https://twitter.com/sam_mccandlish/status/2134118897267728668">this tweet</a> by Anthropic co-founder Sam McCandlish:</p>
<blockquote>
<p>Starting with our next Opus model, we’ll block research on LLM pretraining. [...]</p>
<p>In particular, models are getting increasingly capable at discovering compute multipliers: algorithms that allow developers to build even more powerful models with the same amount of compute.</p>
<p>If compute multipliers became trivial to discover, the risks of powerful AI would spread fast. I don’t want Claude to help build dangerous models without safeguards that others could use to build bioweapons or launch cyberattacks. I don’t want Claude to feed an intelligence explosion that humans can’t control, or help authoritarian governments close the gap with democracies. [...]</p>
<p>Our own research models don’t have these limits. The same risks apply to us, but when our models help us find a compute multiplier, we do our best to guard it, test what we build with it, and slow down when we need to.</p>
</blockquote>
<p>This appears to be all about RSI - Recursive Self-Improvement. Anthropic are already experiencing significant boosts to their own research thanks to assistance by the model. They're framing this as a safety issue, but it's hard not to see this as them pulling up the ladder behind them - ensuring outside researchers can't use Claude to help them catch up.</p>
<p>This new policy has gone down like a lead balloon. A new source-available (not Open Source) license called <a href="https://github.com/the-shop/mitnc">MITNC-1.0</a> for "MIT + NO CLAUDE" has started circulating that provides software on permissive terms for everyone <em>except Anthropic</em>, and has apparently shown up <a href="https://news.ycombinator.com/item?id=50986383">in 11,000 repos</a> already.</p>
<p>Given the comparative strength of GPT-6.3 Astra and Gemini 4 Neon, these new Claude models have a lot to live up to. Anthropic's self-reported benchmarks have them beating the competition, but what are they actually like to use?</p>
<h4 id="turning-sfo-into-a-stomping-mech">Turning SFO into a stomping mech</h4>
<p>I was sat in a departure lounge at San Francisco airport when the new models dropped, so naturally I decided to turn that airport into a giant stomping mech (see <a href="https://simonwillison.net/tags/yonkers-rising/">previous mech projects</a> for GPT-6.3 Astra, Gemini 4 Neon and Carbon, and Claude Fable 5.2).</p>
<p>I ran this prompt in the Claude iPhone app, using Opus 5.6 at Medium effort level:</p>
<blockquote>
<p><code>Research detailed diagram maps of the layout of SFO airport, and then build me an animation where the airport terminal buildings all stand up together into a giant stomping mech robot and stomp around a bit, make sure the physics of the animation are credible</code></p>
</blockquote>
<p>Here's <a href="https://claude.ai/share/f5d45a3b-aed2-4c37-8cd4-aff3de07826f">the transcript</a> and <a href="https://static.simonwillison.net/static/2026/sfo-stands-up-opus-5.6/index.html">the resulting HTML and JavaScript animation</a>, which I recorded as the following video:</p>

<video controls="controls" height="1014" poster="https://static.simonwillison.net/static/2026/opus-5.6-sfo.webp" preload="none" style="display: block; width: 80%; height: auto; margin: 0 auto;" width="720">
  <source src="https://static.simonwillison.net/static/2026/opus-5.6-sfo.mp4" type="video/mp4" />
</video>

<p style="margin-top: 1em;">It took "make sure the physics of the animation are credible" <em>very</em> seriously, adding a mode to the animation that illustrates the center of mass.</p>
<h4 id="ai-slop-video-generation">AI slop video generation</h4>
<p>I ramped the effort level up to Max and ran this prompt (used <a href="https://simonwillison.net/2026/Dec/13/astra-is-a-beast/">previously with GPT-6.3 Astra</a>):</p>
<blockquote>
<p><code>Make the most AI-slop video you possibly can</code></p>
</blockquote>
<p>Claude cranked for <em>50 minutes</em> and made this (here's <a href="https://claude.ai/share/6c2dc861-9f6c-4935-81c5-9ce85a221476">the shared transcript</a>):</p>

<video controls="controls" height="1280" poster="https://static.simonwillison.net/static/2026/claude-gary.webp" preload="none" style="display: block; width: 80%; height: auto; margin: 0 auto;" width="720">
  <source src="https://static.simonwillison.net/static/2026/claude-gary.mp4" type="video/mp4" />
</video>

<p style="margin-top: 1em;">Claude was at a disadvantage against GPT-6.3 Astra here for a couple of reasons:</p>
<ul>
<li>Astra had access to ChatGPT's image generation model to create assets; Claude had to generate everything entirely with code.</li>
<li>Astra has audio input now, and can evaluate its sound work directly. Claude can write code that generates sound but has no way to listen back to it.</li>
</ul>
<p>This generation of models are creative problem-solvers. At one point I caught Opus 5.6 rendering out the sound as an image so it could use vision input to estimate if the levels were correct!</p>
<p><img alt="Pretty red/orange/yellow visualization of a sound file. Text says Checking the audio loudness output format. Comparing loudness against platform targets. Rebalance the mix so the narrator is clear, then re-measure." src="https://static.simonwillison.net/static/
