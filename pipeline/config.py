from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import yaml

from pipeline.models import Interest


@dataclass
class Settings:
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    fast_model: str = "gpt-4o-mini"
    writer_model: str = "gpt-4o"
    worker_base_url: str = ""
    worker_api_token: str = ""
    site_base_url: str = ""
    feishu_app_id: str = ""
    feishu_app_secret: str = ""
    feishu_chat_id: str = ""
    daily_top_n: int = 10
    candidate_pool_size: int = 25
    selection_mode: str = "auto"
    auto_activate_interests: bool = False
    papers_dir: Path = Path("papers")
    presets_path: Path = Path("config/interests.yaml")

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            openai_api_key=os.environ.get("OPENAI_API_KEY", "").strip(),
            openai_base_url=os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
            .strip()
            .rstrip("/"),
            fast_model=os.environ.get("FAST_MODEL", "gpt-4o-mini").strip(),
            writer_model=os.environ.get("WRITER_MODEL", "gpt-4o").strip(),
            worker_base_url=os.environ.get("WORKER_BASE_URL", "").strip().rstrip("/"),
            worker_api_token=os.environ.get("WORKER_API_TOKEN", "").strip(),
            site_base_url=os.environ.get("SITE_BASE_URL", "").strip().rstrip("/"),
            feishu_app_id=os.environ.get("FEISHU_APP_ID", "").strip(),
            feishu_app_secret=os.environ.get("FEISHU_APP_SECRET", "").strip(),
            feishu_chat_id=os.environ.get("FEISHU_CHAT_ID", "").strip(),
            daily_top_n=int(os.environ.get("DAILY_TOP_N", "10")),
            candidate_pool_size=int(os.environ.get("CANDIDATE_POOL_SIZE", "25")),
            selection_mode=os.environ.get("SELECTION_MODE", "auto").strip().lower(),
            auto_activate_interests=os.environ.get("AUTO_ACTIVATE_INTERESTS", "false")
            .strip()
            .lower()
            in {"1", "true", "yes"},
            papers_dir=Path(os.environ.get("PAPERS_DIR", "papers")),
            presets_path=Path(os.environ.get("INTERESTS_PRESET_PATH", "config/interests.yaml")),
        )


def load_preset_interests(path: Path) -> list[Interest]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    items = raw.get("interests", [])
    return [Interest.from_dict(item) for item in items]
