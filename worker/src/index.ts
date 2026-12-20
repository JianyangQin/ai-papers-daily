import { Hono } from "hono";
import { requireBearerAuth } from "./auth.js";
import type { AppOptions, Env } from "./types.js";

export function createApp(_options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/api/*", requireBearerAuth);
  app.get("/api/ping", (c) => c.json({ ok: true }));

  return app;
}

const defaultApp = createApp();

export default {
  fetch: defaultApp.fetch,
};
