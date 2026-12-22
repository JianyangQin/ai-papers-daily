import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/index.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

function authHeaders(token = "test-api-token") {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

describe("Worker REST APIs (interests, candidates, papers, submit)", () => {
  it("supports full CRUD on /api/interests including status filters and slug generation", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const app = createApp();

    // Unauthenticated rejected
    const unauth = await app.request("/api/interests", {}, env);
    expect(unauth.status).toBe(401);

    // Create manual interest without explicit id
    const createRes = await app.request(
      "/api/interests",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          name: "Embodied Robotics",
          categories: ["cs.RO", "cs.AI"],
          keywords: ["manipulation", "vla"],
          weight: 1.3,
          status: "suggested",
          source: "auto",
        }),
      },
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { interest: { id: string; status: string } };
    expect(created.interest.id).toBe("embodied-robotics");
    expect(created.interest.status).toBe("suggested");

    // Filter active -> empty
    const activeRes1 = await app.request(
      "/api/interests?status=active",
      { headers: authHeaders() },
      env
    );
    expect(((await activeRes1.json()) as { interests: unknown[] }).interests).toHaveLength(0);

    // Promote suggested -> active via PATCH
    const patchRes = await app.request(
      "/api/interests/embodied-robotics",
      {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ status: "active", weight: 1.5 }),
      },
      env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { interest: { status: string; weight: number } };
    expect(patched.interest.status).toBe("active");
    expect(patched.interest.weight).toBe(1.5);

    // Filter active -> 1
    const activeRes2 = await app.request(
      "/api/interests?status=active",
      { headers: authHeaders() },
      env
    );
    expect(((await activeRes2.json()) as { interests: unknown[] }).interests).toHaveLength(1);

    // Delete
    const delRes = await app.request(
      "/api/interests/embodied-robotics",
      { method: "DELETE", headers: authHeaders() },
      env
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: "embodied-robotics" });
  });

  it("ingests candidates idempotently and supports human selection + workflow trigger", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const mockFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const app = createApp({ fetchImpl: mockFetch as unknown as typeof fetch });

    const payload = {
      batch_date: "2026-12-20",
      candidates: [
        {
          arxiv_id: "2612.10001v1",
          title: "Paper A",
          authors: ["Alice"],
          abstract: "Abs A",
          primary_topic: "Agent 与工具调用",
          hf_upvotes: 42,
          score: 9.2,
          reason_zh: "核心突破",
        },
        {
          arxiv_id: "2612.10002",
          title: "Paper B",
          authors: ["Bob"],
          abstract: "Abs B",
          primary_topic: "强化学习与推理",
          hf_upvotes: 10,
          score: 8.5,
          reason_zh: "工程实用",
        },
      ],
    };

    // Ingest twice to verify idempotency
    const r1 = await app.request(
      "/api/candidates/ingest",
      { method: "POST", headers: authHeaders(), body: JSON.stringify(payload) },
      env
    );
    expect(r1.status).toBe(200);
    const r2 = await app.request(
      "/api/candidates/ingest",
      { method: "POST", headers: authHeaders(), body: JSON.stringify(payload) },
      env
    );
    expect(r2.status).toBe(200);

    // Query sorted descending
    const listRes = await app.request(
      "/api/candidates?date=2026-12-20",
      { headers: authHeaders() },
      env
    );
    const listed = (await listRes.json()) as { candidates: Array<{ arxiv_id: string; score: number }> };
    expect(listed.candidates).toHaveLength(2);
    expect(listed.candidates[0].arxiv_id).toBe("2612.10001");

    // Human select + reject + trigger_now
    const selRes = await app.request(
      "/api/candidates/select",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          batch_date: "2026-12-20",
          select_arxiv_ids: ["2612.10002v1"],
          reject_arxiv_ids: ["2612.10001"],
          operator: "ou_admin",
          trigger_now: true,
        }),
      },
      env
    );
    expect(selRes.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [dispatchUrl, dispatchInit] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(dispatchUrl).toContain("/actions/workflows/daily-papers.yml/dispatches");
    expect(JSON.parse(String(dispatchInit.body))).toEqual({
      ref: "main",
      inputs: { date: "2026-12-20", from_candidates: "true" },
    });

    const listAfter = await app.request(
      "/api/candidates?date=2026-12-20",
      { headers: authHeaders() },
      env
    );
    const afterData = (await listAfter.json()) as {
      candidates: Array<{ arxiv_id: string; status: string; selected_by: string | null }>;
    };
    const byId = Object.fromEntries(afterData.candidates.map((c) => [c.arxiv_id, c]));
    expect(byId["2612.10002"].status).toBe("selected");
    expect(byId["2612.10002"].selected_by).toBe("ou_admin");
    expect(byId["2612.10001"].status).toBe("rejected");
  });

  it("ingests papers, joins live read stats, and handles /api/papers/submit with normalization & dedup", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const mockFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const app = createApp({ fetchImpl: mockFetch as unknown as typeof fetch });

    // Submit a brand new versioned PDF URL
    const submitRes = await app.request(
      "/api/papers/submit",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          arxiv_url_or_id: "https://arxiv.org/pdf/2612.27226v2.pdf",
          topic: "多模态与 VLM",
          submitted_by: "ou_alice",
          push_feishu: true,
        }),
      },
      env
    );
    expect(submitRes.status).toBe(202);
    expect(await submitRes.json()).toEqual({
      accepted: true,
      arxiv_id: "2612.27226",
      status: "queued",
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/actions/workflows/submit-paper.yml/dispatches");
    expect(JSON.parse(String(init.body)).inputs).toEqual({
      arxiv_id: "2612.27226",
      topic: "多模态与 VLM",
      submitted_by: "ou_alice",
      push_feishu: "true",
    });

    // Ingest that paper as published
    const ingestRes = await app.request(
      "/api/papers/ingest",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          papers: [
            {
              paper_id: "20261220_2612.27226",
              arxiv_id: "2612.27226",
              title: "MOSAIC",
              title_zh: "MOSAIC：迟到指令记忆",
              topic: "多模态与 VLM",
              published_date: "2026-12-20",
              site_url: "https://papers.example.com/202612/20261220_mosaic_2612.27226/",
              arxiv_url: "https://arxiv.org/abs/2612.27226",
              summary_short: "机器人记忆检索基准",
              source_type: "manual",
              submitted_by: "ou_alice",
            },
          ],
        }),
      },
      env
    );
    expect(ingestRes.status).toBe(200);

    // Seed read_events and verify /api/papers joins live counts
    const now = new Date().toISOString();
    await db
      .prepare(
        "INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at) VALUES (?, ?, ?, ?, 1, ?, ?)"
      )
      .bind("20261220_2612.27226", "ou_alice", "open", "feishu", now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at) VALUES (?, ?, ?, ?, 1, ?, ?)"
      )
      .bind("20261220_2612.27226", "ou_alice", "finish", "feishu", now, now)
      .run();

    const listRes = await app.request(
      "/api/papers?date=2026-12-20",
      { headers: authHeaders() },
      env
    );
    const listData = (await listRes.json()) as {
      papers: Array<{ paper_id: string; open_users: number; finish_users: number; upvotes: number }>;
    };
    expect(listData.papers).toHaveLength(1);
    expect(listData.papers[0].open_users).toBe(1);
    expect(listData.papers[0].finish_users).toBe(1);
    expect(listData.papers[0].upvotes).toBe(0);

    // Re-submitting already-published arXiv ID returns already_published without calling GitHub again
    const dupSubmit = await app.request(
      "/api/papers/submit",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ arxiv_url_or_id: "2612.27226v1" }),
      },
      env
    );
    expect(dupSubmit.status).toBe(200);
    expect(await dupSubmit.json()).toEqual({
      accepted: false,
      arxiv_id: "2612.27226",
      status: "already_published",
      paper_id: "20261220_2612.27226",
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("supports full CRUD on /api/watchlist for tracked authors and affiliations", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const app = createApp();

    const createAuthor = await app.request(
      "/api/watchlist",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          id: "author-yinpeng-dong",
          kind: "author",
          name: "Yinpeng Dong",
          display_name: "董胤蓬 (清华)",
          affiliation: "Tsinghua University",
          boost: 2.5,
        }),
      },
      env
    );
    expect(createAuthor.status).toBe(201);

    const createOrg = await app.request(
      "/api/watchlist",
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          kind: "affiliation",
          name: "Tencent",
          display_name: "腾讯安全/AI",
          aliases: ["Zhuque Lab", "Xuanwu Lab"],
          boost: 1.2,
        }),
      },
      env
    );
    expect(createOrg.status).toBe(201);

    const listAuthors = await app.request(
      "/api/watchlist?kind=author&status=active",
      { headers: authHeaders() },
      env
    );
    const authorBody = (await listAuthors.json()) as {
      items: Array<{ id: string; display_name: string; boost: number }>;
    };
    expect(authorBody.items).toHaveLength(1);
    expect(authorBody.items[0].display_name).toBe("董胤蓬 (清华)");

    const patchRes = await app.request(
      "/api/watchlist/author-yinpeng-dong",
      {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ boost: 3.0, status: "disabled" }),
      },
      env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { item: { boost: number; status: string } };
    expect(patched.item.boost).toBe(3.0);
    expect(patched.item.status).toBe("disabled");

    const delRes = await app.request(
      "/api/watchlist/author-yinpeng-dong",
      { method: "DELETE", headers: authHeaders() },
      env
    );
    expect(delRes.status).toBe(200);
  });
});
