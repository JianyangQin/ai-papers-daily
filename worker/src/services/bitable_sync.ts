import { queryPapersWithStats } from "../routes/papers.js";
import {
  type IntelBitableSyncCounts,
  syncIntelBitableTables,
} from "../intel/bitable_intel.js";
import {
  type Env,
  type InterestRow,
  type TrackedEntityRow,
  serializeInterest,
  serializeTrackedEntity,
  slugifyInterestId,
} from "../types.js";
import type { FeishuClient } from "./feishu_api.js";

export interface SyncCounts {
  created: number;
  updated: number;
  pulled: number;
}

interface BitableRecord {
  record_id: string;
  fields: Record<string, unknown>;
}

interface BitableListResponse {
  items?: BitableRecord[];
  has_more?: boolean;
  page_token?: string;
}

interface PendingUpsert {
  entityId: string;
  fields: Record<string, unknown>;
  recordId?: string;
}

const BATCH_SIZE = 100; // Feishu Bitable supports up to 500/call; 100 keeps subrequests low & payloads lean
const MAX_LINKED_RECORDS = 500; // Feishu DuplexLink per-cell safety cap

async function listAllRecords(
  feishu: FeishuClient,
  appToken: string,
  tableId: string
): Promise<BitableRecord[]> {
  const records: BitableRecord[] = [];
  let pageToken = "";
  while (true) {
    const query = pageToken
      ? `?page_size=500&page_token=${encodeURIComponent(pageToken)}`
      : "?page_size=500";
    const data = await feishu.bitableRequest<BitableListResponse>(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records${query}`
    );
    records.push(...(data.items ?? []));
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return records;
}

async function saveSyncState(
  db: D1Database,
  entityType: "paper" | "user_stat" | "interest" | "watchlist",
  entityId: string,
  recordId: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(entity_type, entity_id) DO UPDATE SET
         bitable_record_id = excluded.bitable_record_id,
         last_synced_at = excluded.last_synced_at`
    )
    .bind(entityType, entityId, recordId, new Date().toISOString())
    .run();
}

async function saveSyncStatesBatch(
  db: D1Database,
  entityType: "paper" | "user_stat" | "interest" | "watchlist",
  entries: Array<{ entityId: string; recordId: string }>
): Promise<void> {
  if (entries.length === 0) return;
  const now = new Date().toISOString();
  const stmts = entries.map((e) =>
    db
      .prepare(
        `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           bitable_record_id = excluded.bitable_record_id,
           last_synced_at = excluded.last_synced_at`
      )
      .bind(entityType, e.entityId, e.recordId, now)
  );
  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100));
  }
}

async function batchUpsertRecords(
  db: D1Database,
  feishu: FeishuClient,
  appToken: string,
  tableId: string,
  entityType: "paper" | "user_stat" | "interest" | "watchlist",
  items: PendingUpsert[],
  counts: SyncCounts
): Promise<void> {
  if (items.length === 0) return;

  // Load existing sync_state map for this entityType in 1 query
  const { results: states } = await db
    .prepare("SELECT entity_id, bitable_record_id FROM sync_state WHERE entity_type = ?")
    .bind(entityType)
    .all<{ entity_id: string; bitable_record_id: string }>();
  const stateMap = new Map(states.map((s) => [s.entity_id, s.bitable_record_id]));

  const toCreate: PendingUpsert[] = [];
  const toUpdate: Array<PendingUpsert & { recordId: string }> = [];

  for (const item of items) {
    const rid = item.recordId || stateMap.get(item.entityId);
    if (rid) {
      toUpdate.push({ ...item, recordId: rid });
    } else {
      toCreate.push(item);
    }
  }

  // Batch update in chunks of BATCH_SIZE; if a remote row was manually deleted (404/invalid), recreate it
  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const chunk = toUpdate.slice(i, i + BATCH_SIZE);
    try {
      await feishu.bitableRequest(
        `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_update`,
        {
          method: "POST",
          body: JSON.stringify({
            records: chunk.map((c) => ({ record_id: c.recordId, fields: c.fields })),
          }),
        }
      );
      await saveSyncStatesBatch(
        db,
        entityType,
        chunk.map((c) => ({ entityId: c.entityId, recordId: c.recordId }))
      );
      counts.updated += chunk.length;
    } catch {
      // Fallback: check/recreate records whose remote record_id may have been deleted manually
      for (const c of chunk) {
        try {
          await feishu.bitableRequest(
            `/bitable/v1/apps/${appToken}/tables/${tableId}/records/${c.recordId}`,
            { method: "PUT", body: JSON.stringify({ fields: c.fields }) }
          );
          await saveSyncState(db, entityType, c.entityId, c.recordId);
          counts.updated++;
        } catch {
          toCreate.push({ entityId: c.entityId, fields: c.fields });
        }
      }
    }
  }

  // Batch create in chunks of BATCH_SIZE
  for (let i = 0; i < toCreate.length; i += BATCH_SIZE) {
    const chunk = toCreate.slice(i, i + BATCH_SIZE);
    const resp = await feishu.bitableRequest<{ records?: Array<{ record_id?: string }> }>(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_create`,
      {
        method: "POST",
        body: JSON.stringify({
          records: chunk.map((c) => ({ fields: c.fields })),
        }),
      }
    );
    const createdRecs = resp.records ?? [];
    const createdStates: Array<{ entityId: string; recordId: string }> = [];
    for (let j = 0; j < chunk.length; j++) {
      const rid = createdRecs[j]?.record_id;
      if (rid) {
        createdStates.push({ entityId: chunk[j].entityId, recordId: rid });
      }
      counts.created++;
    }
    await saveSyncStatesBatch(db, entityType, createdStates);
  }
}

function splitCsvField(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((v) => {
        if (typeof v === "string") return [v.trim()];
        if (v && typeof v === "object" && "text" in v) {
          return String((v as { text?: unknown }).text ?? "")
            .split(/[,，\n]/)
            .map((s) => s.trim());
        }
        return [String(v).trim()];
      })
      .filter(Boolean);
  }
  if (typeof value !== "string") return [];
  return value
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractLinkRecordIds(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    const ids: string[] = [];
    for (const item of value) {
      if (typeof item === "string" && item.trim()) {
        ids.push(item.trim());
      } else if (item && typeof item === "object") {
        const recIds = (item as { record_ids?: unknown; link_record_ids?: unknown }).record_ids ??
          (item as { link_record_ids?: unknown }).link_record_ids;
        if (Array.isArray(recIds)) {
          for (const rid of recIds) {
            if (typeof rid === "string" && rid.trim()) ids.push(rid.trim());
          }
        }
      }
    }
    return ids;
  }
  if (typeof value === "object") {
    const recIds =
      (value as { link_record_ids?: unknown; record_ids?: unknown }).link_record_ids ??
      (value as { record_ids?: unknown }).record_ids;
    if (Array.isArray(recIds)) {
      return recIds.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    }
  }
  return [];
}

function normalizeRemoteTimestamp(value: unknown): string {
  if (typeof value === "number") return new Date(value).toISOString();
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return new Date(0).toISOString();
}

export async function syncBitableAll(
  db: D1Database,
  env: Env,
  feishu: FeishuClient
): Promise<{
  papers: SyncCounts;
  users: SyncCounts;
  interests: SyncCounts;
  watchlist: SyncCounts;
  intel?: IntelBitableSyncCounts;
}> {
  const empty = (): SyncCounts => ({ created: 0, updated: 0, pulled: 0 });
  const result = {
    papers: empty(),
    users: empty(),
    interests: empty(),
    watchlist: empty(),
  };

  const appToken = env.FEISHU_BITABLE_APP_TOKEN;
  if (!appToken) return result;

  // 1. Sync 《每日论文库》 (D1 -> Bitable in batches of 20, paginated across all papers)
  if (env.BITABLE_PAPERS_TABLE_ID) {
    const paperItems: PendingUpsert[] = [];
    let offset = 0;
    while (true) {
      const page = await queryPapersWithStats(db, { limit: 200, offset });
      if (page.length === 0) break;
      for (const p of page) {
        paperItems.push({
          entityId: p.paper_id,
          fields: {
            paper_id: p.paper_id,
            发布日期: p.published_date,
            研究方向: p.topic,
            中文标题: p.title_zh,
            来源: p.source_type === "manual" ? "人工提交" : "自动精选",
            阅读链接: p.site_url,
            浏览人数: p.open_users,
            精读人数: p.finish_users,
            推荐数: p.upvotes,
          },
        });
      }
      if (page.length < 200) break;
      offset += 200;
    }
    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_PAPERS_TABLE_ID,
      "paper",
      paperItems,
      result.papers
    );
  }

  // 2. Sync 《成员阅读榜》 (D1 -> Bitable in batches of 20)
  if (env.BITABLE_USERS_TABLE_ID) {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const { results: userRows } = await db
      .prepare(
        `SELECT
           r.open_id,
           COALESCE(u.name, r.open_id) AS name,
           SUM(CASE WHEN r.event_type = 'open' AND r.first_at >= ? THEN 1 ELSE 0 END) AS week_open,
           SUM(CASE WHEN r.event_type = 'finish' AND r.first_at >= ? THEN 1 ELSE 0 END) AS week_finish,
           SUM(CASE WHEN r.event_type = 'open' AND r.first_at >= ? THEN 1 ELSE 0 END) AS month_open,
           SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS total_open,
           MAX(r.last_at) AS last_active_at
         FROM read_events r
         LEFT JOIN users u ON u.open_id = r.open_id
         WHERE r.open_id != 'anonymous'
         GROUP BY r.open_id`
      )
      .bind(weekAgo, weekAgo, monthAgo)
      .all<{
        open_id: string;
        name: string;
        week_open: number;
        week_finish: number;
        month_open: number;
        total_open: number;
        last_active_at: string;
      }>();

    const userItems: PendingUpsert[] = [];
    for (const u of userRows) {
      const fav = await db
        .prepare(
          `SELECT p.topic, COUNT(*) AS cnt
           FROM read_events r JOIN papers p ON p.paper_id = r.paper_id
           WHERE r.open_id = ?
           GROUP BY p.topic ORDER BY cnt DESC LIMIT 1`
        )
        .bind(u.open_id)
        .first<{ topic: string }>();

      userItems.push({
        entityId: u.open_id,
        fields: {
          open_id: u.open_id,
          成员姓名: u.name,
          本周浏览: Number(u.week_open ?? 0),
          本周精读: Number(u.week_finish ?? 0),
          本月累计: Number(u.month_open ?? 0),
          历史累计: Number(u.total_open ?? 0),
          最近阅读时间: u.last_active_at,
          最常看方向: fav?.topic ?? "暂无",
        },
      });
    }

    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_USERS_TABLE_ID,
      "user_stat",
      userItems,
      result.users
    );
  }

  // 3. Bidirectional sync 《关注学者与机构》 (D1 <-> Bitable by updated_at)
  // Pre-fetch 《关注方向配置》 records so we can resolve DuplexLink record_ids <-> topic names
  const interestRecords = env.BITABLE_INTERESTS_TABLE_ID
    ? await listAllRecords(feishu, appToken, env.BITABLE_INTERESTS_TABLE_ID)
    : [];
  const interestNameByRecId = new Map<string, string>();
  for (const ir of interestRecords) {
    const nm = String(ir.fields["名称"] ?? "").trim();
    if (nm) interestNameByRecId.set(ir.record_id, nm);
  }

  if (env.BITABLE_WATCHLIST_TABLE_ID) {
    const remoteRecords = await listAllRecords(feishu, appToken, env.BITABLE_WATCHLIST_TABLE_ID);
    const { results: localRows } = await db
      .prepare("SELECT * FROM tracked_entities")
      .all<TrackedEntityRow>();
    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteById = new Map<string, BitableRecord>();
    const watchlistWrites: PendingUpsert[] = [];

    for (const rec of remoteRecords) {
      const name = String(rec.fields["英文匹配名"] ?? "").trim();
      const displayName = String(rec.fields["展示名称"] ?? name).trim();
      if (!name) continue;

      const kindRaw = String(rec.fields["类型"] ?? "author").trim().toLowerCase();
      const kind: "author" | "affiliation" =
        kindRaw === "affiliation" || kindRaw === "org" || kindRaw === "机构"
          ? "affiliation"
          : "author";

      let id = String(rec.fields["id"] ?? "").trim();
      const missingRemoteId = !id;
      if (missingRemoteId) {
        const prefix = kind === "affiliation" ? "org" : "author";
        id = `${prefix}-${slugifyInterestId(name)}`;
      }

      const remoteUpdated = normalizeRemoteTimestamp(rec.fields["更新时间"]);
      const local = localMap.get(id);
      const statusRaw = String(rec.fields["状态"] ?? "active").trim().toLowerCase();
      const remoteStatus: "active" | "disabled" = statusRaw === "disabled" ? "disabled" : "active";
      const sourceRaw = String(rec.fields["来源"] ?? "manual").trim().toLowerCase();
      const remoteSource: "preset" | "manual" = sourceRaw === "preset" ? "preset" : "manual";
      const selectTopics = splitCsvField(rec.fields["所属领域"]);
      const linkedTopics = extractLinkRecordIds(rec.fields["关联领域方向"])
        .map((rid) => interestNameByRecId.get(rid) ?? "")
        .filter(Boolean);
      const topics = Array.from(new Set([...selectTopics, ...linkedTopics]));
      const aliases = splitCsvField(rec.fields["别名"]);
      const affiliation = String(rec.fields["所属单位"] ?? "").trim();
      const defaultBoost = kind === "affiliation" ? 1.2 : 2.5;
      const boost = Number(rec.fields["加权分"] ?? defaultBoost) || defaultBoost;
      const effectiveUpdated =
        Date.parse(remoteUpdated) > 0 ? remoteUpdated : new Date().toISOString();

      remoteById.set(id, {
        record_id: rec.record_id,
        fields: { ...rec.fields, id, 更新时间: effectiveUpdated },
      });

      if (!local || Date.parse(remoteUpdated) > Date.parse(local.updated_at)) {
        await db
          .prepare(
            `INSERT INTO tracked_entities (
               id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               kind = excluded.kind,
               name = excluded.name,
               display_name = excluded.display_name,
               aliases_json = excluded.aliases_json,
               affiliation = excluded.affiliation,
               topics_json = excluded.topics_json,
               boost = excluded.boost,
               status = excluded.status,
               source = excluded.source,
               updated_at = excluded.updated_at`
          )
          .bind(
            id,
            kind,
            name,
            displayName || name,
            JSON.stringify(aliases),
            affiliation,
            JSON.stringify(topics),
            boost,
            remoteStatus,
            remoteSource,
            effectiveUpdated
          )
          .run();
        result.watchlist.pulled++;

        if (missingRemoteId) {
          watchlistWrites.push({
            entityId: id,
            recordId: rec.record_id,
            fields: { id, 更新时间: effectiveUpdated },
          });
        } else {
          await saveSyncState(db, "watchlist", id, rec.record_id);
        }
      }
    }

    const { results: refreshedWatchlist } = await db
      .prepare("SELECT * FROM tracked_entities")
      .all<TrackedEntityRow>();
    const alreadyQueuedWatch = new Set(watchlistWrites.map((w) => w.entityId));

    for (const row of refreshedWatchlist) {
      if (alreadyQueuedWatch.has(row.id)) continue;
      const dto = serializeTrackedEntity(row);
      const remote = remoteById.get(dto.id);
      const remoteUpdated = remote ? normalizeRemoteTimestamp(remote.fields["更新时间"]) : "";
      const remoteSelectTopics = remote ? splitCsvField(remote.fields["所属领域"]) : [];
      const topicsMissingOnRemote =
        dto.topics.length > 0 &&
        JSON.stringify([...dto.topics].sort()) !== JSON.stringify([...remoteSelectTopics].sort());
      if (!remote || Date.parse(dto.updated_at) > Date.parse(remoteUpdated) || topicsMissingOnRemote) {
        watchlistWrites.push({
          entityId: dto.id,
          recordId: remote?.record_id,
          fields: {
            id: dto.id,
            类型: dto.kind,
            英文匹配名: dto.name,
            展示名称: dto.display_name,
            所属领域: dto.topics,
            所属单位: dto.affiliation,
            别名: dto.aliases.join(","),
            加权分: dto.boost,
            状态: dto.status,
            来源: dto.source,
            更新时间: dto.updated_at,
          },
        });
      }
    }

    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_WATCHLIST_TABLE_ID,
      "watchlist",
      watchlistWrites,
      result.watchlist
    );
  }

  // Build active watchlist record_id map per topic so 《关注方向配置》 populates DuplexLink 《关注专家与机构》
  const { results: watchStateRows } = await db
    .prepare("SELECT entity_id, bitable_record_id FROM sync_state WHERE entity_type = 'watchlist'")
    .all<{ entity_id: string; bitable_record_id: string }>();
  const watchRecIdByEntityId = new Map(watchStateRows.map((s) => [s.entity_id, s.bitable_record_id]));

  const { results: activeWatchRows } = await db
    .prepare("SELECT * FROM tracked_entities WHERE status = 'active' ORDER BY kind ASC, boost DESC, name ASC")
    .all<TrackedEntityRow>();
  const expertRecIdsByTopic = new Map<string, string[]>();
  for (const row of activeWatchRows) {
    const dto = serializeTrackedEntity(row);
    const recId = watchRecIdByEntityId.get(dto.id);
    if (!recId) continue;
    for (const topic of dto.topics) {
      const key = topic.trim().toLowerCase();
      if (!key) continue;
      const list = expertRecIdsByTopic.get(key) ?? [];
      if (!list.includes(recId)) {
        list.push(recId);
      }
      expertRecIdsByTopic.set(key, list);
    }
  }

  // 4. Bidirectional sync 《关注方向配置》 (D1 <-> Bitable by updated_at)
  if (env.BITABLE_INTERESTS_TABLE_ID) {
    const remoteRecords = interestRecords;
    const { results: localRows } = await db
      .prepare("SELECT * FROM interests")
      .all<InterestRow>();
    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteById = new Map<string, BitableRecord>();
    const interestWrites: PendingUpsert[] = [];

    for (const rec of remoteRecords) {
      const name = String(rec.fields["名称"] ?? "").trim();
      if (!name) continue;
      let id = String(rec.fields["id"] ?? "").trim();
      const missingRemoteId = !id;
      if (missingRemoteId) {
        id = slugifyInterestId(name);
      }

      const remoteUpdated = normalizeRemoteTimestamp(rec.fields["更新时间"]);
      const local = localMap.get(id);
      const remoteStatusRaw = String(rec.fields["状态"] ?? "active").trim();
      const remoteStatus =
        remoteStatusRaw === "disabled" || remoteStatusRaw === "suggested"
          ? remoteStatusRaw
          : "active";
      const remoteSourceRaw = String(rec.fields["来源"] ?? "manual").trim();
      const remoteSource =
        remoteSourceRaw === "preset" || remoteSourceRaw === "auto"
          ? remoteSourceRaw
          : "manual";
      const categories = splitCsvField(rec.fields["arXiv分类"]);
      const keywords = splitCsvField(rec.fields["关键词"]);
      const weight = Number(rec.fields["权重"] ?? 1.0) || 1.0;

      const effectiveUpdated =
        Date.parse(remoteUpdated) > 0 ? remoteUpdated : new Date().toISOString();

      // Update remote record reference with normalized timestamp so push loop won't double-PUT
      remoteById.set(id, {
        record_id: rec.record_id,
        fields: { ...rec.fields, id, 更新时间: effectiveUpdated },
      });

      if (!local || Date.parse(remoteUpdated) > Date.parse(local.updated_at)) {
        await db
          .prepare(
            `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               categories_json = excluded.categories_json,
               keywords_json = excluded.keywords_json,
               weight = excluded.weight,
               status = excluded.status,
               source = excluded.source,
               updated_at = excluded.updated_at`
          )
          .bind(
            id,
            name,
            JSON.stringify(categories.length ? categories : ["cs.AI"]),
            JSON.stringify(keywords),
            weight,
            remoteStatus,
            remoteSource,
            effectiveUpdated
          )
          .run();
        result.interests.pulled++;

        if (missingRemoteId) {
          interestWrites.push({
            entityId: id,
            recordId: rec.record_id,
            fields: { id, 更新时间: effectiveUpdated },
          });
        } else {
          await saveSyncState(db, "interest", id, rec.record_id);
        }
      }
    }

    const { results: refreshedLocal } = await db
      .prepare("SELECT * FROM interests")
      .all<InterestRow>();
    const alreadyQueued = new Set(interestWrites.map((w) => w.entityId));

    for (const row of refreshedLocal) {
      if (alreadyQueued.has(row.id)) continue;
      const dto = serializeInterest(row);
      const remote = remoteById.get(dto.id);
      const remoteUpdated = remote ? normalizeRemoteTimestamp(remote.fields["更新时间"]) : "";
      const linkedRecIds = Array.from(
        new Set([
          ...(expertRecIdsByTopic.get(dto.name.trim().toLowerCase()) ?? []),
          ...(expertRecIdsByTopic.get(dto.id.trim().toLowerCase()) ?? []),
        ])
      ).slice(0, MAX_LINKED_RECORDS);
      const remoteLinkedRecIds = remote
        ? extractLinkRecordIds(remote.fields["关注专家与机构"])
        : [];
      const linksChanged =
        JSON.stringify([...linkedRecIds].sort()) !== JSON.stringify([...remoteLinkedRecIds].sort());
      if (!remote || Date.parse(dto.updated_at) > Date.parse(remoteUpdated) || linksChanged) {
        const fields: Record<string, unknown> = {
          id: dto.id,
          名称: dto.name,
          arXiv分类: dto.categories.join(","),
          关键词: dto.keywords.join(","),
          权重: dto.weight,
          状态: dto.status,
          来源: dto.source,
          更新时间: dto.updated_at,
        };
        if (linkedRecIds.length > 0 || remoteLinkedRecIds.length > 0) {
          fields["关注专家与机构"] = linkedRecIds;
        }
        interestWrites.push({
          entityId: dto.id,
          recordId: remote?.record_id,
          fields,
        });
      }
    }

    await batchUpsertRecords(
      db,
      feishu,
      appToken,
      env.BITABLE_INTERESTS_TABLE_ID,
      "interest",
      interestWrites,
      result.interests
    );
  }

  let intel: IntelBitableSyncCounts | undefined;
  if (env.BITABLE_INTEL_SOURCES_TABLE_ID || env.BITABLE_INTEL_GRANTS_TABLE_ID) {
    intel = await syncIntelBitableTables(db, env, feishu);
  }

  return intel ? { ...result, intel } : result;
}
