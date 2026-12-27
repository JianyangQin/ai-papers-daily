from __future__ import annotations

from pathlib import Path
from typing import Any
import httpx

from pipeline.intel.models import (
    EnrichedIntelItem,
    IntelSource,
    SourceRunReport,
    load_preset_intel_sources,
)


class IntelWorkerClient:
    """HTTP client for Research Intel Network endpoints on Cloudflare Worker."""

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

    def get_sources(
        self,
        runtime: str | None = None,
        status: str | None = "active",
    ) -> list[IntelSource]:
        params: dict[str, str] = {}
        if runtime and runtime != "all":
            params["runtime"] = runtime
        if status:
            params["status"] = status
        resp = self._client.get(
            f"{self.base_url}/api/intel/sources",
            params=params,
            headers=self._headers(),
        )
        resp.raise_for_status()
        return [IntelSource.from_dict(s) for s in resp.json().get("sources", [])]

    def seed_sources_if_empty(
        self,
        seed_path: Path,
        runtime: str | None = None,
    ) -> list[IntelSource]:
        existing = self.get_sources(runtime=None, status=None)
        if not existing and seed_path.exists():
            presets = load_preset_intel_sources(seed_path)
            if presets:
                resp = self._client.post(
                    f"{self.base_url}/api/intel/sources",
                    json={"sources": [p.to_dict() for p in presets]},
                    headers=self._headers(),
                )
                resp.raise_for_status()
        return self.get_sources(runtime=runtime, status="active")

    def check_hashes(self, url_hashes: list[str]) -> dict[str, str]:
        if not url_hashes:
            return {}
        existing: dict[str, str] = {}
        for i in range(0, len(url_hashes), 400):
            chunk = url_hashes[i : i + 400]
            resp = self._client.post(
                f"{self.base_url}/api/intel/check-hashes",
                json={"url_hashes": chunk},
                headers=self._headers(),
            )
            resp.raise_for_status()
            existing.update(resp.json().get("existing", {}))
        return existing

    def get_recent_items(self, days: int = 7, limit: int = 200) -> list[dict[str, Any]]:
        resp = self._client.get(
            f"{self.base_url}/api/intel/items",
            params={"days": days, "limit": limit},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return list(resp.json().get("items", []))

    def get_recent_papers(self, limit: int = 150) -> list[dict[str, Any]]:
        resp = self._client.get(
            f"{self.base_url}/api/papers",
            params={"limit": limit, "offset": 0},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return list(resp.json().get("papers", []))

    def ingest(
        self,
        items: list[EnrichedIntelItem],
        source_statuses: list[SourceRunReport],
        notify_feishu: bool = True,
    ) -> dict[str, Any]:
        resp = self._client.post(
            f"{self.base_url}/api/intel/ingest",
            json={
                "items": [it.to_ingest_dict() for it in items],
                "source_statuses": [s.to_dict() for s in source_statuses],
                "notify_feishu": notify_feishu,
            },
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()

    def get_public_snapshot(self) -> dict[str, Any]:
        resp = self._client.get(f"{self.base_url}/public/intel/snapshot")
        resp.raise_for_status()
        return resp.json()

    def ingest_job_snapshots(self, snapshots: list[dict[str, Any]]) -> dict[str, Any]:
        if not snapshots:
            return {"saved": 0}
        resp = self._client.post(
            f"{self.base_url}/api/intel/jobs/ingest",
            json={"snapshots": snapshots},
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()

    def save_synthesis_report(self, report: dict[str, Any]) -> dict[str, Any]:
        resp = self._client.post(
            f"{self.base_url}/api/intel/synthesis",
            json=report,
            headers=self._headers(),
        )
        resp.raise_for_status()
        return resp.json()
