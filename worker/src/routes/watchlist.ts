import { Hono } from "hono";
import {
  type Env,
  type TrackedEntityRow,
  serializeTrackedEntity,
  slugifyInterestId,
} from "../types.js";

const VALID_KINDS = new Set(["author", "affiliation"]);
const VALID_STATUSES = new Set(["active", "disabled"]);
const VALID_SOURCES = new Set(["preset", "manual"]);

export function createWatchlistRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/", async (c) => {
    const kind = c.req.query("kind");
    const status = c.req.query("status");
    const topic = c.req.query("topic")?.trim();
    const clauses: string[] = [];
    const params: string[] = [];

    if (kind) {
      clauses.push("kind = ?");
      params.push(kind);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = c.env.DB.prepare(
      `SELECT * FROM tracked_entities ${where} ORDER BY kind ASC, boost DESC, name ASC`
    );
    const { results } = await (params.length ? stmt.bind(...params) : stmt).all<TrackedEntityRow>();
    let items = results.map(serializeTrackedEntity);
    if (topic) {
      const needle = topic.toLowerCase();
      items = items.filter((item) =>
        item.topics.some((t) => t.toLowerCase() === needle)
      );
    }
    return c.json({ items });
  });

  router.post("/", async (c) => {
    const body = (await c.req.json()) as {
      id?: string;
      kind?: string;
      name?: string;
      display_name?: string;
      aliases?: string[];
      affiliation?: string;
      topics?: string[];
      boost?: number;
      status?: string;
      source?: string;
    };

    const kind = body.kind && VALID_KINDS.has(body.kind) ? body.kind : "author";
    const name = body.name?.trim();
    if (!name) {
      return c.json({ error: "Field 'name' is required" }, 400);
    }

    const prefix = kind === "affiliation" ? "org" : "author";
    const id = body.id?.trim() || `${prefix}-${slugifyInterestId(name)}`;
    const displayName = body.display_name?.trim() || name;
    const aliases = Array.isArray(body.aliases)
      ? body.aliases.map((a) => String(a).trim()).filter(Boolean)
      : [];
    const affiliation = body.affiliation?.trim() || "";
    const topics = Array.isArray(body.topics)
      ? body.topics.map((t) => String(t).trim()).filter(Boolean)
      : [];
    const defaultBoost = kind === "affiliation" ? 1.2 : 2.5;
    const boost = typeof body.boost === "number" ? body.boost : defaultBoost;
    const status = body.status && VALID_STATUSES.has(body.status) ? body.status : "active";
    const source = body.source && VALID_SOURCES.has(body.source) ? body.source : "manual";
    const updatedAt = new Date().toISOString();

    await c.env.DB.prepare(
      `INSERT INTO tracked_entities (
         id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         name = excluded.name,
         display_name = excluded.display_name,
         aliases_json = excluded.aliases_json,
         affiliation = excluded.affiliation,
         topics_json = excluded.topics_json,
         boost = excluded.boost,
         status = excluded.status,
         source = excluded.source,
         updated_at = excluded.updated_at`
    )
      .bind(
        id,
        kind,
        name,
        displayName,
        JSON.stringify(aliases),
        affiliation,
        JSON.stringify(topics),
        boost,
        status,
        source,
        updatedAt
      )
      .run();

    const row = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?")
      .bind(id)
      .first<TrackedEntityRow>();
    return c.json({ item: serializeTrackedEntity(row!) }, 201);
  });

  router.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?")
      .bind(id)
      .first<TrackedEntityRow>();
    if (!existing) {
      return c.json({ error: "Tracked entity not found" }, 404);
    }

    const body = (await c.req.json()) as {
      name?: string;
      display_name?: string;
      aliases?: string[];
      affiliation?: string;
      topics?: string[];
      boost?: number;
      status?: string;
    };

    const name = body.name?.trim() || existing.name;
    const displayName =
      body.display_name !== undefined ? body.display_name.trim() || name : existing.display_name;
    const aliasesJson = Array.isArray(body.aliases)
      ? JSON.stringify(body.aliases.map((a) => String(a).trim()).filter(Boolean))
      : existing.aliases_json;
    const affiliation =
      body.affiliation !== undefined ? body.affiliation.trim() : existing.affiliation;
    const topicsJson = Array.isArray(body.topics)
      ? JSON.stringify(body.topics.map((t) => String(t).trim()).filter(Boolean))
      : existing.topics_json;
    const boost = typeof body.boost === "number" ? body.boost : existing.boost;
    const status =
      body.status && VALID_STATUSES.has(body.status) ? body.status : existing.status;
    const updatedAt = new Date().toISOString();

    await c.env.DB.prepare(
      `UPDATE tracked_entities
       SET name = ?, display_name = ?, aliases_json = ?, affiliation = ?, topics_json = ?, boost = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(name, displayName, aliasesJson, affiliation, topicsJson, boost, status, updatedAt, id)
      .run();

    const updated = await c.env.DB.prepare("SELECT * FROM tracked_entities WHERE id = ?")
      .bind(id)
      .first<TrackedEntityRow>();
    return c.json({ item: serializeTrackedEntity(updated!) });
  });

  router.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const res = await c.env.DB.prepare("DELETE FROM tracked_entities WHERE id = ?")
      .bind(id)
      .run();
    if (!res.meta.changes) {
      return c.json({ error: "Tracked entity not found" }, 404);
    }
    return c.json({ deleted: true, id });
  });

  return router;
}
