from __future__ import annotations

import re
from typing import Any
import yaml

from pipeline.models import (
    CandidatePaper,
    ExtractedPaper,
    PublishedPaper,
    build_site_url,
    format_paper_highlights,
    make_article_stem,
    make_paper_id,
    normalize_arxiv_id,
)

_FRONTMATTER_RE = re.compile(r"^---\s*\n([\s\S]*?)\n---\s*\n?", re.MULTILINE)


def parse_article_frontmatter(md_text: str) -> tuple[dict[str, Any], str]:
    match = _FRONTMATTER_RE.match(md_text)
    if not match:
        return {}, md_text
    meta = yaml.safe_load(match.group(1)) or {}
    body = md_text[match.end() :].lstrip("\n")
    return meta, body


def _strip_outer_code_fence(text: str) -> str:
    stripped = text.strip()
    match = re.match(r"^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$", stripped)
    return match.group(1).strip() if match else stripped


def _extract_h1_title(body: str, fallback: str) -> str:
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return fallback


def _extract_summary_short(body: str, fallback: str) -> str:
    for line in body.splitlines():
        s = line.strip()
        if s.startswith(">") and "核心摘要" in s:
            cleaned = re.sub(r"^>\s*\*\*核心摘要\*\*[：:]\s*", "", s).strip()
            if cleaned:
                return cleaned[:160]
    return fallback[:160]


def write_paper_analysis(
    paper: CandidatePaper,
    extracted: ExtractedPaper,
    published_date: str,
    site_base_url: str,
    llm_client: Any,
    writer_model: str,
    source_type: str = "auto",
    submitted_by: str = "",
    max_retries: int = 2,
) -> tuple[str, PublishedPaper]:
    """Generate structured Chinese deep-analysis Markdown with YAML frontmatter."""
    arxiv_id = normalize_arxiv_id(paper.arxiv_id)
    paper_id = make_paper_id(published_date, arxiv_id)
    topic = paper.primary_topic or "其他"
    arxiv_url = f"https://arxiv.org/abs/{arxiv_id}"
    stem = make_article_stem(published_date, paper.title, arxiv_id)
    ym = published_date.replace("-", "")[:6]
    rel_path = f"{ym}/{stem}.md"
    site_url = build_site_url(site_base_url, published_date, stem)

    figures_hint = (
        "\n".join(f"- URL: {f.url} | 原图注: {f.caption}" for f in extracted.figures)
        if extracted.figures
        else "无原生配图 URL（请勿编造图片链接）"
    )

    highlights = format_paper_highlights(paper.matched_authors, paper.matched_affiliations)
    highlight_hint = f"\n- 特别标注: {highlights}" if highlights else ""

    prompt = f"""你是顶级 AI 论文深度专栏作者（风格参考 shibing624/ai-paper-analysis：准确、克制、深入浅出、敢给判断，绝不编造数字）。
请基于下面提供的论文全文，撰写一篇中文深度解读文章，直接输出纯 Markdown（不要加 YAML frontmatter，不要包在代码块里）。

必须严格包含以下结构：
1. 一级标题 `# <有信息量的中文标题>`
2. 核心摘要引用块：`> **核心摘要**：用 2~3 句话概括核心痛点、方法本质、最关键量化结果与你的一句独立判断。`
3. `## 论文信息` 列表：包含标题、作者、机构、提交日期、论文链接（{arxiv_url}）、代码/项目链接（如有）、研究方向（{topic}）；若下方提供了「特别标注」，请在列表中单独一行展示。
4. 分节深度拆解（建议 4~5 节）：
   - 一、核心问题与动机（讲清旧方法的结构性软肋）
   - 二、核心方法拆解（讲透机制与关键公式，使用标准 `$...$` / `$$...$$` LaTeX）
   - 三、关键实验与对比（用 Markdown 表格整理论文中的核心量化结果与消融发现）
   - 四、局限性与工程启示（指出实验条件边界、适用场景与值得团队借鉴之处）
5. 如提供了原生配图 URL，请在最贴合的章节插入 1~3 张图片（`![图注](URL)`）并用中文解释图中关键信息；严禁编造未提供的 URL。

=== 论文元信息 ===
- 英文标题: {paper.title}
- 作者: {", ".join(paper.authors[:12])}
- 机构: {extracted.affiliations or "见论文原文"}
- 发布日期: {paper.published or published_date}
- 论文链接: {arxiv_url}
- 代码/主页: {paper.github_url or extracted.project_url or "未注明"}
- 关注方向: {topic}{highlight_hint}

=== 可用原生配图 ===
{figures_hint}

=== 论文正文（来源: {extracted.source_format}） ===
{extracted.full_text[:36000]}
"""

    last_err: Exception | None = None
    body = ""
    for _ in range(max_retries + 1):
        try:
            resp = llm_client.chat.completions.create(
                model=writer_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
            )
            raw = resp.choices[0].message.content or ""
            body = _strip_outer_code_fence(raw)
            if not body.startswith("# ") or "## 论文信息" not in body:
                raise ValueError("LLM output missing required H1 title or '## 论文信息' section")
            break
        except Exception as err:
            last_err = err
    else:
        raise RuntimeError(f"Failed to generate analysis for {arxiv_id}: {last_err}")

    title_zh = _extract_h1_title(body, paper.title)
    summary_short = _extract_summary_short(body, paper.reason_zh or paper.abstract)

    frontmatter = {
        "paper_id": paper_id,
        "arxiv_id": arxiv_id,
        "title": paper.title,
        "title_zh": title_zh,
        "topic": topic,
        "date": published_date,
        "source_type": source_type,
        "submitted_by": submitted_by,
        "summary_short": summary_short,
    }
    if paper.matched_authors:
        frontmatter["matched_authors"] = paper.matched_authors
    if paper.matched_affiliations:
        frontmatter["matched_affiliations"] = paper.matched_affiliations
    if highlights:
        frontmatter["highlights"] = highlights
    fm_yaml = yaml.safe_dump(frontmatter, allow_unicode=True, sort_keys=False).strip()
    full_md = f"---\n{fm_yaml}\n---\n\n{body}\n"

    published = PublishedPaper(
        paper_id=paper_id,
        arxiv_id=arxiv_id,
        title=paper.title,
        title_zh=title_zh,
        topic=topic,
        published_date=published_date,
        site_url=site_url,
        arxiv_url=arxiv_url,
        summary_short=summary_short,
        source_type=source_type,
        submitted_by=submitted_by,
        rel_path=rel_path,
        highlights=highlights,
        matched_authors=list(paper.matched_authors),
        matched_affiliations=list(paper.matched_affiliations),
    )
    return full_md, published
