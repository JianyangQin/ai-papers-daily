from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
import yaml


@dataclass
class CyberTopic:
    id: str
    lesson_no: int
    stage: str
    stage_label: str
    module: str
    title: str
    objectives: list[str] = field(default_factory=list)
    status: str = "pending"

    def to_api_payload(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "lesson_no": self.lesson_no,
            "stage": self.stage,
            "stage_label": self.stage_label,
            "module": self.module,
            "title": self.title,
            "objectives": self.objectives,
            "status": self.status,
        }


@dataclass
class GeneratedLessonContent:
    summary_zh: str
    article_markdown: str
    spoken_script: str
    key_terms: list[str] = field(default_factory=list)


@dataclass
class AudioArtifact:
    local_path: Path
    filename: str
    duration_sec: int
    size_bytes: int
    voice: str
    public_url: str = ""


def load_curriculum(path: Path) -> list[CyberTopic]:
    if not path.exists():
        return []
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    rows = raw.get("topics") if isinstance(raw, dict) else []
    topics: list[CyberTopic] = []
    for row in rows or []:
        if not isinstance(row, dict) or not row.get("id") or not row.get("title"):
            continue
        topics.append(
            CyberTopic(
                id=str(row["id"]).strip(),
                lesson_no=int(row["lesson_no"]),
                stage=str(row.get("stage") or "stage1-foundation").strip(),
                stage_label=str(row.get("stage_label") or "第一阶段").strip(),
                module=str(row.get("module") or "基础安全").strip(),
                title=str(row["title"]).strip(),
                objectives=[str(x).strip() for x in (row.get("objectives") or []) if str(x).strip()],
                status=str(row.get("status") or "pending").strip(),
            )
        )
    topics.sort(key=lambda t: t.lesson_no)
    return topics
