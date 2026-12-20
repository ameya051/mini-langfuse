import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type {
  ModelMetricsResponse,
  OverviewMetrics,
  Paginated,
  SessionDetail,
  SessionListItem,
  TraceDetail,
  TraceListItem,
  UserListItem,
} from "@mini-langfuse/shared";
import { resolveRange, utcDays } from "../src/services/metrics";
import { ev, startTestApp, uid, type Keys, type TestApp } from "./helpers";

/**
 * Fixture (all times UTC):
 *   A  2026-12-18 10:00  "chat"      u1/s1  [prod]        span + child generation (sonnet), 2 scores
 *   B  2026-12-19 12:00  "chat"      u1/s1  [prod, beta]  generation (gpt-4o) with level ERROR
 *   C  2026-12-19 13:00  "summarize" u2/s2  []            no observations
 *   D  2026-12-19 14:00  in another project
 */
const A = uid();
const B = uid();
const C = uid();
const D = uid();
const spanA = uid();
const genA = uid();
const genB = uid();

// claude-sonnet-4-5: 1000 * $3/M + 500 * $15/M; gpt-4o: 100 * $2.5/M + 100 * $10/M
const COST_A = 0.0105;
const COST_B = 0.00125;

let app: TestApp;
let keys: Keys;
let other: Keys;

beforeAll(async () => {
  app = await startTestApp();
  await app.reset();
  keys = await app.createProject("main");
  other = await app.createProject("other");

  const res = await app.ingest(keys, {
    batch: [
      ev("trace-create", {
        id: A,
        name: "chat",
        userId: "u1",
        sessionId: "s1",
        tags: ["prod"],
        input: { message: "hello world" },
        output: "hi there",
        timestamp: "2026-12-18T10:00:00.000Z",
      }),
      ev("span-create", {
        id: spanA,
        traceId: A,
        name: "web_search",
        startTime: "2026-12-18T10:00:00.100Z",
        endTime: "2026-12-18T10:00:00.500Z",
      }),
      ev("generation-create", {
        id: genA,
        traceId: A,
        parentObservationId: spanA,
        name: "answer",
        model: "claude-sonnet-4-5",
        startTime: "2026-12-18T10:00:00.200Z",
        endTime: "2026-12-18T10:00:01.000Z",
        usage: { promptTokens: 1000, completionTokens: 500 },
      }),
      ev("score-create", { id: uid(), traceId: A, name: "user_feedback", value: 1 }),
      ev("score-create", { id: uid(), traceId: A, name: "user_feedback", value: 0 }),
      ev("trace-create", {
        id: B,
        name: "chat",
        userId: "u1",
        sessionId: "s1",
        tags: ["prod", "beta"],
        input: { message: "second question" },
        timestamp: "2026-12-19T12:00:00.000Z",
      }),
      ev("generation-create", {
        id: genB,
        traceId: B,
        name: "answer",
        model: "gpt-4o",
        level: "ERROR",
        statusMessage: "rate limited",
        startTime: "2026-12-19T12:00:00.000Z",
        endTime: "2026-12-19T12:00:02.000Z",
        usage: { promptTokens: 100, completionTokens: 100 },
      }),
      ev("trace-create", {
        id: C,
        name: "summarize",
        userId: "u2",
        sessionId: "s2",
        input: "100% of_this",
        timestamp: "2026-12-19T13:00:00.000Z",
      }),
    ],
  });
  expect(res.body.errors).toEqual([]);

  await app.ingest(other, {
    batch: [
      ev("trace-create", {
        id: D,
        name: "chat",
        userId: "u1",
        sessionId: "s1",
        timestamp: "2026-12-19T14:00:00.000Z",
      }),
    ],
  });
});
afterAll(async () => {
  await app.stop();
});

const traces = (query: Record<string, string | number | boolean | undefined> = {}) =>
  app.api<Paginated<TraceListItem>>("/api/traces", { projectId: keys.projectId, query });
const ids = (page: Paginated<TraceListItem>) => page.data.map((t) => t.id);

describe("GET /api/traces", () => {
  test("lists the project's traces newest first with rollups", async () => {
    const { status, body } = await traces();
    expect(status).toBe(200);
    expect(ids(body)).toEqual([C, B, A]);
    expect(body.meta).toEqual({ page: 1, limit: 50, totalItems: 3, totalPages: 1 });

    const a = body.data[2]!;
    expect(a).toMatchObject({
      name: "chat",
      userId: "u1",
      sessionId: "s1",
      tags: ["prod"],
      timestamp: "2026-12-18T10:00:00.000Z",
      latencyMs: 1000,
      costUsd: COST_A,
      totalTokens: 1500,
      observationCount: 2,
      errorCount: 0,
    });
    expect(a.scores).toEqual([{ name: "user_feedback", value: 0.5, stringValue: null, count: 2 }]);

    expect(body.data[1]).toMatchObject({ errorCount: 1, latencyMs: 2000, costUsd: COST_B });
    expect(body.data[0]).toMatchObject({
      latencyMs: null,
      costUsd: null,
      totalTokens: null,
      observationCount: 0,
      scores: [],
    });
  });

  test("paginates", async () => {
    const p1 = await traces({ limit: 2, page: 1 });
    const p2 = await traces({ limit: 2, page: 2 });
    expect(ids(p1.body)).toEqual([C, B]);
    expect(ids(p2.body)).toEqual([A]);
    expect(p2.body.meta).toEqual({ page: 2, limit: 2, totalItems: 3, totalPages: 2 });
  });

  test("filters by name, user, session, tags, errors and date range", async () => {
    expect(ids((await traces({ name: "chat" })).body)).toEqual([B, A]);
    expect(ids((await traces({ userId: "u2" })).body)).toEqual([C]);
    expect(ids((await traces({ sessionId: "s1" })).body)).toEqual([B, A]);
    expect(ids((await traces({ tags: "prod,beta" })).body)).toEqual([B]);
    expect(ids((await traces({ tags: "prod" })).body)).toEqual([B, A]);
    expect(ids((await traces({ hasError: true })).body)).toEqual([B]);
    expect(ids((await traces({ hasError: false })).body)).toEqual([C, A]);
    const range = await traces({ from: "2026-12-19T00:00:00Z", to: "2026-12-19T12:30:00Z" });
    expect(ids(range.body)).toEqual([B]);
    expect(range.body.meta.totalItems).toBe(1);
  });

  test("searches id, name, input and output, escaping LIKE wildcards", async () => {
    expect(ids((await traces({ search: "HELLO" })).body)).toEqual([A]);
    expect(ids((await traces({ search: "hi there" })).body)).toEqual([A]);
    expect(ids((await traces({ search: "summ" })).body)).toEqual([C]);
    expect(ids((await traces({ search: B })).body)).toEqual([B]);
    expect(ids((await traces({ search: "100%" })).body)).toEqual([C]);
    expect(ids((await traces({ search: "%" })).body)).toEqual([C]);
    // "_" must not act as a wildcard: "o w" in "hello world" would match an unescaped "o_w".
    expect(ids((await traces({ search: "o_w" })).body)).toEqual([]);
  });

  test("validates the query", async () => {
    expect((await traces({ limit: 1000 })).status).toBe(400);
    expect((await traces({ from: "yesterday" })).status).toBe(400);
    expect((await traces({ hasError: "maybe" })).status).toBe(400);
  });

  test("never returns another project's traces", async () => {
    const { body } = await traces({ userId: "u1" });
    expect(ids(body)).not.toContain(D);
    const otherList = await app.api<Paginated<TraceListItem>>("/api/traces", {
      projectId: other.projectId,
    });
    expect(ids(otherList.body)).toEqual([D]);
  });
});

describe("GET /api/traces/:id", () => {
  test("returns the trace with its observations and scores", async () => {
    const { status, body } = await app.api<TraceDetail>(`/api/traces/${A}`, {
      projectId: keys.projectId,
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: A,
      input: { message: "hello world" },
      output: "hi there",
      latencyMs: 1000,
      costUsd: COST_A,
      totalTokens: 1500,
    });
    expect(body.observations.map((o) => o.id)).toEqual([spanA, genA]);
    expect(body.observations[1]).toMatchObject({
      parentObservationId: spanA,
      type: "generation",
      model: "claude-sonnet-4-5",
      promptTokens: 1000,
      completionTokens: 500,
      costUsd: COST_A,
      latencyMs: 800,
    });
    expect(body.scores.map((s) => s.value).sort()).toEqual([0, 1]);
  });

  test("404 for unknown ids and for traces of another project", async () => {
    expect((await app.api(`/api/traces/${uid()}`, { projectId: keys.projectId })).status).toBe(404);
    expect((await app.api(`/api/traces/${D}`, { projectId: keys.projectId })).status).toBe(404);
  });
});

describe("sessions and users", () => {
  test("lists sessions with rollups", async () => {
    const { body } = await app.api<Paginated<SessionListItem>>("/api/sessions", {
      projectId: keys.projectId,
    });
    expect(body.meta.totalItems).toBe(2);
    expect(body.data).toEqual([
      {
        sessionId: "s2",
        traceCount: 1,
        userIds: ["u2"],
        firstSeen: "2026-12-19T13:00:00.000Z",
        lastSeen: "2026-12-19T13:00:00.000Z",
        costUsd: null,
        totalTokens: null,
      },
      {
        sessionId: "s1",
        traceCount: 2,
        userIds: ["u1"],
        firstSeen: "2026-12-18T10:00:00.000Z",
        lastSeen: "2026-12-19T12:00:00.000Z",
        costUsd: COST_A + COST_B,
        totalTokens: 1700,
      },
    ]);
  });

  test("session detail is the transcript, oldest first", async () => {
    const { status, body } = await app.api<SessionDetail>("/api/sessions/s1", {
      projectId: keys.projectId,
    });
    expect(status).toBe(200);
    expect(body.traces.map((t) => t.id)).toEqual([A, B]);
    expect(body.traces[1]).toMatchObject({ errorCount: 1, costUsd: COST_B, latencyMs: 2000 });
    expect((await app.api("/api/sessions/nope", { projectId: keys.projectId })).status).toBe(404);
  });

  test("lists users with trace and session counts", async () => {
    const { body } = await app.api<Paginated<UserListItem>>("/api/users", {
      projectId: keys.projectId,
      query: { search: "u" },
    });
    expect(body.data.map((u) => [u.userId, u.traceCount, u.sessionCount])).toEqual([
      ["u2", 1, 1],
      ["u1", 2, 1],
    ]);
    expect(body.data[1]).toMatchObject({ costUsd: COST_A + COST_B, totalTokens: 1700 });
  });
});

describe("metrics", () => {
  const range = { from: "2026-12-17T00:00:00.000Z", to: "2026-12-20T00:00:00.000Z" };

  test("overview totals and a zero-filled daily series", async () => {
    const { status, body } = await app.api<OverviewMetrics>("/api/metrics/overview", {
      projectId: keys.projectId,
      query: range,
    });
    expect(status).toBe(200);
    expect(body.totals).toEqual({
      traceCount: 3,
      costUsd: COST_A + COST_B,
      totalTokens: 1700,
      latencyP50Ms: 1500,
      latencyP95Ms: 1950,
      errorCount: 1,
      errorRate: 1 / 3,
    });
    expect(body.daily.map((d) => [d.date, d.traceCount, d.errorCount])).toEqual([
      ["2026-12-17", 0, 0],
      ["2026-12-18", 1, 0],
      ["2026-12-19", 2, 1],
    ]);
    expect(body.daily[0]).toMatchObject({ costUsd: 0, latencyP50Ms: null });
    expect(body.daily[1]).toMatchObject({ costUsd: COST_A, totalTokens: 1500, latencyP95Ms: 1000 });
  });

  test("per-model usage, most expensive first", async () => {
    const { body } = await app.api<ModelMetricsResponse>("/api/metrics/models", {
      projectId: keys.projectId,
      query: range,
    });
    expect(body.data).toEqual([
      {
        model: "claude-sonnet-4-5",
        calls: 1,
        promptTokens: 1000,
        completionTokens: 500,
        totalTokens: 1500,
        costUsd: COST_A,
        avgLatencyMs: 800,
      },
      {
        model: "gpt-4o",
        calls: 1,
        promptTokens: 100,
        completionTokens: 100,
        totalTokens: 200,
        costUsd: COST_B,
        avgLatencyMs: 2000,
      },
    ]);
  });

  test("an empty range is all zeros", async () => {
    const { body } = await app.api<OverviewMetrics>("/api/metrics/overview", {
      projectId: keys.projectId,
      query: { from: "2025-01-01T00:00:00Z", to: "2025-01-02T00:00:00Z" },
    });
    expect(body.totals).toMatchObject({ traceCount: 0, costUsd: 0, errorRate: 0 });
    expect(body.daily).toHaveLength(1);
  });

  test("rejects reversed and oversized ranges", async () => {
    const reversed = await app.api("/api/metrics/overview", {
      projectId: keys.projectId,
      query: { from: range.to, to: range.from },
    });
    expect(reversed.status).toBe(400);
    const huge = await app.api("/api/metrics/models", {
      projectId: keys.projectId,
      query: { from: "2020-01-01T00:00:00Z", to: "2026-01-01T00:00:00Z" },
    });
    expect(huge.status).toBe(400);
  });

  test("range helpers", () => {
    const now = new Date("2026-12-20T15:00:00Z");
    const r = resolveRange({}, now);
    expect(r.to).toEqual(now);
    expect(r.from.toISOString()).toBe("2026-12-13T15:00:00.000Z");
    expect(utcDays(r)).toHaveLength(8);
    expect(
      utcDays({ from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-02T00:00:00Z") }),
    ).toEqual(["2026-12-01"]);
  });
});
