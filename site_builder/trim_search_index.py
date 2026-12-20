from __future__ import annotations

import argparse
import json
from pathlib import Path

CLOUDFLARE_LIMIT_BYTES = 24 * 1024 * 1024  # Safe margin below Cloudflare Pages 25 MiB limit


def trim_search_index(
    index_path: Path = Path("site/search/search_index.json"),
    max_bytes: int = CLOUDFLARE_LIMIT_BYTES,
    max_entry_chars: int = 600,
) -> int:
    """Trim MkDocs search_index.json so it stays strictly within Cloudflare Pages' 25 MiB limit."""
    if not index_path.exists():
        return 0

    current_size = index_path.stat().st_size
    if current_size <= max_bytes:
        return current_size

    data = json.loads(index_path.read_text(encoding="utf-8"))
    docs = data.get("docs", [])

    limit = max_entry_chars
    while limit >= 0:
        for entry in docs:
            text = entry.get("text")
            if isinstance(text, str) and len(text) > limit:
                entry["text"] = text[:limit]
        encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(encoded) <= max_bytes or limit == 0:
            index_path.write_bytes(encoded)
            return len(encoded)
        limit = limit // 2

    return index_path.stat().st_size


def main() -> None:
    parser = argparse.ArgumentParser(description="Trim MkDocs search index for Cloudflare Pages.")
    parser.add_argument("--index", type=Path, default=Path("site/search/search_index.json"))
    parser.add_argument("--max-bytes", type=int, default=CLOUDFLARE_LIMIT_BYTES)
    parser.add_argument("--max-entry-chars", type=int, default=600)
    args = parser.parse_args()
    final_bytes = trim_search_index(args.index, args.max_bytes, args.max_entry_chars)
    print(f"[trim_search_index] Final size: {final_bytes:,} bytes")


if __name__ == "__main__":
    main()
