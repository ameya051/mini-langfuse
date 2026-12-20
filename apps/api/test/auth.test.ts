import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { basicAuth, ev, startTestApp, uid, type Keys, type TestApp } from "./helpers";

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

const post = (authorization?: string) =>
  fetch(`${app.baseUrl}/api/public/ingestion`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
    body: JSON.stringify({ batch: [ev("trace-create", { id: uid() })] }),
  });

describe("ingestion auth", () => {
  test("401 without credentials", async () => {
    const res = await post();
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "unauthorized" });
  });

  test("401 with a wrong secret key", async () => {
    expect((await post(basicAuth(keys.publicKey, "sk-lf-wrong"))).status).toBe(401);
  });

  test("401 with an unknown public key", async () => {
    expect((await post(basicAuth("pk-lf-nope", keys.secretKey))).status).toBe(401);
  });

  test("401 with a non-Basic scheme", async () => {
    expect((await post(`Bearer ${keys.secretKey}`)).status).toBe(401);
  });

  test("401 with a malformed Basic header", async () => {
    expect((await post("Basic !!!")).status).toBe(401);
  });

  test("207 with valid keys", async () => {
    expect((await post(basicAuth(keys.publicKey, keys.secretKey))).status).toBe(207);
  });

  test("error responses carry a request id header", async () => {
    const res = await post();
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });
});

describe("GET /api/health", () => {
  test("ok when the database is reachable", async () => {
    const res = await fetch(`${app.baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("unknown routes are 404 JSON", async () => {
    const res = await fetch(`${app.baseUrl}/api/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
  });
});
