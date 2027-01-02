from __future__ import annotations

import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import tempfile
from typing import Any
from openai import OpenAI
import yaml

from pipeline.config import Settings
from pipeline.cyber.audio_host import AudioHost, GitHubReleaseAudioHost
from pipeline.cyber.client import CyberWorkerClient
from pipeline.cyber.lesson_writer import generate_lesson_content
from pipeline.cyber.models import AudioArtifact, CyberTopic, load_curriculum
from pipeline.cyber.tts_engine import DEFAULT_EDGE_RATE, DEFAULT_EDGE_VOICE, EdgeTtsEngine, TtsEngine


def _find_published_lesson_ids(cyber_dir: Path) -> set[str]:
    if not cyber_dir.exists():
        return set()
    return {p.stem for p in cyber_dir.rglob("*.md")}


def select_next_topic(
    topics: list[CyberTopic],
    published_ids: set[str],
    lesson_no: int | None = None,
    custom_title: str = "",
) -> CyberTopic | None:
    if custom_title.strip():
        next_no = max((t.lesson_no for t in topics), default=0) + 1
        return CyberTopic(
            id=f"c{next_no:03d}-custom-{datetime.now(timezone.utc).strftime('%Y%m%d')}",
            lesson_no=next_no,
            stage="stage4-ai-security",
            stage_label="加更专题",
            module="专题精讲",
            title=custom_title.strip(),
            objectives=["深入理解本专题核心原理、真实风险场景与工程防御方法"],
            status="pending",
        )

    if lesson_no is not None:
        for t in topics:
            if t.lesson_no == lesson_no:
                return t
        return None

    for t in sorted(topics, key=lambda x: x.lesson_no):
        if t.status == "skipped":
            continue
        if t.status == "published" or t.id in published_ids:
            continue
        return t
    return None


def render_lesson_markdown(
    topic: CyberTopic,
    summary_zh: str,
    article_markdown: str,
    spoken_script: str,
    key_terms: list[str],
    published_date: str,
    audio: AudioArtifact | None,
    audio_status: str,
) -> str:
    frontmatter = {
        "id": topic.id,
        "lesson_no": topic.lesson_no,
        "stage": topic.stage,
        "stage_label": topic.stage_label,
        "module": topic.module,
        "title": topic.title,
        "date": published_date,
        "summary_zh": summary_zh,
        "key_terms": key_terms,
        "audio_filename": audio.filename if audio else "",
        "audio_url": audio.public_url if audio else "",
        "audio_duration_sec": audio.duration_sec if audio else 0,
        "audio_size_bytes": audio.size_bytes if audio else 0,
        "audio_voice": audio.voice if audio else "",
        "audio_status": audio_status,
    }
    fm_yaml = yaml.safe_dump(frontmatter, allow_unicode=True, sort_keys=False).strip()

    mins = (audio.duration_sec // 60) if audio else 0
    secs = (audio.duration_sec % 60) if audio else 0
    dur_label = f"{mins:02d}:{secs:02d}" if audio and audio.duration_sec > 0 else "约 6 分钟"

    audio_block = ""
    if audio and audio.public_url:
        audio_block = (
            f'<div class="cyber-player-card" '
            f'data-lesson-id="{topic.id}" '
            f'data-lesson-no="{topic.lesson_no}" '
            f'data-title="第 {topic.lesson_no:02d} 讲 · {topic.title}" '
            f'data-stage="{topic.stage_label}" '
            f'data-audio-url="{audio.public_url}" '
            f'data-duration="{audio.duration_sec}">\n'
            f'  <p>🎧 <strong>本讲音频课（{dur_label} · 沉稳名师精讲，支持通勤/睡前定时关闭）</strong></p>\n'
            f'  <audio controls preload="metadata" src="{audio.public_url}" style="width:100%"></audio>\n'
            f'</div>\n\n'
        )
    else:
        audio_block = (
            "> 🎧 本讲音频正在后台补录队列中，你可以先阅读下方完整图文讲义。\n\n"
        )

    body = (
        f"# 第 {topic.lesson_no:02d} 讲 · {topic.title}\n\n"
        f"> **所属阶段**：`{topic.stage_label}` · `{topic.module}` · 📅 `{published_date}`\n>\n"
        f"> **本讲导读**：{summary_zh}\n\n"
        f"{audio_block}"
        f"{article_markdown.strip()}\n\n"
        f"---\n\n"
        f'<details class="cyber-script-details">\n'
        f"<summary>🎙️ 展开本讲完整语音讲稿（约 {len(spoken_script)} 字 · 方便边听边对照）</summary>\n\n"
        f"{spoken_script}\n\n"
        f"</details>\n"
    )
    return f"---\n{fm_yaml}\n---\n\n{body}"


def run_daily_cyber_lesson(
    settings: Settings,
    curriculum_path: Path = Path("config/cyber_curriculum.yaml"),
    cyber_dir: Path = Path("cyber_class"),
    lesson_no: int | None = None,
    custom_title: str = "",
    skip_audio: bool = False,
    dry_run: bool = False,
    llm_client: Any = None,
    tts_engine: TtsEngine | None = None,
    audio_host: AudioHost | None = None,
    worker_client: CyberWorkerClient | None = None,
) -> dict[str, Any]:
    """Generate today's Cybersecurity Classroom lesson (notes + spoken audio + Release host + D1 sync)."""
    preset_topics = load_curriculum(curriculum_path)
    own_wc = worker_client is None and bool(settings.worker_base_url) and bool(settings.worker_api_token)
    wc = (
        worker_client
        if worker_client is not None
        else (
            CyberWorkerClient(settings.worker_base_url, settings.worker_api_token)
            if own_wc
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

    try:
        topics = preset_topics
        if wc is not None and not dry_run:
            try:
                remote = wc.list_topics()
                if len(remote) < len(preset_topics):
                    wc.seed_topics(preset_topics)
                    remote = wc.list_topics()
                if remote:
                    topics = remote
            except Exception:
                topics = preset_topics

        published_ids = _find_published_lesson_ids(cyber_dir)
        topic = select_next_topic(
            topics,
            published_ids=published_ids,
            lesson_no=lesson_no,
            custom_title=custom_title,
        )
        if topic is None:
            return {"status": "all_completed", "lesson_no": None}

        content = generate_lesson_content(topic, llm_client=llm, writer_model=settings.writer_model)
        published_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        audio: AudioArtifact | None = None
        audio_status = "pending"
        audio_error = ""
        if not skip_audio:
            voice = os.environ.get("CYBER_TTS_VOICE", DEFAULT_EDGE_VOICE).strip() or DEFAULT_EDGE_VOICE
            rate = os.environ.get("CYBER_TTS_RATE", DEFAULT_EDGE_RATE).strip() or DEFAULT_EDGE_RATE
            engine = tts_engine or EdgeTtsEngine(voice=voice, rate=rate)
            host = audio_host or GitHubReleaseAudioHost(
                site_base_url=settings.site_base_url or "https://ai-papers-daily.pages.dev"
            )
            with tempfile.TemporaryDirectory() as tmpdir:
                mp3_path = Path(tmpdir) / f"{topic.id}.mp3"
                try:
                    artifact = engine.synthesize(content.spoken_script, mp3_path)
                    if not dry_run:
                        host.upload(artifact)
                    else:
                        artifact.public_url = f"/media/cyber/{artifact.filename}"
                    audio = artifact
                    audio_status = "ready"
                except Exception as exc:
                    audio_status = "pending"
                    audio_error = str(exc)

        md_text = render_lesson_markdown(
            topic=topic,
            summary_zh=content.summary_zh,
            article_markdown=content.article_markdown,
            spoken_script=content.spoken_script,
            key_terms=content.key_terms,
            published_date=published_date,
            audio=audio,
            audio_status=audio_status,
        )

        out_path = cyber_dir / topic.stage / f"{topic.id}.md"
        site_base = (settings.site_base_url or "https://ai-papers-daily.pages.dev").rstrip("/")
        lesson_site_url = f"{site_base}/cyber/{topic.stage}/{topic.id}/"

        if not dry_run:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(md_text, encoding="utf-8")
            if wc is not None:
                try:
                    if custom_title.strip():
                        wc.seed_topics([topic])
                    wc.upsert_lesson(
                        {
                            "id": topic.id,
                            "lesson_no": topic.lesson_no,
                            "topic_id": topic.id,
                            "stage": topic.stage,
                            "stage_label": topic.stage_label,
                            "module": topic.module,
                            "title": topic.title,
                            "summary_zh": content.summary_zh,
                            "audio_filename": audio.filename if audio else None,
                            "audio_url": audio.public_url if audio else None,
                            "audio_duration_sec": audio.duration_sec if audio else 0,
                            "audio_size_bytes": audio.size_bytes if audio else 0,
                            "audio_status": audio_status,
                            "site_url": lesson_site_url,
                            "published_date": published_date,
                        }
                    )
                except Exception:
                    pass

        return {
            "status": "ok",
            "lesson_id": topic.id,
            "lesson_no": topic.lesson_no,
            "title": topic.title,
            "output_path": str(out_path),
            "site_url": lesson_site_url,
            "audio_status": audio_status,
            "audio_url": audio.public_url if audio else "",
            "audio_duration_sec": audio.duration_sec if audio else 0,
            "audio_size_bytes": audio.size_bytes if audio else 0,
            "audio_error": audio_error,
            "spoken_chars": len(content.spoken_script),
        }
    finally:
        if own_wc and wc is not None:
            wc.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate daily Cybersecurity Classroom lesson & audio.")
    parser.add_argument("--curriculum", type=Path, default=Path("config/cyber_curriculum.yaml"))
    parser.add_argument("--cyber-dir", type=Path, default=Path("cyber_class"))
    parser.add_argument("--lesson-no", type=int, default=None)
    parser.add_argument("--custom-title", type=str, default="")
    parser.add_argument("--skip-audio", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    settings = Settings.from_env()
    res = run_daily_cyber_lesson(
        settings=settings,
        curriculum_path=args.curriculum,
        cyber_dir=args.cyber_dir,
        lesson_no=args.lesson_no,
        custom_title=args.custom_title,
        skip_audio=args.skip_audio,
        dry_run=args.dry_run,
    )
    print(
        f"[cyber] status={res.get('status')} lesson=#{res.get('lesson_no')} "
        f"title={res.get('title')} audio={res.get('audio_status')} "
        f"dur={res.get('audio_duration_sec')}s chars={res.get('spoken_chars')}"
    )


if __name__ == "__main__":
    main()
