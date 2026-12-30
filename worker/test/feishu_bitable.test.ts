import { describe, expect, it, vi } from "vitest";
import { createApp, handleScheduled } from "../src/index.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

async function seedBasicData(db: D1Database) {
  const now = "2026-12-20T08:00:00.000Z";
  await db
    .prepare(
      `INSERT INTO papers (
         paper_id, arxiv_id, title, title_zh, topic, published_date,
         site_url, arxiv_url, summary_short, source_type, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?)`
    )
    .bind(
      "20261220_2612.27226",
      "2612.27226",
      "MOSAIC",
      "MOSAIC：迟到指令记忆",
      "多模态与 VLM",
      "2026-12-20",
      "https://papers.example.com/202612/20261220_mosaic_2612.27226/",
      "https://arxiv.org/abs/2612.27226",
      "机器人记忆检索基准",
      now
    )
    .run();

  await db
    .prepare(
      `INSERT INTO interests (id, name, categories_json, keywords_json, weight, status, source, updated_at)
       VALUES
         ('agent-tools', 'Agent 与工具调用', '["cs.AI"]', '["agent","mcp"]', 1.2, 'active', 'preset', ?),
         ('world-models', '世界模型', '["cs.CV"]', '["world model"]', 1.0, 'suggested', 'auto', ?)`
    )
    .bind(now, now)
    .run();
}

describe("Feishu card callbacks, bot commands, and Bitable 3-table sync", () => {
  it("handles card challenge, toggle_finish/upvote with live card refresh, and approve_interest", async () => {
    const db = createTestD1();
    await seedBasicData(db);
    const env = createTestEnv(db);
    const app = createApp();

    // Challenge verification
    const ch = await app.request(
      "/feishu/card",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "url_verification",
          token: env.FEISHU_VERIFICATION_TOKEN,
          challenge: "chal_123",
        }),
      },
      env
    );
    expect(ch.status).toBe(200);
    expect(await ch.json()).toEqual({ challenge: "chal_123" });

    // Toggle finish ON
    const cb1 = await app.request(
      "/feishu/card",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          header: { token: env.FEISHU_VERIFICATION_TOKEN, event_type: "card.action.trigger" },
          event: {
            operator: { open_id: "ou_alice" },
            action: {
              value: {
                type: "toggle_finish",
                paper_id: "20261220_2612.27226",
                card_mode: "daily",
                batch_date: "2026-12-20",
              },
            },
          },
        }),
      },
      env
    );
    expect(cb1.status).toBe(200);
    const body1 = (await cb1.json()) as { toast: { content: string }; card: { data: unknown } };
    expect(body1.toast.content).toContain("精读");
    expect(JSON.stringify(body1.card)).toContain("✅ 精读 (1)");

    // Toggle finish OFF
    const cb2 = await app.request(
      "/feishu/card",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          header: { token: env.FEISHU_VERIFICATION_TOKEN, event_type: "card.action.trigger" },
          event: {
            operator: { open_id: "ou_alice" },
            action: {
              value: {
                type: "toggle_finish",
                paper_id: "20261220_2612.27226",
                card_mode: "daily",
                batch_date: "2026-12-20",
              },
            },
          },
        }),
      },
      env
    );
    const body2 = (await cb2.json()) as { card: unknown };
    expect(JSON.stringify(body2.card)).toContain("✅ 精读 (0)");

    // Approve suggested interest
    const appRes = await app.request(
      "/feishu/card",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          header: { token: env.FEISHU_VERIFICATION_TOKEN, event_type: "card.action.trigger" },
          event: {
            operator: { open_id: "ou_alice" },
            action: {
              value: { type: "approve_interest", interest_id: "world-models" },
            },
          },
        }),
      },
      env
    );
    expect(appRes.status).toBe(200);
    const updated = await db
      .prepare("SELECT status FROM interests WHERE id = 'world-models'")
      .first<{ status: string }>();
    expect(updated?.status).toBe("active");
  });

  it("handles @bot commands (/add, /topics, /topic add, /rank, /me) with event_id deduplication", async () => {
    const db = createTestD1();
    await seedBasicData(db);
    const env = createTestEnv(db);

    const replies: Array<{ messageId: string; body: unknown }> = [];
    let githubDispatches = 0;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/auth/v3/app_access_token/internal")) {
        return new Response(
          JSON.stringify({ code: 0, app_access_token: "a_tok", tenant_access_token: "t_tok" })
        );
      }
      if (url.includes("/actions/workflows/submit-paper.yml/dispatches")) {
        githubDispatches++;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/im/v1/messages/") && url.endsWith("/reply")) {
        const messageId = url.split("/im/v1/messages/")[1].split("/reply")[0];
        replies.push({ messageId, body: JSON.parse(String(init?.body || "{}")) });
        return new Response(JSON.stringify({ code: 0, data: {} }));
      }
      return new Response(JSON.stringify({ code: 0, data: {} }));
    });

    const app = createApp({ fetchImpl: mockFetch as unknown as typeof fetch });

    const makeMsgEvent = (eventId: string, msgId: string, text: string) => ({
      schema: "2.0",
      header: {
        event_id: eventId,
        event_type: "im.message.receive_v1",
        token: env.FEISHU_VERIFICATION_TOKEN,
      },
      event: {
        sender: { sender_id: { open_id: "ou_alice" } },
        message: {
          message_id: msgId,
          chat_id: env.FEISHU_CHAT_ID,
          content: JSON.stringify({ text }),
        },
      },
    });

    // Send /add twice with SAME event_id -> GitHub dispatch called only ONCE (Review Focus #3)
    const addPayload = makeMsgEvent("evt_dup_1", "om_1", "@_user_1 /add https://arxiv.org/abs/2612.88888v2");
    await app.request(
      "/feishu/event",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(addPayload) },
      env
    );
    await app.request(
      "/feishu/event",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(addPayload) },
      env
    );
    expect(githubDispatches).toBe(1);
    expect(replies).toHaveLength(1);

    // /topic add
    await app.request(
      "/feishu/event",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeMsgEvent("evt_2", "om_2", "@bot /topic add Embodied AI | robotics,manipulation | cs.RO")
        ),
      },
      env
    );
    const added = await db
      .prepare("SELECT id, name, categories_json, keywords_json FROM interests WHERE id = 'embodied-ai'")
      .first<{ id: string; name: string; categories_json: string; keywords_json: string }>();
    expect(added).toEqual({
      id: "embodied-ai",
      name: "Embodied AI",
      categories_json: '["cs.RO"]',
      keywords_json: '["robotics","manipulation"]',
    });

    // /author add, /org add, /authors, /author rm
    await app.request(
      "/feishu/event",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeMsgEvent("evt_a1", "om_a1", "@bot /author add Yinpeng Dong | 董胤蓬 (清华)")
        ),
      },
      env
    );
    await app.request(
      "/feishu/event",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeMsgEvent("evt_o1", "om_o1", "@bot /org add Sangfor | 深信服 | Qianlima Lab")
        ),
      },
      env
    );
    const trackedAuthor = await db
      .prepare("SELECT id, name, display_name, status FROM tracked_entities WHERE id = 'author-yinpeng-dong'")
      .first<{ id: string; name: string; display_name: string; status: string }>();
    expect(trackedAuthor).toEqual({
      id: "author-yinpeng-dong",
      name: "Yinpeng Dong",
      display_name: "董胤蓬 (清华)",
      status: "active",
    });

    // /topics, /authors, /authors Agent, /rank, /me, /author rm
    for (const [idx, cmd] of [
      "/topics",
      "/authors",
      "/authors Yinpeng",
      "/rank",
      "/me",
      "/author rm Yinpeng Dong",
    ].entries()) {
      const r = await app.request(
        "/feishu/event",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(makeMsgEvent(`evt_cmd_${idx}`, `om_cmd_${idx}`, cmd)),
        },
        env
      );
      expect(r.status).toBe(200);
    }
    const disabledAuthor = await db
      .prepare("SELECT status FROM tracked_entities WHERE id = 'author-yinpeng-dong'")
      .first<{ status: string }>();
    expect(disabledAuthor?.status).toBe("disabled");
    expect(replies.length).toBeGreaterThanOrEqual(10);

    // /api/watchlist/batch bulk upsert & summary mode for >25 entities
    const batchItems = Array.from({ length: 30 }, (_, i) => ({
      id: `author-bulk-${i}`,
      kind: "author",
      name: `Bulk Scholar ${i}`,
      display_name: `学者${i} (高校)`,
      affiliation: "Tsinghua University",
      topics: [i % 2 === 0 ? "Agent 安全" : "图学习"],
      boost: 2.5,
      status: "active",
      source: "preset",
    }));
    const batchRes = await app.request(
      "/api/watchlist/batch",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ items: batchItems }),
      },
      env
    );
    expect(batchRes.status).toBe(201);
    const batchJson = (await batchRes.json()) as { upserted: number };
    expect(batchJson.upserted).toBe(30);

    await app.request(
      "/feishu/event",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeMsgEvent("evt_authors_summary", "om_authors_summary", "/authors")),
      },
      env
    );
    const summaryReply = replies.find((r) => r.messageId === "om_authors_summary");
    expect(JSON.stringify(summaryReply?.body)).toContain("各领域覆盖学者数");
    expect(JSON.stringify(summaryReply?.body)).toContain("Agent 安全");
  });

  it("syncs 3 Bitable tables idempotently, resolves bidirectional interest conflicts, and retries on 429", async () => {
    const db = createTestD1();
    await seedBasicData(db);
    const now = "2026-12-20T09:00:00.000Z";
    await db
      .prepare("INSERT INTO users (open_id, name, updated_at) VALUES ('ou_alice', 'Alice', ?)")
      .bind(now)
      .run();
    await db
      .prepare(
        "INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at) VALUES ('20261220_2612.27226', 'ou_alice', 'open', 'feishu', 1, ?, ?)"
      )
      .bind(now, now)
      .run();

    const env = createTestEnv(db);

    // Simulated remote Bitable state for the 3 tables
    let recSeq = 1;
    let firstList429 = true;
    const remoteTables: Record<string, Array<{ record_id: string; fields: Record<string, unknown> }>> = {
      tbl_papers: [],
      tbl_users: [],
      tbl_watchlist: [
        // Brand-new scholar added directly in Feishu Bitable without id -> should pull into D1 & link to Agent topic
        {
          record_id: "rec_watch_new",
          fields: {
            展示名称: "杨耀东 (北大)",
            类型: "author",
            英文匹配名: "Yaodong Yang",
            所属领域: "Agent 与工具调用",
            所属单位: "Peking University",
            加权分: 2.5,
            状态: "active",
            来源: "manual",
            更新时间: "2026-12-20T12:10:00.000Z",
          },
        },
      ],
      tbl_interests: [
        // Remote row with newer timestamp than D1 ('2026-12-20T08:00:00.000Z') -> should update D1
        {
          record_id: "rec_int_existing",
          fields: {
            id: "agent-tools",
            名称: "Agent 与工具调用",
            arXiv分类: "cs.AI,cs.MA",
            关键词: "agent,mcp,computer use",
            权重: 1.8,
            状态: "active",
            来源: "preset",
            更新时间: "2026-12-20T12:00:00.000Z",
          },
        },
        // Brand-new row created in Bitable WITHOUT id -> should generate slug & write back
        {
          record_id: "rec_int_new",
          fields: {
            名称: "AI for Science",
            arXiv分类: "cs.AI,q-bio.QM",
            关键词: "protein,drug discovery",
            权重: 1.1,
            状态: "active",
            来源: "manual",
            更新时间: "2026-12-20T12:05:00.000Z",
          },
        },
      ],
    };

    let createdPapers = 0;
    let updatedPapers = 0;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/auth/v3/app_access_token/internal")) {
        return new Response(
          JSON.stringify({ code: 0, app_access_token: "a_tok", tenant_access_token: "t_tok" })
        );
      }
      if (url.includes("/im/v1/messages")) {
        return new Response(JSON.stringify({ code: 0, data: { message_id: "om_lb" } }));
      }
      if (url.includes("/actions/workflows/daily-papers.yml/dispatches")) {
        return new Response(null, { status: 204 });
      }
      if (url.includes("/actions/workflows/daily-threat-intel.yml/dispatches")) {
        return new Response(null, { status: 204 });
      }
      const batchCreateMatch = url.match(/\/tables\/([^/]+)\/records\/batch_create/);
      if (batchCreateMatch && (init?.method || "GET") === "POST") {
        const tableId = batchCreateMatch[1];
        const body = JSON.parse(String(init?.body || "{}")) as {
          records: Array<{ fields: Record<string, unknown> }>;
        };
        const createdRecs = body.records.map((r) => {
          const newId = `rec_${recSeq++}`;
          remoteTables[tableId].push({ record_id: newId, fields: r.fields });
          if (tableId === "tbl_papers") createdPapers++;
          return { record_id: newId };
        });
        return new Response(JSON.stringify({ code: 0, data: { records: createdRecs } }));
      }
      const batchUpdateMatch = url.match(/\/tables\/([^/]+)\/records\/batch_update/);
      if (batchUpdateMatch && (init?.method || "GET") === "POST") {
        const tableId = batchUpdateMatch[1];
        const body = JSON.parse(String(init?.body || "{}")) as {
          records: Array<{ record_id: string; fields: Record<string, unknown> }>;
        };
        for (const rec of body.records) {
          const item = remoteTables[tableId].find((r) => r.record_id === rec.record_id);
          if (item) item.fields = { ...item.fields, ...rec.fields };
          if (tableId === "tbl_papers") updatedPapers++;
        }
        return new Response(JSON.stringify({ code: 0, data: { records: body.records } }));
      }
      const match = url.match(/\/tables\/([^/]+)\/records(?:\/([^/?]+))?/);
      if (match) {
        const [, tableId, recordId] = match;
        const method = init?.method || "GET";
        if (method === "GET" && tableId === "tbl_interests" && firstList429) {
          firstList429 = false;
          return new Response("rate limited", { status: 429 });
        }
        if (method === "GET") {
          return new Response(
            JSON.stringify({ code: 0, data: { items: remoteTables[tableId] || [], has_more: false } })
          );
        }
        if (method === "POST") {
          const body = JSON.parse(String(init?.body || "{}")) as { fields: Record<string, unknown> };
          const newId = `rec_${recSeq++}`;
          remoteTables[tableId].push({ record_id: newId, fields: body.fields });
          if (tableId === "tbl_papers") createdPapers++;
          return new Response(JSON.stringify({ code: 0, data: { record: { record_id: newId } } }));
        }
        if (method === "PUT" && recordId) {
          const body = JSON.parse(String(init?.body || "{}")) as { fields: Record<string, unknown> };
          const item = remoteTables[tableId].find((r) => r.record_id === recordId);
          if (item) item.fields = { ...item.fields, ...body.fields };
          if (tableId === "tbl_papers") updatedPapers++;
          return new Response(JSON.stringify({ code: 0, data: { record: { record_id: recordId } } }));
        }
      }
      return new Response("not found", { status: 404 });
    });

    const app = createApp({ fetchImpl: mockFetch as unknown as typeof fetch });

    // First sync
    const sync1 = await app.request(
      "/api/sync/bitable",
      { method: "POST", headers: { Authorization: `Bearer ${env.API_TOKEN}` } },
      env
    );
    expect(sync1.status).toBe(200);
    expect(createdPapers).toBe(1);
    expect(updatedPapers).toBe(0);

    // Check D1 pulled newer remote weight for agent-tools
    const agent = await db
      .prepare("SELECT weight, keywords_json FROM interests WHERE id = 'agent-tools'")
      .first<{ weight: number; keywords_json: string }>();
    expect(agent?.weight).toBe(1.8);
    expect(JSON.parse(agent!.keywords_json)).toContain("computer use");

    // Check new Bitable row without id got slugified into D1 & written back to Bitable
    const ai4s = await db
      .prepare("SELECT id, name FROM interests WHERE id = 'ai-for-science'")
      .first<{ id: string; name: string }>();
    expect(ai4s).toEqual({ id: "ai-for-science", name: "AI for Science" });
    expect(remoteTables.tbl_interests.find((r) => r.record_id === "rec_int_new")?.fields.id).toBe(
      "ai-for-science"
    );

    // Check new Bitable watchlist scholar pulled into D1 & DuplexLinked onto 《关注方向配置》
    const pulledAuthor = await db
      .prepare("SELECT id, name, display_name, topics_json FROM tracked_entities WHERE id = 'author-yaodong-yang'")
      .first<{ id: string; name: string; display_name: string; topics_json: string }>();
    expect(pulledAuthor).toEqual({
      id: "author-yaodong-yang",
      name: "Yaodong Yang",
      display_name: "杨耀东 (北大)",
      topics_json: '["Agent 与工具调用"]',
    });
    expect(
      remoteTables.tbl_interests.find((r) => r.record_id === "rec_int_existing")?.fields["关注专家与机构"]
    ).toEqual(["rec_watch_new"]);

    // Second sync -> updates existing paper record, zero duplicate creates
    const sync2 = await app.request(
      "/api/sync/bitable",
      { method: "POST", headers: { Authorization: `Bearer ${env.API_TOKEN}` } },
      env
    );
    expect(sync2.status).toBe(200);
    expect(createdPapers).toBe(1);
    expect(updatedPapers).toBe(1);
    expect(remoteTables.tbl_interests.filter((r) => r.fields.id === "ai-for-science")).toHaveLength(1);

    // Verify Friday weekly leaderboard cron runs cleanly
    await handleScheduled("0 10 * * 5", env, mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/im/v1/messages?receive_id_type=chat_id"),
      expect.anything()
    );

    // Verify daily 00:00 UTC (08:00 CST) cron dispatches daily-papers.yml on GitHub Actions
    await handleScheduled("0 0 * * *", env, mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/actions/workflows/daily-papers.yml/dispatches"),
      expect.objectContaining({ method: "POST" })
    );

    // Verify 2-hour threat intel cron dispatches daily-threat-intel.yml on GitHub Actions
    await handleScheduled("15 */2 * * *", env, mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/actions/workflows/daily-threat-intel.yml/dispatches"),
      expect.objectContaining({ method: "POST" })
    );
  });
});
