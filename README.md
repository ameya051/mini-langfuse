# mini-langfuse

A small, self-hostable LLM observability platform inspired by Langfuse. Add the SDK to your LLM
app and every request is recorded as a **trace** made of nested **observations** (spans, LLM
generations, events), with token usage, cost and scores.

> Status: **Milestones 1 and 2 of 3 done** (ingestion API, TypeScript SDK, dashboard). The
> Python SDK, evals and the public demo come next. See [Progress](#progress).

![Overview page](docs/screenshots/overview.png)

## Why

When an agent gives a bad answer, logs rarely tell you why. You want to see the whole request:
what memory it pulled, what it searched, which prompt went to which model, how many tokens that
cost and how long each step took. mini-langfuse records that tree with a few lines of code and
never slows down or crashes the app it watches.

## Quickstart

Needs [Docker](https://docs.docker.com/get-docker/) and [Bun](https://bun.sh) 1.4+.

```bash
# 1. Start Postgres, the API (:3000) and the dashboard (:3001). Migrations run on start.
docker compose up -d

# 2. Open http://localhost:3001 and sign in with admin@example.com / change-me-please
#    (set ADMIN_EMAIL, ADMIN_PASSWORD and SESSION_SECRET in a .env file for anything real).
#    Create a project; copy the keys it shows (the secret is shown once).

# 3. Run the example agent against it
bun install
cp examples/ts-ai-sdk/.env.example examples/ts-ai-sdk/.env   # paste the keys from step 2
bun run --cwd examples/ts-ai-sdk start
```

The trace appears under **Traces** a second later. Want a full dashboard to click around?
Seed a demo project with realistic fake agent traffic:

```bash
docker compose exec api bun apps/api/src/scripts/seed-demo.ts --traces 2000 --days 14
```

Projects can also be created from the CLI:
`docker compose exec api bun apps/api/src/scripts/create-project.ts "My project"`.

## Deploy for free

Neon (Postgres) + Render (API) + Vercel (dashboard), all on free plans.

1. **Neon:** create a project and copy the **direct** connection string (not the pooled one;
   it should end in `?sslmode=require`).
2. **Render:** New → Blueprint → this repo. It reads [`render.yaml`](render.yaml). Fill in
   `DATABASE_URL`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` (8+ chars); `SESSION_SECRET` is generated.
   Migrations run on every start. Note the URL, e.g. `https://mini-langfuse-api.onrender.com`.
3. **Vercel:** import this repo, set **Root Directory** to `apps/web`, and add `API_URL` and
   `PUBLIC_API_URL`, both set to the Render URL.
4. Sign in to the Vercel URL, create a project, and use the Render URL as the SDK's `baseUrl`.

Render's free plan sleeps after 15 minutes idle and takes about a minute to wake, so the first
dashboard load or SDK flush after a quiet spell is slow. The SDK retries, but a flush that
lands during a cold start can still drop its batch.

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
                                  │                                           │
 browser                          │  /api/auth, /api/projects, /api/traces,   │
┌──────────────────────┐          │  /api/sessions, /api/users, /api/metrics  │
│ apps/web (Next.js)   │  Bearer  │   admin session → X-Project-Id scope      │
│  server components ──┼─────────▶│   read queries (raw SQL, all by project)  │
│  httpOnly cookie     │  session └───────────────────┬───────────────────────┘
└──────────────────────┘                              ▼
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
| `apps/api`           | Ingestion API, dashboard read API, key CLI, demo seed script          |
| `apps/web`           | Next.js dashboard (App Router, Tailwind, shadcn/ui, Recharts)         |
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

### Dashboard API

Used by the dashboard; not meant for SDKs. Sign in with `POST /api/auth/login`
(`{ email, password }` → `{ token, expiresAt }`), then send `Authorization: Bearer <token>`.
Read endpoints also need `X-Project-Id: <project uuid>`.

| Endpoint                                 | What                                                   |
| ---------------------------------------- | ------------------------------------------------------ |
| `GET /api/auth/me`                       | Who the session belongs to                             |
| `GET /api/projects`                      | Projects (no secrets)                                  |
| `POST /api/projects`                     | Create a project; returns the secret key once          |
| `POST /api/projects/:id/rotate-keys`     | New key pair; the old one stops working at once        |
| `GET /api/traces`                        | Paginated list with cost, tokens, latency, scores      |
| `GET /api/traces/:id`                    | Trace + flat observation list + scores                 |
| `GET /api/sessions`, `/api/sessions/:id` | Sessions list; one session's traces, oldest first      |
| `GET /api/users`                         | Users with trace/session counts, cost, first/last seen |
| `GET /api/metrics/overview`              | Totals + zero-filled daily series (UTC days)           |
| `GET /api/metrics/models`                | Per-model calls, tokens, cost, average latency         |

List filters: `page`, `limit` (≤ 100), `from`, `to` (ISO), and for traces `name`, `userId`,
`sessionId`, `tags` (comma-separated, all must match), `hasError`, `search` (id, name, input,
output). Metrics default to the last 7 days and accept up to 366. Request and response types
live in `packages/shared/src/api.ts`.

## Dashboard

| Page         | What                                                                         |
| ------------ | ---------------------------------------------------------------------------- |
| Overview     | Traces, cost, tokens, p95 latency, error rate; per-day charts; cost by model |
| Traces       | Filterable, searchable, paginated table; click through to a trace            |
| Trace detail | Timeline waterfall, collapsible observation tree, input/output panel         |
| Sessions     | Sessions list; a session reads as a chat transcript                          |
| Users        | Users with usage, cost and last activity                                     |
| Settings     | Public key, key rotation, setup snippets                                     |

![Trace detail](docs/screenshots/trace.png)

Chat payloads (OpenAI/Anthropic message arrays, `{ messages }`, content parts) render as role
bubbles, other values as a collapsible JSON tree. Empty projects show the SDK setup snippet.
Light, dark and system themes.

**Dashboard charts.** One y-axis per chart (no dual axes), thin bars with rounded data ends,
2px lines, a recessive grid, hover tooltips and a table view on every chart. Series colors come
from a categorical palette checked for color-vision deficiency separation and contrast in both
themes; the light-theme orange is under 3:1 against white, which the legend, direct labels and
table view make up for. Status colors (error, warning, good) are kept separate from series
colors and always come with an icon and label.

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
- **Dashboard auth without a user table.** One admin login from env vars. The API signs a
  stateless session token (HMAC-SHA256 over `{ sub, exp }`) with a key derived from
  `SESSION_SECRET` plus the admin credentials, so changing the password logs everyone out.
  The Next.js server keeps the token in an httpOnly cookie on its own domain and forwards it
  to the API from server components. The browser never holds an API credential, and the web
  and API can live on different domains (Vercel + Railway) without cross-site cookies. Failed
  logins are throttled per IP.
- **All data access goes through the API.** The dashboard has no database access; every read
  is an Express endpoint that filters on the project id from `X-Project-Id`, checked against
  the projects table.
- **Read queries built for 50k+ traces.** List pages select one page of traces first, then
  join per-trace rollups (cost, tokens, latency, error count, score averages) only for those
  rows. Sessions and users page the groups first and sum cost only for the visible groups.
  The overview computes per-trace rollups once and groups them with `GROUPING SETS` so the
  cards and the daily series come from one scan. With 50k traces and 300k observations
  locally: trace list ~25 ms, search ~130 ms, users ~180 ms, 30-day overview ~250 ms.
- **URL as filter state.** Filters, search, date range and page live in the query string, so
  views are shareable and the server renders them directly.
- **Bun.** Bun is the package manager, runtime and test runner. The SDK is still built with
  tsup to plain ESM + CJS so it works in Node apps too.

## Development

```bash
bun install
cp .env.example .env              # DATABASE_URL, TEST_DATABASE_URL
docker compose up -d db           # or any local Postgres 16
bun run db:migrate                # apply migrations + seed prices
bun run dev                       # API on :3000 and dashboard on :3001, with watch mode
bun run create-project "Dev"      # keys for local testing
```

| Command                      | What                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| `bun run build`              | Build the SDK (tsup)                                       |
| `bun run test`               | All tests (API tests need `TEST_DATABASE_URL`; truncated!) |
| `bun run lint` / `typecheck` | ESLint / `tsc --noEmit` in every package                   |
| `bun run format`             | Prettier                                                   |
| `bun run db:generate`        | New SQL migration after editing the Drizzle schema         |
| `bun run seed-demo`          | Demo project with fake agent traces (`--traces`, `--days`) |

Tests run against a real Postgres. The API suite covers auth, partial success, idempotent retries,
out-of-order events, partial updates, cost calculation, size limits and project isolation, plus
an end-to-end test that drives the real SDK against the real API. The dashboard API tests cover
sessions and login throttling, key rotation, every list filter, search escaping, rollups,
metrics math (percentiles, zero-filled days, ranges) and cross-project isolation. The SDK suite
covers batching, interval flushing, retries and backoff, trace tree ids, `observe()` nesting and
errors, masking and never throwing. The web suite covers tree building, chat detection,
formatting and date ranges.

## Progress

### Milestone 1: ingestion and SDK (done)

- Bun workspaces + Turborepo monorepo; Docker Compose (Postgres + API); GitHub Actions CI
- Shared Zod schemas and types; Drizzle schema with committed SQL migrations; seeded model prices
- `POST /api/public/ingestion`: auth, per-event validation, idempotency, upserts, out-of-order
  handling, cost calculation, size limits; `GET /api/health`
- Project + key creation CLI
- TypeScript SDK: traces, spans, generations, events, scores, `observe()`, batching, retry,
  `flush()`/`shutdown()`, masking
- Example app

### Milestone 2: dashboard (done)

- Admin login (env credentials, signed session tokens, httpOnly cookie, login throttling)
- Projects: create, switch, show keys, rotate keys, setup snippets
- Read API: traces (filters, search, pagination), trace detail, sessions, users, overview and
  per-model metrics, all project-scoped
- Next.js dashboard: overview cards and charts with date ranges, traces table, trace detail
  (waterfall, tree, chat-aware input/output), session transcripts, users, settings; dark mode
- Demo seed script; Docker image for the dashboard, added to Compose
- 116 tests across the workspace

### Left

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
- Dashboard read endpoints take the project from an `X-Project-Id` header (the PRD paths stay
  the same) and use camelCase query params (`userId`, `sessionId`) to match the SDK.
- Added endpoints the pages needed beyond the PRD list: `GET /api/sessions`, `GET /api/users`,
  auth and project management.
- `POST /api/scores` and manual scoring in the trace view stay in Milestone 3 as planned;
  Milestone 2 shows scores read-only.
- Extra dashboard dependencies (agreed up front): shadcn/ui's base (`radix-ui`,
  `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `tw-animate-css`),
  `next-themes`, `date-fns`, `react-day-picker`, and Next's `server-only` marker.
  `@tanstack/react-table` is pinned to v8 and `react-day-picker` to v9 (stable, well-known
  APIs) rather than the newest majors.
- shadcn/ui components are written into `apps/web/components/ui` by hand (the shadcn CLI
  wasn't used), following its Tailwind v4 conventions.
- The dashboard Docker image runs Next's standalone server on Bun.
