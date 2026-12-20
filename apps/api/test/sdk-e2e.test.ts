import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { MiniLangfuse } from "@mini-langfuse/sdk";
import { observations, scores, traces } from "@mini-langfuse/shared/db";
import { startTestApp, type Keys, type TestApp } from "./helpers";

let app: TestApp;
let keys: Keys;

beforeAll(async () => {
  app = await startTestApp();
  await app.reset();
  keys = await app.createProject("e2e");
});
afterAll(async () => {
  await app.stop();
});

test("the real SDK sends a full agent trace that the API stores correctly", async () => {
  const lf = new MiniLangfuse({
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
    baseUrl: app.baseUrl,
    flushAt: 3, // force several requests so the server sees creates and updates apart
  });

  const trace = lf.trace({ name: "chat", userId: "u1", sessionId: "s1", input: "What is new?" });
  const memory = trace.span({ name: "memory_lookup", input: { userId: "u1" } });
  memory.end({ output: { facts: 2 } });
  const search = trace.span({ name: "web_search", input: { query: "news" } });
  const gen = search.generation({ name: "summarize", model: "claude-haiku-4-5", input: "..." });
  gen.end({ output: "summary", usage: { promptTokens: 2000, completionTokens: 400 } });
  search.end({ output: ["a", "b"] });

  const tool = lf.observe(async (q: string) => `tool:${q}`, { name: "tool_call" });
  await tool("x"); // separate trace: no active parent

  trace.update({ output: "Here is what's new" });
  trace.score({ name: "user_feedback", value: 1 });
  await lf.shutdown();

  const [storedTrace] = await app.db.select().from(traces).where(eq(traces.id, trace.id));
  expect(storedTrace).toMatchObject({
    name: "chat",
    userId: "u1",
    input: "What is new?",
    output: "Here is what's new",
    projectId: keys.projectId,
  });

  const obs = await app.db.select().from(observations).where(eq(observations.traceId, trace.id));
  expect(obs.map((o) => o.name).sort()).toEqual(["memory_lookup", "summarize", "web_search"]);
  const byName = Object.fromEntries(obs.map((o) => [o.name, o]));
  expect(byName.summarize).toMatchObject({
    type: "generation",
    parentObservationId: search.id,
    output: "summary",
    promptTokens: 2000,
    completionTokens: 400,
    totalTokens: 2400,
  });
  // 2000 * $1/1M + 400 * $5/1M
  expect(byName.summarize?.costUsd).toBeCloseTo(0.004, 6);
  for (const o of obs) expect(o.endTime).not.toBeNull();

  const [score] = await app.db.select().from(scores).where(eq(scores.traceId, trace.id));
  expect(score).toMatchObject({ name: "user_feedback", value: 1 });

  const all = await app.db.select().from(traces).where(eq(traces.projectId, keys.projectId));
  expect(all.map((t) => t.name).sort()).toEqual(["chat", "tool_call"]);
});
