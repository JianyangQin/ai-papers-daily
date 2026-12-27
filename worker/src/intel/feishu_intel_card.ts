import { FeishuClient } from "../services/feishu_api.js";
import type { Env } from "../types.js";
import { listIntelItems, patchIntelItem } from "./repo_items.js";
import type { IntelItemDTO } from "./types.js";

function formatDaysLeft(deadlineAt: string | null): string {
  if (!deadlineAt) return "常年/未注明";
  const diff = Math.ceil((Date.parse(deadlineAt) - Date.now()) / 86400_000);
  if (diff < 0) return `已截止(${deadlineAt})`;
  if (diff <= 14) return `🔥 剩 ${diff} 天 (${deadlineAt})`;
  return `剩 ${diff} 天 (${deadlineAt})`;
}

export function buildGrantsCard(
  grants: IntelItemDTO[],
  siteBaseUrl: string,
  title = "💰 科研项目申报雷达（开放中）"
): Record<string, unknown> {
  const base = siteBaseUrl.replace(/\/+$/, "");
  const lines =
    grants.length > 0
      ? grants.slice(0, 10).map((g, idx) => {
          const funder = g.funder ? `[${g.funder}] ` : "";
          const amount = g.funding_amount ? ` · 经费: ${g.funding_amount}` : "";
          const ddl = formatDaysLeft(g.deadline_at);
          const takeaway = g.takeaway_zh ? `\n   💡 ${g.takeaway_zh}` : "";
          return `**${idx + 1}. ${funder}[${g.title_zh}](${g.primary_url})**\n   ⏰ ${ddl}${amount}${takeaway}`;
        })
      : ["当前暂无未截止的高匹配公开申报项目。"];

  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "wathet",
      title: { tag: "plain_text", content: title },
    },
    body: {
      elements: [
        { tag: "markdown", content: lines.join("\n\n") },
        ...(base
          ? [
              { tag: "hr" },
              {
                tag: "markdown",
                content: `🌐 [打开科研情报态势总台](${base}/monitor/) · 💰 [项目申报全表](${base}/grants/)`,
              },
            ]
          : []),
      ],
    },
  };
}

export function buildIntelBriefCard(
  items: IntelItemDTO[],
  topicFilter: string,
  siteBaseUrl: string
): Record<string, unknown> {
  const base = siteBaseUrl.replace(/\/+$/, "");
  const headerText = topicFilter
    ? `📡 科研情报简报 · 方向「${topicFilter}」`
    : "📡 科研情报网 · 近 3 日精选风向与需求";

  const catIcon: Record<string, string> = {
    grant: "💰",
    demand: "🏛️",
    policy: "🛡️",
    trend: "📡",
    deadline: "⏰",
  };

  const lines =
    items.length > 0
      ? items.slice(0, 10).map((it, idx) => {
          const icon = catIcon[it.category] || "📌";
          const topics = it.topics.length > 0 ? ` \`${it.topics.slice(0, 2).join(" / ")}\`` : "";
          const srcCnt = it.sources.length > 1 ? `（${it.sources.length}个信源）` : "";
          return `**${idx + 1}. ${icon} [${it.title_zh}](${it.primary_url})**${topics}${srcCnt}\n   ${it.takeaway_zh || it.summary_zh.slice(0, 120)}`;
        })
      : ["近 3 天暂无匹配该条件的新增高分情报。"];

  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "indigo",
      title: { tag: "plain_text", content: headerText },
    },
    body: {
      elements: [
        { tag: "markdown", content: lines.join("\n\n") },
        ...(base
          ? [
              { tag: "hr" },
              {
                tag: "markdown",
                content: `🌐 [进入情报态势总台](${base}/monitor/) · 📄 [返回 AI Papers Daily](${base}/)`,
              },
            ]
          : []),
      ],
    },
  };
}

export async function notifyHighPriorityGrants(
  db: D1Database,
  env: Env,
  grants: IntelItemDTO[],
  fetchImpl?: typeof fetch
): Promise<void> {
  if (!env.FEISHU_CHAT_ID || !env.FEISHU_APP_ID || grants.length === 0) return;
  const feishu = new FeishuClient(env, fetchImpl);
  const card = buildGrantsCard(
    grants,
    env.SITE_BASE_URL,
    `🚨 发现 ${grants.length} 项高匹配公开科研申报指南`
  );
  await feishu.sendCardMessage(env.FEISHU_CHAT_ID, card);
  for (const g of grants) {
    await patchIntelItem(db, g.id, { feishu_notified: true });
  }
}

/**
 * Handles /grants and /intel [topic] Feishu @bot commands.
 * Returns true if the command was handled; false to let existing AI Papers Daily commands run.
 */
export async function handleIntelBotCommand(
  cmd: string,
  messageId: string,
  db: D1Database,
  env: Env,
  feishu: FeishuClient
): Promise<boolean> {
  if (cmd === "/grants" || cmd.startsWith("/grants ")) {
    const topic = cmd.slice(7).trim();
    const grants = await listIntelItems(db, {
      category: "grant",
      topic: topic || undefined,
      open_only: true,
      limit: 10,
    });
    const card = buildGrantsCard(
      grants,
      env.SITE_BASE_URL,
      topic ? `💰 可申报项目 · ${topic}` : "💰 科研项目申报雷达（开放中）"
    );
    await feishu.replyMessage(messageId, card, "interactive");
    return true;
  }

  if (cmd === "/intel" || cmd.startsWith("/intel ")) {
    const topic = cmd.slice(6).trim();
    const items = await listIntelItems(db, {
      topic: topic || undefined,
      days: 3,
      limit: 10,
    });
    const card = buildIntelBriefCard(items, topic, env.SITE_BASE_URL);
    await feishu.replyMessage(messageId, card, "interactive");
    return true;
  }

  return false;
}
