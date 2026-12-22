from __future__ import annotations

import json
from typing import Any
from urllib.parse import quote
import httpx

from pipeline.models import CandidatePaper, PublishedPaper, format_paper_highlights

FEISHU_API_BASE = "https://open.feishu.cn/open-apis"


def tracking_url(worker_base_url: str, paper_id: str, src: str = "feishu") -> str:
    return f"{worker_base_url.rstrip('/')}/r/{quote(paper_id, safe='')}?src={src}"


def build_daily_card_json(
    batch_date: str,
    papers: list[PublishedPaper],
    worker_base_url: str,
    site_base_url: str,
) -> dict[str, Any]:
    topics = list(dict.fromkeys(p.topic for p in papers))
    elements: list[dict[str, Any]] = [
        {
            "tag": "markdown",
            "content": f"覆盖方向：{' '.join(f'`{t}`' for t in topics)}  ·  共 **{len(papers)}** 篇精选",
        }
    ]

    for idx, p in enumerate(papers, start=1):
        elements.append({"tag": "hr"})
        badge = p.highlights or format_paper_highlights(p.matched_authors, p.matched_affiliations)
        badge_line = f"\n{badge}" if badge else ""
        elements.append(
            {
                "tag": "markdown",
                "content": f"**#{idx} [{p.topic}] {p.title_zh}**{badge_line}\n{p.summary_short}",
            }
        )
        elements.append(
            {
                "tag": "column_set",
                "flex_mode": "none",
                "columns": [
                    {
                        "tag": "column",
                        "width": "auto",
                        "elements": [
                            {
                                "tag": "button",
                                "text": {"tag": "plain_text", "content": "📖 阅读解读 (0)"},
                                "type": "primary",
                                "size": "small",
                                "behaviors": [
                                    {
                                        "type": "open_url",
                                        "default_url": tracking_url(worker_base_url, p.paper_id, "feishu"),
                                    }
                                ],
                            }
                        ],
                    },
                    {
                        "tag": "column",
                        "width": "auto",
                        "elements": [
                            {
                                "tag": "button",
                                "text": {"tag": "plain_text", "content": "✅ 精读 (0)"},
                                "type": "default",
                                "size": "small",
                                "behaviors": [
                                    {
                                        "type": "callback",
                                        "value": {
                                            "type": "toggle_finish",
                                            "paper_id": p.paper_id,
                                            "card_mode": "daily",
                                            "batch_date": batch_date,
                                        },
                                    }
                                ],
                            }
                        ],
                    },
                    {
                        "tag": "column",
                        "width": "auto",
                        "elements": [
                            {
                                "tag": "button",
                                "text": {"tag": "plain_text", "content": "👍 推荐 (0)"},
                                "type": "default",
                                "size": "small",
                                "behaviors": [
                                    {
                                        "type": "callback",
                                        "value": {
                                            "type": "toggle_upvote",
                                            "paper_id": p.paper_id,
                                            "card_mode": "daily",
                                            "batch_date": batch_date,
                                        },
                                    }
                                ],
                            }
                        ],
                    },
                ],
            }
        )

    elements.append({"tag": "hr"})
    elements.append(
        {
            "tag": "column_set",
            "flex_mode": "none",
            "columns": [
                {
                    "tag": "column",
                    "width": "auto",
                    "elements": [
                        {
                            "tag": "button",
                            "text": {"tag": "plain_text", "content": "📊 本周阅读榜"},
                            "type": "default",
                            "size": "small",
                            "behaviors": [{"type": "callback", "value": {"type": "show_leaderboard"}}],
                        }
                    ],
                },
                {
                    "tag": "column",
                    "width": "auto",
                    "elements": [
                        {
                            "tag": "button",
                            "text": {"tag": "plain_text", "content": "🌐 打开完整论文站"},
                            "type": "default",
                            "size": "small",
                            "behaviors": [{"type": "open_url", "default_url": site_base_url}],
                        }
                    ],
                },
            ],
        }
    )

    return {
        "schema": "2.0",
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "blue",
            "title": {
                "tag": "plain_text",
                "content": f"📚 今日 AI 论文精选 Top {len(papers)} · {batch_date}",
            },
        },
        "body": {"elements": elements},
    }


def build_single_paper_card_json(
    paper: PublishedPaper,
    worker_base_url: str,
    site_base_url: str,
) -> dict[str, Any]:
    submitter = f"团队成员推荐 ({paper.submitted_by})" if paper.submitted_by else "手动提交"
    badge = paper.highlights or format_paper_highlights(
        paper.matched_authors, paper.matched_affiliations
    )
    badge_line = f"\n{badge}" if badge else ""
    return {
        "schema": "2.0",
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "turquoise",
            "title": {"tag": "plain_text", "content": f"📄 论文精选解读 · {paper.topic}"},
        },
        "body": {
            "elements": [
                {
                    "tag": "markdown",
                    "content": (
                        f"**{paper.title_zh}**\n*{paper.title}*{badge_line}\n\n"
                        f"{paper.summary_short}\n\n来源：{submitter}"
                    ),
                },
                {"tag": "hr"},
                {
                    "tag": "column_set",
                    "flex_mode": "none",
                    "columns": [
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "📖 阅读解读 (0)"},
                                    "type": "primary",
                                    "size": "small",
                                    "behaviors": [
                                        {
                                            "type": "open_url",
                                            "default_url": tracking_url(worker_base_url, paper.paper_id, "feishu"),
                                        }
                                    ],
                                }
                            ],
                        },
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "✅ 精读 (0)"},
                                    "type": "default",
                                    "size": "small",
                                    "behaviors": [
                                        {
                                            "type": "callback",
                                            "value": {
                                                "type": "toggle_finish",
                                                "paper_id": paper.paper_id,
                                                "card_mode": "single",
                                            },
                                        }
                                    ],
                                }
                            ],
                        },
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "👍 推荐 (0)"},
                                    "type": "default",
                                    "size": "small",
                                    "behaviors": [
                                        {
                                            "type": "callback",
                                            "value": {
                                                "type": "toggle_upvote",
                                                "paper_id": paper.paper_id,
                                                "card_mode": "single",
                                            },
                                        }
                                    ],
                                }
                            ],
                        },
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "🌐 论文站"},
                                    "type": "default",
                                    "size": "small",
                                    "behaviors": [{"type": "open_url", "default_url": site_base_url}],
                                }
                            ],
                        },
                    ],
                },
            ]
        },
    }


def build_candidate_picker_card_json(
    batch_date: str,
    candidates: list[CandidatePaper],
) -> dict[str, Any]:
    elements: list[dict[str, Any]] = [
        {
            "tag": "markdown",
            "content": f"今日候选池共 **{len(candidates)}** 篇，点击「选中/取消」优先置顶，超时将自动按得分补足 Top 10。",
        }
    ]
    for idx, c in enumerate(candidates[:15], start=1):
        elements.append({"tag": "hr"})
        elements.append(
            {
                "tag": "column_set",
                "flex_mode": "none",
                "columns": [
                    {
                        "tag": "column",
                        "width": "weighted",
                        "weight": 4,
                        "elements": [
                            {
                                "tag": "markdown",
                                "content": (
                                    f"**#{idx} [{c.primary_topic}] {c.title}** (`{c.score:.1f}`)"
                                    + (
                                        f"\n{format_paper_highlights(c.matched_authors, c.matched_affiliations)}"
                                        if (c.matched_authors or c.matched_affiliations)
                                        else ""
                                    )
                                    + f"\n{c.reason_zh}"
                                ),
                            }
                        ],
                    },
                    {
                        "tag": "column",
                        "width": "weighted",
                        "weight": 1,
                        "elements": [
                            {
                                "tag": "button",
                                "text": {"tag": "plain_text", "content": "📌 选中"},
                                "type": "default",
                                "size": "small",
                                "behaviors": [
                                    {
                                        "type": "callback",
                                        "value": {
                                            "type": "select_candidate",
                                            "batch_date": batch_date,
                                            "arxiv_id": c.arxiv_id,
                                        },
                                    }
                                ],
                            }
                        ],
                    },
                ],
            }
        )

    return {
        "schema": "2.0",
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "wathet",
            "title": {"tag": "plain_text", "content": f"🗂️ 今日 AI 论文候选池 · {batch_date}"},
        },
        "body": {"elements": elements},
    }


def render_wechat_digest(
    batch_date: str,
    papers: list[PublishedPaper],
    worker_base_url: str,
) -> str:
    lines = [f"【AI 论文每日精选 Top {len(papers)} · {batch_date}】", ""]
    for idx, p in enumerate(papers, start=1):
        url = tracking_url(worker_base_url, p.paper_id, "wechat")
        badge = p.highlights or format_paper_highlights(p.matched_authors, p.matched_affiliations)
        lines.append(f"{idx}. [{p.topic}] {p.title_zh}")
        if badge:
            lines.append(f"   {badge}")
        lines.append(f"   亮点：{p.summary_short}")
        lines.append(f"   阅读：{url}")
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def send_feishu_card(
    app_id: str,
    app_secret: str,
    chat_id: str,
    card: dict[str, Any],
    client: httpx.Client | None = None,
) -> str:
    own_client = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        tok_resp = http.post(
            f"{FEISHU_API_BASE}/auth/v3/tenant_access_token/internal",
            json={"app_id": app_id, "app_secret": app_secret},
        )
        tok_resp.raise_for_status()
        tok_data = tok_resp.json()
        if tok_data.get("code") != 0 or not tok_data.get("tenant_access_token"):
            raise RuntimeError(f"Feishu tenant_access_token error: {tok_data}")
        token = tok_data["tenant_access_token"]

        msg_resp = http.post(
            f"{FEISHU_API_BASE}/im/v1/messages",
            params={"receive_id_type": "chat_id"},
            headers={"Authorization": f"Bearer {token}"},
            json={
                "receive_id": chat_id,
                "msg_type": "interactive",
                "content": json.dumps(card, ensure_ascii=False),
            },
        )
        msg_resp.raise_for_status()
        msg_data = msg_resp.json()
        if msg_data.get("code") != 0:
            raise RuntimeError(f"Feishu send card error: {msg_data}")
        return str(msg_data.get("data", {}).get("message_id", ""))
    finally:
        if own_client:
            http.close()
