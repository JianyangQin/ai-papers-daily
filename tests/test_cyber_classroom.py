from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
import xml.etree.ElementTree as ET

from pipeline.config import Settings
from pipeline.cyber.audio_host import AudioHost
from pipeline.cyber.lesson_writer import generate_lesson_content, sanitize_spoken_script
from pipeline.cyber.models import AudioArtifact, load_curriculum
from pipeline.cyber.run_daily_lesson import run_daily_cyber_lesson, select_next_topic
from pipeline.cyber.tts_engine import TtsEngine
from site_builder.build_cyber import build_cyber_sources


class _MockLlm:
    def __init__(self, payload: dict):
        self._payload = payload
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **_kwargs):
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(self._payload, ensure_ascii=False)))]
        )


class _MockTts(TtsEngine):
    def __init__(self, should_fail: bool = False):
        self.should_fail = should_fail

    def synthesize(self, text: str, output_mp3: Path) -> AudioArtifact:
        if self.should_fail:
            raise RuntimeError("TTS upstream timeout")
        output_mp3.parent.mkdir(parents=True, exist_ok=True)
        output_mp3.write_bytes(b"ID3" + b"\x00" * 4096)
        return AudioArtifact(
            local_path=output_mp3,
            filename=output_mp3.name,
            duration_sec=365,
            size_bytes=output_mp3.stat().st_size,
            voice="zh-CN-YunyangNeural",
        )


class _MockAudioHost(AudioHost):
    def __init__(self):
        self.uploaded: list[str] = []

    def upload(self, artifact: AudioArtifact) -> str:
        self.uploaded.append(artifact.filename)
        artifact.public_url = f"https://ai-papers-daily.pages.dev/media/cyber/{artifact.filename}"
        return artifact.public_url


def test_curriculum_yaml_has_60_lessons_across_4_stages():
    topics = load_curriculum(Path("config/cyber_curriculum.yaml"))
    assert len(topics) == 60
    assert [t.lesson_no for t in topics] == list(range(1, 61))
    stages = {t.stage for t in topics}
    assert stages == {
        "stage1-foundation",
        "stage2-offensive-vuln",
        "stage3-architecture",
        "stage4-ai-security",
    }


def test_sanitize_spoken_script_removes_markdown_and_code():
    raw = "## 标题\n这是 **加粗** 和 `inline_code` 以及 [链接](https://a.com)。\n```python\nprint(1)\n```\n下一段。"
    cleaned = sanitize_spoken_script(raw)
    assert "#" not in cleaned
    assert "**" not in cleaned
    assert "`" not in cleaned
    assert "print(1)" not in cleaned
    assert "链接" in cleaned
    assert "https://a.com" not in cleaned


def test_daily_lesson_pipeline_and_site_builder_podcast_rss(tmp_path: Path):
    cyber_dir = tmp_path / "cyber_class"
    docs_dir = tmp_path / "docs"
    spoken = "欢迎回到网安课堂，今天我们来聊安全世界的基石。" + ("这是一段用于测试语音讲稿长度的自然口语讲解内容。" * 25)
    llm = _MockLlm(
        {
            "summary_zh": "一节课听懂 CIA 三元组与 STRIDE 威胁建模。",
            "key_terms": ["CIA三元组", "STRIDE", "威胁建模"],
            "article_markdown": "## 🎯 本讲核心目标\n\n- 理解 CIA\n\n## 🧠 底层原理拆解\n\n机密性、完整性、可用性。",
            "spoken_script": spoken,
        }
    )
    host = _MockAudioHost()
    res = run_daily_cyber_lesson(
        settings=Settings(site_base_url="https://ai-papers-daily.pages.dev"),
        curriculum_path=Path("config/cyber_curriculum.yaml"),
        cyber_dir=cyber_dir,
        llm_client=llm,
        tts_engine=_MockTts(),
        audio_host=host,
    )
    assert res["status"] == "ok"
    assert res["lesson_no"] == 1
    assert res["audio_status"] == "ready"
    assert res["audio_duration_sec"] == 365
    assert host.uploaded == ["c001-cia-threat-model.mp3"]
    assert (cyber_dir / "stage1-foundation" / "c001-cia-threat-model.md").exists()

    # Running a second time automatically advances to lesson 2
    next_topic = select_next_topic(
        load_curriculum(Path("config/cyber_curriculum.yaml")),
        published_ids={"c001-cia-threat-model"},
    )
    assert next_topic is not None and next_topic.lesson_no == 2

    # Site builder creates hub, playlist JSON, and valid iTunes Podcast RSS XML
    nav, count = build_cyber_sources(
        cyber_dir=cyber_dir,
        curriculum_path=Path("config/cyber_curriculum.yaml"),
        docs_dir=docs_dir,
        site_base_url="https://ai-papers-daily.pages.dev",
    )
    assert count == 1
    assert "🛡️ 网安课堂" in nav[0]
    assert (docs_dir / "cyber" / "index.md").exists()

    playlist = json.loads((docs_dir / "assets" / "cyber_playlist.json").read_text(encoding="utf-8"))
    assert len(playlist) == 1
    assert playlist[0]["audio_url"].endswith("/media/cyber/c001-cia-threat-model.mp3")

    rss_xml = (docs_dir / "cyber" / "podcast.xml").read_text(encoding="utf-8")
    root = ET.fromstring(rss_xml)
    enclosure = root.find(".//item/enclosure")
    assert enclosure is not None
    assert enclosure.attrib["type"] == "audio/mpeg"
    assert enclosure.attrib["url"] == "https://ai-papers-daily.pages.dev/media/cyber/c001-cia-threat-model.mp3"


def test_tts_failure_gracefully_publishes_text_only_lesson(tmp_path: Path):
    cyber_dir = tmp_path / "cyber_class"
    res = run_daily_cyber_lesson(
        settings=Settings(site_base_url="https://ai-papers-daily.pages.dev"),
        curriculum_path=Path("config/cyber_curriculum.yaml"),
        cyber_dir=cyber_dir,
        llm_client=None,
        tts_engine=_MockTts(should_fail=True),
        audio_host=_MockAudioHost(),
    )
    assert res["status"] == "ok"
    assert res["audio_status"] == "pending"
    assert "TTS upstream timeout" in res["audio_error"]
    assert (cyber_dir / "stage1-foundation" / "c001-cia-threat-model.md").exists()
