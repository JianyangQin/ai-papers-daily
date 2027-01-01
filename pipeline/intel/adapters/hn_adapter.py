from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from bs4 import BeautifulSoup

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


def _strip_html(raw: str) -> str:
    if not raw:
        return ""
    return " ".join(BeautifulSoup(raw, "html.parser").get_text(" ", strip=True).split())


class HackerNewsAdapter(BaseAdapter):
    """Fetches high-signal Show HN / Ask HN / tech discussions via the public Algolia HN API."""

    name = "hackernews"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        query = source.target.strip()
        tags = str(source.rules.get("tags") or "(show_hn,ask_hn)").strip()
        min_points = int(source.rules.get("min_points", 40))
        lookback_days = int(source.rules.get("lookback_days", 14))
        max_items = int(source.rules.get("max_items_per_run", 6))
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]

        since_ts = int((datetime.now(timezone.utc) - timedelta(days=lookback_days)).timestamp())
        params = {
            "query": query,
            "tags": tags,
            "numericFilters": f"points>{min_points},created_at_i>{since_ts}",
            "hitsPerPage": str(min(max_items * 3, 30)),
        }
        api_url = f"https://hn.algolia.com/api/v1/search?{urlencode(params)}"

        resp = guard.polite_get(api_url)
        try:
            payload = resp.json()
        except Exception as exc:
            return AdapterFetchResult(
                posts=[],
                ok=False,
                health_status="warn",
                error=f"Invalid HN Algolia JSON: {exc}",
            )

        hits = payload.get("hits") if isinstance(payload, dict) else []
        if not isinstance(hits, list):
            return AdapterFetchResult(posts=[], ok=True, health_status="ok")

        now_iso = datetime.now(timezone.utc).isoformat()
        posts: list[RawPost] = []
        for hit in hits:
            if not isinstance(hit, dict):
                continue
            title = str(hit.get("title") or "").strip()
            object_id = str(hit.get("objectID") or "").strip()
            hn_url = f"https://news.ycombinator.com/item?id={object_id}" if object_id else ""
            raw_url = str(hit.get("url") or hn_url).strip()
            if not title or not raw_url:
                continue
            if exclude_kws and any(bad in title.lower() for bad in exclude_kws):
                continue

            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue

            points = int(hit.get("points") or 0)
            comments = int(hit.get("num_comments") or 0)
            author = str(hit.get("author") or "HN").strip()
            story_text = _strip_html(str(hit.get("story_text") or ""))
            content_parts = [title]
            if story_text:
                content_parts.append(story_text)
            content_parts.append(f"Hacker News 热度：{points} points · {comments} comments · 讨论页：{hn_url}")

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "hackernews",
                    default_category=source.default_category or "demand",
                    region=source.region or "全球",
                    title=title,
                    url=norm,
                    url_hash=uhash,
                    content="\n".join(content_parts)[:8000],
                    published_at=str(hit.get("created_at") or now_iso),
                    author_or_org=f"HN/{author}",
                    sub_type=str(source.rules.get("sub_type", "developer_product")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint="Hacker News",
                    metrics={"points": points, "comments": comments},
                )
            )
            if len(posts) >= max_items:
                break

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
