from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import email
from email import policy
from email.message import EmailMessage
from email.utils import parseaddr, parsedate_to_datetime
import hashlib
import imaplib
from pathlib import Path
import re
from typing import Any, Callable
from urllib.parse import parse_qs, urlparse
from bs4 import BeautifulSoup, NavigableString, Tag
import yaml

from pipeline.writer import parse_article_frontmatter

CST_TZ = timezone(timedelta(hours=8))
_IMAP_MONTHS = (
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)
_BARE_URL_RE = re.compile(r"(?<!\]\()(?<!<)(https?://[^\s<>()]+)")


@dataclass
class ThreatIntelItem:
    intel_id: str
    message_id: str
    subject: str
    sender: str
    received_date: str  # YYYY-MM-DD (Asia/Shanghai)
    received_at: str    # ISO-8601 timestamp
    body_md: str
    summary_preview: str
    rel_path: str       # YYYYMM/YYYYMMDD_<slug>_<hash8>.md
    site_url: str


def _slugify_subject(subject: str, max_len: int = 36) -> str:
    ascii_part = re.sub(r"[^a-z0-9]+", "_", subject.lower()).strip("_")
    return ascii_part[:max_len].strip("_") or "threat_intel"


def _make_short_hash(message_id: str) -> str:
    return hashlib.sha1(message_id.encode("utf-8")).hexdigest()[:8]


def _format_imap_since(dt: datetime) -> str:
    return f"{dt.day:02d}-{_IMAP_MONTHS[dt.month - 1]}-{dt.year}"


def _decode_part_text(part: EmailMessage) -> str:
    payload = part.get_payload(decode=True)
    if payload is None:
        raw = part.get_payload()
        return str(raw) if raw is not None else ""
    charset = part.get_content_charset() or "utf-8"
    for enc in (charset, "utf-8", "gb18030", "latin-1"):
        try:
            return payload.decode(enc)
        except Exception:
            continue
    return payload.decode("utf-8", errors="replace")


def _unwrap_redirect_url(href: str) -> str:
    """Unwrap Gmail/Google redirect wrappers (https://www.google.com/url?q=...) to the direct URL."""
    cleaned = href.strip()
    try:
        parsed = urlparse(cleaned)
        if parsed.netloc.lower() in {"www.google.com", "google.com"} and parsed.path == "/url":
            qs = parse_qs(parsed.query)
            target = (qs.get("q") or qs.get("url") or [""])[0].strip()
            if target.startswith(("http://", "https://")):
                return target
    except Exception:
        pass
    return cleaned


def _render_html_node(node: Any) -> str:
    if isinstance(node, NavigableString):
        text = str(node).replace("\r\n", "\n").replace("\r", "\n")
        return re.sub(r"[ \t]+", " ", text)
    if not isinstance(node, Tag):
        return ""

    name = node.name.lower()
    if name in {"script", "style", "head", "meta", "link", "noscript", "title"}:
        return ""
    if name == "br":
        return "\n"
    if name == "hr":
        return "\n\n---\n\n"
    if name == "a":
        href = _unwrap_redirect_url(str(node.get("href") or ""))
        label = "".join(_render_html_node(c) for c in node.children).strip()
        if not href or href.lower().startswith(("javascript:", "mailto:")):
            return label
        if not label or label == href:
            return f"[{href}]({href})"
        safe_label = label.replace("[", "\\[").replace("]", "\\]")
        return f"[{safe_label}]({href})"
    if name in {"strong", "b"}:
        inner = "".join(_render_html_node(c) for c in node.children).strip()
        return f"**{inner}**" if inner else ""
    if name in {"em", "i"}:
        inner = "".join(_render_html_node(c) for c in node.children).strip()
        return f"*{inner}*" if inner else ""
    if name in {"h1", "h2", "h3", "h4", "h5", "h6"}:
        level = min(int(name[1]) + 1, 6)
        inner = "".join(_render_html_node(c) for c in node.children).strip()
        return f"\n\n{'#' * level} {inner}\n\n" if inner else ""
    if name == "li":
        inner = "".join(_render_html_node(c) for c in node.children).strip()
        inner = re.sub(r"\n+", "\n  ", inner)
        return f"- {inner}\n" if inner else ""
    if name in {"ul", "ol"}:
        inner = "".join(_render_html_node(c) for c in node.children)
        return f"\n\n{inner.strip()}\n\n" if inner.strip() else ""
    if name == "blockquote":
        inner = "".join(_render_html_node(c) for c in node.children).strip()
        if not inner:
            return ""
        quoted = "\n".join(f"> {ln}" if ln.strip() else ">" for ln in inner.splitlines())
        return f"\n\n{quoted}\n\n"
    if name in {"p", "div", "section", "article", "tr"}:
        inner = "".join(_render_html_node(c) for c in node.children)
        if name == "tr":
            cells = [
                "".join(_render_html_node(td) for td in cell.children).strip()
                for cell in node.find_all(["td", "th"], recursive=False)
            ]
            cells = [c for c in cells if c]
            return ("\n" + " | ".join(cells) + "\n") if cells else ""
        return f"\n{inner.strip()}\n" if inner.strip() else "\n"

    return "".join(_render_html_node(c) for c in node.children)


def html_to_faithful_markdown(html: str) -> str:
    """Convert email HTML to clean Markdown preserving all original text and links."""
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup.select("script, style, head, noscript"):
        tag.decompose()
    root = soup.body or soup
    rendered = _render_html_node(root)
    # Collapse excessive blank lines while preserving intentional paragraph breaks
    lines = [re.sub(r"[ \t]+$", "", ln) for ln in rendered.splitlines()]
    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return _linkify_bare_urls(text)


def _linkify_bare_urls(text: str) -> str:
    """Turn standalone URLs into clickable Markdown links without touching existing [label](url)."""
    def _repl(match: re.Match[str]) -> str:
        url = match.group(1)
        trailing = ""
        while url and url[-1] in ".,;:)）】。，；":
            trailing = url[-1] + trailing
            url = url[:-1]
        return f"[{url}]({url}){trailing}"

    # Skip lines already containing markdown links on that URL via lookbehind + simple guard
    out_lines: list[str] = []
    for line in text.splitlines():
        if "](" in line:
            # Replace only URLs not immediately inside ](...) or [url]
            parts = re.split(r"(\[[^\]]*\]\([^)]+\))", line)
            rebuilt = [
                p if p.startswith("[") and "](" in p else _BARE_URL_RE.sub(_repl, p)
                for p in parts
            ]
            out_lines.append("".join(rebuilt))
        else:
            out_lines.append(_BARE_URL_RE.sub(_repl, line))
    return "\n".join(out_lines)


def email_to_faithful_markdown(msg: EmailMessage) -> str:
    """Extract verbatim text & links from an email message as Markdown."""
    html_parts: list[str] = []
    plain_parts: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            if part.get_content_maintype() == "multipart":
                continue
            disp = str(part.get_content_disposition() or "").lower()
            if disp == "attachment":
                continue
            ctype = part.get_content_type().lower()
            if ctype == "text/html":
                html_parts.append(_decode_part_text(part))
            elif ctype == "text/plain":
                plain_parts.append(_decode_part_text(part))
    else:
        ctype = msg.get_content_type().lower()
        content = _decode_part_text(msg)
        if ctype == "text/html":
            html_parts.append(content)
        else:
            plain_parts.append(content)

    # Prefer HTML when present so embedded anchor links [text](url) are faithfully preserved
    if html_parts:
        md = html_to_faithful_markdown("\n".join(html_parts))
        if md.strip():
            return md

    plain = "\n".join(plain_parts).replace("\r\n", "\n").replace("\r", "\n")
    plain = re.sub(r"\n{3,}", "\n\n", plain).strip()
    return _linkify_bare_urls(plain)


def make_summary_preview(body_md: str, max_chars: int = 240) -> str:
    """Extract a clean verbatim plain-text preview from the start of the email body."""
    plain_lines: list[str] = []
    for raw in body_md.splitlines():
        line = raw.strip()
        if not line or line == "---":
            continue
        # Convert [label](url) -> label and strip inline markdown bold/italic markers
        line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line)
        line = line.replace("**", "").replace("__", "")
        line = re.sub(r"^[#>*\-\s]+", "", line).strip()
        if line:
            plain_lines.append(line)
        if sum(len(x) for x in plain_lines) >= max_chars:
            break
    joined = " ".join(plain_lines)
    if len(joined) > max_chars:
        return joined[: max_chars - 1].rstrip() + "…"
    return joined


def parse_email_bytes(
    raw_bytes: bytes,
    site_base_url: str = "",
    expected_sender: str = "",
) -> ThreatIntelItem | None:
    """Parse raw RFC822 email bytes into a ThreatIntelItem, preserving original content."""
    msg = email.message_from_bytes(raw_bytes, policy=policy.default)
    _, sender_addr = parseaddr(str(msg.get("From") or ""))
    sender_norm = sender_addr.strip().lower()
    if expected_sender and expected_sender.strip().lower() not in sender_norm:
        return None

    subject = re.sub(r"\s+", " ", str(msg.get("Subject") or "")).strip() or "每日威胁情报"
    raw_date = str(msg.get("Date") or "").strip()
    try:
        dt = parsedate_to_datetime(raw_date) if raw_date else datetime.now(timezone.utc)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
    except Exception:
        dt = datetime.now(timezone.utc)

    dt_cst = dt.astimezone(CST_TZ)
    received_date = dt_cst.strftime("%Y-%m-%d")
    received_at = dt_cst.isoformat(timespec="seconds")

    raw_msg_id = str(msg.get("Message-ID") or "").strip()
    if not raw_msg_id:
        raw_msg_id = f"fallback:{sender_norm}:{received_at}:{subject}"

    body_md = email_to_faithful_markdown(msg)
    short_hash = _make_short_hash(raw_msg_id)
    ym = received_date.replace("-", "")[:6]
    ymd = received_date.replace("-", "")
    slug = _slugify_subject(subject)
    stem = f"{ymd}_{slug}_{short_hash}"
    rel_path = f"{ym}/{stem}.md"
    base = site_base_url.rstrip("/")
    site_url = f"{base}/threat-intel/{ym}/{stem}/" if base else f"/threat-intel/{ym}/{stem}/"

    return ThreatIntelItem(
        intel_id=f"{ymd}_{short_hash}",
        message_id=raw_msg_id,
        subject=subject,
        sender=sender_norm or expected_sender,
        received_date=received_date,
        received_at=received_at,
        body_md=body_md,
        summary_preview=make_summary_preview(body_md, max_chars=240),
        rel_path=rel_path,
        site_url=site_url,
    )


_DOMAIN_IMAP_HOSTS = {
    "163.com": "imap.163.com",
    "126.com": "imap.126.com",
    "yeah.net": "imap.yeah.net",
    "qq.com": "imap.qq.com",
    "gmail.com": "imap.gmail.com",
    "googlemail.com": "imap.gmail.com",
    "outlook.com": "outlook.office365.com",
    "hotmail.com": "outlook.office365.com",
}


def infer_imap_host(email_user: str, explicit_host: str = "") -> str:
    """Resolve IMAP host from explicit override or email domain (163.com, gmail.com, etc.)."""
    if explicit_host.strip():
        return explicit_host.strip()
    if "@" in email_user:
        domain = email_user.strip().rsplit("@", 1)[-1].lower()
        if domain in _DOMAIN_IMAP_HOSTS:
            return _DOMAIN_IMAP_HOSTS[domain]
    return "imap.gmail.com"


def _send_netease_imap_id(conn: Any) -> None:
    """Send RFC 2971 IMAP ID required by 163.com/126.com/yeah.net before SELECT INBOX."""
    if "ID" not in imaplib.Commands:
        imaplib.Commands["ID"] = ("AUTH", "SELECTED")
    id_args = '("name" "ai-papers-daily" "version" "1.0.0" "vendor" "ai-papers")'
    if hasattr(conn, "xatom"):
        conn.xatom("ID", id_args)
    elif hasattr(conn, "_simple_command"):
        conn._simple_command("ID", id_args)


def fetch_gmail_threat_intel(
    gmail_user: str,
    gmail_app_password: str,
    sender: str = "zenithdc1114@gmail.com",
    lookback_days: int = 3,
    site_base_url: str = "",
    imap_host: str = "",
    imap_factory: Callable[[str, int], Any] | None = None,
    now: datetime | None = None,
) -> list[ThreatIntelItem]:
    """Fetch recent threat intel emails via IMAP SSL (supports 163.com, Gmail, QQ, etc.)."""
    if not gmail_user.strip() or not gmail_app_password.strip():
        raise ValueError("IMAP_USER and IMAP_PASSWORD are required for IMAP fetch")

    host = infer_imap_host(gmail_user, imap_host)
    ref_now = now or datetime.now(timezone.utc)
    since_dt = ref_now - timedelta(days=max(lookback_days, 1))
    since_str = _format_imap_since(since_dt)

    factory = imap_factory or (lambda h, p: imaplib.IMAP4_SSL(h, p))
    conn = factory(host, 993)
    items: list[ThreatIntelItem] = []
    try:
        conn.login(gmail_user.strip(), gmail_app_password.strip())
        if host.endswith(("163.com", "126.com", "yeah.net")):
            _send_netease_imap_id(conn)

        status, _ = conn.select("INBOX", readonly=True)
        if status != "OK":
            raise RuntimeError(f"Failed to select INBOX on {host}: {status}")

        # Search by sender + date window; fall back to SINCE-only on servers with strict FROM parsing
        msg_nums: list[bytes] = []
        try:
            typ, data = conn.search(None, "FROM", f'"{sender.strip()}"', "SINCE", since_str)
            if typ == "OK" and data and data[0]:
                msg_nums = data[0].split()
        except Exception:
            msg_nums = []

        if not msg_nums:
            try:
                typ, data = conn.search(None, "SINCE", since_str)
                if typ == "OK" and data and data[0]:
                    # Cap fallback scan to the 40 most recent messages in the window
                    msg_nums = data[0].split()[-40:]
            except Exception:
                msg_nums = []

        for num in msg_nums:
            f_typ, msg_data = conn.fetch(num, "(RFC822)")
            if f_typ != "OK" or not msg_data:
                continue
            raw_bytes: bytes | None = None
            for part in msg_data:
                if isinstance(part, tuple) and len(part) >= 2 and isinstance(part[1], (bytes, bytearray)):
                    raw_bytes = bytes(part[1])
                    break
            if not raw_bytes:
                continue
            parsed = parse_email_bytes(
                raw_bytes,
                site_base_url=site_base_url,
                expected_sender=sender,
            )
            if parsed is not None:
                items.append(parsed)
    finally:
        try:
            conn.logout()
        except Exception:
            pass

    items.sort(key=lambda x: (x.received_at, x.intel_id))
    return items


def discover_local_message_ids(threat_intel_dir: Path) -> set[str]:
    """Read already-archived Message-IDs from threat_intel/YYYYMM/*.md frontmatter."""
    ids: set[str] = set()
    if not threat_intel_dir.exists():
        return ids
    for md_file in threat_intel_dir.glob("20*/*.md"):
        try:
            meta, _ = parse_article_frontmatter(md_file.read_text(encoding="utf-8"))
            mid = str(meta.get("message_id") or "").strip()
            if mid:
                ids.add(mid)
        except Exception:
            continue
    return ids


def render_threat_intel_markdown(item: ThreatIntelItem) -> str:
    """Render a ThreatIntelItem into Markdown with YAML frontmatter preserving verbatim body."""
    frontmatter = {
        "intel_id": item.intel_id,
        "message_id": item.message_id,
        "title": item.subject,
        "date": item.received_date,
        "received_at": item.received_at,
        "sender": item.sender,
        "summary_preview": item.summary_preview,
    }
    fm_yaml = yaml.safe_dump(frontmatter, allow_unicode=True, sort_keys=False).strip()
    body = item.body_md.strip() or "（邮件正文为空）"
    return (
        f"---\n{fm_yaml}\n---\n\n"
        f"# {item.subject}\n\n"
        f"> 📅 **接收时间**：{item.received_at} · ✉️ **来源**：`{item.sender}`\n\n"
        f"---\n\n"
        f"{body}\n"
    )


def build_threat_intel_card_json(
    item: ThreatIntelItem,
    site_base_url: str,
) -> dict[str, Any]:
    """Build a dedicated orange Feishu interactive card for a daily threat intel email."""
    # Preserve original text & clickable links up to ~2200 chars directly in the card
    card_excerpt = item.body_md.strip()
    if len(card_excerpt) > 2200:
        card_excerpt = card_excerpt[:2200].rstrip() + "\n\n…（内容较长，点击下方按钮阅读完整原文）"

    hub_url = f"{site_base_url.rstrip('/')}/threat-intel/" if site_base_url else item.site_url

    return {
        "schema": "2.0",
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "orange",
            "title": {
                "tag": "plain_text",
                "content": f"🛡️ 每日威胁情报 · {item.received_date}",
            },
        },
        "body": {
            "elements": [
                {
                    "tag": "markdown",
                    "content": (
                        f"**{item.subject}**\n"
                        f"来源：`{item.sender}` · 接收时间：{item.received_at}"
                    ),
                },
                {"tag": "hr"},
                {
                    "tag": "markdown",
                    "content": card_excerpt or "（邮件正文为空）",
                },
                {"tag": "hr"},
                {
                    "tag": "column_set",
                    "flex_mode": "none",
                    "columns": [
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "🛡️ 阅读完整情报"},
                                    "type": "primary",
                                    "size": "small",
                                    "behaviors": [
                                        {
                                            "type": "open_url",
                                            "default_url": item.site_url,
                                        }
                                    ],
                                }
                            ],
                        },
                        {
                            "tag": "column",
                            "width": "auto",
                            "elements": [
                                {
                                    "tag": "button",
                                    "text": {"tag": "plain_text", "content": "📚 威胁情报专栏"},
                                    "type": "default",
                                    "size": "small",
                                    "behaviors": [
                                        {
                                            "type": "open_url",
                                            "default_url": hub_url,
                                        }
                                    ],
                                }
                            ],
                        },
                    ],
                },
            ]
        },
    }
