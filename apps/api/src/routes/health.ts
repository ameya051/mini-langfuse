import { Router } from "express";
import { sql } from "drizzle-orm";
import type { Db } from "@mini-langfuse/shared/db";

export function healthRouter(db: Db) {
  const router = Router();
  router.get("/health", async (_req, res) => {
    await db.execute(sql`select 1`);
    res.json({ status: "ok" });
  });
  return router;
}
