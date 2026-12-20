import { Hono } from "hono";
import { signValue, verifySignedValue } from "../auth.js";
import { FeishuClient } from "../services/feishu_api.js";
import { type AppOptions, type Env, type PaperRow, normalizeArxivId } from "../types.js";

const FEISHU_UA_RE = /Lark|Feishu/i;
const COOKIE_NAME = "fs_uid";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) result[k] = decodeURIComponent(v);
  }
  return result;
}

export async function recordOpenEvent(
  db: D1Database,
  paperId: string,
  openId: string,
  source: string
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO read_events (paper_id, open_id, event_type, source, hit_count, first_at, last_at)
       VALUES (?, ?, 'open', ?, 1, ?, ?)
       ON CONFLICT(paper_id, open_id, event_type) DO UPDATE SET
         hit_count = read_events.hit_count + 1,
         last_at = excluded.last_at`
    )
    .bind(paperId, openId, source, now, now)
    .run();
}

function fallbackUrlForMissingPaper(paperId: string): string | null {
  const idx = paperId.indexOf("_");
  if (idx === -1) return null;
  const tail = paperId.slice(idx + 1);
  try {
    const arxivId = normalizeArxivId(tail);
    return `https://arxiv.org/abs/${arxivId}`;
  } catch {
    return null;
  }
}

export function createRedirectRouter(options: AppOptions = {}): Hono<{ Bindings: Env }> {
  const router = new Hono<{ Bindings: Env }>();
  const fetchImpl = options.fetchImpl ?? fetch;

  router.get("/r/:paper_id", async (c) => {
    const paperId = c.req.param("paper_id");
    const src = c.req.query("src") || "web";
    const noAuth = c.req.query("no_auth") === "1";

    const paper = await c.env.DB.prepare("SELECT * FROM papers WHERE paper_id = ?")
      .bind(paperId)
      .first<PaperRow>();

    if (!paper) {
      const fallback = fallbackUrlForMissingPaper(paperId);
      if (fallback) return c.redirect(fallback, 302);
      return c.text("Paper not found", 404);
    }

    const cookies = parseCookies(c.req.header("Cookie"));
    const rawUidCookie = cookies[COOKIE_NAME];
    const openId = rawUidCookie
      ? await verifySignedValue(rawUidCookie, c.env.COOKIE_SECRET)
      : null;

    if (openId) {
      const writePromise = recordOpenEvent(c.env.DB, paperId, openId, src);
      try {
        c.executionCtx.waitUntil(writePromise);
      } catch {
        await writePromise;
      }
      return c.redirect(paper.site_url, 302);
    }

    const ua = c.req.header("User-Agent") || "";
    if (!noAuth && FEISHU_UA_RE.test(ua) && c.env.FEISHU_APP_ID) {
      const state = await signValue(
        JSON.stringify({ paper_id: paperId, src }),
        c.env.COOKIE_SECRET,
        600
      );
      const redirectUri = `${c.env.WORKER_BASE_URL.replace(/\/+$/, "")}/oauth/callback`;
      const authUrl = new URL("https://open.feishu.cn/open-apis/authen/v1/authorize");
      authUrl.searchParams.set("app_id", c.env.FEISHU_APP_ID);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("state", state);
      return c.redirect(authUrl.toString(), 302);
    }

    await recordOpenEvent(c.env.DB, paperId, "anonymous", src);
    return c.redirect(paper.site_url, 302);
  });

  router.get("/oauth/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const oauthError = c.req.query("error");

    if (!state) {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }

    const rawState = await verifySignedValue(state, c.env.COOKIE_SECRET);
    if (!rawState) {
      return c.redirect(c.env.SITE_BASE_URL || "/", 302);
    }

    const parsed = JSON.parse(rawState) as { paper_id: string; src?: string };
    const src = parsed.src || "feishu";
    const paper = await c.env.DB.prepare("SELECT * FROM papers WHERE paper_id = ?")
      .bind(parsed.paper_id)
      .first<PaperRow>();
    const targetUrl =
      paper?.site_url || fallbackUrlForMissingPaper(parsed.paper_id) || c.env.SITE_BASE_URL || "/";

    if (oauthError || !code) {
      await recordOpenEvent(c.env.DB, parsed.paper_id, "anonymous", src);
      return c.redirect(targetUrl, 302);
    }

    try {
      const feishu = new FeishuClient(c.env, fetchImpl);
      const userAccessToken = await feishu.exchangeOAuthCode(code);
      const profile = await feishu.getUserInfo(userAccessToken);
      const now = new Date().toISOString();

      await c.env.DB.prepare(
        `INSERT INTO users (open_id, name, avatar_url, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(open_id) DO UPDATE SET
           name = excluded.name,
           avatar_url = COALESCE(excluded.avatar_url, users.avatar_url),
           updated_at = excluded.updated_at`
      )
        .bind(profile.open_id, profile.name, profile.avatar_url ?? null, now)
        .run();

      await recordOpenEvent(c.env.DB, parsed.paper_id, profile.open_id, src);

      const signedCookie = await signValue(profile.open_id, c.env.COOKIE_SECRET, COOKIE_MAX_AGE);
      c.header(
        "Set-Cookie",
        `${COOKIE_NAME}=${encodeURIComponent(signedCookie)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
      );
      return c.redirect(targetUrl, 302);
    } catch {
      await recordOpenEvent(c.env.DB, parsed.paper_id, "anonymous", src);
      return c.redirect(targetUrl, 302);
    }
  });

  return router;
}
