from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin
from bs4 import BeautifulSoup
import httpx
import pymupdf

from pipeline.models import ExtractedPaper, FigureItem, normalize_arxiv_id

_PROJECT_URL_RE = re.compile(r"https?://[A-Za-z0-9_.-]+\.github\.io/[A-Za-z0-9_./-]*")


def _clean_text(raw: str) -> str:
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", raw)).strip()


_IMAGE_EXT_RE = re.compile(r"\.(?:png|jpe?g|webp|gif|svg)(?:[?#].*)?$", re.IGNORECASE)


def _resolve_arxiv_media_url(
    arxiv_id: str,
    raw_src: str,
    page_url: str,
    base_href: str = "",
) -> str:
    """Resolve an arXiv HTML image/object URL without duplicating the paper ID segment."""
    src = raw_src.strip()
    if src.startswith(("http://", "https://", "//", "/")):
        return urljoin(page_url, src)
    if base_href:
        return urljoin(urljoin(page_url, base_href), src)

    # arXiv HTML serves at https://arxiv.org/html/<id> (no trailing slash) and emits
    # relative paths prefixed with "<id>vN/..." (e.g. "2612.19990v1/figures/fig1.png").
    clean_page = page_url.rstrip("/")
    if src.startswith(f"{arxiv_id}/") or re.match(
        rf"^{re.escape(arxiv_id)}v\d+/", src
    ):
        return urljoin(clean_page, src)
    return urljoin(f"{clean_page}/", src)


def _extract_figure_media_src(fig: Any) -> str:
    """Extract primary image or SVG object URL from a LaTeXML <figure> element."""
    for node in fig.find_all(["img", "object"]):
        if node.name == "img":
            src = str(node.get("src") or "").strip()
        else:
            src = str(node.get("data") or "").strip()
            media_type = str(node.get("type") or "").strip().lower()
            if media_type and not media_type.startswith("image/"):
                continue
            if not media_type and not _IMAGE_EXT_RE.search(src):
                continue
        if not src or src.startswith("data:") or "arxiv-logo" in src.lower():
            continue
        return src
    return ""


def _parse_arxiv_html(
    arxiv_id: str,
    html: str,
    max_chars: int,
    page_url: str = "",
) -> ExtractedPaper:
    soup = BeautifulSoup(html, "html.parser")
    effective_page_url = page_url.strip() or f"https://arxiv.org/html/{arxiv_id}"
    base_tag = soup.find("base")
    base_href = str(base_tag.get("href") or "").strip() if base_tag else ""

    # Remove script/style/bibliography bloat
    for tag in soup.select("script, style, nav, .ltx_bibliography"):
        tag.decompose()

    aff_nodes = soup.select(".ltx_role_affiliation, .ltx_affiliation")
    affiliations = "; ".join(
        dict.fromkeys(_clean_text(n.get_text(" ", strip=True)) for n in aff_nodes if n.get_text(strip=True))
    )

    figures: list[FigureItem] = []
    seen_urls: set[str] = set()
    for fig in soup.select("figure"):
        if len(figures) >= 4:
            break
        src = _extract_figure_media_src(fig)
        if not src:
            continue
        abs_url = _resolve_arxiv_media_url(arxiv_id, src, effective_page_url, base_href)
        if abs_url in seen_urls:
            continue
        seen_urls.add(abs_url)
        cap_node = fig.find("figcaption")
        caption = _clean_text(cap_node.get_text(" ", strip=True)) if cap_node else ""
        figures.append(FigureItem(url=abs_url, caption=caption[:300]))

    article = soup.find("article") or soup.body or soup
    abstract_nodes = article.select(".ltx_abstract")
    # Select only top-level sections so nested subsections are never duplicated 2-3x
    top_sections = [
        sec for sec in article.select("section") if sec.find_parent("section") is None
    ]
    ordered_nodes = abstract_nodes + top_sections
    if ordered_nodes:
        chunks = [_clean_text(s.get_text("\n", strip=True)) for s in ordered_nodes]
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
    max_retries: int = 2,
) -> ExtractedPaper:
    """Extract paper content from arXiv HTML (primary) or PDF via PyMuPDF (fallback)."""
    canonical = normalize_arxiv_id(arxiv_id)
    own_client = client is None
    http = client or httpx.Client(timeout=45.0, follow_redirects=True)
    try:
        html_url = f"https://arxiv.org/html/{canonical}"
        for _ in range(max_retries + 1):
            try:
                resp = http.get(html_url)
                if resp.status_code == 200 and "<html" in resp.text.lower():
                    parsed = _parse_arxiv_html(
                        canonical, resp.text, max_chars, page_url=str(resp.url)
                    )
                    if len(parsed.full_text) >= 50:
                        return parsed
                if resp.status_code == 404:
                    break
            except Exception:
                continue

        pdf_url = f"https://arxiv.org/pdf/{canonical}.pdf"
        last_err: Exception | None = None
        for _ in range(max_retries + 1):
            try:
                pdf_resp = http.get(pdf_url)
                pdf_resp.raise_for_status()
                return _extract_pdf_bytes(canonical, pdf_resp.content, max_chars)
            except Exception as err:
                last_err = err
        raise RuntimeError(f"Failed to extract PDF for {canonical}: {last_err}")
    finally:
        if own_client:
            http.close()
