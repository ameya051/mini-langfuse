import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless dashboard sessions: `base64url(payload).base64url(hmac)`.
 *
 * The signing key mixes in the admin credentials, so changing ADMIN_EMAIL or
 * ADMIN_PASSWORD (or SESSION_SECRET) invalidates every issued token.
 */

export type AdminConfig = {
  adminEmail: string;
  adminPassword: string;
  sessionSecret: string;
  sessionTtlMs: number;
};

type Payload = { sub: string; exp: number };

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

function signingKey(cfg: AdminConfig): Buffer {
  return createHash("sha256")
    .update(`${cfg.sessionSecret}\0${cfg.adminEmail}\0${cfg.adminPassword}`)
    .digest();
}

function sign(data: string, cfg: AdminConfig): string {
  return createHmac("sha256", signingKey(cfg)).update(data).digest("base64url");
}

/** Compares two strings in constant time by hashing them to the same length first. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function checkAdminCredentials(email: string, password: string, cfg: AdminConfig): boolean {
  // Evaluate both so timing doesn't reveal which one was wrong.
  const emailOk = safeEqual(email.toLowerCase(), cfg.adminEmail.toLowerCase());
  const passwordOk = safeEqual(password, cfg.adminPassword);
  return emailOk && passwordOk;
}

export function issueSession(cfg: AdminConfig, now = Date.now()) {
  const payload: Payload = { sub: cfg.adminEmail, exp: now + cfg.sessionTtlMs };
  const body = b64url(JSON.stringify(payload));
  return { token: `${body}.${sign(body, cfg)}`, expiresAt: new Date(payload.exp).toISOString() };
}

/** Returns the session's email, or null if the token is malformed, forged or expired. */
export function verifySession(token: string, cfg: AdminConfig, now = Date.now()): string | null {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!safeEqual(sig, sign(body, cfg))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    if (typeof payload.sub !== "string") return null;
    return payload.sub;
  } catch {
    return null;
  }
}
