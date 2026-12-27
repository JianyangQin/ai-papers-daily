from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
import json
from typing import Any

from pipeline.intel.adapters.twitter_adapter import CommandRunner, default_command_runner
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource

_ROLE_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("安全与对齐 (Safety/Security)", ("safety", "alignment", "security", "red team", "trust", "interpretability", "safeguard", "安全", "对齐", "红队")),
    ("大模型/核心研发 (Research)", ("research scientist", "research engineer", "pre-training", "post-training", "reinforcement learning", "rl", "reasoning", "foundation model", "大模型", "算法研究", "科学家")),
    ("Agent/应用工程 (Agent/Applied)", ("agent", "applied ai", "forward deployed", "coding", "mcp", "tool", "智能体", "应用算法", "大模型应用")),
    ("多模态/具身/机器人 (Multimodal/Robotics)", ("robot", "humanoid", "embodied", "multimodal", "vision", "video", "audio", "speech", "world model", "具身", "机器人", "多模态", "视觉")),
    ("算力/系统架构 (Infra/Systems)", ("infrastructure", "kernel", "gpu", "cuda", "distributed", "inference", "compiler", "systems", "mlops", "推理优化", "算子", "架构", "引擎")),
    ("数据与评测 (Eval/Data)", ("eval", "benchmark", "data", "human data", "curation", "评测", "数据")),
]


def classify_job_role(title: str, department: str = "") -> str:
    blob = f"{title} {department}".lower()
    for label, kws in _ROLE_RULES:
        if any(kw in blob for kw in kws):
            return label
    return "工程/产品与商业化 (Other)"


def _parse_ats_jobs(ats_type: str, data: Any) -> list[dict[str, str]]:
    jobs: list[dict[str, str]] = []
    if ats_type == "greenhouse" and isinstance(data, dict):
        for j in data.get("jobs") or []:
            loc = (j.get("location") or {}).get("name", "") if isinstance(j.get("location"), dict) else ""
            depts = [d.get("name", "") for d in (j.get("departments") or []) if isinstance(d, dict)]
            jobs.append(
                {
                    "title": str(j.get("title") or "").strip(),
                    "location": str(loc).strip(),
                    "department": ", ".join(filter(None, depts)),
                    "url": str(j.get("absolute_url") or "").strip(),
                }
            )
    elif ats_type == "ashby" and isinstance(data, dict):
        for j in data.get("jobs") or []:
            jobs.append(
                {
                    "title": str(j.get("title") or "").strip(),
                    "location": str(j.get("location") or "").strip(),
                    "department": str(j.get("department") or j.get("team") or "").strip(),
                    "url": str(j.get("jobUrl") or j.get("applyUrl") or "").strip(),
                }
            )
    elif ats_type == "workable" and isinstance(data, dict):
        for j in data.get("jobs") or []:
            jobs.append(
                {
                    "title": str(j.get("title") or "").strip(),
                    "location": str(j.get("city") or j.get("country") or "").strip(),
                    "department": str(j.get("department") or "").strip(),
                    "url": str(j.get("url") or j.get("shortlink") or "").strip(),
                }
            )
    return [j for j in jobs if j["title"] and j["url"]]


def _summarize_hiring_with_llm(
    org_name: str,
    total: int,
    role_counts: dict[str, int],
    top_jobs: list[dict[str, str]],
    llm_client: Any,
    fast_model: str,
) -> tuple[str, list[dict[str, str]]]:
    """Generate a concise Chinese hiring-trend insight + per-job one-line Chinese explanation."""
    top_roles = sorted(role_counts.items(), key=lambda kv: -kv[1])[:3]
    fallback_summary = (
        f"{org_name} 当前公开在招 {total} 个岗位，招聘主力集中在："
        + "、".join(f"{k}({v}岗)" for k, v in top_roles)
        + "。"
    )
    if llm_client is None or not top_jobs:
        return fallback_summary, top_jobs

    prompt = (
        f"你是 AI 行业人才与组织情报分析师。以下是 {org_name} 当前官方公开在招的 {total} 个岗位统计与代表岗位：\n"
        f"岗位方向分布：{json.dumps(role_counts, ensure_ascii=False)}\n"
        f"精选代表岗位：{json.dumps([{'title': j['title'], 'dept': j['department'], 'loc': j['location']} for j in top_jobs[:8]], ensure_ascii=False)}\n"
        "请严格输出 JSON 对象，包含：\n"
        "1. trend_summary_zh: 60~120字简体中文，直白解读这家机构当下最缺哪类人才、正在大力押注什么技术方向；\n"
        "2. job_notes: 数组，长度与代表岗位一致，每项为不超过28字的简体中文说明（解释该岗位具体做什么/为什么重要）。"
    )
    try:
        resp = llm_client.chat.completions.create(
            model=fast_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
        )
        raw = (resp.choices[0].message.content or "").strip()
        start, end = raw.find("{"), raw.rfind("}")
        if start != -1 and end > start:
            parsed = json.loads(raw[start : end + 1])
            summary = str(parsed.get("trend_summary_zh") or "").strip() or fallback_summary
            notes = parsed.get("job_notes") or []
            enriched_jobs = []
            for idx, j in enumerate(top_jobs):
                copy_j = dict(j)
                if idx < len(notes) and str(notes[idx]).strip():
                    copy_j["summary_zh"] = str(notes[idx]).strip()
                enriched_jobs.append(copy_j)
            return summary, enriched_jobs
    except Exception:
        pass
    return fallback_summary, top_jobs


def fetch_ats_job_snapshot(
    source: IntelSource,
    guard: ComplianceGuard,
    llm_client: Any = None,
    fast_model: str = "gpt-4o-mini",
) -> dict[str, Any]:
    """Fetch public ATS job board (Greenhouse / Ashby / Workable) into a structured chart snapshot."""
    resp = guard.polite_get(source.target, check_robots_txt=False)
    ats_type = str(source.rules.get("ats_type") or "greenhouse").lower()
    raw_jobs = _parse_ats_jobs(ats_type, resp.json())

    role_counter: Counter[str] = Counter()
    tech_jobs: list[dict[str, str]] = []
    for j in raw_jobs:
        role_type = classify_job_role(j["title"], j["department"])
        role_counter[role_type] += 1
        j["role_type"] = role_type
        if role_type != "工程/产品与商业化 (Other)":
            tech_jobs.append(j)

    # Pick diverse high-signal representative roles (prioritize Research, Safety, Agent, Robotics, Infra)
    picked: list[dict[str, str]] = []
    per_role_cap: Counter[str] = Counter()
    for j in tech_jobs:
        if len(picked) >= 8:
            break
        if per_role_cap[j["role_type"]] < 2:
            picked.append(j)
            per_role_cap[j["role_type"]] += 1
    if len(picked) < 6:
        for j in raw_jobs:
            if len(picked) >= 6:
                break
            if j not in picked:
                picked.append(j)

    role_breakdown = dict(role_counter.most_common())
    org_name = str(source.rules.get("org_name") or source.name)
    trend_zh, enriched_top = _summarize_hiring_with_llm(
        org_name=org_name,
        total=len(raw_jobs),
        role_counts=role_breakdown,
        top_jobs=picked,
        llm_client=llm_client,
        fast_model=fast_model,
    )

    return {
        "snapshot_date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "org_id": str(source.rules.get("org_id") or source.id),
        "org_name": org_name,
        "region": source.region or "全球",
        "channel": ats_type,
        "total_openings": len(raw_jobs),
        "ai_research_openings": len(tech_jobs),
        "role_breakdown": role_breakdown,
        "top_jobs": enriched_top,
        "trend_summary_zh": trend_zh,
        "source_url": str(source.rules.get("career_url") or source.target),
    }


def fetch_boss_job_snapshot(
    source: IntelSource,
    runner: CommandRunner = default_command_runner,
    llm_client: Any = None,
    fast_model: str = "gpt-4o-mini",
) -> dict[str, Any] | None:
    """Optional local BOSS Zhipin collector via OpenCLI (gracefully returns None if unavailable)."""
    import yaml

    query = source.target.strip()
    city = str(source.rules.get("city") or "深圳")
    code, stdout, _ = runner(["opencli", "boss", "search", query, "--city", city, "-f", "yaml"])
    if code != 0 or not stdout.strip():
        return None
    raw = yaml.safe_load(stdout)
    rows = raw if isinstance(raw, list) else (raw.get("items", []) if isinstance(raw, dict) else [])
    if not rows:
        return None

    role_counter: Counter[str] = Counter()
    samples: list[dict[str, str]] = []
    for r in rows[:30]:
        if not isinstance(r, dict):
            continue
        title = str(r.get("title") or r.get("job_name") or "").strip()
        company = str(r.get("company") or r.get("brand_name") or "").strip()
        salary = str(r.get("salary") or "").strip()
        url = str(r.get("url") or r.get("link") or "").strip()
        if not title:
            continue
        role_type = classify_job_role(title, company)
        role_counter[role_type] += 1
        if len(samples) < 8:
            samples.append(
                {
                    "title": f"{title} ({company} · {salary})" if salary else f"{title} ({company})",
                    "location": str(r.get("city") or city),
                    "department": company,
                    "url": url or "https://www.zhipin.com/",
                    "role_type": role_type,
                }
            )

    org_name = str(source.rules.get("org_name") or source.name)
    role_breakdown = dict(role_counter.most_common())
    trend_zh, enriched_top = _summarize_hiring_with_llm(
        org_name=org_name,
        total=len(rows),
        role_counts=role_breakdown,
        top_jobs=samples,
        llm_client=llm_client,
        fast_model=fast_model,
    )
    return {
        "snapshot_date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "org_id": str(source.rules.get("org_id") or source.id),
        "org_name": org_name,
        "region": source.region or city,
        "channel": "boss",
        "total_openings": len(rows),
        "ai_research_openings": len(rows),
        "role_breakdown": role_breakdown,
        "top_jobs": enriched_top,
        "trend_summary_zh": trend_zh,
        "source_url": "https://www.zhipin.com/",
    }
