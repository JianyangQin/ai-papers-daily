from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import yaml

from pipeline.models import Interest, TrackedEntity


def _env_str(name: str, default: str = "") -> str:
    val = os.environ.get(name, "").strip()
    return val if val else default


def _env_int(name: str, default: int) -> int:
    val = os.environ.get(name, "").strip()
    return int(val) if val else default


def _normalize_openai_base_url(raw: str) -> str:
    url = raw.strip().rstrip("/")
    for suffix in ("/chat/completions", "/completions"):
        if url.endswith(suffix):
            url = url[: -len(suffix)].rstrip("/")
    return url or "https://api.openai.com/v1"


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
    feishu_intel_chat_id: str = ""
    dingtalk_webhook_url: str = ""
    dingtalk_secret: str = ""
    imap_host: str = ""
    imap_user: str = ""
    imap_password: str = ""
    gmail_user: str = ""
    gmail_app_password: str = ""
    threat_intel_sender: str = "zenithdc1114@gmail.com"
    threat_intel_lookback_days: int = 3
    daily_top_n: int = 10
    candidate_pool_size: int = 25
    selection_mode: str = "auto"
    auto_activate_interests: bool = False
    papers_dir: Path = Path("papers")
    threat_intel_dir: Path = Path("threat_intel")
    presets_path: Path = Path("config/interests.yaml")
    authors_preset_path: Path = Path("config/authors.yaml")

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            openai_api_key=_env_str("OPENAI_API_KEY"),
            openai_base_url=_normalize_openai_base_url(
                _env_str("OPENAI_BASE_URL", "https://api.openai.com/v1")
            ),
            fast_model=_env_str("FAST_MODEL", "gpt-4o-mini"),
            writer_model=_env_str("WRITER_MODEL", "gpt-4o"),
            worker_base_url=_env_str("WORKER_BASE_URL").rstrip("/"),
            worker_api_token=_env_str("WORKER_API_TOKEN"),
            site_base_url=_env_str("SITE_BASE_URL").rstrip("/"),
            feishu_app_id=_env_str("FEISHU_APP_ID"),
            feishu_app_secret=_env_str("FEISHU_APP_SECRET"),
            feishu_chat_id=_env_str("FEISHU_CHAT_ID"),
            feishu_intel_chat_id=_env_str("FEISHU_INTEL_CHAT_ID"),
            dingtalk_webhook_url=_env_str("DINGTALK_WEBHOOK_URL"),
            dingtalk_secret=_env_str("DINGTALK_SECRET"),
            imap_host=_env_str("IMAP_HOST"),
            imap_user=_env_str("IMAP_USER") or _env_str("GMAIL_USER"),
            imap_password=_env_str("IMAP_PASSWORD") or _env_str("GMAIL_APP_PASSWORD"),
            gmail_user=_env_str("GMAIL_USER") or _env_str("IMAP_USER"),
            gmail_app_password=_env_str("GMAIL_APP_PASSWORD") or _env_str("IMAP_PASSWORD"),
            threat_intel_sender=_env_str("THREAT_INTEL_SENDER", "zenithdc1114@gmail.com"),
            threat_intel_lookback_days=_env_int("THREAT_INTEL_LOOKBACK_DAYS", 3),
            daily_top_n=_env_int("DAILY_TOP_N", 10),
            candidate_pool_size=_env_int("CANDIDATE_POOL_SIZE", 25),
            selection_mode=_env_str("SELECTION_MODE", "auto").lower(),
            auto_activate_interests=_env_str("AUTO_ACTIVATE_INTERESTS", "false").lower()
            in {"1", "true", "yes"},
            papers_dir=Path(_env_str("PAPERS_DIR", "papers")),
            threat_intel_dir=Path(_env_str("THREAT_INTEL_DIR", "threat_intel")),
            presets_path=Path(_env_str("INTERESTS_PRESET_PATH", "config/interests.yaml")),
            authors_preset_path=Path(_env_str("AUTHORS_PRESET_PATH", "config/authors.yaml")),
        )


def load_preset_interests(path: Path) -> list[Interest]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    items = raw.get("interests", [])
    return [Interest.from_dict(item) for item in items]


def load_preset_watchlist(path: Path) -> list[TrackedEntity]:
    if not path.exists():
        return []
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    entities: list[TrackedEntity] = []
    for item in raw.get("authors", []):
        entities.append(TrackedEntity.from_dict(item, default_kind="author"))
    for item in raw.get("affiliations", []):
        entities.append(TrackedEntity.from_dict(item, default_kind="affiliation"))
    return entities
