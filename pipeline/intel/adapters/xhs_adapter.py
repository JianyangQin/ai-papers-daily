from __future__ import annotations

from datetime import datetime, timezone
import random
import time
from typing import Any, Callable
import yaml

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.adapters.twitter_adapter import (
    CommandRunner,
    _AUTH_ERROR_MARKERS,
    _RATE_LIMIT_MARKERS,
    _parse_yaml_items,
    _to_int,
    default_command_runner,
)
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


def _parse_single_yaml_dict(stdout: str) -> dict[str, Any]:
    raw = yaml.safe_load(stdout)
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, list) and raw and isinstance(raw[0], dict):
        return raw[0]
    return {}


class XhsAdapter(BaseAdapter):
    """Read-only local XiaoHongShu collector using OpenCLI (search -> xsec_token URL -> note)."""

    name = "xhs"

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

    def _polite_pause(self) -> None:
        if self.min_delay > 0:
            self._sleep(random.uniform(self.min_delay, max(self.min_delay, self.max_delay)))

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        query = source.target.strip()
        if not query:
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty XHS query")

        is_user = query.startswith("user:")
        search_cmd = (
            ["opencli", "xiaohongshu", "user", query[5:].strip(), "-f", "yaml"]
            if is_user
            else ["opencli", "xiaohongshu", "search", query, "-f", "yaml"]
        )

        self._polite_pause()
        code, stdout, stderr = self._runner(search_cmd)
        combined = f"{stderr}\n{stdout[:500]}".lower()
        if code != 0:
            if any(m in combined for m in _AUTH_ERROR_MARKERS):
                return AdapterFetchResult(
                    posts=[],
                    ok=False,
                    health_status="auth_needed",
                    error=f"XHS OpenCLI Chrome session unavailable: {(stderr or stdout).strip()[:200]}",
                )
            if any(m in combined for m in _RATE_LIMIT_MARKERS) or "验证码" in combined:
                return AdapterFetchResult(
                    posts=[],
                    ok=False,
                    health_status="warn",
                    error="XHS verification/rate limit encountered; aborted immediately",
                )
            return AdapterFetchResult(
                posts=[],
                ok=False,
                health_status="warn",
                error=f"opencli xiaohongshu failed (code={code}): {stderr.strip()[:200]}",
            )

        candidates = _parse_yaml_items(stdout)
        min_likes = int(source.rules.get("min_likes", 20))
        max_details = int(source.rules.get("max_detail_notes", 5))
        exclude_kws = [str(k).lower() for k in (source.rules.get("exclude_keywords") or []) if str(k).strip()]

        # Step 1: Filter noisy/low-engagement notes BEFORE fetching full note details
        filtered: list[tuple[int, dict[str, Any], str, str]] = []
        for item in candidates:
            title = str(item.get("title") or item.get("desc") or "").strip()
            # Keep full note URL with xsec_token for detail call; hash canonical URL without xsec_token
            raw_url = str(item.get("url") or item.get("note_url") or "").strip()
            if not title or not raw_url:
                continue
            if any(bad in title.lower() for bad in exclude_kws):
                continue
            likes = _to_int(item.get("likes") or item.get("liked_count"))
            if likes < min_likes:
                continue
            uhash = url_sha1(raw_url)
            if uhash in seen_hashes:
                continue
            filtered.append((likes, item, raw_url, uhash))

        filtered.sort(key=lambda x: x[0], reverse=True)
        posts: list[RawPost] = []
        now_iso = datetime.now(timezone.utc).isoformat()

        # Step 2: Fetch note details politely using full URL containing xsec_token
        for likes, item, raw_url, uhash in filtered[:max_details]:
            self._polite_pause()
            d_code, d_out, d_err = self._runner(["opencli", "xiaohongshu", "note", raw_url, "-f", "yaml"])
            d_check = f"{d_err}\n{d_out[:400]}".lower()
            if d_code != 0:
                if any(m in d_check for m in _RATE_LIMIT_MARKERS) or "验证码" in d_check:
                    return AdapterFetchResult(
                        posts=posts,
                        ok=False,
                        health_status="warn",
                        error="XHS detail fetch hit rate-limit/verification; stopped early",
                    )
                continue

            detail = _parse_single_yaml_dict(d_out)
            title = str(detail.get("title") or item.get("title") or "").strip()
            body = str(detail.get("content") or detail.get("desc") or title).strip()
            author = str(detail.get("author") or item.get("author") or "小红书用户").strip()
            collects = _to_int(detail.get("collects") or detail.get("collected_count"))
            comments = _to_int(detail.get("comments") or detail.get("comment_count"))

            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel="xiaohongshu",
                    default_category=source.default_category,
                    title=title[:140],
                    url=normalize_url(raw_url),
                    url_hash=uhash,
                    content=body[:8000],
                    published_at=str(detail.get("published_at") or detail.get("time") or now_iso),
                    author_or_org=author,
                    sub_type=str(source.rules.get("sub_type", "social_post")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    metrics={"likes": likes, "collects": collects, "comments": comments},
                )
            )

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
