from __future__ import annotations

from datetime import datetime, timezone
import random
import re
import sys
import httpx

from pipeline.models import CandidatePaper, Interest, normalize_arxiv_id

OPENALEX_WORKS_URL = "https://api.openalex.org/works"
ARXIV_SOURCE_ID = "s4306400194"

# Major top AI & Security venues requested by user
TOP_VENUE_QUERIES: tuple[tuple[str, str], ...] = (
    ("NeurIPS", "NeurIPS"),
    ("ICML", "ICML"),
    ("ICLR", "ICLR"),
    ("USENIX Security", "USENIX Security"),
    ("IEEE S&P", "IEEE Symposium on Security and Privacy"),
    ("ACM CCS", "ACM CCS"),
    ("NDSS", "NDSS"),
    ("AAAI", "AAAI"),
    ("CVPR", "CVPR"),
    ("KDD", "KDD"),
)

_ARXIV_IN_TEXT_RE = re.compile(r"(?:arxiv\.org/(?:abs|pdf)/|arxiv[:./])(\d{4}\.\d{4,5})", re.IGNORECASE)


def reconstruct_abstract(inverted_index: dict[str, list[int]] | None) -> str:
    """Reconstruct plain abstract text from OpenAlex abstract_inverted_index."""
    if not inverted_index or not isinstance(inverted_index, dict):
        return ""
    positions: list[tuple[int, str]] = []
    for word, idxs in inverted_index.items():
        if not isinstance(idxs, list):
            continue
        for pos in idxs:
            if isinstance(pos, int):
                positions.append((pos, str(word)))
    if not positions:
        return ""
    positions.sort(key=lambda x: x[0])
    return " ".join(w for _, w in positions)


def _extract_arxiv_id(work: dict) -> str | None:
    candidates: list[str] = []
    doi = str(work.get("doi") or "")
    if doi:
        candidates.append(doi)
    for loc in work.get("locations") or []:
        if not isinstance(loc, dict):
            continue
        for k in ("landing_page_url", "pdf_url"):
            val = str(loc.get(k) or "")
            if val:
                candidates.append(val)
    for raw in candidates:
        m = _ARXIV_IN_TEXT_RE.search(raw)
        if m:
            try:
                return normalize_arxiv_id(m.group(1))
            except ValueError:
                continue
    return None


def _extract_venue_label(work: dict, fallback_venue: str) -> str:
    for loc in work.get("locations") or []:
        if not isinstance(loc, dict):
            continue
        src = loc.get("source") or {}
        name = str(src.get("display_name") or "").strip()
        if name and "arxiv" not in name.lower():
            return name
    return fallback_venue


def fetch_top_venue_papers(
    interests: list[Interest],
    published_ids: set[str] | None = None,
    min_year: int = 2023,
    target_count: int = 35,
    client: httpx.Client | None = None,
    seed: int | None = None,
) -> list[CandidatePaper]:
    """Fetch high-impact / Best Paper / Oral arXiv-backed papers from top AI & Security venues via OpenAlex."""
    active_interests = [i for i in interests if i.status == "active"]
    if not active_interests:
        return []

    skip = {normalize_arxiv_id(pid) for pid in (published_ids or set())}
    rng = random.Random(seed if seed is not None else datetime.now(timezone.utc).toordinal())

    # Rotate across active interests & top venues daily so every run surfaces fresh unseen classics
    shuffled_interests = list(active_interests)
    rng.shuffle(shuffled_interests)
    venues = list(TOP_VENUE_QUERIES)
    rng.shuffle(venues)

    own_client = client is None
    http = client or httpx.Client(
        timeout=httpx.Timeout(25.0, connect=10.0),
        headers={"User-Agent": "AI-Papers-Daily/1.0 (top-venue-curated)"},
    )

    seen: set[str] = set()
    papers: list[CandidatePaper] = []

    try:
        # Pair up to 8 (interest, venue) queries + 2 Best Paper queries across venues
        queries: list[tuple[str, str, str]] = []
        for idx, intr in enumerate(shuffled_interests[:8]):
            v_short, v_full = venues[idx % len(venues)]
            kws = [k.strip() for k in intr.keywords if k.strip()][:3]
            kw_str = " ".join(kws) if kws else intr.name
            queries.append((f"{v_full} {kw_str}", v_short, intr.name))

        # Dedicated Best Paper / Outstanding Paper sweep on AI & Security venues
        best_v1, best_v2 = venues[0][0], venues[1][0]
        queries.append((f'"{best_v1}" "best paper" AI OR safety OR agent OR security', best_v1, ""))
        queries.append((f'"{best_v2}" "best paper" OR "oral" LLM OR reasoning OR multimodal', best_v2, ""))

        for search_q, venue_short, topic_hint in queries:
            if len(papers) >= target_count:
                break
            try:
                resp = http.get(
                    OPENALEX_WORKS_URL,
                    params={
                        "search": search_q,
                        "filter": f"from_publication_date:{min_year}-01-01,locations.source.id:{ARXIV_SOURCE_ID}",
                        "sort": "cited_by_count:desc",
                        "per-page": 15,
                    },
                )
                if resp.status_code != 200:
                    continue
                works = resp.json().get("results") or []
            except Exception as err:
                print(f"[venue_classics] OpenAlex query failed ({venue_short}): {err}", file=sys.stderr)
                continue

            for w in works:
                if len(papers) >= target_count:
                    break
                arxiv_id = _extract_arxiv_id(w)
                if not arxiv_id or arxiv_id in skip or arxiv_id in seen:
                    continue
                title = str(w.get("title") or "").strip()
                abstract = reconstruct_abstract(w.get("abstract_inverted_index"))
                if not title or len(abstract) < 60:
                    continue
                cited = int(w.get("cited_by_count") or 0)
                if cited < 5:
                    continue

                authors = [
                    str((a.get("author") or {}).get("display_name") or "").strip()
                    for a in (w.get("authorships") or [])[:15]
                    if isinstance(a, dict)
                ]
                authors = [a for a in authors if a]
                venue_label = _extract_venue_label(w, venue_short)
                pub_date = str(w.get("publication_date") or f"{w.get('publication_year') or min_year}-01-01")

                # Surface venue & citation count as a natural highlight badge (e.g., NeurIPS · 3201 cites)
                venue_badge = f"🏆 {venue_label} ({pub_date[:4]} · {cited} cites)"
                # Map high citations into a bounded upvote-equivalent signal for ranking balance
                cite_signal = min(cited // 15, 120)

                seen.add(arxiv_id)
                papers.append(
                    CandidatePaper(
                        arxiv_id=arxiv_id,
                        title=title,
                        authors=authors,
                        abstract=abstract[:2400],
                        published=pub_date,
                        primary_topic=topic_hint,
                        hf_upvotes=cite_signal,
                        matched_affiliations=[venue_badge],
                    )
                )
    finally:
        if own_client:
            http.close()

    return papers
