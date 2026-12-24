from __future__ import annotations

import argparse
from datetime import datetime, timezone
import sys
from typing import Any, Callable
from openai import OpenAI

from pipeline.client_worker import WorkerClient
from pipeline.config import Settings
from pipeline.dingtalk import build_single_dingtalk_markdown, send_dingtalk_message
from pipeline.extractor import extract_paper_content
from pipeline.feishu_card import build_single_paper_card_json, send_feishu_card
from pipeline.fetchers.arxiv import fetch_single_arxiv_paper
from pipeline.models import CandidatePaper, ExtractedPaper, PublishedPaper, normalize_arxiv_id
from pipeline.writer import write_paper_analysis


def run_submit_pipeline(
    settings: Settings,
    arxiv_url_or_id: str,
    topic: str | None = None,
    submitted_by: str = "api",
    push_feishu: bool = True,
    batch_date: str | None = None,
    dry_run: bool = False,
    worker_client: Any = None,
    llm_client: Any = None,
    fetch_single_fn: Callable[[str], CandidatePaper] | None = None,
    extract_fn: Callable[[str], ExtractedPaper] | None = None,
    send_card_fn: Callable[[dict[str, Any]], str] | None = None,
    send_dingtalk_fn: Callable[[dict[str, Any]], Any] | None = None,
) -> PublishedPaper:
    today = batch_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    arxiv_id = normalize_arxiv_id(arxiv_url_or_id)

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
        else OpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)
    )
    fetcher = fetch_single_fn or fetch_single_arxiv_paper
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
        candidate = fetcher(arxiv_id)
        if topic:
            candidate.primary_topic = topic
        elif not candidate.primary_topic:
            candidate.primary_topic = "人工推荐"

        extracted = extractor(arxiv_id)
        md_text, published = write_paper_analysis(
            paper=candidate,
            extracted=extracted,
            published_date=today,
            site_base_url=settings.site_base_url,
            llm_client=llm,
            writer_model=settings.writer_model,
            source_type="manual",
            submitted_by=submitted_by,
        )

        if dry_run:
            return published

        out_path = settings.papers_dir / published.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(md_text, encoding="utf-8")

        if wc is not None:
            wc.ingest_papers([published])

        if push_feishu:
            card = build_single_paper_card_json(
                published, settings.worker_base_url, settings.site_base_url
            )
            sender(card)
            if settings.dingtalk_webhook_url or send_dingtalk_fn is not None:
                try:
                    dt_payload = build_single_dingtalk_markdown(
                        published, settings.worker_base_url, settings.site_base_url
                    )
                    dingtalk_sender(dt_payload)
                except Exception as err:
                    print(f"[submit] Warning: failed to send DingTalk card: {err}", file=sys.stderr)

        return published
    finally:
        if own_worker and wc is not None:
            wc.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze and publish a single submitted arXiv paper.")
    parser.add_argument("--arxiv", required=True, help="arXiv ID or URL")
    parser.add_argument("--topic", default="", help="Optional topic override")
    parser.add_argument("--submitted-by", default="api", help="Submitter identifier")
    parser.add_argument("--no-push", action="store_true", help="Do not push Feishu card")
    parser.add_argument("--dry-run", action="store_true", help="Run without writing outputs")
    args = parser.parse_args()

    settings = Settings.from_env()
    pub = run_submit_pipeline(
        settings=settings,
        arxiv_url_or_id=args.arxiv,
        topic=args.topic or None,
        submitted_by=args.submitted_by,
        push_feishu=not args.no_push,
        dry_run=args.dry_run,
    )
    print(f"[submit] Published {pub.paper_id} -> {pub.site_url}")


if __name__ == "__main__":
    main()
