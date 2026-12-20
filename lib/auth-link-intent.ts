import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type LinkProvider = "google" | "github";
export const linkCookieName = (provider: LinkProvider) => `vibecode.link.${provider}`;
// This marker can only restrict a sign-in to a previously connected identity.
// It contains no account details and never authorizes a connection.
export const recoveryCookieName = (provider: LinkProvider) => `buildify.recover.${provider}`;

export function linkCookieOptions(provider: LinkProvider) {
  const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  const secure = url ? new URL(url).protocol === "https:" : process.env.NODE_ENV === "production";
  return { httpOnly: true, sameSite: "lax" as const, secure, maxAge: 300, path: `/api/auth/callback/${provider}` };
}

export function createLinkIntent(userId: string, provider: LinkProvider, secret: string, now = Date.now(), sessionVersion = 0) {
  if (!secret || secret.length < 32) throw new Error("Account linking is not configured.");
  if (!Number.isSafeInteger(sessionVersion) || sessionVersion < 0) throw new Error("Invalid session.");
  const payload = Buffer.from(JSON.stringify({ userId, provider, sessionVersion, expires: now + 300_000, nonce: randomUUID() })).toString("base64url");
  const signature = createHmac("sha256", secret).update(`vibecode-link-v1:${payload}`).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyLinkIntent(value: string, provider: LinkProvider, secret: string, now = Date.now()): { userId: string; sessionVersion: number } | null {
  if (!secret || value.length > 2048) return null;
  try {
    const [payload, signature, extra] = value.split(".");
    if (!payload || !signature || extra !== undefined) return null;
    const expected = createHmac("sha256", secret).update(`vibecode-link-v1:${payload}`).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.provider !== provider || typeof data.userId !== "string" || !data.userId.trim() ||
        !Number.isSafeInteger(data.expires) || data.expires <= now || data.expires > now + 300_000 ||
        typeof data.nonce !== "string" || !Number.isSafeInteger(data.sessionVersion) || data.sessionVersion < 0) return null;
    return { userId: data.userId, sessionVersion: data.sessionVersion };
  } catch {
    return null;
  }
}
