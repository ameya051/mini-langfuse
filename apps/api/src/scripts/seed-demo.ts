/**
 * Fills a project with realistic fake agent traces, for demos and for load-testing the
 * dashboard queries. Writes straight to the database in batches.
 *
 *   bun run seed-demo                      # new "Demo" project, 2,000 traces over 14 days
 *   bun run seed-demo --traces 50000 --days 30 --project <uuid>
 */
import { parseArgs } from "node:util";
import { computeCost, findPrice } from "@mini-langfuse/shared";
import {
  createDb,
  modelPrices,
  observations,
  projects,
  scores,
  traces,
  type NewObservation,
  type NewScore,
  type NewTrace,
} from "@mini-langfuse/shared/db";
import { generateKeyPair, hashSecret } from "../lib/keys";

const { values: args } = parseArgs({
  options: {
    traces: { type: "string", default: "2000" },
    days: { type: "string", default: "14" },
    project: { type: "string" },
    name: { type: "string", default: "Demo" },
  },
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const traceCount = Number(args.traces);
const days = Number(args.days);
const { db, close } = createDb(url, { max: 4 });

async function createDemoProject(): Promise<string> {
  const { publicKey, secretKey } = generateKeyPair();
  const [row] = await db
    .insert(projects)
    .values({ name: args.name!, publicKey, secretKeyHash: hashSecret(secretKey) })
    .returning({ id: projects.id });
  console.log(`Created project "${args.name}" (${row!.id})`);
  console.log(`  MINI_LANGFUSE_PUBLIC_KEY=${publicKey}\n  MINI_LANGFUSE_SECRET_KEY=${secretKey}`);
  return row!.id;
}

const projectId: string = args.project ?? (await createDemoProject());

const prices = await db.select().from(modelPrices);

// ---------------------------------------------------------------------------
// Fake data
// ---------------------------------------------------------------------------

let seed = 42;
/** Deterministic PRNG so repeated seeds look the same. */
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
const between = (min: number, max: number) => Math.round(min + rand() * (max - min));

const questions = [
  "What did I read about vector databases last week?",
  "Summarize the article on Postgres SKIP LOCKED queues",
  "Which tabs about Rust async do I have open?",
  "Find the blog post comparing Bun and Node startup time",
  "What are the main points of the Langfuse architecture doc?",
  "Remind me what the pricing page for Claude said",
  "Group my open tabs by project",
  "What was that recipe I saved with miso and butter?",
  "Compare the two React state libraries I bookmarked",
  "Close all tabs about flights I already booked",
];
const users = Array.from({ length: 40 }, (_, i) => `user_${String(i + 1).padStart(3, "0")}`);
const models = ["claude-sonnet-4-5", "claude-haiku-4-5", "gpt-4o-mini", "gemini-2.5-flash"];
const agents = [
  { name: "web-memory-agent", tags: ["prod", "memory"] },
  { name: "tab-ai", tags: ["prod", "tabs"] },
  { name: "web-memory-agent", tags: ["staging", "memory"] },
];

function generation(
  traceId: string,
  parentId: string | null,
  name: string,
  start: number,
  question: string,
  model = pick(models),
): NewObservation {
  const promptTokens = between(400, 4000);
  const completionTokens = between(80, 900);
  const duration = between(400, 6000);
  const price = findPrice(model, prices);
  const failed = rand() < 0.03;
  const answer = `Here is what I found about "${question.slice(0, 40)}": ...`;
  return {
    id: crypto.randomUUID(),
    projectId,
    traceId,
    parentObservationId: parentId,
    type: "generation",
    name,
    startTime: new Date(start),
    endTime: new Date(start + duration),
    model,
    modelParameters: { temperature: 0.2, max_tokens: 1024 },
    input: [
      { role: "system", content: "You are a helpful assistant with access to the user's memory." },
      { role: "user", content: question },
    ],
    output: failed ? null : { role: "assistant", content: answer },
    level: failed ? "ERROR" : "DEFAULT",
    statusMessage: failed ? "429 rate_limit_error: too many requests" : null,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: price ? computeCost(price, promptTokens, completionTokens) : null,
  };
}

function span(
  traceId: string,
  parentId: string | null,
  name: string,
  start: number,
  duration: number,
  input: unknown,
  output: unknown,
): NewObservation {
  return {
    id: crypto.randomUUID(),
    projectId,
    traceId,
    parentObservationId: parentId,
    type: "span",
    name,
    startTime: new Date(start),
    endTime: new Date(start + duration),
    input,
    output,
  };
}

function fakeTrace(timestamp: number, sessionId: string, userId: string) {
  const agent = pick(agents);
  const question = pick(questions);
  const id = crypto.randomUUID();
  const obs: NewObservation[] = [];

  let cursor = timestamp + between(5, 30);
  const memory = span(
    id,
    null,
    "memory_lookup",
    cursor,
    between(20, 180),
    { userId },
    {
      facts: between(0, 6),
    },
  );
  obs.push(memory);
  cursor = memory.endTime!.getTime();

  const search = span(
    id,
    null,
    "web_search",
    cursor,
    between(300, 2500),
    { query: question },
    {
      results: between(3, 10),
    },
  );
  obs.push(search);
  obs.push(
    span(
      id,
      search.id,
      "fetch_page",
      cursor + 50,
      between(100, 900),
      { url: "https://example.com" },
      {
        status: 200,
      },
    ),
  );
  cursor = search.endTime!.getTime();

  const answer = generation(id, null, "answer", cursor, question);
  obs.push(answer);
  if (rand() < 0.3) {
    obs.push(generation(id, answer.id, "rewrite_query", cursor + 10, question, "claude-haiku-4-5"));
  }
  obs.push({
    id: crypto.randomUUID(),
    projectId,
    traceId: id,
    type: "event",
    name: "cache_miss",
    startTime: new Date(cursor),
  });

  const trace: NewTrace = {
    id,
    projectId,
    name: agent.name,
    userId,
    sessionId,
    tags: agent.tags,
    timestamp: new Date(timestamp),
    input: { message: question },
    output: answer.output ?? null,
    metadata: { version: "1.4.2", region: pick(["us-east", "eu-west"]) },
  };

  const traceScores: NewScore[] = [];
  if (rand() < 0.4) {
    traceScores.push({
      projectId,
      traceId: id,
      name: "user_feedback",
      value: rand() < 0.8 ? 1 : 0,
      source: "api",
    });
  }
  if (rand() < 0.5) {
    traceScores.push({
      projectId,
      traceId: id,
      name: "used_search_results",
      value: Math.round(rand() * 100) / 100,
      source: "eval",
      comment: "Judge: answer cites the fetched pages.",
    });
  }
  return { trace, obs, scores: traceScores };
}

// ---------------------------------------------------------------------------
// Insert in batches
// ---------------------------------------------------------------------------

const now = Date.now();
const rangeMs = days * 24 * 60 * 60 * 1000;
const BATCH = 500;
let written = 0;
// Sessions are conversations: 1 to 6 turns, each a few seconds to minutes after the last.
let sessionTurnsLeft = 0;
let sessionId = "";
let sessionUser = "";
let cursorTime = 0;

while (written < traceCount) {
  const n = Math.min(BATCH, traceCount - written);
  const batchTraces: NewTrace[] = [];
  const batchObs: NewObservation[] = [];
  const batchScores: NewScore[] = [];
  for (let i = 0; i < n; i++) {
    if (sessionTurnsLeft === 0) {
      sessionId = crypto.randomUUID();
      sessionUser = pick(users);
      sessionTurnsLeft = between(1, 6);
      // Skew towards recent days so the charts trend upwards.
      cursorTime = now - Math.pow(rand(), 1.4) * rangeMs;
    } else {
      cursorTime = Math.min(now, cursorTime + between(15, 240) * 1000);
    }
    sessionTurnsLeft -= 1;
    const t = fakeTrace(cursorTime, sessionId, sessionUser);
    batchTraces.push(t.trace);
    batchObs.push(...t.obs);
    batchScores.push(...t.scores);
  }
  await db.transaction(async (tx) => {
    await tx.insert(traces).values(batchTraces);
    await tx.insert(observations).values(batchObs);
    if (batchScores.length > 0) await tx.insert(scores).values(batchScores);
  });
  written += n;
  if (process.stdout.isTTY) process.stdout.write(`\r${written}/${traceCount} traces`);
}

await close();
console.log(`\nSeeded ${written} traces into project ${projectId}`);
