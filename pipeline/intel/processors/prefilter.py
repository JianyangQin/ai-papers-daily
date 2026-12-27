from __future__ import annotations

from pipeline.intel.models import RawPost

_SPAM_KEYWORDS = (
    "代写论文",
    "保研辅导",
    "润色机构",
    "加v领取",
    "扫码免费领",
    "卖课",
)


def prefilter_posts(posts: list[RawPost]) -> tuple[list[RawPost], list[RawPost]]:
    """Deterministic zero-token filter removing obvious spam/empty noise while preserving grants."""
    kept: list[RawPost] = []
    dropped: list[RawPost] = []

    for post in posts:
        title = post.title.strip()
        text = f"{title} {post.content[:500]}".lower()
        if len(title) < 4:
            dropped.append(post)
            continue
        if any(bad in text for bad in _SPAM_KEYWORDS):
            dropped.append(post)
            continue
        # Social short-post noise check (skip tiny one-liners without links or engagement)
        if post.channel in {"twitter", "xiaohongshu"}:
            likes = int(post.metrics.get("likes", 0))
            if len(post.content.strip()) < 20 and likes < 50:
                dropped.append(post)
                continue
        kept.append(post)

    return kept, dropped
