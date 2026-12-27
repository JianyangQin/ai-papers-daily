from __future__ import annotations

from datetime import datetime, timezone
import random
import subprocess
import time
from typing import Any, Callable
import yaml

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1

CommandRunner = Callable[[list[str]], tuple[int, str, str]]

_AUTH_ERROR_MARKERS = ("login", "unauthorized", "401", "403", "cookie", "chrome", "not logged in")
_RATE_LIMIT_MARKERS = ("429", "rate limit", "too many requests", "captcha", "verify")


def default_command_runner(cmd: list[str]) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45, check=False)
        return proc.returncode, proc.stdout, proc.stderr
    except FileNotFoundError:
        return 127, "", f"Command not found: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"Command timed out: {' '.join(cmd)}"


def _parse_yaml_items(stdout: str) -> list[dict[str, Any]]:
    raw = yaml.safe_load(stdout)
    if isinstance(raw, list):
        return [x for x in raw if isinstance(x, dict)]
    if isinstance(raw, dict):
        for key in ("items", "tweets", "posts", "data", "results"):
            val = raw.get(key)
            if isinstance(val, list):
                return [x for x in val if isinstance(x, dict)]
    return []


def _to_int(val: Any) -> int:
    if isinstance(val, (int, float)):
        return int(val)
    text = str(val or "").strip().lower().replace(",", "")
    if not text:
        return 0
    mult = 1
    if text.endswith("k"):
        mult, text = 1000, text[:-1]
    elif text.endswith("w") or text.endswith("万"):
        mult, text = 10000, text[:-1]
    try:
        return int(float(text) * mult)
    except ValueError:
        return 0


class TwitterAdapter(BaseAdapter):
    """Read-only local Twitter/X collector using user's local OpenCLI browser session."""

    name = "twitter"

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
        target = source.target.strip()
        if not target:
            return AdapterFetchResult(posts=[], ok=False, health_status="warn", error="Empty Twitter target")

        is_handle = target.startswith("@")
        handle = target.lstrip("@")
        cmd = (
            ["opencli", "twitter", "user-posts", handle, "-f", "yaml"]
            if is_handle
            else ["opencli", "twitter", "search", target, "-f", "yaml"]
        )

        if self.min_delay > 0:
            self._sleep(random.uniform(self.min_delay, max(self.min_delay, self.max_delay)))

        code, stdout, stderr = self._runner(cmd)
        combined_err = f"{stderr}\n{stdout[:500]}".lower()
        if code != 0:
            if any(m in combined_err for m in _AUTH_ERROR_MARKERS):
                return AdapterFetchResult(
                    posts=[],
                    ok=False,
                    health_status="auth_needed",
                    error=f"Twitter local session unavailable: {(stderr or stdout).strip()[:200]}",
                )
            if any(m in combined_err for m in _RATE_LIMIT_MARKERS):
                return AdapterFetchResult(
                    posts=[],
                    ok=False,
                    health_status="warn",
                    error="Twitter rate-limited/challenge detected; aborted immediately",
                )
            return AdapterFetchResult(
                posts=[],
                ok=False,
                health_status="warn",
                error=f"opencli twitter failed (code={code}): {stderr.strip()[:200]}",
            )

        items = _parse_yaml_items(stdout)
        min_likes = int(source.rules.get("min_likes", 20))
        max_items = int(source.rules.get("max_items_per_run", 8))
        posts: list[RawPost] = []

        for item in items:
            if len(posts) >= max_items:
                break
            text = str(item.get("text") or item.get("content") or item.get("full_text") or "").strip()
            url = str(item.get("url") or item.get("link") or "").strip()
            if not url and item.get("id"):
                url = f"https://x.com/{handle if is_handle else 'i'}/status/{item['id']}"
            if not url or len(text) < 25:
                continue
            likes = _to_int(item.get("likes") or item.get("favorite_count") or item.get("like_count"))
            retweets = _to_int(item.get("retweets") or item.get("retweet_count"))
            replies = _to_int(item.get("replies") or item.get("reply_count"))
            if likes < min_likes and retweets < max(5, min_likes // 4):
                continue

            norm = normalize_url(url)
            uhash = url_sha1(norm)
            if uhash in seen_hashes:
                continue

            first_line = text.splitlines()[0].strip()[:120]
            author = str(item.get("author") or item.get("username") or target).strip()
            pub = str(item.get("created_at") or item.get("published_at") or datetime.now(timezone.utc).isoformat())
            posts.append(
                RawPost(
                    source_id=source.id,
                    source_name=source.name,
                    channel="twitter",
                    default_category=source.default_category,
                    title=first_line,
                    url=norm,
                    url_hash=uhash,
                    content=text[:8000],
                    published_at=pub,
                    author_or_org=author,
                    sub_type=str(source.rules.get("sub_type", "social_post")),
                    source_weight=source.weight,
                    preset_topics=list(source.topics),
                    metrics={"likes": likes, "retweets": retweets, "replies": replies},
                )
            )

        return AdapterFetchResult(posts=posts, ok=True, health_status="ok")
