from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import httpx

from pipeline.config import load_preset_interests, load_preset_watchlist
from pipeline.feishu_card import build_daily_card_json, render_wechat_digest
from pipeline.fetchers.arxiv import fetch_arxiv_papers_by_authors
from pipeline.models import (
    CandidatePaper,
    Interest,
    PublishedPaper,
    TrackedEntity,
    format_paper_highlights,
)
from pipeline.ranking import coarse_rank_candidates, match_watchlist


def test_load_preset_watchlist() -> None:
    interests = load_preset_interests(Path("config/interests.yaml"))
    valid_topics = {i.name for i in interests}
    items = load_preset_watchlist(Path("config/authors.yaml"))
    authors = [i for i in items if i.kind == "author"]
    orgs = [i for i in items if i.kind == "affiliation"]
    assert len(authors) >= 500
    assert len(orgs) >= 15
    assert len({i.id for i in items}) == len(items)
    names = {a.name for a in authors}
    assert "Yinpeng Dong" in names
    assert "Yaodong Yang" in names
    assert "Dawn Song" in names
    org_names = {o.name for o in orgs}
    assert "Sangfor" in org_names
    assert "Zhongguancun Laboratory" in org_names

    # Every configured domain must have >= 50 verified tracked scholars, and all topics must be valid
    counts_by_topic = {topic: 0 for topic in valid_topics}
    for entity in items:
        for t in entity.topics:
            assert t in valid_topics, f"Unknown topic {t!r} on {entity.id}"
    for author in authors:
        for t in set(author.topics):
            counts_by_topic[t] += 1
    for topic, cnt in counts_by_topic.items():
        assert cnt >= 50, f"Domain {topic!r} only has {cnt} authors (< 50)"


def test_fetch_arxiv_papers_by_authors_filters_exact_names() -> None:
    now = datetime.now(timezone.utc)
    recent = (now - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
    atom = f"""<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>http://arxiv.org/abs/2612.90001v1</id>
    <published>{recent}</published>
    <title>Safe Agent Execution with Formal Guards</title>
    <summary>A paper by Yinpeng Dong on agent safety.</summary>
    <author><name>Yinpeng Dong</name></author>
    <author><name>Jun Zhu</name></author>
    <category term="cs.CR" />
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2612.90002v1</id>
    <published>{recent}</published>
    <title>Unrelated Paper Sharing Surname</title>
    <summary>Should be filtered out because author is Wei Dong not Yinpeng Dong.</summary>
    <author><name>Wei Dong</name></author>
    <category term="cs.CV" />
  </entry>
</feed>
"""
    client = httpx.Client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, text=atom))
    )
    watchlist = [
        TrackedEntity(
            id="author-yinpeng-dong",
            kind="author",
            name="Yinpeng Dong",
            display_name="董胤蓬 (清华)",
            boost=2.5,
        )
    ]
    papers = fetch_arxiv_papers_by_authors(watchlist, lookback_hours=48, client=client)
    assert [p.arxiv_id for p in papers] == ["2612.90001"]


def test_fetch_arxiv_papers_by_authors_respects_batch_cap() -> None:
    seen_queries: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen_queries.append(req.url.params.get("search_query", ""))
        return httpx.Response(
            200,
            text='<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>',
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    watchlist = [
        TrackedEntity(
            id=f"author-researcher-{i}",
            kind="author",
            name=f"Researcher Num{i}",
            display_name=f"Researcher {i}",
            topics=["AI 安全与对齐"] if i % 2 == 0 else ["图学习"],
            boost=2.5,
            source="manual" if i == 99 else "preset",
        )
        for i in range(120)
    ]
    fetch_arxiv_papers_by_authors(
        watchlist,
        lookback_hours=48,
        batch_size=10,
        max_batches=3,
        client=client,
    )
    assert len(seen_queries) == 3
    # Manual author must be prioritized into the very first batch
    assert 'au:"Researcher Num99"' in seen_queries[0]


def test_match_watchlist_and_ranking_boost_and_card_highlight() -> None:
    watchlist = [
        TrackedEntity(
            id="author-yinpeng-dong",
            kind="author",
            name="Yinpeng Dong",
            display_name="董胤蓬 (清华)",
            boost=2.5,
        ),
        TrackedEntity(
            id="org-zhongguancun-lab",
            kind="affiliation",
            name="Zhongguancun Laboratory",
            display_name="中关村实验室",
            aliases=["Zhongguancun Lab"],
            boost=1.2,
        ),
    ]
    interests = [
        Interest(
            id="agent-safety",
            name="Agent 安全",
            categories=["cs.CR", "cs.AI"],
            keywords=["agent safety", "sandboxing"],
            weight=1.5,
        )
    ]
    p_tracked = CandidatePaper(
        arxiv_id="2612.91001",
        title="Sandboxing LLM Agents",
        authors=["Yinpeng Dong", "Bob"],
        abstract="Work from Zhongguancun Laboratory on agent safety.",
        categories=["cs.CR"],
    )
    p_regular = CandidatePaper(
        arxiv_id="2612.91002",
        title="Sandboxing LLM Agents Baseline",
        authors=["Someone Else"],
        abstract="Generic work on agent safety.",
        categories=["cs.CR"],
    )

    m_authors, m_orgs, bonus = match_watchlist(p_tracked, watchlist)
    assert m_authors == ["董胤蓬 (清华)"]
    assert m_orgs == ["中关村实验室"]
    assert bonus == 3.7

    ranked = coarse_rank_candidates(
        [p_regular, p_tracked],
        interests,
        llm_client=None,
        fast_model="gpt-4o-mini",
        watchlist=watchlist,
    )
    assert ranked[0].arxiv_id == "2612.91001"
    assert ranked[0].score > ranked[1].score + 3.0
    assert "董胤蓬 (清华)" in ranked[0].matched_authors

    highlights = format_paper_highlights(ranked[0].matched_authors, ranked[0].matched_affiliations)
    assert "🌟 关注学者：董胤蓬 (清华)" in highlights
    assert "🏛️ 关注机构：中关村实验室" in highlights

    pub = PublishedPaper(
        paper_id="20261222_2612.91001",
        arxiv_id="2612.91001",
        title=p_tracked.title,
        title_zh="LLM 智能体沙箱安全",
        topic="Agent 安全",
        published_date="2026-12-22",
        site_url="https://ai-papers-daily.pages.dev/202612/demo/",
        arxiv_url="https://arxiv.org/abs/2612.91001",
        summary_short="提出新型智能体沙箱边界机制。",
        highlights=highlights,
        matched_authors=ranked[0].matched_authors,
        matched_affiliations=ranked[0].matched_affiliations,
    )
    card = build_daily_card_json(
        "2026-12-22",
        [pub],
        "https://ai-papers-daily.pages.dev",
        "https://ai-papers-daily.pages.dev",
    )
    card_text = str(card)
    assert "🌟 关注学者：董胤蓬 (清华)" in card_text
    assert "🏛️ 关注机构：中关村实验室" in card_text

    digest = render_wechat_digest("2026-12-22", [pub], "https://ai-papers-daily.pages.dev")
    assert "🌟 关注学者：董胤蓬 (清华)" in digest
