from __future__ import annotations

from dataclasses import asdict, dataclass, field
import re
from typing import Any

# Matches modern (YYMM.NNNNN[vN]) and legacy (archive/YYMMNNN[vN]) arXiv IDs
_ARXIV_MODERN_RE = re.compile(r"(?<!\d)(\d{4}\.\d{4,5})(?:v\d+)?(?=$|[^0-9A-Za-z])")
_ARXIV_LEGACY_RE = re.compile(
    r"(?:^|/|arxiv:)([a-z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?(?=$|[^0-9A-Za-z])",
    re.IGNORECASE,
)
_ARXIV_URL_HOST_RE = re.compile(r"^https?://", re.IGNORECASE)
_ARXIV_HOST_ALLOW_RE = re.compile(r"^https?://(?:www\.|export\.)?arxiv\.org/", re.IGNORECASE)
_SLUG_WORD_RE = re.compile(r"[A-Za-z0-9]+")


def normalize_arxiv_id(raw: str) -> str:
    """Normalize an arXiv ID or arXiv URL into canonical version-free form."""
    text = raw.strip()
    if not text:
        raise ValueError("Empty arXiv identifier")
    if _ARXIV_URL_HOST_RE.match(text) and not _ARXIV_HOST_ALLOW_RE.match(text):
        raise ValueError(f"Unsupported non-arXiv URL: {raw}")

    cleaned = re.sub(r"\.pdf(?:\?.*)?$", "", text, flags=re.IGNORECASE)
    cleaned = cleaned.split("?")[0].split("#")[0].rstrip("/")

    modern = _ARXIV_MODERN_RE.search(cleaned)
    if modern:
        return modern.group(1)

    legacy = _ARXIV_LEGACY_RE.search(cleaned)
    if legacy:
        return legacy.group(1)

    raise ValueError(f"Invalid arXiv identifier: {raw}")


def make_paper_id(published_date: str, arxiv_id: str) -> str:
    """Build canonical paper_id: YYYYMMDD_<arxiv_id>."""
    compact_date = published_date.replace("-", "")
    if len(compact_date) != 8 or not compact_date.isdigit():
        raise ValueError(f"Invalid published_date (expected YYYY-MM-DD): {published_date}")
    canonical = normalize_arxiv_id(arxiv_id)
    return f"{compact_date}_{canonical}"


def make_article_stem(published_date: str, title: str, arxiv_id: str) -> str:
    """Build filesystem-safe Markdown stem: YYYYMMDD_<short_slug>_<arxiv_id>."""
    compact_date = published_date.replace("-", "")
    if len(compact_date) != 8 or not compact_date.isdigit():
        raise ValueError(f"Invalid published_date (expected YYYY-MM-DD): {published_date}")
    canonical = normalize_arxiv_id(arxiv_id).replace("/", "_")
    words = [w.lower() for w in _SLUG_WORD_RE.findall(title)][:4]
    slug = "_".join(words) if words else "paper"
    return f"{compact_date}_{slug}_{canonical}"


def build_site_url(site_base_url: str, published_date: str, stem: str) -> str:
    """Build MkDocs directory URL: ${SITE_BASE_URL}/${YYYYMM}/${stem}/."""
    base = site_base_url.rstrip("/")
    ym = published_date.replace("-", "")[:6]
    return f"{base}/{ym}/{stem}/"


@dataclass
class Interest:
    id: str
    name: str
    categories: list[str]
    keywords: list[str]
    weight: float = 1.0
    status: str = "active"
    source: str = "preset"
    updated_at: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Interest":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]),
            categories=[str(c) for c in data.get("categories", [])],
            keywords=[str(k) for k in data.get("keywords", [])],
            weight=float(data.get("weight", 1.0)),
            status=str(data.get("status", "active")),
            source=str(data.get("source", "preset")),
            updated_at=str(data.get("updated_at", "")),
        )


@dataclass
class TrackedEntity:
    id: str
    kind: str  # "author" | "affiliation"
    name: str
    display_name: str = ""
    aliases: list[str] = field(default_factory=list)
    affiliation: str = ""
    topics: list[str] = field(default_factory=list)
    boost: float = 2.5
    status: str = "active"
    source: str = "preset"
    updated_at: str = ""

    def __post_init__(self) -> None:
        if not self.display_name:
            self.display_name = self.name

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any], default_kind: str = "author") -> "TrackedEntity":
        kind = str(data.get("kind") or default_kind)
        default_boost = 1.2 if kind == "affiliation" else 2.5
        return cls(
            id=str(data["id"]),
            kind=kind,
            name=str(data["name"]),
            display_name=str(data.get("display_name") or data["name"]),
            aliases=[str(a) for a in data.get("aliases", []) if str(a).strip()],
            affiliation=str(data.get("affiliation") or ""),
            topics=[str(t) for t in data.get("topics", []) if str(t).strip()],
            boost=float(data.get("boost", default_boost)),
            status=str(data.get("status", "active")),
            source=str(data.get("source", "preset")),
            updated_at=str(data.get("updated_at", "")),
        )


def format_paper_highlights(
    matched_authors: list[str] | None = None,
    matched_affiliations: list[str] | None = None,
) -> str:
    """Format Feishu/WeChat highlight badge string for matched tracked authors & orgs."""
    parts: list[str] = []
    authors = [a for a in (matched_authors or []) if a]
    orgs = [o for o in (matched_affiliations or []) if o]
    if authors:
        parts.append(f"🌟 关注学者：{'、'.join(authors[:4])}")
    if orgs:
        parts.append(f"🏛️ 关注机构：{'、'.join(orgs[:3])}")
    return " · ".join(parts)


@dataclass
class CandidatePaper:
    arxiv_id: str
    title: str
    authors: list[str]
    abstract: str
    published: str = ""
    categories: list[str] = field(default_factory=list)
    primary_topic: str = ""
    hf_upvotes: int = 0
    github_url: str = ""
    score: float = 0.0
    reason_zh: str = ""
    status: str = "pending"
    selected_by: str = ""
    matched_authors: list[str] = field(default_factory=list)
    matched_affiliations: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "arxiv_id": self.arxiv_id,
            "title": self.title,
            "authors": self.authors,
            "abstract": self.abstract,
            "published": self.published,
            "categories": self.categories,
            "primary_topic": self.primary_topic,
            "hf_upvotes": self.hf_upvotes,
            "github_url": self.github_url,
            "score": self.score,
            "reason_zh": self.reason_zh,
            "status": self.status,
            "selected_by": self.selected_by,
            "matched_authors": self.matched_authors,
            "matched_affiliations": self.matched_affiliations,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "CandidatePaper":
        return cls(
            arxiv_id=normalize_arxiv_id(str(data["arxiv_id"])),
            title=str(data["title"]),
            authors=[str(a) for a in data.get("authors", [])],
            abstract=str(data.get("abstract", "")),
            published=str(data.get("published", "")),
            categories=[str(c) for c in data.get("categories", [])],
            primary_topic=str(data.get("primary_topic", "")),
            hf_upvotes=int(data.get("hf_upvotes", 0)),
            github_url=str(data.get("github_url", "")),
            score=float(data.get("score", 0.0)),
            reason_zh=str(data.get("reason_zh", "")),
            status=str(data.get("status", "pending")),
            selected_by=str(data.get("selected_by") or ""),
            matched_authors=[str(a) for a in data.get("matched_authors", [])],
            matched_affiliations=[str(o) for o in data.get("matched_affiliations", [])],
        )


@dataclass
class FigureItem:
    url: str
    caption: str


@dataclass
class ExtractedPaper:
    arxiv_id: str
    source_format: str  # "html" | "pdf" | "abstract"
    full_text: str
    figures: list[FigureItem] = field(default_factory=list)
    affiliations: str = ""
    project_url: str = ""


@dataclass
class PublishedPaper:
    paper_id: str
    arxiv_id: str
    title: str
    title_zh: str
    topic: str
    published_date: str
    site_url: str
    arxiv_url: str
    summary_short: str
    source_type: str = "auto"
    submitted_by: str = ""
    rel_path: str = ""
    highlights: str = ""
    matched_authors: list[str] = field(default_factory=list)
    matched_affiliations: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PublishedPaper":
        return cls(
            paper_id=str(data["paper_id"]),
            arxiv_id=normalize_arxiv_id(str(data["arxiv_id"])),
            title=str(data["title"]),
            title_zh=str(data["title_zh"]),
            topic=str(data["topic"]),
            published_date=str(data["published_date"]),
            site_url=str(data["site_url"]),
            arxiv_url=str(data.get("arxiv_url", f"https://arxiv.org/abs/{data['arxiv_id']}")),
            summary_short=str(data.get("summary_short", "")),
            source_type=str(data.get("source_type", "auto")),
            submitted_by=str(data.get("submitted_by") or ""),
            rel_path=str(data.get("rel_path") or ""),
            highlights=str(data.get("highlights") or ""),
            matched_authors=[str(a) for a in data.get("matched_authors", [])],
            matched_affiliations=[str(o) for o in data.get("matched_affiliations", [])],
        )
