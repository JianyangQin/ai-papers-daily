import { Hono } from "hono";
import { triggerGithubWorkflow } from "../services/github_dispatch.js";
import { type AppOptions, type CandidateRow, type Env, normalizeArxivId } from "../types.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function serializeCandidate(row: CandidateRow) {
  return {
    id: row.id,
    batch_date: row.batch_date,
    arxiv_id: row.arxiv_id,
    title: row.title,
    authors: JSON.parse(row.authors_json) as string[],
    abstract: row.abstract,
    primary_topic: row.primary_topic,
    hf_upvotes: row.hf_upvotes,
    score: row.score,
    reason_zh: row.reason_zh,
    status: row.status,
    selected_by: row.selected_by,
    created_at: row.created_at,
  };
}

export function createCandidatesRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl ?? fetch;

  router.get("/", async (c) => {
    const batchDate = c.req.query("date");
    if (batchDate && !DATE_RE.test(batchDate)) {
      return c.json({ error: "Field 'date' must match YYYY-MM-DD" }, 400);
    }
    const stmt = batchDate
      ? c.env.DB.prepare(
          "SELECT * FROM candidates WHERE batch_date = ? ORDER BY score DESC, id ASC"
        ).bind(batchDate)
      : c.env.DB.prepare(
          "SELECT * FROM candidates ORDER BY batch_date DESC, score DESC LIMIT 50"
        );
    const { results } = await stmt.all<CandidateRow>();
    return c.json({ candidates: results.map(serializeCandidate) });
  });

  router.post("/ingest", async (c) => {
    const body = (await c.req.json()) as {
      batch_date?: string;
      candidates?: Array<{
        arxiv_id: string;
        title: string;
        authors?: string[];
        abstract?: string;
        primary_topic?: string;
        hf_upvotes?: number;
        score?: number;
        reason_zh?: string;
        status?: string;
      }>;
    };

    if (!body.batch_date || !DATE_RE.test(body.batch_date) || !Array.isArray(body.candidates)) {
      return c.json(
        { error: "Valid 'batch_date' (YYYY-MM-DD) and 'candidates' array are required" },
        400
      );
    }

    const now = new Date().toISOString();
    let upserted = 0;

    for (const item of body.candidates) {
      let arxivId: string;
      try {
        arxivId = normalizeArxivId(item.arxiv_id);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      await c.env.DB.prepare(
        `INSERT INTO candidates (
           batch_date, arxiv_id, title, authors_json, abstract,
           primary_topic, hf_upvotes, score, reason_zh, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(batch_date, arxiv_id) DO UPDATE SET
           title = excluded.title,
           authors_json = excluded.authors_json,
           abstract = excluded.abstract,
           primary_topic = excluded.primary_topic,
           hf_upvotes = excluded.hf_upvotes,
           score = excluded.score,
           reason_zh = excluded.reason_zh`
      )
        .bind(
          body.batch_date,
          arxivId,
          item.title,
          JSON.stringify(item.authors ?? []),
          item.abstract ?? "",
          item.primary_topic ?? "其他",
          item.hf_upvotes ?? 0,
          item.score ?? 0,
          item.reason_zh ?? "",
          item.status ?? "pending",
          now
        )
        .run();
      upserted++;
    }

    return c.json({ batch_date: body.batch_date, upserted });
  });

  router.post("/select", async (c) => {
    const body = (await c.req.json()) as {
      batch_date?: string;
      select_arxiv_ids?: string[];
      reject_arxiv_ids?: string[];
      operator?: string;
      trigger_now?: boolean;
    };

    if (!body.batch_date || !DATE_RE.test(body.batch_date)) {
      return c.json({ error: "Field 'batch_date' must match YYYY-MM-DD" }, 400);
    }

    const operator = body.operator || "api";
    let selected = 0;
    let rejected = 0;

    for (const raw of body.select_arxiv_ids ?? []) {
      let arxivId: string;
      try {
        arxivId = normalizeArxivId(raw);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      const res = await c.env.DB.prepare(
        "UPDATE candidates SET status = 'selected', selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      )
        .bind(operator, body.batch_date, arxivId)
        .run();
      selected += Number(res.meta.changes ?? 0);
    }

    for (const raw of body.reject_arxiv_ids ?? []) {
      let arxivId: string;
      try {
        arxivId = normalizeArxivId(raw);
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : "Invalid arxiv_id" }, 400);
      }
      const res = await c.env.DB.prepare(
        "UPDATE candidates SET status = 'rejected', selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      )
        .bind(operator, body.batch_date, arxivId)
        .run();
      rejected += Number(res.meta.changes ?? 0);
    }

    let triggered = false;
    if (body.trigger_now) {
      await triggerGithubWorkflow(
        c.env,
        "daily-papers.yml",
        { date: body.batch_date, from_candidates: "true" },
        fetchImpl
      );
      triggered = true;
    }

    return c.json({ batch_date: body.batch_date, selected, rejected, triggered });
  });

  return router;
}
