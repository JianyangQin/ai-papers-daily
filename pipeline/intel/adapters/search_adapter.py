from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import os
import re
from urllib.parse import quote_plus
from bs4 import BeautifulSoup
import feedparser
import httpx

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1

_ZH_RE = re.compile(r"[\u4e00-\u9fff]")


def _strip_html(raw: str) -> str:
    if not raw or "<" not in raw:
        return " ".join((raw or "").split())
    soup = BeautifulSoup(raw, "html.parser")
    return " ".join(soup.get_text(" ", strip=True).split())


def _pub_iso(raw: str | None) -> str:
    if raw:
        try:
            dt = parsedate_to_datetime(str(raw))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except Exception:
            pass
    return datetime.now(timezone.utc).isoformat()


class SearchAdapter(BaseAdapter):
    """Public web/news search via Serper/Tavily when keyed, or zero-key Google News RSS fallback."""

    name = "web_search"

    def __init__(self, http_client: httpx.Client | None = None) -> None:
        self._http = http_client

    def _fetch_google_news_rss(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        max_items: int,
        client: httpx.Client,
    ) -> list[RawPost]:
        query = source.target.strip()
        is_zh = bool(_ZH_RE.search(query)) or str(source.rules.get("lang", "")).lower().startswith("zh")
        if is_zh:
            rss_url = f"https://news.google.com/rss/search?q={quote_plus(query)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
        else:
            rss_url = f"https://news.google.com/rss/search?q={quote_plus(query)}&hl=en-US&gl=US&ceid=US:en"

        resp = client.get(rss_url, headers={"User-Agent": "Mozilla/5.0"})
        resp.raise_for_status()
        parsed = feedparser.parse(resp.text)

        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]
        posts: list[RawPost] = []
        for entry in parsed.entries:
            if len(posts) >= max_items:
                break
            title = str(entry.get("title") or "").strip()
            link = str(entry.get("link") or "").strip()
            if not title or not link:
                continue
            if exclude_kws and any(bad in title.lower() for bad in exclude_kws):
                continue
            norm = normalize_url(link)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue
            summary = _strip_html(str(entry.get("summary") or entry.get("description") or title))
            src_obj = entry.get("source")
            pub_org = (
                str(src_obj.get("title") or "") if isinstance(src_obj, dict) else ""
            ) or source.name
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel,
                    default_category=source.default_category,
                    title=title,
                    url=norm,
                    url_hash=uhash,
                    content=summary[:6000],
                    published_at=_pub_iso(entry.get("published")),
                    author_or_org=pub_org,
                    region=source.region,
                    sub_type=str(source.rules.get("sub_type", "news_search")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint=str(source.rules.get("funder")) if source.rules.get("funder") else None,
                )
            )
        return posts

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        serper_key = os.environ.get("SERPER_API_KEY", "").strip()
        tavily_key = os.environ.get("TAVILY_API_KEY", "").strip()
        max_items = int(source.rules.get("max_items_per_run", 6))
        client = self._http or httpx.Client(timeout=20.0, follow_redirects=True)
        owns = self._http is None

        try:
            if not serper_key and not tavily_key:
                posts = self._fetch_google_news_rss(source, seen_hashes, max_items, client)
                return AdapterFetchResult(posts=posts, ok=True, health_status="ok")

            raw_results: list[dict] = []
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
                        region=source.region,
                        sub_type=str(source.rules.get("sub_type", "web_backfill")),
                        source_weight=source.weight,
                        preset_topics=list(source.topics),
                    )
                )
            return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
        finally:
            if owns:
                client.close()
