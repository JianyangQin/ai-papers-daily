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


class BilibiliAdapter(BaseAdapter):
    """Read-only local Bilibili collector via OpenCLI (search + official AI video summary)."""

    name = "bilibili"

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

    def _fetch_ai_summary(self, video_url: str) -> str:
        polite_pause(self._sleep, self.min_delay * 0.6, self.max_delay * 0.6)
        code, stdout, _stderr = self._runner(["opencli", "bilibili", "summary", video_url, "-f", "json"])
        if code != 0:
            return ""
        rows = parse_opencli_json_rows(stdout)
        if not rows:
            return ""
        parts: list[str] = []
        for row in rows:
            summary = str(row.get("summary") or "").strip()
            if summary:
                parts.append(summary)
            section = str(row.get("title") or row.get("section") or "").strip()
            content = str(row.get("content") or row.get("outline") or "").strip()
            if section or content:
                parts.append(f"{section}: {content}".strip(": "))
        return "\n".join(parts)[:6000]

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        query = source.target.strip()
        if not query:
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty Bilibili query")

        limit = int(source.rules.get("limit", 12))
        max_items = int(source.rules.get("max_items_per_run", 5))
        min_plays = int(source.rules.get("min_plays", 5000))
        fetch_summary = bool(source.rules.get("fetch_summary", True))
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]

        polite_pause(self._sleep, self.min_delay, self.max_delay)
        code, stdout, stderr = self._runner(
            ["opencli", "bilibili", "search", query, "--limit", str(limit), "-f", "json"]
        )
        if code != 0:
            return classify_opencli_error("bilibili", code, stdout, stderr)

        rows = parse_opencli_json_rows(stdout)
        candidates: list[tuple[int, dict, str, str]] = []
        for row in rows:
            title = str(row.get("title") or "").strip()
            raw_url = str(row.get("url") or "").strip()
            if not title or not raw_url:
                continue
            if exclude_kws and any(bad in title.lower() for bad in exclude_kws):
                continue
            plays = parse_cn_count(row.get("score") or row.get("play") or row.get("plays"))
            if plays < min_plays:
                continue
            norm = normalize_url(raw_url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue
            candidates.append((plays, row, norm, uhash))

        candidates.sort(key=lambda x: x[0], reverse=True)
        now_iso = datetime.now(timezone.utc).isoformat()
        posts: list[RawPost] = []

        for plays, row, norm, uhash in candidates[:max_items]:
            title = str(row.get("title") or "").strip()
            author = str(row.get("author") or "B站UP主").strip()
            ai_outline = self._fetch_ai_summary(norm) if fetch_summary else ""
            content = f"{title}\nUP主：{author}（播放量 {plays}）"
            if ai_outline:
                content = f"{content}\n视频AI大纲：\n{ai_outline}"

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel=source.channel or "bilibili",
                    default_category=source.default_category or "demand",
                    region=source.region or "国家级",
                    title=title[:150],
                    url=norm,
                    url_hash=uhash,
                    content=content[:8000],
                    published_at=now_iso,
                    author_or_org=author,
                    sub_type=str(source.rules.get("sub_type", "video_demo")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    funder_hint="B站产业实测/发布会",
                    metrics={"plays": plays},
                )
            )

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
