from __future__ import annotations

from functools import lru_cache
import json
import math
import re
from typing import Any
import unicodedata

from pipeline.models import CandidatePaper, Interest, TrackedEntity, normalize_arxiv_id


def merge_and_dedup(
    arxiv_papers: list[CandidatePaper],
    hf_map: dict[str, dict[str, Any]],
    published_ids: set[str] | None = None,
) -> list[CandidatePaper]:
    """Merge arXiv and HF Daily candidates, deduplicate by canonical arxiv_id, and drop published."""
    skip = {normalize_arxiv_id(pid) for pid in (published_ids or set())}
    merged: dict[str, CandidatePaper] = {}

    for paper in arxiv_papers:
        aid = normalize_arxiv_id(paper.arxiv_id)
        if aid in skip or aid in merged:
            continue
        paper.arxiv_id = aid
        if aid in hf_map:
            hf = hf_map[aid]
            paper.hf_upvotes = max(paper.hf_upvotes, int(hf.get("hf_upvotes", 0)))
            if not paper.github_url and hf.get("github_url"):
                paper.github_url = str(hf["github_url"])
        merged[aid] = paper

    # Also include high-signal HF Daily papers even if missed by arXiv category window
    for aid, hf in hf_map.items():
        if aid in skip or aid in merged:
            continue
        if not hf.get("title"):
            continue
        merged[aid] = CandidatePaper(
            arxiv_id=aid,
            title=str(hf["title"]),
            authors=[str(a) for a in hf.get("authors", [])],
            abstract=str(hf.get("abstract", "")),
            hf_upvotes=int(hf.get("hf_upvotes", 0)),
            github_url=str(hf.get("github_url", "")),
        )

    return list(merged.values())


@lru_cache(maxsize=8192)
def _norm_person(name: str) -> str:
    decomposed = unicodedata.normalize("NFKD", name)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(re.findall(r"[a-z0-9]+", ascii_only.lower()))


@lru_cache(maxsize=1024)
def _compile_org_pattern(term: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", re.IGNORECASE)


def match_watchlist(
    paper: CandidatePaper,
    watchlist: list[TrackedEntity] | None,
    extra_text: str = "",
) -> tuple[list[str], list[str], float]:
    """Match paper authors and abstract/affiliation text against tracked scholars & orgs."""
    if not watchlist:
        return [], [], 0.0

    paper_author_norms = {_norm_person(a) for a in paper.authors if a.strip()}
    haystack = f"{paper.title}\n{paper.abstract}\n{extra_text}".strip()

    matched_authors: list[str] = []
    matched_orgs: list[str] = []
    author_bonus = 0.0
    org_bonus = 0.0

    for entity in watchlist:
        if entity.status != "active":
            continue
        names = [entity.name, *entity.aliases]
        if entity.kind == "author":
            if paper_author_norms and any(
                _norm_person(n) in paper_author_norms for n in names if n.strip()
            ):
                label = entity.display_name or entity.name
                if label not in matched_authors:
                    matched_authors.append(label)
                    author_bonus = min(author_bonus + max(entity.boost, 0.0), 3.5)
        elif entity.kind == "affiliation" and haystack:
            for alias in names:
                cleaned = alias.strip()
                if not cleaned:
                    continue
                if _compile_org_pattern(cleaned).search(haystack):
                    label = entity.display_name or entity.name
                    if label not in matched_orgs:
                        matched_orgs.append(label)
                        org_bonus = min(org_bonus + max(entity.boost, 0.0), 1.5)
                    break

    total_bonus = round(author_bonus + org_bonus, 3)
    return matched_authors, matched_orgs, total_bonus


def _heuristic_score(
    paper: CandidatePaper,
    interests: list[Interest],
    watchlist: list[TrackedEntity] | None = None,
) -> tuple[float, str, float]:
    haystack = f"{paper.title} {paper.abstract}".lower()
    m_authors, m_orgs, watch_bonus = match_watchlist(paper, watchlist)
    if m_authors:
        paper.matched_authors = m_authors
    if m_orgs:
        paper.matched_affiliations = m_orgs

    # Collect preferred topics from matched tracked scholars/orgs to sharpen domain attribution
    preferred_topics: set[str] = set()
    if watchlist and (m_authors or m_orgs):
        matched_labels = set(m_authors) | set(m_orgs)
        for entity in watchlist:
            if entity.status == "active" and (entity.display_name or entity.name) in matched_labels:
                for t in entity.topics:
                    preferred_topics.add(t.strip().lower())

    best_score = 0.0
    best_topic = interests[0].name if interests else "其他"

    for interest in interests:
        kw_hits = sum(1 for kw in interest.keywords if kw.lower() in haystack)
        cat_hits = sum(1 for c in interest.categories if c in paper.categories)
        topic_hint = (
            0.8
            if (
                interest.name.strip().lower() in preferred_topics
                or interest.id.strip().lower() in preferred_topics
            )
            else 0.0
        )
        raw_match = min(kw_hits * 1.2 + cat_hits * 0.6 + topic_hint, 5.0)
        weighted = raw_match * interest.weight
        if weighted > best_score:
            best_score = weighted
            best_topic = interest.name

    hf_bonus = min(paper.hf_upvotes / 20.0, 2.0)
    code_bonus = 0.5 if paper.github_url else 0.0
    total = round(best_score + hf_bonus + code_bonus + watch_bonus, 3)
    return total, best_topic, watch_bonus


def _extract_json_array(text: str) -> list[dict[str, Any]]:
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    parsed = json.loads(cleaned)
    if isinstance(parsed, list):
        return [x for x in parsed if isinstance(x, dict)]
    if isinstance(parsed, dict):
        for key in ("papers", "results", "items", "scores"):
            if isinstance(parsed.get(key), list):
                return [x for x in parsed[key] if isinstance(x, dict)]
    raise ValueError("Expected JSON array from LLM ranking response")


def coarse_rank_candidates(
    papers: list[CandidatePaper],
    interests: list[Interest],
    llm_client: Any,
    fast_model: str,
    top_k: int = 25,
    pre_filter_limit: int = 60,
    watchlist: list[TrackedEntity] | None = None,
) -> list[CandidatePaper]:
    """Two-step coarse filter: deterministic heuristic (+ watchlist boost) -> FAST_MODEL batch scoring -> Top K."""
    if not papers:
        return []

    heuristics: dict[str, tuple[float, str, float]] = {}
    for p in papers:
        h_score, topic, watch_bonus = _heuristic_score(p, interests, watchlist=watchlist)
        heuristics[p.arxiv_id] = (h_score, topic, watch_bonus)
        p.score = h_score
        p.primary_topic = p.primary_topic or topic

    shortlist = sorted(papers, key=lambda p: p.score, reverse=True)[:pre_filter_limit]
    topic_names = [i.name for i in interests] or ["其他"]

    for start in range(0, len(shortlist), 10):
        batch = shortlist[start : start + 10]
        if llm_client is None:
            for p in batch:
                author_note = (
                    f"（🌟 关注学者：{'、'.join(p.matched_authors[:2])}）"
                    if p.matched_authors
                    else ""
                )
                p.reason_zh = p.reason_zh or f"匹配关注方向「{p.primary_topic}」{author_note}"
            continue

        batch_items = [
            {
                "arxiv_id": p.arxiv_id,
                "title": p.title,
                "abstract": p.abstract[:900],
                "hf_upvotes": p.hf_upvotes,
                "tracked_authors": p.matched_authors,
            }
            for p in batch
        ]
        prompt = (
            "你是资深 AI 研究审稿人。请对以下论文逐篇打分并归类到最贴合的方向。\n"
            f"可选方向列表：{json.dumps(topic_names, ensure_ascii=False)}\n"
            "请严格输出 JSON 数组，每个元素包含字段："
            'arxiv_id, innovation (1-10), practicality (1-10), relevance (1-10), primary_topic, reason_zh (不超过40字的中文推荐理由)。\n'
            f"论文列表：\n{json.dumps(batch_items, ensure_ascii=False)}"
        )

        try:
            resp = llm_client.chat.completions.create(
                model=fast_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.2,
            )
            content = resp.choices[0].message.content or ""
            scored_list = _extract_json_array(content)
            scored_map = {}
            for item in scored_list:
                try:
                    aid = normalize_arxiv_id(str(item.get("arxiv_id", "")))
                    scored_map[aid] = item
                except ValueError:
                    continue

            for p in batch:
                h_score, h_topic, watch_bonus = heuristics[p.arxiv_id]
                s = scored_map.get(p.arxiv_id)
                if s:
                    llm_avg = (
                        float(s.get("innovation", 5)) * 0.4
                        + float(s.get("practicality", 5)) * 0.3
                        + float(s.get("relevance", 5)) * 0.3
                    )
                    p.score = round(
                        llm_avg * 0.75 + min(h_score, 10.0) * 0.25 + min(watch_bonus, 3.5) * 0.6,
                        3,
                    )
                    cand_topic = str(s.get("primary_topic", "")).strip()
                    p.primary_topic = cand_topic if cand_topic in topic_names else h_topic
                    p.reason_zh = str(s.get("reason_zh", "")).strip() or f"方向「{p.primary_topic}」高相关性论文"
                else:
                    p.reason_zh = p.reason_zh or f"匹配关注方向「{h_topic}」"
        except Exception:
            # Graceful fallback to heuristic scores on malformed LLM output or transient error
            for p in batch:
                h_score, h_topic, _ = heuristics[p.arxiv_id]
                p.score = h_score
                p.primary_topic = p.primary_topic or h_topic
                p.reason_zh = p.reason_zh or f"匹配关注方向「{h_topic}」"

    ranked = sorted(shortlist, key=lambda p: p.score, reverse=True)
    return ranked[:top_k]


def select_top_papers(
    candidates: list[CandidatePaper],
    active_topic_count: int,
    top_n: int = 10,
    pinned_ids: set[str] | None = None,
    rejected_ids: set[str] | None = None,
) -> list[CandidatePaper]:
    """Select final Top N papers honoring human pins, rejections, and topic diversity caps."""
    pins = {normalize_arxiv_id(x) for x in (pinned_ids or set())}
    rejects = {normalize_arxiv_id(x) for x in (rejected_ids or set())}

    max_per_topic = (
        3
        if active_topic_count >= 4
        else max(math.ceil(top_n / max(active_topic_count, 1)) + 1, top_n)
    )

    selected: list[CandidatePaper] = []
    seen_ids: set[str] = set()
    topic_counts: dict[str, int] = {}

    # 1. Human-pinned candidates go first unconditionally
    for c in candidates:
        aid = normalize_arxiv_id(c.arxiv_id)
        if aid in rejects:
            continue
        if aid in pins or c.status == "selected":
            if aid not in seen_ids:
                selected.append(c)
                seen_ids.add(aid)
                topic = c.primary_topic or "其他"
                topic_counts[topic] = topic_counts.get(topic, 0) + 1
                if len(selected) >= top_n:
                    return selected

    # 2. Fill remaining slots respecting per-topic cap
    sorted_rest = sorted(candidates, key=lambda c: c.score, reverse=True)
    overflow: list[CandidatePaper] = []

    for c in sorted_rest:
        aid = normalize_arxiv_id(c.arxiv_id)
        if aid in seen_ids or aid in rejects or c.status in {"rejected", "published", "failed"}:
            continue
        topic = c.primary_topic or "其他"
        if topic_counts.get(topic, 0) < max_per_topic:
            selected.append(c)
            seen_ids.add(aid)
            topic_counts[topic] = topic_counts.get(topic, 0) + 1
            if len(selected) >= top_n:
                return selected
        else:
            overflow.append(c)

    # 3. If diversity cap left slots unfilled, backfill from overflow by score
    for c in overflow:
        if len(selected) >= top_n:
            break
        selected.append(c)

    return selected
