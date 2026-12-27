from __future__ import annotations

from typing import Any

from pipeline.intel.models import EnrichedIntelItem


def link_related_papers(
    items: list[EnrichedIntelItem],
    recent_papers: list[dict[str, Any]],
    max_links: int = 5,
) -> None:
    """Cross-link intel items to existing AI Papers Daily articles by shared topic or entity mention."""
    if not items or not recent_papers:
        return

    for item in items:
        if item.dropped_only or item.category == "deadline":
            continue
        item_topics = {t.strip().lower() for t in item.topics if t.strip()}
        item_entities = {e.strip().lower() for e in item.entities if e.strip()}
        if not item_topics and not item_entities:
            continue

        scored: list[tuple[int, str, str]] = []
        for p in recent_papers:
            pid = str(p.get("paper_id") or "")
            if not pid:
                continue
            pts = 0
            p_topic = str(p.get("topic") or "").strip().lower()
            if p_topic and p_topic in item_topics:
                pts += 3
            p_blob = f"{p.get('title_zh', '')} {p.get('highlights', '')} {p.get('summary_short', '')}".lower()
            for ent in item_entities:
                if len(ent) >= 2 and ent in p_blob:
                    pts += 2
            if pts > 0:
                scored.append((pts, str(p.get("published_date") or ""), pid))

        scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
        item.related_paper_ids = [pid for _, _, pid in scored[:max_links]]
