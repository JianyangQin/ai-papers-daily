from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from pipeline.config import Settings
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.processors.archiver import archive_high_value_items
from pipeline.intel.processors.cluster import find_cluster_matches
from pipeline.intel.processors.enricher import enrich_posts
from pipeline.intel.processors.paper_linker import link_related_papers
from pipeline.intel.processors.prefilter import prefilter_posts
from pipeline.intel.run_intel import run_intel_pipeline
from pipeline.models import Interest, TrackedEntity
from pipeline.writer import parse_article_frontmatter


def _make_fake_llm(response_text: str | None = None, raise_error: bool = False):
    class _Completions:
        def create(self, **kwargs):
            if raise_error:
                raise RuntimeError("transient LLM outage")
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=response_text or ""))]
            )

    return SimpleNamespace(chat=SimpleNamespace(completions=_Completions()))


def test_prefilter_drops_spam_and_short_low_like_social_posts():
    posts = [
        RawPost(
            source_id="xhs-1",
            source_name="XHS",
            channel="xiaohongshu",
            default_category="trend",
            title="国自然润色机构加V领取模板",
            url="https://xhs.example/1",
            url_hash="h1",
            content="润色机构代写论文保过",
            published_at="2026-12-27T00:00:00Z",
        ),
        RawPost(
            source_id="tw-1",
            source_name="TW",
            channel="twitter",
            default_category="trend",
            title="lol ok",
            url="https://x.com/u/1",
            url_hash="h2",
            content="agreed",
            published_at="2026-12-27T00:00:00Z",
            metrics={"likes": 2},
        ),
        RawPost(
            source_id="gov-1",
            source_name="NSFC",
            channel="gov",
            default_category="grant",
            title="国家自然科学基金委员会某副主任被开除公职",
            url="https://nsfc.gov.cn/bad1",
            url_hash="h_bad_gov",
            content="纪检监察组通报严重违纪违法。",
            published_at="2026-12-27T00:00:00Z",
        ),
        RawPost(
            source_id="gov-1",
            source_name="NSFC",
            channel="gov",
            default_category="grant",
            title="2027年国自然人工智能安全重大项目指南",
            url="https://nsfc.gov.cn/g1",
            url_hash="h3",
            content="面向高校公开征集智能体安全课题。",
            published_at="2026-12-27T00:00:00Z",
        ),
    ]
    kept, dropped = prefilter_posts(posts)
    assert [p.url_hash for p in kept] == ["h3"]
    assert {p.url_hash for p in dropped} == {"h1", "h2", "h_bad_gov"}


def test_cluster_merges_multi_outlet_coverage_of_same_event():
    recent = [
        {
            "id": "intel_20261226_abc",
            "title_raw": "2027 CCF-蚂蚁科研基金智能体安全专项发布公开申报指南",
            "title_zh": "2027 CCF-蚂蚁科研基金智能体安全专项公开申报指南",
            "summary_zh": "聚焦 MCP 安全与大模型红队评测，面向国内高校开放申报。",
        }
    ]
    duplicate_post = RawPost(
        source_id="wechat-jqzx",
        source_name="机器之心",
        channel="wechat",
        default_category="grant",
        title="2027 CCF-蚂蚁科研基金智能体安全专项发布公开申报指南",
        url="https://jqzx.example/ant-2027",
        url_hash="h_dup",
        content="聚焦 MCP 安全与大模型红队评测，面向国内高校开放申报。",
        published_at="2026-12-27T01:00:00Z",
    )
    distinct_post = RawPost(
        source_id="blog-dm",
        source_name="DeepMind",
        channel="blog",
        default_category="trend",
        title="New Quantum Error Correction Architecture",
        url="https://deepmind.google/quantum",
        url_hash="h_diff",
        content="Superconducting qubits error correction breakthrough.",
        published_at="2026-12-27T01:00:00Z",
    )
    matches = find_cluster_matches([duplicate_post, distinct_post], recent, threshold=0.5)
    assert matches == {"h_dup": "intel_20261226_abc"}


def test_enrich_posts_uses_fast_model_and_falls_back_gracefully_on_outage():
    interests = [
        Interest(
            id="agent-safety",
            name="Agent 安全",
            categories=["cs.CR"],
            keywords=["agent safety", "智能体安全", "红队"],
            weight=1.5,
        )
    ]
    watchlist = [
        TrackedEntity(
            id="author-jun-zhu",
            kind="author",
            name="Jun Zhu",
            display_name="朱军 (清华)",
            aliases=["朱军"],
            boost=2.5,
        )
    ]
    post = RawPost(
        source_id="gov-nsfc",
        source_name="NSFC",
        channel="gov",
        default_category="grant",
        title="2027年智能体安全与红队评测专项公开申报指南",
        url="https://nsfc.gov.cn/2027-agent",
        url_hash="h_agent",
        content="资助强度 50万元，截止日期 2027-02-20，聚焦智能体安全与可控执行。",
        published_at="2026-12-27T00:00:00Z",
        source_weight=2.0,
        funder_hint="国家自然科学基金委",
    )

    # 1. Valid FAST_MODEL JSON batch response
    llm_ok = _make_fake_llm(
        json.dumps(
            [
                {
                    "url_hash": "h_agent",
                    "is_relevant": True,
                    "category": "grant",
                    "title_zh": "国自然 2027 智能体安全专项公开指南",
                    "summary_zh": "重点资助智能体安全边界与红队基准研究。",
                    "takeaway_zh": "与课题组 Agent 安全积累高度契合。",
                    "topics": ["Agent 安全"],
                    "funder": "国家自然科学基金委",
                    "funding_amount": "50万元/项",
                    "deadline_at": "2027-02-20",
                    "eligibility": "国内高校教师",
                    "score": 9.4,
                }
            ],
            ensure_ascii=False,
        )
    )
    enriched_ok = enrich_posts([post], interests, llm_ok, "gpt-4o-mini", watchlist=watchlist)
    assert len(enriched_ok) == 1
    assert not enriched_ok[0].dropped_only
    assert enriched_ok[0].deadline_at == "2027-02-20"
    assert enriched_ok[0].topics == ["Agent 安全"]
    assert enriched_ok[0].score >= 8.5

    # 2. LLM outage falls back to deterministic heuristic without losing the grant
    llm_down = _make_fake_llm(raise_error=True)
    enriched_fb = enrich_posts([post], interests, llm_down, "gpt-4o-mini", watchlist=watchlist)
    assert len(enriched_fb) == 1
    assert not enriched_fb[0].dropped_only
    assert enriched_fb[0].deadline_at == "2027-02-20"
    assert enriched_fb[0].funding_amount == "50万元"
    assert "Agent 安全" in enriched_fb[0].topics


def test_paper_linker_and_writer_model_archiver(tmp_path: Path):
    interests = [
        Interest(id="agent-safety", name="Agent 安全", categories=["cs.CR"], keywords=["agent safety"])
    ]
    post = RawPost(
        source_id="ccf-funds",
        source_name="CCF",
        channel="enterprise",
        default_category="grant",
        title="2027 CCF-蚂蚁智能体安全专项基金指南",
        url="https://ccf.org.cn/ant-2027",
        url_hash="abcd1234efgh5678",
        content="面向全国高校征集 Agent Safety 与 MCP 安全隔离方向研究课题。" * 10,
        published_at="2026-12-27T00:00:00Z",
        source_weight=2.0,
        funder_hint="CCF-蚂蚁基金",
    )
    items = enrich_posts([post], interests, None, "gpt-4o-mini")
    items[0].score = 8.8
    items[0].topics = ["Agent 安全"]

    link_related_papers(
        items,
        [
            {
                "paper_id": "20261225_2612.39241",
                "topic": "Agent 安全",
                "title_zh": "SteerGen 智能体安全",
                "published_date": "2026-12-25",
            }
        ],
    )
    assert items[0].related_paper_ids == ["20261225_2612.39241"]

    writer_llm = _make_fake_llm(
        "# 2027 CCF-蚂蚁智能体安全专项深度拆解\n\n"
        "> **核心摘要**：聚焦智能体安全与隔离机制，支持国内高校围绕 MCP 工具链权限隔离、长程记忆防投毒和自动化红队评测开展深入攻关。\n\n"
        "## 关键要素\n- 资助方：CCF-蚂蚁基金\n\n"
        "## 重点方向与技术拆解\n本项目重点考察智能体在复杂多步工具调用过程中的安全边界与最小权限验证机制，特别欢迎开源评测基准与可复现防御框架。\n"
    )
    written = archive_high_value_items(items, intel_dir=tmp_path, llm_client=writer_llm, writer_model="gpt-4o")
    assert len(written) == 1
    assert "grants/202612/" in str(written[0])
    meta, body = parse_article_frontmatter(written[0].read_text(encoding="utf-8"))
    assert meta["category"] == "grant"
    assert "深度拆解" in body


def test_run_intel_pipeline_dry_run_end_to_end(tmp_path: Path):
    seed = tmp_path / "sources.yaml"
    seed.write_text(
        """
sources:
  - id: unknown-src
    category_group: 4_全球大厂与实验室博客
    name: Missing Adapter
    adapter: nonexistent_adapter
    runtime: cloud
    channel: blog
    default_category: trend
    target: https://example.com
""",
        encoding="utf-8",
    )
    summary = run_intel_pipeline(
        settings=Settings(),
        runtime="cloud",
        dry_run=True,
        sources_seed_path=seed,
        intel_dir=tmp_path / "intel",
    )
    assert summary["sources_run"] == 1
    assert summary["reports"][0]["ok"] is False
    assert summary["reports"][0]["health_status"] == "warn"
