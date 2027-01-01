import type { FeishuClient } from "../services/feishu_api.js";
import type { Env } from "../types.js";
import { listIntelItems, patchIntelItem } from "./repo_items.js";
import { listIntelSources, upsertIntelSource } from "./repo_sources.js";
import {
  type IntelAdapter,
  type IntelCategory,
  type IntelChannel,
  type IntelRuntime,
  type IntelSourceStatus,
  type IntelTrackingStatus,
  safeJsonParse,
  slugifySourceId,
} from "./types.js";

export interface IntelBitableSyncCounts {
  sources: { created: number; updated: number; pulled: number };
  grants: { created: number; updated: number; pulled: number };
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

const VALID_ADAPTERS = new Set<IntelAdapter>([
  "rss",
  "html_list",
  "chaspark",
  "ccf_ddl",
  "web_search",
  "twitter",
  "xhs",
  "jobs_ats",
  "jobs_boss",
]);
const VALID_CATEGORIES = new Set<IntelCategory>([
  "grant",
  "talent",
  "demand",
  "trend",
  "policy",
  "deadline",
]);
const VALID_STATUSES = new Set<IntelSourceStatus>(["active", "paused", "deleted"]);
const VALID_TRACKING = new Set<IntelTrackingStatus>([
  "unreviewed",
  "interested",
  "applying",
  "submitted",
  "ignored",
]);

const HEALTH_LABEL: Record<string, string> = {
  idle: "待运行",
  ok: "正常",
  warn: "连续失败告警",
  blocked_robots: "robots跳过",
  auth_needed: "待登录刷新",
};

const TRACKING_TO_ZH: Record<IntelTrackingStatus, string> = {
  unreviewed: "未评估",
  interested: "关注中",
  applying: "拟申报",
  submitted: "已提交",
  ignored: "忽略",
};

const ZH_TO_TRACKING: Record<string, IntelTrackingStatus> = {
  未评估: "unreviewed",
  关注中: "interested",
  拟申报: "applying",
  已提交: "submitted",
  忽略: "ignored",
  unreviewed: "unreviewed",
  interested: "interested",
  applying: "applying",
  submitted: "submitted",
  ignored: "ignored",
};

function fieldText(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val.trim();
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) {
    return val
      .map((v) => (typeof v === "object" && v && "text" in v ? String((v as { text?: unknown }).text ?? "") : String(v)))
      .join(",")
      .trim();
  }
  if (typeof val === "object" && "link" in val) {
    return String((val as { link?: unknown }).link ?? "").trim();
  }
  return "";
}

async function listAllBitableRecords(
  feishu: FeishuClient,
  appToken: string,
  tableId: string
): Promise<BitableRecord[]> {
  const records: BitableRecord[] = [];
  let pageToken = "";
  while (true) {
    const q = pageToken
      ? `?page_size=500&page_token=${encodeURIComponent(pageToken)}`
      : "?page_size=500";
    const data = await feishu.bitableRequest<BitableListResponse>(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records${q}`
    );
    records.push(...(data.items ?? []));
    if (!data.has_more || !data.page_token) break;
    pageToken = data.page_token;
  }
  return records;
}

interface PendingRow {
  entityId: string;
  fields: Record<string, unknown>;
  recordId?: string;
}

async function batchUpsertIntelRows(
  db: D1Database,
  feishu: FeishuClient,
  appToken: string,
  tableId: string,
  entityType: "intel_source" | "intel_grant",
  rows: PendingRow[],
  counts: { created: number; updated: number }
): Promise<void> {
  if (rows.length === 0) return;
  const toCreate = rows.filter((r) => !r.recordId);
  const toUpdate = rows.filter((r): r is PendingRow & { recordId: string } => Boolean(r.recordId));
  const now = new Date().toISOString();

  for (let i = 0; i < toUpdate.length; i += 100) {
    const chunk = toUpdate.slice(i, i + 100);
    await feishu.bitableRequest(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_update`,
      {
        method: "POST",
        body: JSON.stringify({
          records: chunk.map((c) => ({ record_id: c.recordId, fields: c.fields })),
        }),
      }
    );
    counts.updated += chunk.length;
    await db.batch(
      chunk.map((c) =>
        db
          .prepare(
            `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET
               bitable_record_id = excluded.bitable_record_id,
               last_synced_at = excluded.last_synced_at`
          )
          .bind(entityType, c.entityId, c.recordId, now)
      )
    );
  }

  for (let i = 0; i < toCreate.length; i += 100) {
    const chunk = toCreate.slice(i, i + 100);
    const resp = await feishu.bitableRequest<{ records?: Array<{ record_id?: string }> }>(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records/batch_create`,
      {
        method: "POST",
        body: JSON.stringify({ records: chunk.map((c) => ({ fields: c.fields })) }),
      }
    );
    const createdRecs = resp.records ?? [];
    const stmts: D1PreparedStatement[] = [];
    for (let j = 0; j < chunk.length; j++) {
      const rid = createdRecs[j]?.record_id;
      if (rid) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO sync_state (entity_type, entity_id, bitable_record_id, last_synced_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(entity_type, entity_id) DO UPDATE SET
                 bitable_record_id = excluded.bitable_record_id,
                 last_synced_at = excluded.last_synced_at`
            )
            .bind(entityType, chunk[j].entityId, rid, now)
        );
      }
      counts.created += 1;
    }
    if (stmts.length > 0) await db.batch(stmts);
  }
}

function parseTopicsList(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function syncIntelBitableTables(
  db: D1Database,
  env: Env,
  feishu: FeishuClient
): Promise<IntelBitableSyncCounts> {
  const counts: IntelBitableSyncCounts = {
    sources: { created: 0, updated: 0, pulled: 0 },
    grants: { created: 0, updated: 0, pulled: 0 },
  };
  const appToken = env.FEISHU_BITABLE_APP_TOKEN;
  if (!appToken) return counts;

  // 1. Bidirectional sync: 《情报监控源配置》
  if (env.BITABLE_INTEL_SOURCES_TABLE_ID) {
    const tableId = env.BITABLE_INTEL_SOURCES_TABLE_ID;
    const remoteRecords = await listAllBitableRecords(feishu, appToken, tableId);
    const localSources = await listIntelSources(db, { includeDeleted: true });
    const localMap = new Map(localSources.map((s) => [s.id, s]));
    const remoteById = new Map<string, BitableRecord>();

    // Pull additions & edits from Bitable into D1
    for (const rec of remoteRecords) {
      const name = fieldText(rec.fields["监控源名称"]);
      const target = fieldText(rec.fields["目标地址或账号或关键词"]);
      if (!name || !target) continue;

      const id = fieldText(rec.fields["源ID"]) || slugifySourceId(name);
      remoteById.set(id, rec);

      const rawAdapter = fieldText(rec.fields["适配器"]) as IntelAdapter;
      const adapter: IntelAdapter = VALID_ADAPTERS.has(rawAdapter) ? rawAdapter : "rss";
      const rawCat = fieldText(rec.fields["默认情报类别"]) as IntelCategory;
      const defaultCategory: IntelCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : "trend";
      const runtime: IntelRuntime = fieldText(rec.fields["运行通道"]) === "local" ? "local" : "cloud";
      const rawStatus = fieldText(rec.fields["状态"]) as IntelSourceStatus;
      const status: IntelSourceStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : "active";
      const group = fieldText(rec.fields["分类组"]) || "4_全球大厂与实验室博客";
      const channel = (fieldText(rec.fields["渠道"]) ||
        (adapter === "twitter"
          ? "twitter"
          : adapter === "xhs"
            ? "xiaohongshu"
            : group.startsWith("1_")
              ? "gov"
              : group.startsWith("6_")
                ? "wechat"
                : "blog")) as IntelChannel;
      const weightVal = Number(rec.fields["权重"]);
      const weight = Number.isFinite(weightVal) && weightVal > 0 ? weightVal : 1.0;
      const rules = safeJsonParse<Record<string, unknown>>(
        fieldText(rec.fields["过滤与解析规则JSON"]),
        {}
      );
      const topics = parseTopicsList(fieldText(rec.fields["绑定研究方向"]));

      const existing = localMap.get(id);
      // Only pull remote edits for newly created rows in Bitable or rows already owned by Bitable
      // (prevents stale Bitable copies from reverting API/seed URL fixes like gov-nsfc-guides)
      const isBitableOwned = !existing || existing.source_origin === "bitable";
      const remoteChanged =
        isBitableOwned &&
        (!existing ||
          existing.name !== name ||
          existing.target !== target ||
          existing.status !== status ||
          existing.category_group !== group ||
          existing.weight !== weight);
      const statusToggled = Boolean(existing && !isBitableOwned && existing.status !== status);

      if (remoteChanged) {
        const saved = await upsertIntelSource(db, {
          id,
          category_group: group,
          name,
          adapter,
          runtime,
          channel,
          default_category: defaultCategory,
          target,
          rules,
          topics,
          weight,
          status,
          source_origin: "bitable",
        });
        localMap.set(id, saved);
        counts.sources.pulled += 1;
      } else if (statusToggled && existing) {
        const saved = await upsertIntelSource(db, {
          ...existing,
          status,
        });
        localMap.set(id, saved);
        counts.sources.pulled += 1;
      }
    }

    // Push D1 sources (including read-only health & last_ok_at) back to Bitable in batch
    const pendingSources: PendingRow[] = [];
    for (const src of localMap.values()) {
      if (src.status === "deleted" && !remoteById.has(src.id)) continue;
      const remote = remoteById.get(src.id);
      pendingSources.push({
        entityId: src.id,
        recordId: remote?.record_id,
        fields: {
          源ID: src.id,
          分类组: src.category_group,
          监控源名称: src.name,
          适配器: src.adapter,
          运行通道: src.runtime,
          默认情报类别: src.default_category,
          目标地址或账号或关键词: src.target,
          过滤与解析规则JSON: JSON.stringify(src.rules),
          绑定研究方向: src.topics.join(", "),
          权重: src.weight,
          状态: src.status,
          最近成功时间: src.last_ok_at || "",
          健康状态: HEALTH_LABEL[src.health_status] || src.health_status,
        },
      });
    }
    await batchUpsertIntelRows(
      db,
      feishu,
      appToken,
      tableId,
      "intel_source",
      pendingSources,
      counts.sources
    );
  }

  // 2. Two-way tracking sync: 《可申报项目与需求池》
  if (env.BITABLE_INTEL_GRANTS_TABLE_ID) {
    const tableId = env.BITABLE_INTEL_GRANTS_TABLE_ID;
    const remoteRecords = await listAllBitableRecords(feishu, appToken, tableId);
    const remoteByItemId = new Map<string, BitableRecord>();

    for (const rec of remoteRecords) {
      const itemId = fieldText(rec.fields["情报ID"]);
      if (!itemId) continue;
      remoteByItemId.set(itemId, rec);

      const statusText = fieldText(rec.fields["团队跟进状态"]);
      const mapped = ZH_TO_TRACKING[statusText];
      if (mapped && VALID_TRACKING.has(mapped)) {
        const updated = await patchIntelItem(db, itemId, { tracking_status: mapped });
        if (updated) counts.grants.pulled += 1;
      }
    }

    const grants = await listIntelItems(db, { category: "grant", limit: 100 });
    const talents = await listIntelItems(db, { category: "talent", limit: 60 });
    const demands = await listIntelItems(db, { category: "demand", limit: 50 });
    const todayMs = Date.now();
    const pendingGrants: PendingRow[] = [];

    for (const item of [...grants, ...talents, ...demands]) {
      const daysLeft = item.deadline_at
        ? Math.ceil((Date.parse(item.deadline_at) - todayMs) / 86400_000)
        : null;
      const remote = remoteByItemId.get(item.id);
      const catLabel =
        item.category === "grant"
          ? "项目申报"
          : item.category === "talent"
            ? "人才帽子"
            : "产业需求/悬赏";
      pendingGrants.push({
        entityId: item.id,
        recordId: remote?.record_id,
        fields: {
          情报ID: item.id,
          类别: catLabel,
          项目标题: `[${item.region}] ${item.title_zh}`,
          资助或发榜方: item.funder || item.author_or_org,
          经费额度: item.funding_amount || "",
          截止日期: item.deadline_at || "",
          剩余天数: daysLeft !== null ? String(daysLeft) : "",
          匹配方向: item.topics.join(", "),
          立项启示: item.takeaway_zh || item.summary_zh.slice(0, 140),
          原文链接: item.primary_url,
          团队跟进状态: TRACKING_TO_ZH[item.tracking_status] || "未评估",
        },
      });
    }
    await batchUpsertIntelRows(
      db,
      feishu,
      appToken,
      tableId,
      "intel_grant",
      pendingGrants,
      counts.grants
    );
  }

  return counts;
}
