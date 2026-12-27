from __future__ import annotations

import ipaddress
import time
from typing import Callable
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser
import httpx

USER_AGENT = "ResearchIntelBot/1.0 (+public-academic-aggregator; respectful-crawler)"

_BLOCKED_PATH_PREFIXES = (
    "/login",
    "/signin",
    "/sign-in",
    "/isis",
    "/admin",
    "/internal",
    "/intranet",
    "/portal/auth",
    "/sso",
    "/oauth",
    "/user/login",
)

_CHALLENGE_MARKERS = (
    "cf-turnstile",
    "g-recaptcha",
    "h-captcha",
    "verify you are human",
    "please verify you are a human",
    "安全验证",
    "滑块验证",
    "人机验证",
)


class BlockedByComplianceError(RuntimeError):
    """Raised when a URL violates public-only / SSRF / non-login guardrails."""


class BlockedByRobotsError(RuntimeError):
    """Raised when the target site's robots.txt disallows automated reading."""


class RateLimitedOrChallengeError(RuntimeError):
    """Raised on HTTP 401/403/429 or anti-bot challenge; caller must stop immediately."""


class ComplianceGuard:
    """Enforces public-only URL boundaries, robots.txt, and polite per-domain rate limits."""

    def __init__(
        self,
        http_client: httpx.Client | None = None,
        min_domain_interval: float = 3.0,
        allow_localhost_rss: bool = False,
        sleep_fn: Callable[[float], None] = time.sleep,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client = http_client or httpx.Client(
            timeout=15.0,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
        self._owns_client = http_client is None
        self.min_domain_interval = min_domain_interval
        self.allow_localhost_rss = allow_localhost_rss
        self._sleep = sleep_fn
        self._clock = clock_fn
        self._last_request_by_host: dict[str, float] = {}
        self._robots_cache: dict[str, RobotFileParser | None] = {}

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def validate_url(self, url: str) -> str:
        parsed = urlsplit(url.strip())
        if parsed.scheme.lower() not in {"http", "https"}:
            raise BlockedByComplianceError(f"Disallowed URL scheme: {parsed.scheme}")
        host = (parsed.hostname or "").lower()
        if not host:
            raise BlockedByComplianceError("Missing URL hostname")

        # Reject private / loopback IPs unless explicitly running local wewe-rss/RSSHub
        is_local_host = host in {"localhost", "127.0.0.1", "::1"}
        if is_local_host:
            if not self.allow_localhost_rss:
                raise BlockedByComplianceError(f"Loopback host blocked for public fetcher: {host}")
        else:
            try:
                ip = ipaddress.ip_address(host)
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                    raise BlockedByComplianceError(f"Non-public IP address blocked: {host}")
            except ValueError:
                if host.endswith(".local") or host.endswith(".internal") or "." not in host:
                    raise BlockedByComplianceError(f"Internal hostname blocked: {host}")

        path_lower = (parsed.path or "/").lower()
        for prefix in _BLOCKED_PATH_PREFIXES:
            if path_lower == prefix or path_lower.startswith(prefix + "/") or prefix in path_lower:
                raise BlockedByComplianceError(
                    f"Login/internal system path blocked by policy: {parsed.path}"
                )
        return url.strip()

    def check_robots(self, url: str) -> bool:
        parsed = urlsplit(url)
        host = (parsed.hostname or "").lower()
        if self.allow_localhost_rss and host in {"localhost", "127.0.0.1", "::1"}:
            return True

        origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin not in self._robots_cache:
            robots_url = f"{origin}/robots.txt"
            rp = RobotFileParser()
            rp.set_url(robots_url)
            try:
                resp = self._client.get(robots_url, headers={"User-Agent": USER_AGENT}, timeout=8.0)
                if resp.status_code == 200:
                    rp.parse(resp.text.splitlines())
                    self._robots_cache[origin] = rp
                else:
                    # 404/no robots.txt -> allowed
                    self._robots_cache[origin] = None
            except Exception:
                self._robots_cache[origin] = None

        parser = self._robots_cache[origin]
        if parser is None:
            return True
        if not parser.can_fetch(USER_AGENT, url) or not parser.can_fetch("*", url):
            raise BlockedByRobotsError(f"Disallowed by robots.txt: {url}")
        return True

    def _wait_domain_slot(self, host: str) -> None:
        now = self._clock()
        last = self._last_request_by_host.get(host)
        if last is not None and self.min_domain_interval > 0:
            elapsed = now - last
            if elapsed < self.min_domain_interval:
                self._sleep(self.min_domain_interval - elapsed)
        self._last_request_by_host[host] = self._clock()

    def polite_get(
        self,
        url: str,
        extra_headers: dict[str, str] | None = None,
        check_robots_txt: bool = True,
    ) -> httpx.Response:
        clean_url = self.validate_url(url)
        if check_robots_txt:
            self.check_robots(clean_url)

        host = (urlsplit(clean_url).hostname or "").lower()
        self._wait_domain_slot(host)

        headers = {"User-Agent": USER_AGENT}
        if extra_headers:
            headers.update(extra_headers)
        resp = self._client.get(clean_url, headers=headers)

        if resp.status_code in {401, 403, 429}:
            raise RateLimitedOrChallengeError(
                f"HTTP {resp.status_code} from {host}; aborting politely without retry"
            )
        if resp.status_code >= 400:
            resp.raise_for_status()

        sample = (resp.text[:4000] if resp.text else "").lower()
        for marker in _CHALLENGE_MARKERS:
            if marker in sample:
                raise RateLimitedOrChallengeError(
                    f"Anti-bot/CAPTCHA challenge detected on {host}; aborting immediately"
                )
        return resp
