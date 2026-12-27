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

# Non-research administrative / disciplinary / HR notices that often appear on gov portals
_NON_RESEARCH_GOV_NOISE = (
    "开除公职",
    "开除党籍",
    "严重违纪",
    "立案调查",
    "涉嫌受贿",
    "纪检监察",
    "职务违法",
    "依托单位注册",
    "评审结果的通告",
    "部门预算",
    "部门决算",
    "三公经费",
    "干部任免",
    "公务员录用",
    "放假通知",
    "重要指示",
    "座谈会",
    "学习贯彻",
    "巡视整改",
    "食堂",
)


def prefilter_posts(posts: list[RawPost]) -> tuple[list[RawPost], list[RawPost]]:
    """Deterministic zero-token filter removing spam & non-research gov/admin noise."""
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
        if post.channel == "gov" and any(bad in title for bad in _NON_RESEARCH_GOV_NOISE):
            dropped.append(post)
            continue
        if post.channel in {"twitter", "xiaohongshu"}:
            likes = int(post.metrics.get("likes", 0))
            if len(post.content.strip()) < 20 and likes < 50:
                dropped.append(post)
                continue
        kept.append(post)

    return kept, dropped
