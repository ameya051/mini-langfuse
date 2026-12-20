/**
 * A simulated "web memory agent" turn, traced with the mini-langfuse SDK.
 * No LLM key needed: the model calls are faked, but the trace shape, token usage and
 * timings look like a real agent's. Run with `bun start` after filling in `.env`.
 */
import { MiniLangfuse } from "@mini-langfuse/sdk";

const { MINI_LANGFUSE_PUBLIC_KEY, MINI_LANGFUSE_SECRET_KEY, MINI_LANGFUSE_BASE_URL } = process.env;
if (!MINI_LANGFUSE_PUBLIC_KEY || !MINI_LANGFUSE_SECRET_KEY) {
  console.error("Set MINI_LANGFUSE_PUBLIC_KEY and MINI_LANGFUSE_SECRET_KEY (see .env.example).");
  process.exit(1);
}

const lf = new MiniLangfuse({
  publicKey: MINI_LANGFUSE_PUBLIC_KEY,
  secretKey: MINI_LANGFUSE_SECRET_KEY,
  baseUrl: MINI_LANGFUSE_BASE_URL ?? "http://localhost:3000",
  debug: true,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Plain functions wrapped with observe(): input, output, timing and errors are recorded,
// and calls nested inside another observed call become its children.
const lookupMemory = lf.observe(
  async (userId: string) => {
    await sleep(40);
    return { facts: ["prefers short answers", "follows TypeScript news"], userId };
  },
  { name: "memory_lookup" },
);

const webSearch = lf.observe(
  async (query: string) => {
    await sleep(120);
    return [
      { title: "TypeScript 6.0 released", url: "https://example.com/ts6", query },
      { title: "Bun 1.4 adds faster installs", url: "https://example.com/bun14", query },
    ];
  },
  { name: "web_search" },
);

async function fakeLlm(messages: { role: string; content: string }[]) {
  await sleep(300);
  return {
    text: "TypeScript 6.0 is out, and Bun 1.4 makes installs faster.",
    usage: { promptTokens: 812, completionTokens: 64 },
    model: "claude-sonnet-4-5",
    messages,
  };
}

const handleMessage = lf.observe(
  async (userId: string, message: string) => {
    const memory = await lookupMemory(userId);
    const results = await webSearch(message);

    const messages = [
      { role: "system", content: `User facts: ${memory.facts.join("; ")}` },
      { role: "user", content: message },
      { role: "user", content: `Search results: ${results.map((r) => r.title).join(", ")}` },
    ];

    // A manual generation inside the observed call, to record model and token usage.
    const parent = lf.getActiveObservation()!;
    const gen = parent.generation({
      name: "answer",
      model: "claude-sonnet-4-5",
      modelParameters: { temperature: 0.2, maxTokens: 512 },
      input: messages,
    });
    const completion = await fakeLlm(messages);
    gen.end({ output: completion.text, usage: completion.usage });

    return completion.text;
  },
  { name: "chat" },
);

const answer = await handleMessage("user-42", "What's new in TypeScript land this week?");
console.log("Agent answered:", answer);

// A follow-up turn built by hand with the trace API, with session, tags and user feedback.
const trace = lf.trace({
  name: "chat",
  userId: "user-42",
  sessionId: "session-demo",
  input: "Thanks! Any Bun news?",
  tags: ["example", "manual"],
});
const span = trace.span({ name: "web_search", input: { query: "bun news" } });
await sleep(80);
span.end({ output: [{ title: "Bun 1.4 adds faster installs" }] });
const gen = trace.generation({ name: "answer", model: "gpt-4o-mini", input: "Any Bun news?" });
await sleep(150);
gen.end({
  output: "Bun 1.4 makes installs faster.",
  usage: { promptTokens: 230, completionTokens: 12 },
});
trace.update({ output: "Bun 1.4 makes installs faster." });
trace.score({ name: "user_feedback", value: 1, comment: "thumbs up" });

// Always flush before exiting (serverless handlers must await this too).
await lf.shutdown();
console.log(`Sent. Manual trace id: ${trace.id}`);
