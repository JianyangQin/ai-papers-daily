export type IntelAdapter =
  | "rss"
  | "html_list"
  | "chaspark"
  | "ccf_ddl"
  | "web_search"
  | "gov_policy"
  | "hackernews"
  | "twitter"
  | "xhs"
  | "zhihu"
  | "bilibili"
  | "jianyu"
  | "douyin"
  | "jobs_ats"
  | "jobs_boss";

export type IntelRuntime = "cloud" | "local";
export type IntelChannel =
  | "gov"
  | "enterprise"
  | "blog"
  | "wechat"
  | "twitter"
  | "xiaohongshu"
  | "zhihu"
  | "bilibili"
  | "douyin"
  | "procurement"
  | "hackernews"
  | "github"
  | "web"
  | "jobs";

export type IntelCategory = "grant" | "talent" | "demand" | "trend" | "policy" | "deadline";
export type IntelScope = "core" | "frontier";
export type IntelSourceStatus = "active" | "paused" | "deleted";
export type IntelHealthStatus = "idle" | "ok" | "warn" | "blocked_robots" | "auth_needed";
export type IntelTrackingStatus = "unreviewed" | "interested" | "applying" | "submitted" | "ignored";

export interface IntelSourceRow {
  id: string;
  category_group: string;
  name: string;
  adapter: IntelAdapter;
  runtime: IntelRuntime;
  channel: IntelChannel;
  default_category: IntelCategory;
  region: string;
  target: string;
  rules_json: string;
  topics_json: string;
  weight: number;
  status: IntelSourceStatus;
  source_origin: "preset" | "api" | "bitable";
  etag: string | null;
  last_cursor: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  health_status: IntelHealthStatus;
  consecutive_failures: number;
  updated_at: string;
}

export interface IntelSourceDTO {
  id: string;
  category_group: string;
  name: string;
  adapter: IntelAdapter;
  runtime: IntelRuntime;
  channel: IntelChannel;
  default_category: IntelCategory;
  region: string;
  target: string;
  rules: Record<string, unknown>;
  topics: string[];
  weight: number;
  status: IntelSourceStatus;
  source_origin: "preset" | "api" | "bitable";
  etag: string | null;
  last_cursor: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  health_status: IntelHealthStatus;
  consecutive_failures: number;
  updated_at: string;
}

export interface IntelSourceInput {
  id?: string;
  category_group: string;
  name: string;
  adapter: IntelAdapter;
  runtime?: IntelRuntime;
  channel: IntelChannel;
  default_category: IntelCategory;
  region?: string;
  target: string;
  rules?: Record<string, unknown>;
  topics?: string[];
  weight?: number;
  status?: IntelSourceStatus;
  source_origin?: "preset" | "api" | "bitable";
}

export interface SourceRunReport {
  source_id: string;
  ok: boolean;
  health_status?: IntelHealthStatus;
  error?: string | null;
  etag?: string | null;
  last_cursor?: string | null;
}

export interface CorroboratingSource {
  source_id: string;
  name: string;
  url: string;
  channel: string;
  published_at: string;
}

export interface IntelItemRow {
  id: string;
  url_hash: string;
  category: IntelCategory;
  sub_type: string;
  title_raw: string;
  title_zh: string;
  summary_zh: string;
  takeaway_zh: string;
  primary_url: string;
  archive_md_path: string | null;
  source_id: string;
  channel: string;
  region: string;
  scope: IntelScope;
  author_or_org: string;
  published_at: string;
  funder: string | null;
  funding_amount: string | null;
  deadline_at: string | null;
  eligibility: string | null;
  tracking_status: IntelTrackingStatus;
  topics_json: string;
  entities_json: string;
  related_paper_ids_json: string;
  sources_json: string;
  metrics_json: string;
  score: number;
  feishu_notified: number;
  created_at: string;
  updated_at: string;
}

export interface IntelItemDTO {
  id: string;
  url_hash: string;
  category: IntelCategory;
  sub_type: string;
  title_raw: string;
  title_zh: string;
  summary_zh: string;
  takeaway_zh: string;
  primary_url: string;
  archive_md_path: string | null;
  source_id: string;
  channel: string;
  region: string;
  scope: IntelScope;
  author_or_org: string;
  published_at: string;
  funder: string | null;
  funding_amount: string | null;
  deadline_at: string | null;
  eligibility: string | null;
  tracking_status: IntelTrackingStatus;
  topics: string[];
  entities: string[];
  related_paper_ids: string[];
  sources: CorroboratingSource[];
  metrics: Record<string, number>;
  score: number;
  feishu_notified: boolean;
  created_at: string;
  updated_at: string;
}

export interface IntelIngestItemInput {
  id?: string;
  url_hash: string;
  merge_into_item_id?: string | null;
  dropped_only?: boolean;
  category: IntelCategory;
  sub_type?: string;
  title_raw: string;
  title_zh: string;
  summary_zh: string;
  takeaway_zh?: string;
  primary_url: string;
  archive_md_path?: string | null;
  source_id: string;
  source_name?: string;
  channel: string;
  region?: string;
  scope?: IntelScope;
  author_or_org?: string;
  published_at: string;
  funder?: string | null;
  funding_amount?: string | null;
  deadline_at?: string | null;
  eligibility?: string | null;
  topics?: string[];
  entities?: string[];
  related_paper_ids?: string[];
  sources?: CorroboratingSource[];
  metrics?: Record<string, number>;
  score?: number;
}

export interface JobPostingSample {
  title: string;
  location: string;
  department: string;
  url: string;
  role_type: string;
  summary_zh?: string;
}

export interface IntelJobSnapshotRow {
  id: string;
  snapshot_date: string;
  org_id: string;
  org_name: string;
  region: string;
  channel: string;
  total_openings: number;
  ai_research_openings: number;
  role_breakdown_json: string;
  top_jobs_json: string;
  trend_summary_zh: string;
  source_url: string;
  created_at: string;
}

export interface IntelJobSnapshotDTO {
  id: string;
  snapshot_date: string;
  org_id: string;
  org_name: string;
  region: string;
  channel: string;
  total_openings: number;
  ai_research_openings: number;
  role_breakdown: Record<string, number>;
  top_jobs: JobPostingSample[];
  trend_summary_zh: string;
  source_url: string;
  created_at: string;
}

export interface IntelSnapshotDTO {
  generated_at: string;
  summary: {
    open_grants_count: number;
    open_talents_count: number;
    closing_soon_count: number;
    today_new_count: number;
    active_sources_count: number;
    healthy_sources_count: number;
    total_job_openings: number;
  };
  regions: string[];
  grants: IntelItemDTO[];
  talents: IntelItemDTO[];
  demands: IntelItemDTO[];
  trends: IntelItemDTO[];
  deadlines: IntelItemDTO[];
  jobs_radar: IntelJobSnapshotDTO[];
  synthesis: import("./repo_synthesis.js").IntelSynthesisDTO | null;
  topic_pulse: Array<{
    topic: string;
    papers_count: number;
    trends_count: number;
    grants_demands_count: number;
  }>;
  related_papers_map: Record<
    string,
    { title_zh: string; topic: string; published_date: string; site_url: string }
  >;
  source_health_by_group: Array<{
    category_group: string;
    total: number;
    healthy: number;
    warn: number;
    last_ok_at: string | null;
  }>;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function slugifySourceId(name: string, prefix = "src"): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (ascii.length >= 3) return ascii.slice(0, 48);
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(16)}`;
}

export function serializeIntelSource(row: IntelSourceRow): IntelSourceDTO {
  return {
    id: row.id,
    category_group: row.category_group,
    name: row.name,
    adapter: row.adapter,
    runtime: row.runtime,
    channel: row.channel,
    default_category: row.default_category,
    region: row.region || "全球",
    target: row.target,
    rules: safeJsonParse<Record<string, unknown>>(row.rules_json, {}),
    topics: safeJsonParse<string[]>(row.topics_json, []),
    weight: row.weight,
    status: row.status,
    source_origin: row.source_origin,
    etag: row.etag,
    last_cursor: row.last_cursor,
    last_ok_at: row.last_ok_at,
    last_error: row.last_error,
    health_status: row.health_status,
    consecutive_failures: row.consecutive_failures,
    updated_at: row.updated_at,
  };
}

export function serializeIntelItem(row: IntelItemRow): IntelItemDTO {
  return {
    id: row.id,
    url_hash: row.url_hash,
    category: row.category,
    sub_type: row.sub_type,
    title_raw: row.title_raw,
    title_zh: row.title_zh,
    summary_zh: row.summary_zh,
    takeaway_zh: row.takeaway_zh,
    primary_url: row.primary_url,
    archive_md_path: row.archive_md_path,
    source_id: row.source_id,
    channel: row.channel,
    region: row.region || "全球",
    scope: (row.scope === "frontier" ? "frontier" : "core") as IntelScope,
    author_or_org: row.author_or_org,
    published_at: row.published_at,
    funder: row.funder,
    funding_amount: row.funding_amount,
    deadline_at: row.deadline_at,
    eligibility: row.eligibility,
    tracking_status: row.tracking_status,
    topics: safeJsonParse<string[]>(row.topics_json, []),
    entities: safeJsonParse<string[]>(row.entities_json, []),
    related_paper_ids: safeJsonParse<string[]>(row.related_paper_ids_json, []),
    sources: safeJsonParse<CorroboratingSource[]>(row.sources_json, []),
    metrics: safeJsonParse<Record<string, number>>(row.metrics_json, {}),
    score: row.score,
    feishu_notified: Boolean(row.feishu_notified),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
