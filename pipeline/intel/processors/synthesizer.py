from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any


def _build_deterministic_radar(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    """Compute fallback 4-quadrant opportunity points directly from live cross-stream counts."""
    jobs_radar = snapshot.get("jobs_radar") or []
    role_jobs: dict[str, int] = {}
    for org in jobs_radar:
        for role, cnt in (org.get("role_breakdown") or {}).items():
            role_jobs[role] = role_jobs.get(role, 0) + int(cnt)

    def _match_jobs(topic: str) -> int:
        t = topic.lower()
        total = 0
        for role, cnt in role_jobs.items():
            rl = role.lower()
            if ("安全" in t or "红队" in t or "对齐" in t) and ("安全" in rl or "safety" in rl):
                total += cnt
            elif ("agent" in t or "智能体" in t) and ("agent" in rl):
                total += cnt
            elif ("多模态" in t or "世界模型" in t or "具身" in t) and ("多模态" in rl or "具身" in rl):
                total += cnt
            elif ("强化学习" in t or "推理" in t or "蒸馏" in t or "架构" in t) and ("大模型" in rl or "research" in rl):
                total += cnt
            elif ("工程" in t or "系统" in t) and ("算力" in rl or "infra" in rl):
                total += cnt
        return total

    points: list[dict[str, Any]] = []
    for row in (snapshot.get("topic_pulse") or [])[:10]:
        topic = str(row.get("topic") or "").strip()
        if not topic:
            continue
        papers = int(row.get("papers_count") or 0)
        trends = int(row.get("trends_count") or 0)
        grants = int(row.get("grants_demands_count") or 0)
        jobs = _match_jobs(topic)
        acad = min(95, int(papers * 12 + trends * 10 + 15))
        ind = min(95, int(min(jobs, 300) * 0.25 + grants * 18 + 12))
        if acad >= 50 and ind >= 50:
            quad = "🔥 产学共振主赛道"
        elif ind >= 50:
            quad = "🌊 产业蓝海/缺口"
        elif acad >= 50:
            quad = "🔬 学术前沿探索"
        else:
            quad = "👀 早期观察区"
        points.append(
            {
                "topic": topic,
                "academic_score": acad,
                "industry_score": ind,
                "papers": papers,
                "trends": trends,
                "grants": grants,
                "jobs": jobs,
                "quadrant": quad,
                "note_zh": f"论文 {papers} 篇 · 风向 {trends} 条 · 项目/需求 {grants} 条 · 关联在招 {jobs} 岗",
            }
        )
    return points


def _extract_json_object(raw: str) -> dict[str, Any] | None:
    s = raw.strip()
    start, end = s.find("{"), s.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(s[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def generate_cross_stream_synthesis(
    snapshot: dict[str, Any],
    llm_client: Any,
    writer_model: str = "gpt-4o",
    report_date: str | None = None,
) -> dict[str, Any]:
    """Fuse papers + grants/talents + trends + global AI jobs into strategic Chinese analysis & advice."""
    today = report_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    radar_fallback = _build_deterministic_radar(snapshot)
    summary = snapshot.get("summary") or {}

    fallback: dict[str, Any] = {
        "report_date": today,
        "headline_zh": (
            f"全局态势：监控 {summary.get('total_job_openings', 0)} 个 AI 大厂岗位、"
            f"{summary.get('open_grants_count', 0)} 项项目指南与 {len(snapshot.get('trends') or [])} 条前沿风向"
        ),
        "executive_summary_zh": (
            "当前科研情报网已汇总论文解读、国家/省市项目与人才政策、全球前沿风向及顶级 AI 实验室在招岗位四条信息流。"
            "建议重点关注右上象限「产学共振主赛道」的交叉选题，并留意大厂大规模扩招但论文尚未内卷的工程与安全落地缺口。"
        ),
        "convergences": [],
        "blindspots": [],
        "recommendations": [
            {
                "kind": "research",
                "title": "聚焦 Agent 安全与可解释性交叉评测",
                "rationale_zh": "大厂安全与 Agent 岗位同步高需求，结合最新激活探针与过合规痛点易产出高影响论文。",
                "priority": "high",
            }
        ],
        "radar_points": radar_fallback,
    }

    if llm_client is None:
        return fallback

    compact_context = {
        "date": today,
        "summary": summary,
        "topic_pulse_14d": (snapshot.get("topic_pulse") or [])[:12],
        "grants_and_talents": [
            {
                "category": x.get("category"),
                "region": x.get("region"),
                "title": x.get("title_zh"),
                "funder": x.get("funder"),
                "amount": x.get("funding_amount"),
                "deadline": x.get("deadline_at"),
            }
            for x in ((snapshot.get("grants") or []) + (snapshot.get("talents") or []))[:12]
        ],
        "policy_and_industry_products": [
            {
                "category": x.get("category"),
                "region": x.get("region"),
                "org": x.get("funder"),
                "title": x.get("title_zh"),
                "summary": (x.get("summary_zh") or "")[:140],
                "takeaway": (x.get("takeaway_zh") or "")[:100],
            }
            for x in (snapshot.get("demands") or [])[:14]
        ],
        "trends_core_and_frontier": [
            {
                "scope": x.get("scope"),
                "title": x.get("title_zh"),
                "summary": (x.get("summary_zh") or "")[:140],
                "takeaway": (x.get("takeaway_zh") or "")[:100],
            }
            for x in (snapshot.get("trends") or [])[:18]
        ],
        "global_ai_jobs": [
            {
                "org": j.get("org_name"),
                "total": j.get("total_openings"),
                "ai_core": j.get("ai_research_openings"),
                "roles": j.get("role_breakdown"),
                "summary": (j.get("trend_summary_zh") or "")[:120],
            }
            for j in (snapshot.get("jobs_radar") or [])[:10]
        ],
        "upcoming_deadlines": [
            {"title": d.get("title_zh"), "deadline": d.get("deadline_at")}
            for d in (snapshot.get("deadlines") or [])[:8]
        ],
    }

    prompt = (
        "你是顶级高校 AI 研究院的首席科研战略顾问。请综合下面 6 大模块的真实跨源数据（论文热度、国家/广东/深圳项目与人才指南、国家政策规划与大厂产品落地动态、全球核心与跨界前沿风向、7大全球AI实验室在招岗位分布、顶会截稿日历），\n"
        "生成一份**高度凝练、有真知灼见、直接指导行动**的《科研态势综合研判报告》（绝不要简单复述列表，必须跨源交叉推导！）。\n\n"
        "请严格输出一个 JSON 对象，包含以下字段：\n"
        "1. headline_zh: 一句话总判断（20~40字，犀利点明当前产学研核心变化）；\n"
        "2. executive_summary_zh: 120~200字全局战略摘要（串联学术产出、大厂真金白银招人方向、政府资金流向三者之间的关系与张力）；\n"
        "3. convergences: 数组（3~4条），跨源强共振机会，每项含 {title, streams: ['论文','大厂招聘','项目指南','前沿风向'等子集], evidence: '引用具体数字或案例', analysis_zh: '深度研判为什么值得现在切入'}；\n"
        "4. blindspots: 数组（2~3条），错配蓝海与信息茧房预警（重点指出外部大厂在猛招或国际大牛在热议，但当前论文关注方向覆盖偏少的新赛道），每项含 {domain, signal_zh, gap_zh, action_zh}；\n"
        "5. recommendations: 数组（4~6条），分三类给出具体可执行的行动建议，每项含 {kind: 'research'|'grant'|'career', title, rationale_zh: '具体怎么做+为什么', priority: 'high'|'medium'}；\n"
        "6. radar_points: 数组（6~9个核心+跨界赛道），用于绘制四象限机会雷达图，每项含 {topic, academic_score: 0-100整数, industry_score: 0-100整数, papers: 整数, trends: 整数, grants: 整数, jobs: 整数, quadrant: '🔥 产学共振主赛道'|'🌊 产业蓝海/缺口'|'🔬 学术前沿探索'|'👀 早期观察区', note_zh: '不超过35字的一句话定性点评'}。\n\n"
        f"跨源实时数据盘：\n{json.dumps(compact_context, ensure_ascii=False)}"
    )

    try:
        resp = llm_client.chat.completions.create(
            model=writer_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
        )
        parsed = _extract_json_object(resp.choices[0].message.content or "")
        if parsed and parsed.get("headline_zh") and parsed.get("executive_summary_zh"):
            return {
                "report_date": today,
                "headline_zh": str(parsed["headline_zh"]).strip(),
                "executive_summary_zh": str(parsed["executive_summary_zh"]).strip(),
                "convergences": parsed.get("convergences") or [],
                "blindspots": parsed.get("blindspots") or [],
                "recommendations": parsed.get("recommendations") or [],
                "radar_points": parsed.get("radar_points") or radar_fallback,
            }
    except Exception:
        pass
    return fallback
