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
    ("grants", "💰 项目申报雷达", "面向高校/科研院所的公开项目指南（NSFC / 科技部 / 省科技厅 / CCF-大厂联合基金）"),
    ("demands", "🏛️ 国家与产业需求", "国家部委揭榜任务、华为黄大年茶思屋公开难题悬赏、安全法规标准与真实 AI 安全事件"),
    ("trends", "📡 全球科研风向", "大厂与顶级实验室博客、深度播客访谈、微信公众号、Twitter 大牛与小红书科研招人动态"),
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
            "closing_soon_count": 0,
            "today_new_count": 0,
            "active_sources_count": 0,
            "healthy_sources_count": 0,
        },
        "grants": [],
        "demands": [],
        "trends": [],
        "deadlines": [],
        "topic_pulse": [],
        "related_papers_map": {},
        "source_health_by_group": [],
    }


def _fetch_build_snapshot(worker_base_url: str) -> dict[str, Any]:
    if not worker_base_url:
        return _empty_snapshot()
    try:
        resp = httpx.get(
            f"{worker_base_url.rstrip('/')}/public/intel/snapshot",
            timeout=10.0,
        )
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

# 🌐 科研情报网 · 态势总台 (Research Monitor)

> 与 **AI Papers Daily** 并列的全局科研情报指挥舱：聚合公开申报指南、国家与真实产业需求、全球大厂/大牛风向与顶会截稿日历，并自动关联站内已解读论文。

<div id="intel-monitor-root" data-snapshot-url="../assets/intel_snapshot.json" data-live-url="{api_url}">
  <p class="intel-loading">正在加载最新科研情报态势快照...</p>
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
            lines.append("| 日期 | 资助方 | 截止日期 | 经费 | 指南深度拆解 |")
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
        lines.append("暂无归档深度拆解文章（上方实时看板将自动加载最新情报流；运行 `pipeline.intel.run_intel` 后高价值指南将自动归档至此）。")
    lines.append("")
    return "\n".join(lines)


def build_intel_sources(
    intel_dir: Path,
    docs_dir: Path,
    worker_base_url: str = "",
    snapshot_override: dict[str, Any] | None = None,
) -> tuple[list[Any], dict[str, int]]:
    """Build parallel intel module pages under docs/{monitor,grants,demands,trends} and return extra nav tabs."""
    for folder in ("monitor", "grants", "demands", "trends"):
        target = docs_dir / folder
        if target.exists():
            shutil.rmtree(target)

    # Write static fallback snapshot into docs/assets/intel_snapshot.json
    snapshot = snapshot_override if snapshot_override is not None else _fetch_build_snapshot(worker_base_url)
    assets_dir = docs_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    (assets_dir / "intel_snapshot.json").write_text(
        json.dumps(snapshot, ensure_ascii=False),
        encoding="utf-8",
    )

    # 1. Monitor Hub (/monitor/)
    monitor_dir = docs_dir / "monitor"
    monitor_dir.mkdir(parents=True, exist_ok=True)
    (monitor_dir / "index.md").write_text(_render_monitor_hub_md(worker_base_url), encoding="utf-8")

    extra_nav: list[Any] = [{"🌐 情报态势总台": "monitor/index.md"}]
    counts: dict[str, int] = {"grants": 0, "demands": 0, "trends": 0}

    # 2. Parallel module tabs: /grants/, /demands/, /trends/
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

    return extra_nav, counts
