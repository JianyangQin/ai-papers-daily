from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
import sys
import time
import unicodedata
import xml.etree.ElementTree as ET
import httpx

from pipeline.models import CandidatePaper, Interest, TrackedEntity, normalize_arxiv_id

ATOM_NS = {"atom": "http://www.w3.org/2005/Atom"}
ARXIV_API_URL = "https://export.arxiv.org/api/query"
_GITHUB_RE = re.compile(r"https?://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")


def _clean_whitespace(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "")).strip()


def parse_arxiv_atom(xml_text: str) -> list[CandidatePaper]:
    root = ET.fromstring(xml_text)
    papers: list[CandidatePaper] = []

    for entry in root.findall("atom:entry", ATOM_NS):
        raw_id = _clean_whitespace(entry.findtext("atom:id", default="", namespaces=ATOM_NS))
        if not raw_id:
            continue
        try:
            arxiv_id = normalize_arxiv_id(raw_id)
        except ValueError:
            continue

        title = _clean_whitespace(entry.findtext("atom:title", default="", namespaces=ATOM_NS))
        abstract = _clean_whitespace(entry.findtext("atom:summary", default="", namespaces=ATOM_NS))
        published = _clean_whitespace(
            entry.findtext("atom:published", default="", namespaces=ATOM_NS)
        )
        authors = [
            _clean_whitespace(a.findtext("atom:name", default="", namespaces=ATOM_NS))
            for a in entry.findall("atom:author", ATOM_NS)
        ]
        authors = [a for a in authors if a]
        categories = [
            str(cat.attrib.get("term", "")).strip()
            for cat in entry.findall("atom:category", ATOM_NS)
            if cat.attrib.get("term")
        ]

        gh_match = _GITHUB_RE.search(abstract)
        papers.append(
            CandidatePaper(
                arxiv_id=arxiv_id,
                title=title,
                authors=authors,
                abstract=abstract,
                published=published,
                categories=categories,
                github_url=gh_match.group(0).rstrip(".,);") if gh_match else "",
            )
        )

    return papers


def _parse_iso_dt(value: str) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _get_arxiv_with_retry(
    http: httpx.Client,
    params: dict[str, object],
    *,
    max_attempts: int = 3,
    sleep_on_retry: bool = True,
) -> httpx.Response | None:
    """Call arXiv API with retries on transient HTTP errors and network/read timeouts."""
    for attempt in range(max_attempts):
        try:
            resp = http.get(ARXIV_API_URL, params=params)
        except (httpx.TimeoutException, httpx.TransportError) as err:
            print(
                f"[arxiv] Request error (attempt {attempt + 1}/{max_attempts}): {err}",
                file=sys.stderr,
            )
            if attempt + 1 < max_attempts and sleep_on_retry:
                time.sleep(min(2.0 * (attempt + 1), 6.0))
            continue

        if resp.status_code not in _RETRYABLE_STATUS_CODES:
            return resp
        if attempt + 1 < max_attempts and sleep_on_retry:
            time.sleep(min(2.0 * (attempt + 1), 6.0))
    return None


def fetch_arxiv_papers(
    interests: list[Interest],
    lookback_hours: int = 48,
    max_results_per_interest: int = 50,
    client: httpx.Client | None = None,
    now: datetime | None = None,
) -> list[CandidatePaper]:
    categories = sorted({cat for i in interests for cat in i.categories if cat})
    if not categories:
        categories = ["cs.AI", "cs.CL", "cs.LG"]

    own_client = client is None
    http = client or httpx.Client(
        timeout=httpx.Timeout(45.0, connect=15.0),
        follow_redirects=True,
    )
    ref_now = now or datetime.now(timezone.utc)
    # Widen window slightly on Monday/Sunday because arXiv skips weekend announcements
    effective_hours = max(lookback_hours, 72) if ref_now.weekday() in {0, 6} else lookback_hours
    cutoff = ref_now - timedelta(hours=effective_hours)

    seen: dict[str, CandidatePaper] = {}
    try:
        # Query in category groups of up to 4 to keep URLs concise
        for batch_idx, idx in enumerate(range(0, len(categories), 4)):
            if own_client and batch_idx > 0:
                time.sleep(0.5)
            chunk = categories[idx : idx + 4]
            query = " OR ".join(f"cat:{c}" for c in chunk)
            resp = _get_arxiv_with_retry(
                http,
                {
                    "search_query": query,
                    "sortBy": "submittedDate",
                    "sortOrder": "descending",
                    "max_results": max_results_per_interest,
                },
                max_attempts=3,
                sleep_on_retry=own_client,
            )
            if resp is None or resp.status_code >= 400:
                print(
                    f"[arxiv] Skipping failed category batch {chunk} (status={getattr(resp, 'status_code', 'timeout')})",
                    file=sys.stderr,
                )
                continue
            for paper in parse_arxiv_atom(resp.text):
                dt = _parse_iso_dt(paper.published)
                if dt is not None and dt < cutoff:
                    continue
                if paper.arxiv_id not in seen:
                    seen[paper.arxiv_id] = paper
    finally:
        if own_client:
            http.close()

    return list(seen.values())


def _normalize_person_name(name: str) -> str:
    decomposed = unicodedata.normalize("NFKD", name)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    tokens = re.findall(r"[a-z0-9]+", ascii_only.lower())
    return " ".join(tokens)


_PRIORITY_SAFETY_TOPICS = {
    "agent 安全",
    "智能体攻防",
    "ai 安全与对齐",
    "红队与安全评测",
}


def fetch_arxiv_papers_by_authors(
    watchlist: list[TrackedEntity],
    lookback_hours: int = 48,
    max_results_per_batch: int = 30,
    batch_size: int = 10,
    max_batches: int = 10,
    client: httpx.Client | None = None,
    now: datetime | None = None,
) -> list[CandidatePaper]:
    """Backfill recent arXiv papers authored by priority tracked researchers (exact normalized name filter).

    With hundreds of tracked scholars, querying every author via `au:` would trigger arXiv rate limits.
    We prioritize manual entries, higher boost, and core safety topics up to `batch_size * max_batches`
    query names while still accepting matches against any active tracked author on returned papers.
    """
    active_authors = [
        e for e in watchlist if e.kind == "author" and e.status == "active" and e.name.strip()
    ]
    if not active_authors:
        return []

    all_active_norm_names: set[str] = set()
    for entity in active_authors:
        for raw_name in [entity.name, *entity.aliases]:
            norm = _normalize_person_name(raw_name.strip())
            if norm:
                all_active_norm_names.add(norm)

    def _priority_key(entity: TrackedEntity) -> tuple[int, float, int, str]:
        is_manual = 0 if entity.source == "manual" else 1
        has_safety_topic = (
            0
            if any(t.strip().lower() in _PRIORITY_SAFETY_TOPICS for t in entity.topics)
            else 1
        )
        return (is_manual, -entity.boost, has_safety_topic, entity.name.lower())

    ordered_authors = sorted(active_authors, key=_priority_key)
    max_query_names = max(batch_size * max_batches, 1)

    seen_query_norms: set[str] = set()
    query_names: list[str] = []
    for entity in ordered_authors:
        if len(query_names) >= max_query_names:
            break
        cleaned = entity.name.strip()
        norm = _normalize_person_name(cleaned)
        if norm and norm not in seen_query_norms:
            seen_query_norms.add(norm)
            query_names.append(cleaned)

    own_client = client is None
    http = client or httpx.Client(
        timeout=httpx.Timeout(45.0, connect=15.0),
        follow_redirects=True,
    )
    ref_now = now or datetime.now(timezone.utc)
    effective_hours = max(lookback_hours, 72) if ref_now.weekday() in {0, 6} else lookback_hours
    cutoff = ref_now - timedelta(hours=effective_hours)

    seen: dict[str, CandidatePaper] = {}
    try:
        for batch_idx, idx in enumerate(range(0, len(query_names), batch_size)):
            if own_client and batch_idx > 0:
                time.sleep(0.5)
            chunk = query_names[idx : idx + batch_size]
            query = " OR ".join(f'au:"{name}"' for name in chunk)
            resp = _get_arxiv_with_retry(
                http,
                {
                    "search_query": query,
                    "sortBy": "submittedDate",
                    "sortOrder": "descending",
                    "max_results": max_results_per_batch,
                },
                max_attempts=3,
                sleep_on_retry=own_client,
            )
            if resp is None or resp.status_code >= 400:
                continue
            for paper in parse_arxiv_atom(resp.text):
                dt = _parse_iso_dt(paper.published)
                if dt is not None and dt < cutoff:
                    continue
                paper_author_norms = {_normalize_person_name(a) for a in paper.authors}
                if not (paper_author_norms & all_active_norm_names):
                    continue
                if paper.arxiv_id not in seen:
                    seen[paper.arxiv_id] = paper
    finally:
        if own_client:
            http.close()

    return list(seen.values())


def fetch_single_arxiv_paper(
    arxiv_id: str, client: httpx.Client | None = None
) -> CandidatePaper:
    canonical = normalize_arxiv_id(arxiv_id)
    own_client = client is None
    http = client or httpx.Client(
        timeout=httpx.Timeout(45.0, connect=15.0),
        follow_redirects=True,
    )
    try:
        resp = _get_arxiv_with_retry(
            http,
            {"id_list": canonical},
            max_attempts=3,
            sleep_on_retry=own_client,
        )
        if resp is None:
            raise httpx.ReadTimeout(f"arXiv API timed out for {canonical}")
        resp.raise_for_status()
        parsed = parse_arxiv_atom(resp.text)
        if not parsed:
            raise ValueError(f"arXiv paper not found: {canonical}")
        return parsed[0]
    finally:
        if own_client:
            http.close()
