from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
import time
import xml.etree.ElementTree as ET
import httpx

from pipeline.models import CandidatePaper, Interest, normalize_arxiv_id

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
    http = client or httpx.Client(timeout=30.0, follow_redirects=True)
    ref_now = now or datetime.now(timezone.utc)
    # Widen window slightly on Monday/Sunday because arXiv skips weekend announcements
    effective_hours = max(lookback_hours, 72) if ref_now.weekday() in {0, 6} else lookback_hours
    cutoff = ref_now - timedelta(hours=effective_hours)

    seen: dict[str, CandidatePaper] = {}
    try:
        # Query in category groups of up to 4 to keep URLs concise
        for idx in range(0, len(categories), 4):
            chunk = categories[idx : idx + 4]
            query = " OR ".join(f"cat:{c}" for c in chunk)
            resp: httpx.Response | None = None
            for attempt in range(3):
                resp = http.get(
                    ARXIV_API_URL,
                    params={
                        "search_query": query,
                        "sortBy": "submittedDate",
                        "sortOrder": "descending",
                        "max_results": max_results_per_interest,
                    },
                )
                if resp.status_code not in {429, 503}:
                    break
                time.sleep(min(1.5 * (attempt + 1), 5.0))
            assert resp is not None
            resp.raise_for_status()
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


def fetch_single_arxiv_paper(
    arxiv_id: str, client: httpx.Client | None = None
) -> CandidatePaper:
    canonical = normalize_arxiv_id(arxiv_id)
    own_client = client is None
    http = client or httpx.Client(timeout=30.0, follow_redirects=True)
    try:
        resp = http.get(ARXIV_API_URL, params={"id_list": canonical})
        resp.raise_for_status()
        parsed = parse_arxiv_atom(resp.text)
        if not parsed:
            raise ValueError(f"arXiv paper not found: {canonical}")
        return parsed[0]
    finally:
        if own_client:
            http.close()
