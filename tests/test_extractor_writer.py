from __future__ import annotations

from types import SimpleNamespace
import pymupdf
import httpx

from pipeline.extractor import extract_paper_content
from pipeline.models import CandidatePaper, ExtractedPaper, FigureItem
from pipeline.writer import parse_article_frontmatter, write_paper_analysis


SAMPLE_ARXIV_HTML = """<!doctype html>
<html>
<body>
<article class="ltx_document">
  <div class="ltx_authors">
    <span class="ltx_contact ltx_role_affiliation">Toyota Research Institute, Stanford University</span>
  </div>
  <section class="ltx_section">
    <h2>1. Introduction</h2>
    <p>Late-bound robotic manipulation requires retrieving relevant past events after an instruction arrives.</p>
    <section class="ltx_subsection">
      <h3>1.1 Subproblem</h3>
      <p>UNIQUE_SUBSECTION_SENTENCE_ONCE.</p>
    </section>
    <figure class="ltx_figure">
      <img src="fig1.png" alt="overview" />
      <figcaption>Figure 1: Shared history branching into three late-bound instructions.</figcaption>
    </figure>
    <figure class="ltx_figure">
      <img src="assets/fig2.jpg" alt="tasks" />
      <figcaption>Figure 2: Seven benchmark tasks.</figcaption>
    </figure>
    <figure class="ltx_figure"><img src="fig3.png" /><figcaption>Figure 3: Method.</figcaption></figure>
    <figure class="ltx_figure"><img src="fig4.png" /><figcaption>Figure 4: Results.</figcaption></figure>
    <figure class="ltx_figure"><img src="fig5.png" /><figcaption>Figure 5: Extra figure beyond cap.</figcaption></figure>
  </section>
</article>
</body>
</html>
"""


def _make_sample_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "MOSAIC PDF Fallback Full Text\nMethod: Retrieve top-K history blocks.")
    data = doc.tobytes()
    doc.close()
    return data


def test_extract_paper_content_html_primary() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "/html/2612.27226" in str(request.url):
            return httpx.Response(200, text=SAMPLE_ARXIV_HTML)
        return httpx.Response(404)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    extracted = extract_paper_content("2612.27226v1", client=http)
    assert extracted.source_format == "html"
    assert "Late-bound robotic manipulation" in extracted.full_text
    assert extracted.full_text.count("UNIQUE_SUBSECTION_SENTENCE_ONCE") == 1
    assert "Toyota Research Institute" in extracted.affiliations
    assert len(extracted.figures) == 4
    assert extracted.figures[0].url == "https://arxiv.org/html/2612.27226/fig1.png"
    assert extracted.figures[1].url == "https://arxiv.org/html/2612.27226/assets/fig2.jpg"


def test_extract_paper_content_handles_versioned_img_and_svg_object_urls() -> None:
    html = """<!doctype html>
<html>
<body>
<article class="ltx_document">
  <section class="ltx_section">
    <h2>1. Method</h2>
    <p>Detailed methodology section with sufficient text for HTML extraction validation.</p>
    <figure class="ltx_figure">
      <img src="2612.35479v2/figures/arch.png" />
      <figcaption>Figure 1: Versioned PNG path.</figcaption>
    </figure>
    <figure class="ltx_figure">
      <object data="2612.35479v2/rthree-framework.svg" type="image/svg+xml"></object>
      <figcaption>Figure 2: Native SVG object figure.</figcaption>
    </figure>
  </section>
</article>
</body>
</html>
"""

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://arxiv.org/html/2612.35479":
            return httpx.Response(200, text=html)
        return httpx.Response(404)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    extracted = extract_paper_content("2612.35479", client=http)
    assert [f.url for f in extracted.figures] == [
        "https://arxiv.org/html/2612.35479v2/figures/arch.png",
        "https://arxiv.org/html/2612.35479v2/rthree-framework.svg",
    ]


def test_extract_paper_content_pdf_fallback() -> None:
    pdf_bytes = _make_sample_pdf_bytes()

    def handler(request: httpx.Request) -> httpx.Response:
        if "/html/" in str(request.url):
            return httpx.Response(404)
        if "/pdf/2612.27226.pdf" in str(request.url):
            return httpx.Response(200, content=pdf_bytes)
        return httpx.Response(404)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    extracted = extract_paper_content("2612.27226", client=http)
    assert extracted.source_format == "pdf"
    assert "MOSAIC PDF Fallback Full Text" in extracted.full_text
    assert extracted.figures == []


class _FakeWriterLLM:
    def __init__(self, body: str) -> None:
        self._body = body
        self.chat = SimpleNamespace(
            completions=SimpleNamespace(create=self._create)
        )

    def _create(self, **kwargs):
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=self._body))]
        )


def test_write_paper_analysis_generates_frontmatter_and_metadata() -> None:
    sample_md = """```markdown
# MOSAIC：指令迟到之后，机器人该怎样回忆？

> **核心摘要**：MOSAIC 通过共享历史与迟到指令把记忆检索从执行中拆解出来，ReWAM 取得 64.9% 成功率。

## 论文信息

- **标题**：MOSAIC: Benchmarking Late-Bound Robotic Manipulation
- **方向**：多模态与 VLM

## 一、核心问题

当指令在观看历史后才到达时，压缩摘要会丢失细节。
```"""
    paper = CandidatePaper(
        arxiv_id="2612.27226",
        title="MOSAIC: Benchmarking Late-Bound Robotic Manipulation",
        authors=["Tingyi Yang", "Yue Wang"],
        abstract="We propose MOSAIC and ReWAM.",
        primary_topic="多模态与 VLM",
        reason_zh="拆解机器人记忆检索与执行",
    )
    extracted = ExtractedPaper(
        arxiv_id="2612.27226",
        source_format="html",
        full_text="Full text of MOSAIC...",
        figures=[FigureItem(url="https://arxiv.org/html/2612.27226/fig1.png", caption="Fig 1")],
        affiliations="Toyota Research Institute",
    )

    md, published = write_paper_analysis(
        paper=paper,
        extracted=extracted,
        published_date="2026-12-20",
        site_base_url="https://papers.example.com",
        llm_client=_FakeWriterLLM(sample_md),
        writer_model="writer-model",
        source_type="manual",
        submitted_by="ou_alice",
    )

    fm, body = parse_article_frontmatter(md)
    assert fm["paper_id"] == "20261220_2612.27226"
    assert fm["arxiv_id"] == "2612.27226"
    assert fm["title_zh"] == "MOSAIC：指令迟到之后，机器人该怎样回忆？"
    assert fm["topic"] == "多模态与 VLM"
    assert fm["source_type"] == "manual"
    assert body.startswith("# MOSAIC：指令迟到之后")
    assert "> **核心摘要**" in body
    assert published.paper_id == "20261220_2612.27226"
    assert published.site_url.startswith("https://papers.example.com/202612/20261220_mosaic_")
    assert published.site_url.endswith("/")
    assert published.submitted_by == "ou_alice"
