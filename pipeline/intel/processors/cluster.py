from __future__ import annotations

import re
from typing import Any

from pipeline.intel.models import RawPost

_ARXIV_ID_RE = re.compile(r"\b(\d{4}\.\d{4,5})\b")
_EN_WORD_RE = re.compile(r"[a-z0-9]{3,}")
_ZH_CHAR_RE = re.compile(r"[\u4e00-\u9fff]+")


def _extract_tokens(text: str) -> set[str]:
    lowered = text.lower()
    tokens: set[str] = set(_EN_WORD_RE.findall(lowered))
    for seg in _ZH_CHAR_RE.findall(lowered):
        if len(seg) <= 2:
            tokens.add(seg)
        else:
            for i in range(len(seg) - 1):
                tokens.add(seg[i : i + 2])
    return tokens


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    union = len(a | b)
    return inter / union if union else 0.0


def find_cluster_matches(
    posts: list[RawPost],
    recent_items: list[dict[str, Any]],
    threshold: float = 0.55,
) -> dict[str, str]:
    """Match new posts against 7-day existing items; returns {url_hash: existing_item_id}."""
    if not posts or not recent_items:
        return {}

    existing_index: list[tuple[str, set[str], set[str]]] = []
    for item in recent_items:
        item_id = str(item.get("id") or "")
        if not item_id:
            continue
        blob = f"{item.get('title_raw', '')} {item.get('title_zh', '')} {item.get('summary_zh', '')[:200]}"
        arxiv_ids = set(_ARXIV_ID_RE.findall(blob))
        existing_index.append((item_id, _extract_tokens(blob), arxiv_ids))

    matches: dict[str, str] = {}
    for post in posts:
        if post.default_category == "deadline":
            continue
        p_blob = f"{post.title} {post.content[:240]}"
        p_tokens = _extract_tokens(p_blob)
        p_arxiv = set(_ARXIV_ID_RE.findall(f"{p_blob} {post.url}"))

        best_id = ""
        best_sim = 0.0
        for item_id, e_tokens, e_arxiv in existing_index:
            if p_arxiv and e_arxiv and (p_arxiv & e_arxiv):
                best_id = item_id
                best_sim = 1.0
                break
            sim = _jaccard(p_tokens, e_tokens)
            if sim > best_sim:
                best_sim = sim
                best_id = item_id

        if best_id and best_sim >= threshold:
            matches[post.url_hash] = best_id

    return matches
