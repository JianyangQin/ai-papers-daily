import {
  type IntelJobSnapshotDTO,
  type IntelJobSnapshotRow,
  type JobPostingSample,
  safeJsonParse,
} from "./types.js";

export interface JobSnapshotInput {
  snapshot_date: string;
  org_id: string;
  org_name: string;
  region?: string;
  channel?: string;
  total_openings: number;
  ai_research_openings?: number;
  role_breakdown?: Record<string, number>;
  top_jobs?: JobPostingSample[];
  trend_summary_zh?: string;
  source_url?: string;
}

export function serializeJobSnapshot(row: IntelJobSnapshotRow): IntelJobSnapshotDTO {
  return {
    id: row.id,
    snapshot_date: row.snapshot_date,
    org_id: row.org_id,
    org_name: row.org_name,
    region: row.region || "全球",
    channel: row.channel || "ats",
    total_openings: row.total_openings,
    ai_research_openings: row.ai_research_openings,
    role_breakdown: safeJsonParse<Record<string, number>>(row.role_breakdown_json, {}),
    top_jobs: safeJsonParse<JobPostingSample[]>(row.top_jobs_json, []),
    trend_summary_zh: row.trend_summary_zh || "",
    source_url: row.source_url || "",
    created_at: row.created_at,
  };
}

export async function ingestJobSnapshots(
  db: D1Database,
  snapshots: JobSnapshotInput[]
): Promise<number> {
  if (!snapshots.length) return 0;
  const now = new Date().toISOString();
  let saved = 0;

  for (const s of snapshots) {
    if (!s.org_id || !s.snapshot_date) continue;
    const id = `job_${s.snapshot_date.replace(/-/g, "")}_${s.org_id}`;
    await db
      .prepare(
        `INSERT INTO intel_job_snapshots (
           id, snapshot_date, org_id, org_name, region, channel,
           total_openings, ai_research_openings, role_breakdown_json,
           top_jobs_json, trend_summary_zh, source_url, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_date, org_id) DO UPDATE SET
           org_name = excluded.org_name,
           region = excluded.region,
           channel = excluded.channel,
           total_openings = excluded.total_openings,
           ai_research_openings = excluded.ai_research_openings,
           role_breakdown_json = excluded.role_breakdown_json,
           top_jobs_json = excluded.top_jobs_json,
           trend_summary_zh = excluded.trend_summary_zh,
           source_url = excluded.source_url,
           created_at = excluded.created_at`
      )
      .bind(
        id,
        s.snapshot_date,
        s.org_id,
        s.org_name,
        s.region || "全球",
        s.channel || "ats",
        s.total_openings,
        s.ai_research_openings ?? s.total_openings,
        JSON.stringify(s.role_breakdown ?? {}),
        JSON.stringify((s.top_jobs ?? []).slice(0, 12)),
        s.trend_summary_zh || "",
        s.source_url || "",
        now
      )
      .run();
    saved += 1;
  }
  return saved;
}

export async function listLatestJobSnapshots(db: D1Database): Promise<IntelJobSnapshotDTO[]> {
  // Latest snapshot per org_id
  const { results } = await db
    .prepare(
      `SELECT j.* FROM intel_job_snapshots j
       INNER JOIN (
         SELECT org_id, MAX(snapshot_date) AS max_date
         FROM intel_job_snapshots
         GROUP BY org_id
       ) latest ON j.org_id = latest.org_id AND j.snapshot_date = latest.max_date
       ORDER BY j.total_openings DESC`
    )
    .all<IntelJobSnapshotRow>();
  return results.map(serializeJobSnapshot);
}
