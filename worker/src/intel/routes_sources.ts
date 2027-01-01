import { Hono } from "hono";
import type { Env } from "../types.js";
import {
  type PatchIntelSourceInput,
  deleteIntelSource,
  getIntelSource,
  listIntelSources,
  patchIntelSource,
  upsertIntelSource,
} from "./repo_sources.js";
import type { IntelSourceInput } from "./types.js";

const VALID_ADAPTERS = new Set([
  "rss",
  "html_list",
  "chaspark",
  "ccf_ddl",
  "web_search",
  "gov_policy",
  "hackernews",
  "twitter",
  "xhs",
  "zhihu",
  "bilibili",
  "jianyu",
  "douyin",
  "jobs_ats",
  "jobs_boss",
]);
const VALID_CATEGORIES = new Set(["grant", "talent", "demand", "trend", "policy", "deadline"]);

function validateSourceInput(item: Partial<IntelSourceInput>): string | null {
  if (!item.category_group?.trim()) return "Missing category_group";
  if (!item.name?.trim()) return "Missing name";
  if (!item.adapter || !VALID_ADAPTERS.has(item.adapter)) {
    return `Invalid adapter: ${String(item.adapter)}`;
  }
  if (!item.channel?.trim()) return "Missing channel";
  if (!item.default_category || !VALID_CATEGORIES.has(item.default_category)) {
    return `Invalid default_category: ${String(item.default_category)}`;
  }
  if (!item.target?.trim()) return "Missing target";
  return null;
}

export function createIntelSourcesRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/", async (c) => {
    const sources = await listIntelSources(c.env.DB, {
      runtime: c.req.query("runtime") || undefined,
      status: c.req.query("status") || undefined,
      group: c.req.query("group") || undefined,
      channel: c.req.query("channel") || undefined,
      includeDeleted: c.req.query("include_deleted") === "true",
    });
    return c.json({ sources });
  });

  router.get("/:id", async (c) => {
    const source = await getIntelSource(c.env.DB, c.req.param("id"));
    if (!source) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ source });
  });

  router.post("/", async (c) => {
    let body: IntelSourceInput | { sources: IntelSourceInput[] };
    try {
      body = (await c.req.json()) as IntelSourceInput | { sources: IntelSourceInput[] };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    if ("sources" in body && Array.isArray(body.sources)) {
      let upserted = 0;
      for (const item of body.sources) {
        const err = validateSourceInput(item);
        if (err) return c.json({ error: `${err} (name=${item.name ?? ""})` }, 400);
        await upsertIntelSource(c.env.DB, item);
        upserted += 1;
      }
      return c.json({ upserted }, 201);
    }

    const single = body as IntelSourceInput;
    const err = validateSourceInput(single);
    if (err) return c.json({ error: err }, 400);

    const saved = await upsertIntelSource(c.env.DB, single);
    return c.json({ source: saved }, 201);
  });

  router.patch("/:id", async (c) => {
    let patch: PatchIntelSourceInput;
    try {
      patch = (await c.req.json()) as PatchIntelSourceInput;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (patch.adapter && !VALID_ADAPTERS.has(patch.adapter)) {
      return c.json({ error: `Invalid adapter: ${patch.adapter}` }, 400);
    }
    if (patch.default_category && !VALID_CATEGORIES.has(patch.default_category)) {
      return c.json({ error: `Invalid default_category: ${patch.default_category}` }, 400);
    }

    const updated = await patchIntelSource(c.env.DB, c.req.param("id"), patch);
    if (!updated) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ source: updated });
  });

  router.delete("/:id", async (c) => {
    const hard = c.req.query("hard") === "true";
    const id = c.req.param("id");
    const ok = await deleteIntelSource(c.env.DB, id, hard);
    if (!ok) return c.json({ error: "Intel source not found" }, 404);
    return c.json({ deleted: true, id, hard });
  });

  return router;
}
