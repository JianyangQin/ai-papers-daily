# 科研情报网（Research Intelligence Network）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the multi-module Research Intelligence Network alongside `AI Papers Daily` (zero disruption to existing paper workflows), covering tabular CRUD source registry, compliant public cloud & local social collectors, two-tier `FAST_MODEL`/`WRITER_MODEL` processing, D1/Git storage, Feishu Bitable two-way sync, and parallel multi-tab MkDocs Material presentation.

**Architecture:** Strictly layered, decoupled modules: `worker/src/intel/*` (TypeScript + Hono + D1 `0004_intel.sql`), `pipeline/intel/*` (Python L0 models ← L1 client/compliance/url_norm ← L2 adapters & processors ← L3 orchestrator), `docker/intel-local/*` (WeChat RSS + macOS launchd), and `site_builder/build_intel.py` + `assets/intel-monitor.{js,css}` rendering parallel top-level tabs alongside `AI Papers Daily`.

**Tech Stack:** TypeScript / Hono / Cloudflare D1 / Vitest (`worker/`), Python 3.11+ / `httpx` / `beautifulsoup4` / `pyyaml` / `openai` / `feedparser` / `trafilatura` / `pytest` (`pipeline/`), MkDocs Material (`site_builder/`), Docker Compose (`wewe-rss` + `rsshub`).

**Spec:** `docs/superpowers/specs/2026-12-27-research-intel-monitor-design.md`

## Global Constraints

- **Zero disruption to `AI Papers Daily`**: Never alter `papers`, `candidates`, `read_events`, `interests`, `tracked_entities` tables, `/r/:paper_id` redirect paths, existing paper article URLs (`YYYYMM/*.md`), `pipeline/run_daily.py`, or `daily-papers.yml`. All existing 36 pytest + 16 vitest tests must continue passing.
- **Public-only legal compliance**: Public web adapters must validate URLs via `ComplianceGuard` (HTTPS/HTTP public hosts only, block private IPs & `/login`/`/isis`/`/admin`/`/internal`/`/portal/auth` paths, honor `robots.txt`, enforce per-domain `>= 3.0s` delay, abort immediately on 401/403/429 or CAPTCHA markers with zero retries).
- **Tabular CRUD source registry**: All monitored targets live in `intel_sources` categorized into 9 groups, manageable via `GET/POST/PATCH/DELETE /api/intel/sources`, Feishu Bitable two-way sync, and `config/intel_sources.yaml` cold-start seed.
- **Unified two-tier LLM pattern**: Reuse `pipeline.config.Settings.from_env()` (`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `FAST_MODEL`, `WRITER_MODEL`), `openai.OpenAI` DI (`llm_client: Any = None`), 10-item `FAST_MODEL` batch scoring with graceful heuristic fallback, and `WRITER_MODEL` Markdown archiving.
- **Layered decoupling & file size cap**: Every new source file targets 80–280 lines (hard cap < 400 lines), single responsibility, strict unidirectional imports (L0 ← L1 ← L2 ← L3).

## Review Focus

1. **SSRF / non-public / `robots.txt` boundary violations**: A misconfigured or user-edited source in Bitable pointing to `http://127.0.0.1`, `/isis/login`, or a `robots.txt` disallowed path must be rejected before fetching and recorded as `blocked_robots` / rejected without crashing the batch. (Pinned in Task 4 tests.)
2. **LLM outage or malformed JSON output**: When `FAST_MODEL` returns broken JSON or raises an error (or `llm_client=None`), `enricher.py` must fall back to deterministic heuristic scores/categories without dropping valid grant notices. (Pinned in Task 6 tests.)
3. **Duplicate / multi-source event flooding & tombstone re-ingestion**: Secondary outlets reporting the same event within 7 days must merge into `sources_json` rather than creating duplicate items; deleted noise items must keep `intel_seen_urls` tombstones so they are not re-ingested. (Pinned in Task 2 & Task 6 tests.)
4. **Local social tool unavailability or rate limit / auth expiry**: When `opencli` is missing, Chrome is closed, or XHS/Twitter returns auth-needed/429, local adapters must return a structured `auth_needed`/`warn` health status without throwing unhandled exceptions or retrying aggressively. (Pinned in Task 7 tests.)
5. **Empty or unconfigured intel state breaking `AI Papers Daily`**: When `BITABLE_INTEL_*` env vars are unset or `intel/` directory does not exist, Bitable sync, Worker routes, and `site_builder/build_mkdocs.py` must succeed cleanly and keep all `AI Papers Daily` pages and URLs intact. (Pinned in Task 3 & Task 8 tests.)

---

## Phase 1: Worker D1 Data Layer, CRUD APIs, Public Snapshot & Feishu Sync

### Task 1: D1 Migration `0004_intel.sql`, Intel Types, and Repositories

**Files:**
- Create: `worker/migrations/0004_intel.sql`
- Create: `worker/src/intel/types.ts`
- Create: `worker/src/intel/repo_sources.ts`
- Create: `worker/src/intel/repo_items.ts`
- Modify: `worker/src/types.ts` (add optional `BITABLE_INTEL_SOURCES_TABLE_ID?`, `BITABLE_INTEL_GRANTS_TABLE_ID?` to `Env`)
- Modify: `worker/test/helpers/d1.ts` (load `0004_intel.sql` in `createTestD1`)
- Test: `worker/test/intel_repo.test.ts`

**Interfaces:**
- Produces:
  - `IntelSourceRow`, `IntelSourceDTO`, `IntelItemRow`, `IntelItemDTO`, `SourceRunReport`, `IntelSnapshotDTO` in `worker/src/intel/types.ts`
  - `listIntelSources`, `getIntelSource`, `upsertIntelSource`, `patchIntelSource`, `deleteIntelSource`, `applySourceRunReports` in `worker/src/intel/repo_sources.ts`
  - `checkSeenUrlHashes`, `ingestIntelItems`, `listIntelItems`, `patchIntelItem`, `deleteIntelItem`, `buildIntelSnapshot` in `worker/src/intel/repo_items.ts`

- [ ] **Step 1:** Write `worker/migrations/0004_intel.sql` matching spec Section 4 (`intel_sources`, `intel_items`, `intel_seen_urls` + indexes) and register optional env vars in `worker/src/types.ts` and `worker/test/helpers/d1.ts`.
- [ ] **Step 2:** Write `worker/test/intel_repo.test.ts` testing source CRUD (soft & hard delete), hash pre-check, idempotent ingest + multi-source clustering merge, tombstone preservation on item delete, and snapshot projection.
- [ ] **Step 3:** Implement `types.ts`, `repo_sources.ts`, `repo_items.ts`.
- [ ] **Step 4:** Run `cd worker && npm test && npm run typecheck` and verify PASS.
- [ ] **Step 5:** Commit Phase 1 Task 1.

### Task 2: Worker Intel REST Routes (`/api/intel/*`, `/public/intel/snapshot`)

**Files:**
- Create: `worker/src/intel/routes_sources.ts`
- Create: `worker/src/intel/routes_items.ts`
- Create: `worker/src/intel/routes_public.ts`
- Modify: `worker/src/index.ts` (mount `/public/intel` and `/api/intel/sources`, `/api/intel` without touching existing routes)
- Test: `worker/test/intel_routes.test.ts`

**Interfaces:**
- Consumes: `repo_sources.ts`, `repo_items.ts`
- Produces: `createIntelSourcesRouter()`, `createIntelItemsRouter()`, `createIntelPublicRouter()`

- [ ] **Step 1:** Write `worker/test/intel_routes.test.ts` covering Bearer auth enforcement on `/api/intel/*`, full CRUD lifecycle on `/api/intel/sources`, batch seed upsert, `/api/intel/check-hashes`, `/api/intel/ingest`, `/api/intel/items` filtering & PATCH/DELETE tombstone, and unauthenticated `GET /public/intel/snapshot` with CORS & cache headers.
- [ ] **Step 2:** Implement `routes_sources.ts`, `routes_items.ts`, `routes_public.ts`, and mount in `worker/src/index.ts`.
- [ ] **Step 3:** Run `cd worker && npm test && npm run typecheck` and verify PASS.
- [ ] **Step 4:** Commit Phase 1 Task 2.

### Task 3: Feishu Intel Bitable Two-Way Sync & `/grants` `/intel` Bot Commands

**Files:**
- Create: `worker/src/intel/bitable_intel.ts`
- Create: `worker/src/intel/feishu_intel_card.ts`
- Modify: `worker/src/services/bitable_sync.ts` (one delegated call to `syncIntelBitableTables`, skipped cleanly when env vars unset)
- Modify: `worker/src/routes/feishu_event.ts` (delegate `/grants` and `/intel` commands to helper in `feishu_intel_card.ts`)
- Test: `worker/test/intel_feishu.test.ts`

**Interfaces:**
- Consumes: `repo_sources.ts`, `repo_items.ts`, `FeishuClient`
- Produces: `syncIntelBitableTables`, `buildGrantsCard`, `buildIntelBriefCard`, `handleIntelBotCommand`, `notifyHighPriorityGrants`

- [ ] **Step 1:** Write `worker/test/intel_feishu.test.ts` testing: two-way sync of 《情报监控源配置》 (pushing D1 sources + pulling newly added/edited/paused rows from Bitable), two-way status sync of 《可申报项目与需求池》 (`tracking_status`), graceful no-op when `BITABLE_INTEL_*` env vars are unset, and `/grants` & `/intel` bot replies.
- [ ] **Step 2:** Implement `bitable_intel.ts` and `feishu_intel_card.ts`, and wire single-line delegations into `bitable_sync.ts`, `routes_items.ts` (optional grant notification), and `feishu_event.ts`.
- [ ] **Step 3:** Run `cd worker && npm test && npm run typecheck` and verify all existing + new tests PASS.
- [ ] **Step 4:** Commit Phase 1 Task 3.

---

## Phase 2: Python Compliance Guard, Cloud Adapters, Two-Tier LLM Pipeline & Orchestrator

### Task 4: Python L0/L1 Foundation (`models.py`, `url_norm.py`, `compliance.py`, `client.py`) & Seed Registry

**Files:**
- Modify: `pyproject.toml` (add `feedparser>=6.0.11`, `trafilatura>=2.0.0`)
- Create: `config/intel_sources.yaml` (categorized 9-group public-only seed table)
- Create: `pipeline/intel/__init__.py`
- Create: `pipeline/intel/models.py`
- Create: `pipeline/intel/url_norm.py`
- Create: `pipeline/intel/compliance.py`
- Create: `pipeline/intel/client.py`
- Test: `tests/test_intel_foundation.py`

**Interfaces:**
- Produces:
  - `IntelSource`, `RawPost`, `EnrichedIntelItem`, `SourceRunReport`, `load_preset_intel_sources(path)`
  - `normalize_url(url)`, `url_sha1(url)`
  - `ComplianceGuard` (`validate_url`, `check_robots`, `polite_get`, `BlockedByComplianceError`, `BlockedByRobotsError`, `RateLimitedOrChallengeError`)
  - `IntelWorkerClient` (`get_sources`, `seed_sources_if_empty`, `check_hashes`, `ingest`, `get_recent_items`, `get_recent_papers`, `get_public_snapshot`)

- [ ] **Step 1:** Add `feedparser` and `trafilatura` via `uv add feedparser trafilatura` (or update `pyproject.toml` + `uv sync`).
- [ ] **Step 2:** Write `tests/test_intel_foundation.py` pinning URL normalization/hashing, SSRF private-IP rejection, `/isis` / `/login` path rejection, `robots.txt` Disallow enforcement, per-domain rate limit wait, 429/CAPTCHA immediate abort, YAML seed loading, and `IntelWorkerClient` mock HTTP calls.
- [ ] **Step 3:** Implement `models.py`, `url_norm.py`, `compliance.py`, `client.py`, and `config/intel_sources.yaml`.
- [ ] **Step 4:** Run `uv run pytest tests/test_intel_foundation.py -v` and verify PASS.
- [ ] **Step 5:** Commit Phase 2 Task 4.

### Task 5: Cloud Adapters (`base`, `registry`, `rss`, `html_list`, `chaspark`, `ccf_ddl`, `search`)

**Files:**
- Create: `pipeline/intel/adapters/__init__.py`
- Create: `pipeline/intel/adapters/base.py`
- Create: `pipeline/intel/adapters/registry.py`
- Create: `pipeline/intel/adapters/rss_adapter.py`
- Create: `pipeline/intel/adapters/html_list_adapter.py`
- Create: `pipeline/intel/adapters/chaspark_adapter.py`
- Create: `pipeline/intel/adapters/ccf_ddl_adapter.py`
- Create: `pipeline/intel/adapters/search_adapter.py`
- Test: `tests/test_intel_adapters_cloud.py`

**Interfaces:**
- Consumes: `models.py`, `compliance.py`, `url_norm.py`
- Produces: `BaseAdapter.fetch(source, seen_hashes) -> list[RawPost]`, `get_adapter(name)`

- [ ] **Step 1:** Write `tests/test_intel_adapters_cloud.py` with offline HTML/Atom/YAML/JSON fixtures for all 5 cloud adapters (verifying keyword title filter, `trafilatura` content extraction, `seen_hashes` short-circuit, `ccf-deadlines` upcoming CFP filter, and compliance guard invocation).
- [ ] **Step 2:** Implement `base.py`, `registry.py`, and the 5 cloud adapters (each < 240 lines).
- [ ] **Step 3:** Run `uv run pytest tests/test_intel_adapters_cloud.py -v` and verify PASS.
- [ ] **Step 4:** Commit Phase 2 Task 5.

### Task 6: Processors (`prefilter`, `cluster`, `enricher`, `paper_linker`, `archiver`) & Orchestrator (`run_intel.py`, `intel-cloud.yml`)

**Files:**
- Create: `pipeline/intel/processors/__init__.py`
- Create: `pipeline/intel/processors/prefilter.py`
- Create: `pipeline/intel/processors/cluster.py`
- Create: `pipeline/intel/processors/enricher.py`
- Create: `pipeline/intel/processors/paper_linker.py`
- Create: `pipeline/intel/processors/archiver.py`
- Create: `pipeline/intel/run_intel.py`
- Create: `.github/workflows/intel-cloud.yml`
- Test: `tests/test_intel_processors.py`

**Interfaces:**
- Consumes: `pipeline.config.Settings`, `pipeline.ranking.match_watchlist`, `pipeline.writer.parse_article_frontmatter`, `models.py`, `client.py`, `adapters/registry.py`
- Produces: `prefilter_posts`, `cluster_with_existing`, `enrich_posts` (10-item `FAST_MODEL` batch + graceful fallback), `link_related_papers`, `archive_high_value_items` (`WRITER_MODEL` deep guide breakdown), `run_intel_pipeline`

- [ ] **Step 1:** Write `tests/test_intel_processors.py` testing prefiltering, 7-day Jaccard multi-source event clustering, `FAST_MODEL` batch JSON extraction + malformed-output fallback to heuristic, `match_watchlist` reuse, paper linking, `WRITER_MODEL` grant Markdown archiving under `intel/{grants,demands,trends}/YYYYMM/`, and end-to-end `run_intel_pipeline(--dry-run)`.
- [ ] **Step 2:** Implement all 5 processors, `run_intel.py`, and `.github/workflows/intel-cloud.yml`.
- [ ] **Step 3:** Run `uv run pytest tests/test_intel_processors.py -v` and verify PASS.
- [ ] **Step 4:** Commit Phase 2 Task 6.

---

## Phase 3: Local Social & WeChat Collectors (`docker/intel-local/` + `twitter_adapter` + `xhs_adapter`)

### Task 7: Local Adapters (`twitter_adapter.py`, `xhs_adapter.py`) & Docker / macOS Launchd Setup

**Files:**
- Create: `pipeline/intel/adapters/twitter_adapter.py`
- Create: `pipeline/intel/adapters/xhs_adapter.py`
- Modify: `pipeline/intel/adapters/registry.py` (register `twitter` & `xhs`)
- Create: `docker/intel-local/docker-compose.yml` (`wewe-rss` + `rsshub`)
- Create: `docker/intel-local/launchd.plist.example`
- Create: `docker/intel-local/README.md`
- Test: `tests/test_intel_adapters_local.py`

**Interfaces:**
- Consumes: `models.py`, `adapters/base.py`
- Produces: `TwitterAdapter`, `XhsAdapter` (callable via subprocess runner DI for deterministic testing)

- [ ] **Step 1:** Write `tests/test_intel_adapters_local.py` testing: `opencli twitter user-posts` YAML parsing + short-reply/low-like filtering + graceful `auth_needed` on login error; `opencli xiaohongshu search` → likes/spam filter → `xsec_token` URL detail fetch + graceful `auth_needed`/rate-limit abort without retrying.
- [ ] **Step 2:** Implement `twitter_adapter.py`, `xhs_adapter.py`, register them in `registry.py`, and create `docker/intel-local/*`.
- [ ] **Step 3:** Run `uv run pytest tests/test_intel_adapters_local.py -v` and verify PASS.
- [ ] **Step 4:** Commit Phase 3 Task 7.

---

## Phase 4: Parallel Multi-Tab Site Builder & End-to-End Verification

### Task 8: Parallel Multi-Tab MkDocs Integration (`build_intel.py`, `intel-monitor.{js,css}`)

**Files:**
- Create: `site_builder/build_intel.py`
- Create: `site_builder/assets/intel-monitor.css`
- Create: `site_builder/assets/intel-monitor.js`
- Modify: `site_builder/build_mkdocs.py` (enable `navigation.tabs`, preserve all `AI Papers Daily` URLs & homepage intact, append parallel top-level tabs from `build_intel_sources()` with zero-failure isolation)
- Modify: `.github/workflows/deploy-site.yml` (add `intel/**` to push trigger paths and pass `WORKER_BASE_URL` for optional build-time snapshot fetch)
- Test: `tests/test_site_builder_intel.py`

**Interfaces:**
- Consumes: `site_builder.build_mkdocs`, `pipeline.writer.parse_article_frontmatter`
- Produces: `build_intel_sources(intel_dir, docs_dir, snapshot_data, worker_base_url) -> list[dict]` (parallel nav tabs: `🌐 情报态势总台`, `💰 项目申报雷达`, `🏛️ 国家与产业需求`, `📡 全球科研风向`)

- [ ] **Step 1:** Write `tests/test_site_builder_intel.py` verifying: (a) existing `AI Papers Daily` papers keep exact `YYYYMM/*.md` URLs and index intact even when `intel/` is empty; (b) when `intel/grants/`, `intel/demands/`, `intel/trends/` and snapshot JSON exist, parallel tabs and `docs/assets/intel_snapshot.json` are generated cleanly; (c) `mkdocs build --strict` / `mkdocs build` succeeds.
- [ ] **Step 2:** Implement `build_intel.py`, `intel-monitor.css`, `intel-monitor.js`, and wire cleanly into `build_mkdocs.py` and `deploy-site.yml`.
- [ ] **Step 3:** Run full verification: `uv run pytest -v`, `cd worker && npm test && npm run typecheck`, and `uv run python -m site_builder.build_mkdocs && uv run mkdocs build --clean`.
- [ ] **Step 4:** Commit Phase 4 Task 8 and run final diff/line-count audit across all new files.
