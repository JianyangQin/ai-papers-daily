import { describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import { syncIntelBitableTables } from "../src/intel/bitable_intel.js";
import { ingestIntelItems, listIntelItems } from "../src/intel/repo_items.js";
import { listIntelSources, upsertIntelSource } from "../src/intel/repo_sources.js";
import { FeishuClient } from "../src/services/feishu_api.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

describe("Research Intel Network: Bitable 2-way Sync & Feishu Bot Commands", () => {
  it("skips cleanly when BITABLE_INTEL_* env vars are unset (zero impact on AI Papers Daily)", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    let calls = 0;
    const feishu = new FeishuClient(env, async () => {
      calls += 1;
      return new Response("{}");
    });
    const counts = await syncIntelBitableTables(db, env, feishu);
    expect(counts).toEqual({
      sources: { created: 0, updated: 0, pulled: 0 },
      grants: { created: 0, updated: 0, pulled: 0 },
    });
    expect(calls).toBe(0);
  });

  it("bidirectionally syncs Intel Sources table and Grants tracking status with Bitable", async () => {
    const db = createTestD1();
    const env = createTestEnv(db, {
      BITABLE_INTEL_SOURCES_TABLE_ID: "tbl_intel_src",
      BITABLE_INTEL_GRANTS_TABLE_ID: "tbl_intel_grants",
    });

    await upsertIntelSource(db, {
      id: "gov-nsfc",
      category_group: "1_政务公开申报指南",
      name: "国自然公开指南",
      adapter: "html_list",
      runtime: "cloud",
      channel: "gov",
      default_category: "grant",
      target: "https://www.nsfc.gov.cn/publish/portal0/tab434/",
    });

    await ingestIntelItems(db, [
      {
        id: "intel_g1",
        url_hash: "hash_g1",
        category: "grant",
        title_raw: "NSFC AI Safety",
        title_zh: "国自然人工智能安全专项公开指南",
        summary_zh: "支持大模型安全评测。",
        primary_url: "https://www.nsfc.gov.cn/g1",
        source_id: "gov-nsfc",
        channel: "gov",
        published_at: new Date().toISOString(),
        funder: "国家自然科学基金委",
        deadline_at: "2027-03-15",
        score: 9.0,
      },
    ]);

    const pushedRecords: Array<{ url: string; method: string; body?: unknown }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method || "GET";
      if (url.includes("/auth/v3/")) {
        return new Response(
          JSON.stringify({
            code: 0,
            app_access_token: "app_tok_test",
            tenant_access_token: "tok_test",
            expire: 7200,
          })
        );
      }
      if (url.includes("tbl_intel_src/records") && method === "GET") {
        // User added a new Twitter scholar directly in Bitable!
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              items: [
                {
                  record_id: "rec_tw_new",
                  fields: {
                    源ID: "tw-dawnsong",
                    分类组: "7_Twitter大牛与机构",
                    监控源名称: "Dawn Song",
                    适配器: "twitter",
                    运行通道: "local",
                    默认情报类别: "trend",
                    目标地址或账号或关键词: "@DawnSongTweet",
                    权重: 2.0,
                    状态: "active",
                  },
                },
              ],
              has_more: false,
            },
          })
        );
      }
      if (url.includes("tbl_intel_grants/records") && method === "GET") {
        // Team member marked intel_g1 as '拟申报' in Bitable
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              items: [
                {
                  record_id: "rec_g1",
                  fields: {
                    情报ID: "intel_g1",
                    团队跟进状态: "拟申报",
                  },
                },
              ],
              has_more: false,
            },
          })
        );
      }
      pushedRecords.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(
        JSON.stringify({
          code: 0,
          data: { records: [{ record_id: "rec_created_1" }] },
        })
      );
    };

    const feishu = new FeishuClient(env, mockFetch);
    const counts = await syncIntelBitableTables(db, env, feishu);

    expect(counts.sources.pulled).toBe(1);
    expect(counts.sources.created).toBe(1); // gov-nsfc pushed to Bitable
    expect(counts.sources.updated).toBe(1); // tw-dawnsong refreshed
    expect(counts.grants.pulled).toBe(1); // tracking_status updated

    const allSources = await listIntelSources(db);
    expect(allSources.map((s) => s.id).sort()).toEqual(["gov-nsfc", "tw-dawnsong"]);

    const items = await listIntelItems(db, { category: "grant" });
    expect(items[0].tracking_status).toBe("applying");
  });

  it("responds to /grants and /intel Feishu @bot commands with interactive cards", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const futureDdl = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);

    await ingestIntelItems(db, [
      {
        id: "intel_ccf_1",
        url_hash: "h_ccf_1",
        category: "grant",
        title_raw: "CCF Tencent Rhino-Bird",
        title_zh: "2027 CCF-腾讯犀牛鸟基金公开申报通知",
        summary_zh: "支持大模型与智能体安全研究。",
        takeaway_zh: "适合青年教师申请。",
        primary_url: "https://www.ccf.org.cn/rhino-2027",
        source_id: "ccf-funds",
        channel: "enterprise",
        published_at: new Date().toISOString(),
        funder: "CCF-腾讯犀牛鸟基金",
        funding_amount: "20万元",
        deadline_at: futureDdl,
        topics: ["Agent 安全"],
        score: 9.1,
      },
    ]);

    const replied: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/auth/v3/")) {
        return new Response(
          JSON.stringify({
            code: 0,
            app_access_token: "app_tok_test",
            tenant_access_token: "tok_test",
            expire: 7200,
          })
        );
      }
      if (url.includes("/reply")) {
        replied.push({ url, body: JSON.parse(String(init?.body || "{}")) as Record<string, unknown> });
      }
      return new Response(JSON.stringify({ code: 0, data: { message_id: "om_reply_1" } }));
    };

    const app = createApp({ fetchImpl: mockFetch });
    const res = await app.fetch(
      new Request("https://worker.test/feishu/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: env.FEISHU_VERIFICATION_TOKEN,
          header: { event_id: "evt_grants_1", event_type: "im.message.receive_v1" },
          event: {
            sender: { sender_id: { open_id: "ou_tester" } },
            message: {
              message_id: "om_msg_1",
              chat_id: "oc_test_chat",
              content: JSON.stringify({ text: "@_user_1 /grants Agent 安全" }),
            },
          },
        }),
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(replied).toHaveLength(1);
    expect(replied[0].body.msg_type).toBe("interactive");
    expect(String(replied[0].body.content)).toContain("CCF-腾讯犀牛鸟基金");
  });
});
