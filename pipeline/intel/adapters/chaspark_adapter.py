from __future__ import annotations

from datetime import datetime, timezone
import json
from urllib.parse import urljoin
from bs4 import BeautifulSoup

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


class ChasparkAdapter(BaseAdapter):
    """Fetches public industry technical challenges from Huawei Chaspark (public JSON/HTML page)."""

    name = "chaspark"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        resp = guard.polite_get(source.target, check_robots_txt=True)
        must_keywords = [str(k).lower() for k in (source.rules.get("must_keywords") or []) if str(k).strip()]
        max_items = int(source.rules.get("max_items_per_run", 6))
        funder = str(source.rules.get("funder") or "华为黄大年茶思屋")
        posts: list[RawPost] = []

        # Support JSON public feed if configured directly, otherwise parse embedded/static HTML links
        content_type = resp.headers.get("content-type", "").lower()
        if "application/json" in content_type or resp.text.lstrip().startswith(("{", "[")):
            raw = json.loads(resp.text)
            rows = raw if isinstance(raw, list) else raw.get("data", raw.get("items", raw.get("list", [])))
            if isinstance(rows, dict):
                rows = rows.get("records", rows.get("list", []))
            for row in rows or []:
                if len(posts) >= max_items:
                    break
                title = str(row.get("title") or row.get("name") or "").strip()
                url = str(row.get("url") or row.get("link") or "").strip()
                if not url and row.get("id"):
                    url = f"https://www.chaspark.com/#/challenge/{row['id']}"
                if not title or not url:
                    continue
                desc = str(row.get("summary") or row.get("description") or row.get("content") or title)
                haystack = f"{title} {desc}".lower()
                if must_keywords and not any(kw in haystack for kw in must_keywords):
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
                        content=desc[:12000],
                        published_at=str(row.get("published_at") or row.get("createTime") or datetime.now(timezone.utc).isoformat()),
                        author_or_org=funder,
                        sub_type=str(source.rules.get("sub_type", "chaspark")),
                        source_weight=source.weight,
                        preset_topics=list(source.topics),
                        funder_hint=funder,
                        funding_amount_hint=str(row.get("reward") or row.get("bonus") or "") or None,
                        deadline_hint=str(row.get("deadline") or row.get("endTime") or "")[:10] or None,
                    )
                )
            return AdapterFetchResult(posts=posts)

        soup = BeautifulSoup(resp.text, "html.parser")
        for anchor in soup.select("a[href]"):
            if len(posts) >= max_items:
                break
            title = " ".join(anchor.get_text(" ", strip=True).split())
            href = (anchor.get("href") or "").strip()
            if len(title) < 6 or not href or href.startswith("javascript:"):
                continue
            if must_keywords and not any(kw in title.lower() for kw in must_keywords):
                continue
            full_url = normalize_url(urljoin(source.target, href))
            uhash = url_sha1(full_url)
            if uhash in seen_hashes:
                continue
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel,
                    default_category=source.default_category,
                    title=title,
                    url=full_url,
                    url_hash=uhash,
                    content=title,
                    published_at=datetime.now(timezone.utc).isoformat(),
                    author_or_org=funder,
                    sub_type="chaspark",
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint=funder,
                )
            )
        return AdapterFetchResult(posts=posts)
