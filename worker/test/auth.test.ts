import { describe, expect, it } from "vitest";
import {
  signValue,
  verifyFeishuSignature,
  verifySignedValue,
} from "../src/auth.js";
import { createApp } from "../src/index.js";
import { normalizeArxivId } from "../src/types.js";
import { createTestD1, createTestEnv } from "./helpers/d1.js";

describe("Worker foundation, D1 schema, and auth", () => {
  it("normalizes arXiv IDs identically to Python", () => {
    expect(normalizeArxivId("2612.27226v2")).toBe("2612.27226");
    expect(normalizeArxivId("https://arxiv.org/pdf/2612.27226v2.pdf")).toBe("2612.27226");
    expect(normalizeArxivId("arXiv:2612.27226v1")).toBe("2612.27226");
    expect(() => normalizeArxivId("https://example.com/nope")).toThrow();
  });

  it("signs and verifies HMAC values and rejects tampering or expiry", async () => {
    const secret = "super-secret-key";
    const token = await signValue("ou_12345", secret, 60);
    expect(await verifySignedValue(token, secret)).toBe("ou_12345");
    expect(await verifySignedValue(token + "x", secret)).toBeNull();
    expect(await verifySignedValue(token, "wrong-secret")).toBeNull();

    const expired = await signValue("ou_12345", secret, -10);
    expect(await verifySignedValue(expired, secret)).toBeNull();
  });

  it("verifies Feishu SHA-256 signature and falls back to verification token", async () => {
    const timestamp = "1700000000";
    const nonce = "abc123";
    const encryptKey = "enc-key-xyz";
    const body = JSON.stringify({ challenge: "hi", token: "verify-tok" });

    const data = new TextEncoder().encode(timestamp + nonce + encryptKey + body);
    const digest = await crypto.subtle.digest("SHA-256", data);
    const sig = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const goodHeaders = new Headers({
      "X-Lark-Request-Timestamp": timestamp,
      "X-Lark-Request-Nonce": nonce,
      "X-Lark-Signature": sig,
    });
    expect(await verifyFeishuSignature(goodHeaders, body, encryptKey, "verify-tok")).toBe(true);

    const badHeaders = new Headers({
      "X-Lark-Request-Timestamp": timestamp,
      "X-Lark-Request-Nonce": nonce,
      "X-Lark-Signature": "deadbeef",
    });
    expect(await verifyFeishuSignature(badHeaders, body, encryptKey, "verify-tok")).toBe(false);

    // Without encryptKey, falls back to body token match
    expect(await verifyFeishuSignature(new Headers(), body, undefined, "verify-tok")).toBe(true);
    expect(await verifyFeishuSignature(new Headers(), body, undefined, "wrong-tok")).toBe(false);
  });

  it("creates all 7 D1 tables and enforces Bearer auth on /api/*", async () => {
    const db = createTestD1();
    const tables = await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all<{ name: string }>();
    const names = new Set(tables.results.map((r) => r.name));
    expect(names).toEqual(
      new Set([
        "interests",
        "candidates",
        "papers",
        "users",
        "read_events",
        "sync_state",
        "processed_events",
      ])
    );

    const env = createTestEnv(db);
    const app = createApp();

    const health = await app.request("/health", {}, env);
    expect(health.status).toBe(200);

    const unauth = await app.request("/api/ping", {}, env);
    expect(unauth.status).toBe(401);

    const authed = await app.request(
      "/api/ping",
      { headers: { Authorization: `Bearer ${env.API_TOKEN}` } },
      env
    );
    expect(authed.status).toBe(200);
  });
});
