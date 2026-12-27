from __future__ import annotations

from datetime import datetime, timezone
import os
import httpx

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


class SearchAdapter(BaseAdapter):
    """Optional public web-search backfill via Serper / Tavily API keys (gracefully skips if unset)."""

    name = "web_search"

    def __init__(self, http_client: httpx.Client | None = None) -> None:
        self._http = http_client

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        serper_key = os.environ.get("SERPER_API_KEY", "").strip()
        tavily_key = os.environ.get("TAVILY_API_KEY", "").strip()
        if not serper_key and not tavily_key:
            return AdapterFetchResult(posts=[], ok=True, health_status="idle")

        max_items = int(source.rules.get("max_items_per_run", 6))
        client = self._http or httpx.Client(timeout=20.0)
        owns = self._http is None
        raw_results: list[dict] = []

        try:
            if serper_key:
                resp = client.post(
                    "https://google.serper.dev/search",
                    headers={"X-API-KEY": serper_key, "Content-Type": "application/json"},
                    json={"q": source.target, "num": max_items, "tbs": "qdr:w"},
                )
                resp.raise_for_status()
                raw_results = resp.json().get("organic", [])
            elif tavily_key:
                resp = client.post(
                    "https://api.tavily.com/search",
                    json={
                        "api_key": tavily_key,
                        "query": source.target,
                        "max_results": max_items,
                        "days": 7,
                    },
                )
                resp.raise_for_status()
                raw_results = resp.json().get("results", [])
        finally:
            if owns:
                client.close()

        posts: list[RawPost] = []
        now_iso = datetime.now(timezone.utc).isoformat()
        for item in raw_results[:max_items]:
            url = str(item.get("link") or item.get("url") or "").strip()
            title = str(item.get("title") or "").strip()
            snippet = str(item.get("snippet") or item.get("content") or "").strip()
            if not url or not title:
                continue
            try:
                guard.validate_url(url)
            except Exception:
                continue
            norm = normalize_url(url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel,
                    default_category=source.default_category,
                    title=title,
                    url=norm,
                    url_hash=uhash,
                    content=snippet[:6000],
                    published_at=now_iso,
                    author_or_org=source.name,
                    sub_type=str(source.rules.get("sub_type", "web_backfill")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                )
            )
        return AdapterFetchResult(posts=posts)
