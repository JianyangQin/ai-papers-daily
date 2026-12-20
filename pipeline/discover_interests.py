from __future__ import annotations

import argparse
import json
import re
from typing import Any
from openai import OpenAI

from pipeline.client_worker import WorkerClient
from pipeline.config import Settings
from pipeline.models import Interest


def _parse_json_list(raw: str) -> list[dict[str, Any]]:
    cleaned = raw.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    parsed = json.loads(cleaned)
    if isinstance(parsed, list):
        return [x for x in parsed if isinstance(x, dict)]
    return []


def run_discover_interests(
    settings: Settings,
    dry_run: bool = False,
    worker_client: Any = None,
    llm_client: Any = None,
) -> list[Interest]:
    """Propose up to 3 emerging research directions from high-read papers."""
    own_worker = worker_client is None
    wc = worker_client or WorkerClient(settings.worker_base_url, settings.worker_api_token)
    llm = llm_client or OpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)

    try:
        existing = wc.get_interests()
        existing_ids = {i.id.lower() for i in existing}
        existing_names = {i.name.lower() for i in existing}

        lb = wc.get_leaderboard(period="month")
        hot_papers = lb.get("hot_papers", [])
        if not hot_papers:
            return []

        prompt = (
            "以下是团队近期阅读量最高的 AI 论文列表，以及当前已经关注的研究方向。\n"
            f"已有方向：{json.dumps([i.name for i in existing], ensure_ascii=False)}\n"
            f"热门论文：{json.dumps(hot_papers[:20], ensure_ascii=False)}\n\n"
            "请提炼 1~3 个「已有方向尚未覆盖、但团队明显表现出阅读兴趣」的新兴细分方向。\n"
            "严格输出 JSON 数组，每个对象包含：id (英文 kebab-case), name (中文名), categories (arXiv分类数组), keywords (英文关键词数组)。"
        )
        resp = llm.chat.completions.create(
            model=settings.fast_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
        )
        proposals = _parse_json_list(resp.choices[0].message.content or "[]")

        created: list[Interest] = []
        status = "active" if settings.auto_activate_interests else "suggested"
        for item in proposals[:3]:
            pid = str(item.get("id") or "").strip().lower()
            name = str(item.get("name") or "").strip()
            if not pid or not name or pid in existing_ids or name.lower() in existing_names:
                continue
            interest = Interest(
                id=pid,
                name=name,
                categories=[str(c) for c in item.get("categories", ["cs.AI"])],
                keywords=[str(k) for k in item.get("keywords", [name])],
                weight=1.0,
                status=status,
                source="auto",
            )
            if not dry_run:
                wc.create_interest(interest)
            created.append(interest)
            existing_ids.add(pid)
            existing_names.add(name.lower())

        return created
    finally:
        if own_worker:
            wc.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover emerging research interests from reading stats.")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    settings = Settings.from_env()
    added = run_discover_interests(settings=settings, dry_run=args.dry_run)
    print(f"[discover] Proposed {len(added)} new interest(s).")


if __name__ == "__main__":
    main()
