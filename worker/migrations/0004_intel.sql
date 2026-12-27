-- Migration: 0004_intel.sql
-- Research Intelligence Network tables (decoupled from core AI Papers Daily tables)

-- 1. Tabular registry of all monitored targets (full CRUD + Bitable 2-way sync)
CREATE TABLE IF NOT EXISTS intel_sources (
  id TEXT PRIMARY KEY,
  category_group TEXT NOT NULL,
  name TEXT NOT NULL,
  adapter TEXT NOT NULL,
  runtime TEXT NOT NULL DEFAULT 'cloud',
  channel TEXT NOT NULL,
  default_category TEXT NOT NULL,
  target TEXT NOT NULL,
  rules_json TEXT NOT NULL DEFAULT '{}',
  topics_json TEXT NOT NULL DEFAULT '[]',
  weight REAL NOT NULL DEFAULT 1.0,
  status TEXT NOT NULL DEFAULT 'active',
  source_origin TEXT NOT NULL DEFAULT 'preset',
  etag TEXT,
  last_cursor TEXT,
  last_ok_at TEXT,
  last_error TEXT,
  health_status TEXT NOT NULL DEFAULT 'idle',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intel_sources_runtime_status
  ON intel_sources(runtime, status);
CREATE INDEX IF NOT EXISTS idx_intel_sources_group
  ON intel_sources(category_group, status);

-- 2. Structured intelligence items (compact metadata & insights in D1; long texts archived in intel/)
CREATE TABLE IF NOT EXISTS intel_items (
  id TEXT PRIMARY KEY,
  url_hash TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  sub_type TEXT NOT NULL DEFAULT '',
  title_raw TEXT NOT NULL,
  title_zh TEXT NOT NULL,
  summary_zh TEXT NOT NULL,
  takeaway_zh TEXT NOT NULL DEFAULT '',
  primary_url TEXT NOT NULL,
  archive_md_path TEXT,
  source_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  author_or_org TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,
  funder TEXT,
  funding_amount TEXT,
  deadline_at TEXT,
  eligibility TEXT,
  tracking_status TEXT NOT NULL DEFAULT 'unreviewed',
  topics_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  related_paper_ids_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  metrics_json TEXT NOT NULL DEFAULT '{}',
  score REAL NOT NULL DEFAULT 0.0,
  feishu_notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intel_items_cat_pub
  ON intel_items(category, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_intel_items_deadline
  ON intel_items(category, deadline_at ASC);
CREATE INDEX IF NOT EXISTS idx_intel_items_score
  ON intel_items(score DESC, published_at DESC);

-- 3. Fast URL fingerprint lookup table (covers primary, clustered secondary, and deleted tombstones)
CREATE TABLE IF NOT EXISTS intel_seen_urls (
  url_hash TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  seen_at TEXT NOT NULL
);
