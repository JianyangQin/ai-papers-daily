from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any
from openai import OpenAI

from pipeline.client_worker import WorkerClient
from pipeline.config import Settings, load_preset_interests, load_preset_watchlist
from pipeline.intel.adapters.jobs_adapter import fetch_ats_job_snapshot, fetch_boss_job_snapshot
from pipeline.intel.adapters.registry import get_adapter
from pipeline.intel.client import IntelWorkerClient
from pipeline.intel.compliance import (
    BlockedByComplianceError,
    BlockedByRobotsError,
    ComplianceGuard,
    RateLimitedOrChallengeError,
)
from pipeline.intel.models import (
    EnrichedIntelItem,
    IntelSource,
    RawPost,
    SourceRunReport,
    load_preset_intel_sources,
)
from pipeline.intel.processors.archiver import archive_high_value_items
from pipeline.intel.processors.cluster import find_cluster_matches
from pipeline.intel.processors.enricher import enrich_posts
from pipeline.intel.processors.paper_linker import link_related_papers
from pipeline.intel.processors.prefilter import prefilter_posts
from pipeline.intel.processors.synthesizer import generate_cross_stream_synthesis


def run_intel_pipeline(
    settings: Settings,
    runtime: str = "cloud",
    dry_run: bool = False,
    sources_seed_path: Path = Path("config/intel_sources.yaml"),
    intel_dir: Path = Path("intel"),
    intel_client: IntelWorkerClient | None = None,
    paper_worker_client: WorkerClient | None = None,
    llm_client: Any = None,
    guard: ComplianceGuard | None = None,
) -> dict[str, Any]:
    """Orchestrate compliant intel fetching -> dedupe -> clustering -> two-tier LLM -> ingest."""
    own_ic = intel_client is None and bool(settings.worker_base_url)
    ic = (
        intel_client
        if intel_client is not None
        else (
            IntelWorkerClient(settings.worker_base_url, settings.worker_api_token)
            if settings.worker_base_url
            else None
        )
    )
    own_pwc = paper_worker_client is None and bool(settings.worker_base_url)
    pwc = (
        paper_worker_client
        if paper_worker_client is not None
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
    own_guard = guard is None
    cg = guard or ComplianceGuard(allow_localhost_rss=(runtime in {"local", "all"}))

    try:
        # 1. Load active research interests & tracked scholars (reusing AI Papers Daily config)
        interests = (
            pwc.get_active_interests(settings.presets_path)
            if pwc is not None
            else load_preset_interests(settings.presets_path)
        )
        watchlist = (
            pwc.get_active_watchlist(settings.authors_preset_path)
            if pwc is not None
            else load_preset_watchlist(settings.authors_preset_path)
        )

        # 2. Load categorized intel sources for selected runtime
        sources: list[IntelSource]
        if ic is not None:
            sources = ic.seed_sources_if_empty(sources_seed_path, runtime=runtime)
        else:
            all_presets = load_preset_intel_sources(sources_seed_path)
            sources = [
                s
                for s in all_presets
                if s.status == "active" and (runtime == "all" or s.runtime == runtime)
            ]

        # 3. Fetch per-source with fault isolation & compliance reporting
        raw_posts: list[RawPost] = []
        job_snapshots: list[dict[str, Any]] = []
        reports: list[SourceRunReport] = []
        recent_items = ic.get_recent_items(days=7, limit=200) if ic is not None else []
        recent_papers = ic.get_recent_papers(limit=150) if ic is not None else []
        seen_hashes: set[str] = {str(it.get("url_hash", "")) for it in recent_items if it.get("url_hash")}

        for src in sources:
            # Dedicated Jobs Radar channel (separate from news/grant posts)
            if src.adapter == "jobs_ats":
                try:
                    snap = fetch_ats_job_snapshot(src, cg, llm_client=llm, fast_model=settings.fast_model)
                    job_snapshots.append(snap)
                    reports.append(SourceRunReport(source_id=src.id, ok=True, health_status="ok"))
                except Exception as exc:
                    reports.append(SourceRunReport(source_id=src.id, ok=False, health_status="warn", error=str(exc)))
                continue
            if src.adapter == "jobs_boss":
                try:
                    snap = fetch_boss_job_snapshot(src, llm_client=llm, fast_model=settings.fast_model)
                    if snap:
                        job_snapshots.append(snap)
                        reports.append(SourceRunReport(source_id=src.id, ok=True, health_status="ok"))
                    else:
                        reports.append(
                            SourceRunReport(
                                source_id=src.id,
                                ok=False,
                                health_status="auth_needed",
                                error="Local BOSS OpenCLI unavailable or not logged in",
                            )
                        )
                except Exception as exc:
                    reports.append(SourceRunReport(source_id=src.id, ok=False, health_status="warn", error=str(exc)))
                continue

            adapter = get_adapter(src.adapter)
            if adapter is None:
                reports.append(
                    SourceRunReport(
                        source_id=src.id,
                        ok=False,
                        health_status="warn",
                        error=f"Unregistered adapter: {src.adapter}",
                    )
                )
                continue
            try:
                res = adapter.fetch(src, seen_hashes, cg)
                raw_posts.extend(res.posts)
                reports.append(
                    SourceRunReport(
                        source_id=src.id,
                        ok=res.ok,
                        health_status=res.health_status,
                        error=res.error,
                        etag=res.etag,
                        last_cursor=res.last_cursor,
                    )
                )
            except BlockedByRobotsError as exc:
                reports.append(
                    SourceRunReport(
                        source_id=src.id,
                        ok=False,
                        health_status="blocked_robots",
                        error=str(exc),
                    )
                )
            except (BlockedByComplianceError, RateLimitedOrChallengeError) as exc:
                reports.append(
                    SourceRunReport(
                        source_id=src.id,
                        ok=False,
                        health_status="warn",
                        error=str(exc),
                    )
                )
            except Exception as exc:
                reports.append(
                    SourceRunReport(
                        source_id=src.id,
                        ok=False,
                        health_status="warn",
                        error=str(exc),
                    )
                )

        # 4. Exact URL hash precheck against Worker D1
        if ic is not None and raw_posts:
            existing_map = ic.check_hashes([p.url_hash for p in raw_posts])
            raw_posts = [p for p in raw_posts if p.url_hash not in existing_map]

        # 5. Deterministic prefilter + 7-day multi-source clustering
        kept_posts, pre_dropped = prefilter_posts(raw_posts)
        cluster_map = find_cluster_matches(kept_posts, recent_items)

        merged_items: list[EnrichedIntelItem] = []
        to_enrich: list[RawPost] = []
        for p in kept_posts:
            target_id = cluster_map.get(p.url_hash)
            if target_id:
                merged_items.append(
                    EnrichedIntelItem(
                        url_hash=p.url_hash,
                        merge_into_item_id=target_id,
                        category=p.default_category,
                        title_raw=p.title,
                        title_zh=p.title,
                        summary_zh="",
                        primary_url=p.url,
                        source_id=p.source_id,
                        source_name=p.source_name,
                        channel=p.channel,
                        author_or_org=p.author_or_org,
                        published_at=p.published_at,
                    )
                )
            else:
                to_enrich.append(p)

        # 6. Two-tier LLM enrichment (FAST_MODEL batch) + cross-link papers + WRITER_MODEL archive
        enriched = enrich_posts(
            to_enrich,
            interests=interests,
            llm_client=llm,
            fast_model=settings.fast_model,
            watchlist=watchlist,
        )
        link_related_papers(enriched, recent_papers)

        archived_paths: list[Path] = []
        if not dry_run:
            archived_paths = archive_high_value_items(
                enriched,
                intel_dir=intel_dir,
                llm_client=llm,
                writer_model=settings.writer_model,
            )

        dropped_tombstones = [
            EnrichedIntelItem(
                url_hash=p.url_hash,
                dropped_only=True,
                category=p.default_category,
                title_raw=p.title,
                title_zh="",
                summary_zh="",
                primary_url=p.url,
                source_id=p.source_id,
                source_name=p.source_name,
                channel=p.channel,
                published_at=p.published_at,
            )
            for p in pre_dropped
        ]

        all_payload = [*enriched, *merged_items, *dropped_tombstones]
        ingest_summary: dict[str, Any] = {}
        jobs_summary: dict[str, Any] = {}
        synthesis_headline = ""
        if not dry_run and ic is not None:
            ingest_summary = ic.ingest(all_payload, reports, notify_feishu=True)
            if job_snapshots:
                jobs_summary = ic.ingest_job_snapshots(job_snapshots)
            # Generate cross-stream strategic synthesis report combining all modules
            try:
                live_snap = ic.get_public_snapshot()
                syn = generate_cross_stream_synthesis(
                    snapshot=live_snap,
                    llm_client=llm,
                    writer_model=settings.writer_model,
                )
                ic.save_synthesis_report(syn)
                synthesis_headline = syn.get("headline_zh", "")
            except Exception:
                pass

        return {
            "sources_run": len(sources),
            "fetched_raw": len(raw_posts),
            "enriched_kept": sum(1 for x in enriched if not x.dropped_only),
            "clustered_merged": len(merged_items),
            "jobs_orgs_synced": len(job_snapshots),
            "synthesis_headline": synthesis_headline,
            "archived_files": [str(p) for p in archived_paths],
            "reports": [r.to_dict() for r in reports],
            "ingest": ingest_summary,
            "jobs_ingest": jobs_summary,
        }
    finally:
        if own_ic and ic is not None:
            ic.close()
        if own_pwc and pwc is not None:
            pwc.close()
        if own_guard:
            cg.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Research Intelligence Network pipeline.")
    parser.add_argument("--runtime", choices=["cloud", "local", "all"], default="cloud")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--sources-seed", type=Path, default=Path("config/intel_sources.yaml"))
    parser.add_argument("--intel-dir", type=Path, default=Path("intel"))
    args = parser.parse_args()

    settings = Settings.from_env()
    summary = run_intel_pipeline(
        settings=settings,
        runtime=args.runtime,
        dry_run=args.dry_run,
        sources_seed_path=args.sources_seed,
        intel_dir=args.intel_dir,
    )
    print(
        f"[intel] runtime={args.runtime} sources={summary['sources_run']} "
        f"raw={summary['fetched_raw']} kept={summary['enriched_kept']} "
        f"merged={summary['clustered_merged']} archived={len(summary['archived_files'])}"
    )


if __name__ == "__main__":
    main()
