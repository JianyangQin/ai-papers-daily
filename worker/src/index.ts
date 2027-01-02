import { Hono } from "hono";
import { requireBearerAuth } from "./auth.js";
import { createCandidatesRouter } from "./routes/candidates.js";
import { createFeishuCardRouter } from "./routes/feishu_card.js";
import { createFeishuEventRouter } from "./routes/feishu_event.js";
import { createInterestsRouter } from "./routes/interests.js";
import { createPapersRouter } from "./routes/papers.js";
import { createRedirectRouter } from "./routes/redirect.js";
import { createStatsRouter } from "./routes/stats.js";
import { createWatchlistRouter } from "./routes/watchlist.js";
import { createIntelItemsRouter } from "./intel/routes_items.js";
import { createIntelPublicRouter } from "./intel/routes_public.js";
import { notifyHighPriorityGrants } from "./intel/feishu_intel_card.js";
import {
  createCyberApiRouter,
  createCyberMediaRouter,
  createCyberPublicRouter,
} from "./cyber/routes_cyber.js";
import { syncBitableAll } from "./services/bitable_sync.js";
import { FeishuClient } from "./services/feishu_api.js";
import { triggerGithubWorkflow } from "./services/github_dispatch.js";
import { buildWeeklyLeaderboardCard, getLeaderboard } from "./services/leaderboard.js";
import { type AppOptions, type Env, type InterestRow, serializeInterest } from "./types.js";

export function createApp(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl;

  app.get("/health", (c) => c.json({ ok: true }));

  // Public tracking redirect & Feishu OAuth callback
  app.route("/", createRedirectRouter(options));
  app.route("/public/intel", createIntelPublicRouter());
  app.route("/public/cyber", createCyberPublicRouter());
  app.route("/media/cyber", createCyberMediaRouter(options));

  // Feishu interactive card & event callbacks
  app.route("/feishu/card", createFeishuCardRouter(options));
  app.route("/feishu/event", createFeishuEventRouter(options));

  // Bearer-protected REST APIs
  app.use("/api/*", requireBearerAuth);
  app.get("/api/ping", (c) => c.json({ ok: true }));
  app.route("/api/interests", createInterestsRouter());
  app.route("/api/watchlist", createWatchlistRouter());
  app.route("/api/candidates", createCandidatesRouter(options));
  app.route("/api/papers", createPapersRouter(options));
  app.route("/api/stats", createStatsRouter());
  app.route(
    "/api/intel",
    createIntelItemsRouter({ ...options, onNewHighGrants: notifyHighPriorityGrants })
  );
  app.route("/api/cyber", createCyberApiRouter());
  app.post("/api/sync/bitable", async (c) => {
    try {
      const feishu = new FeishuClient(c.env, fetchImpl);
      const counts = await syncBitableAll(c.env.DB, c.env, feishu);
      return c.json(counts);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        500
      );
    }
  });

  return app;
}

export async function handleScheduled(
  cron: string,
  env: Env,
  fetchImpl?: typeof fetch
): Promise<void> {
  if (cron === "0 0 * * *") {
    // 00:00 UTC = 08:00 CST: reliably dispatch daily-papers.yml via Cloudflare Cron (zero GH cron jitter)
    await triggerGithubWorkflow(env, "daily-papers.yml", {}, fetchImpl);
    return;
  }

  if (cron === "15 */2 * * *") {
    // Poll Gmail IMAP every 2 hours via daily-threat-intel.yml (idempotent by Message-ID)
    await triggerGithubWorkflow(env, "daily-threat-intel.yml", {}, fetchImpl);
    return;
  }

  const feishu = new FeishuClient(env, fetchImpl);

  if (cron === "0 10 * * 5") {
    const lb = await getLeaderboard(env.DB, "week");
    const { results: suggestedRows } = await env.DB.prepare(
      "SELECT * FROM interests WHERE status = 'suggested'"
    ).all<InterestRow>();
    const card = buildWeeklyLeaderboardCard(
      lb,
      suggestedRows.map(serializeInterest),
      env.SITE_BASE_URL
    );
    if (env.FEISHU_CHAT_ID) {
      await feishu.sendCardMessage(env.FEISHU_CHAT_ID, card);
    }
    return;
  }

  // Default daily cron ("0 14 * * *"): sync Feishu Bitable tables
  await syncBitableAll(env.DB, env, feishu);
}

const defaultApp = createApp();

export default {
  fetch: defaultApp.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduled(controller.cron, env));
  },
};
