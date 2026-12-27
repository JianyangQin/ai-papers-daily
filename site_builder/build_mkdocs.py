from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import os
from pathlib import Path
import re
import shutil
from typing import Any
import yaml

from pipeline.writer import parse_article_frontmatter
from site_builder.build_intel import build_intel_sources

MONTH_DIR_RE = re.compile(r"^\d{6}$")
ASSETS_SRC_DIR = Path(__file__).resolve().parent / "assets"


def _topic_slug(name: str) -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    h = hashlib.sha1(name.encode("utf-8")).hexdigest()[:8]
    return f"{ascii_part[:24]}-{h}" if ascii_part else f"topic-{h}"


def _extract_summary_from_body(body: str) -> str:
    for line in body.splitlines():
        s = line.strip()
        if s.startswith(">") and ("核心摘要" in s or "摘要" in s):
            cleaned = re.sub(r"^>\s*\*\*[^*]+\*\*[：:]\s*", "", s).strip()
            if cleaned:
                return cleaned
    for line in body.splitlines():
        s = line.strip()
        if s and not s.startswith(("#", ">", "-", "*", "|", "!", "[")):
            return s[:220]
    return ""


def _scan_papers(papers_dir: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not papers_dir.exists():
        return records

    for month_dir in sorted(papers_dir.iterdir(), reverse=True):
        if not month_dir.is_dir() or not MONTH_DIR_RE.fullmatch(month_dir.name):
            continue
        for md_file in sorted(month_dir.glob("*.md"), reverse=True):
            raw = md_file.read_text(encoding="utf-8")
            meta, body = parse_article_frontmatter(raw)
            title_zh = str(meta.get("title_zh") or "").strip()
            if not title_zh:
                for line in body.splitlines():
                    if line.strip().startswith("# "):
                        title_zh = line.strip()[2:].strip()
                        break
            title_zh = title_zh or md_file.stem
            date_str = str(meta.get("date") or f"{month_dir.name[:4]}-{month_dir.name[4:]}-01")
            topic = str(meta.get("topic") or "其他")
            summary_short = str(meta.get("summary_short") or "").strip() or _extract_summary_from_body(body)
            highlights = str(meta.get("highlights") or "").strip()
            rel = f"{month_dir.name}/{md_file.name}"
            records.append(
                {
                    "month": month_dir.name,
                    "month_label": f"{month_dir.name[:4]}-{month_dir.name[4:]}",
                    "date": date_str,
                    "title_zh": title_zh,
                    "topic": topic,
                    "summary_short": summary_short,
                    "highlights": highlights,
                    "rel_path": rel,
                    "src_path": md_file,
                    "body": body,
                }
            )

    records.sort(key=lambda r: (r["date"], r["rel_path"]), reverse=True)
    return records


def _render_paper_card(rec: dict[str, Any], link_prefix: str = "../") -> str:
    href = f"{link_prefix}{rec['rel_path']}"
    title = rec["title_zh"].replace("[", "\\[").replace("]", "\\]")
    meta_parts = [f"📅 `{rec['date']}`", f"🏷️ `{rec['topic']}`"]
    if rec.get("highlights"):
        meta_parts.append(f"🌟 {rec['highlights']}")
    summary = rec["summary_short"] or "点击进入查看完整方法拆解、公式推导与实验对比分析。"
    return (
        f"### [{title}]({href})\n\n"
        f"{' · '.join(meta_parts)}\n\n"
        f"> {summary}\n\n"
        f"[阅读全文深度解读 →]({href})\n\n---\n"
    )


def _render_topic_hub_md(topic: str, items: list[dict[str, Any]]) -> str:
    lines = [
        f"# 🏷️ {topic}",
        "",
        f"> 本方向共收录 **{len(items)}** 篇中文深度解读，按发布日期倒序排列。先浏览核心摘要，点击标题进入全文深度拆解。",
        "",
    ]
    for rec in items:
        lines.append(_render_paper_card(rec, link_prefix="../"))
    return "\n".join(lines)


def _render_month_hub_md(month_label: str, items: list[dict[str, Any]]) -> str:
    lines = [
        f"# 📅 {month_label} 论文归档",
        "",
        f"> 本月共收录 **{len(items)}** 篇论文深度解读，按日期倒序展示标题与核心摘要。",
        "",
    ]
    by_day: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in items:
        by_day[rec["date"]].append(rec)
    for day in sorted(by_day.keys(), reverse=True):
        lines.append(f"## {day}（{len(by_day[day])} 篇）\n")
        for rec in by_day[day]:
            lines.append(_render_paper_card(rec, link_prefix="../"))
    return "\n".join(lines)


def _render_index_md(
    records: list[dict[str, Any]],
    by_topic: dict[str, list[dict[str, Any]]],
    topic_slugs: dict[str, str],
    site_name: str,
) -> str:
    lines = [
        f"# {site_name}",
        "",
        "> 每日自动追踪最新 AI 前沿论文，结合关注方向精选做中文深度解读。点击下方方向进入对应摘要列表页，或在顶部切换「🌐 情报态势总台」「💰 项目与人才申报」「💼 招聘与岗位风向」。",
        "",
        f"当前共收录 **{len(records)}** 篇论文深度解读，覆盖 **{len(by_topic)}** 个研究方向。",
        "",
        "## 按研究方向浏览（点击进入方向摘要列表）",
        "",
    ]
    if by_topic:
        lines.append("| 研究方向 | 已收录篇数 | 最新更新 |")
        lines.append("|---|---:|---|")
        for topic, items in sorted(by_topic.items(), key=lambda kv: (-len(kv[1]), kv[0])):
            slug = topic_slugs[topic]
            latest_date = items[0]["date"] if items else "-"
            lines.append(f"| [{topic}](topics/{slug}.md) | {len(items)} | {latest_date} |")
        lines.append("")

    lines.extend(["## 最新论文速览", ""])
    if records:
        for r in records[:15]:
            lines.append(_render_paper_card(r, link_prefix=""))
    else:
        lines.append("暂未发布论文解读，等待首次流水线运行。")

    lines.append("")
    return "\n".join(lines)


def build_site_sources(
    papers_dir: Path = Path("papers"),
    docs_dir: Path = Path("docs"),
    mkdocs_yml_path: Path = Path("mkdocs.yml"),
    site_name: str = "AI Papers Daily",
    site_url: str = "",
    intel_dir: Path = Path("intel"),
    worker_base_url: str = "",
) -> dict[str, Any]:
    """Generate docs/ content and mkdocs.yml with clean topic/month hub pages and parallel intel tabs."""
    docs_dir.mkdir(parents=True, exist_ok=True)

    # Clean only generated directories (preserve docs/superpowers/)
    for child in docs_dir.iterdir():
        if child.is_dir() and (
            MONTH_DIR_RE.fullmatch(child.name) or child.name in {"assets", "topics", "months"}
        ):
            shutil.rmtree(child)
    index_file = docs_dir / "index.md"
    if index_file.exists():
        index_file.unlink()

    records = _scan_papers(papers_dir)

    # Copy paper bodies into docs/YYYYMM/ (exact historical URL paths preserved!)
    for rec in records:
        dest = docs_dir / rec["rel_path"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(rec["body"].rstrip() + "\n", encoding="utf-8")

    # Copy static assets
    assets_dest = docs_dir / "assets"
    if ASSETS_SRC_DIR.exists():
        shutil.copytree(ASSETS_SRC_DIR, assets_dest, dirs_exist_ok=True)

    # Group papers by topic & month and generate clean middle-pane hub pages
    by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    by_month: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        by_topic[rec["topic"]].append(rec)
        by_month[rec["month_label"]].append(rec)

    topics_dir = docs_dir / "topics"
    months_dir = docs_dir / "months"
    topics_dir.mkdir(parents=True, exist_ok=True)
    months_dir.mkdir(parents=True, exist_ok=True)

    topic_slugs: dict[str, str] = {}
    topic_nav: list[dict[str, str]] = []
    for topic, items in sorted(by_topic.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        slug = _topic_slug(topic)
        topic_slugs[topic] = slug
        (topics_dir / f"{slug}.md").write_text(_render_topic_hub_md(topic, items), encoding="utf-8")
        topic_nav.append({f"{topic} ({len(items)})": f"topics/{slug}.md"})

    month_nav: list[dict[str, str]] = []
    for month_label, items in sorted(by_month.items(), key=lambda kv: kv[0], reverse=True):
        (months_dir / f"{month_label}.md").write_text(
            _render_month_hub_md(month_label, items),
            encoding="utf-8",
        )
        month_nav.append({f"{month_label} ({len(items)})": f"months/{month_label}.md"})

    # Write homepage linking to topic hub pages + latest 15 paper cards
    index_file.write_text(_render_index_md(records, by_topic, topic_slugs, site_name), encoding="utf-8")

    # Clean left sidebar: only topic names & month names (never cramming dozens of papers into sidebar!)
    papers_tab_nav: list[Any] = [{"首页概览": "index.md"}]
    if topic_nav:
        papers_tab_nav.append({"按研究方向": topic_nav})
    if month_nav:
        papers_tab_nav.append({"按月份归档": month_nav})

    nav: list[Any] = [{"📄 AI Papers Daily": papers_tab_nav}]

    # Parallel Research Intelligence Network tabs
    intel_nav, intel_counts = build_intel_sources(
        intel_dir=intel_dir,
        docs_dir=docs_dir,
        worker_base_url=worker_base_url,
    )
    nav.extend(intel_nav)

    mkdocs_config: dict[str, Any] = {
        "site_name": site_name,
        "docs_dir": str(docs_dir.resolve()) if docs_dir.is_absolute() else str(docs_dir),
        "use_directory_urls": True,
        "exclude_docs": "superpowers/**\n",
        "theme": {
            "name": "material",
            "language": "zh",
            "features": [
                "navigation.instant",
                "navigation.tabs",
                "navigation.tracking",
                "navigation.sections",
                "navigation.top",
                "search.suggest",
                "search.highlight",
                "content.code.copy",
            ],
            "palette": [
                {
                    "scheme": "default",
                    "primary": "indigo",
                    "accent": "deep purple",
                    "toggle": {"icon": "material/brightness-7", "name": "切换暗色模式"},
                },
                {
                    "scheme": "slate",
                    "primary": "indigo",
                    "accent": "deep purple",
                    "toggle": {"icon": "material/brightness-4", "name": "切换亮色模式"},
                },
            ],
        },
        "plugins": [
            {"search": {"lang": ["en", "zh"]}},
            {"minify": {"minify_html": True}},
        ],
        "markdown_extensions": [
            "admonition",
            "tables",
            {"toc": {"permalink": True}},
            {"pymdownx.arithmatex": {"generic": True}},
            "pymdownx.superfences",
            "pymdownx.details",
            "pymdownx.mark",
        ],
        "extra_css": ["assets/extra.css", "assets/intel-monitor.css"],
        "extra_javascript": [
            "assets/mathjax-on-demand.js",
            "assets/right-toc.js",
            "assets/intel-monitor.js",
            "assets/intel-jobs.js",
        ],
        "nav": nav,
    }
    if site_url:
        mkdocs_config["site_url"] = site_url.rstrip("/") + "/"

    mkdocs_yml_path.write_text(
        yaml.safe_dump(mkdocs_config, allow_unicode=True, sort_keys=False),
        encoding="utf-8",
    )
    return {
        "total_papers": len(records),
        "topics": len(by_topic),
        "months": len(by_month),
        "intel_counts": intel_counts,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build MkDocs docs/ and mkdocs.yml from papers/ and intel/.")
    parser.add_argument("--papers-dir", type=Path, default=Path("papers"))
    parser.add_argument("--intel-dir", type=Path, default=Path("intel"))
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    parser.add_argument("--mkdocs-yml", type=Path, default=Path("mkdocs.yml"))
    parser.add_argument("--site-name", default=os.environ.get("SITE_NAME", "AI Papers Daily"))
    parser.add_argument("--site-url", default=os.environ.get("SITE_BASE_URL", ""))
    parser.add_argument("--worker-url", default=os.environ.get("WORKER_BASE_URL", ""))
    args = parser.parse_args()

    stats = build_site_sources(
        papers_dir=args.papers_dir,
        docs_dir=args.docs_dir,
        mkdocs_yml_path=args.mkdocs_yml,
        site_name=args.site_name,
        site_url=args.site_url,
        intel_dir=args.intel_dir,
        worker_base_url=args.worker_url,
    )
    print(f"[site_builder] Generated docs for {stats['total_papers']} papers ({stats['topics']} topics).")


if __name__ == "__main__":
    main()
