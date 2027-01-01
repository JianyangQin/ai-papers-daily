from __future__ import annotations

import json
import re
from typing import Any

from pipeline.intel.models import EnrichedIntelItem, RawPost
from pipeline.models import CandidatePaper, Interest, TrackedEntity
from pipeline.ranking import match_watchlist

_DEADLINE_RE = re.compile(
    r"(?:截止|截至|deadline|due)[^0-9]{0,12}(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})",
    re.IGNORECASE,
)
_AMOUNT_RE = re.compile(r"(\d+(?:[-~至]\d+)?\s*(?:万元|万|亿元|美元))")
_TALENT_HINTS = (
    "海外优青",
    "优青",
    "杰青",
    "博新计划",
    "博士后",
    "珠江人才",
    "特支计划",
    "孔雀计划",
    "鹏城学者",
    "青年人才",
    "领军人才",
    "高层次人才",
    "人才计划",
    "人才项目",
)


def _extract_json_array(raw: str) -> list[dict[str, Any]]:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("[")
    end = text.rfind("]")
    if start == -1 or end == -1 or end <= start:
        return []
    try:
        parsed = json.loads(text[start : end + 1])
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _heuristic_enrich(
    post: RawPost,
    interests: list[Interest],
    watchlist: list[TrackedEntity] | None = None,
) -> EnrichedIntelItem:
    """Deterministic fallback mirroring pipeline/ranking.py heuristic scoring & watchlist match."""
    haystack = f"{post.title}\n{post.content[:2000]}".lower()
    matched_topics: list[str] = list(post.preset_topics)
    category = post.default_category
    if category == "grant" and any(k in post.title for k in _TALENT_HINTS):
        category = "talent"

    score = 5.5 if category in {"grant", "talent", "demand", "deadline"} else 4.8

    for intr in interests:
        if intr.status != "active":
            continue
        hits = sum(1 for kw in intr.keywords if kw.strip() and kw.lower() in haystack)
        if hits > 0:
            if intr.name not in matched_topics:
                matched_topics.append(intr.name)
            score += min(hits * 0.8, 2.4) * intr.weight

    probe = CandidatePaper(
        arxiv_id="0000.00000",
        title=post.title,
        authors=[post.author_or_org] if post.author_or_org else [],
        abstract=post.content[:1500],
    )
    m_authors, m_orgs, watch_bonus = match_watchlist(probe, watchlist)
    matched_entities = [*m_authors, *m_orgs]
    score += min(watch_bonus, 2.5) * 0.6

    if post.source_weight > 1.0:
        score += min((post.source_weight - 1.0) * 1.1, 1.6)
    score = round(min(score, 10.0), 2)

    scope = "core" if matched_topics else "frontier"

    deadline = post.deadline_hint
    if not deadline:
        m_ddl = _DEADLINE_RE.search(f"{post.title} {post.content[:2500]}")
        if m_ddl:
            deadline = f"{int(m_ddl.group(1)):04d}-{int(m_ddl.group(2)):02d}-{int(m_ddl.group(3)):02d}"

    amount = post.funding_amount_hint
    if not amount:
        m_amt = _AMOUNT_RE.search(f"{post.title} {post.content[:2500]}")
        if m_amt:
            amount = m_amt.group(1).replace(" ", "")

    clean_text = " ".join(post.content.split())
    summary = clean_text[:220] or post.title
    return EnrichedIntelItem(
        url_hash=post.url_hash,
        category=category,
        sub_type=post.sub_type,
        region=post.region or "全球",
        scope=scope,
        title_raw=post.title,
        title_zh=post.title,
        summary_zh=summary,
        takeaway_zh=(
            f"匹配核心方向「{' / '.join(matched_topics[:2])}」"
            if matched_topics
            else f"跨领域前沿动态（来源：{post.source_name}）"
        ),
        primary_url=post.url,
        source_id=post.source_id,
        source_name=post.source_name,
        channel=post.channel,
        author_or_org=post.author_or_org,
        published_at=post.published_at,
        funder=post.funder_hint,
        funding_amount=amount,
        deadline_at=deadline,
        eligibility=post.eligibility_hint,
        topics=matched_topics[:4],
        entities=matched_entities[:6],
        metrics=dict(post.metrics),
        score=score,
        raw_content=post.content,
    )


def enrich_posts(
    posts: list[RawPost],
    interests: list[Interest],
    llm_client: Any,
    fast_model: str,
    watchlist: list[TrackedEntity] | None = None,
    min_keep_score: float = 5.0,
    batch_size: int = 8,
) -> list[EnrichedIntelItem]:
    """Dual-track enrichment: captures BOTH core-interest matches AND broader external frontier shifts, always in plain Chinese."""
    if not posts:
        return []

    topic_names = [i.name for i in interests if i.status == "active"] or ["AI 安全与对齐", "Agent 智能体"]
    base_items = [_heuristic_enrich(p, interests, watchlist=watchlist) for p in posts]
    to_llm_indices = [idx for idx, it in enumerate(base_items) if it.category != "deadline"]

    if llm_client is not None:
        for start in range(0, len(to_llm_indices), batch_size):
            idxs = to_llm_indices[start : start + batch_size]
            payload = [
                {
                    "url_hash": base_items[i].url_hash,
                    "default_category": base_items[i].category,
                    "region": base_items[i].region,
                    "source": base_items[i].source_name,
                    "title": base_items[i].title_raw[:200],
                    "snippet": base_items[i].raw_content[:1400],
                    "deadline_hint": base_items[i].deadline_at,
                }
                for i in idxs
            ]
            prompt = (
                "你是服务于国内高校 AI 研究者的科研情报总编。请逐条判断价值并全部翻译/提炼成**通俗易懂的简体中文**。\n"
                "【核心原则 — 严防信息茧房 + 严格区分五大板块 + 拒收垃圾】：\n"
                "1. 双轨视野：绝不局限于课题组已有方向！如果条目直接匹配下方研究方向，标 scope='core'；"
                "如果它属于外部世界重大 AI/科技新范式、国家战略重点、企业真实新产品与商业化方向、新开源模型/硬件/具身/AI4Science 突破，即使不在下方方向里，也必须保留并标 scope='frontier' 给出高分！\n"
                "2. 严厉拒收非科研行政杂讯与纯股票/营销水文：凡是官员违纪/开除公职/依托单位注册/放假/会议合影/纯券商荐股研报/营销广告，一律判 is_relevant=false, score=0。\n"
                "3. 严格五分类边界（绝不混淆项目申报与国家/产业需求！）：\n"
                "   - 'grant'：所有可申请/可申报/可揭榜的项目与产学研渠道（含 NSFC、科技部、省市科技计划、CCF联合基金、华为茶思屋/难题揭榜/火花奖产学研题目、地方'人工智能+场景清单/联合攻关/揭榜挂帅'项目征集）。\n"
                "   - 'talent'：国家及省市人才帽子/引才计划（海外优青/优青/杰青/博新计划/珠江人才/鹏城孔雀/特支计划等）。\n"
                "   - 'policy'：国家与地方大力推广的产业战略、政策规划、行动方案、法律法规与技术标准（如国务院/发改委/工信部/网信办/最高法/省市政府的'人工智能+'行动计划、十五五标准、数据要素/算力基建/低空经济/具身智能政策、EU AI Act/NIST 标准）。绝不含项目申报/征集通知。\n"
                "   - 'demand'：真实企业正在做或即将做的产品、核心项目、技术路线、算力投入与行业规模化落地（如华为/阿里/字节/腾讯/百度/OpenAI/Anthropic/NVIDIA/Google/AWS 等发布的新产品、Agent平台、芯片/算力布局、银行/医疗/工业/汽车等真实落地架构与工程痛点）。绝不含高校产学研获奖或申报征集。\n"
                "   - 'trend'：顶级实验室前沿研究博客、开源模型/算法发布、研究者深度访谈与观点。\n"
                "4. 全中文易懂输出：无论原文是英文还是中文，title_zh、summary_zh、takeaway_zh 都必须用清晰流畅的简体中文写，绝不照抄英文段落或 HTML。\n"
                "   - 对 'policy' 与 'demand' 条目，takeaway_zh 必须点明：国家/企业在押注什么真实方向或产品、背后存在什么未解决的技术/工程痛点，以及对科研选题的启示（不要泛泛写'可以申报横向课题'）。\n"
                f"课题组现有核心方向（供参考，非唯一准入门槛）：{json.dumps(topic_names, ensure_ascii=False)}\n"
                "请严格输出 JSON 数组，每元素含：\n"
                "url_hash, is_relevant (bool), scope ('core'|'frontier'), "
                "category ('grant'|'talent'|'demand'|'trend'|'policy'), "
                "region (如 '国家级'|'广东省'|'深圳市'|'全球'), "
                "title_zh (信息密度高的中文标题), "
                "summary_zh (100~220字白话中文摘要：讲清发生了什么核心事件/政策要点/企业产品与落地情况), "
                "takeaway_zh (1~2句中文洞察：为什么重要、暴露了什么真实产业/技术需求、对科研方向的启示), "
                "topics (命中的核心方向数组，若是外部新风向可给 1~2 个简短中文新领域标签如 '具身智能'/'AI芯片'/'企业级Agent'/'AI治理'), "
                "funder (发布机构/企业/部委名称或null), funding_amount (经费/投资/补贴额度或null), "
                "deadline_at ('YYYY-MM-DD'或null), eligibility (申报资格/适用对象简述或null), score (0~10)。\n"
                f"待分析条目：\n{json.dumps(payload, ensure_ascii=False)}"
            )
            try:
                resp = llm_client.chat.completions.create(
                    model=fast_model,
                    messages=[{"role": "user", "content": prompt}],
                    temperature=0.2,
                )
                content = resp.choices[0].message.content or ""
                parsed = _extract_json_array(content)
                by_hash = {str(x.get("url_hash", "")): x for x in parsed if isinstance(x, dict)}

                for i in idxs:
                    it = base_items[i]
                    res = by_hash.get(it.url_hash)
                    if not res:
                        continue
                    llm_score = float(res.get("score", it.score))
                    is_rel = bool(res.get("is_relevant", llm_score >= min_keep_score))
                    if not is_rel or llm_score < min_keep_score:
                        it.score = llm_score
                        it.dropped_only = True
                        continue
                    cat = str(res.get("category", "")).strip()
                    if cat in {"grant", "talent", "demand", "trend", "policy"}:
                        it.category = cat
                    sc = str(res.get("scope", "")).strip()
                    if sc in {"core", "frontier"}:
                        it.scope = sc
                    reg = str(res.get("region") or "").strip()
                    if reg:
                        it.region = reg
                    it.title_zh = str(res.get("title_zh") or it.title_zh).strip()
                    it.summary_zh = str(res.get("summary_zh") or it.summary_zh).strip()
                    it.takeaway_zh = str(res.get("takeaway_zh") or it.takeaway_zh).strip()
                    llm_topics = [str(t).strip() for t in (res.get("topics") or []) if str(t).strip()]
                    if llm_topics:
                        it.topics = llm_topics[:4]
                    it.funder = res.get("funder") or it.funder
                    it.funding_amount = res.get("funding_amount") or it.funding_amount
                    ddl = str(res.get("deadline_at") or "").strip()
                    if re.fullmatch(r"20\d{2}-\d{2}-\d{2}", ddl):
                        it.deadline_at = ddl
                    it.eligibility = res.get("eligibility") or it.eligibility
                    it.score = round(llm_score * 0.85 + min(it.score, 10.0) * 0.15, 2)
            except Exception:
                continue

    for it in base_items:
        if it.category != "deadline" and it.score < min_keep_score:
            it.dropped_only = True

    return base_items
