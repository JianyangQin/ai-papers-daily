import type { PaperWithStats } from "../types.js";

function trackingUrl(workerBaseUrl: string, paperId: string): string {
  return `${workerBaseUrl.replace(/\/+$/, "")}/r/${encodeURIComponent(paperId)}?src=feishu`;
}

export function buildDailyCard(
  batchDate: string,
  papers: PaperWithStats[],
  workerBaseUrl: string,
  siteBaseUrl: string
): Record<string, unknown> {
  const topics = Array.from(new Set(papers.map((p) => p.topic)));
  const elements: Record<string, unknown>[] = [
    {
      tag: "markdown",
      content: `覆盖方向：${topics.map((t) => `\`${t}\``).join(" ")}  ·  共 **${papers.length}** 篇精选`,
    },
  ];

  papers.forEach((paper, idx) => {
    elements.push({ tag: "hr" });
    const badgeLine = paper.highlights ? `\n${paper.highlights}` : "";
    elements.push({
      tag: "markdown",
      content: `**#${idx + 1} [${paper.topic}] ${paper.title_zh}**${badgeLine}\n${paper.summary_short}`,
    });
    elements.push({
      tag: "column_set",
      flex_mode: "none",
      columns: [
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `📖 阅读解读 (${paper.open_users})` },
              type: "primary",
              size: "small",
              behaviors: [{ type: "open_url", default_url: trackingUrl(workerBaseUrl, paper.paper_id) }],
            },
          ],
        },
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `✅ 精读 (${paper.finish_users})` },
              type: "default",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    type: "toggle_finish",
                    paper_id: paper.paper_id,
                    card_mode: "daily",
                    batch_date: batchDate,
                  },
                },
              ],
            },
          ],
        },
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: `👍 推荐 (${paper.upvotes})` },
              type: "default",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    type: "toggle_upvote",
                    paper_id: paper.paper_id,
                    card_mode: "daily",
                    batch_date: batchDate,
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  elements.push({ tag: "hr" });
  elements.push({
    tag: "column_set",
    flex_mode: "none",
    columns: [
      {
        tag: "column",
        width: "auto",
        elements: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "📊 本周阅读榜" },
            type: "default",
            size: "small",
            behaviors: [{ type: "callback", value: { type: "show_leaderboard" } }],
          },
        ],
      },
      {
        tag: "column",
        width: "auto",
        elements: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "🌐 打开完整论文站" },
            type: "default",
            size: "small",
            behaviors: [{ type: "open_url", default_url: siteBaseUrl }],
          },
        ],
      },
    ],
  });

  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `📚 今日 AI 论文精选 Top ${papers.length} · ${batchDate}`,
      },
    },
    body: { elements },
  };
}

export function buildSinglePaperCard(
  paper: PaperWithStats,
  workerBaseUrl: string,
  siteBaseUrl: string
): Record<string, unknown> {
  return {
    schema: "2.0",
    config: { wide_screen_mode: true },
    header: {
      template: "turquoise",
      title: {
        tag: "plain_text",
        content: `📄 论文精选解读 · ${paper.topic}`,
      },
    },
    body: {
      elements: [
        {
          tag: "markdown",
          content: `**${paper.title_zh}**\n*${paper.title}*${paper.highlights ? `\n${paper.highlights}` : ""}\n\n${paper.summary_short}\n\n来源：${paper.submitted_by ? `团队成员推荐 (${paper.submitted_by})` : "手动提交"}`,
        },
        { tag: "hr" },
        {
          tag: "column_set",
          flex_mode: "none",
          columns: [
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `📖 阅读解读 (${paper.open_users})` },
                  type: "primary",
                  size: "small",
                  behaviors: [
                    { type: "open_url", default_url: trackingUrl(workerBaseUrl, paper.paper_id) },
                  ],
                },
              ],
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `✅ 精读 (${paper.finish_users})` },
                  type: "default",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        type: "toggle_finish",
                        paper_id: paper.paper_id,
                        card_mode: "single",
                      },
                    },
                  ],
                },
              ],
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: `👍 推荐 (${paper.upvotes})` },
                  type: "default",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        type: "toggle_upvote",
                        paper_id: paper.paper_id,
                        card_mode: "single",
                      },
                    },
                  ],
                },
              ],
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: "🌐 论文站" },
                  type: "default",
                  size: "small",
                  behaviors: [{ type: "open_url", default_url: siteBaseUrl }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}
