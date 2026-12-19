import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { sql } from "drizzle-orm";
import pino from "pino";
import type { IngestionEvent, IngestionResponse } from "@mini-langfuse/shared";
import { createDb, projects } from "@mini-langfuse/shared/db";
import { createApp } from "../src/app";
import { generateKeyPair, hashSecret } from "../src/lib/keys";

export type Keys = { projectId: string; publicKey: string; secretKey: string };

/** Starts the real app on a random port against the test database. */
export async function startTestApp() {
  const url = process.env.TEST_DATABASE_URL!;
  const { db, close } = createDb(url, { max: 5 });
  const app = createApp({ db, logger: pino({ level: "silent" }) });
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
