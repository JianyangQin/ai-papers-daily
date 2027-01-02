from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from email.utils import format_datetime
import json
from pathlib import Path
import shutil
from typing import Any
from xml.sax.saxutils import escape as xml_escape

from pipeline.cyber.models import CyberTopic, load_curriculum
from pipeline.writer import parse_article_frontmatter


def _fmt_duration(sec: int) -> str:
    sec = max(0, int(sec or 0))
    m, s = divmod(sec, 60)
    h, m = divmod(m, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h > 0 else f"{m:02d}:{s:02d}"


def _scan_published_lessons(cyber_dir: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not cyber_dir.exists():
        return records
    for md_file in sorted(cyber_dir.rglob("*.md")):
        raw = md_file.read_text(encoding="utf-8")
        meta, body = parse_article_frontmatter(raw)
        lesson_no = int(meta.get("lesson_no") or 0)
        stage = str(meta.get("stage") or md_file.parent.name).strip()
        rel_path = f"{stage}/{md_file.name}"
        records.append(
            {
                "id": str(meta.get("id") or md_file.stem).strip(),
                "lesson_no": lesson_no,
                "stage": stage,
                "stage_label": str(meta.get("stage_label") or stage).strip(),
                "module": str(meta.get("module") or "").strip(),
                "title": str(meta.get("title") or md_file.stem).strip(),
                "date": str(meta.get("date") or "2027-01-02").strip(),
                "summary_zh": str(meta.get("summary_zh") or "").strip(),
                "key_terms": meta.get("key_terms") or [],
                "audio_filename": str(meta.get("audio_filename") or "").strip(),
                "audio_url": str(meta.get("audio_url") or "").strip(),
                "audio_duration_sec": int(meta.get("audio_duration_sec") or 0),
                "audio_size_bytes": int(meta.get("audio_size_bytes") or 0),
                "audio_status": str(meta.get("audio_status") or "pending").strip(),
                "rel_path": rel_path,
                "body": body,
            }
        )
    records.sort(key=lambda r: (r["lesson_no"], r["id"]))
    return records


def _render_podcast_xml(
    lessons: list[dict[str, Any]],
    site_base_url: str,
) -> str:
    base = (site_base_url or "https://ai-papers-daily.pages.dev").rstrip("/")
    now_rfc = format_datetime(datetime.now(timezone.utc))
    items_xml: list[str] = []

    for rec in sorted(lessons, key=lambda r: r["lesson_no"], reverse=True):
        audio_url = rec.get("audio_url") or ""
        if not audio_url:
            continue
        if audio_url.startswith("/"):
            audio_url = f"{base}{audio_url}"
        link = f"{base}/cyber/{rec['rel_path'][:-3]}/"
        try:
            dt = datetime.strptime(rec["date"][:10], "%Y-%m-%d").replace(
                hour=0, minute=0, tzinfo=timezone.utc
            )
            pub_rfc = format_datetime(dt)
        except ValueError:
            pub_rfc = now_rfc

        ep_title = xml_escape(f"第 {rec['lesson_no']:02d} 讲 · {rec['title']}")
        ep_desc = xml_escape(
            f"[{rec['stage_label']} · {rec['module']}] {rec['summary_zh']} — 图文讲义与随堂自测：{link}"
        )
        size_bytes = max(1024, int(rec.get("audio_size_bytes") or 0))
        dur_str = _fmt_duration(int(rec.get("audio_duration_sec") or 360))
        items_xml.append(
            f"    <item>\n"
            f"      <title>{ep_title}</title>\n"
            f"      <link>{xml_escape(link)}</link>\n"
            f"      <guid isPermaLink=\"false\">cyber-{xml_escape(rec['id'])}</guid>\n"
            f"      <pubDate>{pub_rfc}</pubDate>\n"
            f"      <description>{ep_desc}</description>\n"
            f"      <itunes:summary>{ep_desc}</itunes:summary>\n"
            f"      <itunes:episode>{rec['lesson_no']}</itunes:episode>\n"
            f"      <itunes:duration>{dur_str}</itunes:duration>\n"
            f"      <enclosure url=\"{xml_escape(audio_url)}\" length=\"{size_bytes}\" type=\"audio/mpeg\" />\n"
            f"    </item>"
        )

    channel_link = f"{base}/cyber/"
    feed_url = f"{base}/cyber/podcast.xml"
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" '
        'xmlns:atom="http://www.w3.org/2005/Atom">\n'
        "  <channel>\n"
        "    <title>网安课堂 · 每日听懂一个网络安全核心知识</title>\n"
        f"    <link>{xml_escape(channel_link)}</link>\n"
        f'    <atom:link href="{xml_escape(feed_url)}" rel="self" type="application/rss+xml" />\n'
        "    <language>zh-cn</language>\n"
        "    <description>每天 6 分钟单人名师精讲，4 阶段系统打通网络与密码底座、Web/系统攻防、现代安全架构与 AI 大模型安全，专为通勤与睡前听课打造。</description>\n"
        "    <itunes:author>网安课堂 · AI Papers Daily</itunes:author>\n"
        "    <itunes:explicit>false</itunes:explicit>\n"
        '    <itunes:category text="Technology" />\n'
        f"    <lastBuildDate>{now_rfc}</lastBuildDate>\n"
        + ("\n".join(items_xml) + "\n" if items_xml else "")
        + "  </channel>\n"
        "</rss>\n"
    )


def _render_cyber_hub_md(
    topics: list[CyberTopic],
    published_by_id: dict[str, dict[str, Any]],
    published_list: list[dict[str, Any]],
    site_base_url: str,
) -> str:
    base = (site_base_url or "https://ai-papers-daily.pages.dev").rstrip("/")
    podcast_url = f"{base}/cyber/podcast.xml"
    total = max(len(topics), len(published_list))
    done_cnt = len(published_list)
    pct = int(round((done_cnt / total) * 100)) if total else 0

    lines = [
        "# 🛡️ 网安课堂 · 每日听懂一个网安核心知识",
        "",
        "> 专为**通勤与睡前听课**设计的 4 阶段系统网安音频课：每天自动更新 1 讲（5~7 分钟沉稳名师精讲 + 完整图文讲义与随堂自测），支持**睡前定时关闭、倍速播放、锁屏控制与播客 App 订阅**。",
        "",
        f'<div class="cyber-hub-banner">',
        f'  <div><strong>📚 课程进度</strong>：已更新 <strong>{done_cnt} / {total}</strong> 讲（{pct}%） · 每日 07:30 自动上新</div>',
        f'  <div class="cyber-podcast-row">🎙️ <strong>播客订阅（Apple Podcasts / 小宇宙 / Pocket Casts）</strong>：'
        f'<code>{podcast_url}</code> '
        f'<button type="button" class="cyber-copy-rss" data-rss="{podcast_url}">复制 RSS 链接</button></div>',
        f"</div>",
        "",
    ]

    if published_list:
        latest = published_list[-1]
        lines.extend(
            [
                "## 🎧 最新上线（点击即听）",
                "",
                f"### [第 {latest['lesson_no']:02d} 讲 · {latest['title']}]({latest['rel_path']})",
                "",
                f"📅 `{latest['date']}` · 🏷️ `{latest['stage_label']}` · ⏱️ `{_fmt_duration(latest['audio_duration_sec'])}`",
                "",
                f"> {latest['summary_zh']}",
                "",
            ]
        )
        if latest.get("audio_url"):
            lines.extend(
                [
                    f'<div class="cyber-player-card" '
                    f'data-lesson-id="{latest["id"]}" '
                    f'data-lesson-no="{latest["lesson_no"]}" '
                    f'data-title="第 {latest["lesson_no"]:02d} 讲 · {latest["title"]}" '
                    f'data-stage="{latest["stage_label"]}" '
                    f'data-audio-url="{latest["audio_url"]}" '
                    f'data-duration="{latest["audio_duration_sec"]}">',
                    f'  <audio controls preload="metadata" src="{latest["audio_url"]}" style="width:100%"></audio>',
                    "</div>",
                    "",
                ]
            )
        lines.extend([f"[进入本讲完整图文讲义与随堂自测 →]({latest['rel_path']})", "", "---", ""])

    lines.extend(["## 🗺️ 四阶段完整课程大纲", ""])

    stages_order: list[tuple[str, str]] = []
    by_stage: dict[str, list[CyberTopic]] = defaultdict(list)
    for t in topics:
        if t.stage not in by_stage:
            stages_order.append((t.stage, t.stage_label))
        by_stage[t.stage].append(t)

    # Also include any custom published lessons not in curriculum yaml
    known_ids = {t.id for t in topics}
    extra_published = [r for r in published_list if r["id"] not in known_ids]

    for stage_key, stage_label in stages_order:
        stage_topics = by_stage[stage_key]
        done_in_stage = sum(1 for t in stage_topics if t.id in published_by_id)
        lines.append(f"### {stage_label}（已更 {done_in_stage}/{len(stage_topics)} 讲）")
        lines.append("")
        lines.append("| 课号 | 模块 | 课程主题 | 时长 / 状态 |")
        lines.append("|---|---|---|---|")
        for t in stage_topics:
            pub = published_by_id.get(t.id)
            safe_title = t.title.replace("|", "\\|")
            if pub:
                dur = _fmt_duration(pub["audio_duration_sec"]) if pub.get("audio_url") else "仅图文"
                lines.append(
                    f"| 第 {t.lesson_no:02d} 讲 | {t.module} | [🎧 {safe_title}]({pub['rel_path']}) | ✅ {dur} |"
                )
            else:
                lines.append(f"| 第 {t.lesson_no:02d} 讲 | {t.module} | {safe_title} | ⏳ 待更新 |")
        lines.append("")

    if extra_published:
        lines.append("### 🌟 加更专题")
        lines.append("")
        for pub in extra_published:
            lines.append(f"- [🎧 第 {pub['lesson_no']:02d} 讲 · {pub['title']}]({pub['rel_path']})（`{pub['date']}`）")
        lines.append("")

    return "\n".join(lines)


def build_cyber_sources(
    cyber_dir: Path,
    curriculum_path: Path,
    docs_dir: Path,
    site_base_url: str = "",
) -> tuple[list[Any], int]:
    """Build standalone 🛡️ 网安课堂 tab pages, playlist JSON, and Podcast RSS feed."""
    out_dir = docs_dir / "cyber"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    topics = load_curriculum(curriculum_path)
    published = _scan_published_lessons(cyber_dir)
    published_by_id = {r["id"]: r for r in published}

    for rec in published:
        dest = out_dir / rec["rel_path"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(rec["body"].rstrip() + "\n", encoding="utf-8")

    (out_dir / "index.md").write_text(
        _render_cyber_hub_md(topics, published_by_id, published, site_base_url),
        encoding="utf-8",
    )

    # Podcast RSS 2.0 feed for Apple Podcasts / 小宇宙 / Pocket Casts
    (out_dir / "podcast.xml").write_text(
        _render_podcast_xml(published, site_base_url),
        encoding="utf-8",
    )

    # Playlist JSON for continuous playback & next-lesson navigation in cyber-player.js
    assets_dir = docs_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    playlist = [
        {
            "id": r["id"],
            "lesson_no": r["lesson_no"],
            "title": f"第 {r['lesson_no']:02d} 讲 · {r['title']}",
            "stage": r["stage_label"],
            "audio_url": r["audio_url"],
            "duration_sec": r["audio_duration_sec"],
            "page_url": f"cyber/{r['rel_path'][:-3]}/",
        }
        for r in published
        if r.get("audio_url")
    ]
    (assets_dir / "cyber_playlist.json").write_text(
        json.dumps(playlist, ensure_ascii=False),
        encoding="utf-8",
    )

    # Clean, uncluttered sidebar nav
    tab_nav: list[Any] = [{"📚 课堂总览与课表": "cyber/index.md"}]
    by_stage_pub: dict[str, list[dict[str, Any]]] = defaultdict(list)
    stage_labels: dict[str, str] = {}
    for rec in published:
        by_stage_pub[rec["stage"]].append(rec)
        stage_labels[rec["stage"]] = rec["stage_label"]

    for st_key, recs in by_stage_pub.items():
        st_items = [
            {f"第 {r['lesson_no']:02d} 讲 · {r['title']}": f"cyber/{r['rel_path']}"}
            for r in recs
        ]
        tab_nav.append({stage_labels[st_key]: st_items})

    return [{"🛡️ 网安课堂": tab_nav}], len(published)
