# @mini-langfuse/sdk

TypeScript SDK for [mini-langfuse](https://github.com/ameya051/mini-langfuse), a small,
self-hostable LLM observability platform. Every request in your LLM app becomes a **trace** of
nested **observations** (spans, generations, events) with token usage, cost and scores.

No runtime dependencies. ESM + CJS. Node 18+ and Bun. Calls never throw and never block: events
are queued in memory and sent in the background in batches, with retries.

## Install

```bash
npm install @mini-langfuse/sdk
# or: bun add @mini-langfuse/sdk
```

You need a running mini-langfuse server and a project's public and secret keys (create a
project in the dashboard). See the [main README](https://github.com/ameya051/mini-langfuse#quickstart).

## Usage

```ts
import { MiniLangfuse } from "@mini-langfuse/sdk";

const lf = new MiniLangfuse({
  publicKey: process.env.MINI_LANGFUSE_PUBLIC_KEY!,
  secretKey: process.env.MINI_LANGFUSE_SECRET_KEY!,
  baseUrl: "http://localhost:3000",
});

const trace = lf.trace({ name: "chat", userId, sessionId, input: userMessage, tags: ["prod"] });

const search = trace.span({ name: "web_search", input: { query } });
search.end({ output: results });

const gen = trace.generation({ name: "answer", model: "claude-sonnet-4-5", input: messages });
gen.end({ output: completion, usage: { promptTokens, completionTokens } });

trace.update({ output: completion });
trace.score({ name: "user_feedback", value: 1 });

await lf.flush(); // or lf.shutdown(); always await one of them in serverless handlers
```

### Wrapping functions

Nested calls to wrapped functions become child observations automatically:

```ts
const search = lf.observe(async (query: string) => fetchResults(query), { name: "web_search" });
const answer = lf.observe(
  async (question: string) => {
    const results = await search(question); // child of "answer"
    return summarize(results);
  },
  { name: "answer" },
);
```

## Options

| Option           | Default | What                                                               |
| ---------------- | ------- | ------------------------------------------------------------------ |
| `flushAt`        | `20`    | Send a batch once this many events are queued                      |
| `flushInterval`  | `1000`  | Also send queued events every this many ms                         |
| `maxRetries`     | `3`     | Retries on network errors, 429 and 5xx (exponential backoff)       |
| `retryBaseDelay` | `500`   | First retry delay in ms                                            |
| `requestTimeout` | `10000` | Per-request timeout in ms                                          |
| `debug`          | `false` | Log what the SDK does                                              |
| `enabled`        | `true`  | Set to `false` to turn the SDK into a no-op                        |
| `mask`           |         | Function to redact `input`, `output` and `metadata` before sending |

## License

MIT
