from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import httpx
import pytest

from pipeline.intel.adapters.ccf_ddl_adapter import CcfDdlAdapter
from pipeline.intel.adapters.chaspark_adapter import ChasparkAdapter
from pipeline.intel.adapters.html_list_adapter import HtmlListAdapter
from pipeline.intel.adapters.rss_adapter import RssAdapter
from pipeline.intel.compliance import (
    BlockedByComplianceError,
    BlockedByRobotsError,
    ComplianceGuard,
    RateLimitedOrChallengeError,
)
from pipeline.intel.models import IntelSource, load_preset_intel_sources
from pipeline.intel.url_norm import normalize_url, url_sha1


def test_url_normalization_strips_tracking_and_xsec_token():
    a = "https://www.nsfc.gov.cn/publish/portal0/tab434/info123.htm?utm_source=wechat&id=1#top"
    b = "https://www.nsfc.gov.cn/publish/portal0/tab434/info123.htm?id=1"
    assert normalize_url(a) == normalize_url(b)
    assert url_sha1(a) == url_sha1(b)

    xhs_a = "https://www.xiaohongshu.com/explore/abc123?xsec_token=tok1&xsec_source=pc_search"
    xhs_b = "https://www.xiaohongshu.com/explore/abc123?xsec_token=tok2"
    assert url_sha1(xhs_a) == url_sha1(xhs_b)


def test_compliance_guard_blocks_private_ip_login_paths_robots_and_challenges():
    sleeps: list[float] = []
    now = [100.0]

    def fake_clock() -> float:
        return now[0]

    def fake_sleep(sec: float) -> None:
        sleeps.append(sec)
        now[0] += sec

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /private/\n")
        if request.url.path == "/captcha":
            return httpx.Response(200, text="<html><body>Please verify you are a human (cf-turnstile)</body></html>")
        if request.url.path == "/limited":
            return httpx.Response(429, text="Too Many Requests")
        return httpx.Response(200, text="<html><body>OK public notice</body></html>")

    client = httpx.Client(transport=httpx.MockTransport(handler))
    guard = ComplianceGuard(
        http_client=client,
        min_domain_interval=3.0,
        allow_localhost_rss=False,
        sleep_fn=fake_sleep,
        clock_fn=fake_clock,
    )

    # SSRF / loopback / login / ISIS system paths blocked strictly
    with pytest.raises(BlockedByComplianceError):
        guard.validate_url("http://127.0.0.1:4000/feeds/all.atom")
    with pytest.raises(BlockedByComplianceError):
        guard.validate_url("http://192.168.1.10/admin")
    with pytest.raises(BlockedByComplianceError):
        guard.validate_url("https://grants.nsfc.gov.cn/isis/login")

    # robots.txt Disallow honored
    with pytest.raises(BlockedByRobotsError):
        guard.polite_get("https://public.example.gov.cn/private/doc.html")

    # Rate limit & CAPTCHA abort immediately
    with pytest.raises(RateLimitedOrChallengeError):
        guard.polite_get("https://public.example.gov.cn/captcha")
    with pytest.raises(RateLimitedOrChallengeError):
        guard.polite_get("https://public.example.gov.cn/limited")

    # Polite per-domain interval >= 3.0s enforced across successive requests
    guard.polite_get("https://public.example.gov.cn/ok1")
    guard.polite_get("https://public.example.gov.cn/ok2")
    assert any(s >= 3.0 for s in sleeps)


def test_seed_intel_sources_yaml_covers_all_9_groups():
    sources = load_preset_intel_sources(Path("config/intel_sources.yaml"))
    assert len(sources) >= 20
    groups = {s.category_group for s in sources}
    assert "1_政务公开申报指南" in groups
    assert "2_国家与省市人才帽子" in groups
    assert "3_国家政策与产业产品需求" in groups
    assert "7_Twitter大牛与机构" in groups
    assert "10_全球大厂与BOSS招聘风向" in groups
    regions = {s.region for s in sources}
    assert {"国家级", "广东省", "深圳市", "全球"}.issubset(regions)


def test_cloud_adapters_parse_rss_html_chaspark_and_ccf_ddl():
    future_date = (datetime.now(timezone.utc) + timedelta(days=30)).strftime("%Y-%m-%d 23:59:59")

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404)
        if url.endswith("/rss.xml"):
            return httpx.Response(
                200,
                text="""<?xml version="1.0"?>
                <rss version="2.0"><channel><title>Lab Blog</title>
                <item><title>New Agent Safety Framework</title><link>https://lab.example.com/post-1</link>
                <description>Detailed safety evaluation framework for tool-use agents.</description></item>
                </channel></rss>""",
            )
        if url.endswith("/notices/"):
            return httpx.Response(
                200,
                text="""<html><body><ul>
                <li><a href="ai-guide.html">2027年人工智能安全专项公开申报指南</a><span>2026-12-26</span></li>
                <li><a href="canteen.html">机关食堂元旦放假通知</a><span>2026-12-26</span></li>
                </ul></body></html>""",
            )
        if url.endswith("/notices/ai-guide.html"):
            return httpx.Response(
                200,
                text="<html><body><article><h1>2027年人工智能安全专项公开申报指南</h1><p>面向国内高校公开征集智能体安全与红队评测课题，资助强度300万元，截止日期2027年2月28日。</p></article></body></html>",
            )
        if url.endswith("/chaspark.json"):
            return httpx.Response(
                200,
                headers={"content-type": "application/json"},
                json={
                    "data": [
                        {
                            "id": "c1",
                            "title": "大模型推理安全防越狱机制难题揭榜",
                            "summary": "探索低开销推理期安全护栏技术。",
                            "reward": "火花奖 10万元",
                            "deadline": "2027-03-31",
                        }
                    ]
                },
            )
        if url.endswith("/allconf.yml"):
            return httpx.Response(
                200,
                text=f"""
- title: USENIX Security
  description: USENIX Security Symposium
  sub: SC
  rank:
    ccf: A
  confs:
    - year: 2027
      link: https://www.usenix.org/conference/usenixsecurity27
      date: August 2027
      place: Seattle, USA
      timeline:
        - deadline: "{future_date}"
          comment: Cycle 2
""",
            )
        return httpx.Response(404)

    guard = ComplianceGuard(
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        min_domain_interval=0.0,
    )

    rss_res = RssAdapter().fetch(
        IntelSource(
            id="s-rss",
            category_group="4_全球大厂与实验室博客",
            name="Lab",
            adapter="rss",
            target="https://lab.example.com/rss.xml",
        ),
        set(),
        guard,
    )
    assert len(rss_res.posts) == 1
    assert rss_res.posts[0].title == "New Agent Safety Framework"

    html_res = HtmlListAdapter().fetch(
        IntelSource(
            id="s-gov",
            category_group="1_政务公开申报指南",
            name="NSFC",
            adapter="html_list",
            channel="gov",
            default_category="grant",
            target="https://gov.example.cn/notices/",
            rules={"item_selector": "ul li a", "must_keywords": ["人工智能", "指南"]},
        ),
        set(),
        guard,
    )
    assert len(html_res.posts) == 1
    assert "人工智能安全专项" in html_res.posts[0].title
    assert "300万元" in html_res.posts[0].content

    ch_res = ChasparkAdapter().fetch(
        IntelSource(
            id="s-ch",
            category_group="3_企业真实难题悬赏",
            name="Chaspark",
            adapter="chaspark",
            channel="enterprise",
            default_category="demand",
            target="https://www.chaspark.com/chaspark.json",
            rules={"must_keywords": ["大模型", "安全"]},
        ),
        set(),
        guard,
    )
    assert len(ch_res.posts) == 1
    assert ch_res.posts[0].funding_amount_hint == "火花奖 10万元"

    ddl_res = CcfDdlAdapter().fetch(
        IntelSource(
            id="s-ddl",
            category_group="9_顶会截稿与公开补盲",
            name="CCF",
            adapter="ccf_ddl",
            channel="github",
            default_category="deadline",
            target="https://raw.githubusercontent.com/ccfddl/ccf-deadlines/main/allconf.yml",
            rules={"categories": ["SC"], "ranks": ["A"], "max_days_ahead": 90},
        ),
        set(),
        guard,
    )
    assert len(ddl_res.posts) == 1
    assert "USENIX Security 2027" in ddl_res.posts[0].title
