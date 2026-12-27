from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from bs4 import BeautifulSoup
import feedparser

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


def _entry_published_iso(entry: dict) -> str:
    for key in ("published", "updated"):
        raw = entry.get(key)
        if not raw:
            continue
        try:
            dt = parsedate_to_datetime(str(raw))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except Exception:
            if len(str(raw)) >= 10:
                return str(raw)
    return datetime.now(timezone.utc).isoformat()


def _strip_html(raw: str) -> str:
    if not raw:
        return ""
    if "<" not in raw:
        return " ".join(raw.split())
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(["script", "style", "iframe"]):
        tag.decompose()
    return " ".join(soup.get_text(" ", strip=True).split())


def _entry_content(entry: dict) -> str:
    content_list = entry.get("content") or []
    raw = ""
    if content_list and isinstance(content_list, list):
        val = content_list[0].get("value", "")
        if val:
            raw = str(val)
    if not raw:
        raw = str(entry.get("summary") or entry.get("description") or "")
    return _strip_html(raw)


class RssAdapter(BaseAdapter):
    """Fetches standard RSS/Atom feeds (official AI lab blogs, podcasts, local wewe-rss/RSSHub)."""

    name = "rss"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        headers: dict[str, str] = {}
        if source.etag:
            headers["If-None-Match"] = source.etag

        is_local = source.runtime == "local"
        resp = guard.polite_get(
            source.target,
            extra_headers=headers,
            check_robots_txt=not is_local,
        )
        if resp.status_code == 304:
            return AdapterFetchResult(posts=[], etag=source.etag)

        parsed = feedparser.parse(resp.text)
        max_items = int(source.rules.get("max_items_per_run", 10))
        sub_type = str(source.rules.get("sub_type", ""))
        posts: list[RawPost] = []

        for entry in parsed.entries:
            if len(posts) >= max_items:
                break
            link = str(entry.get("link") or "").strip()
            title = str(entry.get("title") or "").strip()
            if not link or not title:
                continue
            uhash = url_sha1(link)
            if uhash in seen_hashes:
                continue
            author = str(entry.get("author") or source.name).strip()
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel,
                    default_category=source.default_category,
                    title=title,
                    url=normalize_url(link),
                    url_hash=uhash,
                    content=_entry_content(entry)[:12000],
                    published_at=_entry_published_iso(entry),
                    author_or_org=author,
                    region=source.region,
                    sub_type=sub_type,
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                )
            )

        return AdapterFetchResult(
            posts=posts,
            etag=resp.headers.get("etag") or source.etag,
        )
