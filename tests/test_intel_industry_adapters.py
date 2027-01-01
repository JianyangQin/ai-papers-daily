from __future__ import annotations

import json
import httpx

from pipeline.intel.adapters.bilibili_adapter import BilibiliAdapter
from pipeline.intel.adapters.douyin_adapter import DouyinAdapter
from pipeline.intel.adapters.gov_policy_adapter import GovPolicyAdapter
from pipeline.intel.adapters.hn_adapter import HackerNewsAdapter
from pipeline.intel.adapters.jianyu_adapter import JianyuAdapter
from pipeline.intel.adapters.registry import list_registered_adapters
from pipeline.intel.adapters.zhihu_adapter import ZhihuAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource


def _make_source(adapter: str, target: str, rules: dict | None = None, channel: str = "enterprise") -> IntelSource:
    return IntelSource(
        id=f"test-{adapter}",
        category_group="3_国家政策与产业产品需求",
        name=f"Test {adapter}",
        adapter=adapter,
        runtime="cloud" if adapter in {"gov_policy", "hackernews"} else "local",
        channel=channel,
        default_category="policy" if adapter == "gov_policy" else "demand",
        region="国家级",
        target=target,
        rules=rules or {},
        weight=2.0,
    )


def test_all_new_adapters_are_registered():
    names = set(list_registered_adapters())
    assert {"gov_policy", "hackernews", "zhihu", "bilibili", "jianyu", "douyin"}.issubset(names)


def test_gov_policy_adapter_filters_and_extracts_detail():
    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404)
        if url.endswith("ZUIXINZHENGCE.json"):
            return httpx.Response(
                200,
                json=[
                    {
                        "TITLE": "国务院办公厅关于加快人工智能算力基础设施建设的指导意见",
                        "SUB_TITLE": "",
                        "URL": "https://www.gov.cn/zhengce/content/202612/content_1.htm",
                        "DOCRELPUBTIME": "2026-12-30",
                    },
                    {
                        "TITLE": "国务院办公厅关于2027年节假日放假安排的通知",
                        "SUB_TITLE": "",
                        "URL": "https://www.gov.cn/zhengce/content/202612/content_2.htm",
                        "DOCRELPUBTIME": "2026-12-30",
                    },
                ],
            )
        return httpx.Response(
            200,
            text="<html><body><div id='UCAP-CONTENT'>全面统筹国家算力枢纽与人工智能行业标准体系建设，推动大模型与工业制造深度融合。</div></body></html>",
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    guard = ComplianceGuard(http_client=client, sleep_fn=lambda _: None)
    src = _make_source(
        "gov_policy",
        "https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json",
        rules={"must_keywords": ["人工智能", "算力"], "exclude_keywords": ["放假"], "lookback_days": 3650},
        channel="gov",
    )
    res = GovPolicyAdapter().fetch(src, set(), guard)
    assert res.ok
    assert len(res.posts) == 1
    assert "算力基础设施" in res.posts[0].title
    assert "工业制造深度融合" in res.posts[0].content


def test_hackernews_adapter_parses_algolia_hits():
    def handler(req: httpx.Request) -> httpx.Response:
        if str(req.url).endswith("/robots.txt"):
            return httpx.Response(404)
        return httpx.Response(
            200,
            json={
                "hits": [
                    {
                        "objectID": "999001",
                        "title": "Show HN: Open-source sandboxed MCP gateway for enterprise AI agents",
                        "url": "https://github.com/example/mcp-gateway",
                        "author": "dev1",
                        "points": 142,
                        "num_comments": 55,
                        "created_at": "2026-12-31T10:00:00Z",
                        "story_text": "<p>Built after hitting auth issues in production.</p>",
                    }
                ]
            },
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    guard = ComplianceGuard(http_client=client, sleep_fn=lambda _: None)
    src = _make_source("hackernews", "AI agent", rules={"min_points": 40}, channel="hackernews")
    res = HackerNewsAdapter().fetch(src, set(), guard)
    assert res.ok
    assert len(res.posts) == 1
    assert res.posts[0].metrics["points"] == 142
    assert "hitting auth issues in production" in res.posts[0].content


def test_zhihu_bilibili_jianyu_douyin_local_adapters_parse_and_filter():
    guard = ComplianceGuard(sleep_fn=lambda _: None)

    # 1. Zhihu
    zh_json = "(node:1) Warning\n" + json.dumps(
        [
            {"title": "我们在银行生产环境落地Agent踩过的5个坑", "url": "https://www.zhihu.com/question/1/answer/2", "excerpt": "权限隔离和审计最难", "votes": 180, "author": "某架构师"},
            {"title": "AI副业卖课月入十万", "url": "https://www.zhihu.com/question/2/answer/3", "excerpt": "买课", "votes": 500},
        ],
        ensure_ascii=False,
    )
    zh_res = ZhihuAdapter(runner=lambda _c: (0, zh_json, ""), sleep_fn=lambda _: None, min_delay=0).fetch(
        _make_source("zhihu", "Agent 落地", rules={"min_votes": 20, "exclude_keywords": ["卖课"]}),
        set(),
        guard,
    )
    assert zh_res.ok and len(zh_res.posts) == 1
    assert zh_res.posts[0].metrics["votes"] == 180

    # 2. Bilibili (search + summary)
    def bili_runner(cmd: list[str]):
        if "summary" in cmd:
            return (0, json.dumps([{"summary": "实测宇树新一代机器人步态与工厂搬运能力"}]), "")
        return (
            0,
            json.dumps(
                [
                    {"title": "宇树人形机器人进厂实测", "author": "硬核科技", "score": 85000, "url": "https://www.bilibili.com/video/BV1xx411c7mD"},
                    {"title": "低播放测试", "author": "小号", "score": 120, "url": "https://www.bilibili.com/video/BV1yy411c7mD"},
                ]
            ),
            "",
        )

    bili_res = BilibiliAdapter(runner=bili_runner, sleep_fn=lambda _: None, min_delay=0).fetch(
        _make_source("bilibili", "人形机器人", rules={"min_plays": 5000, "fetch_summary": True}),
        set(),
        guard,
    )
    assert bili_res.ok and len(bili_res.posts) == 1
    assert "工厂搬运能力" in bili_res.posts[0].content

    # 3. Jianyu procurement
    jy_json = json.dumps(
        [
            {
                "content_type": "招标公告",
                "title": "某省电网人工智能大模型安全评测平台采购项目",
                "published_at": "2026-12-30",
                "project_code": "SGCC-2026-AI",
                "budget_or_limit": "480万元",
                "url": "https://www.jianyu360.cn/article/content/12345.html",
            }
        ],
        ensure_ascii=False,
    )
    jy_res = JianyuAdapter(runner=lambda _c: (0, jy_json, ""), sleep_fn=lambda _: None, min_delay=0).fetch(
        _make_source("jianyu", "大模型 安全评测", rules={"since_days": 14}),
        set(),
        guard,
    )
    assert jy_res.ok and len(jy_res.posts) == 1
    assert jy_res.posts[0].funding_amount_hint == "480万元"

    # 4. Douyin (filters spam & low likes, parses '1.2万')
    dy_json = json.dumps(
        [
            {"desc": "华为最新具身智能工厂产线现场演示", "author": "科技一线", "likes": "1.2万", "url": "https://www.douyin.com/video/7400001"},
            {"desc": "AI副业卖课暴富训练营", "author": "营销号", "likes": "5万", "url": "https://www.douyin.com/video/7400002"},
            {"desc": "普通随手拍", "author": "路人", "likes": 12, "url": "https://www.douyin.com/video/7400003"},
        ],
        ensure_ascii=False,
    )
    dy_res = DouyinAdapter(runner=lambda _c: (0, dy_json, ""), sleep_fn=lambda _: None, min_delay=0).fetch(
        _make_source("douyin", "具身智能", rules={"min_likes": 300}),
        set(),
        guard,
    )
    assert dy_res.ok and len(dy_res.posts) == 1
    assert dy_res.posts[0].metrics["likes"] == 12000

    # 5. Auth error graceful classification (never crashes)
    auth_res = DouyinAdapter(
        runner=lambda _c: (1, "", "AuthRequiredError: blocked behind a login wall"),
        sleep_fn=lambda _: None,
        min_delay=0,
    ).fetch(_make_source("douyin", "具身智能"), set(), guard)
    assert not auth_res.ok
    assert auth_res.health_status == "auth_needed"
