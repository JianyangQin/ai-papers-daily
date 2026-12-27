import { safeJsonParse } from "./types.js";

export interface SynthesisConvergence {
  title: string;
  streams: string[];
  evidence: string;
  analysis_zh: string;
}

export interface SynthesisBlindspot {
  domain: string;
  signal_zh: string;
  gap_zh: string;
  action_zh: string;
}

export interface SynthesisRecommendation {
  kind: "research" | "grant" | "career";
  title: string;
  rationale_zh: string;
  priority: "high" | "medium";
  refs?: Array<{ label: string; url: string }>;
}

export interface RadarPoint {
  topic: string;
  academic_score: number;
  industry_score: number;
  papers: number;
  trends: number;
  grants: number;
  jobs: number;
  quadrant: string;
  note_zh: string;
}

export interface IntelSynthesisRow {
  id: string;
  report_date: string;
  headline_zh: string;
  executive_summary_zh: string;
  convergences_json: string;
  blindspots_json: string;
  recommendations_json: string;
  radar_points_json: string;
  created_at: string;
}

export interface IntelSynthesisDTO {
  id: string;
  report_date: string;
  headline_zh: string;
  executive_summary_zh: string;
  convergences: SynthesisConvergence[];
  blindspots: SynthesisBlindspot[];
  recommendations: SynthesisRecommendation[];
  radar_points: RadarPoint[];
  created_at: string;
}

export interface SynthesisInput {
  report_date: string;
  headline_zh: string;
  executive_summary_zh: string;
  convergences?: SynthesisConvergence[];
  blindspots?: SynthesisBlindspot[];
  recommendations?: SynthesisRecommendation[];
  radar_points?: RadarPoint[];
}

export function serializeSynthesis(row: IntelSynthesisRow): IntelSynthesisDTO {
  return {
    id: row.id,
    report_date: row.report_date,
    headline_zh: row.headline_zh,
    executive_summary_zh: row.executive_summary_zh,
    convergences: safeJsonParse<SynthesisConvergence[]>(row.convergences_json, []),
    blindspots: safeJsonParse<SynthesisBlindspot[]>(row.blindspots_json, []),
    recommendations: safeJsonParse<SynthesisRecommendation[]>(row.recommendations_json, []),
    radar_points: safeJsonParse<RadarPoint[]>(row.radar_points_json, []),
    created_at: row.created_at,
  };
}

export async function upsertSynthesisReport(
  db: D1Database,
  input: SynthesisInput
): Promise<IntelSynthesisDTO> {
  const now = new Date().toISOString();
  const id = `syn_${input.report_date.replace(/-/g, "")}`;

  await db
    .prepare(
      `INSERT INTO intel_synthesis_reports (
         id, report_date, headline_zh, executive_summary_zh,
         convergences_json, blindspots_json, recommendations_json, radar_points_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(report_date) DO UPDATE SET
         headline_zh = excluded.headline_zh,
         executive_summary_zh = excluded.executive_summary_zh,
         convergences_json = excluded.convergences_json,
         blindspots_json = excluded.blindspots_json,
         recommendations_json = excluded.recommendations_json,
         radar_points_json = excluded.radar_points_json,
         created_at = excluded.created_at`
    )
    .bind(
      id,
      input.report_date,
      input.headline_zh,
      input.executive_summary_zh,
      JSON.stringify(input.convergences ?? []),
      JSON.stringify(input.blindspots ?? []),
      JSON.stringify(input.recommendations ?? []),
      JSON.stringify(input.radar_points ?? []),
      now
    )
    .run();

  const row = await db
    .prepare("SELECT * FROM intel_synthesis_reports WHERE report_date = ?")
    .bind(input.report_date)
    .first<IntelSynthesisRow>();
  if (!row) throw new Error(`Failed to read back synthesis report: ${input.report_date}`);
  return serializeSynthesis(row);
}

export async function getLatestSynthesisReport(
  db: D1Database
): Promise<IntelSynthesisDTO | null> {
  const row = await db
    .prepare("SELECT * FROM intel_synthesis_reports ORDER BY report_date DESC LIMIT 1")
    .first<IntelSynthesisRow>();
  return row ? serializeSynthesis(row) : null;
}
