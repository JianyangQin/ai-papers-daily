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
  fetchImpl: typeof fetch = fetch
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

export async function queryPapersWithStats(
  db: D1Database,
  filters: { date?: string; topic?: string; limit?: number; offset?: number } = {}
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
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);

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
    ORDER BY p.published_date DESC, p.created_at DESC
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
  const fetchImpl = options.fetchImpl ?? fetch;

  router.get("/", async (c) => {
    const date = c.req.query("date");
    const topic = c.req.query("topic");
    const limit = c.req.query("limit") ? Number(c.req.query("limit")) : 50;
    const offset = c.req.query("offset") ? Number(c.req.query("offset")) : 0;
    const papers = await queryPapersWithStats(c.env.DB, { date, topic, limit, offset });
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
      const arxivId = normalizeArxivId(p.arxiv_id);
      await c.env.DB.prepare(
        `INSERT INTO papers (
           paper_id, arxiv_id, title, title_zh, topic, published_date,
           site_url, arxiv_url, summary_short, source_type, submitted_by,
           feishu_message_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(paper_id) DO UPDATE SET
           title = excluded.title,
           title_zh = excluded.title_zh,
           topic = excluded.topic,
           site_url = excluded.site_url,
           summary_short = excluded.summary_short,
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
          p.source_type ?? "auto",
          p.submitted_by ?? null,
          p.feishu_message_id ?? null,
          now
        )
        .run();

      // Mark matching candidate published if present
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
