from __future__ import annotations

from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
import subprocess
import sys
import yaml

from pipeline.config import Settings
from pipeline.run_threat_intel import run_threat_intel_pipeline
from pipeline.threat_intel import (
    build_threat_intel_card_json,
    discover_local_message_ids,
    fetch_gmail_threat_intel,
    infer_imap_host,
    parse_email_bytes,
    render_threat_intel_markdown,
)
from site_builder.build_mkdocs import build_site_sources


def _make_sample_email(
    *,
    sender: str = "Zenith <zenithdc1114@gmail.com>",
    subject: str = "每日威胁情报 2026-12-30：关键漏洞与攻击动态",
    msg_id: str = "<intel-20261230-001@mail.gmail.com>",
    html_body: str | None = None,
    plain_body: str = "1. CVE-2026-12345 远程代码执行预警\n详情：https://example.com/advisory/12345\n2. 某 AI Agent 框架出现间接提示注入\n参考：https://example.com/blog/agent-vuln",
) -> bytes:
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = "alexqin0924@gmail.com"
    msg["Subject"] = subject
    msg["Date"] = "Wed, 30 Dec 2026 00:30:00 +0000"
    msg["Message-ID"] = msg_id
    msg.set_content(plain_body)
    if html_body is not None:
        msg.add_alternative(html_body, subtype="html")
    return msg.as_bytes()


def test_parse_email_preserves_verbatim_text_and_links() -> None:
    html = """
    <html><body>
      <h2>今日高危漏洞</h2>
      <ul>
        <li><strong>CVE-2026-99999</strong>：MCP Server 权限绕过，见 <a href="https://nvd.nist.gov/vuln/detail/CVE-2026-99999">NVD 公告</a></li>
        <li>OpenClaw 供应链投毒预警：https://security.example.org/alert-1</li>
      </ul>
    </body></html>
    """
    raw = _make_sample_email(html_body=html)
    item = parse_email_bytes(
        raw,
        site_base_url="https://ai-papers-daily.pages.dev",
        expected_sender="zenithdc1114@gmail.com",
    )
    assert item is not None
    assert item.received_date == "2026-12-30"
    assert item.sender == "zenithdc1114@gmail.com"
    assert "[NVD 公告](https://nvd.nist.gov/vuln/detail/CVE-2026-99999)" in item.body_md
    assert "[https://security.example.org/alert-1](https://security.example.org/alert-1)" in item.body_md
    assert item.site_url.startswith("https://ai-papers-daily.pages.dev/threat-intel/202612/")
    assert item.site_url.endswith("/")

    # Non-matching sender must be filtered out
    other = _make_sample_email(sender="other@example.com")
    assert parse_email_bytes(other, expected_sender="zenithdc1114@gmail.com") is None


def test_fetch_gmail_imap_and_idempotent_pipeline_and_mkdocs(tmp_path: Path) -> None:
    raw1 = _make_sample_email(msg_id="<m1@gmail.com>")
    raw2 = _make_sample_email(
        sender="spammer@example.com",
        subject="Unrelated email",
        msg_id="<m2@gmail.com>",
    )

    class _FakeIMAP:
        def __init__(self, host: str, port: int) -> None:
            self.host = host
            self.port = port
            self.logged_in = False

        def login(self, user: str, pwd: str):
            assert user == "alexqin0924@gmail.com"
            assert pwd == "app-pass-1234"
            self.logged_in = True
            return "OK", [b"Logged in"]

        def select(self, mailbox: str, readonly: bool = True):
            assert mailbox == "INBOX"
            return "OK", [b"2"]

        def search(self, charset, *criteria):
            assert 'FROM' in criteria and '"zenithdc1114@gmail.com"' in criteria
            return "OK", [b"1 2"]

        def fetch(self, num: bytes, parts: str):
            if num == b"1":
                return "OK", [(b"1 (RFC822 {100})", raw1)]
            return "OK", [(b"2 (RFC822 {100})", raw2)]

        def logout(self):
            return "BYE", [b""]

    fetched = fetch_gmail_threat_intel(
        gmail_user="alexqin0924@gmail.com",
        gmail_app_password="app-pass-1234",
        sender="zenithdc1114@gmail.com",
        lookback_days=3,
        site_base_url="https://ai-papers-daily.pages.dev",
        imap_factory=lambda h, p: _FakeIMAP(h, p),
        now=datetime(2026, 12, 30, 1, 0, tzinfo=timezone.utc),
    )
    assert len(fetched) == 1
    assert fetched[0].message_id == "<m1@gmail.com>"

    # Run full pipeline -> writes verbatim MD & sends ONLY Feishu orange card
    intel_dir = tmp_path / "threat_intel"
    sent_cards: list[dict] = []
    settings = Settings(
        site_base_url="https://ai-papers-daily.pages.dev",
        threat_intel_dir=intel_dir,
        threat_intel_sender="zenithdc1114@gmail.com",
    )

    published1 = run_threat_intel_pipeline(
        settings=settings,
        fetch_fn=lambda: fetched,
        send_card_fn=lambda card: (sent_cards.append(card), "om_1")[1],
    )
    assert len(published1) == 1
    assert len(sent_cards) == 1
    assert sent_cards[0]["header"]["template"] == "orange"
    assert "🛡️ 每日威胁情报" in sent_cards[0]["header"]["title"]["content"]
    assert "https://example.com/advisory/12345" in str(sent_cards[0])

    # Second run must deduplicate by Message-ID (0 new files, 0 duplicate pushes)
    assert "<m1@gmail.com>" in discover_local_message_ids(intel_dir)
    published2 = run_threat_intel_pipeline(
        settings=settings,
        fetch_fn=lambda: fetched,
        send_card_fn=lambda card: (sent_cards.append(card), "om_2")[1],
    )
    assert published2 == []
    assert len(sent_cards) == 1

    # Verify MkDocs site builder builds the new 🛡️ 每日威胁情报 tab cleanly with --strict
    docs_dir = tmp_path / "docs"
    mkdocs_yml = tmp_path / "mkdocs.yml"
    site_dir = tmp_path / "site"
    stats = build_site_sources(
        papers_dir=tmp_path / "papers",
        threat_intel_dir=intel_dir,
        intel_dir=tmp_path / "intel",
        docs_dir=docs_dir,
        mkdocs_yml_path=mkdocs_yml,
        site_name="AI Papers Daily",
        site_url="https://ai-papers-daily.pages.dev",
    )
    assert stats["total_threat_intel"] == 1
    cfg = yaml.safe_load(mkdocs_yml.read_text(encoding="utf-8"))
    assert any("🛡️ 每日威胁情报" in item for item in cfg["nav"])
    assert (docs_dir / "threat-intel" / "index.md").exists()
    assert (docs_dir / "threat-intel" / "months" / "2026-12.md").exists()

    proc = subprocess.run(
        [sys.executable, "-m", "mkdocs", "build", "--strict", "-f", str(mkdocs_yml), "-d", str(site_dir)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"mkdocs build failed:\n{proc.stdout}\n{proc.stderr}"
    assert (site_dir / "threat-intel" / "index.html").exists()


def test_163_imap_host_inference_and_rfc2971_id_handshake() -> None:
    assert infer_imap_host("agentsafety_hit@163.com") == "imap.163.com"
    assert infer_imap_host("alexqin0924@gmail.com") == "imap.gmail.com"
    assert infer_imap_host("user@custom.org", explicit_host="imap.custom.org") == "imap.custom.org"

    raw = _make_sample_email(msg_id="<m163@gmail.com>")
    events: list[str] = []

    class _Fake163IMAP:
        def __init__(self, host: str, port: int) -> None:
            assert host == "imap.163.com"
            assert port == 993

        def login(self, user: str, pwd: str):
            events.append("login")
            return "OK", [b"ok"]

        def xatom(self, cmd: str, *args):
            events.append(f"xatom:{cmd}")
            return "OK", [b"ok"]

        def select(self, mailbox: str, readonly: bool = True):
            assert "xatom:ID" in events, "163.com requires IMAP ID before SELECT"
            events.append("select")
            return "OK", [b"1"]

        def search(self, charset, *criteria):
            return "OK", [b"1"]

        def fetch(self, num: bytes, parts: str):
            return "OK", [(b"1 (RFC822 {100})", raw)]

        def logout(self):
            return "BYE", [b""]

    items = fetch_gmail_threat_intel(
        gmail_user="agentsafety_hit@163.com",
        gmail_app_password="163-auth-code",
        sender="zenithdc1114@gmail.com",
        imap_factory=lambda h, p: _Fake163IMAP(h, p),
    )
    assert len(items) == 1
    assert events[:3] == ["login", "xatom:ID", "select"]
