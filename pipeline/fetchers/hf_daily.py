from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
import httpx

from pipeline.models import normalize_arxiv_id

HF_DAILY_URL = "https://huggingface.co/api/daily_papers"


def fetch_hf_daily_papers(
    days: int = 2,
    client: httpx.Client | None = None,
    ref_date: datetime | None = None,
) -> dict[str, dict[str, Any]]:
    """Fetch recent HuggingFace Daily Papers keyed by canonical arxiv_id."""
    own_client = client is None
    http = client or httpx.Client(timeout=20.0, follow_redirects=True)
    anchor = ref_date or datetime.now(timezone.utc)
    result: dict[str, dict[str, Any]] = {}

    try:
        for offset in range(max(days, 1)):
            day_str = (anchor - timedelta(days=offset)).strftime("%Y-%m-%d")
            try:
                resp = http.get(HF_DAILY_URL, params={"date": day_str})
                if resp.status_code != 200:
                    continue
                items = resp.json()
            except Exception:
                continue

            if not isinstance(items, list):
                continue

            for entry in items:
                paper = entry.get("paper") if isinstance(entry, dict) else None
                if not isinstance(paper, dict):
                    continue
                raw_id = str(paper.get("id") or "")
                try:
                    arxiv_id = normalize_arxiv_id(raw_id)
                except ValueError:
                    continue

                upvotes = int(paper.get("upvotes") or entry.get("numUpvotes") or 0)
                github_url = str(paper.get("githubRepo") or entry.get("githubRepo") or "")
                authors = [
                    str(a.get("name", "")).strip()
                    for a in paper.get("authors", [])
                    if isinstance(a, dict) and a.get("name")
                ]

                prev = result.get(arxiv_id)
                if prev is None or upvotes > prev["hf_upvotes"]:
                    result[arxiv_id] = {
                        "arxiv_id": arxiv_id,
                        "title": str(paper.get("title") or "").strip(),
                        "abstract": str(paper.get("summary") or "").strip(),
                        "authors": authors,
                        "hf_upvotes": upvotes,
                        "github_url": github_url,
                    }
    finally:
        if own_client:
            http.close()

    return result
