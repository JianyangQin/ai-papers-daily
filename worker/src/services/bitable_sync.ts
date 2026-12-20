import { queryPapersWithStats } from "../routes/papers.js";
import {
  type Env,
  type InterestRow,
  serializeInterest,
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

async function listAllRecords(
  feishu: FeishuClient,
  appToken: string,
  tableId: string
): Promise<BitableRecord[]> {
  const records: BitableRecord[] = [];
  let pageToken = "";
  while (true) {
    const query = pageToken ? `?page_size=200&page_token=${encodeURIComponent(pageToken)}` : "?page_size=200";
    const data = await feishu.bitableRequest<BitableListResponse>(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records${query}`
    );
    records.push(...(data.items ?? []));
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return records;
}

async function upsertRecord(
  db: D1Database,
  feishu: FeishuClient,
  appToken: string,
  tableId: string,
  entityType: "paper" | "user_stat" | "interest",
  entityId: string,
  fields: Record<string, unknown>,
  existingRecordId?: string
): Promise<"created" | "updated"> {
  const now = new Date().toISOString();
  let recordId = existingRecordId;
  if (!recordId) {
    const state = await db
      .prepare("SELECT bitable_record_id FROM sync_state WHERE entity_type = ? AND entity_id = ?")
      .bind(entityType, entityId)
      .first<{ bitable_record_id: string }>();
    recordId = state?.bitable_record_id;
  }

  if (recordId) {
    await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/${recordId}`,
      {
        method: "PUT",
        body: JSON.stringify({ fields }),
      }
    );
    await db
      .prepare(
        `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           bitable_record_id = excluded.bitable_record_id,
           last_synced_at = excluded.last_synced_at`
      )
      .bind(entityType, entityId, recordId, now)
      .run();
    return "updated";
  }

  const created = await feishu.bitableRequest<{ record?: { record_id?: string } }>(
    `/bitable/v1/apps/${appToken}/tables/${tableId}/records`,
    {
      method: "POST",
      body: JSON.stringify({ fields }),
    }
  );
  const newRecordId = created.record?.record_id ?? "";
  if (newRecordId) {
    await db
      .prepare(
        `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           bitable_record_id = excluded.bitable_record_id,
           last_synced_at = excluded.last_synced_at`
      )
      .bind(entityType, entityId, newRecordId, now)
      .run();
  }
  return "created";
}

function splitCsvField(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value !== "string") return [];
  return value
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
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
): Promise<{ papers: SyncCounts; users: SyncCounts; interests: SyncCounts }> {
  const empty = (): SyncCounts => ({ created: 0, updated: 0, pulled: 0 });
  const result = { papers: empty(), users: empty(), interests: empty() };

  const appToken = env.FEISHU_BITABLE_APP_TOKEN;
  if (!appToken) return result;

  // 1. Sync 《每日论文库》 (D1 -> Bitable)
  if (env.BITABLE_PAPERS_TABLE_ID) {
    const papers = await queryPapersWithStats(db, { limit: 200, offset: 0 });
    for (const p of papers) {
      const action = await upsertRecord(
        db,
        feishu,
        appToken,
        env.BITABLE_PAPERS_TABLE_ID,
        "paper",
        p.paper_id,
        {
          paper_id: p.paper_id,
          发布日期: p.published_date,
          研究方向: p.topic,
          中文标题: p.title_zh,
          来源: p.source_type === "manual" ? "人工提交" : "自动精选",
          阅读链接: p.site_url,
          浏览人数: p.open_users,
          精读人数: p.finish_users,
          推荐数: p.upvotes,
        }
      );
      result.papers[action]++;
    }
  }

  // 2. Sync 《成员阅读榜》 (D1 -> Bitable)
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

      const action = await upsertRecord(
        db,
        feishu,
        appToken,
        env.BITABLE_USERS_TABLE_ID,
        "user_stat",
        u.open_id,
        {
          open_id: u.open_id,
          成员姓名: u.name,
          本周浏览: Number(u.week_open ?? 0),
          本周精读: Number(u.week_finish ?? 0),
          本月累计: Number(u.month_open ?? 0),
          历史累计: Number(u.total_open ?? 0),
          最近阅读时间: u.last_active_at,
          最常看方向: fav?.topic ?? "暂无",
        }
      );
      result.users[action]++;
    }
  }

  // 3. Bidirectional sync 《关注方向配置》 (D1 <-> Bitable by updated_at)
  if (env.BITABLE_INTERESTS_TABLE_ID) {
    const remoteRecords = await listAllRecords(feishu, appToken, env.BITABLE_INTERESTS_TABLE_ID);
    const { results: localRows } = await db
      .prepare("SELECT * FROM interests")
      .all<InterestRow>();
    const localMap = new Map(localRows.map((r) => [r.id, r]));
    const remoteById = new Map<string, BitableRecord>();

    for (const rec of remoteRecords) {
      const name = String(rec.fields["名称"] ?? "").trim();
      if (!name) continue;
      let id = String(rec.fields["id"] ?? "").trim();
      const missingRemoteId = !id;
      if (missingRemoteId) {
        id = slugifyInterestId(name);
      }

      remoteById.set(id, rec);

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

      if (!local || Date.parse(remoteUpdated) > Date.parse(local.updated_at)) {
        const effectiveUpdated =
          Date.parse(remoteUpdated) > 0 ? remoteUpdated : new Date().toISOString();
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

        // Always record sync_state mapping; if remote row lacked id, write id back to Bitable
        if (missingRemoteId) {
          await upsertRecord(
            db,
            feishu,
            appToken,
            env.BITABLE_INTERESTS_TABLE_ID,
            "interest",
            id,
            { id, 更新时间: effectiveUpdated },
            rec.record_id
          );
          result.interests.updated++;
        } else {
          await db
            .prepare(
              `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
               VALUES ('interest', ?, ?, ?)
               ON CONFLICT(entity_type, entity_id) DO UPDATE SET
                 bitable_record_id = excluded.bitable_record_id,
                 last_synced_at = excluded.last_synced_at`
            )
            .bind(id, rec.record_id, new Date().toISOString())
            .run();
        }
      }
    }

    // Push D1 interests that are missing remotely or newer locally
    const { results: refreshedLocal } = await db
      .prepare("SELECT * FROM interests")
      .all<InterestRow>();
    for (const row of refreshedLocal) {
      const dto = serializeInterest(row);
      const remote = remoteById.get(dto.id);
      const remoteUpdated = remote ? normalizeRemoteTimestamp(remote.fields["更新时间"]) : "";
      if (!remote || Date.parse(dto.updated_at) > Date.parse(remoteUpdated)) {
        const action = await upsertRecord(
          db,
          feishu,
          appToken,
          env.BITABLE_INTERESTS_TABLE_ID,
          "interest",
          dto.id,
          {
            id: dto.id,
            名称: dto.name,
            arXiv分类: dto.categories.join(","),
            关键词: dto.keywords.join(","),
            权重: dto.weight,
            状态: dto.status,
            来源: dto.source,
            更新时间: dto.updated_at,
          },
          remote?.record_id
        );
        result.interests[action]++;
      }
    }
  }

  return result;
}
