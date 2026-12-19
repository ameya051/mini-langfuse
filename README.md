# mini-langfuse

A small, self-hostable LLM observability platform inspired by Langfuse. Add the SDK to your LLM
app and every request is recorded as a **trace** made of nested **observations** (spans, LLM
generations, events), with token usage, cost and scores.

> Status: **Milestone 1 of 3 done** (ingestion API, TypeScript SDK, example). The dashboard,
> Python SDK and evals come next. See [Progress](#progress).

## Why

When an agent gives a bad answer, logs rarely tell you why. You want to see the whole request:
what memory it pulled, what it searched, which prompt went to which model, how many tokens that
cost and how long each step took. mini-langfuse records that tree with a few lines of code and
never slows down or crashes the app it watches.

## Quickstart

Needs [Docker](https://docs.docker.com/get-docker/) and [Bun](https://bun.sh) 1.4+.

```bash
# 1. Start Postgres and the API (migrations run on start)
docker compose up -d

# 2. Create a project and get its API keys (the secret is shown once)
docker compose exec api bun apps/api/src/scripts/create-project.ts "My project"

# 3. Run the example agent against it
bun install
cp examples/ts-ai-sdk/.env.example examples/ts-ai-sdk/.env   # paste the keys from step 2
bun run --cwd examples/ts-ai-sdk start
```

Then look at the data (until the dashboard lands in Milestone 2):

```bash
docker compose exec db psql -U postgres mini_langfuse \
  -c "select name, type, model, total_tokens, cost_usd from observations order by start_time"
```

## Using the SDK

```ts
import { MiniLangfuse } from "@mini-langfuse/sdk";

const lf = new MiniLangfuse({ publicKey, secretKey, baseUrl: "http://localhost:3000" });

const trace = lf.trace({ name: "chat", userId, sessionId, input: userMessage, tags: ["prod"] });

const search = trace.span({ name: "web_search", input: { query } });
search.end({ output: results });

const gen = trace.generation({ name: "answer", model: "claude-sonnet-4-5", input: messages });
gen.end({ output: completion, usage: { promptTokens, completionTokens } });

trace.update({ output: completion });
trace.score({ name: "user_feedback", value: 1 });

await lf.flush(); // or lf.shutdown(); always await one of them in serverless handlers
```

Or wrap functions, and nested calls become child observations automatically:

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

Options: `flushAt` (20), `flushInterval` ms (1000), `maxRetries` (3), `retryBaseDelay` ms (500),
`requestTimeout` ms (10000), `debug`, `enabled`, and `mask` to redact `input`, `output` and
`metadata` before anything leaves the process.

## Architecture

```
 your app                          mini-langfuse
┌──────────────────────┐          ┌───────────────────────────────────────────┐
│ @mini-langfuse/sdk   │  HTTPS   │ apps/api (Express 5 on Bun)               │
│  in-memory queue ────┼─────────▶│  POST /api/public/ingestion               │
│  background flush    │  batches │   Basic auth → project                    │
│  retry + backoff     │  ≤ 500   │   validate each event (Zod, shared)       │
└──────────────────────┘          │   dedupe by event id → fold → upsert      │
                                  └───────────────────┬───────────────────────┘
                                                      ▼
                                  ┌───────────────────────────────────────────┐
                                  │ Postgres 16                               │
                                  │ projects, traces, observations, scores,   │
                                  │ ingestion_events, model_prices            │
                                  └───────────────────────────────────────────┘
```

| Path                 | What                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| `packages/shared`    | Event wire types, Zod schemas, Drizzle schema + migrations, prices    |
| `packages/sdk-ts`    | TypeScript SDK (no runtime dependencies; ESM + CJS; Node 18+ and Bun) |
| `apps/api`           | Ingestion API, key CLI                                                |
| `examples/ts-ai-sdk` | Simulated agent that sends a realistic trace (no LLM key needed)      |

### Ingestion API

`POST /api/public/ingestion` with HTTP Basic auth (public key : secret key):

```json
{
  "batch": [
    {
      "id": "evt-uuid",
      "type": "trace-create",
      "timestamp": "2026-12-20T10:00:00.000Z",
      "body": { "id": "trace-uuid", "name": "chat" }
    }
  ]
}
```

Event types: `trace-create`, `span-create`, `span-update`, `generation-create`,
`generation-update`, `event-create`, `score-create`. The response is always `207`:

```json
{
  "successes": [{ "id": "evt-1", "status": 201 }],
  "errors": [{ "id": "evt-2", "status": 400, "message": "body.traceId: ..." }]
}
```

`201` = stored, `200` = already seen (retry), `400` = invalid event, `409` = id belongs to
another project. Whole-request errors: `401` bad keys, `413` over 500 events or 5 MB.

## Design decisions

- **Idempotent ingestion.** The SDK gives every event its own id. The API records ids in
  `ingestion_events` (`INSERT ... ON CONFLICT DO NOTHING RETURNING`) inside the same
  transaction as the writes, and only processes ids that were new. Retries are harmless, and a
  failed transaction rolls back the ids so the retry is processed for real.
- **Out-of-order events.** Clients send creates and updates separately and batches can race. All
  entity writes are upserts. An observation or score whose trace hasn't arrived yet gets a
  placeholder trace row that the real `trace-create` fills in later. Events inside one batch are
  applied in client timestamp order, not array order.
- **Partial updates.** Upserts use `coalesce(excluded.col, stored.col)`, so an update only
  changes the fields it sends; concurrent updates to different fields don't overwrite each other.
  Tags are merged. Trade-off: an update can't reset a field to null.
- **Batch writes.** A batch is folded into one row per entity, then written with one multi-row
  statement per table in one transaction, not row by row.
- **Server-side cost.** Generations without `costUsd` are priced from `model_prices` by exact
  name or longest prefix (so `claude-sonnet-4-5-20250929` matches `claude-sonnet-4-5`). Prices
  are seeded from `packages/shared/src/pricing.ts` on every migrate. The seed prices are
  hand-entered: check them against provider pricing pages before relying on the numbers.
- **Non-blocking SDK.** Calls only push onto an in-memory queue (serialized at that moment, so a
  bad value drops one event, not the batch). A background flush sends batches with exponential
  backoff on network errors, 429 and 5xx. Every public method catches its own errors.
- **Project isolation.** Every write carries `project_id`, and upserts refuse to touch rows of
  another project. Secret keys are stored as sha256 and compared in constant time; the
  `authorization` header is redacted from logs.
- **One definition of each event.** `packages/shared/src/events.ts` holds plain TypeScript types
  (so the SDK's published types don't depend on Zod); `ingestion.ts` holds the Zod schemas and a
  compile-time check that fails the build if a schema and its type ever differ.
- **Bun.** Bun is the package manager, runtime and test runner. The SDK is still built with
  tsup to plain ESM + CJS so it works in Node apps too.

## Development

```bash
bun install
cp .env.example .env              # DATABASE_URL, TEST_DATABASE_URL
docker compose up -d db           # or any local Postgres 16
bun run db:migrate                # apply migrations + seed prices
bun run dev                       # API with watch mode on :3000
bun run create-project "Dev"      # keys for local testing
```

| Command                      | What                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| `bun run build`              | Build the SDK (tsup)                                       |
| `bun run test`               | All tests (API tests need `TEST_DATABASE_URL`; truncated!) |
| `bun run lint` / `typecheck` | ESLint / `tsc --noEmit` in every package                   |
| `bun run format`             | Prettier                                                   |
| `bun run db:generate`        | New SQL migration after editing the Drizzle schema         |

Tests run against a real Postgres. The API suite covers auth, partial success, idempotent retries,
out-of-order events, partial updates, cost calculation, size limits and project isolation, plus
an end-to-end test that drives the real SDK against the real API. The SDK suite covers batching,
interval flushing, retries and backoff, trace tree ids, `observe()` nesting and errors, masking and
never throwing.

## Progress

### Milestone 1: ingestion and SDK (done)

- Bun workspaces + Turborepo monorepo; Docker Compose (Postgres + API); GitHub Actions CI
- Shared Zod schemas and types; Drizzle schema with committed SQL migrations; seeded model prices
- `POST /api/public/ingestion`: auth, per-event validation, idempotency, upserts, out-of-order
  handling, cost calculation, size limits; `GET /api/health`
- Project + key creation CLI
- TypeScript SDK: traces, spans, generations, events, scores, `observe()`, batching, retry,
  `flush()`/`shutdown()`, masking
- Example app; 71 tests

### Left

- **Milestone 2:** dashboard (Next.js): login, overview charts, traces list, trace detail with
  tree and waterfall, sessions, users; read and metrics endpoints
- **Milestone 3:** Python SDK with `@observe`; Vercel AI SDK helper; scores API and manual
  scoring; LLM-as-judge worker; instrument Web Memory Agent and Tab AI; deploy

### Decisions and changes from the PRD

- Bun instead of pnpm, Node 22 and Vitest (package manager, runtime and test runner).
- `ingestion_events` uses `(project_id, event_id)` as its primary key, so one project can't block
  another's event ids.
- Event wire types are plain TypeScript in `shared/src/events.ts`, checked against the Zod
  schemas at compile time (see above).
- The `trace-create` event doubles as the trace update (as in Langfuse); there is no
  `trace-update` type. An update without `timestamp` keeps the original one.
- The example app simulates the LLM so it runs without an API key; the real Vercel AI SDK
  helper is planned for Milestone 3.
- The Vitest-based Testcontainers setup became a plain `TEST_DATABASE_URL` (Compose DB locally,
  a Postgres service in CI).
