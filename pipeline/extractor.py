from __future__ import annotations

import re
from urllib.parse import urljoin
from bs4 import BeautifulSoup
import httpx
import pymupdf

from pipeline.models import ExtractedPaper, FigureItem, normalize_arxiv_id

_PROJECT_URL_RE = re.compile(r"https?://[A-Za-z0-9_.-]+\.github\.io/[A-Za-z0-9_./-]*")


def _clean_text(raw: str) -> str:
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", raw)).strip()


def _parse_arxiv_html(arxiv_id: str, html: str, max_chars: int) -> ExtractedPaper:
    soup = BeautifulSoup(html, "html.parser")
    base_url = f"https://arxiv.org/html/{arxiv_id}/"

    # Remove script/style/bibliography bloat
    for tag in soup.select("script, style, nav, .ltx_bibliography"):
        tag.decompose()

    aff_nodes = soup.select(".ltx_role_affiliation, .ltx_affiliation")
    affiliations = "; ".join(
        dict.fromkeys(_clean_text(n.get_text(" ", strip=True)) for n in aff_nodes if n.get_text(strip=True))
    )

    figures: list[FigureItem] = []
    for fig in soup.select("figure"):
        if len(figures) >= 4:
            break
        img = fig.find("img")
        if not img or not img.get("src"):
            continue
        src = str(img["src"]).strip()
        if src.startswith("data:"):
            continue
        abs_url = urljoin(base_url, src)
        cap_node = fig.find("figcaption")
        caption = _clean_text(cap_node.get_text(" ", strip=True)) if cap_node else ""
        figures.append(FigureItem(url=abs_url, caption=caption[:300]))

    article = soup.find("article") or soup.body or soup
    sections = article.select("section, .ltx_abstract")
    if sections:
        chunks = [_clean_text(s.get_text("\n", strip=True)) for s in sections]
        full_text = "\n\n".join(c for c in chunks if c)
    else:
        full_text = _clean_text(article.get_text("\n", strip=True))

    proj_match = _PROJECT_URL_RE.search(html)
    return ExtractedPaper(
        arxiv_id=arxiv_id,
        source_format="html",
        full_text=full_text[:max_chars],
        figures=figures,
        affiliations=affiliations[:300],
        project_url=proj_match.group(0).rstrip(".,);") if proj_match else "",
    )


def _extract_pdf_bytes(arxiv_id: str, pdf_bytes: bytes, max_chars: int) -> ExtractedPaper:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        pages: list[str] = []
        total = 0
        for page in doc:
            text = _clean_text(page.get_text("text"))
            if not text:
                continue
            pages.append(text)
            total += len(text)
            if total >= max_chars:
                break
        full_text = "\n\n".join(pages)[:max_chars]
    finally:
        doc.close()

    return ExtractedPaper(
        arxiv_id=arxiv_id,
        source_format="pdf",
        full_text=full_text,
        figures=[],
    )


def extract_paper_content(
    arxiv_id: str,
    client: httpx.Client | None = None,
    max_chars: int = 45000,
) -> ExtractedPaper:
    """Extract paper content from arXiv HTML (primary) or PDF via PyMuPDF (fallback)."""
    canonical = normalize_arxiv_id(arxiv_id)
    own_client = client is None
    http = client or httpx.Client(timeout=45.0, follow_redirects=True)
    try:
        html_url = f"https://arxiv.org/html/{canonical}"
        try:
            resp = http.get(html_url)
            if resp.status_code == 200 and "<html" in resp.text.lower():
                parsed = _parse_arxiv_html(canonical, resp.text, max_chars)
                if len(parsed.full_text) >= 50:
                    return parsed
        except Exception:
            pass

        pdf_url = f"https://arxiv.org/pdf/{canonical}.pdf"
        pdf_resp = http.get(pdf_url)
        pdf_resp.raise_for_status()
        return _extract_pdf_bytes(canonical, pdf_resp.content, max_chars)
    finally:
        if own_client:
            http.close()
