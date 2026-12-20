import pino from "pino";
import { createDb } from "@mini-langfuse/shared/db";
import { createApp } from "./app";
import { loadEnv } from "./env";

const env = loadEnv();
const logger = pino({ level: env.LOG_LEVEL });
const { db, close } = createDb(env.DATABASE_URL);
const app = createApp({
  db,
  logger,
  corsOrigin: env.CORS_ORIGIN,
  trustProxy: env.TRUST_PROXY,
  admin: {
    adminEmail: env.ADMIN_EMAIL,
    adminPassword: env.ADMIN_PASSWORD,
    sessionSecret: env.SESSION_SECRET,
    sessionTtlMs: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
  },
});

const server = app.listen(env.PORT, () => {
  logger.info(`mini-langfuse API listening on http://localhost:${env.PORT}`);
});

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  server.close();
  await close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
