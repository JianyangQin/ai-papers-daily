from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field

from pipeline.intel.compliance import ComplianceGuard
from pipeline.intel.models import IntelSource, RawPost


@dataclass
class AdapterFetchResult:
    posts: list[RawPost] = field(default_factory=list)
    etag: str | None = None
    last_cursor: str | None = None
    health_status: str = "ok"
    error: str | None = None
    ok: bool = True


class BaseAdapter(ABC):
    """Single-responsibility interface for all intel source adapters."""

    name: str = ""

    @abstractmethod
    def fetch(
        self,
        source: IntelSource,
        seen_hashes: set[str],
        guard: ComplianceGuard,
    ) -> AdapterFetchResult:
        """Fetch only new public posts for `source`, respecting compliance guardrails."""
