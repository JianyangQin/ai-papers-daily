-- 1. Research interests (runtime source of truth)
CREATE TABLE IF NOT EXISTS interests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  categories_json TEXT NOT NULL,
  keywords_json TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT NOT NULL DEFAULT 'preset',
  updated_at TEXT NOT NULL
);

-- 2. Daily Top 25 candidate pool
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_date TEXT NOT NULL,
  arxiv_id TEXT NOT NULL,
  title TEXT NOT NULL,
  authors_json TEXT NOT NULL,
  abstract TEXT NOT NULL,
  primary_topic TEXT NOT NULL,
  hf_upvotes INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL,
  reason_zh TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  selected_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(batch_date, arxiv_id)
);

-- 3. Published papers
CREATE TABLE IF NOT EXISTS papers (
  paper_id TEXT PRIMARY KEY,
  arxiv_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_zh TEXT NOT NULL,
  topic TEXT NOT NULL,
  published_date TEXT NOT NULL,
  site_url TEXT NOT NULL,
  arxiv_url TEXT NOT NULL,
  summary_short TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'auto',
  submitted_by TEXT,
  feishu_message_id TEXT,
  created_at TEXT NOT NULL
);

-- 4. Feishu user cache
CREATE TABLE IF NOT EXISTS users (
  open_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  avatar_url TEXT,
  updated_at TEXT NOT NULL
);

-- 5. User-level read and interaction events
CREATE TABLE IF NOT EXISTS read_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL,
  open_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'feishu',
  hit_count INTEGER NOT NULL DEFAULT 1,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  UNIQUE(paper_id, open_id, event_type)
);
CREATE INDEX IF NOT EXISTS idx_read_events_paper ON read_events(paper_id, event_type);
CREATE INDEX IF NOT EXISTS idx_read_events_user_time ON read_events(open_id, first_at);

-- 6. Feishu Bitable sync cursor
CREATE TABLE IF NOT EXISTS sync_state (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  bitable_record_id TEXT NOT NULL,
  last_synced_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

-- 7. Feishu webhook event deduplication
CREATE TABLE IF NOT EXISTS processed_events (
  event_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);
