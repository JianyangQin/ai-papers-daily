from __future__ import annotations

import argparse
import sys
from typing import Any, Callable

from pipeline.config import Settings
from pipeline.feishu_card import send_feishu_card
from pipeline.threat_intel import (
    ThreatIntelItem,
    build_threat_intel_card_json,
    discover_local_message_ids,
    fetch_gmail_threat_intel,
    render_threat_intel_markdown,
)


def run_threat_intel_pipeline(
    settings: Settings,
    lookback_days: int | None = None,
    dry_run: bool = False,
    no_push: bool = False,
    fetch_fn: Callable[[], list[ThreatIntelItem]] | None = None,
    send_card_fn: Callable[[dict[str, Any]], str] | None = None,
) -> list[ThreatIntelItem]:
    """Fetch new threat intel emails from Gmail, archive verbatim Markdown, and push to Feishu only."""
    days = lookback_days if lookback_days is not None else settings.threat_intel_lookback_days
    if fetch_fn is not None:
        fetched = fetch_fn()
    else:
        imap_user = settings.imap_user or settings.gmail_user
        imap_password = settings.imap_password or settings.gmail_app_password
        if not imap_user or not imap_password:
            print(
                "[threat_intel] IMAP_USER or IMAP_PASSWORD not configured; skipping.",
                file=sys.stderr,
            )
            return []
        fetched = fetch_gmail_threat_intel(
            gmail_user=imap_user,
            gmail_app_password=imap_password,
            sender=settings.threat_intel_sender,
            lookback_days=days,
            site_base_url=settings.site_base_url,
            imap_host=settings.imap_host,
        )

    existing_ids = discover_local_message_ids(settings.threat_intel_dir)
    new_items = [item for item in fetched if item.message_id not in existing_ids]
    if not new_items:
        print(f"[threat_intel] No new emails from {settings.threat_intel_sender}.")
        return []

    target_chat_id = settings.feishu_intel_chat_id or settings.feishu_chat_id
    sender = send_card_fn or (
        lambda card: send_feishu_card(
            settings.feishu_app_id,
            settings.feishu_app_secret,
            target_chat_id,
            card,
        )
        if settings.feishu_app_id and settings.feishu_app_secret and target_chat_id
        else ""
    )

    if dry_run:
        return new_items

    published: list[ThreatIntelItem] = []
    for item in new_items:
        out_path = settings.threat_intel_dir / item.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(render_threat_intel_markdown(item), encoding="utf-8")
        if not no_push:
            card = build_threat_intel_card_json(item, settings.site_base_url)
            sender(card)
        published.append(item)

    return published


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fetch daily threat intel emails from Gmail via IMAP, archive verbatim, and push to Feishu."
    )
    parser.add_argument(
        "--lookback-days",
        type=int,
        default=None,
        help="How many days back to search Gmail INBOX (default: THREAT_INTEL_LOOKBACK_DAYS or 3)",
    )
    parser.add_argument("--dry-run", action="store_true", help="Do not write files or push cards")
    parser.add_argument("--no-push", action="store_true", help="Write Markdown files without pushing to Feishu")
    args = parser.parse_args()

    settings = Settings.from_env()
    items = run_threat_intel_pipeline(
        settings=settings,
        lookback_days=args.lookback_days,
        dry_run=args.dry_run,
        no_push=args.no_push,
    )
    print(f"[threat_intel] Completed with {len(items)} new threat intel item(s).")


if __name__ == "__main__":
    main()
