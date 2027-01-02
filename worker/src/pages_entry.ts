import { createApp } from "./index.js";
import type { Env } from "./types.js";

interface PagesEnv extends Env {
  ASSETS: Fetcher;
}

const app = createApp();
const DYNAMIC_PREFIXES = ["/health", "/r/", "/oauth/", "/feishu/", "/api/", "/public/", "/media/"];

export default {
  async fetch(request: Request, env: PagesEnv, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    const isDynamic =
      pathname === "/health" ||
      DYNAMIC_PREFIXES.some((prefix) => prefix !== "/health" && pathname.startsWith(prefix));

    if (isDynamic) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
