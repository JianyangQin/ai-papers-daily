from pathlib import Path
import pytest

from pipeline.config import Settings, load_preset_interests
from pipeline.models import (
    build_site_url,
    make_article_stem,
    make_paper_id,
    normalize_arxiv_id,
)


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("2612.27226", "2612.27226"),
        ("2612.27226v2", "2612.27226"),
        ("arXiv:2612.27226v1", "2612.27226"),
        ("https://arxiv.org/abs/2612.27226v3", "2612.27226"),
        ("https://arxiv.org/pdf/2612.27226v2.pdf", "2612.27226"),
        ("https://arxiv.org/html/2612.27226v1/", "2612.27226"),
        ("hep-th/9901001v2", "hep-th/9901001"),
    ],
)
def test_normalize_arxiv_id(raw: str, expected: str) -> None:
    assert normalize_arxiv_id(raw) == expected


def test_normalize_arxiv_id_rejects_invalid() -> None:
    with pytest.raises(ValueError):
        normalize_arxiv_id("https://example.com/not-arxiv")


def test_paper_id_and_site_url() -> None:
    assert make_paper_id("2026-12-20", "2612.27226v1") == "20261220_2612.27226"
    stem = make_article_stem(
        "2026-12-20", "MOSAIC: Benchmarking Late-Bound Robots", "2612.27226"
    )
    assert stem == "20261220_mosaic_benchmarking_late_bound_2612.27226"
    assert (
        build_site_url("https://papers.example.com/", "2026-12-20", stem)
        == "https://papers.example.com/202612/20261220_mosaic_benchmarking_late_bound_2612.27226/"
    )


def test_load_preset_interests() -> None:
    interests = load_preset_interests(Path("config/interests.yaml"))
    assert len(interests) == 20
    assert all(i.status == "active" and i.source == "preset" for i in interests)
    assert all(i.categories and i.keywords for i in interests)


def test_settings_from_env_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("WORKER_BASE_URL", "https://w.example.workers.dev/")
    monkeypatch.setenv("WORKER_API_TOKEN", "tok-123")
    monkeypatch.setenv("SITE_BASE_URL", "https://papers.pages.dev/")
    cfg = Settings.from_env()
    assert cfg.daily_top_n == 10
    assert cfg.candidate_pool_size == 25
    assert cfg.selection_mode == "auto"
    assert cfg.worker_base_url == "https://w.example.workers.dev"
    assert cfg.site_base_url == "https://papers.pages.dev"


def test_settings_from_env_treats_empty_strings_as_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("OPENAI_BASE_URL", "")
    monkeypatch.setenv("FAST_MODEL", "   ")
    monkeypatch.setenv("WRITER_MODEL", "")
    monkeypatch.setenv("DAILY_TOP_N", "")
    monkeypatch.setenv("SELECTION_MODE", "")
    cfg = Settings.from_env()
    assert cfg.openai_base_url == "https://api.openai.com/v1"
    assert cfg.fast_model == "gpt-4o-mini"
    assert cfg.writer_model == "gpt-4o"
    assert cfg.daily_top_n == 10
    assert cfg.selection_mode == "auto"
