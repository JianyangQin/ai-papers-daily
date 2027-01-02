-- Migration: 0007_cyber_class.sql
-- Cybersecurity Daily Classroom tables (completely decoupled from AI Papers & Research Intel)

CREATE TABLE IF NOT EXISTS cyber_topics (
  id TEXT PRIMARY KEY,
  lesson_no INTEGER NOT NULL UNIQUE,
  stage TEXT NOT NULL,
  stage_label TEXT NOT NULL,
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  objectives_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cyber_topics_order
  ON cyber_topics(status, lesson_no ASC);

CREATE TABLE IF NOT EXISTS cyber_lessons (
  id TEXT PRIMARY KEY,
  lesson_no INTEGER NOT NULL UNIQUE,
  topic_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  stage_label TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  summary_zh TEXT NOT NULL,
  audio_filename TEXT,
  audio_url TEXT,
  audio_duration_sec INTEGER NOT NULL DEFAULT 0,
  audio_size_bytes INTEGER NOT NULL DEFAULT 0,
  audio_status TEXT NOT NULL DEFAULT 'ready',
  site_url TEXT NOT NULL DEFAULT '',
  published_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cyber_lessons_date
  ON cyber_lessons(published_date DESC, lesson_no DESC);
