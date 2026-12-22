-- Migration: 0002_watchlist.sql
-- Tracked researchers (authors) and organizations/labs (affiliations),
-- plus paper highlight badges preserved across interactive card refreshes.

CREATE TABLE IF NOT EXISTS tracked_entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                 -- 'author' | 'affiliation'
  name TEXT NOT NULL,                 -- canonical English name for arXiv/text match
  display_name TEXT NOT NULL DEFAULT '', -- friendly label e.g. '董胤蓬 (清华)'
  aliases_json TEXT NOT NULL DEFAULT '[]',
  affiliation TEXT NOT NULL DEFAULT '',
  boost REAL NOT NULL DEFAULT 2.5,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'disabled'
  source TEXT NOT NULL DEFAULT 'preset', -- 'preset' | 'manual'
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tracked_entities_kind_status
  ON tracked_entities(kind, status);

ALTER TABLE papers ADD COLUMN highlights TEXT NOT NULL DEFAULT '';
