from __future__ import annotations

from datetime import datetime, timezone
import time
from typing import Callable

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.adapters.opencli_common import (
    CommandRunner,
    classify_opencli_error,
    default_command_runner,
    parse_opencli_json_rows,
    polite_pause,
)
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


class JianyuAdapter(BaseAdapter):
    """Read-only local procurement/bidding radar via OpenCLI Jianyu (政府与国企公开招投标)."""

    name = "jianyu"

    def __init__(
        self,
        runner: CommandRunner = default_command_runner,
        sleep_fn: Callable[[float], None] = time.sleep,
        min_delay: float = 3.0,
        max_delay: float = 5.0,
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
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty Jianyu query")

        limit = int(source.rules.get("limit", 12))
        max_items = int(source.rules.get("max_items_per_run", 6))
        since_days = int(source.rules.get("since_days", 14))
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]

        cmd = [
            "opencli",
            "jianyu",
            "search",
            query,
            "--limit",
            str(limit),
            "--since-days",
            str(since_days),
            "-f",
            "json",
        ]
        polite_pause(self._sleep, self.min_delay, self.max_delay)
        code, stdout, stderr = self._runner(cmd)
        if code != 0:
            return classify_opencli_error("jianyu", code, stdout, stderr)

        rows = parse_opencli_json_rows(stdout)
        now_iso = datetime.now(timezone.utc).isoformat()
        posts: list[RawPost] = []

        for row in rows:
            title = str(row.get("title") or "").strip()
            raw_url = str(row.get("url") or "").strip()
            if not title or not raw_url:
                continue
            if exclude_kws and any(bad in title.lower() for bad in exclude_kws):
                continue

            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue

            budget = str(row.get("budget_or_limit") or "").strip()
            project_code = str(row.get("project_code") or "").strip()
            content_type = str(row.get("content_type") or "招标采购").strip()
            pub_raw = str(row.get("published_at") or "").strip()
            pub_iso = f"{pub_raw[:10]}T00:00:00+00:00" if len(pub_raw) >= 10 else now_iso

            summary_parts = [f"【{content_type}】{title}"]
            if budget:
                summary_parts.append(f"预算/限价：{budget}")
            if project_code:
                summary_parts.append(f"项目编号：{project_code}")

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "procurement",
                    default_category=source.default_category or "demand",
                    region=source.region or "国家级",
                    title=title[:150],
                    url=norm,
                    url_hash=uhash,
                    content="\n".join(summary_parts),
                    published_at=pub_iso,
                    author_or_org="政府/国企公开招标",
                    sub_type=str(source.rules.get("sub_type", "public_procurement")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint="政企公开招投标",
                    funding_amount_hint=budget or None,
                )
            )
            if len(posts) >= max_items:
                break

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
