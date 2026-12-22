import type { Env } from "../types.js";

const FEISHU_BASE = "https://open.feishu.cn/open-apis";

export interface FeishuUserProfile {
  open_id: string;
  name: string;
  avatar_url?: string;
}

export class FeishuClient {
  private cachedTenantToken: { token: string; expiresAt: number } | null = null;

  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly env: Env,
    fetchImpl?: typeof fetch
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  async getAppAndTenantToken(): Promise<{ appToken: string; tenantToken: string }> {
    const resp = await this.fetchImpl(`${FEISHU_BASE}/auth/v3/app_access_token/internal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: this.env.FEISHU_APP_ID,
        app_secret: this.env.FEISHU_APP_SECRET,
      }),
    });
    if (!resp.ok) {
      throw new Error(`Feishu app_access_token failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      code: number;
      msg?: string;
      app_access_token?: string;
      tenant_access_token?: string;
      expire?: number;
    };
    if (data.code !== 0 || !data.app_access_token || !data.tenant_access_token) {
      throw new Error(`Feishu token error: ${data.msg || data.code}`);
    }
    this.cachedTenantToken = {
      token: data.tenant_access_token,
      expiresAt: Date.now() + Math.max((data.expire ?? 7200) - 120, 60) * 1000,
    };
    return { appToken: data.app_access_token, tenantToken: data.tenant_access_token };
  }

  async getTenantAccessToken(): Promise<string> {
    if (this.cachedTenantToken && Date.now() < this.cachedTenantToken.expiresAt) {
      return this.cachedTenantToken.token;
    }
    const { tenantToken } = await this.getAppAndTenantToken();
    return tenantToken;
  }

  async exchangeOAuthCode(code: string): Promise<string> {
    const { appToken } = await this.getAppAndTenantToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/authen/v1/oidc/access_token`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${appToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ grant_type: "authorization_code", code }),
    });
    if (!resp.ok) {
      throw new Error(`Feishu OAuth code exchange failed (${resp.status})`);
    }
    const data = (await resp.json()) as { code: number; msg?: string; data?: { access_token?: string } };
    if (data.code !== 0 || !data.data?.access_token) {
      throw new Error(`Feishu OAuth exchange error: ${data.msg || data.code}`);
    }
    return data.data.access_token;
  }

  async getUserInfo(userAccessToken: string): Promise<FeishuUserProfile> {
    const resp = await this.fetchImpl(`${FEISHU_BASE}/authen/v1/user_info`, {
      headers: { Authorization: `Bearer ${userAccessToken}` },
    });
    if (!resp.ok) {
      throw new Error(`Feishu user_info failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      code: number;
      msg?: string;
      data?: { open_id?: string; name?: string; avatar_url?: string };
    };
    if (data.code !== 0 || !data.data?.open_id) {
      throw new Error(`Feishu user_info error: ${data.msg || data.code}`);
    }
    return {
      open_id: data.data.open_id,
      name: data.data.name || data.data.open_id,
      avatar_url: data.data.avatar_url,
    };
  }

  async getContactUser(openId: string): Promise<FeishuUserProfile | null> {
    try {
      const token = await this.getTenantAccessToken();
      const resp = await this.fetchImpl(
        `${FEISHU_BASE}/contact/v3/users/${encodeURIComponent(openId)}?user_id_type=open_id`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        code: number;
        data?: { user?: { name?: string; avatar?: { avatar_72?: string } } };
      };
      if (data.code !== 0 || !data.data?.user?.name) return null;
      return {
        open_id: openId,
        name: data.data.user.name,
        avatar_url: data.data.user.avatar?.avatar_72,
      };
    } catch {
      return null;
    }
  }

  async sendCardMessage(chatId: string, card: Record<string, unknown>): Promise<string> {
    const token = await this.getTenantAccessToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/im/v1/messages?receive_id_type=chat_id`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        receive_id: chatId,
        msg_type: "interactive",
        content: JSON.stringify(card),
      }),
    });
    if (!resp.ok) {
      throw new Error(`Feishu sendCardMessage failed (${resp.status}): ${await resp.text()}`);
    }
    const data = (await resp.json()) as { code: number; msg?: string; data?: { message_id?: string } };
    if (data.code !== 0) {
      throw new Error(`Feishu sendCardMessage error: ${data.msg || data.code}`);
    }
    return data.data?.message_id ?? "";
  }

  async replyMessage(
    messageId: string,
    content: Record<string, unknown>,
    msgType: "text" | "interactive" = "text"
  ): Promise<void> {
    const token = await this.getTenantAccessToken();
    const resp = await this.fetchImpl(`${FEISHU_BASE}/im/v1/messages/${messageId}/reply`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        msg_type: msgType,
        content: JSON.stringify(content),
      }),
    });
    if (!resp.ok) {
      throw new Error(`Feishu replyMessage failed (${resp.status}): ${await resp.text()}`);
    }
  }

  async bitableRequest<T>(
    path: string,
    init: RequestInit = {},
    maxRetries = 3
  ): Promise<T> {
    const token = await this.getTenantAccessToken();
    let attempt = 0;
    while (true) {
      const resp = await this.fetchImpl(`${FEISHU_BASE}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(init.headers || {}),
        },
      });
      if (resp.status === 429 && attempt < maxRetries) {
        attempt++;
        const delayMs = Math.min(50 * 2 ** (attempt - 1), 1000);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      if (!resp.ok) {
        throw new Error(`Feishu bitable API failed (${resp.status}): ${await resp.text()}`);
      }
      const data = (await resp.json()) as { code: number; msg?: string; data?: T };
      if (data.code !== 0) {
        throw new Error(`Feishu bitable error (${data.code}): ${data.msg || ""}`);
      }
      return data.data as T;
    }
  }
}
