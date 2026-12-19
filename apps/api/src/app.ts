import { randomUUID } from "node:crypto";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import pino, { type Logger } from "pino";
import { pinoHttp } from "pino-http";
import { MAX_BATCH_BYTES } from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { PriceCache } from "./lib/prices";
import { errorHandler } from "./middleware/error";
import { healthRouter } from "./routes/health";
import { ingestionRouter } from "./routes/ingestion";

export type AppOptions = {
  db: Db;
  logger?: Logger;
  corsOrigin?: string;
};

export function createApp({ db, logger = pino(), corsOrigin = "*" }: AppOptions) {
  const app = express();
  const prices = new PriceCache(db);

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
  app.use("/api", ingestionRouter(db, prices));

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: "Route not found" });
  });
  app.use(errorHandler);

  return app;
}
