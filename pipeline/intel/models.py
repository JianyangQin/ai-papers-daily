from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
import yaml


@dataclass
class IntelSource:
    id: str
    category_group: str
    name: str
    adapter: str
    runtime: str = "cloud"
    channel: str = "blog"
    default_category: str = "trend"
    region: str = "全球"
    target: str = ""
    rules: dict[str, Any] = field(default_factory=dict)
    topics: list[str] = field(default_factory=list)
    weight: float = 1.0
    status: str = "active"
    source_origin: str = "preset"
    etag: str | None = None
    last_cursor: str | None = None
    health_status: str = "idle"

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "category_group": self.category_group,
            "name": self.name,
            "adapter": self.adapter,
            "runtime": self.runtime,
            "channel": self.channel,
            "default_category": self.default_category,
            "region": self.region,
            "target": self.target,
            "rules": self.rules,
            "topics": self.topics,
            "weight": self.weight,
            "status": self.status,
            "source_origin": self.source_origin,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "IntelSource":
        return cls(
            id=str(data.get("id", "")).strip(),
            category_group=str(data.get("category_group", "")).strip(),
            name=str(data.get("name", "")).strip(),
            adapter=str(data.get("adapter", "rss")).strip(),
            runtime=str(data.get("runtime", "cloud")).strip(),
            channel=str(data.get("channel", "blog")).strip(),
            default_category=str(data.get("default_category", "trend")).strip(),
            region=str(data.get("region", "全球")).strip() or "全球",
            target=str(data.get("target", "")).strip(),
            rules=dict(data.get("rules") or {}),
            topics=[str(t) for t in (data.get("topics") or [])],
            weight=float(data.get("weight", 1.0)),
            status=str(data.get("status", "active")).strip(),
            source_origin=str(data.get("source_origin", "preset")).strip(),
            etag=data.get("etag"),
            last_cursor=data.get("last_cursor"),
            health_status=str(data.get("health_status", "idle")),
        )


@dataclass
class RawPost:
    source_id: str
    source_name: str
    channel: str
    default_category: str
    title: str
    url: str
    url_hash: str
    content: str
    published_at: str
    author_or_org: str = ""
    region: str = "全球"
    sub_type: str = ""
    source_weight: float = 1.0
    preset_topics: list[str] = field(default_factory=list)
    metrics: dict[str, int] = field(default_factory=dict)
    deadline_hint: str | None = None
    funder_hint: str | None = None
    funding_amount_hint: str | None = None
    eligibility_hint: str | None = None


@dataclass
class EnrichedIntelItem:
    url_hash: str
    category: str
    title_raw: str
    title_zh: str
    summary_zh: str
    primary_url: str
    source_id: str
    source_name: str
    channel: str
    published_at: str
    sub_type: str = ""
    region: str = "全球"
    scope: str = "core"
    takeaway_zh: str = ""
    author_or_org: str = ""
    archive_md_path: str | None = None
    funder: str | None = None
    funding_amount: str | None = None
    deadline_at: str | None = None
    eligibility: str | None = None
    topics: list[str] = field(default_factory=list)
    entities: list[str] = field(default_factory=list)
    related_paper_ids: list[str] = field(default_factory=list)
    metrics: dict[str, int] = field(default_factory=dict)
    score: float = 0.0
    merge_into_item_id: str | None = None
    dropped_only: bool = False
    raw_content: str = ""

    def to_ingest_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "url_hash": self.url_hash,
            "category": self.category,
            "sub_type": self.sub_type,
            "title_raw": self.title_raw,
            "title_zh": self.title_zh,
            "summary_zh": self.summary_zh,
            "takeaway_zh": self.takeaway_zh,
            "primary_url": self.primary_url,
            "archive_md_path": self.archive_md_path,
            "source_id": self.source_id,
            "source_name": self.source_name,
            "channel": self.channel,
            "region": self.region,
            "scope": self.scope,
            "author_or_org": self.author_or_org,
            "published_at": self.published_at,
            "funder": self.funder,
            "funding_amount": self.funding_amount,
            "deadline_at": self.deadline_at,
            "eligibility": self.eligibility,
            "topics": self.topics,
            "entities": self.entities,
            "related_paper_ids": self.related_paper_ids[:5],
            "metrics": self.metrics,
            "score": round(self.score, 3),
            "dropped_only": self.dropped_only,
        }
        if self.merge_into_item_id:
            payload["merge_into_item_id"] = self.merge_into_item_id
        return payload


@dataclass
class SourceRunReport:
    source_id: str
    ok: bool
    health_status: str = "ok"
    error: str | None = None
    etag: str | None = None
    last_cursor: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_id": self.source_id,
            "ok": self.ok,
            "health_status": self.health_status,
            "error": self.error,
            "etag": self.etag,
            "last_cursor": self.last_cursor,
        }


def load_preset_intel_sources(path: Path) -> list[IntelSource]:
    if not path.exists():
        return []
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    return [IntelSource.from_dict(item) for item in raw.get("sources", [])]
