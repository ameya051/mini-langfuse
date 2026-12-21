import type { RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projects, type Db } from "@mini-langfuse/shared/db";
import { HttpError, NotFoundError } from "../errors";

const projectIdSchema = z.uuid();

/**
 * Dashboard routes act on one project, named by the `X-Project-Id` header. Sets
 * `res.locals.projectId`, which every read query filters on. Runs after `adminAuth`.
 */
export function projectScope(db: Db, ttlMs = 30_000): RequestHandler {
  const known = new Map<string, number>();

  return async (req, res, next) => {
    const raw = req.headers["x-project-id"];
    const parsed = projectIdSchema.safeParse(Array.isArray(raw) ? raw[0] : raw);
    if (!parsed.success) {
      throw new HttpError(400, "X-Project-Id header must be a project uuid", "invalid_project");
    }
    const id = parsed.data;

    const expires = known.get(id);
    if (!expires || expires < Date.now()) {
      const [row] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, id))
        .limit(1);
      if (!row) {
        known.delete(id);
        throw new NotFoundError("Project not found");
      }
      known.set(id, Date.now() + ttlMs);
    }

    res.locals.projectId = id;
    next();
  };
}
