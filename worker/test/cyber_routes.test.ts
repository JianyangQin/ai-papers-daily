import { describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

describe("Cybersecurity Classroom API, Public Catalog & Audio Media Proxy", () => {
  it("supports Bearer-protected topics CRUD, lesson upsert, and public catalog", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    const app = createApp();
    const authHeaders = {
      Authorization: "Bearer test-api-token",
      "Content-Type": "application/json",
    };

    const unauth = await app.fetch(new Request("https://worker.test/api/cyber/topics"), env);
    expect(unauth.status).toBe(401);

    const seedRes = await app.fetch(
      new Request("https://worker.test/api/cyber/topics", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          topics: [
            {
              id: "c001-cia",
              lesson_no: 1,
              stage: "stage1-foundation",
              stage_label: "第一阶段：网络与密码学底座",
              module: "安全思维入门",
              title: "CIA 三元组与威胁建模",
              objectives: ["掌握 CIA"],
            },
            {
              id: "c002-tcp",
              lesson_no: 2,
              stage: "stage1-foundation",
              stage_label: "第一阶段：网络与密码学底座",
              module: "网络协议安全",
              title: "TCP/IP 安全隐患",
            },
          ],
        }),
      }),
      env
    );
    expect(seedRes.status).toBe(201);

    const patchRes = await app.fetch(
      new Request("https://worker.test/api/cyber/topics/c002-tcp", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ status: "skipped" }),
      }),
      env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { topic: { status: string } };
    expect(patched.topic.status).toBe("skipped");

    const lessonRes = await app.fetch(
      new Request("https://worker.test/api/cyber/lessons", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          id: "c001-cia",
          lesson_no: 1,
          topic_id: "c001-cia",
          stage: "stage1-foundation",
          stage_label: "第一阶段：网络与密码学底座",
          module: "安全思维入门",
          title: "CIA 三元组与威胁建模",
          summary_zh: "核心导读",
          audio_filename: "c001-cia.mp3",
          audio_url: "https://ai-papers-daily.pages.dev/media/cyber/c001-cia.mp3",
          audio_duration_sec: 360,
          audio_size_bytes: 2048000,
          audio_status: "ready",
          site_url: "https://ai-papers-daily.pages.dev/cyber/stage1-foundation/c001-cia/",
          published_date: "2027-01-02",
        }),
      }),
      env
    );
    expect(lessonRes.status).toBe(201);

    const pubRes = await app.fetch(new Request("https://worker.test/public/cyber/catalog"), env);
    expect(pubRes.status).toBe(200);
    const catalog = (await pubRes.json()) as {
      total_topics: number;
      published_count: number;
      topics: Array<{ id: string; status: string }>;
    };
    expect(catalog.total_topics).toBe(2);
    expect(catalog.published_count).toBe(1);
    expect(catalog.topics.find((t) => t.id === "c001-cia")?.status).toBe("published");

    const delRes = await app.fetch(
      new Request("https://worker.test/api/cyber/topics/c002-tcp", {
        method: "DELETE",
        headers: authHeaders,
      }),
      env
    );
    expect(delRes.status).toBe(200);
  });

  it("proxies MP3 audio with Range passthrough and rejects unsafe filenames", async () => {
    const db = createTestD1();
    const env = createTestEnv(db);
    let capturedUrl = "";
    let capturedRange = "";

    const app = createApp({
      fetchImpl: async (input, init) => {
        capturedUrl = String(input);
        const h = new Headers(init?.headers);
        capturedRange = h.get("Range") || "";
        return new Response("FAKE_MP3_SLICE", {
          status: 206,
          headers: {
            "Content-Type": "audio/mpeg",
            "Accept-Ranges": "bytes",
            "Content-Range": "bytes 0-13/1000",
            "Content-Length": "14",
          },
        });
      },
    });

    const badRes = await app.fetch(new Request("https://worker.test/media/cyber/..secret.txt"), env);
    expect(badRes.status).toBe(400);

    const okRes = await app.fetch(
      new Request("https://worker.test/media/cyber/c001-cia-threat-model.mp3", {
        headers: { Range: "bytes=0-13" },
      }),
      env
    );
    expect(okRes.status).toBe(206);
    expect(capturedUrl).toContain("/releases/download/cyber-class-audio/c001-cia-threat-model.mp3");
    expect(capturedRange).toBe("bytes=0-13");
    expect(okRes.headers.get("Content-Range")).toBe("bytes 0-13/1000");
    expect(okRes.headers.get("Cache-Control")).toContain("max-age=2592000");
    expect(await okRes.text()).toBe("FAKE_MP3_SLICE");
  });
});
