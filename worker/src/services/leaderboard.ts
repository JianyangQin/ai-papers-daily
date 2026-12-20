import type { InterestDTO } from "../types.js";

export type StatsPeriod = "week" | "month" | "all";

export interface LeaderboardUser {
  open_id: string;
  name: string;
  open_papers: number;
  finish_papers: number;
  upvotes: number;
  score: number;
}

export interface HotPaper {
  paper_id: string;
  title_zh: string;
  topic: string;
  site_url: string;
  summary_short: string;
  open_users: number;
  finish_users: number;
  upvotes: number;
}

export interface LeaderboardData {
  period: StatsPeriod;
  since: string | null;
  users: LeaderboardUser[];
  hot_papers: HotPaper[];
}

export interface UserStatsData {
  open_id: string;
  name: string;
  open_papers: number;
  finish_papers: number;
  upvotes: number;
  favorite_topic: string;
  recent_papers: Array<{
    paper_id: string;
    title_zh: string;
    topic: string;
    site_url: string;
    last_at: string;
  }>;
}

function periodStartIso(period: StatsPeriod): string | null {
  if (period === "all") return null;
  const days = period === "week" ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export async function getLeaderboard(
  db: D1Database,
  period: StatsPeriod = "week",
  hotLimit = 5
): Promise<LeaderboardData> {
  const since = periodStartIso(period);
  const timeClause = since ? "AND r.first_at >= ?" : "";

  const userSql = `
    SELECT
      r.open_id AS open_id,
      COALESCE(u.name, r.open_id) AS name,
      SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS open_papers,
      SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) AS finish_papers,
      SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END) AS upvotes
    FROM read_events r
    LEFT JOIN users u ON u.open_id = r.open_id
    WHERE r.open_id != 'anonymous' ${timeClause}
    GROUP BY r.open_id
    ORDER BY (SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) * 2 + SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END)) DESC,
             open_papers DESC
    LIMIT 10
  `;

  const userStmt = db.prepare(userSql);
  const { results: userRows } = await (since ? userStmt.bind(since) : userStmt).all<{
    open_id: string;
    name: string;
    open_papers: number;
    finish_papers: number;
    upvotes: number;
  }>();

  const users: LeaderboardUser[] = userRows.map((row) => {
    const openPapers = Number(row.open_papers ?? 0);
    const finishPapers = Number(row.finish_papers ?? 0);
    const upvotes = Number(row.upvotes ?? 0);
    return {
      open_id: row.open_id,
      name: row.name,
      open_papers: openPapers,
      finish_papers: finishPapers,
      upvotes,
      score: finishPapers * 2 + openPapers,
    };
  });

  const safeHotLimit = Math.min(Math.max(Math.trunc(hotLimit), 1), 50);
  const hotSql = `
    SELECT
      p.paper_id,
      p.title_zh,
      p.topic,
      p.site_url,
      p.summary_short,
      SUM(CASE WHEN r.event_type = 'open' THEN 1 ELSE 0 END) AS open_users,
      SUM(CASE WHEN r.event_type = 'finish' THEN 1 ELSE 0 END) AS finish_users,
      SUM(CASE WHEN r.event_type = 'upvote' THEN 1 ELSE 0 END) AS upvotes
    FROM papers p
    JOIN read_events r ON r.paper_id = p.paper_id
    WHERE 1 = 1 ${timeClause}
    GROUP BY p.paper_id
    ORDER BY open_users DESC, finish_users DESC, upvotes DESC
    LIMIT ?
  `;
  const hotStmt = db.prepare(hotSql);
  const { results: hotRows } = await (since
    ? hotStmt.bind(since, safeHotLimit)
    : hotStmt.bind(safeHotLimit)
  ).all<HotPaper>();
  const hot_papers = hotRows.map((r) => ({
    ...r,
    open_users: Number(r.open_users ?? 0),
    finish_users: Number(r.finish_users ?? 0),
    upvotes: Number(r.upvotes ?? 0),
  }));

  return { period, since, users, hot_papers };
}

export async function getUserStats(db: D1Database, openId: string): Promise<UserStatsData> {
  const userRow = await db
    .prepare("SELECT name FROM users WHERE open_id = ?")
    .bind(openId)
    .first<{ name: string }>();

  const counts = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN event_type = 'open' THEN 1 ELSE 0 END), 0) AS open_papers,
         COALESCE(SUM(CASE WHEN event_type = 'finish' THEN 1 ELSE 0 END), 0) AS finish_papers,
         COALESCE(SUM(CASE WHEN event_type = 'upvote' THEN 1 ELSE 0 END), 0) AS upvotes
       FROM read_events
       WHERE open_id = ?`
    )
    .bind(openId)
    .first<{ open_papers: number; finish_papers: number; upvotes: number }>();

  const fav = await db
    .prepare(
      `SELECT p.topic, COUNT(*) AS cnt
       FROM read_events r
       JOIN papers p ON p.paper_id = r.paper_id
       WHERE r.open_id = ? AND r.event_type IN ('open', 'finish')
       GROUP BY p.topic
       ORDER BY cnt DESC
       LIMIT 1`
    )
    .bind(openId)
    .first<{ topic: string }>();

  const { results: recent } = await db
    .prepare(
      `SELECT p.paper_id, p.title_zh, p.topic, p.site_url, MAX(r.last_at) AS last_at
       FROM read_events r
       JOIN papers p ON p.paper_id = r.paper_id
       WHERE r.open_id = ?
       GROUP BY p.paper_id
       ORDER BY last_at DESC
       LIMIT 10`
    )
    .bind(openId)
    .all<{
      paper_id: string;
      title_zh: string;
      topic: string;
      site_url: string;
      last_at: string;
    }>();

  return {
    open_id: openId,
    name: userRow?.name ?? openId,
    open_papers: Number(counts?.open_papers ?? 0),
    finish_papers: Number(counts?.finish_papers ?? 0),
    upvotes: Number(counts?.upvotes ?? 0),
    favorite_topic: fav?.topic ?? "暂无",
    recent_papers: recent,
  };
}

export function buildWeeklyLeaderboardCard(
  data: LeaderboardData,
  suggestedInterests: InterestDTO[],
  siteBaseUrl: string
): Record<string, unknown> {
  const rankLines = data.users.length
    ? data.users
        .map(
          (u, idx) =>
            `${idx + 1}. **${u.name}** — 浏览 ${u.open_papers} 篇 | 精读 ${u.finish_papers} 篇（积分 ${u.score}）`
        )
        .join("\n")
    : "本周暂无个人阅读记录，点击论文链接即可自动统计！";

  const hotLines = data.hot_papers.length
    ? data.hot_papers
        .map(
          (p, idx) =>
            `${idx + 1}. [${p.topic}] [${p.title_zh}](${p.site_url}) — ${p.open_users} 人浏览 / ${p.finish_users} 人精读`
        )
        .join("\n")
    : "暂无热门论文数据。";

  const elements: Record<string, unknown>[] = [
    {
      tag: "markdown",
      content: `**🏆 个人阅读榜 Top 10**\n${rankLines}`,
    },
    { tag: "hr" },
    {
      tag: "markdown",
      content: `**🔥 最受欢迎论文 Top 5**\n${hotLines}`,
    },
  ];

  if (suggestedInterests.length > 0) {
    elements.push({ tag: "hr" });
    elements.push({
      tag: "markdown",
      content: "**🌱 自动发现的潜力研究方向（点击一键启用）**",
    });
    for (const topic of suggestedInterests.slice(0, 3)) {
      elements.push({
        tag: "column_set",
        flex_mode: "none",
        columns: [
          {
            tag: "column",
            width: "weighted",
            weight: 3,
            elements: [
              {
                tag: "markdown",
                content: `**${topic.name}**（关键词：${topic.keywords.slice(0, 5).join(", ")}）`,
              },
            ],
          },
          {
            tag: "column",
            width: "weighted",
            weight: 1,
            elements: [
              {
                tag: "button",
                text: { tag: "plain_text", content: "➕ 启用方向" },
                type: "primary",
                size: "small",
                behaviors: [
                  {
                    type: "callback",
                    value: { type: "approve_interest", interest_id: topic.id },
                  },
                ],
              },
            ],
          },
        ],
      });
    }
  }

  elements.push({ tag: "hr" });
  elements.push({
    tag: "button",
    text: { tag: "plain_text", content: "🌐 打开论文阅读站" },
    type: "default",
    behaviors: [{ type: "open_url", default_url: siteBaseUrl }],
  });

  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "indigo",
      title: {
        tag: "plain_text",
        content: `📊 AI 论文阅读榜（${data.period === "week" ? "本周" : data.period === "month" ? "本月" : "总榜"}）`,
      },
    },
    body: { elements },
  };
}
