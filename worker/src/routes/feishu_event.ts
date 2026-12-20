import { Hono } from "hono";
import { parseFeishuBody, verifyFeishuSignature } from "../auth.js";
import { FeishuClient } from "../services/feishu_api.js";
import {
  buildWeeklyLeaderboardCard,
  getLeaderboard,
  getUserStats,
} from "../services/leaderboard.js";
import {
  type AppOptions,
  type Env,
  type InterestRow,
  serializeInterest,
  slugifyInterestId,
} from "../types.js";
import { submitPaperRequest } from "./papers.js";

function stripMentions(raw: string): string {
  return raw
    .replace(/@_user_\d+/g, "")
    .replace(/@\S+/g, (m) => (m.startsWith("@bot") ? "" : m))
    .trim();
}

export function createFeishuEventRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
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
      header?: { event_id?: string; event_type?: string };
      event?: {
        sender?: { sender_id?: { open_id?: string } };
        message?: { message_id?: string; chat_id?: string; content?: string };
      };
    };
    try {
      body = (await parseFeishuBody(rawBody, c.env.FEISHU_ENCRYPT_KEY)) as typeof body;
    } catch {
      return c.json({ error: "Invalid encrypted payload" }, 400);
    }

    if (body.type === "url_verification" && body.challenge) {
      return c.json({ challenge: body.challenge });
    }

    // Atomic event deduplication via INSERT OR IGNORE (safe under concurrent retries)
    const eventId = body.header?.event_id;
    if (eventId) {
      const ins = await c.env.DB.prepare(
        "INSERT OR IGNORE INTO processed_events (event_id, processed_at) VALUES (?, ?)"
      )
        .bind(eventId, new Date().toISOString())
        .run();
      if (Number(ins.meta.changes ?? 0) === 0) {
        return c.json({ ok: true, duplicate: true });
      }
    }

    if (body.header?.event_type !== "im.message.receive_v1") {
      return c.json({ ok: true });
    }

    const messageId = body.event?.message?.message_id;
    const senderId = body.event?.sender?.sender_id?.open_id || "unknown";
    if (!messageId) return c.json({ ok: true });

    let rawText = "";
    try {
      const contentObj = JSON.parse(body.event?.message?.content || "{}") as { text?: string };
      rawText = contentObj.text || "";
    } catch {
      rawText = "";
    }

    const cmd = stripMentions(rawText);
    const feishu = new FeishuClient(c.env, fetchImpl);

    const handleCommand = async () => {
      if (cmd.startsWith("/add ")) {
        const target = cmd.slice(5).trim();
        try {
          const res = await submitPaperRequest(
            c.env.DB,
            c.env,
            { arxiv_url_or_id: target, submitted_by: senderId, push_feishu: true },
            fetchImpl
          );
          const text = res.accepted
            ? `✅ 已将论文 ${res.arxiv_id} 加入解读队列，约 2~3 分钟后发布并推送到群。`
            : `ℹ️ 论文 ${res.arxiv_id} 已发布过（${res.paper_id}），无需重复提交。`;
          await feishu.replyMessage(messageId, { text }, "text");
        } catch (err) {
          const msg = err instanceof Error ? err.message : "提交失败";
          await feishu.replyMessage(messageId, { text: `❌ 无法提交论文：${msg}` }, "text");
        }
        return;
      }

      if (cmd === "/topics") {
        const { results } = await c.env.DB.prepare(
          "SELECT * FROM interests WHERE status IN ('active', 'suggested') ORDER BY status ASC, weight DESC"
        ).all<InterestRow>();
        const lines = results.map((r) => {
          const dto = serializeInterest(r);
          const badge = dto.status === "active" ? "✅" : "🌱(待确认)";
          return `${badge} ${dto.name} [${dto.id}] — 权重 ${dto.weight} | 关键词：${dto.keywords.slice(0, 5).join(", ")}`;
        });
        await feishu.replyMessage(
          messageId,
          { text: lines.length ? `当前研究方向：\n${lines.join("\n")}` : "暂无研究方向。" },
          "text"
        );
        return;
      }

      if (cmd.startsWith("/topic add ")) {
        const parts = cmd
          .slice("/topic add ".length)
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "用法：/topic add 方向名称 | 关键词1,关键词2 [| cs.AI,cs.CL]" },
            "text"
          );
          return;
        }
        const keywords = parts[1]
          ? parts[1].split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : [name];
        const categories = parts[2]
          ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : ["cs.AI", "cs.CL"];
        const id = slugifyInterestId(name);
        const now = new Date().toISOString();

        await c.env.DB.prepare(
          `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
           VALUES (?, ?, ?, ?, 1.0, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             categories_json = excluded.categories_json,
             keywords_json = excluded.keywords_json,
             status = 'active',
             updated_at = excluded.updated_at`
        )
          .bind(id, name, JSON.stringify(categories), JSON.stringify(keywords), now)
          .run();

        await feishu.replyMessage(
          messageId,
          { text: `✅ 已新增并启用研究方向「${name}」（id: ${id}，分类: ${categories.join(",")}）。` },
          "text"
        );
        return;
      }

      if (cmd === "/rank") {
        const lb = await getLeaderboard(c.env.DB, "week");
        const { results: suggested } = await c.env.DB.prepare(
          "SELECT * FROM interests WHERE status = 'suggested'"
        ).all<InterestRow>();
        const card = buildWeeklyLeaderboardCard(
          lb,
          suggested.map(serializeInterest),
          c.env.SITE_BASE_URL
        );
        await feishu.replyMessage(messageId, card, "interactive");
        return;
      }

      if (cmd === "/me") {
        const stats = await getUserStats(c.env.DB, senderId);
        const recent = stats.recent_papers
          .slice(0, 5)
          .map((p, i) => `${i + 1}. [${p.topic}] ${p.title_zh}`)
          .join("\n");
        const text = [
          `📖 ${stats.name} 的阅读统计：`,
          `• 累计浏览：${stats.open_papers} 篇 | 精读打卡：${stats.finish_papers} 篇 | 推荐：${stats.upvotes} 篇`,
          `• 最常关注方向：${stats.favorite_topic}`,
          recent ? `\n最近阅读：\n${recent}` : "",
        ]
          .filter(Boolean)
          .join("\n");
        await feishu.replyMessage(messageId, { text }, "text");
        return;
      }

      await feishu.replyMessage(
        messageId,
        {
          text: "可用指令：\n• /add <arxiv链接或ID>\n• /topics\n• /topic add <名称> | <关键词> [| cs.AI]\n• /rank\n• /me",
        },
        "text"
      );
    };

    const task = handleCommand();
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      await task;
    }

    return c.json({ ok: true });
  });

  return router;
}
