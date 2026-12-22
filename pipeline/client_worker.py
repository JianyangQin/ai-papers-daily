from __future__ import annotations

from pathlib import Path
from typing import Any
import httpx

from pipeline.config import load_preset_interests, load_preset_watchlist
from pipeline.models import CandidatePaper, Interest, PublishedPaper, TrackedEntity


class WorkerClient:
    """HTTP client for the Cloudflare Worker REST API."""

    def __init__(
        self,
        base_url: str,
        api_token: str,
        client: httpx.Client | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_token = api_token
        self._client = client or httpx.Client(timeout=timeout)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.api_token}",
            "Content-Type": "application/json",
        }

    def get_interests(self, status: str | None = None) -> list[Interest]:
        params = {"status": status} if status else {}
        resp = self._client.get(
            f"{self.base_url}/api/interests",
            params=params,
            headers=self._headers(),
        )
        resp.raise_for_status()
        data = resp.json()
        return [Interest.from_dict(item) for item in data.get("interests", [])]

    def create_interest(self, interest: Interest) -> Interest:
        resp = self._client.post(
            f"{self.base_url}/api/interests",
            json=interest.to_dict(),
            headers=self._headers(),
        )
        resp.raise_for_status()
        return Interest.from_dict(resp.json()["interest"])

    def get_active_interests(self, seed_path: Path | None = None) -> list[Interest]:
        active = self.get_interests(status="active")
        if active or seed_path is None or not seed_path.exists():
            return active

        # Only seed if D1 has zero interests at all (cold start)
        all_existing = self.get_interests()
        if all_existing:
            return []

        presets = load_preset_interests(seed_path)
        for item in presets:
            self.create_interest(item)
        return self.get_interests(status="active")

    def get_watchlist(
        self, kind: str | None = None, status: str | None = None
    ) -> list[TrackedEntity]:
        params: dict[str, str] = {}
        if kind:
            params["kind"] = kind
        if status:
            params["status"] = status
        resp = self._client.get(
            f"{self.base_url}/api/watchlist",
            params=params,
            headers=self._headers(),
        )
        resp.raise_for_status()
        data = resp.json()
        return [TrackedEntity.from_dict(item) for item in data.get("items", [])]

    def create_tracked_entity(self, entity: TrackedEntity) -> TrackedEntity:
        resp = self._client.post(
            f"{self.base_url}/api/watchlist",
            json=entity.to_dict(),
            headers=self._headers(),
        )
        resp.raise_for_status()
        return TrackedEntity.from_dict(resp.json()["item"])

    def get_active_watchlist(self, seed_path: Path | None = None) -> list[TrackedEntity]:
        active = self.get_watchlist(status="active")
        if active or seed_path is None or not seed_path.exists():
            return active

        all_existing = self.get_watchlist()
        if all_existing:
            return []

        for item in load_preset_watchlist(seed_path):
            self.create_tracked_entity(item)
        return self.get_watchlist(status="active")

    def get_published_arxiv_ids(self, page_size: int = 200) -> set[str]:
        ids: set[str] = set()
        offset = 0
        while True:
            resp = self._client.get(
                f"{self.base_url}/api/papers",
                params={"limit": page_size, "offset": offset},
                headers=self._headers(),
            )
            resp.raise_for_status()
            papers = resp.json().get("papers", [])
            for p in papers:
                if p.get("arxiv_id"):
                    ids.add(str(p["arxiv_id"]))
            if len(papers) < page_size:
                break
            offset += page_size
        return ids

    def ingest_candidates(self, batch_date: str, candidates: list[CandidatePaper]) -> dict[str, Any]:
        resp = self._client.post(
            f"{self.base_url}/api/candidates/ingest",
            json={
                "batch_date": batch_date,
                "candidates": [c.to_dict() for c in candidates],
            },
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()

    def get_candidates(self, batch_date: str) -> list[CandidatePaper]:
        resp = self._client.get(
            f"{self.base_url}/api/candidates",
            params={"date": batch_date},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return [CandidatePaper.from_dict(item) for item in resp.json().get("candidates", [])]

    def ingest_papers(self, papers: list[PublishedPaper]) -> dict[str, Any]:
        resp = self._client.post(
            f"{self.base_url}/api/papers/ingest",
            json={"papers": [p.to_dict() for p in papers]},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()

    def get_leaderboard(self, period: str = "week", hot_limit: int = 20) -> dict[str, Any]:
        resp = self._client.get(
            f"{self.base_url}/api/stats/leaderboard",
            params={"period": period, "hot_limit": hot_limit},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()
