import { randomUUID } from "node:crypto";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import pino, { type Logger } from "pino";
import { pinoHttp } from "pino-http";
import { MAX_BATCH_BYTES } from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { PriceCache } from "./lib/prices";
import type { AdminConfig } from "./lib/session";
import { adminAuth } from "./middleware/admin-auth";
import { errorHandler } from "./middleware/error";
import { projectScope } from "./middleware/project-scope";
import { ProjectKeyCache } from "./middleware/public-auth";
import { authRouter } from "./routes/auth";
import { healthRouter } from "./routes/health";
import { ingestionRouter } from "./routes/ingestion";
import { projectsRouter } from "./routes/projects";
import { readRouter } from "./routes/read";

export type AppOptions = {
  db: Db;
  admin: AdminConfig;
  logger?: Logger;
  corsOrigin?: string;
  /** Trust X-Forwarded-For (behind a proxy such as Railway or Fly), for login rate limits. */
  trustProxy?: boolean;
};

export function createApp({
  db,
  admin,
  logger = pino(),
  corsOrigin = "*",
  trustProxy = false,
}: AppOptions) {
  const app = express();
  const prices = new PriceCache(db);
  const keyCache = new ProjectKeyCache();
  const requireAdmin = adminAuth(admin);

  if (trustProxy) app.set("trust proxy", true);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: corsOrigin === "*" ? true : corsOrigin.split(",") }));
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers["x-request-id"] as string | undefined) ?? randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      redact: ["req.headers.authorization", "req.headers.cookie"],
    }),
  );
  app.use(express.json({ limit: MAX_BATCH_BYTES }));

  app.use("/api", healthRouter(db));
  app.use("/api", ingestionRouter(db, prices, keyCache));
  app.use("/api/auth", authRouter(admin));
  app.use("/api/projects", requireAdmin, projectsRouter(db, keyCache));
  app.use("/api", readRouter(db, [requireAdmin, projectScope(db)]));

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: "Route not found" });
  });
  app.use(errorHandler);

  return app;
}
