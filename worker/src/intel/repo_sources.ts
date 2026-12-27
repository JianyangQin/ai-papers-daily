import {
  type IntelHealthStatus,
  type IntelSourceDTO,
  type IntelSourceInput,
  type IntelSourceRow,
  type SourceRunReport,
  serializeIntelSource,
  slugifySourceId,
} from "./types.js";

export interface ListSourcesFilter {
  runtime?: string;
  status?: string;
  group?: string;
  channel?: string;
  includeDeleted?: boolean;
}

export async function listIntelSources(
  db: D1Database,
  filter: ListSourcesFilter = {}
): Promise<IntelSourceDTO[]> {
  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (filter.runtime) {
    clauses.push("runtime = ?");
    binds.push(filter.runtime);
  }
  if (filter.status) {
    clauses.push("status = ?");
    binds.push(filter.status);
  } else if (!filter.includeDeleted) {
    clauses.push("status != 'deleted'");
  }
  if (filter.group) {
    clauses.push("category_group = ?");
    binds.push(filter.group);
  }
  if (filter.channel) {
    clauses.push("channel = ?");
    binds.push(filter.channel);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const sql = `SELECT * FROM intel_sources ${where} ORDER BY category_group ASC, weight DESC, name ASC`;
  const { results } = await db.prepare(sql).bind(...binds).all<IntelSourceRow>();
  return results.map(serializeIntelSource);
}

export async function getIntelSource(
  db: D1Database,
  id: string
): Promise<IntelSourceDTO | null> {
  const row = await db
    .prepare("SELECT * FROM intel_sources WHERE id = ?")
    .bind(id)
    .first<IntelSourceRow>();
  return row ? serializeIntelSource(row) : null;
}

export async function upsertIntelSource(
  db: D1Database,
  input: IntelSourceInput
): Promise<IntelSourceDTO> {
  const now = new Date().toISOString();
  const id = (input.id || "").trim() || slugifySourceId(input.name);
  const runtime = input.runtime || "cloud";
  const rulesJson = JSON.stringify(input.rules ?? {});
  const topicsJson = JSON.stringify(input.topics ?? []);
  const weight = typeof input.weight === "number" ? input.weight : 1.0;
  const status = input.status || "active";
  const origin = input.source_origin || "api";

  await db
    .prepare(
      `INSERT INTO intel_sources (
         id, category_group, name, adapter, runtime, channel, default_category, region,
         target, rules_json, topics_json, weight, status, source_origin, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category_group = excluded.category_group,
         name = excluded.name,
         adapter = excluded.adapter,
         runtime = excluded.runtime,
         channel = excluded.channel,
         default_category = excluded.default_category,
         region = excluded.region,
         target = excluded.target,
         rules_json = excluded.rules_json,
         topics_json = excluded.topics_json,
         weight = excluded.weight,
         status = excluded.status,
         source_origin = excluded.source_origin,
         updated_at = excluded.updated_at`
    )
    .bind(
      id,
      input.category_group,
      input.name,
      input.adapter,
      runtime,
      input.channel,
      input.default_category,
      (input.region || "全球").trim(),
      input.target,
      rulesJson,
      topicsJson,
      weight,
      status,
      origin,
      now
    )
    .run();

  const saved = await getIntelSource(db, id);
  if (!saved) throw new Error(`Failed to read back intel source: ${id}`);
  return saved;
}

export interface PatchIntelSourceInput {
  category_group?: string;
  name?: string;
  adapter?: string;
  runtime?: string;
  channel?: string;
  default_category?: string;
  region?: string;
  target?: string;
  rules?: Record<string, unknown>;
  topics?: string[];
  weight?: number;
  status?: string;
  etag?: string | null;
  last_cursor?: string | null;
  health_status?: IntelHealthStatus;
  last_error?: string | null;
}

export async function patchIntelSource(
  db: D1Database,
  id: string,
  patch: PatchIntelSourceInput
): Promise<IntelSourceDTO | null> {
  const existing = await getIntelSource(db, id);
  if (!existing) return null;

  const updates: string[] = [];
  const binds: unknown[] = [];

  const simpleFields: Array<[keyof PatchIntelSourceInput, string]> = [
    ["category_group", "category_group"],
    ["name", "name"],
    ["adapter", "adapter"],
    ["runtime", "runtime"],
    ["channel", "channel"],
    ["default_category", "default_category"],
    ["region", "region"],
    ["target", "target"],
    ["weight", "weight"],
    ["status", "status"],
    ["etag", "etag"],
    ["last_cursor", "last_cursor"],
    ["health_status", "health_status"],
    ["last_error", "last_error"],
  ];

  for (const [key, col] of simpleFields) {
    if (patch[key] !== undefined) {
      updates.push(`${col} = ?`);
      binds.push(patch[key]);
    }
  }
  if (patch.rules !== undefined) {
    updates.push("rules_json = ?");
    binds.push(JSON.stringify(patch.rules));
  }
  if (patch.topics !== undefined) {
    updates.push("topics_json = ?");
    binds.push(JSON.stringify(patch.topics));
  }

  if (updates.length === 0) return existing;

  updates.push("updated_at = ?");
  binds.push(new Date().toISOString());
  binds.push(id);

  await db
    .prepare(`UPDATE intel_sources SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...binds)
    .run();

  return getIntelSource(db, id);
}

export async function deleteIntelSource(
  db: D1Database,
  id: string,
  hard = false
): Promise<boolean> {
  if (hard) {
    const res = await db
      .prepare("DELETE FROM intel_sources WHERE id = ?")
      .bind(id)
      .run();
    return Number(res.meta.changes ?? 0) > 0;
  }
  const res = await db
    .prepare("UPDATE intel_sources SET status = 'deleted', updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), id)
    .run();
  return Number(res.meta.changes ?? 0) > 0;
}

export async function applySourceRunReports(
  db: D1Database,
  reports: SourceRunReport[]
): Promise<number> {
  if (!reports || reports.length === 0) return 0;
  const now = new Date().toISOString();
  let updated = 0;

  for (const r of reports) {
    if (!r.source_id) continue;
    if (r.ok) {
      const res = await db
        .prepare(
          `UPDATE intel_sources
           SET last_ok_at = ?,
               last_error = NULL,
               health_status = ?,
               consecutive_failures = 0,
               etag = COALESCE(?, etag),
               last_cursor = COALESCE(?, last_cursor),
               updated_at = ?
           WHERE id = ?`
        )
        .bind(
          now,
          r.health_status || "ok",
          r.etag ?? null,
          r.last_cursor ?? null,
          now,
          r.source_id
        )
        .run();
      if (Number(res.meta.changes ?? 0) > 0) updated += 1;
    } else {
      const health: IntelHealthStatus = r.health_status || "warn";
      const res = await db
        .prepare(
          `UPDATE intel_sources
           SET last_error = ?,
               health_status = ?,
               consecutive_failures = consecutive_failures + 1,
               updated_at = ?
           WHERE id = ?`
        )
        .bind((r.error || "Unknown fetch error").slice(0, 500), health, now, r.source_id)
        .run();
      if (Number(res.meta.changes ?? 0) > 0) updated += 1;
    }
  }
  return updated;
}
