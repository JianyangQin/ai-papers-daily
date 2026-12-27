from __future__ import annotations

from datetime import datetime, timezone
import re
from urllib.parse import urljoin
from bs4 import BeautifulSoup
import trafilatura

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1

_DATE_RE = re.compile(r"(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})")


def _extract_date_near(text: str) -> str:
    m = _DATE_RE.search(text)
    if not m:
        return datetime.now(timezone.utc).isoformat()
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return datetime(y, mo, d, tzinfo=timezone.utc).isoformat()
    except ValueError:
        return datetime.now(timezone.utc).isoformat()


def _extract_clean_body(html: str, url: str) -> str:
    extracted = trafilatura.extract(
        html,
        url=url,
        include_comments=False,
        include_tables=True,
        no_fallback=False,
    )
    if extracted and len(extracted.strip()) >= 40:
        return extracted.strip()[:16000]
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "nav", "footer"]):
        tag.decompose()
    return " ".join(soup.get_text(" ", strip=True).split())[:16000]


class HtmlListAdapter(BaseAdapter):
    """Fetches public notice board HTML lists (NSFC/MOST/MIIT/CCF public pages) with robots compliance."""

    name = "html_list"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        list_resp = guard.polite_get(source.target, check_robots_txt=True)
        soup = BeautifulSoup(list_resp.text, "html.parser")

        selector = str(source.rules.get("item_selector", "a"))
        must_keywords = [str(k).lower() for k in (source.rules.get("must_keywords") or []) if str(k).strip()]
        exclude_keywords = [
            str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()
        ]
        max_items = int(source.rules.get("max_items_per_run", 5))
        sub_type = str(source.rules.get("sub_type", ""))
        funder = source.rules.get("funder")

        candidates: list[tuple[str, str, str]] = []
        seen_local: set[str] = set()

        for anchor in soup.select(selector):
            href = (anchor.get("href") or "").strip()
            title = " ".join((anchor.get("title") or anchor.get_text(" ", strip=True)).split())
            if not href or href.startswith(("#", "javascript:", "mailto:")) or len(title) < 6:
                continue
            full_url = normalize_url(urljoin(source.target, href))
            uhash = url_sha1(full_url)
            if uhash in seen_hashes or uhash in seen_local:
                continue
            low_title = title.lower()
            if exclude_keywords and any(bad in low_title for bad in exclude_keywords):
                continue
            if must_keywords and not any(kw in low_title for kw in must_keywords):
                continue
            parent_text = anchor.parent.get_text(" ", strip=True) if anchor.parent else title
            seen_local.add(uhash)
            candidates.append((title, full_url, _extract_date_near(parent_text)))
            if len(candidates) >= max_items:
                break

        posts: list[RawPost] = []
        for title, full_url, pub_iso in candidates:
            detail_resp = guard.polite_get(full_url, check_robots_txt=True)
            body = _extract_clean_body(detail_resp.text, full_url)
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel,
                    default_category=source.default_category,
                    title=title,
                    url=full_url,
                    url_hash=url_sha1(full_url),
                    content=body,
                    published_at=pub_iso,
                    author_or_org=str(funder or source.name),
                    region=source.region,
                    sub_type=sub_type,
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint=str(funder) if funder else None,
                )
            )

        return AdapterFetchResult(posts=posts)
