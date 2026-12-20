# AI Papers Daily Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the end-to-end daily AI paper curation, deep Chinese analysis, static site publishing, and Feishu group push + user-level read-tracking system with human/auto interest and paper APIs.

**Architecture:** Offline Python pipeline (`pipeline/` + `site_builder/`) runs in GitHub Actions to fetch arXiv & HuggingFace Daily Papers, rank Top 25 candidates and Top 10 selections, extract arXiv HTML/PDF full text, generate Chinese deep-analysis Markdown, build an MkDocs Material static site for Cloudflare Pages, and push Feishu Card JSON 2.0 messages. Online Cloudflare Worker (`worker/`, TypeScript + Hono + D1) owns runtime state (`interests`, `candidates`, `papers`, `users`, `read_events`, `sync_state`, `processed_events`), exposes Bearer-protected REST APIs, handles frictionless Feishu OAuth redirect tracking (`/r/:paper_id`), processes Feishu card/bot callbacks, pushes weekly leaderboards, and syncs 3 Feishu Bitable tables.

**Tech Stack:** Python 3.11+ (`uv`, `httpx`, `beautifulsoup4`, `pymupdf`, `openai`, `pyyaml`, `mkdocs-material`, `pytest`), TypeScript (`hono`, `wrangler`, `vitest`, Node 22 `node:sqlite` D1 test harness), Cloudflare Workers & D1, Cloudflare Pages, GitHub Actions, Feishu Open Platform APIs.

**Spec:** [docs/superpowers/specs/2026-12-20-ai-papers-system-design.md](../specs/2026-12-20-ai-papers-system-design.md)

## Global Constraints

- Canonical `arxiv_id` strips URL prefixes, `.pdf` suffixes, and version suffixes (`v\d+`), e.g. `2612.27226`.
- `paper_id` format is `YYYYMMDD_<arxiv_id>` (matching `published_date` without hyphens).
- Static site article path is `papers/YYYYMM/YYYYMMDD_<short_slug>_<arxiv_id>.md` and URL is `${SITE_BASE_URL}/${YYYYMM}/${stem}/` (with trailing slash for MkDocs `use_directory_urls: true`).
- All `/api/*` endpoints require `Authorization: Bearer <API_TOKEN>`; `/r/:paper_id` and `/oauth/callback` are public; `/feishu/*` verify Feishu request signature/token.
- LLM calls use OpenAI-compatible SDK with separate `FAST_MODEL` and `WRITER_MODEL` env vars.
- Reading a paper via `/r/:paper_id` must never be blocked by OAuth errors or Bitable sync failures.
- Search index must be trimmed below Cloudflare Pages' 25 MiB per-file limit (`site_builder/trim_search_index.py`).

## Review Focus

- **Versioned/URL arXiv inputs** (`https://arxiv.org/pdf/2612.27226v2.pdf`, `arXiv:2612.27226v1`): Both Python and TypeScript normalizers must yield `2612.27226` identically so dedup and `paper_id` never split (pinned in Tasks 1 & 3).
- **Feishu OAuth denial or token exchange failure on `/oauth/callback`**: Must record an anonymous open event and still 302 redirect to `paper.site_url` instead of returning 500 (pinned in Task 4).
- **Duplicate Feishu `im.message.receive_v1` webhook retries**: Must deduplicate by `header.event_id` in `processed_events` so `/add` triggers `workflow_dispatch` at most once (pinned in Task 5).
- **Malformed LLM ranking JSON or single-paper writer failure**: Coarse ranking falls back to heuristic score on JSON error; single-paper deep analysis failure promotes candidate #11+ so daily output still reaches 10 papers (pinned in Tasks 6 & 8).
- **Bitable bidirectional interest conflict & new rows without `id`**: Newer `updated_at` wins deterministically; new Bitable rows lacking `id` receive a generated slug written back to Bitable and `sync_state` without duplicating on subsequent syncs (pinned in Task 5).

---

### Task 1: Project Scaffolding, Preset Interests & Shared Conventions

**Files:**
- Create: `.gitignore`
- Create: `pyproject.toml`
- Create: `config/interests.yaml`
- Create: `pipeline/__init__.py`
- Create: `pipeline/models.py`
- Create: `pipeline/config.py`
- Test: `tests/test_config_models.py`

**Interfaces:**
- Consumes: none
- Produces:
  - `pipeline.models.normalize_arxiv_id(raw: str) -> str`
  - `pipeline.models.make_paper_id(published_date: str, arxiv_id: str) -> str`
  - `pipeline.models.make_article_stem(published_date: str, title: str, arxiv_id: str) -> str`
  - `pipeline.models.build_site_url(site_base_url: str, published_date: str, stem: str) -> str`
  - `pipeline.models.Interest`, `CandidatePaper`, `PublishedPaper`, `ExtractedPaper` (dataclasses with `.to_dict()` / `.from_dict()`)
  - `pipeline.config.Settings.from_env() -> Settings`
  - `pipeline.config.load_preset_interests(path: Path) -> list[Interest]`

- [ ] **Step 1: Write the failing test in `tests/test_config_models.py`**

```python
from pathlib import Path
import pytest
from pipeline.config import Settings, load_preset_interests
from pipeline.models import (
    build_site_url,
    make_article_stem,
    make_paper_id,
    normalize_arxiv_id,
)

@pytest.mark.parametrize(
    "raw,expected",
    [
        ("2612.27226", "2612.27226"),
        ("2612.27226v2", "2612.27226"),
        ("arXiv:2612.27226v1", "2612.27226"),
        ("https://arxiv.org/abs/2612.27226v3", "2612.27226"),
        ("https://arxiv.org/pdf/2612.27226v2.pdf", "2612.27226"),
        ("https://arxiv.org/html/2612.27226v1/", "2612.27226"),
    ],
)
def test_normalize_arxiv_id(raw: str, expected: str) -> None:
    assert normalize_arxiv_id(raw) == expected

def test_normalize_arxiv_id_rejects_invalid() -> None:
    with pytest.raises(ValueError):
        normalize_arxiv_id("https://example.com/not-arxiv")

def test_paper_id_and_site_url() -> None:
    assert make_paper_id("2026-12-20", "2612.27226v1") == "20261220_2612.27226"
    stem = make_article_stem("2026-12-20", "MOSAIC: Benchmarking Late-Bound Robots", "2612.27226")
    assert stem == "20261220_mosaic_benchmarking_late_bound_2612.27226"
    assert (
        build_site_url("https://papers.example.com/", "2026-12-20", stem)
        == "https://papers.example.com/202612/20261220_mosaic_benchmarking_late_bound_2612.27226/"
    )

def test_load_preset_interests() -> None:
    interests = load_preset_interests(Path("config/interests.yaml"))
    assert len(interests) == 7
    assert all(i.status == "active" and i.source == "preset" for i in interests)

def test_settings_from_env_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("WORKER_BASE_URL", "https://w.example.workers.dev/")
    monkeypatch.setenv("WORKER_API_TOKEN", "tok-123")
    monkeypatch.setenv("SITE_BASE_URL", "https://papers.pages.dev/")
    cfg = Settings.from_env()
    assert cfg.daily_top_n == 10
    assert cfg.candidate_pool_size == 25
    assert cfg.selection_mode == "auto"
    assert cfg.worker_base_url == "https://w.example.workers.dev"
```

- [ ] **Step 2: Create `pyproject.toml`, `.gitignore`, and install Python dev dependencies via `uv`**

Configure `pyproject.toml` with Python `>=3.11`, dependencies (`httpx`, `beautifulsoup4`, `pymupdf`, `openai`, `pyyaml`, `mkdocs-material`, `mkdocs-minify-plugin`, `pymdown-extensions`), and dev dependency `pytest`. Run `uv sync` and verify test fails with `ModuleNotFoundError`.

Run: `uv run pytest tests/test_config_models.py -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'pipeline'`)

- [ ] **Step 3: Implement `config/interests.yaml`, `pipeline/models.py`, and `pipeline/config.py`**

- Populate `config/interests.yaml` with the 7 preset interests from Spec §5.1 (`llm-architecture`, `agent-tools`, `rl-reasoning`, `multimodal-vlm`, `rag-memory`, `coding-agent`, `eval-safety`), each having `id`, `name`, `categories`, `keywords`, `weight`, `status: active`, `source: preset`.
- Implement `normalize_arxiv_id`, `make_paper_id`, `make_article_stem` (lowercase ASCII slug of first 4 alphanumeric title words), `build_site_url`, and dataclasses in `pipeline/models.py`.
- Implement `Settings` (`openai_api_key`, `openai_base_url`, `fast_model`, `writer_model`, `worker_base_url`, `worker_api_token`, `site_base_url`, `feishu_app_id`, `feishu_app_secret`, `feishu_chat_id`, `daily_top_n=10`, `candidate_pool_size=25`, `selection_mode="auto"`, `auto_activate_interests=False`) and `load_preset_interests` in `pipeline/config.py`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_config_models.py -v`
Expected: PASS (all tests green)

- [ ] **Step 5: Commit**

```bash
git add .gitignore pyproject.toml config/interests.yaml pipeline/__init__.py pipeline/models.py pipeline/config.py tests/test_config_models.py
git commit -m "feat: scaffold Python pipeline models, config, and preset interests"
```

---

### Task 2: Cloudflare Worker Foundation, D1 Schema & Auth Middleware

**Files:**
- Create: `worker/package.json`
- Create: `worker/tsconfig.json`
- Create: `worker/wrangler.toml`
- Create: `worker/vitest.config.ts`
- Create: `worker/migrations/0001_init.sql`
- Create: `worker/src/types.ts`
- Create: `worker/src/auth.ts`
- Create: `worker/src/index.ts`
- Create: `worker/test/helpers/d1.ts`
- Test: `worker/test/auth.test.ts`

**Interfaces:**
- Consumes: Spec §3 (7 D1 tables), §8.2 (Worker secrets)
- Produces:
  - `Env` interface in `worker/src/types.ts` (D1 binding `DB`, all secrets from Spec §8.2)
  - `requireBearerAuth` Hono middleware in `worker/src/auth.ts`
  - `signValue(payload: string, secret: string): Promise<string>` and `verifySignedValue(token: string, secret: string): Promise<string | null>` (HMAC-SHA256 using Web Crypto `crypto.subtle`)
  - `verifyFeishuSignature(headers: Headers, rawBody: string, encryptKey?: string, verificationToken?: string): Promise<boolean>`
  - `normalizeArxivId(raw: string): string` in `worker/src/types.ts`
  - `createTestD1(): D1Database` in `worker/test/helpers/d1.ts` (wraps Node 22 `node:sqlite` `DatabaseSync` and runs `0001_init.sql`)
  - `createApp(): Hono<{ Bindings: Env }>` in `worker/src/index.ts`

- [ ] **Step 1: Scaffold `worker/package.json`, `worker/tsconfig.json`, `worker/wrangler.toml`, `worker/vitest.config.ts` and install deps**

Include `hono` in dependencies; `typescript`, `vitest`, `@cloudflare/workers-types`, `wrangler` in devDependencies. Configure `wrangler.toml` with D1 binding `DB` and cron triggers `["0 14 * * *", "0 10 * * 5"]` (Spec §7.4–7.5). Run `npm install` in `worker/`.

- [ ] **Step 2: Write the failing test in `worker/test/auth.test.ts`**

Test:
- `signValue` / `verifySignedValue` round-trip succeeds, tampered signature returns `null`, expired timestamp payload returns `null`.
- `requireBearerAuth` returns `401` on missing/wrong token and `200` on exact `Bearer <API_TOKEN>`.
- `verifyFeishuSignature` accepts valid SHA-256 `X-Lark-Signature` (`timestamp + nonce + encryptKey + body`) and rejects forged signatures; falls back to JSON `token === verificationToken` when `encryptKey` is unset.
- `createTestD1()` creates all 7 tables (`interests`, `candidates`, `papers`, `users`, `read_events`, `sync_state`, `processed_events`) cleanly.

- [ ] **Step 3: Run test to verify it fails**

Run: `cd worker && npm test -- test/auth.test.ts`
Expected: FAIL (missing modules)

- [ ] **Step 4: Implement `0001_init.sql`, `types.ts`, `auth.ts`, `index.ts`, and `test/helpers/d1.ts`**

- Copy the exact 7-table D1 SQL schema and indexes from Spec §3 into `worker/migrations/0001_init.sql`.
- Implement Web Crypto HMAC-SHA256 signing/verification, Feishu signature check, `requireBearerAuth`, and `GET /health` in `index.ts`.
- Implement `createTestD1()` supporting `.prepare(sql).bind(...params).first()/.all()/.run()` and `.batch()`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd worker && npm test -- test/auth.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add worker/
git commit -m "feat(worker): initialize Hono app, D1 schema, auth middleware, and test harness"
```

---

### Task 3: Worker REST APIs — Interests, Candidates, Papers & On-Demand Submit

**Files:**
- Create: `worker/src/services/github_dispatch.ts`
- Create: `worker/src/routes/interests.ts`
- Create: `worker/src/routes/candidates.ts`
- Create: `worker/src/routes/papers.ts`
- Modify: `worker/src/index.ts`
- Test: `worker/test/api_routes.test.ts`

**Interfaces:**
- Consumes: `Env`, `requireBearerAuth`, `normalizeArxivId`, `createApp` (Task 2)
- Produces:
  - `triggerGithubWorkflow(env: Env, workflowFile: string, inputs: Record<string, string>, fetchImpl?: typeof fetch): Promise<void>`
  - `submitPaperRequest(db: D1Database, env: Env, payload: { arxiv_url_or_id: string; topic?: string; submitted_by?: string; push_feishu?: boolean }, fetchImpl?: typeof fetch): Promise<{ accepted: boolean; arxiv_id: string; status: "queued" | "already_published"; paper_id?: string }>`
  - Mounted routes under `/api/interests`, `/api/candidates`, `/api/papers`

- [ ] **Step 1: Write the failing test in `worker/test/api_routes.test.ts`**

Test assertions:
- `POST /api/interests` creates manual/auto interest (auto-generating slug `id` when omitted), `GET /api/interests?status=active` filters accurately, `PATCH /api/interests/:id` toggles `suggested -> active` and updates `weight`/`updated_at`, `DELETE /api/interests/:id` removes it.
- `POST /api/candidates/ingest` upserts Top 25 candidates idempotently; `GET /api/candidates?date=2026-12-20` returns descending `score`; `POST /api/candidates/select` marks `select_arxiv_ids` as `selected` and `reject_arxiv_ids` as `rejected` with `selected_by`, and triggers `daily-papers.yml` with `{ date, from_candidates: "true" }` when `trigger_now: true`.
- `POST /api/papers/ingest` inserts papers; `GET /api/papers?date=2026-12-20` returns live `open_users`, `finish_users`, `upvotes` counts joined from `read_events`.
- `POST /api/papers/submit` with `https://arxiv.org/pdf/2612.27226v2.pdf` normalizes to `2612.27226`, invokes mocked GitHub `workflow_dispatch` on `submit-paper.yml`, and returns `{ accepted: true, arxiv_id: "2612.27226", status: "queued" }`; submitting an already-published `arxiv_id` returns `{ accepted: false, status: "already_published" }` without calling GitHub.
- Missing Bearer token on any `/api/*` returns `401`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd worker && npm test -- test/api_routes.test.ts`
Expected: FAIL (404 on routes)

- [ ] **Step 3: Implement `github_dispatch.ts`, `routes/interests.ts`, `routes/candidates.ts`, `routes/papers.ts` and mount in `index.ts`**

- Apply `requireBearerAuth` to `/api/*`.
- Validate required fields and return clean `400` JSON errors on invalid `arxiv_url_or_id` or missing fields.
- Accept an optional injectable `fetchImpl` in `createApp({ fetchImpl })` for clean deterministic mocking in tests.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd worker && npm test -- test/api_routes.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add worker/src/ worker/test/api_routes.test.ts
git commit -m "feat(worker): add REST APIs for interests, candidates, papers, and on-demand submit"
```

---

### Task 4: Worker Tracking Redirect (`/r/:paper_id`), Feishu OAuth & Stats/Leaderboard

**Files:**
- Create: `worker/src/services/feishu_api.ts`
- Create: `worker/src/services/leaderboard.ts`
- Create: `worker/src/routes/redirect.ts`
- Create: `worker/src/routes/stats.ts`
- Modify: `worker/src/index.ts`
- Test: `worker/test/redirect_stats.test.ts`

**Interfaces:**
- Consumes: `Env`, `signValue`, `verifySignedValue`, `requireBearerAuth`, `createApp` (Tasks 2–3)
- Produces:
  - `FeishuClient` in `worker/src/services/feishu_api.ts`: `getTenantAccessToken()`, `exchangeOAuthCode(code)`, `getUserInfo(userAccessToken)`, `sendCardMessage(chatId, cardJson)`, `replyTextOrCard(messageId, content, msgType)`
  - `getLeaderboard(db: D1Database, period: "week" | "month" | "all"): Promise<LeaderboardData>`
  - `buildWeeklyLeaderboardCard(data: LeaderboardData, suggestedInterests: InterestRow[], siteBaseUrl: string): Record<string, unknown>`
  - Mounted routes: `GET /r/:paper_id`, `GET /oauth/callback`, `GET /api/stats/leaderboard`, `GET /api/stats/user/:open_id`

- [ ] **Step 1: Write the failing test in `worker/test/redirect_stats.test.ts`**

Test assertions:
- `GET /r/20261220_2612.27226` with valid signed `fs_uid` cookie returns `302` to `paper.site_url` and upserts `read_events(event_type='open')`; repeating increments `hit_count` to `2` without creating a second row.
- `GET /r/20261220_2612.27226` with Feishu `User-Agent: Mozilla/5.0 Lark/7.0` and no cookie redirects `302` to `https://open.feishu.cn/open-apis/authen/v1/authorize?...` with signed `state`.
- `GET /oauth/callback?code=ok&state=<valid>` exchanges code via mocked Feishu API, upserts `users` + `read_events`, sets `Set-Cookie: fs_uid=...; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`, and redirects `302` to `paper.site_url`.
- `GET /oauth/callback?error=access_denied&state=<valid>` (or failed token exchange) records `open_id='anonymous'` and STILL redirects `302` to `paper.site_url` (Review Focus #2).
- `GET /r/20261220_2612.27226?src=wechat` with non-Feishu UA records `open_id='anonymous', source='wechat'` and redirects `302` to `paper.site_url`.
- `GET /r/20261220_2612.99999` for unknown paper falls back `302` to `https://arxiv.org/abs/2612.99999`; malformed `paper_id` returns `404`.
- `GET /api/stats/leaderboard?period=week` ranks users by `finish_papers * 2 + open_papers` descending and excludes `'anonymous'` from user leaderboard while including total reads on `hot_papers`.
- `GET /api/stats/user/:open_id` returns user's read counts, favorite topic, and recent papers.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd worker && npm test -- test/redirect_stats.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `feishu_api.ts`, `leaderboard.ts`, `routes/redirect.ts`, `routes/stats.ts` and mount in `index.ts`**

Use `c.executionCtx?.waitUntil(...)` with safe fallback (`await`) when running outside Cloudflare runtime (in Vitest).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd worker && npm test -- test/redirect_stats.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add worker/src/ worker/test/redirect_stats.test.ts
git commit -m "feat(worker): implement frictionless OAuth redirect tracking and leaderboard stats"
```

---

### Task 5: Worker Feishu Card Callbacks, Bot Commands & Bitable 3-Table Sync

**Files:**
- Create: `worker/src/services/card_builder.ts`
- Create: `worker/src/services/bitable_sync.ts`
- Create: `worker/src/routes/feishu_card.ts`
- Create: `worker/src/routes/feishu_event.ts`
- Modify: `worker/src/index.ts`
- Test: `worker/test/feishu_bitable.test.ts`

**Interfaces:**
- Consumes: `FeishuClient`, `getLeaderboard`, `buildWeeklyLeaderboardCard`, `submitPaperRequest`, `verifyFeishuSignature` (Tasks 2–4)
- Produces:
  - `buildDailyCard(batchDate: string, papers: PaperWithStats[], workerBaseUrl: string, siteBaseUrl: string): Record<string, unknown>`
  - `buildSinglePaperCard(paper: PaperWithStats, workerBaseUrl: string, siteBaseUrl: string): Record<string, unknown>`
  - `syncBitableAll(db: D1Database, env: Env, feishu: FeishuClient): Promise<{ papers: SyncCounts; users: SyncCounts; interests: SyncCounts }>`
  - Mounted routes: `POST /feishu/card`, `POST /feishu/event`, `POST /api/sync/bitable`, plus Cloudflare `scheduled()` cron handler

- [ ] **Step 1: Write the failing test in `worker/test/feishu_bitable.test.ts`**

Test assertions:
- `POST /feishu/card` handles `url_verification` challenge; `toggle_finish` inserts then deletes `(paper_id, open_id, 'finish')` and returns refreshed Card JSON 2.0 with updated count; `approve_interest` flips `suggested -> active`.
- `POST /feishu/event` handles `/add https://arxiv.org/abs/2612.27226v1`, `/topics`, `/topic add Embodied AI | robotics,manipulation | cs.RO`, `/rank`, `/me`.
- Sending the exact same `header.event_id` twice to `POST /feishu/event` executes `/add` only once (Review Focus #3).
- `syncBitableAll` upserts `每日论文库` and `成员阅读榜` using `sync_state` (second run updates existing `bitable_record_id`, zero duplicate creates).
- Bidirectional `关注方向配置` sync: a newer `updated_at` in Bitable updates D1; a newer `updated_at` in D1 updates Bitable; a new row added in Bitable without `id` generates a deterministic slug, inserts into D1, writes `id` back to Bitable, and records `sync_state` so the next run does not duplicate (Review Focus #5).
- Bitable `429` response retries with backoff and succeeds on retry.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd worker && npm test -- test/feishu_bitable.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `card_builder.ts`, `bitable_sync.ts`, `feishu_card.ts`, `feishu_event.ts`, and wire `scheduled()` in `index.ts`**

- In `index.ts`, export default `{ fetch: app.fetch, scheduled }` dispatching `"0 14 * * *"` to `syncBitableAll` and `"0 10 * * 5"` to weekly leaderboard card send.

- [ ] **Step 4: Run entire Worker test suite**

Run: `cd worker && npm test`
Expected: PASS (all test files green)

- [ ] **Step 5: Commit**

```bash
git add worker/src/ worker/test/feishu_bitable.test.ts
git commit -m "feat(worker): add Feishu card/bot handlers, Bitable 3-table sync, and cron triggers"
```

---

### Task 6: Python Worker Client, Multi-Source Fetchers & Two-Stage Ranking

**Files:**
- Create: `pipeline/client_worker.py`
- Create: `pipeline/fetchers/__init__.py`
- Create: `pipeline/fetchers/arxiv.py`
- Create: `pipeline/fetchers/hf_daily.py`
- Create: `pipeline/ranking.py`
- Test: `tests/test_fetchers_ranking.py`

**Interfaces:**
- Consumes: `Interest`, `CandidatePaper`, `PublishedPaper`, `normalize_arxiv_id`, `Settings` (Task 1)
- Produces:
  - `WorkerClient` in `pipeline/client_worker.py`: `get_active_interests(seed_path)`, `get_published_arxiv_ids()`, `ingest_candidates(batch_date, candidates)`, `get_candidates(batch_date)`, `ingest_papers(papers)`, `get_leaderboard(period)`, `create_interest(interest)`
  - `fetch_arxiv_papers(interests: list[Interest], lookback_hours: int = 48, client: httpx.Client | None = None) -> list[CandidatePaper]`
  - `fetch_hf_daily_papers(days: int = 2, client: httpx.Client | None = None) -> dict[str, dict]`
  - `merge_and_dedup(arxiv_papers, hf_map, published_ids) -> list[CandidatePaper]`
  - `coarse_rank_candidates(papers, interests, llm_client, fast_model, top_k=25) -> list[CandidatePaper]`
  - `select_top_papers(candidates, active_topic_count, top_n=10, pinned_ids=None) -> list[CandidatePaper]`

- [ ] **Step 1: Write the failing test in `tests/test_fetchers_ranking.py`**

Test assertions:
- `fetch_arxiv_papers` parses Atom XML response, normalizes `arxiv_id` (stripping `v1`), extracts title/authors/abstract/categories/published date.
- `merge_and_dedup` attaches `hf_upvotes` & GitHub repo URLs from `hf_map`, deduplicates duplicate `arxiv_id`s across interests, and excludes `published_ids`.
- `coarse_rank_candidates` combines heuristic score + mocked `FAST_MODEL` batch JSON scores and returns Top 25 sorted descending; when `FAST_MODEL` returns invalid/non-JSON text, it falls back to heuristic score without raising (Review Focus #4).
- `select_top_papers` honors `pinned_ids` first, then enforces diversity cap (`max_per_topic = 3` when `active_topic_count >= 4`) to pick 10 papers across multiple topics.
- `WorkerClient.get_active_interests` seeds `config/interests.yaml` via `POST /api/interests` when D1 returns `[]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest tests/test_fetchers_ranking.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `client_worker.py`, `fetchers/arxiv.py`, `fetchers/hf_daily.py`, and `ranking.py`**

- Follow Spec §5.1 heuristic formula: `direction_match_score * interest.weight + min(hf_upvotes / 20, 2.0) + (0.5 if has_github_code else 0)`.
- Batch LLM coarse scoring in chunks of 10 with explicit JSON schema prompt.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_fetchers_ranking.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add pipeline/client_worker.py pipeline/fetchers/ pipeline/ranking.py tests/test_fetchers_ranking.py
git commit -m "feat(pipeline): add Worker client, arXiv/HF fetchers, and two-stage ranking"
```

---

### Task 7: Full-Text Paper Extractor (arXiv HTML + PDF Fallback) & Deep Analysis Writer

**Files:**
- Create: `pipeline/extractor.py`
- Create: `pipeline/writer.py`
- Test: `tests/test_extractor_writer.py`

**Interfaces:**
- Consumes: `CandidatePaper`, `ExtractedPaper`, `make_paper_id`, `make_article_stem`, `build_site_url` (Task 1)
- Produces:
  - `extract_paper_content(arxiv_id: str, client: httpx.Client | None = None, max_chars: int = 45000) -> ExtractedPaper`
  - `write_paper_analysis(paper: CandidatePaper, extracted: ExtractedPaper, published_date: str, site_base_url: str, llm_client, writer_model: str, source_type: str = "auto") -> tuple[str, PublishedPaper]` (returns rendered Markdown with YAML frontmatter and `PublishedPaper` metadata)
  - `parse_article_frontmatter(md_text: str) -> tuple[dict, str]`

- [ ] **Step 1: Write the failing test in `tests/test_extractor_writer.py`**

Test assertions:
- `extract_paper_content` parses sample arXiv HTML (`<article>`, `<section>`, `<figure>`), resolves relative image `src` to absolute `https://arxiv.org/html/{arxiv_id}/...`, caps figures at 4, and returns `source_format="html"`.
- When arXiv HTML returns `404`, `extract_paper_content` downloads a minimal valid PDF (created in test via `pymupdf`) and extracts text with `source_format="pdf"`.
- `write_paper_analysis` sends structured prompt to mocked `WRITER_MODEL`, validates required sections (`# `, `> **核心摘要**`, `## 论文信息`), prepends valid YAML frontmatter (`paper_id`, `arxiv_id`, `title_zh`, `topic`, `date`, `source_type`, `summary_short`), and returns consistent `PublishedPaper` with matching `site_url`.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest tests/test_extractor_writer.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `pipeline/extractor.py` and `pipeline/writer.py`**

- Use BeautifulSoup4 (`html.parser`) for arXiv HTML and `fitz` (`pymupdf`) for PDF fallback.
- Enforce retry (up to 2 retries) on transient LLM errors and strip stray outer markdown code fences if the LLM wraps its response.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_extractor_writer.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add pipeline/extractor.py pipeline/writer.py tests/test_extractor_writer.py
git commit -m "feat(pipeline): add arXiv HTML/PDF extractor and deep Chinese analysis writer"
```

---

### Task 8: Feishu Card Sender, Daily Orchestrator, On-Demand Submit & Weekly Interest Discovery

**Files:**
- Create: `pipeline/feishu_card.py`
- Create: `pipeline/run_daily.py`
- Create: `pipeline/run_submit.py`
- Create: `pipeline/discover_interests.py`
- Test: `tests/test_orchestrators.py`

**Interfaces:**
- Consumes: `Settings`, `WorkerClient`, `fetch_arxiv_papers`, `fetch_hf_daily_papers`, `merge_and_dedup`, `coarse_rank_candidates`, `select_top_papers`, `extract_paper_content`, `write_paper_analysis` (Tasks 1, 6, 7)
- Produces:
  - `build_daily_card_json(batch_date, papers, worker_base_url, site_base_url) -> dict`
  - `build_single_paper_card_json(paper, worker_base_url, site_base_url) -> dict`
  - `send_feishu_card(app_id, app_secret, chat_id, card, client=None) -> str`
  - `render_wechat_digest(batch_date, papers, worker_base_url) -> str`
  - `run_daily_pipeline(settings, batch_date, dry_run=False, from_candidates=False, ...) -> list[PublishedPaper]`
  - `run_submit_pipeline(settings, arxiv_url_or_id, topic=None, submitted_by="api", push_feishu=True, dry_run=False, ...) -> PublishedPaper`
  - `run_discover_interests(settings, dry_run=False, ...) -> list[Interest]`

- [ ] **Step 1: Write the failing test in `tests/test_orchestrators.py`**

Test assertions:
- `run_daily_pipeline` with 12 ranked candidates where candidate #3 fails extraction/LLM automatically promotes candidate #11 so exactly 10 papers are written to `papers/YYYYMM/`, `papers/digests/YYYY-MM-DD.txt` contains `?src=wechat` links, `ingest_papers` is called with 10 papers, and Feishu card is sent (Review Focus #4).
- `run_daily_pipeline` with `settings.selection_mode == "review"` and `from_candidates=False` ingests Top 25 candidates, sends the candidate-picker card, and returns `[]` without generating Markdown; calling again with `from_candidates=True` reads candidates from Worker, honors human `selected` pins, fills up to 10, and publishes.
- `run_daily_pipeline(..., dry_run=True)` writes nothing to disk and makes zero write calls to Worker or Feishu.
- `run_submit_pipeline` normalizes `https://arxiv.org/abs/2612.27226v1`, writes single Markdown file with `source_type="manual"`, registers with Worker, and sends single-paper card.
- `run_discover_interests` reads hot papers, asks mocked `FAST_MODEL` for up to 3 uncovered topics, filters out duplicates of existing interests, and posts new topics with `source="auto"` and `status="suggested"` (or `"active"` when `auto_activate_interests=True`).

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest tests/test_orchestrators.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `feishu_card.py`, `run_daily.py`, `run_submit.py`, and `discover_interests.py`**

- Include CLI `argparse` `if __name__ == "__main__"` entrypoints for all three scripts (`--dry-run`, `--date`, `--arxiv`, `--topic`, `--submitted-by`).
- Use `concurrent.futures.ThreadPoolExecutor(max_workers=3)` for parallel extraction + writing with sequential fallback promotion from remaining Top 25 candidates.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_orchestrators.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add pipeline/feishu_card.py pipeline/run_daily.py pipeline/run_submit.py pipeline/discover_interests.py tests/test_orchestrators.py
git commit -m "feat(pipeline): add Feishu cards, daily/submit orchestrators, and interest discovery"
```

---

### Task 9: Static Reading Site Builder (MkDocs Material + Search Index Trimmer)

**Files:**
- Create: `site_builder/__init__.py`
- Create: `site_builder/build_mkdocs.py`
- Create: `site_builder/trim_search_index.py`
- Create: `site_builder/assets/extra.css`
- Create: `site_builder/assets/mathjax-on-demand.js`
- Create: `site_builder/assets/right-toc.js`
- Test: `tests/test_site_builder.py`

**Interfaces:**
- Consumes: `parse_article_frontmatter` (Task 7), `papers/YYYYMM/*.md`
- Produces:
  - `build_site_sources(papers_dir: Path, docs_dir: Path, mkdocs_yml_path: Path, site_name: str, site_url: str) -> dict`
  - `trim_search_index(index_path: Path, max_bytes: int = 24 * 1024 * 1024, max_entry_chars: int = 600) -> int`

- [ ] **Step 1: Write the failing test in `tests/test_site_builder.py`**

Test assertions:
- `build_site_sources` on a temp `papers/` directory with 2 months (`202611`, `202612`) and 2 topics generates `docs/index.md`, copies articles into `docs/YYYYMM/`, strips/preserves frontmatter cleanly, and writes `mkdocs.yml` with both `"按研究方向"` and `"按月份归档"` nav trees (newest month first) and `use_directory_urls: true`.
- `trim_search_index` truncates oversized `text` fields in `search_index.json` when total size exceeds `max_bytes` so final byte size is strictly `<= max_bytes` and JSON remains valid.
- Running `mkdocs build --strict` on the generated temp project exits `0` and produces `site/202612/<stem>/index.html`.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest tests/test_site_builder.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `build_mkdocs.py`, `trim_search_index.py`, and static assets**

- Include CLI entrypoints `python -m site_builder.build_mkdocs` and `python -m site_builder.trim_search_index`.
- Configure MkDocs Material with dark/light palette toggle, `pymdownx.arithmatex`, `pymdownx.superfences`, `toc` permalink, and copy assets into `docs/assets/`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_site_builder.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add site_builder/ tests/test_site_builder.py
git commit -m "feat(site): add MkDocs Material site builder and search index trimmer"
```

---

### Task 10: GitHub Actions Workflows, Deployment Guide & Full Verification

**Files:**
- Create: `.github/workflows/daily-papers.yml`
- Create: `.github/workflows/submit-paper.yml`
- Create: `.github/workflows/discover-interests.yml`
- Create: `.github/workflows/deploy-site.yml`
- Create: `README.md`

**Interfaces:**
- Consumes: `pipeline.run_daily`, `pipeline.run_submit`, `pipeline.discover_interests`, `site_builder.build_mkdocs`, `site_builder.trim_search_index`, `worker/` (Tasks 1–9)
- Produces: complete CI/CD automation and operator setup documentation

- [ ] **Step 1: Create the 4 GitHub Actions workflow files**

- `daily-papers.yml`: `schedule: cron: '0 0 * * *'` (08:00 CST) + `workflow_dispatch` (`date`, `dry_run`), installs via `uv sync`, runs `uv run python -m pipeline.run_daily`, commits & pushes `papers/` if changed.
- `submit-paper.yml`: `workflow_dispatch` inputs (`arxiv_id`, `topic`, `submitted_by`, `push_feishu`), runs `uv run python -m pipeline.run_submit`, commits & pushes `papers/`.
- `discover-interests.yml`: `schedule: cron: '0 8 * * 5'` (Friday 16:00 CST) + `workflow_dispatch`, runs `uv run python -m pipeline.discover_interests`.
- `deploy-site.yml`: push on `papers/**` & `site_builder/**` + `workflow_dispatch`, runs `build_mkdocs`, `mkdocs build --clean`, `trim_search_index`, and `ghp-import -n -p -f site` to `gh-pages`.

- [ ] **Step 2: Write concise `README.md`**

Cover: architecture overview, local dev & test commands, step-by-step setup for Feishu App (OAuth + Card + Event + Bitable), Cloudflare Worker & D1 deployment (`wrangler d1 migrations apply` + `wrangler deploy`), Cloudflare Pages (`gh-pages`), GitHub Secrets table, and REST API + Feishu bot command reference.

- [ ] **Step 3: Run full verification suite**

Run:
```bash
uv run pytest -v
cd worker && npm test && npx tsc --noEmit
```
Expected: All Python tests PASS, all Worker Vitest tests PASS, TypeScript typecheck exits 0, all workflow YAML files parse cleanly with `pyyaml`.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/ README.md
git commit -m "chore: add GitHub Actions workflows and deployment guide"
```
