import { Router, type RequestHandler } from "express";
import {
  metricsQuerySchema,
  sessionListQuerySchema,
  traceListQuerySchema,
  userListQuerySchema,
} from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { projectIdOf } from "../middleware/public-auth";
import { validate, validated } from "../middleware/validate";
import { listSessions, listUsers } from "../services/groups";
import { modelMetrics, overviewMetrics, resolveRange } from "../services/metrics";
import { getSession, getTrace, listTraces } from "../services/traces";

/**
 * Dashboard read endpoints. Every route runs `guard` (admin session + project scope) first,
 * so each handler has a verified project id and every query filters on it. The guard is
 * per route rather than `router.use` so unknown `/api` paths still get a 404.
 */
export function readRouter(db: Db, guard: RequestHandler[]) {
  const router = Router();

  router.get("/traces", ...guard, validate(traceListQuerySchema, "query"), async (_req, res) => {
    const q = validated(res, traceListQuerySchema, "query");
    res.json(await listTraces(db, projectIdOf(res), q));
  });

  router.get("/traces/:traceId", ...guard, async (req, res) => {
    res.json(await getTrace(db, projectIdOf(res), req.params.traceId as string));
  });

  router.get(
    "/sessions",
    ...guard,
    validate(sessionListQuerySchema, "query"),
    async (_req, res) => {
      const q = validated(res, sessionListQuerySchema, "query");
      res.json(await listSessions(db, projectIdOf(res), q));
    },
  );

  router.get("/sessions/:sessionId", ...guard, async (req, res) => {
    res.json(await getSession(db, projectIdOf(res), req.params.sessionId as string));
  });

  router.get("/users", ...guard, validate(userListQuerySchema, "query"), async (_req, res) => {
    const q = validated(res, userListQuerySchema, "query");
    res.json(await listUsers(db, projectIdOf(res), q));
  });

  router.get(
    "/metrics/overview",
    ...guard,
    validate(metricsQuerySchema, "query"),
    async (_req, res) => {
      const range = resolveRange(validated(res, metricsQuerySchema, "query"));
      res.json(await overviewMetrics(db, projectIdOf(res), range));
    },
  );

  router.get(
    "/metrics/models",
    ...guard,
    validate(metricsQuerySchema, "query"),
    async (_req, res) => {
      const range = resolveRange(validated(res, metricsQuerySchema, "query"));
      res.json(await modelMetrics(db, projectIdOf(res), range));
    },
  );

  return router;
}
