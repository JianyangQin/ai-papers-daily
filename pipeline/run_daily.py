from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import sys
from typing import Any, Callable
from openai import OpenAI

from pipeline.client_worker import WorkerClient
from pipeline.config import Settings, load_preset_interests, load_preset_watchlist
from pipeline.dingtalk import build_daily_dingtalk_markdown, send_dingtalk_message
from pipeline.extractor import extract_paper_content
from pipeline.feishu_card import (
    build_candidate_picker_card_json,
    build_daily_card_json,
    render_wechat_digest,
    send_feishu_card,
)
from pipeline.fetchers.arxiv import fetch_arxiv_papers, fetch_arxiv_papers_by_authors
from pipeline.fetchers.hf_daily import fetch_hf_daily_papers
from pipeline.fetchers.venue_classics import fetch_top_venue_papers
from pipeline.models import (
    CandidatePaper,
    ExtractedPaper,
    Interest,
    PublishedPaper,
    TrackedEntity,
)
from pipeline.ranking import (
    coarse_rank_candidates,
    match_watchlist,
    merge_and_dedup,
    select_top_papers,
)
from pipeline.writer import parse_article_frontmatter, write_paper_analysis


def _discover_local_arxiv_ids(papers_dir: Path) -> set[str]:
    ids: set[str] = set()
    if not papers_dir.exists():
        return ids
    for md in papers_dir.glob("20*/*.md"):
        try:
            meta, _ = parse_article_frontmatter(md.read_text(encoding="utf-8"))
            if meta.get("arxiv_id"):
                ids.add(str(meta["arxiv_id"]))
        except Exception:
            continue
    return ids


def run_daily_pipeline(
    settings: Settings,
    batch_date: str | None = None,
    dry_run: bool = False,
    from_candidates: bool = False,
    worker_client: Any = None,
    llm_client: Any = None,
    fetch_candidates_fn: Callable[[list[Interest]], list[CandidatePaper]] | None = None,
    rank_candidates_fn: Callable[[list[CandidatePaper], list[Interest]], list[CandidatePaper]]
    | None = None,
    extract_fn: Callable[[str], ExtractedPaper] | None = None,
    send_card_fn: Callable[[dict[str, Any]], str] | None = None,
    send_dingtalk_fn: Callable[[dict[str, Any]], Any] | None = None,
) -> list[PublishedPaper]:
    today = batch_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    own_worker = worker_client is None and bool(settings.worker_base_url)
    wc = (
        worker_client
        if worker_client is not None
        else (
            WorkerClient(settings.worker_base_url, settings.worker_api_token)
            if settings.worker_base_url
            else None
        )
    )
    llm = (
        llm_client
        if llm_client is not None
        else (
            OpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)
            if settings.openai_api_key
            else None
        )
    )
    extractor = extract_fn or extract_paper_content
    sender = send_card_fn or (
        lambda card: send_feishu_card(
            settings.feishu_app_id,
            settings.feishu_app_secret,
            settings.feishu_chat_id,
            card,
        )
        if settings.feishu_app_id and settings.feishu_app_secret and settings.feishu_chat_id
        else ""
    )
    dingtalk_sender = send_dingtalk_fn or (
        lambda payload: send_dingtalk_message(
            settings.dingtalk_webhook_url,
            payload,
            secret=settings.dingtalk_secret,
        )
        if settings.dingtalk_webhook_url
        else None
    )

    try:
        interests = (
            wc.get_active_interests(seed_path=None if dry_run else settings.presets_path)
            if wc is not None
            else load_preset_interests(settings.presets_path)
        )
        if not interests:
            print("[daily] No active interests configured; skipping.", file=sys.stderr)
            return []

        watchlist: list[TrackedEntity] = []
        try:
            if wc is not None and hasattr(wc, "get_active_watchlist"):
                watchlist = wc.get_active_watchlist(
                    seed_path=None if dry_run else settings.authors_preset_path
                )
            else:
                watchlist = load_preset_watchlist(settings.authors_preset_path)
        except Exception as err:
            print(f"[daily] Warning: failed to fetch watchlist from Worker: {err}", file=sys.stderr)
            watchlist = load_preset_watchlist(settings.authors_preset_path)

        if from_candidates and wc is not None:
            ranked = wc.get_candidates(today)
        else:
            published_ids = _discover_local_arxiv_ids(settings.papers_dir)
            if wc is not None:
                try:
                    published_ids |= wc.get_published_arxiv_ids()
                except Exception as err:
                    print(f"[daily] Warning: failed to fetch published IDs from Worker: {err}", file=sys.stderr)

            if fetch_candidates_fn is not None:
                raw_candidates = fetch_candidates_fn(interests)
            else:
                arxiv_papers = fetch_arxiv_papers(interests)
                author_papers = fetch_arxiv_papers_by_authors(watchlist) if watchlist else []
                hf_map = fetch_hf_daily_papers(days=2)
                raw_candidates = merge_and_dedup(
                    [*arxiv_papers, *author_papers],
                    hf_map,
                    published_ids=published_ids,
                )
                # Always blend curated top-venue classics (NeurIPS/ICML/ICLR/USENIX/S&P/CCS/NDSS/AAAI/CVPR/KDD);
                # when arXiv is quiet (weekends/holidays/timeouts), expand venue pool so daily Top 10 never empties.
                venue_target = (
                    max(settings.candidate_pool_size, 35)
                    if len(raw_candidates) < settings.daily_top_n
                    else 12
                )
                try:
                    venue_papers = fetch_top_venue_papers(
                        interests,
                        published_ids=published_ids,
                        target_count=venue_target,
                    )
                    if venue_papers:
                        raw_candidates = merge_and_dedup(
                            [*raw_candidates, *venue_papers],
                            hf_map,
                            published_ids=published_ids,
                        )
                except Exception as err:
                    print(f"[daily] Warning: top-venue fetch failed: {err}", file=sys.stderr)

            if rank_candidates_fn is not None:
                ranked = rank_candidates_fn(raw_candidates, interests)
            else:
                ranked = coarse_rank_candidates(
                    raw_candidates,
                    interests,
                    llm_client=llm,
                    fast_model=settings.fast_model,
                    top_k=settings.candidate_pool_size,
                    watchlist=watchlist,
                )

            if wc is not None and not dry_run and ranked:
                wc.ingest_candidates(today, ranked)

            if settings.selection_mode == "review" and not from_candidates:
                if not dry_run and ranked:
                    picker_card = build_candidate_picker_card_json(today, ranked)
                    sender(picker_card)
                return []

        if not ranked:
            print("[daily] No new candidate papers found.", file=sys.stderr)
            return []

        # Order primary top N first, then keep remaining candidates as fallback promotion queue
        primary = select_top_papers(
            ranked,
            active_topic_count=len(interests),
            top_n=settings.daily_top_n,
        )
        primary_ids = {p.arxiv_id for p in primary}
        fallbacks = [c for c in ranked if c.arxiv_id not in primary_ids and c.status != "rejected"]

        def _process_one(cand: CandidatePaper) -> tuple[str, PublishedPaper]:
            extracted = extractor(cand.arxiv_id)
            if watchlist:
                m_authors, m_orgs, _ = match_watchlist(
                    cand, watchlist, extra_text=extracted.affiliations
                )
                if m_authors:
                    cand.matched_authors = m_authors
                if m_orgs:
                    cand.matched_affiliations = m_orgs
            return write_paper_analysis(
                paper=cand,
                extracted=extracted,
                published_date=today,
                site_base_url=settings.site_base_url,
                llm_client=llm,
                writer_model=settings.writer_model,
                source_type="auto",
            )

        results: list[tuple[str, PublishedPaper]] = []
        # Run primary batch concurrently (max_workers=3 per spec)
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [(cand, pool.submit(_process_one, cand)) for cand in primary]
            for cand, fut in futures:
                try:
                    results.append(fut.result())
                except Exception as err:
                    print(f"[daily] Failed paper {cand.arxiv_id}: {err}", file=sys.stderr)

        # Promote fallback candidates sequentially until we reach daily_top_n
        for fb in fallbacks:
            if len(results) >= settings.daily_top_n:
                break
            try:
                results.append(_process_one(fb))
            except Exception as err:
                print(f"[daily] Fallback paper {fb.arxiv_id} failed: {err}", file=sys.stderr)

        published = [pub for _, pub in results]
        if not published and not dry_run:
            raise RuntimeError(
                f"All candidate papers failed to generate analysis (candidates={len(ranked)})"
            )
        if dry_run or not published:
            return published

        # Write Markdown articles and WeChat plain-text digest
        for md_text, pub in results:
            out_path = settings.papers_dir / pub.rel_path
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(md_text, encoding="utf-8")

        digest_path = settings.papers_dir / "digests" / f"{today}.txt"
        digest_path.parent.mkdir(parents=True, exist_ok=True)
        digest_path.write_text(
            render_wechat_digest(today, published, settings.worker_base_url),
            encoding="utf-8",
        )

        if wc is not None:
            wc.ingest_papers(published)

        card = build_daily_card_json(
            today, published, settings.worker_base_url, settings.site_base_url
        )
        sender(card)
        if settings.dingtalk_webhook_url or send_dingtalk_fn is not None:
            try:
                dt_payload = build_daily_dingtalk_markdown(
                    today, published, settings.worker_base_url, settings.site_base_url
                )
                dingtalk_sender(dt_payload)
            except Exception as err:
                print(f"[daily] Warning: failed to send DingTalk digest: {err}", file=sys.stderr)
        return published
    finally:
        if own_worker and wc is not None:
            wc.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run daily AI papers discovery & analysis pipeline.")
    parser.add_argument("--date", default=None, help="Batch date YYYY-MM-DD (default: today UTC)")
    parser.add_argument("--dry-run", action="store_true", help="Do not write files or call remote writes")
    parser.add_argument(
        "--from-candidates",
        action="store_true",
        help="Resume using candidates already stored in Worker D1",
    )
    args = parser.parse_args()
    settings = Settings.from_env()
    papers = run_daily_pipeline(
        settings=settings,
        batch_date=args.date,
        dry_run=args.dry_run,
        from_candidates=args.from_candidates,
    )
    print(f"[daily] Completed with {len(papers)} published papers.")


if __name__ == "__main__":
    main()
