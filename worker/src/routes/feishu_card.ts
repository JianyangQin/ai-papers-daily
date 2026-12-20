import { Hono } from "hono";
import { verifyFeishuSignature } from "../auth.js";
import { buildDailyCard, buildSinglePaperCard } from "../services/card_builder.js";
import { buildWeeklyLeaderboardCard, getLeaderboard } from "../services/leaderboard.js";
import { type Env, type InterestRow, serializeInterest } from "../types.js";
import { queryPapersWithStats } from "./papers.js";

async function toggleReadEvent(
  db: D1Database,
  paperId: string,
  openId: string,
  eventType: "finish" | "upvote"
): Promise<boolean> {
  const existing = await db
    .prepare(
      "SELECT id FROM read_events WHERE paper_id = ? AND open_id = ? AND event_type = ?"
    )
    .bind(paperId, openId, eventType)
    .first<{ id: number }>();

  if (existing) {
    await db.prepare("DELETE FROM read_events WHERE id = ?").bind(existing.id).run();
    return false;
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
       VALUES (?, ?, ?, 'feishu', 1, ?, ?)`
    )
    .bind(paperId, openId, eventType, now, now)
    .run();
  return true;
}

export function createFeishuCardRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.post("/", async (c) => {
    const rawBody = await c.req.text();
    const valid = await verifyFeishuSignature(
      c.req.raw.headers,
      rawBody,
      c.env.FEISHU_ENCRYPT_KEY,
      c.env.FEISHU_VERIFICATION_TOKEN
    );
    if (!valid) {
      return c.json({ error: "Invalid Feishu signature" }, 401);
    }

    const body = JSON.parse(rawBody) as {
      type?: string;
      challenge?: string;
      event?: {
        operator?: { open_id?: string };
        action?: { value?: Record<string, string> };
      };
      // Legacy v1 card callback fields
      open_id?: string;
      action?: { value?: Record<string, string> };
    };

    if (body.type === "url_verification" && body.challenge) {
      return c.json({ challenge: body.challenge });
    }

    const openId = body.event?.operator?.open_id || body.open_id || "unknown";
    const value = body.event?.action?.value || body.action?.value || {};
    const actionType = value.type;

    if (actionType === "toggle_finish" || actionType === "toggle_upvote") {
      const paperId = value.paper_id;
      if (!paperId) {
        return c.json({ toast: { type: "error", content: "缺少论文 ID" } });
      }
      const eventType = actionType === "toggle_finish" ? "finish" : "upvote";
      const added = await toggleReadEvent(c.env.DB, paperId, openId, eventType);
      const toastMsg =
        eventType === "finish"
          ? added
            ? "✅ 已标记精读"
            : "已取消精读标记"
          : added
            ? "👍 已推荐该论文"
            : "已取消推荐";

      let updatedCard: Record<string, unknown> | undefined;
      if (value.card_mode === "daily" && value.batch_date) {
        const papers = await queryPapersWithStats(c.env.DB, { date: value.batch_date, limit: 20 });
        updatedCard = buildDailyCard(
          value.batch_date,
          papers,
          c.env.WORKER_BASE_URL,
          c.env.SITE_BASE_URL
        );
      } else if (value.card_mode === "single") {
        const papers = await queryPapersWithStats(c.env.DB, { limit: 200 });
        const paper = papers.find((p) => p.paper_id === paperId);
        if (paper) {
          updatedCard = buildSinglePaperCard(paper, c.env.WORKER_BASE_URL, c.env.SITE_BASE_URL);
        }
      }

      return c.json({
        toast: { type: "success", content: toastMsg },
        ...(updatedCard ? { card: { type: "raw", data: updatedCard } } : {}),
      });
    }

    if (actionType === "approve_interest" && value.interest_id) {
      const now = new Date().toISOString();
      await c.env.DB.prepare("UPDATE interests SET status = 'active', updated_at = ? WHERE id = ?")
        .bind(now, value.interest_id)
        .run();
      return c.json({
        toast: { type: "success", content: `已启用研究方向：${value.interest_id}` },
      });
    }

    if (actionType === "select_candidate" && value.batch_date && value.arxiv_id) {
      const cur = await c.env.DB.prepare(
        "SELECT status FROM candidates WHERE batch_date = ? AND arxiv_id = ?"
      )
        .bind(value.batch_date, value.arxiv_id)
        .first<{ status: string }>();
      const nextStatus = cur?.status === "selected" ? "pending" : "selected";
      await c.env.DB.prepare(
        "UPDATE candidates SET status = ?, selected_by = ? WHERE batch_date = ? AND arxiv_id = ?"
      )
        .bind(nextStatus, openId, value.batch_date, value.arxiv_id)
        .run();
      return c.json({
        toast: {
          type: "success",
          content: nextStatus === "selected" ? "已加入精选列表" : "已取消选中",
        },
      });
    }

    if (actionType === "show_leaderboard") {
      const lb = await getLeaderboard(c.env.DB, "week");
      const { results: suggestedRows } = await c.env.DB.prepare(
        "SELECT * FROM interests WHERE status = 'suggested'"
      ).all<InterestRow>();
      const card = buildWeeklyLeaderboardCard(
        lb,
        suggestedRows.map(serializeInterest),
        c.env.SITE_BASE_URL
      );
      return c.json({
        toast: { type: "info", content: "已刷新本周阅读榜" },
        card: { type: "raw", data: card },
      });
    }

    return c.json({ toast: { type: "info", content: "操作已收到" } });
  });

  return router;
}
