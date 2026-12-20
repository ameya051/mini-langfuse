import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { ingestionEvents, observations, scores, traces } from "@mini-langfuse/shared/db";
import { ev, startTestApp, uid, type Keys, type TestApp } from "./helpers";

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

const getTrace = async (id: string) =>
  (await app.db.select().from(traces).where(eq(traces.id, id)))[0];
const getObservation = async (id: string) =>
  (await app.db.select().from(observations).where(eq(observations.id, id)))[0];

describe("POST /api/public/ingestion", () => {
  test("stores a trace with nested observations and a score", async () => {
    const traceId = uid();
    const spanId = uid();
    const genId = uid();
    const scoreId = uid();

    const res = await app.ingest(keys, {
      batch: [
        ev("trace-create", {
          id: traceId,
          name: "chat",
          userId: "u1",
          sessionId: "s1",
          input: { message: "hi" },
          tags: ["prod"],
          timestamp: "2026-12-20T10:00:00.000Z",
        }),
        ev("span-create", {
          id: spanId,
          traceId,
          name: "web_search",
          startTime: "2026-12-20T10:00:00.100Z",
          input: { query: "q" },
        }),
        ev("generation-create", {
          id: genId,
          traceId,
          parentObservationId: spanId,
          name: "answer",
          model: "claude-sonnet-4-5",
          startTime: "2026-12-20T10:00:00.200Z",
          input: [{ role: "user", content: "hi" }],
        }),
        ev("score-create", { id: scoreId, traceId, name: "user_feedback", value: 1 }),
      ],
    });

    expect(res.status).toBe(207);
    expect(res.body.errors).toEqual([]);
    expect(res.body.successes).toHaveLength(4);
    expect(res.body.successes.every((s) => s.status === 201)).toBe(true);

    const trace = await getTrace(traceId);
    expect(trace).toMatchObject({
      projectId: keys.projectId,
      name: "chat",
      userId: "u1",
      sessionId: "s1",
      input: { message: "hi" },
      tags: ["prod"],
    });
    expect(trace?.timestamp.toISOString()).toBe("2026-12-20T10:00:00.000Z");

    const gen = await getObservation(genId);
    expect(gen).toMatchObject({ type: "generation", parentObservationId: spanId, traceId });
    expect(gen?.input).toEqual([{ role: "user", content: "hi" }]);

    const [score] = await app.db.select().from(scores).where(eq(scores.id, scoreId));
    expect(score).toMatchObject({ name: "user_feedback", value: 1, source: "api", traceId });
  });

  test("stores JSON as real jsonb, not as a string", async () => {
    const traceId = uid();
    await app.ingest(keys, { batch: [ev("trace-create", { id: traceId, input: { a: 1 } })] });
    const [row] = await app.db.execute<{ kind: string }>(
      sql`select jsonb_typeof(input) as kind from traces where id = ${traceId}`,
    );
    expect(row?.kind).toBe("object");
  });

  test("reports invalid events but still stores the valid ones (partial success)", async () => {
    const traceId = uid();
    const good = ev("trace-create", { id: traceId, name: "ok" });
    const res = await app.ingest(keys, {
      batch: [
        good,
        {
          id: "bad-1",
          type: "span-create",
          timestamp: new Date().toISOString(),
          body: { id: "x" },
        },
        { id: "bad-2", type: "nope", timestamp: new Date().toISOString(), body: {} },
        { type: "trace-create" },
      ],
    });

    expect(res.status).toBe(207);
    expect(res.body.successes).toEqual([{ id: good.id, status: 201 }]);
    expect(res.body.errors.map((e) => [e.id, e.status])).toEqual([
      ["bad-1", 400],
      ["bad-2", 400],
      ["batch[3]", 400],
    ]);
    expect(res.body.errors[0]?.message).toContain("traceId");
    expect(await getTrace(traceId)).toBeDefined();
  });

  test("score without value or stringValue is rejected", async () => {
    const res = await app.ingest(keys, {
      batch: [ev("score-create", { id: uid(), traceId: uid(), name: "x" })],
    });
    expect(res.body.errors[0]?.message).toContain("value");
  });

  test("400 when the envelope is not { batch: [] }", async () => {
    const res = await app.ingest(keys, { events: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation_error");
  });

  test("400 on malformed JSON", async () => {
    const res = await app.ingest(keys, null, { rawBody: "{not json" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_json");
  });

  describe("idempotency", () => {
    test("re-sending the same batch is a no-op and reports success", async () => {
      const traceId = uid();
      const batch = [
        ev("trace-create", { id: traceId, name: "first" }),
        ev("span-create", { id: uid(), traceId, name: "s" }),
      ];

      const first = await app.ingest(keys, { batch });
      expect(first.body.successes.map((s) => s.status)).toEqual([201, 201]);

      // Simulate someone else changing the trace in between: a replay must not undo it.
      await app.ingest(keys, { batch: [ev("trace-create", { id: traceId, name: "renamed" })] });

      const retry = await app.ingest(keys, { batch });
      expect(retry.status).toBe(207);
      expect(retry.body.errors).toEqual([]);
      expect(retry.body.successes.map((s) => s.status)).toEqual([200, 200]);

      expect((await getTrace(traceId))?.name).toBe("renamed");
      const obs = await app.db.select().from(observations).where(eq(observations.traceId, traceId));
      expect(obs).toHaveLength(1);
      const seen = await app.db.select().from(ingestionEvents);
      expect(seen).toHaveLength(3);
    });

    test("the same event twice in one batch is processed once", async () => {
      const event = ev("trace-create", { id: uid(), name: "dup" });
      const res = await app.ingest(keys, { batch: [event, event] });
      expect(res.body.successes).toEqual([
        { id: event.id, status: 200 },
        { id: event.id, status: 201 },
      ]);
    });
  });

  describe("out-of-order events", () => {
    test("an observation before its trace creates a placeholder trace, filled in later", async () => {
      const traceId = uid();
      const spanId = uid();
      await app.ingest(keys, {
        batch: [
          ev("span-create", {
            id: spanId,
            traceId,
            name: "early",
            startTime: "2026-12-20T09:59:59.000Z",
          }),
        ],
      });

      const placeholder = await getTrace(traceId);
      expect(placeholder).toMatchObject({ id: traceId, name: null, projectId: keys.projectId });
      expect(placeholder?.timestamp.toISOString()).toBe("2026-12-20T09:59:59.000Z");

      await app.ingest(keys, {
        batch: [
          ev("trace-create", {
            id: traceId,
            name: "late trace",
            timestamp: "2026-12-20T09:59:58.000Z",
          }),
        ],
      });
      const filled = await getTrace(traceId);
      expect(filled?.name).toBe("late trace");
      expect(filled?.timestamp.toISOString()).toBe("2026-12-20T09:59:58.000Z");
      expect(await getObservation(spanId)).toBeDefined();
    });

    test("a score before its trace also gets a placeholder trace", async () => {
      const traceId = uid();
      const res = await app.ingest(keys, {
        batch: [ev("score-create", { id: uid(), traceId, name: "x", value: 0.5 })],
      });
      expect(res.body.errors).toEqual([]);
      expect(await getTrace(traceId)).toBeDefined();
    });

    test("an update before its create still ends with the full observation", async () => {
      const traceId = uid();
      const genId = uid();
      // Update arrives first, in its own request.
      await app.ingest(keys, {
        batch: [
          ev(
            "generation-update",
            {
              id: genId,
              traceId,
              endTime: "2026-12-20T10:00:05.000Z",
              output: "answer",
              usage: { promptTokens: 1000, completionTokens: 500 },
            },
            "2026-12-20T10:00:05.000Z",
          ),
        ],
      });
      await app.ingest(keys, {
        batch: [
          ev(
            "generation-create",
            {
              id: genId,
              traceId,
              name: "answer",
              model: "claude-sonnet-4-5",
              startTime: "2026-12-20T10:00:01.000Z",
              input: "question",
            },
            "2026-12-20T10:00:01.000Z",
          ),
        ],
      });

      const gen = await getObservation(genId);
      expect(gen).toMatchObject({
        name: "answer",
        model: "claude-sonnet-4-5",
        input: "question",
        output: "answer",
        promptTokens: 1000,
        completionTokens: 500,
        totalTokens: 1500,
      });
      expect(gen?.startTime.toISOString()).toBe("2026-12-20T10:00:01.000Z");
      expect(gen?.endTime?.toISOString()).toBe("2026-12-20T10:00:05.000Z");
      // 1000 * $3/1M + 500 * $15/1M
      expect(gen?.costUsd).toBeCloseTo(0.0105, 6);
    });

    test("events inside one batch are applied in timestamp order, not array order", async () => {
      const traceId = uid();
      const later = ev("trace-create", { id: traceId, name: "new" }, "2026-12-20T10:00:02.000Z");
      const earlier = ev("trace-create", { id: traceId, name: "old" }, "2026-12-20T10:00:01.000Z");
      await app.ingest(keys, { batch: [later, earlier] });
      expect((await getTrace(traceId))?.name).toBe("new");
    });
  });

  describe("upserts", () => {
    test("an update only changes the fields it sends", async () => {
      const traceId = uid();
      const spanId = uid();
      await app.ingest(keys, {
        batch: [
          ev("trace-create", {
            id: traceId,
            name: "chat",
            input: "q",
            tags: ["a"],
            timestamp: "2026-12-20T10:00:00.000Z",
          }),
          ev("span-create", {
            id: spanId,
            traceId,
            name: "s",
            input: "in",
            level: "WARNING",
            startTime: "2026-12-20T10:00:00.000Z",
          }),
        ],
      });
      await app.ingest(keys, {
        batch: [
          // A trace update has no timestamp: the original must be kept.
          ev("trace-create", { id: traceId, output: "a", tags: ["b", "a"] }),
          ev("span-update", {
            id: spanId,
            traceId,
            output: "out",
            endTime: "2026-12-20T10:00:01.000Z",
          }),
        ],
      });

      const trace = await getTrace(traceId);
      expect(trace).toMatchObject({ name: "chat", input: "q", output: "a", tags: ["a", "b"] });
      expect(trace?.timestamp.toISOString()).toBe("2026-12-20T10:00:00.000Z");

      const span = await getObservation(spanId);
      expect(span).toMatchObject({ name: "s", input: "in", output: "out", level: "WARNING" });
      expect(span?.startTime.toISOString()).toBe("2026-12-20T10:00:00.000Z");
      expect(span?.endTime?.toISOString()).toBe("2026-12-20T10:00:01.000Z");
    });
  });

  describe("cost", () => {
    const generation = async (body: Record<string, unknown>) => {
      const id = uid();
      await app.ingest(keys, {
        batch: [ev("generation-create", { id, traceId: uid(), ...body })],
      });
      return getObservation(id);
    };

    test("exact model name match", async () => {
      const gen = await generation({
        model: "gpt-4o",
        usage: { promptTokens: 2_000_000, completionTokens: 1_000_000 },
      });
      expect(gen?.costUsd).toBeCloseTo(15, 6); // 2 * 2.5 + 1 * 10
      expect(gen?.totalTokens).toBe(3_000_000);
    });

    test("prefix match picks the longest matching entry", async () => {
      // "gpt-4o-mini-2024-07-18" must use gpt-4o-mini, not gpt-4o.
      const gen = await generation({
        model: "gpt-4o-mini-2024-07-18",
        usage: { promptTokens: 1_000_000, completionTokens: 1_000_000 },
      });
      expect(gen?.costUsd).toBeCloseTo(0.75, 6);
    });

    test("a cost sent by the client wins", async () => {
      const gen = await generation({
        model: "gpt-4o",
        costUsd: 0.42,
        usage: { promptTokens: 10, completionTokens: 10 },
      });
      expect(gen?.costUsd).toBeCloseTo(0.42, 6);
    });

    test("unknown model leaves cost empty", async () => {
      const gen = await generation({
        model: "my-local-llama",
        usage: { promptTokens: 10, completionTokens: 10 },
      });
      expect(gen?.costUsd).toBeNull();
      expect(gen?.totalTokens).toBe(20);
    });

    test("an explicit totalTokens is kept", async () => {
      const gen = await generation({
        model: "gpt-4o",
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 25 },
      });
      expect(gen?.totalTokens).toBe(25);
    });
  });

  describe("limits", () => {
    test("413 when a batch has more than 500 events", async () => {
      const batch = Array.from({ length: 501 }, () => ev("trace-create", { id: uid() }));
      const res = await app.ingest(keys, { batch });
      expect(res.status).toBe(413);
      expect(res.body.error).toBe("payload_too_large");
    });

    test("accepts exactly 500 events", async () => {
      const batch = Array.from({ length: 500 }, () => ev("trace-create", { id: uid() }));
      const res = await app.ingest(keys, { batch });
      expect(res.status).toBe(207);
      expect(res.body.successes).toHaveLength(500);
    });

    test("413 when the body is over 5 MB", async () => {
      const big = "x".repeat(5 * 1024 * 1024 + 10);
      const res = await app.ingest(keys, {
        batch: [ev("trace-create", { id: uid(), input: big })],
      });
      expect(res.status).toBe(413);
    });
  });

  describe("project isolation", () => {
    test("another project cannot overwrite or attach to a trace it does not own", async () => {
      const other = await app.createProject("other");
      const traceId = uid();
      await app.ingest(keys, { batch: [ev("trace-create", { id: traceId, name: "mine" })] });

      const res = await app.ingest(other, {
        batch: [
          ev("trace-create", { id: traceId, name: "stolen" }),
          ev("span-create", { id: uid(), traceId, name: "intruder" }),
          ev("score-create", { id: uid(), traceId, name: "x", value: 1 }),
        ],
      });
      expect(res.body.successes).toEqual([]);
      expect(res.body.errors.map((e) => e.status)).toEqual([409, 409, 409]);

      const trace = await getTrace(traceId);
      expect(trace).toMatchObject({ name: "mine", projectId: keys.projectId });
      const obs = await app.db.select().from(observations).where(eq(observations.traceId, traceId));
      expect(obs).toHaveLength(0);
    });

    test("event ids are scoped per project", async () => {
      const other = await app.createProject("other");
      const shared = ev("trace-create", { id: uid() });
      const otherTrace = { ...shared, body: { id: uid() } };
      expect((await app.ingest(keys, { batch: [shared] })).body.successes[0]?.status).toBe(201);
      expect((await app.ingest(other, { batch: [otherTrace] })).body.successes[0]?.status).toBe(
        201,
      );
    });
  });
});
