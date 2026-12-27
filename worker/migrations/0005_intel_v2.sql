-- Migration: 0005_intel_v2.sql
-- Adds region (national/provincial/city), dual-track scope (core vs frontier),
-- talent-program support (category='talent'), and dedicated jobs radar snapshots.

ALTER TABLE intel_sources ADD COLUMN region TEXT NOT NULL DEFAULT 'global';
ALTER TABLE intel_items ADD COLUMN region TEXT NOT NULL DEFAULT 'global';
ALTER TABLE intel_items ADD COLUMN scope TEXT NOT NULL DEFAULT 'core';

CREATE INDEX IF NOT EXISTS idx_intel_items_region_cat
  ON intel_items(region, category, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_intel_items_scope
  ON intel_items(scope, published_at DESC);

-- Dedicated job-market snapshots (headcount per org, hot role categories, sample job links + Chinese analysis)
CREATE TABLE IF NOT EXISTS intel_job_snapshots (
  id TEXT PRIMARY KEY,                    -- e.g. 'job_20261227_openai'
  snapshot_date TEXT NOT NULL,            -- 'YYYY-MM-DD'
  org_id TEXT NOT NULL,                   -- e.g. 'openai', 'anthropic', 'boss-ai-safety'
  org_name TEXT NOT NULL,                 -- e.g. 'OpenAI', 'Anthropic', 'BOSS直聘-AI安全'
  region TEXT NOT NULL DEFAULT '全球',    -- '全球' | '中国' | '深圳' | '广东' | '北京'
  channel TEXT NOT NULL DEFAULT 'ats',    -- 'greenhouse' | 'ashby' | 'workable' | 'boss'
  total_openings INTEGER NOT NULL DEFAULT 0,
  ai_research_openings INTEGER NOT NULL DEFAULT 0,
  role_breakdown_json TEXT NOT NULL DEFAULT '{}', -- {"Research/模型研发": 45, "Agent/应用工程": 32, "Safety/对齐安全": 18, ...}
  top_jobs_json TEXT NOT NULL DEFAULT '[]',       -- [{title, location, department, url, role_type, summary_zh}]
  trend_summary_zh TEXT NOT NULL DEFAULT '',      -- LLM Chinese summary of hiring focus
  source_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(snapshot_date, org_id)
);

CREATE INDEX IF NOT EXISTS idx_intel_job_snapshots_date
  ON intel_job_snapshots(snapshot_date DESC, total_openings DESC);
