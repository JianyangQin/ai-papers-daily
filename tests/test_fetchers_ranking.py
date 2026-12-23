from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from types import SimpleNamespace
import httpx

from pipeline.client_worker import WorkerClient
from pipeline.fetchers.arxiv import fetch_arxiv_papers, parse_arxiv_atom
from pipeline.fetchers.hf_daily import fetch_hf_daily_papers
from pipeline.models import CandidatePaper, Interest
from pipeline.ranking import coarse_rank_candidates, merge_and_dedup, select_top_papers


def _make_sample_atom() -> str:
    now = datetime.now(timezone.utc)
    t1 = (now - timedelta(hours=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
    t2 = (now - timedelta(hours=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>http://arxiv.org/abs/2612.10001v1</id>
    <published>{t1}</published>
    <title>MOSAIC: Tool-Using Agent Memory</title>
    <summary>We propose an agent memory benchmark with tool use and MCP.</summary>
    <author><name>Alice Smith</name></author>
    <author><name>Bob Jones</name></author>
    <category term="cs.AI" />
    <category term="cs.CL" />
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2612.10002v2</id>
    <published>{t2}</published>
    <title>Second Paper Inside Window</title>
    <summary>A paper about reinforcement learning and reasoning.</summary>
    <author><name>Carol</name></author>
    <category term="cs.LG" />
  </entry>
</feed>
"""


def test_parse_and_fetch_arxiv_papers() -> None:
    sample_atom = _make_sample_atom()
    parsed = parse_arxiv_atom(sample_atom)
    assert len(parsed) == 2
    assert parsed[0].arxiv_id == "2612.10001"
    assert parsed[0].authors == ["Alice Smith", "Bob Jones"]
    assert parsed[1].arxiv_id == "2612.10002"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=sample_atom)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    interests = [
        Interest(
            id="agent-tools",
            name="Agent 与工具调用",
            categories=["cs.AI"],
            keywords=["agent", "mcp"],
            weight=1.2,
        )
    ]
    papers = fetch_arxiv_papers(interests, lookback_hours=72, client=client)
    assert {p.arxiv_id for p in papers} == {"2612.10001", "2612.10002"}


def test_fetch_arxiv_papers_retries_read_timeout_and_skips_failed_batch() -> None:
    sample_atom = _make_sample_atom()
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params.get("search_query", "")
        calls.append(q)
        # First batch fails all 3 attempts with ReadTimeout -> should be skipped gracefully
        if "cat:cs.AI" in q:
            raise httpx.ReadTimeout("simulated timeout")
        # Second batch fails once then succeeds on retry
        if calls.count(q) == 1:
            raise httpx.ReadTimeout("transient timeout")
        return httpx.Response(200, text=sample_atom)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    interests = [
        Interest(
            id="multi-cat",
            name="Multi Cat",
            categories=["cs.AI", "cs.CL", "cs.CR", "cs.CV", "cs.LG"],
            keywords=["agent"],
            weight=1.0,
        )
    ]
    papers = fetch_arxiv_papers(interests, lookback_hours=72, client=client)
    assert {p.arxiv_id for p in papers} == {"2612.10001", "2612.10002"}
    assert sum(1 for q in calls if "cat:cs.AI" in q) == 3
    assert sum(1 for q in calls if "cat:cs.LG" in q) == 2


def test_fetch_hf_daily_and_merge_dedup() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        payload = [
            {
                "paper": {
                    "id": "2612.10001",
                    "title": "MOSAIC: Tool-Using Agent Memory",
                    "summary": "Agent memory benchmark",
                    "upvotes": 48,
                    "githubRepo": "https://github.com/org/mosaic",
                    "authors": [{"name": "Alice Smith"}],
                }
            }
        ]
        return httpx.Response(200, json=payload)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    hf_map = fetch_hf_daily_papers(days=1, client=client)
    assert hf_map["2612.10001"]["hf_upvotes"] == 48

    raw = [
        CandidatePaper(arxiv_id="2612.10001", title="MOSAIC", authors=["Alice"], abstract="agent"),
        CandidatePaper(arxiv_id="2612.10001", title="MOSAIC dup", authors=["Alice"], abstract="agent"),
        CandidatePaper(arxiv_id="2612.99999", title="Already Published", authors=["Bob"], abstract="x"),
    ]
    merged = merge_and_dedup(raw, hf_map, published_ids={"2612.99999"})
    assert len(merged) == 1
    assert merged[0].arxiv_id == "2612.10001"
    assert merged[0].hf_upvotes == 48
    assert merged[0].github_url == "https://github.com/org/mosaic"


class _FakeLLM:
    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self.chat = SimpleNamespace(
            completions=SimpleNamespace(create=self._create)
        )

    def _create(self, **kwargs):
        content = self._responses.pop(0) if self._responses else "[]"
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
        )


def test_coarse_rank_and_malformed_json_fallback() -> None:
    interests = [
        Interest(id="agent", name="Agent 与工具调用", categories=["cs.AI"], keywords=["agent", "mcp"], weight=1.2),
        Interest(id="rl", name="强化学习与推理", categories=["cs.LG"], keywords=["rl", "grpo"], weight=1.0),
    ]
    papers = [
        CandidatePaper(
            arxiv_id=f"2612.100{i:02d}",
            title=f"Agent MCP Paper {i}",
            authors=["A"],
            abstract="agent tool use mcp",
            categories=["cs.AI"],
            hf_upvotes=i * 5,
        )
        for i in range(1, 13)
    ]

    # Batch 1 returns valid JSON; batch 2 returns broken non-JSON -> must fallback cleanly
    valid_batch = json.dumps(
        [
            {
                "arxiv_id": f"2612.100{i:02d}",
                "innovation": 9,
                "practicality": 8,
                "relevance": 9,
                "primary_topic": "Agent 与工具调用",
                "reason_zh": f"亮点 {i}",
            }
            for i in range(1, 11)
        ]
    )
    llm = _FakeLLM([valid_batch, "NOT VALID JSON AT ALL"])
    ranked = coarse_rank_candidates(papers, interests, llm, "fast-model", top_k=10)
    assert len(ranked) == 10
    assert ranked[0].score >= ranked[-1].score
    assert all(p.primary_topic for p in ranked)


def test_select_top_papers_honors_pins_and_diversity_cap() -> None:
    # 12 candidates: 6 in Topic A (highest scores), 3 in Topic B, 2 in Topic C, 2 in Topic D
    candidates: list[CandidatePaper] = []
    for i in range(6):
        candidates.append(
            CandidatePaper(
                arxiv_id=f"2612.2000{i}",
                title=f"A{i}",
                authors=[],
                abstract="",
                primary_topic="Topic A",
                score=9.9 - i * 0.1,
            )
        )
    for i in range(3):
        candidates.append(
            CandidatePaper(
                arxiv_id=f"2612.2001{i}",
                title=f"B{i}",
                authors=[],
                abstract="",
                primary_topic="Topic B",
                score=8.5 - i * 0.1,
            )
        )
    for i in range(3):
        candidates.append(
            CandidatePaper(
                arxiv_id=f"2612.2002{i}",
                title=f"C{i}",
                authors=[],
                abstract="",
                primary_topic="Topic C",
                score=8.0 - i * 0.1,
            )
        )
    candidates.append(
        CandidatePaper(
            arxiv_id="2612.20099",
            title="Pinned Low Score",
            authors=[],
            abstract="",
            primary_topic="Topic D",
            score=5.0,
        )
    )

    selected = select_top_papers(
        candidates, active_topic_count=5, top_n=10, pinned_ids={"2612.20099"}
    )
    assert len(selected) == 10
    assert selected[0].arxiv_id == "2612.20099"
    topic_a_count = sum(1 for p in selected if p.primary_topic == "Topic A")
    assert topic_a_count <= 3


def test_worker_client_seeds_presets_when_empty() -> None:
    posted: list[dict] = []
    seeded = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal seeded
        assert request.headers["Authorization"] == "Bearer tok-123"
        if request.method == "GET" and request.url.path == "/api/interests":
            return httpx.Response(200, json={"interests": posted if seeded else []})
        if request.method == "POST" and request.url.path == "/api/interests":
            seeded = True
            body = json.loads(request.content.decode())
            posted.append(body)
            return httpx.Response(201, json={"interest": body})
        return httpx.Response(404)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    wc = WorkerClient("https://w.example.workers.dev", "tok-123", client=http)
    interests = wc.get_active_interests(seed_path=Path("config/interests.yaml"))
    assert len(interests) == 20
    assert len(posted) == 20
