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
  type TrackedEntityRow,
  serializeInterest,
  serializeTrackedEntity,
  slugifyInterestId,
} from "../types.js";
import { submitPaperRequest } from "./papers.js";
import { handleIntelBotCommand } from "../intel/feishu_intel_card.js";

function stripMentions(raw: string): string {
  return raw
    .replace(/@_user_\d+/g, "")
    .replace(/@\S+/g, (m) => (m.startsWith("@bot") ? "" : m))
    .trim();
}

export function createFeishuEventRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl;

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
      if (await handleIntelBotCommand(cmd, messageId, c.env.DB, c.env, feishu)) {
        return;
      }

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

      if (
        cmd === "/authors" ||
        cmd === "/watchlist" ||
        cmd.startsWith("/authors ") ||
        cmd.startsWith("/watchlist ")
      ) {
        const filterQuery = cmd.includes(" ") ? cmd.slice(cmd.indexOf(" ") + 1).trim() : "";
        const { results } = await c.env.DB.prepare(
          "SELECT * FROM tracked_entities WHERE status = 'active' ORDER BY kind ASC, boost DESC, name ASC"
        ).all<TrackedEntityRow>();
        const items = results.map(serializeTrackedEntity);
        const authors = items.filter((i) => i.kind === "author");
        const orgs = items.filter((i) => i.kind === "affiliation");

        if (filterQuery) {
          const needle = filterQuery.toLowerCase();
          const matchedAuthors = authors.filter(
            (a) =>
              a.name.toLowerCase().includes(needle) ||
              a.display_name.toLowerCase().includes(needle) ||
              a.affiliation.toLowerCase().includes(needle) ||
              a.topics.some((t) => t.toLowerCase().includes(needle))
          );
          const matchedOrgs = orgs.filter(
            (o) =>
              o.name.toLowerCase().includes(needle) ||
              o.display_name.toLowerCase().includes(needle) ||
              o.topics.some((t) => t.toLowerCase().includes(needle))
          );
          const sections: string[] = [];
          if (matchedAuthors.length) {
            const shown = matchedAuthors.slice(0, 50);
            const overflow =
              matchedAuthors.length > shown.length
                ? `\n… 另有 ${matchedAuthors.length - shown.length} 位，可在飞书多维表格「按领域展开」视图查看`
                : "";
            sections.push(
              `🌟 匹配「${filterQuery}」的关注学者 (${matchedAuthors.length} 位)：\n` +
                shown.map((a) => `• ${a.display_name} (${a.name})`).join("\n") +
                overflow
            );
          }
          if (matchedOrgs.length) {
            sections.push(
              `🏛️ 匹配「${filterQuery}」的关注机构 (${matchedOrgs.length} 家)：\n` +
                matchedOrgs.map((o) => `• ${o.display_name} (${o.name})`).join("\n")
            );
          }
          await feishu.replyMessage(
            messageId,
            { text: sections.length ? sections.join("\n\n") : `未找到与「${filterQuery}」相关的关注学者或机构。` },
            "text"
          );
          return;
        }

        const sections: string[] = [];
        if (items.length <= 25) {
          if (authors.length) {
            sections.push(
              `🌟 关注学者 (${authors.length} 位)：\n` +
                authors
                  .map((a) => {
                    const tag = a.topics.length ? ` · 领域: ${a.topics.join("/")}` : "";
                    return `• ${a.display_name} (${a.name})${tag}`;
                  })
                  .join("\n")
            );
          }
          if (orgs.length) {
            sections.push(
              `🏛️ 关注机构/实验室 (${orgs.length} 家)：\n` +
                orgs
                  .map((o) => {
                    const tag = o.topics.length ? ` · 领域: ${o.topics.join("/")}` : "";
                    return `• ${o.display_name} (${o.name})${tag}`;
                  })
                  .join("\n")
            );
          }
        } else {
          const topicCounts = new Map<string, number>();
          for (const a of authors) {
            for (const t of a.topics) {
              topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
            }
          }
          const summaryLines = Array.from(topicCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([topic, count]) => `• ${topic}：${count} 位学者`);
          sections.push(
            `🌟 关注学者共 ${authors.length} 位 · 🏛️ 关注机构共 ${orgs.length} 家\n\n` +
              `各领域覆盖学者数：\n${summaryLines.join("\n")}\n\n` +
              `💡 查看具体领域名单：/authors <领域关键词>（如 /authors Agent 安全）` +
              (c.env.FEISHU_BITABLE_APP_TOKEN
                ? `\n📊 完整名单请见飞书多维表格：https://qcnvww7sz0ni.feishu.cn/base/${c.env.FEISHU_BITABLE_APP_TOKEN}`
                : "")
          );
        }
        await feishu.replyMessage(
          messageId,
          { text: sections.length ? sections.join("\n\n") : "暂无关注学者或机构。" },
          "text"
        );
        return;
      }

      if (cmd.startsWith("/author add ")) {
        const parts = cmd
          .slice("/author add ".length)
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "用法：/author add 英文署名 | 中文名(机构) [| 所属领域1,所属领域2]" },
            "text"
          );
          return;
        }
        const displayName = parts[1] || name;
        const topics = parts[2]
          ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : [];
        const id = `author-${slugifyInterestId(name)}`;
        const now = new Date().toISOString();

        await c.env.DB.prepare(
          `INSERT INTO tracked_entities (
             id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
           ) VALUES (?, 'author', ?, ?, '[]', '', ?, 2.5, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             display_name = excluded.display_name,
             topics_json = excluded.topics_json,
             status = 'active',
             updated_at = excluded.updated_at`
        )
          .bind(id, name, displayName, JSON.stringify(topics), now)
          .run();

        const topicNote = topics.length ? `，所属领域: ${topics.join("、")}` : "";
        await feishu.replyMessage(
          messageId,
          { text: `✅ 已加入关注学者：${displayName}（arXiv 署名: ${name}${topicNote}，加权 +2.5）。` },
          "text"
        );
        return;
      }

      if (cmd.startsWith("/author rm ")) {
        const key = cmd.slice("/author rm ".length).trim();
        const idGuess = key.startsWith("author-") ? key : `author-${slugifyInterestId(key)}`;
        const res = await c.env.DB.prepare(
          "UPDATE tracked_entities SET status = 'disabled', updated_at = ? WHERE kind = 'author' AND (id = ? OR LOWER(name) = LOWER(?))"
        )
          .bind(new Date().toISOString(), idGuess, key)
          .run();
        const text = res.meta.changes
          ? `✅ 已取消关注学者：${key}`
          : `⚠️ 未找到对应关注学者：${key}`;
        await feishu.replyMessage(messageId, { text }, "text");
        return;
      }

      if (cmd.startsWith("/org add ")) {
        const parts = cmd
          .slice("/org add ".length)
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean);
        const name = parts[0];
        if (!name) {
          await feishu.replyMessage(
            messageId,
            { text: "用法：/org add 机构英文名 | 中文简称 [| 所属领域1,所属领域2]" },
            "text"
          );
          return;
        }
        const displayName = parts[1] || name;
        const topics = parts[2]
          ? parts[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : [];
        const id = `org-${slugifyInterestId(name)}`;
        const now = new Date().toISOString();

        await c.env.DB.prepare(
          `INSERT INTO tracked_entities (
             id, kind, name, display_name, aliases_json, affiliation, topics_json, boost, status, source, updated_at
           ) VALUES (?, 'affiliation', ?, ?, '[]', ?, ?, 1.2, 'active', 'manual', ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             display_name = excluded.display_name,
             topics_json = excluded.topics_json,
             status = 'active',
             updated_at = excluded.updated_at`
        )
          .bind(id, name, displayName, displayName, JSON.stringify(topics), now)
          .run();

        const topicNote = topics.length ? `，所属领域: ${topics.join("、")}` : "";
        await feishu.replyMessage(
          messageId,
          { text: `✅ 已加入关注机构/实验室：${displayName}（匹配词: ${name}${topicNote}，加权 +1.2）。` },
          "text"
        );
        return;
      }

      if (cmd.startsWith("/org rm ")) {
        const key = cmd.slice("/org rm ".length).trim();
        const idGuess = key.startsWith("org-") ? key : `org-${slugifyInterestId(key)}`;
        const res = await c.env.DB.prepare(
          "UPDATE tracked_entities SET status = 'disabled', updated_at = ? WHERE kind = 'affiliation' AND (id = ? OR LOWER(name) = LOWER(?))"
        )
          .bind(new Date().toISOString(), idGuess, key)
          .run();
        const text = res.meta.changes
          ? `✅ 已取消关注机构：${key}`
          : `⚠️ 未找到对应关注机构：${key}`;
        await feishu.replyMessage(messageId, { text }, "text");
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
          text: "可用指令：\n• /add <arxiv链接或ID>\n• /topics\n• /topic add <名称> | <关键词> [| cs.AI]\n• /authors [领域关键词]（查看关注学者与机构）\n• /author add <英文署名> | <中文名(机构)> [| 所属领域1,所属领域2]\n• /author rm <英文署名或ID>\n• /org add <机构英文名> | <中文名> [| 所属领域1,所属领域2]\n• /rank\n• /me",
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
