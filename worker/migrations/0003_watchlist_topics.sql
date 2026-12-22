-- Migration: 0003_watchlist_topics.sql
-- Bind tracked authors & affiliations to one or more research interest topics.

ALTER TABLE tracked_entities ADD COLUMN topics_json TEXT NOT NULL DEFAULT '[]';
