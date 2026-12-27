from __future__ import annotations

from pathlib import Path
import re
from typing import Any
import yaml

from pipeline.intel.models import EnrichedIntelItem


def _slug(text: str, fallback: str) -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return ascii_part[:40] if len(ascii_part) >= 4 else fallback


def _category_subdir(category: str) -> str:
    if category in {"grant", "talent"}:
        return "grants"
    if category in {"demand", "policy"}:
        return "demands"
    return "trends"


def _strip_fence(text: str) -> str:
    s = text.strip()
    m = re.match(r"^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$", s)
    return m.group(1).strip() if m else s


def _render_fallback_markdown(item: EnrichedIntelItem) -> str:
    meta_lines = [
        f"- **来源渠道**：{item.source_name}（`{item.channel}`）",
        f"- **原文链接**：[{item.primary_url}]({item.primary_url})",
        f"- **发布时间**：{item.published_at[:10]}",
    ]
    if item.funder:
        meta_lines.append(f"- **资助/发榜方**：{item.funder}")
    if item.funding_amount:
        meta_lines.append(f"- **经费/奖励**：{item.funding_amount}")
    if item.deadline_at:
        meta_lines.append(f"- **截止日期**：{item.deadline_at}")
    if item.eligibility:
        meta_lines.append(f"- **申报要求**：{item.eligibility}")
    if item.topics:
        meta_lines.append(f"- **匹配方向**：{' / '.join(item.topics)}")

    body_excerpt = item.raw_content.strip()[:6000] or item.summary_zh
    return (
        f"# {item.title_zh}\n\n"
        f"> **核心摘要**：{item.summary_zh}\n>\n"
        f"> **课题组切入启示**：{item.takeaway_zh or '建议结合近期相关论文方向评估立项契合度。'}\n\n"
        f"## 关键信息\n\n" + "\n".join(meta_lines) + "\n\n"
        f"## 原文要点归档\n\n{body_excerpt}\n"
    )


def archive_high_value_items(
    items: list[EnrichedIntelItem],
    intel_dir: Path,
    llm_client: Any = None,
    writer_model: str = "gpt-4o",
    grant_min_score: float = 7.0,
    trend_min_score: float = 8.0,
    max_retries: int = 2,
) -> list[Path]:
    """Archive full Markdown guides/reports under intel/{grants,demands,trends}/YYYYMM/ using WRITER_MODEL."""
    written: list[Path] = []
    for item in items:
        if item.dropped_only or item.merge_into_item_id or item.category == "deadline":
            continue
        should_archive = (
            (item.category in {"grant", "talent", "demand", "policy"} and item.score >= grant_min_score)
            or (item.category == "trend" and item.score >= trend_min_score and len(item.raw_content) >= 400)
        )
        if not should_archive:
            continue

        subdir = _category_subdir(item.category)
        day_str = (item.published_at or "2026-12-27")[:10]
        ym = day_str.replace("-", "")[:6]
        stem = f"{day_str.replace('-', '')}_{_slug(item.title_raw, 'intel')}_{item.url_hash[:8]}"
        rel_path = f"{subdir}/{ym}/{stem}.md"
        dest = intel_dir / rel_path

        body = ""
        if llm_client is not None and len(item.raw_content.strip()) >= 120:
            prompt = (
                "你是服务国内高校 AI 科研团队的资深战略与基金申报顾问。\n"
                "请基于下面公开材料，写一篇结构清晰的中文深度拆解归档（直接输出纯 Markdown，不要 YAML frontmatter，不要编造原文未提及的金额或日期）。\n"
                "结构要求：\n"
                f"1. 一级标题 `# {item.title_zh}`\n"
                "2. `> **核心摘要**：...` 引用块\n"
                "3. `## 关键要素`（资助/发榜方、经费、截止日期、资格条件、原文链接）\n"
                "4. `## 重点方向与技术拆解`（拆清核心考核指标或研究风向）\n"
                "5. `## 对课题组的立项与研究启示`（给出具体可落地的切入点与注意事项）\n\n"
                f"原文链接：{item.primary_url}\n"
                f"资助/发榜方：{item.funder or item.author_or_org}\n"
                f"经费：{item.funding_amount or '见原文'} | 截止：{item.deadline_at or '见原文'}\n"
                f"公开原文内容：\n{item.raw_content[:14000]}"
            )
            for _ in range(max_retries + 1):
                try:
                    resp = llm_client.chat.completions.create(
                        model=writer_model,
                        messages=[{"role": "user", "content": prompt}],
                        temperature=0.3,
                    )
                    candidate = _strip_fence(resp.choices[0].message.content or "")
                    if len(candidate) >= 120:
                        body = candidate
                        break
                except Exception:
                    continue

        if not body:
            body = _render_fallback_markdown(item)

        frontmatter = {
            "url_hash": item.url_hash,
            "category": item.category,
            "sub_type": item.sub_type,
            "date": day_str,
            "title_zh": item.title_zh,
            "funder": item.funder or "",
            "funding_amount": item.funding_amount or "",
            "deadline_at": item.deadline_at or "",
            "topics": item.topics,
            "primary_url": item.primary_url,
            "score": round(item.score, 2),
        }
        fm_yaml = yaml.safe_dump(frontmatter, allow_unicode=True, sort_keys=False).strip()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(f"---\n{fm_yaml}\n---\n\n{body.rstrip()}\n", encoding="utf-8")
        item.archive_md_path = rel_path
        written.append(dest)

    return written
