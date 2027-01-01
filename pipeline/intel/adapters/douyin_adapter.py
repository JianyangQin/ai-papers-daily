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


class DouyinAdapter(BaseAdapter):
    """Read-only local Douyin collector via OpenCLI with strict engagement & spam filtering."""

    name = "douyin"

    def __init__(
        self,
        runner: CommandRunner = default_command_runner,
        sleep_fn: Callable[[float], None] = time.sleep,
        min_delay: float = 3.5,
        max_delay: float = 5.5,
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
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty Douyin query")

        limit = int(source.rules.get("limit", 12))
        max_items = int(source.rules.get("max_items_per_run", 4))
        min_likes = int(source.rules.get("min_likes", 300))
        exclude_kws = [
            str(k).lower()
            for k in (
                source.rules.get("exclude_keywords")
                or ["卖课", "训练营", "副业", "变现", "暴富", "橱窗", "带货", "加v", "私信领"]
            )
            if str(k).strip()
        ]

        polite_pause(self._sleep, self.min_delay, self.max_delay)
        code, stdout, stderr = self._runner(
            ["opencli", "douyin", "search", query, "--limit", str(limit), "-f", "json"]
        )
        if code != 0:
            return classify_opencli_error("douyin", code, stdout, stderr)

        rows = parse_opencli_json_rows(stdout)
        candidates: list[tuple[int, dict, str, str]] = []
        for row in rows:
            desc = str(row.get("desc") or row.get("title") or "").strip()
            raw_url = str(row.get("url") or "").strip()
            if not desc or not raw_url:
                continue
            if exclude_kws and any(bad in desc.lower() for bad in exclude_kws):
                continue
            likes = parse_cn_count(row.get("likes"))
            if likes < min_likes:
                continue
            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue
            candidates.append((likes, row, norm, uhash))

        candidates.sort(key=lambda x: x[0], reverse=True)
        now_iso = datetime.now(timezone.utc).isoformat()
        posts: list[RawPost] = []

        for likes, row, norm, uhash in candidates[:max_items]:
            desc = str(row.get("desc") or row.get("title") or "").strip()
            author = str(row.get("author") or "抖音创作者").strip()
            plays = parse_cn_count(row.get("plays"))
            comments = parse_cn_count(row.get("comments"))

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "douyin",
                    default_category=source.default_category or "demand",
                    region=source.region or "国家级",
                    title=desc[:140],
                    url=norm,
                    url_hash=uhash,
                    content=f"{desc}\n抖音账号：{author}（点赞 {likes}）",
                    published_at=now_iso,
                    author_or_org=author,
                    sub_type=str(source.rules.get("sub_type", "short_video")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint="抖音产业/消费趋势",
                    metrics={"likes": likes, "plays": plays, "comments": comments},
                )
            )

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
