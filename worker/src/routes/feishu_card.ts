import { Hono } from "hono";
import { parseFeishuBody, verifyFeishuSignature } from "../auth.js";
import { buildDailyCard, buildSinglePaperCard } from "../services/card_builder.js";
import { FeishuClient } from "../services/feishu_api.js";
import { buildWeeklyLeaderboardCard, getLeaderboard } from "../services/leaderboard.js";
import { type AppOptions, type Env, type InterestRow, serializeInterest } from "../types.js";
import { queryPaperByIdWithStats, queryPapersWithStats } from "./papers.js";

async function toggleReadEvent(
  db: D1Database,
  paperId: string,
  openId: string,
  eventType: "finish" | "upvote"
): Promise<boolean> {
  // Atomic delete first: avoids SELECT+INSERT race condition on rapid double clicks
  const del = await db
    .prepare(
      "DELETE FROM read_events WHERE paper_id = ? AND open_id = ? AND event_type = ?"
    )
    .bind(paperId, openId, eventType)
    .run();

  if (Number(del.meta.changes ?? 0) > 0) {
    return false;
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
       VALUES (?, ?, ?, 'feishu', 1, ?, ?)`
    )
    .bind(paperId, openId, eventType, now, now)
    .run();
  return true;
}

export function createFeishuCardRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl ?? fetch;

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

    let body: {
      type?: string;
      challenge?: string;
      event?: {
        operator?: { open_id?: string };
        action?: { value?: Record<string, string> };
        context?: { open_chat_id?: string };
      };
      open_id?: string;
      action?: { value?: Record<string, string> };
    };
    try {
      body = (await parseFeishuBody(rawBody, c.env.FEISHU_ENCRYPT_KEY)) as typeof body;
    } catch {
      return c.json({ error: "Invalid encrypted payload" }, 400);
    }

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
        const papers = await queryPapersWithStats(c.env.DB, {
          date: value.batch_date,
          source_type: "auto",
          limit: 20,
        });
        updatedCard = buildDailyCard(
          value.batch_date,
          papers,
          c.env.WORKER_BASE_URL,
          c.env.SITE_BASE_URL
        );
      } else if (value.card_mode === "single") {
        const paper = await queryPaperByIdWithStats(c.env.DB, paperId);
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
      // Never overwrite the shared Daily Top 10 card; send leaderboard as a separate card message + toast
      const lb = await getLeaderboard(c.env.DB, "week");
      const { results: suggestedRows } = await c.env.DB.prepare(
        "SELECT * FROM interests WHERE status = 'suggested'"
      ).all<InterestRow>();
      const card = buildWeeklyLeaderboardCard(
        lb,
        suggestedRows.map(serializeInterest),
        c.env.SITE_BASE_URL
      );
      const targetChat = body.event?.context?.open_chat_id || c.env.FEISHU_CHAT_ID;
      if (targetChat && c.env.FEISHU_APP_ID && c.env.FEISHU_APP_SECRET) {
        const feishu = new FeishuClient(c.env, fetchImpl);
        const sendTask = feishu.sendCardMessage(targetChat, card).catch(() => {});
        try {
          c.executionCtx.waitUntil(sendTask);
        } catch {
          await sendTask;
        }
      }
      const topSummary = lb.users.length
        ? `本周榜首：${lb.users[0].name}（浏览 ${lb.users[0].open_papers} / 精读 ${lb.users[0].finish_papers}），完整榜单已发送至群聊`
        : "本周暂无阅读记录，完整榜单已发送至群聊";
      return c.json({
        toast: { type: "info", content: topSummary },
      });
    }

    return c.json({ toast: { type: "info", content: "操作已收到" } });
  });

  return router;
}
