import {
  type CyberLessonInput,
  type CyberLessonRow,
  type CyberTopicDTO,
  type CyberTopicInput,
  type CyberTopicRow,
  type CyberTopicStatus,
  serializeCyberTopic,
} from "./types.js";

export async function listCyberTopics(
  db: D1Database,
  filters: { stage?: string; status?: string } = {}
): Promise<CyberTopicDTO[]> {
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (filters.stage) {
    clauses.push("stage = ?");
    binds.push(filters.stage);
  }
  if (filters.status) {
    clauses.push("status = ?");
    binds.push(filters.status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const { results } = await db
    .prepare(`SELECT * FROM cyber_topics ${where} ORDER BY lesson_no ASC`)
    .bind(...binds)
    .all<CyberTopicRow>();
  return results.map(serializeCyberTopic);
}

export async function upsertCyberTopic(
  db: D1Database,
  input: CyberTopicInput
): Promise<CyberTopicDTO> {
  const now = new Date().toISOString();
  const status: CyberTopicStatus = input.status ?? "pending";
  const objectivesJson = JSON.stringify(input.objectives ?? []);
  await db
    .prepare(
      `INSERT INTO cyber_topics (id, lesson_no, stage, stage_label, module, title, objectives_json, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         lesson_no = excluded.lesson_no,
         stage = excluded.stage,
         stage_label = excluded.stage_label,
         module = excluded.module,
         title = excluded.title,
         objectives_json = excluded.objectives_json,
         status = CASE WHEN cyber_topics.status = 'published' THEN 'published' ELSE excluded.status END,
         updated_at = excluded.updated_at`
    )
    .bind(
      input.id,
      input.lesson_no,
      input.stage,
      input.stage_label,
      input.module,
      input.title,
      objectivesJson,
      status,
      now
    )
    .run();

  const row = await db
    .prepare("SELECT * FROM cyber_topics WHERE id = ?")
    .bind(input.id)
    .first<CyberTopicRow>();
  if (!row) throw new Error(`Failed to read cyber_topic ${input.id}`);
  return serializeCyberTopic(row);
}

export async function patchCyberTopic(
  db: D1Database,
  id: string,
  patch: Partial<Pick<CyberTopicInput, "lesson_no" | "stage" | "stage_label" | "module" | "title" | "objectives" | "status">>
): Promise<CyberTopicDTO | null> {
  const existing = await db
    .prepare("SELECT * FROM cyber_topics WHERE id = ?")
    .bind(id)
    .first<CyberTopicRow>();
  if (!existing) return null;

  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE cyber_topics
       SET lesson_no = ?, stage = ?, stage_label = ?, module = ?, title = ?, objectives_json = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      patch.lesson_no ?? existing.lesson_no,
      patch.stage ?? existing.stage,
      patch.stage_label ?? existing.stage_label,
      patch.module ?? existing.module,
      patch.title ?? existing.title,
      patch.objectives !== undefined ? JSON.stringify(patch.objectives) : existing.objectives_json,
      patch.status ?? existing.status,
      now,
      id
    )
    .run();

  const updated = await db
    .prepare("SELECT * FROM cyber_topics WHERE id = ?")
    .bind(id)
    .first<CyberTopicRow>();
  return updated ? serializeCyberTopic(updated) : null;
}

export async function deleteCyberTopic(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM cyber_topics WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function listCyberLessons(db: D1Database, limit = 100): Promise<CyberLessonRow[]> {
  const safeLimit = Math.max(1, Math.min(limit, 300));
  const { results } = await db
    .prepare("SELECT * FROM cyber_lessons ORDER BY lesson_no DESC LIMIT ?")
    .bind(safeLimit)
    .all<CyberLessonRow>();
  return results;
}

export async function upsertCyberLesson(
  db: D1Database,
  input: CyberLessonInput
): Promise<CyberLessonRow> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO cyber_lessons (
         id, lesson_no, topic_id, stage, stage_label, module, title, summary_zh,
         audio_filename, audio_url, audio_duration_sec, audio_size_bytes, audio_status,
         site_url, published_date, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         summary_zh = excluded.summary_zh,
         audio_filename = excluded.audio_filename,
         audio_url = excluded.audio_url,
         audio_duration_sec = excluded.audio_duration_sec,
         audio_size_bytes = excluded.audio_size_bytes,
         audio_status = excluded.audio_status,
         site_url = excluded.site_url,
         published_date = excluded.published_date`
    )
    .bind(
      input.id,
      input.lesson_no,
      input.topic_id,
      input.stage,
      input.stage_label,
      input.module ?? "",
      input.title,
      input.summary_zh,
      input.audio_filename ?? null,
      input.audio_url ?? null,
      Number(input.audio_duration_sec ?? 0),
      Number(input.audio_size_bytes ?? 0),
      input.audio_status ?? "ready",
      input.site_url ?? "",
      input.published_date,
      now
    )
    .run();

  await db
    .prepare("UPDATE cyber_topics SET status = 'published', updated_at = ? WHERE id = ?")
    .bind(now, input.topic_id)
    .run();

  const row = await db
    .prepare("SELECT * FROM cyber_lessons WHERE id = ?")
    .bind(input.id)
    .first<CyberLessonRow>();
  if (!row) throw new Error(`Failed to read cyber_lesson ${input.id}`);
  return row;
}
