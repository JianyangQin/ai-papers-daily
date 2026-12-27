from __future__ import annotations

import hashlib
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

_TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "spm",
    "from",
    "isappinstalled",
    "ref",
    "source",
    "fbclid",
    "gclid",
    "xsec_token",
    "xsec_source",
}


def normalize_url(raw_url: str) -> str:
    """Canonicalize URL by stripping tracking query params, fragments, and trailing slashes."""
    url = raw_url.strip()
    if not url:
        return ""
    parts = urlsplit(url)
    scheme = (parts.scheme or "https").lower()
    netloc = parts.netloc.lower()
    if netloc.endswith(":80") and scheme == "http":
        netloc = netloc[:-3]
    elif netloc.endswith(":443") and scheme == "https":
        netloc = netloc[:-4]

    path = parts.path.rstrip("/") or "/"
    filtered_q = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=False)
        if k.lower() not in _TRACKING_PARAMS
    ]
    filtered_q.sort()
    query = urlencode(filtered_q)
    return urlunsplit((scheme, netloc, path, query, ""))


def url_sha1(raw_url: str) -> str:
    canonical = normalize_url(raw_url)
    return hashlib.sha1(canonical.encode("utf-8")).hexdigest()
