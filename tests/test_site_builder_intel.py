from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import yaml

from site_builder.build_mkdocs import build_site_sources


def test_parallel_intel_tabs_build_strict_without_breaking_ai_papers(tmp_path: Path) -> None:
    papers_dir = tmp_path / "papers"
    intel_dir = tmp_path / "intel"
    docs_dir = tmp_path / "docs"
    mkdocs_yml = tmp_path / "mkdocs.yml"
    site_dir = tmp_path / "site"

    # Existing AI Papers Daily article
    p_file = papers_dir / "202612" / "20261227_sample_2612.99999.md"
    p_file.parent.mkdir(parents=True, exist_ok=True)
    p_file.write_text(
        "---\ntitle_zh: 测试论文解读\ntopic: Agent 安全\ndate: 2026-12-27\n---\n\n# 测试论文解读\n\n正文。\n",
        encoding="utf-8",
    )

    # Archived grant markdown under parallel intel/grants/202612/
    g_file = intel_dir / "grants" / "202612" / "20261227_ccf_ant_abcd1234.md"
    g_file.parent.mkdir(parents=True, exist_ok=True)
    g_file.write_text(
        "---\n"
        "title_zh: 2027 CCF-蚂蚁智能体安全专项指南\n"
        "date: 2026-12-27\n"
        "funder: CCF-蚂蚁科研基金\n"
        "funding_amount: 30万元\n"
        "deadline_at: 2027-02-20\n"
        "---\n\n"
        "# 2027 CCF-蚂蚁智能体安全专项指南\n\n> **核心摘要**：支持高校开展智能体安全研究。\n",
        encoding="utf-8",
    )

    stats = build_site_sources(
        papers_dir=papers_dir,
        docs_dir=docs_dir,
        mkdocs_yml_path=mkdocs_yml,
        site_name="科研情报网 · AI Papers Daily",
        site_url="https://papers.example.com",
        intel_dir=intel_dir,
    )
    assert stats["total_papers"] == 1
    assert stats["intel_counts"]["grants"] == 1
    assert (docs_dir / "assets" / "intel_snapshot.json").exists()
    snap = json.loads((docs_dir / "assets" / "intel_snapshot.json").read_text(encoding="utf-8"))
    assert "summary" in snap

    cfg = yaml.safe_load(mkdocs_yml.read_text(encoding="utf-8"))
    assert "navigation.tabs" in cfg["theme"]["features"]
    nav_keys = [list(item.keys())[0] for item in cfg["nav"]]
    assert "📄 AI Papers Daily" in nav_keys
    assert "🌐 情报态势总台" in nav_keys
    assert "💰 项目与人才申报" in nav_keys
    assert "🏛️ 国家与产业需求" in nav_keys
    assert "📡 全球科研风向" in nav_keys
    assert "💼 招聘与岗位风向" in nav_keys

    # Confirm AI Papers Daily tab retains full sidebar with 按研究方向
    papers_tab = next(item["📄 AI Papers Daily"] for item in cfg["nav"] if "📄 AI Papers Daily" in item)
    assert any("按研究方向" in item for item in papers_tab)

    proc = subprocess.run(
        [sys.executable, "-m", "mkdocs", "build", "--strict", "-f", str(mkdocs_yml), "-d", str(site_dir)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"mkdocs build --strict failed:\n{proc.stdout}\n{proc.stderr}"
    assert (site_dir / "202612" / "20261227_sample_2612.99999" / "index.html").exists()
    assert (site_dir / "monitor" / "index.html").exists()
    assert (site_dir / "jobs" / "index.html").exists()
    assert (site_dir / "grants" / "202612" / "20261227_ccf_ant_abcd1234" / "index.html").exists()
