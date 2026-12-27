from __future__ import annotations

import argparse
from collections import defaultdict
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
            summary_short = str(meta.get("summary_short") or "")
            rel = f"{month_dir.name}/{md_file.name}"
            records.append(
                {
                    "month": month_dir.name,
                    "month_label": f"{month_dir.name[:4]}-{month_dir.name[4:]}",
                    "date": date_str,
                    "title_zh": title_zh,
                    "topic": topic,
                    "summary_short": summary_short,
                    "rel_path": rel,
                    "src_path": md_file,
                    "body": body,
                }
            )

    records.sort(key=lambda r: (r["date"], r["rel_path"]), reverse=True)
    return records


def _render_index_md(records: list[dict[str, Any]], site_name: str) -> str:
    topic_counts: dict[str, int] = defaultdict(int)
    for r in records:
        topic_counts[r["topic"]] += 1

    lines = [
        f"# {site_name}",
        "",
        "> 每日自动追踪最新 AI 前沿论文，结合关注方向精选 Top 10 做中文深度解读。",
        "",
        f"当前共收录 **{len(records)}** 篇论文深度解读，覆盖 **{len(topic_counts)}** 个研究方向。",
        "",
        "## 研究方向概览",
        "",
    ]
    if topic_counts:
        lines.append("| 研究方向 | 已收录篇数 |")
        lines.append("|---|---:|")
        for topic, cnt in sorted(topic_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            lines.append(f"| {topic} | {cnt} |")
        lines.append("")

    lines.extend(["## 最新论文解读", ""])
    if records:
        lines.append("| 日期 | 方向 | 论文解读 |")
        lines.append("|---|---|---|")
        for r in records[:100]:
            safe_title = r["title_zh"].replace("|", "\\|")
            lines.append(f"| {r['date']} | `{r['topic']}` | [{safe_title}]({r['rel_path']}) |")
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
    """Generate docs/ content and mkdocs.yml from papers/YYYYMM/*.md."""
    docs_dir.mkdir(parents=True, exist_ok=True)

    # Clean only generated month directories and docs/assets + docs/index.md (preserve docs/superpowers/)
    for child in docs_dir.iterdir():
        if child.is_dir() and (MONTH_DIR_RE.fullmatch(child.name) or child.name == "assets"):
            shutil.rmtree(child)
    index_file = docs_dir / "index.md"
    if index_file.exists():
        index_file.unlink()

    records = _scan_papers(papers_dir)

    # Copy paper bodies (without YAML frontmatter noise or with clean Markdown) into docs/YYYYMM/
    for rec in records:
        dest = docs_dir / rec["rel_path"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(rec["body"].rstrip() + "\n", encoding="utf-8")

    # Copy static assets
    assets_dest = docs_dir / "assets"
    if ASSETS_SRC_DIR.exists():
        shutil.copytree(ASSETS_SRC_DIR, assets_dest, dirs_exist_ok=True)

    # Write homepage
    index_file.write_text(_render_index_md(records, site_name), encoding="utf-8")

    # Build dual nav: by research topic & by month (newest month first)
    by_topic: dict[str, list[dict[str, str]]] = defaultdict(list)
    by_month: dict[str, list[dict[str, str]]] = defaultdict(list)
    for rec in records:
        label = f"{rec['date'][5:]} · {rec['title_zh']}"
        by_topic[rec["topic"]].append({label: rec["rel_path"]})
        by_month[rec["month_label"]].append({label: rec["rel_path"]})

    topic_nav = [
        {topic: items}
        for topic, items in sorted(by_topic.items(), key=lambda kv: (-len(kv[1]), kv[0]))
    ]
    month_nav = [
        {month_label: items}
        for month_label, items in sorted(by_month.items(), key=lambda kv: kv[0], reverse=True)
    ]

    # Keep AI Papers Daily intact as the first top-level tab with full sidebar (Homepage + Topics + Months)
    papers_tab_nav: list[Any] = [{"首页": "index.md"}]
    if topic_nav:
        papers_tab_nav.append({"按研究方向": topic_nav})
    if month_nav:
        papers_tab_nav.append({"按月份归档": month_nav})

    nav: list[Any] = [{"📄 AI Papers Daily": papers_tab_nav}]

    # Build parallel Research Intelligence Network tabs (isolated from AI Papers Daily)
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
