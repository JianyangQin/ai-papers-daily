import { Hono } from "hono";
import type { AppOptions, Env } from "../types.js";
import {
  deleteCyberTopic,
  listCyberLessons,
  listCyberTopics,
  patchCyberTopic,
  upsertCyberLesson,
  upsertCyberTopic,
} from "./repo_cyber.js";
import type { CyberLessonInput, CyberTopicInput } from "./types.js";

const VALID_TOPIC_STATUSES = new Set(["pending", "published", "skipped"]);
const SAFE_AUDIO_FILENAME_RE = /^[a-zA-Z0-9._-]+\.mp3$/;
const DEFAULT_RELEASE_TAG = "cyber-class-audio";

export function createCyberApiRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/topics", async (c) => {
    const topics = await listCyberTopics(c.env.DB, {
      stage: c.req.query("stage") || undefined,
      status: c.req.query("status") || undefined,
    });
    return c.json({ topics });
  });

  router.post("/topics", async (c) => {
    let body: CyberTopicInput | { topics: CyberTopicInput[] };
    try {
      body = (await c.req.json()) as CyberTopicInput | { topics: CyberTopicInput[] };
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    if ("topics" in body && Array.isArray(body.topics)) {
      let upserted = 0;
      for (const t of body.topics) {
        if (!t.id || !t.title || !Number.isInteger(t.lesson_no)) {
          return c.json({ error: `Invalid cyber topic entry: ${t.id ?? ""}` }, 400);
        }
        await upsertCyberTopic(c.env.DB, t);
        upserted += 1;
      }
      return c.json({ upserted }, 201);
    }

    const single = body as CyberTopicInput;
    if (!single.id || !single.title || !Number.isInteger(single.lesson_no)) {
      return c.json({ error: "Missing required topic fields (id, lesson_no, title)" }, 400);
    }
    const saved = await upsertCyberTopic(c.env.DB, single);
    return c.json({ topic: saved }, 201);
  });

  router.patch("/topics/:id", async (c) => {
    let body: Partial<CyberTopicInput>;
    try {
      body = (await c.req.json()) as Partial<CyberTopicInput>;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (body.status && !VALID_TOPIC_STATUSES.has(body.status)) {
      return c.json({ error: `Invalid status: ${body.status}` }, 400);
    }
    const updated = await patchCyberTopic(c.env.DB, c.req.param("id"), body);
    if (!updated) return c.json({ error: "Cyber topic not found" }, 404);
    return c.json({ topic: updated });
  });

  router.delete("/topics/:id", async (c) => {
    const ok = await deleteCyberTopic(c.env.DB, c.req.param("id"));
    if (!ok) return c.json({ error: "Cyber topic not found" }, 404);
    return c.json({ deleted: true, id: c.req.param("id") });
  });

  router.get("/lessons", async (c) => {
    const limit = Number(c.req.query("limit") || 100);
    const lessons = await listCyberLessons(c.env.DB, Number.isFinite(limit) ? limit : 100);
    return c.json({ lessons });
  });

  router.post("/lessons", async (c) => {
    let body: CyberLessonInput;
    try {
      body = (await c.req.json()) as CyberLessonInput;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (!body.id || !body.topic_id || !body.title || !body.published_date) {
      return c.json({ error: "Missing required lesson fields" }, 400);
    }
    const saved = await upsertCyberLesson(c.env.DB, body);
    return c.json({ lesson: saved }, 201);
  });

  return router;
}

export function createCyberPublicRouter(): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();

  router.get("/catalog", async (c) => {
    const [topics, lessons] = await Promise.all([
      listCyberTopics(c.env.DB),
      listCyberLessons(c.env.DB, 200),
    ]);
    c.header("Cache-Control", "public, max-age=120");
    return c.json({
      generated_at: new Date().toISOString(),
      total_topics: topics.length,
      published_count: lessons.length,
      topics,
      lessons,
    });
  });

  return router;
}

export function createCyberMediaRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl ?? fetch;

  router.get("/:filename", async (c) => {
    const filename = c.req.param("filename");
    if (!SAFE_AUDIO_FILENAME_RE.test(filename) || filename.includes("..")) {
      return c.json({ error: "Invalid audio filename" }, 400);
    }

    const repo = (c.env.GITHUB_REPO || "JianyangQin/ai-papers-daily").trim();
    const upstreamUrl = `https://github.com/${repo}/releases/download/${DEFAULT_RELEASE_TAG}/${encodeURIComponent(
      filename
    )}`;

    const reqHeaders = new Headers({
      "User-Agent": "ai-papers-daily-cyber-media-proxy/1.0",
    });
    const rangeHeader = c.req.header("Range");
    if (rangeHeader) reqHeaders.set("Range", rangeHeader);
    const ifRange = c.req.header("If-Range");
    if (ifRange) reqHeaders.set("If-Range", ifRange);

    const upstream = await fetchImpl(upstreamUrl, {
      method: "GET",
      headers: reqHeaders,
      redirect: "follow",
    });

    if (!upstream.ok && upstream.status !== 206) {
      return c.json(
        { error: `Audio file unavailable (upstream ${upstream.status})` },
        upstream.status === 404 ? 404 : 502
      );
    }

    const resHeaders = new Headers();
    resHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "audio/mpeg");
    resHeaders.set("Accept-Ranges", upstream.headers.get("Accept-Ranges") || "bytes");
    const contentLength = upstream.headers.get("Content-Length");
    if (contentLength) resHeaders.set("Content-Length", contentLength);
    const contentRange = upstream.headers.get("Content-Range");
    if (contentRange) resHeaders.set("Content-Range", contentRange);
    const etag = upstream.headers.get("ETag");
    if (etag) resHeaders.set("ETag", etag);
    resHeaders.set("Cache-Control", "public, max-age=2592000, immutable");
    resHeaders.set("Access-Control-Allow-Origin", "*");

    return new Response(upstream.body, {
      status: upstream.status,
      headers: resHeaders,
    });
  });

  return router;
}
