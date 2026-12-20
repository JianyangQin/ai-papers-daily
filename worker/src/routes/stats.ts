import { Hono } from "hono";
import { type StatsPeriod, getLeaderboard, getUserStats } from "../services/leaderboard.js";
import type { Env } from "../types.js";

export function createStatsRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/leaderboard", async (c) => {
    const raw = c.req.query("period") || "week";
    const period: StatsPeriod =
      raw === "month" || raw === "all" || raw === "week" ? raw : "week";
    const hotLimitParam = c.req.query("hot_limit");
    const hotLimit = hotLimitParam !== undefined ? Number(hotLimitParam) : 5;
    if (!Number.isFinite(hotLimit)) {
      return c.json({ error: "Query parameter 'hot_limit' must be a number" }, 400);
    }
    const data = await getLeaderboard(c.env.DB, period, hotLimit);
    return c.json(data);
  });

  router.get("/user/:open_id", async (c) => {
    const openId = c.req.param("open_id");
    const data = await getUserStats(c.env.DB, openId);
    return c.json(data);
  });

  return router;
}
