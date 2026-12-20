import { Hono } from "hono";
import {
  type Env,
  type InterestRow,
  serializeInterest,
  slugifyInterestId,
} from "../types.js";

const VALID_STATUSES = new Set(["active", "suggested", "disabled"]);
const VALID_SOURCES = new Set(["preset", "manual", "auto"]);

export function createInterestsRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/", async (c) => {
    const status = c.req.query("status");
    const source = c.req.query("source");
    const clauses: string[] = [];
    const params: string[] = [];

    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    if (source) {
      clauses.push("source = ?");
      params.push(source);
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = c.env.DB.prepare(
      `SELECT * FROM interests ${where} ORDER BY weight DESC, name ASC`
    );
    const { results } = await (params.length ? stmt.bind(...params) : stmt).all<InterestRow>();
    return c.json({ interests: results.map(serializeInterest) });
  });

  router.post("/", async (c) => {
    const body = (await c.req.json()) as {
      id?: string;
      name?: string;
      categories?: string[];
      keywords?: string[];
      weight?: number;
      status?: string;
      source?: string;
    };

    const name = body.name?.trim();
    if (!name) {
      return c.json({ error: "Field 'name' is required" }, 400);
    }

    const id = body.id?.trim() || slugifyInterestId(name);
    const categories = Array.isArray(body.categories) ? body.categories.map(String) : ["cs.AI"];
    const keywords = Array.isArray(body.keywords) ? body.keywords.map(String) : [];
    const weight = typeof body.weight === "number" ? body.weight : 1.0;
    const status = body.status && VALID_STATUSES.has(body.status) ? body.status : "active";
    const source = body.source && VALID_SOURCES.has(body.source) ? body.source : "manual";
    const updatedAt = new Date().toISOString();

    await c.env.DB.prepare(
      `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         categories_json = excluded.categories_json,
         keywords_json = excluded.keywords_json,
         weight = excluded.weight,
         status = excluded.status,
         source = excluded.source,
         updated_at = excluded.updated_at`
    )
      .bind(
        id,
        name,
        JSON.stringify(categories),
        JSON.stringify(keywords),
        weight,
        status,
        source,
        updatedAt
      )
      .run();

    const row = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?")
      .bind(id)
      .first<InterestRow>();

    return c.json({ interest: serializeInterest(row!) }, 201);
  });

  router.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?")
      .bind(id)
      .first<InterestRow>();
    if (!existing) {
      return c.json({ error: "Interest not found" }, 404);
    }

    const body = (await c.req.json()) as {
      name?: string;
      categories?: string[];
      keywords?: string[];
      weight?: number;
      status?: string;
    };

    const name = body.name?.trim() || existing.name;
    const categoriesJson = Array.isArray(body.categories)
      ? JSON.stringify(body.categories.map(String))
      : existing.categories_json;
    const keywordsJson = Array.isArray(body.keywords)
      ? JSON.stringify(body.keywords.map(String))
      : existing.keywords_json;
    const weight = typeof body.weight === "number" ? body.weight : existing.weight;
    const status =
      body.status && VALID_STATUSES.has(body.status) ? body.status : existing.status;
    const updatedAt = new Date().toISOString();

    await c.env.DB.prepare(
      `UPDATE interests
       SET name = ?, categories_json = ?, keywords_json = ?, weight = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(name, categoriesJson, keywordsJson, weight, status, updatedAt, id)
      .run();

    const updated = await c.env.DB.prepare("SELECT * FROM interests WHERE id = ?")
      .bind(id)
      .first<InterestRow>();
    return c.json({ interest: serializeInterest(updated!) });
  });

  router.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const res = await c.env.DB.prepare("DELETE FROM interests WHERE id = ?").bind(id).run();
    if (!res.meta.changes) {
      return c.json({ error: "Interest not found" }, 404);
    }
    return c.json({ deleted: true, id });
  });

  return router;
}
