import { describe, expect, it, vi } from "vitest";
import { signValue } from "../src/auth.js";
import { createApp } from "../src/index.js";
import { COOKIE_PURPOSE, STATE_PURPOSE } from "../src/routes/redirect.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

async function seedPaper(db: D1Database, paperId = "20261220_2612.27226", arxivId = "2612.27226") {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO papers (
         paper_id, arxiv_id, title, title_zh, topic, published_date,
         site_url, arxiv_url, summary_short, source_type, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?)`
    )
    .bind(
      paperId,
      arxivId,
      "MOSAIC",
      "MOSAIC：迟到指令记忆",
      "多模态与 VLM",
      "2026-12-20",
      `https://papers.example.com/202612/${paperId}/`,
      `https://arxiv.org/abs/${arxivId}`,
      "机器人记忆检索基准",
      now
    )
    .run();
}

describe("Tracking redirect (/r/:paper_id), Feishu OAuth, and leaderboard stats", () => {
  it("records signed-cookie reads idempotently and 302 redirects to site_url", async () => {
    const db = createTestD1();
    await seedPaper(db);
    const env = createTestEnv(db);
    const app = createApp();
    const cookieVal = await signValue("ou_alice", env.COOKIE_SECRET, 3600, COOKIE_PURPOSE);

    const res1 = await app.request(
      "/r/20261220_2612.27226?src=feishu",
      { headers: { Cookie: `bad=%E0%A4%A; fs_uid=${cookieVal}` } },
      env
    );
    expect(res1.status).toBe(302);
    expect(res1.headers.get("Location")).toBe("https://papers.example.com/202612/20261220_2612.27226/");

    // Second click increments hit_count without duplicating row
    await app.request(
      "/r/20261220_2612.27226?src=feishu",
      { headers: { Cookie: `fs_uid=${cookieVal}` } },
      env
    );

    const row = await db
      .prepare("SELECT open_id, hit_count, source FROM read_events WHERE paper_id = ? AND event_type = 'open'")
      .bind("20261220_2612.27226")
      .first<{ open_id: string; hit_count: number; source: string }>();
    expect(row).toEqual({ open_id: "ou_alice", hit_count: 2, source: "feishu" });
  });

  it("redirects Feishu UA without cookie to Feishu OAuth and completes /oauth/callback", async () => {
    const db = createTestD1();
    await seedPaper(db);
    const env = createTestEnv(db);

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/auth/v3/app_access_token/internal")) {
        return new Response(JSON.stringify({ code: 0, app_access_token: "app_tok", tenant_access_token: "t_tok" }));
      }
      if (url.includes("/authen/v1/oidc/access_token")) {
        return new Response(JSON.stringify({ code: 0, data: { access_token: "u_tok" } }));
      }
      if (url.includes("/authen/v1/user_info")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: { open_id: "ou_bob", name: "Bob Chen", avatar_url: "https://img/bob.png" },
          })
        );
      }
      return new Response("not found", { status: 404 });
    });

    const app = createApp({ fetchImpl: mockFetch as unknown as typeof fetch });

    const r1 = await app.request(
      "/r/20261220_2612.27226?src=feishu",
      { headers: { "User-Agent": "Mozilla/5.0 Lark/7.12" } },
      env
    );
    expect(r1.status).toBe(302);
    const authUrl = new URL(r1.headers.get("Location")!);
    expect(authUrl.origin).toBe("https://open.feishu.cn");
    expect(authUrl.pathname).toBe("/open-apis/authen/v1/authorize");
    const state = authUrl.searchParams.get("state")!;
    expect(state).toBeTruthy();

    const cb = await app.request(`/oauth/callback?code=code_123&state=${encodeURIComponent(state)}`, {}, env);
    expect(cb.status).toBe(302);
    expect(cb.headers.get("Location")).toBe("https://papers.example.com/202612/20261220_2612.27226/");
    const setCookie = cb.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("fs_uid=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Max-Age=2592000");

    const user = await db
      .prepare("SELECT open_id, name FROM users WHERE open_id = 'ou_bob'")
      .first<{ open_id: string; name: string }>();
    expect(user).toEqual({ open_id: "ou_bob", name: "Bob Chen" });

    const ev = await db
      .prepare("SELECT open_id, event_type FROM read_events WHERE paper_id = '20261220_2612.27226'")
      .first<{ open_id: string; event_type: string }>();
    expect(ev).toEqual({ open_id: "ou_bob", event_type: "open" });
  });

  it("degrades gracefully on OAuth denial/error and still redirects to site_url", async () => {
    const db = createTestD1();
    await seedPaper(db);
    const env = createTestEnv(db);
    const failingFetch = vi.fn(async () => new Response("feishu down", { status: 500 }));
    const app = createApp({ fetchImpl: failingFetch as unknown as typeof fetch });

    const state = await signValue(
      JSON.stringify({ paper_id: "20261220_2612.27226", src: "feishu" }),
      env.COOKIE_SECRET,
      600,
      STATE_PURPOSE
    );

    // Passing OAuth state as fs_uid cookie MUST NOT be accepted as a user cookie
    const confused = await app.request(
      "/r/20261220_2612.27226?src=web",
      { headers: { Cookie: `fs_uid=${state}` } },
      env
    );
    expect(confused.status).toBe(302);
    const anonRow = await db
      .prepare("SELECT open_id FROM read_events WHERE paper_id = '20261220_2612.27226'")
      .first<{ open_id: string }>();
    expect(anonRow?.open_id).toBe("anonymous");
    await db.prepare("DELETE FROM read_events").run();

    const cb = await app.request(
      `/oauth/callback?error=access_denied&state=${encodeURIComponent(state)}`,
      {},
      env
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.get("Location")).toBe("https://papers.example.com/202612/20261220_2612.27226/");

    const ev = await db
      .prepare("SELECT open_id, source FROM read_events WHERE paper_id = '20261220_2612.27226'")
      .first<{ open_id: string; source: string }>();
    expect(ev).toEqual({ open_id: "anonymous", source: "feishu" });
  });

  it("tracks non-Feishu WeChat visits anonymously and falls back unknown papers to arXiv", async () => {
    const db = createTestD1();
    await seedPaper(db);
    const env = createTestEnv(db);
    const app = createApp();

    const wx = await app.request(
      "/r/20261220_2612.27226?src=wechat",
      { headers: { "User-Agent": "Mozilla/5.0 MicroMessenger/8.0" } },
      env
    );
    expect(wx.status).toBe(302);
    expect(wx.headers.get("Location")).toBe("https://papers.example.com/202612/20261220_2612.27226/");
    const row = await db
      .prepare("SELECT open_id, source FROM read_events WHERE paper_id = '20261220_2612.27226'")
      .first<{ open_id: string; source: string }>();
    expect(row).toEqual({ open_id: "anonymous", source: "wechat" });

    // Unknown paper with embedded arxiv_id -> fallback to arXiv
    const fb = await app.request("/r/20261220_2612.99999", {}, env);
    expect(fb.status).toBe(302);
    expect(fb.headers.get("Location")).toBe("https://arxiv.org/abs/2612.99999");

    // Malformed unknown paper_id -> 404
    const notFound = await app.request("/r/not-a-paper", {}, env);
    expect(notFound.status).toBe(404);
  });

  it("computes leaderboard rankings and user reading details accurately", async () => {
    const db = createTestD1();
    await seedPaper(db, "20261220_2612.10001", "2612.10001");
    await seedPaper(db, "20261220_2612.10002", "2612.10002");
    const env = createTestEnv(db);
    const app = createApp();

    const now = new Date().toISOString();
    await db
      .prepare("INSERT INTO users (open_id, name, updated_at) VALUES (?, ?, ?), (?, ?, ?)")
      .bind("ou_alice", "Alice", now, "ou_bob", "Bob", now)
      .run();

    // Alice: 1 open + 1 finish (score = 3)
    // Bob: 2 opens + 0 finish (score = 2)
    // Anonymous: 1 open (excluded from user ranking, counted in hot papers)
    await db
      .prepare(
        `INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
         VALUES
           ('20261220_2612.10001', 'ou_alice', 'open', 'feishu', 1, ?, ?),
           ('20261220_2612.10001', 'ou_alice', 'finish', 'feishu', 1, ?, ?),
           ('20261220_2612.10001', 'ou_bob', 'open', 'feishu', 1, ?, ?),
           ('20261220_2612.10002', 'ou_bob', 'open', 'feishu', 1, ?, ?),
           ('20261220_2612.10001', 'anonymous', 'open', 'wechat', 1, ?, ?)`
      )
      .bind(now, now, now, now, now, now, now, now, now, now)
      .run();

    const lbRes = await app.request(
      "/api/stats/leaderboard?period=week",
      { headers: { Authorization: `Bearer ${env.API_TOKEN}` } },
      env
    );
    expect(lbRes.status).toBe(200);
    const lb = (await lbRes.json()) as {
      users: Array<{ open_id: string; name: string; score: number; open_papers: number; finish_papers: number }>;
      hot_papers: Array<{ paper_id: string; open_users: number; finish_users: number }>;
    };
    expect(lb.users.map((u) => u.open_id)).toEqual(["ou_alice", "ou_bob"]);
    expect(lb.users[0]).toMatchObject({ open_id: "ou_alice", open_papers: 1, finish_papers: 1, score: 3 });
    expect(lb.hot_papers[0]).toMatchObject({ paper_id: "20261220_2612.10001", open_users: 3, finish_users: 1 });

    const userRes = await app.request(
      "/api/stats/user/ou_alice",
      { headers: { Authorization: `Bearer ${env.API_TOKEN}` } },
      env
    );
    expect(userRes.status).toBe(200);
    const userStats = (await userRes.json()) as {
      open_id: string;
      name: string;
      open_papers: number;
      finish_papers: number;
      favorite_topic: string;
      recent_papers: unknown[];
    };
    expect(userStats.name).toBe("Alice");
    expect(userStats.open_papers).toBe(1);
    expect(userStats.finish_papers).toBe(1);
    expect(userStats.favorite_topic).toBe("多模态与 VLM");
    expect(userStats.recent_papers).toHaveLength(1);
  });
});
