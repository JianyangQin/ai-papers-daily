from __future__ import annotations

from typing import Any
import httpx

from pipeline.cyber.models import CyberTopic


class CyberWorkerClient:
    """Thin HTTP client syncing curriculum topics and published lessons with Worker D1."""

    def __init__(self, base_url: str, api_token: str, timeout: float = 30.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.headers = {
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
        }
        self._client = httpx.Client(timeout=timeout)

    def close(self) -> None:
        self._client.close()

    def list_topics(self, status: str | None = None) -> list[CyberTopic]:
        params = {"status": status} if status else None
        resp = self._client.get(
            f"{self.base_url}/api/cyber/topics",
            headers=self.headers,
            params=params,
        )
        resp.raise_for_status()
        rows = resp.json().get("topics") or []
        return [
            CyberTopic(
                id=str(r["id"]),
                lesson_no=int(r["lesson_no"]),
                stage=str(r["stage"]),
                stage_label=str(r["stage_label"]),
                module=str(r["module"]),
                title=str(r["title"]),
                objectives=[str(x) for x in (r.get("objectives") or [])],
                status=str(r.get("status") or "pending"),
            )
            for r in rows
        ]

    def seed_topics(self, topics: list[CyberTopic]) -> int:
        if not topics:
            return 0
        resp = self._client.post(
            f"{self.base_url}/api/cyber/topics",
            headers=self.headers,
            json={"topics": [t.to_api_payload() for t in topics]},
            timeout=60.0,
        )
        resp.raise_for_status()
        return int(resp.json().get("upserted") or 0)

    def upsert_lesson(self, payload: dict[str, Any]) -> dict[str, Any]:
        resp = self._client.post(
            f"{self.base_url}/api/cyber/lessons",
            headers=self.headers,
            json=payload,
        )
        resp.raise_for_status()
        return resp.json().get("lesson") or {}
