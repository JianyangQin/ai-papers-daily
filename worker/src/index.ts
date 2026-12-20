import { Hono } from "hono";
import { requireBearerAuth } from "./auth.js";
import { createCandidatesRouter } from "./routes/candidates.js";
import { createInterestsRouter } from "./routes/interests.js";
import { createPapersRouter } from "./routes/papers.js";
import type { AppOptions, Env } from "./types.js";

export function createApp(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/api/*", requireBearerAuth);
  app.get("/api/ping", (c) => c.json({ ok: true }));

  app.route("/api/interests", createInterestsRouter());
  app.route("/api/candidates", createCandidatesRouter(options));
  app.route("/api/papers", createPapersRouter(options));

  return app;
}

const defaultApp = createApp();

export default {
  fetch: defaultApp.fetch,
};
