import { Hono } from "hono";
import { triggerGithubWorkflow } from "../services/github_dispatch.js";
import {
  type AppOptions,
  type Env,
  type PaperRow,
  type PaperWithStats,
  normalizeArxivId,
} from "../types.js";

export interface SubmitPaperResult {
  accepted: boolean;
  arxiv_id: string;
  status: "queued" | "already_published";
  paper_id?: string;
}

export async function submitPaperRequest(
  db: D1Database,
  env: Env,
  payload: {
    arxiv_url_or_id: string;
    topic?: string;
    submitted_by?: string;
    push_feishu?: boolean;
  },
  fetchImpl?: typeof fetch
): Promise<SubmitPaperResult> {
  const arxivId = normalizeArxivId(payload.arxiv_url_or_id);
  const existing = await db
    .prepare("SELECT paper_id FROM papers WHERE arxiv_id = ?")
    .bind(arxivId)
    .first<{ paper_id: string }>();

  if (existing) {
    return {
      accepted: false,
      arxiv_id: arxivId,
      status: "already_published",
      paper_id: existing.paper_id,
    };
  }

  await triggerGithubWorkflow(
    env,
    "submit-paper.yml",
    {
      arxiv_id: arxivId,
      topic: payload.topic ?? "",
      submitted_by: payload.submitted_by ?? "api",
      push_feishu: payload.push_feishu === false ? "false" : "true",
    },
    fetchImpl
  );

  return {
    accepted: true,
    arxiv_id: arxivId,
    status: "queued",
  };
}

export async function queryPaperByIdWithStats(
  db: D1Database,
  paperId: string
): Promise<PaperWithStats | null> {
  const row = await db
    .prepare(
      `SELECT
         p.*,
         COALESCE(SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_users,
         COALESCE(SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_users,
         COALESCE(SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
       FROM papers p
       LEFT JOIN read_events r ON r.paper_id = p.paper_id
       WHERE p.paper_id = ?
       GROUP BY p.paper_id`
    )
    .bind(paperId)
    .first<PaperWithStats>();

  if (!row) return null;
  return {
    ...row,
    open_users: Number(row.open_users ?? 0),
    finish_users: Number(row.finish_users ?? 0),
    upvotes: Number(row.upvotes ?? 0),
  };
}

export async function queryPapersWithStats(
  db: D1Database,
  filters: {
    date?: string;
    topic?: string;
    source_type?: string;
    limit?: number;
    offset?: number;
  } = {}
): Promise<PaperWithStats[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.date) {
    clauses.push("p.published_date = ?");
    params.push(filters.date);
  }
  if (filters.topic) {
    clauses.push("p.topic = ?");
    params.push(filters.topic);
  }
  if (filters.source_type) {
    clauses.push("p.source_type = ?");
    params.push(filters.source_type);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rawLimit = Number.isFinite(filters.limit) ? Number(filters.limit) : 50;
  const rawOffset = Number.isFinite(filters.offset) ? Number(filters.offset) : 0;
  const limit = Math.min(Math.max(Math.trunc(rawLimit), 1), 200);
  const offset = Math.max(Math.trunc(rawOffset), 0);

  const sql = `
    SELECT
      p.*,
      COALESCE(SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_users,
      COALESCE(SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_users,
      COALESCE(SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
    FROM papers p
    LEFT JOIN read_events r ON r.paper_id = p.paper_id
    ${where}
    GROUP BY p.paper_id
    ORDER BY p.published_date DESC, p.paper_id ASC
    LIMIT ? OFFSET ?
  `;
  const { results } = await db
    .prepare(sql)
    .bind(...params, limit, offset)
    .all<PaperWithStats>();

  return results.map((r) => ({
    ...r,
    open_users: Number(r.open_users ?? 0),
    finish_users: Number(r.finish_users ?? 0),
    upvotes: Number(r.upvotes ?? 0),
  }));
}

export function createPapersRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl;

  router.get("/", async (c) => {
    const date = c.req.query("date");
    const topic = c.req.query("topic");
    const sourceType = c.req.query("source_type");
    const limitParam = c.req.query("limit");
    const offsetParam = c.req.query("offset");
    const limit = limitParam !== undefined ? Number(limitParam) : 50;
    const offset = offsetParam !== undefined ? Number(offsetParam) : 0;
    if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
      return c.json({ error: "Query parameters 'limit' and 'offset' must be numbers" }, 400);
    }
    const papers = await queryPapersWithStats(c.env.DB, {
      date,
      topic,
      source_type: sourceType,
      limit,
      offset,
    });
    return c.json({ papers });
  });

  router.post("/ingest", async (c) => {
    const body = (await c.req.json()) as {
      papers?: Array<Partial<PaperRow> & { paper_id: string; arxiv_id: string; title: string }>;
    };
    if (!Array.isArray(body.papers)) {
      return c.json({ error: "Field 'papers' array is required" }, 400);
    }

    const now = new Date().toISOString();
    let upserted = 0;

    for (const p of body.papers) {
      let arxivId: string;
      try {
        arxivId = normalizeArxivId(p.arxiv_id);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }

      // Handle both paper_id and cross-date arxiv_id uniqueness cleanly
      await c.env.DB.prepare(
        `INSERT INTO papers (
           paper_id, arxiv_id, title, title_zh, topic, published_date,
           site_url, arxiv_url, summary_short, highlights, source_type, submitted_by,
           feishu_message_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(arxiv_id) DO UPDATE SET
           title = excluded.title,
           title_zh = excluded.title_zh,
           topic = excluded.topic,
           site_url = excluded.site_url,
           summary_short = excluded.summary_short,
           highlights = excluded.highlights,
           feishu_message_id = COALESCE(excluded.feishu_message_id, papers.feishu_message_id)`
      )
        .bind(
          p.paper_id,
          arxivId,
          p.title,
          p.title_zh ?? p.title,
          p.topic ?? "其他",
          p.published_date ?? now.slice(0, 10),
          p.site_url ?? "",
          p.arxiv_url ?? `https://arxiv.org/abs/${arxivId}`,
          p.summary_short ?? "",
          p.highlights ?? "",
          p.source_type ?? "auto",
          p.submitted_by ?? null,
          p.feishu_message_id ?? null,
          now
        )
        .run();

      await c.env.DB.prepare(
        "UPDATE candidates SET status = 'published' WHERE arxiv_id = ? AND batch_date = ?"
      )
        .bind(arxivId, p.published_date ?? now.slice(0, 10))
        .run();

      upserted++;
    }

    return c.json({ upserted });
  });

  router.post("/submit", async (c) => {
    const body = (await c.req.json()) as {
      arxiv_url_or_id?: string;
      topic?: string;
      submitted_by?: string;
      push_feishu?: boolean;
    };
    if (!body.arxiv_url_or_id) {
      return c.json({ error: "Field 'arxiv_url_or_id' is required" }, 400);
    }

    try {
      const result = await submitPaperRequest(
        c.env.DB,
        c.env,
        {
          arxiv_url_or_id: body.arxiv_url_or_id,
          topic: body.topic,
          submitted_by: body.submitted_by,
          push_feishu: body.push_feishu,
        },
        fetchImpl
      );
      return c.json(result, result.accepted ? 202 : 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid request";
      return c.json({ error: message }, 400);
    }
  });

  return router;
}
