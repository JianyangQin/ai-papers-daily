export type CyberTopicStatus = "pending" | "published" | "skipped";
export type CyberAudioStatus = "ready" | "pending" | "failed";

export interface CyberTopicRow {
  id: string;
  lesson_no: number;
  stage: string;
  stage_label: string;
  module: string;
  title: string;
  objectives_json: string;
  status: CyberTopicStatus;
  updated_at: string;
}

export interface CyberTopicDTO {
  id: string;
  lesson_no: number;
  stage: string;
  stage_label: string;
  module: string;
  title: string;
  objectives: string[];
  status: CyberTopicStatus;
  updated_at: string;
}

export interface CyberTopicInput {
  id: string;
  lesson_no: number;
  stage: string;
  stage_label: string;
  module: string;
  title: string;
  objectives?: string[];
  status?: CyberTopicStatus;
}

export interface CyberLessonRow {
  id: string;
  lesson_no: number;
  topic_id: string;
  stage: string;
  stage_label: string;
  module: string;
  title: string;
  summary_zh: string;
  audio_filename: string | null;
  audio_url: string | null;
  audio_duration_sec: number;
  audio_size_bytes: number;
  audio_status: CyberAudioStatus;
  site_url: string;
  published_date: string;
  created_at: string;
}

export interface CyberLessonInput {
  id: string;
  lesson_no: number;
  topic_id: string;
  stage: string;
  stage_label: string;
  module?: string;
  title: string;
  summary_zh: string;
  audio_filename?: string | null;
  audio_url?: string | null;
  audio_duration_sec?: number;
  audio_size_bytes?: number;
  audio_status?: CyberAudioStatus;
  site_url?: string;
  published_date: string;
}

function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export function serializeCyberTopic(row: CyberTopicRow): CyberTopicDTO {
  return {
    id: row.id,
    lesson_no: Number(row.lesson_no),
    stage: row.stage,
    stage_label: row.stage_label,
    module: row.module,
    title: row.title,
    objectives: safeParseStringArray(row.objectives_json),
    status: row.status,
    updated_at: row.updated_at,
  };
}
