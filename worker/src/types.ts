export interface Env {
  DB: D1Database;
  API_TOKEN: string;
  COOKIE_SECRET: string;
  SITE_BASE_URL: string;
  WORKER_BASE_URL: string;
  FEISHU_APP_ID: string;
  FEISHU_APP_SECRET: string;
  FEISHU_CHAT_ID: string;
  FEISHU_VERIFICATION_TOKEN?: string;
  FEISHU_ENCRYPT_KEY?: string;
  FEISHU_BITABLE_APP_TOKEN?: string;
  BITABLE_PAPERS_TABLE_ID?: string;
  BITABLE_USERS_TABLE_ID?: string;
  BITABLE_INTERESTS_TABLE_ID?: string;
  BITABLE_WATCHLIST_TABLE_ID?: string;
  BITABLE_INTEL_SOURCES_TABLE_ID?: string;
  BITABLE_INTEL_GRANTS_TABLE_ID?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
}

export interface InterestRow {
  id: string;
  name: string;
  categories_json: string;
  keywords_json: string;
  weight: number;
  status: "active" | "suggested" | "disabled";
  source: "preset" | "manual" | "auto";
  updated_at: string;
}

export interface InterestDTO {
  id: string;
  name: string;
  categories: string[];
  keywords: string[];
  weight: number;
  status: "active" | "suggested" | "disabled";
  source: "preset" | "manual" | "auto";
  updated_at: string;
}

export interface TrackedEntityRow {
  id: string;
  kind: "author" | "affiliation";
  name: string;
  display_name: string;
  aliases_json: string;
  affiliation: string;
  topics_json: string;
  boost: number;
  status: "active" | "disabled";
  source: "preset" | "manual";
  updated_at: string;
}

export interface TrackedEntityDTO {
  id: string;
  kind: "author" | "affiliation";
  name: string;
  display_name: string;
  aliases: string[];
  affiliation: string;
  topics: string[];
  boost: number;
  status: "active" | "disabled";
  source: "preset" | "manual";
  updated_at: string;
}

export interface CandidateRow {
  id: number;
  batch_date: string;
  arxiv_id: string;
  title: string;
  authors_json: string;
  abstract: string;
  primary_topic: string;
  hf_upvotes: number;
  score: number;
  reason_zh: string;
  status: string;
  selected_by: string | null;
  created_at: string;
}

export interface PaperRow {
  paper_id: string;
  arxiv_id: string;
  title: string;
  title_zh: string;
  topic: string;
  published_date: string;
  site_url: string;
  arxiv_url: string;
  summary_short: string;
  highlights?: string;
  source_type: string;
  submitted_by: string | null;
  feishu_message_id: string | null;
  created_at: string;
}

export interface PaperWithStats extends PaperRow {
  open_users: number;
  finish_users: number;
  upvotes: number;
}

export interface AppOptions {
  fetchImpl?: typeof fetch;
}

const ARXIV_MODERN_RE = /(?<!\d)(\d{4}\.\d{4,5})(?:v\d+)?(?=$|[^0-9A-Za-z])/;
const ARXIV_LEGACY_RE = /(?:^|\/|arxiv:)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?(?=$|[^0-9A-Za-z])/i;
const URL_PROTO_RE = /^https?:\/\//i;
const ARXIV_HOST_RE = /^https?:\/\/(?:www\.|export\.)?arxiv\.org\//i;

export function normalizeArxivId(raw: string): string {
  const text = raw.trim();
  if (!text) {
    throw new Error("Empty arXiv identifier");
  }
  if (URL_PROTO_RE.test(text) && !ARXIV_HOST_RE.test(text)) {
    throw new Error(`Unsupported non-arXiv URL: ${raw}`);
  }
  const cleaned = text
    .replace(/\.pdf(?:\?.*)?$/i, "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "");

  const modern = ARXIV_MODERN_RE.exec(cleaned);
  if (modern) return modern[1];

  const legacy = ARXIV_LEGACY_RE.exec(cleaned);
  if (legacy) return legacy[1];

  throw new Error(`Invalid arXiv identifier: ${raw}`);
}

export function slugifyInterestId(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (ascii.length >= 2) return ascii.slice(0, 40);
  // Deterministic fallback hash for non-ASCII Chinese names
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `topic-${(hash >>> 0).toString(16)}`;
}

export function serializeInterest(row: InterestRow): InterestDTO {
  return {
    id: row.id,
    name: row.name,
    categories: JSON.parse(row.categories_json) as string[],
    keywords: JSON.parse(row.keywords_json) as string[],
    weight: row.weight,
    status: row.status,
    source: row.source,
    updated_at: row.updated_at,
  };
}

export function serializeTrackedEntity(row: TrackedEntityRow): TrackedEntityDTO {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    display_name: row.display_name || row.name,
    aliases: JSON.parse(row.aliases_json || "[]") as string[],
    affiliation: row.affiliation || "",
    topics: JSON.parse(row.topics_json || "[]") as string[],
    boost: row.boost,
    status: row.status,
    source: row.source,
    updated_at: row.updated_at,
  };
}
