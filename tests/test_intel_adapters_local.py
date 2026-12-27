from __future__ import annotations

from pipeline.intel.adapters.registry import get_adapter
from pipeline.intel.adapters.twitter_adapter import TwitterAdapter
from pipeline.intel.adapters.xhs_adapter import XhsAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource


def test_twitter_adapter_filters_low_likes_and_handles_auth_expiry():
    yaml_out = """
- id: "1001"
  author: "@AnthropicAI"
  text: "We are releasing our new Constitutional Classifiers benchmark for multi-step agent safety and tool sandboxing."
  likes: 320
  retweets: 85
  replies: 24
  created_at: "2026-12-27T01:00:00Z"
- id: "1002"
  author: "@AnthropicAI"
  text: "Thanks!"
  likes: 3
  retweets: 0
"""
    src = IntelSource(
        id="tw-anthropic",
        category_group="7_Twitter大牛与机构",
        name="Anthropic",
        adapter="twitter",
        runtime="local",
        channel="twitter",
        default_category="trend",
        target="@AnthropicAI",
        rules={"min_likes": 50},
    )

    guard = ComplianceGuard(min_domain_interval=0.0)
    adapter = TwitterAdapter(runner=lambda cmd: (0, yaml_out, ""), sleep_fn=lambda _: None, min_delay=0.0)
    res = adapter.fetch(src, set(), guard)
    assert res.ok is True
    assert len(res.posts) == 1
    assert res.posts[0].metrics["likes"] == 320
    assert "Constitutional Classifiers" in res.posts[0].content

    # Graceful auth_needed on expired Chrome login session
    expired = TwitterAdapter(
        runner=lambda cmd: (1, "", "Error: Chrome session not logged in (401)"),
        sleep_fn=lambda _: None,
        min_delay=0.0,
    )
    res_err = expired.fetch(src, set(), guard)
    assert res_err.ok is False
    assert res_err.health_status == "auth_needed"
    assert res_err.posts == []


def test_xhs_adapter_uses_xsec_token_url_filters_spam_and_stops_on_captcha():
    search_yaml = """
- title: "清华AI安全课题组招收2027年博士后与科研实习生（Agent安全方向）"
  url: "https://www.xiaohongshu.com/explore/note_aaa?xsec_token=valid_tok_1"
  likes: 88
  author: "课题组招人"
- title: "保研辅导论文代写保过加V"
  url: "https://www.xiaohongshu.com/explore/note_spam?xsec_token=spam_tok"
  likes: 500
  author: "广告号"
- title: "随手记一句"
  url: "https://www.xiaohongshu.com/explore/note_low?xsec_token=low_tok"
  likes: 2
  author: "路人"
"""
    detail_yaml = """
title: "清华AI安全课题组招收2027年博士后与科研实习生（Agent安全方向）"
content: "本课题组重点研究 Agent 工具调用安全、MCP 防注入与递归自我改进安全验证，欢迎联系。"
author: "课题组招人"
collects: 120
comments: 15
"""
    seen_cmds: list[list[str]] = []

    def fake_runner(cmd: list[str]) -> tuple[int, str, str]:
        seen_cmds.append(cmd)
        if "search" in cmd:
            return 0, search_yaml, ""
        if "note" in cmd:
            return 0, detail_yaml, ""
        return 1, "", "unexpected"

    src = IntelSource(
        id="xhs-recruiting",
        category_group="8_小红书科研风向与招人",
        name="小红书招人信号",
        adapter="xhs",
        runtime="local",
        channel="xiaohongshu",
        default_category="trend",
        target="AI 博士后 课题组",
        rules={"min_likes": 15, "max_detail_notes": 5, "exclude_keywords": ["保研辅导", "代写"]},
    )
    guard = ComplianceGuard(min_domain_interval=0.0)
    adapter = XhsAdapter(runner=fake_runner, sleep_fn=lambda _: None, min_delay=0.0)
    res = adapter.fetch(src, set(), guard)

    assert res.ok is True
    assert len(res.posts) == 1
    assert "xsec_token=valid_tok_1" in seen_cmds[1][3]
    # Canonical saved URL strips ephemeral xsec_token
    assert "xsec_token" not in res.posts[0].url
    assert res.posts[0].metrics["collects"] == 120

    # Captcha / verification aborts immediately with zero retries
    captcha_adapter = XhsAdapter(
        runner=lambda cmd: (1, "", "触发安全验证/验证码"),
        sleep_fn=lambda _: None,
        min_delay=0.0,
    )
    res_cap = captcha_adapter.fetch(src, set(), guard)
    assert res_cap.ok is False
    assert res_cap.health_status == "warn"
    assert get_adapter("twitter") is not None
    assert get_adapter("xhs") is not None
