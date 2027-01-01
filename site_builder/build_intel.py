from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import re
import shutil
from typing import Any
import httpx

from pipeline.writer import parse_article_frontmatter

MONTH_DIR_RE = re.compile(r"^\d{6}$")

MODULE_SPECS = [
    ("grants", "💰 项目与人才申报", "覆盖国家级 + 省市（默认广东省、深圳市，支持飞书表格自由增删地区）科研项目指南、产学研联合基金与人才帽子（海外优青/博新计划/珠江人才/鹏城孔雀等）"),
    ("demands", "🏛️ 国家与产业需求", "国家/省市大力推广的产业战略、政策规划与技术标准，以及国内外企业正在做和即将做的核心产品、商业项目与真实行业落地动态"),
    ("trends", "📡 全球科研风向", "双轨视野（核心方向 + 外部世界新范式），全部由大模型提炼为通俗易懂的简体中文摘要与启示"),
]


def _scan_intel_markdown(module_dir: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not module_dir.exists():
        return records
    for month_dir in sorted(module_dir.iterdir(), reverse=True):
        if not month_dir.is_dir() or not MONTH_DIR_RE.fullmatch(month_dir.name):
            continue
        for md_file in sorted(month_dir.glob("*.md"), reverse=True):
            raw = md_file.read_text(encoding="utf-8")
            meta, body = parse_article_frontmatter(raw)
            title_zh = str(meta.get("title_zh") or md_file.stem).strip()
            date_str = str(meta.get("date") or f"{month_dir.name[:4]}-{month_dir.name[4:]}-01")
            records.append(
                {
                    "month": month_dir.name,
                    "date": date_str,
                    "title_zh": title_zh,
                    "funder": str(meta.get("funder") or ""),
                    "funding_amount": str(meta.get("funding_amount") or ""),
                    "deadline_at": str(meta.get("deadline_at") or ""),
                    "primary_url": str(meta.get("primary_url") or ""),
                    "topics": meta.get("topics") or [],
                    "score": float(meta.get("score") or 0),
                    "rel_file": f"{month_dir.name}/{md_file.name}",
                    "body": body,
                }
            )
    records.sort(key=lambda r: (r["date"], r["rel_file"]), reverse=True)
    return records


def _empty_snapshot() -> dict[str, Any]:
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "open_grants_count": 0,
            "open_talents_count": 0,
            "closing_soon_count": 0,
            "today_new_count": 0,
            "active_sources_count": 0,
            "healthy_sources_count": 0,
            "total_job_openings": 0,
        },
        "regions": ["国家级", "广东省", "深圳市", "全球"],
        "grants": [],
        "talents": [],
        "demands": [],
        "trends": [],
        "deadlines": [],
        "jobs_radar": [],
        "topic_pulse": [],
        "related_papers_map": {},
        "source_health_by_group": [],
    }


def _fetch_build_snapshot(worker_base_url: str) -> dict[str, Any]:
    if not worker_base_url:
        return _empty_snapshot()
    try:
        resp = httpx.get(f"{worker_base_url.rstrip('/')}/public/intel/snapshot", timeout=10.0)
        if resp.status_code == 200:
            data = resp.json()
            if isinstance(data, dict) and "summary" in data:
                return data
    except Exception:
        pass
    return _empty_snapshot()


def _render_monitor_hub_md(worker_base_url: str) -> str:
    api_url = f"{worker_base_url.rstrip('/')}/public/intel/snapshot" if worker_base_url else ""
    return f"""---
hide:
  - navigation
  - toc
---

# 🌐 科研情报网 · 跨源综合态势研判中心

> **不简单堆砌列表，而是把 5 大模块的数据交叉合成决策依据**：融合 `AI Papers Daily` 论文热度 × 全球大厂 2,000+ 在招岗位 × 国家/省市基金与人才资金 × 跨界前沿风向，输出 **四象限机会雷达图、四流共振热力矩阵、蓝海盲区预警与可执行行动建议**。

<div id="intel-monitor-root" data-snapshot-url="../assets/intel_snapshot.json" data-live-url="{api_url}">
  <p class="intel-loading">正在加载最新科研情报态势快照...</p>
</div>
"""


def _render_jobs_radar_md(worker_base_url: str) -> str:
    api_url = f"{worker_base_url.rstrip('/')}/public/intel/snapshot" if worker_base_url else ""
    return f"""---
hide:
  - navigation
  - toc
---

# 💼 全球大厂与产业招聘风向标

> 独立于科研新闻的产业真实需求风向标：实时统计全球顶级 AI 实验室（OpenAI / Anthropic / Perplexity / Scale AI / Cohere / Figure AI / HuggingFace）及本机 BOSS 直聘热门在招岗位数量、方向分布图表、代表岗位直达链接与中文趋势解读。

<div id="intel-jobs-root" data-snapshot-url="../assets/intel_snapshot.json" data-live-url="{api_url}">
  <p class="intel-loading">正在加载全球大厂与产业招聘图表...</p>
</div>
"""


def _render_module_index_md(
    key: str,
    title: str,
    subtitle: str,
    records: list[dict[str, Any]],
    worker_base_url: str,
) -> str:
    api_url = f"{worker_base_url.rstrip('/')}/public/intel/snapshot" if worker_base_url else ""
    lines = [
        f"# {title}",
        "",
        f"> {subtitle}",
        "",
        f'<div class="intel-module-live" data-module="{key}" data-snapshot-url="../assets/intel_snapshot.json" data-live-url="{api_url}"></div>',
        "",
        "## 深度拆解归档",
        "",
    ]
    if records:
        if key == "grants":
            lines.append("| 日期 | 资助/人才部门 | 截止日期 | 经费/补贴 | 深度拆解 |")
            lines.append("|---|---|---|---|---|")
            for r in records[:100]:
                t = r["title_zh"].replace("|", "\\|")
                lines.append(
                    f"| {r['date']} | {r['funder'] or '-'} | {r['deadline_at'] or '-'} | "
                    f"{r['funding_amount'] or '-'} | [{t}]({r['rel_file']}) |"
                )
        else:
            lines.append("| 日期 | 来源/发榜方 | 深度拆解 |")
            lines.append("|---|---|---|")
            for r in records[:100]:
                t = r["title_zh"].replace("|", "\\|")
                lines.append(f"| {r['date']} | {r['funder'] or '-'} | [{t}]({r['rel_file']}) |")
    else:
        lines.append("暂无归档深度拆解文章（上方实时看板将自动加载最新中文提炼情报）。")
    lines.append("")
    return "\n".join(lines)


def build_intel_sources(
    intel_dir: Path,
    docs_dir: Path,
    worker_base_url: str = "",
    snapshot_override: dict[str, Any] | None = None,
) -> tuple[list[Any], dict[str, int]]:
    """Build parallel intel module pages under docs/{monitor,grants,demands,trends,jobs} and return nav tabs."""
    for folder in ("monitor", "grants", "demands", "trends", "jobs"):
        target = docs_dir / folder
        if target.exists():
            shutil.rmtree(target)

    snapshot = snapshot_override if snapshot_override is not None else _fetch_build_snapshot(worker_base_url)
    assets_dir = docs_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    (assets_dir / "intel_snapshot.json").write_text(
        json.dumps(snapshot, ensure_ascii=False),
        encoding="utf-8",
    )

    monitor_dir = docs_dir / "monitor"
    monitor_dir.mkdir(parents=True, exist_ok=True)
    (monitor_dir / "index.md").write_text(_render_monitor_hub_md(worker_base_url), encoding="utf-8")

    jobs_dir = docs_dir / "jobs"
    jobs_dir.mkdir(parents=True, exist_ok=True)
    (jobs_dir / "index.md").write_text(_render_jobs_radar_md(worker_base_url), encoding="utf-8")

    extra_nav: list[Any] = [{"🌐 情报态势总台": "monitor/index.md"}]
    counts: dict[str, int] = {"grants": 0, "demands": 0, "trends": 0}

    for key, label, subtitle in MODULE_SPECS:
        records = _scan_intel_markdown(intel_dir / key)
        counts[key] = len(records)

        out_dir = docs_dir / key
        out_dir.mkdir(parents=True, exist_ok=True)
        for rec in records:
            dest = out_dir / rec["rel_file"]
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(rec["body"].rstrip() + "\n", encoding="utf-8")

        (out_dir / "index.md").write_text(
            _render_module_index_md(key, label, subtitle, records, worker_base_url),
            encoding="utf-8",
        )

        mod_nav: list[Any] = [{"概览与实时流": f"{key}/index.md"}]
        for rec in records[:60]:
            mod_nav.append({f"{rec['date'][5:]} · {rec['title_zh']}": f"{key}/{rec['rel_file']}"})
        extra_nav.append({label: mod_nav})

    extra_nav.append({"💼 招聘与岗位风向": "jobs/index.md"})
    return extra_nav, counts
