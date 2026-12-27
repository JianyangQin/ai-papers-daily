import { Hono } from "hono";
import { FeishuClient } from "../services/feishu_api.js";
import type { AppOptions, Env } from "../types.js";
import { syncIntelBitableTables } from "./bitable_intel.js";
import {
  checkSeenUrlHashes,
  deleteIntelItem,
  ingestIntelItems,
  listIntelItems,
  patchIntelItem,
  purgeAllIntelItems,
} from "./repo_items.js";
import { type JobSnapshotInput, ingestJobSnapshots, listLatestJobSnapshots } from "./repo_jobs.js";
import {
  type SynthesisInput,
  getLatestSynthesisReport,
  upsertSynthesisReport,
} from "./repo_synthesis.js";
import { applySourceRunReports } from "./repo_sources.js";
import { createIntelSourcesRouter } from "./routes_sources.js";
import type { IntelIngestItemInput, SourceRunReport } from "./types.js";

const VALID_TRACKING_STATUSES = new Set([
  "unreviewed",
  "interested",
  "applying",
  "submitted",
  "ignored",
]);

export interface IntelItemsRouterOptions extends AppOptions {
  onNewHighGrants?: (
    db: D1Database,
    env: Env,
    grants: import("./types.js").IntelItemDTO[],
    fetchImpl?: typeof fetch
  ) => Promise<void>;
}

export function createIntelItemsRouter(
  options: IntelItemsRouterOptions = {}
): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.route("/sources", createIntelSourcesRouter());

  router.post("/sync/bitable", async (c) => {
    try {
      const feishu = new FeishuClient(c.env, options.fetchImpl);
      const counts = await syncIntelBitableTables(c.env.DB, c.env, feishu);
      return c.json(counts);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  router.post("/check-hashes", async (c) => {
    let body: { url_hashes?: string[] };
    try {
      body = (await c.req.json()) as { url_hashes?: string[] };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!Array.isArray(body.url_hashes)) {
      return c.json({ error: "url_hashes must be an array" }, 400);
    }
    const existing = await checkSeenUrlHashes(c.env.DB, body.url_hashes);
    return c.json({ existing });
  });

  router.post("/ingest", async (c) => {
    let body: {
      items?: IntelIngestItemInput[];
      source_statuses?: SourceRunReport[];
      notify_feishu?: boolean;
    };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const items = Array.isArray(body.items) ? body.items : [];
    const reports = Array.isArray(body.source_statuses) ? body.source_statuses : [];

    const ingestRes = await ingestIntelItems(c.env.DB, items);
    const sourcesUpdated = await applySourceRunReports(c.env.DB, reports);

    if (
      body.notify_feishu !== false &&
      ingestRes.new_high_grants.length > 0 &&
      options.onNewHighGrants
    ) {
      try {
        await options.onNewHighGrants(
          c.env.DB,
          c.env,
          ingestRes.new_high_grants,
          options.fetchImpl
        );
      } catch {
        // Non-fatal: ingestion already committed cleanly
      }
    }

    return c.json({
      inserted: ingestRes.inserted,
      merged: ingestRes.merged,
      dropped_recorded: ingestRes.dropped_recorded,
      sources_updated: sourcesUpdated,
      notified_grants: ingestRes.new_high_grants.length,
    });
  });

  router.get("/items", async (c) => {
    const limitRaw = Number(c.req.query("limit") || 50);
    const offsetRaw = Number(c.req.query("offset") || 0);
    const daysRaw = c.req.query("days") ? Number(c.req.query("days")) : undefined;

    const items = await listIntelItems(c.env.DB, {
      category: c.req.query("category") || undefined,
      channel: c.req.query("channel") || undefined,
      topic: c.req.query("topic") || undefined,
      tracking_status: c.req.query("tracking_status") || undefined,
      q: c.req.query("q") || undefined,
      open_only: c.req.query("open_only") === "true",
      days: Number.isFinite(daysRaw) ? daysRaw : undefined,
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
    });
    return c.json({ items });
  });

  router.patch("/items/:id", async (c) => {
    let body: {
      tracking_status?: string;
      deadline_at?: string | null;
      score?: number;
      topics?: string[];
    };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    if (body.tracking_status && !VALID_TRACKING_STATUSES.has(body.tracking_status)) {
      return c.json({ error: `Invalid tracking_status: ${body.tracking_status}` }, 400);
    }

    const updated = await patchIntelItem(c.env.DB, c.req.param("id"), body);
    if (!updated) return c.json({ error: "Intel item not found" }, 404);
    return c.json({ item: updated });
  });

  router.delete("/items/:id", async (c) => {
    const id = c.req.param("id");
    const ok = await deleteIntelItem(c.env.DB, id);
    if (!ok) return c.json({ error: "Intel item not found" }, 404);
    return c.json({ deleted: true, id });
  });

  router.post("/items/purge", async (c) => {
    const clearSeen = c.req.query("clear_seen") === "true";
    const deleted = await purgeAllIntelItems(c.env.DB, clearSeen);
    return c.json({ purged: deleted, clear_seen: clearSeen });
  });

  router.get("/jobs", async (c) => {
    const snapshots = await listLatestJobSnapshots(c.env.DB);
    return c.json({ jobs_radar: snapshots });
  });

  router.post("/jobs/ingest", async (c) => {
    let body: { snapshots?: JobSnapshotInput[] };
    try {
      body = (await c.req.json()) as { snapshots?: JobSnapshotInput[] };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const saved = await ingestJobSnapshots(c.env.DB, body.snapshots || []);
    return c.json({ saved });
  });

  router.get("/synthesis/latest", async (c) => {
    const report = await getLatestSynthesisReport(c.env.DB);
    return c.json({ synthesis: report });
  });

  router.post("/synthesis", async (c) => {
    let body: SynthesisInput;
    try {
      body = (await c.req.json()) as SynthesisInput;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!body.report_date || !body.headline_zh || !body.executive_summary_zh) {
      return c.json({ error: "Missing required synthesis fields" }, 400);
    }
    const saved = await upsertSynthesisReport(c.env.DB, body);
    return c.json({ synthesis: saved }, 201);
  });

  return router;
}
