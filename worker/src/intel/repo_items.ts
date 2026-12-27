import {
  type CorroboratingSource,
  type IntelIngestItemInput,
  type IntelItemDTO,
  type IntelItemRow,
  safeJsonParse,
  serializeIntelItem,
} from "./types.js";


export async function checkSeenUrlHashes(
  db: D1Database,
  hashes: string[]
): Promise<Record<string, string>> {
  const unique = [...new Set(hashes.map((h) => h.trim()).filter(Boolean))].slice(0, 500);
  if (unique.length === 0) return {};

  const existing: Record<string, string> = {};
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    const placeholders = chunk.map(() => "?").join(",");
    const { results } = await db
      .prepare(`SELECT url_hash, item_id FROM intel_seen_urls WHERE url_hash IN (${placeholders})`)
      .bind(...chunk)
      .all<{ url_hash: string; item_id: string }>();
    for (const row of results) {
      existing[row.url_hash] = row.item_id;
    }
  }
  return existing;
}

export interface IngestResult {
  inserted: number;
  merged: number;
  dropped_recorded: number;
  new_high_grants: IntelItemDTO[];
}

function makeItemId(publishedAt: string, urlHash: string): string {
  const day = (publishedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, "");
  return `intel_${day}_${urlHash.slice(0, 8)}`;
}

export async function ingestIntelItems(
  db: D1Database,
  items: IntelIngestItemInput[]
): Promise<IngestResult> {
  const now = new Date().toISOString();
  let inserted = 0;
  let merged = 0;
  let droppedRecorded = 0;
  const newHighGrants: IntelItemDTO[] = [];

  for (const item of items) {
    if (!item.url_hash) continue;

    // Dropped low-relevance items: only write tombstone into intel_seen_urls
    if (item.dropped_only) {
      await db
        .prepare(
          "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, '__dropped__', ?, ?)"
        )
        .bind(item.url_hash, item.source_id || "unknown", now)
        .run();
      droppedRecorded += 1;
      continue;
    }

    // Merge into existing clustered item if requested and target exists
    if (item.merge_into_item_id) {
      const targetRow = await db
        .prepare("SELECT * FROM intel_items WHERE id = ?")
        .bind(item.merge_into_item_id)
        .first<IntelItemRow>();
      if (targetRow) {
        const sources = safeJsonParse<CorroboratingSource[]>(targetRow.sources_json, []);
        if (!sources.some((s) => s.url === item.primary_url)) {
          sources.push({
            source_id: item.source_id,
            name: item.source_name || item.author_or_org || item.source_id,
            url: item.primary_url,
            channel: item.channel,
            published_at: item.published_at,
          });
        }
        const mergedScore = Math.max(targetRow.score, item.score ?? 0);
        await db
          .prepare(
            "UPDATE intel_items SET sources_json = ?, score = ?, updated_at = ? WHERE id = ?"
          )
          .bind(JSON.stringify(sources), mergedScore, now, targetRow.id)
          .run();
        await db
          .prepare(
            "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, ?, ?, ?)"
          )
          .bind(item.url_hash, targetRow.id, item.source_id, now)
          .run();
        merged += 1;
        continue;
      }
    }

    // Check if url_hash already exists in intel_items
    const existingByHash = await db
      .prepare("SELECT id FROM intel_items WHERE url_hash = ?")
      .bind(item.url_hash)
      .first<{ id: string }>();

    const itemId = existingByHash?.id || item.id || makeItemId(item.published_at, item.url_hash);
    const defaultSources: CorroboratingSource[] =
      item.sources && item.sources.length > 0
        ? item.sources
        : [
            {
              source_id: item.source_id,
              name: item.source_name || item.author_or_org || item.source_id,
              url: item.primary_url,
              channel: item.channel,
              published_at: item.published_at,
            },
          ];

    await db
      .prepare(
        `INSERT INTO intel_items (
           id, url_hash, category, sub_type, title_raw, title_zh, summary_zh, takeaway_zh,
           primary_url, archive_md_path, source_id, channel, region, scope, author_or_org, published_at,
           funder, funding_amount, deadline_at, eligibility,
           topics_json, entities_json, related_paper_ids_json, sources_json, metrics_json,
           score, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url_hash) DO UPDATE SET
           title_zh = excluded.title_zh,
           summary_zh = excluded.summary_zh,
           takeaway_zh = excluded.takeaway_zh,
           region = excluded.region,
           scope = excluded.scope,
           archive_md_path = COALESCE(excluded.archive_md_path, intel_items.archive_md_path),
           funder = COALESCE(excluded.funder, intel_items.funder),
           funding_amount = COALESCE(excluded.funding_amount, intel_items.funding_amount),
           deadline_at = COALESCE(excluded.deadline_at, intel_items.deadline_at),
           eligibility = COALESCE(excluded.eligibility, intel_items.eligibility),
           topics_json = excluded.topics_json,
           entities_json = excluded.entities_json,
           related_paper_ids_json = excluded.related_paper_ids_json,
           metrics_json = excluded.metrics_json,
           score = MAX(intel_items.score, excluded.score),
           updated_at = excluded.updated_at`
      )
      .bind(
        itemId,
        item.url_hash,
        item.category,
        item.sub_type || "",
        item.title_raw,
        item.title_zh,
        item.summary_zh,
        item.takeaway_zh || "",
        item.primary_url,
        item.archive_md_path ?? null,
        item.source_id,
        item.channel,
        item.region || "全球",
        item.scope || "core",
        item.author_or_org || "",
        item.published_at,
        item.funder ?? null,
        item.funding_amount ?? null,
        item.deadline_at ?? null,
        item.eligibility ?? null,
        JSON.stringify(item.topics ?? []),
        JSON.stringify(item.entities ?? []),
        JSON.stringify((item.related_paper_ids ?? []).slice(0, 5)),
        JSON.stringify(defaultSources),
        JSON.stringify(item.metrics ?? {}),
        item.score ?? 0,
        now,
        now
      )
      .run();

    await db
      .prepare(
        "INSERT OR IGNORE INTO intel_seen_urls (url_hash, item_id, source_id, seen_at) VALUES (?, ?, ?, ?)"
      )
      .bind(item.url_hash, itemId, item.source_id, now)
      .run();

    if (!existingByHash) {
      inserted += 1;
      if (item.category === "grant" && (item.score ?? 0) >= 8.0) {
        const saved = await db
          .prepare("SELECT * FROM intel_items WHERE id = ?")
          .bind(itemId)
          .first<IntelItemRow>();
        if (saved && !saved.feishu_notified) {
          newHighGrants.push(serializeIntelItem(saved));
        }
      }
    } else {
      merged += 1;
    }
  }

  return { inserted, merged, dropped_recorded: droppedRecorded, new_high_grants: newHighGrants };
}

export interface ListItemsFilter {
  category?: string;
  channel?: string;
  topic?: string;
  tracking_status?: string;
  q?: string;
  open_only?: boolean;
  days?: number;
  limit?: number;
  offset?: number;
}

export async function listIntelItems(
  db: D1Database,
  filter: ListItemsFilter = {}
): Promise<IntelItemDTO[]> {
  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (filter.category) {
    clauses.push("category = ?");
    binds.push(filter.category);
  }
  if (filter.channel) {
    clauses.push("channel = ?");
    binds.push(filter.channel);
  }
  if (filter.tracking_status) {
    clauses.push("tracking_status = ?");
    binds.push(filter.tracking_status);
  }
  if (filter.topic) {
    clauses.push("topics_json LIKE ?");
    binds.push(`%${filter.topic}%`);
  }
  if (filter.q) {
    clauses.push("(title_zh LIKE ? OR summary_zh LIKE ? OR funder LIKE ?)");
    const kw = `%${filter.q}%`;
    binds.push(kw, kw, kw);
  }
  if (filter.open_only) {
    const today = new Date().toISOString().slice(0, 10);
    clauses.push("(deadline_at IS NULL OR deadline_at >= ?)");
    binds.push(today);
  }
  if (filter.days && filter.days > 0) {
    const cutoff = new Date(Date.now() - filter.days * 86400_000).toISOString();
    clauses.push("published_at >= ?");
    binds.push(cutoff);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const orderBy =
    filter.category === "grant" || filter.category === "deadline"
      ? "ORDER BY CASE WHEN deadline_at IS NULL THEN 1 ELSE 0 END ASC, deadline_at ASC, score DESC"
      : "ORDER BY published_at DESC, score DESC";
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const offset = Math.max(filter.offset ?? 0, 0);

  const { results } = await db
    .prepare(`SELECT * FROM intel_items ${where} ${orderBy} LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all<IntelItemRow>();

  return results.map(serializeIntelItem);
}

export async function patchIntelItem(
  db: D1Database,
  id: string,
  patch: {
    tracking_status?: string;
    deadline_at?: string | null;
    score?: number;
    topics?: string[];
    feishu_notified?: boolean;
  }
): Promise<IntelItemDTO | null> {
  const updates: string[] = [];
  const binds: unknown[] = [];

  if (patch.tracking_status !== undefined) {
    updates.push("tracking_status = ?");
    binds.push(patch.tracking_status);
  }
  if (patch.deadline_at !== undefined) {
    updates.push("deadline_at = ?");
    binds.push(patch.deadline_at);
  }
  if (patch.score !== undefined) {
    updates.push("score = ?");
    binds.push(patch.score);
  }
  if (patch.topics !== undefined) {
    updates.push("topics_json = ?");
    binds.push(JSON.stringify(patch.topics));
  }
  if (patch.feishu_notified !== undefined) {
    updates.push("feishu_notified = ?");
    binds.push(patch.feishu_notified ? 1 : 0);
  }
  if (updates.length === 0) {
    const cur = await db
      .prepare("SELECT * FROM intel_items WHERE id = ?")
      .bind(id)
      .first<IntelItemRow>();
    return cur ? serializeIntelItem(cur) : null;
  }

  updates.push("updated_at = ?");
  binds.push(new Date().toISOString(), id);

  await db
    .prepare(`UPDATE intel_items SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...binds)
    .run();

  const row = await db
    .prepare("SELECT * FROM intel_items WHERE id = ?")
    .bind(id)
    .first<IntelItemRow>();
  return row ? serializeIntelItem(row) : null;
}

export async function deleteIntelItem(db: D1Database, id: string): Promise<boolean> {
  // Intentionally keep intel_seen_urls tombstone so removed noise is not re-ingested
  const res = await db.prepare("DELETE FROM intel_items WHERE id = ?").bind(id).run();
  return Number(res.meta.changes ?? 0) > 0;
}

export async function purgeAllIntelItems(db: D1Database, clearSeen = false): Promise<number> {
  const res = await db.prepare("DELETE FROM intel_items").run();
  if (clearSeen) {
    await db.prepare("DELETE FROM intel_seen_urls").run();
  }
  return Number(res.meta.changes ?? 0);
}
