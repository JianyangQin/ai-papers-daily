from __future__ import annotations

import json
import random
import re
import time
from typing import Any, Callable

from pipeline.intel.adapters.base import AdapterFetchResult
from pipeline.intel.adapters.twitter_adapter import (
    CommandRunner,
    _AUTH_ERROR_MARKERS,
    _RATE_LIMIT_MARKERS,
    default_command_runner,
)

_COUNT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*([万亿wk])?", re.IGNORECASE)


def parse_opencli_json_rows(stdout: str) -> list[dict[str, Any]]:
    """Extract a JSON array (or object) from opencli stdout, ignoring Node warnings/update banners."""
    text = (stdout or "").strip()
    if not text:
        return []
    start_arr = text.find("[")
    end_arr = text.rfind("]")
    if start_arr != -1 and end_arr > start_arr:
        try:
            parsed = json.loads(text[start_arr : end_arr + 1])
            if isinstance(parsed, list):
                return [x for x in parsed if isinstance(x, dict)]
        except json.JSONDecodeError:
            pass
    start_obj = text.find("{")
    end_obj = text.rfind("}")
    if start_obj != -1 and end_obj > start_obj:
        try:
            parsed_obj = json.loads(text[start_obj : end_obj + 1])
            if isinstance(parsed_obj, dict):
                return [parsed_obj]
        except json.JSONDecodeError:
            pass
    return []


def parse_cn_count(val: Any) -> int:
    if isinstance(val, (int, float)):
        return max(0, int(val))
    s = str(val or "").replace(",", "").strip()
    if not s:
        return 0
    m = _COUNT_RE.search(s)
    if not m:
        return 0
    num = float(m.group(1))
    unit = (m.group(2) or "").lower()
    if unit in {"万", "w"}:
        return int(num * 10_000)
    if unit == "亿":
        return int(num * 100_000_000)
    if unit == "k":
        return int(num * 1_000)
    return int(num)


def classify_opencli_error(platform: str, code: int, stdout: str, stderr: str) -> AdapterFetchResult:
    combined = f"{stderr}\n{stdout[:500]}".lower()
    if any(m in combined for m in _AUTH_ERROR_MARKERS) or "login" in combined or "登录" in combined:
        return AdapterFetchResult(
            posts=[],
            ok=False,
            health_status="auth_needed",
            error=f"{platform} OpenCLI Chrome session unavailable: {(stderr or stdout).strip()[:200]}",
        )
    if any(m in combined for m in _RATE_LIMIT_MARKERS) or "验证码" in combined or "challenge" in combined:
        return AdapterFetchResult(
            posts=[],
            ok=False,
            health_status="warn",
            error=f"{platform} rate-limit/verification hit; stopped immediately",
        )
    if "no " in combined and ("results found" in combined or "matched" in combined):
        return AdapterFetchResult(posts=[], ok=True, health_status="idle")
    return AdapterFetchResult(
        posts=[],
        ok=False,
        health_status="warn",
        error=f"opencli {platform} failed (code={code}): {(stderr or stdout).strip()[:200]}",
    )


def polite_pause(sleep_fn: Callable[[float], None], min_delay: float, max_delay: float) -> None:
    if min_delay > 0:
        sleep_fn(random.uniform(min_delay, max(min_delay, max_delay)))


__all__ = [
    "CommandRunner",
    "default_command_runner",
    "parse_opencli_json_rows",
    "parse_cn_count",
    "classify_opencli_error",
    "polite_pause",
]
