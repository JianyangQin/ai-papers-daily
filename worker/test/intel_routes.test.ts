import { describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

describe("Research Intel Network: Sources CRUD, Items Ingest & Public Snapshot", () => {
  it("enforces Bearer auth on /api/intel/* and exposes full CRUD for categorized sources", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const app = createApp();
    const authHeaders = {
      Authorization: "Bearer test-api-token",
      "Content-Type": "application/json",
    };

    // Unauthenticated call rejected
    const unauth = await app.fetch(new Request("https://worker.test/api/intel/sources"), env);
    expect(unauth.status).toBe(401);

    // Batch seed upsert
    const seedRes = await app.fetch(
      new Request("https://worker.test/api/intel/sources", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          sources: [
            {
              id: "gov-nsfc-guides",
              category_group: "1_政务公开申报指南",
              name: "国家自然科学基金委-公开项目指南",
              adapter: "html_list",
              runtime: "cloud",
              channel: "gov",
              default_category: "grant",
              target: "https://www.nsfc.gov.cn/publish/portal0/tab434/",
              rules: { must_keywords: ["人工智能", "安全", "指南"] },
              weight: 2.0,
            },
            {
              id: "tw-karpathy",
              category_group: "7_Twitter大牛与机构",
              name: "Andrej Karpathy (@karpathy)",
              adapter: "twitter",
              runtime: "local",
              channel: "twitter",
              default_category: "trend",
              target: "@karpathy",
              weight: 1.8,
            },
          ],
        }),
      }),
      env
    );
    expect(seedRes.status).toBe(201);
    expect((await seedRes.json()) as { upserted: number }).toEqual({ upserted: 2 });

    // Filter by runtime=cloud
    const cloudList = await app.fetch(
      new Request("https://worker.test/api/intel/sources?runtime=cloud", {
        headers: { Authorization: "Bearer test-api-token" },
      }),
      env
    );
    expect(cloudList.status).toBe(200);
    const cloudBody = (await cloudList.json()) as { sources: Array<{ id: string }> };
    expect(cloudBody.sources.map((s) => s.id)).toEqual(["gov-nsfc-guides"]);

    // Patch weight & pause
    const patchRes = await app.fetch(
      new Request("https://worker.test/api/intel/sources/tw-karpathy", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ weight: 2.5, status: "paused" }),
      }),
      env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { source: { weight: number; status: string } };
    expect(patched.source.weight).toBe(2.5);
    expect(patched.source.status).toBe("paused");

    // Soft delete hides from default list
    const delRes = await app.fetch(
      new Request("https://worker.test/api/intel/sources/tw-karpathy", {
        method: "DELETE",
        headers: { Authorization: "Bearer test-api-token" },
      }),
      env
    );
    expect(delRes.status).toBe(200);

    const activeList = await app.fetch(
      new Request("https://worker.test/api/intel/sources", {
        headers: { Authorization: "Bearer test-api-token" },
      }),
      env
    );
    const activeBody = (await activeList.json()) as { sources: Array<{ id: string }> };
    expect(activeBody.sources.map((s) => s.id)).toEqual(["gov-nsfc-guides"]);
  });

  it("handles hash precheck, multi-source clustering merge, tombstone delete, and public snapshot", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const app = createApp();
    const authHeaders = {
      Authorization: "Bearer test-api-token",
      "Content-Type": "application/json",
    };

    // Seed a paper in existing AI Papers Daily table to verify cross-linking
    await db
      .prepare(
        `INSERT INTO papers (
           paper_id, arxiv_id, title, title_zh, topic, published_date,
           site_url, arxiv_url, summary_short, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        "20261227_2612.39241",
        "2612.39241",
        "SteerGen",
        "SteerGen：把 Agent 从违规边缘拉回来",
        "Agent 安全",
        new Date().toISOString().slice(0, 10),
        "https://papers.example.com/202612/steergen/",
        "https://arxiv.org/abs/2612.39241",
        "核心摘要",
        new Date().toISOString()
      )
      .run();

    // Seed source
    await app.fetch(
      new Request("https://worker.test/api/intel/sources", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          id: "ccf-funds",
          category_group: "2_产学研联合基金",
          name: "CCF产学研基金",
          adapter: "html_list",
          runtime: "cloud",
          channel: "enterprise",
          default_category: "grant",
          target: "https://www.ccf.org.cn/Collaboration/Enterprise_Fund/",
        }),
      }),
      env
    );

    const futureDate = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    // Ingest primary grant + a dropped noise item + source status report
    const ingestRes = await app.fetch(
      new Request("https://worker.test/api/intel/ingest", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          notify_feishu: false,
          items: [
            {
              id: "intel_grant_1",
              url_hash: "aaaa1111bbbb2222",
              category: "grant",
              sub_type: "ccf_fund",
              title_raw: "2027 CCF-Ant Agent Security Fund",
              title_zh: "2027 CCF-蚂蚁科研基金智能体安全专项公开申报指南",
              summary_zh: "聚焦智能体权限隔离与红队评测。",
              takeaway_zh: "与课题组 Agent 安全方向高度匹配。",
              primary_url: "https://www.ccf.org.cn/ant-2027",
              source_id: "ccf-funds",
              source_name: "CCF官网",
              channel: "enterprise",
              published_at: nowIso,
              funder: "CCF-蚂蚁科研基金",
              funding_amount: "30万元/项",
              deadline_at: futureDate,
              eligibility: "国内高校全职教师",
              topics: ["Agent 安全"],
              related_paper_ids: ["20261227_2612.39241"],
              score: 9.2,
            },
            {
              url_hash: "noise9999",
              dropped_only: true,
              category: "trend",
              title_raw: "Ad post",
              title_zh: "",
              summary_zh: "",
              primary_url: "https://example.com/ad",
              source_id: "ccf-funds",
              channel: "enterprise",
              published_at: nowIso,
            },
          ],
          source_statuses: [{ source_id: "ccf-funds", ok: true }],
        }),
      }),
      env
    );
    expect(ingestRes.status).toBe(200);
    const ingBody = (await ingestRes.json()) as {
      inserted: number;
      dropped_recorded: number;
      sources_updated: number;
    };
    expect(ingBody.inserted).toBe(1);
    expect(ingBody.dropped_recorded).toBe(1);
    expect(ingBody.sources_updated).toBe(1);

    // Secondary outlet merges into intel_grant_1
    const mergeRes = await app.fetch(
      new Request("https://worker.test/api/intel/ingest", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          notify_feishu: false,
          items: [
            {
              url_hash: "cccc3333dddd4444",
              merge_into_item_id: "intel_grant_1",
              category: "grant",
              title_raw: "机器之心转载：CCF-蚂蚁基金开放申报",
              title_zh: "机器之心转载",
              summary_zh: "...",
              primary_url: "https://jiqizhixin.example.com/ant-2027",
              source_id: "wechat-jqzx",
              source_name: "机器之心",
              channel: "wechat",
              published_at: nowIso,
              score: 8.5,
            },
          ],
        }),
      }),
      env
    );
    expect((await mergeRes.json()) as { merged: number }).toMatchObject({ merged: 1 });

    // Check hashes returns all 3 seen hashes (primary + merged + dropped)
    const hashRes = await app.fetch(
      new Request("https://worker.test/api/intel/check-hashes", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          url_hashes: ["aaaa1111bbbb2222", "cccc3333dddd4444", "noise9999", "unseen0000"],
        }),
      }),
      env
    );
    const hashBody = (await hashRes.json()) as { existing: Record<string, string> };
    expect(hashBody.existing["aaaa1111bbbb2222"]).toBe("intel_grant_1");
    expect(hashBody.existing["cccc3333dddd4444"]).toBe("intel_grant_1");
    expect(hashBody.existing["noise9999"]).toBe("__dropped__");
    expect(hashBody.existing["unseen0000"]).toBeUndefined();

    // Public snapshot works without auth, includes merged sources & hydrated related paper
    const snapRes = await app.fetch(
      new Request("https://worker.test/public/intel/snapshot"),
      env
    );
    expect(snapRes.status).toBe(200);
    expect(snapRes.headers.get("Cache-Control")).toContain("max-age=300");
    const snap = (await snapRes.json()) as {
      summary: { open_grants_count: number; closing_soon_count: number; healthy_sources_count: number };
      grants: Array<{ id: string; sources: unknown[] }>;
      related_papers_map: Record<string, { title_zh: string }>;
      topic_pulse: Array<{ topic: string; papers_count: number; grants_demands_count: number }>;
    };
    expect(snap.summary.open_grants_count).toBe(1);
    expect(snap.summary.closing_soon_count).toBe(1);
    expect(snap.summary.healthy_sources_count).toBe(1);
    expect(snap.grants[0].sources).toHaveLength(2);
    expect(snap.related_papers_map["20261227_2612.39241"].title_zh).toContain("SteerGen");
    expect(snap.topic_pulse[0]).toMatchObject({
      topic: "Agent 安全",
      papers_count: 1,
      grants_demands_count: 1,
    });

    // Deleting an item keeps its seen_url tombstone so it won't be re-ingested
    const delItemRes = await app.fetch(
      new Request("https://worker.test/api/intel/items/intel_grant_1", {
        method: "DELETE",
        headers: { Authorization: "Bearer test-api-token" },
      }),
      env
    );
    expect(delItemRes.status).toBe(200);

    const hashAfterDel = await app.fetch(
      new Request("https://worker.test/api/intel/check-hashes", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ url_hashes: ["aaaa1111bbbb2222"] }),
      }),
      env
    );
    expect(((await hashAfterDel.json()) as { existing: Record<string, string> }).existing["aaaa1111bbbb2222"]).toBe(
      "intel_grant_1"
    );
  });
});
