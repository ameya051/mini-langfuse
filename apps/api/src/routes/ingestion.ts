import { Router } from "express";
import { ingestionRequestSchema } from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { publicAuth, projectIdOf } from "../middleware/public-auth";
import { validate, validated } from "../middleware/validate";
import type { PriceCache } from "../lib/prices";
import { ingestBatch } from "../services/ingestion";

export function ingestionRouter(db: Db, prices: PriceCache) {
  const router = Router();
  router.post(
    "/public/ingestion",
    publicAuth(db),
    validate(ingestionRequestSchema),
    async (_req, res) => {
      const { batch } = validated(res, ingestionRequestSchema);
      const result = await ingestBatch(db, projectIdOf(res), batch, await prices.get());
      res.status(207).json(result);
    },
  );
  return router;
}
