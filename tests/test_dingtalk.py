from __future__ import annotations

import json
import httpx
import pytest

from pipeline.dingtalk import (
    build_daily_dingtalk_markdown,
    build_single_dingtalk_markdown,
    send_dingtalk_message,
    sign_dingtalk_webhook,
)
from pipeline.models import PublishedPaper


def test_sign_dingtalk_webhook_appends_timestamp_and_sign() -> None:
    base = "https://oapi.dingtalk.com/robot/send?access_token=abc123"
    assert sign_dingtalk_webhook(base, "") == base

    signed = sign_dingtalk_webhook(base, "SEC_test_secret", timestamp_ms=1700000000000)
    assert signed.startswith(base + "&timestamp=1700000000000&sign=")
    sign_val = signed.split("&sign=")[1]
    assert len(sign_val) > 20


def test_build_and_send_dingtalk_markdown() -> None:
    paper = PublishedPaper(
        paper_id="20261223_2612.37651",
        arxiv_id="2612.37651",
        title="PurpAgent: Security Reasoning in Coding Agents",
        title_zh="把安全审查嵌入编码轨迹：PurpAgent 深度解读",
        topic="Agent 安全",
        published_date="2026-12-23",
        site_url="https://ai-papers-daily.pages.dev/202612/demo/",
        arxiv_url="https://arxiv.org/abs/2612.37651",
        summary_short="提出安全义务机制与 27B 双角色模型。",
        highlights="🌟 关注学者：张令明 (UIUC)",
        matched_authors=["张令明 (UIUC)"],
    )

    daily = build_daily_dingtalk_markdown(
        "2026-12-23",
        [paper],
        "https://ai-papers-daily.pages.dev",
        "https://ai-papers-daily.pages.dev",
    )
    assert daily["msgtype"] == "markdown"
    assert "Top 1" in daily["markdown"]["title"]
    assert "🌟 关注学者：张令明 (UIUC)" in daily["markdown"]["text"]
    assert "src=dingtalk" in daily["markdown"]["text"]

    single = build_single_dingtalk_markdown(
        paper,
        "https://ai-papers-daily.pages.dev",
        "https://ai-papers-daily.pages.dev",
    )
    assert single["msgtype"] == "markdown"
    assert "PurpAgent" in single["markdown"]["text"]

    captured: dict[str, object] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        captured["url"] = str(req.url)
        captured["body"] = json.loads(req.content.decode())
        return httpx.Response(200, json={"errcode": 0, "errmsg": "ok"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    res = send_dingtalk_message(
        "https://oapi.dingtalk.com/robot/send?access_token=tok",
        daily,
        secret="SEC_demo",
        client=client,
    )
    assert res == {"errcode": 0, "errmsg": "ok"}
    assert "timestamp=" in str(captured["url"])
    assert "sign=" in str(captured["url"])

    # Non-zero DingTalk errcode must raise RuntimeError
    bad_client = httpx.Client(
        transport=httpx.MockTransport(
            lambda req: httpx.Response(200, json={"errcode": 310000, "errmsg": "sign not match"})
        )
    )
    with pytest.raises(RuntimeError, match="310000"):
        send_dingtalk_message(
            "https://oapi.dingtalk.com/robot/send?access_token=tok",
            daily,
            secret="SEC_demo",
            client=bad_client,
        )
