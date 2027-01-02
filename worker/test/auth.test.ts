import { describe, expect, it } from "vitest";
import {
  decryptFeishuPayload,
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

  it("verifies Feishu SHA-256 signature (fail-closed), decrypts AES-256-CBC, and supports verification token", async () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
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

    // Missing signature when encryptKey is set MUST fail closed (no downgrade!)
    expect(await verifyFeishuSignature(new Headers(), body, encryptKey, "verify-tok")).toBe(false);
    // Neither secret set MUST fail closed
    expect(await verifyFeishuSignature(new Headers(), body, undefined, undefined)).toBe(false);

    // Stale timestamp rejected
    const staleHeaders = new Headers({
      "X-Lark-Request-Timestamp": "1000000000",
      "X-Lark-Request-Nonce": nonce,
      "X-Lark-Signature": sig,
    });
    expect(await verifyFeishuSignature(staleHeaders, body, encryptKey, "verify-tok")).toBe(false);

    // Without encryptKey, falls back to body token match
    expect(await verifyFeishuSignature(new Headers(), body, undefined, "verify-tok")).toBe(true);
    expect(await verifyFeishuSignature(new Headers(), body, undefined, "wrong-tok")).toBe(false);

    // AES-256-CBC roundtrip
    const keyHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encryptKey));
    const aesKey = await crypto.subtle.importKey("raw", keyHash, { name: "AES-CBC" }, false, ["encrypt"]);
    const iv = new Uint8Array(16).fill(7);
    const ct = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-CBC", iv }, aesKey, new TextEncoder().encode(body))
    );
    const combined = new Uint8Array(iv.length + ct.length);
    combined.set(iv, 0);
    combined.set(ct, iv.length);
    const b64 = btoa(String.fromCharCode(...combined));
    expect(await decryptFeishuPayload(b64, encryptKey)).toBe(body);
  });

  it("creates all D1 tables (core + intel) and enforces Bearer auth on /api/*", async () => {
    const db = createTestD1();
    const tables = await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all<{ name: string }>();
    const names = new Set(tables.results.map((r) => r.name));
    expect(names).toEqual(
      new Set([
        "interests",
        "tracked_entities",
        "candidates",
        "papers",
        "users",
        "read_events",
        "sync_state",
        "processed_events",
        "intel_sources",
        "intel_items",
        "intel_seen_urls",
        "intel_job_snapshots",
        "intel_synthesis_reports",
        "cyber_topics",
        "cyber_lessons",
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
