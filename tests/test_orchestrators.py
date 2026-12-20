from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from pipeline.config import Settings
from pipeline.discover_interests import run_discover_interests
from pipeline.feishu_card import build_daily_card_json, render_wechat_digest
from pipeline.models import CandidatePaper, ExtractedPaper, Interest, PublishedPaper
from pipeline.run_daily import _discover_local_arxiv_ids, run_daily_pipeline
from pipeline.run_submit import run_submit_pipeline


class _FakeWorkerClient:
    def __init__(self, interests: list[Interest], existing_ids: set[str] | None = None) -> None:
        self.interests = list(interests)
        self.existing_ids = set(existing_ids or set())
        self.ingested_candidates: list[CandidatePaper] = []
        self.ingested_papers: list[PublishedPaper] = []
        self.created_interests: list[Interest] = []

    def get_active_interests(self, seed_path: Path | None = None) -> list[Interest]:
        return [i for i in self.interests if i.status == "active"]

    def get_interests(self, status: str | None = None) -> list[Interest]:
        if status:
            return [i for i in self.interests if i.status == status]
        return list(self.interests)

    def get_published_arxiv_ids(self, limit: int = 200) -> set[str]:
        return set(self.existing_ids)

    def ingest_candidates(self, batch_date: str, candidates: list[CandidatePaper]) -> dict:
        self.ingested_candidates = list(candidates)
        return {"upserted": len(candidates)}

    def get_candidates(self, batch_date: str) -> list[CandidatePaper]:
        return list(self.ingested_candidates)

    def ingest_papers(self, papers: list[PublishedPaper]) -> dict:
        self.ingested_papers.extend(papers)
        return {"upserted": len(papers)}

    def get_leaderboard(self, period: str = "week") -> dict:
        return {
            "hot_papers": [
                {
                    "paper_id": "20261220_2612.10001",
                    "title_zh": "具身世界模型新基准",
                    "topic": "多模态与 VLM",
                    "open_users": 12,
                },
                {
                    "paper_id": "20261220_2612.10002",
                    "title_zh": "端到端机器人世界模型规划",
                    "topic": "多模态与 VLM",
                    "open_users": 9,
                },
            ]
        }

    def create_interest(self, interest: Interest) -> Interest:
        self.created_interests.append(interest)
        self.interests.append(interest)
        return interest


def _make_settings(tmp_path: Path, selection_mode: str = "auto", auto_activate: bool = False) -> Settings:
    return Settings(
        openai_api_key="sk-test",
        worker_base_url="https://worker.example.workers.dev",
        worker_api_token="tok-123",
        site_base_url="https://papers.example.com",
        feishu_app_id="cli_test",
        feishu_app_secret="sec_test",
        feishu_chat_id="oc_chat",
        daily_top_n=10,
        candidate_pool_size=25,
        selection_mode=selection_mode,
        auto_activate_interests=auto_activate,
        papers_dir=tmp_path / "papers",
    )


def _sample_candidates(n: int = 12) -> list[CandidatePaper]:
    topics = ["Agent 与工具调用", "强化学习与推理", "多模态与 VLM", "代码智能体与工程实践"]
    return [
        CandidatePaper(
            arxiv_id=f"2612.100{i:02d}",
            title=f"Paper Title {i}",
            authors=["Author A"],
            abstract=f"Abstract for paper {i}",
            primary_topic=topics[i % len(topics)],
            score=10.0 - i * 0.2,
            reason_zh=f"推荐理由 {i}",
        )
        for i in range(1, n + 1)
    ]


def _fake_writer_llm_factory(fail_arxiv_ids: set[str] | None = None):
    fails = fail_arxiv_ids or set()

    def _create(**kwargs):
        prompt = kwargs["messages"][0]["content"]
        for fid in fails:
            if fid in prompt:
                raise RuntimeError(f"Simulated LLM failure on {fid}")
        # Extract arxiv_id from prompt for unique title
        title_line = "# 深度解读测试论文"
        for line in prompt.splitlines():
            if line.startswith("- 英文标题:"):
                title_line = f"# 解读：{line.split(':', 1)[1].strip()}"
                break
        body = (
            f"{title_line}\n\n"
            "> **核心摘要**：这是自动生成的测试核心摘要。\n\n"
            "## 论文信息\n\n- **标题**：Test\n\n## 一、核心方法\n\n细节说明。"
        )
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=body))]
        )

    return SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=_create)))


def test_run_daily_promotes_fallback_on_failure_and_generates_wechat_digest(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    interests = [
        Interest(id=f"t{i}", name=name, categories=["cs.AI"], keywords=["ai"])
        for i, name in enumerate(["Agent 与工具调用", "强化学习与推理", "多模态与 VLM", "代码智能体与工程实践"])
    ]
    worker = _FakeWorkerClient(interests)
    sent_cards: list[dict] = []

    candidates = _sample_candidates(12)

    published = run_daily_pipeline(
        settings=settings,
        batch_date="2026-12-20",
        dry_run=False,
        worker_client=worker,
        llm_client=_fake_writer_llm_factory(fail_arxiv_ids={"2612.10003"}),
        fetch_candidates_fn=lambda _ints: candidates,
        rank_candidates_fn=lambda cands, _ints: cands,
        extract_fn=lambda aid: ExtractedPaper(arxiv_id=aid, source_format="html", full_text="body text"),
        send_card_fn=lambda card: sent_cards.append(card) or "om_daily_1",
    )

    # Candidate #3 failed -> candidate #11 promoted -> still delivers 10 complete papers!
    assert len(published) == 10
    assert "2612.10003" not in {p.arxiv_id for p in published}
    assert "2612.10011" in {p.arxiv_id for p in published}
    assert len(worker.ingested_papers) == 10
    assert len(sent_cards) == 1

    # Check Markdown files & WeChat plain-text digest written
    md_files = list((tmp_path / "papers" / "202612").glob("*.md"))
    assert len(md_files) == 10
    digest_path = tmp_path / "papers" / "digests" / "2026-12-20.txt"
    assert digest_path.exists()
    digest_text = digest_path.read_text(encoding="utf-8")
    assert "?src=wechat" in digest_text
    assert "2026-12-20" in digest_text


def test_run_daily_review_mode_and_resume_from_candidates(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, selection_mode="review")
    interests = [
        Interest(id="a", name="Agent 与工具调用", categories=["cs.AI"], keywords=["agent"])
    ]
    worker = _FakeWorkerClient(interests)
    sent_cards: list[dict] = []
    candidates = _sample_candidates(12)

    # Pass 1: review mode ingests candidates, pushes picker card, writes nothing
    res1 = run_daily_pipeline(
        settings=settings,
        batch_date="2026-12-20",
        from_candidates=False,
        worker_client=worker,
        llm_client=_fake_writer_llm_factory(),
        fetch_candidates_fn=lambda _ints: candidates,
        rank_candidates_fn=lambda cands, _ints: cands,
        extract_fn=lambda aid: ExtractedPaper(arxiv_id=aid, source_format="html", full_text="body"),
        send_card_fn=lambda card: sent_cards.append(card) or "om_pick",
    )
    assert res1 == []
    assert len(worker.ingested_candidates) == 12
    assert len(sent_cards) == 1
    assert "候选池" in json.dumps(sent_cards[0], ensure_ascii=False)

    # Simulate human pinning candidate #12
    worker.ingested_candidates[-1].status = "selected"

    # Pass 2: resume from_candidates=True honors pin and publishes 10 papers
    res2 = run_daily_pipeline(
        settings=settings,
        batch_date="2026-12-20",
        from_candidates=True,
        worker_client=worker,
        llm_client=_fake_writer_llm_factory(),
        extract_fn=lambda aid: ExtractedPaper(arxiv_id=aid, source_format="html", full_text="body"),
        send_card_fn=lambda card: sent_cards.append(card) or "om_daily",
    )
    assert len(res2) == 10
    assert res2[0].arxiv_id == "2612.10012"


def test_run_daily_dry_run_has_no_side_effects(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    interests = [Interest(id="a", name="Agent 与工具调用", categories=["cs.AI"], keywords=["agent"])]
    worker = _FakeWorkerClient(interests)
    sent_cards: list[dict] = []

    res = run_daily_pipeline(
        settings=settings,
        batch_date="2026-12-20",
        dry_run=True,
        worker_client=worker,
        llm_client=_fake_writer_llm_factory(),
        fetch_candidates_fn=lambda _ints: _sample_candidates(10),
        rank_candidates_fn=lambda cands, _ints: cands,
        extract_fn=lambda aid: ExtractedPaper(arxiv_id=aid, source_format="html", full_text="body"),
        send_card_fn=lambda card: sent_cards.append(card) or "om_x",
    )
    assert len(res) == 10
    assert worker.ingested_papers == []
    assert worker.ingested_candidates == []
    assert sent_cards == []
    assert not (tmp_path / "papers").exists()


def test_run_submit_and_discover_interests(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, auto_activate=False)
    interests = [
        Interest(id="multimodal-vlm", name="多模态与 VLM", categories=["cs.CV"], keywords=["vlm"])
    ]
    worker = _FakeWorkerClient(interests)
    sent_cards: list[dict] = []

    pub = run_submit_pipeline(
        settings=settings,
        arxiv_url_or_id="https://arxiv.org/abs/2612.27226v1",
        topic="多模态与 VLM",
        submitted_by="ou_alice",
        push_feishu=True,
        batch_date="2026-12-20",
        worker_client=worker,
        llm_client=_fake_writer_llm_factory(),
        fetch_single_fn=lambda aid: CandidatePaper(
            arxiv_id=aid, title="MOSAIC Paper", authors=["A"], abstract="abs"
        ),
        extract_fn=lambda aid: ExtractedPaper(arxiv_id=aid, source_format="html", full_text="body"),
        send_card_fn=lambda card: sent_cards.append(card) or "om_single",
    )
    assert pub.arxiv_id == "2612.27226"
    assert pub.source_type == "manual"
    assert len(worker.ingested_papers) == 1
    assert len(sent_cards) == 1

    # Weekly interest discovery
    disc_llm = SimpleNamespace(
        chat=SimpleNamespace(
            completions=SimpleNamespace(
                create=lambda **kwargs: SimpleNamespace(
                    choices=[
                        SimpleNamespace(
                            message=SimpleNamespace(
                                content=json.dumps(
                                    [
                                        {
                                            "id": "multimodal-vlm",
                                            "name": "多模态与 VLM",
                                            "categories": ["cs.CV"],
                                            "keywords": ["vlm"],
                                        },
                                        {
                                            "id": "world-models",
                                            "name": "具身世界模型",
                                            "categories": ["cs.RO", "cs.CV"],
                                            "keywords": ["world model", "embodied"],
                                        },
                                    ],
                                    ensure_ascii=False,
                                )
                            )
                        )
                    ]
                )
            )
        )
    )
    discovered = run_discover_interests(settings, worker_client=worker, llm_client=disc_llm)
    assert len(discovered) == 1
    assert discovered[0].id == "world-models"
    assert discovered[0].source == "auto"
    assert discovered[0].status == "suggested"


def test_card_and_digest_helpers() -> None:
    p = PublishedPaper(
        paper_id="20261220_2612.27226",
        arxiv_id="2612.27226",
        title="MOSAIC",
        title_zh="MOSAIC：迟到指令记忆",
        topic="多模态与 VLM",
        published_date="2026-12-20",
        site_url="https://papers.example.com/202612/stem/",
        arxiv_url="https://arxiv.org/abs/2612.27226",
        summary_short="拆解记忆检索与执行",
    )
    card = build_daily_card_json("2026-12-20", [p], "https://w.dev", "https://site.dev")
    assert card["schema"] == "2.0"
    assert "https://w.dev/r/20261220_2612.27226?src=feishu" in json.dumps(card)
    digest = render_wechat_digest("2026-12-20", [p], "https://w.dev")
    assert "https://w.dev/r/20261220_2612.27226?src=wechat" in digest


def test_discover_local_arxiv_ids_handles_legacy_ids_from_frontmatter(tmp_path: Path) -> None:
    md_path = tmp_path / "202612" / "20261220_legacy_hep-th_9901001.md"
    md_path.parent.mkdir(parents=True)
    md_path.write_text(
        "---\npaper_id: 20261220_hep-th/9901001\narxiv_id: hep-th/9901001\n---\n\n# Legacy\n",
        encoding="utf-8",
    )
    assert _discover_local_arxiv_ids(tmp_path) == {"hep-th/9901001"}
