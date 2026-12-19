import { describe, expect, test } from "bun:test";
import type { IngestionEvent } from "@mini-langfuse/shared/events";
import { MiniLangfuse, type MiniLangfuseOptions } from "../src";

type Call = { url: string; init: RequestInit; batch: IngestionEvent[] };

/** A fake fetch that records requests and replays scripted responses (default 207). */
function mockFetch(script: Array<number | Error> = []) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init, batch: JSON.parse(init.body as string).batch });
    const next = script.shift() ?? 207;
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify({ successes: [], errors: [] }), { status: next });
  };
  return { calls, fetchImpl };
}

function setup(opts: Partial<MiniLangfuseOptions> = {}, script?: Array<number | Error>) {
  const { calls, fetchImpl } = mockFetch(script);
  const lf = new MiniLangfuse({
    publicKey: "pk-lf-test",
    secretKey: "sk-lf-test",
    baseUrl: "http://lf.test/",
    flushAt: 1000,
    flushInterval: 60_000,
    retryBaseDelay: 1,
    fetch: fetchImpl,
    ...opts,
  });
  const events = () => calls.flatMap((c) => c.batch);
  return { lf, calls, events };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("batching and flushing", () => {
  test("sends nothing until flushAt or the interval is reached", async () => {
    const { lf, calls } = setup({ flushAt: 3 });
    lf.trace({ name: "t" }).span({ name: "s" });
    await sleep(5);
    expect(calls).toHaveLength(0);
    await lf.shutdown();
  });

  test("flushes automatically when flushAt events are queued", async () => {
    const { lf, calls } = setup({ flushAt: 3 });
    const trace = lf.trace({ name: "t" });
    trace.span({ name: "a" });
    trace.span({ name: "b" });
    await sleep(5);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.batch).toHaveLength(3);
    await lf.shutdown();
  });

  test("flushes on the interval", async () => {
    const { lf, calls } = setup({ flushInterval: 20 });
    lf.trace({ name: "t" });
    await sleep(60);
    expect(calls).toHaveLength(1);
    await lf.shutdown();
  });

  test("flush() sends to the ingestion endpoint with Basic auth", async () => {
    const { lf, calls } = setup();
    lf.trace({ name: "t" });
    await lf.flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://lf.test/api/public/ingestion");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Basic ${btoa("pk-lf-test:sk-lf-test")}`);
    expect(calls[0]!.batch[0]).toMatchObject({ type: "trace-create", body: { name: "t" } });
  });

  test("flush() with nothing queued makes no request", async () => {
    const { lf, calls } = setup();
    await lf.flush();
    expect(calls).toHaveLength(0);
  });

  test("splits more than 500 events into several requests", async () => {
    const { lf, calls } = setup();
    for (let i = 0; i < 501; i++) lf.trace({ name: `t${i}` });
    await lf.flush();
    expect(calls.map((c) => c.batch.length)).toEqual([500, 1]);
  });

  test("shutdown() flushes and then ignores new events", async () => {
    const { lf, calls } = setup();
    lf.trace({ name: "before" });
    await lf.shutdown();
    lf.trace({ name: "after" });
    await lf.flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.batch[0]?.body).toMatchObject({ name: "before" });
  });

  test("enabled: false makes the SDK a no-op", async () => {
    const { lf, calls } = setup({ enabled: false });
    lf.trace({ name: "t" }).span({ name: "s" }).end();
    await lf.flush();
    expect(calls).toHaveLength(0);
  });
});

describe("retries", () => {
  test("retries a 5xx and succeeds", async () => {
    const { lf, calls } = setup({}, [503, 207]);
    lf.trace({ name: "t" });
    await lf.flush();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.batch).toEqual(calls[0]!.batch); // same event ids, so the server dedupes
  });

  test("retries 429 and network errors", async () => {
    const { lf, calls } = setup({}, [429, new TypeError("fetch failed"), 207]);
    lf.trace({ name: "t" });
    await lf.flush();
    expect(calls).toHaveLength(3);
  });

  test("does not retry other 4xx", async () => {
    const { lf, calls } = setup({}, [400]);
    lf.trace({ name: "t" });
    await lf.flush();
    expect(calls).toHaveLength(1);
  });

  test("gives up after maxRetries (3 retries = 4 attempts)", async () => {
    const { lf, calls } = setup({}, [500, 500, 500, 500, 500]);
    lf.trace({ name: "t" });
    await lf.flush();
    expect(calls).toHaveLength(4);
  });

  test("backs off exponentially", async () => {
    const { lf, calls } = setup({ retryBaseDelay: 20 }, [500, 500, 207]);
    lf.trace({ name: "t" });
    const started = Date.now();
    await lf.flush();
    expect(calls).toHaveLength(3);
    expect(Date.now() - started).toBeGreaterThanOrEqual(55); // 20 + 40
  });
});

describe("trace tree", () => {
  test("children carry the trace id and their parent's id", async () => {
    const { lf, events } = setup();
    const trace = lf.trace({ name: "chat", userId: "u1", sessionId: "s1", tags: ["prod"] });
    const span = trace.span({ name: "retrieval" });
    const gen = span.generation({ name: "answer", model: "claude-sonnet-4-5" });
    const child = gen.span({ name: "tool" });
    gen.event({ name: "log" });
    trace.span({ name: "top-level" });
    await lf.flush();

    const byName = (name: string) =>
      events().find((e) => (e.body as { name?: string }).name === name)!;
    expect(byName("chat").body).toMatchObject({ id: trace.id, userId: "u1", tags: ["prod"] });
    expect(byName("retrieval")).toMatchObject({
      type: "span-create",
      body: { id: span.id, traceId: trace.id },
    });
    expect(
      (byName("retrieval").body as { parentObservationId?: string }).parentObservationId,
    ).toBeUndefined();
    expect(byName("answer")).toMatchObject({
      type: "generation-create",
      body: {
        id: gen.id,
        traceId: trace.id,
        parentObservationId: span.id,
        model: "claude-sonnet-4-5",
      },
    });
    expect(byName("tool").body).toMatchObject({ id: child.id, parentObservationId: gen.id });
    expect(byName("log")).toMatchObject({
      type: "event-create",
      body: { parentObservationId: gen.id },
    });
    expect(child.traceId).toBe(trace.id);
  });

  test("ids are unique uuids, and every event has its own id and timestamp", async () => {
    const { lf, events } = setup();
    const trace = lf.trace();
    trace.span().end();
    await lf.flush();
    const ids = events().map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(trace.id).toMatch(/^[0-9a-f-]{36}$/);
    for (const e of events()) expect(Number.isNaN(Date.parse(e.timestamp))).toBe(false);
  });

  test("end() sends an update with endTime, output and usage", async () => {
    const { lf, events } = setup();
    const gen = lf.trace().generation({ name: "g", model: "gpt-4o" });
    gen.end({ output: "done", usage: { promptTokens: 10, completionTokens: 5 } });
    await lf.flush();
    const update = events().find((e) => e.type === "generation-update")!;
    expect(update.body).toMatchObject({
      id: gen.id,
      output: "done",
      usage: { promptTokens: 10, completionTokens: 5 },
    });
    expect(typeof (update.body as { endTime?: string }).endTime).toBe("string");
  });

  test("trace.update() re-sends trace-create without a timestamp", async () => {
    const { lf, events } = setup();
    const trace = lf.trace({ name: "t", timestamp: new Date("2026-12-20T10:00:00Z") });
    trace.update({ output: "answer" });
    await lf.flush();
    const [create, update] = events();
    expect(create!.body).toMatchObject({ timestamp: "2026-12-20T10:00:00.000Z" });
    expect(update).toMatchObject({
      type: "trace-create",
      body: { id: trace.id, output: "answer" },
    });
    expect((update!.body as { timestamp?: string }).timestamp).toBeUndefined();
  });

  test("scores attach to the trace or to an observation", async () => {
    const { lf, events } = setup();
    const trace = lf.trace();
    const span = trace.span();
    trace.score({ name: "user_feedback", value: 1 });
    span.score({ name: "relevance", value: 0.8, comment: "ok" });
    await lf.flush();
    const s = events().filter((e) => e.type === "score-create");
    expect(s[0]!.body).toMatchObject({ traceId: trace.id, name: "user_feedback", value: 1 });
    expect((s[0]!.body as { observationId?: string }).observationId).toBeUndefined();
    expect(s[1]!.body).toMatchObject({ traceId: trace.id, observationId: span.id });
  });
});

describe("observe()", () => {
  test("nested observed functions become a tree under one trace", async () => {
    const { lf, events } = setup();
    const search = lf.observe(async (query: string) => [`result for ${query}`], { name: "search" });
    const answer = lf.observe(
      async (question: string) => {
        const results = await search(question);
        return `answer from ${results.length} results`;
      },
      { name: "answer" },
    );

    expect(await answer("why?")).toBe("answer from 1 results");
    await lf.flush();

    const all = events();
    const trace = all.find((e) => e.type === "trace-create")!;
    const creates = all.filter((e) => e.type === "span-create");
    const outer = creates.find((e) => (e.body as { name?: string }).name === "answer")!;
    const inner = creates.find((e) => (e.body as { name?: string }).name === "search")!;

    expect(trace.body).toMatchObject({ name: "answer", input: "why?" });
    expect(outer.body).toMatchObject({ traceId: trace.body.id, input: "why?" });
    expect(inner.body).toMatchObject({
      traceId: trace.body.id,
      parentObservationId: outer.body.id,
      input: "why?",
    });

    const innerEnd = all.find((e) => e.type === "span-update" && e.body.id === inner.body.id)!;
    expect(innerEnd.body).toMatchObject({ output: ["result for why?"] });
    // The root call's output is also written to the trace.
    expect(all.at(-1)).toMatchObject({
      type: "trace-create",
      body: { output: "answer from 1 results" },
    });
  });

  test("records errors, marks the span ERROR and rethrows the original error", async () => {
    const { lf, events } = setup();
    const boom = new Error("kaboom");
    const fails = lf.observe(
      async () => {
        throw boom;
      },
      { name: "fails" },
    );

    await expect(fails()).rejects.toBe(boom);
    await lf.flush();
    const end = events().find((e) => e.type === "span-update")!;
    expect(end.body).toMatchObject({ level: "ERROR", statusMessage: "Error: kaboom" });
  });

  test("works with sync functions and keeps `this`", async () => {
    const { lf, events } = setup();
    const obj = {
      factor: 3,
      triple: lf.observe(
        function (this: { factor: number }, n: number) {
          return n * this.factor;
        },
        { name: "triple" },
      ),
    };
    expect(obj.triple(2)).toBe(6);
    await lf.flush();
    expect(events().find((e) => e.type === "span-update")!.body).toMatchObject({ output: 6 });
  });

  test("asType: generation records a generation", async () => {
    const { lf, events } = setup();
    const llm = lf.observe((prompt: string) => `echo ${prompt}`, {
      asType: "generation",
      name: "llm",
    });
    llm("hi");
    await lf.flush();
    expect(events().some((e) => e.type === "generation-create")).toBe(true);
    expect(events().some((e) => e.type === "generation-update")).toBe(true);
  });

  test("exposes the active trace and observation inside the call", async () => {
    const { lf } = setup();
    let seen: string | undefined;
    const fn = lf.observe(() => {
      seen = lf.getActiveObservation()?.id;
      lf.getActiveObservation()?.generation({ name: "manual" }).end();
    });
    fn();
    expect(seen).toBeString();
    expect(lf.getActiveObservation()).toBeUndefined();
    await lf.flush();
  });

  test("captureInput/captureOutput: false keep data out", async () => {
    const { lf, events } = setup();
    lf.observe((secret: string) => secret.toUpperCase(), {
      name: "private",
      captureInput: false,
      captureOutput: false,
    })("password");
    await lf.flush();
    expect(JSON.stringify(events())).not.toContain("password");
    expect(JSON.stringify(events())).not.toContain("PASSWORD");
  });
});

describe("safety", () => {
  test("never throws when the network keeps failing", async () => {
    const { lf } = setup({ maxRetries: 1 }, [new Error("down"), new Error("down")]);
    lf.trace({ name: "t" });
    await expect(lf.flush()).resolves.toBeUndefined();
    await expect(lf.shutdown()).resolves.toBeUndefined();
  });

  test("never throws on bad input", async () => {
    const { lf, calls } = setup();
    const trace = lf.trace({ name: "t" });
    expect(() => trace.span({ startTime: "not a date" })).not.toThrow();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => trace.span({ input: circular })).not.toThrow();
    await expect(lf.flush()).resolves.toBeUndefined();
    // Only the two bad events are dropped; the trace still goes out.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.batch.map((e) => e.type)).toEqual(["trace-create"]);
  });

  test("mask redacts input, output and metadata before sending", async () => {
    const { lf, events } = setup({
      mask: (data) => JSON.parse(JSON.stringify(data).replaceAll(/\d{4}-\d{4}/g, "[redacted]")),
    });
    const trace = lf.trace({ input: { card: "1234-5678" }, metadata: { note: "9999-0000" } });
    trace.span({ output: "call 1111-2222" });
    await lf.flush();
    const text = JSON.stringify(events());
    expect(text).not.toMatch(/\d{4}-\d{4}/);
    expect(text).toContain("[redacted]");
  });

  test("a throwing mask does not leak the raw value", async () => {
    const { lf, events } = setup({
      mask: () => {
        throw new Error("bad mask");
      },
    });
    lf.trace({ input: "secret" });
    await lf.flush();
    expect(JSON.stringify(events())).not.toContain("secret");
  });
});
