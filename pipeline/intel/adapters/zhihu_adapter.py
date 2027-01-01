from __future__ import annotations

from datetime import datetime, timezone
import time
from typing import Callable

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.adapters.opencli_common import (
    CommandRunner,
    classify_opencli_error,
    default_command_runner,
    parse_cn_count,
    parse_opencli_json_rows,
    polite_pause,
)
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


class ZhihuAdapter(BaseAdapter):
    """Read-only local Zhihu collector via OpenCLI (search / hot) for real engineering pain points."""

    name = "zhihu"

    def __init__(
        self,
        runner: CommandRunner = default_command_runner,
        sleep_fn: Callable[[float], None] = time.sleep,
        min_delay: float = 2.5,
        max_delay: float = 4.5,
    ) -> None:
        self._runner = runner
        self._sleep = sleep_fn
        self.min_delay = min_delay
        self.max_delay = max_delay

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        query = source.target.strip()
        if not query:
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty Zhihu query")

        limit = int(source.rules.get("limit", 12))
        max_items = int(source.rules.get("max_items_per_run", 6))
        min_votes = int(source.rules.get("min_votes", 20))
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]

        if query.lower() == "hot":
            cmd = ["opencli", "zhihu", "hot", "--limit", str(limit), "-f", "json"]
        else:
            search_type = str(source.rules.get("type", "all")).strip()
            cmd = ["opencli", "zhihu", "search", query, "--type", search_type, "--limit", str(limit), "-f", "json"]

        polite_pause(self._sleep, self.min_delay, self.max_delay)
        code, stdout, stderr = self._runner(cmd)
        if code != 0:
            return classify_opencli_error("zhihu", code, stdout, stderr)

        rows = parse_opencli_json_rows(stdout)
        now_iso = datetime.now(timezone.utc).isoformat()
        posts: list[RawPost] = []

        for row in rows:
            title = str(row.get("title") or row.get("question") or "").strip()
            raw_url = str(row.get("url") or "").strip()
            if not title or not raw_url:
                continue
            excerpt = str(row.get("excerpt") or row.get("content") or row.get("summary") or "").strip()
            haystack = f"{title} {excerpt}".lower()
            if exclude_kws and any(bad in haystack for bad in exclude_kws):
                continue

            votes = parse_cn_count(row.get("votes") or row.get("voteup_count") or row.get("score") or row.get("hot"))
            if query.lower() != "hot" and votes > 0 and votes < min_votes:
                continue

            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue

            author = str(row.get("author") or "知乎答主").strip()
            comments = parse_cn_count(row.get("comments") or row.get("comment_count"))
            body = f"{title}\n{excerpt}".strip() if excerpt else title

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "zhihu",
                    default_category=source.default_category or "demand",
                    region=source.region or "国家级",
                    title=title[:150],
                    url=norm,
                    url_hash=uhash,
                    content=body[:8000],
                    published_at=str(row.get("created_at") or row.get("updated_at") or now_iso),
                    author_or_org=author,
                    sub_type=str(source.rules.get("sub_type", "zhihu_insight")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint="知乎一线实践",
                    metrics={"votes": votes, "comments": comments},
                )
            )
            if len(posts) >= max_items:
                break

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
