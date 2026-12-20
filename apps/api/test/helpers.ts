import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { sql } from "drizzle-orm";
import pino from "pino";
import type { IngestionEvent, IngestionResponse } from "@mini-langfuse/shared";
import { createDb, projects } from "@mini-langfuse/shared/db";
import { createApp } from "../src/app";
import { generateKeyPair, hashSecret } from "../src/lib/keys";
import { issueSession, type AdminConfig } from "../src/lib/session";

export type Keys = { projectId: string; publicKey: string; secretKey: string };

export const testAdmin: AdminConfig = {
  adminEmail: "admin@example.com",
  adminPassword: "correct horse battery",
  sessionSecret: "test-session-secret-that-is-long-enough-123",
  sessionTtlMs: 60 * 60 * 1000,
};

/** Starts the real app on a random port against the test database. */
export async function startTestApp() {
  const url = process.env.TEST_DATABASE_URL!;
  const { db, close } = createDb(url, { max: 5 });
  const app = createApp({ db, admin: testAdmin, logger: pino({ level: "silent" }) });
  const adminToken = issueSession(testAdmin).token;
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    db,
    baseUrl,
    async reset() {
      await db.execute(
        sql`truncate table scores, observations, traces, ingestion_events, projects cascade`,
      );
    },
    async createProject(name = "test"): Promise<Keys> {
      const { publicKey, secretKey } = generateKeyPair();
      const [row] = await db
        .insert(projects)
        .values({ name, publicKey, secretKeyHash: hashSecret(secretKey) })
        .returning({ id: projects.id });
      return { projectId: row!.id, publicKey, secretKey };
    },
    async ingest(keys: Keys | null, body: unknown, init: { rawBody?: string } = {}) {
      const res = await fetch(`${baseUrl}/api/public/ingestion`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(keys ? { authorization: basicAuth(keys.publicKey, keys.secretKey) } : {}),
        },
        body: init.rawBody ?? JSON.stringify(body),
      });
      const json = (await res.json()) as IngestionResponse & { error?: string };
      return { status: res.status, body: json };
    },
    /** Dashboard API call with a valid admin session (unless `token: null`). */
    async api<T = unknown>(
      path: string,
      init: {
        projectId?: string;
        token?: string | null;
        method?: string;
        query?: Record<string, string | number | boolean | undefined>;
        body?: unknown;
      } = {},
    ) {
      const url = new URL(path, baseUrl);
      for (const [k, v] of Object.entries(init.query ?? {})) {
        if (v !== undefined) url.searchParams.set(k, String(v));
      }
      const token = init.token === undefined ? adminToken : init.token;
      const res = await fetch(url, {
        method: init.method ?? (init.body === undefined ? "GET" : "POST"),
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(init.projectId ? { "x-project-id": init.projectId } : {}),
          ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      return { status: res.status, body: (await res.json()) as T };
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      await close();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;

export const basicAuth = (user: string, pass: string) =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

let seq = 0;
/** Builds an event envelope. Timestamps increase so ordering is deterministic. */
export function ev<T extends IngestionEvent["type"]>(
  type: T,
  body: Extract<IngestionEvent, { type: T }>["body"],
  at?: string,
): IngestionEvent {
  seq += 1;
  return {
    id: `evt-${crypto.randomUUID()}`,
    type,
    timestamp: at ?? new Date(Date.UTC(2026, 11, 20, 10, 0, 0, seq)).toISOString(),
    body,
  } as IngestionEvent;
}

export const uid = () => crypto.randomUUID();
