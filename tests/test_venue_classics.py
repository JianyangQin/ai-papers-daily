from __future__ import annotations

import httpx

from pipeline.fetchers.venue_classics import fetch_top_venue_papers, reconstruct_abstract
from pipeline.models import Interest


def test_reconstruct_abstract_restores_word_order():
    inv = {"LLM": [0], "safety": [1], "training": [2], "fails": [3], "under": [4], "jailbreaks": [5]}
    assert reconstruct_abstract(inv) == "LLM safety training fails under jailbreaks"


def test_fetch_top_venue_papers_extracts_arxiv_id_and_skips_published():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "title": "Jailbroken: How Does LLM Safety Training Fail?",
                        "doi": "https://doi.org/10.48550/arxiv.2307.02483",
                        "cited_by_count": 3201,
                        "publication_date": "2023-07-05",
                        "locations": [
                            {
                                "landing_page_url": "http://arxiv.org/abs/2307.02483",
                                "source": {"display_name": "arXiv"},
                            },
                            {
                                "landing_page_url": "https://proceedings.neurips.cc/paper",
                                "source": {"display_name": "NeurIPS"},
                            },
                        ],
                        "authorships": [{"author": {"display_name": "Alexander Wei"}}],
                        "abstract_inverted_index": {
                            "We": [0],
                            "study": [1],
                            "why": [2],
                            "safety": [3],
                            "trained": [4],
                            "language": [5],
                            "models": [6],
                            "remain": [7],
                            "vulnerable": [8],
                            "to": [9],
                            "adversarial": [10],
                            "jailbreak": [11],
                            "attacks": [12],
                            "across": [13],
                            "benchmarks": [14],
                        },
                    },
                    {
                        "title": "Already Published Paper",
                        "doi": "https://doi.org/10.48550/arxiv.2401.00001",
                        "cited_by_count": 500,
                        "publication_date": "2024-01-01",
                        "locations": [],
                        "authorships": [],
                        "abstract_inverted_index": {"Already": [0], "published": [1], "paper": [2] * 1},
                    },
                ]
            },
        )

    interests = [
        Interest(
            id="agent-safety",
            name="Agent 安全",
            categories=["cs.CR"],
            keywords=["jailbreak", "safety"],
        )
    ]
    client = httpx.Client(transport=httpx.MockTransport(handler))
    papers = fetch_top_venue_papers(
        interests,
        published_ids={"2401.00001"},
        target_count=5,
        client=client,
        seed=42,
    )
    assert len(papers) == 1
    assert papers[0].arxiv_id == "2307.02483"
    assert papers[0].authors == ["Alexander Wei"]
    assert any("NeurIPS" in m and "3201" in m for m in papers[0].matched_affiliations)
