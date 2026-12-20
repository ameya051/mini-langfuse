import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { LoginResponse, MeResponse } from "@mini-langfuse/shared";
import { FailureLimiter } from "../src/lib/rate-limit";
import { checkAdminCredentials, issueSession, verifySession } from "../src/lib/session";
import { startTestApp, testAdmin, type Keys, type TestApp } from "./helpers";

let app: TestApp;
let keys: Keys;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(async () => {
  await app.stop();
});
beforeEach(async () => {
  await app.reset();
  keys = await app.createProject();
});

const login = (email: string, password: string) =>
  app.api<LoginResponse & { error?: string }>("/api/auth/login", {
    token: null,
    body: { email, password },
  });

describe("session tokens", () => {
  test("a fresh token verifies to the admin email", () => {
    const { token } = issueSession(testAdmin);
    expect(verifySession(token, testAdmin)).toBe(testAdmin.adminEmail);
  });

  test("expired tokens are rejected", () => {
    const { token } = issueSession(testAdmin, Date.now() - 2 * testAdmin.sessionTtlMs);
    expect(verifySession(token, testAdmin)).toBeNull();
  });

  test("tampered tokens are rejected", () => {
    const { token } = issueSession(testAdmin);
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "x", exp: Date.now() + 1e9 })).toString(
      "base64url",
    );
    expect(verifySession(`${forged}.${sig}`, testAdmin)).toBeNull();
    expect(verifySession(`${body}.${sig}x`, testAdmin)).toBeNull();
    expect(verifySession("garbage", testAdmin)).toBeNull();
  });

  test("changing the admin password invalidates issued tokens", () => {
    const { token } = issueSession(testAdmin);
    expect(verifySession(token, { ...testAdmin, adminPassword: "a new password" })).toBeNull();
  });

  test("email match ignores case, password does not", () => {
    expect(checkAdminCredentials("ADMIN@example.com", testAdmin.adminPassword, testAdmin)).toBe(
      true,
    );
    expect(checkAdminCredentials(testAdmin.adminEmail, "CORRECT horse battery", testAdmin)).toBe(
      false,
    );
  });

  test("the failure limiter blocks after max failures and resets after the window", () => {
    const limiter = new FailureLimiter(2, 1000);
    limiter.fail("ip", 0);
    expect(limiter.isBlocked("ip", 10)).toBe(false);
    limiter.fail("ip", 20);
    expect(limiter.isBlocked("ip", 30)).toBe(true);
    expect(limiter.isBlocked("ip", 1001)).toBe(false);
  });
});

describe("dashboard auth endpoints", () => {
  test("login returns a token that works on /me and read routes", async () => {
    const res = await login(testAdmin.adminEmail, testAdmin.adminPassword);
    expect(res.status).toBe(200);
    expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const me = await app.api<MeResponse>("/api/auth/me", { token: res.body.token });
    expect(me).toEqual({ status: 200, body: { email: testAdmin.adminEmail } });

    const traces = await app.api("/api/traces", {
      token: res.body.token,
      projectId: keys.projectId,
    });
    expect(traces.status).toBe(200);
  });

  test("wrong password is 401", async () => {
    const res = await login(testAdmin.adminEmail, "nope");
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("unauthorized");
  });

  test("read and project routes need a session", async () => {
    for (const path of ["/api/traces", "/api/metrics/overview", "/api/projects", "/api/auth/me"]) {
      const res = await app.api(path, { token: null, projectId: keys.projectId });
      expect(res.status).toBe(401);
    }
    const bad = await app.api("/api/traces", { token: "abc.def", projectId: keys.projectId });
    expect(bad.status).toBe(401);
  });

  test("SDK keys don't open dashboard routes", async () => {
    const basic = `Basic ${Buffer.from(`${keys.publicKey}:${keys.secretKey}`).toString("base64")}`;
    const res = await fetch(`${app.baseUrl}/api/traces`, {
      headers: { authorization: basic, "x-project-id": keys.projectId },
    });
    expect(res.status).toBe(401);
  });

  test("read routes need a valid X-Project-Id", async () => {
    expect((await app.api("/api/traces")).status).toBe(400);
    expect((await app.api("/api/traces", { projectId: "not-a-uuid" })).status).toBe(400);
    const missing = await app.api<{ error: string }>("/api/traces", {
      projectId: crypto.randomUUID(),
    });
    expect(missing.status).toBe(404);
  });

  test("unknown /api routes are still 404, not 401", async () => {
    const res = await app.api("/api/nope", { token: null });
    expect(res.status).toBe(404);
  });

  // Last: it trips the shared limiter for 127.0.0.1.
  test("too many failed logins are throttled", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await login(testAdmin.adminEmail, `wrong-${i}`)).status;
    expect(last).toBe(429);
    const right = await login(testAdmin.adminEmail, testAdmin.adminPassword);
    expect(right.status).toBe(429);
  });
});
