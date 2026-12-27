import { Hono } from "hono";
import type { Env } from "../types.js";
import { buildIntelSnapshot } from "./repo_items.js";

export function createIntelPublicRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/snapshot", async (c) => {
    const snapshot = await buildIntelSnapshot(c.env.DB);
    const origin = c.env.SITE_BASE_URL ? new URL(c.env.SITE_BASE_URL).origin : "*";
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    return c.json(snapshot);
  });

  router.options("/snapshot", (c) => {
    const origin = c.env.SITE_BASE_URL ? new URL(c.env.SITE_BASE_URL).origin : "*";
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    return c.body(null, 204);
  });

  return router;
}
