from __future__ import annotations

from datetime import datetime, timedelta, timezone
import yaml

from pipeline.intel.adapters.base import AdapterFetchResult, BaseAdapter
from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost
from pipeline.intel.url_norm import normalize_url, url_sha1


def _parse_ddl_date(raw_ddl: str) -> datetime | None:
    text = str(raw_ddl or "").strip()
    if not text or text.upper() == "TBD":
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(text[: len(fmt) + 2].strip(), fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    if len(text) >= 10:
        try:
            return datetime.strptime(text[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


class CcfDdlAdapter(BaseAdapter):
    """Parses open-source ccfddl/ccf-deadlines YAML to emit upcoming conference CFP deadlines."""

    name = "ccf_ddl"

    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        resp = guard.polite_get(source.target, check_robots_txt=False)
        confs = yaml.safe_load(resp.text) or []
        allowed_cats = {str(c).upper() for c in (source.rules.get("categories") or ["AI", "SC"])}
        allowed_ranks = {str(r).upper() for r in (source.rules.get("ranks") or ["A", "B"])}
        max_days = int(source.rules.get("max_days_ahead", 150))

        now = datetime.now(timezone.utc)
        horizon = now + timedelta(days=max_days)
        posts: list[RawPost] = []

        for conf in confs:
            if not isinstance(conf, dict):
                continue
            sub = str(conf.get("sub") or "").upper()
            rank_info = conf.get("rank") or {}
            ccf_rank = str(rank_info.get("ccf") if isinstance(rank_info, dict) else rank_info).upper()
            if allowed_cats and sub not in allowed_cats:
                continue
            if allowed_ranks and ccf_rank not in allowed_ranks:
                continue

            short_title = str(conf.get("title") or "").strip()
            desc = str(conf.get("description") or "").strip()
            for inst in conf.get("confs") or []:
                if not isinstance(inst, dict):
                    continue
                year = inst.get("year")
                link = str(inst.get("link") or "").strip()
                place = str(inst.get("place") or "").strip()
                date_str = str(inst.get("date") or "").strip()
                for tl in inst.get("timeline") or []:
                    if not isinstance(tl, dict):
                        continue
                    ddl_dt = _parse_ddl_date(str(tl.get("deadline") or ""))
                    if ddl_dt is None or ddl_dt < now or ddl_dt > horizon:
                        continue
                    ddl_iso = ddl_dt.strftime("%Y-%m-%d")
                    comment = str(tl.get("comment") or "").strip()
                    canonical_url = normalize_url(link or f"https://ccfddl.com/#{short_title}-{year}-{ddl_iso}")
                    unique_key = f"{canonical_url}?ddl={ddl_iso}&c={comment}"
                    uhash = url_sha1(unique_key)
                    if uhash in seen_hashes:
                        continue
                    title = f"[CCF-{ccf_rank} · {sub}] {short_title} {year} 截稿 ({ddl_iso})"
                    if comment:
                        title += f" - {comment}"
                    content = f"{desc} | 会议时间: {date_str} | 地点: {place} | 截稿: {tl.get('deadline')} {comment}"
                    posts.append(
                        RawPost(
                            source_id=source.id,
                            source_name=source.name,
                            channel=source.channel,
                            default_category="deadline",
                            title=title,
                            url=canonical_url,
                            url_hash=uhash,
                            content=content,
                            published_at=now.isoformat(),
                            author_or_org=f"CCF-{ccf_rank} ({sub})",
                            sub_type="cfp",
                            source_weight=source.weight,
                            preset_topics=list(source.topics),
                            deadline_hint=ddl_iso,
                        )
                    )
        return AdapterFetchResult(posts=posts)
