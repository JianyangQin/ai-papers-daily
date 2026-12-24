from __future__ import annotations

import base64
import hashlib
import hmac
import time
from typing import Any
from urllib.parse import quote_plus
import httpx

from pipeline.feishu_card import tracking_url
from pipeline.models import PublishedPaper, format_paper_highlights


def sign_dingtalk_webhook(
    webhook_url: str,
    secret: str = "",
    timestamp_ms: int | None = None,
) -> str:
    """Append DingTalk custom robot HMAC-SHA256 timestamp & sign query params when secret is set."""
    cleaned_url = webhook_url.strip()
    cleaned_secret = secret.strip()
    if not cleaned_url or not cleaned_secret:
        return cleaned_url

    ts = str(timestamp_ms if timestamp_ms is not None else int(time.time() * 1000))
    string_to_sign = f"{ts}\n{cleaned_secret}".encode("utf-8")
    digest = hmac.new(
        cleaned_secret.encode("utf-8"),
        string_to_sign,
        digestmod=hashlib.sha256,
    ).digest()
    sign = quote_plus(base64.b64encode(digest).decode("utf-8"))
    sep = "&" if "?" in cleaned_url else "?"
    return f"{cleaned_url}{sep}timestamp={ts}&sign={sign}"


def build_daily_dingtalk_markdown(
    batch_date: str,
    papers: list[PublishedPaper],
    worker_base_url: str,
    site_base_url: str,
) -> dict[str, Any]:
    """Render a DingTalk Markdown message for the daily Top N digest."""
    title = f"📚 今日 AI 论文精选 Top {len(papers)} · {batch_date}"
    topics = list(dict.fromkeys(p.topic for p in papers))
    lines: list[str] = [
        f"### {title}",
        f"> 覆盖方向：{' / '.join(topics)} · 共 **{len(papers)}** 篇精选",
        "",
    ]

    for idx, p in enumerate(papers, start=1):
        read_url = (
            tracking_url(worker_base_url, p.paper_id, "dingtalk")
            if worker_base_url
            else p.site_url
        )
        badge = p.highlights or format_paper_highlights(p.matched_authors, p.matched_affiliations)
        lines.append(f"#### #{idx} [{p.topic}] {p.title_zh}")
        if badge:
            lines.append(f"> {badge}")
        if p.summary_short:
            lines.append(f"{p.summary_short}")
        links = [f"[📖 阅读深度解读]({read_url})"]
        if p.arxiv_url:
            links.append(f"[arXiv 原文]({p.arxiv_url})")
        lines.append(" · ".join(links))
        lines.append("")

    if site_base_url:
        lines.append("---")
        lines.append(f"🌐 [打开完整论文站 · Ai, Papers Daily]({site_base_url})")
    else:
        lines.append("— Ai, Papers Daily")

    return {
        "msgtype": "markdown",
        "markdown": {
            "title": title,
            "text": "\n\n".join(line for line in lines if line != "").strip(),
        },
    }


def build_single_dingtalk_markdown(
    paper: PublishedPaper,
    worker_base_url: str,
    site_base_url: str,
) -> dict[str, Any]:
    """Render a DingTalk Markdown message for a single submitted paper."""
    title = f"📄 论文精选解读 · {paper.topic}"
    read_url = (
        tracking_url(worker_base_url, paper.paper_id, "dingtalk")
        if worker_base_url
        else paper.site_url
    )
    badge = paper.highlights or format_paper_highlights(
        paper.matched_authors, paper.matched_affiliations
    )
    submitter = f"团队成员推荐 ({paper.submitted_by})" if paper.submitted_by else "手动提交"
    lines: list[str] = [
        f"### {title}",
        f"**{paper.title_zh}**",
        f"*{paper.title}*",
    ]
    if badge:
        lines.append(f"> {badge}")
    if paper.summary_short:
        lines.append(paper.summary_short)
    links = [f"[📖 阅读深度解读]({read_url})"]
    if paper.arxiv_url:
        links.append(f"[arXiv 原文]({paper.arxiv_url})")
    if site_base_url:
        links.append(f"[🌐 Ai, Papers Daily]({site_base_url})")
    lines.append(" · ".join(links))
    lines.append(f"来源：{submitter} · Ai, Papers Daily")

    return {
        "msgtype": "markdown",
        "markdown": {
            "title": title,
            "text": "\n\n".join(lines),
        },
    }


def send_dingtalk_message(
    webhook_url: str,
    payload: dict[str, Any],
    secret: str = "",
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Send a JSON payload to a DingTalk custom robot webhook (with optional HMAC signing)."""
    signed_url = sign_dingtalk_webhook(webhook_url, secret)
    own_client = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        resp = http.post(signed_url, json=payload)
        resp.raise_for_status()
        data = resp.json()
        if data.get("errcode") != 0:
            raise RuntimeError(f"DingTalk webhook error: {data}")
        return data
    finally:
        if own_client:
            http.close()
