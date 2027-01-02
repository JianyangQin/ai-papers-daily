from __future__ import annotations

import json
import re
from typing import Any

from pipeline.cyber.models import CyberTopic, GeneratedLessonContent

_CODE_FENCE_RE = re.compile(r"```[\s\S]*?```")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_MD_SYMBOLS_RE = re.compile(r"[#*_~>|]+")


def sanitize_spoken_script(text: str) -> str:
    """Clean residual Markdown/code symbols so TTS reads smoothly without awkward punctuation."""
    s = _CODE_FENCE_RE.sub("", text or "")
    s = _MD_LINK_RE.sub(r"\1", s)
    s = _INLINE_CODE_RE.sub(r"\1", s)
    s = _MD_SYMBOLS_RE.sub("", s)
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in s.splitlines()]
    cleaned = "\n".join(ln for ln in lines if ln)
    return cleaned.strip()


def _extract_json_object(raw: str) -> dict[str, Any] | None:
    s = (raw or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    start, end = s.find("{"), s.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(s[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _fallback_lesson(topic: CyberTopic) -> GeneratedLessonContent:
    objs = "\n".join(f"- {o}" for o in topic.objectives) or "- 掌握本讲核心安全概念与攻防思路"
    summary = f"第 {topic.lesson_no} 讲带你系统掌握「{topic.title}」，从底层原理、真实攻防案例到工程防御要点，构建扎实的安全直觉。"
    article = (
        f"## 🎯 本讲学习目标\n\n{objs}\n\n"
        f"## 🧠 核心原理解析\n\n本讲围绕 **{topic.title}** 展开，属于「{topic.stage_label} · {topic.module}」的核心底座知识。"
        "安全设计的核心在于明确信任边界、最小化攻击面，并将防御策略前移到架构层。\n\n"
        "## 🛡️ 工程防御要点\n\n- 明确信任边界，默认拒绝不可信输入；\n- 采用纵深防御与最小权限原则；\n- 保留可审计日志，确保异常可快速发现与回滚。\n"
    )
    spoken = (
        f"欢迎来到网安课堂第 {topic.lesson_no} 讲，今天我们一起聊聊：{topic.title}。"
        f"这节课属于{topic.stage_label}的{topic.module}模块。"
        f"{summary}"
        "在网络安全里，理解一个机制最有效的方法，就是先问三个问题：它保护什么资产、攻击者会从哪里找裂缝、以及工程上怎么从根源堵住。"
        "今天的复习要点就到这里，祝你学习愉快，我们下一讲见。"
    )
    return GeneratedLessonContent(
        summary_zh=summary,
        article_markdown=article,
        spoken_script=sanitize_spoken_script(spoken),
        key_terms=[topic.module],
    )


def generate_lesson_content(
    topic: CyberTopic,
    llm_client: Any,
    writer_model: str = "deepseek-chat",
) -> GeneratedLessonContent:
    """Generate both structured Markdown study notes AND a 5-7 min audio-first spoken lecture script."""
    if llm_client is None:
        return _fallback_lesson(topic)

    objectives_str = "；".join(topic.objectives) if topic.objectives else "系统掌握核心原理与攻防实践"
    prompt = (
        "你是深受计算机研究者与工程师喜爱的「网安课堂」金牌主讲人（风格类似得到/极客时间精品音频课：沉稳、条理极清晰、善用生活类比、既有深度又听得懂）。\n"
        f"请为第 {topic.lesson_no} 讲编写**双版本内容**：\n"
        f"- 课程阶段：{topic.stage_label} / {topic.module}\n"
        f"- 本讲标题：{topic.title}\n"
        f"- 学习目标：{objectives_str}\n\n"
        "请严格输出一个 JSON 对象，包含 4 个字段：\n"
        "1. `summary_zh`: 100~160 字白话导读，概括本讲核心收获；\n"
        "2. `key_terms`: 3~5 个简短核心术语标签（字符串数组）；\n"
        "3. `article_markdown`: 完整的中文图文讲义（不要写一级标题 `#`，直接从 `##` 开始），必须包含：\n"
        "   - `## 🎯 本讲核心目标`（3 条要点）\n"
        "   - `## 🧠 底层原理拆解`（通俗类比 + 严谨机制解释，可配简洁 ASCII/表格对比）\n"
        "   - `## 💥 真实历史攻防案例`（讲清一个真实发生过的攻击或经典 CVE 怎么得手的）\n"
        "   - `## 🛡️ 工程防御与最佳实践`（可落地的架构/代码/配置防线）\n"
        "   - `## 📝 随堂自测（3 题）`（每题用 `<details><summary>查看参考解析</summary>...</details>` 折叠答案）\n"
        "4. `spoken_script`: **专门给语音合成（TTS）朗读的纯口语讲稿（1400~1850 中文字符，按温和语速约 5.5~7 分钟）**：\n"
        "   - 开头用温和沉稳的问候引入：例如“欢迎回到网安课堂，我是你的主讲人。今天是第 X 讲，我们来聊……”\n"
        "   - **极其重要（纯听觉友好）**：绝不能出现任何 Markdown 符号（`#`、`*`、`` ` ``、`-`）、URL 链接、大段代码或嵌套括号；英文缩写首次出现时自然顺口解释（如“简称 C-I-A 三元组”）；用“第一、第二、最后”和简短停顿句引导听众，让通勤或闭眼睡前也能轻松听懂画面感；\n"
        "   - 结尾用 3 句话做 30 秒核心回顾，并以一句轻松温暖的道别收尾（适合睡前听课）。\n"
        "请只输出合法 JSON，不要附带任何额外说明文字。"
    )

    try:
        resp = llm_client.chat.completions.create(
            model=writer_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.4,
        )
        parsed = _extract_json_object(resp.choices[0].message.content or "")
        if parsed and parsed.get("article_markdown") and parsed.get("spoken_script"):
            spoken = sanitize_spoken_script(str(parsed["spoken_script"]))
            if len(spoken) >= 300:
                return GeneratedLessonContent(
                    summary_zh=str(parsed.get("summary_zh") or "").strip()[:300],
                    article_markdown=str(parsed["article_markdown"]).strip(),
                    spoken_script=spoken,
                    key_terms=[str(x).strip() for x in (parsed.get("key_terms") or []) if str(x).strip()][:6],
                )
    except Exception:
        pass

    return _fallback_lesson(topic)
