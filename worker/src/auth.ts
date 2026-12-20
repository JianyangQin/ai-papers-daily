import type { MiddlewareHandler } from "hono";
import type { Env } from "./types.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function fromBase64(input: string): Uint8Array {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

export async function signValue(
  payload: string,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 30,
  purpose = "default"
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = toBase64Url(encoder.encode(JSON.stringify({ p: purpose, v: payload, exp })));
  const sig = await hmacSha256(body, secret);
  return `${body}.${sig}`;
}

export async function verifySignedValue(
  token: string,
  secret: string,
  expectedPurpose = "default"
): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = await hmacSha256(body, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(decoder.decode(fromBase64Url(body))) as {
      p?: unknown;
      v?: unknown;
      exp?: unknown;
    };
    if (
      decoded.p !== expectedPurpose ||
      typeof decoded.v !== "string" ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded.v;
  } catch {
    return null;
  }
}

/**
 * Decrypt Feishu AES-256-CBC encrypted webhook payload (`{"encrypt": "<base64>"}`).
 * Per Feishu Open Platform spec: key = SHA-256(encryptKey), IV = first 16 bytes of decoded bytes.
 */
export async function decryptFeishuPayload(
  encryptedBase64: string,
  encryptKey: string
): Promise<string> {
  const keyDigest = await crypto.subtle.digest("SHA-256", encoder.encode(encryptKey));
  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyDigest,
    { name: "AES-CBC" },
    false,
    ["decrypt"]
  );
  const raw = fromBase64(encryptedBase64);
  if (raw.length <= 16) {
    throw new Error("Encrypted payload too short");
  }
  const iv = raw.slice(0, 16);
  const ciphertext = raw.slice(16);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, aesKey, ciphertext);
  return decoder.decode(plainBuf);
}

/**
 * Parse and optionally decrypt a Feishu callback body after signature check.
 */
export async function parseFeishuBody(
  rawBody: string,
  encryptKey?: string
): Promise<Record<string, unknown>> {
  const parsed = JSON.parse(rawBody) as Record<string, unknown>;
  if (typeof parsed.encrypt === "string") {
    if (!encryptKey) {
      throw new Error("Received encrypted Feishu payload but FEISHU_ENCRYPT_KEY is not configured");
    }
    const decrypted = await decryptFeishuPayload(parsed.encrypt, encryptKey);
    return JSON.parse(decrypted) as Record<string, unknown>;
  }
  return parsed;
}

/**
 * Fail-closed Feishu webhook verification:
 * - When encryptKey is configured, requires valid X-Lark-Signature + timestamp freshness (±5 min).
 * - Otherwise requires matching verificationToken in payload.
 * - If neither secret is configured, rejects (fail-closed).
 */
export async function verifyFeishuSignature(
  headers: Headers,
  rawBody: string,
  encryptKey?: string,
  verificationToken?: string,
  maxSkewSeconds = 300
): Promise<boolean> {
  if (encryptKey) {
    const sig = headers.get("X-Lark-Signature") || headers.get("x-lark-signature");
    const timestamp =
      headers.get("X-Lark-Request-Timestamp") || headers.get("x-lark-request-timestamp");
    const nonce = headers.get("X-Lark-Request-Nonce") || headers.get("x-lark-request-nonce");
    if (!sig || !timestamp || !nonce) {
      return false;
    }
    const tsNum = Number(timestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > maxSkewSeconds) {
      return false;
    }
    const digest = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`${timestamp}${nonce}${encryptKey}${rawBody}`)
    );
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return timingSafeEqual(sig.toLowerCase(), hex);
  }

  if (verificationToken) {
    try {
      const parsed = JSON.parse(rawBody) as { token?: string; header?: { token?: string } };
      const bodyToken = parsed.token ?? parsed.header?.token;
      return typeof bodyToken === "string" && timingSafeEqual(bodyToken, verificationToken);
    } catch {
      return false;
    }
  }

  return false;
}

export const requireBearerAuth: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const expected = `Bearer ${c.env.API_TOKEN}`;
  if (!c.env.API_TOKEN || !timingSafeEqual(header, expected)) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
};
