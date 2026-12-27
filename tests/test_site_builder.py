from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import yaml

from site_builder.build_mkdocs import build_site_sources
from site_builder.trim_search_index import trim_search_index


def _write_sample_paper(base: Path, ym: str, filename: str, meta: dict, body: str) -> None:
    p = base / ym / filename
    p.parent.mkdir(parents=True, exist_ok=True)
    fm = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    p.write_text(f"---\n{fm}\n---\n\n{body}\n", encoding="utf-8")


def test_build_mkdocs_and_compile_site(tmp_path: Path) -> None:
    papers_dir = tmp_path / "papers"
    docs_dir = tmp_path / "docs"
    mkdocs_yml = tmp_path / "mkdocs.yml"
    site_dir = tmp_path / "site"

    _write_sample_paper(
        papers_dir,
        "202611",
        "20261128_alpha_2611.00001.md",
        {
            "paper_id": "20261128_2611.00001",
            "arxiv_id": "2611.00001",
            "title": "Alpha",
            "title_zh": "Alpha：强化学习推理",
            "topic": "强化学习与推理",
            "date": "2026-11-28",
            "summary_short": "提出新推理方法",
        },
        "# Alpha：强化学习推理\n\n> **核心摘要**：提出新推理方法。\n\n公式 $E=mc^2$。",
    )
    _write_sample_paper(
        papers_dir,
        "202612",
        "20261220_mosaic_2612.27226.md",
        {
            "paper_id": "20261220_2612.27226",
            "arxiv_id": "2612.27226",
            "title": "MOSAIC",
            "title_zh": "MOSAIC：机器人迟到记忆",
            "topic": "多模态与 VLM",
            "date": "2026-12-20",
            "summary_short": "记忆检索基准",
        },
        "# MOSAIC：机器人迟到记忆\n\n> **核心摘要**：记忆检索基准。\n\n正文内容。",
    )

    stats = build_site_sources(
        papers_dir=papers_dir,
        docs_dir=docs_dir,
        mkdocs_yml_path=mkdocs_yml,
        site_name="AI Papers Daily",
        site_url="https://papers.example.com",
    )
    assert stats["total_papers"] == 2
    assert (docs_dir / "index.md").exists()
    assert (docs_dir / "202612" / "20261220_mosaic_2612.27226.md").exists()

    cfg = yaml.safe_load(mkdocs_yml.read_text(encoding="utf-8"))
    assert cfg["use_directory_urls"] is True
    papers_tab = next(item["📄 AI Papers Daily"] for item in cfg["nav"] if "📄 AI Papers Daily" in item)
    papers_sub_keys = [list(item.keys())[0] for item in papers_tab]
    assert "按研究方向" in papers_sub_keys
    assert "按月份归档" in papers_sub_keys

    # Verify months are sorted newest first and point to middle-pane hub pages
    month_nav = next(item["按月份归档"] for item in papers_tab if "按月份归档" in item)
    month_labels = [list(m.keys())[0] for m in month_nav]
    assert month_labels[0].startswith("2026-12")
    assert month_labels[1].startswith("2026-11")
    assert (docs_dir / "months" / "2026-12.md").exists()
    assert any((docs_dir / "topics").glob("*.md"))

    # Actually run mkdocs build --strict on the generated site
    proc = subprocess.run(
        [sys.executable, "-m", "mkdocs", "build", "--strict", "-f", str(mkdocs_yml), "-d", str(site_dir)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"mkdocs build failed:\n{proc.stdout}\n{proc.stderr}"
    assert (site_dir / "202612" / "20261220_mosaic_2612.27226" / "index.html").exists()


def test_trim_search_index_enforces_byte_limit(tmp_path: Path) -> None:
    index_path = tmp_path / "search_index.json"
    big_docs = [
        {"location": f"202612/p{i}/", "title": f"Paper {i}", "text": "长文本摘要内容 " * 400}
        for i in range(40)
    ]
    index_path.write_text(json.dumps({"config": {}, "docs": big_docs}, ensure_ascii=False), encoding="utf-8")
    orig_size = index_path.stat().st_size
    assert orig_size > 20_000

    final_size = trim_search_index(index_path, max_bytes=15_000, max_entry_chars=120)
    assert final_size <= 15_000
    parsed = json.loads(index_path.read_text(encoding="utf-8"))
    assert len(parsed["docs"]) == 40
    assert all(len(d["text"]) <= 120 for d in parsed["docs"])
