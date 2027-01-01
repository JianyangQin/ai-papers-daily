from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from bs4 import BeautifulSoup

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


def _extract_article_text(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "nav", "header", "footer"]):
        tag.decompose()
    for sel in ("#UCAP-CONTENT", ".pages_content", ".article", "article", "main"):
        node = soup.select_one(sel)
        if node:
            txt = " ".join(node.get_text(" ", strip=True).split())
            if len(txt) >= 80:
                return txt[:8000]
    return " ".join(soup.get_text(" ", strip=True).split())[:6000]


class GovPolicyAdapter(BaseAdapter):
    """Fetches official State Council public policy index JSON (www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json)."""

    name = "gov_policy"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        req_headers = {"If-None-Match": source.etag} if source.etag else None
        resp = guard.polite_get(source.target, extra_headers=req_headers)
        if resp.status_code == 304:
            return AdapterFetchResult(posts=[], ok=True, health_status="ok", etag=source.etag)

        try:
            records = resp.json()
        except Exception as exc:
            return AdapterFetchResult(
                posts=[],
                ok=False,
                health_status="warn",
                error=f"Invalid gov policy JSON: {exc}",
            )

        if not isinstance(records, list):
            return AdapterFetchResult(
                posts=[],
                ok=False,
                health_status="warn",
                error="Gov policy JSON payload is not a list",
            )

        must_kws = [str(k).lower() for k in (source.rules.get("must_keywords") or []) if str(k).strip()]
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]
        max_items = int(source.rules.get("max_items_per_run", 6))
        lookback_days = int(source.rules.get("lookback_days", 45))
        fetch_detail = bool(source.rules.get("fetch_detail", True))

        now_utc = datetime.now(timezone.utc)
        candidates: list[tuple[str, str, str, str, str]] = []
        for row in records:
            if not isinstance(row, dict):
                continue
            title = str(row.get("TITLE") or row.get("title") or "").strip()
            sub_title = str(row.get("SUB_TITLE") or "").strip()
            raw_url = str(row.get("URL") or row.get("url") or "").strip()
            pub_raw = str(row.get("DOCRELPUBTIME") or row.get("pub_time") or "").strip()
            if not title or not raw_url:
                continue
            if raw_url.startswith("/"):
                raw_url = f"https://www.gov.cn{raw_url}"
            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue

            if pub_raw and len(pub_raw) >= 10:
                try:
                    pub_dt = datetime.strptime(pub_raw[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
                    if (now_utc - pub_dt).days > lookback_days:
                        continue
                except ValueError:
                    pass

            haystack = f"{title} {sub_title}".lower()
            if exclude_kws and any(bad in haystack for bad in exclude_kws):
                continue
            if must_kws and not any(kw in haystack for kw in must_kws):
                continue

            pub_iso = f"{pub_raw[:10]}T00:00:00+00:00" if len(pub_raw) >= 10 else now_utc.isoformat()
            candidates.append((title, sub_title, norm, uhash, pub_iso))
            if len(candidates) >= max_items:
                break

        posts: list[RawPost] = []
        for title, sub_title, url, uhash, pub_iso in candidates:
            content = f"{title}\n{sub_title}".strip()
            if fetch_detail:
                try:
                    detail_resp = guard.polite_get(url)
                    extracted = _extract_article_text(detail_resp.text)
                    if extracted:
                        content = extracted
                except Exception:
                    pass

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "gov",
                    default_category=source.default_category or "policy",
                    region=source.region or "国家级",
                    title=title,
                    url=url,
                    url_hash=uhash,
                    content=content,
                    published_at=pub_iso,
                    author_or_org=str(source.rules.get("funder") or "国务院/中国政府网"),
                    sub_type=str(source.rules.get("sub_type", "national_policy")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint=str(source.rules.get("funder") or "国务院"),
                )
            )

        return AdapterFetchResult(
            posts=posts,
            ok=True,
            health_status="ok",
            etag=resp.headers.get("ETag") or source.etag,
        )
