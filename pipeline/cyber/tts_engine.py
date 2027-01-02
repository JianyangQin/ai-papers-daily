from __future__ import annotations

from abc import ABC, abstractmethod
import asyncio
from pathlib import Path
import time
from typing import Callable

from pipeline.cyber.models import AudioArtifact

DEFAULT_EDGE_VOICE = "zh-CN-YunyangNeural"
DEFAULT_EDGE_RATE = "-5%"


class TtsEngine(ABC):
    """Pluggable text-to-speech interface (Edge TTS default; extensible to CosyVoice/MiniMax/OpenAI)."""

    @abstractmethod
    def synthesize(self, text: str, output_mp3: Path) -> AudioArtifact:
        raise NotImplementedError


def _estimate_mp3_duration_sec(size_bytes: int, kbps: int = 48) -> int:
    if size_bytes <= 0:
        return 0
    bytes_per_sec = (kbps * 1000) / 8.0
    return max(1, int(round(size_bytes / bytes_per_sec)))


class EdgeTtsEngine(TtsEngine):
    """Zero-cost Microsoft Neural TTS engine tuned for calm commute & bedtime listening."""

    def __init__(
        self,
        voice: str = DEFAULT_EDGE_VOICE,
        rate: str = DEFAULT_EDGE_RATE,
        max_retries: int = 3,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.voice = voice
        self.rate = rate
        self.max_retries = max_retries
        self._sleep = sleep_fn

    async def _run_edge_tts(self, text: str, output_mp3: Path) -> int:
        import edge_tts

        communicate = edge_tts.Communicate(text=text, voice=self.voice, rate=self.rate)
        output_mp3.parent.mkdir(parents=True, exist_ok=True)
        last_end_100ns = 0
        with output_mp3.open("wb") as fh:
            async for chunk in communicate.stream():
                ctype = chunk.get("type")
                if ctype == "audio":
                    fh.write(chunk["data"])
                elif ctype in {"WordBoundary", "SentenceBoundary"}:
                    offset = int(chunk.get("offset") or 0)
                    dur = int(chunk.get("duration") or 0)
                    last_end_100ns = max(last_end_100ns, offset + dur)
        return int(round(last_end_100ns / 10_000_000)) if last_end_100ns > 0 else 0

    def synthesize(self, text: str, output_mp3: Path) -> AudioArtifact:
        clean = (text or "").strip()
        if not clean:
            raise ValueError("Cannot synthesize empty spoken script")

        last_err: Exception | None = None
        for attempt in range(self.max_retries):
            try:
                duration = asyncio.run(self._run_edge_tts(clean, output_mp3))
                size = output_mp3.stat().st_size if output_mp3.exists() else 0
                if size < 1024:
                    raise RuntimeError(f"Generated MP3 too small ({size} bytes)")
                if duration <= 0:
                    duration = _estimate_mp3_duration_sec(size, kbps=48)
                return AudioArtifact(
                    local_path=output_mp3,
                    filename=output_mp3.name,
                    duration_sec=duration,
                    size_bytes=size,
                    voice=self.voice,
                )
            except Exception as exc:
                last_err = exc
                if attempt + 1 < self.max_retries:
                    self._sleep(2.0 * (attempt + 1))

        raise RuntimeError(f"EdgeTTS failed after {self.max_retries} attempts: {last_err}")
